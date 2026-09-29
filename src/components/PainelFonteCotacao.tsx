/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// "Minhas cotações (fonte)": área da pessoa que publica cotações em nome
// de uma empresa-fonte (frigorífico, cooperativa...). Toda gravação vai
// pelo servidor (/api/fonte-cotacoes), que confere permissão e guarda o
// histórico; esta tela só esconde os botões que o servidor recusaria.

import type { FormEvent } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { BadgeCheck, Plus, Edit3, Trash2, History, RotateCcw, AlertTriangle, X, CalendarCheck } from 'lucide-react';
import { sendEmailVerification } from 'firebase/auth';
import { db, auth } from '../lib/firebase';
import { fonteCotacoes, ErroFontesApi, type MinhaEmpresaFonte, type RespostaGravarCotacao } from '../lib/fontesApi';
import { mensagemDeErro } from '../lib/mensagemErro';
import { useCatalogoCotacoes } from '../lib/useCatalogoCotacoes';
import {
  TERMO_FONTE_VERSAO, TERMO_FONTE_TEXTO, ROTULO_FOB_CIF, ROTULO_INSPECAO,
  validarDadosCotacao, motivoParaNaoAlterar, motivoParaNaoExcluir, motivoParaNaoPublicar, diferencas,
  type UsuarioFonte, type CotacaoFonte, type EmpresaFontePublica, type EmpresaFonte, type DadosCotacaoEntrada,
  type FobCif, type RegimeInspecao, type ContextoPermissao, type AlteracaoCampo,
} from '../../shared/fontesCotacao';
import {
  brl, dataHoraBR, lerPreco, precoParaTexto, sufixoUnidade, unidadePadrao, PRAZOS_RAPIDOS,
  textoVista, textoPrazo, rotuloCampo, valorCampoTexto,
} from '../lib/cotacoesFonteFiltros';
import { ufDeTexto } from './AdminNotificationsBanner';
import { useVersoesCotacao, ListaVersoesFonte } from './HistoricoCotacaoFonte';
import ModalFonte from './ModalFonte';
import EquipeFonte from './EquipeFonte';
import { fimPublicacaoFonte, estaPublicado, textoFimPublicacao, DIAS_PUBLICACAO, noUltimoDiaUtil, ultimoDiaUtilDoPrazo, inicioDoDiaEmBrasilia } from '../../shared/validadePublicacao';
import { useAgoraPublicacao } from '../lib/usePublicacao';

const campo = 'w-full px-3 py-2 rounded-xl border border-theme bg-theme-card text-theme-primary text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]';
const rotulo = 'block text-xs font-bold text-theme-secondary mb-1';
const btnPrim = 'bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50';
const btnSec = 'border border-theme text-theme-primary bg-theme-card px-4 py-2.5 rounded-xl font-semibold text-sm';
const CLASSE_ERRO = 'text-sm rounded-xl p-3 border bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300';

const STATUS_EMPRESA: Record<string, string> = {
  PENDING: 'Em análise', VERIFIED: 'Verificada', SUSPENDED: 'Suspensa', INACTIVE: 'Inativa',
};

interface Formulario {
  produtoId: string; localizacaoId: string; unidade: string;
  precoVista: string; precoPrazo: string; prazoDias: string;
  fobCif: FobCif; inspecao: RegimeInspecao; observacao: string; motivo: string;
}

const FORM_VAZIO: Formulario = {
  produtoId: '', localizacaoId: '', unidade: 'R$/@', precoVista: '', precoPrazo: '', prazoDias: '',
  fobCif: 'NAO_INFORMADO', inspecao: 'NAO_INFORMADO', observacao: '', motivo: '',
};

function paraDados(f: Formulario): DadosCotacaoEntrada {
  const vista = lerPreco(f.precoVista), prazo = lerPreco(f.precoPrazo);
  // Sem preço a prazo não há prazo em dias (o campo some da tela, mas o
  // texto antigo ficaria no estado e iria junto).
  const dias = prazo === null || f.prazoDias.trim() === '' ? null : Number(f.prazoDias);
  const obs = f.observacao.trim();
  return {
    produtoId: f.produtoId, localizacaoId: f.localizacaoId, unidade: f.unidade.trim(),
    precoVista: vista, precoPrazo: prazo, prazoDias: dias,
    // Sempre envia a observação: vazia = apagar (o servidor mescla os campos).
    fobCif: f.fobCif, inspecao: f.inspecao, observacao: obs,
  };
}

