/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Leitura da planilha de preços da Epagri/Cepa (Santa Catarina).
//
// Fica separado do endpoint de propósito: quem usa estas funções hoje é
// o job do GitHub Actions (scripts/atualiza-epagri.ts), que roda em
// Node. Se elas morassem no arquivo da Pages Function, importá-las do
// script arrastaria o tipo PagesFunction para a checagem do app — e o
// tsconfig exclui functions/ justamente porque aquele diretório tem
// tipos de outro runtime.
//
// A planilha é a fonte oficial de dados abertos do Governo de SC:
// https://docweb.epagri.sc.gov.br/website_cepa/precos/Historico_precos_diario.xlsx
// Cobre 8 a 10 praças (Canoinhas, Florianópolis, Jaraguá do Sul,
// Joaçaba, Lages, Rio do Sul, Sul Catarinense, São Miguel D'Oeste),
// atualizada diariamente a partir das 14h.
//
// CONFERIDO NA FONTE REAL (22/09/2026): a Epagri publica normalmente; o
// leitor antigo é que exigia cabeçalho na primeira linha e coluna
// chamada exatamente "Data". Planilha de órgão público costuma ter
// linhas de título antes do cabeçalho e variação no nome da coluna.

import { lerXlsx } from './_xlsxLite';


export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
export const XLSX_URL = 'https://docweb.epagri.sc.gov.br/website_cepa/precos/Historico_precos_diario.xlsx';

export interface PrecoRow { data: string; produto: string; praca?: string; preco: number }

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
export function dataDaPlanilha(valor: unknown): string {
  const t = String(valor ?? '').trim();
  // "2026 / 9 / 22", "2026/09/22" → ISO.
  const amd = t.match(/^(\d{4})\s*[\/-]\s*(\d{1,2})\s*[\/-]\s*(\d{1,2})$/);
  if (amd) return `${amd[1]}-${amd[2].padStart(2, '0')}-${amd[3].padStart(2, '0')}`;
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
export function instanteDaData(texto: string): number {
  const br = texto.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (br) return Date.UTC(Number(br[3]), Number(br[2]) - 1, Number(br[1]));
  const t = Date.parse(texto);
  return isFinite(t) ? t : -Infinity;
}

// Planilha real (22/09/2026): "Ano / Mês / Dia | Mês Preço | dia |
// Produto | nom_praca | Val. Minimo | Val. Mais Comum | Val. Maximo".
// A data completa é "Ano / Mês / Dia"; "dia" é só o número do dia e
// "Mês Preço" é o mês — por isso os padrões específicos vêm primeiro.
// Antes, "dia" virava a data e "Mês Preço" virava o preço, e nenhuma
// linha era aproveitada (o job diário falhava).
const COLUNA_DATA = [/ano\s*\/\s*m[êe]s\s*\/\s*dia/i, /^data/i, /^dia$/i, /per[ií]odo/i, /compet[êe]ncia/i];
const COLUNA_PRODUTO = [/produto/i, /^item$/i, /esp[ée]cie/i, /descri[çc][ãa]o/i];
const COLUNA_PRACA = [/pra[çc]a|munic[ií]pio|regi[ãa]o|local/i];
// "Val. Mais Comum" é o preço de referência que a Epagri divulga (o mais
// praticado na praça); mínimo e máximo são a faixa.
const COLUNA_PRECO = [/mais\s*comum/i, /pre[çc]o/i, /valor/i, /m[ée]dia/i, /^r\$/i];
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
    debug.push(`  formato "longo" (data=${colData} "${headers[colData]}", produto=${colProduto}, praça=${colPraca}, preço=${colPreco} "${headers[colPreco]}")`);
    // Mostra a primeira linha crua no log: se o formato mudar de novo, o
    // erro já diz como as células vieram.
    if (corpo[0]) debug.push(`  primeira linha de dados: ${corpo[0].slice(0, 8).join(' | ')}`);
    for (const row of corpo) {
      const preco = numeroDaPlanilha(row[colPreco]);
      // Linha sem data legível não entra: sem data, não dá para saber se
      // o preço é de hoje ou de 2020.
      if (!isFinite(instanteDaData(dataDaPlanilha(row[colData])))) continue;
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

export function parseWorkbook(buffer: ArrayBuffer, debug: string[]): { rows: PrecoRow[]; sheetNames: string[]; headers: string[] } {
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


/**
 * Entre várias linhas do mesmo produto, devolve a da data mais recente.
 *
 * A planilha é histórica (2020 em diante) e não há garantia de estar em
 * ordem crescente — pegar "a última linha do arquivo" pode entregar um
 * preço de anos atrás como se fosse o de hoje. É a mesma armadilha que
 * a revisão já tinha apontado no formato "largo".
 */
export function maisRecente(linhas: PrecoRow[]): PrecoRow | null {
  return linhas.reduce<PrecoRow | null>((melhor, atual) => {
    if (!melhor) return atual;
    return instanteDaData(dataDaPlanilha(atual.data)) > instanteDaData(dataDaPlanilha(melhor.data)) ? atual : melhor;
  }, null);
}
