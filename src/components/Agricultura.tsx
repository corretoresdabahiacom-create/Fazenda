/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal, hojeISO } from '../lib/datas';
import React, { useState, useEffect, useRef } from 'react';
import { Plus, Trash2, X, Sprout, CalendarRange, NotebookPen, Bug, Droplets, AlertTriangle, Syringe } from 'lucide-react';
import {
  Talhao, TalhaoStatus, AreaUnit,
  CropPlan, Cultura, CropPlanStatus,
  FieldLogEntry, FieldLogType,
  PestRecord, PestType, InfestationLevel,
  IrrigationRecord, IrrigationMethod,
  Property,
  ScheduledSpray, SprayStatus,
} from '../types';
import { format } from 'date-fns';
import { fetchWeatherSnapshot, WeatherSnapshot } from '../lib/weatherRules';

interface Props {
  talhoes: Talhao[];
  saveTalhao: (t: Talhao) => Promise<void>;
  deleteTalhao: (id: string) => Promise<void>;
  cropPlans: CropPlan[];
  saveCropPlan: (c: CropPlan) => Promise<void>;
  deleteCropPlan: (id: string) => Promise<void>;
  fieldLogEntries: FieldLogEntry[];
  saveFieldLogEntry: (e: FieldLogEntry) => Promise<void>;
  deleteFieldLogEntry: (id: string) => Promise<void>;
  pestRecords: PestRecord[];
  savePestRecord: (r: PestRecord) => Promise<void>;
  deletePestRecord: (id: string) => Promise<void>;
  irrigationRecords: IrrigationRecord[];
  saveIrrigationRecord: (r: IrrigationRecord) => Promise<void>;
  deleteIrrigationRecord: (id: string) => Promise<void>;
  scheduledSprays: ScheduledSpray[];
  saveScheduledSpray: (s: ScheduledSpray) => Promise<void>;
  deleteScheduledSpray: (id: string) => Promise<void>;
  activeProperty?: Property | null;
}

type Tab = 'talhoes' | 'planejamento' | 'caderno' | 'pragas' | 'pulverizacao' | 'irrigacao';

const TABS: { id: Tab; label: string; icon: typeof Sprout }[] = [
  { id: 'talhoes', label: 'Talhões', icon: Sprout },
  { id: 'planejamento', label: 'Planejamento Agrícola', icon: CalendarRange },
  { id: 'caderno', label: 'Caderno de Campo', icon: NotebookPen },
  { id: 'pragas', label: 'Manejo de Pragas', icon: Bug },
  { id: 'pulverizacao', label: 'Pulverização Programada', icon: Syringe },
  { id: 'irrigacao', label: 'Irrigação', icon: Droplets },
];

export default function Agricultura(props: Props) {
  const [tab, setTab] = useState<Tab>('talhoes');

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-bold text-theme-primary">Agricultura</h1>
        <p className="text-sm text-theme-secondary">Talhões, planejamento, caderno de campo, pragas e irrigação.</p>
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

      {tab === 'talhoes' && (
        <TalhoesTab talhoes={props.talhoes} onSave={props.saveTalhao} onDelete={props.deleteTalhao} />
      )}
      {tab === 'planejamento' && (
        <PlanejamentoTab
          cropPlans={props.cropPlans}
          talhoes={props.talhoes}
          onSave={props.saveCropPlan}
          onDelete={props.deleteCropPlan}
        />
      )}
      {tab === 'caderno' && (
        <CadernoTab
          entries={props.fieldLogEntries}
          talhoes={props.talhoes}
          onSave={props.saveFieldLogEntry}
          onDelete={props.deleteFieldLogEntry}
          activeProperty={props.activeProperty}
        />
      )}
      {tab === 'pragas' && (
        <PragasTab
          records={props.pestRecords}
          talhoes={props.talhoes}
          onSave={props.savePestRecord}
          onDelete={props.deletePestRecord}
        />
      )}
      {tab === 'pulverizacao' && (
        <PulverizacaoTab
          sprays={props.scheduledSprays}
          talhoes={props.talhoes}
          activeProperty={props.activeProperty}
          onSave={props.saveScheduledSpray}
          onDelete={props.deleteScheduledSpray}
        />
      )}
      {tab === 'irrigacao' && (
        <IrrigacaoTab
          records={props.irrigationRecords}
          talhoes={props.talhoes}
          onSave={props.saveIrrigationRecord}
          onDelete={props.deleteIrrigationRecord}
        />
      )}
    </div>
  );
}

// ---------- Talhões ----------

