/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Regras puras de seleção de publicidade — separadas do componente pra
// poderem ser testadas sem React e sem Firebase. O carrossel só desenha;
// quem decide O QUE aparece, ONDE e QUANDO é este arquivo.

import { Advertisement, AdSlot } from '../types';
import { diaLocalBR } from './dataCotacao';

// Os espaços publicitários do app. O admin escolhe em quais telas cada
// anúncio aparece; a ordem aqui é a ordem mostrada no Painel.
export const AD_SLOTS: { id: AdSlot; label: string; descricao: string }[] = [
  { id: 'painel', label: 'Painel', descricao: 'Topo da tela inicial, acima do nome da fazenda' },
  { id: 'cotacoes', label: 'Cotações', descricao: 'Acima da lista de preços de mercado' },
  { id: 'consultor_ia', label: 'Consultor IA', descricao: 'Acima do campo de perguntas' },
  { id: 'estoque', label: 'Estoque e Suprimentos', descricao: 'Acima dos alertas de estoque' },
  { id: 'nutricao', label: 'Cálculo Nutrição', descricao: 'Acima do cartão de nutrição' },
  { id: 'animais', label: 'Animais', descricao: 'Acima da lista de lotes' },
  { id: 'pastos', label: 'Pastos', descricao: 'Acima da lista de pastos' },
];

export const AD_SLOT_IDS: AdSlot[] = AD_SLOTS.map(s => s.id);

export function rotuloDoSlot(slot: AdSlot): string {
  return AD_SLOTS.find(s => s.id === slot)?.label ?? slot;
}

/**
 * Dia de hoje no calendário brasileiro (UTC-3), no formato "AAAA-MM-DD".
 *
 * Por que não `new Date().toISOString().slice(0,10)`: às 21h no Brasil o
 * UTC já virou o dia seguinte. Com a conta errada, um anúncio com
 * `endDate` de hoje sumiria 3 horas antes da hora, e um agendado pra
 * amanhã começaria a aparecer hoje à noite — em campanha paga isso é
 * veiculação fora do período contratado.
 */
export function hojeBR(agora?: string | Date): string {
  // Já veio um dia pronto ("AAAA-MM-DD"): devolve como está. Sem isto,
  // diaLocalBR("2026-09-22") leria a data como meia-noite UTC e voltaria
  // um dia, jogando toda a janela de veiculação 24h pra trás.
  if (typeof agora === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(agora)) return agora;
  const instante = agora instanceof Date ? agora.toISOString() : (agora ?? new Date().toISOString());
  return diaLocalBR(instante) ?? new Date().toISOString().slice(0, 10);
}

/** true se `hoje` está dentro da janela de veiculação do anúncio. */
export function dentroDaJanela(ad: Pick<Advertisement, 'startDate' | 'endDate'>, hoje: string): boolean {
  if (ad.startDate && ad.startDate > hoje) return false;
  if (ad.endDate && ad.endDate < hoje) return false;
  return true;
}

/**
 * true se o anúncio deve aparecer neste espaço.
 *
 * Anúncio SEM lista de espaços aparece em todos — os anúncios cadastrados
 * antes desta funcionalidade não têm o campo, e some-los de repente seria
 * tirar do ar campanha que já está contratada. Lista vazia (`[]`) conta
 * como "nenhum espaço marcado", e aí o anúncio não aparece em lugar
 * nenhum: foi uma escolha explícita do admin, não falta de dado.
 */
export function apareceNoSlot(ad: Pick<Advertisement, 'slots'>, slot: AdSlot): boolean {
  if (ad.slots === undefined || ad.slots === null) return true;
  if (!Array.isArray(ad.slots)) return true;
  return ad.slots.includes(slot);
}

/**
 * Anúncios que devem rodar num espaço, já ordenados. Filtra por ativo,
 * janela de datas e espaço. Nunca devolve nada "provisório": se não há
 * anúncio válido, devolve lista vazia e o carrossel não desenha nada.
 */
export function anunciosDoSlot(
  ads: Advertisement[] | null | undefined,
  slot: AdSlot,
  agora?: string | Date,
): Advertisement[] {
  if (!Array.isArray(ads)) return [];
  const hoje = hojeBR(agora);
  return ads
    .filter(a => a && a.active === true)
    .filter(a => dentroDaJanela(a, hoje))
    .filter(a => apareceNoSlot(a, slot))
    .sort(compararOrdem);
}

