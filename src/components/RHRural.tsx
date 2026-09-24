/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal } from '../lib/datas';
import React, { useState, useRef } from 'react';
import { Plus, Trash2, X, Users2, CalendarClock, GraduationCap, HardHat, Award } from 'lucide-react';
import { Team, WorkSchedule, Training, PPEItem, Certification } from '../types';
import { format, differenceInCalendarDays } from 'date-fns';
import { DIAS_AVISO_VALIDADE_RH } from '../utils/obligations';

interface Props {
  teams: Team[];
  saveTeam: (t: Team) => Promise<void>;
  deleteTeam: (id: string) => Promise<void>;
  workSchedules: WorkSchedule[];
  saveWorkSchedule: (s: WorkSchedule) => Promise<void>;
  deleteWorkSchedule: (id: string) => Promise<void>;
  trainings: Training[];
  saveTraining: (t: Training) => Promise<void>;
  deleteTraining: (id: string) => Promise<void>;
  ppeItems: PPEItem[];
  savePPEItem: (p: PPEItem) => Promise<void>;
  deletePPEItem: (id: string) => Promise<void>;
  certifications: Certification[];
  saveCertification: (c: Certification) => Promise<void>;
  deleteCertification: (id: string) => Promise<void>;
}

type Tab = 'equipes' | 'escalas' | 'treinamentos' | 'epis' | 'certificacoes';

const TABS: { id: Tab; label: string; icon: typeof Users2 }[] = [
  { id: 'equipes', label: 'Equipes', icon: Users2 },
  { id: 'escalas', label: 'Escalas', icon: CalendarClock },
  { id: 'treinamentos', label: 'Treinamentos', icon: GraduationCap },
  { id: 'epis', label: 'EPIs', icon: HardHat },
  { id: 'certificacoes', label: 'Certificações', icon: Award },
];

