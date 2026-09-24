/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useFirebase } from '../contexts/FirebaseContext';
import React, { useRef, useState } from 'react';
import { Plus, Edit3, Trash2, X, MapPinned, Ruler, Leaf, ShieldCheck, FileText } from 'lucide-react';
import { Property, PropertyType, AreaUnit } from '../types';

interface Props {
  properties: Property[];
  activePropertyId: string | null;
  onSetActive: (id: string) => void;
  onSave: (property: Property) => Promise<void>;
  onDelete: (id: string, moverParaId?: string) => Promise<void>;
  contarRegistros: (id: string) => number;
}

const emptyForm: Partial<Property> = {
  name: '',
  type: PropertyType.FAZENDA,
  areaUnit: AreaUnit.HECTARE,
  areaTotal: undefined,
  areaProdutiva: undefined,
  areaPreservada: undefined,
  reservaLegal: undefined,
  car: '',
  partnerName: '',
};

// Texto digitado → número ("-20,55" ou "-20.55"). '' = não informado.
function lerCoordenada(texto: string): number | null | 'invalido' {
  const t = texto.trim().replace(',', '.');
  if (!t) return null;
  if (!/^[-+]?\d+(\.\d+)?$/.test(t)) return 'invalido';
  return Number(t);
}

// Latitude -90..90, longitude -180..180. Devolve a localização, undefined
// (nenhuma) ou a mensagem de erro para mostrar no formulário.
function validarLocalizacaoManual(latTexto: string, lngTexto: string): { lat: number; lng: number } | undefined | string {
  const lat = lerCoordenada(latTexto);
  const lng = lerCoordenada(lngTexto);
  if (lat === null && lng === null) return undefined;
  if (lat === null || lng === null) return 'Preencha latitude e longitude (ou deixe as duas em branco).';
  if (lat === 'invalido' || lng === 'invalido') return 'Use só números na latitude e na longitude (ex.: -20,5512).';
  if (lat < -90 || lat > 90) return 'Latitude precisa estar entre -90 e 90.';
  if (lng < -180 || lng > 180) return 'Longitude precisa estar entre -180 e 180.';
  return { lat, lng };
}

const coordTexto = (v?: number) => (v == null ? '' : String(v));

