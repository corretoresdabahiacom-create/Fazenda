/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal, hojeISO } from '../lib/datas';
import React, { useState } from 'react';
import { Plus, Trash2, X, ArrowDownCircle, ArrowUpCircle, Tags, TrendingUp, Pencil, CheckCircle2 } from 'lucide-react';
import {
  AccountPayable, AccountReceivable, AccountStatus,
  CostCenter, CostCenterType,
} from '../types';
import { format } from 'date-fns';

interface Props {
  accountsPayable: AccountPayable[];
  saveAccountPayable: (a: AccountPayable) => Promise<void>;
  deleteAccountPayable: (id: string) => Promise<void>;
  accountsReceivable: AccountReceivable[];
  saveAccountReceivable: (a: AccountReceivable) => Promise<void>;
  deleteAccountReceivable: (id: string) => Promise<void>;
  costCenters: CostCenter[];
  saveCostCenter: (c: CostCenter) => Promise<void>;
  deleteCostCenter: (id: string) => Promise<void>;
}

type Tab = 'pagar' | 'receber' | 'centros' | 'fluxo';

const TABS: { id: Tab; label: string; icon: typeof ArrowDownCircle }[] = [
  { id: 'pagar', label: 'Contas a Pagar', icon: ArrowDownCircle },
  { id: 'receber', label: 'Contas a Receber', icon: ArrowUpCircle },
  { id: 'centros', label: 'Centros de Custo', icon: Tags },
  { id: 'fluxo', label: 'Fluxo de Caixa', icon: TrendingUp },
];

// Conta paga/recebida = status "Pago". Pendente com vencimento passado é
// mostrada como atrasada mesmo que ninguém tenha mudado o status.
const quitada = (i: { status: AccountStatus }) => i.status === AccountStatus.PAGO;
function statusExibido(i: { status: AccountStatus; dueDate?: string }, hoje: string): AccountStatus {
  if (quitada(i)) return AccountStatus.PAGO;
  if (i.status === AccountStatus.ATRASADO || (i.dueDate && i.dueDate < hoje)) return AccountStatus.ATRASADO;
  return AccountStatus.PENDENTE;
}
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const statusColor: Record<string, string> = {
  [AccountStatus.PENDENTE]: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
  [AccountStatus.PAGO]: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300',
  [AccountStatus.ATRASADO]: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300',
};

export default function Financeiro(props: Props) {
  const [tab, setTab] = useState<Tab>('pagar');

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-theme-primary">Financeiro</h1>
        <p className="text-sm text-theme-secondary">Contas a pagar, contas a receber, centros de custo e fluxo de caixa.</p>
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

      {tab === 'pagar' && (
        <ContasTab
          kind="pagar"
          items={props.accountsPayable}
          costCenters={props.costCenters}
          onSave={props.saveAccountPayable}
          onDelete={props.deleteAccountPayable}
        />
      )}
      {tab === 'receber' && (
        <ContasTab
          kind="receber"
          items={props.accountsReceivable}
          costCenters={props.costCenters}
          onSave={props.saveAccountReceivable}
          onDelete={props.deleteAccountReceivable}
        />
      )}
      {tab === 'centros' && (
        <CentrosTab costCenters={props.costCenters} onSave={props.saveCostCenter} onDelete={props.deleteCostCenter} />
      )}
      {tab === 'fluxo' && (
        <FluxoTab payable={props.accountsPayable} receivable={props.accountsReceivable} />
      )}
    </div>
  );
}

// ---------- Contas a Pagar / Receber (componente compartilhado) ----------

