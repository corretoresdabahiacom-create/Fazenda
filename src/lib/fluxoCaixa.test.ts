import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { calcularFluxoRealizado, despesaRealizada, mesDaData, EntradaFluxo } from './fluxoCaixa';
import { AccountPayable, AccountReceivable, AccountStatus, Animal, AnimalCategory, AnimalType, EmployeePayment, EmployeeRole, Expense, ExpenseType, PaymentType } from '../types';

// Fuso do Brasil: é aqui que new Date('AAAA-MM-DD') jogaria o dia 1º para o mês anterior.
let tzOriginal: string | undefined;
beforeAll(() => { tzOriginal = process.env.TZ; process.env.TZ = 'America/Sao_Paulo'; });
afterAll(() => { if (tzOriginal === undefined) delete process.env.TZ; else process.env.TZ = tzOriginal; });

// "hoje" fixo e bem à frente: os testes de meses não dependem do relógio.
const vazio = (): EntradaFluxo => ({ accountsPayable: [], accountsReceivable: [], expenses: [], payments: [], animals: [], hoje: '2030-12-31' });

const pagar = (p: Partial<AccountPayable>): AccountPayable => ({
  id: Math.random().toString(), description: 'x', status: AccountStatus.PAGO, createdAt: '2026-01-01T00:00:00Z', ...p,
});
const receber = (p: Partial<AccountReceivable>): AccountReceivable => ({
  id: Math.random().toString(), description: 'x', status: AccountStatus.PAGO, createdAt: '2026-01-01T00:00:00Z', ...p,
});
const despesa = (p: Partial<Expense>): Expense => ({
  id: Math.random().toString(), date: '2026-09-10', type: ExpenseType.OTHER, description: 'x', value: 0, ...p,
});
const pagamento = (p: Partial<EmployeePayment>): EmployeePayment => ({
  id: Math.random().toString(), date: '2026-09-10', employeeName: 'Zé', role: EmployeeRole.COWBOY,
  paymentType: PaymentType.SALARY, totalValue: 0, ...p,
});
const lote = (p: Partial<Animal>): Animal => ({
  id: Math.random().toString(), type: AnimalType.OWN, category: AnimalCategory.BULL, breed: '', quantity: 10, lotName: 'L',
  entryDate: '2026-01-15', currentPastureId: '', pastureHistory: [], averageWeight: 400, purchasePrice: 0, costs: 0, revenue: 0,
  isSold: false, ...p,
} as Animal);
const vendido = (tipo: AnimalType, data: string, total: number, custos = 0): Animal => lote({
  type: tipo, isSold: true,
  saleDetails: { saleDate: data, arrobaPrice: 0, averageWeight: 0, totalSaleValue: total, grossProfit: 0, netProfit: 0, shippingCost: custos },
});

describe('mesDaData', () => {
  it('dia 1º e dia 31 ficam no próprio mês (fuso local)', () => {
    expect(new Date('2026-09-01').getMonth()).toBe(7); // o bug que evitamos: UTC cai em agosto
    expect(mesDaData('2026-09-01')).toBe('2026-09');
    expect(mesDaData('2026-08-31')).toBe('2026-08');
    expect(mesDaData('2026-12-31')).toBe('2026-12');
    expect(mesDaData('2027-01-01')).toBe('2027-01');
  });
  it('data inválida, vazia ou inexistente no calendário não vale', () => {
    expect(mesDaData('')).toBeNull();
    expect(mesDaData(undefined)).toBeNull();
    expect(mesDaData('abc')).toBeNull();
    expect(mesDaData('2026-02-31')).toBeNull();
  });
});

