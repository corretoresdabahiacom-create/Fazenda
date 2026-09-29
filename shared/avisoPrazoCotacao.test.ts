import { describe, it, expect } from 'vitest';
import { avisosDePrazo } from './avisoPrazoCotacao';

const brt = (s: string) => Date.parse(s + '-03:00');
const iso = (s: string) => new Date(brt(s)).toISOString();
const base = { id: 'c1', produtoNome: 'BOI GORDO', praca: 'Feira de Santana', estado: 'Bahia', ativa: true, publicadoEm: iso('2026-09-28T08:00:00'), publicadoPorUid: 'uA', criadoPorUid: 'uX' };

describe('Aviso do último dia útil', () => {
  it('só avisa a partir da 00:00 do último dia útil (sexta, para quem publicou na segunda)', () => {
    expect(avisosDePrazo([base], brt('2026-10-01T23:00:00'))).toEqual([]);
    const [a] = avisosDePrazo([base], brt('2026-10-02T07:00:00'));
    expect(a).toMatchObject({ uid: 'uA', cotacaoId: 'c1' });
    expect(a.mensagem).toContain('domingo, 04/10 às 23:59');
    expect(a.mensagem).toContain('Confirmar preço');
  });
  it('se a tarefa atrasar, ainda avisa no fim de semana antes de sair do ar; depois, não', () => {
    expect(avisosDePrazo([base], brt('2026-10-03T07:00:00'))).toHaveLength(1);
    expect(avisosDePrazo([base], brt('2026-10-05T07:00:00'))).toEqual([]);
  });
  it('id do aviso é fixo por cotação e prazo (não duplica); preço confirmado gera outro', () => {
    const [a1] = avisosDePrazo([base], brt('2026-10-02T07:00:00'));
    const [a2] = avisosDePrazo([base], brt('2026-10-02T15:00:00'));
    expect(a1.idAviso).toBe(a2.idAviso);
    const [a3] = avisosDePrazo([{ ...base, publicadoEm: iso('2026-10-02T09:00:00') }], brt('2026-10-08T07:00:00'));
    expect(a3.idAviso).not.toBe(a1.idAviso);
  });
  it('excluída ou inativa não recebe aviso; sem publicadoPorUid vai para quem criou', () => {
    expect(avisosDePrazo([{ ...base, excluidoEm: iso('2026-10-01T10:00:00') }], brt('2026-10-02T07:00:00'))).toEqual([]);
    expect(avisosDePrazo([{ ...base, ativa: false }], brt('2026-10-02T07:00:00'))).toEqual([]);
    expect(avisosDePrazo([{ ...base, publicadoPorUid: undefined }], brt('2026-10-02T07:00:00'))[0].uid).toBe('uX');
  });
});
