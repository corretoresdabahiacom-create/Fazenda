/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Consultor Rural baseado em regras — sem nenhuma chamada a API de IA
// externa. Reconhece um conjunto de perguntas comuns por palavra-chave e
// responde com os dados reais já cadastrados no sistema. 100% gratuito,
// instantâneo, e nunca depende de nenhuma chave de API configurada.

import { dataLocal } from './datas';
import { WeatherSnapshot, formatarMedida, RAIN_THRESHOLD_MM, WIND_THRESHOLD_KMH } from './weatherRules';
import {
  AccountPayable, AccountReceivable, Talhao, IndividualAnimal, TalhaoStatus, AccountStatus,
  ReproductionEvent, HealthEvent, MilkProductionRecord, FarmDocument, Machine, MaintenanceRecord,
  InventoryItem,
} from '../types';
import { differenceInCalendarDays, format } from 'date-fns';
import { isPriceAnomalous, findPriceCell } from './priceSanity';
import { mencionaNome } from './estadoMatch';
import { dataDaTabela, formatarDataBR, isLinhaRodape, parseDataCotacao, textoEhDataOuPeriodo } from './dataCotacao';

export interface AdvisorContext {
  weather: WeatherSnapshot | null;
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
  /** Cidade salva nas configurações (ex.: "Barretos, São Paulo") — usada
   *  para achar a praça da cotação quando a pergunta não diz o local. */
  cidadeReferencia?: string | null;
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export interface AdvisorAnswer {
  answer: string;
  basedOnRealData: boolean;
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // remove acentos, pra "não" e "nao" darem match igual
}

// Produtos reconhecidos em perguntas de preço/cotação, e o produto
// correspondente na tela de Cotações (mesma chave usada em
// functions/api/cotacoes.ts) — usado pra buscar o dado REAL antes de
// responder, nunca inventando um número.
// `categoria`: a página de boi gordo também pode trazer tabelas de vaca,
// novilha etc. Para essas categorias só vale uma tabela cujo título cite a
// categoria — nunca o preço do boi com o nome trocado.
const PRICE_PRODUCT_KEYWORDS: { pattern: RegExp; backendKey: string; label: string; categoria?: RegExp }[] = [
  { pattern: /\bboi\s*gordo\b|\bboi\b(?!\s*no\s*mundo)/i, backendKey: 'boi_gordo', label: 'Boi Gordo' },
  { pattern: /\bvaca\s*gorda\b|\bvacas?\b/i, backendKey: 'boi_gordo', label: 'Vaca Gorda', categoria: /\bvacas?\b/i },
  { pattern: /\bnovilhas?\b/i, backendKey: 'boi_gordo', label: 'Novilha', categoria: /\bnovilhas?\b/i },
  { pattern: /\bgarrotes?\b|\bnovilhos?\b/i, backendKey: 'boi_gordo', label: 'Novilho/Garrote', categoria: /\bgarrotes?\b|\bnovilhos?\b/i },
  { pattern: /\bsoja\b/i, backendKey: 'soja', label: 'Soja' },
  { pattern: /\bmilho\b/i, backendKey: 'milho', label: 'Milho' },
  { pattern: /\bcaf[eé]\b/i, backendKey: 'cafe', label: 'Café' },
  { pattern: /\balgod[aã]o\b/i, backendKey: 'algodao', label: 'Algodão' },
  { pattern: /\btrigo\b/i, backendKey: 'trigo', label: 'Trigo' },
  { pattern: /\barroz\b/i, backendKey: 'arroz', label: 'Arroz' },
  { pattern: /\bfeij[aã]o\b/i, backendKey: 'feijao', label: 'Feijão' },
  { pattern: /\bsu[ií]no\b|\bporco\b/i, backendKey: 'suinos', label: 'Suínos' },
  { pattern: /\bfrango\b/i, backendKey: 'frango', label: 'Frango' },
  { pattern: /\bleite\b/i, backendKey: 'leite', label: 'Leite' },
  { pattern: /\bsorgo\b/i, backendKey: 'sorgo', label: 'Sorgo' },
  { pattern: /\baçucar\b|\bacucar\b/i, backendKey: 'acucar', label: 'Açúcar' },
  { pattern: /\blaranja\b/i, backendKey: 'laranja', label: 'Laranja' },
];

function isPriceQuestion(q: string): boolean {
  return /\bpreco\b|\bcotacao\b|\bcotacoes\b|\bquanto\s*(esta|custa|vale|tao)\b|\bvalor\s*d[aeo]\b|\barroba\b/i.test(q);
}

// Extrai um nome de local (cidade/estado) simples da pergunta, se
// houver algo como "em barretos" ou "na bahia" — usado só pra tentar
// achar a linha regional certa nos dados já buscados, sem garantir que
// vai existir (o app já avisa quando não encontra).
function extractLocation(q: string): string | null {
  const limpa = q.replace(/[?!.]+\s*$/, '').replace(/\s+(hoje|agora|atualmente|atual)$/, '');
  const match = limpa.match(/\b(?:em|na|no)\s+([a-zà-ú çãõéê\s]{3,30})$/i) || limpa.match(/\b(?:em|na|no)\s+([a-zà-ú çãõéê]{3,25})\b/i);
  return match ? match[1].trim() : null;
}

type TabelaApi = { heading?: string; source?: string; rows?: string[][] };

// Tabela só de outra categoria (vaca, novilha...) não serve para "boi gordo".
const OUTRA_CATEGORIA_BOVINA = /\b(vacas?|novilh[ao]s?|garrotes?|bezerr[ao]s?)\b/i;

/** Linhas de preço da tabela (sem cabeçalho nem rodapé "Atualizado em..."). */
function linhasDePreco(t: TabelaApi): string[][] {
  return (t.rows || []).slice(1).filter(r => !isLinhaRodape(r) && r.some(c => /\d/.test(c)));
}

function acharLinhaDoLocal(t: TabelaApi, termo: string): string[] | undefined {
  return linhasDePreco(t).find(r => r.some(c => mencionaNome(c, termo)));
}

/** Pergunta de preço/cotação de um produto que o app sabe buscar. */
export function ehPerguntaDePreco(question: string): boolean {
  const q = normalize(question);
  return isPriceQuestion(q) && PRICE_PRODUCT_KEYWORDS.some(p => p.pattern.test(q));
}

async function tryAnswerPriceQuestion(q: string, cidadeReferencia?: string | null): Promise<AdvisorAnswer | null> {
  if (!isPriceQuestion(q)) return null;
  const productMatch = PRICE_PRODUCT_KEYWORDS.find(p => p.pattern.test(q));
  if (!productMatch) return null;

  try {
    const res = await fetch(`/api/cotacoes?produto=${encodeURIComponent(productMatch.backendKey)}`);
    const data = await res.json();
    if (data.error || !data.tables?.length) {
      return {
        answer: `Não consegui buscar a cotação de ${productMatch.label} agora — a fonte de dados pode estar temporariamente indisponível. Você pode conferir direto na tela de Cotações.`,
        basedOnRealData: false,
      };
    }

    let candidatas: TabelaApi[] = (data.tables as TabelaApi[])
      .filter(t => !/preg[aã]o|futuro|vencimento/i.test(t.heading || ''))
      .filter(t => linhasDePreco(t).length > 0);
    if (productMatch.categoria) {
      candidatas = candidatas.filter(t => productMatch.categoria!.test(t.heading || ''));
      if (candidatas.length === 0) {
        return {
          answer: `A fonte não trouxe agora uma cotação específica de ${productMatch.label} — só de boi gordo. Não uso o preço do boi gordo no lugar. Veja a tela de Cotações.`,
          basedOnRealData: false,
        };
      }
    } else if (productMatch.backendKey === 'boi_gordo') {
      candidatas = candidatas.filter(t => !(OUTRA_CATEGORIA_BOVINA.test(t.heading || '') && !/\bboi\b/i.test(t.heading || '')));
    }
    if (candidatas.length === 0) {
      return {
        answer: `Encontrei dados de ${productMatch.label}, mas não um preço de mercado atual específico agora. Veja a tela de Cotações para o detalhe completo.`,
        basedOnRealData: false,
      };
    }

    // Local: o da pergunta; se não houver, a cidade salva nas configurações.
    const localPergunta = extractLocation(q);
    // Cidade salva ("Uberaba, MG" / "Uberaba - MG"): 1º a cidade; o estado
    // só depois, e aí a resposta diz "no seu estado", não "na sua cidade".
    const partesCidade = (cidadeReferencia || '').split(/,| - /).map(t => t.trim()).filter(t => t.length >= 2);
    const cidadeSalva = partesCidade[0];
    const termos = localPergunta ? [localPergunta] : partesCidade;

    let tabela = candidatas[0];
    let linha: string[] | undefined;
    let termoAchado: string | null = null;
    for (const termo of termos) {
      for (const t of candidatas) {
        const achada = acharLinhaDoLocal(t, termo);
        if (achada) { tabela = t; linha = achada; termoAchado = termo; break; }
      }
      if (linha) break;
    }

    const linhas = linhasDePreco(tabela);
    const fonte = tabela.source ? `${tabela.source} (via Notícias Agrícolas)` : 'Notícias Agrícolas';
    const titulo = tabela.heading ? `tabela "${tabela.heading}"` : 'tabela sem título';
    let prefixoLocal = '';

    if (linha) {
      prefixoLocal = localPergunta
        ? `em ${termoAchado} — `
        : termoAchado === cidadeSalva
          ? `na sua cidade cadastrada (${termoAchado}) — `
          : `no seu estado/região (${termoAchado}; não há linha para ${cidadeSalva}) — `;
    } else if (linhas.every(r => textoEhDataOuPeriodo(r[0]))) {
      // Série por data (indicador): a linha mais recente, não uma praça qualquer.
      const comData = linhas
        .map(r => ({ r, iso: parseDataCotacao(r[0], data.fetchedAt) }))
        .filter(x => x.iso)
        .sort((a, b) => (a.iso! < b.iso! ? 1 : -1));
      linha = comData[0]?.r ?? linhas[0];
      prefixoLocal = localPergunta ? `(essa cotação não é por praça) — ` : '';
    } else if (linhas.length === 1) {
      linha = linhas[0];
      prefixoLocal = localPergunta ? `(não achei "${localPergunta}"; a tabela só tem esta linha) — ` : '';
    } else {
      // Tabela por praça sem local conhecido: não escolhe uma praça qualquer.
      const nomes = linhas.map(r => r[0]).filter(Boolean);
      const lista = nomes.slice(0, 8).join(', ') + (nomes.length > 8 ? ` e mais ${nomes.length - 8}` : '');
      const motivo = localPergunta
        ? `não achei "${localPergunta}" na ${titulo}`
        : termos.length
          ? `não achei sua cidade cadastrada (${cidadeReferencia}) na ${titulo}, que é por praça`
          : 'a cotação é por praça e não sei qual é a sua (não há cidade cadastrada)';
      return {
        answer: `${productMatch.label}: ${motivo}. Fonte: ${fonte}. Praças disponíveis: ${lista}. Pergunte com a praça (ex.: "preço do ${productMatch.label.toLowerCase()} em ${nomes[0] || 'sua cidade'}") ou use "Detectar localização" no Painel.`,
        basedOnRealData: false,
      };
    }

    const headers = tabela.rows?.[0] || [];
    const parts = linha.map((cell: string, i: number) => (headers[i] ? `${headers[i]}: ${cell}` : cell)).join(', ');
    const dataTab = dataDaTabela(tabela, data.fetchedAt);
    const dataTexto = dataTab ? ` Data da cotação: ${formatarDataBR(dataTab)}.` : ' A tabela não informa a data da cotação.';

    const priceCell = findPriceCell(linha);
    const anomalyWarning = isPriceAnomalous(productMatch.backendKey, priceCell)
      ? ' ⚠️ Atenção: esse valor está fora da faixa normal esperada — pode ser uma oscilação real forte, ou um erro de leitura da fonte. Confira na tela de Cotações antes de usar pra negociar.'
      : '';

    return {
      answer: `${productMatch.label}${prefixoLocal ? ` ${prefixoLocal}` : ': '}${parts}. ${titulo[0].toUpperCase()}${titulo.slice(1)}, fonte: ${fonte}.${dataTexto}${anomalyWarning} Veja mais detalhes e o comparativo por estado na tela de Cotações.`,
      basedOnRealData: true,
    };
  } catch {
    return {
      answer: `Não consegui buscar a cotação de ${productMatch.label} agora por uma falha de conexão. Tente de novo em instantes, ou confira direto na tela de Cotações.`,
      basedOnRealData: false,
    };
  }
}

/** Máquinas cuja manutenção mais recente pede revisão num horímetro já atingido. */
export function maquinasComRevisaoVencida(machines: Machine[], records: MaintenanceRecord[]): { machine: Machine; proxima: number }[] {
  const out: { machine: Machine; proxima: number }[] = [];
  for (const machine of machines) {
    if (machine.hourMeter == null) continue;
    const ultima = records
      .filter(r => r.machineId === machine.id)
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))[0];
    if (ultima?.nextServiceHourMeter != null && machine.hourMeter >= ultima.nextServiceHourMeter) {
      out.push({ machine, proxima: ultima.nextServiceHourMeter });
    }
  }
  return out;
}

