// Extração da DATA DE PUBLICAÇÃO declarada por uma página de cotação.
//
// POR QUE ISSO EXISTE: auditoria de fontes de 22/09/2026. O app passou a
// mostrar a data de cada preço (e a avisar quando as fontes estão
// defasadas entre si), mas quatro adapters nunca capturaram data
// nenhuma — IEA-SP, Incaper, TradingEconomics e Scot "Boi no Mundo" —
// então a tela dizia "não informada pela fonte" para eles. Conferido na
// produção do mesmo dia: o comparativo internacional estava sendo
// servido com dados lidos em 20/09 sem nada na tela indicando isso.
//
// "Não informada" é honesto quando a fonte realmente não publica data;
// vira omissão quando ela publica e o app não lê. Este módulo lê.
//
// PRINCÍPIO: nunca devolve uma data que não esteja ANUNCIADA por um
// marcador explícito na página ("Atualizado em", "Updated", "Data de
// referência"...). Uma data solta no meio do HTML pode ser de notícia,
// rodapé, direitos autorais ou agenda de evento — na dúvida, devolve
// null e a tela diz que a fonte não informou.

const MESES_PT: Record<string, number> = {
  janeiro: 1, fevereiro: 2, março: 3, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6, jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

const MESES_EN: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

// Marcadores que anunciam a data do DADO. Inclui inglês porque a
// TradingEconomics é em inglês.
//
// ENXUGADO DEPOIS DE UMA REVISÃO QUE ACHOU FALSO POSITIVO REAL: a
// primeira versão aceitava "preços de", "boletim de", "referência:" e
// um "updated" solto. Numa home de notícias — que é exatamente o que o
// adapter do "Boi no Mundo" lê (scotconsultoria.com.br) — a manchete
// "Preços de reposição seguem firmes (15/08/2026)" casava o marcador e,
// como a busca ia de cima pra baixo e parava no primeiro, a data da
// MANCHETE virava a data da cotação. Agora os marcadores exigem a
// palavra de atualização de verdade.
const MARCADOR_RE = new RegExp(
  [
    'atualizad[oa]s?\\s+(?:em|at[ée])',
    'atualiza[çc][ãa]o\\s*(?:em|de|:)',
    '[úu]ltima\\s+atualiza[çc][ãa]o',
    'data\\s+(?:de\\s+refer[êe]ncia|da\\s+cota[çc][ãa]o|do\\s+levantamento|base)',
    'pre[çc]os?\\s+do\\s+dia',
    'pre[çc]os?\\s+referentes?\\s+a',
    'cota[çc][õo]es\\s+(?:de|do\\s+dia)',
    'valores\\s+do\\s+dia',
    'last\\s+updated?',
    'updated\\s+(?:on|at)\\b',
  ].join('|'),
  'i',
);

// Janela de plausibilidade: uma "data de cotação" no futuro ou de anos
// atrás não é data de cotação — é rótulo de contrato ("Oct 2027"),
// rodapé de direitos autorais ou notícia velha. Fora da janela, devolve
// null e a tela diz que a fonte não informou.
const DIAS_PARA_TRAS = 400;   // cobre fonte que atualiza por safra/ano
const DIAS_PARA_FRENTE = 2;   // fuso e publicação adiantada

function dentroDaJanela(isoData: string, referencia?: string | null): boolean {
  const base = referencia ? Date.parse(referencia) : Date.now();
  if (!isFinite(base)) return true;
  const dias = (Date.parse(isoData) - base) / 86400000;
  return dias <= DIAS_PARA_FRENTE && dias >= -DIAS_PARA_TRAS;
}

function iso(ano: number, mes: number, dia: number): string | null {
  if (!(mes >= 1 && mes <= 12) || !(dia >= 1 && dia <= 31)) return null;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

/** Acha uma data em qualquer formato usado pelas fontes, dentro de um texto curto. */
export function acharData(texto: string, agora?: string | null): string | null {
  const t = String(texto || '');

  const ddmmyyyy = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (ddmmyyyy) return iso(Number(ddmmyyyy[3]), Number(ddmmyyyy[2]), Number(ddmmyyyy[1]));

  const ddmmyy = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{2})(?!\d)/);
  if (ddmmyy) return iso(2000 + Number(ddmmyy[3]), Number(ddmmyy[2]), Number(ddmmyy[1]));

  const isoDireto = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (isoDireto) return iso(Number(isoDireto[1]), Number(isoDireto[2]), Number(isoDireto[3]));

  // "18 de setembro de 2026" / "18 de set de 2026"
  const ptDiaPrimeiro = t.match(/(\d{1,2})\s*(?:de\s+)?([a-zà-ÿ]{3,9})\.?\s*(?:de\s+)?(\d{4})/i);
  if (ptDiaPrimeiro) {
    const mes = MESES_PT[ptDiaPrimeiro[2].toLowerCase()];
    if (mes) return iso(Number(ptDiaPrimeiro[3]), mes, Number(ptDiaPrimeiro[1]));
  }

  // "setembro 18, 2026" / "September 18, 2026" / "Sep 18 2026" e
  // "September 21 of 2026" — a TradingEconomics escreve o ano com "of"
  // no meio ("was last updated on September 21 of 2026").
  const mesPrimeiro = t.match(/([a-zà-ÿ]{3,9})\.?\s+(\d{1,2})(?:\s*,)?\s*(?:of\s+|de\s+)?(\d{4})/i);
  if (mesPrimeiro) {
    const nome = mesPrimeiro[1].toLowerCase();
    const mes = MESES_PT[nome] ?? MESES_EN[nome];
    if (mes) return iso(Number(mesPrimeiro[3]), mes, Number(mesPrimeiro[2]));
  }

  // "21 de setembro" — DIA E MÊS, SEM ANO.
  //
  // Conferido na produção em 22/09/2026: /api/scot-boi-mundo?debug=1
  // devolveu dataPublicada null e, no diagnóstico, a linha
  // "Atualizado em: 21 de setembro - Preços US$/@". O marcador era
  // reconhecido; o que falhava era a data, porque todos os formatos
  // acima exigem ano de 4 dígitos. Resultado: o comparativo
  // internacional aparecia como "data não informada pela fonte" quando
  // a fonte informa, sim.
  //
  // Exige o "de" entre dia e mês (é como se escreve em português) pra
  // não casar qualquer número seguido de palavra. Vem por último, então
  // nunca atropela um formato com ano explícito.
  const ptSemAno = t.match(/(\d{1,2})\s+de\s+([a-zà-ÿ]{3,9})\.?(?!\s*(?:de\s+)?\d{4})/i);
  if (ptSemAno) {
    const mes = MESES_PT[ptSemAno[2].toLowerCase()];
    if (mes) return anoProvavel(Number(ptSemAno[1]), mes, agora);
  }

  return null;
}

