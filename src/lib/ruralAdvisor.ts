/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Consultor Rural baseado em regras — sem nenhuma chamada a API de IA
// externa. Reconhece um conjunto de perguntas comuns por palavra-chave e
// responde com os dados reais já cadastrados no sistema. 100% gratuito,
// instantâneo, e nunca depende de nenhuma chave de API configurada.

import { dataLocal } from './datas';
import { WeatherSnapshot } from './weatherRules';
import {
  AccountPayable, AccountReceivable, Talhao, IndividualAnimal, TalhaoStatus, AccountStatus,
  ReproductionEvent, HealthEvent, MilkProductionRecord, FarmDocument, Machine, MaintenanceRecord,
  InventoryItem,
} from '../types';
import { differenceInCalendarDays, format } from 'date-fns';
import { isPriceAnomalous, findPriceCell } from './priceSanity';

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
}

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
const PRICE_PRODUCT_KEYWORDS: { pattern: RegExp; backendKey: string; label: string }[] = [
  { pattern: /\bboi\s*gordo\b|\bboi\b(?!\s*no\s*mundo)/i, backendKey: 'boi_gordo', label: 'Boi Gordo' },
  { pattern: /\bvaca\s*gorda\b|\bvaca\b/i, backendKey: 'boi_gordo', label: 'Vaca' },
  { pattern: /\bnovilh[ao]\b/i, backendKey: 'boi_gordo', label: 'Novilha' },
  { pattern: /\bgarrote\b|\bnovilho\b/i, backendKey: 'boi_gordo', label: 'Novilho/Garrote' },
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
  const match = q.match(/\b(?:em|na|no)\s+([a-zà-ú çãõéê\s]{3,30})$/i) || q.match(/\b(?:em|na|no)\s+([a-zà-ú çãõéê]{3,25})\b/i);
  return match ? match[1].trim() : null;
}

async function tryAnswerPriceQuestion(q: string, originalQuestion: string): Promise<AdvisorAnswer | null> {
  if (!isPriceQuestion(q)) return null;
  const productMatch = PRICE_PRODUCT_KEYWORDS.find(p => p.pattern.test(q));
  if (!productMatch) return null;

  try {
    const res = await fetch(`/api/cotacoes?produto=${productMatch.backendKey}`);
    const data = await res.json();
    if (data.error || !data.tables?.length) {
      return {
        answer: `Não consegui buscar a cotação de ${productMatch.label} agora — a fonte de dados pode estar temporariamente indisponível. Você pode conferir direto na tela de Cotações.`,
        basedOnRealData: false,
      };
    }

    const atualTable = data.tables.find((t: any) => !/pregão|futuro|vencimento/i.test(t.heading));
    if (!atualTable) {
      return {
        answer: `Encontrei dados de ${productMatch.label}, mas não um preço de mercado atual específico agora. Veja a tela de Cotações para o detalhe completo.`,
        basedOnRealData: false,
      };
    }

    const location = extractLocation(q);
    let displayRow = atualTable.rows[1];
    let foundLocation = false;
    if (location) {
      const term = normalize(location);
      const match = atualTable.rows.slice(1).find((r: string[]) => r.some(c => normalize(c).includes(term)));
      if (match) { displayRow = match; foundLocation = true; }
    }

    if (!displayRow) return null;
    const headers = atualTable.rows[0] || [];
    const parts = displayRow.map((cell: string, i: number) => `${headers[i] || ''}: ${cell}`).join(', ');

    const localeText = location
      ? (foundLocation ? ` em ${location}` : ` (não achei dado específico de "${location}", mostrando o geral)`)
      : '';

    const priceCell = findPriceCell(displayRow);
    const anomalyWarning = isPriceAnomalous(productMatch.backendKey, priceCell)
      ? ' ⚠️ Atenção: esse valor está fora da faixa normal esperada — pode ser uma oscilação real forte, ou um erro de leitura da fonte. Confira na tela de Cotações antes de usar pra negociar.'
      : '';

    return {
      answer: `${productMatch.label}${localeText}: ${parts}. Fonte: ${atualTable.source || 'Notícias Agrícolas'}, dado buscado agora.${anomalyWarning} Veja mais detalhes e o comparativo por estado na tela de Cotações.`,
      basedOnRealData: true,
    };
  } catch {
    return {
      answer: `Não consegui buscar a cotação de ${productMatch.label} agora por uma falha de conexão. Tente de novo em instantes, ou confira direto na tela de Cotações.`,
      basedOnRealData: false,
    };
  }
}

