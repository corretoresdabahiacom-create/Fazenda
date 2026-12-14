/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Aviso de cookies, na primeira visita e sempre que a pessoa pedir pelo
// link "Preferências de cookies" do rodapé.
//
// Fica fora do App (em main.tsx), para aparecer também na tela de login
// e nas páginas públicas. Não bloqueia o uso: o essencial funciona de
// qualquer jeito, e "Só os essenciais" é tão fácil quanto "Aceitar" —
// a ANPD considera irregular esconder a recusa atrás de mais cliques.

import { useEffect, useState } from 'react';
import { Cookie } from 'lucide-react';
import {
  escolhaAtual, gravarConsentimento, ouvirConsentimento, ouvirPedidoDePreferencias,
} from '../lib/consentimentoCookies';
import { ModalDocumentoLegal } from './DocumentosLegais';

export default function BannerCookies() {
  const [aberto, setAberto] = useState(() => escolhaAtual() === null);
  const [verPolitica, setVerPolitica] = useState(false);
  const [terceiros, setTerceiros] = useState(() => escolhaAtual()?.terceiros ?? false);

  useEffect(() => ouvirPedidoDePreferencias(() => {
    setTerceiros(escolhaAtual()?.terceiros ?? false);
    setAberto(true);
  }), []);
  useEffect(() => ouvirConsentimento(() => {
    setTerceiros(escolhaAtual()?.terceiros ?? false);
  }), []);

  if (!aberto) return null;

  function escolher(permitir: boolean) {
    gravarConsentimento(permitir);
    setAberto(false);
  }

  return (
    <>
      <div
        role="region"
        aria-label="Aviso de cookies"
        className="fixed inset-x-0 bottom-0 z-[105] p-3 sm:p-4 pointer-events-none"
      >
        <div className="pointer-events-auto max-w-2xl mx-auto bg-theme-card border border-theme rounded-2xl shadow-2xl p-4 space-y-3 text-xs text-theme-secondary">
          <div className="flex items-start gap-2">
            <Cookie size={18} className="text-[var(--primary)] shrink-0 mt-0.5" />
            <p>
              Usamos só o armazenamento <strong>essencial</strong> para o aplicativo funcionar (login e preferências).
              Não usamos analytics nem pixel de anúncios. Vídeos de anúncio do YouTube e do Vimeo podem gravar
              cookies próprios e só carregam se você permitir.{' '}
              <button type="button" onClick={() => setVerPolitica(true)} className="font-bold text-[var(--primary)] underline">
                Política de Cookies
              </button>
            </p>
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input type="checkbox" checked disabled className="h-4 w-4" />
            <span>Essenciais (sempre ativos)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={terceiros}
              onChange={e => setTerceiros(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Conteúdo de terceiros (vídeos de anúncio)</span>
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={() => escolher(false)}
              className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2 px-3 rounded-xl font-bold"
            >
              Só os essenciais
            </button>
            <button
              type="button"
              onClick={() => escolher(terceiros)}
              className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2 px-3 rounded-xl font-bold"
            >
              Salvar escolha
            </button>
            <button
              type="button"
              onClick={() => escolher(true)}
              className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2 px-3 rounded-xl font-bold"
            >
              Aceitar todos
            </button>
          </div>
        </div>
      </div>
      {verPolitica && <ModalDocumentoLegal doc="cookies" onFechar={() => setVerPolitica(false)} />}
    </>
  );
}