describe('despesaRealizada (regra da Central de Obrigações)', () => {
  it('sem vencimento = gasto à vista, no dia do lançamento', () => {
    expect(despesaRealizada(despesa({ date: '2026-09-05' }))).toEqual({ data: '2026-09-05', peloVencimento: false });
    expect(despesaRealizada(despesa({ date: '2026-09-05', dueDate: '' }))).toEqual({ data: '2026-09-05', peloVencimento: false });
  });
  it('com vencimento só conta quando paga, no mês do vencimento', () => {
    expect(despesaRealizada(despesa({ dueDate: '2026-10-10' }))).toBe('em_aberto');
    expect(despesaRealizada(despesa({ dueDate: '2026-10-10', status: 'pending' }))).toBe('em_aberto');
    expect(despesaRealizada(despesa({ date: '2026-09-05', dueDate: '2026-10-10', status: 'paid' }))).toEqual({ data: '2026-10-10', peloVencimento: true });
  });
  it('paga com vencimento ilegível usa a data do lançamento', () => {
    expect(despesaRealizada(despesa({ date: '2026-09-05', dueDate: 'xx', status: 'paid' }))).toEqual({ data: '2026-09-05', peloVencimento: false });
  });
  it("marcada 'pending' sem vencimento não conta", () => {
    expect(despesaRealizada(despesa({ status: 'pending' }))).toBe('em_aberto');
  });
});

