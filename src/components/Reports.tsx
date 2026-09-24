/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal, hojeISO } from '../lib/datas';
import React, { useMemo, useState } from 'react';
import { 
  Download, Filter, FileText, Printer, ChevronDown, Beef, Calendar, User, Tag, Scale, 
  Hash, Users, Briefcase, TrendingUp, Coins, ShoppingCart, Landmark, ArrowRightLeft, 
  Warehouse, PieChart, ShieldAlert, BadgeInfo, HelpCircle, FileCheck
} from 'lucide-react';
import { EmployeePayment, Expense, Animal, TransactionHistory, Employee, Pasture, AnimalType, FixedExpense } from '../types';
import { EXPENSE_TYPES, EMPLOYEE_ROLES, ANIMAL_CATEGORIES, ANIMAL_TYPES, PASTURE_TYPES } from '../constants';
import { format, differenceInDays, parseISO, startOfMonth, endOfMonth, isWithinInterval } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { motion, AnimatePresence } from 'motion/react';
import { useFirebase } from '../contexts/FirebaseContext';
import { jsPDF } from 'jspdf';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface Props {
  payments: EmployeePayment[];
  expenses: Expense[];
  animals: Animal[];
  transactions: TransactionHistory[];
  pastures: Pasture[];
}

// Data vazia ou inválida vira null. format() de data inválida lança
// RangeError e derrubava a tela inteira de Relatórios.
function dataOuNull(v: string | null | undefined): Date | null {
  if (!v) return null;
  const d = dataLocal(v);
  return isNaN(d.getTime()) ? null : d;
}

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export default function Reports({ payments, expenses, animals, transactions, pastures }: Props) {
  const { employees, fixedExpenses, inventory, settings, activeProperty } = useFirebase();

  // Primary active reports page tab
  const [activeTab, setActiveTab ] = useState<'financial' | 'employees' | 'livestock' | 'commercial'>('financial');

  const [reportType, setReportType] = useState<'monthly' | 'daily' | 'custom'>('monthly');
  const [selectedMonth, setSelectedMonth] = useState(hojeISO().slice(0, 7)); // YYYY-MM, mês local do aparelho
  const [selectedDate, setSelectedDate] = useState(hojeISO()); // YYYY-MM-DD
  const [startDate, setStartDate] = useState(hojeISO());
  const [endDate, setEndDate] = useState(hojeISO());

  // Individual worker selector filter
  const [focusedEmployeeId, setFocusedEmployeeId] = useState<string>('ALL');

  // Dates parsing for ledger
  const dateInterval = useMemo(() => {
    let start: Date;
    let end: Date;

    if (reportType === 'monthly') {
      start = startOfMonth(parseISO(`${selectedMonth}-01`));
      end = endOfMonth(start);
    } else if (reportType === 'daily') {
      const d = parseISO(selectedDate);
      start = new Date(d.setHours(0,0,0,0));
      end = new Date(d.setHours(23,59,59,999));
    } else {
      start = new Date(parseISO(startDate).setHours(0,0,0,0));
      end = new Date(parseISO(endDate).setHours(23,59,59,999));
    }
    return { start, end };
  }, [reportType, selectedMonth, selectedDate, startDate, endDate]);

  // Custos fixos PAGOS (marcados na Central de Obrigações). Usa o valor
  // guardado no pagamento; para marcas antigas, sem valor guardado, usa o
  // custo fixo cadastrado (se ainda existir).
  const fixosPagos = useMemo(() => {
    const lista: { chave: string; descricao: string; valor: number; data: Date; mes: string }[] = [];
    const guardados = settings?.pagamentosFixos || {};
    const porId = new Map<string, FixedExpense>((fixedExpenses || []).map(f => [f.id, f] as [string, FixedExpense]));
    for (const chave of settings?.concludedObligations || []) {
      const m = /^(.+)-(\d{4})-(\d{2})$/.exec(chave);
      if (!m) continue;
      const f = porId.get(m[1]);
      const info = guardados[chave] || (f ? { valor: f.value || 0, dia: Number(f.dueDate) || 1, descricao: f.description } : null);
      if (!info) continue; // não é custo fixo (ex.: aluguel) ou foi excluído antes de guardarmos o valor
      const ano = Number(m[2]), mes = Number(m[3]) - 1;
      const ultimo = new Date(ano, mes + 1, 0).getDate();
      lista.push({ chave, descricao: info.descricao, valor: info.valor, data: new Date(ano, mes, Math.min(info.dia || 1, ultimo)), mes: `${m[2]}-${m[3]}` });
    }
    return lista;
  }, [settings, fixedExpenses]);

  // General Financial results computing
  const reportData = useMemo(() => {
    const { start, end } = dateInterval;

    // parseISO lê "AAAA-MM-DD" no fuso local. new Date() lia em UTC e
    // jogava o lançamento do dia 1º para o mês anterior.
    const filteredExpenses = expenses.filter(e => {
      const d = e.date ? parseISO(e.date) : null;
      return !!d && d >= start && d <= end;
    });

    const filteredPayments = payments.filter(p => {
      const d = p.date ? parseISO(p.date) : null;
      return !!d && d >= start && d <= end;
    });

    const totalExp = filteredExpenses.reduce((acc, e) => acc + e.value, 0);
    const totalPay = filteredPayments.reduce((acc, p) => acc + p.totalValue, 0);

    // Custos fixos pagos cujo vencimento cai no período. Antes os custos
    // fixos não entravam no lucro.
    const filteredFixos = fixosPagos.filter(x => x.data >= start && x.data <= end);
    const totalFixosPagos = filteredFixos.reduce((acc, x) => acc + x.valor, 0);

    return {
      expenses: filteredExpenses,
      payments: filteredPayments,
      fixos: filteredFixos,
      fixosPagos: totalFixosPagos,
      total: totalExp + totalPay + totalFixosPagos,
      countExp: filteredExpenses.length + filteredFixos.length,
      countPay: filteredPayments.length
    };
  }, [dateInterval, expenses, payments, fixosPagos]);

  // Cabeças ainda no pasto (lotes não vendidos).
  const cabecasAtivas = animals.reduce((soma, a) => soma + (a.isSold ? 0 : (a.quantity || 0)), 0);

  // Active cattle list inside filters
  const activeAndSoldAnimals = useMemo(() => {
    return animals.map(a => {
      // Sem data de entrada válida não há como calcular tempo nem ano:
      // fica null e a tabela mostra "—".
      const entrada = dataOuNull(a.entryDate);
      const saida = a.isSold && a.saleDetails ? dataOuNull(a.saleDetails.saleDate) : new Date();
      const stayDays = entrada && saida ? differenceInDays(saida, entrada) : null;
      return {
        ...a,
        entrada,
        stayDays,
        stayMonths: stayDays != null ? Math.max(1, Math.round(stayDays / 30)) : null,
        entryYear: entrada ? entrada.getFullYear() : null
      };
    });
  }, [animals]);

  // Category and Breed statistics calculators
  const cattleAnalyticsGrouped = useMemo(() => {
    const breedBreakdown: Record<string, { count: number, heads: number, costs: number }> = {};
    const categoryBreakdown: Record<string, { count: number, heads: number, costs: number }> = {};

    animals.forEach(a => {
      // Sem raça/categoria cadastrada: diz que não foi informado, em vez
      // de inventar "Nelore" ou "Bois Gordos".
      const breed = a.breed || 'Raça não informada';
      const cat = a.category || 'Categoria não informada';

      if (!breedBreakdown[breed]) breedBreakdown[breed] = { count: 0, heads: 0, costs: 0 };
      breedBreakdown[breed].count += 1;
      breedBreakdown[breed].heads += a.quantity || 0;
      breedBreakdown[breed].costs += (a.purchasePrice || 0) * (a.quantity || 0);

      if (!categoryBreakdown[cat]) categoryBreakdown[cat] = { count: 0, heads: 0, costs: 0 };
      categoryBreakdown[cat].count += 1;
      categoryBreakdown[cat].heads += a.quantity || 0;
      categoryBreakdown[cat].costs += (a.purchasePrice || 0) * (a.quantity || 0);
    });

    return {
      breeds: Object.entries(breedBreakdown).map(([name, data]) => ({ name, ...data })),
      categories: Object.entries(categoryBreakdown).map(([name, data]) => ({ name, ...data })),
    };
  }, [animals]);

  // Employee Payroll Analysis
  const employeePaymentsBreakdown = useMemo(() => {
    const roleSalarySum: Record<string, number> = {};
    const individualExpensesSum: Record<string, { total: number, paymentsCount: number }> = {};

    employees.forEach(emp => {
      individualExpensesSum[emp.id] = { total: 0, paymentsCount: 0 };
    });

    payments.forEach(p => {
      const role = p.role || 'Geral/Outros';
      roleSalarySum[role] = (roleSalarySum[role] || 0) + (p.totalValue || 0);

      // find employee by name to sum up
      const matchedEmp = employees.find(e => e.name.toLowerCase() === p.employeeName.toLowerCase());
      if (matchedEmp) {
        individualExpensesSum[matchedEmp.id].total += p.totalValue || 0;
        individualExpensesSum[matchedEmp.id].paymentsCount += 1;
      }
    });

    return {
      roles: Object.entries(roleSalarySum).map(([role, val]) => ({ role, value: val })),
      individuals: employees.map(emp => ({
        emp,
        stats: individualExpensesSum[emp.id] || { total: 0, paymentsCount: 0 }
      }))
    };
  }, [employees, payments]);

  // Trading Analysis (Comercialização & Custos de Compra vs Venda)
  const tradingAnalysis = useMemo(() => {
    let ownPurchaseInvested = 0;
    let soldHeadCounts = 0;
    
    // Sales cumulative fees definition
    let totalFreight = 0;
    let totalFunrural = 0;
    let totalTaxes = 0;
    let totalOtherExpenses = 0;

    let ownSoldGrossRevenue = 0;
    let ownSoldPurchaseCost = 0;
    let ownSoldOverheads = 0;
    let ownSoldNetProfits = 0;

    let rentRevenue = 0;
    let rentNetProfits = 0;

    let meiaRevenue = 0;
    let meiaNetProfits = 0;

    animals.forEach(a => {
      // 1. Purchase investments tracking of active own animals
      if (a.type === AnimalType.OWN && !a.isSold) {
        ownPurchaseInvested += (a.purchasePrice || 0) * (a.quantity || 0);
      }

      // O aluguel "acumulado" de lotes ainda ativos era somado como receita
      // realizada. É uma estimativa (ninguém recebeu ainda) — saiu do lucro.

      // 2. Vendas fechadas DENTRO do período do relatório. Antes somava as
      // vendas de todas as épocas contra os custos só do período.
      const dataVenda = a.saleDetails?.saleDate ? parseISO(a.saleDetails.saleDate) : null;
      const vendaNoPeriodo = !!dataVenda && dataVenda >= dateInterval.start && dataVenda <= dateInterval.end;
      if (a.isSold && a.saleDetails && vendaNoPeriodo) {
        soldHeadCounts += a.quantity || 0;
        totalFreight += a.saleDetails.shippingCost || 0;
        totalFunrural += a.saleDetails.funruralCost || 0;
        totalTaxes += a.saleDetails.taxesCost || 0;
        totalOtherExpenses += a.saleDetails.otherSaleCosts || 0;

        const salesOverheads = (a.saleDetails.shippingCost || 0) + 
                               (a.saleDetails.funruralCost || 0) + 
                               (a.saleDetails.taxesCost || 0) + 
                               (a.saleDetails.otherSaleCosts || 0);

        if (a.type === AnimalType.OWN) {
          ownSoldGrossRevenue += a.saleDetails.totalSaleValue || 0;
          ownSoldPurchaseCost += (a.purchasePrice || 0) * (a.quantity || 0);
          ownSoldOverheads += salesOverheads;
          ownSoldNetProfits += a.saleDetails.netProfit || 0;
        } else if (a.type === AnimalType.RENT) {
          rentRevenue += a.saleDetails.totalSaleValue || 0;
          rentNetProfits += a.saleDetails.netProfit || 0;
        } else if (a.type === AnimalType.PARTIAL) {
          meiaRevenue += a.saleDetails.totalSaleValue || 0;
          meiaNetProfits += a.saleDetails.netProfit || 0;
        }
      }
    });

    // Sem Math.max(0, …): prejuízo aparece como prejuízo.
    const ownSoldGrossProfit = ownSoldGrossRevenue - ownSoldPurchaseCost;
    const totalSalesOverheads = totalFreight + totalFunrural + totalTaxes + totalOtherExpenses;

    // "lucro bruto total referente ao ciclo"
    const lucroBrutoTotal = ownSoldGrossProfit + rentRevenue + meiaRevenue;

    // "lucro líquido 2 referente as receita de animais de Meia e Aluguel, discriminados separados e unificados"
    const lucroLiquido2_Aluguel = rentNetProfits;
    const lucroLiquido2_Meia = meiaNetProfits;
    const lucroLiquido2 = rentNetProfits + meiaNetProfits;

    // "O lucro líquido1 só incide sobre o que foi gerado com os animais Próprios. Os custos da fazenda só incidem sobre os próprios."
    // reportData.total is farm general expenses + employee payroll during the interval
    const farmGeneralCosts = reportData.total;
    const lucroLiquido1 = ownSoldNetProfits - farmGeneralCosts;

    // "Crie o lucro bruto total e lucro líquido"
    const lucroLiquidoTotal = lucroLiquido1 + lucroLiquido2;

    return {
      ownPurchaseInvested,
      soldHeadCounts,
      totalFreight,
      totalFunrural,
      totalTaxes,
      totalOtherExpenses,
      totalSalesOverheads,
      
      ownSoldGrossRevenue,
      ownSoldPurchaseCost,
      ownSoldGrossProfit,
      ownSoldNetProfits,

      rentRevenue,
      rentNetProfits,
      meiaRevenue,
      meiaNetProfits,

      lucroBrutoTotal,
      lucroLiquido2_Aluguel,
      lucroLiquido2_Meia,
      lucroLiquido2,
      lucroLiquido1,
      lucroLiquidoTotal,
      farmGeneralCosts
    };
  }, [animals, reportData, dateInterval]);

  // Inventory/Store stock report computing
  const stockInventoryReport = useMemo(() => {
    let totalStockValue = 0;
    const categoryAllocation: Record<string, { heads: number, val: number }> = {};
    const supplierAllocation: Record<string, number> = {};

    inventory.forEach(item => {
      const value = (item.quantity || 0) * (item.price || 0);
      totalStockValue += value;

      const cat = item.category || 'Geral';
      if (!categoryAllocation[cat]) categoryAllocation[cat] = { heads: 0, val: 0 };
      categoryAllocation[cat].heads += item.quantity || 0;
      categoryAllocation[cat].val += value;

      // store name tracker
      const shopName = item.shopName || 'Não Informada';
      supplierAllocation[shopName] = (supplierAllocation[shopName] || 0) + value;
    });

    return {
      totalStockValue,
      categories: Object.entries(categoryAllocation).map(([name, data]) => ({ name, ...data })),
      suppliers: Object.entries(supplierAllocation).map(([name, value]) => ({ name, value }))
    };
  }, [inventory]);

  const handleExportPDF = () => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });
    
    // Theme setup colors
    const darkForest = [45, 76, 54]; // #2d4c38 primary
    const textGray = [60,60,60];
    
    let y = 15;
    const pageHeight = 297;
    
    const checkNewPage = (neededHeight: number) => {
      if (y + neededHeight > pageHeight - 20) {
        doc.addPage();
        y = 15;
        // Minor Header line on subsequent pages
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text("AGRO GESTÃO • RELATÓRIO OPERACIONAL CONSOLIDADO", 15, y);
        doc.setDrawColor(220, 220, 220);
        doc.line(15, y + 2, 195, y + 2);
        y += 10;
      }
    };

    // 1. HEADER BANNER
    doc.setFillColor(34, 53, 39); // deep forest
    doc.rect(15, y, 180, 25, "F");
    
    doc.setFont("helvetica", "bold");
    doc.setFontSize(14);
    doc.setTextColor(255, 255, 255);
    doc.text("RELATÓRIO CONSOLIDADO DE GESTÃO AGROPECUÁRIA", 22, y + 9);
    
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(230, 243, 234);
    // Os dados do relatório são os da propriedade ATIVA, então o nome
    // também é o dela (antes saía o nome geral das Configurações, ou
    // "Agro Gestão"/"Sede Rural" inventados quando vazio).
    const nomePropriedade = activeProperty?.name || settings?.farmName || 'não informado';
    doc.text(`Propriedade: ${nomePropriedade}  •  Cidade: ${settings?.city || 'não informada'}`, 22, y + 16);
    doc.text(`Período de Análise: ${format(dateInterval.start, 'dd/MM/yyyy')} a ${format(dateInterval.end, 'dd/MM/yyyy')}`, 22, y + 21);
    
    y += 33;

    // 2. SUMMARY DASHBOARD (METRICS PANEL)
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(34, 53, 39);
    doc.text("RESUMO EXECUTIVO DO NEGÓCIO - DASHBOARD", 15, y);
    doc.line(15, y + 2, 195, y + 2);
    y += 8;

    doc.setFillColor(245, 247, 244);
    doc.rect(15, y, 180, 24, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(110, 110, 110);
    doc.text("CONTROLE DO REBANHO", 20, y + 6);
    doc.text("COMPLEMENTOS COMERCIAIS", 80, y + 6);
    doc.text("BALANÇO GERAL FINANCEIRO", 140, y + 6);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(34, 53, 39);
    const totalHeadsInPasto = animals.reduce((sum, a) => sum + (a.isSold ? 0 : a.quantity), 0);
    doc.text(`${totalHeadsInPasto} Cabeças Ativas`, 20, y + 13);
    doc.text(`${brl(tradingAnalysis.lucroBrutoTotal)} bruto`, 80, y + 13);
    
    const profitColor = tradingAnalysis.lucroLiquidoTotal >= 0 ? [22, 101, 52] : [153, 27, 27];
    doc.setTextColor(profitColor[0], profitColor[1], profitColor[2]);
    doc.text(`R$ ${tradingAnalysis.lucroLiquidoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 140, y + 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(120, 120, 120);
    doc.text(`${animals.filter(a => !a.isSold).length} Lotes nos Pastos`, 20, y + 19);
    doc.text(`${tradingAnalysis.soldHeadCounts} Cab. Comercializadas`, 80, y + 19);
    doc.text(`Lucro Líquido Realizado`, 140, y + 19);

    y += 32;

    // 3. FINANCIAL ANALYSIS DETAIL
    checkNewPage(40);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(34, 53, 39);
    doc.text("1. INFORME FINANCEIRO E FLUXO DE CAIXA OPERACIONAL", 15, y);
    doc.line(15, y + 2, 110, y + 2);
    y += 8;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(40, 40, 40);
    doc.text("Lucro Líquido 1 (Somente Gado Próprio, Descontando Despesas):", 15, y);
    doc.setTextColor(tradingAnalysis.lucroLiquido1 >= 0 ? 30 : 150, tradingAnalysis.lucroLiquido1 >= 0 ? 100 : 30, 30);
    doc.text(`R$ ${tradingAnalysis.lucroLiquido1.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 145, y);
    y += 6;

    doc.setTextColor(40, 40, 40);
    doc.text("Lucro Líquido 2 (Parceria Rural Meia-Meia & Estadias de Aluguel):", 15, y);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(34, 53, 39);
    doc.text(`R$ ${tradingAnalysis.lucroLiquido2.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 145, y);
    y += 5.5;

    doc.setFont("helvetica", "normal");
    doc.setTextColor(100, 100, 100);
    doc.text("  - Subtotal Receita Parceria (Meia):", 20, y);
    doc.text(`R$ ${tradingAnalysis.lucroLiquido2_Meia.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 145, y);
    y += 5;

    doc.text("  - Subtotal Receita Aluguel (Pastagem):", 20, y);
    doc.text(`R$ ${tradingAnalysis.lucroLiquido2_Aluguel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 145, y);
    y += 7;

    doc.setFont("helvetica", "bold");
    doc.setTextColor(40, 40, 40);
    doc.text("Custos do Intervalo (Contas + Salários + Custos fixos pagos):", 15, y);
    doc.setTextColor(180, 40, 40);
    doc.text(`R$ ${reportData.total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`, 145, y);
    
    y += 11;

    // 4. LIVESTOCK AND ZOOTECHNICAL AUDITING
    checkNewPage(65);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(34, 53, 39);
    doc.text("2. DIAGNÓSTICO ZOOTÉCNICO E CENSO DO REBANHO", 15, y);
    doc.line(15, y + 2, 110, y + 2);
    y += 8;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(40, 40, 40);
    doc.text("Lotes cadastrados por categoria (inclui vendidos):", 15, y);
    y += 6;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    cattleAnalyticsGrouped.categories.forEach(cat => {
      doc.text(`• ${cat.name}:`, 20, y);
      doc.setFont("helvetica", "bold");
      doc.text(`${cat.heads} Cabeças  (divididos em ${cat.count} lotes cadastrados)`, 80, y);
      doc.setFont("helvetica", "normal");
      y += 5;
    });

    y += 4;
    checkNewPage(50);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(40, 40, 40);
    doc.text("Divisão e Investimento por Raça dos Animais:", 15, y);
    y += 6;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    cattleAnalyticsGrouped.breeds.forEach(br => {
      doc.text(`• Raça / Cruzamento: ${br.name}:`, 20, y);
      doc.setFont("helvetica", "bold");
      doc.text(`${br.heads} Cabeças  • Valor de compra lançado: ${brl(br.costs)}`, 80, y);
      doc.setFont("helvetica", "normal");
      y += 5;
    });

    // 5. DETAILED ANIMAL LOTS TABLE
    y += 6;
    checkNewPage(55);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(34, 53, 39);
    doc.text("ANEXO: LISTAGEM COMPLETA DOS LOTES DO REBANHO", 15, y);
    doc.line(15, y + 1.5, 195, y + 1.5);
    y += 7;

    // Table Headers
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(50, 50, 50);
    doc.text("Lote / Identificador", 16, y);
    doc.text("Regime", 55, y);
    doc.text("Categoria", 85, y);
    doc.text("Cab.", 115, y);
    doc.text("Pasto", 128, y);
    doc.text("Data Entrada", 155, y);
    doc.text("Peso Médio", 178, y);

    doc.setDrawColor(200, 200, 200);
    doc.line(15, y + 1.8, 195, y + 1.8);
    y += 6;

    // Table Rows
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(80, 80, 80);

    animals.forEach(anim => {
      checkNewPage(8);
      const pastureObject = pastures.find(p => p.id === anim.currentPastureId);
      const pastureStr = anim.isSold ? "Vendido" : (pastureObject ? pastureObject.name : "N/D");
      
      doc.text(`${anim.lotName}`, 16, y);
      doc.text(`${anim.type}`, 55, y);
      doc.text(`${anim.category}`, 85, y);
      doc.text(`${anim.quantity}`, 115, y);
      doc.text(`${pastureStr}`, 128, y);
      const entradaPdf = dataOuNull(anim.entryDate);
      doc.text(entradaPdf ? format(entradaPdf, 'dd/MM/yyyy') : 'N/D', 155, y);
      doc.text(`${anim.averageWeight} kg`, 178, y);
      
      y += 4.5;
    });

    // Footer signature notice
    y += 6;
    checkNewPage(20);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(7);
    doc.setTextColor(140, 140, 140);
    // Antes dizia "Documento Oficial ... diretivas zootécnicas" e trazia um
    // "identificador" sorteado (Math.random). Nenhum dos dois era verdade.
    doc.text(`* Gerado pelo Agro Gestão em ${format(new Date(), 'dd/MM/yyyy HH:mm')}, com os dados lançados no aplicativo.`, 15, y);
    doc.text('Não é documento oficial.', 15, y + 4);

    doc.save(`Fazenda_PDF_Relatorio_${hojeISO()}.pdf`);
  };

  // Month-over-month expenses comparison (fixed vs variable)
  const monthlyComparisonData = useMemo(() => {
    const data: Record<string, { monthLabel: string; monthKey: string; variable: number; fixed: number }> = {};
    // Custo fixo de cada mês = o que foi marcado como pago naquele mês.
    // Antes repetia o total fixo de HOJE nos 6 meses anteriores.
    const fixoPagoNoMes = (monthKey: string) =>
      fixosPagos.filter(x => x.mes === monthKey).reduce((sum, x) => sum + x.valor, 0);
    const today = new Date();
    
    // Generate the last 6 months dynamically to ensure the chart is populated
    for (let i = 5; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
      const monthKey = format(d, 'yyyy-MM');
      const monthLabel = format(d, 'MMM/yy', { locale: ptBR });
      data[monthKey] = {
        monthLabel: monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1),
        monthKey,
        variable: 0,
        fixed: fixoPagoNoMes(monthKey)
      };
    }
    
    // Add standard variable expenses into their respective months
    expenses?.forEach(e => {
      if (!e.date) return;
      try {
        const d = parseISO(e.date);
        const monthKey = format(d, 'yyyy-MM');
        if (data[monthKey]) {
          data[monthKey].variable += e.value || 0;
        } else {
          const diffMs = today.getTime() - d.getTime();
          const diffMonths = diffMs / (1000 * 60 * 60 * 24 * 30.4);
          if (diffMonths >= 0 && diffMonths <= 12) {
            const monthLabel = format(d, 'MMM/yy', { locale: ptBR });
            data[monthKey] = {
              monthLabel: monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1),
              monthKey,
              variable: e.value || 0,
              fixed: fixoPagoNoMes(monthKey)
            };
          }
        }
      } catch (err) {
        console.error("Error formatting date in monthlyComparisonData", err);
      }
    });

    return Object.keys(data)
      .sort((a, b) => a.localeCompare(b))
      .map(key => data[key]);
  }, [expenses, fixosPagos]);

  return (
    <div className="space-y-8 legacy-light">
      {/* Upper Report Deck Navigation with PDF export */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="overflow-x-auto pb-2 -mx-4 px-4 md:mx-0 md:px-0 scrollbar-hide">
          <div className="flex bg-theme-card dark:bg-zinc-900 dark:border-zinc-800 p-1 rounded-2xl border border-theme shadow-sm w-fit min-w-max text-theme-primary">
            <button 
              onClick={() => setActiveTab('financial')}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase flex items-center gap-2 transition-all ${
                activeTab === 'financial' ? 'btn-primary' : 'text-theme-secondary hover:bg-theme-card'
              }`}
            >
              <Coins size={15} /> 1. Fluxo Financeiro (Geral)
            </button>
            
            <button 
              onClick={() => setActiveTab('employees')}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase flex items-center gap-2 transition-all ${
                activeTab === 'employees' ? 'btn-primary' : 'text-theme-secondary hover:bg-theme-card'
              }`}
            >
              <Users size={15} /> 2. Despesas de Funcionários
            </button>

            <button 
              onClick={() => setActiveTab('livestock')}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase flex items-center gap-2 transition-all ${
                activeTab === 'livestock' ? 'btn-primary' : 'text-theme-secondary hover:bg-theme-card'
              }`}
            >
              <Beef size={15} /> 3. Estatísticas de Animais
            </button>

            <button 
              onClick={() => setActiveTab('commercial')}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase flex items-center gap-2 transition-all ${
                activeTab === 'commercial' ? 'btn-primary' : 'text-theme-secondary hover:bg-theme-card'
              }`}
            >
              <Warehouse size={15} /> 4. Comercialização & Estoque
            </button>
          </div>
        </div>
        
        <button
          onClick={handleExportPDF}
          className="btn-primary px-5 py-3 rounded-2xl flex items-center justify-center gap-2 w-full lg:w-auto"
        >
          <Printer size={15} /> Exportar Relatório PDF
        </button>
      </div>

      {/* Control Area: Shared date criteria filter (only applies to Financial Flow logs rendering) */}
      {activeTab === 'financial' && (
        <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-center justify-between bg-theme-card p-4 sm:p-5 rounded-3xl border border-theme shadow-sm animate-fade-in text-theme-primary">
          {/* flex-wrap: em 360px os três botões não cabiam numa linha. */}
          <div className="flex flex-wrap items-center gap-2 bg-theme-card p-0.5 rounded-xl border">
            <button
              onClick={() => setReportType('monthly')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${reportType === 'monthly' ? 'btn-primary' : 'text-theme-secondary'}`}
            >
              Mês Completo
            </button>
            <button
              onClick={() => setReportType('daily')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${reportType === 'daily' ? 'btn-primary' : 'text-theme-secondary'}`}
            >
              Resumo Diário
            </button>
            <button
              onClick={() => setReportType('custom')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${reportType === 'custom' ? 'btn-primary' : 'text-theme-secondary'}`}
            >
              Personalizado
            </button>
          </div>

          {/* Campo apagado ('') é ignorado: data vazia virava data inválida
              e o format() do título do período derrubava a tela. */}
          <div className="flex items-center gap-2 w-full md:w-auto min-w-0">
            {reportType === 'monthly' && (
              <input
                type="month"
                className="w-full md:w-auto min-w-0 px-4 py-2 bg-theme-card border border-theme rounded-xl font-bold text-xs text-theme-primary focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                value={selectedMonth}
                onChange={(e) => { if (e.target.value) setSelectedMonth(e.target.value); }}
              />
            )}
            {reportType === 'daily' && (
              <input
                type="date"
                className="w-full md:w-auto min-w-0 px-4 py-2 bg-theme-card border border-theme rounded-xl font-bold text-xs text-theme-primary focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                value={selectedDate}
                onChange={(e) => { if (e.target.value) setSelectedDate(e.target.value); }}
              />
            )}
            {reportType === 'custom' && (
              // No celular as duas datas ficam uma embaixo da outra: lado a
              // lado passavam da largura da tela em 360px.
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs w-full min-w-0">
                <input
                  type="date"
                  className="w-full sm:w-auto min-w-0 px-3 py-1.5 bg-theme-card border rounded-xl font-bold focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none"
                  value={startDate}
                  onChange={(e) => { if (e.target.value) setStartDate(e.target.value); }}
                />
                <span className="font-bold text-theme-secondary">até</span>
                <input
                  type="date"
                  className="w-full sm:w-auto min-w-0 px-3 py-1.5 bg-theme-card border rounded-xl font-bold focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none"
                  value={endDate}
                  onChange={(e) => { if (e.target.value) setEndDate(e.target.value); }}
                />
              </div>
            )}
          </div>
        </div>
      )}


      {/* TAB CONTENTS RENDER DECKS */}
      <AnimatePresence mode="wait">
        
        {/* TAB 1: GENERAL FINANCIAL FLOW REPORT */}
        {activeTab === 'financial' && (
          <motion.div 
            key="financial"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="grid grid-cols-1 lg:grid-cols-3 gap-8"
          >
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-theme-card p-8 rounded-3xl border border-theme shadow-sm text-theme-primary">
                <div className="flex justify-between items-baseline mb-6">
                  <h3 className="font-serif italic text-lg font-bold text-theme-primary">Balancete Geral de Caixa</h3>
                  <span className="text-[10px] font-black uppercase text-theme-secondary tracking-widest">
                    Período: {reportType === 'monthly' ? format(parseISO(`${selectedMonth}-01`), 'MMMM yyyy', { locale: ptBR }) : reportType === 'daily' ? format(parseISO(selectedDate), 'dd/MM/yyyy') : 'Customizado'}
                  </span>
                </div>

                {/* 1 coluna no celular e valor menor: em 360px o text-2xl
                    em duas colunas passava da borda do card. */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6 mb-8">
                  <div className="p-4 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-800 rounded-2xl min-w-0">
                    <span className="text-[9px] font-black uppercase text-theme-secondary block">Total Desembolsos Caixa</span>
                    <span className="text-xl sm:text-2xl font-black text-red-600 dark:text-red-300 break-words">{brl(reportData.total)}</span>
                    <span className="text-[10px] text-red-700 dark:text-red-300 font-semibold block mt-1">{reportData.countExp + reportData.countPay} notas lançadas</span>
                  </div>
                  <div className="p-4 bg-[var(--primary)]/10 border border-[var(--primary)]/20 rounded-2xl min-w-0">
                    <span className="text-[9px] font-black uppercase text-theme-secondary block">Custo rateado por cabeça ativa</span>
                    {/* Sem cabeça ativa (tudo vendido ou nada cadastrado) a
                        divisão dava "R$ ∞"/NaN. Agora mostra "—" e explica. */}
                    <span className="text-xl sm:text-2xl font-black text-theme-primary break-words">
                      {cabecasAtivas > 0 ? brl(reportData.total / cabecasAtivas) : '—'}
                    </span>
                    <span className="text-[10px] text-theme-primary font-semibold block mt-1">
                      {cabecasAtivas > 0
                        ? `Dividido por ${cabecasAtivas} cabeças ativas`
                        : 'Sem cabeças ativas no pasto hoje (todas vendidas ou nenhuma cadastrada) — não há por quem dividir.'}
                    </span>
                  </div>
                </div>

                <div className="space-y-3.5">
                  <h4 className="text-xs font-black uppercase text-theme-primary pb-1.5 border-b">Detalhamento dos Custos no Período</h4>
                  {[
                    ...reportData.expenses.map(e => ({ title: e.description, tag: String(e.type), value: e.value, data: e.date ? parseISO(e.date) : null })),
                    ...reportData.payments.map(p => ({ title: `Salário p/ ${p.employeeName}`, tag: String(p.paymentType), value: p.totalValue, data: p.date ? parseISO(p.date) : null })),
                    ...reportData.fixos.map(x => ({ title: x.descricao, tag: 'Custo fixo pago', value: x.valor, data: x.data })),
                  ]
                    .sort((a, b) => b.value - a.value)
                    .map((item, idx) => {
                      const { value, title, tag } = item;
                      
                      return (
                        <div key={idx} className="flex justify-between items-center text-xs py-2 px-1 border-b border-theme hover:bg-neutral-50 dark:hover:bg-white/5 transition-colors">
                          <div>
                            <span className="font-extrabold text-theme-primary block">{title}</span>
                            <span className="text-[9px] text-theme-secondary uppercase font-bold">{tag}{item.data ? ` • ${format(item.data, 'dd/MM/yyyy')}` : ''}</span>
                          </div>
                          <span className="font-black text-red-600 dark:text-red-400">- R$ {value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                        </div>
                      );
                    })}
                  
                  {reportData.expenses.length + reportData.payments.length + reportData.fixos.length === 0 && (
                    <div className="text-center py-10 text-xs italic text-theme-secondary bg-theme-card border rounded-2xl">
                      Nenhuma saída documentada no período filtrado.
                    </div>
                  )}
                </div>
              </div>

              {/* Month-by-month Fixed vs Variable Expenses comparative bar chart */}
              <div className="bg-theme-card p-8 rounded-3xl border border-theme shadow-sm space-y-4 text-theme-primary">
                <div className="flex justify-between items-baseline mb-2">
                  <h3 className="font-serif italic text-lg font-bold text-theme-primary">Comparativo Mensal de Custos</h3>
                  <span className="text-[10px] font-black uppercase text-theme-secondary tracking-widest">
                    Previsibilidade (Fixo vs Variável)
                  </span>
                </div>
                <p className="text-xs text-theme-secondary mb-4">
                  Custos fixos marcados como pagos em cada mês, comparados às despesas variáveis lançadas no mesmo mês.
                </p>
                <div className="h-64 w-full text-xs font-semibold pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlyComparisonData} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" className="dark:opacity-10" />
                      <XAxis 
                        dataKey="monthLabel" 
                        tick={{ fill: '#888888', fontSize: 10 }}
                        axisLine={{ stroke: '#e5e7eb', className: 'dark:opacity-10' }}
                      />
                      <YAxis 
                        tick={{ fill: '#888888', fontSize: 10 }}
                        axisLine={{ stroke: '#e5e7eb', className: 'dark:opacity-10' }}
                      />
                      <Tooltip 
                        contentStyle={{ 
                          backgroundColor: 'rgba(255, 255, 255, 0.95)', 
                          borderColor: '#3D5A45', 
                          borderRadius: '12px',
                          fontSize: '11px',
                          fontWeight: 'bold',
                          color: '#1f2937'
                        }}
                        formatter={(value) => [`R$ ${Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`]}
                      />
                      <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '10px' }} />
                      <Bar dataKey="fixed" name="Custos fixos pagos" fill="#3D5A45" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="variable" name="Custos Variáveis Lançados" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Quick status dashboard item */}
            <div className="space-y-6">
              <div className="bg-[var(--primary)] p-6 rounded-3xl text-white space-y-4">
                <span className="text-xs font-bold opacity-75 uppercase block select-none">Investimento Ativo no pasto</span>
                {/* Só lotes PRÓPRIOS não vendidos, como o texto diz (antes
                    somava também aluguel e meia). */}
                <div className="text-2xl sm:text-3xl font-black break-words">
                  {brl(tradingAnalysis.ownPurchaseInvested)}
                </div>
                <div className="text-xs opacity-80 leading-relaxed font-medium">Soma do valor de compra lançado nos lotes próprios que ainda não foram vendidos. É o que foi pago na compra, não o valor de mercado de hoje.</div>
              </div>

              {/* Demonstrativo Geral de Caixa & Lucros */}
              <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm space-y-5 text-theme-primary">
                <div className="border-b pb-3">
                  <h4 className="font-serif italic text-theme-primary font-black text-sm block">Demonstrativo de Resultados</h4>
                  <p className="text-[10px] text-theme-secondary font-semibold leading-relaxed">
                    Balançantes de Lucro discriminados por categoria de posse.
                  </p>
                </div>

                <div className="space-y-3.5">
                  <div className="flex justify-between items-baseline">
                    <span className="text-xs font-bold text-theme-primary">LUCRO BRUTO TOTAL:</span>
                    <span className="font-black text-sm text-theme-primary">
                      R$ {tradingAnalysis.lucroBrutoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>

                  <div className="pt-2.5 border-t border-dashed">
                    <div className="flex justify-between items-baseline mb-1">
                      <span className="text-xs font-bold text-theme-primary">
                        Rendimento Próprios (LL1):
                      </span>
                      <span className="font-black text-sm text-theme-primary">
                        R$ {tradingAnalysis.lucroLiquido1.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <span className="text-[9px] text-theme-secondary block leading-none">
                      (Vendas próprias no período menos despesas, salários e custos fixos pagos no período: -R$ {tradingAnalysis.farmGeneralCosts.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </span>
                  </div>

                  <div className="pt-2.5 border-t border-dashed space-y-1">
                    <div className="flex justify-between items-baseline">
                      <span className="text-xs font-bold text-theme-primary">
                        Rendimento Meia/Aluguel (LL2):
                      </span>
                      <span className="font-black text-sm text-theme-primary">
                        R$ {tradingAnalysis.lucroLiquido2.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </span>
                    </div>
                    <span className="text-[9px] text-theme-secondary block mb-2 leading-none">
                      (Itemizado abaixo e unificado no LL2)
                    </span>
                    <div className="grid grid-cols-2 gap-2 bg-theme-card p-2 rounded-xl text-[10px] font-semibold border">
                      <div>
                        <span className="text-theme-secondary uppercase text-[8px] block">Aluguel LL2:</span>
                        <span className="font-bold text-theme-primary">
                          R$ {tradingAnalysis.lucroLiquido2_Aluguel.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div>
                        <span className="text-theme-secondary uppercase text-[8px] block">Parceria Meia LL2:</span>
                        <span className="font-bold text-theme-primary">
                          R$ {tradingAnalysis.lucroLiquido2_Meia.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t-2 border-[var(--primary)] bg-[var(--primary)]/5 p-3 rounded-2xl flex justify-between items-baseline">
                    <span className="text-xs font-black text-theme-primary">LUCRO LÍQUIDO FINAL:</span>
                    <span className="font-black text-lg text-theme-primary">
                      R$ {tradingAnalysis.lucroLiquidoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-amber-50 dark:bg-amber-950/30 p-5 rounded-3xl border border-amber-100 dark:border-amber-800 space-y-3">
                <span className="text-xs font-black text-amber-700 dark:text-amber-300 uppercase block flex items-center gap-1.5"><BadgeInfo size={14} /> Dicas de Caixa</span>
                <p className="text-[11px] text-amber-950 dark:text-amber-200 font-medium leading-relaxed">Procure manter o custo operacional médio abaixo da proporção mensal ideal. Monitore as pesagens e o ganho médio diário (GMD) do gado para garantir que a taxa de conversão nutricional cubra o caixa!</p>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 2: WORKFORCE PAYROLL/EMPLOYEE STATUS REPORT */}
        {activeTab === 'employees' && (
          <motion.div 
            key="employees"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="space-y-6"
          >
            {/* Quick Payroll role stats cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
              {employeeRolesBreakdownList(employeePaymentsBreakdown.roles)}
            </div>

            <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm space-y-5 text-theme-primary">
              <div className="flex justify-between items-center pb-3 border-b">
                <div>
                  <h3 className="font-serif italic text-lg font-bold text-theme-primary">Acompanhamento e Custos de Pessoal</h3>
                  <p className="text-xs text-theme-secondary">Exibe datas importantes, contratos ativos, férias e total acumulado pago a cada colaborador.</p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-theme-secondary uppercase">Filtrar Colaborador:</span>
                  <select 
                    className="px-3 py-1.5 border rounded-xl text-xs bg-theme-card font-bold text-theme-primary focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20"
                    value={focusedEmployeeId}
                    onChange={(e) => setFocusedEmployeeId(e.target.value)}
                  >
                    <option value="ALL" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Todos os Funcionários</option>
                    {employees.map(emp => <option key={emp.id} value={emp.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{emp.name}</option>)}
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-theme text-theme-secondary font-black uppercase tracking-wider text-[10px] bg-theme-card text-theme-primary">
                      <th className="pb-3 pr-2">Colaborador / Cargo</th>
                      <th className="pb-3 pr-2">Admissão</th>
                      <th className="pb-3 pr-2">Status</th>
                      <th className="pb-3 pr-2">Próximas Férias</th>
                      <th className="pb-3 pr-2">Aviso Prévio</th>
                      <th className="pb-3 text-right">Desembolso Acumulado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {employeePaymentsBreakdown.individuals
                      .filter(row => focusedEmployeeId === 'ALL' || row.emp.id === focusedEmployeeId)
                      .map(({ emp, stats }) => (
                        <tr key={emp.id} className="border-b border-theme hover:bg-neutral-50/50 dark:hover:bg-white/5 transition-colors">
                          <td className="py-3">
                            <span className="font-black text-theme-primary block text-sm">{emp.name}</span>
                            <span className="text-[10px] text-theme-secondary font-extrabold uppercase flex items-center gap-1 mt-0.5"><Briefcase size={10} /> {emp.role}</span>
                          </td>
                          <td className="py-3 font-semibold text-theme-primary">
                            {emp.admissionDate ? format(dataLocal(emp.admissionDate), 'dd/MM/yyyy') : 'N/A'}
                          </td>
                          <td className="py-3">
                            <span className={`px-2 py-0.5 rounded-full font-black text-[9px] uppercase ${
                              emp.status === 'active' ? 'bg-green-100 dark:bg-green-900/30 text-green-800 dark:text-green-300' :
                              emp.status === 'vacation' ? 'bg-sky-100 dark:bg-sky-900/30 text-sky-800 dark:text-sky-300' :
                              emp.status === 'notice' ? 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300' : 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300'
                            }`}>
                              {emp.status === 'active' ? 'Ativo' : emp.status === 'vacation' ? 'Férias' : emp.status === 'notice' ? 'Aviso Prévio' : 'Desligado'}
                            </span>
                          </td>
                          <td className="py-3 font-semibold text-amber-900 dark:text-amber-200">
                            {emp.vacationDate ? format(dataLocal(emp.vacationDate), 'dd/MM/yyyy') : (
                              <span className="text-theme-secondary italic font-normal">Não Agendadas</span>
                            )}
                          </td>
                          <td className="py-3 font-medium text-orange-950 dark:text-orange-200">
                            {emp.noticeDate ? format(dataLocal(emp.noticeDate), 'dd/MM/yyyy') : (
                              <span className="text-theme-secondary italic font-normal">Nenhum</span>
                            )}
                          </td>
                          <td className="py-3 text-right font-black text-theme-primary text-sm">
                            R$ {stats.total.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            <span className="text-[10px] text-theme-secondary font-normal block">{stats.paymentsCount} lançamentos</span>
                          </td>
                        </tr>
                      ))}
                    {employees.length === 0 && (
                      <tr>
                        <td colSpan={6} className="text-center py-8 italic text-theme-secondary">Nenhum colaborador registrado no cadastro de funcionários.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 3: HERD & ANIMAL PERFORMANCE REPORTS */}
        {activeTab === 'livestock' && (
          <motion.div 
            key="livestock"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="space-y-6 animate-fade-in"
          >
            {/* Herd classifications summary */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm text-theme-primary">
                <h4 className="font-serif italic text-base font-bold text-theme-primary mb-4">Cabeças por Categoria <span className="text-[10px] not-italic font-sans font-normal text-theme-secondary">(todos os lotes cadastrados, inclusive vendidos)</span></h4>
                <div className="space-y-2">
                  {cattleAnalyticsGrouped.categories.map(cat => (
                    <div key={cat.name} className="flex justify-between items-center text-xs py-1.5 border-b border-theme">
                      <span className="font-bold text-theme-primary uppercase">{cat.name}</span>
                      <span className="font-extrabold text-theme-primary">{cat.heads} cabeças <span className="text-[10px] text-theme-secondary font-normal">({cat.count} lotes)</span></span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm text-theme-primary">
                <h4 className="font-serif italic text-base font-bold text-theme-primary mb-4">Distribuição do Custo de Compra por Raça</h4>
                <div className="space-y-2">
                  {cattleAnalyticsGrouped.breeds.map(b => (
                    <div key={b.name} className="flex justify-between items-center text-xs py-1.5 border-b border-theme">
                      <span className="font-bold text-theme-primary">{b.name}</span>
                      <span className="font-bold text-theme-primary">{b.heads} cab. • <span className="font-black text-theme-primary">{brl(b.costs)}</span></span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Individual lot comprehensive listing */}
            <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm space-y-4 text-theme-primary">
              <div>
                <h3 className="font-serif italic text-base font-bold text-theme-primary">Inventário Individual de Lotes de Gado</h3>
                <p className="text-xs text-theme-secondary">Rastreabilidade detalhada: tipo de posse, ano/data de entrada, peso de nascimento/entrada, peso de comercialização/saída, e tempo total de pastoreamento.</p>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-theme text-theme-secondary font-black uppercase tracking-wider text-[10px] bg-theme-card text-theme-primary">
                      <th className="pb-3 pr-2">Lote / Registro</th>
                      <th className="pb-3 pr-2">Tipo / Categoria</th>
                      <th className="pb-3 pr-2">Data Entrada</th>
                      <th className="pb-3 pr-2">Ano Entrada</th>
                      <th className="pb-3 pr-2 text-center">Tempo Fazenda</th>
                      <th className="pb-3 pr-2 text-right">Peso Entrada</th>
                      <th className="pb-3 text-right">Peso Saída Venda</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeAndSoldAnimals.map((a) => (
                      <tr key={a.id} className="border-b border-theme hover:bg-neutral-50/50 dark:hover:bg-white/5 transition-colors">
                        <td className="py-3">
                          <span className="font-extrabold text-theme-primary block text-sm">{a.lotName}</span>
                          <span className="text-[10px] text-theme-secondary font-bold uppercase">{a.breed || 'Raça não informada'} • {a.quantity} cabeças</span>
                        </td>
                        <td className="py-3">
                          <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${
                            a.isSold ? 'bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 dark:text-red-300' : 'bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-300'
                          }`}>
                            {a.isSold ? 'Vendido' : a.type}
                          </span>
                          <div className="text-[10px] text-theme-primary font-semibold uppercase mt-0.5">{a.category || 'Categoria não informada'}</div>
                        </td>
                        <td className="py-3 font-semibold text-theme-primary">
                          {a.entrada ? format(a.entrada, 'dd/MM/yyyy') : <span className="text-theme-secondary italic font-normal">não informada</span>}
                        </td>
                        <td className="py-3 font-bold text-theme-primary text-center">
                          {a.entryYear ?? '—'}
                        </td>
                        <td className="py-3 text-center text-theme-primary font-bold">
                          {a.stayDays != null ? (
                            <>{a.stayMonths} meses <span className="text-[10px] text-theme-secondary font-normal">({a.stayDays} dias)</span></>
                          ) : '—'}
                        </td>
                        <td className="py-3 text-right font-bold text-theme-primary">
                          {a.averageWeight != null ? `${a.averageWeight} kg` : '—'}
                        </td>
                        <td className="py-3 text-right font-black text-theme-primary">
                          {a.isSold && a.saleDetails ? (
                            <span>{a.saleDetails.averageWeight} kg</span>
                          ) : (
                            <span className="text-theme-secondary italic font-normal">Ainda no pasto</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* TAB 4: COMMERCIAL TRADING OVERHEADS & INVENTORY METRICS */}
        {activeTab === 'commercial' && (
          <motion.div 
            key="commercial"
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -15 }}
            className="space-y-6"
          >
            {/* Purchase vs Sales Overheads cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-theme-card p-5 rounded-3xl border border-theme shadow-sm flex items-center gap-4 text-theme-primary">
                <div className="p-4 bg-[var(--primary)]/10 rounded-full text-theme-primary">
                  <Coins size={28} />
                </div>
                <div>
                  <span className="text-[10px] text-theme-secondary uppercase font-black tracking-wider block">Lucro Bruto Total</span>
                  <span className="text-xl font-black text-theme-primary">R$ {tradingAnalysis.lucroBrutoTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  <span className="text-[10px] text-theme-secondary block mt-0.5">Ciclo total faturado acumulado</span>
                </div>
              </div>

              <div className="bg-theme-card p-5 rounded-3xl border border-theme shadow-sm flex items-center gap-4 text-theme-primary">
                <div className="p-4 bg-blue-50 dark:bg-blue-950/40 rounded-full text-blue-800 dark:text-blue-200">
                  <TrendingUp size={28} />
                </div>
                <div>
                  <span className="text-[10px] text-theme-secondary uppercase font-black tracking-wider block">Lucro Líquido 1</span>
                  <span className="text-xl font-black text-blue-800 dark:text-blue-200">R$ {tradingAnalysis.lucroLiquido1.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  <span className="text-[10px] text-theme-secondary block mt-0.5">Animais Próprios (com custos fazenda)</span>
                </div>
              </div>

              <div className="bg-theme-card p-5 rounded-3xl border border-theme shadow-sm flex items-center gap-4 text-theme-primary">
                <div className="p-4 bg-purple-50 dark:bg-purple-950/30 rounded-full text-purple-800 dark:text-purple-300">
                  <Users size={28} />
                </div>
                <div>
                  <span className="text-[10px] text-theme-secondary uppercase font-black tracking-wider block">Lucro Líquido 2 (Aluguel/Meia)</span>
                  <span className="text-xl font-black text-purple-800 dark:text-purple-300">R$ {tradingAnalysis.lucroLiquido2.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  <span className="text-[10px] text-theme-secondary block mt-0.5">Soma de Aluguel + Parceria de Meia</span>
                </div>
              </div>
            </div>

            {/* In-depth Sales expenses breakdown list */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm space-y-4 text-theme-primary">
                <h4 className="font-serif italic text-base font-bold text-theme-primary border-b pb-2">Rateio dos Custos na Venda de Gado</h4>
                
                <div className="space-y-3 font-semibold text-xs text-theme-primary">
                  <div className="flex justify-between items-center py-1.5 border-b">
                    <span>Custo Logístico (Frete Transportadora):</span>
                    <span className="font-extrabold text-orange-600 dark:text-orange-300">R$ {tradingAnalysis.totalFreight.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b">
                    <span>Funrural Retido (Previdência Rural):</span>
                    <span className="font-extrabold text-orange-600 dark:text-orange-300">R$ {tradingAnalysis.totalFunrural.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b">
                    <span>Encargos / Emissão GTA / Impostos:</span>
                    <span className="font-extrabold text-orange-600 dark:text-orange-300">R$ {tradingAnalysis.totalTaxes.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between items-center py-1.5 border-b">
                    <span>Outros Desembolsos Eventuais de Comércio:</span>
                    <span className="font-extrabold text-orange-600 dark:text-orange-300">R$ {tradingAnalysis.totalOtherExpenses.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="flex justify-between items-center py-2 bg-neutral-50 dark:bg-white/5 px-3 rounded-xl">
                    <span className="font-bold">Total Despesas Logística & Comercialização:</span>
                    <span className="font-black text-red-600 dark:text-red-400 dark:text-red-300">R$ {tradingAnalysis.totalSalesOverheads.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>

              {/* Warehouse stock metrics */}
              <div className="bg-theme-card p-6 rounded-3xl border border-theme shadow-sm space-y-4 text-theme-primary">
                <h4 className="font-serif italic text-base font-bold text-theme-primary border-b pb-2">Patrimônio em Estoque / Depósito (Estoque)</h4>

                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-theme-card rounded-xl border border-theme text-theme-primary">
                    <span className="text-[9px] uppercase font-bold text-theme-secondary block">Ativos em Depósito</span>
                    <span className="font-black text-theme-primary text-lg">R$ {stockInventoryReport.totalStockValue.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="p-3 bg-theme-card rounded-xl border border-theme text-theme-primary">
                    <span className="text-[9px] uppercase font-bold text-theme-secondary block">Categorias de Insumo</span>
                    <span className="font-black text-theme-primary text-lg">{stockInventoryReport.categories.length} cadastradas</span>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[10px] font-black uppercase text-theme-secondary block">Balanço do Estoque por Categoria</span>
                  {stockInventoryReport.categories.map(cat => (
                    <div key={cat.name} className="flex justify-between items-center text-xs py-1 border-b border-theme">
                      <span className="font-extrabold text-theme-primary">{cat.name}</span>
                      <span className="font-black text-theme-primary">{brl(cat.val)} <span className="text-[10px] text-theme-secondary font-normal">({cat.heads} itens)</span></span>
                    </div>
                  ))}

                  {stockInventoryReport.categories.length === 0 && (
                    <div className="text-center text-xs italic text-theme-secondary py-4">Nenhum suprimento no depósito.</div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}

      </AnimatePresence>
    </div>
  );
}

// Private widgets helper
function employeeRolesBreakdownList(roles: { role: string, value: number }[]) {
  // list roles
  return EMPLOYEE_ROLES.map((role) => {
    const payment = roles.find(r => r.role === role)?.value || 0;
    return (
      <div key={role} className="bg-theme-card p-4.5 rounded-3xl border border-theme shadow-sm select-none text-theme-primary">
        <span className="text-[9px] font-black text-theme-secondary uppercase block leading-none mb-1">{role}</span>
        <span className="text-base font-black text-theme-primary block">{brl(payment)}</span>
        <span className="text-[9px] font-semibold text-theme-primary uppercase block mt-0.5">Custo De Folha</span>
      </div>
    );
  });
}