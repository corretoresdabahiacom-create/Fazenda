/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal } from '../lib/datas';
import React, { useMemo, useState, useEffect, useCallback } from 'react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  Cell,
  PieChart,
  Pie
} from 'recharts';
import { TrendingUp, Users, Beef, AlertCircle, MapPin, CloudSun, Scan, Clock, ChevronRight as ChevronRightIcon, Coins, Scale } from 'lucide-react';
import { EmployeePayment, Expense, Animal, FarmTask, ExpenseType, FarmSettings, WeighingSheet, InventoryItem, AccountPayable, AccountReceivable, Talhao, IndividualAnimal, Machine, FarmDocument, Property } from '../types';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { ObligationAlert } from '../utils/obligations';
import ModulosResumo from './ModulosResumo';
import ClimaAlertsPanel from './ClimaAlertsPanel';
import AdCarousel from './AdCarousel';
import AdminNotificationsBanner from './AdminNotificationsBanner';
import { useFirebase } from '../contexts/FirebaseContext';

interface DashboardProps {
  uid?: string;
  onSaveSettings?: (s: FarmSettings) => Promise<void>;
  payments: EmployeePayment[];
  expenses: Expense[];
  animals: Animal[];
  tasks: FarmTask[];
  settings: FarmSettings;
  inventory: InventoryItem[];
  weighingSheets?: WeighingSheet[];
  onNavigate?: (view: any) => void;
  activeAlerts?: ObligationAlert[];
  onOpenObligations?: () => void;
  onToggleTaskCompletion?: (task: FarmTask) => Promise<void>;
  accountsPayable?: AccountPayable[];
  accountsReceivable?: AccountReceivable[];
  talhoes?: Talhao[];
  individualAnimals?: IndividualAnimal[];
  machines?: Machine[];
  documents?: FarmDocument[];
  activeProperty?: Property | null;
}