export async function answerRuralQuestion(question: string, ctx: AdvisorContext): Promise<AdvisorAnswer> {
  const q = normalize(question);

  // ---- Preço / cotação de mercado — busca dado real na tela de
  // Cotações antes de responder, nunca inventando número. ----
  const priceAnswer = await tryAnswerPriceQuestion(q, question);
  if (priceAnswer) return priceAnswer;

  // ---- Pulverização / vento / clima operacional ----
  if (
    q.includes('pulveriz') || q.includes('aplicar defensivo') || q.includes('aplicacao aerea') ||
    q.includes('aplicacao foliar') || (q.includes('chuva') && (q.includes('hoje') || q.includes('pode')))
  ) {
    if (!ctx.weather) {
      return {
        answer: 'Não tenho o clima de hoje porque a propriedade ativa ainda não tem localização cadastrada. Vá em Propriedades → editar → "Usar minha localização atual" para eu conseguir responder isso.',
        basedOnRealData: false,
      };
    }
    const relevant = ctx.weather.alerts.filter(a => a.type === 'chuva_pulverizacao' || a.type === 'vento_aplicacao_aerea');
    if (relevant.length > 0) {
      return {
        answer: `Hoje não é recomendado pulverizar: ${relevant.map(a => a.message).join(' ')}`,
        basedOnRealData: true,
      };
    }
    return {
      answer: `Hoje o clima está favorável para pulverização: máxima de ${ctx.weather.tempMaxToday.toFixed(0)}°C, ${ctx.weather.precipitationToday.toFixed(0)}mm de chuva prevista, ventos até ${ctx.weather.windSpeedMaxToday.toFixed(0)}km/h — dentro dos limites seguros.`,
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
    return {
      answer: `Sem risco de estresse térmico hoje — máxima prevista de ${ctx.weather.tempMaxToday.toFixed(0)}°C.`,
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
    return { answer: `Sem risco de geada hoje — mínima prevista de ${ctx.weather.tempMinToday.toFixed(1)}°C.`, basedOnRealData: true };
  }

  // ---- Clima geral ----
  if (q.includes('clima') || q.includes('tempo') || q.includes('previsao')) {
    if (!ctx.weather) {
      return { answer: 'Não tenho o clima de hoje — cadastre a localização da propriedade ativa em Propriedades para eu conseguir mostrar isso.', basedOnRealData: false };
    }
    const alertText = ctx.weather.alerts.length > 0
      ? ` Alertas: ${ctx.weather.alerts.map(a => a.title).join(', ')}.`
      : ' Sem alertas hoje.';
    return {
      answer: `Hoje: mínima ${ctx.weather.tempMinToday.toFixed(0)}°C, máxima ${ctx.weather.tempMaxToday.toFixed(0)}°C, ${ctx.weather.precipitationToday.toFixed(0)}mm de chuva prevista, ventos até ${ctx.weather.windSpeedMaxToday.toFixed(0)}km/h.${alertText}`,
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
      answer: `Você tem R$ ${totalPagar.toFixed(2)} a pagar e R$ ${totalReceber.toFixed(2)} a receber (contas pendentes). Saldo projetado: R$ ${saldo.toFixed(2)}${saldo >= 0 ? ' (positivo)' : ' (negativo, atenção)'}.`,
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

  // ---- Reprodução / parto ----
  if (q.includes('parto') || q.includes('prenh') || q.includes('gestacao') || q.includes('cria')) {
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
      answer: `A próxima com previsão de parto é o animal ${next.animalEarTag}, previsto para ${format(dataLocal(next.expectedBirthDate!), 'dd/MM/yyyy')} (em ${dias} dias). ${upcoming.length > 1 ? `Tem mais ${upcoming.length - 1} previsão(ões) futura(s).` : ''}`,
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
  if (q.includes('documento') || q.includes('car') || q.includes('licenca') || q.includes('itr') || q.includes('ccir')) {
    const today = new Date();
    const expiring = ctx.documents.filter(d => d.expirationDate && differenceInCalendarDays(dataLocal(d.expirationDate), today) <= 30);
    if (expiring.length === 0) {
      return { answer: `Você tem ${ctx.documents.length} documento(s) cadastrado(s), nenhum vencendo nos próximos 30 dias.`, basedOnRealData: true };
    }
    return {
      answer: `Atenção: ${expiring.map(d => `${d.title} vence em ${format(dataLocal(d.expirationDate!), 'dd/MM/yyyy')}`).join('; ')}.`,
      basedOnRealData: true,
    };
  }

  // ---- Máquinas / manutenção ----
  if (q.includes('maquina') || q.includes('trator') || q.includes('manutencao') || q.includes('revisao')) {
    if (ctx.machines.length === 0) {
      return { answer: 'Você ainda não tem nenhuma máquina cadastrada. Vá em Máquinas → Cadastro.', basedOnRealData: true };
    }
    const pending = ctx.maintenanceRecords.filter(m => {
      const machine = ctx.machines.find(mm => mm.id === m.machineId);
      return machine?.hourMeter != null && m.nextServiceHourMeter != null && machine.hourMeter >= m.nextServiceHourMeter;
    });
    if (pending.length === 0) {
      return { answer: `Você tem ${ctx.machines.length} máquina(s) cadastrada(s), nenhuma com manutenção pendente pelo horímetro atual.`, basedOnRealData: true };
    }
    return { answer: `Atenção: ${pending.length} máquina(s) já passaram do horímetro previsto para a próxima revisão.`, basedOnRealData: true };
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
      'Não entendi bem essa pergunta. Posso responder sobre: clima/pulverização hoje, risco de geada/calor, saldo financeiro, talhões ativos, quantidade de animais, previsão de parto, vacinas pendentes, produção de leite, documentos vencendo, manutenção de máquinas, ou estoque baixo. Tenta reformular usando um desses temas.',
    basedOnRealData: false,
  };
}
