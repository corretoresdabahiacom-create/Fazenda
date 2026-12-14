/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query as fsQuery, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Advertisement, AdContentType, AdSlot } from '../types';
import { ChevronLeft, ChevronRight, Pause } from 'lucide-react';
import { safeUrl } from '../lib/safeUrl';
import { anunciosDoSlot, hojeBR, urlDeImagemSegura, urlDeVideoSegura } from '../lib/anuncios';
import { permiteTerceiros, ouvirConsentimento, abrirPreferenciasDeCookies } from '../lib/consentimentoCookies';

const INTERVALO_MS = 6000;

interface Props {
  /** Espaço publicitário desta tela — decide quais anúncios aparecem. */
  slot: AdSlot;
  className?: string;
}

/**
 * Carrossel de publicidade, alimentado pelo Painel Admin.
 *
 * Roda sozinho e PARA enquanto o mouse está em cima (ou enquanto o foco do
 * teclado está dentro dele) — sem isso, o anúncio trocava debaixo do
 * cursor de quem ia clicar, levando a pessoa pro anunciante errado.
 */
export default function AdCarousel({ slot, className = '' }: Props) {
  const [todos, setTodos] = useState<Advertisement[]>([]);
  const [index, setIndex] = useState(0);
  // Três motivos independentes de pausa. Um booleano só não servia: o
  // dedo saía da tela (despausa) e o navegador disparava logo em seguida
  // o mouseenter de compatibilidade (pausa de novo), deixando o carrossel
  // travado pra sempre no celular.
  const [sobMouse, setSobMouse] = useState(false);
  const [sobDedo, setSobDedo] = useState(false);
  const [comFoco, setComFoco] = useState(false);
  const pausado = sobMouse || sobDedo || comFoco;

  // Vídeo do YouTube/Vimeo pode gravar cookies do provedor: só carrega
  // com consentimento para conteúdo de terceiros, ou quando a pessoa pede
  // aquele vídeo específico ("Carregar vídeo", vale até sair da tela).
  const [terceirosOk, setTerceirosOk] = useState(() => permiteTerceiros());
  const [videosLiberados, setVideosLiberados] = useState<Set<string>>(() => new Set());
  useEffect(() => ouvirConsentimento(() => setTerceirosOk(permiteTerceiros())), []);

  useEffect(() => {
    const unsub = onSnapshot(
      fsQuery(collection(db, 'advertisements'), where('active', '==', true)),
      snap => setTodos(snap.docs.map(d => ({ ...(d.data() as Advertisement), id: d.id }))),
      () => setTodos([]), // silencioso: publicidade nunca deve travar o app
    );
    return unsub;
  }, []);

  // A janela de datas precisa de relógio próprio: ninguém grava nada no
  // Firestore de madrugada, então sem isto uma campanha com data final
  // "hoje" continuaria rodando na aba aberta depois da meia-noite — a
  // mesma veiculação fora do prazo contratado, só que na outra ponta.
  const hoje = useDiaBrasileiro();
  const ads = useMemo(() => anunciosDoSlot(todos, slot, hoje), [todos, slot, hoje]);

  // Se a lista encolher (anúncio desativado, campanha vencida), o índice
  // pode ficar além do fim. Volta pro começo em vez de mostrar vazio.
  useEffect(() => {
    setIndex(i => (ads.length === 0 ? 0 : i % ads.length));
  }, [ads.length]);

  const semAnimacao = useMovimentoReduzido();
  const abaVisivel = useAbaVisivel();
  const rodando = ads.length > 1 && !pausado && !semAnimacao && abaVisivel;

  useEffect(() => {
    if (!rodando) return;
    const timer = setInterval(() => setIndex(i => (i + 1) % ads.length), INTERVALO_MS);
    return () => clearInterval(timer);
  }, [rodando, ads.length]);

  if (ads.length === 0) return null;

  const ad = ads[index % ads.length];

  function irPara(delta: number) {
    setIndex(i => (i + delta + ads.length) % ads.length);
  }

  const imagem = urlDeImagemSegura(ad.imageUrl);
  const video = ad.type === AdContentType.VIDEO ? urlDeVideoSegura(ad.videoUrl) : undefined;
  const link = safeUrl(ad.linkUrl);

  const miolo = (
    <div className="p-4">
      {video && !terceirosOk && !videosLiberados.has(ad.id) ? (
        <div className="aspect-video w-full rounded-xl bg-theme-secondary flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-theme-secondary">
          <p>Este anúncio é um vídeo de um site externo, que pode gravar cookies próprios.</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              // Dentro do link do anunciante: sem isto o toque abriria o site dele.
              onClick={e => { e.preventDefault(); e.stopPropagation(); setVideosLiberados(v => new Set(v).add(ad.id)); }}
              className="bg-[var(--primary)] text-white font-bold px-3 py-1.5 rounded-lg"
            >
              Carregar vídeo
            </button>
            <button
              type="button"
              onClick={e => { e.preventDefault(); e.stopPropagation(); abrirPreferenciasDeCookies(); }}
              className="border border-theme font-bold px-3 py-1.5 rounded-lg"
            >
              Preferências de cookies
            </button>
          </div>
        </div>
      ) : video ? (
        <div className="aspect-video w-full rounded-xl overflow-hidden bg-black">
          <iframe
            src={video}
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            title={ad.title || 'Anúncio em vídeo'}
          />
        </div>
      ) : imagem ? (
        <img
          src={imagem}
          alt={ad.title || ad.text || 'Publicidade'}
          loading="lazy"
          className="w-full rounded-xl object-cover max-h-48"
        />
      ) : null}
      {ad.title && <h3 className="font-bold text-theme-primary mt-2">{ad.title}</h3>}
      {ad.text && <p className="text-sm text-theme-secondary mt-1 whitespace-pre-line">{ad.text}</p>}
    </div>
  );

  return (
    <section
      aria-label="Publicidade"
      className={`bg-theme-card border border-theme rounded-2xl relative ${className}`}
      // Evento de PONTEIRO com pointerType "mouse", não onMouseEnter: o
      // navegador dispara mouseenter de compatibilidade logo depois de um
      // toque, e com onMouseEnter o carrossel travava pausado pra sempre
      // no celular, depois do primeiro toque em qualquer lugar dele.
      onPointerEnter={e => { if (e.pointerType === 'mouse') setSobMouse(true); }}
      onPointerLeave={e => { if (e.pointerType === 'mouse') setSobMouse(false); }}
      onPointerCancel={() => setSobMouse(false)}
      // Foco do teclado conta como "está lendo isto": React propaga
      // focus/blur dos filhos por aqui, então tabular até o link também
      // segura o carrossel.
      onFocus={() => setComFoco(true)}
      onBlur={() => setComFoco(false)}
      // No celular não existe "passar o mouse por cima": o equivalente é
      // encostar o dedo, e a pausa vale só enquanto o dedo está na tela.
      onTouchStart={() => setSobDedo(true)}
      onTouchEnd={() => setSobDedo(false)}
      onTouchCancel={() => setSobDedo(false)}
    >
      <div className="flex items-center gap-2 px-4 pt-2">
        <p className="text-[9px] uppercase font-bold text-theme-secondary tracking-wider">Publicidade</p>
        {ad.advertiser && (
          <p className="text-[9px] uppercase font-bold text-theme-secondary/70 truncate">· {ad.advertiser}</p>
        )}
        {pausado && ads.length > 1 && !semAnimacao && (
          <span className="ml-auto flex items-center gap-1 text-[9px] font-bold text-theme-secondary/70">
            <Pause size={9} /> pausado
          </span>
        )}
      </div>

      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer sponsored nofollow"
          className="block hover:opacity-90 transition-opacity"
        >
          {miolo}
        </a>
      ) : miolo}

      {ads.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => irPara(-1)}
            className="absolute left-1 top-1/2 -translate-y-1/2 bg-theme-card/80 backdrop-blur rounded-full p-1.5 shadow-md text-theme-secondary"
            aria-label="Anúncio anterior"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            onClick={() => irPara(1)}
            className="absolute right-1 top-1/2 -translate-y-1/2 bg-theme-card/80 backdrop-blur rounded-full p-1.5 shadow-md text-theme-secondary"
            aria-label="Próximo anúncio"
          >
            <ChevronRight size={16} />
          </button>
          <div className="flex justify-center gap-1 pb-2">
            {ads.map((a, i) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={`Anúncio ${i + 1} de ${ads.length}`}
                aria-current={i === index % ads.length}
                className={`w-1.5 h-1.5 rounded-full ${i === index % ads.length ? 'bg-primary' : 'bg-theme-secondary'}`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// Quem marcou "reduzir movimento" no sistema não deve levar carrossel
// girando sozinho na cara — é gatilho de enjoo e de crise vestibular.
// Nesse caso o anúncio fica parado e só troca pelas setas.
function useMovimentoReduzido(): boolean {
  const [valor, setValor] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setValor(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setValor(e.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return valor;
}

// Dia do calendário brasileiro, reavaliado de tempos em tempos e sempre
// que a aba volta ao primeiro plano. Só muda de valor na virada do dia,
// então não causa re-render desnecessário no resto do tempo.
function useDiaBrasileiro(): string {
  const [dia, setDia] = useState(() => hojeBR());
  useEffect(() => {
    const conferir = () => setDia(atual => {
      const agora = hojeBR();
      return agora === atual ? atual : agora;
    });
    const timer = setInterval(conferir, 5 * 60 * 1000);
    document.addEventListener?.('visibilitychange', conferir);
    return () => {
      clearInterval(timer);
      document.removeEventListener?.('visibilitychange', conferir);
    };
  }, []);
  return dia;
}

// Aba em segundo plano não precisa girar anúncio: o timer continuaria
// avançando e a pessoa voltaria no meio de um slide que nunca viu, além
// de gastar bateria à toa.
function useAbaVisivel(): boolean {
  const [visivel, setVisivel] = useState(true);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onChange = () => setVisivel(!document.hidden);
    onChange();
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return visivel;
}
