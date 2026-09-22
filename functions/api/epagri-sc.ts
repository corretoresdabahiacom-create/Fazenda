// Busca preços reais e oficiais da Epagri/Cepa — Centro de Socioeconomia
// e Planejamento Agrícola, órgão do Governo de Santa Catarina (site
// .gov.br). Diferente das outras fontes (que são páginas HTML), esta é
// uma planilha Excel (.xlsx) de dados abertos, publicada oficialmente:
// https://docweb.epagri.sc.gov.br/website_cepa/precos/Historico_precos_diario.xlsx
//
// ESCOPO GEOGRÁFICO: cobre exclusivamente o Estado de Santa Catarina,
// com levantamento em 8 a 10 praças (Canoinhas, Florianópolis, Jaraguá
// do Sul, Joaçaba, Lages, Rio do Sul, Sul Catarinense, São Miguel
// D'Oeste), atualizado diariamente a partir das 14h.
//
// CONFERIDO NA FONTE REAL (22/09/2026): o endpoint devolvia HTTP 404 em
// produção, e a auditoria mostrou que a culpa NÃO é da Epagri. A página
// oficial do Cepa (cepa.epagri.sc.gov.br/index.php/mercado-agricola)
// continua publicando exatamente este arquivo, com o texto "Os preços
// são atualizados diariamente a partir das 14:00", e a URL responde com
// o arquivo binário normalmente. Quem não conseguia ler era este
// leitor: parseWorkbook() exigia que a PRIMEIRA linha da aba fosse o
// cabeçalho e que a coluna de data se chamasse exatamente "Data".
// Planilha de órgão público costuma ter linhas de título, logotipo ou
// nota antes do cabeçalho, e nome de coluna com variação ("Data de
// coleta", "Dia").
//
// Agora: procura a linha de cabeçalho nas primeiras linhas de CADA aba,
// aceita variações de nome de coluna e tenta as abas em sequência até
// uma render preço. Sem conseguir, devolve no diagnóstico o cabeçalho
// de todas as abas — o que faltava pra fechar o ajuste sem chutar.

import { lerXlsx, MAX_ARQUIVO } from './_xlsxLite';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const XLSX_URL = 'https://docweb.epagri.sc.gov.br/website_cepa/precos/Historico_precos_diario.xlsx';

interface PrecoRow { data: string; produto: string; praca?: string; preco: number }

