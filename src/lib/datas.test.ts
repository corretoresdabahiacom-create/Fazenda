import { describe, it, expect } from 'vitest';
import { dataLocal, isoLocal, hojeISO } from './datas';

describe('datas no fuso do aparelho', () => {
  it('"AAAA-MM-DD" vira meia-noite local (mesmo dia, não o anterior)', () => {
    const d = dataLocal('2026-09-23');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 8, 23, 0]);
    expect(isoLocal(d)).toBe('2026-09-23');
  });
  it('data e hora completas continuam iguais', () => {
    expect(dataLocal('2026-09-23T15:00:00Z').getTime()).toBe(Date.parse('2026-09-23T15:00:00Z'));
    expect(dataLocal(0).getTime()).toBe(0);
  });
  it('hojeISO usa o relógio local', () => {
    const agora = new Date(2026, 8, 23, 23, 30);
    expect(hojeISO(agora)).toBe('2026-09-23');
  });
});
