import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { FirebaseProvider } from './contexts/FirebaseContext.tsx';
import BannerCookies from './components/BannerCookies.tsx';
import { PaginaLegalPublica, documentoDaUrl } from './components/DocumentosLegais.tsx';
import './index.css';

// Registra o service worker (PWA + notificações push). Se falhar (ex:
// navegador sem suporte), o app continua funcionando normalmente.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('Não foi possível registrar o service worker:', err);
    });
  });
}

// /termos, /privacidade e /cookies abrem sem login e sem carregar o
// Firebase: são endereços públicos pedidos por lojas de aplicativo,
// pelo Google e pelos meios de pagamento.
const documentoPublico = documentoDaUrl(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {documentoPublico ? (
      <PaginaLegalPublica doc={documentoPublico} />
    ) : (
      <FirebaseProvider>
        <App />
      </FirebaseProvider>
    )}
    <BannerCookies />
  </StrictMode>
);