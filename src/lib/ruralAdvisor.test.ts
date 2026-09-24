/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { answerRuralQuestion, ehPerguntaDePreco, maquinasComRevisaoVencida, AdvisorContext } from './ruralAdvisor';
import { hojeISO, isoLocal } from './datas';
import { Machine, MachineType, MaintenanceRecord, MaintenanceType, FarmDocument } from '../types';

function ctxBase(extra: Partial<AdvisorContext> = {}): AdvisorContext {
  return {
    weather: null, accountsPayable: [], accountsReceivable: [], talhoes: [], individualAnimals: [],
    reproductionEvents: [], healthEvents: [], milkRecords: [], documents: [], machines: [],
    maintenanceRecords: [], inventory: [], ...extra,
  };
}

function mockCotacoes(tables: unknown[]) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ tables, fetchedAt: '2026-09-24T12:00:00Z' }), { status: 200 })));
}

const tabelaPracas = {
  heading: 'Boi Gordo - Praças',
  source: 'Scot Consultoria',
  rows: [
    ['Praça', 'À vista R$'],
    ['SP Barretos', '320,00'],
    ['GO Goiânia', '305,00'],
    ['MS Campo Grande', '310,00'],
  ],
};

describe('perguntas de preço', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('vaca sem tabela de vaca: não usa o preço do boi com rótulo trocado', async () => {
    mockCotacoes([tabelaPracas]);
    const r = await answerRuralQuestion('Qual o preço da vaca gorda em Barretos?', ctxBase());
    expect(r.answer).not.toContain('320,00');
    expect(r.answer).toMatch(/não uso o preço do boi gordo/i);
    expect(r.basedOnRealData).toBe(false);
  });

  it('vaca com tabela própria usa essa tabela', async () => {
    mockCotacoes([tabelaPracas, { heading: 'Vaca Gorda - Praças', source: 'Scot Consultoria', rows: [['Praça', 'À vista R$'], ['SP Barretos', '298,00']] }]);
    const r = await answerRuralQuestion('Qual o preço da vaca gorda em Barretos?', ctxBase());
    expect(r.answer).toContain('298,00');
    expect(r.answer).not.toContain('320,00');
  });

  it('sem local: não escolhe uma praça qualquer, lista as praças', async () => {
    mockCotacoes([tabelaPracas]);
    const r = await answerRuralQuestion('Qual o preço do boi gordo hoje?', ctxBase());
    expect(r.answer).not.toMatch(/320,00|305,00|310,00/);
    expect(r.answer).toContain('SP Barretos');
    expect(r.answer).toContain('Scot Consultoria');
  });

  it('local da pergunta acha a praça e cita a fonte', async () => {
    mockCotacoes([tabelaPracas]);
    const r = await answerRuralQuestion('Qual o preço do boi gordo em Goiânia hoje?', ctxBase());
    expect(r.answer).toContain('305,00');
    expect(r.answer).toContain('Boi Gordo - Praças');
    expect(r.basedOnRealData).toBe(true);
  });

  it('usa a cidade das configurações quando a pergunta não diz o local', async () => {
    mockCotacoes([tabelaPracas]);
    const r = await answerRuralQuestion('Qual o preço do boi gordo hoje?', ctxBase({ cidadeReferencia: 'Campo Grande, Mato Grosso do Sul' }));
    expect(r.answer).toContain('310,00');
    expect(r.answer).toContain('cidade cadastrada');
  });

  it('indicador por data: pega a linha mais recente', async () => {
    mockCotacoes([{ heading: 'Indicador do Boi Gordo', source: 'Cepea', rows: [['Data', 'R$/@'], ['22/09/2026', '318,00'], ['23/09/2026', '319,50']] }]);
    const r = await answerRuralQuestion('Qual o preço do boi gordo hoje?', ctxBase());
    expect(r.answer).toContain('319,50');
  });

  it('ehPerguntaDePreco reconhece a sugestão da tela', () => {
    expect(ehPerguntaDePreco('Qual o preço do boi gordo hoje?')).toBe(true);
    expect(ehPerguntaDePreco('Qual meu saldo financeiro?')).toBe(false);
  });
});

describe('roteamento e textos', () => {
  it('"Alguma vaca próxima do parto?" responde a previsão de parto, não a contagem', async () => {
    const amanha = new Date(); amanha.setDate(amanha.getDate() + 5);
    const r = await answerRuralQuestion('Alguma vaca próxima do parto?', ctxBase({
      individualAnimals: [{ id: 'a', status: 'active' } as any],
      reproductionEvents: [{ id: 'r', animalEarTag: 'V-12', expectedBirthDate: isoLocal(amanha) } as any],
    }));
    expect(r.answer).toContain('V-12');
    expect(r.answer).not.toMatch(/cadastrado\(s\) individualmente/);
  });

  it('"carrapato" não cai em documentos', async () => {
    const r = await answerRuralQuestion('como controlar carrapato?', ctxBase({ documents: [] }));
    expect(r.answer).not.toMatch(/documento\(s\) cadastrado/i);
  });

  it('documento vencido diz "venceu em"', async () => {
    const ontem = new Date(); ontem.setDate(ontem.getDate() - 3);
    const doc = { id: 'd', title: 'CCIR', expirationDate: isoLocal(ontem) } as FarmDocument;
    const r = await answerRuralQuestion('Tem documento vencendo?', ctxBase({ documents: [doc] }));
    expect(r.answer).toContain('CCIR venceu em');
  });

  it('saldo em reais no formato brasileiro', async () => {
    const r = await answerRuralQuestion('Qual meu saldo financeiro?', ctxBase({
      accountsPayable: [{ id: 'p', value: 1234.5, status: 'Pendente' } as any],
    }));
    expect(r.answer).toMatch(/R\$\s?1\.234,50/);
    expect(r.answer).not.toContain('1234.50');
  });

  it('clima com dado ausente não diz que está favorável', async () => {
    const r = await answerRuralQuestion('Posso pulverizar hoje?', ctxBase({
      weather: { fetchedAt: '', fonte: 'Open-Meteo', precipitationToday: null, windSpeedMaxToday: 10, windGustMaxToday: null, tempMaxToday: 30, tempMinToday: 15, alerts: [] },
    }));
    expect(r.answer).toMatch(/sem dado de chuva/);
    expect(r.answer).not.toMatch(/seguro/i);
  });
});

describe('maquinasComRevisaoVencida', () => {
  const m = (id: string, hourMeter?: number): Machine => ({ id, name: id, type: MachineType.TRATOR, hourMeter, createdAt: '' });
  const r = (machineId: string, date: string, next?: number): MaintenanceRecord => ({
    id: `${machineId}-${date}`, machineId, date, type: MaintenanceType.PREVENTIVA, nextServiceHourMeter: next, createdAt: '',
  });

  it('revisão antiga já feita não conta como pendente', () => {
    const out = maquinasComRevisaoVencida([m('T1', 1200)], [r('T1', '2026-01-10', 1000), r('T1', '2026-06-10', 1500)]);
    expect(out).toEqual([]);
  });

  it('última revisão vencida conta uma vez por máquina', () => {
    const out = maquinasComRevisaoVencida([m('T1', 1600)], [r('T1', '2026-01-10', 1000), r('T1', '2026-06-10', 1500)]);
    expect(out).toHaveLength(1);
    expect(out[0].proxima).toBe(1500);
  });

  it('sem horímetro atual não afirma nada', () => {
    expect(maquinasComRevisaoVencida([m('T1')], [r('T1', hojeISO(), 10)])).toEqual([]);
  });
});
