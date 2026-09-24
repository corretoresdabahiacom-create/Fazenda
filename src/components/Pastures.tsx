/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ehBovino } from '../lib/bovinos';
import { dataLocal } from '../lib/datas';
import React, { useState } from 'react';
import { 
  Plus, Search, Edit3, Trash2, Map as MapIcon, Users, Activity, X, Camera, Scan, 
  Info, CheckCircle2, ThermometerSun, Leaf, ArrowLeft, Beef, Sparkles, AlertCircle
} from 'lucide-react';
import { Pasture, Animal, FarmSettings, AnimalCategory } from '../types';
import { PASTURE_TYPES } from '../constants';
import { format } from 'date-fns';
import { motion, AnimatePresence } from 'motion/react';
import { CloudSun, Wind, Droplets } from 'lucide-react';
import AIAnalyzer from './AIAnalyzer';
import { authFetch } from '../lib/authFetch';
import AdCarousel from './AdCarousel';

// A capacidade do pasto é em cabeças de BOVINOS: outras espécies aparecem
// à parte (ver src/lib/bovinos.ts).

// Mensagem clara quando o Firestore recusa a gravação (ex.: conta em modo
// somente leitura → "permission-denied"; handleFirestoreError relança o
// erro com o texto original dentro).
function mensagemErroSalvar(err: unknown, acao: 'salvar' | 'excluir' = 'salvar'): string {
  const texto = err instanceof Error ? err.message : String(err);
  // Conta com acesso só de consulta: a mensagem do app já diz o motivo.
  if (/somente para consulta/i.test(texto)) return texto;
  if (/permission|insufficient/i.test(texto)) {
    return `Não foi possível ${acao}: sua conta está sem permissão para alterar dados (somente leitura). Nada foi alterado.`;
  }
  return `Não foi possível ${acao}. Nada foi alterado — confira a internet e tente de novo.`;
}

interface Props {
  pastures: Pasture[];
  onAdd: (pasture: Pasture) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  animals: Animal[];
  settings: FarmSettings;
}

