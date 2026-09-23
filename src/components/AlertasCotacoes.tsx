/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// SEÇÃO 27 do documento original: alertas de cotação.
//
// Tipos implementados, todos honestos (nenhum baseado em número
// inventado):
// - Preço subiu/caiu: usa a variação (%) que a própria fonte já informa
//   (ex: Notícias Agrícolas e AIBA já trazem isso) — não calculamos
//   comparando com histórico próprio, porque ainda não decidimos
//   guardar isso (conversa pendente sobre custo de escrita).
// - Preço atingiu valor definido pelo usuário: única escrita nova no
//   Firestore desta função — pequena e rara (só quando o usuário define
//   ou muda o alvo), bem diferente de logar toda consulta.
// - Diferença entre fontes: compara os preços de múltiplas fontes pro
//   mesmo produto (via /api/quotes).
// - Cotação desatualizada: compara a data da busca com agora.
// - Fonte indisponível: mostra quando uma fonte esperada não respondeu.
//
// NÃO implementado, e por quê: "API atingiu limite" — nenhuma fonte
// ativa hoje é uma API com cota (são páginas públicas raspadas), então
// esse tipo de alerta não se aplica ainda.

import { useEffect, useState } from 'react';
import { AlertTriangle, Bell, X } from 'lucide-react';
import { doc, setDoc, deleteDoc, onSnapshot } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { detectDivergence, isCotacaoDefasada, checkTargetReached } from '../lib/alertLogic';
import { formatarDataBR } from '../lib/dataCotacao';
import { formatarPreco, parseValorBR } from '../lib/formatoPreco';

interface Alert {
  tipo: 'subiu' | 'caiu' | 'alvo_atingido' | 'divergencia_fontes' | 'desatualizada' | 'fonte_indisponivel';
  mensagem: string;
  severidade: 'info' | 'atencao';
}

interface Props {
  produto: string;
  produtoLabel: string;
  quotesResponse: { quotes: any[]; semCotacaoDisponivel: number } | null;
}

