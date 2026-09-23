// Data da cotação no lado do navegador — itens 5 e 8 da auditoria
// externa.
//
// POR QUE ISSO EXISTE AQUI E TAMBÉM EM functions/api/_marketQuote.ts:
// mesma decisão já tomada em src/lib/priceSanity.ts — functions/ (que
// roda como Cloudflare Function) e src/ (que roda no navegador) podem ter
// resolução de caminho diferente na build, então uma cópia pequena e
// local é mais segura que um import cruzado. As duas versões precisam
// concordar; os testes de cada lado usam os MESMOS textos reais de
// produção justamente pra isso.
//
// A tela principal de Cotações (src/components/Cotacoes.tsx) desenha as
// tabelas cruas vindas de /api/cotacoes — ela não passa pelo
// normalizador do backend. Por isso ela precisa da mesma leitura de
// data aqui: antes desta correção, ela exibia "Atualizado em
// <hora da busca>", que é quando o APP buscou, não quando a FONTE
// publicou o preço.

export interface TabelaCotacao {
  heading?: string;
  source?: string;
  rows?: string[][];
}

const MESES_PT: Record<string, number> = {
  janeiro: 1, fevereiro: 2, março: 3, marco: 3, abril: 4, maio: 5, junho: 6,
  julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12,
  jan: 1, fev: 2, mar: 3, abr: 4, mai: 5, jun: 6,
  jul: 7, ago: 8, set: 9, out: 10, nov: 11, dez: 12,
};

function montarIso(ano: number, mes: number, dia: number): string | null {
  if (!(mes >= 1 && mes <= 12) || !(dia >= 1 && dia <= 31)) return null;
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return d.toISOString().slice(0, 10);
}

/** Dia do calendário no Brasil (UTC-3) a partir de um instante ISO. */
export function diaLocalBR(iso?: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (!isFinite(t)) return null;
  return new Date(t - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * Lê a data da cotação de um texto da fonte e devolve ISO "AAAA-MM-DD".
 * Formatos reais cobertos: "Atualizado em: 18/09/2026",
 * "Valores do dia: 18/09/2026", "Última atualização: 14:02 (21/09)".
 */
export function parseDataCotacao(texto: unknown, referencia?: string | null): string | null {
  const s = String(texto ?? '');
  if (!s) return null;

  const completa = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (completa) return montarIso(Number(completa[3]), Number(completa[2]), Number(completa[1]));

  const anoCurto = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{2})(?!\d)/);
  if (anoCurto) return montarIso(2000 + Number(anoCurto[3]), Number(anoCurto[2]), Number(anoCurto[1]));

  const semAno = s.match(/\((\d{1,2})\/(\d{1,2})\)/);
  if (semAno) {
    const base = diaLocalBR(referencia) || new Date().toISOString().slice(0, 10);
    const anoBase = Number(base.slice(0, 4));
    const candidata = montarIso(anoBase, Number(semAno[2]), Number(semAno[1]));
    if (!candidata) return null;
    const diff = (Date.parse(candidata) - Date.parse(base)) / 86400000;
    if (diff > 2) return montarIso(anoBase - 1, Number(semAno[2]), Number(semAno[1]));
    return candidata;
  }
  return null;
}

/** "18/09/2026", "Setembro/2026", "(21/09)" — rótulo de data/período, não de lugar. */
export function textoEhDataOuPeriodo(texto: unknown): boolean {
  const s = String(texto ?? '').trim();
  if (!s) return false;
  if (/^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(s)) return true;
  if (/^\(?\d{1,2}\/\d{1,2}\)?$/.test(s)) return true;
  if (/^\d{1,2}\/\d{4}$/.test(s)) return true;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return true;
  const mesAno = s.match(/^([a-zà-ÿ]{3,9})[\s/\-.]*(\d{2,4})$/i);
  return !!(mesAno && MESES_PT[mesAno[1].toLowerCase()] !== undefined);
}

/** Linha de rodapé da tabela ("Atualizado em…", "Ver histórico") — não é cotação. */
export function isLinhaRodape(row: string[]): boolean {
  return /atualizad[oa] em|[úu]ltima atualiza[çc][ãa]o|valores do dia|ver hist[óo]rico|mais cota[çc]|^fonte:/i
    .test((row || []).join(' '));
}