export default function PainelFonteCotacao({ uid, usuario }: { uid: string; usuario: UsuarioFonte }) {
  const { produtos, localizacoes, erro: erroCatalogo } = useCatalogoCotacoes();
  const [minha, setMinha] = useState<MinhaEmpresaFonte | null>(null);
  const [erroMinha, setErroMinha] = useState<string | null>(null);
  const [publica, setPublica] = useState<EmpresaFontePublica | null>(null);
  const [cotacoes, setCotacoes] = useState<CotacaoFonte[]>([]);
  const [erroLista, setErroLista] = useState<string | null>(null);
  const [mostrarExcluidas, setMostrarExcluidas] = useState(false);

  const [modo, setModo] = useState<'lista' | 'form' | 'confirmar'>('lista');
  const [editando, setEditando] = useState<CotacaoFonte | null>(null);
  const [form, setForm] = useState<Formulario>(FORM_VAZIO);
  const [errosForm, setErrosForm] = useState<string[]>([]);
  const [avisoAnomalia, setAvisoAnomalia] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [historicoDe, setHistoricoDe] = useState<string | null>(null);
  const [acaoMotivo, setAcaoMotivo] = useState<{ tipo: 'excluir' | 'restaurar'; cot: CotacaoFonte } | null>(null);
  const [motivo, setMotivo] = useState('');
  // Relógio que re-renderiza quando algum preço sai do ar (7 dias).
  // Também re-renderiza à 00:00 do último dia útil, quando o aviso aparece.
  const agora = useAgoraPublicacao(cotacoes.filter(c => !c.excluidoEm).flatMap(c => {
    const fim = fimPublicacaoFonte(c);
    const dia = ultimoDiaUtilDoPrazo(fim);
    return [fim, dia ? inicioDoDiaEmBrasilia(dia) : null];
  }));
  const noUltimoDia = cotacoes.filter(c => !c.excluidoEm && noUltimoDiaUtil(fimPublicacaoFonte(c), agora));
  // Publicar exige e-mail confirmado (o servidor confere no token).
  const [emailConfirmado, setEmailConfirmado] = useState(() => auth.currentUser?.emailVerified !== false);
  const [avisoEmail, setAvisoEmail] = useState<string | null>(null);
  const [conferindoEmail, setConferindoEmail] = useState(false);

  const reenviarConfirmacao = async () => {
    const u = auth.currentUser;
    if (!u || conferindoEmail) return;
    setConferindoEmail(true); setAvisoEmail(null);
    try {
      await sendEmailVerification(u);
      setAvisoEmail(`Enviamos o e-mail de confirmação para ${u.email || 'o seu e-mail'}. Abra e toque no link; depois volte aqui e toque em "Já confirmei".`);
    } catch (err) {
      setAvisoEmail(mensagemDeErro(err, 'Não foi possível enviar agora. Espere alguns minutos e tente de novo.'));
    } finally {
      setConferindoEmail(false);
    }
  };

  // Relê a conta e renova o token: sem isso o servidor ainda veria o
  // e-mail como não confirmado.
  const jaConfirmei = async () => {
    const u = auth.currentUser;
    if (!u || conferindoEmail) return;
    setConferindoEmail(true); setAvisoEmail(null);
    try {
      await u.reload();
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        setEmailConfirmado(true);
      } else {
        setAvisoEmail('O e-mail ainda não aparece como confirmado. Abra o link do e-mail que enviamos (confira a caixa de spam) e tente de novo.');
      }
    } catch (err) {
      setAvisoEmail(mensagemDeErro(err, 'Não foi possível conferir agora. Tente de novo.'));
    } finally {
      setConferindoEmail(false);
    }
  };

  useEffect(() => {
    let vivo = true;
    fonteCotacoes.minhaEmpresa()
      .then(r => { if (vivo) { setMinha(r.empresa); setErroMinha(null); } })
      .catch(err => { if (vivo) setErroMinha(mensagemDeErro(err, 'Não foi possível carregar os dados da sua empresa.')); });
    return () => { vivo = false; };
  }, [usuario.empresaId]);

  useEffect(() => {
    const u1 = onSnapshot(doc(db, 'fontesCotacaoPublico', usuario.empresaId),
      s => setPublica(s.exists() ? ({ ...(s.data() as EmpresaFontePublica), id: s.id }) : null),
      () => setPublica(null));
    const u2 = onSnapshot(query(collection(db, 'cotacoesFonte'), where('empresaId', '==', usuario.empresaId)),
      s => {
        setCotacoes(s.docs.map(d => ({ ...(d.data() as CotacaoFonte), id: d.id }))
          .sort((a, b) => (b.atualizadoEm || '').localeCompare(a.atualizadoEm || '')));
        setErroLista(null);
      },
      () => setErroLista('Não foi possível carregar as cotações da empresa.'));
    return () => { u1(); u2(); };
  }, [usuario.empresaId]);

  const nomeEmpresa = minha?.nomeFantasia || publica?.nomeFantasia || 'sua empresa';
  // A projeção pública chega ao vivo (onSnapshot); minhaEmpresa é lida uma
  // vez só. Suspensão/reativação pelo admin aparece sem recarregar.
  const statusEmpresa = publica?.status ?? minha?.status;
  const termoEmDia = usuario.termoVersao === TERMO_FONTE_VERSAO;
  const podePublicarEmGeral = statusEmpresa === 'VERIFIED' && termoEmDia && usuario.ativo && emailConfirmado;

  // Da empresa e, se o admin restringiu, só os liberados para esta pessoa.
  const produtosPermitidos = useMemo(
    () => (minha ? produtos.filter(p => minha.produtosAutorizados.includes(p.id)) : produtos)
      .filter(p => !usuario.produtosPermitidos || usuario.produtosPermitidos.includes(p.id)),
    [produtos, minha, usuario.produtosPermitidos]);
  const pracasPermitidas = useMemo(
    () => (minha ? localizacoes.filter(l => minha.pracasAutorizadas.includes(l.id)) : localizacoes)
      .filter(l => !usuario.pracasPermitidas || usuario.pracasPermitidas.includes(l.id)),
    [localizacoes, minha, usuario.pracasPermitidas]);

  const nomePraca = (id: string, fallback?: { praca: string; estado: string }) => {
    const l = localizacoes.find(x => x.id === id);
    const local = l?.local ?? fallback?.praca ?? '?';
    const est = l?.estado ?? fallback?.estado ?? '';
    return `${local}${est ? ` - ${ufDeTexto(est) || est}` : ''}`;
  };
  const nomeProduto = (id: string, fallback?: string) => produtos.find(p => p.id === id)?.nome ?? fallback ?? '?';

  // Contexto de permissão do contrato. Sem os dados da empresa (endpoint
  // indisponível), as listas de autorização ficam desconhecidas: o botão
  // aparece e o servidor decide.
  const ctxPara = (cot?: Pick<CotacaoFonte, 'produtoId' | 'localizacaoId'>): ContextoPermissao => {
    const empresa = {
      id: usuario.empresaId,
      status: statusEmpresa || 'PENDING',
      produtosAutorizados: minha ? minha.produtosAutorizados : cot ? [cot.produtoId] : [],
      pracasAutorizadas: minha ? minha.pracasAutorizadas : cot ? [cot.localizacaoId] : [],
    } as unknown as EmpresaFonte;
    return { uid, ehAdmin: false, usuario, empresa };
  };

  const novo = () => {
    setEditando(null);
    const p = produtosPermitidos.length === 1 ? produtosPermitidos[0] : undefined;
    const l = pracasPermitidas.length === 1 ? pracasPermitidas[0] : undefined;
    setForm({ ...FORM_VAZIO, produtoId: p?.id || '', localizacaoId: l?.id || '', unidade: unidadePadrao(p?.categoria) });
    setErrosForm([]); setAvisoAnomalia(null); setMensagem(null);
    setModo('form');
  };

  const editar = (c: CotacaoFonte) => {
    setEditando(c);
    setForm({
      produtoId: c.produtoId, localizacaoId: c.localizacaoId, unidade: c.unidade,
      precoVista: precoParaTexto(c.precoVista), precoPrazo: precoParaTexto(c.precoPrazo),
      prazoDias: c.prazoDias ? String(c.prazoDias) : '', fobCif: c.fobCif, inspecao: c.inspecao,
      observacao: c.observacao || '', motivo: '',
    });
    setErrosForm([]); setAvisoAnomalia(null); setMensagem(null);
    setModo('form');
  };

  const alteracoesDaEdicao: AlteracaoCampo[] = editando ? diferencas(editando, paraDados(form)) : [];

  // Uma cotação ativa por produto + praça na empresa: preço novo = Alterar.
  const ativaDaChave = (produtoId: string, localizacaoId: string, excetoId?: string) =>
    cotacoes.find(c => !c.excluidoEm && c.id !== excetoId && c.produtoId === produtoId && c.localizacaoId === localizacaoId);
  const duplicadaDoForm = !editando && form.produtoId && form.localizacaoId ? ativaDaChave(form.produtoId, form.localizacaoId) : undefined;

  const revisar = (e: FormEvent) => {
    e.preventDefault();
    const dados = paraDados(form);
    const erros = validarDadosCotacao(dados);
    if (!editando && minha) {
      const m = motivoParaNaoPublicar(ctxPara(), dados.produtoId, dados.localizacaoId);
      if (m) erros.push(m);
    }
    if (duplicadaDoForm) erros.push('Sua empresa já tem uma cotação ativa deste produto nesta praça. Use "Alterar a existente" para atualizar o preço.');
    if (editando && alteracoesDaEdicao.length === 0) erros.push('Nada foi alterado.');
    setErrosForm(erros);
    if (erros.length) return;
    setAvisoAnomalia(null);
    setModo('confirmar');
  };

  const publicar = async (confirmarAnomalia: boolean) => {
    if (enviando) return;
    setEnviando(true); setMensagem(null);
    try {
      const dados = paraDados(form);
      const r: RespostaGravarCotacao = editando
        ? await fonteCotacoes.atualizar(editando.id, dados, form.motivo.trim() || undefined, confirmarAnomalia)
        : await fonteCotacoes.criar(dados, confirmarAnomalia);
      if (r.precisaConfirmar) { setAvisoAnomalia(r.aviso || 'Confira o preço antes de publicar.'); return; }
      if (r.semAlteracao) {
        setMensagem({ tipo: 'ok', texto: 'Nada mudou — a cotação continua igual. Para manter o mesmo preço no ar por mais 7 dias, use "Confirmar preço".' });
      } else {
        const fim = fimPublicacaoFonte({ publicadoEm: new Date().toISOString() });
        const prazo = fim ? ` Fica no ar até ${textoFimPublicacao(fim)}, salvo se você alterar ou excluir antes.` : '';
        setMensagem({ tipo: 'ok', texto: (editando ? 'Cotação atualizada. A versão anterior ficou no histórico.' : 'Cotação publicada.') + prazo });
      }
      setModo('lista'); setEditando(null); setAvisoAnomalia(null);
    } catch (err) {
      if (err instanceof ErroFontesApi && err.corpo.precisaConfirmarEmail) setEmailConfirmado(false);
      setMensagem({ tipo: 'erro', texto: mensagemDeErro(err, 'Não foi possível publicar. Tente de novo.') });
    } finally {
      setEnviando(false);
    }
  };

  // Mesmo preço, publicado por mais 7 dias (sem mudar valores).
  const confirmarPreco = async (c: CotacaoFonte) => {
    if (enviando) return;
    setEnviando(true); setMensagem(null);
    try {
      await fonteCotacoes.republicar(c.id);
      const fim = fimPublicacaoFonte({ publicadoEm: new Date().toISOString() });
      setMensagem({ tipo: 'ok', texto: `Preço confirmado: ${c.produtoNome} — ${c.praca} fica no ar até ${fim ? textoFimPublicacao(fim) : 'o fim do prazo'}.` });
    } catch (err) {
      if (err instanceof ErroFontesApi && err.corpo.precisaConfirmarEmail) setEmailConfirmado(false);
      setMensagem({ tipo: 'erro', texto: mensagemDeErro(err, 'Não foi possível confirmar o preço. Tente de novo.') });
    } finally {
      setEnviando(false);
    }
  };

  const executarAcaoMotivo = async () => {
    if (!acaoMotivo || enviando) return;
    if (motivo.trim().length < 3) { setMensagem({ tipo: 'erro', texto: 'Escreva o motivo (pelo menos 3 caracteres).' }); return; }
    setEnviando(true); setMensagem(null);
    try {
      if (acaoMotivo.tipo === 'excluir') await fonteCotacoes.excluir(acaoMotivo.cot.id, motivo.trim());
      else await fonteCotacoes.restaurar(acaoMotivo.cot.id, motivo.trim());
      setMensagem({ tipo: 'ok', texto: acaoMotivo.tipo === 'excluir' ? 'Cotação excluída (o histórico foi mantido).' : 'Cotação restaurada.' });
      setAcaoMotivo(null); setMotivo('');
    } catch (err) {
      if (err instanceof ErroFontesApi && err.corpo.precisaConfirmarEmail) setEmailConfirmado(false);
      setMensagem({ tipo: 'erro', texto: mensagemDeErro(err, 'Não foi possível concluir. Tente de novo.') });
    } finally {
      setEnviando(false);
    }
  };

  const visiveis = cotacoes.filter(c => mostrarExcluidas ? !!c.excluidoEm : !c.excluidoEm);
  const dadosConf = paraDados(form);
  const uf = (est: string) => ufDeTexto(est) || est;

  return (
    <div className="space-y-4 max-w-3xl mx-auto">
      {/* Empresa e situação */}
      <div className="bg-theme-card border border-theme rounded-2xl p-4 space-y-2">
        <div className="flex items-start justify-between gap-2 flex-wrap">
          <div>
            <p className="text-[11px] text-theme-secondary uppercase font-bold tracking-wider">Você publica em nome de</p>
            <h1 className="text-lg font-bold text-theme-primary">{nomeEmpresa}</h1>
            <p className="text-xs text-theme-secondary">
              Seu papel: {usuario.papel === 'SOURCE_MANAGER' ? 'Gerente (pode alterar as cotações de toda a empresa)' : 'Usuário (altera só as cotações que criou)'}
            </p>
          </div>
          {statusEmpresa && (
            <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${statusEmpresa === 'VERIFIED'
              ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'}`}>
              {statusEmpresa === 'VERIFIED' ? '✓ ' : ''}Empresa {STATUS_EMPRESA[statusEmpresa] || statusEmpresa}
            </span>
          )}
        </div>
        {statusEmpresa && statusEmpresa !== 'VERIFIED' && (
          <p className="text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
            A empresa não está verificada agora ({STATUS_EMPRESA[statusEmpresa] || statusEmpresa}). Enquanto isso, você não consegue publicar nem alterar cotações. Fale com o administrador do Agro Gestão.
          </p>
        )}
        {!termoEmDia && (
          <div className="text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-2">
            <p>O Termo de Responsabilidade foi atualizado (versão {TERMO_FONTE_VERSAO}) e ainda não consta o seu aceite. Para voltar a publicar, fale com o administrador do Agro Gestão e peça um novo convite.</p>
            <details>
              <summary className="cursor-pointer font-semibold">Ler o termo atual</summary>
              <div className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-theme-primary">{TERMO_FONTE_TEXTO}</div>
            </details>
          </div>
        )}
        {!emailConfirmado && (
          <div className="text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-2">
            <p>Confirme o seu e-mail ({auth.currentUser?.email || 'da sua conta'}) para publicar e alterar cotações. Excluir uma cotação errada continua liberado.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={reenviarConfirmacao} disabled={conferindoEmail} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 disabled:opacity-50">Enviar o e-mail de confirmação</button>
              <button type="button" onClick={jaConfirmei} disabled={conferindoEmail} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 disabled:opacity-50">{conferindoEmail ? 'Conferindo...' : 'Já confirmei'}</button>
            </div>
            {avisoEmail && <p role="status" className="text-xs">{avisoEmail}</p>}
          </div>
        )}
        {erroMinha && (
          <p className="text-xs text-theme-secondary">
            Não foi possível carregar a lista de produtos e praças autorizados ({erroMinha}). Mostramos todos; o servidor recusa o que não for autorizado.
          </p>
        )}
        {erroCatalogo && <p className="text-xs text-red-600 dark:text-red-400">{erroCatalogo}</p>}
      </div>

      {/* Erro de publicar/excluir aparece DENTRO do cartão de confirmação ou
          da janela de motivo (aqui ficaria atrás dela / fora da tela). */}
      {mensagem && (mensagem.tipo === 'ok' || (modo === 'lista' && !acaoMotivo)) && (
        <p role={mensagem.tipo === 'ok' ? 'status' : 'alert'} className={`text-sm rounded-xl p-3 border ${mensagem.tipo === 'ok'
          ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
          : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'}`}>
          {mensagem.texto}
        </p>
      )}

      {/* ---------- Formulário ---------- */}
      {modo === 'form' && (
        <form onSubmit={revisar} className="bg-theme-card border border-theme rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-theme-primary">{editando ? 'Alterar cotação' : 'Nova cotação'}</h2>
            <button type="button" onClick={() => setModo('lista')} className="p-1 text-theme-secondary" aria-label="Fechar"><X size={18} /></button>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className={rotulo} htmlFor="fc-produto">Produto</label>
              <select id="fc-produto" className={campo} value={form.produtoId} disabled={!!editando}
                onChange={e => {
                  const p = produtos.find(x => x.id === e.target.value);
                  setForm({ ...form, produtoId: e.target.value, unidade: unidadePadrao(p?.categoria) });
                }}>
                <option value="">Escolha...</option>
                {(editando ? produtos.filter(p => p.id === editando.produtoId) : produtosPermitidos).map(p => (
                  <option key={p.id} value={p.id}>{p.icone ? `${p.icone} ` : ''}{p.nome}</option>
                ))}
              </select>
              {!editando && minha && produtosPermitidos.length === 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">Nenhum produto autorizado para sua empresa.</p>
              )}
            </div>
            <div>
              <label className={rotulo} htmlFor="fc-praca">Praça</label>
              <select id="fc-praca" className={campo} value={form.localizacaoId} disabled={!!editando}
                onChange={e => setForm({ ...form, localizacaoId: e.target.value })}>
                <option value="">Escolha...</option>
                {(editando ? localizacoes.filter(l => l.id === editando.localizacaoId) : pracasPermitidas).map(l => (
                  <option key={l.id} value={l.id}>{l.local} - {uf(l.estado)}</option>
                ))}
              </select>
              {!editando && minha && pracasPermitidas.length === 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">Nenhuma praça autorizada para sua empresa.</p>
              )}
            </div>
            {duplicadaDoForm && (
              <div className="sm:col-span-2 text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3 space-y-2">
                <p>Sua empresa já tem uma cotação ativa deste produto nesta praça (atualizada em {dataHoraBR(duplicadaDoForm.atualizadoEm)}). Para mudar o preço, altere essa cotação — a versão anterior fica no histórico.</p>
                <button type="button" onClick={() => editar(duplicadaDoForm)} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700">
                  <Edit3 size={13} /> Alterar a existente
                </button>
              </div>
            )}
            <div>
              <label className={rotulo} htmlFor="fc-vista">Preço à vista (R$)</label>
              <input id="fc-vista" inputMode="decimal" className={campo} placeholder="Ex.: 350,00" value={form.precoVista}
                onChange={e => setForm({ ...form, precoVista: e.target.value })} />
            </div>
            <div>
              <label className={rotulo} htmlFor="fc-prazo">Preço a prazo (R$)</label>
              <input id="fc-prazo" inputMode="decimal" className={campo} placeholder="Deixe vazio se não houver" value={form.precoPrazo}
                onChange={e => setForm({ ...form, precoPrazo: e.target.value })} />
            </div>
          </div>
          {form.precoPrazo.trim() !== '' && (
            <div>
              <label className={rotulo} htmlFor="fc-dias">Prazo do preço a prazo (dias)</label>
              <div className="flex flex-wrap items-center gap-2">
                {PRAZOS_RAPIDOS.map(d => (
                  <button key={d} type="button" onClick={() => setForm({ ...form, prazoDias: String(d) })}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold border ${form.prazoDias === String(d) ? 'bg-[var(--primary)] text-white border-[var(--primary)]' : 'border-theme text-theme-secondary bg-theme-card'}`}>
                    {d} dias
                  </button>
                ))}
                <input id="fc-dias" type="number" min={1} max={365} inputMode="numeric" className={`${campo} w-28`} placeholder="Outro"
                  value={form.prazoDias} onChange={e => setForm({ ...form, prazoDias: e.target.value })} />
              </div>
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className={rotulo} htmlFor="fc-unidade">Unidade</label>
              <input id="fc-unidade" className={campo} maxLength={30} value={form.unidade} onChange={e => setForm({ ...form, unidade: e.target.value })} />
            </div>
            <div>
              <label className={rotulo} htmlFor="fc-fob">Condição (FOB/CIF)</label>
              <select id="fc-fob" className={campo} value={form.fobCif} onChange={e => setForm({ ...form, fobCif: e.target.value as FobCif })}>
                {(Object.keys(ROTULO_FOB_CIF) as FobCif[]).map(k => <option key={k} value={k}>{ROTULO_FOB_CIF[k]}</option>)}
              </select>
            </div>
            <div>
              <label className={rotulo} htmlFor="fc-insp">Inspeção</label>
              <select id="fc-insp" className={campo} value={form.inspecao} onChange={e => setForm({ ...form, inspecao: e.target.value as RegimeInspecao })}>
                {(Object.keys(ROTULO_INSPECAO) as RegimeInspecao[]).map(k => <option key={k} value={k}>{ROTULO_INSPECAO[k]}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={rotulo} htmlFor="fc-obs">Observação (opcional)</label>
            <textarea id="fc-obs" className={campo} rows={2} maxLength={500} value={form.observacao} onChange={e => setForm({ ...form, observacao: e.target.value })} />
          </div>
          {editando && (
            <div>
              <label className={rotulo} htmlFor="fc-motivo">Motivo da alteração (opcional)</label>
              <input id="fc-motivo" className={campo} maxLength={300} value={form.motivo} onChange={e => setForm({ ...form, motivo: e.target.value })} placeholder="Ex.: preço do dia mudou" />
              <p className="text-[11px] text-theme-secondary mt-1">O motivo fica visível no histórico da cotação.</p>
            </div>
          )}
          {errosForm.length > 0 && (
            <ul role="alert" className="text-sm text-red-700 dark:text-red-400 list-disc pl-5">
              {errosForm.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          )}
          <div className="flex gap-2">
            <button type="submit" className={btnPrim}>Revisar</button>
            <button type="button" onClick={() => setModo('lista')} className={btnSec}>Cancelar</button>
          </div>
        </form>
      )}

      {/* ---------- Confirmação ---------- */}
      {modo === 'confirmar' && (
        <div className="bg-theme-card border-2 border-[var(--primary)] rounded-2xl p-4 space-y-3">
          <h2 className="font-bold text-theme-primary tracking-wide">CONFIRME SUA COTAÇÃO</h2>
          <dl className="text-sm text-theme-primary grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-theme-secondary">Produto:</dt><dd className="font-semibold">{nomeProduto(dadosConf.produtoId, editando?.produtoNome)}</dd>
            <dt className="text-theme-secondary">Praça:</dt><dd className="font-semibold">{nomePraca(dadosConf.localizacaoId, editando || undefined)}</dd>
            {dadosConf.precoVista !== null && (<><dt className="text-theme-secondary">À vista:</dt><dd className="font-semibold">{brl(dadosConf.precoVista)}{sufixoUnidade(dadosConf.unidade)}</dd></>)}
            {dadosConf.precoPrazo !== null && (<><dt className="text-theme-secondary">A prazo:</dt><dd className="font-semibold">{brl(dadosConf.precoPrazo)}{sufixoUnidade(dadosConf.unidade)} ({dadosConf.prazoDias} dias)</dd></>)}
            <dt className="text-theme-secondary">Condição:</dt><dd className="font-semibold">{ROTULO_FOB_CIF[dadosConf.fobCif]}</dd>
            <dt className="text-theme-secondary">Inspeção:</dt><dd className="font-semibold">{ROTULO_INSPECAO[dadosConf.inspecao]}</dd>
            <dt className="text-theme-secondary">Fonte:</dt><dd className="font-semibold">{nomeEmpresa}</dd>
            <dt className="text-theme-secondary">Data:</dt><dd className="font-semibold">{dataHoraBR(new Date().toISOString(), false)}</dd>
            {dadosConf.observacao && (<><dt className="text-theme-secondary">Obs.:</dt><dd>{dadosConf.observacao}</dd></>)}
          </dl>
          {(() => {
            const fim = fimPublicacaoFonte({ publicadoEm: new Date(agora).toISOString() });
            const diaUtil = ultimoDiaUtilDoPrazo(fim);
            return fim && (
              <p className="text-xs text-theme-primary bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-xl p-3">
                <strong>Prazo de publicação:</strong> este preço fica no ar por {DIAS_PUBLICACAO} dias — até <strong>{textoFimPublicacao(fim)}</strong> (horário de Brasília) —, salvo se você alterar ou excluir antes. Depois disso ele sai sozinho da tela pública.
                {diaUtil && <> No último dia útil do prazo ({diaUtil.split('-').reverse().slice(0, 2).join('/')}) você recebe um aviso no app e, se ativou, no celular, para confirmar ou alterar o preço.</>}
              </p>
            );
          })()}
          {editando && alteracoesDaEdicao.length > 0 && (
            <div className="text-xs text-theme-primary border-t border-theme pt-2">
              <p className="font-bold mb-1">O que vai mudar:</p>
              <ul className="space-y-0.5">
                {alteracoesDaEdicao.map(a => (
                  <li key={a.campo}>{rotuloCampo(a.campo)}: <span className="line-through opacity-70">{valorCampoTexto(a.campo, a.antes)}</span> → <strong>{valorCampoTexto(a.campo, a.depois)}</strong></li>
                ))}
              </ul>
            </div>
          )}
          {mensagem?.tipo === 'erro' && <p role="alert" className={CLASSE_ERRO}>{mensagem.texto}</p>}
          {avisoAnomalia && (
            <div className="flex gap-2 text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <div>
                <p>{avisoAnomalia}</p>
                <p className="mt-1 font-semibold">Se o preço estiver certo, confirme de novo.</p>
              </div>
            </div>
          )}
          <div className="flex flex-col sm:flex-row gap-2">
            <button onClick={() => publicar(!!avisoAnomalia)} disabled={enviando} className={btnPrim}>
              {enviando ? 'Publicando...' : avisoAnomalia ? 'O preço está certo — publicar' : 'Confirmar e publicar'}
            </button>
            <button onClick={() => { setModo('form'); setAvisoAnomalia(null); setMensagem(null); }} disabled={enviando} className={btnSec}>Cancelar</button>
          </div>
        </div>
      )}

      {/* ---------- Lista ---------- */}
      {modo === 'lista' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h2 className="font-bold text-theme-primary">{mostrarExcluidas ? 'Cotações excluídas' : 'Cotações ativas da empresa'}</h2>
            <div className="flex gap-2">
              <button onClick={() => setMostrarExcluidas(!mostrarExcluidas)} className="text-xs underline text-theme-secondary">
                {mostrarExcluidas ? 'Ver ativas' : 'Ver excluídas'}
              </button>
              {!mostrarExcluidas && (
                <button onClick={novo} disabled={!podePublicarEmGeral} className={`${btnPrim} flex items-center gap-1.5`}
                  title={podePublicarEmGeral ? undefined : 'Sua empresa ou seu acesso não permitem publicar agora'}>
                  <Plus size={16} /> Nova cotação
                </button>
              )}
            </div>
          </div>
          {!mostrarExcluidas && noUltimoDia.length > 0 && (
            <div role="status" className="flex gap-2 text-sm text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-3">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <p>
                <strong>Último dia útil do prazo</strong> para {noUltimoDia.length === 1 ? '1 preço' : `${noUltimoDia.length} preços`} ({noUltimoDia.map(c => `${c.produtoNome} — ${c.praca}`).join('; ')}). Se o preço continua valendo, toque em "Confirmar preço"; se mudou, altere. Sem isso, ele sai do ar no fim do prazo.
              </p>
            </div>
          )}
          {!mostrarExcluidas && (
            <p className="text-[11px] text-theme-secondary">
              Cada preço fica {DIAS_PUBLICACAO} dias no ar, contando o dia da publicação, e sai sozinho às 23:59 (horário de Brasília) do {DIAS_PUBLICACAO}º dia. Alterar ou "Confirmar preço" publica por mais {DIAS_PUBLICACAO} dias; excluir tira do ar na hora. No último dia útil do prazo você recebe um aviso no app (e no celular, se ativou as notificações).
            </p>
          )}
          {erroLista && <p className="text-sm text-red-600 dark:text-red-400">{erroLista}</p>}
          {!erroLista && visiveis.length === 0 && (
            <p className="text-sm text-theme-secondary bg-theme-card border border-theme rounded-2xl p-4">
              {mostrarExcluidas ? 'Nenhuma cotação excluída.' : 'Sua empresa ainda não publicou cotações.'}
            </p>
          )}
          {visiveis.map(c => {
            const bloqueio = emailConfirmado ? motivoParaNaoAlterar(ctxPara(c), c) : 'Confirme o seu e-mail para alterar ou restaurar.';
            // Excluir não depende de a empresa estar VERIFIED: o autor (ou o
            // gerente da mesma empresa) pode tirar do ar um preço errado
            // mesmo com a empresa suspensa. O servidor confere de novo.
            const bloqueioExcluir = motivoParaNaoExcluir(ctxPara(c), c);
            const vista = textoVista(c), prazo = textoPrazo(c);
            const outraAtiva = c.excluidoEm ? ativaDaChave(c.produtoId, c.localizacaoId, c.id) : undefined;
            return (
              <div key={c.id} className="bg-theme-card border border-theme rounded-2xl p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold text-theme-primary uppercase text-sm">{c.produtoNome}</p>
                    <p className="text-xs text-theme-secondary">{c.praca} — {uf(c.estado)}</p>
                  </div>
                  <span className="text-[10px] text-theme-secondary">v{c.versao}{c.criadoPorUid === uid ? ' · criada por você' : ''}</span>
                </div>
                {vista && <p className="text-sm font-semibold text-theme-primary">{vista}</p>}
                {prazo && <p className="text-sm font-semibold text-theme-primary">{prazo}</p>}
                <p className="text-xs text-theme-secondary">
                  {ROTULO_FOB_CIF[c.fobCif] || c.fobCif} · {ROTULO_INSPECAO[c.inspecao] || c.inspecao} · Atualizado em {dataHoraBR(c.atualizadoEm)}
                </p>
                {c.excluidoEm && <p className="text-xs text-red-600 dark:text-red-400">Excluída em {dataHoraBR(c.excluidoEm)}{c.motivoExclusao ? ` — ${c.motivoExclusao}` : ''}</p>}
                {!c.excluidoEm && (() => {
                  const fim = fimPublicacaoFonte(c);
                  return estaPublicado(fim, agora)
                    ? <p className={`text-xs font-semibold ${noUltimoDiaUtil(fim, agora) ? 'text-amber-700 dark:text-amber-400' : 'text-green-700 dark:text-green-400'}`}>No ar até {textoFimPublicacao(fim!)}{noUltimoDiaUtil(fim, agora) ? ' — último dia útil do prazo: confirme ou altere o preço' : ', salvo se você alterar ou excluir antes'}</p>
                    : <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">Fora do ar desde {fim ? textoFimPublicacao(fim) : 'sem data'} — o público não vê mais este preço (cada preço fica {DIAS_PUBLICACAO} dias no ar). Altere o preço ou use "Confirmar preço" para publicar de novo.</p>;
                })()}
                <div className="flex flex-wrap gap-2 pt-1">
                  {!c.excluidoEm && !bloqueio && (
                    <button onClick={() => editar(c)} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-theme text-theme-primary"><Edit3 size={13} /> Alterar</button>
                  )}
                  {!c.excluidoEm && !bloqueio && (
                    <button onClick={() => confirmarPreco(c)} disabled={enviando} title={`O mesmo preço continua valendo: publica por mais ${DIAS_PUBLICACAO} dias`} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-theme text-theme-primary disabled:opacity-50"><CalendarCheck size={13} /> Confirmar preço</button>
                  )}
                  {!c.excluidoEm && !bloqueioExcluir && (
                    <button onClick={() => { setAcaoMotivo({ tipo: 'excluir', cot: c }); setMotivo(''); }} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-400"><Trash2 size={13} /> Excluir</button>
                  )}
                  {c.excluidoEm && !bloqueio && !outraAtiva && (
                    <button onClick={() => { setAcaoMotivo({ tipo: 'restaurar', cot: c }); setMotivo(''); }} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-theme text-theme-primary"><RotateCcw size={13} /> Restaurar</button>
                  )}
                  <button onClick={() => setHistoricoDe(historicoDe === c.id ? null : c.id)} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-theme text-theme-secondary"><History size={13} /> Histórico</button>
                </div>
                {bloqueio && !c.excluidoEm && <p className="text-[11px] text-theme-secondary">{bloqueio}</p>}
                {outraAtiva && !bloqueio && <p className="text-[11px] text-theme-secondary">Já há outra cotação ativa deste produto nesta praça; altere aquela em vez de restaurar esta.</p>}
                {historicoDe === c.id && <HistoricoInline cotacaoId={c.id} uid={uid} versao={c.versao} />}
              </div>
            );
          })}
        </div>
      )}

      {/* ---------- Excluir / restaurar com motivo ---------- */}
      {acaoMotivo && (
        <ModalFonte titulo={acaoMotivo.tipo === 'excluir' ? 'Excluir cotação' : 'Restaurar cotação'} onClose={() => { if (!enviando) { setAcaoMotivo(null); setMensagem(null); } }}>
            <p className="text-sm text-theme-secondary">
              {acaoMotivo.cot.produtoNome} — {acaoMotivo.cot.praca}. {acaoMotivo.tipo === 'excluir'
                ? 'Ela sai da tela pública, mas o histórico continua guardado.'
                : estaPublicado(fimPublicacaoFonte(acaoMotivo.cot), agora)
                  ? `Ela volta a aparecer na tela pública até ${textoFimPublicacao(fimPublicacaoFonte(acaoMotivo.cot)!)} (restaurar não renova o prazo de ${DIAS_PUBLICACAO} dias).`
                  : `Ela volta para a sua lista, mas o prazo de ${DIAS_PUBLICACAO} dias no ar já terminou: para o público ver de novo, altere ou confirme o preço depois de restaurar.`}
            </p>
            <label className={rotulo} htmlFor="fc-motivo-acao">Motivo (obrigatório)</label>
            <p className="text-[11px] text-theme-secondary -mt-2">O motivo fica visível no histórico da cotação.</p>
            <input id="fc-motivo-acao" className={campo} maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} autoFocus />
            {motivo.trim().length > 0 && motivo.trim().length < 3 && <p className="text-[11px] text-theme-secondary -mt-2">Pelo menos 3 caracteres.</p>}
            {mensagem?.tipo === 'erro' && <p role="alert" className={CLASSE_ERRO}>{mensagem.texto}</p>}
            <div className="flex gap-2">
              <button onClick={executarAcaoMotivo} disabled={enviando || motivo.trim().length < 3} className={acaoMotivo.tipo === 'excluir' ? 'bg-red-600 hover:bg-red-700 text-white px-4 py-2.5 rounded-xl font-bold text-sm disabled:opacity-50' : btnPrim}>
                {enviando ? 'Enviando...' : acaoMotivo.tipo === 'excluir' ? 'Excluir' : 'Restaurar'}
              </button>
              <button onClick={() => { setAcaoMotivo(null); setMensagem(null); }} disabled={enviando} className={btnSec}>Cancelar</button>
            </div>
        </ModalFonte>
      )}

      {usuario.papel === 'SOURCE_MANAGER' && modo === 'lista' && <EquipeFonte uidAtual={uid} nomeEmpresa={nomeEmpresa} />}

      <p className="text-[11px] text-theme-secondary flex items-center gap-1">
        <BadgeCheck size={12} /> Toda criação, alteração e exclusão fica registrada com autor, data e hora.
      </p>
    </div>
  );
}

function HistoricoInline({ cotacaoId, uid, versao }: { cotacaoId: string; uid: string; versao: number }) {
  // versao entra como "recarregar": uma alteração nova recarrega o histórico aberto.
  const { versoes, erro } = useVersoesCotacao(cotacaoId, versao);
  return (
    <div className="border-t border-theme pt-2">
      {erro ? <p className="text-xs text-red-600 dark:text-red-400">{erro}</p>
        : versoes === null ? <p className="text-xs text-theme-secondary">Carregando histórico...</p>
          : <ListaVersoesFonte versoes={versoes} uidAtual={uid} />}
    </div>
  );
}
