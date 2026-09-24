/**
 * Fluxo de caixa REALIZADO por mês: o dinheiro que já entrou e já saiu,
 * somando o que está lançado em várias telas do app.
 *
 * Fontes e regras (só dados lançados; nada é estimado):
 *
 * ENTRADAS
 *  - Contas a Receber com status "Pago", no mês de `receivedDate`. Conta
 *    antiga sem essa data entra pelo vencimento (`dueDate`) e é contada em
 *    `porVencimento` para a tela avisar. Sem nenhuma das duas: fica de fora
 *    (`semData`).
 *  - Vendas de gado: lotes vendidos (saleDetails), no mês de `saleDate`, pelo
 *    `totalSaleValue` (valor bruto da venda; na Meia, só a parte da fazenda),
 *    com a MESMA regra dos Relatórios: Próprio e Meia são venda; Aluguel é
 *    o aluguel de pasto calculado na saída (linha própria); Terceiros e
 *    Outro não são receita da fazenda (gado alheio) e ficam de fora.
 *    Usa o lote, e não o histórico de transações: se a gravação da
 *    transação falhou, a venda continua no lote.
 *
 * SAÍDAS
 *  - Contas a Pagar com status "Pago", no mês de `paidDate` (mesma regra de
 *    vencimento/sem data das contas a receber).
 *  - Despesas (tela Despesas): ver `despesaRealizada` abaixo.
 *  - Pagamentos de funcionários: todos são pagamentos já feitos, no mês de
 *    `date`, pelo `totalValue`.
 *  - Custos da venda (frete, Funrural, impostos, outros) dos mesmos lotes, no
 *    mês da venda.
 *  - Compras de gado: lotes Próprios com valor de compra (por cabeça ×
 *    quantidade), no mês de entrada (`entryDate`).
 *
 * Lançamento com data depois de hoje não entra (ainda não aconteceu); a
 * tela mostra quantos ficaram de fora.
 *
 * Datas "AAAA-MM-DD" são lidas no fuso do aparelho (dataLocal): o dia 1º
 * fica no próprio mês, não escorrega para o mês anterior.
 */
import { AccountPayable, AccountReceivable, AccountStatus, Animal, AnimalType, EmployeePayment, Expense } from '../types';
import { dataLocal, isoLocal, hojeISO } from './datas';

export interface EntradasMes { contasReceber: number; vendasGado: number; aluguelPasto: number; total: number }
export interface SaidasMes { contasPagar: number; despesas: number; funcionarios: number; custosVenda: number; comprasGado: number; total: number }

export interface MesFluxo {
  /** "AAAA-MM" */
  mes: string;
  entradas: EntradasMes;
  saidas: SaidasMes;
  saldo: number;
  /** Contas pagas/recebidas deste mês que entraram pelo vencimento (sem data de pagamento/recebimento). */
  contasPorVencimento: number;
  /** Despesas pagas deste mês que entraram pelo vencimento (o app não guarda o dia em que foram pagas). */
  despesasPorVencimento: number;
}

export interface FluxoRealizado {
  /** Até 12 meses mais recentes com movimento, do mais antigo ao mais novo. */
  meses: MesFluxo[];
  /** Soma dos meses mostrados. */
  totais: { entradas: EntradasMes; saidas: SaidasMes; saldo: number };
  /** Meses mais antigos que também têm movimento, mas não couberam nos 12. */
  mesesOmitidos: number;
  avisos: {
    /** Nos meses mostrados: contas pagas/recebidas sem data de pagamento/recebimento, contadas pelo vencimento. */
    contasPorVencimento: number;
    /** Nos meses mostrados: despesas pagas com vencimento, contadas pelo vencimento. */
    despesasPorVencimento: number;
    /** Despesas com vencimento que ainda não foram marcadas como pagas (não entram). */
    despesasEmAberto: number;
    /** Vendas de lotes de Terceiros/Outro (gado alheio: não é receita da fazenda). */
    vendasDeTerceiros: number;
    /** Lançamentos com data depois de hoje (ainda não aconteceram; não entram). */
    futuros: number;
    /** Lançamentos realizados sem data que dê para ler (não entram). */
    semData: number;
  };
}

export interface EntradaFluxo {
  accountsPayable: AccountPayable[];
  accountsReceivable: AccountReceivable[];
  expenses: Expense[];
  payments: EmployeePayment[];
  animals: Animal[];
  /** "AAAA-MM-DD" de hoje (testes); padrão: hoje no aparelho. */
  hoje?: string;
}

export const MAX_MESES_FLUXO = 12;

