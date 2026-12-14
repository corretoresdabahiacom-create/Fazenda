/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Consentimento para cookies e armazenamento no navegador.
//
// O Agro Gestão não usa analytics, pixel de anúncio nem rastreamento.
// O que ele guarda no navegador é ESSENCIAL (sessão de login do Firebase,
// tema claro/escuro, propriedade ativa, modo demonstração) e não depende
// de consentimento: sem isso o app não funciona.
//
// O que DEPENDE de consentimento é conteúdo de TERCEIROS que pode gravar
// cookies próprios: hoje, os vídeos de anúncio do YouTube e do Vimeo.
// Enquanto a pessoa não permitir, o vídeo não é carregado — aparece um
// aviso com um botão para carregar só aquele vídeo.
//
// Se um dia entrar analytics ou pixel, ele deve ler `permiteTerceiros()`
// (ou criar uma categoria nova aqui) ANTES de carregar qualquer script.

/** Mude ao alterar as categorias: quem já escolheu vê o banner de novo. */
export const VERSAO_CONSENTIMENTO = '2026-12-14';

const CHAVE = 'agro_consentimento_cookies';

export interface Consentimento {
  versao: string;
  /** Conteúdo de terceiros que pode gravar cookies (vídeos de anúncio). */
  terceiros: boolean;
  /** Quando a escolha foi feita (ISO). */
  em: string;
}

/** Armazenamento mínimo que usamos — injetável para teste. */
export interface Armazenamento {
  getItem(chave: string): string | null;
  setItem(chave: string, valor: string): void;
  removeItem(chave: string): void;
}

function armazenamentoPadrao(): Armazenamento | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    // Safari em modo privado antigo e iframes com storage bloqueado
    // lançam ao TOCAR em localStorage.
    return null;
  }
}

const ouvintes = new Set<() => void>();

/** Escolha gravada e válida para a versão atual; null se ainda não escolheu. */
export function lerConsentimento(arm: Armazenamento | null = armazenamentoPadrao()): Consentimento | null {
  if (!arm) return null;
  try {
    const bruto = arm.getItem(CHAVE);
    if (!bruto) return null;
    const c = JSON.parse(bruto) as Partial<Consentimento>;
    if (c.versao !== VERSAO_CONSENTIMENTO || typeof c.terceiros !== 'boolean') return null;
    return { versao: c.versao, terceiros: c.terceiros, em: String(c.em ?? '') };
  } catch {
    return null;
  }
}

/** Grava a escolha e avisa quem está ouvindo (banner, carrossel de anúncios). */
export function gravarConsentimento(
  terceiros: boolean,
  arm: Armazenamento | null = armazenamentoPadrao(),
  agora: Date = new Date(),
): Consentimento {
  const c: Consentimento = { versao: VERSAO_CONSENTIMENTO, terceiros, em: agora.toISOString() };
  try { arm?.setItem(CHAVE, JSON.stringify(c)); } catch { /* sem storage: vale só nesta aba */ }
  ultimaEscolhaEmMemoria = c;
  ouvintes.forEach(f => f());
  return c;
}

/** Apaga a escolha: o banner volta a aparecer. */
export function revogarConsentimento(arm: Armazenamento | null = armazenamentoPadrao()) {
  try { arm?.removeItem(CHAVE); } catch { /* sem storage */ }
  ultimaEscolhaEmMemoria = null;
  ouvintes.forEach(f => f());
}

// Sem localStorage a escolha ainda precisa valer até a aba fechar,
// senão o banner reaparece a cada troca de tela.
let ultimaEscolhaEmMemoria: Consentimento | null = null;

export function escolhaAtual(arm: Armazenamento | null = armazenamentoPadrao()): Consentimento | null {
  return lerConsentimento(arm) ?? ultimaEscolhaEmMemoria;
}

export function permiteTerceiros(arm: Armazenamento | null = armazenamentoPadrao()): boolean {
  return escolhaAtual(arm)?.terceiros === true;
}

export function ouvirConsentimento(f: () => void): () => void {
  ouvintes.add(f);
  return () => { ouvintes.delete(f); };
}

// Pedido para reabrir o banner (link "Preferências de cookies" no rodapé).
const pedidosDeAbrir = new Set<() => void>();
export function abrirPreferenciasDeCookies() {
  pedidosDeAbrir.forEach(f => f());
}
export function ouvirPedidoDePreferencias(f: () => void): () => void {
  pedidosDeAbrir.add(f);
  return () => { pedidosDeAbrir.delete(f); };
}
