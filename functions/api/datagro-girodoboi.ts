// Busca o Indicador do Boi Gordo DATAGRO (fonte PAGA) redistribuído de
// graça pelo Giro do Boi / Canal Rural, em notícias diárias que citam
// o valor da arroba por estado. Confirmado por observação real: o
// Datagro cobre 10 estados (SP, BA, GO, MG, MS, MT, PA, RO, TO, RS) e
// o Canal Rural publica esses valores em texto normal (não gráfico
// JavaScript) nas notícias do dia.
//
// COMO FUNCIONA (2 passos, pra sempre achar a notícia certa do dia):
// 1. Busca o feed RSS de pesquisa do Giro do Boi por "indicador boi
//    gordo datagro" — URL estável e previsível, sempre traz a notícia
//    mais recente primeiro.
// 2. Abre a notícia mais recente e extrai o valor de cada estado do
//    texto, procurando o nome do estado seguido de um valor "R$ XXX,XX"
//    dentro de uma janela de 150 caracteres.
//
// LIMITAÇÃO HONESTA: como é extração de texto corrido (não tabela),
// nem sempre a notícia do dia menciona TODOS os 10 estados — só entra
// no resultado o que for encontrado com confiança; nunca inventa valor
// pra um estado que a notícia não citou.

import { extrairDataPublicada, acharData } from './_dataPublicacao';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// \b do JavaScript trata letra acentuada como "não-palavra" por padrão,
// o que causa bugs reais: "Paraíba" batia com "Pará" (falso positivo),
// e "Pará" seguido de vírgula não batia (falso negativo) — encontrado
// testando contra frases com nomes de estado parecidos antes de usar em
// produção. Corrigido usando classe de caracteres explícita em vez de
// \b pra definir o que conta como "fim de palavra".
const NAO_LETRA = '(?:^|[^a-zà-üA-ZÀ-Ü])';
const NAO_LETRA_FIM = '(?:[^a-zà-üA-ZÀ-Ü]|$)';
function limitePalavra(termo: string): RegExp {
  return new RegExp(NAO_LETRA + termo + NAO_LETRA_FIM, 'i');
}

const ESTADOS_REGEX: Record<string, RegExp> = {
  'São Paulo': /s[ãa]o paulo/i,
  'Bahia': limitePalavra('bahia'),
  'Goiás': /goi[áa]s/i,
  'Minas Gerais': /minas gerais/i,
  'Mato Grosso do Sul': /mato grosso do sul/i,
  'Mato Grosso': /mato grosso(?! do sul)/i,
  // Só com acento: sem ele, a preposição "para" (comum em qualquer
  // notícia) casava como o estado e o Pará recebia o preço de outro.
  'Pará': limitePalavra('pará'),
  'Rondônia': /rond[ôo]nia/i,
  'Tocantins': /tocantins/i,
  'Rio Grande do Sul': limitePalavra('rio grande do sul'),
};

function stripTags(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

function extrairPrecosPorEstado(texto: string): Record<string, string> {
  const resultado: Record<string, string> = {};
  for (const [estado, regex] of Object.entries(ESTADOS_REGEX)) {
    const match = regex.exec(texto);
    if (!match) continue;
    const janela = texto.slice(match.index, match.index + 150);
    const precoMatch = janela.match(/R\$\s*(\d{2,3},\d{2})/);
    if (precoMatch) resultado[estado] = precoMatch[1];
  }
  return resultado;
}

// CONFERIDO NA FONTE REAL (22/09/2026): o feed de busca do Giro do Boi
// responde normalmente, mas a notícia mais recente que ele devolve para
// "indicador boi gordo datagro" é de 31/08/2026 ("RS ganha indicador
// próprio para acompanhar preço do boi gordo") — não é o boletim diário
// de preços por estado que este adapter pressupõe. Ou seja: a
// publicação diária que alimentava esta fonte deixou de sair nesse
// formato.
//
// O adapter antigo pegava o PRIMEIRO item do feed e tentava extrair
// preços dele, sem olhar a data. Numa mudança dessas, isso leva a um de
// dois finais ruins: erro 502 sem explicação (o que estava acontecendo
// em produção) ou, pior, um preço de semanas atrás exibido como se
// fosse do dia.
//
// Agora: escolhe entre os itens do feed o mais recente que PAREÇA o
// boletim de indicador, e recusa explicitamente se ele for mais velho
// que o limite abaixo — dizendo a data real do que encontrou. O app
// continua com o Datagro pela tabela do Notícias Agrícolas ("Indicador
// do Boi", com data), que é a mesma fonte por outro caminho.
const IDADE_MAXIMA_DIAS = 4;

interface ItemFeed { titulo: string; link: string; publicadoEm: string | null }

export function lerItensDoFeed(xml: string): ItemFeed[] {
  const itens: ItemFeed[] = [];
  const itemRe = /<item>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(xml)) !== null) {
    const bloco = m[1];
    const titulo = bloco.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)?.[1]?.trim() || '';
    const link = bloco.match(/<link>([\s\S]*?)<\/link>/i)?.[1]?.trim() || '';
    const pubDate = bloco.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1]?.trim() || null;
    if (link) itens.push({ titulo, link, publicadoEm: pubDate });
  }
  return itens;
}

