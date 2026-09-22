// Busca preços reais e oficiais do IEA-SP — Instituto de Economia
// Agrícola, órgão da Secretaria de Agricultura do Governo de São Paulo
// (site .gov.br).
//
// IMPORTANTE — ESCOPO GEOGRÁFICO: esta fonte cobre EXCLUSIVAMENTE o
// Estado de São Paulo na tabela "Recebidos pelos Produtores" (Boi Gordo,
// Boi Gordo China, Vaca Gorda, Novilha, Garrote, Bezerro/Bezerra por
// idade, grãos, frutas). A segunda tabela ("Mercado Interno e
// Internacional") traz o Indicador ESALQ/BM&F (nacional) e futuros de
// Chicago/Nova York/Londres (internacionais) — não é dado de outro
// estado brasileiro, é referência nacional/internacional publicada por
// eles. Ainda faltam fontes oficiais equivalentes para os outros 26
// estados + DF — sendo adicionadas uma a uma.

import { extrairDataPublicada, candidatosDeData, acharData } from './_dataPublicacao';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

// Só "&nbsp;" era decodificado aqui, então texto da fonte chegava à
// tela com a entidade crua — o teste com a página real pegou
// "Indicador ESALQ/BM&amp;F" no lugar de "Indicador ESALQ/BM&F". Mesmo
// tratamento que cotacoes.ts já fazia para o Notícias Agrícolas.
const ENTIDADES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ordm: 'º', ordf: 'ª', deg: '°',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  atilde: 'ã', otilde: 'õ', Atilde: 'Ã', Otilde: 'Õ',
  acirc: 'â', ecirc: 'ê', ocirc: 'ô', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô',
  agrave: 'à', Agrave: 'À', ccedil: 'ç', Ccedil: 'Ç',
};

function decodeEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENTIDADES[e] ?? m;
  });
}

function stripTags(html: string): string {
  return decodeEntidades(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

interface IeaRow { produto: string; unidade: string; preco: string }
interface IeaInternacionalRow { produto: string; mercado: string; unidade: string; preco: string }

// BUG REAL ENCONTRADO E CORRIGIDO (22/09/2026, conferido direto na
// página do IEA): a tabela estadual vinha VAZIA em produção — zero
// produtos de São Paulo — enquanto a página publicava normalmente
// "Boi gordo @ 347,13", "Bezerro nelore 12 meses 3.650,00", "Arroz em
// casca sc.60 kg 115,00" e a data "21/9/2026". A fonte estava no ar o
// tempo todo; quem falhava era este leitor.
//
// A causa: parseTableGeneric() procurava o texto "Recebidos pelos
// Produtores" DENTRO DO HTML CRU e pegava o primeiro <table> depois
// dele. Duas fragilidades aí, e basta uma pra zerar a tabela:
//   1) o título real é longo ("Variações dos Preços Médios Diários
//      Recebidos pelos Produtores no Estado de São Paulo nos Principais
//      Escritórios de Desenvolvimento Rural") e no HTML pode vir
//      quebrado por tags, &nbsp; ou quebra de linha entre as palavras —
//      aí a busca literal não casa;
//   2) a página é ASP.NET WebForms, que aninha <table> dentro de
//      <table> pra fazer layout; o primeiro <table> depois do título
//      pode ser a moldura, e o recorte até o primeiro </table> devolve
//      um pedaço sem as linhas de preço.
//
// A leitura agora é por ESTRUTURA, não por título: percorre as tabelas
// MAIS INTERNAS (as que não contêm outra tabela dentro) e identifica
// cada uma pelo próprio cabeçalho. O texto que antecede a tabela ainda
// é usado, mas só pra desempatar entre as duas tabelas de mesmo formato
// que a página tem (preços recebidos pelo produtor x mercado
// atacadista), e com espaços normalizados — não mais busca literal.

// Tabelas mais internas: o conteúdo capturado não pode conter outro
// "<table", então molduras de layout do ASP.NET ficam de fora.
const TABELA_INTERNA_RE = /<table[^>]*>((?:(?!<table)[\s\S])*?)<\/table>/gi;

interface TabelaLida { cabecalho: string[]; linhas: string[][]; textoAntes: string }

function lerTabelas(html: string): TabelaLida[] {
  const tabelas: TabelaLida[] = [];
  let fimAnterior = 0;
  // O texto que identifica uma tabela pode estar DENTRO de outra
  // tabelinha de layout (o ASP.NET faz muito isso: uma <table> de uma
  // linha só pro título, outra pro dado). Se cada tabela descartada
  // zerasse o texto acumulado, o título e o "Data:" seriam engolidos e
  // a tabela voltaria a não ser identificada — que é exatamente o bug
  // original. Por isso o texto se ACUMULA até uma tabela ser aceita.
  let textoAcumulado = '';
  let m: RegExpExecArray | null;
  TABELA_INTERNA_RE.lastIndex = 0;
  while ((m = TABELA_INTERNA_RE.exec(html)) !== null) {
    textoAcumulado = (textoAcumulado + ' ' + stripTags(html.slice(fimAnterior, m.index))).slice(-800);
    const textoAntes = textoAcumulado;
    fimAnterior = m.index + m[0].length;

    const linhas: string[][] = [];
    const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
    const cellRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRe.exec(m[1])) !== null) {
      const cells: string[] = [];
      cellRe.lastIndex = 0;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) cells.push(stripTags(cellMatch[1]));
      if (cells.length > 0) linhas.push(cells);
    }
    if (linhas.length >= 2) {
      // O título da seção também pode ser a PRIMEIRA linha da própria
      // tabela de dados (uma célula com colspan). Nesse caso ela seria
      // lida como cabeçalho e a tabela não seria reconhecida — então
      // procura o cabeçalho de verdade nas três primeiras linhas.
      // Critério estrito de propósito: a linha de cabeçalho tem uma
      // célula que é literalmente "Produto", não uma frase que por acaso
      // contém a palavra. O teste pegou o caso: a faixa de título
      // "Preços Recebidos pelos Produtores — Data: 21/9/2026" casava um
      // critério frouxo ("tem produto" + "tem preço") e era tomada como
      // cabeçalho, jogando fora a tabela inteira.
      const iCabecalho = linhas.slice(0, 3).findIndex(l =>
        l.some(c => /^produtos?$/i.test(c.trim()))
        && l.some(c => /^(unidade|pre[çc]o|mercado)/i.test(c.trim())));
      const corte = iCabecalho === -1 ? 0 : iCabecalho;
      const textoDasLinhasDeTitulo = linhas.slice(0, corte).map(l => l.join(' ')).join(' ');
      tabelas.push({
        cabecalho: linhas[corte],
        linhas: linhas.slice(corte + 1),
        textoAntes: `${textoAntes} ${textoDasLinhasDeTitulo}`.trim(),
      });
      textoAcumulado = '';
    } else {
      // Tabela descartada (moldura ou faixa de título): o texto dela
      // entra no acumulado, porque é aí que costuma estar o título.
      textoAcumulado = (textoAcumulado + ' ' + linhas.map(l => l.join(' ')).join(' ')).slice(-800);
    }
  }
  return tabelas;
}