function ContasTab({ kind, items, costCenters, onSave, onDelete }: {
  kind: 'pagar' | 'receber';
  items: (AccountPayable | AccountReceivable)[];
  costCenters: CostCenter[];
  onSave: (a: any) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editando, setEditando] = useState<AccountPayable | AccountReceivable | null>(null);
  const [form, setForm] = useState<any>({ status: AccountStatus.PENDENTE });
  const dateLabel = kind === 'pagar' ? 'Vencimento' : 'Previsão de recebimento';
  const campoQuitacao = kind === 'pagar' ? 'paidDate' : 'receivedDate';
  const rotuloQuitado = kind === 'pagar' ? 'Pago' : 'Recebido';
  const hoje = hojeISO();

  function openNew() {
    setEditando(null);
    setForm({ status: AccountStatus.PENDENTE, dueDate: hoje });
    setIsOpen(true);
  }

  function abrirEdicao(i: AccountPayable | AccountReceivable) {
    setEditando(i);
    setForm({ ...i, [campoQuitacao]: (i as any)[campoQuitacao] || '' });
    setIsOpen(true);
  }

  // Data de pagamento/recebimento: preenchida quando vira "Pago" e
  // apagada se voltar a pendente.
  function comQuitacao(item: any, status: AccountStatus, data?: string) {
    if (status === AccountStatus.PAGO) return { ...item, status, [campoQuitacao]: data || item[campoQuitacao] || hoje };
    const { [campoQuitacao]: _descartada, ...resto } = item;
    return { ...resto, status };
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const base = {
      ...(editando || {}),
      id: editando?.id ?? `${kind === 'pagar' ? 'ap' : 'ar'}_${Date.now()}`,
      description: form.description || (kind === 'pagar' ? 'Conta a pagar' : 'Conta a receber'),
      dueDate: form.dueDate,
      value: form.value,
      costCenterId: form.costCenterId,
      notes: form.notes,
      createdAt: editando?.createdAt ?? new Date().toISOString(),
    };
    // "Atrasado" não é mais escolhido à mão (é calculado pelo vencimento):
    // conta antiga marcada assim volta a "Pendente" ao ser salva.
    const status = form.status === AccountStatus.PAGO ? AccountStatus.PAGO : AccountStatus.PENDENTE;
    await onSave(comQuitacao(base, status, form[campoQuitacao] || undefined));
    setIsOpen(false);
    setEditando(null);
  }

  async function marcarQuitada(i: AccountPayable | AccountReceivable) {
    await onSave(comQuitacao({ ...i }, AccountStatus.PAGO, hoje));
  }

  function costCenterName(id?: string) {
    return costCenters.find(c => c.id === id)?.name ?? '—';
  }

  // "A pagar/receber" = só o que está em aberto (antes somava também o
  // que já tinha sido pago).
  const emAberto = items.filter(i => !quitada(i));
  const totalAberto = emAberto.reduce((sum, i) => sum + (i.value ?? 0), 0);
  const atrasadas = emAberto.filter(i => statusExibido(i, hoje) === AccountStatus.ATRASADO);
  const totalAtrasado = atrasadas.reduce((sum, i) => sum + (i.value ?? 0), 0);
  const totalQuitado = items.filter(quitada).reduce((sum, i) => sum + (i.value ?? 0), 0);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
          <p className="text-xs text-theme-secondary uppercase font-bold">Em aberto {kind === 'pagar' ? '(a pagar)' : '(a receber)'}</p>
          <p className="text-2xl font-bold text-theme-primary">{brl(totalAberto)}</p>
          <p className="text-[10px] text-theme-secondary">{emAberto.length} conta(s)</p>
        </div>
        <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
          <p className="text-xs text-theme-secondary uppercase font-bold">Atrasadas</p>
          <p className={`text-2xl font-bold ${atrasadas.length ? 'text-red-500' : 'text-theme-primary'}`}>{brl(totalAtrasado)}</p>
          <p className="text-[10px] text-theme-secondary">{atrasadas.length} conta(s) com vencimento passado</p>
        </div>
        <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
          <p className="text-xs text-theme-secondary uppercase font-bold">Já {rotuloQuitado.toLowerCase()}</p>
          <p className="text-2xl font-bold text-green-600">{brl(totalQuitado)}</p>
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Conta
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">{dateLabel}</th>
              <th className="text-left p-3">Descrição</th>
              <th className="text-left p-3">Centro de custo</th>
              <th className="text-left p-3">Valor</th>
              <th className="text-left p-3">Status</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {[...items].sort((a, b) => (b.dueDate || '').localeCompare(a.dueDate || '')).map((i) => (
              <tr key={i.id}>
                <td className="p-3 text-theme-secondary">{i.dueDate ? format(dataLocal(i.dueDate), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3 font-bold text-theme-primary">{i.description}</td>
                <td className="p-3 text-theme-secondary">{costCenterName(i.costCenterId)}</td>
                <td className="p-3 text-theme-secondary">{i.value != null ? brl(i.value) : '—'}</td>
                <td className="p-3">
                  {(() => {
                    const st = statusExibido(i, hoje);
                    const data = (i as any)[campoQuitacao] as string | undefined;
                    return (
                      <span className={`text-[10px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${statusColor[st]}`}>
                        {st === AccountStatus.PAGO ? `${rotuloQuitado}${data ? ' ' + format(dataLocal(data), 'dd/MM/yy') : ''}` : st}
                      </span>
                    );
                  })()}
                </td>
                <td className="p-3 text-right whitespace-nowrap">
                  {!quitada(i) && (
                    <button onClick={() => marcarQuitada(i)} title={`Marcar como ${rotuloQuitado.toLowerCase()} hoje`} className="mr-3 align-middle">
                      <CheckCircle2 size={15} className="text-green-600" />
                    </button>
                  )}
                  <button onClick={() => abrirEdicao(i)} title="Editar" className="mr-3 align-middle"><Pencil size={14} className="text-theme-secondary" /></button>
                  <button onClick={() => confirm('Excluir?') && onDelete(i.id)} title="Excluir" className="align-middle"><Trash2 size={14} className="text-red-400" /></button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-theme-secondary text-sm">Nenhuma conta cadastrada ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <Modal title={editando ? 'Editar conta' : `Nova conta a ${kind}`} onClose={() => { setIsOpen(false); setEditando(null); }}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Descrição">
              <input value={form.description ?? ''} onChange={e => setForm({ ...form, description: e.target.value })} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={dateLabel}>
                <input type="date" value={form.dueDate ?? ''} onChange={e => setForm({ ...form, dueDate: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Valor (R$)">
                <input type="number" step="0.01" value={form.value ?? ''} onChange={e => setForm({ ...form, value: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
            </div>
            <Field label="Centro de custo">
              <select value={form.costCenterId ?? ''} onChange={e => setForm({ ...form, costCenterId: e.target.value || undefined })} className={inputCls}>
                <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhum</option>
                {costCenters.map(c => <option key={c.id} value={c.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Situação">
              <select value={form.status === AccountStatus.PAGO ? AccountStatus.PAGO : AccountStatus.PENDENTE} onChange={e => setForm({ ...form, status: e.target.value as AccountStatus })} className={inputCls}>
                <option value={AccountStatus.PENDENTE} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Em aberto (fica "Atrasado" sozinho depois do vencimento)</option>
                <option value={AccountStatus.PAGO} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{rotuloQuitado}</option>
              </select>
            </Field>
            {form.status === AccountStatus.PAGO && (
              <Field label={`Data em que foi ${rotuloQuitado.toLowerCase()}`}>
                <input type="date" value={form[campoQuitacao] || ''} onChange={e => setForm({ ...form, [campoQuitacao]: e.target.value })} className={inputCls} />
              </Field>
            )}
            <SubmitRow onCancel={() => { setIsOpen(false); setEditando(null); }} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Centros de Custo ----------

function CentrosTab({ costCenters, onSave, onDelete }: {
  costCenters: CostCenter[];
  onSave: (c: CostCenter) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<Partial<CostCenter>>({ type: CostCenterType.GERAL });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: CostCenter = {
      id: `cc_${Date.now()}`,
      name: form.name || 'Centro de custo',
      type: form.type ?? CostCenterType.GERAL,
      linkedRef: form.linkedRef,
      createdAt: new Date().toISOString(),
    };
    await onSave(item);
    setIsOpen(false);
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={() => { setForm({ type: CostCenterType.GERAL }); setIsOpen(true); }} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Centro de Custo
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {costCenters.map((c) => (
          <div key={c.id} className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
            <span className="text-[10px] font-bold uppercase text-theme-secondary">{c.type}</span>
            <h3 className="font-bold text-theme-primary">{c.name}</h3>
            {c.linkedRef && <p className="text-xs text-theme-secondary">{c.linkedRef}</p>}
            <button onClick={() => confirm('Excluir?') && onDelete(c.id)} className="text-xs font-semibold text-red-400 mt-2 flex items-center gap-1"><Trash2 size={12} /> Excluir</button>
          </div>
        ))}
        {costCenters.length === 0 && (
          <p className="text-sm text-theme-secondary col-span-full text-center py-8">Nenhum centro de custo cadastrado ainda.</p>
        )}
      </div>

      {isOpen && (
        <Modal title="Novo Centro de Custo" onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Nome">
              <input value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder="Ex: Safra Soja 2026/27, Lote Confinamento A" />
            </Field>
            <Field label="Tipo">
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as CostCenterType })} className={inputCls}>
                {Object.values(CostCenterType).map(t => <option key={t} value={t} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t}</option>)}
              </select>
            </Field>
            <Field label="Referência vinculada (opcional)">
              <input value={form.linkedRef ?? ''} onChange={e => setForm({ ...form, linkedRef: e.target.value })} className={inputCls} placeholder="Nome da safra ou do lote" />
            </Field>
            <SubmitRow onCancel={() => setIsOpen(false)} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Fluxo de Caixa ----------

function FluxoTab({ payable, receivable }: { payable: AccountPayable[]; receivable: AccountReceivable[] }) {
  const soma = (l: { value?: number }[]) => l.reduce((s, i) => s + (i.value ?? 0), 0);
  const totalPagar = soma(payable.filter(i => !quitada(i)));
  const totalReceber = soma(receivable.filter(i => !quitada(i)));
  const saldo = totalReceber - totalPagar;
  const realizado = soma(receivable.filter(quitada)) - soma(payable.filter(quitada));

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
        <p className="text-xs text-theme-secondary uppercase font-bold">A receber (em aberto)</p>
        <p className="text-2xl font-bold text-green-600">{brl(totalReceber)}</p>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
        <p className="text-xs text-theme-secondary uppercase font-bold">A pagar (em aberto)</p>
        <p className="text-2xl font-bold text-red-500">{brl(totalPagar)}</p>
      </div>
      <div className="bg-theme-card rounded-2xl border border-theme p-4 shadow-theme text-theme-primary">
        <p className="text-xs text-theme-secondary uppercase font-bold">Saldo projetado (em aberto)</p>
        <p className={`text-2xl font-bold ${saldo >= 0 ? 'text-green-600' : 'text-red-500'}`}>{brl(saldo)}</p>
        <p className="text-[10px] text-theme-secondary">Já realizado (recebido − pago): {brl(realizado)}</p>
      </div>
      <p className="text-xs text-theme-secondary col-span-full">
        Projeção = contas a receber em aberto menos contas a pagar em aberto, de qualquer data. O realizado soma só as contas marcadas como pagas/recebidas. Não é um extrato bancário.
      </p>
    </div>
  );
}

// ---------- Shared UI helpers ----------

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

function SubmitRow({ onCancel }: { onCancel: () => void }) {
  return (
    <div className="flex gap-2 pt-2">
      <button type="submit" className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm">Salvar</button>
      <button type="button" onClick={onCancel} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary bg-theme-card text-theme-primary">Cancelar</button>
    </div>
  );
}