function findColumn(headers: string[], patterns: RegExp[]): number {
  for (const pattern of patterns) {
    const idx = headers.findIndex(h => pattern.test(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

// Linhas de título/nota antes do cabeçalho são comuns em planilha de
// órgão público. Procura, nas primeiras linhas, aquela que parece um
// cabeçalho de verdade: tem uma coluna de data E uma de preço/valor.
// ERRO GRAVE QUE EU MESMO INTRODUZI E A REVISÃO PEGOU: eu tinha posto
// `.replace(/\./g, '')` pra tratar separador de milhar, mas o leitor de
// planilha deste projeto (_xlsxLite) devolve número como texto com
// PONTO DECIMAL ("347.13", documentado no cabeçalho daquele arquivo).
// O resultado seria "347.13" → 34713: preço cem vezes maior, que a
// faixa de sanidade descartaria — Santa Catarina sumiria da tela por
// causa da "correção". Só remove ponto quando há vírgula no texto.
function numeroDaPlanilha(valor: unknown): number {
  let limpo = String(valor ?? '').replace(/[^\d,.-]/g, '');
  if (limpo.includes(',')) limpo = limpo.replace(/\./g, '').replace(',', '.');
  return Number(limpo);
}

// _xlsxLite já converte célula com formato de data pra "AAAA-MM-DD".
// Quando a célula não tem formato de data, sobra o número de série do
// Excel (ex: "46283") — que não pode ir pra tela como se fosse data.
const SERIAL_MIN = 30000;  // ~1982
const SERIAL_MAX = 60000;  // ~2064
function dataDaPlanilha(valor: unknown): string {
  const t = String(valor ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t) || /\d{1,2}\/\d{1,2}\/\d{2,4}/.test(t)) return t;
  const n = Number(t);
  if (Number.isFinite(n) && n >= SERIAL_MIN && n <= SERIAL_MAX) {
    // Época do Excel: 1899-12-30 (já compensa o bug do ano 1900).
    return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);
  }
  return t;
}

// Ordena por data de verdade pra achar a linha mais recente — a
// planilha é histórica e não há garantia de estar em ordem crescente.
function instanteDaData(texto: string): number {
  const br = texto.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  const t = Date.parse(texto);
  return isFinite(t) ? t : -Infinity;
}

const COLUNA_DATA = [/^data/i, /^dia$/i, /per[ií]odo/i, /compet[êe]ncia/i];
const COLUNA_PRODUTO = [/produto/i, /^item$/i, /esp[ée]cie/i, /descri[çc][ãa]o/i];
const COLUNA_PRACA = [/pra[çc]a|munic[ií]pio|regi[ãa]o|local/i];
const COLUNA_PRECO = [/pre[çc]o/i, /valor/i, /m[ée]dia/i, /^r\$/i];
const LINHAS_PARA_PROCURAR_CABECALHO = 15;

export function acharLinhaDeCabecalho(linhas: string[][]): number {
  const limite = Math.min(LINHAS_PARA_PROCURAR_CABECALHO, linhas.length);
  for (let i = 0; i < limite; i++) {
    const celulas = (linhas[i] || []).map(c => String(c || '').trim());
    if (celulas.filter(Boolean).length < 2) continue;
    const temData = findColumn(celulas, COLUNA_DATA) !== -1;
    if (!temData) continue;
    const temPreco = findColumn(celulas, COLUNA_PRECO) !== -1;
    const temProduto = findColumn(celulas, COLUNA_PRODUTO) !== -1;
    if (temPreco || temProduto) return i;
    // Formato "largo": "Data | Boi gordo | Vaca gorda" não tem coluna
    // chamada produto nem preço — o nome do produto É o cabeçalho.
    // Sem este caso, a aba era descartada e o ramo "largo" de
    // lerAbaComo() nunca chegava a rodar (achado da revisão).
    const outrasColunasComTexto = celulas.filter((c, idx) => c && idx !== findColumn(celulas, COLUNA_DATA) && !/^\d+([.,]\d+)?$/.test(c));
    if (outrasColunasComTexto.length >= 2) return i;
  }
  return -1;
}

export function lerAbaComo(linhas: string[][], iCabecalho: number, debug: string[], aba: string): PrecoRow[] {
  const headers = (linhas[iCabecalho] || []).map(h => String(h || '').trim());
  debug.push(`Aba "${aba}": cabeçalho na linha ${iCabecalho + 1} — ${headers.join(' | ')}`);

  const colData = findColumn(headers, COLUNA_DATA);
  const colProduto = findColumn(headers, COLUNA_PRODUTO);
  const colPraca = findColumn(headers, COLUNA_PRACA);
  const colPreco = findColumn(headers, COLUNA_PRECO);
  const corpo = linhas.slice(iCabecalho + 1);
  const rows: PrecoRow[] = [];

  if (colData !== -1 && colProduto !== -1 && colPreco !== -1) {
    debug.push(`  formato "longo" (data=${colData}, produto=${colProduto}, praça=${colPraca}, preço=${colPreco})`);
    for (const row of corpo) {
      const preco = numeroDaPlanilha(row[colPreco]);
      if (row[colProduto] && preco > 0) {
        rows.push({
          data: dataDaPlanilha(row[colData]),
          produto: String(row[colProduto] || '').trim(),
          praca: colPraca !== -1 ? String(row[colPraca] || '').trim() : undefined,
          preco,
        });
      }
    }
  } else if (colData !== -1) {
    // Formato "largo": uma coluna por produto — pega a última linha com
    // algum valor (a data mais recente da planilha).
    debug.push(`  formato "largo" (uma coluna por produto, data=${colData})`);
    // A planilha é histórica: pega a linha com a DATA mais recente que
    // tenha algum valor, não simplesmente a última (a revisão apontou
    // que histórico em ordem decrescente entregaria o preço mais velho
    // como se fosse o atual).
    const comValor = corpo.filter(l => l.some((c, i) => i !== colData && numeroDaPlanilha(c) > 0));
    const maisRecente = comValor.reduce<string[] | null>((melhor, atual) => {
      if (!melhor) return atual;
      return instanteDaData(dataDaPlanilha(atual[colData])) >= instanteDaData(dataDaPlanilha(melhor[colData])) ? atual : melhor;
    }, null);
    if (maisRecente) {
      const dataStr = dataDaPlanilha(maisRecente[colData]);
      headers.forEach((header, i) => {
        if (i === colData || !header) return;
        const preco = numeroDaPlanilha(maisRecente[i]);
        if (preco > 0) rows.push({ data: dataStr, produto: header, preco });
      });
    }
  } else {
    debug.push('  nenhuma coluna de data reconhecida nesta aba.');
  }
  return rows;
}

function parseWorkbook(buffer: ArrayBuffer, debug: string[]): { rows: PrecoRow[]; sheetNames: string[]; headers: string[] } {
  const planilha = lerXlsx(buffer);
  const sheetNames = planilha.abas;
  debug.push(`Abas encontradas: ${sheetNames.join(', ')}`);

  // Tenta primeiro a aba com "diari" no nome, depois as demais — a
  // versão antiga escolhia UMA aba e desistia se ela não servisse.
  const ordem = [...sheetNames].sort((a, b) => (/diari/i.test(b) ? 1 : 0) - (/diari/i.test(a) ? 1 : 0));
  let headersDaEscolhida: string[] = [];

  for (const aba of ordem) {
    const linhas = planilha.lerAba(aba).filter(l => l.some(c => c !== ''));
    if (linhas.length === 0) { debug.push(`Aba "${aba}": vazia.`); continue; }

    const iCabecalho = acharLinhaDeCabecalho(linhas);
    if (iCabecalho === -1) {
      debug.push(`Aba "${aba}": nenhuma linha parece cabeçalho. Primeira linha: ${(linhas[0] || []).slice(0, 8).join(' | ')}`);
      continue;
    }
    const rows = lerAbaComo(linhas, iCabecalho, debug, aba);
    if (rows.length > 0) {
      debug.push(`Aba "${aba}": ${rows.length} linhas de preço lidas.`);
      return { rows, sheetNames, headers: (linhas[iCabecalho] || []).map(h => String(h || '').trim()) };
    }
    headersDaEscolhida = (linhas[iCabecalho] || []).map(h => String(h || '').trim());
    debug.push(`Aba "${aba}": cabeçalho encontrado mas nenhuma linha de preço aproveitável.`);
  }

  return { rows: [], sheetNames, headers: headersDaEscolhida };
}

export const onRequestGet: PagesFunction = async (context) => {
  const debug: string[] = [];
  try {
    const url = new URL(context.request.url);
    const showDebug = url.searchParams.has('debug');

    const res = await fetch(XLSX_URL, {
      headers: { 'User-Agent': BROWSER_UA },
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ error: `Falha ao baixar a planilha da Epagri/Cepa (status ${res.status}).`, sourceUrl: XLSX_URL }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Confere o tamanho ANUNCIADO antes de puxar o arquivo pra memória.
    //
    // Sem isto, uma planilha grande demais derruba o Worker inteiro: a
    // produção em 22/09/2026 devolvia HTTP 503 "error code: 1102", que é
    // a Cloudflare matando o processo por estourar recurso — não uma
    // resposta nossa. O /api/sources não conseguia nem reportar o
    // motivo, porque o Worker morria antes de responder qualquer coisa.
    //
    // O arquivo da Epagri é o histórico DIÁRIO de 2020 a 2026 inteiro
    // (é o único que a fonte publica; não há versão só com os dias
    // recentes). Se ele não couber, a resposta agora diz isso em JSON,
    // com o tamanho real, e o estado aparece honestamente como sem fonte
    // automática em vez de quebrado.
    // MEDIDO NA PRODUÇÃO (22/09/2026): o arquivo tem 5.131.089 bytes
    // (4,89 MB) e, mesmo abaixo do teto de memória do leitor, DERRUBA o
    // Worker — /api/epagri-sc respondia HTTP 503 "error code: 1102". O
    // gargalo não é o arquivo compactado: é descompactar sharedStrings e
    // as abas de seis anos de preços diários e varrer esse XML dentro do
    // orçamento de CPU do Workers (10 ms por requisição no plano
    // gratuito).
    //
    // Enquanto não houver outra abordagem (processar fora da requisição
    // e servir o resultado pronto), o limite prático fica ABAIXO do
    // tamanho real do arquivo, de propósito: é melhor devolver um erro
    // nosso, explicando, do que deixar a plataforma matar o processo com
    // um código opaco que o /api/sources não consegue nem reportar.
    //
    // Se a conta migrar para o plano pago do Workers (30 s de CPU em vez
    // de 10 ms), basta subir esta constante e medir de novo.
    const MAX_PLANILHA_NO_WORKER = Math.min(MAX_ARQUIVO, 3 * 1024 * 1024);

    const tamanhoAnunciado = Number(res.headers.get('content-length') || 0);
    if (tamanhoAnunciado > MAX_PLANILHA_NO_WORKER) {
      return new Response(JSON.stringify({
        error: `A planilha da Epagri/Cepa tem ${(tamanhoAnunciado / 1048576).toFixed(1)} MB e não pode ser processada dentro do orçamento do Cloudflare Workers (limite prático de ${(MAX_PLANILHA_NO_WORKER / 1048576).toFixed(0)} MB, medido contra a produção).`,
        detalhe: 'A fonte publica apenas o histórico diário completo de 2020 em diante, sem arquivo só com os dias recentes. Enquanto isso, Santa Catarina depende de cotação cadastrada manualmente pelo administrador.',
        tamanhoBytes: tamanhoAnunciado,
        sourceUrl: XLSX_URL,
      }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const buffer = await res.arrayBuffer();
    debug.push(`Arquivo baixado: ${(buffer.byteLength / 1024).toFixed(0)} KB`);

    const { rows, sheetNames, headers } = parseWorkbook(buffer, debug);

    if (rows.length === 0) {
      return new Response(JSON.stringify({
        error: 'Não foi possível extrair preços da planilha — a estrutura pode ser diferente do esperado. Veja "debug" para ajuste.',
        sourceUrl: XLSX_URL,
        debug,
      }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Filtra só Boi Gordo e Vaca Gorda, pegando a linha mais recente de
    // cada uma (última data disponível na planilha).
    const boiRows = rows.filter(r => /boi gordo/i.test(r.produto));
    const vacaRows = rows.filter(r => /vaca gorda/i.test(r.produto));
    const boiGordo = boiRows[boiRows.length - 1] || null;
    const vacaGorda = vacaRows[vacaRows.length - 1] || null;

    return new Response(JSON.stringify({
      boiGordo,
      vacaGorda,
      totalLinhasEncontradas: rows.length,
      sourceUrl: XLSX_URL,
      fetchedAt: new Date().toISOString(),
      debug: showDebug ? { sheetNames, headers, debugLog: debug, amostra: rows.slice(0, 5) } : undefined,
    }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': showDebug ? 'no-store' : 'public, max-age=1800' },
    });
  } catch (error: any) {
    console.error('epagri-sc error:', error);
    return new Response(JSON.stringify({
      error: 'Falha ao processar a planilha da Epagri/Cepa: ' + (error.message || String(error)),
      debug,
    }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