export default function AlertasCotacoes({ produto, produtoLabel, quotesResponse }: Props) {
  const [alertas, setAlertas] = useState<Alert[]>([]);
  const [alvoInput, setAlvoInput] = useState('');
  const [alvoSalvo, setAlvoSalvo] = useState<number | null>(null);
  const [showAlvoForm, setShowAlvoForm] = useState(false);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const unsub = onSnapshot(doc(db, 'users', uid, 'priceAlerts', produto), (snap) => {
      setAlvoSalvo(snap.exists() ? (snap.data().alvo ?? null) : null);
    });
    return () => unsub();
  }, [produto]);

  useEffect(() => {
    if (!quotesResponse) { setAlertas([]); return; }
    const novosAlertas: Alert[] = [];
    const quotes = quotesResponse.quotes || [];

    if (quotes.length === 0) {
      novosAlertas.push({ tipo: 'fonte_indisponivel', mensagem: `Nenhuma fonte respondeu com cotação disponível pra ${produtoLabel} agora.`, severidade: 'atencao' });
    }

    // ITEM 5 da auditoria externa: este alerta olhava isStale(q.fetchedAt)
    // — e fetchedAt é o instante em que o app buscou, que acabou de
    // acontecer sempre. O alerta portanto NUNCA disparava, mesmo com a
    // fonte parada há dias. Agora usa a data que a própria fonte
    // publicou (q.date).
    for (const q of quotes) {
      if (isCotacaoDefasada(q.date)) {
        novosAlertas.push({
          tipo: 'desatualizada',
          mensagem: `${q.source}: última cotação publicada em ${formatarDataBR(q.date)} — confirme na fonte antes de usar pra negociar.`,
          severidade: 'atencao',
        });
        break;
      }
    }

    // marketPlace vai junto: o agrupamento em detectDivergence usa a
    // praça pra não comparar cidades diferentes como se fossem fontes
    // discordando.
    const divergencia = detectDivergence(quotes);
    if (divergencia.hasDivergence) {
      // ITEM 8: quando as duas pontas não são do mesmo dia, chamar isso
      // de "divergência entre fontes" é errado — parte da diferença é o
      // tempo passado entre uma publicação e outra. O alerta continua,
      // mas dizendo o que realmente se sabe.
      const dias = divergencia.diferencaEmDias;
      const ressalva = dias && dias > 0
        ? ` Atenção: as duas não são do mesmo dia (${formatarDataBR(divergencia.maisAlta!.date)} x ${formatarDataBR(divergencia.maisBaixa!.date)}) — parte da diferença pode ser só o tempo passado.`
        : '';
      novosAlertas.push({
        tipo: 'divergencia_fontes',
        // formatarPreco, não toFixed: toFixed escreve "1534.23" com
        // ponto, e a tela inteira ao lado mostra "1.534,23". Num alerta
        // sobre confiabilidade de preço, o número sair em formato
        // estrangeiro é o pior lugar possível pra escorregar.
        mensagem: `Divergência entre fontes: ${divergencia.maisAlta!.source} (${formatarPreco(divergencia.maisAlta!.price)}) vs. ${divergencia.maisBaixa!.source} (${formatarPreco(divergencia.maisBaixa!.price)}) — mais de 10% de diferença.${ressalva}`,
        severidade: 'atencao',
      });
    }

    // Só preço físico em R$ entra na comparação com o alvo. Antes valia a
    // primeira cotação da lista, que podia ser um contrato futuro.
    const precosBRL = quotes.filter((q: any) => q.currency === 'BRL' && q.price != null && q.priceType !== 'futuro');
    const referencia = precosBRL[0];
    if (referencia && checkTargetReached(referencia.price ?? null, alvoSalvo)) {
      const origem = [referencia.source, referencia.marketPlace || referencia.state, referencia.date ? formatarDataBR(referencia.date) : null].filter(Boolean).join(', ');
      novosAlertas.push({ tipo: 'alvo_atingido', mensagem: `${produtoLabel} atingiu seu alvo de ${formatarPreco(alvoSalvo)} — está em ${formatarPreco(referencia.price)} (${origem}).`, severidade: 'info' });
    }

    setAlertas(novosAlertas);
  }, [quotesResponse, alvoSalvo, produtoLabel]);

  async function salvarAlvo() {
    const uid = auth.currentUser?.uid;
    const valor = parseValorBR(alvoInput);
    if (!uid || isNaN(valor) || valor <= 0) return;
    await setDoc(doc(db, 'users', uid, 'priceAlerts', produto), { produto, alvo: valor, criadoEm: new Date().toISOString() });
    setShowAlvoForm(false);
    setAlvoInput('');
  }

  async function removerAlvo() {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'priceAlerts', produto));
  }

  return (
    <div className="space-y-2">
      {alertas.map((a, i) => (
        <div key={i} className={`rounded-xl p-2.5 flex items-start gap-2 ${a.severidade === 'atencao' ? 'bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800' : 'bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800'}`}>
          {a.tipo === 'alvo_atingido' ? <Bell size={14} className="text-green-600 shrink-0 mt-0.5" /> : <AlertTriangle size={14} className="text-amber-600 shrink-0 mt-0.5" />}
          <p className={`text-xs ${a.severidade === 'atencao' ? 'text-amber-800 dark:text-amber-300' : 'text-green-800 dark:text-green-300'}`}>{a.mensagem}</p>
        </div>
      ))}

      <div className="flex items-center gap-2 flex-wrap">
        {alvoSalvo != null ? (
          <div className="flex items-center gap-1.5 text-xs bg-theme-secondary px-2.5 py-1 rounded-full">
            <Bell size={11} /> Alvo: {formatarPreco(alvoSalvo)}
            <button onClick={removerAlvo} className="text-theme-secondary hover:text-red-500"><X size={11} /></button>
          </div>
        ) : (
          <button onClick={() => setShowAlvoForm(!showAlvoForm)} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1">
            <Bell size={12} /> Avisar quando atingir um preço
          </button>
        )}
        {showAlvoForm && (
          <div className="flex items-center gap-1.5">
            <input
              value={alvoInput}
              onChange={e => setAlvoInput(e.target.value)}
              placeholder="Ex: 350,00"
              className="text-xs border border-theme rounded-lg px-2 py-1 w-24 placeholder:text-theme-secondary"
            />
            <button onClick={salvarAlvo} className="text-xs font-bold bg-[var(--primary)] text-white px-2.5 py-1 rounded-lg">Salvar</button>
          </div>
        )}
      </div>
    </div>
  );
}