// Ordem estável: `order` primeiro; empate resolvido por data de criação e
// depois por id. Sem o desempate, dois anúncios com o mesmo `order` (o que
// acontecia porque o Painel usava `ads.length`, que repete depois de uma
// exclusão) trocavam de posição a cada render.
//
// É exportada porque o Painel Admin precisa listar na MESMA ordem que o
// carrossel: com `order` repetido (os anúncios antigos), uma ordenação sem
// desempate mostrava ao admin uma sequência diferente da que o usuário vê,
// e aí clicar "subir" movia o anúncio errado.
export function compararOrdem(a: Advertisement, b: Advertisement): number {
  const oa = Number.isFinite(a.order) ? a.order : Number.MAX_SAFE_INTEGER;
  const ob = Number.isFinite(b.order) ? b.order : Number.MAX_SAFE_INTEGER;
  if (oa !== ob) return oa - ob;
  const ca = a.createdAt || '';
  const cb = b.createdAt || '';
  if (ca !== cb) return ca < cb ? -1 : 1;
  return String(a.id).localeCompare(String(b.id));
}

/** Próximo `order` livre — evita a colisão que `ads.length` produzia. */
export function proximaOrdem(ads: Advertisement[]): number {
  const valores = ads.map(a => (Number.isFinite(a.order) ? a.order : -1));
  return valores.length ? Math.max(...valores) + 1 : 0;
}

/**
 * Endereço de mídia aceito numa tag <img>: https, ou data URL de imagem
 * (é assim que o upload do Painel guarda a imagem dentro do Firestore).
 *
 * `safeUrl` sozinho não serve aqui: ele rejeita `data:`, que é justamente
 * o formato do upload. E aceitar "qualquer string" abriria `javascript:`
 * num campo que o admin preenche à mão.
 */
export function urlDeImagemSegura(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const s = valor.trim();
  if (!s) return undefined;
  if (/^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/i.test(s)) return s;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Endereço aceito num <iframe> de vídeo: só https, e só dos domínios de
 * player conhecidos. Um iframe aponta pra dentro da nossa origem se
 * receber um caminho relativo, e executa o que vier — por isso a lista é
 * fechada em vez de "qualquer https".
 */
const DOMINIOS_DE_VIDEO = [
  'www.youtube.com', 'youtube.com', 'www.youtube-nocookie.com', 'youtube-nocookie.com',
  'youtu.be', 'player.vimeo.com', 'vimeo.com',
];

export function urlDeVideoSegura(valor: unknown): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const s = valor.trim();
  if (!s) return undefined;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:') return undefined;
  if (!DOMINIOS_DE_VIDEO.includes(u.hostname.toLowerCase())) return undefined;
  return normalizarEmbed(u);
}

const ID_YOUTUBE = /^[A-Za-z0-9_-]{6,20}$/;

// O admin costuma colar o link que aparece na barra do navegador
// ("youtube.com/watch?v=ID", "youtube.com/shorts/ID"), que NÃO funciona
// dentro de um iframe — o YouTube recusa com "refused to connect" e o
// anúncio fica um retângulo preto. Converte pro endereço de incorporação.
//
// Shorts entra aqui porque hoje é o formato em que a agência costuma
// entregar o criativo em vídeo; /live também, para transmissão gravada.
function normalizarEmbed(u: URL): string {
  const host = u.hostname.toLowerCase();
  const partes = u.pathname.replace(/^\/+/, '').split('/');

  if (host === 'youtu.be') {
    return ID_YOUTUBE.test(partes[0]) ? embedYoutube(partes[0]) : u.href;
  }

  if (host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com')) {
    if (u.pathname === '/watch') {
      const id = u.searchParams.get('v');
      return id && ID_YOUTUBE.test(id) ? embedYoutube(id) : u.href;
    }
    // /shorts/ID, /live/ID, /v/ID — nenhum desses é incorporável como
    // está; só /embed/ID já vem pronto.
    if (['shorts', 'live', 'v'].includes(partes[0]) && ID_YOUTUBE.test(partes[1] || '')) {
      return embedYoutube(partes[1]);
    }
    return u.href;
  }

  if (host === 'vimeo.com') {
    if (!/^\d+$/.test(partes[0])) return u.href;
    // Vídeo "não listado" do Vimeo tem um hash de privacidade no caminho
    // (vimeo.com/123456789/9f8e7d6c5b). Descartar esse hash fazia o
    // player responder "Private video" — ele precisa ir no parâmetro h.
    const hash = partes[1];
    return /^[A-Za-z0-9]+$/.test(hash || '')
      ? `https://player.vimeo.com/video/${partes[0]}?h=${hash}`
      : `https://player.vimeo.com/video/${partes[0]}`;
  }

  return u.href;
}

function embedYoutube(id: string): string {
  return `https://www.youtube-nocookie.com/embed/${id}`;
}