export default function RHRural(props: Props) {
  const [tab, setTab] = useState<Tab>('equipes');

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-theme-primary">RH Rural</h1>
        <p className="text-sm text-theme-secondary">Equipes, escalas, treinamentos, EPIs e certificações. (Pagamentos continuam na tela "Funcionários".)</p>
      </div>

      <div className="flex gap-1 bg-theme-secondary p-1 rounded-xl overflow-x-auto scrollbar-hide [&>*]:shrink-0">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
              tab === t.id ? 'bg-theme-card text-[var(--primary)] shadow-sm' : 'text-theme-secondary'
            }`}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'equipes' && <EquipesTab items={props.teams} onSave={props.saveTeam} onDelete={props.deleteTeam} />}
      {tab === 'escalas' && <EscalasTab items={props.workSchedules} teams={props.teams} onSave={props.saveWorkSchedule} onDelete={props.deleteWorkSchedule} />}
      {tab === 'treinamentos' && <TreinamentosTab items={props.trainings} onSave={props.saveTraining} onDelete={props.deleteTraining} />}
      {tab === 'epis' && <EpisTab items={props.ppeItems} onSave={props.savePPEItem} onDelete={props.deletePPEItem} />}
      {tab === 'certificacoes' && <CertificacoesTab items={props.certifications} onSave={props.saveCertification} onDelete={props.deleteCertification} />}
    </div>
  );
}

function EquipesTab({ items, onSave, onDelete }: { items: Team[]; onSave: (t: Team) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<Team>>({});
  const { salvando, erro, salvar, limparErro } = useSalvar();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: Team = { id: `team_${Date.now()}`, name: form.name || 'Equipe', memberNames: form.memberNames, notes: form.notes, createdAt: new Date().toISOString() };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({}); limparErro(); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Equipe
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {items.map((t) => (
          <div key={t.id} className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
            <h3 className="font-bold text-theme-primary">{t.name}</h3>
            {t.memberNames && <p className="text-xs text-theme-secondary mt-1">{t.memberNames}</p>}
            <button onClick={() => confirm('Excluir?') && onDelete(t.id)} className="text-xs font-semibold text-red-400 mt-2 flex items-center gap-1"><Trash2 size={12} /> Excluir</button>
          </div>
        ))}
        {items.length === 0 && <p className="text-sm text-theme-secondary col-span-full text-center py-8">Nenhuma equipe cadastrada ainda.</p>}
      </div>
      {isOpen && (
        <Modal title="Nova Equipe" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Nome da equipe"><input value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} className={inputCls} /></Field>
            <Field label="Integrantes (nomes, separados por vírgula)"><input value={form.memberNames ?? ''} onChange={e => setForm({ ...form, memberNames: e.target.value })} className={inputCls} /></Field>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

function EscalasTab({ items, teams, onSave, onDelete }: { items: WorkSchedule[]; teams: Team[]; onSave: (s: WorkSchedule) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<WorkSchedule>>({});
  const { salvando, erro, salvar, limparErro } = useSalvar();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: WorkSchedule = {
      id: `sched_${Date.now()}`, employeeName: form.employeeName, teamId: form.teamId,
      daysOfWeek: form.daysOfWeek, startTime: form.startTime, endTime: form.endTime,
      notes: form.notes, createdAt: new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  function teamName(id?: string) { return teams.find(t => t.id === id)?.name ?? '—'; }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({}); limparErro(); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Escala
        </button>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr><th className="text-left p-3">Funcionário</th><th className="text-left p-3">Equipe</th><th className="text-left p-3">Dias</th><th className="text-left p-3">Horário</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {items.map((s) => (
              <tr key={s.id}>
                <td className="p-3 font-bold text-theme-primary">{s.employeeName || '—'}</td>
                <td className="p-3 text-theme-secondary">{teamName(s.teamId)}</td>
                <td className="p-3 text-theme-secondary">{s.daysOfWeek || '—'}</td>
                <td className="p-3 text-theme-secondary">{s.startTime && s.endTime ? `${s.startTime} - ${s.endTime}` : '—'}</td>
                <td className="p-3 text-right"><button onClick={() => confirm('Excluir?') && onDelete(s.id)}><Trash2 size={14} className="text-red-400" /></button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-theme-secondary text-sm">Nenhuma escala cadastrada ainda.</td></tr>}
          </tbody>
        </table>
      </div>
      {isOpen && (
        <Modal title="Nova Escala" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Funcionário"><input value={form.employeeName ?? ''} onChange={e => setForm({ ...form, employeeName: e.target.value })} className={inputCls} /></Field>
            <Field label="Equipe">
              <select value={form.teamId ?? ''} onChange={e => setForm({ ...form, teamId: e.target.value || undefined })} className={inputCls}>
                <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhuma</option>
                {teams.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Dias da semana"><input value={form.daysOfWeek ?? ''} onChange={e => setForm({ ...form, daysOfWeek: e.target.value })} className={inputCls} placeholder="Ex: Segunda a Sexta" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Início"><input type="time" value={form.startTime ?? ''} onChange={e => setForm({ ...form, startTime: e.target.value })} className={inputCls} /></Field>
              <Field label="Fim"><input type="time" value={form.endTime ?? ''} onChange={e => setForm({ ...form, endTime: e.target.value })} className={inputCls} /></Field>
            </div>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

function TreinamentosTab({ items, onSave, onDelete }: { items: Training[]; onSave: (t: Training) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<Training>>({});
  const { salvando, erro, salvar, limparErro } = useSalvar();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: Training = { id: `train_${Date.now()}`, employeeName: form.employeeName, title: form.title || 'Treinamento', date: form.date, provider: form.provider, notes: form.notes, createdAt: new Date().toISOString() };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({ date: format(new Date(), 'yyyy-MM-dd') }); limparErro(); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Treinamento
        </button>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr><th className="text-left p-3">Data</th><th className="text-left p-3">Funcionário</th><th className="text-left p-3">Treinamento</th><th className="text-left p-3">Fornecedor</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {items.map((t) => (
              <tr key={t.id}>
                <td className="p-3 text-theme-secondary">{t.date ? format(dataLocal(t.date), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3 text-theme-secondary">{t.employeeName || '—'}</td>
                <td className="p-3 font-bold text-theme-primary">{t.title}</td>
                <td className="p-3 text-theme-secondary">{t.provider || '—'}</td>
                <td className="p-3 text-right"><button onClick={() => confirm('Excluir?') && onDelete(t.id)}><Trash2 size={14} className="text-red-400" /></button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-theme-secondary text-sm">Nenhum treinamento cadastrado ainda.</td></tr>}
          </tbody>
        </table>
      </div>
      {isOpen && (
        <Modal title="Novo Treinamento" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Funcionário"><input value={form.employeeName ?? ''} onChange={e => setForm({ ...form, employeeName: e.target.value })} className={inputCls} /></Field>
            <Field label="Título do treinamento"><input value={form.title ?? ''} onChange={e => setForm({ ...form, title: e.target.value })} className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data"><input type="date" value={form.date ?? ''} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} /></Field>
              <Field label="Fornecedor/Instrutor"><input value={form.provider ?? ''} onChange={e => setForm({ ...form, provider: e.target.value })} className={inputCls} /></Field>
            </div>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

function EpisTab({ items, onSave, onDelete }: { items: PPEItem[]; onSave: (p: PPEItem) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<PPEItem>>({});
  const { salvando, erro, salvar, limparErro } = useSalvar();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: PPEItem = { id: `ppe_${Date.now()}`, employeeName: form.employeeName, itemName: form.itemName || 'EPI', deliveryDate: form.deliveryDate, expirationDate: form.expirationDate, notes: form.notes, createdAt: new Date().toISOString() };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({ deliveryDate: format(new Date(), 'yyyy-MM-dd') }); limparErro(); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo EPI
        </button>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr><th className="text-left p-3">Funcionário</th><th className="text-left p-3">Item</th><th className="text-left p-3">Entrega</th><th className="text-left p-3">Validade</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {items.map((p) => (
              <tr key={p.id}>
                <td className="p-3 text-theme-secondary">{p.employeeName || '—'}</td>
                <td className="p-3 font-bold text-theme-primary">{p.itemName}</td>
                <td className="p-3 text-theme-secondary">{p.deliveryDate ? format(dataLocal(p.deliveryDate), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3 text-theme-secondary"><Validade date={p.expirationDate} /></td>
                <td className="p-3 text-right"><button onClick={() => confirm('Excluir?') && onDelete(p.id)}><Trash2 size={14} className="text-red-400" /></button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-theme-secondary text-sm">Nenhum EPI cadastrado ainda.</td></tr>}
          </tbody>
        </table>
      </div>
      {isOpen && (
        <Modal title="Novo EPI" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Funcionário"><input value={form.employeeName ?? ''} onChange={e => setForm({ ...form, employeeName: e.target.value })} className={inputCls} /></Field>
            <Field label="Item (ex: Bota, Luva, Óculos)"><input value={form.itemName ?? ''} onChange={e => setForm({ ...form, itemName: e.target.value })} className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data de entrega"><input type="date" value={form.deliveryDate ?? ''} onChange={e => setForm({ ...form, deliveryDate: e.target.value })} className={inputCls} /></Field>
              <Field label="Validade"><input type="date" value={form.expirationDate ?? ''} onChange={e => setForm({ ...form, expirationDate: e.target.value })} className={inputCls} /></Field>
            </div>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

function CertificacoesTab({ items, onSave, onDelete }: { items: Certification[]; onSave: (c: Certification) => Promise<void>; onDelete: (id: string) => Promise<void> }) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<Certification>>({});
  const { salvando, erro, salvar, limparErro } = useSalvar();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: Certification = { id: `cert_${Date.now()}`, employeeName: form.employeeName, name: form.name || 'Certificação', issueDate: form.issueDate, expirationDate: form.expirationDate, notes: form.notes, createdAt: new Date().toISOString() };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({}); limparErro(); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Certificação
        </button>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr><th className="text-left p-3">Funcionário</th><th className="text-left p-3">Certificação</th><th className="text-left p-3">Emissão</th><th className="text-left p-3">Validade</th><th className="p-3"></th></tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {items.map((c) => (
              <tr key={c.id}>
                <td className="p-3 text-theme-secondary">{c.employeeName || '—'}</td>
                <td className="p-3 font-bold text-theme-primary">{c.name}</td>
                <td className="p-3 text-theme-secondary">{c.issueDate ? format(dataLocal(c.issueDate), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3 text-theme-secondary"><Validade date={c.expirationDate} /></td>
                <td className="p-3 text-right"><button onClick={() => confirm('Excluir?') && onDelete(c.id)}><Trash2 size={14} className="text-red-400" /></button></td>
              </tr>
            ))}
            {items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-theme-secondary text-sm">Nenhuma certificação cadastrada ainda.</td></tr>}
          </tbody>
        </table>
      </div>
      {isOpen && (
        <Modal title="Nova Certificação" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Funcionário"><input value={form.employeeName ?? ''} onChange={e => setForm({ ...form, employeeName: e.target.value })} className={inputCls} /></Field>
            <Field label="Nome da certificação"><input value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} className={inputCls} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data de emissão"><input type="date" value={form.issueDate ?? ''} onChange={e => setForm({ ...form, issueDate: e.target.value })} className={inputCls} /></Field>
              <Field label="Validade"><input type="date" value={form.expirationDate ?? ''} onChange={e => setForm({ ...form, expirationDate: e.target.value })} className={inputCls} /></Field>
            </div>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

const inputCls = "w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary placeholder:text-theme-secondary";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs font-semibold text-theme-secondary">{label}</label>
      {children}
    </div>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div className="bg-theme-card rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto shadow-theme">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-theme-primary">{title}</h2>
          <button onClick={onClose}><X size={20} className="text-theme-secondary" /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// Validade de EPI/certificação com aviso: vencido ou vencendo em até 30 dias.
function Validade({ date }: { date?: string }) {
  if (!date) return <>—</>;
  const venc = dataLocal(date);
  const dias = differenceInCalendarDays(venc, new Date());
  const texto = format(venc, 'dd/MM/yyyy');
  if (dias < 0) {
    return <span className="whitespace-nowrap">{texto} <span className="ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-300">Vencido</span></span>;
  }
  if (dias <= DIAS_AVISO_VALIDADE_RH) {
    return <span className="whitespace-nowrap">{texto} <span className="ml-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">{dias === 0 ? 'Vence hoje' : `Vence em ${dias} dia(s)`}</span></span>;
  }
  return <>{texto}</>;
}

// O erro do Firestore chega como JSON técnico; mostra uma frase clara.
function mensagemErroSalvar(err: unknown): string {
  const txt = err instanceof Error ? err.message : String(err ?? '');
  // Conta com acesso só de consulta: a mensagem do app já diz o motivo.
  if (/somente para consulta/i.test(txt)) return txt;
  if (/permission|insufficient/i.test(txt)) return 'Não foi possível salvar: o servidor recusou a gravação (sem permissão).';
  if (/offline|unavailable|network|failed to fetch|deadline/i.test(txt)) return 'Não foi possível salvar: sem conexão com o servidor. Confira a internet e tente de novo.';
  return 'Não foi possível salvar. Tente de novo.';
}

// Trava contra clique duplo + erro visível: o formulário só fecha se salvou.
function useSalvar() {
  const trava = useRef(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function salvar(acao: () => Promise<void>, aoSalvar: () => void) {
    if (trava.current) return;
    trava.current = true;
    setSalvando(true);
    setErro(null);
    try {
      await acao();
      aoSalvar();
    } catch (err) {
      setErro(mensagemErroSalvar(err));
    } finally {
      trava.current = false;
      setSalvando(false);
    }
  }
  return { salvando, erro, salvar, limparErro: () => setErro(null) };
}

function SubmitRow({ onCancel, salvando = false, erro = null }: { onCancel: () => void; salvando?: boolean; erro?: string | null }) {
  return (
    <>
      {erro && (
        <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-2">{erro}</p>
      )}
      <div className="flex gap-2 pt-2">
        <button type="submit" disabled={salvando} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60">{salvando ? 'Salvando...' : 'Salvar'}</button>
        <button type="button" onClick={onCancel} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary bg-theme-card text-theme-primary">Cancelar</button>
      </div>
    </>
  );
}