// Distinguir boletim de notícia pelo título é frágil — a primeira
// versão desta regra deixava passar "RS ganha indicador próprio para
// acompanhar preço do boi gordo", que tem "indicador", "preço" e "boi"
// e mesmo assim não é boletim de cotação. O título do boletim real é
// "Indicador Datagro mostra estabilidade nas cotações do boi gordo;
// MS mantém maior valor": cita o Datagro ou começa com "Indicador".
//
// E a garantia de verdade não é o título: é o dado. Mesmo passando
// aqui, a notícia só vira cotação se render preço para pelo menos
// MIN_ESTADOS estados (ver abaixo) — uma menção solta a "R$ 350" no
// meio de um texto não vira "o indicador de hoje".
export function pareceBoletimDeIndicador(titulo: string): boolean {
  const t = String(titulo || '').trim();
  return /datagro/i.test(t) || /^indicador\b/i.test(t);
}

// O Datagro cobre 10 estados; um boletim de verdade cita vários. Com
// menos que isso, o que foi encontrado provavelmente é um preço solto
// no meio de uma notícia comum.
const MIN_ESTADOS = 3;

// pubDate do RSS vem no formato "Mon, 31 Aug 2026 10:00:00 +0000".
function acharDataRfc(pubDate: string): string | null {
  const t = Date.parse(pubDate);
  return isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

export function diasDesde(pubDate: string | null): number | null {
  if (!pubDate) return null;
  const t = Date.parse(pubDate);
  if (!isFinite(t)) return null;
  return Math.floor((Date.now() - t) / 86400000);
}

export const onRequestGet: PagesFunction = async () => {
  try {
    // Passo 1: RSS de busca pra achar a notícia mais recente.
    const rssUrl = 'https://girodoboi.canalrural.com.br/search/indicador+boi+gordo+datagro/feed/rss2/';
    const rssRes = await fetch(rssUrl, { headers: { 'User-Agent': BROWSER_UA } });
    if (!rssRes.ok) {
      return new Response(JSON.stringify({ error: `Falha ao buscar o feed do Giro do Boi (status ${rssRes.status}).`, sourceUrl: rssUrl }), {
        status: 502, headers: { 'Content-Type': 'application/json' },
      });
    }
    const rssXml = await rssRes.text();
    const itens = lerItensDoFeed(rssXml);
    if (itens.length === 0) {
      return new Response(JSON.stringify({ error: 'O feed do Giro do Boi respondeu sem nenhuma notícia.', sourceUrl: rssUrl }), {
        status: 404, headers: { 'Content-Type': 'application/json' },
      });
    }

    // O feed de busca do WordPress ordena por RELEVÂNCIA, não por data:
    // pegar o primeiro item podia escolher um boletim velho e recusar o
    // dia de hoje. Ordena pela data de publicação.
    const candidatos = itens
      .filter(i => pareceBoletimDeIndicador(i.titulo))
      .sort((a, b) => (Date.parse(b.publicadoEm || '') || 0) - (Date.parse(a.publicadoEm || '') || 0));
    const escolhido = candidatos[0] || null;
    if (!escolhido) {
      return new Response(JSON.stringify({
        error: 'O feed do Giro do Boi não tem nenhum boletim de indicador do boi gordo no momento — as notícias que ele devolve são de outro assunto.',
        // A fonte respondeu; só não há boletim atual (≠ fonte fora do ar).
        semDadoAtual: true,
        sourceUrl: rssUrl,
        tituloMaisRecente: itens[0].titulo,
        publicadoEm: itens[0].publicadoEm,
      }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }

    const idade = diasDesde(escolhido.publicadoEm);
    if (idade === null) {
      // Sem data no item do feed não dá pra saber se o boletim é de
      // hoje ou de um mês atrás. Recusar é o único caminho honesto.
      return new Response(JSON.stringify({
        error: 'O item do feed não traz data de publicação — sem isso não dá pra garantir que a cotação é atual.',
        sourceUrl: escolhido.link, titulo: escolhido.titulo,
      }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    if (idade > IDADE_MAXIMA_DIAS) {
      return new Response(JSON.stringify({
        error: `O boletim mais recente do Giro do Boi é de ${escolhido.publicadoEm} (${idade} dias atrás) — velho demais pra mostrar como cotação atual. Preferimos avisar isso a exibir um preço desatualizado como se fosse de hoje.`,
        semDadoAtual: true,
        sourceUrl: escolhido.link,
        titulo: escolhido.titulo,
        publicadoEm: escolhido.publicadoEm,
      }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }

    const artigoUrl = escolhido.link;

    // Passo 2: abre a notícia e extrai os valores por estado.
    const artigoRes = await fetch(artigoUrl, { headers: { 'User-Agent': BROWSER_UA } });
    if (!artigoRes.ok) {
      return new Response(JSON.stringify({ error: `Falha ao abrir a notícia (status ${artigoRes.status}).`, sourceUrl: artigoUrl }), {
        status: 502, headers: { 'Content-Type': 'application/json' },
      });
    }
    const artigoHtml = await artigoRes.text();
    const textoLimpo = stripTags(artigoHtml);
    const precos = extrairPrecosPorEstado(textoLimpo);

    if (Object.keys(precos).length < MIN_ESTADOS) {
      return new Response(JSON.stringify({
        error: `A notícia mais recente traz preço para ${Object.keys(precos).length} estado(s) — abaixo do mínimo de ${MIN_ESTADOS} que caracteriza o boletim do indicador. Preferimos não publicar isso como cotação.`,
        sourceUrl: artigoUrl, titulo: escolhido.titulo, publicadoEm: escolhido.publicadoEm,
        estadosEncontrados: Object.keys(precos),
      }), {
        status: 404, headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      precos, // { "São Paulo": "310,59", "Bahia": "312,72", ... }
      titulo: escolhido.titulo || null,
      // A cotação é do dia da NOTÍCIA, não do dia em que a lemos — e
      // essa data nunca era devolvida, então quem consome não tinha
      // como saber de quando era o número.
      // Data do boletim: a do próprio feed (pubDate) tem prioridade
      // sobre o que estiver escrito no corpo da página.
      dataPublicada: (escolhido.publicadoEm && acharDataRfc(escolhido.publicadoEm))
        || extrairDataPublicada(artigoHtml)
        || acharData(artigoUrl),
      publicadoEm: escolhido.publicadoEm,
      sourceUrl: artigoUrl,
      fonteOriginal: 'Datagro (via redistribuição gratuita do Canal Rural/Giro do Boi)',
      avisoCobertura: `Encontrados ${Object.keys(precos).length} de até 10 estados possíveis — a notícia do dia nem sempre cita todos.`,
      fetchedAt: new Date().toISOString(),
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' },
    });
  } catch (error: any) {
    console.error('datagro-girodoboi error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar Datagro via Giro do Boi: ' + (error.message || String(error)) }), {
      status: 500, headers: { 'Content-Type': 'application/json' },
    });
  }
};
