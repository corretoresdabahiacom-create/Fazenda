// Busca cotações reais e diárias da AIBA — Associação de Agricultores e
// Irrigantes da Bahia, entidade de produtores do Oeste Baiano (sede em
// Barreiras-BA). Confirmado por teste direto: a página é renderizada no
// servidor (WordPress), com preços reais e atualizados diariamente —
// não requer JavaScript para ver os valores atuais.
//
// ESCOPO GEOGRÁFICO: Oeste da Bahia especificamente (não é indicador
// nacional) — cobre Soja Disponível, Soja Balcão, Arroz em Casca,
// Sorgo, Milho, Café, Feijão Carioca, Milheto, Algodão Pluma e Caroço
// de Algodão.
//
// TÉCNICA: a página não usa tabelas HTML tradicionais — cada produto é
// um bloco de texto (nome, unidade, preço, variação+data em sequência).
// Extraímos removendo todas as tags e procurando esse padrão repetido
// no texto puro resultante — testado contra uma estrutura sintética
// equivalente à real antes de implementar.

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface AibaRow { produto: string; unidade: string; preco: string; variacaoPct: string; data: string }

function extractLines(html: string): string[] {
  // Remove scripts/estilos inteiros primeiro (não queremos texto de JS/CSS misturado).
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  return cleaned
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#9660;|&#9650;|&#8226;|▼|▲|•/g, '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

// BUG ENCONTRADO E CORRIGIDO (auditoria externa, item 7): TODAS as
// linhas da AIBA voltavam com `data: ""` — conferido na resposta real de
// produção, as 10 cotações (Soja, Milho, Café, Algodão...) sem exceção.
// A causa: a data era procurada APENAS na linha imediatamente seguinte à
// do preço (`lines[i + 1]`), a mesma que traz o percentual de variação.
// Como o percentual era encontrado ali ("-0,68", "+1,70" aparecem certos
// na resposta) mas a data não, ficou claro que na página real a data não
// está nessa linha — ela vem depois dela, ou aparece uma única vez no
// cabeçalho da seção ("Atualizado em ..."), dependendo de como o
// WordPress renderiza o bloco.
//
// Consequência pro usuário: a cotação do Oeste da Bahia aparecia sem
// nenhuma data, e a tela preenchia o buraco com a hora da BUSCA (item
// 5) — dando a entender que era preço de agora, quando podia ser de
// dias antes. Sem data também não dá pra avisar que as fontes estão
// defasadas entre si (item 8).
//
// CORREÇÃO, em duas camadas, ambas conservadoras (na dúvida, fica sem
// data — o app nunca inventa):
//  1) procura a data numa JANELA de linhas ao redor do preço, não só na
//     seguinte (cobre a variação de layout sem depender de uma posição
//     exata que não conseguimos inspecionar daqui);
//  2) se nenhuma linha da janela tiver data, usa a data GERAL da página
//     (o "Atualizado em DD/MM/AAAA" do bloco de cotações), devolvida
//     também no campo `dataReferencia` — deixando explícito que é a data
//     do levantamento inteiro, não de cada produto.
const JANELA_BUSCA_DATA = 4;

// Só aceita como data da página uma que venha anunciada por um marcador
// explícito de atualização. A primeira versão desta regex aceitava
// também as palavras soltas "data" e "atualização", e pegava a PRIMEIRA
// ocorrência do documento inteiro — numa página WordPress, isso casaria
// com a data de uma notícia do menu lateral e carimbaria essa data em
// todas as 10 cotações, que é justamente o tipo de dado inventado que
// este app não faz.
const MARCADOR_DATA_PAGINA_RE = /(?:atualizad[oa]s?\s+(?:em|at[ée])|atualiza[çc][ãa]o\s+(?:em|de)|cota[çc][õo]es\s+(?:de|do dia)|data\s+de\s+refer[êe]ncia)\s*:?\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/i;

/**
 * Procura a data do levantamento DENTRO do bloco de cotações (da
 * primeira à última linha de preço, com uma folga de algumas linhas pra
 * cada lado), não na página inteira. Fora desse bloco há notícias e
 * rodapé do site, com datas que não têm nada a ver com os preços.
 */
function extrairDataPagina(lines: string[], inicio: number, fim: number): string {
  const FOLGA = 8;
  const de = Math.max(0, inicio - FOLGA);
  const ate = Math.min(lines.length, fim + FOLGA);
  for (let i = de; i < ate; i++) {
    const m = lines[i].match(MARCADOR_DATA_PAGINA_RE);
    if (m) return m[1];
  }
  return '';
}

function parseCotacoes(html: string): { rows: AibaRow[]; dataReferencia: string } {
  const lines = extractLines(html);
  const rows: AibaRow[] = [];
  const unidadeRe = /^(saca\s*60kg|arroba\s*\(@\)|tonelada|@|kg|ton)$/i;
  const precoRe = /^R\$\s*[\d.,]+$/i;
  // Aceita também ano com 2 dígitos ("18/09/26"), que a versão antiga
  // exigindo \d{4} deixava passar batido.
  const dataRe = /(\d{1,2}\/\d{1,2}\/\d{2,4})/;
  const pctRe = /([+-]?\d+[.,]\d+)%/;

  // Limites do bloco de cotações: primeira e última linha de preço. É
  // dentro desse trecho (com folga) que a data do levantamento pode
  // estar — fora dele é conteúdo do site, não cotação.
  const indicesDePreco = lines.reduce<number[]>((acc, linha, i) => {
    if (precoRe.test(linha)) acc.push(i);
    return acc;
  }, []);
  const dataPagina = indicesDePreco.length
    ? extrairDataPagina(lines, indicesDePreco[0], indicesDePreco[indicesDePreco.length - 1])
    : '';

  for (let i = 0; i < lines.length; i++) {
    if (precoRe.test(lines[i]) && i >= 2 && unidadeRe.test(lines[i - 1])) {
      const preco = lines[i].replace(/R\$\s*/i, '').trim();
      const unidade = lines[i - 1];
      const nome = lines[i - 2];
      const nextLine = lines[i + 1] || '';
      const pctMatch = nextLine.match(pctRe);

      // Janela: da linha do preço até JANELA_BUSCA_DATA linhas adiante,
      // parando se esbarrar no início do próximo produto (outro preço),
      // pra nunca "roubar" a data da cotação seguinte.
      let data = '';
      for (let j = i + 1; j <= i + JANELA_BUSCA_DATA && j < lines.length; j++) {
        if (precoRe.test(lines[j])) break;
        const m = lines[j].match(dataRe);
        if (m) { data = m[1]; break; }
      }

      if (nome && preco) {
        rows.push({
          produto: nome,
          unidade,
          preco,
          variacaoPct: pctMatch ? pctMatch[1] : '0,00',
          data: data || dataPagina,
        });
      }
    }
  }
  return { rows, dataReferencia: dataPagina };
}

// ?debug — devolve as linhas de texto ao redor de cada preço, exatamente
// como o parser as vê. Existe porque a correção do item 7 teve que ser
// feita SEM conseguir inspecionar a página da AIBA (ela bloqueia leitura
// automatizada fora do ambiente da Cloudflare Function): com este modo,
// dá pra confirmar em um acesso onde a data realmente aparece e ajustar
// a janela de busca com dado real em vez de suposição. Só expõe texto
// público da própria página de cotações, nada do usuário.
function montarDebug(html: string) {
  const lines = extractLines(html);
  const precoRe = /^R\$\s*[\d.,]+$/i;
  const trechos: { indice: number; contexto: string[] }[] = [];
  for (let i = 0; i < lines.length && trechos.length < 12; i++) {
    if (precoRe.test(lines[i])) {
      trechos.push({ indice: i, contexto: lines.slice(Math.max(0, i - 3), i + 6) });
    }
  }
  return { totalLinhas: lines.length, trechosAoRedorDoPreco: trechos };
}

export const onRequestGet: PagesFunction = async (context) => {
  try {
    const showDebug = new URL(context.request.url).searchParams.has('debug');
    const sourceUrl = 'https://aiba.org.br/cotacoes/';
    const res = await fetch(sourceUrl, {
      headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: `Falha ao buscar AIBA (status ${res.status}).`, sourceUrl }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const html = await res.text();
    const { rows, dataReferencia } = parseCotacoes(html);

    if (rows.length === 0) {
      return new Response(JSON.stringify({ error: 'Cotações da AIBA não encontradas na página no momento — estrutura pode ter mudado.', sourceUrl }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      rows,
      regiao: 'Oeste da Bahia',
      // Data do levantamento publicada pela própria AIBA (item 7).
      // String vazia = a página não anuncia data nenhuma — nesse caso o
      // app mostra "data não informada pela fonte" em vez de preencher
      // com a hora da busca.
      dataReferencia,
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? montarDebug(html) : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': showDebug ? 'no-store' : 'public, max-age=900' },
    });
  } catch (error: any) {
    console.error('aiba-ba error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar cotações da AIBA: ' + (error.message || String(error)) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
