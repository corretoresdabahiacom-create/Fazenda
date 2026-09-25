// Service Worker do Agro Gestão — cuida de duas coisas:
// 1) Cache básico para o app funcionar como PWA instalável.
// 2) Recebimento de notificações push (Firebase Cloud Messaging) mesmo
//    com o app fechado.

// v3: descarta o cache antigo, que guardava tudo (inclusive /api/ e sites de fora).
// v4: descarta páginas guardadas antes, que podiam conter um link de convite.
const CACHE_NAME = 'agrogestao-shell-v4';
const APP_SHELL = ['/', '/index.html', '/manifest.json', '/icon-192.png?v=2', '/icon-512.png?v=2'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Estratégia "network-first": tenta a rede primeiro (pra nunca mostrar
// conteúdo desatualizado) e só usa o cache sem internet.
// Guarda SÓ os arquivos do próprio app (páginas, JS, CSS, ícones). Não
// guarda /api/ (cotações, clima: sem internet, mostrar valor antigo como
// se fosse de agora seria dado falso), nem Firestore ou sites de fora
// (antes guardava tudo, sem limite, e o armazenamento só crescia).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/dados/')) return;
  // Link de convite de fonte: o token não pode ficar guardado no aparelho.
  if (url.searchParams.has('convite')) return;
  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('/index.html') : undefined))
      )
  );
});

// -----------------------------------------------------------------------
// FIREBASE CLOUD MESSAGING — notificações push
//
// IMPORTANTE: preencha os valores abaixo com a MESMA configuração do
// Firebase já usada no resto do app (as mesmas variáveis VITE_FIREBASE_*
// que você já tem no Cloudflare Pages). Esses valores são públicos por
// natureza no Firebase — não são segredo — mas o service worker não
// consegue ler variáveis de ambiente do Vite, por isso precisam ser
// colados aqui manualmente.
// -----------------------------------------------------------------------
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');

try {
  firebase.initializeApp({
    apiKey: 'AIzaSyA1G7Pxzk8e_eUHSIhyKnQxzrk9DYGLZfU',
    authDomain: 'fazenda-online-4a6a6.firebaseapp.com',
    projectId: 'fazenda-online-4a6a6',
    storageBucket: 'fazenda-online-4a6a6.firebasestorage.app',
    messagingSenderId: '459270761665',
    appId: '1:459270761665:web:bcfe341adbc4086a4c7840',
  });

  const messaging = firebase.messaging();

  // Chamado quando chega uma notificação push com o app FECHADO ou em
  // segundo plano.
  messaging.onBackgroundMessage((payload) => {
    const title = payload.notification?.title || 'Agro Gestão';
    const options = {
      body: payload.notification?.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: payload.data,
    };
    self.registration.showNotification(title, options);
  });
} catch (e) {
  // Se a configuração ainda não foi preenchida, o app continua
  // funcionando normalmente — só as notificações push não vão chegar.
  console.warn('Firebase Messaging não configurado no service worker ainda:', e);
}

// Ao clicar na notificação, abre (ou foca) o app.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window' }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});
