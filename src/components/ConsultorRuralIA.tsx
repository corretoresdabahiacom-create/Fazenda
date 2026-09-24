/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { Sparkles, Send, Loader2, CheckCircle2, Info } from 'lucide-react';
import {
  AccountPayable, AccountReceivable, Talhao, IndividualAnimal, Property,
  ReproductionEvent, HealthEvent, MilkProductionRecord, FarmDocument, Machine, MaintenanceRecord, InventoryItem,
} from '../types';
import { fetchWeatherSnapshot } from '../lib/weatherRules';
import { answerRuralQuestion, ehPerguntaDePreco } from '../lib/ruralAdvisor';
import { authFetch } from '../lib/authFetch';
import { prepararContextoIA } from '../lib/contextoConsultor';
import AdCarousel from './AdCarousel';
import { useFirebase } from '../contexts/FirebaseContext';

interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  basedOnRealData?: boolean;
  // De onde veio a resposta: IA (provedor externo) ou regras do próprio app.
  origem?: 'ia' | 'local';
  aviso?: string;
}

interface Props {
  activeProperty?: Property | null;
  accountsPayable: AccountPayable[];
  accountsReceivable: AccountReceivable[];
  talhoes: Talhao[];
  individualAnimals: IndividualAnimal[];
  reproductionEvents: ReproductionEvent[];
  healthEvents: HealthEvent[];
  milkRecords: MilkProductionRecord[];
  documents: FarmDocument[];
  machines: Machine[];
  maintenanceRecords: MaintenanceRecord[];
  inventory: InventoryItem[];
}

// Contexto vazio: a resposta de cotação não usa os dados da fazenda.
function contextoVazio() {
  return {
    weather: null, accountsPayable: [], accountsReceivable: [], talhoes: [], individualAnimals: [],
    reproductionEvents: [], healthEvents: [], milkRecords: [], documents: [], machines: [],
    maintenanceRecords: [], inventory: [],
  };
}

const SUGGESTIONS = [
  'Posso pulverizar hoje?',
  'Qual o preço do boi gordo hoje?',
  'Qual meu saldo financeiro?',
  'Alguma vaca próxima do parto?',
  'Tem alguma vacina pendente?',
  'Tem documento vencendo?',
  'Meu estoque está baixo?',
];

