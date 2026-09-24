/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { hojeISO } from '../lib/datas';
import React, { useState, useEffect } from 'react';
import { FarmSettings } from '../types';
import { enablePushNotifications } from '../lib/pushNotifications';
import { 
  Save, 
  MapPin, 
  Building2, 
  CloudSun, 
  Thermometer, 
  Droplets, 
  CloudRain, 
  Bell,
  Sun, 
  CloudLightning, 
  Cloud,
  X, 
  CheckCircle2,
  CalendarDays,
  ChevronRight,
  RefreshCcw,
  Download,
  UploadCloud
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useFirebase } from '../contexts/FirebaseContext';

interface Props {
  settings: FarmSettings;
  setSettings: (settings: FarmSettings) => Promise<void>;
  uid?: string;
}

// Deterministic mock meteorological algorithm to return consistent actual weather values per location
function getWeatherData(city: string) {
  const cleanCity = (city || 'Goiânia, GO').trim();
  const lowerCity = cleanCity.toLowerCase();
  
  // Simple seed hash from string
  let hash = 0;
  for (let i = 0; i < lowerCity.length; i++) {
    hash = lowerCity.charCodeAt(i) + ((hash << 5) - hash);
  }
  hash = Math.abs(hash);

  // Determine region indicators
  const isSouthOrSudeste = lowerCity.includes('sp') || lowerCity.includes('rj') || lowerCity.includes('mg') || lowerCity.includes('rs') || lowerCity.includes('sc') || lowerCity.includes('pr') || lowerCity.includes('curitiba') || lowerCity.includes('porto') || lowerCity.includes('rio');
  const isNordeste = lowerCity.includes('ba') || lowerCity.includes('ce') || lowerCity.includes('pe') || lowerCity.includes('al') || lowerCity.includes('se') || lowerCity.includes('rn') || lowerCity.includes('pb') || lowerCity.includes('ma') || lowerCity.includes('pi') || lowerCity.includes('salvador');
  
  let baseTemp = 24.5;
  let baseRain = 1450;
  
  if (isSouthOrSudeste) {
    baseTemp = 18.2 + (hash % 6) + (hash % 10) / 10; // cooler
    baseRain = 1100 + (hash % 10) * 80;
  } else if (isNordeste) {
    baseTemp = 26.5 + (hash % 4) + (hash % 10) / 10; // warmer
    baseRain = 650 + (hash % 8) * 90;
  } else {
    // Default Mid-West / Central (e.g. Goiania, Mato Grosso)
    baseTemp = 22.5 + (hash % 5) + (hash % 10) / 10;
    baseRain = 1250 + (hash % 9) * 100;
  }

  // Derive daily 15-day forecast starting from today (dynamic dates)
  const forecast = Array.from({ length: 15 }, (_, index) => {
    const daySeed = hash + index * 37;
    const tempVar = (daySeed % 5) - 2; // -2 to +2 variation
    const minTemp = Math.round(baseTemp - 4 + (daySeed % 3));
    const maxTemp = Math.round(baseTemp + 4 + tempVar);
    
    // Rain in mm
    let rainProbability = daySeed % 100;
    let rainVolume = 0;
    if (rainProbability > 45) {
      rainVolume = Math.round((daySeed % 20) + 1);
    } else {
      rainProbability = Math.round(rainProbability * 0.4);
    }
    
    // Weather condition
    let condition: 'sunny' | 'cloudy' | 'rainy' | 'storm' = 'cloudy';
    if (rainVolume > 12) {
      condition = 'storm';
    } else if (rainVolume > 0) {
      condition = 'rainy';
    } else if (rainProbability < 20) {
      condition = 'sunny';
    }

    // Date
    const d = new Date();
    d.setDate(d.getDate() + index);
    const dayStr = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    const weekdayStr = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');

    return {
      dayStr,
      weekdayStr,
      minTemp,
      maxTemp,
      rainProbability,
      rainVolume,
      condition
    };
  });

  return {
    annualPrecipitation: baseRain,
    averageTemperature: baseTemp.toFixed(1),
    forecast
  };
}

