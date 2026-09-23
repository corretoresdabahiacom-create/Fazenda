import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  X, 
  CheckCircle, 
  AlertTriangle, 
  Calendar, 
  Receipt, 
  Clock, 
  Info,
  Check,
  BellRing
} from 'lucide-react';
import { ObligationAlert } from '../utils/obligations';
import { NotificationService } from '../utils/notificationService';
import { enablePushNotifications } from '../lib/pushNotifications';
import { auth } from '../lib/firebase';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  alerts: ObligationAlert[];
  onMarkConcluded: (alert: ObligationAlert) => Promise<void>;
}

export default function ObligationsDrawer({ isOpen, onClose, alerts, onMarkConcluded }: Props) {
  // Store session-level dismissed alert keys.
  // "Se o usuário fechar sem concluir a mensagem continuará aparecendo"
  // This complies: if they hide it temporarily, it is hidden in the current local state,
  // but continues to belong in the alerts count and reappears next session or toggle.
  const [softDismissedIds, setSoftDismissedIds] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState<string | null>(null);

  const [notificationState, setNotificationState] = useState(() => NotificationService.getState());
  const [pushStatus, setPushStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [ativandoPush, setAtivandoPush] = useState(false);

  // Registro REAL: gera o token do aparelho no Firebase Cloud Messaging e
  // o guarda na conta (lib/pushNotifications.ts). Só diz "ativado" se
  // isso deu certo.
  const handleSubscribeNotifications = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setPushStatus({ ok: false, msg: 'Entre na sua conta para ativar as notificações.' }); return; }
    setAtivandoPush(true);
    const r = await enablePushNotifications(uid);
    setAtivandoPush(false);
    setNotificationState(NotificationService.atualizarPermissao());
    setPushStatus(r.ok
      ? { ok: true, msg: 'Notificações ativadas neste aparelho.' }
      : { ok: false, msg: r.reason || 'Não foi possível ativar as notificações.' });
  };

  const handleTestNotification = () => {
    NotificationService.sendLocalNotification(
      '🔔 Teste de aviso',
      'Se você está vendo isto, este aparelho mostra os avisos de prazo do app.'
    );
  };

  const visibleAlerts = alerts.filter(a => !softDismissedIds.includes(a.id));

  const handleConclude = async (alert: ObligationAlert) => {
    setIsProcessing(alert.id);
    try {
      await onMarkConcluded(alert);
    } catch (error) {
      console.error('Erro ao concluir obrigação:', error);
    } finally {
      setIsProcessing(null);
    }
  };

  const handleSoftDismiss = (alertId: string) => {
    setSoftDismissedIds(prev => [...prev, alertId]);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Overlay mask */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 pointer-events-auto"
          />

          {/* Drawer container */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-y-0 right-0 w-full max-w-md bg-white border-l border-[#e5e0d8] shadow-2xl z-50 flex flex-col pointer-events-auto"
          >
            {/* Header */}
            <div className="p-6 border-b border-[#e5e0d8] flex items-center justify-between bg-[#fcfaf7]">
              <div>
                <h3 className="font-serif italic font-bold text-xl text-[#3d5a45] flex items-center gap-2">
                  <Clock size={20} className="text-[#3d5a45]" />
                  Central de Obrigações
                </h3>
                <p className="text-[#8d8a86] text-xs mt-0.5 font-medium">
                  Acompanhamento de prazos e vencimentos
                </p>
              </div>
              <button
                onClick={onClose}
                className="p-2 hover:bg-[#f5f2ed] rounded-xl text-[#6d6a66] hover:text-[#2d2a26] transition-colors"
                title="Fechar Painel"
                id="close-obligations-drawer-btn"
              >
                <X size={20} />
              </button>
            </div>

            {/* Content List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Notificações: status real (permissão do navegador + resultado
                  do registro no Firebase Cloud Messaging). */}
              <div className="p-4 bg-[#3d5a45]/5 border border-[#3d5a45]/10 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-[#3d5a45] dark:text-[#5fa875] font-extrabold text-[10px] uppercase">Avisos no celular / computador</div>
                  <span className="text-[9px] font-bold text-[#3d5a45] bg-[#3d5a45]/10 dark:bg-[#5fa875]/20 px-1.5 py-0.5 rounded">
                    {notificationState.permission === 'granted' ? 'PERMITIDO' : notificationState.permission === 'denied' ? 'BLOQUEADO' : 'NÃO ATIVADO'}
                  </span>
                </div>
                <p className="text-[10.5px] text-zinc-500 dark:text-zinc-400 leading-normal font-medium">
                  Receba avisos sobre tarefas vencendo hoje e contas com prazo vencido.
                  {notificationState.permission === 'denied' && ' O navegador está bloqueando os avisos deste site: libere nas configurações do navegador.'}
                </p>
                <div className="flex flex-col gap-2 pt-1">
                  <button
                    onClick={handleSubscribeNotifications}
                    disabled={ativandoPush || notificationState.permission === 'denied'}
                    className="btn-primary text-xs uppercase text-center py-2 disabled:opacity-60"
                  >
                    {ativandoPush ? 'Ativando...' : notificationState.permission === 'granted' ? 'Registrar este aparelho de novo' : 'Ativar notificações neste aparelho'}
                  </button>
                  {notificationState.permission === 'granted' && (
                    <button onClick={handleTestNotification} className="btn-outline text-xs uppercase text-center py-1.5">
                      🔔 Mostrar aviso de teste
                    </button>
                  )}
                  {pushStatus && (
                    <p className={`text-[10.5px] font-semibold ${pushStatus.ok ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>{pushStatus.msg}</p>
                  )}
                </div>
              </div>

              {alerts.length === 0 ? (
                <div className="text-center py-12 px-4">
                  <div className="w-16 h-16 bg-[#3d5a45]/10 rounded-full flex items-center justify-center mx-auto mb-4">
                    <CheckCircle size={32} className="text-[#3d5a45]" />
                  </div>
                  <h4 className="font-bold text-[#2d2a26] text-sm">Nenhuma obrigação próxima!</h4>
                  <p className="text-xs text-[#8d8a86] mt-1 max-w-[240px] mx-auto leading-relaxed">
                    Parabéns! Todas as suas tarefas e contas a pagar estão em dia ou longe do vencimento.
                  </p>
                </div>
              ) : visibleAlerts.length === 0 ? (
                <div className="text-center py-12 px-4">
                  <div className="w-16 h-16 bg-[#f5f2ed] rounded-full flex items-center justify-center mx-auto mb-4">
                    <Info size={32} className="text-[#8d8a86]" />
                  </div>
                  <h4 className="font-bold text-[#2d2a26] text-sm">Itens ocultados temporariamente</h4>
                  <p className="text-xs text-[#8d8a86] mt-1 max-w-[240px] mx-auto leading-relaxed">
                    Você ocultou as mensagens nesta visualização, mas as obrigações continuam ativas até serem concluídas.
                  </p>
                  <button 
                    onClick={() => setSoftDismissedIds([])}
                    className="btn-ghost mt-4 text-xs"
                    id="reset-hidden-alerts-btn"
                  >
                    Mostrar todos ({alerts.length})
                  </button>
                </div>
              ) : (
                visibleAlerts.map((alert) => {
                  // Determine cards colors based on overdue rules
                  // daysRemaining < 0 -> Overdue (Red)
                  // daysRemaining === 0 -> Today (Yellow)
                  // daysRemaining > 0 -> Upcoming (White/Cream/Light Orange border)
                  const isOverdue = alert.daysRemaining < 0;
                  const isToday = alert.daysRemaining === 0;

                  let cardClasses = '';
                  let badgeClasses = '';
                  let badgeText = '';

                  if (isOverdue) {
                    cardClasses = 'border-l-4 border-l-red-500 border border-[#e5e0d8] bg-red-50/60 shadow-sm';
                    badgeClasses = 'bg-red-100 text-red-700 border border-red-200';
                    const absDays = Math.abs(alert.daysRemaining);
                    badgeText = `ATRASADO Há ${absDays} ${absDays === 1 ? 'dia' : 'dias'}!`;
                  } else if (isToday) {
                    cardClasses = 'border-l-4 border-l-amber-500 border border-[#e5e0d8] bg-amber-50 shadow-sm';
                    badgeClasses = 'bg-amber-100 text-amber-800 border border-amber-200';
                    badgeText = 'VENCE HOJE!';
                  } else {
                    cardClasses = 'border-l-4 border-l-[#3d5a45] border border-[#e5e0d8] bg-white hover:border-[#3d5a45]/30 transition-all shadow-sm';
                    badgeClasses = 'bg-[#3d5a45]/10 text-[#3d5a45] border border-[#3d5a45]/20';
                    badgeText = `Vence em ${alert.daysRemaining} ${alert.daysRemaining === 1 ? 'dia' : 'dias'}`;
                  }

                  return (
                    <motion.div
                      key={alert.id}
                      layout
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.9, opacity: 0 }}
                      className={`p-5 rounded-2xl relative flex flex-col gap-3 ${cardClasses}`}
                    >
                      {/* Top Bar inside Card */}
                      <div className="flex items-start justify-between gap-2">
                        <span className={`text-[10px] uppercase font-black px-2.5 py-1 rounded-full ${badgeClasses}`}>
                          {badgeText}
                        </span>
                        
                        {/* Soft Dismiss Item close button */}
                        <button
                          onClick={() => handleSoftDismiss(alert.id)}
                          className="p-1 hover:bg-black/5 rounded-lg text-[#8d8a86] hover:text-[#2d2a26] transition-colors"
                          title="Ocultar provisoriamente"
                          id={`dismiss-alert-${alert.id}`}
                        >
                          <X size={14} />
                        </button>
                      </div>

                      {/* Info layout */}
                      <div className="flex gap-3">
                        <div className="p-2.5 rounded-xl bg-white border border-[#e5e0d8] text-[#3d5a45] h-fit self-start shadow-inner">
                          {alert.type === 'task' ? (
                            <Calendar size={18} />
                          ) : (
                            <Receipt size={18} />
                          )}
                        </div>
                        <div className="space-y-1">
                          <h4 className="text-sm font-bold text-[#2d2a26] leading-snug">
                            {alert.title}
                          </h4>
                          <p className="text-xs text-[#6d6a66] leading-relaxed">
                            {alert.description}
                          </p>
                          {alert.value !== undefined && (
                            <p className="text-sm font-black text-[#3d5a45] mt-1">
                              R$ {alert.value.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                            </p>
                          )}
                          <p className="text-[10px] text-[#8d8a86] mt-1 font-mono uppercase">
                            Prazo: {alert.dueDate.split('-').reverse().join('/')}
                          </p>
                        </div>
                      </div>

                      {/* Card Action footer */}
                      <div className="flex items-center justify-end gap-2 mt-2 pt-3 border-t border-dashed border-[#e5e0d8]">
                        <button
                          onClick={() => handleSoftDismiss(alert.id)}
                          className="btn-outline text-xs px-3 py-1.5"
                          id={`soft-close-btn-${alert.id}`}
                        >
                          Fechar
                        </button>
                        <button
                          onClick={() => handleConclude(alert)}
                          disabled={isProcessing === alert.id}
                          className="btn-primary flex items-center gap-1.5 text-xs px-4 py-1.5 disabled:opacity-50"
                          id={`conclude-btn-${alert.id}`}
                        >
                          {isProcessing === alert.id ? (
                            <span className="w-3.5 h-3.5 border-2 border-white/25 border-t-white rounded-full animate-spin" />
                          ) : (
                            <Check size={14} />
                          )}
                          Concluir
                        </button>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>

            {/* Help/Disclaimer Footer banner */}
            {alerts.length > 0 && (
              <div className="p-4 bg-[#fcfaf7] border-t border-[#e5e0d8] flex gap-3 text-xs text-[#6d6a66] leading-relaxed">
                <Info size={16} className="text-[#3d5a45] shrink-0 mt-0.5" />
                <span className="font-medium">
                  <strong>Aviso:</strong> A opção <em>Fechar</em> apenas oculta a mensagem no seu navegador atual. Ela continuará atualizando o prazo diariamente e voltará a aparecer até que você selecione <strong>Concluir</strong>.
                </span>
              </div>
            )}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}