export default function ConsultorRuralIA({
  activeProperty, accountsPayable, accountsReceivable, talhoes, individualAnimals,
  reproductionEvents, healthEvents, milkRecords, documents, machines, maintenanceRecords, inventory,
}: Props) {
  const { settings } = useFirebase();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleAsk(q: string) {
    if (!q.trim() || loading) return;
    setMessages(prev => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    setLoading(true);

    try {
      // Cotação: a IA não recebe preços de mercado, então essas perguntas
      // vão primeiro para o app, que busca a cotação real agora.
      if (ehPerguntaDePreco(q)) {
        const r = await answerRuralQuestion(q, { ...contextoVazio(), cidadeReferencia: settings?.city || null });
        setMessages(prev => [...prev, { role: 'assistant', text: r.answer, basedOnRealData: r.basedOnRealData, origem: 'local' }]);
        return;
      }

      let weather: Awaited<ReturnType<typeof fetchWeatherSnapshot>> | null = null;
      // Sem localização na propriedade, usa a do "Detectar localização" do Painel.
      const local = activeProperty?.location ?? settings?.location;
      if (local) {
        try {
          weather = await fetchWeatherSnapshot(local.lat, local.lng);
        } catch {
          weather = null;
        }
      }

      const contextoFazenda = {
        weather,
        accountsPayable,
        accountsReceivable,
        talhoes,
        individualAnimals,
        reproductionEvents,
        healthEvents,
        milkRecords,
        documents,
        machines,
        maintenanceRecords,
        inventory,
      };

      // FUNCIONALIDADE QUE ESTAVA DESCONECTADA: o endpoint
      // /api/consultor-rural (IA de verdade, cruzando os dados reais da
      // fazenda) existia pronto no projeto mas NUNCA era chamado — a
      // tela usava só a lógica local de palavras-chave, que responde
      // apenas os tópicos pré-programados. Agora a IA é o caminho
      // principal; a lógica local vira reserva pra quando não houver
      // chave de IA configurada, a chamada falhar, ou a resposta vier
      // vazia. Assim nada quebra se a IA estiver fora do ar.
      let respostaIA: string | null = null;
      let respostaUsouDadosReais = false;
      let aviso: string | undefined;
      // Motivo dito pelo servidor quando a IA não foi usada (ex.: limite
      // diário atingido, assinatura vencida).
      let motivoSemIA: string | undefined;
      // Para a IA vão só os dados (sem arquivos/fotos), dentro do limite
      // de tamanho do servidor; se precisar encurtar, o produtor é avisado.
      const paraIA = prepararContextoIA(contextoFazenda as unknown as Record<string, unknown>);
      try {
        if (!paraIA) throw new Error('dados grandes demais');
        const res = await authFetch('/api/consultor-rural', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: q, context: paraIA.contexto }),
        });
        if (res.ok) {
          const json = await res.json();
          const texto = String(json?.answer || '').trim();
          // O endpoint devolve HTTP 200 com um texto genérico de reserva
          // ("Não consegui processar...") quando a IA falha ou não há
          // chave configurada. Se aceitássemos isso como resposta
          // válida, a lógica local (que resolve vários tópicos bem)
          // nunca seria usada — o produtor receberia uma mensagem
          // inútil no lugar de uma resposta de verdade.
          const ehRespostaGenerica = json?.__reserva === true || /não consegui processar sua pergunta agora/i.test(texto);
          if (texto && !ehRespostaGenerica) {
            respostaIA = texto;
            respostaUsouDadosReais = json?.basedOnRealData === true;
            if (paraIA?.cortado) aviso = 'Sua fazenda tem muitos registros: a IA recebeu só parte de cada lista (os últimos cadastrados).';
          }
        } else if (res.status === 429 || res.status === 402) {
          const corpo = await res.json().catch(() => ({} as any));
          if (typeof corpo?.error === 'string') motivoSemIA = corpo.error;
        }
      } catch {
        // IA indisponível — segue pro caminho local, sem alarde.
      }

      if (respostaIA) {
        // Antes marcava SEMPRE "baseado em dados reais", mesmo quando a
        // própria IA dizia que era orientação geral.
        setMessages(prev => [...prev, { role: 'assistant', text: respostaIA, basedOnRealData: respostaUsouDadosReais, origem: 'ia', aviso }]);
      } else {
        const result = await answerRuralQuestion(q, { ...contextoFazenda, cidadeReferencia: settings?.city || null });
        setMessages(prev => [...prev, {
          role: 'assistant', text: result.answer, basedOnRealData: result.basedOnRealData, origem: 'local',
          aviso: motivoSemIA
            ? `${motivoSemIA} Esta resposta veio das regras do próprio aplicativo.`
            : paraIA ? 'A IA não respondeu agora; esta resposta veio das regras do próprio aplicativo.' : 'Seus dados são grandes demais para enviar à IA; esta resposta veio das regras do próprio aplicativo.',
        }]);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-4 flex flex-col h-full">
      <AdCarousel slot="consultor_ia" />
      <div>
        <h1 className="text-xl font-bold text-theme-primary flex items-center gap-2">
          <Sparkles className="text-[var(--primary)]" size={20} /> Consultor Rural IA
        </h1>
        <p className="text-sm text-theme-secondary">Pergunte sobre clima, financeiro, talhões ou rebanho — a resposta usa os dados já cadastrados na sua fazenda. A pergunta e esses dados (sem arquivos nem fotos) são enviados a um serviço de inteligência artificial externo para gerar a resposta; se ele não responder, o próprio aplicativo responde pelas regras dele. Perguntas de preço/cotação são respondidas pelo próprio aplicativo, com a cotação buscada na hora (não vão para a IA).</p>
      </div>

      {messages.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {SUGGESTIONS.map(s => (
            <button
              key={s}
              onClick={() => handleAsk(s)}
              className="text-xs bg-theme-secondary hover:bg-theme-secondary text-theme-secondary px-3 py-2 rounded-full"
            >
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto min-h-[200px]">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                m.role === 'user' ? 'bg-[var(--primary)] text-white' : 'bg-theme-card border border-theme text-theme-primary'
              }`}
            >
              <p className="whitespace-pre-wrap">{m.text}</p>
              {m.role === 'assistant' && m.basedOnRealData != null && (
                <p className={`text-[10px] mt-2 flex items-center gap-1 ${m.basedOnRealData && m.origem !== 'ia' ? 'text-green-600' : 'text-theme-secondary'}`}>
                  {m.basedOnRealData && m.origem !== 'ia' ? <CheckCircle2 size={10} /> : <Info size={10} />}
                  {/* Na IA, "usou dados reais" é o que o próprio modelo declara — o app não confere. */}
                  {m.origem === 'ia'
                    ? (m.basedOnRealData ? 'A IA diz ter usado seus dados (confira os números)' : 'Orientação geral, segundo a IA')
                    : (m.basedOnRealData ? 'Baseado em dados reais' : 'Orientação geral (sem dado específico suficiente)')}
                  {m.origem && <span className="text-theme-secondary"> · {m.origem === 'ia' ? 'resposta da IA' : 'resposta do aplicativo'}</span>}
                </p>
              )}
              {m.role === 'assistant' && m.aviso && (
                <p className="text-[10px] mt-1 text-amber-700 dark:text-amber-400">{m.aviso}</p>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div className="flex justify-start">
            <div className="bg-theme-card border border-theme rounded-2xl px-4 py-2.5 flex items-center gap-2 text-sm text-theme-secondary shadow-theme text-theme-primary">
              <Loader2 size={14} className="animate-spin" /> Consultando...
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); handleAsk(question); }}
        className="flex gap-2 sticky bottom-0 bg-transparent pt-2"
      >
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ex: posso plantar milho semana que vem?"
          className="flex-1 border border-theme rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 bg-theme-card text-theme-primary placeholder:text-theme-secondary"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white rounded-xl px-4 py-2.5 disabled:opacity-50"
        >
          <Send size={16} />
        </button>
      </form>
    </div>
  );
}
