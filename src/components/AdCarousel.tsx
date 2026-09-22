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
import { anunciosDoSlot, urlDeImagemSegura, urlDeVideoSegura } from '../lib/anuncios';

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
  const [pausado, setPausado] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      fsQuery(collection(db, 'advertisements'), where('active', '==', true)),
      snap => setTodos(snap.docs.map(d => ({ ...(d.data() as Advertisement), id: d.id }))),
      () => setTodos([]), // silencioso: publicidade nunca deve travar o app
    );
    return unsub;
  }, []);

  // A janela de datas é reavaliada a cada snapshot e a cada troca de
  // slide; não precisa de relógio próprio, porque o app não fica aberto
  // dias a fio sem nenhum dos dois acontecer.
  const ads = useMemo(() => anunciosDoSlot(todos, slot), [todos, slot]);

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
      {video ? (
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
      onMouseEnter={() => setPausado(true)}
      onMouseLeave={() => setPausado(false)}
      // Foco do teclado conta como "está lendo isto": React propaga
      // focus/blur dos filhos por aqui, então tabular até o link também
      // segura o carrossel.
      onFocus={() => setPausado(true)}
      onBlur={() => setPausado(false)}
      // No celular não existe "passar o mouse por cima": o equivalente é
      // encostar o dedo. Precisa do onTouchEnd junto, senão o carrossel
      // ficava parado pra sempre depois do primeiro toque.
      onTouchStart={() => setPausado(true)}
      onTouchEnd={() => setPausado(false)}
      onTouchCancel={() => setPausado(false)}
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
