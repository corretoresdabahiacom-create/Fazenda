/**
 * Datas "de calendário" (AAAA-MM-DD) no fuso do APARELHO.
 *
 * `new Date("2026-09-23")` é lido como meia-noite em UTC — no Brasil isso
 * é 21h do dia 22, e a tela mostrava a data um dia antes (vencimentos,
 * partos, pesagens, caderno de campo...). E `new Date().toISOString()`
 * devolve a data de Greenwich: depois das 21h os formulários sugeriam o
 * dia seguinte. Estas funções corrigem as duas pontas.
 */

/** Converte para Date. "AAAA-MM-DD" vira meia-noite LOCAL; o resto (data e hora completas, número, Date) segue como antes. */
export function dataLocal(v: string | number | Date | null | undefined): Date {
  if (typeof v === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  return new Date(v as any);
}

/** "AAAA-MM-DD" de uma data, no fuso do aparelho. */
export function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Hoje, "AAAA-MM-DD", no fuso do aparelho. */
export function hojeISO(agora: Date = new Date()): string {
  return isoLocal(agora);
}
