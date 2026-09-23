/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { AlertTriangle, Settings2 } from 'lucide-react';
import HistoricoPrecoPessoal from './HistoricoPrecoPessoal';
import { hojeLocalISO } from '../lib/dataCotacao';

interface ChartPoint { label: string; data: string; chuvaInmetMm: number | null; chuvaOpenMeteoMm: number | null; chuvaPrevistaMm: number | null; preco: number | null }
interface ChartResponse {
  local: string; granularidade: 'mes' | 'dia'; pontos: ChartPoint[]; error?: string;
  fonteClima?: string; fonteInmet?: string; fonteOpenMeteo?: string; fontePreco?: string; periodicidadePreco?: string | null; precoAgregadoNoMes?: boolean;
  unidadePreco?: string | null; avisos?: string[];
}

// "BRL/@" -> "R$/@", "USD/saca60" -> "US$/saca 60kg", "BRL/?" -> "R$"
function rotuloUnidade(u?: string | null): string {
  if (!u) return 'R$';
  const [moeda, medida] = u.split('/');
  const simbolo = moeda === 'USD' ? 'US$' : 'R$';
  const nomes: Record<string, string> = { '@': '@', saca60: 'saca 60kg', kg: 'kg', t: 't', l: 'litro', dz: 'dúzia', cx: 'caixa' };
  return medida && nomes[medida] ? `${simbolo}/${nomes[medida]}` : simbolo;
}

interface Props {
  produto: string;
  produtoLabel: string;
  estado: string;
  cidade: string;
}

// Lista de produtos pra tela de configuração do gráfico — o usuário
// escolhe explicitamente o que quer ver, em vez de herdar sem avisar o
// que estava selecionado lá em cima na tela de Cotações.
// LISTA ALINHADA COM A COBERTURA REAL. Os números vieram do catálogo
// do arquivo da CONAB (1.173 produtos), não de estimativa. Cada rótulo
// mostra em quantos estados existe série histórica, pra pessoa escolher
// sabendo o que vai encontrar.
//
// Removidos de propósito: Vaca, Novilho e Novilha. O catálogo mostrou
// cobertura ZERO na CONAB pra esses três — ofertá-los faria o gráfico
// cair na série do Paraná e mostrar preço de outro estado. Melhor não
// oferecer do que oferecer algo que engana.
const PRODUTOS_GRAFICO = [
  { id: 'milho', label: 'Milho (27 estados)' },
  { id: 'cafe', label: 'Café (27 estados)' },
  { id: 'arroz', label: 'Arroz (27 estados)' },
  { id: 'feijao', label: 'Feijão (27 estados)' },
  { id: 'leite', label: 'Leite (27 estados)' },
  { id: 'banana', label: 'Banana (27 estados)' },
  { id: 'tomate', label: 'Tomate (27 estados)' },
  { id: 'mandioca_raiz', label: 'Mandioca — raiz (22 estados)' },
  { id: 'mandioca_farinha', label: 'Farinha de Mandioca (21 estados)' },
  { id: 'soja', label: 'Soja (17 estados)' },
  { id: 'boi_gordo', label: 'Boi Gordo (9 estados)' },
  { id: 'algodao', label: 'Algodão (9 estados)' },
  { id: 'trigo', label: 'Trigo (8 estados)' },

  // PRODUTOS DO LEVANTAMENTO POR ESTADO. A contagem entre parênteses é
  // o número de estados onde eu confirmei o produto no levantamento —
  // pode existir em outros que não apareceram na amostra, mas prefiro
  // informar a menor certa do que uma estimativa otimista.
  // Pecuária
  { id: 'frango', label: 'Frango' },
  { id: 'suinos', label: 'Suíno' },
  { id: 'ovos', label: 'Ovos de Galinha' },
  { id: 'leite_cabra', label: 'Leite de Cabra' },
  { id: 'mel', label: 'Mel de Abelha' },
  // Frutas
  { id: 'manga', label: 'Manga' },
  { id: 'maracuja', label: 'Maracujá' },
  { id: 'uva', label: 'Uva' },
  { id: 'laranja', label: 'Laranja' },
  { id: 'umbu', label: 'Umbu' },
  // Raízes e hortaliças
  { id: 'batata', label: 'Batata' },
  { id: 'batata_doce', label: 'Batata-doce' },
  { id: 'cebola', label: 'Cebola' },
  { id: 'alho', label: 'Alho' },
  { id: 'inhame', label: 'Inhame' },
  // Fibras e extrativismo
  { id: 'sisal', label: 'Sisal' },
  { id: 'piacava', label: 'Piaçava' },
  { id: 'borracha', label: 'Borracha Natural' },
  { id: 'caroco_algodao', label: 'Caroço de Algodão' },
  { id: 'mamona', label: 'Mamona em Baga' },
  // Valor agregado
  { id: 'cacau', label: 'Cacau Cultivado' },
  { id: 'pimenta_reino', label: 'Pimenta do Reino' },
  { id: 'castanha_caju', label: 'Castanha de Caju' },
  { id: 'guarana', label: 'Guaraná' },
  { id: 'amendoim', label: 'Amendoim' },
  { id: 'baru', label: 'Amêndoa de Baru' },
  { id: 'cana_de_acucar', label: 'Cana-de-açúcar' },
  { id: 'sorgo', label: 'Sorgo Granífero' },
];