const AAAA_MM_DD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "AAAA-MM" da data, no fuso do aparelho; null se não houver data válida. */
export function mesDaData(data: string | null | undefined): string | null {
  if (typeof data !== 'string' || !data.trim()) return null;
  const txt = data.trim();
  const d = dataLocal(txt);
  if (Number.isNaN(d.getTime())) return null;
  // "2026-02-31" viraria 3 de março: data de calendário que não existe não vale.
  if (AAAA_MM_DD.test(txt) && isoLocal(d) !== txt) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

const valor = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const centavos = (v: number) => Math.round(Number((v * 100).toFixed(6))) / 100;

/**
 * Despesa da tela Despesas que já virou dinheiro saído, pela regra do
 * próprio app:
 *  - A tela Despesas não tem campo de situação. Quem marca uma despesa como
 *    paga é a Central de Obrigações ("concluir" grava status 'paid'), e ela
 *    só cobra despesas COM vencimento que não estejam 'paid'
 *    (utils/obligations.ts). Os Relatórios contam todas pela data de
 *    lançamento.
 *  - Logo: SEM vencimento = gasto à vista, realizado no dia do lançamento
 *    (`date`) — salvo se estiver marcada explicitamente como 'pending'
 *    (nenhuma tela grava isso hoje; respeitamos se aparecer).
 *  - COM vencimento: só é realizada com status 'paid'. O app não guarda o
 *    dia do pagamento, então ela entra no mês do vencimento (sinalizado;
 *    se o vencimento for ilegível, no dia do lançamento).
 *    Com vencimento e sem 'paid' = em aberto, não entra.
 */
export function despesaRealizada(e: Expense): { data: string; peloVencimento: boolean } | 'em_aberto' {
  const temVencimento = typeof e.dueDate === 'string' && e.dueDate.trim() !== '';
  if (e.status === 'paid') {
    return temVencimento && mesDaData(e.dueDate)
      ? { data: e.dueDate as string, peloVencimento: true }
      : { data: e.date, peloVencimento: false };
  }
  if (temVencimento || e.status === 'pending') return 'em_aberto';
  return { data: e.date, peloVencimento: false };
}

function mesVazio(mes: string): MesFluxo {
  return {
    mes,
    entradas: { contasReceber: 0, vendasGado: 0, aluguelPasto: 0, total: 0 },
    saidas: { contasPagar: 0, despesas: 0, funcionarios: 0, custosVenda: 0, comprasGado: 0, total: 0 },
    saldo: 0,
    contasPorVencimento: 0,
    despesasPorVencimento: 0,
  };
}

export function calcularFluxoRealizado(dados: EntradaFluxo): FluxoRealizado {
  const porMes = new Map<string, MesFluxo>();
  const avisos: FluxoRealizado['avisos'] = {
    contasPorVencimento: 0, despesasPorVencimento: 0, despesasEmAberto: 0, vendasDeTerceiros: 0, futuros: 0, semData: 0,
  };
  const hoje = dados.hoje || hojeISO();

  const noMes = (data: string | null | undefined): MesFluxo | null => {
    const mes = mesDaData(data);
    if (!mes) { avisos.semData++; return null; }
    // Ainda não aconteceu (ou data digitada errado no futuro): fica de fora.
    if (isoLocal(dataLocal((data as string).trim())) > hoje) { avisos.futuros++; return null; }
    let m = porMes.get(mes);
    if (!m) { m = mesVazio(mes); porMes.set(mes, m); }
    return m;
  };

  // Conta paga/recebida: data da quitação; sem ela, o vencimento (sinalizado).
  const lancarConta = (
    conta: { status: AccountStatus; dueDate?: string; value?: number },
    dataQuitacao: string | undefined,
    somar: (m: MesFluxo, v: number) => void,
  ) => {
    if (conta.status !== AccountStatus.PAGO) return;
    const usarQuitacao = !!mesDaData(dataQuitacao);
    const m = noMes(usarQuitacao ? dataQuitacao : conta.dueDate);
    if (!m) return;
    if (!usarQuitacao) m.contasPorVencimento++;
    somar(m, valor(conta.value));
  };

  for (const c of dados.accountsReceivable || []) {
    lancarConta(c, c.receivedDate, (m, v) => { m.entradas.contasReceber += v; });
  }
  for (const c of dados.accountsPayable || []) {
    lancarConta(c, c.paidDate, (m, v) => { m.saidas.contasPagar += v; });
  }

  for (const e of dados.expenses || []) {
    const r = despesaRealizada(e);
    if (r === 'em_aberto') { avisos.despesasEmAberto++; continue; }
    const m = noMes(r.data);
    if (!m) continue;
    if (r.peloVencimento) m.despesasPorVencimento++;
    m.saidas.despesas += valor(e.value);
  }

  for (const p of dados.payments || []) {
    const m = noMes(p.date);
    if (m) m.saidas.funcionarios += valor(p.totalValue);
  }

  for (const a of dados.animals || []) {
    // Compra: lote Próprio com valor de compra por cabeça.
    if (a.type === AnimalType.OWN && valor(a.purchasePrice) > 0 && valor(a.quantity) > 0) {
      const m = noMes(a.entryDate);
      if (m) m.saidas.comprasGado += valor(a.purchasePrice) * valor(a.quantity);
    }
    const v = a.isSold ? a.saleDetails : undefined;
    if (!v) continue;
    if (a.type !== AnimalType.OWN && a.type !== AnimalType.PARTIAL && a.type !== AnimalType.RENT) {
      avisos.vendasDeTerceiros++;
      continue;
    }
    const m = noMes(v.saleDate);
    if (!m) continue;
    if (a.type === AnimalType.RENT) m.entradas.aluguelPasto += valor(v.totalSaleValue);
    else m.entradas.vendasGado += valor(v.totalSaleValue);
    m.saidas.custosVenda += valor(v.shippingCost) + valor(v.funruralCost) + valor(v.taxesCost) + valor(v.otherSaleCosts);
  }

  const todos = [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes));
  const meses = todos.slice(-MAX_MESES_FLUXO);

  const totais: FluxoRealizado['totais'] = {
    entradas: { contasReceber: 0, vendasGado: 0, aluguelPasto: 0, total: 0 },
    saidas: { contasPagar: 0, despesas: 0, funcionarios: 0, custosVenda: 0, comprasGado: 0, total: 0 },
    saldo: 0,
  };

  for (const m of meses) {
    m.entradas.contasReceber = centavos(m.entradas.contasReceber);
    m.entradas.vendasGado = centavos(m.entradas.vendasGado);
    m.entradas.aluguelPasto = centavos(m.entradas.aluguelPasto);
    m.entradas.total = centavos(m.entradas.contasReceber + m.entradas.vendasGado + m.entradas.aluguelPasto);
    m.saidas.contasPagar = centavos(m.saidas.contasPagar);
    m.saidas.despesas = centavos(m.saidas.despesas);
    m.saidas.funcionarios = centavos(m.saidas.funcionarios);
    m.saidas.custosVenda = centavos(m.saidas.custosVenda);
    m.saidas.comprasGado = centavos(m.saidas.comprasGado);
    m.saidas.total = centavos(m.saidas.contasPagar + m.saidas.despesas + m.saidas.funcionarios + m.saidas.custosVenda + m.saidas.comprasGado);
    m.saldo = centavos(m.entradas.total - m.saidas.total);

    totais.entradas.contasReceber += m.entradas.contasReceber;
    totais.entradas.vendasGado += m.entradas.vendasGado;
    totais.entradas.aluguelPasto += m.entradas.aluguelPasto;
    totais.saidas.contasPagar += m.saidas.contasPagar;
    totais.saidas.despesas += m.saidas.despesas;
    totais.saidas.funcionarios += m.saidas.funcionarios;
    totais.saidas.custosVenda += m.saidas.custosVenda;
    totais.saidas.comprasGado += m.saidas.comprasGado;
    avisos.contasPorVencimento += m.contasPorVencimento;
    avisos.despesasPorVencimento += m.despesasPorVencimento;
  }
  totais.entradas.contasReceber = centavos(totais.entradas.contasReceber);
  totais.entradas.vendasGado = centavos(totais.entradas.vendasGado);
  totais.entradas.aluguelPasto = centavos(totais.entradas.aluguelPasto);
  totais.entradas.total = centavos(totais.entradas.contasReceber + totais.entradas.vendasGado + totais.entradas.aluguelPasto);
  totais.saidas.contasPagar = centavos(totais.saidas.contasPagar);
  totais.saidas.despesas = centavos(totais.saidas.despesas);
  totais.saidas.funcionarios = centavos(totais.saidas.funcionarios);
  totais.saidas.custosVenda = centavos(totais.saidas.custosVenda);
  totais.saidas.comprasGado = centavos(totais.saidas.comprasGado);
  totais.saidas.total = centavos(totais.saidas.contasPagar + totais.saidas.despesas + totais.saidas.funcionarios + totais.saidas.custosVenda + totais.saidas.comprasGado);
  totais.saldo = centavos(totais.entradas.total - totais.saidas.total);

  return { meses, totais, mesesOmitidos: todos.length - meses.length, avisos };
}
