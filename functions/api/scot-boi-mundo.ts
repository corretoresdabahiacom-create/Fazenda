// Busca a tabela "Boi no Mundo" direto do site oficial da Scot
// Consultoria — comparação internacional real do preço do boi gordo em
// US$/@ entre Brasil, Argentina, Uruguai, Paraguai, Austrália, Irlanda,
// Estados Unidos e CHINA. Diferente da maioria do site (que usa listas,
// não tabelas HTML), essa seção específica vem em <table> de verdade,
// então usamos o mesmo parser testado já usado no Notícias Agrícolas.

import { extrairDataPublicada, candidatosDeData } from './_dataPublicacao';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

interface PaisPreco { pais: string; atual: string; haUmAno: string }

function parseBoiNoMundo(html: string): PaisPreco[] {
  const rows: PaisPreco[] = [];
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
    // Linha esperada: [bandeira/país, valor atual, valor há 1 ano]
    if (cells.length >= 3 && cells[0] && /\d/.test(cells[1]) && !/^pa[ií]s$/i.test(cells[0])) {
      rows.push({ pais: cells[0], atual: cells[1], haUmAno: cells[2] });
    }
  }
  return rows;
}

export const onRequestGet: PagesFunction = async (context) => {
  try {
    const showDebug = new URL(context.request.url).searchParams.has('debug');
    const sourceUrl = 'https://www.scotconsultoria.com.br/';
    const res = await fetch(sourceUrl, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: `Falha ao buscar Scot Consultoria (status ${res.status}).`, sourceUrl }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const html = await res.text();
    const paises = parseBoiNoMundo(html);

    if (paises.length === 0) {
      return new Response(JSON.stringify({ error: 'Tabela "Boi no Mundo" não encontrada na página no momento.', sourceUrl }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      paises,
      unidade: 'US$/@ (15kg)',
      // O comparativo internacional aparecia na tela sem data nenhuma,
      // e o cache de 30 min faz uma leitura antiga continuar sendo
      // servida — conferido em produção: em 22/09 a resposta ainda era
      // a leitura de 20/09. Com a data da fonte (e o aviso de
      // atualidade que já existe), isso fica visível.
      // Âncora obrigatória aqui: esta URL é a HOME do portal, cheia de
      // manchete com data. Sem restringir a busca, a data de uma notícia
      // viraria a data da cotação.
      //
      // A âncora era /boi no mundo/ e NÃO funcionava. Conferido na
      // produção em 22/09/2026, com ?debug=1: a linha da data é
      //
      //     "Atualizado em: 21 de setembro - Preços US$/@"
      //
      // e o diagnóstico (que varre a página inteira) já a lia como
      // 2026-09-21 — mas dataPublicada continuava null, porque essa
      // linha fica fora da janela de 600/2500 caracteres ao redor do
      // título "Boi no Mundo".
      //
      // Agora a âncora é a PRÓPRIA LEGENDA da tabela, que é o texto
      // colado na data. Continua segura contra manchete de notícia
      // porque exige "atualizado em" E a unidade em dólar na MESMA
      // linha — combinação que só a legenda da tabela tem.
      dataPublicada: extrairDataPublicada(html, { ancora: /atualizad[oa]\s+em[^\n]{0,80}US\$/i }),
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? { candidatosDeData: candidatosDeData(html) } : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': showDebug ? 'no-store' : 'public, max-age=1800' },
    });
  } catch (error: any) {
    console.error('scot-boi-mundo error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar Boi no Mundo: ' + (error.message || String(error)) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