function temColuna(cabecalho: string[], padrao: RegExp): boolean {
  return cabecalho.some(c => padrao.test(c));
}

// Linha de dado de verdade: primeira célula com nome de produto e
// alguma célula com número no formato de preço.
function linhasComPreco(linhas: string[][], colunaPreco: number): string[][] {
  return linhas.filter(cells => cells[0] && /\d/.test(cells[colunaPreco] || ''));
}

function indiceDaColuna(cabecalho: string[], padrao: RegExp, padrao2?: RegExp): number {
  const i = cabecalho.findIndex(c => padrao.test(c));
  if (i !== -1) return i;
  return padrao2 ? cabecalho.findIndex(c => padrao2.test(c)) : -1;
}

interface LeituraIea {
  recebidos: IeaRow[];
  internacional: IeaInternacionalRow[];
  dataRecebidos: string | null;
  diagnostico: string[];
}

export function lerPagina(html: string): LeituraIea {
  const tabelas = lerTabelas(html);
  const diagnostico: string[] = [`Tabelas internas encontradas: ${tabelas.length}`];

  // "Mercado Interno e Internacional": tem coluna de Mercado.
  const tabelaInternacional = tabelas.find(t =>
    temColuna(t.cabecalho, /produto/i) && temColuna(t.cabecalho, /mercado/i));

  // Candidatas da tabela estadual: Produto + Unidade + Preço, sem Mercado.
  const candidatas = tabelas.filter(t =>
    temColuna(t.cabecalho, /produto/i)
    && temColuna(t.cabecalho, /unidade/i)
    && temColuna(t.cabecalho, /pre[çc]o/i)
    && !temColuna(t.cabecalho, /mercado/i));

  diagnostico.push(`Candidatas a "recebidos pelos produtores": ${candidatas.length}`);
  for (const c of candidatas) {
    diagnostico.push(`  cabeçalho: ${c.cabecalho.join(' | ')} — linhas: ${c.linhas.length} — antes: "${c.textoAntes.slice(-120)}"`);
  }

  // A página tem DUAS tabelas nesse formato: preços recebidos pelo
  // produtor e mercado atacadista de São Paulo. São coisas diferentes
  // (o que o produtor recebe x o que o atacado cobra), então a escolha
  // é pelo texto que antecede a tabela. Sem conseguir distinguir,
  // preferimos não devolver nada a devolver preço de atacado como se
  // fosse preço ao produtor.
  const daRecebidos = candidatas.find(t => /recebidos\s+pelos\s+produtores/i.test(t.textoAntes));
  const escolhida = daRecebidos
    || (candidatas.length === 1 && !/atacadista/i.test(candidatas[0].textoAntes) ? candidatas[0] : undefined);

  if (!escolhida) {
    diagnostico.push('Nenhuma candidata identificada como "recebidos pelos produtores" pelo texto anterior à tabela.');
  }

  let recebidos: IeaRow[] = [];
  let dataRecebidos: string | null = null;
  if (escolhida) {
    const iUnidade = indiceDaColuna(escolhida.cabecalho, /unidade/i);
    const iPreco = indiceDaColuna(escolhida.cabecalho, /pre[çc]o do dia/i, /pre[çc]o/i);
    recebidos = linhasComPreco(escolhida.linhas, iPreco).map(cells => ({
      produto: cells[0],
      unidade: iUnidade !== -1 ? cells[iUnidade] : '',
      preco: cells[iPreco],
    }));
    // A página escreve "Data: 21/9/2026" logo acima de cada tabela. Só
    // aceita a data ANUNCIADA por esse rótulo: sem ele, uma data
    // qualquer do cabeçalho da página (intervalo, rodapé) viraria "data
    // da cotação" — o oposto do princípio do extrator compartilhado.
    const comRotulo = escolhida.textoAntes.match(/data\s*:\s*([^|]{0,40})/i);
    dataRecebidos = comRotulo ? acharData(comRotulo[1]) : null;
    diagnostico.push(`Tabela estadual: ${recebidos.length} produtos, data "${dataRecebidos || 'não encontrada'}"`);
  }

  let internacional: IeaInternacionalRow[] = [];
  if (tabelaInternacional) {
    const iMercado = indiceDaColuna(tabelaInternacional.cabecalho, /mercado/i);
    const iUnidade = indiceDaColuna(tabelaInternacional.cabecalho, /unidade/i);
    const iPreco = indiceDaColuna(tabelaInternacional.cabecalho, /pre[çc]o do dia/i, /pre[çc]o/i);
    internacional = linhasComPreco(tabelaInternacional.linhas, iPreco).map(cells => ({
      produto: cells[0],
      mercado: iMercado !== -1 ? cells[iMercado] : '',
      unidade: iUnidade !== -1 ? cells[iUnidade] : '',
      preco: cells[iPreco],
    }));
  }

  return { recebidos, internacional, dataRecebidos, diagnostico };
}