export async function answerRuralQuestion(question: string, ctx: AdvisorContext): Promise<AdvisorAnswer> {
  const q = normalize(question);

  // ---- Preço / cotação de mercado — busca dado real na tela de
  // Cotações antes de responder, nunca inventando número. ----
  const priceAnswer = await tryAnswerPriceQuestion(q, ctx.cidadeReferencia);
  if (priceAnswer) return priceAnswer;

  // ---- Pulverização / vento / clima operacional ----
  if (
    q.includes('pulveriz') || q.includes('aplicar defensivo') || q.includes('aplicacao aerea') ||
    q.includes('aplicacao foliar') || (q.includes('chuva') && (q.includes('hoje') || q.includes('pode')))
  ) {
    if (!ctx.weather) {
      return {
        answer: 'Não tenho o clima de hoje porque não há localização cadastrada. Vá em Propriedades → Editar (GPS ou latitude/longitude) ou use "Detectar localização" no Painel para eu conseguir responder isso.',
        basedOnRealData: false,
      };
    }
    const relevant = ctx.weather.alerts.filter(a => a.type === 'chuva_pulverizacao' || a.type === 'vento_aplicacao_aerea');
    if (relevant.length > 0) {
      return {
        answer: `Hoje não é recomendado pulverizar: ${relevant.map(a => a.message).join(' ')} (previsão: ${ctx.weather.fonte})`,
        basedOnRealData: true,
      };
    }
    const w = ctx.weather;
    // Sem dado de chuva ou vento não dá para dizer que está tudo certo.
    const faltando = [w.precipitationToday == null && 'chuva', w.windSpeedMaxToday == null && 'vento'].filter(Boolean);
    if (faltando.length > 0) {
      return {
        answer: `A previsão de hoje (${w.fonte}) veio sem dado de ${faltando.join(' e ')} — não consigo dizer se dá para pulverizar. Chuva: ${formatarMedida(w.precipitationToday, ' mm')}; vento máximo: ${formatarMedida(w.windSpeedMaxToday, ' km/h')}.`,
        basedOnRealData: false,
      };
    }
    return {
      answer: `Pela previsão de hoje (${w.fonte}), nenhum limite configurado no app foi ultrapassado: ${formatarMedida(w.precipitationToday, ' mm')} de chuva (limite ${RAIN_THRESHOLD_MM} mm), vento máximo de ${formatarMedida(w.windSpeedMaxToday, ' km/h')} (limite ${WIND_THRESHOLD_KMH} km/h)${w.windGustMaxToday != null ? `, rajadas até ${formatarMedida(w.windGustMaxToday, ' km/h')}` : ''}, máxima de ${formatarMedida(w.tempMaxToday, '°C')}. Confira também as condições no local e a bula do produto.`,
      basedOnRealData: true,
    };
  }

  // ---- Estresse térmico / calor animal ----
  if (q.includes('calor') || q.includes('estresse termico') || (q.includes('temperatura') && q.includes('animal'))) {
    if (!ctx.weather) {
      return { answer: 'Não tenho o clima de hoje — cadastre a localização da propriedade em Propriedades para eu poder avisar sobre estresse térmico.', basedOnRealData: false };
    }
    const heatAlert = ctx.weather.alerts.find(a => a.type === 'estresse_termico');
    if (heatAlert) {
      return { answer: heatAlert.message, basedOnRealData: true };
    }
    if (ctx.weather.tempMaxToday == null) {
      return { answer: `A previsão de hoje (${ctx.weather.fonte}) veio sem a temperatura máxima — não consigo avaliar o estresse térmico.`, basedOnRealData: false };
    }
    return {
      answer: `Sem alerta de estresse térmico hoje — máxima prevista de ${formatarMedida(ctx.weather.tempMaxToday, '°C')} (fonte: ${ctx.weather.fonte}).`,
      basedOnRealData: true,
    };
  }

  // ---- Geada ----
  if (q.includes('geada')) {
    if (!ctx.weather) {
      return { answer: 'Não tenho o clima de hoje — cadastre a localização da propriedade para eu poder avisar sobre risco de geada.', basedOnRealData: false };
    }
    const frostAlert = ctx.weather.alerts.find(a => a.type === 'risco_geada');
    if (frostAlert) return { answer: frostAlert.message, basedOnRealData: true };
    if (ctx.weather.tempMinToday == null) {
      return { answer: `A previsão de hoje (${ctx.weather.fonte}) veio sem a temperatura mínima — não consigo avaliar o risco de geada.`, basedOnRealData: false };
    }
    return { answer: `Sem alerta de geada hoje — mínima prevista de ${formatarMedida(ctx.weather.tempMinToday, '°C', 1)} (fonte: ${ctx.weather.fonte}).`, basedOnRealData: true };
  }

  // ---- Clima geral ----
  if (q.includes('clima') || q.includes('tempo') || q.includes('previsao')) {
    if (!ctx.weather) {
      return { answer: 'Não tenho o clima de hoje — cadastre a localização da propriedade ativa em Propriedades para eu conseguir mostrar isso.', basedOnRealData: false };
    }
    const alertText = ctx.weather.alerts.length > 0
      ? ` Alertas: ${ctx.weather.alerts.map(a => a.title).join(', ')}.`
      : ' Nenhum alerta com os dados recebidos.';
    return {
      answer: `Hoje (${ctx.weather.fonte}): mínima ${formatarMedida(ctx.weather.tempMinToday, '°C')}, máxima ${formatarMedida(ctx.weather.tempMaxToday, '°C')}, chuva prevista ${formatarMedida(ctx.weather.precipitationToday, ' mm')}, vento máximo ${formatarMedida(ctx.weather.windSpeedMaxToday, ' km/h')}${ctx.weather.windGustMaxToday != null ? ` (rajadas até ${formatarMedida(ctx.weather.windGustMaxToday, ' km/h')})` : ''}.${alertText}`,
      basedOnRealData: true,
    };
  }

  // ---- Financeiro / saldo ----
  if (
    q.includes('saldo') || q.includes('financeiro') || q.includes('lucro') ||
    q.includes('a pagar') || q.includes('a receber') || q.includes('dinheiro') || q.includes('caixa')
  ) {
    const totalPagar = ctx.accountsPayable.filter(a => a.status !== AccountStatus.PAGO).reduce((s, a) => s + (a.value ?? 0), 0);
    const totalReceber = ctx.accountsReceivable.filter(a => a.status !== AccountStatus.PAGO).reduce((s, a) => s + (a.value ?? 0), 0);
    const saldo = totalReceber - totalPagar;
    return {
      answer: `Você tem ${brl(totalPagar)} a pagar e ${brl(totalReceber)} a receber (contas pendentes). Saldo projetado: ${brl(saldo)}${saldo >= 0 ? ' (positivo)' : ' (negativo, atenção)'}.`,
      basedOnRealData: true,
    };
  }

  // ---- Talhões ----
  if (q.includes('talhao') || q.includes('talhoes')) {
    if (ctx.talhoes.length === 0) {
      return { answer: 'Você ainda não tem nenhum talhão cadastrado. Vá em Agricultura → Talhões para cadastrar.', basedOnRealData: true };
    }
    const ativos = ctx.talhoes.filter(t => t.status === TalhaoStatus.ATIVO);
    const nomes = ativos.map(t => t.name).join(', ') || 'nenhum';
    return {
      answer: `Você tem ${ctx.talhoes.length} talhão(ões) cadastrado(s), sendo ${ativos.length} ativo(s): ${nomes}.`,
      basedOnRealData: true,
    };
  }

  // ---- Reprodução / parto ----
  // Vem antes de "Rebanho": "Alguma vaca próxima do parto?" caía lá
  // (por causa de "vaca") e respondia só a contagem de animais.
  if (q.includes('parto') || q.includes('parir') || q.includes('prenh') || q.includes('gestacao') || /\bcrias?\b/.test(q)) {
    const today = format(new Date(), 'yyyy-MM-dd');
    const upcoming = ctx.reproductionEvents
      .filter(e => e.expectedBirthDate && e.expectedBirthDate >= today)
      .sort((a, b) => (a.expectedBirthDate! < b.expectedBirthDate! ? -1 : 1));
    if (upcoming.length === 0) {
      return { answer: 'Não encontrei nenhuma previsão de parto futura cadastrada. Registre uma cobertura, inseminação ou IATF em Pecuária Profissional → Reprodução para eu calcular isso automaticamente.', basedOnRealData: true };
    }
    const next = upcoming[0];
    const dias = differenceInCalendarDays(dataLocal(next.expectedBirthDate!), new Date());
    return {
      answer: `A próxima com previsão de parto é o animal ${next.animalEarTag}, previsto para ${format(dataLocal(next.expectedBirthDate!), 'dd/MM/yyyy')} (${dias === 0 ? 'hoje' : `em ${dias} dia(s)`}). ${upcoming.length > 1 ? `Tem mais ${upcoming.length - 1} previsão(ões) futura(s).` : ''}`,
      basedOnRealData: true,
    };
  }

  // ---- Rebanho / animais ----
  if (q.includes('animal') || q.includes('rebanho') || q.includes('gado') || q.includes('vaca') || q.includes('boi') || q.includes('lote')) {
    if (ctx.individualAnimals.length === 0) {
      return { answer: 'Você ainda não tem nenhum animal cadastrado individualmente. Vá em Pecuária Profissional → Cadastro Individual.', basedOnRealData: true };
    }
    const ativos = ctx.individualAnimals.filter(a => a.status === 'active');
    return {
      answer: `Você tem ${ctx.individualAnimals.length} animal(is) cadastrado(s) individualmente, sendo ${ativos.length} ativo(s) no rebanho.`,
      basedOnRealData: true,
    };
  }

  // ---- Sanidade / vacina ----
  if (q.includes('vacina') || q.includes('vermifug') || q.includes('sanidade') || q.includes('reforco')) {
    const today = format(new Date(), 'yyyy-MM-dd');
    const upcoming = ctx.healthEvents
      .filter(e => e.nextDoseDate && e.nextDoseDate >= today)
      .sort((a, b) => (a.nextDoseDate! < b.nextDoseDate! ? -1 : 1));
    if (upcoming.length === 0) {
      return { answer: 'Não encontrei nenhum reforço de vacina/vermífugo pendente cadastrado.', basedOnRealData: true };
    }
    const next = upcoming[0];
    return {
      answer: `O próximo reforço é para o animal ${next.animalEarTag} (${next.productName}), em ${format(dataLocal(next.nextDoseDate!), 'dd/MM/yyyy')}. ${upcoming.length > 1 ? `Tem mais ${upcoming.length - 1} pendente(s).` : ''}`,
      basedOnRealData: true,
    };
  }

  // ---- Produção leiteira ----
  if (q.includes('leite') || q.includes('producao leiteira') || q.includes('ordenha')) {
    const currentMonth = format(new Date(), 'yyyy-MM');
    const thisMonth = ctx.milkRecords.filter(r => r.date.startsWith(currentMonth));
    const total = thisMonth.reduce((s, r) => s + r.liters, 0);
    if (thisMonth.length === 0) {
      return { answer: 'Nenhum registro de produção leiteira neste mês ainda. Registre em Pecuária Profissional → Produção Leiteira.', basedOnRealData: true };
    }
    return { answer: `Produção total registrada este mês: ${total.toFixed(1)} litros, em ${thisMonth.length} registro(s).`, basedOnRealData: true };
  }

  // ---- Documentos vencendo ----
  // "car" só como palavra: antes casava com "carrapato", "carne"...
  if (q.includes('documento') || /\bcar\b/.test(q) || q.includes('licenca') || /\bitr\b/.test(q) || /\bccir\b/.test(q)) {
    const today = new Date();
    const expiring = ctx.documents
      .filter(d => d.expirationDate && differenceInCalendarDays(dataLocal(d.expirationDate), today) <= 30)
      .sort((a, b) => (a.expirationDate! < b.expirationDate! ? -1 : 1));
    if (expiring.length === 0) {
      return { answer: `Você tem ${ctx.documents.length} documento(s) cadastrado(s), nenhum vencido nem vencendo nos próximos 30 dias.`, basedOnRealData: true };
    }
    const descrever = (d: FarmDocument) => {
      const venc = dataLocal(d.expirationDate!);
      const dias = differenceInCalendarDays(venc, today);
      const data = format(venc, 'dd/MM/yyyy');
      if (dias < 0) return `${d.title} venceu em ${data}`;
      if (dias === 0) return `${d.title} vence hoje (${data})`;
      return `${d.title} vence em ${data}`;
    };
    return {
      answer: `Atenção: ${expiring.map(descrever).join('; ')}.`,
      basedOnRealData: true,
    };
  }

  // ---- Máquinas / manutenção ----
  if (q.includes('maquina') || q.includes('trator') || q.includes('manutencao') || q.includes('revisao')) {
    if (ctx.machines.length === 0) {
      return { answer: 'Você ainda não tem nenhuma máquina cadastrada. Vá em Máquinas → Cadastro.', basedOnRealData: true };
    }
    // Só a manutenção MAIS RECENTE de cada máquina conta: as antigas já
    // foram feitas (antes, toda revisão antiga aparecia como pendente).
    const pending = maquinasComRevisaoVencida(ctx.machines, ctx.maintenanceRecords);
    if (pending.length === 0) {
      return { answer: `Você tem ${ctx.machines.length} máquina(s) cadastrada(s), nenhuma com revisão vencida pelo horímetro atual (conta só máquinas com horímetro e "próxima revisão" cadastrados).`, basedOnRealData: true };
    }
    return {
      answer: `Atenção: ${pending.length} máquina(s) já passaram do horímetro previsto para a próxima revisão: ${pending.map(p => `${p.machine.name} (horímetro ${p.machine.hourMeter}h, revisão prevista em ${p.proxima}h)`).join('; ')}.`,
      basedOnRealData: true,
    };
  }

  // ---- Estoque ----
  if (q.includes('estoque') || q.includes('insumo') || q.includes('racao') || q.includes('acabando')) {
    const critical = ctx.inventory.filter(i => i.criticalStock != null && i.quantity <= i.criticalStock);
    const low = ctx.inventory.filter(i => i.minStock != null && i.quantity <= i.minStock && !critical.includes(i));
    if (critical.length === 0 && low.length === 0) {
      const comLimite = ctx.inventory.filter(i => i.minStock != null || i.criticalStock != null).length;
      if (ctx.inventory.length === 0) {
        return { answer: 'Não há itens cadastrados no Estoque.', basedOnRealData: true };
      }
      if (comLimite === 0) {
        // Sem limite cadastrado não dá para dizer que o estoque está "ok".
        return { answer: `Há ${ctx.inventory.length} item(ns) no Estoque, mas nenhum tem estoque mínimo ou crítico cadastrado — não consigo dizer se algo está baixo. Preencha esses campos no cadastro do item.`, basedOnRealData: true };
      }
      return { answer: `Dos ${comLimite} item(ns) com estoque mínimo/crítico cadastrado, nenhum está abaixo do limite.${comLimite < ctx.inventory.length ? ` Outros ${ctx.inventory.length - comLimite} item(ns) não têm limite cadastrado.` : ''}`, basedOnRealData: true };
    }
    return {
      answer: `Atenção no estoque: ${critical.map(i => `${i.name} (crítico: ${i.quantity} ${i.unit})`).join(', ')}${critical.length && low.length ? '; ' : ''}${low.map(i => `${i.name} (baixo: ${i.quantity} ${i.unit})`).join(', ')}.`,
      basedOnRealData: true,
    };
  }

  // ---- Não reconheceu a pergunta ----
  return {
    answer:
      'Não entendi bem essa pergunta. Posso responder sobre: preço/cotação (boi gordo, soja, milho, café...), clima/pulverização hoje, risco de geada/calor, saldo financeiro, talhões ativos, quantidade de animais, previsão de parto, vacinas pendentes, produção de leite, documentos vencendo, manutenção de máquinas, ou estoque baixo. Tenta reformular usando um desses temas.',
    basedOnRealData: false,
  };
}
