// Busca preços reais e oficiais do Incaper — Instituto Capixaba de
// Pesquisa, Assistência Técnica e Extensão Rural, órgão do Governo do
// Espírito Santo (site .gov.br).
//
// ESCOPO GEOGRÁFICO: cobre exclusivamente o Estado do Espírito Santo.
// A tabela "Preço recebido pelo produtor" traz Boi Gordo Castrado, Boi
// Gordo Inteiro e Vaca Gorda, com valores mínimo/médio/máximo, coletados
// diariamente junto a frigoríficos com sede em Vitória/ES.

import { extrairDataPublicada, candidatosDeData, acharData } from './_dataPublicacao';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

interface IncaperRow { produto: string; minimo: string; medio: string; maximo: string }

// CONFERIDO NA PÁGINA REAL (22/09/2026): o Incaper publica a data da
// coleta DENTRO DO CABEÇALHO da tabela — a linha é
// "Preço recebido pelo produtor | 18/09/2026" — e não escreve
// "Atualizado em" em lugar nenhum. Por isso o extrator genérico de
// data (que exige um marcador desse tipo) devolvia null e a tela dizia
// "data não informada pela fonte" para uma fonte que informa a data.
// A leitura aqui é ancorada na MESMA tabela de onde saem os preços.
export function parsePrecos(html: string): { rows: IncaperRow[]; dataDoCabecalho: string | null } {
  const rows: IncaperRow[] = [];
  let dataDoCabecalho: string | null = null;
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(html)) !== null) {
    const cells: string[] = [];
    let cellMatch: RegExpExecArray | null;
    cellRe.lastIndex = 0;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      cells.push(stripTags(cellMatch[1]));
    }

    // Cabeçalho da tabela de preços: é dali que sai a data da coleta.
    if (!dataDoCabecalho && cells.some(c => /pre[çc]o\s+recebido/i.test(c))) {
      dataDoCabecalho = acharData(cells.join(' '));
    }

    // Linha de preço de verdade: a segunda célula tem que PARECER
    // preço. O critério antigo era "tem algum dígito", e com isso a
    // própria linha de cabeçalho — "Preço recebido pelo produtor |
    // 18/09/2026" — entrava na lista como se fosse um produto, com a
    // data no lugar do preço mínimo.
    const pareceValor = (c: string) => /\d+,\d{2}/.test(c) || (/r\$/i.test(c) && /\d/.test(c));
    const ehData = (c: string) => /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(c);
    if (cells.length >= 4 && cells[0] && pareceValor(cells[1] || '') && !ehData(cells[1] || '')
        && !/m[ií]nimo/i.test(cells[1]) && !/pre[çc]o\s+recebido/i.test(cells[0])) {
      rows.push({ produto: cells[0], minimo: cells[1], medio: cells[2], maximo: cells[3] });
    }
  }
  return { rows, dataDoCabecalho };
}

export const onRequestGet: PagesFunction = async (context) => {
    const showDebug = new URL(context.request.url).searchParams.has('debug');
  try {
    const sourceUrl = 'https://incaper.es.gov.br/mercado-agricola';
    const res = await fetch(sourceUrl, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: `Falha ao buscar Incaper-ES (status ${res.status}).`, sourceUrl }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const html = await res.text();
    const { rows: precos, dataDoCabecalho } = parsePrecos(html);

    if (precos.length === 0) {
      return new Response(JSON.stringify({ error: 'Tabela de preços do Incaper-ES não encontrada no momento.', sourceUrl }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      precos,
      // Data do levantamento publicada pelo próprio Incaper.
      // Primeiro a data do cabeçalho da própria tabela (layout real);
      // o extrator por marcador fica como reserva.
      dataPublicada: dataDoCabecalho || extrairDataPublicada(html, { ancora: /pre[çc]o\s+recebido/i }),
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? { candidatosDeData: candidatosDeData(html) } : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' },
    });
  } catch (error: any) {
    console.error('incaper-es error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar Incaper-ES: ' + (error.message || String(error)) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
