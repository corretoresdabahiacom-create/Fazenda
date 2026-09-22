/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Funções puras de detecção de alerta (seção 27), extraídas do
// componente AlertasCotacoes.tsx pra poderem ser testadas isoladamente,
// sem precisar simular React nem Firebase.

export interface SimpleQuote {
  source: string;
  // Nome do produto como a fonte publica. Duas variedades do mesmo
  // produto (café arábica e conilon, por exemplo) chegam com o mesmo
  // productId mas rótulos diferentes — e NÃO podem ser comparadas.
  productLabel?: string | null;
  // Rótulo que não é lugar, hoje o vencimento do contrato futuro
  // ("Setembro/2026"). Dois vencimentos diferentes da B3 são preços de
  // coisas diferentes, não fontes discordando.
  referenceLabel?: string | null;
  price: number | null;
  currency: 'BRL' | 'USD';
  // Praça a que o preço se refere. Duas praças diferentes do mesmo
  // produto NÃO são duas fontes discordando — ver comentário no
  // agrupamento de detectDivergence.
  marketPlace?: string | null;
  fetchedAt?: string;
  // Data em que a FONTE publicou o preço (ISO "AAAA-MM-DD"), diferente
  // de fetchedAt (quando o app buscou). Item 5 da auditoria externa.
  date?: string | null;
  priceType?: string;
  unit?: string;
}

export interface DivergenceResult {
  hasDivergence: boolean;
  maisAlta?: { source: string; price: number; date?: string | null };
  maisBaixa?: { source: string; price: number; date?: string | null };
  percentualDiferenca?: number;
  // ITEM 8: false quando os dois extremos comparados NÃO são do mesmo
  // dia. Nesse caso parte da diferença é só o tempo que passou entre uma
  // publicação e outra — não fontes discordando sobre o mesmo mercado.
  // Quem exibe o alerta precisa dizer isso pro usuário.
  mesmaData?: boolean;
  diferencaEmDias?: number | null;
}

// Compara preços em BRL de múltiplas fontes pro mesmo produto — alerta
// quando a diferença entre a maior e a menor passa de 10%. Ignora
// entradas com moeda diferente (não faz sentido comparar USD com BRL
// diretamente), entradas sem preço, e — importante — só compara
// cotações do MESMO tipo (ex: só "à vista" com "à vista"). Preço futuro
// e preço à vista são coisas diferentes por natureza, não uma
// "divergência" entre fontes; misturar os dois gerava alertas falsos
// (bug real reportado em produção).
export function detectDivergence(quotes: SimpleQuote[]): DivergenceResult {
  const candidatos = quotes.filter(q => q.currency === 'BRL' && q.price != null && q.price > 0);
  // Agrupa por tipo de preço E unidade, e só compara dentro do mesmo
  // grupo. Cotação sem tipo fica num grupo PRÓPRIO ("sem_tipo") — antes
  // caía junto com "indicador", o que poderia reintroduzir o alerta falso
  // futuro x à vista assim que surgisse uma fonte sem priceType. A
  // unidade também separa: R$/@ contra R$/saca não é divergência.
  const unidadeNorm = (u?: string) => String(u || '').toLowerCase().replace(/\s+/g, '');
  // A PRAÇA também entra na chave. Sem isso, ao passar a exibir o
  // mercado físico por praça (auditoria de cobertura por estado), o
  // alerta voltaria a disparar falso: no dia 18/09 a soja ia de
  // R$ 134,50 em Canarana/MT a R$ 163,00 no Porto de Paranaguá — 21%
  // de diferença que é porto contra interior, não fonte discordando de
  // fonte. Cotação sem praça (indicador nacional) continua comparada
  // com as outras nacionais, que é o caso que o alerta existe pra pegar.
  const escopo = (q: SimpleQuote) => (q.marketPlace ? `praca:${String(q.marketPlace).toLowerCase()}` : 'nacional');
  // O RÓTULO DO PRODUTO também entra na chave. Caso real visto em
  // produção (22/09/2026, tela de Cotações do café): o alerta dizia
  // "Divergência entre fontes: Cepea/Esalq (R$ 1534.23) vs. Cepea/Esalq
  // (R$ 957.72)". São o café arábica e o conilon — dois produtos
  // diferentes, publicados pela mesma fonte, no mesmo dia, na mesma
  // unidade. Comparar os dois e chamar de divergência é inventar um
  // problema que não existe, justamente na tela cuja credibilidade esta
  // auditoria inteira está tentando reconstruir.
  //
  // O vencimento do contrato futuro entra pelo mesmo motivo: a B3
  // publica vários vencimentos do boi gordo de uma vez, e a diferença
  // entre o primeiro e o último passa fácil de 10%.
  const rotulo = (q: SimpleQuote) => String(q.productLabel || '').trim().toLowerCase();
  const vencimento = (q: SimpleQuote) => String(q.referenceLabel || '').trim().toLowerCase();
  const grupos = new Map<string, SimpleQuote[]>();
  for (const q of candidatos) {
    const chave = `${q.priceType || 'sem_tipo'}|${unidadeNorm(q.unit)}|${escopo(q)}|${rotulo(q)}|${vencimento(q)}`;
    if (!grupos.has(chave)) grupos.set(chave, []);
    grupos.get(chave)!.push(q);
  }
  // Prioriza "indicador", depois "a_vista", depois qualquer outro — mas
  // só grupos com 2+ cotações (antes um grupo "indicador" com 1 item só
  // escondia um grupo "a_vista" com várias).
  const ordem = (chave: string) => (chave.startsWith('indicador|') ? 0 : chave.startsWith('a_vista|') ? 1 : 2);
  // Grupo nacional na frente: divergência entre indicadores nacionais é
  // o que interessa; entre duas leituras da mesma praça, também vale.

  const precosBRL = [...grupos.entries()]
    .filter(([, g]) => g.length >= 2)
    .sort((a, b) => ordem(a[0]) - ordem(b[0]))[0]?.[1] || [];
  if (precosBRL.length < 2) return { hasDivergence: false };

  const valores = precosBRL.map(p => p.price as number);
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  if (min <= 0) return { hasDivergence: false };

  const percentualDiferenca = (max - min) / min;
  if (percentualDiferenca <= 0.1) return { hasDivergence: false };

  const maisAltaQuote = precosBRL.find(p => p.price === max)!;
  const maisBaixaQuote = precosBRL.find(p => p.price === min)!;

  // "Divergência ENTRE FONTES" só existe se forem duas fontes. Quando os
  // dois extremos vêm da mesma, o que se está comparando é outra coisa —
  // duas leituras, duas variedades, dois vencimentos — e o alerta estaria
  // afirmando algo falso sobre a própria mensagem que exibe. Visto em
  // produção: "Cepea/Esalq vs. Cepea/Esalq".
  //
  // Isto é uma rede de segurança além do agrupamento acima: mesmo que
  // surja amanhã uma distinção que a chave ainda não conhece, o alerta
  // não acusa a fonte de discordar de si mesma.
  if (mesmaFonte(maisAltaQuote.source, maisBaixaQuote.source)) return { hasDivergence: false };

  // Item 8: só dá pra chamar de "divergência entre fontes" se as duas
  // forem do mesmo dia. Caso real de produção: Cepea de 18/09 contra
  // Datagro de 17/09 — a diferença entre elas inclui um dia inteiro de
  // mercado. Quando não dá pra saber (alguma fonte não publica data),
  // mesmaData fica indefinido e o alerta não afirma nada.
  const dataAlta = ehDataIso(maisAltaQuote.date) ? maisAltaQuote.date! : null;
  const dataBaixa = ehDataIso(maisBaixaQuote.date) ? maisBaixaQuote.date! : null;
  const diferencaEmDias = dataAlta && dataBaixa
    ? Math.abs(Math.round((Date.parse(dataAlta) - Date.parse(dataBaixa)) / 86400000))
    : null;

  return {
    hasDivergence: true,
    maisAlta: { source: maisAltaQuote.source, price: max, date: dataAlta },
    maisBaixa: { source: maisBaixaQuote.source, price: min, date: dataBaixa },
    percentualDiferenca,
    mesmaData: diferencaEmDias === null ? undefined : diferencaEmDias === 0,
    diferencaEmDias,
  };
}