export default function Properties({ properties, activePropertyId, onSetActive, onSave, onDelete, contarRegistros }: Props) {
  // Demonstração não separa dados por propriedade: sem "Usar esta"/"Ativa".
  const { isDemoMode } = useFirebase();
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Property | null>(null);
  const [formData, setFormData] = useState<Partial<Property>>(emptyForm);
  // Localização digitada à mão (quando o GPS não está disponível).
  const [latTexto, setLatTexto] = useState('');
  const [lngTexto, setLngTexto] = useState('');
  const [erroForm, setErroForm] = useState<string | null>(null);
  const [avisoGps, setAvisoGps] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const travaSalvar = useRef(false);

  function abrirForm(p: Property | null) {
    setEditing(p);
    setFormData(p ?? emptyForm);
    setLatTexto(coordTexto(p?.location?.lat));
    setLngTexto(coordTexto(p?.location?.lng));
    setErroForm(null);
    setAvisoGps(null);
    setIsFormOpen(true);
  }

  function openNew() {
    abrirForm(null);
  }

  function openEdit(p: Property) {
    abrirForm(p);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.name || !formData.type) return;
    if (travaSalvar.current) return;
    const location = validarLocalizacaoManual(latTexto, lngTexto);
    if (typeof location === 'string') {
      setErroForm(location);
      return;
    }
    const property: Property = {
      // Mantém o que o formulário não edita (mapa e ocorrências do mapa).
      ...(editing || {}),
      id: editing?.id ?? `prop_${Date.now()}`,
      name: formData.name!,
      type: formData.type as PropertyType,
      areaUnit: formData.areaUnit,
      areaTotal: formData.areaTotal,
      areaProdutiva: formData.areaProdutiva,
      areaPreservada: formData.areaPreservada,
      reservaLegal: formData.reservaLegal,
      car: formData.car,
      partnerName: formData.partnerName,
      location,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    travaSalvar.current = true;
    setSalvando(true);
    setErroForm(null);
    try {
      await onSave(property);
      setIsFormOpen(false);
    } catch (err) {
      setErroForm(err instanceof Error && !err.message.startsWith('{') ? err.message : 'Não foi possível salvar a propriedade. Tente de novo.');
    } finally {
      travaSalvar.current = false;
      setSalvando(false);
    }
  }

  async function handleDelete(id: string) {
    const outras = properties.filter(p => p.id !== id);
    const registros = contarRegistros(id);
    let destino: Property | undefined;
    // A única propriedade não pode ser excluída: o app não cria outra
    // sozinho depois, e tudo ficaria sem propriedade.
    if (outras.length === 0) {
      alert('Esta é sua única propriedade e não pode ser excluída. Para mudar nome, tipo ou área, use "Editar".');
      return;
    }
    if (registros === 0) {
      if (!confirm('Excluir esta propriedade? Ela não tem registros vinculados.')) return;
    } else {
      destino = outras.find(p => p.id === activePropertyId) || outras[0];
      const msg = `Esta propriedade tem ${registros} registro(s) (animais, pastos, despesas etc.). `
        + `Eles serão transferidos para "${destino.name}" e depois a propriedade será excluída.\n\n`
        + 'Para mandar para outra propriedade, cancele, ative a propriedade de destino e exclua de novo.';
      if (!confirm(msg)) return;
    }
    try {
      await onDelete(id, destino?.id);
    } catch (err) {
      alert(err instanceof Error && !err.message.startsWith('{') ? err.message : 'Não foi possível excluir a propriedade. Nada foi apagado; tente de novo.');
    }
  }

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-theme-primary">Gestão de Propriedades</h1>
          <p className="text-sm text-theme-secondary">Fazendas, sítios, chácaras, arrendamentos e parcerias.</p>
        </div>
        <button
          onClick={openNew}
          className="flex items-center gap-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2 rounded-xl font-semibold text-sm transition-all"
        >
          <Plus size={18} /> Nova Propriedade
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {properties.map((p) => {
          const isActive = p.id === activePropertyId;
          return (
            <div
              key={p.id}
              className={`rounded-2xl border p-4 space-y-2 transition-all ${
                isActive && !isDemoMode ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/20 bg-[var(--primary)]/5' : 'border-theme bg-theme-card'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-theme-secondary">{p.type}</span>
                  <h3 className="font-bold text-theme-primary">{p.name}</h3>
                </div>
                {isActive && !isDemoMode && (
                  <span className="text-[10px] font-bold text-[var(--primary)] bg-[var(--primary)]/10 px-2 py-1 rounded-full">
                    Ativa
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-theme-secondary">
                {p.areaTotal != null && (
                  <div className="flex items-center gap-1">
                    <Ruler size={12} className="text-theme-secondary" /> {p.areaTotal} {p.areaUnit ?? AreaUnit.HECTARE} total
                  </div>
                )}
                {p.areaProdutiva != null && (
                  <div className="flex items-center gap-1">
                    <Leaf size={12} className="text-theme-secondary" /> {p.areaProdutiva} {p.areaUnit ?? AreaUnit.HECTARE} produtiva
                  </div>
                )}
                {p.reservaLegal != null && (
                  <div className="flex items-center gap-1">
                    <ShieldCheck size={12} className="text-theme-secondary" /> {p.reservaLegal} {p.areaUnit ?? AreaUnit.HECTARE} reserva legal
                  </div>
                )}
                {p.car && (
                  <div className="flex items-center gap-1 col-span-2">
                    <FileText size={12} className="text-theme-secondary" /> CAR: {p.car}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 pt-2">
                {!isActive && !isDemoMode && (
                  <button
                    onClick={() => onSetActive(p.id)}
                    className="flex items-center gap-1 text-xs font-semibold text-[var(--primary)] hover:underline"
                  >
                    <MapPinned size={14} /> Usar esta
                  </button>
                )}
                <button
                  onClick={() => openEdit(p)}
                  className="flex items-center gap-1 text-xs font-semibold text-theme-secondary hover:text-theme-primary ml-auto"
                >
                  <Edit3 size={14} />
                </button>
                <button
                  onClick={() => handleDelete(p.id)}
                  className="flex items-center gap-1 text-xs font-semibold text-red-400 hover:text-red-600"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {isFormOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-theme-card rounded-2xl w-full max-w-md p-5 space-y-3 max-h-[90vh] overflow-y-auto shadow-theme">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-theme-primary">{editing ? 'Editar Propriedade' : 'Nova Propriedade'}</h2>
              <button onClick={() => setIsFormOpen(false)}>
                <X size={20} className="text-theme-secondary" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-theme-secondary">Nome *</label>
                <input
                  required
                  value={formData.name ?? ''}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                  placeholder="Ex: Fazenda Terra Rica"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary">Tipo *</label>
                <select
                  required
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value as PropertyType })}
                  className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                >
                  {Object.values(PropertyType).map((t) => (
                    <option key={t} value={t} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{t}</option>
                  ))}
                </select>
              </div>

              {(formData.type === PropertyType.PARCEIRO || formData.type === PropertyType.ARRENDAMENTO) && (
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Nome do parceiro/arrendante</label>
                  <input
                    value={formData.partnerName ?? ''}
                    onChange={(e) => setFormData({ ...formData, partnerName: e.target.value })}
                    className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                  />
                </div>
              )}

              <div>
                <label className="text-xs font-semibold text-theme-secondary">Unidade de medida de área</label>
                <select
                  value={formData.areaUnit ?? AreaUnit.HECTARE}
                  onChange={(e) => setFormData({ ...formData, areaUnit: e.target.value as AreaUnit })}
                  className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                >
                  {Object.values(AreaUnit).map((u) => (
                    <option key={u} value={u} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>{u}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Área total</label>
                  <input
                    type="number" step="0.01"
                    value={formData.areaTotal ?? ''}
                    onChange={(e) => setFormData({ ...formData, areaTotal: e.target.value ? Number(e.target.value) : undefined })}
                    className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Área produtiva</label>
                  <input
                    type="number" step="0.01"
                    value={formData.areaProdutiva ?? ''}
                    onChange={(e) => setFormData({ ...formData, areaProdutiva: e.target.value ? Number(e.target.value) : undefined })}
                    className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Área preservada</label>
                  <input
                    type="number" step="0.01"
                    value={formData.areaPreservada ?? ''}
                    onChange={(e) => setFormData({ ...formData, areaPreservada: e.target.value ? Number(e.target.value) : undefined })}
                    className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-theme-secondary">Reserva legal</label>
                  <input
                    type="number" step="0.01"
                    value={formData.reservaLegal ?? ''}
                    onChange={(e) => setFormData({ ...formData, reservaLegal: e.target.value ? Number(e.target.value) : undefined })}
                    className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary">CAR (Cadastro Ambiental Rural)</label>
                <input
                  value={formData.car ?? ''}
                  onChange={(e) => setFormData({ ...formData, car: e.target.value })}
                  className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                  placeholder="BA-0000000-XXXX.XXXX.XXXX.XXXX.XXXX"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-theme-secondary flex items-center gap-1.5">
                  <MapPinned size={12} /> Localização (usada para alertas de clima)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setAvisoGps(null);
                    if (!navigator.geolocation) {
                      setAvisoGps('Este aparelho não oferece GPS aqui. Digite a latitude e a longitude abaixo.');
                      return;
                    }
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setLatTexto(pos.coords.latitude.toFixed(6));
                        setLngTexto(pos.coords.longitude.toFixed(6));
                      },
                      () => setAvisoGps('Não foi possível obter o GPS. Digite a latitude e a longitude abaixo (ex.: do Google Maps).'),
                    );
                  }}
                  className="text-xs font-semibold text-[var(--primary)] underline mt-1"
                >
                  Usar minha localização atual (GPS)
                </button>
                {avisoGps && <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">{avisoGps}</p>}
                <p className="text-[11px] text-theme-secondary mt-2">Ou digite (opcional) — ex.: latitude -20,5512 e longitude -48,5701:</p>
                <div className="grid grid-cols-2 gap-3 mt-1">
                  <div>
                    <label className="text-[11px] font-semibold text-theme-secondary">Latitude (-90 a 90)</label>
                    <input
                      inputMode="decimal"
                      value={latTexto}
                      onChange={(e) => { setLatTexto(e.target.value); setErroForm(null); }}
                      className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                      placeholder="-20,5512"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-theme-secondary">Longitude (-180 a 180)</label>
                    <input
                      inputMode="decimal"
                      value={lngTexto}
                      onChange={(e) => { setLngTexto(e.target.value); setErroForm(null); }}
                      className="w-full border border-theme rounded-xl px-3 py-2 text-sm bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                      placeholder="-48,5701"
                    />
                  </div>
                </div>
              </div>

              {erroForm && (
                <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl p-2">{erroForm}</p>
              )}

              <div className="flex gap-2 pt-2">
                <button type="submit" disabled={salvando} className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60">
                  {salvando ? 'Salvando...' : 'Salvar'}
                </button>
                <button type="button" onClick={() => setIsFormOpen(false)} className="flex-1 border border-theme py-2.5 rounded-xl font-semibold text-sm text-theme-secondary bg-theme-card text-theme-primary">
                  Cancelar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
