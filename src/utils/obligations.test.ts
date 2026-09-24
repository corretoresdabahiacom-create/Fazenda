import { describe, it, expect, vi, afterEach } from 'vitest';
import { computeObligations, computeValidadeRH, mesDeInicio } from './obligations';
import { Animal, AnimalType, FarmSettings, FixedExpense, PPEItem, Certification } from '../types';

const settings: FarmSettings = { farmName: '', city: '' };

afterEach(() => vi.useRealTimers());

describe('custos fixos e aluguel não nascem atrasados', () => {
  it('custo fixo cadastrado hoje não gera "Mês Ant."', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 10)); // 24/09/2026
    const fixed: FixedExpense = { id: String(new Date(2026, 8, 24, 9).getTime()), description: 'Energia', dueDate: '5', value: 300, expenseType: 'Energia' };
    const alerts = computeObligations([], [], [fixed], settings);
    expect(alerts.find(a => a.id === `fixed-prev-${fixed.id}`)).toBeUndefined();
    // O mês do cadastro continua valendo.
    expect(alerts.find(a => a.id === `fixed-curr-${fixed.id}`)).toBeDefined();
  });

  it('custo fixo antigo continua avisando o mês anterior em aberto', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 10));
    const fixed: FixedExpense = { id: String(new Date(2026, 0, 10).getTime()), description: 'Internet', dueDate: '5', value: 100, expenseType: 'Internet' };
    const alerts = computeObligations([], [], [fixed], settings);
    expect(alerts.find(a => a.id === `fixed-prev-${fixed.id}`)).toBeDefined();
  });

  it('id sem data (ex.: "abc") mantém o comportamento antigo', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 10));
    const fixed: FixedExpense = { id: 'abc', description: 'X', dueDate: '5', value: 1, expenseType: 'Outro' };
    const alerts = computeObligations([], [], [fixed], settings);
    expect(alerts.find(a => a.id === 'fixed-prev-abc')).toBeDefined();
  });

  it('aluguel de lote que entrou este mês não cobra o mês anterior', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 10));
    const animal = { id: 'lote1', type: AnimalType.RENT, rentDueDay: 5, rentValue: 10, quantity: 2, lotName: 'L1', entryDate: '2026-09-20' } as Animal;
    const alerts = computeObligations([], [], [], settings, [animal]);
    expect(alerts.find(a => a.id === 'animal-rent-prev-lote1')).toBeUndefined();
  });
});

describe('mesDeInicio', () => {
  it('lê createdAt, data de início e id numérico', () => {
    expect(mesDeInicio({ createdAt: '2026-03-15T12:00:00.000Z' })).toBe('2026-03');
    expect(mesDeInicio({}, '2026-09-20')).toBe('2026-09');
    expect(mesDeInicio({ id: 'x' })).toBeNull();
  });
});

describe('validade de EPIs e certificações', () => {
  const hoje = new Date(2026, 8, 24);
  const epi = (id: string, expirationDate?: string): PPEItem => ({ id, itemName: 'Luva', employeeName: 'João', expirationDate, createdAt: '' });
  const cert = (id: string, expirationDate?: string): Certification => ({ id, name: 'NR-31', expirationDate, createdAt: '' });

  it('avisa vencido e vencendo em até 30 dias; ignora longe ou sem data', () => {
    const alerts = computeValidadeRH(
      [epi('a', '2026-09-20'), epi('b', '2026-10-20'), epi('c', '2026-12-31'), epi('d')],
      [cert('x', '2026-09-24')],
      [],
      hoje,
    );
    expect(alerts.map(a => a.id).sort()).toEqual(['certification-x', 'ppe-a', 'ppe-b']);
    expect(alerts.find(a => a.id === 'ppe-a')!.daysRemaining).toBe(-4);
    expect(alerts.find(a => a.id === 'certification-x')!.daysRemaining).toBe(0);
  });

  it('respeita o que já foi concluído', () => {
    expect(computeValidadeRH([epi('a', '2026-09-20')], [], ['ppe-a'], hoje)).toEqual([]);
  });

  it('computeObligations inclui os avisos quando recebe as listas', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 24, 10));
    const alerts = computeObligations([], [], [], settings, [], [], [], [], [], [], [], [], [], [epi('a', '2026-09-30')], []);
    expect(alerts.map(a => a.type)).toContain('ppe_expiration');
  });
});