const ESTADOS_GRAFICO = [
  'Acre', 'Alagoas', 'Amapá', 'Amazonas', 'Bahia', 'Ceará', 'Distrito Federal', 'Espírito Santo',
  'Goiás', 'Maranhão', 'Mato Grosso', 'Mato Grosso do Sul', 'Minas Gerais', 'Pará', 'Paraíba',
  'Paraná', 'Pernambuco', 'Piauí', 'Rio de Janeiro', 'Rio Grande do Norte', 'Rio Grande do Sul',
  'Rondônia', 'Roraima', 'Santa Catarina', 'São Paulo', 'Sergipe', 'Tocantins',
];

function useChartData(ativo: boolean, produto: string, estado: string, cidade: string, inicio: string, fim: string) {
  const [dados, setDados] = useState<ChartResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    // Limpa o gráfico anterior na hora: sem isso, trocar Milho por Soja
    // mostrava os preços do milho sob o título "Soja" até a resposta
    // nova chegar (ou para sempre, se ela falhasse).
    setDados(null);
    setError(null);
    if (!ativo || (!estado && !cidade)) { setLoading(false); return; }
    let cancelado = false;
    setLoading(true);
    const params = new URLSearchParams({ produto, estado, cidade, inicio, fim });
    fetch(`/api/climate-price-chart?${params}`)
      .then(res => res.json().catch(() => ({ error: `Resposta inválida do servidor (HTTP ${res.status}).` })))
      .then(json => { if (cancelado) return; if (json.error) setError(json.error); else setDados(json); })
      .catch(() => { if (!cancelado) setError('Não foi possível montar o gráfico agora.'); })
      .finally(() => { if (!cancelado) setLoading(false); });
    // Resposta de uma configuração antiga que chegue depois é ignorada.
    return () => { cancelado = true; };
  }, [ativo, produto, estado, cidade, inicio, fim]);

  return { dados, loading, error };
}

const numeroBR = (v: number, casas = 2) => v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });

