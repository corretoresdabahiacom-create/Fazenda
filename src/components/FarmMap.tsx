/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { dataLocal } from '../lib/datas';
import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, X, Check, Plus, Edit3, Map as MapIcon, Sun, CloudRain, Sparkles, Beef, 
  ChevronRight, Info, Layers, Settings2, Maximize2, FileText, Move, Trash2, HelpCircle 
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { Pasture, Animal, Property, OccurrencePin as OcorrenciaMapa } from '../types';
import { ehBovino } from '../lib/bovinos';

interface Props {
  pastures: Pasture[];
  animals: Animal[];
  onUpdatePasture: (pasture: Pasture) => Promise<void>;
  farmSettings: any;
  onUpdateSettings: (settings: any) => Promise<void>;
  // O mapa e as ocorrências ficam no documento da propriedade ativa: cada
  // fazenda tem o seu. Sem propriedade (não deve acontecer — há sempre uma
  // padrão), usa as configurações do usuário como antes.
  activeProperty?: Property | null;
  onSaveProperty?: (property: Property) => Promise<void>;
  // O mapa antigo (um só, nas configurações do usuário) é da propriedade
  // original: só ela o herda. As outras começam sem mapa.
  usarMapaAntigo?: boolean;
}

export default function FarmMap({ pastures, animals, onUpdatePasture, farmSettings, onUpdateSettings, activeProperty, onSaveProperty, usarMapaAntigo = true }: Props) {
  const [activeSeason, setActiveSeason] = useState<'aguas' | 'seca'>('aguas');
  const [selectedPasture, setSelectedPasture] = useState<Pasture | null>(null);
  const [positioningPastureId, setPositioningPastureId] = useState<string | null>(null);
  const [draggedPastureId, setDraggedPastureId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // States for direct pasture creation and numbering on the Map
  const [directPastureFormOpen, setDirectPastureFormOpen] = useState(false);
  const [newDirectNumber, setNewDirectNumber] = useState('');
  const [newDirectName, setNewDirectName] = useState('');
  const [isWaitingForDirectMapClick, setIsWaitingForDirectMapClick] = useState(false);

  // States for occurrence pins
  const [occurrenceFormOpen, setOccurrenceFormOpen] = useState(false);
  const [occType, setOccType] = useState<'nascente' | 'cerca' | 'recuperacao' | 'outro'>('nascente');
  const [occTitle, setOccTitle] = useState('');
  const [occDescription, setOccDescription] = useState('');
  const [isWaitingForOccurrenceClick, setIsWaitingForOccurrenceClick] = useState(false);
  const [selectedOccurrence, setSelectedOccurrence] = useState<any | null>(null);
  
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Mapa desta propriedade. Enquanto a propriedade ainda não tiver mapa
  // próprio (campo ausente), mostra o que estava salvo nas configurações
  // antigas (um mapa por usuário) — na primeira alteração ele passa a ser
  // gravado na propriedade. "pdf-placeholder" era gravado quando se enviava
  // PDF: o arquivo nunca foi guardado, então conta como "sem mapa".
  const porPropriedade = !!(activeProperty && onSaveProperty);
  const herdaAntigo = !porPropriedade || usarMapaAntigo;
  const legadoUrl = !herdaAntigo || farmSettings?.farmMapUrl === 'pdf-placeholder' ? '' : (farmSettings?.farmMapUrl || '');
  const pdfAntigoDescartado = herdaAntigo && farmSettings?.farmMapUrl === 'pdf-placeholder' && !(porPropriedade && activeProperty?.mapaUrl !== undefined);
  const mapUrl = porPropriedade && activeProperty!.mapaUrl !== undefined ? activeProperty!.mapaUrl : legadoUrl;
  const mapFileName = porPropriedade && activeProperty!.mapaUrl !== undefined
    ? (activeProperty!.mapaArquivo || '')
    : (legadoUrl ? (farmSettings?.farmMapFileName || '') : '');
  const ocorrencias: OcorrenciaMapa[] = porPropriedade && activeProperty!.ocorrenciasMapa !== undefined
    ? activeProperty!.ocorrenciasMapa
    : (herdaAntigo ? (farmSettings?.occurrences || []) : []);

  // Proporção real da imagem: os pinos são gravados em % da imagem, não da
  // caixa — senão mudam de lugar quando a tela muda de tamanho.
  const [proporcao, setProporcao] = useState<number | null>(null);
  useEffect(() => {
    setProporcao(null);
    if (!mapUrl) return;
    const img = new Image();
    img.onload = () => { if (img.naturalWidth && img.naturalHeight) setProporcao(img.naturalWidth / img.naturalHeight); };
    img.src = mapUrl;
  }, [mapUrl]);

  const salvarMapa = async (mudancas: { mapaUrl?: string; mapaArquivo?: string; ocorrenciasMapa?: OcorrenciaMapa[]; mapaPinosConferidos?: boolean }) => {
    if (porPropriedade) {
      await onSaveProperty!({
        ...activeProperty!,
        mapaUrl: mapUrl,
        mapaArquivo: mapFileName,
        ocorrenciasMapa: ocorrencias,
        ...mudancas,
      });
      return;
    }
    await onUpdateSettings({
      ...farmSettings,
      ...(mudancas.mapaUrl !== undefined ? { farmMapUrl: mudancas.mapaUrl } : {}),
      ...(mudancas.mapaArquivo !== undefined ? { farmMapFileName: mudancas.mapaArquivo } : {}),
      ...(mudancas.ocorrenciasMapa !== undefined ? { occurrences: mudancas.ocorrenciasMapa } : {}),
    });
  };

  // Lotes no pasto (todos) e lotação de BOVINOS — a capacidade cadastrada
  // é em cabeças de bovinos (igual à tela Pastos).
  const getPastureAnimals = (pastureId: string) => {
    return animals.filter(a => a.currentPastureId === pastureId && !a.isSold);
  };

  const getPastureStockingCount = (pastureId: string) => {
    return getPastureAnimals(pastureId).filter(ehBovino).reduce((acc, curr) => acc + (curr.quantity || 0), 0);
  };

  // Convert map click to coordinate positioning
  const handleMapClick = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (!mapContainerRef.current) return;

    if (isWaitingForOccurrenceClick) {
      if (!occTitle.trim()) {
        alert('Por favor, insira o título da ocorrência primeiro.');
        return;
      }

      const rect = mapContainerRef.current.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;

      const newOcc: OcorrenciaMapa = {
        id: Date.now().toString(),
        type: occType,
        title: occTitle.trim(),
        description: occDescription.trim(),
        x: parseFloat(x.toFixed(2)),
        y: parseFloat(y.toFixed(2)),
        createdAt: new Date().toISOString()
      };

      await salvarMapa({ ocorrenciasMapa: [...ocorrencias, newOcc] });
      setIsWaitingForOccurrenceClick(false);
      setOccTitle('');
      setOccDescription('');
      setOccurrenceFormOpen(false);
      return;
    }

    if (isWaitingForDirectMapClick) {
      if (!newDirectNumber.trim()) {
        alert('Por favor, insira o número do pasto primeiro.');
        return;
      }
      
      // Check for duplicate number
      const trimmedNumber = newDirectNumber.trim();
      const duplicate = pastures.find(p => p.number.toLowerCase() === trimmedNumber.toLowerCase());
      if (duplicate) {
        alert(`O Pasto com número ${trimmedNumber} já existe! Use outro número ou gerencie-o nas opções.`);
        return;
      }

      const rect = mapContainerRef.current.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;

      const newPasture: Pasture = {
        id: Date.now().toString(),
        number: trimmedNumber,
        name: newDirectName.trim() || `Pasto ${trimmedNumber}`,
        grassTypes: [],
        capacityAguas: 0,
        capacitySeca: 0,
        size: 0,
        purpose: 'engorda',
        mapX: parseFloat(x.toFixed(2)),
        mapY: parseFloat(y.toFixed(2)),
        stockingHistory: []
      };

      await onUpdatePasture(newPasture);
      setIsWaitingForDirectMapClick(false);
      setNewDirectNumber('');
      setNewDirectName('');
      setDirectPastureFormOpen(false);
      return;
    }

    if (!positioningPastureId) return;

    const rect = mapContainerRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;

    const pastureToUpdate = pastures.find(p => p.id === positioningPastureId);
    if (pastureToUpdate) {
      await onUpdatePasture({
        ...pastureToUpdate,
        mapX: parseFloat(x.toFixed(2)),
        mapY: parseFloat(y.toFixed(2))
      });
      setPositioningPastureId(null);
    }
  };

  // Remove an occurrence from settings
  const handleRemoveOccurrence = async (occId: string) => {
    await salvarMapa({ ocorrenciasMapa: ocorrencias.filter(o => o.id !== occId) });

    if (selectedOccurrence?.id === occId) {
      setSelectedOccurrence(null);
    }
  };

  // Delete pasture pins from map
  const handleRemovePin = async (pastureId: string, e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
    }
    const pasture = pastures.find(p => p.id === pastureId);
    if (pasture) {
      await onUpdatePasture({
        ...pasture,
        mapX: undefined,
        mapY: undefined
      });
      if (selectedPasture?.id === pastureId) {
        setSelectedPasture(null);
      }
    }
  };

  // Handle local image file uploads and compress them under 250KB properties
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);

    // Só imagem: o PDF não era guardado (ficava um desenho no lugar).
    if (file.type === 'application/pdf') {
      setUploadError('PDF não é aceito. Salve a página do mapa como imagem (PNG ou JPG) — por exemplo, um print da tela — e envie a imagem.');
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (file.type !== 'image/png' && file.type !== 'image/jpeg' && file.type !== 'image/jpg') {
      setUploadError('Formato de arquivo não suportado. Use PNG ou JPG.');
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    // Compress image client side using Canvas inside browser to fit Firestore limits
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        // Max resolution bound to 900px
        const maxDim = 900;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const base64Str = canvas.toDataURL('image/jpeg', 0.7); // compress to 70% quality JPEG
          try {
            // Mapa novo sem nenhum pino: os pinos serão marcados sobre ele.
            // Com pinos já marcados, o aviso para conferi-los continua.
            const semPinos = mappedPastures.length === 0 && ocorrencias.length === 0;
            await salvarMapa({ mapaUrl: base64Str, mapaArquivo: file.name, mapaPinosConferidos: semPinos ? true : false });
          } catch {
            setUploadError('Não foi possível salvar o mapa. Tente uma imagem menor.');
          }
        }
        setIsUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      img.onerror = () => {
        setUploadError('Não foi possível abrir a imagem.');
        setIsUploading(false);
      };
      img.src = event.target?.result as string;
    };
    reader.onerror = () => {
      setUploadError('Falha ao ler o arquivo.');
      setIsUploading(false);
    };
    reader.readAsDataURL(file);
  };

  const handleClearMapBackground = async () => {
    await salvarMapa({ mapaUrl: '', mapaArquivo: '' });
  };

  const mappedPastures = pastures.filter(p => typeof p.mapX === 'number' && typeof p.mapY === 'number');
  const unmappedPastures = pastures.filter(p => typeof p.mapX !== 'number' || typeof p.mapY !== 'number');

  return (
    <div className="space-y-6 legacy-light">
      {/* Upper controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 p-6 bg-theme-card border border-theme rounded-3xl shadow-sm text-theme-primary">
        <div>
          <h1 className="font-serif italic font-bold text-3xl text-theme-primary flex items-center gap-2">
            <MapIcon size={28} className="text-theme-primary shrink-0" /> Mapa Interativo da Fazenda
          </h1>
          <p className="text-xs text-theme-secondary uppercase font-black tracking-wider mt-1">
            Configure e gerencie geometricamente a lotação das pastagens
          </p>
        </div>

        {/* Season Selector with visuals */}
        <div className="flex w-full md:w-auto items-center gap-1 sm:gap-3 bg-theme-secondary p-1 rounded-2xl border border-theme self-start md:self-auto text-theme-primary">
          <button 
            onClick={() => setActiveSeason('aguas')}
            className={`flex flex-1 md:flex-none min-w-0 items-center justify-center gap-2 px-2 sm:px-4 py-2.5 rounded-xl text-xs font-bold leading-tight text-center transition-all ${
              activeSeason === 'aguas' 
                ? 'bg-theme-card text-theme-primary shadow-sm border border-theme' 
                : 'text-theme-secondary hover:bg-theme-secondary'
            }`}
          >
            <CloudRain size={15} className={activeSeason === 'aguas' ? 'text-theme-primary' : ''} />
            Estação das Águas
          </button>
          
          <button 
            onClick={() => setActiveSeason('seca')}
            className={`flex flex-1 md:flex-none min-w-0 items-center justify-center gap-2 px-2 sm:px-4 py-2.5 rounded-xl text-xs font-bold leading-tight text-center transition-all ${
              activeSeason === 'seca' 
                ? 'bg-theme-card text-theme-primary shadow-sm border border-theme' 
                : 'text-theme-secondary hover:bg-theme-secondary'
            }`}
          >
            <Sun size={15} className={activeSeason === 'seca' ? 'text-theme-primary' : ''} />
            Estação da Seca
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-6">
        {/* Left Side menu - pastures positioning queue & quick stats */}
        <div className="xl:col-span-1 space-y-6 flex flex-col">
          {/* Quick pasture creator/numeration directly on map */}
          <div className="bg-theme-card border border-theme rounded-3xl p-5 shadow-sm space-y-4 text-theme-primary">
            <h2 className="text-sm font-bold text-theme-primary uppercase tracking-wider flex items-center gap-1.5">
              <Plus size={18} className="text-theme-primary" /> Numerar Pasto no Mapa
            </h2>
            <p className="text-[11px] text-theme-secondary leading-relaxed">
              Marque o número do pasto diretamente na maquete e salve. Depois, termine o cadastro com as informações no menu <b className="text-theme-primary">Pastos</b>.
            </p>
            
            {!directPastureFormOpen ? (
              <button
                onClick={() => {
                  setDirectPastureFormOpen(true);
                  setIsWaitingForDirectMapClick(false);
                }}
                className="btn-outline w-full flex items-center justify-center gap-2 text-xs"
              >
                <Plus size={14} /> Numerar Novo Pasto
              </button>
            ) : (
              <div className="space-y-3 bg-theme-card p-3.5 rounded-2xl border border-theme text-theme-primary">
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Número do Pasto *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: 5, P-10..."
                    className="w-full px-3 py-1.5 border border-theme rounded-lg text-xs font-bold focus:ring-1 focus:ring-[var(--primary)] focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={newDirectNumber}
                    onChange={(e) => setNewDirectNumber(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Nome do Pasto (Opcional)</label>
                  <input
                    type="text"
                    placeholder="Ex: Reserva, Beira-Rio..."
                    className="w-full px-3 py-1.5 border border-theme rounded-lg text-xs focus:ring-1 focus:ring-[var(--primary)] focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={newDirectName}
                    onChange={(e) => setNewDirectName(e.target.value)}
                  />
                </div>
                
                {isWaitingForDirectMapClick ? (
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-[10px] p-2 rounded-xl text-center font-bold animate-pulse">
                    📍 CLIQUE NO MAPA PARA FIXAR O PIN
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!newDirectNumber.trim()}
                    onClick={() => setIsWaitingForDirectMapClick(true)}
                    className="btn-primary w-full text-xs disabled:opacity-50"
                  >
                    📍 Escolher Local no Mapa
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setDirectPastureFormOpen(false);
                    setIsWaitingForDirectMapClick(false);
                    setNewDirectNumber('');
                    setNewDirectName('');
                  }}
                  className="w-full text-center text-[10px] text-red-600 font-bold hover:underline cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          {/* Occurrence Registration Card */}
          <div className="bg-theme-card border border-theme rounded-3xl p-5 shadow-sm space-y-4 text-theme-primary">
            <h2 className="text-sm font-bold text-theme-primary uppercase tracking-wider flex items-center gap-1.5">
              <span className="text-theme-primary">📍</span> Pin de Ocorrência
            </h2>
            <p className="text-[11px] text-theme-secondary leading-relaxed">
              Marque pontos de interesse no mapa, como nascentes, cercas danificadas ou pastos em recuperação.
            </p>

            {!occurrenceFormOpen ? (
              <button
                onClick={() => {
                  setOccurrenceFormOpen(true);
                  setIsWaitingForOccurrenceClick(false);
                }}
                className="btn-outline w-full flex items-center justify-center gap-2 text-xs"
              >
                <Plus size={14} /> Nova Ocorrência
              </button>
            ) : (
              <div className="space-y-3 bg-theme-card p-3.5 rounded-2xl border border-theme text-theme-primary">
                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Tipo de Ocorrência</label>
                  <select
                    className="w-full px-3 py-1.5 border border-theme rounded-lg text-xs font-bold focus:ring-1 focus:ring-[var(--primary)] focus:outline-none bg-theme-card text-theme-primary"
                    value={occType}
                    onChange={(e) => setOccType(e.target.value as any)}
                  >
                    <option value="nascente" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>💧 Nascente / Rec. Hídricos</option>
                    <option value="cerca" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>🚧 Cerca Danificada</option>
                    <option value="recuperacao" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>🌱 Pasto em Recuperação</option>
                    <option value="outro" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>📍 Outro Ponto de Interesse</option>
                  </select>
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Título/Ocorrência *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Cerca caída, Nascente assoreada..."
                    className="w-full px-3 py-1.5 border border-theme rounded-lg text-xs font-bold focus:ring-1 focus:ring-[var(--primary)] focus:outline-none bg-theme-card text-theme-primary placeholder:text-theme-secondary"
                    value={occTitle}
                    onChange={(e) => setOccTitle(e.target.value)}
                  />
                </div>

                <div>
                  <label className="text-[10px] font-bold uppercase text-theme-secondary mb-1 block">Descrição Detalhada</label>
                  <textarea
                    placeholder="Descreva o que precisa ser feito..."
                    rows={2}
                    className="w-full px-3 py-1.5 border border-theme rounded-lg text-xs focus:ring-1 focus:ring-[var(--primary)] focus:outline-none bg-theme-card font-sans text-theme-primary placeholder:text-theme-secondary"
                    value={occDescription}
                    onChange={(e) => setOccDescription(e.target.value)}
                  />
                </div>

                {isWaitingForOccurrenceClick ? (
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-200 text-[10px] p-2 rounded-xl text-center font-bold animate-pulse">
                    📍 CLIQUE NO MAPA PARA MARCAR A OCORRÊNCIA
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!occTitle.trim()}
                    onClick={() => setIsWaitingForOccurrenceClick(true)}
                    className="btn-primary w-full text-xs disabled:opacity-50"
                  >
                    📍 Escolher Local no Mapa
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setOccurrenceFormOpen(false);
                    setIsWaitingForOccurrenceClick(false);
                    setOccTitle('');
                    setOccDescription('');
                  }}
                  className="w-full text-center text-[10px] text-red-600 font-bold hover:underline cursor-pointer"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>

          {/* Unmapped list */}
          <div className="bg-theme-card border border-theme rounded-3xl p-5 shadow-sm space-y-4 text-theme-primary">
            <div className="flex items-center justify-between pb-3 border-b border-theme bg-theme-card text-theme-primary">
              <h2 className="text-sm font-bold text-theme-primary uppercase tracking-wider flex items-center gap-2">
                <Layers size={16} /> Pastos Pendentes ({unmappedPastures.length})
              </h2>
              <span className="text-[10px] uppercase font-black text-theme-secondary bg-theme-secondary px-2 py-0.5 rounded-md">
                Sem Pin
              </span>
            </div>

            {unmappedPastures.length === 0 ? (
              <div className="text-center py-6 bg-theme-card rounded-2xl border border-dashed border-theme text-theme-primary">
                <Check className="mx-auto text-theme-primary mb-1" size={18} />
                <p className="text-xs font-bold text-theme-primary">Tudo Posicionado!</p>
                <p className="text-[10px] text-theme-secondary mt-0.5">Todos os pastos estão mapeados.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {unmappedPastures.map(pasture => (
                  <div 
                    key={pasture.id} 
                    className={`p-3 rounded-2xl border transition-all text-left flex items-center justify-between ${
                      positioningPastureId === pasture.id 
                        ? 'bg-[var(--primary)] text-white border-[var(--primary)] shadow-md ring-2 ring-[var(--primary)]/30' 
                        : 'bg-theme-card hover:bg-theme-secondary border-theme'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] font-black uppercase px-1.5 py-0.5 rounded ${
                          positioningPastureId === pasture.id 
                            ? 'bg-theme-card/20 text-white' 
                            : 'bg-[var(--border-color)] text-theme-secondary'
                        }`}>
                          {pasture.number}
                        </span>
                        <h3 className="text-xs font-black truncate max-w-[124px]">{pasture.name}</h3>
                      </div>
                      <p className={`text-[10px] mt-0.5 ${positioningPastureId === pasture.id ? 'text-emerald-100' : 'text-theme-secondary'}`}>
                        Capim: {(pasture.grassTypes || []).slice(0, 2).join(', ')}
                      </p>
                    </div>

                    <button
                      onClick={() => setPositioningPastureId(positioningPastureId === pasture.id ? null : pasture.id)}
                      className={`text-[10px] font-bold px-3 py-1.5 rounded-lg border transition-all ${
                        positioningPastureId === pasture.id
                          ? 'bg-theme-card text-theme-primary border-white font-black'
                          : 'btn-outline py-1.5 px-3 text-[10px]'
                      }`}
                    >
                      {positioningPastureId === pasture.id ? 'Fixando...' : 'Mapear'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Farm Map Settings Card */}
          <div className="bg-theme-card border border-theme rounded-3xl p-5 shadow-sm space-y-4 text-theme-primary">
            <h2 className="text-sm font-bold text-theme-primary uppercase tracking-wider flex items-center gap-2">
              <Settings2 size={16} /> Fundo do Mapa
            </h2>

            <div className="space-y-3">
              <input 
                type="file" 
                ref={fileInputRef}
                onChange={handleFileChange}
                accept="image/png, image/jpeg"
                className="hidden"
              />

              {mapFileName ? (
                <div className="p-3 bg-[var(--primary)]/10 border border-[var(--primary)]/20 rounded-2xl flex items-center justify-between">
                  <div className="flex items-center gap-2 truncate">
                    <FileText className="text-theme-primary shrink-0" size={16} />
                    <span className="text-xs font-bold text-theme-primary truncate">{mapFileName}</span>
                  </div>
                  <button 
                    onClick={handleClearMapBackground}
                    className="p-1 hover:bg-[var(--primary)]/10 text-theme-primary rounded-lg"
                    title="Remover fundo do mapa"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : (
                <div 
                  onClick={() => fileInputRef.current?.click()}
                  className="p-6 border-2 border-dashed border-theme hover:border-[var(--primary)] rounded-2xl text-center cursor-pointer hover:bg-theme-card transition-all group text-theme-primary"
                >
                  <Upload className="mx-auto text-theme-secondary group-hover:text-theme-primary mb-2 transition-colors" size={24} />
                  <p className="text-xs font-bold text-theme-primary">Fazer Upload do Mapa</p>
                  <p className="text-[10px] text-theme-secondary mt-1 uppercase tracking-wider font-black">PNG ou JPG</p>
                </div>
              )}

              <div className="p-4 bg-theme-card rounded-2xl border border-theme text-[11px] leading-relaxed text-theme-secondary space-y-2 text-theme-primary">
                <div className="flex gap-2 text-theme-primary font-bold">
                  <Info size={14} className="shrink-0 mt-0.5" />
                  <span>Dica de Navegação</span>
                </div>
                <p>
                  Envie a imagem do mapa desta propriedade (planta, croqui ou print de imagem de satélite). Depois clique em "Mapear" em cada pasto para fixar o pino sobre a imagem.
                </p>
                {uploadError && <p className="text-red-600 font-bold">{uploadError}</p>}
                {pdfAntigoDescartado && (
                  <p className="text-amber-700 dark:text-amber-400 font-bold">O PDF enviado antes não foi guardado pelo aplicativo. Envie o mapa como imagem (PNG ou JPG).</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Center/Right Map View container */}
        <div className="xl:col-span-3 bg-theme-card border border-theme rounded-3xl p-4 shadow-sm flex flex-col justify-between min-h-[600px] relative overflow-hidden text-theme-primary">
          {/* Header instructions for state machines */}
          <div className="flex items-center justify-between mb-4 pb-2 border-b border-theme bg-theme-card text-theme-primary">
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--primary)] opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[var(--primary)]"></span>
              </span>
              <span className="text-xs font-bold text-theme-secondary">
                {isWaitingForOccurrenceClick
                  ? `Registrando Ocorrência: Clique no mapa para marcar a localização de "${occTitle}"`
                  : isWaitingForDirectMapClick
                  ? `Fixando Número de Pasto: Clique no mapa para posicionar o Pasto #${newDirectNumber}`
                  : positioningPastureId 
                  ? 'Modo de Mapeamento: Clique no mapa para posicionar o pasto' 
                  : 'Navegação Livre: Clique nos pinos dos pastos ou de ocorrências para abrir detalhes'}
              </span>
            </div>

            {(positioningPastureId || isWaitingForDirectMapClick || isWaitingForOccurrenceClick) && (
              <button 
                onClick={() => {
                  setPositioningPastureId(null);
                  setIsWaitingForDirectMapClick(false);
                  setIsWaitingForOccurrenceClick(false);
                }}
                className="btn-outline flex items-center gap-1 text-[10px] py-1 px-3"
              >
                Cancelar <X size={12} />
              </button>
            )}
          </div>

          {/* Pinos marcados antes desta versão estavam em % da caixa (com a
              imagem centralizada dentro dela), não da imagem: a posição
              mudava com o tamanho da tela e não dá para converter. */}
          {mapUrl && !activeProperty?.mapaPinosConferidos && (mappedPastures.length > 0 || ocorrencias.length > 0) && (
            <div className="mb-3 p-3 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span>Agora cada pino fica preso ao ponto da imagem em qualquer tela. Pinos marcados antes desta atualização podem ter mudado de lugar: confira e, se preciso, reposicione com "Mapear".</span>
              {porPropriedade && (
                <button onClick={() => salvarMapa({ mapaPinosConferidos: true })} className="btn-outline text-[10px] py-1 px-3 shrink-0">Conferi os pinos</button>
              )}
            </div>
          )}

          {/* Interactive Board Box */}
          <div className="relative flex-1 rounded-2xl border border-theme shadow-inner overflow-auto select-none bg-theme-secondary flex items-start justify-center" style={{ minHeight: '480px' }}>
          <div 
            ref={mapContainerRef}
            onClick={handleMapClick}
            className={`relative w-full ${
              (positioningPastureId || isWaitingForDirectMapClick || isWaitingForOccurrenceClick) ? 'cursor-crosshair ring-2 ring-[var(--primary)]/20' : 'cursor-pointer'
            }`}
            style={mapUrl && proporcao ? {
              // Caixa com a mesma proporção da imagem: a imagem a preenche
              // inteira e os pinos (% da caixa) ficam no mesmo ponto dela em
              // qualquer tamanho de tela.
              aspectRatio: String(proporcao),
              backgroundImage: `url(${mapUrl})`,
              backgroundSize: '100% 100%',
              backgroundRepeat: 'no-repeat',
            } : { minHeight: '480px' }}
          >
            {/* Sem mapa: só uma grade neutra — nada de setores inventados. */}
            {!mapUrl && (
              <div className="absolute inset-0 pointer-events-none select-none flex items-center justify-center p-6"
                style={{ backgroundImage: 'linear-gradient(var(--border-color) 1px, transparent 1px), linear-gradient(90deg, var(--border-color) 1px, transparent 1px)', backgroundSize: '40px 40px', opacity: 0.9 }}>
                <div className="bg-theme-card border border-theme rounded-2xl px-4 py-3 text-center max-w-sm shadow-sm">
                  <p className="text-xs font-bold text-theme-primary">Nenhum mapa enviado para esta propriedade</p>
                  <p className="text-[11px] text-theme-secondary mt-1">Envie a imagem do mapa em "Fundo do Mapa". Você também pode marcar os pastos nesta grade.</p>
                </div>
              </div>
            )}

            {/* Pins of mapped pastures */}
            {mappedPastures.map(pasture => {
              const count = getPastureStockingCount(pasture.id);
              const limit = activeSeason === 'aguas' ? pasture.capacityAguas : pasture.capacitySeca;
              // Capacidade 0 = ainda não cadastrada: não dá para dizer que está acima.
              const isOverstocked = limit > 0 && count > limit;
              
              // Purpose color selection - usando verde escuro como padrão
              let pinBg = 'bg-[var(--primary)]';
              let pinBorder = 'border-[var(--primary)]/30';
              if (pasture.purpose === 'manutenção') {
                pinBg = 'bg-[var(--primary)]';
                pinBorder = 'border-[var(--primary)]/30';
              } else if (pasture.purpose === 'finalização') {
                pinBg = 'bg-[var(--primary)]';
                pinBorder = 'border-[var(--primary)]/30';
              }

              if (isOverstocked) {
                pinBg = 'bg-red-600 animate-pulse';
                pinBorder = 'border-red-300 dark:border-red-700';
              }

              return (
                <motion.div
                  key={pasture.id}
                  className="absolute z-10"
                  style={{ left: `${pasture.mapX}%`, top: `${pasture.mapY}%` }}
                  initial={{ scale: 0, x: '-50%', y: '-100%' }}
                  animate={{ scale: 1, x: '-50%', y: '-100%' }}
                  whileHover={{ scale: 1.1, zIndex: 30 }}
                >
                  <div 
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedPasture(pasture);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full shadow-lg border-2 ${pinBg} ${pinBorder} cursor-pointer text-white text-xs font-black select-none whitespace-nowrap`}
                  >
                    <span className="flex h-2 w-2 rounded-full bg-theme-card relative">
                      {!isOverstocked && (
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-theme-card opacity-75"></span>
                      )}
                    </span>
                    <span>Pasto {pasture.number}</span>
                    <span className="bg-black/25 text-[10px] px-1.5 py-0.2 rounded font-black whitespace-nowrap">
                      {count} cab.
                    </span>
                  </div>

                  {/* Coordinate connection visual pin-leg */}
                  <div className="w-[2px] h-[10px] bg-theme-card opacity-90 mx-auto -mt-[2px] shadow-sm" />
                  <div className="w-1.5 h-1.5 rounded-full bg-black/40 mx-auto -mt-[3px]" />
                </motion.div>
              );
            })}

            {/* Pins of occurrences */}
            {ocorrencias.map((occ) => {
              let pinBg = 'bg-[var(--primary)] border-[var(--primary)]/30';
              if (occ.type === 'cerca') {
                pinBg = 'bg-amber-600 border-amber-200 dark:border-amber-800';
              } else if (occ.type === 'recuperacao') {
                pinBg = 'bg-[var(--primary)] border-[var(--primary)]/30';
              } else if (occ.type === 'outro') {
                pinBg = 'bg-zinc-600 border-zinc-200';
              }

              return (
                <motion.div
                  key={occ.id}
                  className="absolute z-15"
                  style={{ left: `${occ.x}%`, top: `${occ.y}%` }}
                  initial={{ scale: 0, x: '-50%', y: '-100%' }}
                  animate={{ scale: 1, x: '-50%', y: '-100%' }}
                  whileHover={{ scale: 1.1, zIndex: 40 }}
                >
                  <div 
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedOccurrence(occ);
                    }}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full shadow-lg border-2 ${pinBg} cursor-pointer text-white text-[11px] font-bold select-none whitespace-nowrap`}
                  >
                    <span>
                      {occ.type === 'nascente' ? '💧' : occ.type === 'cerca' ? '🚧' : occ.type === 'recuperacao' ? '🌱' : '📍'}
                    </span>
                    <span className="max-w-[100px] truncate">{occ.title}</span>
                  </div>
                  {/* Pin leg */}
                  <div className="w-[1.5px] h-[8px] bg-theme-card opacity-90 mx-auto -mt-[1px] shadow-sm" />
                  <div className="w-1 h-1 rounded-full bg-black/40 mx-auto -mt-[2px]" />
                </motion.div>
              );
            })}
          </div>
          </div>

          {/* Bottom map status summary bar */}
          <div className="mt-4 flex items-center justify-between text-xs text-theme-secondary p-2 hover:bg-theme-card rounded-xl">
            <div className="flex flex-wrap gap-4 items-center">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--primary)]" /> Pasto (cabeças no pasto)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 animate-pulse" /> Acima da capacidade cadastrada para a estação
              </span>
            </div>
            
            <span className="font-bold text-theme-primary">
              {mappedPastures.length} / {pastures.length} Pastos Mapeados
            </span>
          </div>
        </div>
      </div>

      {/* PopUp Detail Modal of clicked pasture */}
      <AnimatePresence>
        {selectedPasture && (
          <div className="fixed inset-0 bg-black/30 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-theme-card rounded-3xl border border-theme shadow-2xl max-w-lg w-full overflow-hidden text-left text-theme-primary"
            >
              {/* Header Colored based on purpose - usando verde escuro padrão */}
              <div className="p-6 text-white relative bg-gradient-to-r from-[var(--primary)] to-[#2d4a3a]">
                <button
                  onClick={() => setSelectedPasture(null)}
                  className="absolute right-4 top-4 text-white/80 hover:text-white bg-theme-card/10 hover:bg-theme-card/20 p-1.5 rounded-xl transition-all"
                >
                  <X size={18} />
                </button>

                <div className="flex items-center gap-2">
                  <span className="bg-theme-card/20 text-[11px] font-black tracking-widest px-2 py-0.5 rounded uppercase">
                    Pasto {selectedPasture.number}
                  </span>
                  <span className="text-[11.5px] uppercase font-bold tracking-wider bg-theme-card/20 px-2 py-0.5 rounded">
                    {selectedPasture.purpose === 'manutenção' ? '🌾 Manutenção' :
                     selectedPasture.purpose === 'finalização' ? '🌟 Finalização' : '🐂 Engorda'}
                  </span>
                </div>

                <h3 className="font-serif italic font-bold text-2xl mt-2 leading-tight">
                  {selectedPasture.name}
                </h3>
                
                <p className="text-xs text-white/80 mt-1 uppercase font-black tracking-wide">
                  Tamanho: <span className="font-bold">{selectedPasture.size} ha</span>
                </p>
              </div>

              {/* Popup Core Content body */}
              <div className="p-6 space-y-5 max-h-[450px] overflow-y-auto">
                {/* Visual Stocking progression card */}
                {(() => {
                  const count = getPastureStockingCount(selectedPasture.id);
                  const limit = activeSeason === 'aguas' ? selectedPasture.capacityAguas : selectedPasture.capacitySeca;
                  const pct = limit > 0 ? (count / limit) * 100 : 0;
                  const isExceeded = limit > 0 && count > limit;

                  return (
                    <div className="p-4 bg-theme-card rounded-2xl border border-theme space-y-3 text-theme-primary">
                      <div className="flex justify-between items-center text-xs text-theme-secondary">
                        <span className="font-bold uppercase tracking-wider flex items-center gap-1">
                          Lotação ({activeSeason === 'aguas' ? 'Estação Águas' : 'Estação Seca'})
                        </span>
                        <span className={`font-black uppercase px-2 py-0.5 rounded text-[10px] ${
                          isExceeded ? 'bg-red-100 dark:bg-red-900/30 text-red-800 dark:text-red-300' : 'bg-[var(--primary)]/10 text-theme-primary'
                        }`}>
                          {limit > 0 ? (isExceeded ? 'Acima da capacidade' : 'Dentro da capacidade') : 'Capacidade não cadastrada'}
                        </span>
                      </div>

                      {/* Stock capacity visual numbers */}
                      <div className="flex items-baseline justify-between">
                        <span className="text-3xl font-serif text-theme-primary font-black">
                          {count} <span className="text-xs text-theme-secondary font-sans">animais presentes</span>
                        </span>
                        <span className="text-xs font-bold text-theme-secondary">
                          Capacidade cadastrada: <span className="text-theme-primary font-black">{limit > 0 ? `${limit} cab.` : '—'}</span>
                        </span>
                      </div>

                      {/* Progress line indicator */}
                      <div className="space-y-1">
                        <div className="w-full h-3 bg-[var(--border-color)] rounded-full overflow-hidden flex">
                          <motion.div 
                            className={`h-full rounded-full ${isExceeded ? 'bg-gradient-to-r from-red-500 to-red-700' : 'bg-[var(--primary)]'}`}
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.min(pct, 100)}%` }}
                            transition={{ duration: 0.5 }}
                          />
                        </div>
                        <div className="flex justify-between items-center text-[10px] font-black text-theme-secondary">
                          <span>0%</span>
                          <span>{limit > 0 ? `${pct.toFixed(0)}% Lotação` : 'Cadastre a capacidade em Pastos'}</span>
                          <span>{limit > 0 ? `100% Capacidade (${limit} cab.)` : ''}</span>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Season limits comparison side by side */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="p-3 bg-[var(--primary)]/5 border border-[var(--primary)]/10 rounded-2xl">
                    <span className="text-[10px] text-theme-secondary font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <CloudRain size={13} className="text-theme-primary" /> Máx. Cap. (Águas)
                    </span>
                    <p className="text-xl font-serif text-theme-primary font-bold mt-1">
                      {selectedPasture.capacityAguas} <span className="text-xs font-sans text-theme-primary/70">animais</span>
                    </p>
                  </div>

                  <div className="p-3 bg-[var(--primary)]/5 border border-[var(--primary)]/10 rounded-2xl">
                    <span className="text-[10px] text-theme-secondary font-bold uppercase tracking-wider flex items-center gap-1.5">
                      <Sun size={13} className="text-theme-primary" /> Máx. Cap. (Seca)
                    </span>
                    <p className="text-xl font-serif text-theme-primary font-bold mt-1">
                      {selectedPasture.capacitySeca} <span className="text-xs font-sans text-theme-primary/70">animais</span>
                    </p>
                  </div>
                </div>

                {/* Grass types attributes inside sub lists */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-serif text-theme-secondary font-bold tracking-widest block">
                    Gramíneas Dominantes
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {(selectedPasture.grassTypes || []).map(t => (
                      <span key={t} className="px-3 py-1 bg-theme-card border border-theme text-xs font-bold rounded-xl text-theme-primary flex items-center gap-1">
                        🌿 {t}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Animals details list currently in paddock */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-serif text-theme-secondary font-bold tracking-widest block pb-1 border-b border-theme bg-theme-card text-theme-primary">
                    Inventário de Lotes Presentes
                  </span>
                  
                  {getPastureAnimals(selectedPasture.id).length === 0 ? (
                    <div className="text-center py-4 text-xs text-theme-secondary font-medium italic">
                      Nenhum animal nesta pastagem de momento.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                      {getPastureAnimals(selectedPasture.id).map(lot => {
                        let badgeColor = 'bg-theme-card text-theme-primary border-theme';
                        let ownerDesc = 'Próprio';
                        if (lot.ownerName && lot.ownerName.toLowerCase() !== 'próprio' && lot.ownerName.toLowerCase() !== 'proprio') {
                          // Meia or Aluguel
                          ownerDesc = `Dono: ${lot.ownerName}`;
                          badgeColor = 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700';
                        }
                        return (
                          <div key={lot.id} className="p-3 bg-theme-card border border-theme rounded-2xl flex items-center justify-between shadow-theme text-theme-primary">
                            <div>
                              <div className="flex items-center gap-1.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--primary)]" />
                                <h4 className="text-xs font-black text-theme-primary">{lot.lotName || 'Lote Sem Nome'}</h4>
                                <span className={`text-[9px] uppercase font-bold tracking-wide px-1.5 py-0.5 rounded border ${badgeColor}`}>
                                  {ownerDesc}
                                </span>
                              </div>
                              <p className="text-[10px] text-theme-secondary mt-0.5 font-bold">
                                Categoria: {lot.category} ({lot.breed || 'Misto'}) | Peso Médio: {lot.averageWeight} kg
                              </p>
                            </div>
                            
                            <span className="text-xs font-black text-theme-primary bg-theme-secondary px-2.5 py-1 rounded-xl">
                              {lot.quantity} cabeças
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* PopUp buttons section */}
              <div className="p-6 bg-theme-card border-t border-theme flex justify-between gap-3 items-center text-theme-primary">
                <button
                  onClick={() => handleRemovePin(selectedPasture!.id)}
                  className="btn-outline flex items-center gap-1.5 text-xs"
                >
                  <Trash2 size={14} /> Remover do Mapa
                </button>

                <button
                  onClick={() => setSelectedPasture(null)}
                  className="btn-primary text-xs"
                >
                  Fechar Painel
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {selectedOccurrence && (
          <div className="fixed inset-0 bg-black/30 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-theme-card rounded-3xl border border-theme shadow-2xl max-w-md w-full overflow-hidden text-left text-theme-primary"
            >
              <div className={`p-6 text-white relative bg-gradient-to-r from-[var(--primary)] to-[#2d4a3a]`}>
                <button
                  onClick={() => setSelectedOccurrence(null)}
                  className="absolute right-4 top-4 text-white/80 hover:text-white bg-theme-card/10 hover:bg-theme-card/20 p-1.5 rounded-xl transition-all"
                >
                  <X size={18} />
                </button>

                <div className="flex items-center gap-2">
                  <span className="bg-theme-card/20 text-[10px] font-black tracking-widest px-2.5 py-0.5 rounded uppercase">
                    {selectedOccurrence.type === 'nascente' ? '💧 Nascente' :
                     selectedOccurrence.type === 'cerca' ? '🚧 Cerca Danificada' :
                     selectedOccurrence.type === 'recuperacao' ? '🌱 Em Recuperação' : '📍 Outra Ocorrência'}
                  </span>
                </div>

                <h3 className="font-serif italic font-bold text-2xl mt-2 leading-tight">
                  {selectedOccurrence.title}
                </h3>
                
                {selectedOccurrence.createdAt && (
                  <p className="text-[10px] text-white/80 mt-1 uppercase font-bold tracking-wide">
                    Registrado em: {dataLocal(selectedOccurrence.createdAt).toLocaleDateString('pt-BR')}
                  </p>
                )}
              </div>

              <div className="p-6">
                <label className="text-[10px] font-black uppercase text-theme-secondary tracking-wider mb-1 block">
                  Descrição / Detalhes
                </label>
                <p className="text-sm text-theme-secondary leading-relaxed bg-theme-card border border-theme p-4 rounded-2xl whitespace-pre-line font-medium min-h-[80px] text-theme-primary">
                  {selectedOccurrence.description || 'Nenhuma descrição fornecida.'}
                </p>
              </div>

              <div className="p-6 bg-theme-card border-t border-theme flex justify-between gap-3 items-center text-theme-primary">
                <button
                  onClick={() => handleRemoveOccurrence(selectedOccurrence.id)}
                  className="btn-outline flex items-center gap-1.5 text-xs"
                >
                  <Trash2 size={14} /> Excluir Ponto
                </button>

                <button
                  onClick={() => setSelectedOccurrence(null)}
                  className="btn-primary text-xs"
                >
                  Fechar
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}