function mesmaFonte(a: string, b: string): boolean {
  return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
}

function ehDataIso(d: unknown): boolean {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
}

// ITEM 5 da auditoria externa: o alerta de "cotação desatualizada" usava
// isStale(fetchedAt) — e fetchedAt é sempre o instante da busca, que por
// definição acabou de acontecer. Ou seja: o alerta NUNCA disparava, nem
// quando a fonte estava dias parada, passando uma falsa sensação de
// dado fresco. Esta função olha a data que a FONTE publicou.
//
// Limite em dias (não horas): as fontes de cotação agropecuária publicam
// uma vez por dia útil, então 3 dias já pega fim de semana + feriado sem
// alarme falso toda segunda-feira.
export function isCotacaoDefasada(date: string | null | undefined, limiteDias = 3, agora?: string): boolean | null {
  if (!ehDataIso(date)) return null;   // sem data: não afirma nada
  const base = agora ? new Date(agora) : new Date();
  if (isNaN(base.getTime())) return null;
  // Dia do calendário no Brasil (UTC-3), mesma conta usada em
  // src/lib/dataCotacao.ts e em functions/api/_marketQuote.ts.
  const hoje = new Date(base.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const dias = Math.round((Date.parse(hoje) - Date.parse(date as string)) / 86400000);
  return dias > limiteDias;
}

// Verifica se uma cotação está desatualizada (mais de N horas desde a
// busca). Retorna null se não houver fetchedAt pra checar (não assume
// desatualizado por falta de dado — só quando consegue calcular de
// verdade).
export function isStale(fetchedAt: string | undefined, limiteHoras = 48): boolean | null {
  if (!fetchedAt) return null;
  const data = new Date(fetchedAt);
  if (isNaN(data.getTime())) return null;
  const horasAtras = (Date.now() - data.getTime()) / (1000 * 60 * 60);
  return horasAtras > limiteHoras;
}

// Verifica se o preço atual atingiu ou passou de um alvo definido pelo
// usuário. Nunca dispara se faltar preço ou alvo válido.
export function checkTargetReached(precoAtual: number | null, alvo: number | null): boolean {
  if (precoAtual == null || alvo == null || precoAtual <= 0 || alvo <= 0) return false;
  return precoAtual >= alvo;
}
