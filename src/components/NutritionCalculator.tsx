/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { Animal, InventoryItem, AnimalCategory } from '../types';
import { 
  Leaf, Info, Scale, PieChart, HelpingHand, ListOrdered, 
  Warehouse, Calendar, ShoppingBag, ArrowRight, Table, HelpCircle, Dumbbell
} from 'lucide-react';
import AdCarousel from './AdCarousel';

interface Props {
  animals: Animal[];
  inventory: InventoryItem[];
}

type Seasons = 'dry' | 'rainy';

export default function NutritionCalculator({ animals, inventory }: Props) {
  // Selector modes
  const [usePresetLot, setUsePresetLot] = useState<boolean>(true);
  const [selectedLotId, setSelectedLotId] = useState<string>('');
  
  // Manual overrides or entry fields
  // Sem números de exemplo: antes a simulação abria com 380 kg e 40
  // cabeças inventados (e eram usados até sem nenhum lote cadastrado).
  const [manualWeight, setManualWeight] = useState<number>(0);
  const [manualCategory, setManualCategory] = useState<AnimalCategory>(AnimalCategory.BULL);
  const [manualQuantity, setManualQuantity] = useState<number>(0);
  const [season, setSeason] = useState<Seasons>('dry');
  // Consumo por animal e peso da saca vêm do produtor (rótulo do produto
  // ou orientação do técnico). Antes o app usava coeficientes próprios,
  // sem fonte, e apresentava como "previsão científica exata".
  const [consumoMineralG, setConsumoMineralG] = useState<number>(0);
  const [consumoProteinadoG, setConsumoProteinadoG] = useState<number>(0);
  const [pesoSacaKg, setPesoSacaKg] = useState<number>(0);

  // Load selected lot parameters
  const activeLot = useMemo(() => {
    if (!usePresetLot || !selectedLotId) return null;
    return animals.find(a => a.id === selectedLotId) || null;
  }, [selectedLotId, usePresetLot, animals]);

  // Set default lot on mount or update
  React.useEffect(() => {
    const activeLots = animals.filter(a => !a.isSold);
    if (activeLots.length > 0 && !selectedLotId) {
      setSelectedLotId(activeLots[0].id);
    }
  }, [animals, selectedLotId]);

  // Derived calculations parameters
  const currentWeight = useMemo(() => {
    if (usePresetLot) return activeLot?.averageWeight || 0;
    return manualWeight;
  }, [usePresetLot, activeLot, manualWeight]);

  const currentCategory = useMemo(() => {
    if (usePresetLot && activeLot) {
      return activeLot.category;
    }
    return manualCategory;
  }, [usePresetLot, activeLot, manualCategory]);

  const currentQuantity = useMemo(() => {
    if (usePresetLot) return activeLot?.quantity || 0;
    return manualQuantity;
  }, [usePresetLot, activeLot, manualQuantity]);

  // Contas feitas só com o que o produtor informou (consumo por animal,
  // cabeças, peso da saca). Nenhum coeficiente próprio.
  const nutritionParameters = useMemo(() => {
    const dailyMineralLotKg = (consumoMineralG * currentQuantity) / 1000;
    const dailyProteinLotKg = (consumoProteinadoG * currentQuantity) / 1000;
    const sacks = (kgDia: number) => (pesoSacaKg > 0 && kgDia > 0 ? Math.ceil((kgDia * 30) / pesoSacaKg) : null);
    const pctPV = (g: number) => (currentWeight > 0 && g > 0 ? (g / 1000 / currentWeight) * 100 : null);

    const recommendationGuide = season === 'dry'
      ? 'Período de SECA: pasto mais fibroso e com menos proteína. Suplementação proteica costuma ser o foco — confirme produto e consumo com seu técnico.'
      : 'Período de ÁGUAS: pasto verde e farto; o foco costuma ser o sal mineral. Confirme produto e consumo com seu técnico.';

    return {
      dailyMineralLotKg,
      dailyProteinLotKg,
      sacksPerMonthMineral: sacks(dailyMineralLotKg),
      sacksPerMonthProtein: sacks(dailyProteinLotKg),
      pctPVMineral: pctPV(consumoMineralG),
      pctPVProtein: pctPV(consumoProteinadoG),
      recommendationGuide,
    };
  }, [currentWeight, currentQuantity, season, consumoMineralG, consumoProteinadoG, pesoSacaKg]);

  const matchedInventoryStocks = useMemo(() => {
    return inventory.filter(item => 
      item.name.toLowerCase().includes('sal') || 
      item.name.toLowerCase().includes('suplemento') ||
      item.name.toLowerCase().includes('mineral') ||
      item.name.toLowerCase().includes('prote')
    );
  }, [inventory]);

  return (
    <div className="space-y-6">
      <AdCarousel slot="nutricao" />
      {/* Introduction Card */}
      <div className="bg-theme-card border border-theme p-6 md:p-8 rounded-3xl shadow-sm relative overflow-hidden flex flex-col md:flex-row justify-between items-start md:items-center gap-6 text-theme-primary">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-green-700 dark:text-green-400">
            <Leaf size={24} className="animate-pulse" />
            <span className="text-[10px] font-black uppercase tracking-wider bg-green-100 dark:bg-green-900/30 px-2 py-0.5 rounded-full text-green-700 dark:text-green-400">Inteligência Nutricional</span>
          </div>
          <h2 className="font-serif italic text-2xl font-black text-green-700 dark:text-green-400">Calculadora de Nutrição Animal</h2>
          <p className="text-xs text-theme-secondary max-w-xl leading-relaxed">
            Calcule quanto sal mineral e proteinado o lote consome por dia e por mês, e por quantos dias dura o estoque — a partir do consumo por animal indicado no rótulo do produto ou pelo seu técnico.
          </p>
        </div>
        
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Parameters Column */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-theme-card border border-theme p-6 rounded-3xl shadow-sm space-y-6 text-theme-primary">
            <h3 className="font-serif italic font-bold text-green-700 dark:text-green-400 text-base border-b pb-2">1. Seleção do Lote ou Parâmetros</h3>
            
            <div className="grid grid-cols-2 bg-theme-secondary p-1 rounded-xl border border-theme text-theme-primary">
              <button
                onClick={() => setUsePresetLot(true)}
                className={`py-2 text-xs font-black rounded-lg transition-all ${
                  usePresetLot 
                    ? 'bg-green-700 text-white shadow-sm' 
                    : 'text-theme-secondary hover:bg-theme-secondary dark:hover:bg-zinc-700'
                }`}
              >
                Conectar Lote Ativo
              </button>
              <button
                onClick={() => setUsePresetLot(false)}
                className={`py-2 text-xs font-black rounded-lg transition-all ${
                  !usePresetLot 
                    ? 'bg-green-700 text-white shadow-sm' 
                    : 'text-theme-secondary hover:bg-theme-secondary dark:hover:bg-zinc-700'
                }`}
              >
                Informar à Mão
              </button>
            </div>

            {usePresetLot ? (
              <div className="space-y-4">
                <div>
                  <label className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block mb-1">
                    Lote Cadastrado nos Pastos
                  </label>
                  <select
                    className="w-full px-3 py-2 bg-theme-card border border-theme rounded-xl font-bold text-xs focus:ring-2 focus:ring-green-700/20 focus:outline-none text-theme-primary"
                    value={selectedLotId}
                    onChange={(e) => setSelectedLotId(e.target.value)}
                  >
                    <option value="" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>-- Escolha um Lote --</option>
                    {animals.filter(a => !a.isSold).map(a => (
                      <option key={a.id} value={a.id} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                        {a.lotName} • {a.category} ({a.quantity} cab.)
                      </option>
                    ))}
                  </select>
                </div>

                {animals.filter(a => !a.isSold).length === 0 && (
                  <p className="text-xs text-theme-secondary">Nenhum lote ativo cadastrado. Cadastre em Animais ou use "Informar à Mão".</p>
                )}
                {activeLot && (
                  <div className="p-4 bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-2xl space-y-2">
                    <span className="text-[9px] font-black uppercase text-green-700 dark:text-green-400 tracking-wider block">Metadados Recuperados do Lote</span>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-[9px] text-theme-secondary block">Categoria Zootécnica:</span>
                        <span className="font-extrabold text-theme-primary">{activeLot.category}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-theme-secondary block">Regime de Criatório:</span>
                        <span className="font-extrabold text-theme-primary">{activeLot.type}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-theme-secondary block">Número de Cabeças:</span>
                        <span className="font-extrabold text-theme-primary">{activeLot.quantity} cab.</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-theme-secondary block">Peso Médio Atual (kg):</span>
                        <span className="font-extrabold text-green-700 dark:text-green-400">{activeLot.averageWeight} kg</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block mb-1">
                    Categoria Animal
                  </label>
                  <select
                    className="w-full px-3 py-2 bg-theme-card border border-theme rounded-xl font-bold text-xs focus:ring-2 focus:ring-green-700/20 focus:outline-none text-theme-primary"
                    value={manualCategory}
                    onChange={(e) => setManualCategory(e.target.value as any)}
                  >
                    <option value={AnimalCategory.BULL} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Boi / Novilho</option>
                    <option value={AnimalCategory.COW} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Vaca Adulta</option>
                    <option value={AnimalCategory.CALF} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Bezerro(a) Lactante</option>
                    <option value={AnimalCategory.HEIFER} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>Novilha Recria</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block mb-1">
                      Peso Médio Atual (kg)
                    </label>
                    <div className="relative">
                      <Scale className="absolute left-2.5 top-1/2 -translate-y-1/2 text-theme-secondary" size={14} />
                      <input
                        type="number"
                        className="w-full pl-8 pr-2 py-1.5 bg-theme-card border border-theme rounded-xl font-bold text-xs focus:ring-2 focus:ring-green-700/20 focus:outline-none text-theme-primary"
                        value={manualWeight || ''}
                        placeholder="kg"
                        onChange={(e) => setManualWeight(Math.max(0, parseFloat(e.target.value) || 0))}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block mb-1">
                      Quantidade Cabeças
                    </label>
                    <input
                      type="number"
                      className="w-full px-3 py-1.5 bg-theme-card border border-theme rounded-xl font-bold text-xs focus:ring-2 focus:ring-green-700/20 focus:outline-none text-theme-primary"
                      value={manualQuantity || ''}
                      placeholder="cabeças"
                      onChange={(e) => setManualQuantity(Math.max(0, parseInt(e.target.value) || 0))}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Weather / Season selection */}
            <div>
              <label className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block mb-2">
                Época / Estação do Ano (Clima)
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setSeason('dry')}
                  className={`py-3 px-4 rounded-2xl border text-xs font-black transition-all text-center flex flex-col items-center justify-center gap-1 ${
                    season === 'dry' 
                      ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300' 
                      : 'border-theme text-theme-secondary hover:bg-theme-secondary dark:hover:bg-theme-secondary'
                  }`}
                >
                  <span className="text-sm">🔥 Seca</span>
                  <span className="text-[9px] font-bold text-theme-secondary">Pasto fibroso, pouca proteína</span>
                </button>
                
                <button
                  onClick={() => setSeason('rainy')}
                  className={`py-3 px-4 rounded-2xl border text-xs font-black transition-all text-center flex flex-col items-center justify-center gap-1 ${
                    season === 'rainy' 
                      ? 'border-green-700 bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400' 
                      : 'border-theme text-theme-secondary hover:bg-theme-secondary dark:hover:bg-theme-secondary'
                  }`}
                >
                  <span className="text-sm">🌧️ Águas</span>
                  <span className="text-[9px] font-bold text-theme-secondary">Pasto verde farto, falta mineral</span>
                </button>
              </div>
            </div>

            {/* Note text info */}
            <div className="p-5 bg-amber-50 dark:bg-amber-950/40 border-l-4 border-l-amber-500 border border-amber-200 dark:border-amber-800 rounded-2xl flex items-start gap-3">
              <Info className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={18} />
              <p className="text-sm md:text-base text-amber-900 dark:text-amber-200 leading-relaxed font-semibold">
                {nutritionParameters.recommendationGuide}
              </p>
            </div>
          </div>
        </div>

        {/* Results Columns */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Main Intake card indicators */}
          <div className="bg-theme-card border border-theme p-6 md:p-8 rounded-3xl shadow-sm space-y-6 text-theme-primary">
            <h3 className="font-serif italic font-bold text-green-700 dark:text-green-400 text-base border-b pb-2">2. Consumo Sugerido e Planejamento</h3>

            <p className="text-[11px] text-theme-secondary">Informe o consumo por animal que está no rótulo do produto ou que o seu técnico indicou. O app só faz as contas.</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-5 bg-theme-card border border-theme rounded-2xl shadow-sm space-y-2 text-theme-primary">
                <label className="text-[9px] font-black uppercase text-green-700 dark:text-green-400 block">Sal / Suplemento Mineral</label>
                <div className="flex items-baseline gap-1.5">
                  <input
                    type="number" min={0} inputMode="decimal"
                    className="w-28 px-2 py-1 bg-theme-card border border-theme rounded-lg text-xl font-black text-green-700 dark:text-green-400"
                    value={consumoMineralG || ''}
                    placeholder="0"
                    onChange={(e) => setConsumoMineralG(Math.max(0, parseFloat(e.target.value) || 0))}
                  />
                  <span className="text-xs text-theme-secondary font-extrabold">g / animal / dia</span>
                </div>
                {nutritionParameters.pctPVMineral != null && (
                  <p className="text-[10px] text-theme-secondary">= {nutritionParameters.pctPVMineral.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}% do peso vivo médio</p>
                )}
                <p className="text-[11px] text-theme-secondary leading-normal font-medium pt-1">Fornecer limpo e à vontade no cocho.</p>
              </div>
              <div className="p-5 bg-theme-card border border-theme rounded-2xl shadow-sm space-y-2 text-theme-primary">
                <label className="text-[9px] font-black uppercase text-green-700 dark:text-green-400 block">Proteinado</label>
                <div className="flex items-baseline gap-1.5">
                  <input
                    type="number" min={0} inputMode="decimal"
                    className="w-28 px-2 py-1 bg-theme-card border border-theme rounded-lg text-xl font-black text-green-700 dark:text-green-400"
                    value={consumoProteinadoG || ''}
                    placeholder="0"
                    onChange={(e) => setConsumoProteinadoG(Math.max(0, parseFloat(e.target.value) || 0))}
                  />
                  <span className="text-xs text-theme-secondary font-extrabold">g / animal / dia</span>
                </div>
                {nutritionParameters.pctPVProtein != null && (
                  <p className="text-[10px] text-theme-secondary">= {nutritionParameters.pctPVProtein.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}% do peso vivo médio</p>
                )}
                <p className="text-[11px] text-theme-secondary leading-normal font-medium pt-1">Consumo conforme o rótulo do produto.</p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <label className="text-[10px] font-black uppercase text-theme-secondary">Peso da saca (kg):</label>
              <input
                type="number" min={0} inputMode="decimal"
                className="w-20 px-2 py-1 bg-theme-card border border-theme rounded-lg font-bold text-theme-primary"
                value={pesoSacaKg || ''}
                placeholder="ex.: 25"
                onChange={(e) => setPesoSacaKg(Math.max(0, parseFloat(e.target.value) || 0))}
              />
            </div>

            {/* Total Herd Demands */}
            <div className="border border-theme p-5 rounded-2xl bg-theme-secondary space-y-4 text-theme-primary">
              <span className="text-[9px] font-black uppercase text-theme-secondary tracking-wider block">Consumo Agregado p/ o Lote Inteiro ({currentQuantity} cab.)</span>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-1">
                  <span className="text-[10px] text-theme-secondary font-bold block">Demanda Mineral Diária:</span>
                  <span className="text-base font-black text-theme-primary">{nutritionParameters.dailyMineralLotKg.toFixed(1)} kg/dia</span>
                  <div className="flex items-center gap-1 bg-theme-card px-2 py-0.5 rounded-lg border border-theme w-fit text-[9px] font-black text-green-700 dark:text-green-400 text-theme-primary">
                    <ShoppingBag size={10} /> {nutritionParameters.sacksPerMonthMineral != null ? `${nutritionParameters.sacksPerMonthMineral} sacas de ${pesoSacaKg} kg / mês` : 'informe o consumo e o peso da saca'}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] text-theme-secondary font-bold block">Demanda Proteica Diária:</span>
                  <span className="text-base font-black text-theme-primary">{nutritionParameters.dailyProteinLotKg.toFixed(1)} kg/dia</span>
                  <div className="flex items-center gap-1 bg-theme-card px-2 py-0.5 rounded-lg border border-theme w-fit text-[9px] font-black text-green-700 dark:text-green-400 text-theme-primary">
                    <ShoppingBag size={10} /> {nutritionParameters.sacksPerMonthProtein != null ? `${nutritionParameters.sacksPerMonthProtein} sacas de ${pesoSacaKg} kg / mês` : 'informe o consumo e o peso da saca'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Supply / Stock integration matching */}
          <div className="bg-theme-card border border-theme p-6 rounded-3xl shadow-sm space-y-4 text-theme-primary">
            <h4 className="font-serif italic font-bold text-sm text-green-700 dark:text-green-400 flex items-center gap-1.5">
              <Warehouse size={16} /> Verificação de Estoque Disp.
            </h4>
            <p className="text-xs text-theme-secondary">
              Suprimentos cruzados do estoque de ração e sais minerais no inventário rural central:
            </p>

            <div className="space-y-2">
              {matchedInventoryStocks.map(item => {
                // "includes('ra')" casava com "mineral" e tratava sal mineral
                // como proteinado. Agora: proteinado/ração pelo nome; o resto é mineral.
                const isProtein = /prote|ra[çc][ãa]o/i.test(item.name);
                const dailyRate = isProtein ? nutritionParameters.dailyProteinLotKg : nutritionParameters.dailyMineralLotKg;
                const emSaca = /sac|pct/i.test(item.unit);
                // Saca: só converte com o peso da saca informado (antes presumia 30 kg).
                const balanceKg = emSaca ? (pesoSacaKg > 0 ? item.quantity * pesoSacaKg : 0) : item.quantity;
                const daysLeft = dailyRate > 0 ? Math.floor(balanceKg / dailyRate) : 0;

                return (
                  <div key={item.id} className="flex justify-between items-center bg-theme-secondary p-3 rounded-xl border border-theme text-xs text-theme-primary">
                    <div>
                      <span className="font-black text-theme-primary block">{item.name}</span>
                      <span className="text-[9px] text-theme-secondary uppercase font-bold">Saldo: {item.quantity} {item.unit}{balanceKg > 0 && emSaca ? ` (${balanceKg} kg)` : ''}{emSaca && !(pesoSacaKg > 0) ? ' — informe o peso da saca' : ''}</span>
                    </div>
                    <div className="text-right">
                      {daysLeft > 0 ? (
                        <span className={`px-2 py-0.5 rounded-full font-black text-[9px] uppercase ${
                          daysLeft < 7 ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' : 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                        }`}>
                          Dura {daysLeft} dias de trato
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-theme-secondary dark:bg-theme-secondary text-theme-secondary rounded-full font-black text-[9px] uppercase">
                          Informe o consumo
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {matchedInventoryStocks.length === 0 && (
                <div className="text-center py-6 text-xs italic text-theme-secondary bg-theme-secondary border border-theme rounded-2xl text-theme-primary">
                  Nenhum sal mineral ou proteinado identificado no estoque rural ativo.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}