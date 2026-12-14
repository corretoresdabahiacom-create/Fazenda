/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { mensagemDeErro } from './lib/mensagemErro';
import { dataLocal, hojeISO } from './lib/datas';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { 
  LayoutDashboard, 
  Users, 
  Receipt, 
  Package, 
  Beef, 
  Map as MapIcon, 
  MapPin,
  CalendarCheck, 
  BarChart3,
  Menu,
  X,
  ArrowLeft,
  ChevronRight,
  LogOut,
  Settings,
  Bell,
  Scale,
  UserPlus,
  Sun,
  Moon,
  Leaf,
  LogIn
, Building2 , Stethoscope , Wheat , Wallet, Tractor, UserCog , FileText , Sparkles, CloudSun, HelpCircle, ShieldAlert, CreditCard, DollarSign, BadgeCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  EmployeePayment, 
  Expense, 
  InventoryItem, 
  Animal, 
  Pasture, 
  FarmTask,
  TransactionHistory,
  FarmSettings,
  AccountStatus,
  Subscription,
  SubscriptionStatus,
  PlanTier,
  PLAN_PRICES
} from './types';

import ThemeToggle from './components/ThemeToggle';

// Utils
import { computeObligations, ObligationAlert } from './utils/obligations';

// Components
const importarDashboard = () => import('./components/Dashboard');
const Dashboard = lazy(importarDashboard);
const importarEmployeePayments = () => import('./components/EmployeePayments');
const EmployeePayments = lazy(importarEmployeePayments);
const importarExpenses = () => import('./components/Expenses');
const Expenses = lazy(importarExpenses);
const importarInventory = () => import('./components/Inventory');
const Inventory = lazy(importarInventory);
const importarAnimals = () => import('./components/Animals');
const Animals = lazy(importarAnimals);
const importarPastures = () => import('./components/Pastures');
const Pastures = lazy(importarPastures);
const importarProperties = () => import('./components/Properties');
const Properties = lazy(importarProperties);
const importarPecuariaProfissional = () => import('./components/PecuariaProfissional');
const PecuariaProfissional = lazy(importarPecuariaProfissional);
const importarAgricultura = () => import('./components/Agricultura');
const Agricultura = lazy(importarAgricultura);
const importarFinanceiro = () => import('./components/Financeiro');
const Financeiro = lazy(importarFinanceiro);
const importarMaquinas = () => import('./components/Maquinas');
const Maquinas = lazy(importarMaquinas);
const importarRHRural = () => import('./components/RHRural');
const RHRural = lazy(importarRHRural);
const importarDocumentos = () => import('./components/Documentos');
const Documentos = lazy(importarDocumentos);
const importarConsultorRuralIA = () => import('./components/ConsultorRuralIA');
const ConsultorRuralIA = lazy(importarConsultorRuralIA);
const importarTasks = () => import('./components/Tasks');
const Tasks = lazy(importarTasks);
const importarReports = () => import('./components/Reports');
const Reports = lazy(importarReports);
const importarFarmSettingsComp = () => import('./components/FarmSettings');
const FarmSettingsComp = lazy(importarFarmSettingsComp);
const importarFarmMap = () => import('./components/FarmMap');
const FarmMap = lazy(importarFarmMap);
import ObligationsDrawer from './components/ObligationsDrawer';
const importarHelpScreen = () => import('./components/HelpScreen');
const HelpScreen = lazy(importarHelpScreen);
const importarAdminPanel = () => import('./components/AdminPanel');
const AdminPanel = lazy(importarAdminPanel);
const importarAdminFontesVerificadas = () => import('./components/AdminFontesVerificadas');
const AdminFontesVerificadas = lazy(importarAdminFontesVerificadas);
import { useAuditorFonte } from './lib/useAuditorFonte';
import { fonteCotacoes } from './lib/fontesApi';
import Logo from './components/Logo';
const importarCotacoes = () => import('./components/Cotacoes');
const Cotacoes = lazy(importarCotacoes);
import AvisoLegalCotacoes from './components/AvisoLegalCotacoes';
import { enablePushNotifications } from './lib/pushNotifications';
const importarMinhaAssinatura = () => import('./components/MinhaAssinatura');
const MinhaAssinatura = lazy(importarMinhaAssinatura);
const importarSalesPage = () => import('./components/SalesPage');
const SalesPage = lazy(importarSalesPage);
const importarAtivarConviteFonte = () => import('./components/AtivarConviteFonte');
const AtivarConviteFonte = lazy(importarAtivarConviteFonte);
const importarPainelFonteCotacao = () => import('./components/PainelFonteCotacao');
const PainelFonteCotacao = lazy(importarPainelFonteCotacao);
import { useUsuarioFonte } from './lib/useUsuarioFonte';
import { db } from './lib/firebase';
import { doc, onSnapshot, setDoc, collection, query as fsQuery, where } from 'firebase/firestore';

import {
  TextoDosTermos, ReaceiteDosTermos, VERSAO_DOS_TERMOS, marcarAceiteNestaSessao, aceitouNestaSessao,
  marcarAceiteNoLogin, aceiteDoLoginPendente, limparAceiteDoLogin,
} from './components/TermosDeUso';
const importarWeighingWorksheet = () => import('./components/WeighingWorksheet');
const WeighingWorksheet = lazy(importarWeighingWorksheet);
const importarNutritionCalculator = () => import('./components/NutritionCalculator');
const NutritionCalculator = lazy(importarNutritionCalculator);
// Depois que o app abre, baixa as outras telas em segundo plano: assim elas
// ficam no cache do aparelho e continuam abrindo sem internet (offline).
const TELAS_SOB_DEMANDA = [importarDashboard, importarEmployeePayments, importarExpenses, importarInventory, importarAnimals, importarPastures, importarProperties, importarPecuariaProfissional, importarAgricultura, importarFinanceiro, importarMaquinas, importarRHRural, importarDocumentos, importarConsultorRuralIA, importarTasks, importarReports, importarFarmSettingsComp, importarFarmMap, importarHelpScreen, importarAdminPanel, importarAdminFontesVerificadas, importarCotacoes, importarMinhaAssinatura, importarSalesPage, importarAtivarConviteFonte, importarPainelFonteCotacao, importarWeighingWorksheet, importarNutritionCalculator];
import { NotificationService } from './utils/notificationService';
import { useFirebase } from './contexts/FirebaseContext';
import { isAdminEmail } from '../shared/adminEmails';
import { APP_VERSAO, EM_BETA } from './lib/versao';
import RodapeAviso from './components/RodapeAviso';
import { ModalDocumentoLegal, LinhaEmpresa, type DocumentoLegal } from './components/DocumentosLegais';
import {
  modoDeAcesso, motivoDoBloqueio, telaLiberada, mostrarFaixaDePerfilLimitado, mostrarFaixasDeAssinatura, type ModoDeAcesso,
  DIAS_GRATIS, DIAS_DE_TESTE,
} from '../shared/acessoAssinatura';

type View = 'dashboard' | 'payments' | 'expenses' | 'inventory' | 'animals' | 'pastures' | 'map' | 'tasks' | 'reports' | 'settings' | 'weighing' | 'nutrition';