function GraficoIndividual({ titulo, dados }: { titulo: string; dados: ChartResponse | null }) {
  if (!dados || dados.pontos.length === 0) return null;
  const unidade = rotuloUnidade(dados.unidadePreco);
  const temPrevisao = dados.pontos.some(p => p.chuvaPrevistaMm != null);
  const temInmet = dados.pontos.some(p => p.chuvaInmetMm != null);
  const temOpenMeteo = dados.pontos.some(p => p.chuvaOpenMeteoMm != null);
  const temPreco = dados.pontos.some(p => p.preco != null);

  return (
    <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme">
      <p className="text-xs font-bold text-theme-primary mb-1">{titulo}</p>
      <p className="text-[10px] text-theme-secondary">{dados.local} · {dados.granularidade === 'mes' ? 'por mês' : 'por dia'}</p>
      {dados.fonteInmet
        ? <>
            <p className="text-[10px] text-theme-secondary"><span className="inline-block w-2 h-2 rounded-sm align-middle mr-1" style={{ background: '#1d4ed8' }} />Chuva medida: {dados.fonteInmet}</p>
            <p className="text-[10px] text-theme-secondary"><span className="inline-block w-2 h-2 rounded-sm align-middle mr-1" style={{ background: '#38bdf8' }} />Chuva estimada: {dados.fonteOpenMeteo}</p>
          </>
        : <p className="text-[10px] text-theme-secondary">Chuva: {dados.fonteClima || 'sem dado'}</p>}
      <p className="text-[10px] text-theme-secondary mb-3">
        Preço: {dados.fontePreco
          ? `${dados.fontePreco} — série ${dados.periodicidadePreco || 'de periodicidade não informada'}${dados.precoAgregadoNoMes ? '; cada mês mostra a média dos valores publicados nele' : dados.periodicidadePreco === 'mensal' ? '; o valor do mês vale para todos os dias dele' : '; pontos só nas datas publicadas'}`
          : 'sem série oficial'}
      </p>
      {(dados.avisos || []).map((aviso, i) => (
        <div key={i} className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-2 mb-2 flex items-start gap-2">
          <AlertTriangle size={12} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[10px] text-amber-800 dark:text-amber-200">{aviso}</p>
        </div>
      ))}
      <ResponsiveContainer width="100%" height={340}>
        <ComposedChart data={dados.pontos} margin={{ top: 20, right: 5, left: -15, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 9 }}
            interval={dados.pontos.length > 20 ? Math.ceil(dados.pontos.length / 15) - 1 : 0}
            angle={dados.pontos.length > 8 ? -60 : 0}
            textAnchor={dados.pontos.length > 8 ? 'end' : 'middle'}
            height={dados.pontos.length > 8 ? 55 : 25}
          />
          <YAxis yAxisId="chuva" tick={{ fontSize: 10 }} label={{ value: 'mm de chuva', angle: -90, fontSize: 9, position: 'insideLeft' }} />
          {temPreco && <YAxis yAxisId="preco" orientation="right" tick={{ fontSize: 10 }} domain={['auto', 'auto']} label={{ value: unidade, angle: 90, fontSize: 9, position: 'insideRight' }} />}
          <Tooltip
            contentStyle={{ fontSize: 11 }}
            formatter={(valor: any, nome: string) => {
              if (typeof valor !== 'number') return ['sem dado', nome];
              return [nome.startsWith('Preço') ? `${unidade.split('/')[0]} ${numeroBR(valor)}` : `${numeroBR(valor, 1)} mm`, nome];
            }}
          />
          <Legend wrapperStyle={{ fontSize: 10 }} />
          {/* Duas barras por data: medição do INMET e estimativa do
              Open-Meteo, lado a lado. A previsão ocupa a coluna do
              Open-Meteo nos dias futuros (é do mesmo provedor). */}
          {temInmet && <Bar yAxisId="chuva" dataKey="chuvaInmetMm" name="Chuva INMET — medida (mm)" fill="#1d4ed8" maxBarSize={18} />}
          {temOpenMeteo && <Bar yAxisId="chuva" dataKey="chuvaOpenMeteoMm" stackId="om" name="Chuva Open-Meteo — estimada (mm)" fill="#38bdf8" maxBarSize={18} />}
          {temPrevisao && <Bar yAxisId="chuva" dataKey="chuvaPrevistaMm" stackId="om" name="Chuva prevista — Open-Meteo (mm)" fill="#bae6fd" stroke="#38bdf8" strokeDasharray="3 2" maxBarSize={18} />}
          {temPreco && <Line yAxisId="preco" type="linear" dataKey="preco" name={`Preço (${unidade})`} stroke="#047857" strokeWidth={2} dot={{ r: 3 }} connectNulls isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function GraficoPrecoClima({ produto, produtoLabel, estado, cidade }: Props) {
  const hojeIso = hojeLocalISO();
  const anoAtual = Number(hojeIso.slice(0, 4));
  // Previsão do Open-Meteo: hoje + 15 dias (16 dias no total).
  const dataFimMax = new Date(new Date(hojeIso + 'T00:00:00Z').getTime() + 15 * 86400000).toISOString().slice(0, 10);

  // Tela de configuração — o usuário escolhe explicitamente produto,
  // estado e período antes de ver qualquer gráfico, em vez de herdar
  // silenciosamente o que estava selecionado lá em cima em Cotações
  // (causa real de confusão: a pessoa às vezes nem sabia o que o
  // gráfico estava mostrando).
  const [configConfirmada, setConfigConfirmada] = useState(false);
  const [produtoEscolhido, setProdutoEscolhido] = useState(produto || 'boi_gordo');
  const [estadoEscolhido, setEstadoEscolhido] = useState(estado || '');
  const [dataInicio, setDataInicio] = useState(`${anoAtual}-01-01`);
  const [dataFim, setDataFim] = useState(hojeIso);

  // Mesmo período um ano antes. 29/02 vira 28/02 (o ano anterior não
  // tem 29), em vez de uma data inválida.
  const umAnoAntes = (iso: string) => {
    const ano = Number(iso.slice(0, 4)) - 1;
    const resto = iso.slice(4) === '-02-29' ? '-02-28' : iso.slice(4);
    return `${ano}${resto}`;
  };
  const inicioAnoPassado = umAnoAntes(dataInicio);
  // Um ano antes, até a data final inteira é passado: período completo.
  const fimAnoPassado = umAnoAntes(dataFim);

  const atual = useChartData(configConfirmada, produtoEscolhido, estadoEscolhido, cidade, dataInicio, dataFim);
  const anoPassado = useChartData(configConfirmada, produtoEscolhido, estadoEscolhido, cidade, inicioAnoPassado, fimAnoPassado);

  const produtoLabelEscolhido = PRODUTOS_GRAFICO.find(p => p.id === produtoEscolhido)?.label || produtoLabel;

  if (!configConfirmada) {
    return (
      <div className="bg-theme-card rounded-2xl border border-theme p-4 space-y-3 shadow-theme">
        <div className="flex items-center gap-2">
          <Settings2 size={16} className="text-theme-secondary" />
          <h3 className="text-sm font-bold text-theme-primary">Configurar Gráfico Preço × Clima</h3>
        </div>
        <p className="text-[11px] text-theme-secondary">Escolha o produto, o estado e o período — o gráfico compara o preço oficial com a chuva da região, e mostra o mesmo período do ano anterior abaixo.</p>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold text-theme-secondary uppercase block mb-1">Produto</label>
            <select value={produtoEscolhido} onChange={e => setProdutoEscolhido(e.target.value)} className="w-full text-xs border border-theme rounded-lg px-2 py-1.5 bg-theme-card text-theme-primary">
              {PRODUTOS_GRAFICO.map(p => <option key={p.id} value={p.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{p.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[10px] font-bold text-theme-secondary uppercase block mb-1">Estado</label>
            <select value={estadoEscolhido} onChange={e => setEstadoEscolhido(e.target.value)} className="w-full text-xs border border-theme rounded-lg px-2 py-1.5 bg-theme-card text-theme-primary">
              <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Selecione um estado</option>
              {ESTADOS_GRAFICO.map(uf => <option key={uf} value={uf} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{uf}</option>)}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[10px] font-bold text-theme-secondary uppercase block mb-1">De</label>
            <input type="date" value={dataInicio} onChange={e => setDataInicio(e.target.value)} className="w-full text-xs border border-theme rounded-lg px-2 py-1.5 bg-theme-card text-theme-primary" />
          </div>
          <div>
            <label className="text-[10px] font-bold text-theme-secondary uppercase block mb-1">Até</label>
            <input type="date" value={dataFim} max={dataFimMax} onChange={e => setDataFim(e.target.value)} className="w-full text-xs border border-theme rounded-lg px-2 py-1.5 bg-theme-card text-theme-primary" />
          </div>
        </div>
        <p className="text-[10px] text-theme-secondary">Chuva em duas fontes, lado a lado: INMET (medida na estação a até 150 km; o INMET publica com cerca de um mês de atraso) e Open-Meteo (estimativa por modelo, com previsão até {dataFimMax.split('-').reverse().join('/')}). Preço: só série oficial (CONAB do estado; se não houver, IPEADATA). Escolha até 31 dias para ver dia a dia.</p>

        <button
          onClick={() => { if (estadoEscolhido) setConfigConfirmada(true); else alert('Escolha um estado pra gerar o gráfico.'); }}
          className="btn-primary w-full text-sm"
        >
          Gerar Gráfico
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <button onClick={() => setConfigConfirmada(false)} className="text-xs font-bold text-[var(--primary)] flex items-center gap-1">
        <Settings2 size={12} /> Alterar configuração ({produtoLabelEscolhido} — {estadoEscolhido})
      </button>

      {atual.loading && <p className="text-xs text-theme-secondary text-center py-6">Montando o gráfico...</p>}
      {atual.error && <p className="text-xs text-red-600 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">{atual.error}</p>}
      <GraficoIndividual titulo={`${produtoLabelEscolhido} × Clima — período selecionado`} dados={atual.dados} />

      {anoPassado.error && <p className="text-xs text-theme-secondary">Não foi possível comparar com o ano passado agora.</p>}
      <GraficoIndividual titulo={`${produtoLabelEscolhido} × Clima — mesmo período, ano anterior`} dados={anoPassado.dados} />

      <HistoricoPrecoPessoal dataInicio={dataInicio} dataFim={dataFim} />
    </div>
  );
}