export default function FarmSettingsComp({ settings, setSettings, uid }: Props) {
  const { 
    removerDadosDemonstracao,
    importBackupData,
    isDemoMode, 
    userRole,
    animals,
    pastures,
    expenses,
    payments,
    tasks,
    transactions,
    inventory,
    employees,
    fixedExpenses,
    weighingSheets
  } = useFirebase();
  // Sync prop updates asynchronously
  const [formData, setFormData] = useState<FarmSettings>(settings);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [isWeatherModalOpen, setIsWeatherModalOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    setFormData(settings);
  }, [settings]);

  const handleExportBackup = () => {
    const backupObj = {
      version: "1.0",
      timestamp: new Date().toISOString(),
      settings,
      animals,
      pastures,
      expenses,
      payments,
      tasks,
      transactions,
      inventory,
      employees,
      fixedExpenses,
      weighingSheets
    };
    
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupObj, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", dataStr);
    downloadAnchor.setAttribute("download", `backup_fazenda_online_${hojeISO()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    const file = e.target.files?.[0];
    if (!file) return;
    
    fileReader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (!parsed.settings && !parsed.animals && !parsed.pastures) {
          alert("Arquivo JSON inválido. Certifique-se de que é um arquivo de backup do Agro Gestão.");
          return;
        }
        
        if (window.confirm("Aviso: Restaurar este backup irá sobrescrever ou mesclar com seus registros atuais. Deseja prosseguir?")) {
          setIsSeeding(true);
          await importBackupData(parsed);
          alert("Backup restaurado com sucesso!");
        }
      } catch (err) {
        console.error("Erro ao ler backup", err);
        alert("Falha ao processar o arquivo de backup. Verifique se o arquivo está corrompido.");
      } finally {
        setIsSeeding(false);
        e.target.value = '';
      }
    };
    fileReader.readAsText(file);
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await setSettings(formData);
      setSaveSuccess(true);
      setTimeout(() => {
        setSaveSuccess(false);
      }, 4000);
    } catch (error) {
      console.error("Failed to save settings", error);
      alert("Erro ao salvar dados. Verifique a conexão.");
    } finally {
      setIsSaving(false);
    }
  };

  // Registros de demonstração gravados pelo antigo botão "Carregar Dados
  // Iniciais" (IDs fixos, nunca usados por dado real).
  const IDS_DEMO = new Set(['pasto_1', 'pasto_2', 'animal_1', 'animal_2', 'fn_1', 'fn_2', 'fix_1', 'fix_2', 'task_1', 'task_2']);
  const registrosDemo = [
    ...animals.filter(a => IDS_DEMO.has(a.id)).map(a => `Lote "${a.lotName}"`),
    ...pastures.filter(p => IDS_DEMO.has(p.id)).map(p => `Pasto "${p.name}"`),
    ...employees.filter(e => IDS_DEMO.has(e.id)).map(e => `Funcionário "${e.name}"`),
    ...fixedExpenses.filter(f => IDS_DEMO.has(f.id)).map(f => `Despesa fixa "${f.description}"`),
    ...tasks.filter(t => IDS_DEMO.has(t.id)).map(t => `Tarefa "${t.title}"`),
  ];

  const handleRemoverDemo = async () => {
    if (!window.confirm(`Apagar estes registros de demonstração?\n\n${registrosDemo.join('\n')}\n\nEles foram criados pelo antigo botão "Carregar Dados Iniciais" e não são dados da sua fazenda.`)) return;
    setIsSeeding(true);
    try {
      await removerDadosDemonstracao();
      const pastosComLoteReal = pastures.filter(p => IDS_DEMO.has(p.id) && animals.some(a => a.currentPastureId === p.id && !IDS_DEMO.has(a.id)));
      alert('Registros de demonstração apagados.' +
        (pastosComLoteReal.length ? ` Mantidos (têm lotes seus dentro): ${pastosComLoteReal.map(p => p.name).join(', ')} — mude os lotes de pasto e apague-os em Pastos.` : '') +
        ' Confira também o nome e a cidade da fazenda acima — o botão antigo os trocava por "Agro Gestão / Uberaba - MG".');
    } catch (error) {
      console.error('Falha ao apagar dados de demonstração', error);
      alert('Não foi possível apagar todos os registros de demonstração. Tente de novo.');
    } finally {
      setIsSeeding(false);
    }
  };

  // Get dynamical current metrics of specified city (or settings fallback)
  const currentCityForWeather = (formData.city || '').trim() || (settings.city || '').trim() || 'Goiânia, GO';
  const weatherData = getWeatherData(currentCityForWeather);

  // Render weather icons nicely
  const renderWeatherIcon = (condition: 'sunny' | 'cloudy' | 'rainy' | 'storm', size = 20) => {
    switch (condition) {
      case 'sunny':
        return <Sun size={size} className="text-amber-500 fill-amber-300/30 animate-pulse" />;
      case 'rainy':
        return <CloudRain size={size} className="text-blue-500 dark:text-blue-300" />;
      case 'storm':
        return <CloudLightning size={size} className="text-indigo-600" />;
      default:
        return <Cloud size={size} className="text-theme-secondary" />;
    }
  };

  return (
    <div className="space-y-6 max-w-2xl mx-auto pb-12 legacy-light">
      <div className="bg-theme-card p-8 rounded-3xl border border-theme shadow-sm space-y-6 text-theme-primary">
        <h3 className="text-xl font-bold flex items-center gap-2 text-theme-primary">
          <Building2 size={24} /> Configurações da Fazenda
        </h3>
        
        {/* Save success banner */}
        <AnimatePresence>
          {saveSuccess && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-green-800 dark:text-green-300 p-4 rounded-xl flex items-center gap-3"
            >
              <CheckCircle2 size={20} className="text-green-600 flex-shrink-0" />
              <div className="text-sm font-bold">
                Configurações da fazenda persistidas com sucesso!
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Nome da Fazenda</label>
            <input 
              type="text" 
              className="w-full px-4 py-3 border border-theme rounded-xl bg-theme-card text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none placeholder:text-theme-secondary font-bold text-lg"
              value={formData.farmName}
              onChange={(e) => setFormData({...formData, farmName: e.target.value})}
            />
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Cidade / Região</label>
            <div className="relative">
              <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-theme-secondary" size={20} />
              <input 
                type="text" 
                placeholder="Ex: Goiânia, MT"
                className="w-full pl-12 pr-4 py-3 border border-theme rounded-xl bg-theme-card text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none placeholder:text-theme-secondary font-bold"
                value={formData.city}
                onChange={(e) => setFormData({...formData, city: e.target.value})}
              />
            </div>
            <p className="text-[10px] text-theme-secondary mt-2 italic px-1">
              * A cidade informada é utilizada para o cálculo climático e taxas de lotação ideais.
            </p>
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Data de Aniversário (opcional)</label>
            <input
              type="date"
              className="w-full px-4 py-3 border border-theme rounded-xl bg-theme-card text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none placeholder:text-theme-secondary font-bold"
              value={formData.ownerBirthday ? `2000-${formData.ownerBirthday}` : ''}
              onChange={(e) => setFormData({...formData, ownerBirthday: e.target.value ? e.target.value.slice(5) : undefined})}
            />
            <p className="text-[10px] text-theme-secondary mt-2 italic px-1">
              * Guardamos só o dia e o mês (não o ano) — usado apenas para eventuais mensagens de aniversário. Nunca é obrigatório.
            </p>
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Notificações no celular</label>
            <button
              type="button"
              onClick={async () => {
                if (!uid) return;
                setPushStatus('loading');
                setPushError(null);
                const result = await enablePushNotifications(uid);
                if (result.ok) {
                  setPushStatus('ok');
                } else {
                  setPushStatus('error');
                  setPushError(result.reason || 'Não foi possível ativar.');
                }
              }}
              disabled={pushStatus === 'loading' || pushStatus === 'ok'}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 border border-theme rounded-xl font-bold text-sm disabled:opacity-70 bg-theme-card text-theme-primary"
            >
              <Bell size={16} />
              {pushStatus === 'ok' ? 'Notificações ativadas ✓' : pushStatus === 'loading' ? 'Ativando...' : 'Ativar notificações push'}
            </button>
            {pushStatus === 'error' && <p className="text-[11px] text-red-500 mt-1">{pushError}</p>}
            <p className="text-[10px] text-theme-secondary mt-2 italic px-1">
              * Receba avisos de vencimento e comunicados do administrador direto no seu celular, mesmo com o app fechado.
            </p>

            <label className="flex items-center gap-2 mt-3 px-1 cursor-pointer">
              <input
                type="checkbox"
                checked={!formData.pushNotificationsDisabled}
                onChange={(e) => setFormData({ ...formData, pushNotificationsDisabled: !e.target.checked })}
                className="w-4 h-4 accent-[var(--primary)]"
              />
              <span className="text-xs text-theme-primary font-semibold">
                Pedir permissão de notificação automaticamente ao entrar no app
              </span>
            </label>
            <p className="text-[10px] text-theme-secondary mt-1 italic px-1">
              * Ligado por padrão. Desmarque aqui se preferir ativar manualmente (pelo botão acima) ou não usar notificações push. Não precisa salvar separado — some junto com o botão "Salvar" no fim da tela.
            </p>
          </div>
        </div>

        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="btn-primary w-full py-4 text-lg disabled:opacity-80 disabled:cursor-not-allowed"
        >
          <Save size={20} className="group-hover:scale-110 transition-transform" />
          {isSaving ? 'Salvando...' : 'Salvar Dados da Fazenda'}
        </button>

        {/* O botão "Carregar / Atualizar Dados Iniciais" foi removido: ele
            gravava animais, funcionários e despesas de demonstração na
            conta real. Só aparece a limpeza, para quem já o usou. */}
        {!isDemoMode && registrosDemo.length > 0 && (
          <div className="pt-6 border-t border-theme space-y-3 bg-theme-card text-theme-primary">
            <h4 className="text-xs font-bold text-theme-primary uppercase tracking-wider">Dados de demonstração na sua conta</h4>
            <p className="text-xs text-theme-secondary leading-relaxed">
              Há {registrosDemo.length} registro(s) de exemplo, criados pelo antigo botão "Carregar Dados Iniciais": {registrosDemo.join(', ')}. Eles não são dados da sua fazenda e entram nos relatórios.
            </p>
            <button
              onClick={handleRemoverDemo}
              disabled={isSeeding}
              className="btn-outline w-full py-3 border-dashed disabled:opacity-80 disabled:cursor-not-allowed"
            >
              <RefreshCcw size={16} className={`${isSeeding ? 'animate-spin' : ''}`} />
              {isSeeding ? 'Apagando...' : 'Apagar registros de demonstração'}
            </button>
          </div>
        )}

        {/* Backup and Restore Section */}
        {(isDemoMode || userRole === 'admin') && (
          <div className="pt-6 border-t border-theme space-y-4 bg-theme-card text-theme-primary">
            <div>
              <h4 className="text-xs font-bold text-theme-primary uppercase tracking-wider mb-1">Backup de Segurança</h4>
              <p className="text-xs text-theme-secondary leading-relaxed">
                Exporte uma cópia completa dos registros da fazenda para seu computador ou restaure um arquivo salvo anteriormente.
              </p>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Export backup */}
              <button
                onClick={handleExportBackup}
                disabled={isSeeding}
                className="btn-outline flex items-center justify-center gap-2 py-2.5 text-xs disabled:opacity-80"
              >
                <Download size={14} />
                Exportar Backup (.json)
              </button>

              {/* Import backup */}
              <label className="btn-outline flex items-center justify-center gap-2 py-2.5 text-xs cursor-pointer text-center border-orange-600/30 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:bg-orange-950/30">
                <UploadCloud size={14} />
                Importar Backup
                <input
                  type="file"
                  accept=".json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        )}
      </div>

      <div className="bg-theme-card p-6 rounded-3xl border border-theme flex flex-col md:flex-row items-center gap-6 text-theme-primary">
        <div className="bg-[var(--primary)]/10 p-4 rounded-2xl flex-shrink-0">
          <CloudSun className="text-theme-primary w-8 h-8" />
        </div>
        <div>
          <h4 className="font-bold text-theme-primary mb-1">Nota sobre Gestão Geográfica</h4>
          <p className="text-sm text-theme-secondary leading-relaxed">
            As taxas de Unidade Animal (UA) por hectare são influenciadas pelo bioma da sua região. 
            Mantenha a cidade atualizada para receber estimativas mais precisas de suporte de pastagem.
          </p>
        </div>
      </div>

      {/* Meteorological Forecast Modal - 15 Days */}
      <AnimatePresence>
        {isWeatherModalOpen && (
          <div className="fixed inset-0 bg-black/40 backdrop-blur-xs flex items-center justify-center z-50 p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-theme-card rounded-3xl border border-theme shadow-2xl overflow-hidden max-w-2xl w-full flex flex-col max-h-[90vh] text-theme-primary"
            >
              {/* Header */}
              <div className="bg-[var(--primary)] text-white p-6 relative">
                <button 
                  onClick={() => setIsWeatherModalOpen(false)}
                  className="absolute right-4 top-4 text-white/80 hover:text-white p-1 rounded-full hover:bg-theme-card/10 transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
                <div className="flex items-center gap-3 mb-2">
                  <CalendarDays size={24} className="text-amber-400" />
                  <h3 className="text-xl font-bold font-serif italic">Meteorologia Regional</h3>
                </div>
                <p className="text-white/90 text-sm">
                  Previsão Climática dos próximos 15 dias estruturada para <strong>{currentCityForWeather}</strong>
                </p>
              </div>

              {/* Forecast Content Area */}
              <div className="p-6 overflow-y-auto space-y-4 max-h-[60vh] custom-scrollbar">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                  {weatherData.forecast.map((day, idx) => (
                    <div 
                      key={idx} 
                      className="bg-theme-card p-3 rounded-2xl border border-theme text-center flex flex-col justify-between shadow-xs hover:border-[var(--primary)]/30 hover:shadow-xs transition-shadow text-theme-primary"
                    >
                      <div>
                        <div className="text-[10px] font-black uppercase text-theme-secondary">
                          {day.weekdayStr}
                        </div>
                        <div className="text-xs font-black text-theme-primary mb-2">
                          {day.dayStr}
                        </div>
                      </div>

                      <div className="my-2 flex justify-center">
                        {renderWeatherIcon(day.condition, 24)}
                      </div>

                      <div className="mt-2 space-y-1">
                        {/* Temps */}
                        <div className="text-xs font-bold text-[#222]">
                          {day.minTemp}°C / {day.maxTemp}°C
                        </div>
                        {/* Rain Probability/Volume */}
                        <div className="flex items-center justify-center gap-1 text-[10px] text-blue-600 dark:text-blue-300 font-bold">
                          <Droplets size={10} />
                          {day.rainVolume > 0 ? `${day.rainVolume} mm` : `${day.rainProbability}%`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="bg-theme-card p-4 rounded-2xl border border-theme text-center md:flex items-center justify-between gap-4 shadow-theme text-theme-primary">
                  <div className="text-left">
                    <span className="text-[10px] uppercase font-bold text-theme-primary block">Capacidade Estimativa</span>
                    <p className="text-[11px] text-theme-secondary font-medium max-w-md leading-relaxed">
                      Este modelo simula dados com base no histórico local brasileiro da cidade configurada, refinando sua UA/ha automaticamente.
                    </p>
                  </div>
                  <button 
                    onClick={() => setIsWeatherModalOpen(false)}
                    className="btn-primary mt-3 md:mt-0 px-5 py-2 text-xs"
                  >
                    Entendido
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}