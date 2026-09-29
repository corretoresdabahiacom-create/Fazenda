/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal, hojeISO } from '../lib/datas';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection, onSnapshot, doc, setDoc, deleteDoc, query as fsQuery,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  Users, DollarSign, TrendingDown, Bell, Image as ImageIcon, Receipt,
  Trash2, Plus, X, ShieldOff, ShieldAlert, Ban, CheckCircle2, Search, Database, Edit3, AlertCircle, BadgeCheck,
} from 'lucide-react';
import {
  UserDirectoryEntry, Subscription, SubscriptionStatus, PlanTier, PLAN_PRICES,
  AdminNotification, Advertisement, AdContentType, AdSlot, AppExpense, ErrorReport,
} from '../types';
import {
  AD_SLOTS, AD_SLOT_IDS, rotuloDoSlot, compararOrdem, dentroDaJanela, hojeBR, proximaOrdem,
  urlDeImagemSegura, urlDeVideoSegura,
} from '../lib/anuncios';
import { format } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { compressImageIfNeeded, fileToDataUrl } from '../lib/imageCompression';
import CotacoesManuais from './CotacoesManuais';
import AdminFontesVerificadas from './AdminFontesVerificadas';
import AdminBackup from './AdminBackup';
import { authFetch } from '../lib/authFetch';
import { testeVencido, DIAS_GRATIS, DIAS_DE_TESTE } from '../../shared/acessoAssinatura';
import { correspondeAoFiltro, ufDeTexto } from './AdminNotificationsBanner';

// Assinatura com o id do DOCUMENTO (subscriptions/{uid}). O webhook pode
// criar o documento sem o campo userId — casar só por userId deixava a
// conta com "—" na lista.
type AssinaturaComId = Subscription & { docId: string };

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// "Teste" é o valor do enum; "Trial" também conta como teste nas regras
// de acesso (shared/acessoAssinatura.ts).
const emTeste = (s?: Subscription) => !!s && (s.status === SubscriptionStatus.TRIAL || (s.status as string) === 'Trial');

function nomeDoMes(m: number) {
  const nome = format(new Date(2000, m - 1, 1), 'MMMM', { locale: ptBR });
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

type Tab = 'visao_geral' | 'usuarios' | 'notificacoes' | 'anuncios' | 'avisos_erro' | 'despesas' | 'fontes_cotacoes' | 'cotacoes_manuais' | 'fontes_verificadas' | 'backup';

// Remove campos com valor undefined antes de gravar no Firestore — ele
// recusa a gravação inteira se qualquer campo vier como undefined.
function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const clean: any = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    clean[k] = v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
      ? stripUndefined(v)
      : v;
  }
  return clean;
}

const TABS: { id: Tab; label: string; icon: typeof Users }[] = [
  { id: 'visao_geral', label: 'Visão Geral', icon: TrendingDown },
  { id: 'usuarios', label: 'Usuários', icon: Users },
  { id: 'notificacoes', label: 'Notificações', icon: Bell },
  { id: 'anuncios', label: 'Publicidade', icon: ImageIcon },
  { id: 'avisos_erro', label: 'Avisos de Erro', icon: AlertCircle },
  { id: 'despesas', label: 'Despesas do App', icon: Receipt },
  { id: 'fontes_cotacoes', label: 'Fontes de Cotações', icon: Database },
  { id: 'cotacoes_manuais', label: 'Cotações Manuais', icon: Edit3 },
  { id: 'fontes_verificadas', label: 'Fontes Verificadas', icon: BadgeCheck },
  { id: 'backup', label: 'Backup', icon: Database },
];

export default function AdminPanel({ adminEmail }: { adminEmail: string }) {
  const [tab, setTab] = useState<Tab>('visao_geral');
  const [users, setUsers] = useState<UserDirectoryEntry[]>([]);
  const [subscriptions, setSubscriptions] = useState<AssinaturaComId[]>([]);
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [ads, setAds] = useState<Advertisement[]>([]);
  const [avisos, setAvisos] = useState<ErrorReport[]>([]);
  const [avisosErro, setAvisosErro] = useState<string | null>(null);
  const avisosPendentes = avisos.filter(a => !a.resolvido).length;
  const [appExpenses, setAppExpenses] = useState<AppExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Falha de leitura de cada lista. Sem isto, um erro de permissão/rede
  // aparecia como "Nenhum ... ainda" — igual a não ter registro nenhum.
  const [erroLeitura, setErroLeitura] = useState<{ notificacoes?: string; anuncios?: string; despesas?: string }>({});
  const marcarErro = (chave: 'notificacoes' | 'anuncios' | 'despesas', msg: string | null) =>
    setErroLeitura(e => ({ ...e, [chave]: msg || undefined }));

  useEffect(() => {
    const unsubs = [
      onSnapshot(fsQuery(collection(db, 'userDirectory')), (snap) => {
        setUsers(snap.docs.map(d => d.data() as UserDirectoryEntry));
        setLoading(false);
      }, (err) => {
        setError('Não foi possível carregar usuários: ' + err.message);
        // Sem isto a tela ficava presa em "Carregando..." e o erro nunca aparecia.
        setLoading(false);
      }),
      onSnapshot(fsQuery(collection(db, 'subscriptions')), (snap) => {
        setSubscriptions(snap.docs.map(d => ({ ...(d.data() as Subscription), docId: d.id })));
      }, (err) => setError('Não foi possível carregar assinaturas: ' + err.message)),
      onSnapshot(fsQuery(collection(db, 'adminNotifications')), (snap) => {
        setNotifications(snap.docs.map(d => d.data() as AdminNotification));
        marcarErro('notificacoes', null);
      }, (err) => marcarErro('notificacoes', err.message || 'falha de leitura')),
      onSnapshot(fsQuery(collection(db, 'errorReports')), (snap) => {
        // Mais recentes primeiro: aviso novo é o que precisa de atenção.
        //
        // O "id" vem do CAMINHO do documento (d.id), não do campo "id"
        // gravado dentro dele. São dois valores que podem discordar, e o
        // de dentro é escolhido por quem enviou o aviso: bastava mandar
        // id: "a/b" para que os botões "Resolver" e "Excluir" do admin
        // apontassem para outro caminho e falhassem para sempre naquele
        // relato — que ficaria pendente na tela sem explicação.
        setAvisos(
          snap.docs
            .map(d => ({ ...(d.data() as ErrorReport), id: d.id }))
            .sort((a, b) => (b.criadoEm || '').localeCompare(a.criadoEm || '')),
        );
        setAvisosErro(null);
      }, (err) => {
        // Nunca virar lista vazia numa falha de leitura: "Nenhum aviso
        // pendente" é exatamente a mesma tela de quando não há avisos, e
        // a Ajuda e o rodapé prometem ao usuário que o administrador
        // recebe o relato. Silêncio aqui quebra essa promessa sem que
        // ninguém perceba.
        setAvisos([]);
        setAvisosErro(err.message || 'falha ao ler os avisos');
      }),
      onSnapshot(fsQuery(collection(db, 'advertisements')), (snap) => {
        setAds(snap.docs.map(d => d.data() as Advertisement).sort((a, b) => a.order - b.order));
        marcarErro('anuncios', null);
      }, (err) => marcarErro('anuncios', err.message || 'falha de leitura')),
      onSnapshot(fsQuery(collection(db, 'appExpenses')), (snap) => {
        setAppExpenses(snap.docs.map(d => d.data() as AppExpense));
        marcarErro('despesas', null);
      }, (err) => marcarErro('despesas', err.message || 'falha de leitura')),
    ];
    return () => unsubs.forEach(u => u());
  }, []);

  if (loading) {
    return <div className="p-6 text-sm text-theme-secondary">Carregando painel administrativo...</div>;
  }

  if (error) {
    return <div className="p-6 text-sm text-red-500 bg-red-50 rounded-xl m-4">{error}</div>;
  }

  return (
    <div className="p-4 md:p-6 space-y-3">
      <div>
        <h1 className="text-base font-bold text-theme-primary flex items-center gap-1.5">
          <ShieldAlert className="text-primary" size={16} /> Painel Admin
        </h1>
        <p className="text-[11px] text-theme-secondary">Logado como {adminEmail} — visível só para administradores do sistema.</p>
      </div>

      {/* Grade de larguras iguais, não flex-wrap.
          A barra rolava na horizontal com a barra de rolagem escondida:
          "Fontes de Cotações" saía cortada e "Cotações Manuais" nem
          aparecia. O flex-wrap resolveu a visibilidade, mas deixava a
          segunda linha com abas de tamanhos diferentes e alinhamento
          irregular — parecia acidental.
          Agora as sete ocupam células do mesmo tamanho: 2 colunas no
          celular, 4 no tablet e 7 no desktop (uma única fileira). O
          ícone fica acima do rótulo, então cabe texto longo sem cortar
          e sem apertar. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-1 bg-theme-secondary p-1 rounded-xl">
        {TABS.map((t) => {
          const ativa = tab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              aria-current={ativa ? 'page' : undefined}
              title={t.label}
              className={`flex flex-col items-center justify-center gap-1 px-2 py-2 rounded-lg text-[10px] font-bold leading-tight text-center transition-all ${
                ativa
                  ? 'bg-theme-card text-primary shadow-sm ring-1 ring-[var(--primary)]/20'
                  : 'text-theme-secondary hover:bg-theme-card/50'
              }`}
            >
              <span className="relative shrink-0">
                <t.icon size={15} />
                {/* Selo com o número de avisos pendentes: sem ele o admin
                    só descobre que alguém relatou um erro se abrir a aba
                    por acaso. Aqui o aviso vem até ele. */}
                {t.id === 'avisos_erro' && avisosPendentes > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {avisosPendentes > 9 ? '9+' : avisosPendentes}
                  </span>
                )}
              </span>
              <span className="w-full leading-tight">{t.label}</span>
            </button>
          );
        })}
      </div>

      {tab === 'visao_geral' && <VisaoGeralTab users={users} subscriptions={subscriptions} appExpenses={appExpenses} erroDespesas={erroLeitura.despesas} />}
      {tab === 'usuarios' && <UsuariosTab users={users} subscriptions={subscriptions} adminEmail={adminEmail} />}
      {tab === 'notificacoes' && <NotificacoesTab notifications={notifications} users={users} adminEmail={adminEmail} erroDeLeitura={erroLeitura.notificacoes} />}
      {tab === 'anuncios' && <AnunciosTab ads={ads} adminEmail={adminEmail} erroDeLeitura={erroLeitura.anuncios} />}
      {tab === 'avisos_erro' && <AvisosDeErroTab avisos={avisos} adminEmail={adminEmail} erroDeLeitura={avisosErro} />}
      {tab === 'despesas' && <DespesasTab expenses={appExpenses} erroDeLeitura={erroLeitura.despesas} />}
      {tab === 'fontes_cotacoes' && <FontesCotacoesTab />}
      {tab === 'cotacoes_manuais' && <CotacoesManuais />}
      {tab === 'fontes_verificadas' && <AdminFontesVerificadas />}
      {tab === 'backup' && <AdminBackup />}
    </div>
  );
}