// A página do IEA responde tanto em HTTPS quanto em HTTP; o adapter
// usava HTTP puro, o que manda a consulta em texto claro. Tenta HTTPS
// primeiro e só cai pro HTTP se a versão segura falhar — sem perder a
// fonte por causa de um certificado ruim do servidor do órgão.
const IEA_URLS = [
  'https://ciagri.iea.agricultura.sp.gov.br/precosdiarios/Variacoes.aspx',
  'http://ciagri.iea.agricultura.sp.gov.br/precosdiarios/Variacoes.aspx',
];

export const onRequestGet: PagesFunction = async (context) => {
  try {
    const showDebug = new URL(context.request.url).searchParams.has('debug');
    let html = '';
    let sourceUrl = IEA_URLS[0];
    let ultimoStatus = 0;
    const tentativas: string[] = [];

    for (const candidata of IEA_URLS) {
      try {
        const res = await fetch(candidata, { headers: { 'User-Agent': BROWSER_UA, Accept: 'text/html' } });
        ultimoStatus = res.status;
        tentativas.push(`${candidata} → HTTP ${res.status}`);
        if (res.ok) { html = await res.text(); sourceUrl = candidata; break; }
      } catch (e: any) {
        tentativas.push(`${candidata} → ${e?.message || String(e)}`);
      }
    }

    if (!html) {
      return new Response(JSON.stringify({
        error: `Falha ao buscar IEA-SP (último status ${ultimoStatus || 'sem resposta'}).`,
        sourceUrl, tentativas,
      }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const { recebidos: recebidosPelosProdutores, internacional: mercadoInternoInternacional, dataRecebidos, diagnostico } = lerPagina(html);

    if (recebidosPelosProdutores.length === 0 && mercadoInternoInternacional.length === 0) {
      return new Response(JSON.stringify({
        error: 'Tabelas do IEA-SP não encontradas na página no momento.',
        sourceUrl, debug: diagnostico,
      }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({
      recebidosPelosProdutores,
      mercadoInternoInternacional,
      // Data que o próprio IEA publica acima da tabela ("Data:
      // 21/9/2026"). Primeiro a data da tabela estadual; o extrator
      // genérico entra só como reserva.
      dataPublicada: dataRecebidos || extrairDataPublicada(html, { ancora: /Recebidos\s+pelos\s+Produtores/i }),
      sourceUrl,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? { tentativas, leitura: diagnostico, candidatosDeData: candidatosDeData(html) } : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': showDebug ? 'no-store' : 'public, max-age=900' },
    });
  } catch (error: any) {
    console.error('iea-sp error:', error);
    return new Response(JSON.stringify({ error: 'Falha ao buscar IEA-SP: ' + (error.message || String(error)) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
