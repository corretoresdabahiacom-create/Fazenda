// Busca cotações reais de produtos agropecuários (à vista/CEPEA, futuro/B3
// e preços regionais) a partir do noticiasagricolas.com.br — que consolida
// dados de CEPEA/ESALQ, B3, Scot Consultoria, Datagro e IMEA em tabelas
// públicas na própria página.
//
// Técnica: busca o HTML bruto (texto, não streaming) e usa expressões
// regulares testadas para achar cada <table> e, olhando pro texto logo
// antes dela, capturar o título mais próximo (h1-h6, <strong> ou <b>) —
// sem presumir uma tag fixa, o que se mostrou frágil numa tentativa
// anterior. A lógica foi validada previamente contra um HTML de exemplo.

const PRODUCT_SLUGS: Record<string, string> = {
  boi_gordo: 'boi-gordo',
  cafe: 'cafe',
  algodao: 'algodao',
  soja: 'soja',
  milho: 'milho',
  trigo: 'trigo',
  laranja: 'laranja',
  acucar: 'sucroenergetico',
  suinos: 'suinos',
  frango: 'frango',
  leite: 'leite',
  arroz: 'arroz',
  feijao: 'feijao',
  cacau: 'cacau',
  amendoim: 'amendoim',
  sorgo: 'sorgo',
  ovos: 'ovos',
  mandioca: 'mandioca',
  frutas: 'frutas',

  // CATEGORIAS ACRESCENTADAS — todos os slugs foram conferidos na
  // página de índice do Notícias Agrícolas (não são chutes), e cada um
  // traz dado real de uma fonte diferente:
  legumes: 'legumes',            // Tomate e outros, via Ceasas (Campinas, BH, Ceagesp)
  verduras: 'verduras',          // Repolho e outros, via Ceasas
  latex: 'latex',                // Borracha natural, fonte IEA (oficial de SP)
  silvicultura: 'silvicultura',  // Resina de pinus, fonte Aresb (associação do setor)
  mercado_financeiro: 'mercado-financeiro', // Juros futuros B3 — referência pra custo de capital
  // Safras & Mercado é consultoria PAGA que o Notícias Agrícolas
  // republica de graça: preços de mercado físico por praça, com
  // referências que nenhuma outra fonte do app cobre (ex: caroço de
  // algodão na Bahia, café conilon em Vitória, trigo em Cristalina).
  mercado_fisico: 'mercado-fisico-safras-e-mercado',
};

// Contratos futuros internacionais de referência (via Yahoo Finance,
// mesma fonte já usada com sucesso para o ouro) — cobre os EUA, que
// concentram os principais mercados futuros agrícolas do mundo (CBOT em
// Chicago, ICE em Nova York, CME). Não encontramos uma fonte gratuita e
// confiável equivalente para China e Europa até o momento — sinalizado
// como indisponível em vez de inventar um número.
// ATENÇÃO À UNIDADE: o Yahoo informa esses contratos em CENTAVOS de dólar
// (meta.currency = "USX"). Antes o valor ia direto para a tela como
// "US$/bushel" — a soja aparecia a "US$ 1050/bushel" em vez de US$ 10,50,
// 100 vezes maior. Agora converte para dólar quando vier em centavos.
const US_FUTURES_TICKER: Record<string, { ticker: string; unidade: string; centavosPorPadrao: boolean }> = {
  boi_gordo: { ticker: 'LE=F', unidade: 'US$/lb (CME)', centavosPorPadrao: true },
  soja: { ticker: 'ZS=F', unidade: 'US$/bushel (CBOT)', centavosPorPadrao: true },
  milho: { ticker: 'ZC=F', unidade: 'US$/bushel (CBOT)', centavosPorPadrao: true },
  trigo: { ticker: 'ZW=F', unidade: 'US$/bushel (CBOT)', centavosPorPadrao: true },
  cafe: { ticker: 'KC=F', unidade: 'US$/lb (ICE-NY)', centavosPorPadrao: true },
  algodao: { ticker: 'CT=F', unidade: 'US$/lb (ICE-NY)', centavosPorPadrao: true },
  acucar: { ticker: 'SB=F', unidade: 'US$/lb (ICE-NY)', centavosPorPadrao: true },
};

const OTHER_PRODUCT_KEYWORDS: Record<string, RegExp> = {
  boi_gordo: /\b(algodão|soja|milho|trigo|café|arroz|feijão|cacau|amendoim|sorgo|laranja)\b/i,
  cafe: /\b(algodão|soja|milho|trigo|boi gordo|arroz|feijão|cacau|amendoim|sorgo|laranja)\b/i,
};

interface ParsedTable {
  heading: string;
  source: string;
  rows: string[][];
}

const ENTIDADES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', deg: '°',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  atilde: 'ã', otilde: 'õ', Atilde: 'Ã', Otilde: 'Õ',
  acirc: 'â', ecirc: 'ê', ocirc: 'ô', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô',
  agrave: 'à', Agrave: 'À', ccedil: 'ç', Ccedil: 'Ç',
};

// Antes só 7 entidades eram decodificadas: textos como "Pre&ccedil;o" ou
// "&#231;" apareciam crus nos títulos e cabeçalhos das tabelas.
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENTIDADES[e] ?? m;
  });
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

