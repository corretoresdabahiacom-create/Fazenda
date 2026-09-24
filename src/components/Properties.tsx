/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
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

export default function Properties({ properties, activePropertyId, onSetActive, onSave, onDelete, contarRegistros }: Props) {
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editing, setEditing] = useState<Property | null>(null);
  const [formData, setFormData] = useState<Partial<Property>>(emptyForm);

  function openNew() {
    setEditing(null);
    setFormData(emptyForm);
    setIsFormOpen(true);
  }

  function openEdit(p: Property) {
    setEditing(p);
    setFormData(p);
    setIsFormOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!formData.name || !formData.type) return;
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
      location: formData.location,
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    await onSave(property);
    setIsFormOpen(false);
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
                isActive ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/20 bg-[var(--primary)]/5' : 'border-theme bg-theme-card'
              }`}
            >
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wide text-theme-secondary">{p.type}</span>
                  <h3 className="font-bold text-theme-primary">{p.name}</h3>
                </div>
                {isActive && (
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
                {!isActive && (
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
                    if (!navigator.geolocation) return;
                    navigator.geolocation.getCurrentPosition(
                      (pos) => setFormData({
                        ...formData,
                        location: { lat: pos.coords.latitude, lng: pos.coords.longitude },
                      }),
                      () => { /* silencioso: localização é opcional, não bloqueia o cadastro */ },
                    );
                  }}
                  className="text-xs font-semibold text-[var(--primary)] underline mt-1"
                >
                  Usar minha localização atual (GPS)
                </button>
                {formData.location && (
                  <p className="text-xs text-theme-secondary mt-1">
                    {formData.location.lat.toFixed(5)}, {formData.location.lng.toFixed(5)}
                  </p>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                <button type="submit" className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm">
                  Salvar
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
