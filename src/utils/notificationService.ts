/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ObligationAlert } from './obligations';

// Só a permissão do navegador. O registro de push de verdade (token FCM
// salvo no servidor) é feito por lib/pushNotifications.ts. Antes este
// arquivo INVENTAVA um "FCM Token" com Math.random e a tela o exibia com
// o selo "ATIVADO", sem nada ter sido registrado.
export interface NotificationState {
  permission: NotificationPermission;
}

class NotificationServiceManager {
  private state: NotificationState = { permission: 'default' };

  constructor() {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      this.state.permission = Notification.permission;
      // Limpa o token falso que versões antigas gravaram no aparelho.
      try { localStorage.removeItem('fcm_token_cached'); localStorage.removeItem('fcm_subscribed_active'); } catch { /* sem armazenamento */ }
    }
  }

  atualizarPermissao(): NotificationState {
    if (typeof window !== 'undefined' && 'Notification' in window) this.state.permission = Notification.permission;
    return this.getState();
  }

  getState(): NotificationState {
    return { ...this.state };
  }

  // Trigger a push notification on screen
  sendLocalNotification(title: string, body: string) {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      console.warn("System notifications not supported in this frame.");
      return;
    }

    this.state.permission = Notification.permission;
    if (this.state.permission === 'granted') {
      const option = {
        body: body,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: 'farm-alert-system',
        requireInteraction: true // keeps it on screen until user clicks
      };
      // No Android, "new Notification()" dá erro: lá só funciona pelo
      // service worker. Usa o service worker quando houver.
      const viaSw = 'serviceWorker' in navigator
        ? navigator.serviceWorker.getRegistration().then(reg => (reg ? reg.showNotification(title, option).then(() => true) : false))
        : Promise.resolve(false);
      viaSw.catch(() => false).then(ok => {
        if (ok) return;
        try { new Notification(title, option); } catch (err) { console.error('Failed to construct system notification', err); }
      });
    } else {
      console.log(`Notification log (permission ${this.state.permission}): [${title}] ${body}`);
    }
  }

  // Scans all obligations & tasks to alert on pending items
  checkAndAlert(alerts: ObligationAlert[]) {
    if (alerts.length === 0) return;

    const overdueCount = alerts.filter(a => a.daysRemaining < 0).length;
    const dueTodayCount = alerts.filter(a => a.daysRemaining === 0).length;

    if (overdueCount > 0 || dueTodayCount > 0) {
      // Uma vez por dia para a mesma situação: a lista de alertas é
      // recalculada a cada tela aberta e antes o aviso do sistema voltava
      // 2,5 s depois de cada navegação.
      const chave = 'aviso_obrigacoes_mostrado';
      const d = new Date();
      const assinatura = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${overdueCount}|${dueTodayCount}`;
      try {
        if (sessionStorage.getItem(chave) === assinatura || localStorage.getItem(chave) === assinatura) return;
        localStorage.setItem(chave, assinatura);
      } catch { /* armazenamento indisponível: segue sem deduplicar */ }
      let message = '';
      if (dueTodayCount > 0) {
        message += `${dueTodayCount} obrigação(ões) vencendo HOJE. `;
      }
      if (overdueCount > 0) {
        message += `${overdueCount} obrigação(ões) com prazo ULTRAPASSADO.`;
      }

      this.sendLocalNotification(
        '⚠️ Alertas da Agro Gestão',
        `${message} Clique para abrir a Central de Obrigações.`
      );
    }
  }
}

export const NotificationService = new NotificationServiceManager();
