// Leitura dos arquivos anuais de estações automáticas do INMET
// ("Dados Históricos", https://portal.inmet.gov.br/dadoshistoricos).
//
// Por que estes arquivos: a API de estações (apitempo.inmet.gov.br)
// pede token, e não há procedimento público para obtê-lo. Os arquivos
// anuais são a publicação oficial, gratuita e sem token dos mesmos dados
// observados — o de 2026 vinha "Até 31/08/2026" quando conferido em
// 23/09/2026, ou seja, atualizado mais ou menos a cada mês.
//
// Formato (um CSV por estação, latin-1, separador ";", decimal ","):
//   REGIAO:;NE
//   UF:;BA
//   ESTACAO:;SALVADOR
//   CODIGO (WMO):;A401
//   LATITUDE:;-13,01666666
//   LONGITUDE:;-38,5
//   ...
//   Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);...
//   2024/01/01;0000 UTC;0;...
// Arquivos até 2018 usam "DATA (YYYY-MM-DD);HORA (UTC)" e "00:00".
// Leitura ausente vem vazia ou "-9999".
//
// Regras que o gráfico exige:
//   - Hora em UTC, dia no fuso LOCAL da estação. A leitura de HH:00 é a
//     chuva da hora que terminou nesse instante.
//   - Dia só com as 24 leituras válidas. Dia com sensor falhando teria
//     um total menor que o real, e pareceria um dia seco.

export interface EstacaoInmetArquivo {
  codigo: string;
  nome: string;
  uf: string;
  lat: number;
  lon: number;
}

export interface ChuvaAnualEstacao {
  codigo: string;
  ano: number;
  /** Primeiro dia da lista (sempre 1º de janeiro do ano). */
  inicio: string;
  /** Chuva do dia em mm, na ordem dos dias do ano; null = dia sem as 24 leituras. */
  chuva: (number | null)[];
}

// Fuso de cada UF em segundos (sem horário de verão desde 2019). Os
// poucos municípios do oeste do Amazonas em UTC-5 ficam com -4: a
// diferença mexe só na hora de corte do dia.
export const OFFSET_SEG_POR_UF: Record<string, number> = {
  AC: -5 * 3600, AM: -4 * 3600, MT: -4 * 3600, MS: -4 * 3600, RO: -4 * 3600, RR: -4 * 3600,
};
export const offsetDaUf = (uf: string) => OFFSET_SEG_POR_UF[uf.toUpperCase()] ?? -3 * 3600;

function numeroBR(texto: string | undefined): number {
  const t = String(texto ?? '').trim();
  if (!t) return NaN;
  return Number(t.replace(/\./g, '').replace(',', '.'));
}

function lerCabecalho(linhas: string[], ...chaves: RegExp[]): string {
  for (const linha of linhas) {
    const [rotulo, valor] = linha.split(';');
    if (chaves.some(c => c.test(rotulo || ''))) return (valor || '').trim();
  }
  return '';
}

function dataIso(texto: string): string | null {
  const t = texto.trim();
  let m = t.match(/^(\d{4})[/-](\d{2})[/-](\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return null;
}

function horaHHMM(texto: string): string | null {
  const t = texto.trim();
  let m = t.match(/^(\d{2}):?(\d{2})(\s*UTC)?$/i);
  if (m) return `${m[1]}:${m[2]}`;
  m = t.match(/^(\d{1,2})$/);
  if (m) return `${m[1].padStart(2, '0')}:00`;
  return null;
}

/**
 * Lê o CSV de UMA estação e devolve a estação e as leituras horárias de
 * chuva (instante UTC em ms → mm). Devolve null se o arquivo não tiver o
 * formato esperado — melhor pular a estação do que gravar lixo.
 */
export function lerCsvEstacaoInmet(texto: string): { estacao: EstacaoInmetArquivo; leituras: Map<number, number> } | null {
  const linhas = texto.split(/\r?\n/);
  const iCab = linhas.findIndex(l => /^\s*data/i.test(l) && /hora/i.test(l));
  if (iCab < 1) return null;
  const topo = linhas.slice(0, iCab);

  const codigo = lerCabecalho(topo, /c[óo]digo/i).toUpperCase();
  const uf = lerCabecalho(topo, /^\s*uf/i).toUpperCase();
  const nome = lerCabecalho(topo, /esta[çc][ãa]o/i);
  const lat = numeroBR(lerCabecalho(topo, /latitude/i));
  const lon = numeroBR(lerCabecalho(topo, /longitude/i));
  if (!/^[A-Z]\d{3}$/.test(codigo) || !/^[A-Z]{2}$/.test(uf) || !isFinite(lat) || !isFinite(lon)) return null;

  const colunas = linhas[iCab].split(';');
  const cData = colunas.findIndex(c => /^\s*data/i.test(c));
  const cHora = colunas.findIndex(c => /hora/i.test(c));
  const cChuva = colunas.findIndex(c => /precipita/i.test(c));
  if (cData < 0 || cHora < 0 || cChuva < 0) return null;

  const leituras = new Map<number, number>();
  for (let i = iCab + 1; i < linhas.length; i++) {
    const campos = linhas[i].split(';');
    if (campos.length <= cChuva) continue;
    const dia = dataIso(campos[cData] || '');
    const hora = horaHHMM(campos[cHora] || '');
    const mm = numeroBR(campos[cChuva]);
    if (!dia || !hora || !isFinite(mm) || mm < 0 || mm > 500) continue; // -9999 = sem leitura
    const instante = Date.parse(`${dia}T${hora}:00Z`);
    if (!isNaN(instante)) leituras.set(instante, mm);
  }
  return { estacao: { codigo, nome, uf, lat, lon }, leituras };
}

/**
 * Soma as leituras horárias em chuva diária no fuso local da estação,
 * só para os dias do `ano` com as 24 leituras.
 */
export function chuvaDiariaDoAno(leituras: Map<number, number>, ano: number, offsetSeg: number): ChuvaAnualEstacao['chuva'] {
  const soma = new Map<string, number>();
  const contagem = new Map<string, number>();
  for (const [instante, mm] of leituras) {
    // 1 ms antes: a leitura de 00:00 local fecha o dia anterior.
    const dia = new Date(instante + offsetSeg * 1000 - 1).toISOString().slice(0, 10);
    soma.set(dia, (soma.get(dia) || 0) + mm);
    contagem.set(dia, (contagem.get(dia) || 0) + 1);
  }
  const chuva: (number | null)[] = [];
  for (let t = Date.UTC(ano, 0, 1); t < Date.UTC(ano + 1, 0, 1); t += 86400000) {
    const dia = new Date(t).toISOString().slice(0, 10);
    chuva.push((contagem.get(dia) || 0) >= 24 ? Number((soma.get(dia) || 0).toFixed(1)) : null);
  }
  return chuva;
}