function TalhoesTab({ talhoes, onSave, onDelete }: {
  talhoes: Talhao[];
  onSave: (t: Talhao) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Talhao | null>(null);
  const [form, setForm] = useState<Partial<Talhao>>({ status: TalhaoStatus.ATIVO, areaUnit: AreaUnit.HECTARE });
  const { salvando, erro, salvar, limparErro } = useSalvar();

  function openNew() {
    setEditing(null);
    setForm({ status: TalhaoStatus.ATIVO, areaUnit: AreaUnit.HECTARE });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(t: Talhao) {
    setEditing(t);
    setForm(t);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: Talhao = {
      ...(editing || {}), // mantém campos que o formulário não mostra (ex.: propriedade)
      id: editing?.id ?? `talhao_${Date.now()}`,
      name: form.name || `Talhão ${talhoes.length + 1}`,
      area: form.area,
      areaUnit: form.areaUnit,
      currentCrop: form.currentCrop,
      status: form.status ?? TalhaoStatus.ATIVO,
      soilType: form.soilType,
      notes: form.notes || undefined,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Talhão
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {talhoes.map((t) => (
          <div key={t.id} className="bg-theme-card rounded-2xl border border-theme p-4 space-y-1 shadow-theme text-theme-primary">
            <div className="flex items-start justify-between">
              <h3 className="font-bold text-theme-primary">{t.name}</h3>
              <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-theme-secondary text-theme-secondary">{t.status}</span>
            </div>
            {t.currentCrop && <p className="text-sm text-theme-secondary">Cultura atual: {t.currentCrop}</p>}
            {t.area != null && <p className="text-xs text-theme-secondary">{t.area} {t.areaUnit ?? AreaUnit.HECTARE}</p>}
            {t.soilType && <p className="text-xs text-theme-secondary">Solo: {t.soilType}</p>}
            <div className="flex gap-2 pt-2">
              <button onClick={() => openEdit(t)} className="text-xs font-semibold text-theme-secondary">Editar</button>
              <button onClick={() => confirm('Excluir?') && onDelete(t.id)} className="text-xs font-semibold text-red-400 ml-auto flex items-center gap-1"><Trash2 size={12} /> Excluir</button>
            </div>
          </div>
        ))}
        {talhoes.length === 0 && (
          <p className="text-sm text-theme-secondary col-span-full text-center py-8">Nenhum talhão cadastrado ainda.</p>
        )}
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Talhão' : 'Novo Talhão'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Nome">
              <input value={form.name ?? ''} onChange={e => setForm({ ...form, name: e.target.value })} className={inputCls} placeholder={`Talhão ${talhoes.length + 1}`} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Área">
                <input type="number" step="0.01" value={form.area ?? ''} onChange={e => setForm({ ...form, area: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
              <Field label="Unidade">
                <select value={form.areaUnit ?? AreaUnit.HECTARE} onChange={e => setForm({ ...form, areaUnit: e.target.value as AreaUnit })} className={inputCls}>
                  {Object.values(AreaUnit).map(u => <option key={u} value={u} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{u}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Cultura atual">
              <input value={form.currentCrop ?? ''} onChange={e => setForm({ ...form, currentCrop: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Status">
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as TalhaoStatus })} className={inputCls}>
                {Object.values(TalhaoStatus).map(s => <option key={s} value={s} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{s}</option>)}
              </select>
            </Field>
            <Field label="Tipo de solo">
              <input value={form.soilType ?? ''} onChange={e => setForm({ ...form, soilType: e.target.value })} className={inputCls} />
            </Field>
            <NotesField value={form.notes} onChange={notes => setForm({ ...form, notes })} />
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Planejamento Agrícola ----------

function PlanejamentoTab({ cropPlans, talhoes, onSave, onDelete }: {
  cropPlans: CropPlan[];
  talhoes: Talhao[];
  onSave: (c: CropPlan) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<CropPlan | null>(null);
  const [form, setForm] = useState<Partial<CropPlan>>({ cultura: Cultura.SOJA, status: CropPlanStatus.PLANEJADO });
  const { salvando, erro, salvar, limparErro } = useSalvar();

  function openNew() {
    setEditing(null);
    setForm({ cultura: Cultura.SOJA, status: CropPlanStatus.PLANEJADO });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(c: CropPlan) {
    setEditing(c);
    setForm(c);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: CropPlan = {
      ...(editing || {}),
      id: editing?.id ?? `plan_${Date.now()}`,
      talhaoId: form.talhaoId,
      cultura: form.cultura ?? Cultura.SOJA,
      safra: form.safra,
      plantingDateEstimate: form.plantingDateEstimate,
      harvestDateEstimate: form.harvestDateEstimate,
      areaPlanejada: form.areaPlanejada,
      status: form.status ?? CropPlanStatus.PLANEJADO,
      notes: form.notes || undefined,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  function talhaoName(id?: string) {
    return talhoes.find(t => t.id === id)?.name ?? '—';
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Planejamento
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Cultura</th>
              <th className="text-left p-3">Talhão</th>
              <th className="text-left p-3">Safra</th>
              <th className="text-left p-3">Plantio previsto</th>
              <th className="text-left p-3">Colheita prevista</th>
              <th className="text-left p-3">Status</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {cropPlans.map((c) => (
              <tr key={c.id}>
                <td className="p-3 font-bold text-theme-primary">{c.cultura}</td>
                <td className="p-3 text-theme-secondary">{talhaoName(c.talhaoId)}</td>
                <td className="p-3 text-theme-secondary">{c.safra || '—'}</td>
                <td className="p-3 text-theme-secondary">{c.plantingDateEstimate ? format(dataLocal(c.plantingDateEstimate), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3 text-theme-secondary">{c.harvestDateEstimate ? format(dataLocal(c.harvestDateEstimate), 'dd/MM/yyyy') : '—'}</td>
                <td className="p-3"><span className="text-[10px] font-bold px-2 py-1 rounded-full bg-theme-secondary text-theme-secondary">{c.status}</span></td>
                <td className="p-3 text-right whitespace-nowrap"><RowActions onEdit={() => openEdit(c)} onDelete={() => confirm('Excluir?') && onDelete(c.id)} /></td>
              </tr>
            ))}
            {cropPlans.length === 0 && (
              <tr><td colSpan={7} className="p-6 text-center text-theme-secondary text-sm">Nenhum planejamento cadastrado ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Planejamento Agrícola' : 'Novo Planejamento Agrícola'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Cultura">
              <select value={form.cultura} onChange={e => setForm({ ...form, cultura: e.target.value as Cultura })} className={inputCls}>
                {Object.values(Cultura).map(c => <option key={c} value={c} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{c}</option>)}
              </select>
            </Field>
            <Field label="Talhão">
              <select value={form.talhaoId ?? ''} onChange={e => setForm({ ...form, talhaoId: e.target.value || undefined })} className={inputCls}>
                <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhum específico</option>
                {talhoes.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Safra">
              <input value={form.safra ?? ''} onChange={e => setForm({ ...form, safra: e.target.value })} className={inputCls} placeholder="Ex: 2026/2027" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Plantio previsto">
                <input type="date" value={form.plantingDateEstimate ?? ''} onChange={e => setForm({ ...form, plantingDateEstimate: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Colheita prevista">
                <input type="date" value={form.harvestDateEstimate ?? ''} onChange={e => setForm({ ...form, harvestDateEstimate: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <Field label="Área planejada">
              <input type="number" step="0.01" value={form.areaPlanejada ?? ''} onChange={e => setForm({ ...form, areaPlanejada: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
            </Field>
            <Field label="Status">
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as CropPlanStatus })} className={inputCls}>
                {Object.values(CropPlanStatus).map(s => <option key={s} value={s} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{s}</option>)}
              </select>
            </Field>
            <NotesField value={form.notes} onChange={notes => setForm({ ...form, notes })} />
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Caderno de Campo ----------

function CadernoTab({ entries, talhoes, onSave, onDelete, activeProperty }: {
  entries: FieldLogEntry[];
  talhoes: Talhao[];
  onSave: (e: FieldLogEntry) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  activeProperty?: Property | null;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<FieldLogEntry | null>(null);
  const [form, setForm] = useState<Partial<FieldLogEntry>>({ type: FieldLogType.PLANTIO });
  const { salvando, erro, salvar, limparErro } = useSalvar();
  const [weatherWarning, setWeatherWarning] = useState<WeatherSnapshot | null>(null);
  const [checkingWeather, setCheckingWeather] = useState(false);

  // Tipos de registro onde o clima do dia realmente importa — pulverização,
  // aplicação foliar e controle de pragas ficam prejudicados ou perigosos
  // com chuva forte ou vento forte. Isso é só um AVISO: nunca impede o
  // usuário de salvar, como já foi pedido antes para todos os formulários.
  const weatherSensitiveTypes = [FieldLogType.PULVERIZACAO, FieldLogType.APLICACAO_FOLIAR, FieldLogType.CONTROLE_PRAGAS];

  useEffect(() => {
    // O aviso é a previsão de HOJE: só faz sentido para registro de hoje
    // (editar um registro antigo mostrava o clima de hoje nele).
    if (!isOpen || !form.type || !weatherSensitiveTypes.includes(form.type) || !activeProperty?.location
        || (form.date && form.date !== hojeISO())) {
      setWeatherWarning(null);
      return;
    }
    setCheckingWeather(true);
    // Resposta que chega depois de trocar a data/tipo é descartada.
    let cancelado = false;
    fetchWeatherSnapshot(activeProperty.location.lat, activeProperty.location.lng)
      .then(r => { if (!cancelado) setWeatherWarning(r); })
      .catch(() => { if (!cancelado) setWeatherWarning(null); })
      .finally(() => { if (!cancelado) setCheckingWeather(false); });
    return () => { cancelado = true; setCheckingWeather(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, form.type, form.date, activeProperty?.location?.lat, activeProperty?.location?.lng]);

  const relevantAlerts = weatherWarning?.alerts.filter(
    a => a.type === 'chuva_pulverizacao' || a.type === 'vento_aplicacao_aerea',
  ) ?? [];

  function openNew() {
    setEditing(null);
    setForm({ type: FieldLogType.PLANTIO, date: format(new Date(), 'yyyy-MM-dd') });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(entry: FieldLogEntry) {
    setEditing(entry);
    setForm(entry);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: FieldLogEntry = {
      ...(editing || {}),
      id: editing?.id ?? `log_${Date.now()}`,
      talhaoId: form.talhaoId,
      type: form.type ?? FieldLogType.PLANTIO,
      date: form.date || format(new Date(), 'yyyy-MM-dd'),
      responsavel: form.responsavel,
      product: form.product,
      quantity: form.quantity,
      gpsLat: form.gpsLat,
      gpsLng: form.gpsLng,
      notes: form.notes || undefined,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  function useMyLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => setForm(f => ({ ...f, gpsLat: pos.coords.latitude, gpsLng: pos.coords.longitude })),
      () => { /* silencioso: GPS é só um extra, não bloqueia o registro */ },
    );
  }

  function talhaoName(id?: string) {
    return talhoes.find(t => t.id === id)?.name ?? '—';
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Registro
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Data</th>
              <th className="text-left p-3">Tipo</th>
              <th className="text-left p-3">Talhão</th>
              <th className="text-left p-3">Responsável</th>
              <th className="text-left p-3">Produto</th>
              <th className="text-left p-3">GPS</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {[...entries].sort((a, b) => b.date.localeCompare(a.date)).map((e) => (
              <tr key={e.id}>
                <td className="p-3 text-theme-secondary">{format(dataLocal(e.date), 'dd/MM/yyyy')}</td>
                <td className="p-3 font-bold text-theme-primary">{e.type}</td>
                <td className="p-3 text-theme-secondary">{talhaoName(e.talhaoId)}</td>
                <td className="p-3 text-theme-secondary">{e.responsavel || '—'}</td>
                <td className="p-3 text-theme-secondary">{e.product || '—'}{e.quantity ? ` (${e.quantity})` : ''}</td>
                <td className="p-3 text-theme-secondary text-xs">{e.gpsLat != null ? `${e.gpsLat.toFixed(4)}, ${e.gpsLng!.toFixed(4)}` : '—'}</td>
                <td className="p-3 text-right whitespace-nowrap"><RowActions onEdit={() => openEdit(e)} onDelete={() => confirm('Excluir?') && onDelete(e.id)} /></td>
              </tr>
            ))}
            {entries.length === 0 && (
              <tr><td colSpan={7} className="p-6 text-center text-theme-secondary text-sm">Nenhum registro no caderno de campo ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Registro de Campo' : 'Novo Registro de Campo'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Tipo">
              <select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as FieldLogType })} className={inputCls}>
                {Object.values(FieldLogType).map(t => <option key={t} value={t} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t}</option>)}
              </select>
            </Field>

            {checkingWeather && (
              <p className="text-xs text-theme-secondary">Checando o clima de hoje para esse tipo de atividade...</p>
            )}
            {relevantAlerts.map((a) => (
              <div key={a.type} className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{a.title}</p>
                  <p className="text-xs text-amber-600">{a.message} Você ainda pode registrar normalmente — é só um alerta.</p>
                </div>
              </div>
            ))}

            <div className="grid grid-cols-2 gap-3">
              <Field label="Data">
                <input type="date" value={form.date ?? ''} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Talhão">
                <select value={form.talhaoId ?? ''} onChange={e => setForm({ ...form, talhaoId: e.target.value || undefined })} className={inputCls}>
                  <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhum específico</option>
                  {talhoes.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Responsável">
              <input value={form.responsavel ?? ''} onChange={e => setForm({ ...form, responsavel: e.target.value })} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Produto/Insumo">
                <input value={form.product ?? ''} onChange={e => setForm({ ...form, product: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Quantidade">
                <input value={form.quantity ?? ''} onChange={e => setForm({ ...form, quantity: e.target.value })} className={inputCls} placeholder="Ex: 20L, 5 sacas" />
              </Field>
            </div>
            <div>
              <button type="button" onClick={useMyLocation} className="text-xs font-semibold text-[var(--primary)] underline">
                Usar minha localização atual (GPS)
              </button>
              {form.gpsLat != null && (
                <p className="text-xs text-theme-secondary mt-1">{form.gpsLat.toFixed(5)}, {form.gpsLng!.toFixed(5)}</p>
              )}
            </div>
            <NotesField value={form.notes} onChange={notes => setForm({ ...form, notes })} />
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Manejo de Pragas ----------

function PragasTab({ records, talhoes, onSave, onDelete }: {
  records: PestRecord[];
  talhoes: Talhao[];
  onSave: (r: PestRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<PestRecord | null>(null);
  const [form, setForm] = useState<Partial<PestRecord>>({ pestType: PestType.LAGARTA, infestationLevel: InfestationLevel.BAIXO });
  const { salvando, erro, salvar, limparErro } = useSalvar();

  function openNew() {
    setEditing(null);
    setForm({ pestType: PestType.LAGARTA, infestationLevel: InfestationLevel.BAIXO, date: format(new Date(), 'yyyy-MM-dd') });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(r: PestRecord) {
    setEditing(r);
    setForm(r);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: PestRecord = {
      ...(editing || {}),
      id: editing?.id ?? `pest_${Date.now()}`,
      talhaoId: form.talhaoId,
      pestType: form.pestType ?? PestType.LAGARTA,
      date: form.date || format(new Date(), 'yyyy-MM-dd'),
      infestationLevel: form.infestationLevel ?? InfestationLevel.BAIXO,
      affectedArea: form.affectedArea,
      controlAction: form.controlAction,
      notes: form.notes || undefined,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  function talhaoName(id?: string) {
    return talhoes.find(t => t.id === id)?.name ?? '—';
  }

  const levelColor: Record<string, string> = {
    [InfestationLevel.BAIXO]: 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300',
    [InfestationLevel.MEDIO]: 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300',
    [InfestationLevel.ALTO]: 'bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300',
    [InfestationLevel.CRITICO]: 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300',
  };

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Registro
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Data</th>
              <th className="text-left p-3">Praga</th>
              <th className="text-left p-3">Talhão</th>
              <th className="text-left p-3">Nível</th>
              <th className="text-left p-3">Ação de controle</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {[...records].sort((a, b) => b.date.localeCompare(a.date)).map((r) => (
              <tr key={r.id}>
                <td className="p-3 text-theme-secondary">{format(dataLocal(r.date), 'dd/MM/yyyy')}</td>
                <td className="p-3 font-bold text-theme-primary">{r.pestType}</td>
                <td className="p-3 text-theme-secondary">{talhaoName(r.talhaoId)}</td>
                <td className="p-3"><span className={`text-[10px] font-bold px-2 py-1 rounded-full ${levelColor[r.infestationLevel]}`}>{r.infestationLevel}</span></td>
                <td className="p-3 text-theme-secondary">{r.controlAction || '—'}</td>
                <td className="p-3 text-right whitespace-nowrap"><RowActions onEdit={() => openEdit(r)} onDelete={() => confirm('Excluir?') && onDelete(r.id)} /></td>
              </tr>
            ))}
            {records.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-theme-secondary text-sm">Nenhum registro de pragas ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Registro de Praga' : 'Novo Registro de Praga'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Tipo de praga">
              <select value={form.pestType} onChange={e => setForm({ ...form, pestType: e.target.value as PestType })} className={inputCls}>
                {Object.values(PestType).map(p => <option key={p} value={p} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{p}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data">
                <input type="date" value={form.date ?? ''} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Talhão">
                <select value={form.talhaoId ?? ''} onChange={e => setForm({ ...form, talhaoId: e.target.value || undefined })} className={inputCls}>
                  <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhum específico</option>
                  {talhoes.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Nível de infestação">
              <select value={form.infestationLevel} onChange={e => setForm({ ...form, infestationLevel: e.target.value as InfestationLevel })} className={inputCls}>
                {Object.values(InfestationLevel).map(l => <option key={l} value={l} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{l}</option>)}
              </select>
            </Field>
            <Field label="Área afetada">
              <input type="number" step="0.01" value={form.affectedArea ?? ''} onChange={e => setForm({ ...form, affectedArea: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
            </Field>
            <Field label="Ação de controle">
              <input value={form.controlAction ?? ''} onChange={e => setForm({ ...form, controlAction: e.target.value })} className={inputCls} />
            </Field>
            <NotesField value={form.notes} onChange={notes => setForm({ ...form, notes })} />
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- Irrigação ----------

// ---------- Pulverização Programada ----------

function PulverizacaoTab({ sprays, talhoes, activeProperty, onSave, onDelete }: {
  sprays: ScheduledSpray[];
  talhoes: Talhao[];
  activeProperty?: Property | null;
  onSave: (s: ScheduledSpray) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<ScheduledSpray | null>(null);
  const [form, setForm] = useState<Partial<ScheduledSpray>>({ status: SprayStatus.PROGRAMADA });
  const [weatherWarning, setWeatherWarning] = useState<WeatherSnapshot | null>(null);
  const { salvando, erro, salvar, limparErro } = useSalvar();

  // O aviso de clima só faz sentido pra data de HOJE — a previsão que
  // consultamos aqui é a do dia atual, não uma previsão de longo prazo
  // pra datas futuras distantes.
  const isScheduledForToday = form.scheduledDate === format(new Date(), 'yyyy-MM-dd');

  useEffect(() => {
    if (!isOpen || !isScheduledForToday || !activeProperty?.location) {
      setWeatherWarning(null);
      return;
    }
    fetchWeatherSnapshot(activeProperty.location.lat, activeProperty.location.lng)
      .then(setWeatherWarning)
      .catch(() => setWeatherWarning(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isScheduledForToday, activeProperty?.location?.lat, activeProperty?.location?.lng]);

  const relevantAlerts = weatherWarning?.alerts.filter(
    a => a.type === 'chuva_pulverizacao' || a.type === 'vento_aplicacao_aerea',
  ) ?? [];

  function openNew() {
    setEditing(null);
    setForm({ status: SprayStatus.PROGRAMADA, scheduledDate: format(new Date(), 'yyyy-MM-dd') });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(s: ScheduledSpray) {
    setEditing(s);
    setForm(s);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: ScheduledSpray = {
      ...(editing || {}),
      id: editing?.id ?? `spray_${Date.now()}`,
      talhaoId: form.talhaoId,
      scheduledDate: form.scheduledDate || format(new Date(), 'yyyy-MM-dd'),
      product: form.product,
      target: form.target,
      dosage: form.dosage,
      sprayVolumePerHa: form.sprayVolumePerHa,
      equipment: form.equipment,
      preHarvestIntervalDays: form.preHarvestIntervalDays,
      reentryIntervalHours: form.reentryIntervalHours,
      hasAgronomicPrescription: form.hasAgronomicPrescription,
      status: form.status ?? SprayStatus.PROGRAMADA,
      notes: form.notes,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  const statusColor: Record<string, string> = {
    [SprayStatus.PROGRAMADA]: 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300',
    [SprayStatus.REALIZADA]: 'bg-green-50 dark:bg-green-950/30 text-green-700 dark:text-green-300',
    [SprayStatus.ADIADA]: 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300',
    [SprayStatus.CANCELADA]: 'bg-theme-secondary text-theme-secondary',
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-theme-secondary bg-theme-secondary rounded-xl p-3">
        Planeje aplicações com antecedência, com os parâmetros que a receita agronômica normalmente exige: dose,
        taxa de aplicação, carência antes da colheita e intervalo de reentrada de pessoas na área.
      </p>
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Nova Pulverização Programada
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[...sprays].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)).map((s) => {
          const talhao = talhoes.find(t => t.id === s.talhaoId);
          return (
            <div key={s.id} className="bg-theme-card rounded-2xl border border-theme p-4 space-y-1 shadow-theme text-theme-primary">
              <div className="flex items-start justify-between">
                <h3 className="font-bold text-theme-primary">{s.product || 'Produto não informado'}</h3>
                <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${statusColor[s.status]}`}>{s.status}</span>
              </div>
              <p className="text-xs text-theme-secondary">{format(dataLocal(s.scheduledDate), 'dd/MM/yyyy')}{talhao ? ` — ${talhao.name}` : ''}</p>
              {s.target && <p className="text-xs text-theme-secondary">Alvo: {s.target}</p>}
              {s.dosage && <p className="text-xs text-theme-secondary">Dose: {s.dosage}{s.sprayVolumePerHa ? ` | ${s.sprayVolumePerHa} L/ha` : ''}</p>}
              {(s.preHarvestIntervalDays || s.reentryIntervalHours) && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  {s.preHarvestIntervalDays ? `Carência: ${s.preHarvestIntervalDays}d` : ''}
                  {s.preHarvestIntervalDays && s.reentryIntervalHours ? ' | ' : ''}
                  {s.reentryIntervalHours ? `Reentrada: ${s.reentryIntervalHours}h` : ''}
                </p>
              )}
              <div className="flex gap-2 pt-2">
                <button onClick={() => openEdit(s)} className="text-xs font-semibold text-theme-secondary">Editar</button>
                <button onClick={() => confirm('Excluir?') && onDelete(s.id)} className="text-xs font-semibold text-red-400 ml-auto flex items-center gap-1"><Trash2 size={12} /> Excluir</button>
              </div>
            </div>
          );
        })}
        {sprays.length === 0 && (
          <p className="text-sm text-theme-secondary col-span-full text-center py-8">Nenhuma pulverização programada ainda.</p>
        )}
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Pulverização' : 'Nova Pulverização Programada'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Talhão">
                <select value={form.talhaoId ?? ''} onChange={e => setForm({ ...form, talhaoId: e.target.value || undefined })} className={inputCls}>
                  <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Selecione</option>
                  {talhoes.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
                </select>
              </Field>
              <Field label="Data programada">
                <input type="date" value={form.scheduledDate ?? ''} onChange={e => setForm({ ...form, scheduledDate: e.target.value })} className={inputCls} />
              </Field>
            </div>

            {isScheduledForToday && relevantAlerts.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 flex gap-2">
                <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-800 dark:text-amber-300">
                  {relevantAlerts.map((a, i) => <p key={i}>{a.message}</p>)}
                  <p className="italic mt-1">Aviso apenas — você pode salvar mesmo assim.</p>
                </div>
              </div>
            )}

            <Field label="Produto (defensivo)">
              <input value={form.product ?? ''} onChange={e => setForm({ ...form, product: e.target.value })} className={inputCls} placeholder="Nome comercial do produto" />
            </Field>
            <Field label="Alvo (praga, doença ou erva daninha)">
              <input value={form.target ?? ''} onChange={e => setForm({ ...form, target: e.target.value })} className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Dose recomendada">
                <input value={form.dosage ?? ''} onChange={e => setForm({ ...form, dosage: e.target.value })} className={inputCls} placeholder="Ex: 2 L/ha" />
              </Field>
              <Field label="Taxa de aplicação (L calda/ha)">
                <input type="number" value={form.sprayVolumePerHa ?? ''} onChange={e => setForm({ ...form, sprayVolumePerHa: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
            </div>
            <Field label="Equipamento">
              <input value={form.equipment ?? ''} onChange={e => setForm({ ...form, equipment: e.target.value })} className={inputCls} placeholder="Ex: pulverizador de barra, costal, drone, aéreo" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Carência antes da colheita (dias)">
                <input type="number" value={form.preHarvestIntervalDays ?? ''} onChange={e => setForm({ ...form, preHarvestIntervalDays: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
              <Field label="Intervalo de reentrada (horas)">
                <input type="number" value={form.reentryIntervalHours ?? ''} onChange={e => setForm({ ...form, reentryIntervalHours: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
            </div>
            <label className="flex items-center gap-2 text-xs text-theme-secondary">
              <input type="checkbox" checked={form.hasAgronomicPrescription ?? false} onChange={e => setForm({ ...form, hasAgronomicPrescription: e.target.checked })} />
              Há receituário agronômico assinado por profissional habilitado
            </label>
            <Field label="Status">
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as SprayStatus })} className={inputCls}>
                {Object.values(SprayStatus).map(s => <option key={s} value={s} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{s}</option>)}
              </select>
            </Field>
            <Field label="Observações">
              <textarea value={form.notes ?? ''} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} className={inputCls} />
            </Field>
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
    </div>
  );
}

function IrrigacaoTab({ records, talhoes, onSave, onDelete }: {
  records: IrrigationRecord[];
  talhoes: Talhao[];
  onSave: (r: IrrigationRecord) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<IrrigationRecord | null>(null);
  const [form, setForm] = useState<Partial<IrrigationRecord>>({ method: IrrigationMethod.ASPERSAO });
  const { salvando, erro, salvar, limparErro } = useSalvar();

  function openNew() {
    setEditing(null);
    setForm({ method: IrrigationMethod.ASPERSAO, date: format(new Date(), 'yyyy-MM-dd') });
    limparErro();
    setIsOpen(true);
  }

  function openEdit(r: IrrigationRecord) {
    setEditing(r);
    setForm(r);
    limparErro();
    setIsOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const item: IrrigationRecord = {
      ...(editing || {}),
      id: editing?.id ?? `irrig_${Date.now()}`,
      talhaoId: form.talhaoId,
      method: form.method ?? IrrigationMethod.ASPERSAO,
      date: form.date || format(new Date(), 'yyyy-MM-dd'),
      durationHours: form.durationHours,
      waterVolume: form.waterVolume,
      notes: form.notes || undefined,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await salvar(() => onSave(item), () => setIsOpen(false));
  }

  function talhaoName(id?: string) {
    return talhoes.find(t => t.id === id)?.name ?? '—';
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <button onClick={openNew} className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm">
          <Plus size={18} /> Novo Registro
        </button>
      </div>

      <div className="bg-theme-card rounded-2xl border border-theme overflow-hidden overflow-x-auto shadow-theme text-theme-primary">
        <table className="w-full text-sm">
          <thead className="bg-theme-secondary text-theme-secondary text-xs uppercase">
            <tr>
              <th className="text-left p-3">Data</th>
              <th className="text-left p-3">Método</th>
              <th className="text-left p-3">Talhão</th>
              <th className="text-left p-3">Duração</th>
              <th className="text-left p-3">Volume de água</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-theme">
            {[...records].sort((a, b) => b.date.localeCompare(a.date)).map((r) => (
              <tr key={r.id}>
                <td className="p-3 text-theme-secondary">{format(dataLocal(r.date), 'dd/MM/yyyy')}</td>
                <td className="p-3 font-bold text-theme-primary">{r.method}</td>
                <td className="p-3 text-theme-secondary">{talhaoName(r.talhaoId)}</td>
                <td className="p-3 text-theme-secondary">{r.durationHours != null ? `${r.durationHours}h` : '—'}</td>
                <td className="p-3 text-theme-secondary">{r.waterVolume != null ? `${r.waterVolume} L` : '—'}</td>
                <td className="p-3 text-right whitespace-nowrap"><RowActions onEdit={() => openEdit(r)} onDelete={() => confirm('Excluir?') && onDelete(r.id)} /></td>
              </tr>
            ))}
            {records.length === 0 && (
              <tr><td colSpan={6} className="p-6 text-center text-theme-secondary text-sm">Nenhum registro de irrigação ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isOpen && (
        <Modal title={editing ? 'Editar Registro de Irrigação' : 'Novo Registro de Irrigação'} onClose={() => setIsOpen(false)}>
          <form onSubmit={handleSubmit} className="space-y-3">
            <Field label="Método">
              <select value={form.method} onChange={e => setForm({ ...form, method: e.target.value as IrrigationMethod })} className={inputCls}>
                {Object.values(IrrigationMethod).map(m => <option key={m} value={m} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{m}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Data">
                <input type="date" value={form.date ?? ''} onChange={e => setForm({ ...form, date: e.target.value })} className={inputCls} />
              </Field>
              <Field label="Talhão">
                <select value={form.talhaoId ?? ''} onChange={e => setForm({ ...form, talhaoId: e.target.value || undefined })} className={inputCls}>
                  <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Nenhum específico</option>
                  {talhoes.map(t => <option key={t.id} value={t.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t.name}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Duração (horas)">
                <input type="number" step="0.1" value={form.durationHours ?? ''} onChange={e => setForm({ ...form, durationHours: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
              <Field label="Volume de água (L)">
                <input type="number" step="1" value={form.waterVolume ?? ''} onChange={e => setForm({ ...form, waterVolume: e.target.value ? Number(e.target.value) : undefined })} className={inputCls} />
              </Field>
            </div>
            <NotesField value={form.notes} onChange={notes => setForm({ ...form, notes })} />
            <SubmitRow onCancel={() => setIsOpen(false)} salvando={salvando} erro={erro} />
          </form>
        </Modal>
      )}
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

function NotesField({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <Field label="Observações">
      <textarea value={value ?? ''} onChange={e => onChange(e.target.value)} rows={2} className={inputCls} />
    </Field>
  );
}

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <span className="inline-flex items-center gap-3">
      <button type="button" onClick={onEdit} className="text-xs font-semibold text-theme-secondary">Editar</button>
      <button type="button" onClick={onDelete} title="Excluir"><Trash2 size={14} className="text-red-400" /></button>
    </span>
  );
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
