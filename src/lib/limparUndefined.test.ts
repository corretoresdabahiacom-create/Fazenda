import { describe, it, expect } from 'vitest';
import { limparUndefined } from './limparUndefined';

describe('limparUndefined', () => {
  it('limpa undefined aninhado (venda de lote Próprio)', () => {
    const lote = { id: '1', isSold: true, saleDetails: { arrobaPrice: 300, buyerName: undefined, partnershipFarmShare: undefined, partnershipExitWeight: undefined } };
    expect(limparUndefined(lote)).toEqual({ id: '1', isSold: true, saleDetails: { arrobaPrice: 300 } });
  });
  it('limpa dentro de listas e mantém Date', () => {
    const d = new Date('2026-09-23T00:00:00Z');
    const r = limparUndefined({ h: [{ a: 1, b: undefined }, undefined], d });
    expect(r).toEqual({ h: [{ a: 1 }], d });
    expect(r.d).toBe(d);
  });
});
