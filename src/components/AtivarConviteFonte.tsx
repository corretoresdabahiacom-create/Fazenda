/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Tela aberta pelo link de convite (?convite=TOKEN) de uma empresa-fonte
// de cotação. Aparece ANTES da tela de login: quem recebeu o convite
// ainda não tem conta. Fluxo: confere o convite → mostra empresa, e-mail
// (mascarado) e o Termo de Responsabilidade → cria a senha e aceita o
// termo → ativa → entra no app.
//
// A senha e o token NUNCA vão para log.

import type { FormEvent } from 'react';
import { useEffect, useState } from 'react';
import {
  signInWithEmailAndPassword, sendPasswordResetEmail, sendEmailVerification, signInWithPopup, onAuthStateChanged, type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { conviteFonte, ErroFontesApi, type VerificacaoConvite } from '../lib/fontesApi';
import { mensagemDeErro } from '../lib/mensagemErro';
import { problemaSenha } from '../lib/cotacoesFonteFiltros';
import Logo from './Logo';

type Etapa = 'verificando' | 'invalido' | 'formulario' | 'precisaLogin' | 'ativadoSemLogin' | 'concluido';

function erroDeLogin(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return 'E-mail ou senha incorretos.';
  if (/too-many-requests/.test(code)) return 'Muitas tentativas. Aguarde alguns minutos e tente de novo.';
  if (/network/.test(code)) return 'Sem conexão. Verifique a internet e tente de novo.';
  return mensagemDeErro(err, 'Não foi possível entrar. Tente de novo.');
}

const campo = 'w-full px-3 py-2.5 rounded-xl border border-theme bg-theme-card text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const botao = 'w-full bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white py-2.5 px-4 rounded-xl font-bold text-sm disabled:opacity-50';

export default function AtivarConviteFonte({ token, onConcluir, onIrParaLogin }: {
  token: string;
  /** Ativou e entrou: o App tira o ?convite da URL e segue normal. */
  onConcluir: () => void;
  /** Ir para a tela de login comum (convite inválido, por exemplo). */
  onIrParaLogin: () => void;
}) {
  const [etapa, setEtapa] = useState<Etapa>('verificando');
  const [info, setInfo] = useState<VerificacaoConvite | null>(null);
  const [motivoInvalido, setMotivoInvalido] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmar, setConfirmar] = useState('');
  const [aceito, setAceito] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [emailLogin, setEmailLogin] = useState('');
  const [emailFixo, setEmailFixo] = useState(false);
  const [senhaLogin, setSenhaLogin] = useState('');
  const [avisoReset, setAvisoReset] = useState<string | null>(null);
  // A conta foi criada agora, mas a ativação não fechou (conflito): o login
  // é com a senha que a pessoa acabou de criar, não com uma "que já usa".
  const [contaRecemCriada, setContaRecemCriada] = useState(false);
  // Sessão já aberta neste aparelho (ex.: a pessoa já usa o app).
  const [logado, setLogado] = useState<User | null>(auth.currentUser);
  const [avisoVerificacao, setAvisoVerificacao] = useState<string | null>(null);
  useEffect(() => onAuthStateChanged(auth, u => setLogado(u)), []);

  useEffect(() => {
    let vivo = true;
    conviteFonte.verificar(token)
      .then(r => {
        if (!vivo) return;
        setInfo(r);
        if (r.valido) setEtapa('formulario');
        else { setMotivoInvalido(r.motivo || 'Este convite não é válido.'); setEtapa('invalido'); }
      })
      .catch(err => {
        if (!vivo) return;
        setMotivoInvalido(err instanceof ErroFontesApi ? err.message : 'Não foi possível conferir o convite agora.');
        setEtapa('invalido');
      });
    return () => { vivo = false; };
  }, [token]);

  const ativar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando || !info) return;
    const problema = problemaSenha(senha, confirmar);
    if (problema) { setErro(problema); return; }
    if (!aceito) { setErro('Marque "Li e aceito o Termo de Responsabilidade" para continuar.'); return; }
    setEnviando(true); setErro(null);
    try {
      const r = await conviteFonte.ativar(token, senha, info.termoVersao);
      try {
        await signInWithEmailAndPassword(auth, r.email, senha);
        await enviarConfirmacao();
      } catch {
        // Conta ativada, mas o login automático falhou: pede o login comum.
        setEmailLogin(r.email); setEmailFixo(true);
        setEtapa('ativadoSemLogin');
      }
    } catch (err) {
      if (err instanceof ErroFontesApi && err.status === 409 && err.corpo.precisaLogin) {
        const email = typeof err.corpo.email === 'string' ? err.corpo.email : '';
        setEmailLogin(email); setEmailFixo(!!email);
        setContaRecemCriada(err.corpo.contaCriada === true);
        setEtapa('precisaLogin');
        setErro(null);
      } else {
        setErro(mensagemDeErro(err, 'Não foi possível ativar o acesso. Tente de novo.'));
      }
    } finally {
      setSenha(''); setConfirmar('');
      setEnviando(false);
    }
  };

  // Conta nova (o servidor cria com e-mail NÃO confirmado): manda o
  // e-mail de confirmação e mostra o aviso antes de seguir para o app.
  const enviarConfirmacao = async () => {
    const u = auth.currentUser;
    let texto = 'Acesso ativado!';
    if (u && !u.emailVerified) {
      try {
        await sendEmailVerification(u);
        texto = `Acesso ativado! Enviamos um e-mail de confirmação para ${u.email || 'o seu e-mail'}. Abra o e-mail e toque no link para confirmar o endereço — publicar cotações só é liberado depois disso.`;
      } catch {
        texto = 'Acesso ativado! Não conseguimos enviar agora o e-mail de confirmação. Em "Minhas cotações (fonte)" há um botão para enviar de novo; publicar só é liberado com o e-mail confirmado.';
      }
    }
    setAvisoVerificacao(texto);
    setEtapa('concluido');
  };

  // Ativa usando a sessão que já está aberta (token do próprio login).
  // Se a sessão for de outra conta, o servidor responde 409 precisaLogin.
  const ativarComSessaoAtual = async () => {
    if (!info) return;
    try {
      await conviteFonte.ativar(token, '', info.termoVersao, true);
      onConcluir();
    } catch (err) {
      if (err instanceof ErroFontesApi && err.status === 409 && err.corpo.precisaLogin) {
        setErro('A conta conectada agora não é a do convite. Entre com o e-mail que recebeu o convite.');
        setEtapa('precisaLogin');
      } else {
        setErro(mensagemDeErro(err, 'Não foi possível ativar o convite. Tente de novo.'));
      }
    }
  };

  const usarSessaoAtual = async () => {
    if (enviando || !info) return;
    if (!aceito) { setErro('Marque "Li e aceito o Termo de Responsabilidade" para continuar.'); return; }
    setEnviando(true); setErro(null);
    try { await ativarComSessaoAtual(); } finally { setEnviando(false); }
  };

  const entrarComGoogle = async () => {
    if (enviando || !info) return;
    if (!aceito) { setErro('Marque "Li e aceito o Termo de Responsabilidade" para continuar.'); return; }
    setEnviando(true); setErro(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (!/popup-closed|cancelled-popup/.test(code)) setErro(erroDeLogin(err));
      setEnviando(false);
      return;
    }
    try { await ativarComSessaoAtual(); } finally { setEnviando(false); }
  };

  // E-mail já tinha conta: entra com a senha dela e ativa usando o login.
  const entrarEAtivar = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando || !info) return;
    if (!aceito) { setErro('Marque "Li e aceito o Termo de Responsabilidade" para continuar.'); return; }
    const mesmaSessao = !!emailLogin.trim() && (auth.currentUser?.email || '').toLowerCase() === emailLogin.trim().toLowerCase();
    if (!emailLogin.trim() || (!senhaLogin && !mesmaSessao)) { setErro('Informe o e-mail e a senha.'); return; }
    setEnviando(true); setErro(null);
    try {
      // Já conectado com este e-mail: usa a sessão, sem pedir login de novo.
      if ((auth.currentUser?.email || '').toLowerCase() !== emailLogin.trim().toLowerCase()) {
        await signInWithEmailAndPassword(auth, emailLogin.trim(), senhaLogin);
      }
    } catch (err) {
      setErro(erroDeLogin(err)); setEnviando(false); setSenhaLogin('');
      return;
    }
    try {
      await ativarComSessaoAtual();
    } finally {
      setSenhaLogin('');
      setEnviando(false);
    }
  };

  const esqueciSenha = async () => {
    if (!emailLogin.trim()) { setErro('Escreva o seu e-mail para receber o link de nova senha.'); return; }
    setAvisoReset(null); setErro(null);
    try {
      await sendPasswordResetEmail(auth, emailLogin.trim());
      setAvisoReset('Enviamos um link para criar uma nova senha. Depois volte a abrir o link do convite.');
    } catch (err) {
      setErro(erroDeLogin(err));
    }
  };

  const entrarDepoisDeAtivado = async (e: FormEvent) => {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true); setErro(null);
    try {
      await signInWithEmailAndPassword(auth, emailLogin.trim(), senhaLogin);
      await enviarConfirmacao();
    } catch (err) {
      setErro(erroDeLogin(err));
    } finally {
      setSenhaLogin(''); setEnviando(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-theme-card p-4">
      <div className="bg-theme-card p-6 sm:p-8 rounded-3xl border border-theme shadow-xl max-w-lg w-full my-8 space-y-4">
        <div className="flex flex-col items-center gap-2">
          <Logo size={56} />
          <h1 className="font-serif italic font-bold text-xl text-[var(--primary)] text-center">Convite para fonte de cotação</h1>
        </div>

        {etapa === 'verificando' && (
          <p className="text-sm text-theme-secondary text-center py-6">Conferindo o convite...</p>
        )}

        {etapa === 'invalido' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 text-sm text-red-800 dark:text-red-300">
              <p className="font-bold mb-1">Este convite não pode ser usado.</p>
              <p>{motivoInvalido}</p>
              <p className="mt-2 text-xs">O link vale uma única vez e tem prazo. Se precisar, peça um novo convite ao administrador do Agro Gestão.</p>
            </div>
            <button onClick={onIrParaLogin} className={botao}>Ir para o login</button>
          </div>
        )}

        {info && etapa !== 'verificando' && etapa !== 'invalido' && (
          <div className="rounded-xl bg-theme-secondary p-3 text-sm text-theme-primary space-y-1">
            <p><span className="text-theme-secondary">Empresa:</span> <strong>{info.empresaNome}</strong></p>
            {info.nome && <p><span className="text-theme-secondary">Convidado:</span> {info.nome}</p>}
            <p><span className="text-theme-secondary">E-mail:</span> {info.emailMascarado}</p>
          </div>
        )}

        {etapa === 'formulario' && info && (
          <form onSubmit={info.contaExistente ? entrarEAtivar : ativar} className="space-y-4">
            <div>
              <p className="text-xs font-bold text-theme-secondary uppercase tracking-wider mb-1">
                Termo de Responsabilidade — versão {info.termoVersao}
              </p>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-theme bg-theme-secondary p-3 text-xs text-theme-primary whitespace-pre-wrap leading-relaxed">
                {info.termoTexto}
              </div>
            </div>
            {info.contaExistente ? (
              <div className="space-y-3">
                <p className="text-sm text-theme-primary">Este e-mail já tem uma conta no Agro Gestão. Entre com a senha que você já usa para ligar o convite à sua conta.</p>
                <div>
                  <label htmlFor="conv-email-ex" className="block text-xs font-bold text-theme-secondary mb-1">E-mail (o mesmo do convite: {info.emailMascarado})</label>
                  <input id="conv-email-ex" type="email" autoComplete="username" value={emailLogin} onChange={e => setEmailLogin(e.target.value)} className={campo} />
                </div>
                <div>
                  <label htmlFor="conv-senha-ex" className="block text-xs font-bold text-theme-secondary mb-1">Senha</label>
                  <input id="conv-senha-ex" type="password" autoComplete="current-password" value={senhaLogin} onChange={e => setSenhaLogin(e.target.value)} className={campo} />
                </div>
              </div>
            ) : (<>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="conv-senha" className="block text-xs font-bold text-theme-secondary mb-1">Crie uma senha</label>
                <input id="conv-senha" type="password" autoComplete="new-password" value={senha} onChange={e => setSenha(e.target.value)} className={campo} />
              </div>
              <div>
                <label htmlFor="conv-senha2" className="block text-xs font-bold text-theme-secondary mb-1">Repita a senha</label>
                <input id="conv-senha2" type="password" autoComplete="new-password" value={confirmar} onChange={e => setConfirmar(e.target.value)} className={campo} />
              </div>
            </div>
            <p className="text-[11px] text-theme-secondary -mt-2">Pelo menos 8 caracteres, com letras e números.</p>
            </>)}
            <label className="flex items-start gap-2 text-sm text-theme-primary cursor-pointer">
              <input type="checkbox" checked={aceito} onChange={e => setAceito(e.target.checked)} className="mt-1 accent-[var(--primary)]" />
              <span>Li e aceito o Termo de Responsabilidade</span>
            </label>
            {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
            <button type="submit" disabled={enviando} className={botao}>{enviando ? 'Ativando...' : info.contaExistente ? 'Entrar e ativar o convite' : 'Ativar meu acesso'}</button>
            {info.contaExistente && (<>
            {logado && (
              <button type="button" onClick={usarSessaoAtual} disabled={enviando} className="w-full border border-theme bg-theme-card text-theme-primary py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50">
                Ativar com a conta já conectada ({logado.email || 'sem e-mail'})
              </button>
            )}
            <button type="button" onClick={entrarComGoogle} disabled={enviando} className="w-full border border-theme bg-theme-card text-theme-primary py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50">
              Entrar com Google e ativar
            </button>
            </>)}
            {info.contaExistente && <button type="button" onClick={esqueciSenha} className="w-full text-xs text-[var(--primary)] underline">Esqueci minha senha</button>}
            {info.contaExistente && avisoReset && <p className="text-sm text-green-700 dark:text-green-400">{avisoReset}</p>}
          </form>
        )}

        {etapa === 'precisaLogin' && (
          <form onSubmit={entrarEAtivar} className="space-y-3">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-sm text-amber-800 dark:text-amber-300">
              {contaRecemCriada
                ? 'Sua conta foi criada, mas o convite ainda não foi concluído. Entre com o e-mail e a senha que você acabou de criar para concluir.'
                : 'Este e-mail já tem uma conta no Agro Gestão. Entre com a senha que você já usa para ligar o convite à sua conta.'}
            </div>
            <div>
              <label htmlFor="conv-email" className="block text-xs font-bold text-theme-secondary mb-1">E-mail</label>
              <input id="conv-email" type="email" autoComplete="username" value={emailLogin} readOnly={emailFixo} onChange={e => setEmailLogin(e.target.value)} className={`${campo} ${emailFixo ? 'opacity-70' : ''}`} />
            </div>
            <div>
              <label htmlFor="conv-senha-login" className="block text-xs font-bold text-theme-secondary mb-1">Senha</label>
              <input id="conv-senha-login" type="password" autoComplete="current-password" value={senhaLogin} onChange={e => setSenhaLogin(e.target.value)} className={campo} />
            </div>
            {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
            {avisoReset && <p className="text-sm text-green-700 dark:text-green-400">{avisoReset}</p>}
            <button type="submit" disabled={enviando} className={botao}>{enviando ? 'Entrando...' : 'Entrar e ativar o convite'}</button>
            {logado && (
              <button type="button" onClick={usarSessaoAtual} disabled={enviando} className="w-full border border-theme bg-theme-card text-theme-primary py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50">
                Ativar com a conta já conectada ({logado.email || 'sem e-mail'})
              </button>
            )}
            <button type="button" onClick={entrarComGoogle} disabled={enviando} className="w-full border border-theme bg-theme-card text-theme-primary py-2.5 px-4 rounded-xl font-semibold text-sm disabled:opacity-50">
              Entrar com Google e ativar
            </button>
            <button type="button" onClick={esqueciSenha} className="w-full text-xs text-[var(--primary)] underline">Esqueci minha senha</button>
          </form>
        )}

        {etapa === 'ativadoSemLogin' && (
          <form onSubmit={entrarDepoisDeAtivado} className="space-y-3">
            <div className="p-3 rounded-xl bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-sm text-green-800 dark:text-green-300">
              Acesso ativado! Agora entre com o seu e-mail e a senha que você acabou de criar.
            </div>
            <input type="email" autoComplete="username" value={emailLogin} readOnly className={`${campo} opacity-70`} aria-label="E-mail" />
            <input type="password" autoComplete="current-password" value={senhaLogin} onChange={e => setSenhaLogin(e.target.value)} className={campo} aria-label="Senha" placeholder="Senha" />
            {erro && <p className="text-sm text-red-600 dark:text-red-400">{erro}</p>}
            <button type="submit" disabled={enviando} className={botao}>{enviando ? 'Entrando...' : 'Entrar'}</button>
          </form>
        )}

        {etapa === 'concluido' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 text-sm text-green-800 dark:text-green-300">
              {avisoVerificacao || 'Acesso ativado!'}
            </div>
            <button onClick={onConcluir} className={botao}>Continuar para o app</button>
          </div>
        )}

        {etapa !== 'invalido' && etapa !== 'concluido' && (
          <button onClick={onIrParaLogin} className="w-full text-xs text-theme-secondary underline">Voltar para o login comum</button>
        )}
      </div>
    </div>
  );
}