export default function App() {
  useEffect(() => {
    const t = setTimeout(() => { TELAS_SOB_DEMANDA.forEach(f => { f().catch(() => { /* sem rede: tenta de novo ao abrir a tela */ }); }); }, 4000);
    return () => clearTimeout(t);
  }, []);

  const { 
    user, 
    userRole,
    loading, 
    isDemoMode,
    loginAsGuest,
    logoutAsGuest,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    sendPasswordReset,
    logout,
    animals, 
    pastures, 
    expenses, 
    payments, 
    tasks, 
    transactions, 
    inventory,
    fixedExpenses,
    settings,
    saveAnimal,
    deleteAnimal,
    savePasture,
    deletePasture,
    saveExpense,
    deleteExpense,
    savePayment,
    deletePayment,
    saveTask,
    deleteTask,
    saveTransaction,
    saveInventory,
    deleteInventory,
    updateSettings,
    weighingSheets,
    properties,
    activePropertyId,
    activeProperty,
    setActivePropertyId,
    saveProperty,
    deleteProperty,
    contarRegistrosDaPropriedade,
    individualAnimals,
    saveIndividualAnimal,
    deleteIndividualAnimal,
    reproductionEvents,
    saveReproductionEvent,
    deleteReproductionEvent,
    healthEvents,
    saveHealthEvent,
    deleteHealthEvent,
    milkRecords,
    saveMilkRecord,
    deleteMilkRecord,
    talhoes,
    saveTalhao,
    deleteTalhao,
    cropPlans,
    saveCropPlan,
    deleteCropPlan,
    fieldLogEntries,
    saveFieldLogEntry,
    deleteFieldLogEntry,
    pestRecords,
    savePestRecord,
    deletePestRecord,
    irrigationRecords,
    saveIrrigationRecord,
    deleteIrrigationRecord,
    breedingSeasons,
    saveBreedingSeason,
    deleteBreedingSeason,
    scheduledSprays,
    saveScheduledSpray,
    deleteScheduledSpray,
    costCenters,
    saveCostCenter,
    deleteCostCenter,
    accountsPayable,
    saveAccountPayable,
    deleteAccountPayable,
    accountsReceivable,
    saveAccountReceivable,
    deleteAccountReceivable,
    machines,
    saveMachine,
    deleteMachine,
    maintenanceRecords,
    saveMaintenanceRecord,
    deleteMaintenanceRecord,
    teams,
    saveTeam,
    deleteTeam,
    workSchedules,
    saveWorkSchedule,
    deleteWorkSchedule,
    trainings,
    saveTraining,
    deleteTraining,
    ppeItems,
    savePPEItem,
    deletePPEItem,
    certifications,
    saveCertification,
    deleteCertification,
    documents,
    saveDocument,
    deleteDocument
  } = useFirebase();

  const [activeView, setActiveView] = useState<View>('dashboard');
  const [scanMode, setScanMode] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth > 768);
  const [isMobile, setIsMobile] = useState(window.innerWidth <= 768);
  const [isObligationsOpen, setIsObligationsOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isPlansOpen, setIsPlansOpen] = useState(false);
  const [mySubscription, setMySubscription] = useState<Subscription | null>(null);

  // Link de convite de fonte de cotação (?convite=TOKEN): a tela de
  // ativação aparece ANTES do login (quem foi convidado ainda não tem
  // conta). Ao terminar, o parâmetro sai da URL.
  const [conviteToken, setConviteToken] = useState<string | null>(() => {
    try { return new URLSearchParams(window.location.search).get('convite'); } catch { return null; }
  });
  const sairDoConvite = () => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('convite');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch { /* sem history: segue */ }
    setConviteToken(null);
  };

  // Vínculo com empresa-fonte de cotação: mostra "Minhas cotações (fonte)"
  // no menu só para quem tem vínculo ativo.
  const usuarioFonte = useUsuarioFonte(user?.uid);
  // Perfil AUDITOR das fontes (só leitura), habilitado pelo admin.
  const auditorFonte = useAuditorFonte(user?.uid);

  // Fonte ativa entrou (abriu o app logada): registra LOGIN uma vez por sessão do navegador.
  useEffect(() => {
    if (!user?.uid || !usuarioFonte?.ativo) return;
    const chave = `sessaoFonte:${user.uid}`;
    try { if (sessionStorage.getItem(chave)) return; sessionStorage.setItem(chave, '1'); } catch { /* sem storage: registra */ }
    fonteCotacoes.sessao('LOGIN').catch(() => { /* sem rede: não bloqueia o app */ });
  }, [user?.uid, usuarioFonte?.ativo]);

  useEffect(() => {
    if (!user?.uid) {
      setMySubscription(null);
      return;
    }
    const unsub = onSnapshot(doc(db, 'subscriptions', user.uid), (snap) => {
      setMySubscription(snap.exists() ? (snap.data() as Subscription) : null);
    }, () => setMySubscription(null));
    return unsub;
  }, [user?.uid]);

  // Quantos avisos de erro estão pendentes — mostrado como selo no item
  // "Painel Admin" do menu.
  //
  // Vive AQUI, e não dentro do AdminPanel, de propósito: lá dentro, o
  // contador só existe enquanto o painel está aberto, ou seja, só avisa
  // quem já foi olhar. Aqui ele alimenta o selo no item do menu e, no
  // celular (onde o menu fica escondido), também o botão que abre o menu.
  //
  // -1 = a leitura falhou. Não vira 0: "zero pendentes" e "não consegui
  // ler" precisam parecer diferentes, senão uma regra quebrada ou uma
  // queda de rede esconde os avisos sem ninguém notar.
  //
  // Consulta filtrada (resolvido == false) em vez da coleção inteira:
  // é um filtro de igualdade simples, não precisa de índice composto, e
  // evita trazer o histórico já resolvido a cada carregamento do app.
  const [avisosPendentes, setAvisosPendentes] = useState(0);
  useEffect(() => {
    if (!isAdminEmail(user?.email, user?.emailVerified)) {
      setAvisosPendentes(0);
      return;
    }
    const unsub = onSnapshot(
      fsQuery(collection(db, 'errorReports'), where('resolvido', '==', false)),
      snap => setAvisosPendentes(snap.size),
      () => setAvisosPendentes(-1),
    );
    return unsub;
  }, [user?.email, user?.emailVerified]);

  // Selo vermelho de avisos pendentes (ou "!" quando a leitura falhou).
  // Usado no item "Painel Admin" do menu e no botão que abre o menu no
  // celular. span com role="status" em vez de aria-label solto: leitor de
  // tela não anuncia aria-label de span genérico.
  const seloAvisos = () => {
    if (avisosPendentes === 0) return null;
    const falhou = avisosPendentes < 0;
    const texto = falhou ? '!' : avisosPendentes > 9 ? '9+' : String(avisosPendentes);
    const descricao = falhou
      ? 'Não foi possível verificar os avisos de erro'
      : `${avisosPendentes} aviso(s) de erro pendente(s)`;
    return (
      <span
        role="status"
        title={descricao}
        className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center"
      >
        <span aria-hidden="true">{texto}</span>
        <span className="sr-only">{descricao}</span>
      </span>
    );
  };

  // Versão dos Termos que ESTA conta aceitou (userDirectory.termosVersao).
  //   undefined = ainda carregando; null = conta sem registro de aceite;
  //   'erro'    = a leitura falhou.
  // Quando difere de VERSAO_DOS_TERMOS, o app inteiro fica atrás do
  // pedido de novo aceite. Leitura que falha NÃO bloqueia: travar o
  // produtor fora do app por uma queda de rede seria pior do que adiar o
  // pedido para a próxima abertura.
  const [versaoTermosAceita, setVersaoTermosAceita] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!user?.uid) {
      setVersaoTermosAceita(undefined);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'userDirectory', user.uid),
      { includeMetadataChanges: true },
      snap => {
        const v = snap.exists() ? snap.data()?.termosVersao : undefined;
        setVersaoTermosAceita(typeof v === 'string' && v ? v : null);
        // Conta desativada pelo admin: sai do app na hora (o login já foi
        // desativado no servidor; isto encerra a sessão que estava aberta).
        // - Só confia na resposta do SERVIDOR: o cache do aparelho pode
        //   ter um "deleted" antigo e expulsar quem já foi reativado.
        // - Só vale a desativação nova (tem desativadoPor). A marca do
        //   botão antigo não desativava nada nem parava a cobrança; não
        //   pode expulsar quem continua pagando.
        if (snap.exists() && !snap.metadata.fromCache && snap.data()?.deleted === true && snap.data()?.desativadoPor) {
          alert('Esta conta foi desativada pelo administrador. Em caso de dúvida, escreva para admmeuarmazem@gmail.com.');
          logout({ semPerguntar: true });
        }
      },
      () => setVersaoTermosAceita('erro'),
    );
    return unsub;
  }, [user?.uid]);

  // Aceite feito no login: grava no registro da conta que acabou de
  // entrar. Se a gravação falhar, a marca é limpa e o pedido de aceite
  // aparece — sem registro gravado não há prova do aceite.
  const [, forcarRender] = useState(0);
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || versaoTermosAceita === undefined) return;
    if (!aceiteDoLoginPendente(VERSAO_DOS_TERMOS)) return;
    if (versaoTermosAceita === VERSAO_DOS_TERMOS) {
      limparAceiteDoLogin();
      return;
    }
    setDoc(doc(db, 'userDirectory', uid), {
      termosAceitos: true,
      termosAceitosEm: new Date().toISOString(),
      termosVersao: VERSAO_DOS_TERMOS,
      termosAceitosNo: 'login',
    }, { merge: true })
      .then(() => marcarAceiteNestaSessao(uid, VERSAO_DOS_TERMOS))
      .catch(erro => console.error('Não foi possível registrar o aceite dos Termos:', erro))
      .finally(() => {
        limparAceiteDoLogin();
        forcarRender(n => n + 1);
      });
  }, [user?.uid, versaoTermosAceita]);

  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  // Terms and Forgot Password States
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [isTermsOpen, setIsTermsOpen] = useState(false);
  // Política de Privacidade / Cookies abertas a partir da tela de login.
  const [docLegalLogin, setDocLegalLogin] = useState<DocumentoLegal | null>(null);
  const [isForgotPasswordOpen, setIsForgotPasswordOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

  // Calculate obligations and state
  const activeAlerts = computeObligations(
    tasks || [], expenses || [], fixedExpenses || [], settings || { farmName: '', city: '' }, animals || [],
    healthEvents || [], cropPlans || [], accountsPayable || [], accountsReceivable || [], reproductionEvents || [], pastures || [],
    breedingSeasons || [], scheduledSprays || [], ppeItems || [], certifications || []
  );
  const activeAlertsCount = activeAlerts.length;
  const hasOverdue = activeAlerts.some(a => a.daysRemaining < 0);
  const overdueCount = activeAlerts.filter(a => a.daysRemaining < 0).length;
  const dueTodayCount = activeAlerts.filter(a => a.daysRemaining === 0).length;

  const handleMarkObligationConcluded = async (alert: ObligationAlert) => {
    if (alert.type === 'task') {
      await saveTask({ ...alert.originalItem, completed: true });
    } else if (alert.type === 'variable_expense') {
      await saveExpense({ ...alert.originalItem, status: 'paid' });
    } else if (alert.type === 'fixed_expense' || alert.type === 'animal_rent') {
      const key = alert.originalItem.monthKey;
      const currentConcluded = settings.concludedObligations || [];
      if (!currentConcluded.includes(key)) {
        await updateSettings({
          ...settings,
          concludedObligations: [...currentConcluded, key],
          // Guarda o valor pago de verdade para os relatórios.
          ...(alert.type === 'fixed_expense' ? {
            pagamentosFixos: {
              ...(settings.pagamentosFixos || {}),
              [key]: {
                valor: Number(alert.originalItem.value) || 0,
                dia: Number(alert.originalItem.dueDate) || 1,
                descricao: String(alert.originalItem.description || 'Custo fixo'),
              },
            },
          } : {}),
        });
      }
    } else if (alert.type === 'account_payable') {
      await saveAccountPayable({ ...alert.originalItem, status: AccountStatus.PAGO, paidDate: hojeISO() });
    } else if (alert.type === 'account_receivable') {
      await saveAccountReceivable({ ...alert.originalItem, status: AccountStatus.PAGO, receivedDate: hojeISO() });
    } else if (
      alert.type === 'vaccine' || alert.type === 'crop_planting' ||
      alert.type === 'crop_harvest' || alert.type === 'weaning' || alert.type === 'pasture_rotation' ||
      alert.type === 'breeding_season' || alert.type === 'scheduled_spray' ||
      alert.type === 'ppe_expiration' || alert.type === 'certification_expiration'
    ) {
      // Eventos de ocorrência única (não recorrentes todo mês) — usa o
      // próprio id do alerta como chave de conclusão.
      const currentConcluded = settings.concludedObligations || [];
      if (!currentConcluded.includes(alert.id)) {
        await updateSettings({
          ...settings,
          concludedObligations: [...currentConcluded, alert.id]
        });
      }
    }
  };

  // Handle window resize
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth <= 768;
      setIsMobile(mobile);
      if (mobile) setIsSidebarOpen(false);
      else setIsSidebarOpen(true);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Trigger system push notification alerts
  useEffect(() => {
    if (activeAlerts.length > 0) {
      const timer = setTimeout(() => {
        NotificationService.checkAndAlert(activeAlerts);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, [activeAlerts]);

  // Ativação automática de notificações push — pede a permissão do
  // navegador sozinho, pouco depois do login, sem precisar que o usuário
  // vá até Configurações e clique em nada. O usuário pode desativar isso
  // a qualquer momento em Configurações (settings.pushNotificationsDisabled),
  // e nesse caso nunca mais tentamos pedir de novo automaticamente. Se o
  // navegador já tiver uma resposta anterior (concedida ou negada), também
  // não perguntamos de novo — só na primeira vez.
  useEffect(() => {
    if (!user?.uid || !settings || settings.pushNotificationsDisabled) return;
    if (typeof Notification === 'undefined' || Notification.permission !== 'default') return;

    const already = sessionStorage.getItem('push_auto_prompt_done');
    if (already) return;
    sessionStorage.setItem('push_auto_prompt_done', '1');

    const timer = setTimeout(() => {
      enablePushNotifications(user.uid).catch(() => {});
    }, 3000); // pequeno atraso para não competir com o carregamento inicial da tela
    return () => clearTimeout(timer);
  }, [user?.uid, settings]);

  const handleViewChange = (view: View) => {
    setActiveView(view);
    setScanMode(false);
    if (isMobile) setIsSidebarOpen(false);
  };

  // Botões de excluir chamam "confirm() && onDelete()" sem tratar erro: na
  // conta só de consulta a recusa sumia sem nenhum aviso. Mostra o motivo.
  useEffect(() => {
    const aoRecusar = (ev: PromiseRejectionEvent) => {
      const msg = ev.reason instanceof Error ? ev.reason.message : '';
      if (/somente para consulta/i.test(msg)) { ev.preventDefault(); alert(msg); }
    };
    window.addEventListener('unhandledrejection', aoRecusar);
    // Gravação que o servidor recusou DEPOIS de a tela dizer "salvo"
    // (internet lenta/sem sinal na hora de salvar).
    // No máximo um aviso a cada 10 s (várias gravações recusadas de uma vez
    // abririam uma janela por gravação).
    let ultimoAviso = 0;
    const aoRecusarTarde = (ev: Event) => {
      const agora = Date.now();
      if (agora - ultimoAviso < 10000) return;
      ultimoAviso = agora;
      const motivo = String((ev as CustomEvent).detail || '');
      alert(/permission|insufficient/i.test(motivo)
        ? 'Uma alteração feita há pouco NÃO foi salva: o servidor recusou (conta sem permissão para alterar dados). Ela foi desfeita.'
        : 'Uma alteração feita há pouco NÃO foi salva: o servidor recusou a gravação. Ela foi desfeita — confira e tente de novo.');
    };
    window.addEventListener('agro:gravacao-recusada', aoRecusarTarde);
    return () => {
      window.removeEventListener('unhandledrejection', aoRecusar);
      window.removeEventListener('agro:gravacao-recusada', aoRecusarTarde);
    };
  }, []);

  const handleLogout = async () => {
    limparAceiteDoLogin();
    // A caixa "Li e aceito" não pode ficar marcada para a PRÓXIMA pessoa
    // que entrar nesta aba — senão o aceite dela seria registrado sem
    // que ela tivesse marcado nada.
    setAcceptedTerms(false);
    // Fonte ativa: registra a saída na auditoria antes de encerrar a sessão
    // (no máximo 2 s de espera; sem rede, sai assim mesmo).
    if (usuarioFonte?.ativo) {
      await Promise.race([fonteCotacoes.sessao('LOGOUT').catch(() => undefined), new Promise(r => setTimeout(r, 2000))]);
      try { sessionStorage.removeItem(`sessaoFonte:${user?.uid}`); } catch { /* sem storage */ }
    }
    try {
      await logout();
    } catch (error) {
      console.error("Logout failed", error);
    }
  };

  if (conviteToken) {
    // Ativou: já abre "Minhas cotações (fonte)".
    return <Suspense fallback={<div className="p-6 text-sm text-theme-secondary">Carregando...</div>}><AtivarConviteFonte token={conviteToken} onConcluir={() => { sairDoConvite(); setActiveView('fonte-cotacoes' as View); }} onIrParaLogin={sairDoConvite} /></Suspense>;
  }

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-theme-card">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-[#2d6a4f]/20 border-t-[#2d6a4f] rounded-full animate-spin" />
          <p className="text-[var(--primary)] font-bold">Carregando Fazenda...</p>
        </div>
      </div>
    );
  }

  // Login Screen
  if (!user) {
    // O aceite marcado aqui é gravado pelo App assim que o login termina
    // (ver o efeito "aceite feito no login"), no registro da conta que
    // entrou, com data e versão.
    const handleGoogleLoginClick = async () => {
      if (!acceptedTerms) {
        setLoginError('Você deve aceitar os Termos e Condições de Uso para entrar com Google.');
        return;
      }
      if (isLoggingIn) return;
      setIsLoggingIn(true);
      setLoginError(null);
      marcarAceiteNoLogin(VERSAO_DOS_TERMOS);
      try {
        await loginWithGoogle();
      } catch (error: any) {
        limparAceiteDoLogin();
        console.error("Google login failed", error);
        setLoginError(error.message || 'Houve um erro no login pelo Google. Verifique sua rede ou tente novamente.');
      } finally {
        setIsLoggingIn(false);
      }
    };

    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-theme-card p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-theme-card p-8 rounded-3xl border border-theme shadow-xl max-w-md w-full my-8"
        >
          <div className="w-20 h-20 flex items-center justify-center mx-auto mb-6">
            <Logo size={80} />
          </div>
          
          <h1 className="font-serif italic font-bold text-3xl text-[var(--primary)] mb-2 text-center">
            {isRegistering ? 'Criar Nova Conta' : 'Agro Gestão'}
          </h1>
          <p className="text-theme-secondary mb-6 text-sm text-center">
            {isRegistering 
              ? 'Cadastre o seu e-mail para ter um espaço exclusivo de gestão inteligente de rebanhos e finanças.'
              : 'Gestão inteligente de rebanho e finanças para o produtor rural moderno.'}
          </p>

          {loginError && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl">
              <p className="font-bold mb-1">Aviso de Acesso:</p>
              <p>{loginError}</p>
            </div>
          )}

          <form 
            onSubmit={async (e) => {
              e.preventDefault();
              if (!acceptedTerms) {
                setLoginError('Você deve aceitar os Termos e Condições de Uso para prosseguir.');
                return;
              }
              if (isLoggingIn) return;
              setIsLoggingIn(true);
              setLoginError(null);
              marcarAceiteNoLogin(VERSAO_DOS_TERMOS);
              try {
                if (isRegistering) {
                  await registerWithEmail(email, password);
                } else {
                  await loginWithEmail(email, password);
                }
              } catch (error: any) {
                limparAceiteDoLogin();
                console.error("Auth action failed", error);
                setLoginError(error.message || 'Erro ao realizar a operação de acesso.');
              } finally {
                setIsLoggingIn(false);
              }
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-bold text-theme-secondary mb-1.5 uppercase tracking-wider">E-MAIL</label>
              <input
                type="email"
                required
                placeholder="seu-email@fazenda.com.br"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-4 py-3 rounded-xl border border-theme focus:outline-none focus:ring-2 focus:ring-[#2d6a4f] focus:border-transparent bg-theme-card text-theme-primary text-sm"
              />
            </div>
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="block text-xs font-bold text-theme-secondary uppercase tracking-wider">SENHA</label>
                {!isRegistering && (
                  <button
                    type="button"
                    onClick={() => {
                      setForgotSuccess(null);
                      setForgotError(null);
                      setForgotEmail(email);
                      setIsForgotPasswordOpen(true);
                    }}
                    className="text-xs text-[var(--primary)] hover:underline font-bold"
                  >
                    Esqueceu a senha?
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  type={isPasswordVisible ? "text" : "password"}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-theme focus:outline-none focus:ring-2 focus:ring-[#2d6a4f] focus:border-transparent bg-theme-card text-theme-primary text-sm pr-16"
                />
                <button
                  type="button"
                  onClick={() => setIsPasswordVisible(!isPasswordVisible)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--primary)] hover:text-[#1b4d3e]"
                >
                  {isPasswordVisible ? "Ocultar" : "Mostrar"}
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2.5 pt-1">
              <input
                id="terms-checkbox"
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-1 h-4 w-4 rounded border-theme text-[var(--primary)] focus:ring-[#2d6a4f] cursor-pointer"
              />
              <label htmlFor="terms-checkbox" className="text-xs text-theme-secondary leading-tight cursor-pointer select-none">
                Li e aceito expressamente os{' '}
                <button
                  type="button"
                  onClick={() => setIsTermsOpen(true)}
                  className="text-[var(--primary)] hover:underline font-bold"
                >
                  Termos e Condições de Uso
                </button>
                {' '}e declaro que li a{' '}
                <button
                  type="button"
                  onClick={() => setDocLegalLogin('privacidade')}
                  className="text-[var(--primary)] hover:underline font-bold"
                >
                  Política de Privacidade
                </button>
              </label>
            </div>

            <button 
              type="submit"
              disabled={isLoggingIn}
              className="w-full flex items-center justify-center gap-3 text-white py-3.5 px-6 mt-4 rounded-xl font-bold transition-all shadow-md active:scale-95 bg-[var(--primary)] hover:bg-[var(--primary-hover)] disabled:opacity-60"
            >
              {isLoggingIn ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  <span>Processando...</span>
                </>
              ) : (
                <>
                  <LogIn size={18} /> Entrar com E-mail
                </>
              )}
            </button>
          </form>

          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={() => {
                setIsRegistering(!isRegistering);
                setLoginError(null);
              }}
              className="text-xs text-[var(--primary)] hover:underline font-bold"
            >
              {isRegistering 
                ? 'Já possui uma conta? Toque para Entrar' 
                : 'Ainda não possui conta? Toque para Criar uma'}
            </button>
          </div>

          <p className="mt-4 text-center text-xs text-theme-secondary bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-xl px-3 py-2">
            🎁 <strong className="text-[var(--primary)]">{DIAS_GRATIS} dias grátis</strong> com acesso completo, sem cadastrar cartão. Veja os detalhes nos Termos e Condições de Uso.
          </p>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-theme"></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-theme-card px-2 text-theme-secondary font-semibold">Ou conecte por</span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleGoogleLoginClick}
              disabled={isLoggingIn}
              className="w-full flex items-center justify-center gap-3 bg-theme-card border border-theme hover:bg-theme-secondary text-theme-primary py-3.5 px-6 rounded-xl font-bold transition-all shadow-sm active:scale-95 text-sm"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4" />
                <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                <path d="M5.84 14.1c-.22-.66-.35-1.36-.35-2.1s.13-1.44.35-2.1V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22-.03-.62z" fill="#FBBC05" />
                <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" fill="#EA4335" />
              </svg>
              Entrar com Conta Google
            </button>

            <div className="relative py-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-dashed border-theme"></div>
              </div>
              <div className="relative flex justify-center text-[10px] uppercase">
                <span className="bg-theme-card px-2 text-theme-secondary font-semibold">Ainda não decidiu?</span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsPlansOpen(true)}
              className="w-full flex items-center justify-center gap-3 bg-[var(--primary)]/10 border border-dashed border-[#2d6a4f]/50 hover:bg-[var(--primary)]/20 text-[var(--primary)] py-3.5 px-6 rounded-xl font-bold transition-all shadow-sm active:scale-95 text-xs cursor-pointer"
            >
              Grátis por {DIAS_GRATIS} dias — Ver Planos e Assinar
            </button>
          </div>

          {/* Terms Modal */}
          <AnimatePresence>
            {isTermsOpen && (
              <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-theme-card rounded-3xl border border-theme shadow-2xl p-6 max-w-lg w-full max-h-[80vh] flex flex-col"
                >
                  <h2 className="font-serif italic font-bold text-2xl text-[var(--primary)] mb-4">Termos e Condições de Uso</h2>
                  <div className="overflow-y-auto pr-2 space-y-4 text-xs text-theme-secondary leading-relaxed flex-1">
                    <TextoDosTermos />
                  </div>
                  <div className="mt-6 flex gap-3 pt-3 border-t border-theme">
                    <button onClick={() => { setAcceptedTerms(true); setIsTermsOpen(false); }} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 px-4 rounded-xl font-bold transition-all text-xs">Aceitar Termos</button>
                    <button onClick={() => setIsTermsOpen(false)} className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2.5 px-4 rounded-xl font-semibold transition-all text-xs">Fechar</button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>

          {/* Sales Page (full-screen funnel) */}
          {isPlansOpen && (
            <Suspense fallback={null}>
              <SalesPage
                onClose={() => setIsPlansOpen(false)}
                onStartTrial={() => { setIsPlansOpen(false); setIsRegistering(true); }}
              />
            </Suspense>
          )}

          {/* Forgot Password Modal */}
          <AnimatePresence>
            {isForgotPasswordOpen && (
              <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-theme-card rounded-3xl border border-theme shadow-2xl p-6 max-w-sm w-full"
                >
                  <h2 className="font-serif italic font-bold text-xl text-[var(--primary)] mb-2">Recuperar Senha</h2>
                  <p className="text-theme-secondary text-xs mb-4">Escreva o seu endereço de e-mail cadastrado. Enviaremos as instruções de redefinição de senha para você.</p>
                  {forgotError && <div className="mb-4 p-3 bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl">{forgotError}</div>}
                  {forgotSuccess && <div className="mb-4 p-3 bg-green-50 border border-green-200 text-green-800 text-xs rounded-xl font-medium">{forgotSuccess}</div>}
                  <form onSubmit={async (e) => {
                    e.preventDefault();
                    if (isSendingReset) return;
                    setIsSendingReset(true);
                    setForgotError(null);
                    setForgotSuccess(null);
                    try {
                      await sendPasswordReset(forgotEmail);
                      setForgotSuccess('E-mail de recuperação enviado com sucesso! Verifique sua caixa de entrada.');
                    } catch (err: any) {
                      setForgotError(err.message || 'Houve um erro ao enviar o e-mail.');
                    } finally {
                      setIsSendingReset(false);
                    }
                  }} className="space-y-4">
                    <div>
                      <label className="block text-[10px] font-bold text-theme-secondary mb-1 uppercase tracking-wider">E-mail Cadastrado</label>
                      <input type="email" required placeholder="seu-email@fazenda.com.br" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-theme focus:outline-none focus:ring-2 focus:ring-[#2d6a4f] focus:border-transparent bg-theme-card text-theme-primary text-xs" />
                    </div>
                    <div className="flex gap-2 pt-2">
                      <button type="submit" disabled={isSendingReset} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2 px-4 rounded-xl font-bold transition-all text-xs disabled:opacity-50">{isSendingReset ? 'Enviando...' : 'Enviar Link'}</button>
                      <button type="button" onClick={() => { setIsForgotPasswordOpen(false); setForgotSuccess(null); setForgotError(null); }} className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2 px-4 rounded-xl font-semibold transition-all text-xs">Cancelar</button>
                    </div>
                  </form>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
          {docLegalLogin && <ModalDocumentoLegal doc={docLegalLogin} onFechar={() => setDocLegalLogin(null)} />}

          {/* Documentos e dados da empresa também antes do login: quem
              ainda está decidindo se cria a conta precisa vê-los. */}
          <nav aria-label="Documentos legais" className="mt-6 pt-4 border-t border-theme flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px]">
            <button type="button" onClick={() => setIsTermsOpen(true)} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Termos de Uso</button>
            <button type="button" onClick={() => setDocLegalLogin('privacidade')} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Política de Privacidade</button>
            <button type="button" onClick={() => setDocLegalLogin('cookies')} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Política de Cookies</button>
          </nav>
          <LinhaEmpresa className="mt-2 text-[10px] text-theme-secondary text-center" />
        </motion.div>
      </div>
    );
  }

  const todosNavItems = [
    { id: 'dashboard', label: 'Painel', icon: LayoutDashboard },
    { id: 'cotacoes', label: 'Cotações', icon: DollarSign },
    { id: 'clima', label: 'Clima Agora', icon: CloudSun },
    { id: 'properties', label: 'Propriedades', icon: Building2 },
    { id: 'pecuaria-pro', label: 'Pecuária Profissional', icon: Stethoscope },
    { id: 'agricultura', label: 'Agricultura', icon: Wheat },
    { id: 'financeiro-completo', label: 'Financeiro', icon: Wallet },
    { id: 'maquinas', label: 'Máquinas', icon: Tractor },
    { id: 'rh-rural', label: 'RH Rural', icon: UserCog },
    { id: 'documentos', label: 'Documentos', icon: FileText },
    { id: 'consultor-ia', label: 'Consultor Rural IA', icon: Sparkles },
    { id: 'payments', label: 'Funcionários', icon: Users },
    { id: 'expenses', label: 'Despesas', icon: Receipt },
    { id: 'inventory', label: 'Estoque Suprimentos', icon: Package },
    { id: 'animals', label: 'Animais', icon: Beef },
    { id: 'weighing', label: 'Planilha Pesagem', icon: Scale },
    { id: 'pastures', label: 'Pastos', icon: MapIcon },
    { id: 'map', label: 'Mapa', icon: MapPin },
    { id: 'tasks', label: 'Tarefas', icon: CalendarCheck },
    { id: 'reports', label: 'Relatórios', icon: BarChart3 },
    { id: 'nutrition', label: 'Cálculo Nutrição', icon: Leaf },
    { id: 'settings', label: 'Configurações', icon: Settings },
    { id: 'minha-assinatura', label: 'Minha Assinatura', icon: CreditCard },
  ];

  // Suspenso (reversível) continua vendo o item, para ler o aviso de suspensão.
  if (usuarioFonte && (usuarioFonte.ativo || (usuarioFonte.suspensoEm && !usuarioFonte.revogadoEm))) {
    todosNavItems.splice(2, 0, { id: 'fonte-cotacoes', label: 'Minhas cotações (fonte)', icon: BadgeCheck });
  }

  const isBootstrapAdmin = isAdminEmail(user?.email, user?.emailVerified);
  if (auditorFonte && !isBootstrapAdmin) {
    todosNavItems.push({ id: 'auditoria-fontes', label: 'Auditoria (fontes)', icon: ShieldAlert });
  }
  if (isBootstrapAdmin) {
    todosNavItems.push({ id: 'admin-panel', label: 'Painel Admin', icon: ShieldAlert });
  }

  // Assinatura vencida, cancelada, suspensa ou bloqueada NÃO tira mais o
  // app inteiro do ar: a conta passa a SOMENTE LEITURA. O produtor
  // continua vendo e exportando o que já cadastrou (perder o próprio
  // histórico por causa de uma mensalidade seria o pior resultado
  // possível), mas não cria nem altera nada, e as duas telas que
  // entregam conteúdo novo todo dia — Cotações e Consultor Rural IA —
  // ficam fechadas.
  //
  // Contas "Atrasada" seguem com acesso completo e só um aviso: cortar de
  // cara por uma falha pontual de pagamento seria punitivo demais.
  //
  // Assinatura CANCELADA pelo próprio usuário mantém o acesso completo
  // até o fim do período já pago; só depois passa a somente leitura
  // (shared/acessoAssinatura.ts, canceladaAindaComAcesso).
  //
  // O admin nunca entra em somente leitura — ele precisa poder corrigir
  // qualquer coisa.
  const modoAcesso: ModoDeAcesso = isBootstrapAdmin ? 'completo' : modoDeAcesso(mySubscription);
  const somenteLeitura = modoAcesso === 'somente_leitura';
  const motivoSomenteLeitura = somenteLeitura ? motivoDoBloqueio(mySubscription) : null;
  // Fonte de cotação ativa: painel e Cotações abrem sem assinatura.
  const ehFonteAtiva = usuarioFonte?.ativo === true;
  const faixasDeAssinatura = mostrarFaixasDeAssinatura(activeView, ehFonteAtiva);
  const navItems = todosNavItems.filter(item => telaLiberada(item.id, modoAcesso, ehFonteAtiva));

  // Rótulo do plano mostrado no cabeçalho, ao lado do e-mail. Diz o
  // ESTADO da conta, não só o nome do plano contratado: "Teste" e
  // "Somente leitura" são o que a pessoa precisa saber na hora.
  const rotuloDoPlano = (() => {
    if (isBootstrapAdmin) return 'Admin';
    if (somenteLeitura) return 'Somente leitura';
    if (!mySubscription) return 'Sem assinatura';
    if (mySubscription.status === SubscriptionStatus.TRIAL) return 'Teste';
    if (mySubscription.status === SubscriptionStatus.ATRASADA) return 'Atrasada';
    return mySubscription.plan || 'Ativa';
  })();

  const corDoPlano = isBootstrapAdmin
    ? 'bg-[var(--primary)] text-white'
    : somenteLeitura
      ? 'bg-amber-100 text-amber-800'
      : mySubscription?.status === SubscriptionStatus.ATRASADA
        ? 'bg-red-100 text-red-700'
        : 'bg-theme-card text-theme-secondary';

  const renderView = () => {
    // A tela pode ter ficado aberta quando a assinatura venceu, ou o
    // usuário pode chegar nela por um atalho antigo — sem esta guarda o
    // filtro do menu sozinho não impediria nada.
    if (!telaLiberada(activeView, modoAcesso, ehFonteAtiva)) {
      return (
        <div className="max-w-sm mx-auto text-center space-y-4 py-10">
          <CreditCard size={44} className="text-[var(--primary)] mx-auto" />
          <h1 className="text-lg font-bold text-theme-primary">Disponível para assinantes</h1>
          <p className="text-sm text-theme-secondary">
            {motivoSomenteLeitura} Seus dados continuam aqui e você pode consultá-los à vontade — Cotações e
            Consultor Rural IA voltam assim que a assinatura estiver em dia.
          </p>
          <button
            onClick={() => setActiveView('minha-assinatura')}
            className="bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-5 py-2.5 rounded-xl font-bold text-sm"
          >
            Ver minha assinatura
          </button>
        </div>
      );
    }
    switch (activeView) {
      case 'cotacoes':
        return <AvisoLegalCotacoes><Cotacoes defaultRegion={settings.city} /></AvisoLegalCotacoes>;
      case 'clima':
        return (
          <iframe
            title="Clima Agora"
            src="https://climaagorav2.pages.dev"
            // h-full, sem minHeight: a altura agora vem da coluna flex
            // que envolve a tela (veja o comentário no contêiner). Com o
            // minHeight fixo, o iframe sozinho já ocupava toda a área
            // visível e o rodapé caía para fora dela.
            className="w-full h-full border-0"
            // allow: geolocalização precisa exigir isso explicitamente dentro
            // de um iframe, senão o navegador bloqueia o pedido de
            // localização do ClimaAgora mesmo que o usuário autorize.
            allow="geolocation"
          />
        );
      case 'admin-panel':
        if (!isBootstrapAdmin) return <div className="p-6 text-sm text-theme-secondary">Acesso restrito.</div>;
        return <AdminPanel adminEmail={user?.email || ''} />;
      case 'minha-assinatura':
        return <MinhaAssinatura uid={user?.uid || ''} />;
      case 'auditoria-fontes':
        if (!auditorFonte && !isBootstrapAdmin) return <div className="p-6 text-sm text-theme-secondary">Acesso só para auditores habilitados pelo administrador.</div>;
        return <div className="max-w-5xl mx-auto"><AdminFontesVerificadas modo="auditor" /></div>;
      case 'fonte-cotacoes':
        // undefined = vínculo ainda carregando (não dizer "não está ativo" antes da hora).
        if (usuarioFonte === undefined) return <div className="p-6 text-sm text-theme-secondary">Carregando...</div>;
        if (usuarioFonte && !usuarioFonte.ativo && usuarioFonte.suspensoEm && !usuarioFonte.revogadoEm) {
          return <div className="p-6 text-sm text-amber-800 dark:text-amber-300">Seu acesso de fonte de cotação está suspenso pelo administrador do Agro Gestão. Enquanto isso, você não publica nem altera cotações. Fale com o administrador.</div>;
        }
        if (!usuarioFonte || !usuarioFonte.ativo) return <div className="p-6 text-sm text-theme-secondary">Seu acesso de fonte de cotação não está ativo.</div>;
        return <PainelFonteCotacao uid={user?.uid || ''} usuario={usuarioFonte} />;
      case 'dashboard': 
        return (
          <Dashboard 
            payments={payments} 
            expenses={expenses} 
            animals={animals} 
            tasks={tasks} 
            settings={settings} 
            weighingSheets={weighingSheets}
            inventory={inventory}
            accountsPayable={accountsPayable}
            accountsReceivable={accountsReceivable}
            talhoes={talhoes}
            individualAnimals={individualAnimals}
            machines={machines}
            documents={documents}
            activeProperty={activeProperty}
            uid={user?.uid}
            onSaveSettings={updateSettings}
            onNavigate={(view) => {
              if (view === 'animals-scan') {
                setScanMode(true);
                setActiveView('animals');
              } else {
                setScanMode(false);
                setActiveView(view);
               }
            }} 
            activeAlerts={activeAlerts}
            onOpenObligations={() => setIsObligationsOpen(true)}
            onToggleTaskCompletion={async (task) => {
              if (somenteLeitura) { alert('Conta em somente leitura: não é possível alterar tarefas.'); return; }
              try {
                await saveTask({ ...task, completed: !task.completed });
              } catch (err) {
                alert(mensagemDeErro(err, 'Não foi possível salvar a tarefa. Verifique a internet e tente de novo.'));
              }
            }}
          />
        );
      case 'payments': return <EmployeePayments payments={payments} onAdd={savePayment} onDelete={deletePayment} />;
      case 'expenses': return <Expenses expenses={expenses} onAdd={saveExpense} onDelete={deleteExpense} />;
      case 'inventory': return <Inventory inventory={inventory} onAdd={saveInventory} onDelete={deleteInventory} />;
      case 'animals': return <Animals animals={animals} onAdd={saveAnimal} onDelete={deleteAnimal} pastures={pastures} transactions={transactions} onAddTransaction={saveTransaction} scanMode={scanMode} />;
      case 'weighing': return <WeighingWorksheet />;
      case 'pastures': return <Pastures pastures={pastures} onAdd={savePasture} onDelete={deletePasture} animals={animals} settings={settings} />;
      case 'map': return <FarmMap pastures={pastures} animals={animals} onUpdatePasture={savePasture} farmSettings={settings} onUpdateSettings={updateSettings} activeProperty={activeProperty} onSaveProperty={saveProperty} usarMapaAntigo={!!activeProperty && [...properties].sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || ''))[0]?.id === activeProperty.id} />;
      case 'tasks': return <Tasks tasks={tasks} onSave={saveTask} onDelete={deleteTask} />;
      case 'reports': return <Reports payments={payments} expenses={expenses} animals={animals} transactions={transactions} pastures={pastures} />;
      case 'nutrition': return <NutritionCalculator animals={animals} inventory={inventory} />;
      case 'settings': return <FarmSettingsComp settings={settings} setSettings={updateSettings} uid={user?.uid} />;
      case 'properties': return <Properties properties={properties} activePropertyId={activePropertyId} onSetActive={setActivePropertyId} onSave={saveProperty} onDelete={deleteProperty} contarRegistros={contarRegistrosDaPropriedade} />;
      case 'pecuaria-pro': return <PecuariaProfissional individualAnimals={individualAnimals} saveIndividualAnimal={saveIndividualAnimal} deleteIndividualAnimal={deleteIndividualAnimal} reproductionEvents={reproductionEvents} saveReproductionEvent={saveReproductionEvent} deleteReproductionEvent={deleteReproductionEvent} healthEvents={healthEvents} saveHealthEvent={saveHealthEvent} deleteHealthEvent={deleteHealthEvent} milkRecords={milkRecords} saveMilkRecord={saveMilkRecord} deleteMilkRecord={deleteMilkRecord} breedingSeasons={breedingSeasons} saveBreedingSeason={saveBreedingSeason} deleteBreedingSeason={deleteBreedingSeason} animals={animals} saveAnimal={saveAnimal} deleteAnimal={deleteAnimal} pastures={pastures} transactions={transactions} saveTransaction={saveTransaction} />;
      case 'agricultura': return <Agricultura talhoes={talhoes} saveTalhao={saveTalhao} deleteTalhao={deleteTalhao} cropPlans={cropPlans} saveCropPlan={saveCropPlan} deleteCropPlan={deleteCropPlan} fieldLogEntries={fieldLogEntries} saveFieldLogEntry={saveFieldLogEntry} deleteFieldLogEntry={deleteFieldLogEntry} pestRecords={pestRecords} savePestRecord={savePestRecord} deletePestRecord={deletePestRecord} irrigationRecords={irrigationRecords} saveIrrigationRecord={saveIrrigationRecord} deleteIrrigationRecord={deleteIrrigationRecord} scheduledSprays={scheduledSprays} saveScheduledSpray={saveScheduledSpray} deleteScheduledSpray={deleteScheduledSpray} activeProperty={activeProperty} />;
      case 'financeiro-completo': return <Financeiro accountsPayable={accountsPayable} saveAccountPayable={saveAccountPayable} deleteAccountPayable={deleteAccountPayable} accountsReceivable={accountsReceivable} saveAccountReceivable={saveAccountReceivable} deleteAccountReceivable={deleteAccountReceivable} costCenters={costCenters} saveCostCenter={saveCostCenter} deleteCostCenter={deleteCostCenter} expenses={expenses} payments={payments} animals={animals} />;
      case 'maquinas': return <Maquinas machines={machines} saveMachine={saveMachine} deleteMachine={deleteMachine} maintenanceRecords={maintenanceRecords} saveMaintenanceRecord={saveMaintenanceRecord} deleteMaintenanceRecord={deleteMaintenanceRecord} />;
      case 'rh-rural': return <RHRural teams={teams} saveTeam={saveTeam} deleteTeam={deleteTeam} workSchedules={workSchedules} saveWorkSchedule={saveWorkSchedule} deleteWorkSchedule={deleteWorkSchedule} trainings={trainings} saveTraining={saveTraining} deleteTraining={deleteTraining} ppeItems={ppeItems} savePPEItem={savePPEItem} deletePPEItem={deletePPEItem} certifications={certifications} saveCertification={saveCertification} deleteCertification={deleteCertification} />;
      case 'documentos': return <Documentos documents={documents} saveDocument={saveDocument} deleteDocument={deleteDocument} />;
      case 'consultor-ia': return <ConsultorRuralIA activeProperty={activeProperty} accountsPayable={accountsPayable} accountsReceivable={accountsReceivable} talhoes={talhoes} individualAnimals={individualAnimals} reproductionEvents={reproductionEvents} healthEvents={healthEvents} milkRecords={milkRecords} documents={documents} machines={machines} maintenanceRecords={maintenanceRecords} inventory={inventory} />;
      default: 
        return (
          <Dashboard 
            payments={payments} 
            expenses={expenses} 
            animals={animals} 
            tasks={tasks} 
            settings={settings} 
            weighingSheets={weighingSheets}
            inventory={inventory}
            accountsPayable={accountsPayable}
            accountsReceivable={accountsReceivable}
            talhoes={talhoes}
            individualAnimals={individualAnimals}
            machines={machines}
            documents={documents}
            activeProperty={activeProperty}
            uid={user?.uid}
            onSaveSettings={updateSettings}
            onNavigate={(view) => {
              if (view === 'animals-scan') {
                setScanMode(true);
                setActiveView('animals');
              } else {
                setScanMode(false);
                setActiveView(view);
              }
            }} 
            activeAlerts={activeAlerts}
            onOpenObligations={() => setIsObligationsOpen(true)}
            onToggleTaskCompletion={async (task) => {
              if (somenteLeitura) { alert('Conta em somente leitura: não é possível alterar tarefas.'); return; }
              try {
                await saveTask({ ...task, completed: !task.completed });
              } catch (err) {
                alert(mensagemDeErro(err, 'Não foi possível salvar a tarefa. Verifique a internet e tente de novo.'));
              }
            }}
          />
        );
    }
  };

  // Fluxo de teste: DIAS_GRATIS (7) dias grátis sem cartão, depois um
  // convite pra cadastrar pagamento e testar por mais 7 dias (DIAS_DE_TESTE
  // = 14 no total). Pagamento confirmado muda o status para "Ativa"; enquanto
  // estiver em "Teste", o prazo de 14 dias vale — mesmo com um checkout
  // aberto no gateway (ver testeVencido em shared/acessoAssinatura.ts).
  const trialDaysUsed = mySubscription?.status === SubscriptionStatus.TRIAL
    ? Math.floor((Date.now() - dataLocal(mySubscription.createdAt).getTime()) / (1000 * 60 * 60 * 24))
    : 0;
  // Em teste, só pagamento CONFIRMADO conta — e ele muda o status para
  // Ativa. Um id de checkout aberto e abandonado (Mercado Pago "pending")
  // não é forma de pagamento; antes ele escondia o aviso de fim do teste.
  const hasPaymentMethodOnFile = false;

  // Pedido de novo aceite dos Termos (ver versaoTermosAceita acima).
  const precisaReaceitarTermos =
    versaoTermosAceita !== undefined
    && versaoTermosAceita !== 'erro'
    && versaoTermosAceita !== VERSAO_DOS_TERMOS
    && !aceiteDoLoginPendente(VERSAO_DOS_TERMOS)
    && !(user && aceitouNestaSessao(user.uid, VERSAO_DOS_TERMOS));
  if (user && precisaReaceitarTermos) {
    return (
      <ReaceiteDosTermos
        semRegistroAnterior={versaoTermosAceita === null}
        onSair={handleLogout}
        onAceitar={async () => {
          // Se a gravação for recusada, a falha sobe para a tela e o app
          // continua bloqueado — sem registro não há prova do aceite.
          // (Sem internet, o Firestore aplica a gravação localmente e a
          // tela libera; ela volta se o servidor recusar depois.)
          await setDoc(doc(db, 'userDirectory', user.uid), {
            termosAceitos: true,
            termosAceitosEm: new Date().toISOString(),
            termosVersao: VERSAO_DOS_TERMOS,
            termosAceitosNo: 'pedido_de_novo_aceite',
          }, { merge: true });
          marcarAceiteNestaSessao(user.uid, VERSAO_DOS_TERMOS);
          // O onSnapshot devolve a versão nova e tira esta tela.
          setVersaoTermosAceita(VERSAO_DOS_TERMOS);
        }}
      />
    );
  }
  const inExtendedTrialWindow = trialDaysUsed >= DIAS_GRATIS && trialDaysUsed < DIAS_DE_TESTE && !hasPaymentMethodOnFile;

  return (
    <div
      className="flex h-screen bg-theme-card overflow-hidden"
      // 100dvh sobrepõe o 100vh do h-screen onde o navegador entende:
      // no Safari do celular 100vh é a viewport GRANDE (sem a barra de
      // endereço), e o fim da tela — onde fica o rodapé — ficava
      // escondido. Navegador antigo descarta o valor e fica com o h-screen.
      style={{ height: '100dvh' }}
    >
      {/* Sidebar Overlay */}
      <AnimatePresence>
        {isMobile && isSidebarOpen && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <motion.aside 
        initial={false}
        animate={{ 
          width: isSidebarOpen ? (isMobile ? 280 : 260) : (isMobile ? 0 : 80),
          x: isMobile && !isSidebarOpen ? -280 : 0
        }}
        className={`bg-theme-card border-r border-theme flex flex-col z-40 shadow-theme ${
          isMobile ? 'fixed inset-y-0 left-0' : 'relative'
        }`}
      >
        <div className="p-5 flex items-center justify-between border-b border-theme" style={{ paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))' }}>
          {(isSidebarOpen || !isMobile) && (
            <motion.div
              initial={false}
              animate={{ opacity: isSidebarOpen ? 1 : 0 }}
              className="flex items-center gap-2 whitespace-nowrap overflow-hidden"
            >
              <Logo size={28} />
              {/* O rótulo da versão fica COLADO na marca, no mesmo bloco:
                  quem abre o app precisa saber que está num teste antes
                  de confiar num número pra fechar negócio. */}
              <div className="leading-none">
                <h1 className="font-serif italic font-bold text-xl" style={{ color: 'var(--primary)' }}>
                  Agro Gestão
                </h1>
                {EM_BETA && (
                  <p className="text-[10px] font-bold uppercase tracking-wider text-theme-secondary mt-0.5">
                    Versão {APP_VERSAO}
                  </p>
                )}
              </div>
            </motion.div>
          )}
          {!isMobile && (
            <button 
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="p-1.5 bg-theme-secondary rounded-lg transition-colors text-theme-secondary"
            >
              {isSidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          )}
          {isMobile && isSidebarOpen && (
            <button 
              onClick={() => setIsSidebarOpen(false)}
              className="p-1.5 bg-theme-secondary rounded-lg transition-colors text-theme-secondary"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              onClick={() => handleViewChange(item.id as View)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all ${
                activeView === item.id 
                  ? 'text-white shadow-md' 
                  : 'text-theme-secondary bg-theme-card hover:bg-theme-secondary'
              }`}
              style={activeView === item.id ? { background: 'var(--primary)', color: 'var(--text-on-primary)' } : undefined}
            >
              {/* O selo fica sobre o ícone, e não ao lado do texto,
                  porque no computador, com a barra recolhida, o texto
                  some e só o ícone continua na tela. (No celular o menu
                  inteiro fica escondido — por isso o mesmo selo também
                  aparece no botão que abre o menu, no cabeçalho.) */}
              <span className="relative shrink-0">
                <item.icon size={19} className={activeView === item.id ? 'text-white' : 'text-theme-secondary'} />
                {item.id === 'admin-panel' && seloAvisos()}
              </span>
              {(isSidebarOpen || isMobile) && (
                <span className={`font-medium text-sm ${activeView === item.id ? 'text-white' : 'text-theme-secondary'}`}>
                  {item.label}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-theme">
          <button 
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-theme-secondary hover:bg-red-950/30 hover:text-red-400 transition-colors"
          >
            <LogOut size={19} />
            {(isSidebarOpen || isMobile) && <span className="font-medium text-sm">Sair</span>}
          </button>
        </div>
      </motion.aside>

      {/* Main Content */}
      {/* flex-col: a tela de Clima precisa ocupar exatamente a altura que
          sobra abaixo do cabeçalho (e das faixas de aviso, quando
          aparecem). Como coluna flex, quem calcula isso é o navegador —
          não um número escrito no código. Um valor fixo erra: o
          cabeçalho tem env(safe-area-inset-top) somado à altura no
          iPhone com entalhe e no app instalado, e 100vh no Safari do
          celular é a viewport GRANDE, ignorando a barra de endereço. */}
      <main className="flex-1 flex flex-col overflow-y-auto overflow-x-hidden relative" style={{ background: 'var(--bg-primary)' }}>
        {/* Header */}
        <header
          className="sticky top-0 z-10 shrink-0 bg-theme-card border-b border-theme shadow-theme"
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
        >
          <div className="px-4 md:px-6 py-2 flex items-center justify-between gap-2">
            {/* min-w-0 + flex-1: no celular este grupo encolhe (título e
                seletor cortam com "...") em vez de empurrar os botões da
                direita para fora da tela. */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              {isMobile && (
                <button 
                  onClick={() => setIsSidebarOpen(true)}
                  className="relative p-1.5 -ml-2 bg-theme-secondary rounded-lg transition-colors text-theme-secondary"
                  // O selo dentro do botão não entra no nome acessível
                  // (o aria-label o substitui), então a contagem vai no
                  // próprio rótulo.
                  aria-label={
                    avisosPendentes > 0
                      ? `Abrir menu — ${avisosPendentes} aviso(s) de erro pendente(s)`
                      : avisosPendentes < 0
                        ? 'Abrir menu — não foi possível verificar os avisos de erro'
                        : 'Abrir menu'
                  }
                >
                  <Menu size={18} />
                  {seloAvisos()}
                </button>
              )}
              
              {activeView !== 'dashboard' && (
                <button 
                  onClick={() => setActiveView('dashboard')}
                  className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-all group"
                  style={{ background: 'var(--primary-soft)', color: 'var(--primary)' }}
                >
                  <ArrowLeft size={12} className="group-hover:-translate-x-0.5 transition-transform" />
                  <span className="text-[11px] font-bold">Voltar</span>
                </button>
              )}

              <h2 className={`text-sm md:text-base font-bold text-theme-primary capitalize truncate min-w-0 max-w-[120px] sm:max-w-none ${properties.length > 1 && !isDemoMode ? 'hidden min-[420px]:block' : ''}`}>
                {/* todosNavItems, não navItems: em somente leitura a lista
                    filtrada não tem Cotações nem Consultor IA, e o título do
                    cabeçalho ficava em branco por cima da tela de aviso. */}
                {todosNavItems.find(n => n.id === activeView)?.label}
              </h2>

              {/* No modo demonstração os dados não são separados por
                  propriedade: o seletor não mudaria nada. */}
              {properties.length > 0 && !isDemoMode && (
                properties.length === 1 ? (
                  <span className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 bg-theme-secondary text-theme-secondary rounded-full text-[11px] font-semibold">
                    <Building2 size={11} /> {properties[0].name}
                  </span>
                ) : (
                  <select
                    value={activePropertyId ?? ''}
                    onChange={(e) => setActivePropertyId(e.target.value)}
                    // Visível também no celular: com duas ou mais propriedades,
                    // é o único lugar para trocar a propriedade ativa.
                    className="block min-w-0 max-w-[140px] sm:max-w-none truncate bg-theme-secondary text-theme-secondary text-[11px] font-semibold rounded-full px-2.5 py-1 border-0"
                    title="Propriedade ativa"
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                )
              )}
            </div>
            
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {/* Conta logada. Substituiu o dia da semana, que não dizia
                  nada útil — com mais de uma conta (a do dono e a de
                  teste, por exemplo) era impossível saber de qual se
                  estava olhando os dados. O e-mail e o plano respondem
                  as duas perguntas que importam. */}
              <div
                className="hidden lg:flex items-center gap-2 bg-theme-secondary px-2.5 py-1 rounded-full max-w-[280px]"
                title={`${user?.email || 'sem e-mail'} — ${rotuloDoPlano}`}
              >
                <span className="text-[11px] text-theme-secondary font-medium truncate">
                  {user?.email || 'conta sem e-mail'}
                </span>
                <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded-full shrink-0 ${corDoPlano}`}>
                  {rotuloDoPlano}
                </span>
              </div>
              
              {/* Obligations Bell */}
              <button 
                onClick={() => setIsObligationsOpen(true)}
                className="relative p-1.5 rounded-full bg-theme-secondary transition-colors text-theme-secondary"
                title="Central de Obrigações"
              >
                <Bell size={18} />
                {activeAlertsCount > 0 && (
                  <span className={`absolute -top-1 -right-1 w-5 h-5 rounded-full ${hasOverdue ? 'bg-red-500 animate-pulse' : 'bg-amber-500'} text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white`}>
                    {activeAlertsCount > 9 ? '9+' : activeAlertsCount}
                  </span>
                )}
              </button>

              {/* Help Button */}
              <button
                onClick={() => setIsHelpOpen(true)}
                className="p-1.5 rounded-full bg-theme-secondary text-theme-secondary transition-colors"
                title="Ajuda — como usar o aplicativo"
              >
                <HelpCircle size={18} />
              </button>

              {/* Theme Toggle */}
              <ThemeToggle />
              
              {/* Settings Button */}
              <button 
                onClick={() => setActiveView('settings')}
                className={`p-1.5 rounded-full transition-colors bg-theme-secondary ${activeView === 'settings' ? '' : 'text-theme-secondary'}`}
                style={activeView === 'settings' ? { background: 'var(--primary-soft)', color: 'var(--primary)' } : undefined}
                title="Configurações"
              >
                <Settings size={18} />
              </button>
            </div>
          </div>
        </header>

        {isHelpOpen && <Suspense fallback={null}><HelpScreen onClose={() => setIsHelpOpen(false)} /></Suspense>}

        {/* Faixa de perfil de visualização.
            NÃO aparece para administrador do sistema: o cabeçalho dizia
            ADMIN e esta faixa dizia "somente leitura" ao mesmo tempo, o
            que é contraditório — administrador tem acesso a tudo.
            Também não aparece junto da faixa de assinatura vencida: são
            dois motivos diferentes, e empilhar as duas só confunde sobre
            qual deles está valendo. */}
        {mostrarFaixaDePerfilLimitado(userRole, isBootstrapAdmin, somenteLeitura) && (
          <div className="mx-4 md:mx-6 mt-3 mb-2">
            <div className="relative overflow-hidden rounded-xl bg-theme-card border border-amber-200 shadow-sm">
              <div className="absolute top-0 left-0 w-1 h-full bg-gradient-to-b from-amber-400 to-amber-500"></div>
              
              <div className="pl-4 pr-4 py-3 md:py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex-shrink-0">
                    <div className="w-8 h-8 rounded-lg bg-amber-100 flex items-center justify-center">
                      <svg className="w-4 h-4 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                      </svg>
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-amber-700">Acesso Limitado</span>
                      <span className="hidden sm:inline text-theme-secondary text-xs">•</span>
                      <span className="text-[11px] text-theme-secondary">Modo de visualização ativo</span>
                    </div>
                    <p className="text-xs text-theme-secondary mt-0.5 leading-relaxed">
                      Edições, adições e exclusões de registros estão desativadas neste perfil.
                    </p>
                  </div>
                </div>
                
                <div className="flex-shrink-0">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-theme-secondary rounded-full">
                    <div className="w-1.5 h-1.5 rounded-full bg-[var(--primary)]"></div>
                    <span className="text-[9px] font-semibold text-theme-secondary uppercase tracking-wider">
                      Somente Leitura
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Dynamic Warning Alert Bar */}
        {activeAlertsCount > 0 && (
          <AnimatePresence>
            {hasOverdue ? (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="bg-red-600 text-white text-xs py-2.5 px-4 md:px-6 flex items-center justify-between shadow-sm cursor-pointer hover:bg-red-700 transition-colors gap-2"
                onClick={() => setIsObligationsOpen(true)}
              >
                <div className="flex items-center gap-2">
                  <div className="p-0.5 bg-theme-card/20 rounded-lg animate-pulse">
                    <Bell size={12} className="text-white" />
                  </div>
                  <span className="text-[11px] sm:text-xs">
                    Atenção: Você tem <strong>{overdueCount} {overdueCount === 1 ? 'obrigação' : 'obrigações'}</strong> com o prazo ultrapassado!
                  </span>
                </div>
                <span className="underline uppercase tracking-wider text-[9px] sm:text-[10px] font-bold hover:opacity-80 whitespace-nowrap">Ver e Regularizar</span>
              </motion.div>
            ) : (activeAlerts.some(a => a.daysRemaining === 0)) ? (
              <motion.div 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="bg-amber-500 text-amber-950 text-xs py-2.5 px-4 md:px-6 flex items-center justify-between shadow-sm cursor-pointer hover:bg-amber-600 transition-colors gap-2"
                onClick={() => setIsObligationsOpen(true)}
              >
                <div className="flex items-center gap-2">
                  <div className="p-0.5 bg-theme-card/30 rounded-lg">
                    <Bell size={12} className="text-amber-950" />
                  </div>
                  <span className="text-[11px] sm:text-xs">
                    Aviso: Você tem <strong>{dueTodayCount} {dueTodayCount === 1 ? 'obrigação que vence' : 'obrigações que vencem'}</strong> hoje!
                  </span>
                </div>
                <span className="underline uppercase tracking-wider text-[9px] sm:text-[10px] font-bold hover:opacity-80 whitespace-nowrap">Ver obrigações</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        )}

        {/* Clima é a única tela sem padding: ela é um iframe de borda a
            borda. Com o rodapé embaixo, o iframe de altura fixa
            empurrava a página inteira para além da tela — o rodapé
            ficava abaixo da dobra, colado nas bordas, e a tela ganhava
            uma barra de rolagem que não existia antes. Como item flex
            que cresce (flex-1), ele recebe o que sobrou de verdade e o
            rodapé aparece no fim sem rolagem nenhuma.
            min-h-0 é obrigatório: sem ele o mínimo automático do item
            flex é o conteúdo, e o iframe voltaria a empurrar.
            shrink-0 nas demais telas: elas mantêm a altura natural e
            quem rola é o <main>, como sempre foi. */}
        <div className={activeView === 'clima' ? 'flex flex-col flex-1 min-h-0' : 'shrink-0 p-4 md:p-6 max-w-[1600px] mx-auto w-full'}>
          {mySubscription?.status === SubscriptionStatus.ATRASADA && faixasDeAssinatura && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-3 mb-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-red-700 font-semibold">⚠️ Seu pagamento está atrasado — regularize para evitar a suspensão do acesso.</p>
              <button onClick={() => setActiveView('minha-assinatura')} className="text-xs font-bold text-red-700 underline shrink-0">
                Ver assinatura
              </button>
            </div>
          )}
          {somenteLeitura && faixasDeAssinatura && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-amber-800 font-semibold">
                🔒 {motivoSomenteLeitura} Sua conta está em <strong>somente leitura</strong>: os dados continuam aqui para
                consulta, mas não é possível cadastrar nem alterar nada até a assinatura ficar em dia.
              </p>
              <button onClick={() => setActiveView('minha-assinatura')} className="text-xs font-bold text-amber-800 underline shrink-0">
                Assinar agora
              </button>
            </div>
          )}
          {!isBootstrapAdmin && !somenteLeitura && inExtendedTrialWindow && faixasDeAssinatura && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-4 flex items-center justify-between gap-3 flex-wrap">
              <p className="text-xs text-amber-800 font-semibold">
                🎁 Seus {DIAS_GRATIS} dias grátis acabaram. O acesso completo continua até o {DIAS_DE_TESTE}º dia do teste — faltam {DIAS_DE_TESTE - trialDaysUsed} dia(s). Para a conta não passar a somente leitura depois disso, assine um plano: a primeira mensalidade só é cobrada no fim do teste e dá para cancelar antes sem pagar nada (seus dados continuam disponíveis para consulta de qualquer forma).
              </p>
              <button onClick={() => setActiveView('minha-assinatura')} className="text-xs font-bold text-amber-800 underline shrink-0">
                Assinar plano
              </button>
            </div>
          )}
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.2 }}
              className={activeView === 'clima' ? 'flex-1 min-h-0' : ''}
            >
              {/* Telas carregadas sob demanda: o app abre mais rápido no celular. */}
              <Suspense fallback={<div className="p-6 text-sm text-theme-secondary">Carregando...</div>}>
                {renderView()}
              </Suspense>
            </motion.div>
          </AnimatePresence>

          {/* Rodapé em TODAS as telas. Fica fora do AnimatePresence de
              propósito: ele não deve entrar e sair com a animação de
              troca de tela, senão pisca a cada navegação. A tela atual
              vai junto no aviso — "não funciona" sem dizer onde é o tipo
              de relato que não dá pra investigar. */}
          <RodapeAviso
            tela={todosNavItems.find(n => n.id === activeView)?.label || activeView}
            // Na tela de Clima o contêiner não tem padding (o iframe vai
            // de borda a borda), então o rodapé pede o seu.
            className={activeView === 'clima' ? 'px-4 md:px-6' : ''}
          />
        </div>
      </main>

      <ObligationsDrawer 
        isOpen={isObligationsOpen}
        onClose={() => setIsObligationsOpen(false)}
        alerts={activeAlerts}
        onMarkConcluded={async (a) => {
          // Em somente leitura a gravação é recusada: avisa em vez de
          // parecer que o botão não funciona.
          if (somenteLeitura) { alert('Conta em somente leitura: não é possível concluir obrigações.'); return; }
          try {
            await handleMarkObligationConcluded(a);
          } catch (err) {
            alert(mensagemDeErro(err, 'Não foi possível concluir. Verifique a internet e tente de novo.'));
          }
        }}
      />
    </div>
  );
}