const TABLE_RE = /<table[^>]*>([\s\S]*?)<\/table>/gi;
const HEADING_RE = /<(h[1-6]|strong|b)[^>]*>([\s\S]*?)<\/\1>/gi;
const SOURCE_RE = /fonte:\s*([^<\n]{2,60})/i;
const ROW_RE = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
const CELL_RE = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;

function parseTables(html: string): ParsedTable[] {
  const tables: ParsedTable[] = [];
  let lastEnd = 0;
  let match: RegExpExecArray | null;

  TABLE_RE.lastIndex = 0;
  while ((match = TABLE_RE.exec(html)) !== null) {
    const gap = html.slice(lastEnd, match.index);
    const tableHtml = match[1];

    let heading = '';
    let headingMatch: RegExpExecArray | null;
    HEADING_RE.lastIndex = 0;
    let lastHeadingMatch: RegExpExecArray | null = null;
    while ((headingMatch = HEADING_RE.exec(gap)) !== null) {
      // Só aceita como título candidato um texto curto (título de
      // verdade tem no máximo ~100 caracteres) — textos longos entre
      // tabelas costumam ser manchete de notícia, não título de tabela,
      // e misturavam produtos/classificações errados quando aceitos.
      const candidateText = stripTags(headingMatch[2]);
      if (candidateText.length > 0 && candidateText.length <= 100) {
        lastHeadingMatch = headingMatch;
      }
    }
    if (lastHeadingMatch) heading = stripTags(lastHeadingMatch[2]);

    // Usa a "Fonte:" mais PRÓXIMA da tabela (a última antes dela). Antes
    // pegava a primeira do trecho, que podia ser de outra seção da página.
    const fontes = [...gap.matchAll(new RegExp(SOURCE_RE.source, 'gi'))];
    const source = fontes.length ? stripTags(fontes[fontes.length - 1][1]) : '';

    const rows: string[][] = [];
    let rowMatch: RegExpExecArray | null;
    ROW_RE.lastIndex = 0;
    while ((rowMatch = ROW_RE.exec(tableHtml)) !== null) {
      const rowHtml = rowMatch[1];
      const cells: string[] = [];
      let cellMatch: RegExpExecArray | null;
      CELL_RE.lastIndex = 0;
      while ((cellMatch = CELL_RE.exec(rowHtml)) !== null) {
        cells.push(stripTags(cellMatch[1]));
      }
      if (cells.length > 0) rows.push(cells);
    }

    if (rows.length > 0 && (rows[0]?.length || 0) >= 2) {
      tables.push({ heading, source, rows });
    }

    lastEnd = match.index + match[0].length;
  }

  return tables;
}

async function fetchMercadoInternacional(produto: string): Promise<{ pais: string; valor: number; unidade: string; fonte: string; data: string | null } | null> {
  const config = US_FUTURES_TICKER[produto];
  if (!config) return null;
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${config.ticker}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as any;
    const meta = data?.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    if (typeof price !== 'number' || !(price > 0)) return null;
    const moeda = String(meta?.currency || '');
    const emCentavos = moeda === 'USX' || (!moeda && config.centavosPorPadrao);
    // Data do último negócio informada pela própria bolsa (via Yahoo).
    const t = Number(meta?.regularMarketTime);
    const dataNegocio = t > 0 ? new Date(t * 1000).toISOString().slice(0, 10) : null;
    return { pais: 'Estados Unidos', valor: emCentavos ? price / 100 : price, unidade: config.unidade, fonte: `contrato futuro ${config.ticker.replace('=F', '')}, via Yahoo Finance`, data: dataNegocio };
  } catch {
    return null;
  }
}

export const onRequestGet: PagesFunction = async (context) => {
  try {
    const url = new URL(context.request.url);
    const productKey = url.searchParams.get('produto') || 'boi_gordo';
    const showDebug = url.searchParams.has('debug');
    const slug = PRODUCT_SLUGS[productKey];

    if (!slug) {
      return new Response(JSON.stringify({ error: 'Produto não reconhecido.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const sourceUrl = `https://www.noticiasagricolas.com.br/cotacoes/${slug}`;
    const res = await fetch(sourceUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: `Falha ao buscar cotações (status ${res.status}).`, sourceUrl }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const html = await res.text();
    let tables = parseTables(html);

    const otherProductPattern = OTHER_PRODUCT_KEYWORDS[productKey];
    const excludedCount = otherProductPattern ? tables.filter(t => otherProductPattern.test(t.heading)).length : 0;
    if (otherProductPattern) {
      tables = tables.filter(t => !otherProductPattern.test(t.heading));
    }

    const mercadoInternacional = await fetchMercadoInternacional(productKey);

    return new Response(JSON.stringify({
      produto: productKey,
      sourceUrl,
      tables,
      mercadoInternacional,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? {
        htmlLength: html.length,
        totalTablesFound: tables.length + excludedCount,
        excludedAsOtherProduct: excludedCount,
        headings: tables.map(t => t.heading || '(sem título)'),
      } : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': showDebug ? 'no-store' : 'public, max-age=900' },
    });
  } catch (error: any) {
    console.error('cotacoes error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar cotações: ' + (error.message || String(error)) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
