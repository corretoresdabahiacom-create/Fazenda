/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Termos, Política de Privacidade e Política de Cookies em dois formatos:
//
//   - ModalDocumentoLegal: abre por cima de qualquer tela (login, rodapé,
//     banner de cookies) sem perder o que a pessoa estava fazendo;
//   - PaginaLegalPublica: página própria em /termos, /privacidade e
//     /cookies, que abre SEM login. Lojas de aplicativo, a tela de
//     consentimento do Google e os meios de pagamento pedem um endereço
//     público para esses documentos.

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { TextoDosTermos, VERSAO_DOS_TERMOS } from './TermosDeUso';
import { TextoDaPolitica, TextoDeCookies, VERSAO_DA_POLITICA } from './PoliticaDePrivacidade';
import { EMPRESA, dadosDaEmpresaPendentes, linhaDaEmpresa } from '../lib/empresa';

export type DocumentoLegal = 'termos' | 'privacidade' | 'cookies';

export const TITULO_DOCUMENTO: Record<DocumentoLegal, string> = {
  termos: 'Termos e Condições de Uso',
  privacidade: 'Política de Privacidade',
  cookies: 'Política de Cookies',
};

const CAMINHO: Record<DocumentoLegal, string> = {
  termos: '/termos',
  privacidade: '/privacidade',
  cookies: '/cookies',
};

/** Documento pedido pelo endereço (/termos, /privacidade, /cookies), ou null. */
export function documentoDaUrl(pathname: string): DocumentoLegal | null {
  const p = pathname.replace(/\/+$/, '').toLowerCase();
  const achado = (Object.keys(CAMINHO) as DocumentoLegal[]).find(d => CAMINHO[d] === p);
  return achado ?? null;
}

export function caminhoDoDocumento(doc: DocumentoLegal): string {
  return CAMINHO[doc];
}

function versaoDo(doc: DocumentoLegal): string {
  const iso = doc === 'termos' ? VERSAO_DOS_TERMOS : VERSAO_DA_POLITICA;
  return iso.split('-').reverse().join('/');
}

function Conteudo({ doc }: { doc: DocumentoLegal }) {
  if (doc === 'termos') return <TextoDosTermos />;
  if (doc === 'privacidade') return <TextoDaPolitica />;
  return (
    <>
      <p className="font-bold text-sm text-theme-primary">POLÍTICA DE COOKIES — {EMPRESA.nomeFantasia.toUpperCase()}</p>
      <p className="italic">Versão de {versaoDo('cookies')}. Faz parte da Política de Privacidade.</p>
      <TextoDeCookies />
    </>
  );
}

/** Linha com os dados da empresa; some enquanto ainda houver marcador. */
export function LinhaEmpresa({ className = '' }: { className?: string }) {
  const pendentes = dadosDaEmpresaPendentes();
  if (pendentes.includes('razaoSocial') || pendentes.includes('cnpj')) return null;
  return (
    <p className={className}>
      {linhaDaEmpresa()}
      {!pendentes.includes('endereco') && <> · {EMPRESA.endereco}</>}
      {' · '}{EMPRESA.email}
    </p>
  );
}

interface ModalProps {
  doc: DocumentoLegal;
  onFechar: () => void;
  /** Botão extra (ex.: "Aceitar Termos" no login). */
  acaoPrincipal?: { rotulo: string; onClick: () => void };
}

export function ModalDocumentoLegal({ doc, onFechar, acaoPrincipal }: ModalProps) {
  const caixa = useRef<HTMLDivElement | null>(null);
  // Guardado em ref: quem abre costuma passar uma função nova a cada
  // render, e o efeito abaixo não pode rodar de novo (roubaria o foco).
  const fechar = useRef(onFechar);
  fechar.current = onFechar;

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    caixa.current?.focus();
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); fechar.current(); }
    }
    document.addEventListener('keydown', aoTeclar);
    return () => {
      document.removeEventListener('keydown', aoTeclar);
      anterior?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[110]"
      onMouseDown={e => { if (e.target === e.currentTarget) onFechar(); }}
    >
      <div
        ref={caixa}
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-documento-legal"
        tabIndex={-1}
        className="bg-theme-card rounded-3xl border border-theme shadow-2xl p-6 max-w-lg w-full max-h-[85vh] flex flex-col outline-none"
      >
        <div className="flex items-start justify-between gap-2 mb-4">
          <h2 id="titulo-documento-legal" className="font-serif italic font-bold text-2xl text-[var(--primary)]">
            {TITULO_DOCUMENTO[doc]}
          </h2>
          <button onClick={onFechar} aria-label="Fechar"><X size={20} className="text-theme-secondary" /></button>
        </div>
        <div className="overflow-y-auto pr-2 space-y-4 text-xs text-theme-secondary leading-relaxed flex-1">
          <Conteudo doc={doc} />
        </div>
        <div className="mt-6 flex gap-3 pt-3 border-t border-theme">
          {acaoPrincipal && (
            <button
              onClick={acaoPrincipal.onClick}
              className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 px-4 rounded-xl font-bold transition-all text-xs"
            >
              {acaoPrincipal.rotulo}
            </button>
          )}
          <button
            onClick={onFechar}
            className="flex-1 border border-theme hover:bg-theme-secondary text-theme-primary py-2.5 px-4 rounded-xl font-semibold transition-all text-xs"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

/** Página pública, sem login, para /termos, /privacidade e /cookies. */
export function PaginaLegalPublica({ doc }: { doc: DocumentoLegal }) {
  useEffect(() => {
    document.title = `${TITULO_DOCUMENTO[doc]} — ${EMPRESA.nomeFantasia}`;
  }, [doc]);

  return (
    <div className="min-h-screen bg-theme-card">
      <main className="max-w-3xl mx-auto px-4 py-10">
        <a href="/" className="text-xs font-bold text-[var(--primary)] hover:underline">← Voltar para o {EMPRESA.nomeFantasia}</a>
        <h1 className="font-serif italic font-bold text-3xl text-[var(--primary)] mt-4 mb-6">{TITULO_DOCUMENTO[doc]}</h1>
        <div className="space-y-4 text-sm text-theme-secondary leading-relaxed">
          <Conteudo doc={doc} />
        </div>
        <nav className="mt-10 pt-4 border-t border-theme flex flex-wrap gap-4 text-xs">
          {(Object.keys(CAMINHO) as DocumentoLegal[]).filter(d => d !== doc).map(d => (
            <a key={d} href={CAMINHO[d]} className="font-semibold text-[var(--primary)] hover:underline">{TITULO_DOCUMENTO[d]}</a>
          ))}
        </nav>
        <LinhaEmpresa className="mt-4 text-[11px] text-theme-secondary" />
      </main>
    </div>
  );
}
