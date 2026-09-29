/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Prazo de publicação dos preços lançados à mão — pelo Admin (Cotações
// Manuais / Cotações por Estado) e pelas fontes cadastradas (Fontes
// Verificadas). Regra do dono do app (29/09/2026):
//
//   O preço fica publicado por 7 dias de calendário, contando o dia em
//   que foi publicado, e some às 23:59:59 (horário de Brasília) do 7º dia.
//   Ex.: publicado segunda às 08:00 → some domingo às 23:59:59.
//        publicado sábado às 17:00 → some na sexta seguinte às 23:59:59.
//
// Cada ALTERAÇÃO do preço publica de novo (novo prazo de 7 dias).
// Excluir/restaurar não renova o prazo.
//
// Este arquivo é a ÚNICA fonte da regra: servidor, telas e testes usam as
// mesmas funções. O fuso é resolvido pelo Intl (tzdata do próprio
// ambiente), então uma eventual volta do horário de verão é respeitada.

export const DIAS_PUBLICACAO = 7;
export const FUSO_PUBLICACAO = 'America/Sao_Paulo';

const DIA_MS = 86_400_000;
const DIA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const formatador = new Intl.DateTimeFormat('en-CA', {
  timeZone: FUSO_PUBLICACAO,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

function partes(ms: number) {
  const p: Record<string, number> = {};
  for (const { type, value } of formatador.formatToParts(new Date(ms))) {
    if (type !== 'literal') p[type] = Number(value);
  }
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute, s: p.second };
}

/** Diferença (ms) entre o relógio de Brasília e o UTC num instante. */
function deslocamento(ms: number): number {
  const p = partes(ms);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000;
}

/** "AAAA-MM-DD" do instante, no horário de Brasília. */
export function diaEmBrasilia(ms: number): string {
  const p = partes(ms);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

/** Instante (ms) da meia-noite de Brasília que abre o dia informado. */
export function inicioDoDiaEmBrasilia(dia: string): number {
  const m = dia.match(DIA_RE);
  if (!m) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  // Duas passadas: a primeira acerta o dia, a segunda o deslocamento
  // daquele dia (troca de horário de verão, se um dia voltar).
  const aprox = utc - deslocamento(utc);
  return utc - deslocamento(aprox);
}

/** Soma dias de calendário a "AAAA-MM-DD". */
export function somarDias(dia: string, n: number): string {
  const m = dia.match(DIA_RE);
  if (!m) return '';
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]) + n * DIA_MS).toISOString().slice(0, 10);
}

function instante(iso: string | null | undefined): number {
  if (!iso) return NaN;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : NaN;
}

/**
 * Fim da publicação (ms, exclusivo): meia-noite de Brasília que começa o
 * 8º dia — ou seja, o preço aparece até 23:59:59,999 do 7º dia.
 *
 * @param publicadoEm instante em que o preço foi lançado/alterado (ISO).
 * @param dataReferencia opcional, "AAAA-MM-DD" que o lançamento diz ser a
 *   data da cotação (Cotações Manuais). Se for ANTERIOR ao dia do
 *   lançamento, o prazo conta a partir dela — um preço de dias atrás não
 *   ganha 7 dias novos só porque foi digitado hoje. Data futura é
 *   ignorada (conta o dia do lançamento).
 * @returns null quando não há data válida: sem data, o preço NÃO aparece.
 */
export function fimDaPublicacao(publicadoEm: string | null | undefined, dataReferencia?: string | null): number | null {
  const t = instante(publicadoEm);
  let base = Number.isFinite(t) ? diaEmBrasilia(t) : '';
  if (dataReferencia && DIA_RE.test(dataReferencia) && Number.isFinite(inicioDoDiaEmBrasilia(dataReferencia))) {
    if (!base || dataReferencia < base) base = dataReferencia;
  }
  if (!base) return null;
  const fim = inicioDoDiaEmBrasilia(somarDias(base, DIAS_PUBLICACAO));
  return Number.isFinite(fim) ? fim : null;
}

