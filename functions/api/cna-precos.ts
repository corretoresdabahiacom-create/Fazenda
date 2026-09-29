// Cotações diárias da CNA — Confederação da Agricultura e Pecuária do
// Brasil (cnabrasil.org.br/servicos/precos-commodities).
//
// ORIGEM CONFIRMADA (29/09/2026): a página carrega a tabela por
// JavaScript, chamando GET https://cnabrasil.org.br/apicna/precos, que
// devolve JSON público (sem login nem token) — capturado na aba Network
// do navegador. Cada linha traz:
//   NOME_PRODUTO, TITULO (unidade), UF, PRACA, DATA (dd/mm/aaaa),
//   VALOR ("79.01", ponto decimal), VARIACAO_SEMANAL/_QUINZENAL/
//   _MENSAL/_ANUAL (percentuais, ponto decimal).
// Nesse dia: 101 linhas, 16 produtos (boi gordo, soja, milho, café,
// arroz, trigo, algodão, açúcar, suíno, laranja, etanol), todas com
// DATA 25/09/2026.
//
// Regra do app: nada é inventado. Linha sem número válido ou sem data
// válida é descartada (nunca vira zero nem "hoje").

const FONTE_URL = 'https://cnabrasil.org.br/apicna/precos';
const PAGINA_URL = 'https://cnabrasil.org.br/servicos/precos-commodities';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

export interface LinhaCna {
  produto: string;
  unidade: string;
  uf: string;
  praca: string;
  /** AAAA-MM-DD, a data publicada pela CNA para esta linha. */
  data: string;
  valor: number;
  variacaoSemanal: number | null;
  variacaoMensal: number | null;
  variacaoAnual: number | null;
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** "79.01" → 79.01; qualquer outra coisa → null (não adivinha formato). */
export function numeroCna(v: unknown): number | null {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const s = texto(v);
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

/** "25/09/2026" → "2026-09-25"; data impossível → null. */
export function dataCna(v: unknown): string | null {
  const m = texto(v).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mes, a] = m;
  const dt = new Date(Date.UTC(+a, +mes - 1, +d));
  if (dt.getUTCFullYear() !== +a || dt.getUTCMonth() !== +mes - 1 || dt.getUTCDate() !== +d) return null;
  return `${a}-${mes}-${d}`;
}

export function normalizarCna(bruto: unknown): LinhaCna[] {
  if (!Array.isArray(bruto)) return [];
  const saida: LinhaCna[] = [];
  for (const item of bruto) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const produto = texto(r.NOME_PRODUTO);
    const uf = texto(r.UF).toUpperCase();
    const valor = numeroCna(r.VALOR);
    const data = dataCna(r.DATA);
    if (!produto || !/^[A-Z]{2}$/.test(uf) || valor === null || valor <= 0 || !data) continue;
    saida.push({
      produto,
      unidade: texto(r.TITULO),
      uf,
      praca: texto(r.PRACA),
      data,
      valor,
      variacaoSemanal: numeroCna(r.VARIACAO_SEMANAL),
      variacaoMensal: numeroCna(r.VARIACAO_MENSAL),
      variacaoAnual: numeroCna(r.VARIACAO_ANUAL),
    });
  }
  return saida;
}

const json = (corpo: unknown, status = 200, cache = 'no-store') =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': cache } });

export const onRequestGet: PagesFunction = async () => {
  try {
    const res = await fetch(FONTE_URL, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: PAGINA_URL,
      },
    });
    if (!res.ok) return json({ error: `A CNA respondeu com status ${res.status}.`, sourceUrl: PAGINA_URL }, 502);

    let bruto: unknown;
    try { bruto = JSON.parse(await res.text()); }
    catch { return json({ error: 'A CNA não devolveu JSON — o formato da fonte pode ter mudado.', sourceUrl: PAGINA_URL }, 502); }

    const rows = normalizarCna(bruto);
    if (rows.length === 0) return json({ error: 'Nenhuma cotação válida na resposta da CNA.', sourceUrl: PAGINA_URL }, 404);

    const datas = [...new Set(rows.map(r => r.data))].sort();
    return json({
      rows,
      dataMaisRecente: datas[datas.length - 1],
      sourceUrl: PAGINA_URL,
      fetchedAt: new Date().toISOString(),
    }, 200, 'public, max-age=3600');
  } catch (e: any) {
    return json({ error: 'Falha ao buscar cotações da CNA: ' + (e?.message || String(e)), sourceUrl: PAGINA_URL }, 500);
  }
};