export default function Pastures({ pastures, onAdd, onDelete, animals, settings }: Props) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isAIScanning, setIsAIScanning] = useState(false);
  const [selectedPastureForAnalysis, setSelectedPastureForAnalysis] = useState<Pasture | null>(null);
  const [editingPasture, setEditingPasture] = useState<Pasture | null>(null);
  const [season, setSeason] = useState<'aguas' | 'seca'>('aguas');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // AI Capacity Estimator state inside Form
  const [isEstimatingCapacity, setIsEstimatingCapacity] = useState(false);
  const [capacityJustification, setCapacityJustification] = useState('');
  const [estimatorParams, setEstimatorParams] = useState({
    animalCategory: 'Bois Adultos (Engorda)',
    objective: 'Pastejo Rotacionado Intensivo',
  });

  const [formData, setFormData] = useState<Partial<Pasture>>({
    number: '',
    name: '',
    grassTypes: [],
    capacityAguas: 0,
    capacitySeca: 0,
    size: 0,
    purpose: 'engorda'
  });

  // Cabeças de bovinos no pasto (é o que a capacidade mede).
  const getStockingRate = (pastureId: string) => {
    return animals
      .filter(a => a.currentPastureId === pastureId && !a.isSold && ehBovino(a))
      .reduce((acc, curr) => acc + (curr.quantity || 0), 0);
  };
  // Cabeças de outras espécies no mesmo pasto — só informadas, não entram na lotação.
  const getOtherSpeciesCount = (pastureId: string) => {
    return animals
      .filter(a => a.currentPastureId === pastureId && !a.isSold && !ehBovino(a))
      .reduce((acc, curr) => acc + (curr.quantity || 0), 0);
  };

  const filteredPastures = pastures.filter(p => 
    p.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    p.number.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formData.grassTypes?.length === 0) {
      alert('Selecione pelo menos um tipo de capim.');
      return;
    }

    const newPasture: Pasture = {
      // Mantém o que o formulário não mostra (análise de IA salva,
      // propriedade...). Antes editar apagava a análise.
      ...(editingPasture || {}),
      id: editingPasture?.id || Date.now().toString(),
      number: formData.number || '',
      name: formData.name || '',
      grassTypes: formData.grassTypes || [],
      capacityAguas: formData.capacityAguas || 0,
      capacitySeca: formData.capacitySeca || 0,
      size: formData.size || 0,
      purpose: formData.purpose || 'engorda',
      nextRotationDate: formData.nextRotationDate,
      nextRotationTime: formData.nextRotationTime,
      mapX: editingPasture?.mapX,
      mapY: editingPasture?.mapY,
      stockingHistory: editingPasture?.stockingHistory || []
    };

    // Espera a gravação: se o Firestore recusar (ex.: conta somente
    // leitura), o formulário continua aberto com o erro — antes fechava
    // como se tivesse salvo.
    setIsSaving(true);
    setSaveError(null);
    try {
      await onAdd(newPasture);
    } catch (err) {
      console.error('Erro ao salvar pasto:', err);
      setSaveError(mensagemErroSalvar(err));
      return;
    } finally {
      setIsSaving(false);
    }
    setIsFormOpen(false);
    setEditingPasture(null);
    setCapacityJustification('');
    setFormData({ number: '', name: '', grassTypes: [], capacityAguas: 0, capacitySeca: 0, size: 0, purpose: 'engorda' });
  };

  // Triggers the POST call to search carrying capacity suggestions
  const handleEstimatePastureCapacity = async () => {
    const size = formData.size || 0;
    const grassTypes = formData.grassTypes || [];

    if (size <= 0) {
      alert('Por favor, informe a área em hectares para simular a capacidade.');
      return;
    }
    if (grassTypes.length === 0) {
      alert('Por favor, marque pelo menos 1 tipo de capim.');
      return;
    }

    setIsEstimatingCapacity(true);
    setCapacityJustification('Consultando a IA...');

    try {
      const response = await authFetch('/api/calculate-pasture-capacity', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          size,
          grassTypes,
          animalTypes: estimatorParams.animalCategory,
          objective: estimatorParams.objective,
        }),
      });

      const data = await response.json().catch(() => ({})) as any;
      if (!response.ok) {
        // Sem estimativa da IA não preenche nada (antes preenchia 2 e 0,6
        // cabeças/ha fixos, como se fosse cálculo).
        setCapacityJustification(data.error || 'A IA não respondeu agora. Informe a capacidade manualmente.');
        return;
      }
      setFormData({
        ...formData,
        capacityAguas: data.capacityAguas || 0,
        capacitySeca: data.capacitySeca || 0,
      });
      setCapacityJustification(`Estimativa da IA (confira e ajuste): ${data.justification || ''}`);
    } catch (err) {
      console.error(err);
      setCapacityJustification('A IA não respondeu agora. Informe a capacidade manualmente.');
    } finally {
      setIsEstimatingCapacity(false);
    }
  };

  const handleEdit = (pasture: Pasture) => {
    setEditingPasture(pasture);
    setFormData(pasture);
    setCapacityJustification('');
    setSaveError(null);
    setIsFormOpen(true);
  };

  const handleDelete = async (id: string) => {
    const hasAnimals = animals.some(a => a.currentPastureId === id && !a.isSold);
    if (hasAnimals) {
      alert('Não é possível excluir um pasto que contém animais ativos.');
      return;
    }
    if (confirm('Deseja excluir este pasto?')) {
      try {
        await onDelete(id);
      } catch (err) {
        console.error('Erro ao excluir pasto:', err);
        alert(mensagemErroSalvar(err, 'excluir'));
      }
    }
  };

  const handleAIResult = async (result: any) => {
    if (selectedPastureForAnalysis) {
      const updatedPasture: Pasture = {
        ...selectedPastureForAnalysis,
        aiAnalysis: { ...result, timestamp: new Date().toISOString() }
      };
      // Espera a gravação; se falhar, o erro aparece na janela da análise
      // (que continua aberta) em vez de sumir como se tivesse salvo.
      try {
        await onAdd(updatedPasture);
      } catch (err) {
        console.error('Erro ao salvar análise do pasto:', err);
        throw new Error(mensagemErroSalvar(err));
      }
    } else {
      // Escanear pasto cria um pasto NOVO — nunca sobrescreve o que estava em edição.
      setEditingPasture(null);
      setFormData({
        ...formData,
        grassTypes: [result.grassType],
        name: `Pasto ${result.grassType}`
      });
      setSaveError(null);
      setIsFormOpen(true);
    }
    setSelectedPastureForAnalysis(null);
  };

  return (
    <div className="space-y-6 legacy-light">
      <AdCarousel slot="pastos" />
      <AnimatePresence>
        {isAIScanning && (
          <AIAnalyzer 
            type="pasture" 
            title="Análise de Pasto IA" 
            onResult={handleAIResult}
            onClose={() => {
              setIsAIScanning(false);
              setSelectedPastureForAnalysis(null);
            }}
          />
        )}
      </AnimatePresence>

      {settings.farmName && (
        <div className="bg-theme-card p-4 rounded-3xl border border-theme shadow-sm flex flex-wrap items-center gap-6 text-theme-primary">
          <div className="flex items-center gap-3 pr-6 border-r border-theme bg-theme-card text-theme-primary">
            <div className="bg-[var(--primary)]/10 p-2 rounded-xl">
              <MapIcon className="text-theme-primary" size={20} />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase text-theme-secondary">Área Total Fazenda</div>
              <div className="text-sm font-bold text-theme-primary">
                {pastures.reduce((acc, p) => acc + (p.size || 0), 0).toLocaleString()} <span className="text-[10px]">ha em {pastures.length} pastos</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-[var(--primary)]/5 p-2 rounded-xl text-theme-primary">
              <Users size={20} />
            </div>
            <div>
              <div className="text-[10px] font-black uppercase text-theme-secondary">Capacidade Total ({season === 'aguas' ? 'Águas' : 'Seca'})</div>
              <div className="text-sm font-extrabold text-theme-primary">
                {pastures.reduce((acc, p) => acc + (season === 'aguas' ? p.capacityAguas : p.capacitySeca), 0)} cabeças
              </div>
            </div>
          </div>

          {/* Toggle Season */}
          <div className="ml-auto flex bg-theme-secondary border p-0.5 rounded-xl text-xs font-bold text-theme-secondary">
            <button 
              onClick={() => setSeason('aguas')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${season === 'aguas' ? 'bg-[var(--primary)] text-white shadow-sm' : ''}`}
            >
              <Droplets size={14} /> Águas
            </button>
            <button 
              onClick={() => setSeason('seca')}
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${season === 'seca' ? 'btn-primary' : ''}`}
            >
              <ThermometerSun size={14} /> Seca
            </button>
          </div>
        </div>
      )}

      {/* Header Actions */}
      <div className="flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="relative w-full md:w-96">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-secondary" size={18} />
          <input 
            type="text" 
            placeholder="Pesquisar pastos..." 
            className="w-full pl-10 pr-4 py-2 bg-theme-card border border-theme rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/20 font-medium text-sm text-theme-primary placeholder:text-theme-secondary"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex gap-2 w-full md:w-auto">
          <button 
            type="button"
            onClick={() => setIsAIScanning(true)}
            className="btn-outline flex-1 md:flex-none flex items-center justify-center gap-2 text-sm"
          >
            <Camera size={18} />
            Escanear Pasto
          </button>
          <button 
            onClick={() => {
              setEditingPasture(null);
              setFormData({ number: '', name: '', grassTypes: [], capacityAguas: 0, capacitySeca: 0, size: 0 });
              setSaveError(null);
              setIsFormOpen(true);
            }}
            className="btn-primary flex-1 md:flex-none flex items-center justify-center gap-2 text-sm"
          >
            <Plus size={18} />
            Cadastrar Pasto
          </button>
        </div>
      </div>

      {/* Grid List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredPastures.map((pasture) => {
          const count = getStockingRate(pasture.id);
          const outrasEspecies = getOtherSpeciesCount(pasture.id);
          const limit = season === 'aguas' ? pasture.capacityAguas : pasture.capacitySeca;
          const pct = limit > 0 ? (count / limit) * 100 : 0;
          
          return (
            <motion.div 
              key={pasture.id}
              layout
              className="bg-theme-card rounded-3xl border border-theme shadow-sm hover:border-[var(--primary)]/40 transition-colors flex flex-col justify-between overflow-hidden text-theme-primary"
            >
              <div className="p-6 space-y-4">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-theme-card rounded-xl flex items-center justify-center text-theme-primary border border-theme font-bold text-sm">
                      {pasture.number}
                    </div>
                    <div>
                      <h3 className="font-extrabold text-theme-primary text-base">{pasture.name}</h3>
                      <p className="text-[10px] text-theme-secondary font-bold uppercase">{pasture.size} Hectares</p>
                    </div>
                  </div>
                  
                  <div className="flex gap-1.5">
                    <button 
                      onClick={() => {
                        setSelectedPastureForAnalysis(pasture);
                        setIsAIScanning(true);
                      }}
                      className="p-1.5 hover:bg-theme-secondary border text-theme-primary bg-[var(--primary)]/5 border-[var(--primary)]/15 rounded-lg transition-transform hover:scale-105"
                      title="AI Scan"
                    >
                      <Sparkles size={14} />
                    </button>
                    <button onClick={() => handleEdit(pasture)} className="p-1.5 hover:bg-theme-card border border-theme rounded-lg text-theme-secondary text-theme-primary">
                      <Edit3 size={14} />
                    </button>
                    <button onClick={() => handleDelete(pasture.id)} className="p-1.5 hover:bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-800 rounded-lg text-red-500">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Grass types bullets */}
                <div className="flex flex-wrap gap-1">
                  {pasture.grassTypes.map(t => (
                    <span key={t} className="px-2 py-0.5 rounded text-[9px] font-bold uppercase bg-[var(--primary)]/10 text-theme-primary border border-[var(--primary)]/20">
                      🌿 {t}
                    </span>
                  ))}
                  {pasture.purpose && (
                    <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase border ${
                      pasture.purpose === 'engorda' ? 'bg-[var(--primary)]/10 text-theme-primary border-[var(--primary)]/20' :
                      pasture.purpose === 'manutenção' ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800' :
                      'bg-purple-50 dark:bg-purple-950/30 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                    }`}>
                      {pasture.purpose === 'engorda' ? '🐂 Engorda' :
                       pasture.purpose === 'manutenção' ? '🌾 Manutenção' :
                       '🌟 Finalização'}
                    </span>
                  )}
                </div>

                {/* stocking rate progress bar */}
                <div className="space-y-1 pt-2 border-t border-theme bg-theme-card text-theme-primary">
                  <div className="flex justify-between text-xs font-bold">
                    <span className="text-theme-secondary">Lotação de bovinos ({season === 'aguas' ? 'Águas' : 'Seca'})</span>
                    <span className={pct > 100 ? 'text-red-500' : 'text-theme-primary'}>
                      {count} / {limit} cab. ({pct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="w-full h-2 bg-theme-card border rounded-full overflow-hidden">
                    <div 
                      className={`h-full transition-all duration-500 ${pct > 100 ? 'bg-red-500' : pct > 85 ? 'bg-amber-500' : 'bg-[var(--primary)]'}`}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                  {outrasEspecies > 0 && (
                    <p className="text-[10px] text-theme-secondary">
                      + {outrasEspecies} cab. de outras espécies (ovinos, caprinos, equinos, aves) — não entram nesta conta.
                    </p>
                  )}
                </div>

                {/* AI technical insights if scanned */}
                {pasture.aiAnalysis && (
                  <div className="bg-[var(--primary)]/5 p-3.5 rounded-2xl border border-[var(--primary)]/10 space-y-2 mt-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1 text-theme-primary">
                        <Sparkles size={12} />
                        <span className="text-[10px] font-bold uppercase">Estimativa da IA pela foto</span>
                      </div>
                      <span className="text-[8px] font-black uppercase text-grey-500">
                        {format(dataLocal(pasture.aiAnalysis.timestamp), 'dd/MM/yyyy')}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {/* Só mostra o status se a IA respondeu sim/não — campo ausente não vira "Em Pastoreio". */}
                      {typeof pasture.aiAnalysis.isTimeToTakeOutCattle === 'boolean' && (
                        <div className={`p-2 rounded-xl flex items-center gap-2 border ${pasture.aiAnalysis.isTimeToTakeOutCattle ? 'bg-orange-50 dark:bg-orange-950/30 border-orange-100 dark:border-orange-800 text-orange-700 dark:text-orange-300' : 'bg-slate-50 dark:bg-white/10 border-slate-100 dark:border-white/15 text-theme-primary'}`}>
                          <span className="text-[10px] font-bold">{pasture.aiAnalysis.isTimeToTakeOutCattle ? '🚨 Saída Urgente (Pastejo Limite)' : '✅ Em Pastoreio'}</span>
                        </div>
                      )}
                      <div className="p-2 rounded-xl bg-[var(--primary)]/5 border border-[var(--primary)]/10 text-theme-primary flex items-center gap-2">
                        <Activity size={12} />
                        <span className="text-[10px] font-bold">Estimado: {pasture.aiAnalysis.heightCm != null ? `${pasture.aiAnalysis.heightCm}cm` : '— cm'} | {pasture.aiAnalysis.crudeProtein || '—'} PB | {pasture.aiAnalysis.ndt || '—'} NDT</span>
                      </div>
                    </div>

                    <p className="text-[11px] text-theme-secondary italic leading-tight"><strong>Observação da IA:</strong> {pasture.aiAnalysis.technicalJustification || '—'}</p>
                    <p className="text-[9px] text-theme-secondary">Altura, proteína (PB) e NDT estimados por imagem — não é laudo nem análise de laboratório.</p>
                  </div>
                )}
              </div>
            </motion.div>
          );
        })}
        {filteredPastures.length === 0 && (
          <div className="col-span-full py-20 text-center text-theme-secondary bg-theme-card rounded-3xl border border-theme italic text-sm text-theme-primary">
            Nenhum pasto cadastrado correspondente aos termos de pesquisa.
          </div>
        )}
      </div>

      {/* Creation/Editing Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-theme-card w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden"
          >
            <div className="p-6 border-b border-theme flex items-center justify-between bg-theme-card text-theme-primary">
              <div className="flex items-center gap-3">
                <button 
                  onClick={() => { setIsFormOpen(false); setEditingPasture(null); }}
                  className="p-2 -ml-2 text-theme-secondary hover:text-theme-primary hover:bg-theme-secondary rounded-full transition-colors md:hidden"
                  title="Voltar"
                >
                  <ArrowLeft size={18} />
                </button>
                <h3 className="text-base font-black flex items-center gap-2 text-theme-primary">
                  <MapIcon size={18} />
                  {editingPasture ? 'Editar Cadastro de Pasto' : 'Novo Cadastro de Pasto'}
                </h3>
              </div>
              <button 
                onClick={() => { setIsFormOpen(false); setEditingPasture(null); }}
                className="p-1.5 hover:bg-theme-secondary rounded-full transition-colors"
                type="button"
              >
                <X size={18} />
              </button>
            </div>
            
            <form onSubmit={handleSubmit} className="p-6 overflow-y-auto max-h-[85vh] space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-1">
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Nº Pasto</label>
                  <input 
                    required
                    type="text" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-black text-center text-theme-primary bg-theme-card placeholder:text-theme-secondary"
                    value={formData.number || ''}
                    onChange={(e) => setFormData({...formData, number: e.target.value})}
                    placeholder="01"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Nome do Setor / Pasto</label>
                  <input 
                    required
                    type="text" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.name || ''}
                    onChange={(e) => setFormData({...formData, name: e.target.value})}
                    placeholder="Ex: Baixada do Rio, Morro Alto..."
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-1">
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Tamanho (Hectares - ha)</label>
                  <input 
                    required
                    type="number" 
                    step="0.01"
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-black bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={formData.size || ''}
                    onChange={(e) => setFormData({...formData, size: Number(e.target.value)})}
                    placeholder="Ex: 15.5"
                  />
                </div>

                <div className="col-span-1">
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Finalidade do Pasto</label>
                  <select 
                    required
                    className="w-full px-4 py-2 bg-theme-card border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold text-theme-primary"
                    value={formData.purpose || 'engorda'}
                    onChange={(e) => setFormData({...formData, purpose: e.target.value as any})}
                  >
                    <option value="engorda" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>🐂 Engorda</option>
                    <option value="manutenção" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>🌾 Manutenção</option>
                    <option value="finalização" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>🌟 Finalização</option>
                  </select>
                </div>

                {/* Linha inteira: em 360 px, data + hora não cabiam em meia coluna. */}
                <div className="col-span-2">
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Próximo Remanejo (opcional)</label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      className="flex-1 min-w-0 px-3 py-2 bg-theme-card border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold text-theme-primary"
                      value={formData.nextRotationDate || ''}
                      onChange={(e) => setFormData({...formData, nextRotationDate: e.target.value || undefined})}
                    />
                    <input
                      type="time"
                      className="w-24 sm:w-28 shrink-0 px-2 py-2 bg-theme-card border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-bold text-theme-primary"
                      value={formData.nextRotationTime || ''}
                      onChange={(e) => setFormData({...formData, nextRotationTime: e.target.value || undefined})}
                    />
                  </div>
                  <p className="text-[10px] text-theme-secondary mt-1">Avisa na Central de Obrigações 2 dias antes. Se definir um horário, o aviso do dia só fica "urgente" a partir dele.</p>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-theme-secondary mb-1.5 block">Gramíneas (Marque)</label>
                <div className="grid grid-cols-3 gap-2">
                  {PASTURE_TYPES.map(type => (
                    <label key={type} className={`flex items-center gap-2 p-2 rounded-xl border border-theme hover:bg-theme-card cursor-pointer transition-colors ${formData.grassTypes?.includes(type) ? 'bg-[var(--primary)]/10 border-[var(--primary)]/30' : ''}`}>
                      <input 
                        type="checkbox"
                        className="rounded text-theme-primary focus:ring-[var(--primary)]"
                        checked={formData.grassTypes?.includes(type) || false}
                        onChange={(e) => {
                          const types = formData.grassTypes || [];
                          if (e.target.checked) {
                            setFormData({...formData, grassTypes: [...types, type]});
                          } else {
                            setFormData({...formData, grassTypes: types.filter(t => t !== type)});
                          }
                        }}
                      />
                      <span className="text-[10px] font-bold text-theme-secondary">{type}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* AUTOMATIC AI SIMULATOR CARD COMPONENT */}
              <div className="p-4 bg-[var(--primary)]/5 border border-[var(--primary)]/15 rounded-2xl space-y-3.5">
                <div className="flex items-center gap-2 text-theme-primary">
                  <Sparkles size={16} />
                  <h4 className="text-xs font-black uppercase">Simulador IA Agronômico de Capacidade</h4>
                </div>
                
                <p className="text-[10px] text-theme-secondary leading-normal font-medium">A IA sugere uma capacidade de "Águas" e "Seca" a partir do capim e da área informados. É uma estimativa — não é recomendação oficial; confira com seu técnico e ajuste os números.</p>

                <div className="grid grid-cols-2 gap-3.5 pt-1">
                  <div>
                    <label className="text-[9px] font-bold uppercase text-theme-secondary mb-1 block">Loteamento Previsto</label>
                    <select 
                      className="w-full px-3 py-1.5 border border-theme rounded-xl text-xs bg-theme-card font-bold text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none"
                      value={estimatorParams.animalCategory}
                      onChange={(e) => setEstimatorParams({...estimatorParams, animalCategory: e.target.value})}
                    >
                      <option value="Bois Adultos (Engorda)" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Bois Adultos (Engorda ~0.9 UA)</option>
                      <option value="Bezerras / Bezerros (Recria)" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Bezerras / Bezerros (Recria ~0.4 UA)</option>
                      <option value="Vacas Prenhes / Amamentando" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Vacas Prenhes/Amamentando (~1.0 UA)</option>
                      <option value="Garrotes / Novilhas" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Garrotes e Novilhas (~0.7 UA)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[9px] font-bold uppercase text-theme-secondary mb-1 block">Objetivo Produtivo</label>
                    <select 
                      className="w-full px-3 py-1.5 border border-theme rounded-xl text-xs bg-theme-card font-bold text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none"
                      value={estimatorParams.objective}
                      onChange={(e) => setEstimatorParams({...estimatorParams, objective: e.target.value})}
                    >
                      <option value="Pastejo Rotacionado Intensivo" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Rotacionado Intensivo</option>
                      <option value="Pastejo Rotacionado Tradicional" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Rotacionado Comercial</option>
                      <option value="Engorda Rápida no Limite" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Engorda Rápida (Fator Calibrado)</option>
                      <option value="Pastejo Contínuo Extensivo" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Contínuo Extensivo</option>
                    </select>
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <button 
                    type="button" 
                    disabled={isEstimatingCapacity}
                    onClick={handleEstimatePastureCapacity}
                    className="btn-primary flex items-center gap-1.5 px-4 py-2 text-xs disabled:opacity-50"
                  >
                    <Activity size={12} /> {isEstimatingCapacity ? 'Consultando a IA...' : 'Sugerir capacidade com IA'}
                  </button>
                </div>

                {capacityJustification && (
                  <div className="p-3 bg-theme-card border border-theme rounded-xl text-[10px] text-theme-primary font-medium leading-tight select-none">
                    <p className="flex items-start gap-1"><AlertCircle size={12} className="text-theme-primary shrink-0 mt-0.5" /> {capacityJustification}</p>
                  </div>
                )}
              </div>

              {/* Core Limits values */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block font-bold text-theme-primary">Capacidade Máxima Águas</label>
                  <input 
                    required
                    type="number" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-black text-sm text-theme-primary bg-theme-card"
                    value={formData.capacityAguas || ''}
                    onChange={(e) => setFormData({...formData, capacityAguas: Number(e.target.value)})}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block font-bold text-theme-primary">Capacidade Máxima Seca</label>
                  <input 
                    required
                    type="number" 
                    className="w-full px-4 py-2 border border-theme rounded-xl focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none font-black text-sm text-theme-primary bg-theme-card"
                    value={formData.capacitySeca || ''}
                    onChange={(e) => setFormData({...formData, capacitySeca: Number(e.target.value)})}
                  />
                </div>
              </div>

              {saveError && (
                <p role="alert" className="p-3 rounded-xl text-xs font-bold bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
                  {saveError}
                </p>
              )}

              <div className="pt-4 flex gap-3">
                <button 
                  type="button" 
                  onClick={() => { setIsFormOpen(false); setEditingPasture(null); }}
                  className="btn-outline flex-1"
                >
                  Cancelar
                </button>
                <button 
                  type="submit"
                  disabled={isSaving}
                  className="btn-primary flex-1 disabled:opacity-50"
                >
                  {isSaving ? 'Salvando...' : 'Salvar Pasto'}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}