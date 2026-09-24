import { describe, it, expect } from 'vitest';
import { calcularVenda, pesoDeEntrada } from './vendaLote';
import { AnimalType } from '../types';

const base: any = { id: '1', quantity: 10, entryDate: '2026-01-01', averageWeight: 450, type: AnimalType.OWN, purchasePrice: 2000 };
const form = { saleDate: '2026-07-01', arrobaPrice: 300, averageWeight: 480, shippingCost: 100, funruralPct: 1.5, taxesCost: 0, otherSaleCosts: 0, partnershipFarmShare: 50 };

describe('calcularVenda', () => {
  it('Funrural é % da receita bruta, não reais', () => {
    const r = calcularVenda(base, form);
    expect(r.receitaBruta).toBeCloseTo(480 / 30 * 10 * 300); // 48.000
    expect(r.funruralValor).toBeCloseTo(720);                 // 1,5% de 48.000
    expect(r.deducoes).toBeCloseTo(820);
    expect(r.lucroLiquido).toBeCloseTo(48000 - 20000 - 820);
  });
  it('Meia: ganho a partir do peso de ENTRADA, não da última pesagem', () => {
    const meia: any = { ...base, type: AnimalType.PARTIAL, entryWeight: 300, averageWeight: 450, weightHistory: [{ date: '2026-05-01', weight: 450 }] };
    const r = calcularVenda(meia, { ...form, averageWeight: 480 });
    expect(r.ganhoKgCab).toBe(180);
    expect(r.receitaBruta).toBeCloseTo(180 / 30 * 10 * 300 * 0.5);
  });
  it('lote antigo sem peso de entrada usa a pesagem mais antiga', () => {
    expect(pesoDeEntrada({ ...base, weightHistory: [{ date: '2026-05-01', weight: 400 }, { date: '2026-02-01', weight: 320 }] } as any))
      .toEqual({ peso: 320, origem: 'primeira pesagem' });
    expect(pesoDeEntrada(base as any)).toEqual({ peso: 450, origem: 'cadastro' });
  });
  it('peso de entrada estimado pela IA vem marcado', () => {
    expect(pesoDeEntrada({ ...base, entryWeight: 280, entryWeightEstimadoIA: true } as any))
      .toEqual({ peso: 280, origem: 'entrada', estimadoIA: true });
  });
});