/** Data que a tabela declara no próprio rodapé, em ISO. null = não declara. */
export function dataDaTabela(table: TabelaCotacao | null | undefined, referencia?: string | null): string | null {
  const linhas = table?.rows || [];
  for (let i = linhas.length - 1; i >= 0; i--) {
    const texto = (linhas[i] || []).join(' ');
    const marcador = texto.match(/(?:atualizad[oa] em|[úu]ltima atualiza[çc][ãa]o|valores do dia)\s*:?\s*(.*)$/i);
    if (marcador) {
      const data = parseDataCotacao(marcador[1], referencia);
      if (data) return data;
    }
  }
  // Tabela de indicador traz a data na 1ª coluna da linha de preço.
  for (const linha of linhas.slice(1)) {
    if (isLinhaRodape(linha)) continue;
    const primeira = (linha[0] || '').trim();
    if (textoEhDataOuPeriodo(primeira)) {
      const data = parseDataCotacao(primeira, referencia);
      if (data) return data;
    }
  }
  return null;
}

/** "2026-09-18" → "18/09/2026". Texto não-ISO volta como veio. */
export function formatarDataBR(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return String(iso);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

export interface AtualidadeTabelas {
  maisRecente: string | null;
  maisAntiga: string | null;
  diferencaEmDias: number | null;
  diasDeAtraso: number | null;   // da mais recente até hoje
  semData: number;               // quantas tabelas não informam data
  aviso: string | null;
}

/**
 * Item 8: mede a defasagem entre as tabelas exibidas juntas na tela e
 * devolve um aviso em português quando elas não são do mesmo dia, ou
 * quando a mais nova já está velha. Não esconde nem descarta nada.
 */
export function resumirAtualidadeTabelas(
  tabelas: TabelaCotacao[],
  fetchedAt?: string | null,
): AtualidadeTabelas {
  const hoje = diaLocalBR(fetchedAt || new Date().toISOString())!;
  const datas: string[] = [];
  let semData = 0;
  for (const t of tabelas) {
    const d = dataDaTabela(t, fetchedAt);
    if (d) datas.push(d); else semData++;
  }
  datas.sort();
  const maisAntiga = datas[0] || null;
  const maisRecente = datas.length ? datas[datas.length - 1] : null;
  const diferencaEmDias = maisRecente && maisAntiga
    ? Math.round((Date.parse(maisRecente) - Date.parse(maisAntiga)) / 86400000) : null;
  const diasDeAtraso = maisRecente
    ? Math.round((Date.parse(hoje) - Date.parse(maisRecente)) / 86400000) : null;

  const partes: string[] = [];
  if (diferencaEmDias !== null && diferencaEmDias >= 1) {
    partes.push(
      `Os quadros abaixo não são todos do mesmo dia: vão de ${formatarDataBR(maisAntiga)} a ${formatarDataBR(maisRecente)} ` +
      `(${diferencaEmDias} ${diferencaEmDias === 1 ? 'dia' : 'dias'} de diferença). Parte da diferença de preço entre eles pode ser só o tempo passado.`
    );
  }
  if (diasDeAtraso !== null && diasDeAtraso >= 2) {
    partes.push(`A cotação mais recente é de ${formatarDataBR(maisRecente)}, ${diasDeAtraso} dias atrás — confirme na fonte antes de fechar negócio.`);
  }
  if (semData > 0) {
    partes.push(`${semData} ${semData === 1 ? 'quadro não informa' : 'quadros não informam'} a data da cotação.`);
  }

  return { maisRecente, maisAntiga, diferencaEmDias, diasDeAtraso, semData, aviso: partes.length ? partes.join(' ') : null };
}

/**
 * Data de hoje no fuso de Brasília, em "AAAA-MM-DD". `toISOString()` usa
 * UTC: depois das 21h ele já devolve o dia seguinte, e os campos de data
 * vinham preenchidos com amanhã.
 */
export function hojeLocalISO(agora: Date = new Date()): string {
  return new Date(agora.getTime() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Aceita "AAAA-MM-DD…" (ISO) ou os formatos de parseDataCotacao; devolve ISO ou null. */
export function dataParaIso(texto: unknown): string | null {
  const s = String(texto ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return parseDataCotacao(s);
}
