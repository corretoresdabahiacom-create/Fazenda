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
  Bell,
  CheckCircle2,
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

// O gerador de "previsão do tempo" falsa (getWeatherData) e o modal que
// o exibia foram removidos: o modal nunca abria e os números eram
// inventados a partir do nome da cidade.

export default function FarmSettingsComp({ settings, setSettings, uid }: Props) {
  const { 
    removerDadosDemonstracao,
    importBackupData,
    montarBackup,
    isDemoMode, 
    userRole,
    animals,
    pastures,
    tasks,
    employees,
    fixedExpenses,
  } = useFirebase();
  // Sync prop updates asynchronously
  const [formData, setFormData] = useState<FarmSettings>(settings);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [pushStatus, setPushStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [pushError, setPushError] = useState<string | null>(null);

  useEffect(() => {
    setFormData(settings);
  }, [settings]);

  const handleExportBackup = async () => {
    let backupObj: Record<string, unknown>;
    try {
      backupObj = await montarBackup();
    } catch {
      alert('Não foi possível montar o backup (arquivos dos documentos não baixaram). Verifique a internet e tente de novo.');
      return;
    }
    
    // Blob em vez de data: URL — backup com documentos anexados passa do
    // limite de tamanho de um link data: em vários navegadores.
    const url = URL.createObjectURL(new Blob([JSON.stringify(backupObj, null, 2)], { type: 'application/json' }));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute("href", url);
    downloadAnchor.setAttribute("download", `backup_agro_gestao_${hojeISO()}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileReader = new FileReader();
    const file = e.target.files?.[0];
    if (!file) return;
    
    fileReader.onload = async (event) => {
      let parsed: any;
      try {
        parsed = JSON.parse(event.target?.result as string);
      } catch {
        alert("Arquivo JSON inválido. Certifique-se de que é um arquivo de backup do Agro Gestão.");
        e.target.value = '';
        return;
      }
      try {
        if (!parsed || typeof parsed !== 'object' || (!parsed.settings && !parsed.animals && !parsed.pastures && !parsed.properties)) {
          alert("Arquivo JSON inválido. Certifique-se de que é um arquivo de backup do Agro Gestão.");
          return;
        }
        
        if (window.confirm("Restaurar este backup grava os registros do arquivo na sua conta: registros com o mesmo código são substituídos pela versão do arquivo e os demais continuam como estão. Deseja prosseguir?")) {
          setIsSeeding(true);
          await importBackupData(parsed);
          alert("Backup restaurado com sucesso!");
        }
      } catch (err) {
        // Erro na GRAVAÇÃO (o arquivo foi lido): mostra o motivo real, que
        // diz quanto já foi restaurado — não é arquivo corrompido.
        console.error("Erro ao restaurar backup", err);
        const msg = err instanceof Error && err.message && !err.message.startsWith('{') ? err.message : 'Não foi possível restaurar o backup. Verifique a internet e tente de novo.';
        alert(msg);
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
              * A cidade aparece no Painel e no relatório em PDF, já vem preenchida na busca de Cotações e permite que o administrador envie avisos por cidade. Ela não é usada no clima: os alertas de clima usam a localização cadastrada em Propriedades.
            </p>
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-theme-secondary mb-1 block">Data de Aniversário (opcional)</label>
            {/* Apagar grava '' (e não undefined): o salvamento usa
                merge e descarta campos undefined, então a data antiga
                continuava gravada e não havia como removê-la. */}
            <div className="flex gap-2">
              <input
                type="date"
                className="flex-1 min-w-0 px-4 py-3 border border-theme rounded-xl bg-theme-card text-theme-primary focus:ring-2 focus:ring-[var(--primary)]/20 focus:outline-none placeholder:text-theme-secondary font-bold"
                value={formData.ownerBirthday ? `2000-${formData.ownerBirthday}` : ''}
                onChange={(e) => setFormData({...formData, ownerBirthday: e.target.value ? e.target.value.slice(5) : ''})}
              />
              {formData.ownerBirthday && (
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, ownerBirthday: '' })}
                  className="btn-outline px-3 text-xs shrink-0"
                >
                  Remover
                </button>
              )}
            </div>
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
              * Ligado por padrão. Desmarque aqui se preferir ativar manualmente (pelo botão acima) ou não usar notificações push. Não precisa salvar separado — é gravado junto, pelo botão "Salvar Dados da Fazenda" logo abaixo.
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
                Exporte para seu computador uma cópia de todos os registros de todas as propriedades (inclusive arquivos anexados em Documentos e as configurações) ou restaure um arquivo salvo anteriormente.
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

      {/* A "Nota sobre Gestão Geográfica" dizia que a cidade refinava a
          lotação (UA/ha). Nenhum cálculo usa a cidade — saiu. */}
    </div>
  );
}