export const estaPublicado = (fim: number | null, agora: number): boolean => fim !== null && agora < fim;

/** "domingo, 04/10 às 23:59" — o último minuto em que o preço aparece. */
export function textoFimPublicacao(fim: number): string {
  const ultimo = new Date(fim - 1);
  const dia = ultimo.toLocaleDateString('pt-BR', { timeZone: FUSO_PUBLICACAO, weekday: 'long', day: '2-digit', month: '2-digit' });
  return `${dia} às 23:59`;
}

/** Próximo instante (depois de agora) em que algum preço da lista vence. */
export function proximoVencimento(fins: (number | null)[], agora: number): number | null {
  let prox: number | null = null;
  for (const f of fins) if (f !== null && f > agora && (prox === null || f < prox)) prox = f;
  return prox;
}

// ----------------------------------------------------------------------
// Aplicação da regra a cada tipo de lançamento
// ----------------------------------------------------------------------

/** Cotação de fonte cadastrada: conta de publicadoEm (lançamento ou
 *  alteração). Cotações gravadas antes deste campo usam atualizadoEm. */
export function fimPublicacaoFonte(c: { publicadoEm?: string | null; atualizadoEm?: string | null }): number | null {
  return fimDaPublicacao(c.publicadoEm || c.atualizadoEm);
}

/** Preço manual do Admin: conta do lançamento/edição, ou da data da
 *  cotação informada, a que for mais antiga. */
export function fimPublicacaoManual(p: { publicadoEm?: string | null; atualizadoEm?: string | null; criadoEm?: string | null; dataCotacao?: string | null }): number | null {
  return fimDaPublicacao(p.publicadoEm || p.atualizadoEm || p.criadoEm, p.dataCotacao);
}

// ----------------------------------------------------------------------
// Último dia útil do prazo — quando a fonte recebe o aviso de que o preço
// vai sair do ar (scripts/aviso-prazo-cotacao.ts e painel da fonte).
// Dia útil = segunda a sexta que não seja feriado NACIONAL (lei 662/1949,
// 6.802/1980, 14.759/2023 e Sexta-feira Santa). Feriados estaduais e
// municipais não entram: variam por praça e não temos essa tabela.
// ----------------------------------------------------------------------

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), "AAAA-MM-DD". */
export function pascoa(ano: number): string {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

const FERIADOS_FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];

export function ehFeriadoNacional(dia: string): boolean {
  if (!DIA_RE.test(dia)) return false;
  if (FERIADOS_FIXOS.includes(dia.slice(5))) return true;
  return dia === somarDias(pascoa(Number(dia.slice(0, 4))), -2); // Sexta-feira Santa
}

export function ehDiaUtil(dia: string): boolean {
  const m = dia.match(DIA_RE);
  if (!m) return false;
  const semana = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay(); // 0 = domingo
  return semana >= 1 && semana <= 5 && !ehFeriadoNacional(dia);
}

/**
 * Último dia útil em que o preço ainda está no ar ("AAAA-MM-DD"), ou null
 * se o prazo não tiver nenhum (não acontece com 7 dias corridos).
 */
export function ultimoDiaUtilDoPrazo(fim: number | null): string | null {
  if (fim === null) return null;
  const ultimoDia = diaEmBrasilia(fim - 1);
  for (let n = 0; n < DIAS_PUBLICACAO; n++) {
    const dia = somarDias(ultimoDia, -n);
    if (ehDiaUtil(dia)) return dia;
  }
  return null;
}

/** true a partir da 00:00 do último dia útil até o preço sair do ar. */
export function noUltimoDiaUtil(fim: number | null, agora: number): boolean {
  const dia = ultimoDiaUtilDoPrazo(fim);
  return !!dia && estaPublicado(fim, agora) && agora >= inicioDoDiaEmBrasilia(dia);
}