describe('calcularFluxoRealizado', () => {
  it('sem nada lançado: nenhum mês e totais zerados', () => {
    const r = calcularFluxoRealizado(vazio());
    expect(r.meses).toEqual([]);
    expect(r.totais.saldo).toBe(0);
    expect(r.mesesOmitidos).toBe(0);
  });

  it('separa por mês local (dia 1º e 31) e por fonte', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      accountsReceivable: [receber({ value: 1000, receivedDate: '2026-09-01', dueDate: '2026-08-20' })],
      accountsPayable: [pagar({ value: 300, paidDate: '2026-08-31' })],
      expenses: [despesa({ date: '2026-09-30', value: 50 })],
      payments: [pagamento({ date: '2026-08-01', totalValue: 200 })],
      animals: [vendido(AnimalType.OWN, '2026-09-15', 5000)],
    });
    expect(r.meses.map(m => m.mes)).toEqual(['2026-08', '2026-09']);
    const [ago, set] = r.meses;
    expect(ago.entradas).toEqual({ contasReceber: 0, vendasGado: 0, aluguelPasto: 0, total: 0 });
    expect(ago.saidas).toEqual({ contasPagar: 300, despesas: 0, funcionarios: 200, custosVenda: 0, comprasGado: 0, total: 500 });
    expect(ago.saldo).toBe(-500);
    // totalSaleValue é o valor total do lote: não multiplica pela quantidade
    expect(set.entradas).toEqual({ contasReceber: 1000, vendasGado: 5000, aluguelPasto: 0, total: 6000 });
    expect(set.saidas).toEqual({ contasPagar: 0, despesas: 50, funcionarios: 0, custosVenda: 0, comprasGado: 0, total: 50 });
    expect(set.saldo).toBe(5950);
    expect(r.totais.entradas.total).toBe(6000);
    expect(r.totais.saidas.total).toBe(550);
    expect(r.totais.saldo).toBe(5450);
  });

  it('só contas com status Pago entram (pendente e atrasado ficam de fora)', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      accountsPayable: [
        pagar({ value: 100, paidDate: '2026-09-02' }),
        pagar({ value: 999, status: AccountStatus.PENDENTE, dueDate: '2026-09-02' }),
        pagar({ value: 888, status: AccountStatus.ATRASADO, dueDate: '2026-09-02' }),
      ],
      accountsReceivable: [receber({ value: 777, status: AccountStatus.PENDENTE, dueDate: '2026-09-02' })],
    });
    expect(r.meses).toHaveLength(1);
    expect(r.meses[0].saidas.contasPagar).toBe(100);
    expect(r.meses[0].entradas.total).toBe(0);
  });

  it('conta paga sem data de pagamento entra pelo vencimento e fica sinalizada; sem nenhuma data, fica de fora', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      accountsReceivable: [
        receber({ value: 400, dueDate: '2026-07-31' }),
        receber({ value: 10, receivedDate: '2026-07-01', dueDate: '2026-06-01' }),
        receber({ value: 99 }),
      ],
      accountsPayable: [pagar({ value: 60, dueDate: '2026-07-01' })],
    });
    expect(r.meses.map(m => m.mes)).toEqual(['2026-07']);
    expect(r.meses[0].entradas.contasReceber).toBe(410);
    expect(r.meses[0].saidas.contasPagar).toBe(60);
    expect(r.meses[0].contasPorVencimento).toBe(2);
    expect(r.avisos.contasPorVencimento).toBe(2);
    expect(r.avisos.semData).toBe(1);
  });

  it('despesas: sem vencimento e pagas entram; com vencimento em aberto não', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      expenses: [
        despesa({ date: '2026-09-01', value: 100 }),
        despesa({ date: '2026-09-01', dueDate: '2026-10-31', value: 250, status: 'paid' }),
        despesa({ date: '2026-09-01', dueDate: '2026-10-31', value: 999 }),
        despesa({ date: '2026-09-01', dueDate: '2026-10-31', value: 999, status: 'pending' }),
      ],
    });
    expect(r.meses.map(m => [m.mes, m.saidas.despesas])).toEqual([['2026-09', 100], ['2026-10', 250]]);
    expect(r.meses[1].despesasPorVencimento).toBe(1);
    expect(r.avisos.despesasPorVencimento).toBe(1);
    expect(r.avisos.despesasEmAberto).toBe(2);
  });

  it('vendas pelo lote com a regra dos Relatórios; compras dos lotes Próprios; custos da venda', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      animals: [
        vendido(AnimalType.OWN, '2026-09-10', 1000, 50),
        vendido(AnimalType.PARTIAL, '2026-09-11', 400),
        vendido(AnimalType.RENT, '2026-09-12', 300),
        vendido(AnimalType.THIRD_PARTY, '2026-09-13', 9999),
        lote({ type: AnimalType.OWN, purchasePrice: 2000, quantity: 3, entryDate: '2026-08-05' }),
        lote({ type: AnimalType.RENT, purchasePrice: 2000, quantity: 3, entryDate: '2026-08-05' }),
      ],
    });
    expect(r.totais.entradas.vendasGado).toBe(1400);
    expect(r.totais.entradas.aluguelPasto).toBe(300);
    expect(r.totais.saidas.custosVenda).toBe(50);
    expect(r.totais.saidas.comprasGado).toBe(6000);
    expect(r.avisos.vendasDeTerceiros).toBe(1);
  });

  it('lançamento com data depois de hoje não entra e é contado', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      hoje: '2026-09-24',
      payments: [pagamento({ date: '2026-09-24', totalValue: 10 }), pagamento({ date: '2026-09-25', totalValue: 99 })],
      expenses: [despesa({ date: '2099-01-01', value: 5 })],
    });
    expect(r.totais.saidas.funcionarios).toBe(10);
    expect(r.totais.saidas.despesas).toBe(0);
    expect(r.avisos.futuros).toBe(2);
    expect(r.meses.map(m => m.mes)).toEqual(['2026-09']);
  });

  it('mostra só os 12 meses mais recentes com movimento, em ordem', () => {
    const payments: EmployeePayment[] = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(2025, i, 1); // jan/2025 .. fev/2026
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      payments.push(pagamento({ date: iso, totalValue: 10 }));
    }
    const r = calcularFluxoRealizado({ ...vazio(), payments: payments.reverse() });
    expect(r.meses).toHaveLength(12);
    expect(r.meses[0].mes).toBe('2025-03');
    expect(r.meses[11].mes).toBe('2026-02');
    expect(r.mesesOmitidos).toBe(2);
    expect(r.totais.saidas.funcionarios).toBe(120);
    expect(r.totais.saldo).toBe(-120);
  });

  it('soma em centavos sem erro de arredondamento', () => {
    const r = calcularFluxoRealizado({
      ...vazio(),
      expenses: [despesa({ value: 0.1 }), despesa({ value: 0.2 })],
    });
    expect(r.meses[0].saidas.despesas).toBe(0.3);
    expect(r.totais.saldo).toBe(-0.3);
  });
});