// ---------- Visão Geral ----------

function AvisoErroLeitura({ oQue, erro }: { oQue: string; erro: string }) {
  return (
    <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">
      <strong>Erro ao carregar {oQue}</strong> ({erro}). O que aparece aqui pode estar incompleto — não é o mesmo que "nenhum registro".
    </p>
  );
}

function VisaoGeralTab({ users, subscriptions, appExpenses, erroDespesas }: {
  users: UserDirectoryEntry[]; subscriptions: Subscription[]; appExpenses: AppExpense[]; erroDespesas?: string;
}) {
  // Não é "usuários ativos": conta todo cadastro que não foi desativado,
  // inclusive quem nunca mais abriu o app.
  const totalUsers = users.filter(u => !u.deleted).length;
  const deletedUsers = users.filter(u => u.deleted).length;
  // Atividade real: lastLoginAt é gravado cada vez que o app abre com a
  // conta conectada (FirebaseContext) e pela sincronização do Painel.
  const agora = Date.now();
  const acessaram30 = users.filter(u => {
    if (u.deleted || !u.lastLoginAt) return false;
    const t = Date.parse(u.lastLoginAt);
    return Number.isFinite(t) && agora - t < 30 * 86_400_000;
  }).length;

  const countByStatus = (status: SubscriptionStatus) => subscriptions.filter(s => s.status === status).length;
  const active = countByStatus(SubscriptionStatus.ATIVA);
  // O status continua "Teste" depois dos 14 dias — quem decide se venceu é
  // a mesma regra que o app e o Firestore aplicam (testeVencido).
  const trial = subscriptions.filter(s => emTeste(s) && !testeVencido(s)).length;
  const trialVencido = subscriptions.filter(s => emTeste(s) && testeVencido(s)).length;
  const overdue = countByStatus(SubscriptionStatus.ATRASADA);
  const canceled = countByStatus(SubscriptionStatus.CANCELADA);
  const suspended = countByStatus(SubscriptionStatus.SUSPENSA);
  const blocked = countByStatus(SubscriptionStatus.BLOQUEADA);

  const currentMonth = format(new Date(), 'yyyy-MM');
  // Os webhooks (Mercado Pago, Stripe, PayPal) gravam o último pagamento
  // aprovado em lastPaymentDate/lastPaymentValue; "paymentHistory" nunca é
  // gravado — por isso a receita aparecia sempre R$ 0,00. A data vem em UTC
  // (ISO); o mês é o do fuso deste aparelho.
  const mesLocal = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : format(d, 'yyyy-MM');
  };
  const pagantesNoMes = subscriptions.filter(s =>
    mesLocal(s.lastPaymentDate) === currentMonth && typeof s.lastPaymentValue === 'number' && s.lastPaymentValue > 0);
  const revenueThisMonth = pagantesNoMes.reduce((sum, s) => sum + (s.lastPaymentValue || 0), 0);
  const expensesThisMonth = appExpenses.filter(e => e.date.startsWith(currentMonth)).reduce((s, e) => s + e.value, 0);

  const cards = [
    { label: 'Contas cadastradas (não desativadas)', value: totalUsers, icon: Users, color: 'text-blue-600 bg-blue-50' },
    { label: 'Abriram o app nos últimos 30 dias', value: acessaram30, icon: Users, color: 'text-blue-600 bg-blue-50' },
    { label: 'Assinaturas ativas', value: active, icon: CheckCircle2, color: 'text-green-600 bg-green-50' },
    { label: `Em teste grátis (no prazo de ${DIAS_DE_TESTE} dias)`, value: trial, icon: ShieldAlert, color: 'text-amber-600 bg-amber-50' },
    { label: 'Teste vencido (somente leitura)', value: trialVencido, icon: ShieldOff, color: 'text-gray-600 bg-gray-100' },
    { label: 'Inadimplentes (atrasados)', value: overdue, icon: TrendingDown, color: 'text-red-600 bg-red-50' },
    { label: 'Cancelados', value: canceled, icon: X, color: 'text-gray-600 bg-gray-100' },
    { label: 'Suspensos', value: suspended, icon: ShieldOff, color: 'text-orange-600 bg-orange-50' },
    { label: 'Bloqueados', value: blocked, icon: Ban, color: 'text-red-700 bg-red-100' },
    { label: 'Excluídos', value: deletedUsers, icon: Trash2, color: 'text-gray-600 bg-gray-100' },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {cards.map(c => (
          <div key={c.label} className="bg-theme-card rounded-2xl border border-theme p-4">
            <div className={`w-8 h-8 rounded-lg flex items-center justify-center mb-2 ${c.color}`}>
              <c.icon size={16} />
            </div>
            <p className="text-2xl font-bold text-theme-primary">{c.value}</p>
            <p className="text-[11px] text-theme-secondary">{c.label}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-theme-card rounded-2xl border border-theme p-4">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center mb-2 text-green-600 bg-green-50">
            <DollarSign size={16} />
          </div>
          <p className="text-2xl font-bold text-green-600">{brl(revenueThisMonth)}</p>
          <p className="text-[11px] text-theme-secondary">Receita confirmada este mês ({pagantesNoMes.length} assinatura(s) com pagamento aprovado)</p>
        </div>
        <div className="bg-theme-card rounded-2xl border border-theme p-4">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center mb-2 text-red-600 bg-red-50">
            <Receipt size={16} />
          </div>
          <p className="text-2xl font-bold text-red-500">{erroDespesas ? '—' : brl(expensesThisMonth)}</p>
          <p className="text-[11px] text-theme-secondary">
            {erroDespesas ? `Despesas do app este mês — erro ao carregar (${erroDespesas})` : 'Despesas do app este mês'}
          </p>
        </div>
      </div>

      <p className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-3">
        Receita = valor do último pagamento aprovado de cada assinatura, quando a data dele cai neste mês, como informado
        pelo Mercado Pago, Stripe ou PayPal ao app. Estornos e taxas do meio de pagamento não são descontados.
        {' '}"Abriram o app" usa o registro de último acesso de cada conta, gravado quando o app abre com a conta conectada.
        {' '}Teste vencido = status "Teste" criado há {DIAS_DE_TESTE} dias ou mais, sem pagamento aprovado nos últimos 35 dias (a mesma regra que põe a conta em somente leitura).
      </p>
    </div>
  );
}

// ---------- Usuários ----------

function UsuariosTab({ users, subscriptions, adminEmail }: {
  users: UserDirectoryEntry[]; subscriptions: AssinaturaComId[]; adminEmail: string;
}) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('todos');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [syncFalhas, setSyncFalhas] = useState<string[]>([]);

  // O servidor trata uma página de contas por chamada (limite de 50
  // subrequests do plano gratuito do Cloudflare) e devolve `proximo`;
  // aqui chamamos de novo até acabar, mostrando o andamento.
  async function handleSyncAll() {
    setSyncing(true);
    setSyncMessage(null);
    setSyncFalhas([]);
    let pagina: string | null = null;
    let vistas = 0, sincronizadas = 0, criadas = 0, chamadas = 0;
    const falhas: string[] = [];
    const resumo = () =>
      `${sincronizadas} de ${vistas} conta(s) sincronizada(s); ${criadas} assinatura(s) "Teste" criada(s) para quem não tinha nenhuma.`;
    try {
      do {
        const res = await authFetch('/api/admin-sync-users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pagina ? { pagina } : {}),
        });
        const data = await res.json().catch(() => ({} as any));
        if (!res.ok) {
          setSyncMessage(`Parou com erro: ${data.error || `HTTP ${res.status}`}. Até aqui: ${resumo()} Pode tentar de novo — repetir é seguro.`);
          return;
        }
        vistas += Number(data.totalSeen) || 0;
        sincronizadas += Number(data.totalSynced) || 0;
        criadas += Number(data.assinaturasCriadas) || 0;
        if (Array.isArray(data.falhas)) falhas.push(...data.falhas);
        setSyncFalhas([...falhas]);
        const proximo: string | null = typeof data.proximo === 'string' && data.proximo ? data.proximo : null;
        // Proteção contra laço infinito se o servidor repetir a página.
        if (proximo && proximo === pagina) break;
        pagina = proximo;
        chamadas++;
        if (pagina) setSyncMessage(`Sincronizando... ${vistas} conta(s) processada(s) até agora.`);
      } while (pagina && chamadas < 1000);
      setSyncMessage(`Concluído. ${resumo()}` + (falhas.length ? ` ${falhas.length} conta(s) com falha (não foram mexidas; tente de novo):` : ''));
    } catch {
      setSyncMessage(`Falha de conexão ao sincronizar. Até aqui: ${resumo()} Pode tentar de novo — repetir é seguro.`);
    } finally {
      setSyncing(false);
    }
  }

  // Casa pelo id do documento (subscriptions/{uid}); o campo userId fica
  // só como reserva para documentos antigos gravados com outro id.
  const subPorUid = useMemo(() => {
    const porDoc = new Map<string, AssinaturaComId>();
    const porCampo = new Map<string, AssinaturaComId>();
    for (const s of subscriptions) {
      porDoc.set(s.docId, s);
      if (s.userId && !porCampo.has(s.userId)) porCampo.set(s.userId, s);
    }
    return { porDoc, porCampo };
  }, [subscriptions]);
  const subByUser = (uid: string) => subPorUid.porDoc.get(uid) ?? subPorUid.porCampo.get(uid);

  function daysSince(dateStr?: string): number | null {
    if (!dateStr) return null;
    return Math.floor((Date.now() - dataLocal(dateStr).getTime()) / (1000 * 60 * 60 * 24));
  }

  function trialPhase(sub?: Subscription): 'free' | 'extended' | 'vencido' | null {
    if (!emTeste(sub)) return null;
    // Mesma regra que põe a conta em somente leitura (o status não muda
    // sozinho depois dos 14 dias).
    if (testeVencido(sub)) return 'vencido';
    const d = daysSince(sub!.createdAt);
    if (d === null) return null;
    if (d < DIAS_GRATIS) return 'free';
    if (d < DIAS_DE_TESTE) return 'extended';
    return null;
  }

  const filtered = users.filter(u => {
    if (search && !u.email.toLowerCase().includes(search.toLowerCase()) && !(u.displayName || '').toLowerCase().includes(search.toLowerCase())) return false;
    if (statusFilter !== 'todos') {
      const sub = subByUser(u.userId);
      if (statusFilter === 'excluido') return !!u.deleted;
      if (statusFilter === 'teste_3d') return trialPhase(sub) === 'free';
      if (statusFilter === 'teste_7d') return trialPhase(sub) === 'extended';
      if (statusFilter === 'teste_vencido') return trialPhase(sub) === 'vencido';
      if (statusFilter === 'inativo_30') { const d = daysSince(u.lastLoginAt); return d !== null && d >= 30; }
      if (statusFilter === 'inativo_60') { const d = daysSince(u.lastLoginAt); return d !== null && d >= 60; }
      if (statusFilter === 'inativo_90') { const d = daysSince(u.lastLoginAt); return d !== null && d >= 90; }
      return sub?.status === statusFilter;
    }
    return true;
  });

  const [cancelandoUid, setCancelandoUid] = useState<string | null>(null);
  const [alterandoUid, setAlterandoUid] = useState<string | null>(null);

  async function updateStatus(uid: string, status: SubscriptionStatus, reason?: string) {
    // CANCELAR passa pelo servidor, que cancela NA HORA a cobrança no
    // Mercado Pago / Stripe / PayPal e só depois marca "Cancelada"
    // (functions/api/admin-cancelar-assinatura.ts). Antes este botão só
    // trocava o status aqui — a cobrança continuava no cartão do cliente.
    if (status === SubscriptionStatus.CANCELADA) {
      const email = users.find(u => u.userId === uid)?.email || uid;
      if (!confirm(`Cancelar a assinatura de ${email}?\n\nA cobrança recorrente será cancelada agora no meio de pagamento (Mercado Pago, Stripe ou PayPal) e a conta passa a somente leitura imediatamente.`)) return;
      setCancelandoUid(uid);
      try {
        const res = await authFetch('/api/admin-cancelar-assinatura', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ uid, motivo: reason || 'Cancelado pelo admin' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          alert(data.error || `Falha ao cancelar (HTTP ${res.status}).`);
        } else {
          const base = data.cobrancaCancelada
            ? 'Cancelado. A cobrança recorrente foi cancelada no meio de pagamento e a conta está em somente leitura.'
            : 'Cancelado. Nenhuma cobrança recorrente ativa desta conta foi encontrada no meio de pagamento; a conta está em somente leitura.';
          // Id ligado à conta que, segundo o gateway, é de OUTRO usuário:
          // não foi tocado. Pode ser registro antigo — confira à mão.
          const estranhos: string[] = Array.isArray(data.deOutroDono) ? data.deOutroDono : [];
          alert(estranhos.length
            ? `${base}\n\nATENÇÃO: ${estranhos.length} assinatura(s) registrada(s) nesta conta pertencem a outro usuário no meio de pagamento e NÃO foram canceladas: ${estranhos.join(', ')}. Confira no painel do Mercado Pago/Stripe/PayPal.`
            : base);
        }
      } catch {
        alert('A conexão caiu antes da resposta. Confira o status da conta e, se preciso, tente de novo — repetir é seguro.');
      } finally {
        setCancelandoUid(null);
      }
      return;
    }

    // Um toque mudava o acesso de um cliente pagante sem perguntar nada.
    const email = users.find(u => u.userId === uid)?.email || uid;
    const avisoCobranca = 'A cobrança recorrente no meio de pagamento NÃO é cancelada por este botão (use "Cancelar" para isso), e um novo pagamento aprovado pode voltar a conta para "Ativa".';
    const pergunta =
      status === SubscriptionStatus.ATIVA
        ? `Marcar a assinatura de ${email} como ATIVA?\n\nA conta passa a ter acesso completo agora, mesmo sem pagamento confirmado. Nenhuma cobrança é criada ou alterada no meio de pagamento.`
        : status === SubscriptionStatus.SUSPENSA
          ? `Suspender a conta de ${email}?\n\nA conta passa a somente leitura agora.\n\n${avisoCobranca}`
          : status === SubscriptionStatus.BLOQUEADA
            ? `Bloquear a conta de ${email}?\n\nA conta passa a somente leitura agora.\n\n${avisoCobranca}`
            : `Mudar o status da assinatura de ${email} para "${status}"?`;
    if (!window.confirm(pergunta)) return;

    const existing = subByUser(uid);
    // Documento já no lugar certo (subscriptions/{uid}): grava só o que
    // muda — reescrever o resto podia desfazer uma atualização do webhook
    // feita no meio. Sem documento (ou só um antigo com outro id), cria o
    // de subscriptions/{uid}, que é o que o app e as regras leem.
    let base: Record<string, any> = {};
    if (!existing) {
      base = { email: users.find(u => u.userId === uid)?.email || '', plan: PlanTier.AGRO_TOTAL, createdAt: new Date().toISOString() };
    } else if (existing.docId !== uid) {
      const { docId: _outroId, ...dados } = existing;
      base = dados;
    }
    setAlterandoUid(uid);
    try {
      await setDoc(doc(db, 'subscriptions', uid), stripUndefined({
        ...base,
        userId: uid,
        status,
        suspendedReason: reason,
        suspendedBy: adminEmail,
        // Fora do cancelamento, o marcador de um cancelamento antigo é limpo
        // ('' = sem marcador): um 'admin' esquecido negaria o período a um
        // cancelamento legítimo futuro, e um 'user' esquecido daria o
        // período a uma conta que o admin suspendesse.
        canceledBy: '',
      }), { merge: true });
    } catch (e: any) {
      alert(`Não foi possível mudar o status de ${email}: ${e?.message || e}. Nada foi alterado.`);
    } finally {
      setAlterandoUid(null);
    }
  }

  // Antes só gravava deleted=true, que nada lia: a pessoa continuava
  // entrando. Agora o servidor desativa o login, para a cobrança e marca
  // a conta; reativar libera o login. Nenhum dado é apagado.
  const [desativandoUid, setDesativandoUid] = useState<string | null>(null);
  async function toggleDeleted(u: UserDirectoryEntry) {
    const acao = u.deleted ? 'reativar' : 'desativar';
    const aviso = acao === 'desativar'
      ? `Desativar a conta de ${u.email || u.userId}?\n\n• a cobrança recorrente é cancelada no meio de pagamento;\n• a pessoa não consegue mais entrar no app;\n• os dados ficam guardados (dá para reativar depois).`
      : `Reativar a conta de ${u.email || u.userId}? O login volta a funcionar. A assinatura continua "Cancelada" — use "Ativar" se for o caso.`;
    if (!window.confirm(aviso)) return;
    setDesativandoUid(u.userId);
    try {
      const res = await authFetch('/api/admin-desativar-conta', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: u.userId, acao }),
      });
      const corpo = await res.json().catch(() => ({} as any));
      if (!res.ok) {
        const feitas = Array.isArray(corpo.etapasConcluidas) && corpo.etapasConcluidas.length ? `\nJá feito: ${corpo.etapasConcluidas.join(', ')}.` : '';
        alert(`${corpo.error || 'Não foi possível concluir.'}${feitas}\nPode tentar de novo — repetir é seguro.`);
        return;
      }
      const outros = Array.isArray(corpo.deOutroDono) && corpo.deOutroDono.length ? `\n\nAtenção: assinatura(s) ligada(s) a outra conta não foram mexidas: ${corpo.deOutroDono.join(', ')}.` : '';
      alert(`Pronto: ${(corpo.etapas || []).join('; ')}.${outros}`);
    } catch {
      alert('A conexão caiu antes da resposta. Confira o status da conta e, se preciso, tente de novo — repetir é seguro.');
    } finally {
      setDesativandoUid(null);
    }
  }

  const statusColor: Record<string, string> = {
    [SubscriptionStatus.ATIVA]: 'bg-green-100 text-green-700',
    [SubscriptionStatus.TRIAL]: 'bg-amber-100 text-amber-700',
    [SubscriptionStatus.ATRASADA]: 'bg-red-100 text-red-700',
    [SubscriptionStatus.CANCELADA]: 'bg-gray-100 text-gray-600',
    [SubscriptionStatus.SUSPENSA]: 'bg-orange-100 text-orange-700',
    [SubscriptionStatus.BLOQUEADA]: 'bg-red-200 text-red-800',
  };

  function selo(u: UserDirectoryEntry, sub?: Subscription) {
    const fase = trialPhase(sub);
    const texto = u.deleted ? 'Excluído'
      : fase === 'free' ? `Teste ${DIAS_GRATIS} dias`
      : fase === 'extended' ? 'Teste 7 dias'
      : fase === 'vencido' ? 'Teste (vencido)'
      : sub?.status || '—';
    const cor = fase === 'vencido' ? 'bg-gray-200 text-gray-700' : (statusColor[sub?.status || ''] || 'bg-gray-100 text-gray-500');
    return <span className={`text-[10px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${cor}`}>{texto}</span>;
  }

  function ultimaVez(u: UserDirectoryEntry) {
    const d = daysSince(u.lastLoginAt);
    if (d === null) return <span className="text-theme-secondary text-xs">—</span>;
    const color = d >= 90 ? 'text-red-600' : d >= 60 ? 'text-orange-600' : d >= 30 ? 'text-amber-600' : 'text-theme-secondary';
    return <span className={`text-xs font-semibold ${color}`}>{d === 0 ? 'Hoje' : `há ${d} dia(s)`}</span>;
  }

  // Botões com no mínimo 36px (h-9): eram ~26px, difíceis de acertar no
  // celular. No cartão do celular vão com o nome escrito ao lado do ícone.
  function acoes(u: UserDirectoryEntry, comRotulo: boolean) {
    const ocupado = alterandoUid === u.userId || cancelandoUid === u.userId || desativandoUid === u.userId;
    const btn = `h-9 min-w-9 inline-flex items-center justify-center gap-1.5 rounded-lg disabled:opacity-50 ${comRotulo ? 'px-3 text-xs font-semibold' : 'px-2'}`;
    const tituloDesativar = u.deleted
      ? (u.desativadoPor ? 'Reativar conta' : 'Marcada pelo botão antigo "Excluir" (que não desativava nada). Toque para limpar a marca; depois, se quiser, desative de verdade.')
      : 'Desativar conta (para a cobrança e o login; não apaga dados)';
    return (
      <>
        <button title="Ativar" aria-label="Ativar" disabled={ocupado} onClick={() => updateStatus(u.userId, SubscriptionStatus.ATIVA)} className={`${btn} bg-green-50 text-green-600 hover:bg-green-100`}><CheckCircle2 size={16} />{comRotulo && 'Ativar'}</button>
        <button title="Suspender" aria-label="Suspender" disabled={ocupado} onClick={() => updateStatus(u.userId, SubscriptionStatus.SUSPENSA, 'Suspenso pelo admin')} className={`${btn} bg-orange-50 text-orange-600 hover:bg-orange-100`}><ShieldOff size={16} />{comRotulo && 'Suspender'}</button>
        <button title="Bloquear" aria-label="Bloquear" disabled={ocupado} onClick={() => updateStatus(u.userId, SubscriptionStatus.BLOQUEADA, 'Bloqueado pelo admin')} className={`${btn} bg-red-50 text-red-700 hover:bg-red-100`}><Ban size={16} />{comRotulo && 'Bloquear'}</button>
        <button title="Cancelar (também no meio de pagamento)" aria-label="Cancelar assinatura" disabled={ocupado} onClick={() => updateStatus(u.userId, SubscriptionStatus.CANCELADA)} className={`${btn} bg-gray-100 text-gray-600 hover:bg-gray-200`}><X size={16} />{comRotulo && 'Cancelar'}</button>
        <button title={tituloDesativar} aria-label={u.deleted ? 'Reativar conta' : 'Desativar conta'} disabled={ocupado} onClick={() => toggleDeleted(u)} className={`${btn} bg-red-50 text-red-600 hover:bg-red-100`}><Trash2 size={16} />{comRotulo && (u.deleted ? 'Reativar' : 'Desativar')}</button>
      </>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          onClick={handleSyncAll}
          disabled={syncing}
          className="flex items-center gap-2 bg-theme-secondary text-theme-primary px-4 py-2 rounded-xl font-semibold text-xs disabled:opacity-60"
        >
          {syncing ? 'Sincronizando...' : 'Sincronizar todos os usuários do Firebase'}
        </button>
      </div>
      {syncMessage && (
        <div className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-2 space-y-1">
          <p>{syncMessage}</p>
          {syncFalhas.length > 0 && (
            <ul className="list-disc pl-5 max-h-40 overflow-y-auto">
              {syncFalhas.map((f, i) => <li key={i} className="break-words">{f}</li>)}
            </ul>
          )}
        </div>
      )}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={16} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Buscar por e-mail ou nome..."
            className="w-full pl-9 pr-3 py-2 bg-theme-card border border-theme rounded-xl text-sm"
          />
        </div>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="bg-theme-card border border-theme rounded-xl px-3 py-2 text-sm">
          <option value="todos">Todos os status</option>
          {Object.values(SubscriptionStatus).map(s => <option key={s} value={s}>{s}</option>)}
          <option value="excluido">Excluídos</option>
          <option value="teste_3d">Em teste grátis ({DIAS_GRATIS} dias)</option>
          <option value="teste_7d">Em teste estendido (7 dias)</option>
          <option value="teste_vencido">Teste vencido (somente leitura)</option>
          <option value="inativo_30">Inativo há 30+ dias</option>
          <option value="inativo_60">Inativo há 60+ dias</option>
          <option value="inativo_90">Inativo há 90+ dias</option>
        </select>
      </div>

      {/* Celular: um cartão por usuário, com as ações sempre à vista (na
          tabela era preciso rolar de lado para achá-las). */}
      <div className="sm:hidden space-y-2">
        {filtered.map(u => {
          const sub = subByUser(u.userId);
          return (
            <div key={u.userId} className={`bg-theme-card rounded-2xl border border-theme p-3 space-y-2 ${u.deleted ? 'opacity-60' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-theme-primary text-sm truncate">{u.displayName || u.email}</p>
                  <p className="text-xs text-theme-secondary truncate">{u.email}</p>
                </div>
                {selo(u, sub)}
              </div>
              <p className="text-xs text-theme-secondary">
                {[u.city, u.region].filter(Boolean).join(' / ') || 'Sem cidade'} · {sub?.plan || 'sem plano'} · Última vez: {ultimaVez(u)}
              </p>
              <div className="flex gap-2 flex-wrap">{acoes(u, true)}</div>
            </div>
          );
        })}
        {filtered.length === 0 && <p className="p-6 text-center text-theme-secondary text-sm">Nenhum usuário encontrado.</p>}
      </div>

      <div className="hidden sm:block bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Usuário</th>
              <th className="text-left p-3">Cidade/Região</th>
              <th className="text-left p-3">Plano</th>
              <th className="text-left p-3">Status</th>
              <th className="text-left p-3">Última vez</th>
              <th className="p-3">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {filtered.map(u => {
              const sub = subByUser(u.userId);
              return (
                <tr key={u.userId} className={u.deleted ? 'opacity-50' : ''}>
                  <td className="p-3">
                    <p className="font-bold text-theme-primary">{u.displayName || u.email}</p>
                    <p className="text-xs text-theme-secondary">{u.email}</p>
                  </td>
                  <td className="p-3 text-theme-secondary">{[u.city, u.region].filter(Boolean).join(' / ') || '—'}</td>
                  <td className="p-3 text-theme-secondary">{sub?.plan || '—'}</td>
                  <td className="p-3">{selo(u, sub)}</td>
                  <td className="p-3">{ultimaVez(u)}</td>
                  <td className="p-3">
                    <div className="flex gap-1 justify-end flex-wrap">{acoes(u, false)}</div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-theme-secondary text-sm">Nenhum usuário encontrado.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------- Notificações ----------

function NotificacoesTab({ notifications, users, adminEmail, erroDeLeitura }: {
  notifications: AdminNotification[]; users: UserDirectoryEntry[]; adminEmail: string; erroDeLeitura?: string;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [targetType, setTargetType] = useState<'all' | 'individual' | 'filtered'>('all');
  const [targetUserId, setTargetUserId] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [filterRegion, setFilterRegion] = useState('');
  const [filterBirthdayMonth, setFilterBirthdayMonth] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);

  const ufFiltro = filterRegion.trim() ? ufDeTexto(filterRegion) : null;
  const filtroAtual: AdminNotification['filter'] = {
    city: filterCity.trim() || undefined,
    region: ufFiltro || undefined,
    birthdayMonth: filterBirthdayMonth ? Number(filterBirthdayMonth) : undefined,
  };
  // Mesma regra do aviso dentro do app (correspondeAoFiltro), para a
  // contagem aqui bater com quem realmente vê o aviso.
  const targetUsers = users.filter(u => {
    if (u.deleted) return false;
    if (targetType === 'all') return true;
    if (targetType === 'individual') return u.userId === targetUserId;
    return correspondeAoFiltro(u, filtroAtual);
  });
  const comPush = targetUsers.filter(u => (u.fcmTokens || []).some(t => typeof t === 'string' && t)).length;

  // Motivo para NÃO enviar (antes dava para salvar um aviso "individual"
  // sem ninguém escolhido, ou um filtro por UF que não alcançava ninguém).
  function motivoParaNaoEnviar(): string | null {
    if (!message.trim() && !title.trim()) return 'Escreva um título ou uma mensagem.';
    if (targetType === 'individual' && !targetUserId) return 'Escolha o usuário que vai receber o aviso.';
    if (targetType === 'filtered') {
      if (filterRegion.trim() && !ufFiltro) return `UF "${filterRegion.trim()}" não reconhecida — use a sigla (ex.: MG) ou o nome do estado.`;
      if (!filtroAtual.city && !filtroAtual.region && !filtroAtual.birthdayMonth) return 'Preencha ao menos um filtro — ou escolha "Todos os usuários".';
    }
    if (targetType !== 'all' && targetUsers.length === 0) return 'Nenhum usuário (não desativado) corresponde a esse destino agora. Nada foi salvo.';
    return null;
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const motivo = motivoParaNaoEnviar();
    if (motivo) {
      setFeedback({ type: 'error', text: motivo });
      return;
    }
    setSending(true);
    setFeedback(null);

    const item: AdminNotification = {
      id: `notif_${Date.now()}`,
      title: title || 'Aviso',
      message,
      targetType,
      targetUserId: targetType === 'individual' ? targetUserId : undefined,
      filter: targetType === 'filtered' ? filtroAtual : undefined,
      createdAt: new Date().toISOString(),
      createdBy: adminEmail,
    };

    // 1) Salva o aviso — se isso falhar, é um erro real e precisa aparecer.
    try {
      await setDoc(doc(db, 'adminNotifications', item.id), stripUndefined(item));
    } catch (err: any) {
      setFeedback({ type: 'error', text: 'Falha ao salvar o aviso: ' + (err?.message || 'erro desconhecido') + '. Nada foi enviado.' });
      setSending(false);
      return;
    }

    // 2) Tenta mandar o push de verdade — se falhar, o aviso já foi salvo
    // (aparece dentro do app), mas o usuário precisa saber que o push em
    // si não chegou nos celulares.
    //
    // Um item por APARELHO (token), com as contas que o têm — o servidor
    // usa o uid para apagar da conta o token que o Firebase disser que
    // não existe mais.
    const porToken = new Map<string, string[]>();
    for (const u of targetUsers) {
      for (const t of u.fcmTokens || []) {
        if (typeof t !== 'string' || !t) continue;
        if (!porToken.has(t)) porToken.set(t, []);
        porToken.get(t)!.push(u.userId);
      }
    }
    let fila = [...porToken.entries()].map(([token, uids]) => ({ token, uids }));
    const totalAparelhos = fila.length;

    if (totalAparelhos === 0) {
      setFeedback({ type: 'warning', text: `Aviso salvo e vai aparecer dentro do app para ${targetUsers.length} usuário(s) — mas nenhum deles tem notificação push configurada no celular ainda, então só o push mesmo não foi enviado.` });
    } else {
      // O servidor processa até 40 aparelhos por chamada (limite de
      // subrequests do Cloudflare gratuito); repetimos com o resto.
      const soma = { enviados: 0, falhas: 0, invalidos: 0, removidos: 0 };
      const erros = new Set<string>();
      let interrompido: string | null = null;
      try {
        while (fila.length > 0) {
          const res = await authFetch('/api/send-push', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ alvos: fila.slice(0, 40), title: item.title, body: item.message }),
          });
          const data = await res.json().catch(() => ({} as any));
          if (!res.ok) { interrompido = data.error || `HTTP ${res.status}`; break; }
          soma.enviados += Number(data.enviados) || 0;
          soma.falhas += Number(data.falhas) || 0;
          soma.invalidos += Number(data.invalidos) || 0;
          soma.removidos += Number(data.removidos) || 0;
          for (const m of Array.isArray(data.erros) ? data.erros : []) erros.add(String(m));
          if (data.erroLimpeza) erros.add(`limpeza dos tokens: ${data.erroLimpeza}`);
          const feitos = Number(data.processados) || 0;
          if (feitos <= 0) { interrompido = 'o servidor não processou nenhum aparelho'; break; }
          fila = fila.slice(feitos);
        }
      } catch (err: any) {
        interrompido = 'falha de conexão: ' + (err?.message || 'erro desconhecido');
      }

      const tentados = totalAparelhos - fila.length;
      const partes = [`Aviso salvo (aparece dentro do app para ${targetUsers.length} usuário(s)). Push aceito pelo Firebase para ${soma.enviados} de ${totalAparelhos} aparelho(s) (a entrega no aparelho não é confirmada).`];
      if (soma.falhas > 0) partes.push(`Falhou em ${soma.falhas}.`);
      if (soma.invalidos > 0) {
        partes.push(`${soma.invalidos} aparelho(s) não existem mais no Firebase` +
          (soma.removidos > 0 ? ` — ${soma.removidos} token(s) removido(s) da lista.` : ' — não foi possível removê-los da lista agora.'));
      }
      if (interrompido) partes.push(`O envio parou (${interrompido}); ${totalAparelhos - tentados} aparelho(s) não foram tentados.`);
      if (erros.size > 0) partes.push(`Motivo(s): ${[...erros].slice(0, 3).join(' | ')}`);
      const tudoCerto = !interrompido && soma.falhas === 0 && soma.enviados === totalAparelhos;
      setFeedback({ type: tudoCerto ? 'success' : 'warning', text: partes.join(' ') });
    }

    setSending(false);
    setTitle(''); setMessage(''); setTargetUserId(''); setFilterCity(''); setFilterRegion(''); setFilterBirthdayMonth('');
  }

  function descreverDestino(n: AdminNotification) {
    if (n.targetType === 'all') return 'Todos os usuários';
    if (n.targetType === 'individual') {
      const u = users.find(x => x.userId === n.targetUserId);
      return `Usuário específico${u ? ` (${u.email || u.displayName})` : ''}`;
    }
    const f = n.filter || {};
    const partes = [
      f.city ? `cidade: ${f.city}` : '',
      f.region ? `UF: ${f.region}` : '',
      f.birthdayMonth ? `aniversário em ${nomeDoMes(Number(f.birthdayMonth)).toLowerCase()}` : '',
    ].filter(Boolean);
    return `Filtrado (${partes.join(', ') || 'sem critério'})`;
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => setIsOpen(true)} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Notificação
        </button>
      </div>

      <div className="space-y-2">
        {[...notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(n => (
          <div key={n.id} className="bg-theme-card rounded-2xl border border-theme p-4">
            <div className="flex items-center justify-between">
              <p className="font-bold text-theme-primary text-sm">{n.title}</p>
              <span className="text-[10px] text-theme-secondary">{format(dataLocal(n.createdAt), 'dd/MM/yyyy HH:mm')}</span>
            </div>
            <p className="text-xs text-theme-secondary mt-1">{n.message}</p>
            <p className="text-[10px] text-theme-secondary mt-2">
              Destino: {descreverDestino(n)}
            </p>
          </div>
        ))}
        {erroDeLeitura && <AvisoErroLeitura oQue="as notificações" erro={erroDeLeitura} />}
        {notifications.length === 0 && !erroDeLeitura && <p className="text-sm text-theme-secondary text-center py-8">Nenhuma notificação enviada ainda.</p>}
      </div>

      {isOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-theme-card rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-theme-primary">Nova Notificação</h2>
              <button onClick={() => setIsOpen(false)}><X size={20} className="text-theme-secondary" /></button>
            </div>
            <form onSubmit={handleSend} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Título</label>
                <input value={title} onChange={e => setTitle(e.target.value)} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Mensagem</label>
                <textarea value={message} onChange={e => setMessage(e.target.value)} rows={3} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Enviar para</label>
                <select value={targetType} onChange={e => setTargetType(e.target.value as any)} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm">
                  <option value="all">Todos os usuários</option>
                  <option value="individual">Usuário específico</option>
                  <option value="filtered">Filtrado (cidade/UF/aniversário)</option>
                </select>
              </div>
              {targetType === 'individual' && (
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Usuário</label>
                  <select value={targetUserId} onChange={e => setTargetUserId(e.target.value)} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm">
                    <option value="">Selecione</option>
                    {users.filter(u => !u.deleted).map(u => <option key={u.userId} value={u.userId}>{u.displayName || u.email}</option>)}
                  </select>
                </div>
              )}
              {targetType === 'filtered' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-theme-secondary">Cidade</label>
                    <input value={filterCity} onChange={e => setFilterCity(e.target.value)} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-theme-secondary">UF (estado)</label>
                    <input value={filterRegion} onChange={e => setFilterRegion(e.target.value)} placeholder="Ex: MG" className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                  </div>
                  <p className="col-span-2 text-[10px] text-theme-secondary -mt-1">
                    Cidade e UF vêm do campo "Cidade / Região" que cada usuário preencheu em Configurações. Quem não escreveu a UF junto
                    (ex.: "Uberaba - MG" ou "Uberaba, Minas Gerais") não entra no filtro por UF.
                  </p>
                  <div className="col-span-2">
                    <label className="text-xs font-semibold text-theme-secondary">Mês de aniversário</label>
                    <select value={filterBirthdayMonth} onChange={e => setFilterBirthdayMonth(e.target.value)} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm">
                      <option value="">Qualquer mês</option>
                      {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                        <option key={m} value={m}>{nomeDoMes(m)}</option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
              {!sending && !(targetType === 'individual' && !targetUserId) && (
                <p className="text-[11px] text-theme-secondary">
                  Alcance agora: {targetUsers.length} usuário(s), {comPush} com notificação push ativada.
                </p>
              )}
              {feedback && (
                <div className={`rounded-xl p-3 text-xs font-semibold ${
                  feedback.type === 'success' ? 'bg-green-50 text-green-700' :
                  feedback.type === 'warning' ? 'bg-amber-50 text-amber-700' :
                  'bg-red-50 text-red-700'
                }`}>
                  {feedback.type === 'success' ? '✅ ' : feedback.type === 'warning' ? '⚠️ ' : '❌ '}
                  {feedback.text}
                </div>
              )}
              <div className="flex gap-2 pt-2">
                <button type="submit" disabled={sending} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60">
                  {sending ? 'Enviando...' : 'Enviar'}
                </button>
                <button type="button" onClick={() => setIsOpen(false)} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary">
                  {feedback ? 'Fechar' : 'Cancelar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- Publicidade ----------

function AnunciosTab({ ads, adminEmail, erroDeLeitura }: { ads: Advertisement[]; adminEmail: string; erroDeLeitura?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  // Gravações do Firestore podem falhar (regra, rede). Sem try/catch o
  // botão parecia simplesmente não funcionar.
  const [falhaNaAcao, setFalhaNaAcao] = useState<string | null>(null);
  const [erroAoSalvar, setErroAoSalvar] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [form, setForm] = useState<Partial<Advertisement>>(formVazio());
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [reordenando, setReordenando] = useState(false);

  const MAX_AD_IMAGE_BYTES = 650_000;

  function formVazio(): Partial<Advertisement> {
    // Começa com todas as telas marcadas: é o que o anunciante espera ao
    // contratar, e desmarcar é mais rápido do que marcar sete caixas.
    return { type: AdContentType.TEXTO, active: true, slots: [...AD_SLOT_IDS] };
  }

  // Um anúncio novo entra no fim da fila; ao editar, mantém a posição.
  const editando = !!form.id;

  function abrirNovo() {
    setForm(formVazio());
    setUploadError(null);
    setErroAoSalvar(null);
    setIsOpen(true);
  }

  function abrirEdicao(ad: Advertisement) {
    // `slots` ausente = anúncio antigo, que hoje aparece em todas as
    // telas. Ao abrir pra editar, mostra isso marcado, senão salvar sem
    // tocar no campo o tiraria do ar sem ninguém perceber.
    setForm({ ...ad, slots: ad.slots ?? [...AD_SLOT_IDS] });
    setUploadError(null);
    setErroAoSalvar(null);
    setIsOpen(true);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setUploadError(null);
    setUploading(true);
    try {
      // GIF NÃO pode passar pelo compressor: ele redesenha a imagem num
      // canvas e salva como JPEG, o que descarta a animação inteira e
      // devolve um quadro parado. Um GIF grande é recusado com instrução
      // clara em vez de virar figura estática sem aviso.
      const ehGif = picked.type === 'image/gif';
      if (ehGif && picked.size > MAX_AD_IMAGE_BYTES) {
        setUploadError(
          `Este GIF tem ${(picked.size / 1024).toFixed(0)}KB e o limite de upload é ${(MAX_AD_IMAGE_BYTES / 1024).toFixed(0)}KB. ` +
          'Comprimir aqui apagaria a animação, então use o campo "Endereço da imagem (https)" e hospede o GIF fora do app.',
        );
        return;
      }
      const arquivo = ehGif ? picked : await compressImageIfNeeded(picked, MAX_AD_IMAGE_BYTES);
      if (arquivo.size > MAX_AD_IMAGE_BYTES) {
        setUploadError(`Imagem ainda grande demais (${(arquivo.size / 1024).toFixed(0)}KB) mesmo após comprimir. Tente uma foto menor.`);
        return;
      }
      const dataUrl = await fileToDataUrl(arquivo);
      setForm(f => ({ ...f, imageUrl: dataUrl }));
    } catch {
      setUploadError('Não foi possível processar essa imagem.');
    } finally {
      setUploading(false);
    }
  }

  function alternarSlot(slot: AdSlot) {
    setForm(f => {
      const atuais = f.slots ?? [...AD_SLOT_IDS];
      const novos = atuais.includes(slot) ? atuais.filter(s => s !== slot) : [...atuais, slot];
      return { ...f, slots: novos };
    });
  }

  const slotsSelecionados = form.slots ?? [...AD_SLOT_IDS];

  // O botão de salvar fica travado enquanto não dá pra veicular.
  //
  // Checar só "o campo não está vazio" não bastava: o carrossel recusa
  // endereço de vídeo fora do YouTube/Vimeo e imagem que não seja https,
  // então um link do Google Drive colado no campo de vídeo passava pelo
  // Painel e virava um cartão em branco com o selo "Publicidade" em até
  // sete telas, sem nada no app avisando. Aqui vale a MESMA regra que o
  // carrossel aplica na hora de desenhar.
  const videoValido = !form.videoUrl?.trim() || !!urlDeVideoSegura(form.videoUrl);
  const imagemValida = !form.imageUrl?.trim() || !!urlDeImagemSegura(form.imageUrl);
  const temConteudoVisivel = !!(
    form.title?.trim() ||
    form.text?.trim() ||
    urlDeImagemSegura(form.imageUrl) ||
    urlDeVideoSegura(form.videoUrl)
  );
  const datasCoerentes = !(form.startDate && form.endDate && form.endDate < form.startDate);
  const podeSalvar = !uploading
    && !salvando
    && slotsSelecionados.length > 0
    && temConteudoVisivel
    && videoValido
    && imagemValida
    && datasCoerentes;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!podeSalvar) return;
    const existente = form.id ? ads.find(a => a.id === form.id) : undefined;
    const item: Advertisement = {
      id: form.id || `ad_${Date.now()}`,
      type: form.type || AdContentType.TEXTO,
      title: vazioParaUndefined(form.title),
      text: vazioParaUndefined(form.text),
      imageUrl: vazioParaUndefined(form.imageUrl),
      videoUrl: vazioParaUndefined(form.videoUrl),
      linkUrl: vazioParaUndefined(form.linkUrl),
      advertiser: vazioParaUndefined(form.advertiser),
      startDate: vazioParaUndefined(form.startDate),
      endDate: vazioParaUndefined(form.endDate),
      slots: slotsSelecionados,
      active: form.active ?? true,
      // `ads.length` repetia posição depois de qualquer exclusão; agora
      // pega o próximo número livre de verdade.
      order: existente?.order ?? proximaOrdem(ads),
      createdAt: existente?.createdAt || new Date().toISOString(),
      createdBy: existente?.createdBy || adminEmail,
    };
    setSalvando(true);
    setErroAoSalvar(null);
    try {
      await setDoc(doc(db, 'advertisements', item.id), stripUndefined(item));
      setIsOpen(false);
      setForm(formVazio());
    } catch (e: any) {
      setErroAoSalvar(`Não foi possível salvar o anúncio: ${e?.message || e}`);
    } finally {
      setSalvando(false);
    }
  }

  async function toggleActive(ad: Advertisement) {
    setFalhaNaAcao(null);
    try {
      await setDoc(doc(db, 'advertisements', ad.id), { active: !ad.active }, { merge: true });
    } catch (e: any) {
      setFalhaNaAcao(`Não foi possível ${ad.active ? 'desativar' : 'ativar'} o anúncio: ${e?.message || e}`);
    }
  }

  async function moverPosicao(ad: Advertisement, delta: number) {
    // Trava enquanto a gravação anterior não voltou. Sem isso, dois
    // cliques rápidos no ↑ recalculavam a troca sobre a mesma lista
    // antiga (o snapshot ainda não tinha chegado) e o segundo clique
    // regravava exatamente as posições do primeiro: o anúncio subia uma
    // casa só e o clique sumia sem explicação.
    if (reordenando) return;
    const ordenados = [...ads].sort(compararOrdem);
    const i = ordenados.findIndex(a => a.id === ad.id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= ordenados.length) return;
    const trocados = [...ordenados];
    [trocados[i], trocados[j]] = [trocados[j], trocados[i]];
    // Renumera a lista inteira (os anúncios antigos podem ter `order`
    // repetido, e aí trocar só dois números não mudaria nada), mas grava
    // apenas os documentos cuja posição realmente mudou — antes, uma seta
    // com 20 anúncios eram 20 gravações faturadas e 20 atualizações
    // disparadas em todos os aparelhos com o app aberto.
    const paraGravar = trocados
      .map((a, pos) => ({ a, pos }))
      .filter(({ a, pos }) => a.order !== pos);
    if (paraGravar.length === 0) return;
    setReordenando(true);
    setFalhaNaAcao(null);
    try {
      await Promise.all(paraGravar.map(({ a, pos }) =>
        setDoc(doc(db, 'advertisements', a.id), { order: pos }, { merge: true })));
    } catch (e: any) {
      setFalhaNaAcao(`Não foi possível mudar a posição (a ordem pode ter ficado pela metade — confira a lista): ${e?.message || e}`);
    } finally {
      setReordenando(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Excluir este anúncio?')) return;
    setFalhaNaAcao(null);
    try {
      await deleteDoc(doc(db, 'advertisements', id));
    } catch (e: any) {
      setFalhaNaAcao(`Não foi possível excluir o anúncio: ${e?.message || e}`);
    }
  }

  const hoje = hojeBR();
  // Mesma ordenação do carrossel (compararOrdem, com desempate): com
  // `order` repetido nos anúncios antigos, uma ordenação sem desempate
  // mostrava ao admin uma sequência diferente da que o usuário vê, e o
  // botão ↑ movia o anúncio errado na primeira reordenação.
  const ordenados = [...ads].sort(compararOrdem);

  return (
    <div className="space-y-3">
      <p className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-3">
        Cada anúncio ativo entra num carrossel no topo das telas que você marcar. Ele troca sozinho a cada
        6 segundos e <strong>para enquanto o usuário está com o mouse em cima</strong> (ou com o dedo, no celular),
        para ninguém clicar no anunciante errado. Aceita texto, banner, GIF, vídeo do YouTube/Vimeo e link de destino.
      </p>
      {erroDeLeitura && <AvisoErroLeitura oQue="os anúncios" erro={erroDeLeitura} />}
      {falhaNaAcao && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">{falhaNaAcao}</p>
      )}
      <div className="flex justify-end">
        <button onClick={abrirNovo} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Anúncio
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {ordenados.map((ad, i) => {
          const noAr = ad.active && dentroDaJanela(ad, hoje);
          const telas = ad.slots ?? AD_SLOT_IDS;
          return (
            <div key={ad.id} className="bg-theme-card rounded-2xl border border-theme p-4 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[10px] font-bold uppercase text-theme-secondary">{ad.type}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${noAr ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                  {!ad.active ? 'Inativo' : noAr ? 'No ar' : 'Fora do período'}
                </span>
              </div>
              {ad.advertiser && <p className="text-[10px] font-bold uppercase text-theme-secondary/70">{ad.advertiser}</p>}
              {ad.imageUrl && <img src={ad.imageUrl} alt="" className="w-full max-h-24 object-cover rounded-xl" />}
              {ad.title && <h3 className="font-bold text-theme-primary">{ad.title}</h3>}
              {ad.text && <p className="text-xs text-theme-secondary line-clamp-3">{ad.text}</p>}
              {ad.linkUrl && <p className="text-xs text-primary truncate">{ad.linkUrl}</p>}
              <div className="flex flex-wrap gap-1 pt-1">
                {telas.map(s => (
                  <span key={s} className="text-[9px] font-bold uppercase bg-theme-secondary text-theme-secondary px-1.5 py-0.5 rounded">
                    {rotuloDoSlot(s)}
                  </span>
                ))}
                {telas.length === 0 && <span className="text-[9px] font-bold uppercase text-red-500">Nenhuma tela marcada</span>}
              </div>
              {(ad.startDate || ad.endDate) && (
                <p className="text-[10px] text-theme-secondary pt-1">
                  Veiculação: {ad.startDate ? formatarDataFonte(ad.startDate) : 'desde já'} até {ad.endDate ? formatarDataFonte(ad.endDate) : 'sem prazo'}
                </p>
              )}
              <div className="flex items-center gap-3 pt-2">
                <button onClick={() => abrirEdicao(ad)} className="text-xs font-semibold text-primary flex items-center gap-1"><Edit3 size={12} /> Editar</button>
                <button onClick={() => toggleActive(ad)} className="text-xs font-semibold text-theme-secondary">{ad.active ? 'Desativar' : 'Ativar'}</button>
                <button onClick={() => moverPosicao(ad, -1)} disabled={i === 0 || reordenando} className="text-xs font-semibold text-theme-secondary disabled:opacity-30" aria-label="Subir">↑</button>
                <button onClick={() => moverPosicao(ad, 1)} disabled={i === ordenados.length - 1 || reordenando} className="text-xs font-semibold text-theme-secondary disabled:opacity-30" aria-label="Descer">↓</button>
                <button onClick={() => handleDelete(ad.id)} className="text-xs font-semibold text-red-500 ml-auto flex items-center gap-1"><Trash2 size={12} /> Excluir</button>
              </div>
            </div>
          );
        })}
        {ads.length === 0 && !erroDeLeitura && <p className="text-sm text-theme-secondary col-span-full text-center py-8">Nenhum anúncio cadastrado ainda.</p>}
      </div>

      {isOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-theme-card rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-theme-primary">{editando ? 'Editar Anúncio' : 'Novo Anúncio'}</h2>
              <button onClick={() => setIsOpen(false)}><X size={20} className="text-theme-secondary" /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Tipo</label>
                <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as AdContentType })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm">
                  {Object.values(AdContentType).map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary">Anunciante (banco, empresa)</label>
                <input value={form.advertiser ?? ''} onChange={e => setForm({ ...form, advertiser: e.target.value })} placeholder="Ex: Banco do Brasil" className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                <p className="text-[10px] text-theme-secondary mt-1">Aparece junto do selo “Publicidade”, para o usuário saber de quem é o anúncio.</p>
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary">Telas onde aparece</label>
                <div className="grid grid-cols-1 gap-1 mt-1">
                  {AD_SLOTS.map(s => (
                    <label key={s.id} className="flex items-start gap-2 text-sm text-theme-primary cursor-pointer">
                      <input
                        type="checkbox"
                        checked={slotsSelecionados.includes(s.id)}
                        onChange={() => alternarSlot(s.id)}
                        className="mt-1"
                      />
                      <span>
                        {s.label}
                        <span className="block text-[10px] text-theme-secondary">{s.descricao}</span>
                      </span>
                    </label>
                  ))}
                </div>
                {slotsSelecionados.length === 0 && (
                  <p className="text-[11px] text-red-500 mt-1">Marque ao menos uma tela — sem isso o anúncio não aparece para ninguém.</p>
                )}
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary">Título</label>
                <input value={form.title ?? ''} onChange={e => setForm({ ...form, title: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Texto</label>
                <textarea value={form.text ?? ''} onChange={e => setForm({ ...form, text: e.target.value })} rows={2} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
              </div>

              {form.type === AdContentType.VIDEO && (
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Link do vídeo (YouTube ou Vimeo)</label>
                  <input value={form.videoUrl ?? ''} onChange={e => setForm({ ...form, videoUrl: e.target.value })} placeholder="https://www.youtube.com/watch?v=..." className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                  {form.videoUrl?.trim() && !urlDeVideoSegura(form.videoUrl) && (
                    <p className="text-[11px] text-red-500 mt-1">Link não aceito. Use um endereço https do YouTube ou do Vimeo — outros domínios são recusados pelo app.</p>
                  )}
                </div>
              )}

              {(form.type === AdContentType.BANNER_IMAGEM || form.type === AdContentType.IMAGEM_LINK || form.type === AdContentType.GIF) && (
                <div className="space-y-2">
                  <div>
                    <label className="text-xs font-semibold text-theme-secondary">
                      {form.type === AdContentType.GIF ? 'Enviar GIF (sem recompressão, até ~650KB)' : 'Enviar imagem (até ~650KB, comprimida automaticamente)'}
                    </label>
                    <input
                      type="file"
                      accept={form.type === AdContentType.GIF ? 'image/gif' : 'image/*'}
                      onChange={handleFileChange}
                      className="w-full text-sm mt-1"
                    />
                    {uploading && <p className="text-[11px] text-theme-secondary mt-1">Processando imagem...</p>}
                    {uploadError && <p className="text-[11px] text-red-500 mt-1">{uploadError}</p>}
                  </div>
                  {/* Com um arquivo já enviado, o campo de endereço fica
                      escondido atrás de um botão explícito. Antes ele
                      aparecia mostrando vazio (porque o valor real era um
                      data URL gigante): digitar uma letra apagava o upload
                      inteiro em silêncio, sem desfazer. */}
                  {form.imageUrl?.startsWith('data:') ? (
                    <div className="bg-theme-secondary rounded-xl p-2 flex items-center justify-between gap-2">
                      <p className="text-[11px] text-theme-secondary">Imagem enviada e guardada no anúncio.</p>
                      <button
                        type="button"
                        onClick={() => setForm(f => ({ ...f, imageUrl: '' }))}
                        className="text-[11px] font-semibold text-red-500 shrink-0"
                      >
                        Remover
                      </button>
                    </div>
                  ) : (
                    <div>
                      <label className="text-xs font-semibold text-theme-secondary">…ou endereço da imagem (https)</label>
                      <input value={form.imageUrl ?? ''} onChange={e => setForm({ ...form, imageUrl: e.target.value })} placeholder="https://.../banner.gif" className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                      <p className="text-[10px] text-theme-secondary mt-1">Use para GIF ou banner grande hospedado fora do app. Só https — endereço http é recusado pelo navegador.</p>
                    </div>
                  )}
                  {form.imageUrl && !uploading && (
                    urlDeImagemSegura(form.imageUrl)
                      ? <img src={form.imageUrl} alt="Pré-visualização" className="w-full max-h-32 object-cover rounded-xl" />
                      : <p className="text-[11px] text-red-500">Endereço de imagem não aceito (só https ou arquivo enviado aqui).</p>
                  )}
                </div>
              )}

              {(form.type === AdContentType.TEXTO_LINK || form.type === AdContentType.IMAGEM_LINK || form.type === AdContentType.BANNER_IMAGEM || form.type === AdContentType.GIF) && (
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Link de destino</label>
                  <input value={form.linkUrl ?? ''} onChange={e => setForm({ ...form, linkUrl: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" placeholder="https://..." />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Começa em (opcional)</label>
                  <input type="date" value={form.startDate ?? ''} onChange={e => setForm({ ...form, startDate: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Termina em (opcional)</label>
                  <input type="date" value={form.endDate ?? ''} onChange={e => setForm({ ...form, endDate: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                </div>
              </div>
              {form.startDate && form.endDate && form.endDate < form.startDate && (
                <p className="text-[11px] text-red-500">A data final é anterior à inicial — o anúncio nunca apareceria.</p>
              )}

              <label className="flex items-center gap-2 text-sm text-theme-primary">
                <input type="checkbox" checked={form.active ?? true} onChange={e => setForm({ ...form, active: e.target.checked })} />
                Ativo
              </label>

              <div className="flex gap-2 pt-2">
                <button type="submit" disabled={!podeSalvar} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60">{salvando ? 'Salvando...' : 'Salvar'}</button>
                <button type="button" onClick={() => setIsOpen(false)} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary">Cancelar</button>
              </div>
              {erroAoSalvar && <p className="text-[11px] text-red-500">{erroAoSalvar}</p>}
              {!temConteudoVisivel && (
                <p className="text-[11px] text-theme-secondary">Preencha ao menos um título, texto, imagem válida ou vídeo válido — senão o anúncio apareceria como um cartão em branco.</p>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Campo de texto em branco precisa virar `undefined` pra ser removido do
// documento por stripUndefined — gravar string vazia faria, por exemplo,
// `endDate: ''` valer como "termina antes de qualquer data" e derrubar o
// anúncio do ar.
function vazioParaUndefined(v: string | undefined | null): string | undefined {
  const s = (v ?? '').trim();
  return s ? s : undefined;
}

// ---------- Avisos de Erro ----------

// Relatos enviados pelos usuários no rodapé de qualquer tela.
// Ordenados do mais novo pro mais velho, com os pendentes separados —
// uma lista misturada de resolvidos e pendentes vira ruído e o admin
// deixa de olhar.
function AvisosDeErroTab(
  { avisos, adminEmail, erroDeLeitura }:
  { avisos: ErrorReport[]; adminEmail: string; erroDeLeitura: string | null },
) {
  const [mostrarResolvidos, setMostrarResolvidos] = useState(false);
  const [falhaNaAcao, setFalhaNaAcao] = useState<string | null>(null);
  const pendentes = avisos.filter(a => !a.resolvido);
  const resolvidos = avisos.filter(a => a.resolvido);
  const lista = mostrarResolvidos ? resolvidos : pendentes;

  // As duas escritas abaixo podem falhar (regra, rede, documento já
  // apagado em outra aba). Sem try/catch a promessa rejeitava sozinha, o
  // React não mostrava nada e o botão parecia simplesmente não
  // funcionar — o pior desfecho possível numa tela cuja função é
  // garantir que nada se perde.
  async function alternarResolvido(aviso: ErrorReport) {
    setFalhaNaAcao(null);
    try {
      await setDoc(doc(db, 'errorReports', aviso.id), stripUndefined({
        ...aviso,
        resolvido: !aviso.resolvido,
        resolvidoEm: !aviso.resolvido ? new Date().toISOString() : undefined,
        resolvidoPor: !aviso.resolvido ? adminEmail : undefined,
      }));
    } catch (e: any) {
      setFalhaNaAcao(`Não consegui salvar a mudança: ${e?.message || e}`);
    }
  }

  async function excluir(id: string) {
    if (!confirm('Excluir este aviso? Isso não pode ser desfeito.')) return;
    setFalhaNaAcao(null);
    try {
      await deleteDoc(doc(db, 'errorReports', id));
    } catch (e: any) {
      setFalhaNaAcao(`Não consegui excluir: ${e?.message || e}`);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-3">
        Avisos enviados pelos usuários no rodapé do app. Cada um traz a tela, a versão e o navegador —
        o suficiente pra reproduzir o problema sem precisar perguntar.
      </p>

      {erroDeLeitura && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">
          <strong>A lista não pôde ser carregada</strong> ({erroDeLeitura}). O que está abaixo pode estar
          incompleto — não trate a tela vazia como "nenhum usuário relatou erro".
        </p>
      )}

      {falhaNaAcao && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">
          {falhaNaAcao}
        </p>
      )}

      <div className="flex gap-1 bg-theme-secondary p-1 rounded-xl">
        <button
          onClick={() => setMostrarResolvidos(false)}
          className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-bold ${!mostrarResolvidos ? 'bg-theme-card text-primary shadow-sm' : 'text-theme-secondary'}`}
        >
          Pendentes ({pendentes.length})
        </button>
        <button
          onClick={() => setMostrarResolvidos(true)}
          className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-bold ${mostrarResolvidos ? 'bg-theme-card text-primary shadow-sm' : 'text-theme-secondary'}`}
        >
          Resolvidos ({resolvidos.length})
        </button>
      </div>

      {lista.length === 0 && !erroDeLeitura && (
        <p className="text-sm text-theme-secondary text-center py-8">
          {mostrarResolvidos ? 'Nenhum aviso resolvido ainda.' : 'Nenhum aviso pendente.'}
        </p>
      )}

      <div className="space-y-2">
        {lista.map(aviso => (
          <div key={aviso.id} className="bg-theme-card rounded-2xl border border-theme p-4 space-y-2">
            <div className="flex items-start justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold uppercase bg-theme-secondary text-theme-secondary px-2 py-0.5 rounded-full">
                  {aviso.tela}
                </span>
                <span className="text-[10px] text-theme-secondary">
                  {aviso.criadoEm ? dataLocal(aviso.criadoEm).toLocaleString('pt-BR') : 'sem data'}
                </span>
              </div>
              <span className="text-[10px] font-bold text-theme-secondary">{aviso.appVersao}</span>
            </div>

            <p className="text-sm text-theme-primary whitespace-pre-line">{aviso.mensagem}</p>

            <div className="text-[10px] text-theme-secondary space-y-0.5">
              <p>
                De: {aviso.email
                  // encodeURIComponent no endereço, não só no assunto: o
                  // campo vem de um documento gravado pelo usuário.
                  // Relatos criados antes da regra que amarra o e-mail à
                  // conta continuam no banco, e um endereço com "?" ou
                  // "&" reescreveria os parâmetros do mailto do admin.
                  // O "@" volta ao literal: a RFC 6068 o espera assim, e
                  // há cliente de e-mail que põe "fulano%40..." no campo
                  // Para: e não consegue responder.
                  ? <a href={`mailto:${encodeURIComponent(aviso.email).replace(/%40/g, '@')}?subject=${encodeURIComponent('Agro Gestão — sobre o seu aviso')}`} className="text-primary underline">{aviso.email}</a>
                  : <span className="italic">conta sem e-mail</span>}
              </p>
              {aviso.userAgent && <p className="truncate" title={aviso.userAgent}>Navegador: {aviso.userAgent}</p>}
              {aviso.resolvido && aviso.resolvidoPor && (
                <p>Resolvido por {aviso.resolvidoPor}{aviso.resolvidoEm ? ` em ${dataLocal(aviso.resolvidoEm).toLocaleString('pt-BR')}` : ''}.</p>
              )}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <button onClick={() => alternarResolvido(aviso)} className="text-xs font-semibold text-[var(--primary)] flex items-center gap-1">
                <CheckCircle2 size={13} /> {aviso.resolvido ? 'Reabrir' : 'Marcar como resolvido'}
              </button>
              <button onClick={() => excluir(aviso.id)} className="text-xs font-semibold text-red-500 ml-auto flex items-center gap-1">
                <Trash2 size={12} /> Excluir
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- Despesas do App ----------

// Fontes ativas — testadas e confirmadas trazendo dado real (não vem de
// nenhuma API, é uma lista fixa documentando o que já foi verificado
// manualmente nas conversas de desenvolvimento).
// A lista fixa de FONTES_ATIVAS foi REMOVIDA daqui. Ela declarava as 10
// fontes como "Ativa" com um selo verde, sempre — e a verificação
// contra a produção em 22/09/2026 mostrou Epagri/Cepa em HTTP 404,
// Datagro em 502, Cooperfeira em 404 e IEA-SP respondendo com a tabela
// estadual vazia. O Painel Admin é justamente onde isso precisa ser
// verdade, então agora a aba consulta /api/sources, que mede cada
// fonte na hora e devolve status, quantidade de cotações e a data que
// a fonte publicou.

// As fontes publicam a data em formatos diferentes (ISO, ISO com hora,
// DD/MM/AAAA). A coluna mostra sempre no formato brasileiro, e diz
// claramente quando a fonte não informa — sem inventar uma data.
function formatarDataFonte(valor: string | null) {
  if (!valor) return <span className="italic">não informada</span>;
  const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  return valor;
}

interface FonteVerificada {
  nome: string; tipo: string; cobertura: string; endpoint: string;
  status: 'ok' | 'sem_dado' | 'indisponivel';
  itens: number | null; dataPublicada: string | null; detalhe: string;
}

function FontesCotacoesTab() {
  const [preparedAdapters, setPreparedAdapters] = useState<{ nome: string; status: string; motivo: string; urlInvestigada: string; proximoPasso: string }[]>([]);
  const [loadingAdapters, setLoadingAdapters] = useState(true);
  const [erroAdapters, setErroAdapters] = useState<string | null>(null);
  const [fontes, setFontes] = useState<FonteVerificada[]>([]);
  const [verificadoEm, setVerificadoEm] = useState<string | null>(null);
  const [verificando, setVerificando] = useState(true);
  const [erroFontes, setErroFontes] = useState<string | null>(null);
  const jaVerificou = useRef(false);

  function verificarFontes() {
    setVerificando(true);
    setErroFontes(null);
    // ?refresh=1: mede de novo em vez de devolver a última medição
    // guardada. A verificação consulta todas as fontes, então só o
    // clique explícito do admin refaz.
    // O servidor só aceita ?refresh=1 de administrador logado (antes
    // qualquer um forçava a raspagem das fontes) — por isso authFetch.
    authFetch(`/api/sources${jaVerificou.current ? '?refresh=1' : ''}`)
      .then(res => res.json())
      .then(json => {
        if (json.error) { setErroFontes(json.error); return; }
        setFontes(json.fontes || []);
        setVerificadoEm(json.verificadoEm || null);
        jaVerificou.current = true;
      })
      .catch(() => setErroFontes('Não foi possível verificar as fontes agora.'))
      .finally(() => setVerificando(false));
  }

  useEffect(() => {
    fetch('/api/adapters-status')
      .then(res => res.json())
      .then(json => { setPreparedAdapters(json.adapters || []); setErroAdapters(null); })
      .catch(() => setErroAdapters('Erro ao carregar a lista de adapters preparados.'))
      .finally(() => setLoadingAdapters(false));
    verificarFontes();
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
          <h2 className="text-lg font-bold text-theme-primary">Fontes de Cotações — verificadas agora</h2>
          <button
            onClick={verificarFontes}
            disabled={verificando}
            className="text-xs font-semibold px-3 py-1 rounded-full border border-theme text-theme-secondary disabled:opacity-50"
          >
            {verificando ? 'Verificando...' : 'Verificar de novo'}
          </button>
        </div>
        <p className="text-xs text-theme-secondary mb-3">
          Cada fonte é consultada de verdade nesta tela — o status abaixo é o que ela respondeu, não uma lista escrita à mão.
          {verificadoEm && ` Última verificação: ${dataLocal(verificadoEm).toLocaleString('pt-BR')}.`}
        </p>
        {erroFontes && <p className="text-xs text-red-600 mb-2">{erroFontes}</p>}
        {verificando && fontes.length === 0 && <p className="text-xs text-theme-secondary">Consultando cada fonte...</p>}
        <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-theme-secondary">
                <th className="text-left p-2.5 text-xs font-bold text-theme-primary">Fonte</th>
                <th className="text-left p-2.5 text-xs font-bold text-theme-primary">Cobertura</th>
                <th className="text-left p-2.5 text-xs font-bold text-theme-primary">Cotações</th>
                <th className="text-left p-2.5 text-xs font-bold text-theme-primary">Publicado em</th>
                <th className="text-left p-2.5 text-xs font-bold text-theme-primary">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-theme">
              {fontes.map((f, i) => (
                <tr key={i}>
                  <td className="p-2.5 text-xs font-semibold text-theme-primary">{f.nome}</td>
                  <td className="p-2.5 text-xs text-theme-secondary">{f.cobertura}</td>
                  <td className="p-2.5 text-xs text-theme-secondary">{f.itens ?? '—'}</td>
                  <td className="p-2.5 text-xs text-theme-secondary whitespace-nowrap">{formatarDataFonte(f.dataPublicada)}</td>
                  <td className="p-2.5 text-xs">
                    <span className={`font-bold px-2 py-0.5 rounded-full ${
                      f.status === 'ok' ? 'bg-green-50 text-green-700'
                        : f.status === 'sem_dado' ? 'bg-amber-50 text-amber-700'
                        : 'bg-red-50 text-red-700'
                    }`} title={f.detalhe}>
                      {f.status === 'ok' ? 'Trazendo dado' : f.status === 'sem_dado' ? 'Sem dado' : 'Indisponível'}
                    </span>
                    <p className="text-[10px] text-theme-secondary mt-0.5">{f.detalhe}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-bold text-theme-primary mb-1">Adapters Preparados — Não Ativos</h2>
        <p className="text-xs text-theme-secondary mb-3">Fontes reais, investigadas de verdade, mas que exigem algo que ainda não temos (JavaScript que não conseguimos executar, ou contrato pago). Nenhuma delas retorna preço até ser ativada.</p>
        {loadingAdapters && <p className="text-xs text-theme-secondary">Carregando...</p>}
        {erroAdapters && <p className="text-xs text-red-600">{erroAdapters}</p>}
        <div className="space-y-2">
          {preparedAdapters.map((a, i) => (
            <div key={i} className="bg-amber-50 border border-amber-200 rounded-2xl p-3">
              <div className="flex items-center justify-between mb-1">
                <p className="text-sm font-bold text-amber-900">{a.nome}</p>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                  {a.status === 'requer_javascript' ? 'Precisa de JS' : 'Precisa de contrato pago'}
                </span>
              </div>
              <p className="text-xs text-amber-800 mb-1">{a.motivo}</p>
              <p className="text-[11px] text-amber-700"><strong>Próximo passo:</strong> {a.proximoPasso}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function DespesasTab({ expenses, erroDeLeitura }: { expenses: AppExpense[]; erroDeLeitura?: string }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<AppExpense>>({});
  const [erroAoSalvar, setErroAoSalvar] = useState<string | null>(null);
  const [falhaNaAcao, setFalhaNaAcao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const item: AppExpense = {
      id: `appexp_${Date.now()}`,
      description: form.description || 'Despesa',
      category: form.category || 'Geral',
      value: form.value || 0,
      date: form.date || hojeISO(),
      createdAt: new Date().toISOString(),
    };
    setSalvando(true);
    setErroAoSalvar(null);
    try {
      await setDoc(doc(db, 'appExpenses', item.id), item);
      setIsOpen(false);
      setForm({});
    } catch (err: any) {
      setErroAoSalvar(`Não foi possível salvar a despesa: ${err?.message || err}`);
    } finally {
      setSalvando(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm('Excluir esta despesa?')) return;
    setFalhaNaAcao(null);
    try {
      await deleteDoc(doc(db, 'appExpenses', id));
    } catch (err: any) {
      setFalhaNaAcao(`Não foi possível excluir a despesa: ${err?.message || err}`);
    }
  }

  const total = expenses.reduce((s, e) => s + e.value, 0);

  return (
    <div className="space-y-3">
      <div className="bg-theme-card rounded-2xl border border-theme p-4">
        <p className="text-xs text-theme-secondary uppercase font-bold">Total registrado</p>
        <p className="text-2xl font-bold text-red-500">{erroDeLeitura ? '—' : brl(total)}</p>
      </div>
      {erroDeLeitura && <AvisoErroLeitura oQue="as despesas" erro={erroDeLeitura} />}
      {falhaNaAcao && (
        <p className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-3">{falhaNaAcao}</p>
      )}

      <div className="flex justify-end">
        <button onClick={() => setIsOpen(true)} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Despesa
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Data</th>
              <th className="text-left p-3">Descrição</th>
              <th className="text-left p-3">Categoria</th>
              <th className="text-left p-3">Valor</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {[...expenses].sort((a, b) => b.date.localeCompare(a.date)).map(e => (
              <tr key={e.id}>
                <td className="p-3 text-theme-secondary">{format(dataLocal(e.date), 'dd/MM/yyyy')}</td>
                <td className="p-3 font-bold text-theme-primary">{e.description}</td>
                <td className="p-3 text-theme-secondary">{e.category}</td>
                <td className="p-3 text-theme-secondary whitespace-nowrap">{brl(e.value)}</td>
                <td className="p-3 text-right"><button onClick={() => handleDelete(e.id)} aria-label="Excluir despesa" className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-red-50"><Trash2 size={14} className="text-red-400" /></button></td>
              </tr>
            ))}
            {expenses.length === 0 && !erroDeLeitura && <tr><td colSpan={5} className="p-6 text-center text-theme-secondary text-sm">Nenhuma despesa registrada ainda.</td></tr>}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-theme-card rounded-2xl w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-theme-primary">Nova Despesa do App</h2>
              <button onClick={() => setIsOpen(false)}><X size={20} className="text-theme-secondary" /></button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Descrição</label>
                <input value={form.description ?? ''} onChange={e => setForm({ ...form, description: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" placeholder="Ex: Hospedagem Cloudflare" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Categoria</label>
                  <input value={form.category ?? ''} onChange={e => setForm({ ...form, category: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" placeholder="Ex: Infraestrutura" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Valor (R$)</label>
                  <input type="number" step="0.01" value={form.value ?? ''} onChange={e => setForm({ ...form, value: Number(e.target.value) })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Data</label>
                <input type="date" value={form.date ?? ''} onChange={e => setForm({ ...form, date: e.target.value })} className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm" />
              </div>
              <div className="flex gap-2 pt-2">
                <button type="submit" disabled={salvando} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60">{salvando ? 'Salvando...' : 'Salvar'}</button>
                <button type="button" onClick={() => setIsOpen(false)} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary">Cancelar</button>
              </div>
              {erroAoSalvar && <p className="text-[11px] text-red-500">{erroAoSalvar}</p>}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