export default function Dashboard({ 
  uid,
  onSaveSettings,
  payments, 
  expenses, 
  animals, 
  tasks, 
  settings, 
  inventory = [],
  weighingSheets = [],
  onNavigate,
  activeAlerts,
  onOpenObligations,
  onToggleTaskCompletion,
  accountsPayable = [],
  accountsReceivable = [],
  talhoes = [],
  individualAnimals = [],
  machines = [],
  documents = [],
  activeProperty = null,
}: DashboardProps) {
  const [detectingLocation, setDetectingLocation] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const applyDetectedLocation = useCallback(async (lat: number, lon: number) => {
    try {
      const res = await fetch(`/api/reverse-geocode?lat=${lat}&lon=${lon}`);
      const data = await res.json();
      if (!res.ok || !data.label) {
        setLocationError('Localização obtida, mas não foi possível identificar a cidade.');
        return;
      }
      if (onSaveSettings) {
        await onSaveSettings({ ...settings, city: data.label, location: { lat, lng: lon } });
      }
    } catch {
      setLocationError('Não foi possível identificar a cidade a partir da localização.');
    } finally {
      setDetectingLocation(false);
    }
  }, [onSaveSettings, settings]);

  const handleDetectLocation = useCallback(() => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError('Geolocalização não é suportada neste navegador.');
      return;
    }
    setDetectingLocation(true);

    // Primeira tentativa: alta precisão (GPS real), ideal para celular.
    // Se falhar por qualquer motivo que não seja permissão negada, tenta
    // de novo de forma mais tolerante (sem exigir GPS, prazo maior) —
    // funciona melhor em computadores sem chip de GPS, que dependem de
    // localização por Wi-Fi/IP.
    navigator.geolocation.getCurrentPosition(
      (pos) => applyDetectedLocation(pos.coords.latitude, pos.coords.longitude),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setDetectingLocation(false);
          setLocationError('Permissão de localização negada. Você pode digitar a cidade manualmente em Configurações.');
          return;
        }
        navigator.geolocation.getCurrentPosition(
          (pos) => applyDetectedLocation(pos.coords.latitude, pos.coords.longitude),
          () => {
            setDetectingLocation(false);
            setLocationError('Não foi possível obter sua localização. Digite a cidade manualmente em Configurações.');
          },
          { timeout: 20000, maximumAge: 300000, enableHighAccuracy: false },
        );
      },
      { timeout: 8000, maximumAge: 300000, enableHighAccuracy: true },
    );
  }, [applyDetectedLocation]);

  const totalExpenses = useMemo(() => {
    const expensesTotal = expenses.reduce((acc, curr) => acc + curr.value, 0);
    const paymentsTotal = payments.reduce((acc, curr) => acc + curr.totalValue, 0);
    return expensesTotal + paymentsTotal;
  }, [expenses, payments]);

  // Só o rebanho atual: lote vendido não está mais na fazenda.
  const lotesAtivos = useMemo(() => animals.filter(a => !a.isSold), [animals]);
  const totalAnimals = useMemo(() => {
    return lotesAtivos.reduce((acc, curr) => acc + (curr.quantity || 0), 0);
  }, [lotesAtivos]);

  // Funcionários cadastrados (não o número de pagamentos lançados). Sem
  // cadastro, conta os nomes diferentes que aparecem nos pagamentos.
  const { employees = [] } = useFirebase();
  const funcionarios = useMemo(() => {
    if (employees.length > 0) {
      const ativos = employees.filter(e => e.status !== 'inactive').length;
      return { valor: ativos, detalhe: `${employees.length - ativos} inativo(s) · ${payments.length} pagamento(s) lançados` };
    }
    const nomes = new Set(payments.map(p => (p.employeeName || '').trim().toLowerCase()).filter(Boolean)).size;
    return { valor: nomes, detalhe: nomes ? `Nomes nos ${payments.length} pagamento(s) lançados` : 'Nenhum funcionário cadastrado' };
  }, [employees, payments]);

  // Próximas = não concluídas, da data mais próxima para a mais distante.
  const proximasTarefas = useMemo(() => tasks
    .filter(t => !t.completed)
    .sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999'))
    .slice(0, 3), [tasks]);

  const pendingTasks = useMemo(() => {
    return tasks.filter(t => !t.completed).length;
  }, [tasks]);

  const expenseByCategory = useMemo(() => {
    const data: Record<string, number> = {};
    expenses.forEach(e => {
      if (!e) return;
      const categoryName = e.type || "Outras";
      data[categoryName] = (data[categoryName] || 0) + (e.value || 0);
    });
    // Add salaries as a category
    const salariesTotal = payments.reduce((acc, curr) => acc + (curr.totalValue || 0), 0);
    if (salariesTotal > 0) data['Salários'] = salariesTotal;

    // Maiores primeiro: a lista mostra só as 5 primeiras.
    return Object.entries(data).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
  }, [expenses, payments]);

  const monthlyEvolution = useMemo(() => {
    // Chave ano-mês (antes era só o nome do mês: setembro de 2025 e de
    // 2026 somavam juntos, e a ordem do gráfico era a de inserção).
    const data: Record<string, { despesas: number; pagamentos: number; total: number }> = {};
    
    expenses.forEach(e => {
      if (!e || !e.date) return;
      try {
        const d = dataLocal(e.date);
        if (isNaN(d.getTime())) return;
        const month = format(d, 'yyyy-MM');
        if (!data[month]) data[month] = { despesas: 0, pagamentos: 0, total: 0 };
        data[month].despesas += e.value || 0;
        data[month].total += e.value || 0;
      } catch (err) {
        console.error("Error formatting expense date:", err);
      }
    });

    payments.forEach(p => {
      if (!p || !p.date) return;
      try {
        const d = dataLocal(p.date);
        if (isNaN(d.getTime())) return;
        const month = format(d, 'yyyy-MM');
        if (!data[month]) data[month] = { despesas: 0, pagamentos: 0, total: 0 };
        data[month].pagamentos += p.totalValue || 0;
        data[month].total += p.totalValue || 0;
      } catch (err) {
        console.error("Error formatting payment date:", err);
      }
    });

    // Últimos 12 meses com lançamento, em ordem cronológica.
    return Object.entries(data)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([chave, values]) => ({ name: format(dataLocal(`${chave}-01`), 'MMM/yy', { locale: ptBR }), ...values }));
  }, [expenses, payments]);

  // Custo por Cabeça calculation (Operating cost per animal head)
  const costPerHeadMetrics = useMemo(() => {
    const activeAnimalsCount = animals.filter(a => !a.isSold).reduce((sum, a) => sum + (a.quantity || 0), 0);
    const totalExpenditures = totalExpenses;
    
    const overallCostPerHead = activeAnimalsCount > 0 ? (totalExpenditures / activeAnimalsCount) : 0;
    
    // Monthly operating cost per head calculation
    const today = new Date();
    const currentMonthPrefix = format(today, 'yyyy-MM');
    
    const curMonthExpenses = expenses
      .filter(e => e.date && e.date.startsWith(currentMonthPrefix))
      .reduce((sum, e) => sum + (e.value || 0), 0);
      
    const curMonthPayments = payments
      .filter(p => p.date && p.date.startsWith(currentMonthPrefix))
      .reduce((sum, p) => sum + (p.totalValue || 0), 0);
      
    const curMonthTotal = curMonthExpenses + curMonthPayments;
    const monthlyCostPerHead = activeAnimalsCount > 0 ? (curMonthTotal / activeAnimalsCount) : 0;
    
    return {
      activeAnimalsCount,
      overallCostPerHead,
      monthlyCostPerHead,
      curMonthTotal
    };
  }, [animals, expenses, payments, totalExpenses]);

  // Monthly Weight Gain Productivity calculation from chronological weighings
  const weightGainMetrics = useMemo(() => {
    let totalWeightedMonthlyGain = 0;
    let totalAnimalsWithHistory = 0;
    let hasRealHistory = false;

    // First scan individual animals/lots history
    animals.filter(a => !a.isSold).forEach(animal => {
      const history = animal.weightHistory || [];
      if (history.length > 1) {
        const sortedHistory = [...history].sort((a, b) => dataLocal(a.date).getTime() - dataLocal(b.date).getTime());
        const first = sortedHistory[0];
        const last = sortedHistory[sortedHistory.length - 1];
        
        const weightDiff = last.weight - first.weight;
        const daysDiff = (dataLocal(last.date).getTime() - dataLocal(first.date).getTime()) / (1000 * 60 * 60 * 24);
        
        if (daysDiff > 0) {
          const dailyGain = weightDiff / daysDiff; // kg/day
          const monthlyGain = dailyGain * 30.5; // kg/month
          
          totalWeightedMonthlyGain += monthlyGain * (animal.quantity || 1);
          totalAnimalsWithHistory += (animal.quantity || 1);
          hasRealHistory = true;
        }
      }
    });

    // Also look at custom WeighingSheets for cross validation or additions
    if (weighingSheets && weighingSheets.length > 1) {
      const sortedSheets = [...weighingSheets].sort((a, b) => dataLocal(a.date).getTime() - dataLocal(b.date).getTime());
      const firstSheet = sortedSheets[0];
      const lastSheet = sortedSheets[sortedSheets.length - 1];
      
      const firstAvgWeight = firstSheet.rows?.reduce((acc, r) => acc + (r.weight || 0), 0) / Math.max(1, firstSheet.rows?.reduce((acc, r) => acc + (r.quantity || 0), 0));
      const lastAvgWeight = lastSheet.rows?.reduce((acc, r) => acc + (r.weight || 0), 0) / Math.max(1, lastSheet.rows?.reduce((acc, r) => acc + (r.quantity || 0), 0));
      
      const sheetWeightDiff = lastAvgWeight - firstAvgWeight;
      const sheetDaysDiff = (dataLocal(lastSheet.date).getTime() - dataLocal(firstSheet.date).getTime()) / (1000 * 60 * 60 * 24);
      
      if (sheetDaysDiff > 0 && sheetWeightDiff > 0) {
        const sheetDailyGain = sheetWeightDiff / sheetDaysDiff;
        const sheetMonthlyGain = sheetDailyGain * 30.5;
        
        // If no animal individual history was populated, populate primarily with worksheet progress!
        if (!hasRealHistory) {
          totalWeightedMonthlyGain = sheetMonthlyGain * 100; // default representative base herd
          totalAnimalsWithHistory = 100;
          hasRealHistory = true;
        }
      }
    }

    let averageMonthlyGainKg = 0;
    if (totalAnimalsWithHistory > 0) {
      averageMonthlyGainKg = totalWeightedMonthlyGain / totalAnimalsWithHistory;
    }
    // Sem nenhum dado real (nem histórico de peso individual, nem
    // planilha de pesagem com 2+ registros), não fabricamos um número —
    // hasRealHistory continua false e o card mostra "sem dados".

    const averageMonthlyGainArrobas = averageMonthlyGainKg / 15;

    return {
      averageMonthlyGainKg,
      averageMonthlyGainArrobas,
      hasRealHistory,
      dailyGainGrams: (averageMonthlyGainKg / 30.5) * 1000
    };
  }, [animals, weighingSheets]);

  const COLORS = ['#3d5a45', '#5c8a67', '#8bb193', '#b8d8be', '#e2efe4', '#f0a500', '#cf7500', '#a13100'];

  return (
    <div className="container-fluid space-y-8">
      {uid && <AdminNotificationsBanner uid={uid} />}
      <AdCarousel slot="painel" />
      {/* Farm Location Header */}
      <div className="bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div>
          <h2 className="text-2xl sm:text-3xl font-serif italic font-bold text-primary mb-2">{settings.farmName}</h2>
          <div className="flex items-center gap-4 text-theme-secondary">
            <div className="flex items-center gap-1.5 font-medium">
              <MapPin size={16} className="text-primary" />
              {settings.city || 'Cidade não informada'}
            </div>
            {!settings.city && (
              <button
                onClick={handleDetectLocation}
                disabled={detectingLocation}
                className="text-xs font-bold text-primary underline disabled:opacity-60"
              >
                {detectingLocation ? 'Detectando...' : 'Detectar minha localização'}
              </button>
            )}
          </div>
          {locationError && <p className="text-xs text-red-500 mt-1">{locationError}</p>}
        </div>
        
        {/* Local Date/Time Header — clicável, leva para o Clima Agora */}
        <button
          onClick={() => onNavigate?.('clima')}
          className="flex items-center gap-4 bg-theme-secondary p-4 rounded-2xl border border-theme hover:border-primary/40 transition-colors text-left"
          title="Ver Clima Agora"
        >
          <div className="bg-theme-card p-2.5 rounded-xl shadow-theme text-primary">
            <CloudSun size={24} />
          </div>
          <div>
            <div className="text-[10px] uppercase font-bold text-theme-secondary">{new Date().toLocaleDateString('pt-BR', { weekday: 'long' })}</div>
            <div className="text-sm font-bold text-primary">{new Date().toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })}</div>
          </div>
        </button>
      </div>

      {/* AI Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button 
          onClick={() => onNavigate?.('animals-scan')}
          className="btn-primary flex items-center gap-4 p-4 sm:p-6 rounded-3xl text-left group"
        >
          <div className="bg-theme-card/10 p-3 rounded-2xl group-hover:scale-110 transition-transform">
             <Scan size={24} />
          </div>
          <div className="text-left flex-1">
             <h3 className="font-bold text-sm sm:text-base">Animal Scan</h3>
             <p className="text-xs text-white/70">Identificação e contagem IA</p>
          </div>
          <ChevronRightIcon size={20} className="text-white/40 group-hover:translate-x-1 transition-transform" />
        </button>
        <button 
          onClick={() => onNavigate?.('pastures')}
          className="btn-outline flex items-center gap-4 p-4 sm:p-6 rounded-3xl text-left group"
        >
          <div className="bg-primary/5 p-3 rounded-2xl group-hover:scale-110 transition-transform">
             <Scan size={24} />
          </div>
          <div className="text-left flex-1">
             <h3 className="font-bold text-sm sm:text-base">Agro Scan</h3>
             <p className="text-xs text-theme-secondary">Análise agrostológica IA</p>
          </div>
          <ChevronRightIcon size={20} className="text-primary/20 group-hover:translate-x-1 transition-transform" />
        </button>
      </div>

      {/* Dynamic Dashboard Obligations Alert Panel */}
      {activeAlerts && activeAlerts.length > 0 && (
        <div className="bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-serif italic font-bold text-lg text-primary flex items-center gap-2">
              <Clock size={18} className="text-primary animate-pulse" />
              Obrigações e Vencimentos Críticos
            </h3>
            <button 
              onClick={onOpenObligations}
              className="btn-ghost text-xs py-1.5 px-3 rounded-full"
              id="dash-open-obligations-btn"
            >
              Ver todas ({activeAlerts.length}) <ChevronRightIcon size={12} />
            </button>
          </div>
          <div className="grid-responsive gap-4">
            {activeAlerts.slice(0, 4).map((alert) => {
              const isOverdue = alert.daysRemaining < 0;
              const isToday = alert.daysRemaining === 0;
              let bgStyle = "bg-theme-card border-theme";
              let textStyle = "text-theme-secondary";
              let alertBadge = "";

              if (isOverdue) {
                bgStyle = "bg-red-50 dark:bg-red-950/30 border-red-100 dark:border-red-800 text-red-900 dark:text-red-200";
                textStyle = "text-red-700 dark:text-red-300 font-bold";
                alertBadge = `Atrasado ${Math.abs(alert.daysRemaining)}d!`;
              } else if (isToday) {
                bgStyle = "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950";
                textStyle = "text-amber-800 dark:text-amber-300 font-bold";
                alertBadge = "Vence Hoje!";
              } else {
                alertBadge = `Faltam ${alert.daysRemaining}d`;
              }

              return (
                <div 
                  key={alert.id}
                  onClick={onOpenObligations}
                  className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer hover:shadow-xs hover:border-primary/30 transition-all gap-4 ${bgStyle}`}
                  title="Ver detalhes na Central"
                  id={`dash-alert-${alert.id}`}
                >
                  <div className="overflow-hidden min-w-0">
                    <h4 className="text-xs font-black truncate text-theme-primary">{alert.title}</h4>
                    <p className="text-[10px] text-theme-secondary mt-0.5 truncate">{alert.description}</p>
                    <p className="text-[9px] text-theme-secondary font-mono mt-1 uppercase">Prazo: {alert.dueDate.split('-').reverse().join('/')}</p>
                  </div>
                  <span className={`text-[8px] uppercase font-black px-2 py-0.5 rounded-full bg-theme-card border shrink-0 ${textStyle}`}>
                    {alertBadge}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Stats Grid - USING RESPONSIVE CLASS */}
      <div className="grid-responsive gap-6">
        <StatCard 
          title="Gasto Total" 
          value={`R$ ${totalExpenses.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} 
          icon={<TrendingUp className="text-red-500" />}
          trend={`${expenses.length + payments.length} lançamentos` }
          onClick={() => onNavigate?.('expenses')}
        />
        <StatCard 
          title="Animais Totais" 
          value={totalAnimals.toString()} 
          icon={<Beef className="text-primary" />}
          trend={`${lotesAtivos.length} lote(s) ativo(s)`}
          onClick={() => onNavigate?.('animals')}
        />
        <StatCard 
          title="Custo por Cabeça" 
          value={`R$ ${costPerHeadMetrics.overallCostPerHead.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} 
          icon={<Coins className="text-amber-600" />}
          trend={`Mês atual: R$ ${costPerHeadMetrics.monthlyCostPerHead.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
          onClick={() => onNavigate?.('expenses')}
        />
        <StatCard 
          title="Ganho de Peso Mensal" 
          value={weightGainMetrics.hasRealHistory ? `+${weightGainMetrics.averageMonthlyGainKg.toFixed(1)} kg/cab` : '—'} 
          icon={<Scale className="text-emerald-600" />}
          trend={weightGainMetrics.hasRealHistory ? `GMD: ${weightGainMetrics.dailyGainGrams.toFixed(0)}g/dia` : 'Registre 2+ pesagens para calcular'}
          onClick={() => onNavigate?.('weighing')}
        />
        <StatCard 
          title="Tarefas Pendentes" 
          value={pendingTasks.toString()} 
          icon={<AlertCircle className="text-orange-500" />}
          trend="Ações agendadas"
          onClick={() => onNavigate?.('tasks')}
        />
        <StatCard 
          title="Funcionários" 
          value={funcionarios.valor.toString()} 
          icon={<Users className="text-blue-500 dark:text-blue-300" />}
          trend={funcionarios.detalhe}
          onClick={() => onNavigate?.('payments')}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Charts */}
        <div className="bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme">
          <h3 className="text-lg font-bold mb-6 flex items-center gap-2 text-theme-primary">
            Evolução Mensal (R$)
          </h3>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyEvolution}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-color)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} />
                <Tooltip 
                  contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
                />
                <Bar dataKey="despesas" fill="#5c8a67" radius={[4, 4, 0, 0]} name="Despesas" />
                <Bar dataKey="pagamentos" fill="#3d5a45" radius={[4, 4, 0, 0]} name="Pagamentos" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme">
          <h3 className="text-lg font-bold mb-6 flex items-center gap-2 text-theme-primary">
            Distribuição de Custos
          </h3>
          <div className="h-[300px] w-full flex flex-col sm:flex-row items-center gap-6">
            <div className="w-full sm:w-1/2 h-[200px] sm:h-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={expenseByCategory}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={80}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {expenseByCategory.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-color)' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="w-full sm:w-1/2 space-y-2">
              {expenseByCategory.slice(0, 5).map((item, index) => (
                <div key={item.name} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                    <span className="text-theme-secondary truncate max-w-[120px]">{item.name}</span>
                  </div>
                  <span className="font-semibold text-theme-primary">R$ {item.value.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Tasks */}
      <div className="bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme">
        <h3 className="text-lg font-bold mb-4 text-theme-primary">Tarefas Próximas</h3>
        <div className="space-y-4">
          {proximasTarefas.map(task => (
            <div key={task.id} className="flex items-center justify-between p-4 bg-theme-secondary rounded-2xl border border-theme">
              <div className="flex items-center gap-4">
                <div className={`w-2 h-10 rounded-full ${
                  task.priority === 'High' ? 'bg-red-400' : task.priority === 'Medium' ? 'bg-orange-400' : 'bg-blue-400'
                }`} />
                <div>
                  <h4 className="font-semibold text-sm text-theme-primary">{task.title}</h4>
                  <p className="text-xs text-theme-secondary">{format(dataLocal(task.dueDate), "dd 'de' MMMM", { locale: ptBR })}</p>
                </div>
              </div>
              <button 
                onClick={() => onToggleTaskCompletion?.(task)}
                className={`px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer active:scale-95 transition-transform ${
                  task.completed ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 hover:bg-green-200' : 'btn-primary py-1.5 px-4'
                }`}
              >
                {task.completed ? '✓ Concluída' : 'Marcar Concluída'}
              </button>
            </div>
          ))}
          {proximasTarefas.length === 0 && (
            <p className="text-center py-8 text-theme-secondary italic text-sm">{tasks.length === 0 ? 'Nenhuma tarefa agendada.' : 'Nenhuma tarefa pendente.'}</p>
          )}
        </div>
      </div>

      <ClimaAlertsPanel activeProperty={activeProperty} />

      <ModulosResumo
        accountsPayable={accountsPayable}
        accountsReceivable={accountsReceivable}
        talhoes={talhoes}
        individualAnimals={individualAnimals}
        machines={machines}
        documents={documents}
        onNavigate={onNavigate}
      />
    </div>
  );
}

function StatCard({ title, value, icon, trend, onClick }: { title: string; value: string; icon: React.ReactNode; trend: string; onClick?: () => void }) {
  return (
    <div 
      onClick={onClick} 
      className={`bg-theme-card p-4 sm:p-6 rounded-3xl border border-theme shadow-theme hover:shadow-md transition-all ${
        onClick ? 'cursor-pointer hover:border-primary/30 active:scale-[0.99]' : ''
      }`}
    >
      <div className="flex items-center justify-between mb-4">
        <div className="p-3 bg-theme-secondary rounded-2xl">
          {icon}
        </div>
      </div>
      <div>
        <h4 className="text-sm font-medium text-theme-secondary uppercase tracking-wider">{title}</h4>
        <div className="text-xl sm:text-2xl font-bold mt-1 break-words text-theme-primary">{value}</div>
        <p className="text-xs text-primary mt-2 font-medium break-words">{trend}</p>
      </div>
    </div>
  );
}