/**
 * Completa o ano de uma data que veio só com dia e mês.
 *
 * Usa o ano corrente; se isso jogar a data pra frente do dia de hoje
 * (além da folga de fuso), é porque a publicação é do ano passado — caso
 * de uma página lida em janeiro mostrando "28 de dezembro". Nunca devolve
 * data no futuro, que numa cotação seria sempre erro.
 */
function anoProvavel(dia: number, mes: number, agora?: string | null): string | null {
  const base = agora ? new Date(agora) : new Date();
  if (isNaN(base.getTime())) return null;
  const hoje = new Date(base.getTime() - 3 * 3600 * 1000); // dia no Brasil (UTC-3)
  const anoAtual = hoje.getUTCFullYear();

  const comAnoAtual = iso(anoAtual, mes, dia);
  if (comAnoAtual && dentroDaJanela(comAnoAtual, agora)) return comAnoAtual;

  const comAnoPassado = iso(anoAtual - 1, mes, dia);
  if (comAnoPassado && dentroDaJanela(comAnoPassado, agora)) return comAnoPassado;

  return null; // 29 de fevereiro fora de ano bissexto, por exemplo
}

function textoLimpo(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/g, ' ')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n');
}

/**
 * Data de publicação anunciada pela página, em ISO "AAAA-MM-DD".
 * Procura um marcador ("Atualizado em", "Updated"...) e aceita a data
 * que estiver na mesma linha ou nas duas seguintes — layout real da
 * AIBA, onde o rótulo e a data ficam em linhas separadas.
 * Devolve null quando não há marcador: preferimos "não informada" a uma
 * data adivinhada.
 */
export function extrairDataPublicada(
  html: string,
  opcoes: { ancora?: RegExp; agora?: string | null } = {},
): string | null {
  let texto = textoLimpo(html);

  // ÂNCORA: quando a página tem muito conteúdo que não é cotação (home
  // de portal, menu de notícias), o adapter informa um trecho de texto
  // que identifica a tabela — a busca então acontece só ao redor dela,
  // em vez de na página inteira.
  if (opcoes.ancora) {
    const m = texto.match(opcoes.ancora);
    if (m && m.index != null) {
      const de = Math.max(0, m.index - 600);
      texto = texto.slice(de, m.index + 2500);
    }
  }

  const linhas = texto.split('\n');
  const candidatas: string[] = [];
  for (let i = 0; i < linhas.length; i++) {
    if (!MARCADOR_RE.test(linhas[i])) continue;
    for (let j = i; j <= i + 2 && j < linhas.length; j++) {
      const data = acharData(linhas[j], opcoes.agora);
      if (data && dentroDaJanela(data, opcoes.agora)) { candidatas.push(data); break; }
    }
  }
  if (candidatas.length === 0) return null;
  // Havendo mais de um marcador na página, a cotação é a mais recente —
  // um bloco antigo ("atualizado em" de um boletim arquivado) não pode
  // ganhar do bloco do dia só por aparecer antes no HTML.
  return candidatas.sort()[candidatas.length - 1];
}

/**
 * Modo diagnóstico: devolve as linhas da página que contêm um marcador
 * de data ou uma data reconhecível, com a linha seguinte. Serve pra
 * conferir o layout real de uma fonte que não conseguimos inspecionar
 * de fora do ambiente da Function — foi assim que a data da AIBA foi
 * resolvida, com evidência em vez de suposição.
 */
export function candidatosDeData(html: string, limite = 15, agora?: string | null): { linha: number; texto: string; proxima: string; dataLida: string | null }[] {
  const linhas = textoLimpo(html).split('\n');
  const achados: { linha: number; texto: string; proxima: string; dataLida: string | null }[] = [];
  for (let i = 0; i < linhas.length && achados.length < limite; i++) {
    const temMarcador = MARCADOR_RE.test(linhas[i]);
    const temData = !!acharData(linhas[i], agora);
    if (!temMarcador && !temData) continue;
    const proxima = linhas[i + 1] || '';
    achados.push({
      linha: i,
      texto: linhas[i].slice(0, 160),
      proxima: proxima.slice(0, 160),
      dataLida: acharData(linhas[i], agora) || acharData(proxima, agora),
    });
  }
  return achados;
}
