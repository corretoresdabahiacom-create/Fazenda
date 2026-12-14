/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Rodapé discreto, presente em todas as telas, para o usuário avisar de
// um erro sem sair de onde está.
//
// O aviso vai para o Firestore, não direto para o e-mail, por três
// motivos práticos: o admin vê tudo num lugar só no Painel, dá pra
// marcar o que já foi resolvido, e nada se perde se o cliente de e-mail
// da pessoa estiver quebrado ou ausente (celular sem app de e-mail
// configurado é comum no campo). O botão de e-mail continua ali como
// alternativa, para quem preferir escrever direto.
//
// Gravado o relato, o app ainda chama /api/avisar-admin-erro, que manda
// a notificação para o CELULAR do administrador. Essa chamada é
// deliberadamente "pode falhar": o registro que importa já está no
// Firestore e o Painel Admin o mostra de qualquer jeito.

import React, { useEffect, useRef, useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { authFetch } from '../lib/authFetch';
import { AlertCircle, X, Check, Mail } from 'lucide-react';
import { ErrorReport } from '../types';
import { EMAIL_SUPORTE, APP_VERSAO } from '../lib/versao';
import { ModalDocumentoLegal, LinhaEmpresa, type DocumentoLegal } from './DocumentosLegais';
import { abrirPreferenciasDeCookies } from '../lib/consentimentoCookies';

interface Props {
  /** Tela em que o usuário está — vai junto no aviso. */
  tela: string;
  /** Padding extra, para telas cujo contêiner não tem (Clima). */
  className?: string;
}

const MAX_MENSAGEM = 2000;

// Um mailto: muito longo é CORTADO em silêncio — o limite varia por
// sistema e cliente de e-mail, e há muito tempo se fala em ~2000
// caracteres para a URL inteira. Como o texto vai codificado (cada
// acento e cada quebra de linha viram três caracteres), 2000 letras
// digitadas passam fácil de 4000 na URL. Preferimos cortar nós mesmos,
// num ponto conhecido, e DIZER que cortamos, a deixar o relato chegar
// truncado sem que ninguém perceba.
const LIMITE_MAILTO = 900;

export default function RodapeAviso({ tela, className = '' }: Props) {
  const [aberto, setAberto] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Termos, Privacidade e Cookies ficam a um toque de qualquer tela.
  const [documento, setDocumento] = useState<DocumentoLegal | null>(null);

  // Identifica a "sessão" de abertura do modal. Se a pessoa fechar
  // enquanto o envio está no ar, a resposta que chega depois pertence a
  // uma sessão que já acabou e não pode mexer na tela: antes disso, ela
  // deixava `enviado` ligado, e na próxima vez que o modal abrisse a
  // pessoa via "Aviso enviado. Obrigado." sem ter escrito nada.
  const sessao = useRef(0);
  const dialogoRef = useRef<HTMLDivElement | null>(null);
  const gatilhoRef = useRef<HTMLButtonElement | null>(null);

  function fechar() {
    sessao.current += 1;
    setAberto(false);
    setEnviando(false);
    setEnviado(false);
    setErro(null);
    // Devolve o foco a quem abriu: sem isso, quem navega por teclado
    // volta para o começo da página a cada vez que fecha o aviso.
    gatilhoRef.current?.focus();
  }

  // Esc fecha, e o Tab não escapa para trás do modal. Uma caixa que
  // cobre o aplicativo inteiro e não responde ao Esc parece travada.
  useEffect(() => {
    if (!aberto) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        fechar();
        return;
      }
      if (e.key !== 'Tab') return;
      const caixa = dialogoRef.current;
      if (!caixa) return;
      const focaveis = caixa.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])',
      );
      if (focaveis.length === 0) return;
      const primeiro = focaveis[0];
      const ultimo = focaveis[focaveis.length - 1];
      const ativo = document.activeElement;
      // O teste "está fora da caixa" vale para os DOIS sentidos. Só no
      // Shift+Tab, o Tab para frente escapava exatamente quando mais
      // importa: ao aparecer a tela de "Aviso enviado", o textarea e o
      // botão de envio somem, o foco cai no <body> — que não é nem o
      // primeiro nem o último elemento da caixa — e o Tab seguinte
      // levava a pessoa para o aplicativo inteiro atrás do modal.
      const fora = !caixa.contains(ativo);
      if (e.shiftKey && (ativo === primeiro || fora)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && (ativo === ultimo || fora)) {
        e.preventDefault();
        primeiro.focus();
      }
    }
    document.addEventListener('keydown', aoTeclar);
    return () => document.removeEventListener('keydown', aoTeclar);
  }, [aberto]);

  // Ao trocar o formulário pela confirmação, o elemento que tinha o foco
  // some do DOM e o foco vai parar no <body>. Trazê-lo de volta para a
  // caixa mantém o leitor de tela dentro do diálogo e faz o Esc
  // continuar funcionando sem um clique antes.
  useEffect(() => {
    if (enviado) dialogoRef.current?.focus();
  }, [enviado]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    const texto = mensagem.trim();
    if (!texto || enviando) return;
    const minhaSessao = sessao.current;
    setEnviando(true);
    setErro(null);
    try {
      const id = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const relato: ErrorReport = {
        id,
        mensagem: texto.slice(0, MAX_MENSAGEM),
        tela,
        email: auth.currentUser?.email ?? null,
        uid: auth.currentUser?.uid ?? null,
        // Navegador e versão economizam uma ida e volta de perguntas
        // ("em que celular?", "qual versão?") antes de investigar.
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 300) : '',
        appVersao: APP_VERSAO,
        criadoEm: new Date().toISOString(),
        resolvido: false,
      };
      await setDoc(doc(db, 'errorReports', id), relato);
      // O texto sai do campo assim que ele está gravado, mesmo que a
      // pessoa já tenha fechado a caixa: deixá-lo ali faria com que, ao
      // reabrir, ela visse o próprio relato como se não tivesse sido
      // enviado — e mandasse de novo.
      setMensagem('');

      // Push para o celular do administrador. Sem await bloqueante no
      // caminho do usuário: ele já pode fechar a caixa: o relato está
      // salvo. Falha aqui não é falha do aviso.
      authFetch('/api/avisar-admin-erro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ relatoId: id }),
      }).catch(() => {});

      if (sessao.current !== minhaSessao) return;
      setEnviado(true);
    } catch {
      // Nunca engolir a falha: se o aviso não foi gravado, a pessoa
      // precisa saber, senão fica esperando resposta de algo que nunca
      // chegou. O caminho do e-mail fica oferecido logo ali.
      if (sessao.current !== minhaSessao) return;
      setErro('Não consegui registrar o aviso agora. Use o botão de e-mail abaixo — a mensagem vai junto.');
    } finally {
      if (sessao.current === minhaSessao) setEnviando(false);
    }
  }

  const cortadoNoEmail = mensagem.length > LIMITE_MAILTO;
  const assunto = encodeURIComponent(`Agro Gestão ${APP_VERSAO} — aviso de erro em ${tela}`);
  const corpo = encodeURIComponent(
    `${mensagem.slice(0, LIMITE_MAILTO)}${cortadoNoEmail ? '\n[mensagem cortada aqui — o texto completo não cabe num e-mail aberto pelo navegador]' : ''}` +
    `\n\n---\nTela: ${tela}\nVersão: ${APP_VERSAO}\nConta: ${auth.currentUser?.email || 'não identificada'}\n`,
  );

  return (
    <>
      <footer className={`mt-8 pt-4 border-t border-theme ${className}`}>
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pb-4 text-[11px] text-theme-secondary">
          <p>
            Agro Gestão <span className="font-semibold">{APP_VERSAO}</span> — versão de testes, pode conter erros.
          </p>
          <button
            ref={gatilhoRef}
            onClick={() => setAberto(true)}
            className="inline-flex items-center gap-1.5 font-semibold text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2 transition-colors"
          >
            <AlertCircle size={13} /> Encontrou um erro? Avise aqui
          </button>
        </div>
        <nav aria-label="Documentos legais" className="flex flex-wrap items-center justify-center sm:justify-start gap-x-4 gap-y-1 pb-2 text-[11px]">
          <button type="button" onClick={() => setDocumento('termos')} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Termos de Uso</button>
          <button type="button" onClick={() => setDocumento('privacidade')} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Política de Privacidade</button>
          <button type="button" onClick={() => setDocumento('cookies')} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Política de Cookies</button>
          <button type="button" onClick={abrirPreferenciasDeCookies} className="text-theme-secondary hover:text-[var(--primary)] underline underline-offset-2">Preferências de cookies</button>
        </nav>
        {/* Razão social, CNPJ, endereço e contato (Decreto 7.962/2013). */}
        <LinhaEmpresa className="pb-4 text-[10px] text-theme-secondary text-center sm:text-left" />
      </footer>

      {documento && <ModalDocumentoLegal doc={documento} onFechar={() => setDocumento(null)} />}

      {aberto && (
        <div
          className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center z-50 p-0 sm:p-4"
          // Clique no fundo fecha — mas só no fundo: sem checar o alvo,
          // qualquer clique dentro da caixa (inclusive arrastar para
          // selecionar texto) fechava o modal e apagava o que a pessoa
          // tinha escrito.
          onMouseDown={e => { if (e.target === e.currentTarget) fechar(); }}
        >
          <div
            ref={dialogoRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-aviso-erro"
            tabIndex={-1}
            className="bg-theme-card w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl p-5 space-y-3 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 id="titulo-aviso-erro" className="font-bold text-theme-primary">Avisar sobre um erro</h2>
                <p className="text-[11px] text-theme-secondary mt-0.5">
                  Tela: <strong>{tela}</strong> · Versão {APP_VERSAO}
                </p>
              </div>
              <button onClick={fechar} aria-label="Fechar"><X size={20} className="text-theme-secondary" /></button>
            </div>

            {enviado ? (
              <div className="py-4 text-center space-y-3">
                <Check size={36} className="text-[var(--primary)] mx-auto" />
                <p className="text-sm font-semibold text-theme-primary">Aviso enviado. Obrigado.</p>
                <p className="text-xs text-theme-secondary">
                  O administrador recebe no Painel. Se precisar de resposta, escreva também para {EMAIL_SUPORTE}.
                </p>
                <button onClick={fechar} className="text-xs font-bold text-[var(--primary)] underline">Fechar</button>
              </div>
            ) : (
              <form onSubmit={enviar} className="space-y-3">
                <div>
                  <label className="text-xs font-semibold text-theme-secondary" htmlFor="mensagem-aviso-erro">
                    O que aconteceu?
                  </label>
                  <textarea
                    id="mensagem-aviso-erro"
                    value={mensagem}
                    onChange={e => setMensagem(e.target.value.slice(0, MAX_MENSAGEM))}
                    rows={5}
                    autoFocus
                    placeholder="Ex: o preço do boi gordo na Bahia aparece com a data errada."
                    className="w-full border border-theme bg-theme-card rounded-xl px-3 py-2 text-sm mt-1"
                  />
                  <p className="text-[10px] text-theme-secondary text-right">{mensagem.length}/{MAX_MENSAGEM}</p>
                </div>

                <p className="text-[10px] text-theme-secondary bg-theme-secondary rounded-lg p-2">
                  Vão junto: a tela em que você está, a versão do app, o seu e-mail de login e a
                  identificação do navegador/aparelho — para conseguirmos reproduzir o problema sem ter que
                  perguntar.
                </p>

                {erro && <p className="text-[11px] text-red-500">{erro}</p>}

                {cortadoNoEmail && (
                  <p className="text-[10px] text-amber-700 dark:text-amber-300">
                    Sua mensagem é longa: pelo botão <strong>E-mail</strong> ela vai cortada nos {LIMITE_MAILTO} primeiros
                    caracteres — um e-mail aberto pelo navegador não carrega texto maior que isso com segurança.
                    Pelo botão <strong>Enviar aviso</strong> ela vai inteira.
                  </p>
                )}

                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={!mensagem.trim() || enviando}
                    className="flex-1 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 rounded-xl font-bold text-sm disabled:opacity-60"
                  >
                    {enviando ? 'Enviando...' : 'Enviar aviso'}
                  </button>
                  <a
                    href={`mailto:${EMAIL_SUPORTE}?subject=${assunto}&body=${corpo}`}
                    className="inline-flex items-center justify-center gap-1.5 border border-theme px-3 py-2.5 rounded-xl font-semibold text-sm text-theme-secondary"
                    title={`Enviar por e-mail para ${EMAIL_SUPORTE}`}
                  >
                    <Mail size={15} /> E-mail
                  </a>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
