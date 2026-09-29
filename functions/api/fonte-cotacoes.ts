// Cotações publicadas por fontes verificadas (frigoríficos, cooperativas...).
// POST { acao: 'minhaEmpresa' | 'criar' | 'atualizar' | 'excluir' | 'restaurar', ... } — exige login.
//
// Quem pode o quê vem de shared/fontesCotacao.ts (motivoParaNaoPublicar /
// motivoParaNaoAlterar). Autoria, empresa, datas e versão são SEMPRE do
// servidor; o que o app manda além de DadosCotacaoEntrada é ignorado.
// Cada mudança grava, no MESMO commit: a cotação, a versão (histórico) e a
// auditoria. Alterações usam pré-condição no updateTime (concorrência).
// Recusas viram 403; se quem tentou tem vínculo ATIVO de fonte, grava um
// ACCESS_DENIED (no máximo 1 por usuário por minuto). Sem vínculo: só 403
// (qualquer logado conseguiria encher a auditoria).
// Todo commit confere (pré-condição) o vínculo do usuário e a empresa lidos:
// revogação/suspensão/mudança de permissão no meio do caminho → 409.

import { requireUser, GoogleServiceAccountEnv } from './_googleAuth';
import { isAdminEmail } from '../../shared/adminEmails';
import {
  json, ErroHttp, ConflitoFirestore, credenciaisOk, abrirFirestore, Fs, nomeDoc, nomeSubDoc, idValido, lerDocs, consultar, gravar,
  filtroIgual, filtroMaiorOuIgual, filtroE, wSet, registroAuditoria, wMerge, wAuditoria, wNegado, wVerificar, idAleatorio, lerCorpo, respostaDeErro, empresaDeDoc, usuarioDeDoc, Doc,
} from './_fontesFirestore';
import {
  CotacaoFonte, DadosCotacaoEntrada, VersaoCotacao, ContextoPermissao, CAMPOS_EDITAVEIS, ROTULO_FOB_CIF, ROTULO_INSPECAO,
  validarDadosCotacao, diferencas, motivoParaNaoPublicar, motivoParaNaoAlterar, motivoParaNaoExcluir, avisoAnomalia, UsuarioFonte,
} from '../../shared/fontesCotacao';

type Env = GoogleServiceAccountEnv;

export const DIAS_RECENTES_ANOMALIA = 30;
export const MAX_RECENTES_ANOMALIA = 50;
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Pega do corpo SÓ os campos de entrada (o resto é ignorado). */
export function lerDados(b: unknown): Partial<DadosCotacaoEntrada> {
  const d = (b && typeof b === 'object' ? b : {}) as Record<string, any>;
  const saida: Partial<DadosCotacaoEntrada> = {};
  for (const k of ['produtoId', 'localizacaoId', 'unidade', 'precoVista', 'precoPrazo', 'prazoDias', 'fobCif', 'inspecao', 'observacao'] as const) {
    if (own(d, k)) (saida as any)[k] = d[k];
  }
  if (typeof saida.unidade === 'string') saida.unidade = saida.unidade.trim();
  if (own(saida, 'observacao')) {
    const o = saida.observacao as unknown;
    if (o === null || (typeof o === 'string' && !o.trim())) saida.observacao = undefined;
    else if (typeof o === 'string') saida.observacao = o.trim();
  }
  return saida;
}

/** validarDadosCotacao + checagem de enum sem herdar do protótipo ("constructor" in {}). */
function errosDados(d: Partial<DadosCotacaoEntrada>): string[] {
  const erros = validarDadosCotacao(d);
  if (typeof d.fobCif === 'string' && !own(ROTULO_FOB_CIF, d.fobCif) && !erros.some(e => e.includes('FOB'))) erros.push('Informe FOB, CIF ou "não informado".');
  if (typeof d.inspecao === 'string' && !own(ROTULO_INSPECAO, d.inspecao) && !erros.some(e => e.includes('inspeção'))) erros.push('Informe o regime de inspeção.');
  return erros;
}

function cotacaoDeDoc(d: Doc): CotacaoFonte {
  return { ...(d.dados as any), id: d.id };
}

function snapshot(c: CotacaoFonte): Pick<VersaoCotacao, 'precoVista' | 'precoPrazo' | 'prazoDias' | 'fobCif' | 'inspecao' | 'unidade' | 'observacao'> {
  return {
    precoVista: c.precoVista ?? null, precoPrazo: c.precoPrazo ?? null, prazoDias: c.prazoDias ?? null,
    fobCif: c.fobCif, inspecao: c.inspecao, unidade: c.unidade, observacao: c.observacao,
  };
}

const motivoTexto = (m: unknown): string | undefined => {
  const t = typeof m === 'string' ? m.trim() : '';
  return t ? t.slice(0, 500) : undefined;
};

interface Sessao { fs: Fs; uid: string; ehAdmin: boolean }

async function negar(s: Sessao, usuario: UsuarioFonte | null, motivo: string, extras: { empresaId?: string; alvo?: string; cotacaoId?: string; depois?: unknown }): Promise<Response> {
  if (usuario?.ativo === true) {
    try {
      await gravar(s.fs, [wNegado(s.fs, s.uid, { ...extras, motivo })]);
    } catch (e) {
      // Já há registro deste usuário neste minuto (exists:false) — ok.
      // Qualquer outra falha é registrada no log.
      if (!(e instanceof ConflitoFirestore && e.message === 'ALREADY_EXISTS')) console.warn('fonte-cotacoes: não consegui registrar ACCESS_DENIED:', e);
    }
  }
  return json(403, { error: motivo });
}

/** Pré-condições "nada mudou" no vínculo e na empresa lidos nesta chamada. */
function wPermissoes(usuDoc: Doc | null | undefined, empDoc: Doc | null | undefined) {
  return [usuDoc, empDoc].filter((d): d is Doc => !!d).map(d => wVerificar(d.nome, d.updateTime));
}

const MSG_PERMISSOES = 'Suas permissões mudaram; tente de novo.';
export const MSG_CONTA_BLOQUEADA = 'Sua conta está bloqueada pelo administrador do Agro Gestão: publicar e alterar cotações não é permitido.';
export const MSG_CONFIRMAR_EMAIL = 'Confirme o seu e-mail antes de publicar ou alterar cotações: abra o link que enviamos para ele (em "Minhas cotações (fonte)" dá para pedir o e-mail de novo).';

/**
 * Amostra para o aviso de anomalia: as cotações mais recentes (últimos
 * DIAS_RECENTES_ANOMALIA dias) do mesmo produto e praça, mais novas primeiro.
 * Usa o índice composto de firestore.indexes.json (produtoId, localizacaoId,
 * atualizadoEm DESC). Enquanto o índice não existir no projeto, o Firestore
 * recusa a consulta ("requires an index") e cai na consulta antiga (só
 * igualdades, até 200 documentos, filtrada e ordenada aqui).
 */
async function recentes(fs: Fs, produtoId: string, localizacaoId: string, excetoId?: string) {
  const corte = new Date(Date.parse(fs.agora) - DIAS_RECENTES_ANOMALIA * 86400_000).toISOString();
  const mesmaChave = [filtroIgual('produtoId', produtoId), filtroIgual('localizacaoId', localizacaoId)];
  let docs: Doc[];
  try {
    docs = await consultar(fs, {
      from: [{ collectionId: 'cotacoesFonte' }],
      where: filtroE(...mesmaChave, filtroMaiorOuIgual('atualizadoEm', corte)),
      orderBy: [{ field: { fieldPath: 'atualizadoEm' }, direction: 'DESCENDING' }],
      // Folga para as excluídas, que saem no filtro abaixo.
      limit: MAX_RECENTES_ANOMALIA * 2,
    });
  } catch (e) {
    if (!/index/i.test(String((e as Error)?.message))) throw e;
    console.warn('fonte-cotacoes: índice de cotacoesFonte ainda não criado; usando a consulta sem ordenação.');
    docs = await consultar(fs, { from: [{ collectionId: 'cotacoesFonte' }], where: filtroE(...mesmaChave), limit: 200 });
  }
  return docs.map(cotacaoDeDoc)
    .filter(c => c.id !== excetoId && !c.excluidoEm && String(c.atualizadoEm || '') >= corte)
    .sort((a, b) => String(b.atualizadoEm).localeCompare(String(a.atualizadoEm)))
    .slice(0, MAX_RECENTES_ANOMALIA);
}

/** Cotação ATIVA (não excluída) da mesma empresa + produto + praça, se houver. */
async function ativaDaMesmaChave(fs: Fs, empresaId: string, produtoId: string, localizacaoId: string, excetoId?: string): Promise<CotacaoFonte | null> {
  // Só igualdades: dispensa índice composto.
  const docs = await consultar(fs, {
    from: [{ collectionId: 'cotacoesFonte' }],
    where: filtroE(filtroIgual('empresaId', empresaId), filtroIgual('produtoId', produtoId), filtroIgual('localizacaoId', localizacaoId)),
    limit: 100,
  });
  return docs.map(cotacaoDeDoc).find(c => c.id !== excetoId && !c.excluidoEm) ?? null;
}

export const MSG_DUPLICADA = 'Sua empresa já tem uma cotação ativa deste produto nesta praça. Use "Alterar" nela para atualizar o preço.';

// ---------- sessao (LOGIN / LOGOUT) ----------
// O app avisa quando uma fonte ativa entra (abre o app logada) e quando sai
// (botão Sair). Só vínculo ativo registra; no máximo um de cada por minuto
// (id fixo por minuto, exists:false) — ninguém enche a auditoria.
async function registrarSessao(s: Sessao, evento: unknown) {
  if (evento !== 'LOGIN' && evento !== 'LOGOUT') throw new ErroHttp(400, 'Evento inválido.');
  const { fs, uid } = s;
  const nUsu = nomeDoc(fs, 'usuariosFonte', uid);
  const usuDoc = (await lerDocs(fs, [nUsu])).get(nUsu);
  const usuario = usuDoc ? usuarioDeDoc(usuDoc) : null;
  if (!usuario || usuario.ativo !== true) return json(200, { ok: true, registrado: false });
  const minuto = fs.agora.slice(0, 16).replace(/\D/g, '');
  const id = `sessao_${uid}_${minuto}_${evento}`;
  const r = { ...registroAuditoria(fs, evento, uid, { empresaId: usuario.empresaId, alvo: `usuariosFonte/${uid}` }), id };
  try {
    await gravar(fs, [wSet(nomeDoc(fs, 'auditoriaFonte', id), r as any, { exists: false })]);
  } catch (e) {
    if (!(e instanceof ConflitoFirestore)) throw e;
  }
  return json(200, { ok: true, registrado: true });
}

// ---------- minhaEmpresa ----------
// A fonte não lê fontesCotacao (regras: só admin); aqui recebe só o que
// precisa para montar a tela: nome, status e listas autorizadas.
async function minhaEmpresa(s: Sessao) {
  const { fs, uid } = s;
  const nUsu = nomeDoc(fs, 'usuariosFonte', uid);
  const usuDoc = (await lerDocs(fs, [nUsu])).get(nUsu);
  if (!usuDoc) throw new ErroHttp(404, 'Você não está vinculado a nenhuma empresa fonte de cotação.');
  const usuario = usuarioDeDoc(usuDoc);
  if (!idValido('fontesCotacao', usuario.empresaId)) throw new ErroHttp(404, 'Empresa não encontrada.');
  const nEmp = nomeDoc(fs, 'fontesCotacao', usuario.empresaId);
  const empDoc = (await lerDocs(fs, [nEmp])).get(nEmp);
  if (!empDoc) throw new ErroHttp(404, 'Empresa não encontrada.');
  const e = empresaDeDoc(empDoc);
  return json(200, {
    empresa: { id: e.id, nomeFantasia: e.nomeFantasia, status: e.status, produtosAutorizados: e.produtosAutorizados, pracasAutorizadas: e.pracasAutorizadas },
    usuario,
  });
}

// ---------- criar ----------
async function criar(s: Sessao, corpo: any) {
  const { fs, uid } = s;
  const dados = lerDados(corpo.dados);
  const erros = errosDados(dados);
  if (erros.length) throw new ErroHttp(400, erros.join(' '), { erros });

  const nomeUsu = nomeDoc(fs, 'usuariosFonte', uid);
  const usuDoc = (await lerDocs(fs, [nomeUsu])).get(nomeUsu);
  const usuario = usuDoc ? usuarioDeDoc(usuDoc) : null;
  const alvoNegado = { alvo: 'cotacoesFonte', depois: { acao: 'criar', produtoId: dados.produtoId, localizacaoId: dados.localizacaoId } };
  if (!usuario || !idValido('fontesCotacao', usuario.empresaId)) {
    return negar(s, usuario, motivoParaNaoPublicar({ uid, ehAdmin: s.ehAdmin, usuario, empresa: null }, dados.produtoId!, dados.localizacaoId!) || 'Empresa não encontrada.', alvoNegado);
  }
  if (!idValido('cotacoesManuais_produtos', dados.produtoId) || !idValido('cotacoesManuais_localizacoes', dados.localizacaoId)) {
    throw new ErroHttp(400, 'Produto ou praça inválidos.');
  }
  const nEmp = nomeDoc(fs, 'fontesCotacao', usuario.empresaId);
  const nProd = nomeDoc(fs, 'cotacoesManuais_produtos', dados.produtoId!);
  const nLoc = nomeDoc(fs, 'cotacoesManuais_localizacoes', dados.localizacaoId!);
  const lidos = await lerDocs(fs, [nEmp, nProd, nLoc]);
  const empDoc = lidos.get(nEmp);
  const empresa = empDoc ? empresaDeDoc(empDoc) : null;
  const ctx: ContextoPermissao = { uid, ehAdmin: s.ehAdmin, usuario, empresa };
  const recusa = motivoParaNaoPublicar(ctx, dados.produtoId!, dados.localizacaoId!);
  if (recusa) return negar(s, usuario, recusa, { ...alvoNegado, empresaId: usuario.empresaId });

  const prod = lidos.get(nProd), loc = lidos.get(nLoc);
  if (!prod) throw new ErroHttp(400, 'Produto não encontrado no catálogo.');
  if (!loc) throw new ErroHttp(400, 'Praça não encontrada no catálogo.');

  // Uma cotação ativa por empresa + produto + praça: preço novo = "Alterar"
  // (que guarda o histórico), não uma segunda cotação.
  const existente = await ativaDaMesmaChave(fs, empresa!.id, dados.produtoId!, dados.localizacaoId!);
  if (existente) throw new ErroHttp(409, MSG_DUPLICADA, { cotacaoIdExistente: existente.id });

  const aviso = avisoAnomalia(
    { precoVista: dados.precoVista ?? null, precoPrazo: dados.precoPrazo ?? null, unidade: dados.unidade, prazoDias: dados.precoPrazo == null ? null : (dados.prazoDias ?? null) },
    await recentes(fs, dados.produtoId!, dados.localizacaoId!),
  );
  if (aviso && corpo.confirmarAnomalia !== true) return json(200, { precisaConfirmar: true, aviso });

  const id = idAleatorio();
  const cotacao: CotacaoFonte = {
    id,
    empresaId: empresa!.id,
    empresaNome: String(empresa!.nomeFantasia || ''),
    produtoId: dados.produtoId!,
    produtoNome: String(prod.dados.nome || ''),
    unidade: dados.unidade!,
    localizacaoId: dados.localizacaoId!,
    estado: String(loc.dados.estado || ''),
    praca: String(loc.dados.local || ''),
    precoVista: dados.precoVista ?? null,
    precoPrazo: dados.precoPrazo ?? null,
    prazoDias: dados.precoPrazo == null ? null : (dados.prazoDias ?? null),
    fobCif: dados.fobCif!,
    inspecao: dados.inspecao!,
    observacao: dados.observacao,
    versao: 1,
    ativa: true,
    alertaAnomalia: aviso ?? undefined,
    criadoPorUid: uid, criadoEm: fs.agora,
    atualizadoPorUid: uid, atualizadoEm: fs.agora,
    // Início dos 7 dias de publicação (shared/validadePublicacao.ts).
    publicadoEm: fs.agora,
    publicadoPorUid: uid,
  };
  const versao: VersaoCotacao = {
    versao: 1, ...snapshot(cotacao), alteracoes: [], operacao: 'CRIACAO', porUid: uid, empresaId: cotacao.empresaId, em: fs.agora,
    alertaAnomalia: aviso ?? undefined,
  };
  const { id: _id, ...gravavel } = cotacao;
  await gravarCotacao(fs, [
    ...wPermissoes(usuDoc, empDoc),
    wSet(nomeDoc(fs, 'cotacoesFonte', id), gravavel, { exists: false }),
    wSet(nomeSubDoc(fs, 'cotacoesFonte', id, 'versoes', '1'), versao, { exists: false }),
    wAuditoria(fs, 'PRICE_CREATED', uid, { empresaId: cotacao.empresaId, alvo: `cotacoesFonte/${id}`, cotacaoId: id, depois: { ...snapshot(cotacao), produtoId: cotacao.produtoId, localizacaoId: cotacao.localizacaoId, alertaAnomalia: aviso ?? undefined } }),
  ], null);
  return json(200, { ok: true, cotacao });
}

// ---------- atualizar / excluir / restaurar ----------
interface Carregado { cotacao: CotacaoFonte; doc: Doc; override: boolean; precondicoes: any[] }
type Regra = 'alterar' | 'excluir';

/** Lê cotação + vínculo do usuário e aplica a regra. Response = recusa pronta. */
async function carregarParaAlterar(s: Sessao, cotacaoId: unknown, acao: string, regra: Regra = 'alterar'): Promise<Carregado | Response> {
  const { fs, uid } = s;
  if (!idValido('cotacoesFonte', cotacaoId)) throw new ErroHttp(400, 'Cotação inválida.');
  const nCot = nomeDoc(fs, 'cotacoesFonte', cotacaoId);
  const nUsu = nomeDoc(fs, 'usuariosFonte', uid);
  const lidos = await lerDocs(fs, [nCot, nUsu]);
  const doc = lidos.get(nCot);
  if (!doc) throw new ErroHttp(404, 'Cotação não encontrada.');
  const cotacao = cotacaoDeDoc(doc);
  const usuDoc = lidos.get(nUsu);
  const usuario = usuDoc ? usuarioDeDoc(usuDoc) : null;
  let empDoc: Doc | null = null;
  if (usuario && idValido('fontesCotacao', usuario.empresaId)) {
    const nEmp = nomeDoc(fs, 'fontesCotacao', usuario.empresaId);
    empDoc = (await lerDocs(fs, [nEmp])).get(nEmp) ?? null;
  }
  const ctx = { uid, ehAdmin: false, usuario, empresa: empDoc ? empresaDeDoc(empDoc) : null };
  // Regra como fonte comum; admin só entra por override (auditado).
  const recusa = regra === 'excluir' ? motivoParaNaoExcluir(ctx, cotacao) : motivoParaNaoAlterar(ctx, cotacao);
  if (recusa && !s.ehAdmin) {
    return negar(s, usuario, recusa, { empresaId: usuario?.empresaId, alvo: `cotacoesFonte/${cotacao.id}`, cotacaoId: cotacao.id, depois: { acao } });
  }
  const override = !!recusa && s.ehAdmin;
  // No override do admin o vínculo/empresa dele não decidem nada.
  return { cotacao, doc, override, precondicoes: override ? [] : wPermissoes(usuDoc, empDoc) };
}

async function atualizar(s: Sessao, corpo: any) {
  const { fs, uid } = s;
  const entrada = lerDados(corpo.dados);
  const motivo = motivoTexto(corpo.motivo);
  const r = await carregarParaAlterar(s, corpo.cotacaoId, 'atualizar');
  if (r instanceof Response) return r;
  const { cotacao: atual, doc, override, precondicoes } = r;
  if (atual.excluidoEm) throw new ErroHttp(409, 'Esta cotação foi excluída. Restaure-a antes de alterar.');
  if ((entrada.produtoId !== undefined && entrada.produtoId !== atual.produtoId) || (entrada.localizacaoId !== undefined && entrada.localizacaoId !== atual.localizacaoId)) {
    throw new ErroHttp(400, 'Produto e praça não podem ser alterados. Crie uma nova cotação.');
  }
  if (override && (!motivo || motivo.length < 3)) throw new ErroHttp(400, 'Alteração pelo administrador exige o motivo.');

  // Mescla: só o que veio no corpo muda; o resto fica como está.
  const novo: Partial<DadosCotacaoEntrada> = { produtoId: atual.produtoId, localizacaoId: atual.localizacaoId };
  for (const c of CAMPOS_EDITAVEIS) (novo as any)[c] = own(entrada, c) ? (entrada as any)[c] : (atual as any)[c];
  // Tirar o preço a prazo tira também o prazo em dias.
  if (own(entrada, 'precoPrazo') && entrada.precoPrazo === null && !own(entrada, 'prazoDias')) novo.prazoDias = null;
  for (const k of ['precoVista', 'precoPrazo', 'prazoDias'] as const) if (novo[k] === undefined) novo[k] = null;

  const erros = errosDados(novo);
  if (erros.length) throw new ErroHttp(400, erros.join(' '), { erros });
  const alteracoes = diferencas(atual, novo);
  if (!alteracoes.length) return json(200, { ok: true, semAlteracao: true, cotacao: atual });

  const mudouPreco = alteracoes.some(a => a.campo === 'precoVista' || a.campo === 'precoPrazo');
  let aviso: string | null = null;
  if (mudouPreco) {
    const mudou = (c: string) => alteracoes.some(a => a.campo === c);
    aviso = avisoAnomalia(
      {
        precoVista: mudou('precoVista') ? novo.precoVista ?? null : null, precoPrazo: mudou('precoPrazo') ? novo.precoPrazo ?? null : null,
        unidade: novo.unidade, prazoDias: novo.prazoDias ?? null,
      },
      await recentes(fs, atual.produtoId, atual.localizacaoId, atual.id),
    );
    if (aviso && corpo.confirmarAnomalia !== true) return json(200, { precisaConfirmar: true, aviso });
  }

  const n = (Number(atual.versao) || 1) + 1;
  // ativa: true regrava o campo em cotações criadas antes dele existir.
  // Toda alteração publica de novo: novo prazo de 7 dias.
  const cotacao: CotacaoFonte = {
    ...atual, ativa: true, versao: n, atualizadoPorUid: uid, atualizadoEm: fs.agora, publicadoEm: fs.agora,
    publicadoPorUid: override ? (atual.publicadoPorUid || atual.criadoPorUid) : uid,
  };
  for (const a of alteracoes) (cotacao as any)[a.campo] = (novo as any)[a.campo] ?? (a.campo === 'observacao' ? undefined : null);
  const campos = [...alteracoes.map(a => a.campo), 'ativa', 'versao', 'atualizadoPorUid', 'atualizadoEm', 'publicadoEm', 'publicadoPorUid'];
  if (mudouPreco) { cotacao.alertaAnomalia = aviso ?? undefined; campos.push('alertaAnomalia'); }

  const antes: Record<string, unknown> = {}, depois: Record<string, unknown> = {};
  for (const a of alteracoes) { antes[a.campo] = a.antes; depois[a.campo] = a.depois; }
  const versao: VersaoCotacao = {
    versao: n, ...snapshot(cotacao), alteracoes, operacao: 'ALTERACAO', porUid: uid, empresaId: atual.empresaId, em: fs.agora,
    motivo, alertaAnomalia: mudouPreco ? aviso ?? undefined : undefined, adminOverride: override || undefined,
  };
  const extras = { empresaId: atual.empresaId, alvo: `cotacoesFonte/${atual.id}`, cotacaoId: atual.id };
  const writes = [
    ...precondicoes,
    wMerge(doc.nome, cotacao, campos, { updateTime: doc.updateTime }),
    wSet(nomeSubDoc(fs, 'cotacoesFonte', atual.id, 'versoes', String(n)), versao, { exists: false }),
    wAuditoria(fs, 'PRICE_UPDATED', uid, { ...extras, antes, depois, motivo }),
  ];
  if (override) writes.push(wAuditoria(fs, 'ADMIN_OVERRIDE', uid, { ...extras, motivo, depois: { acao: 'atualizar', versao: n } }));
  await gravarCotacao(fs, writes, doc);
  return json(200, { ok: true, cotacao });
}

/**
 * Commit; se uma pré-condição falhar, descobre qual (relendo a cotação):
 * a cotação mudou → "alterada por outra pessoa"; senão → permissões mudaram.
 */
async function gravarCotacao(fs: Fs, writes: any[], cotacaoLida: Doc | null) {
  try {
    await gravar(fs, writes);
  } catch (e) {
    if (!(e instanceof ConflitoFirestore)) throw e;
    if (cotacaoLida) {
      const agora = (await lerDocs(fs, [cotacaoLida.nome])).get(cotacaoLida.nome);
      if (!agora || agora.updateTime !== cotacaoLida.updateTime) throw new ErroHttp(409, 'A cotação foi alterada por outra pessoa; recarregue.');
    }
    throw new ErroHttp(409, MSG_PERMISSOES);
  }
}

async function excluirOuRestaurar(s: Sessao, corpo: any, acao: 'excluir' | 'restaurar') {
  const { fs, uid } = s;
  const motivo = motivoTexto(corpo.motivo);
  if (!motivo || motivo.length < 3) throw new ErroHttp(400, 'Informe o motivo (pelo menos 3 caracteres).');
  // Excluir tem regra própria (mais branda); restaurar segue a de alterar.
  const r = await carregarParaAlterar(s, corpo.cotacaoId, acao, acao === 'excluir' ? 'excluir' : 'alterar');
  if (r instanceof Response) return r;
  const { cotacao: atual, doc, override, precondicoes } = r;
  if (acao === 'excluir' && atual.excluidoEm) throw new ErroHttp(409, 'Esta cotação já está excluída.');
  if (acao === 'restaurar' && !atual.excluidoEm) throw new ErroHttp(409, 'Esta cotação não está excluída.');
  if (acao === 'restaurar') {
    const existente = await ativaDaMesmaChave(fs, atual.empresaId, atual.produtoId, atual.localizacaoId, atual.id);
    if (existente) throw new ErroHttp(409, 'Já existe outra cotação ativa deste produto nesta praça para esta empresa. Altere aquela (ou exclua-a) em vez de restaurar esta.', { cotacaoIdExistente: existente.id });
  }

  const n = (Number(atual.versao) || 1) + 1;
  const cotacao: CotacaoFonte = { ...atual, ativa: acao !== 'excluir', versao: n, atualizadoPorUid: uid, atualizadoEm: fs.agora };
  // Excluir/restaurar NÃO renova o prazo de publicação. Cotação antiga,
  // sem publicadoEm, guarda aqui a data que valia até agora (atualizadoEm),
  // senão a restauração a republicaria por mais 7 dias.
  cotacao.publicadoEm = atual.publicadoEm || atual.atualizadoEm;
  if (acao === 'excluir') Object.assign(cotacao, { excluidoEm: fs.agora, excluidoPorUid: uid, motivoExclusao: motivo });
  else { delete cotacao.excluidoEm; delete cotacao.excluidoPorUid; delete cotacao.motivoExclusao; }
  const alteracoes = [{ campo: 'excluido', antes: acao !== 'excluir', depois: acao === 'excluir' }];
  const versao: VersaoCotacao = {
    versao: n, ...snapshot(cotacao), alteracoes, operacao: acao === 'excluir' ? 'EXCLUSAO' : 'RESTAURACAO',
    porUid: uid, empresaId: atual.empresaId, em: fs.agora, motivo, adminOverride: override || undefined,
  };
  const extras = { empresaId: atual.empresaId, alvo: `cotacoesFonte/${atual.id}`, cotacaoId: atual.id };
  const writes = [
    ...precondicoes,
    wMerge(doc.nome, cotacao, ['excluidoEm', 'excluidoPorUid', 'motivoExclusao', 'ativa', 'versao', 'atualizadoPorUid', 'atualizadoEm', 'publicadoEm'], { updateTime: doc.updateTime }),
    wSet(nomeSubDoc(fs, 'cotacoesFonte', atual.id, 'versoes', String(n)), versao, { exists: false }),
    wAuditoria(fs, acao === 'excluir' ? 'PRICE_DELETED' : 'PRICE_RESTORED', uid, { ...extras, motivo }),
  ];
  if (override) writes.push(wAuditoria(fs, 'ADMIN_OVERRIDE', uid, { ...extras, motivo, depois: { acao, versao: n } }));
  await gravarCotacao(fs, writes, doc);
  return json(200, { ok: true, cotacao });
}

/**
 * "Confirmar preço": o mesmo preço continua valendo — publica por mais 7
 * dias sem mudar nenhum valor. Fica no histórico como versão própria
 * (REPUBLICACAO) e na auditoria (PRICE_REPUBLISHED).
 */
async function republicar(s: Sessao, corpo: any) {
  const { fs, uid } = s;
  const motivo = motivoTexto(corpo.motivo);
  const r = await carregarParaAlterar(s, corpo.cotacaoId, 'republicar');
  if (r instanceof Response) return r;
  const { cotacao: atual, doc, override, precondicoes } = r;
  if (atual.excluidoEm) throw new ErroHttp(409, 'Esta cotação foi excluída. Restaure-a antes de confirmar o preço.');
  if (override && (!motivo || motivo.length < 3)) throw new ErroHttp(400, 'Confirmação pelo administrador exige o motivo.');
  const n = (Number(atual.versao) || 1) + 1;
  const cotacao: CotacaoFonte = {
    ...atual, ativa: true, versao: n, atualizadoPorUid: uid, atualizadoEm: fs.agora, publicadoEm: fs.agora,
    publicadoPorUid: override ? (atual.publicadoPorUid || atual.criadoPorUid) : uid,
  };
  const versao: VersaoCotacao = {
    versao: n, ...snapshot(cotacao), alteracoes: [], operacao: 'REPUBLICACAO', porUid: uid, empresaId: atual.empresaId, em: fs.agora,
    motivo, adminOverride: override || undefined,
  };
  const extras = { empresaId: atual.empresaId, alvo: `cotacoesFonte/${atual.id}`, cotacaoId: atual.id };
  const writes = [
    ...precondicoes,
    wMerge(doc.nome, cotacao, ['ativa', 'versao', 'atualizadoPorUid', 'atualizadoEm', 'publicadoEm', 'publicadoPorUid'], { updateTime: doc.updateTime }),
    wSet(nomeSubDoc(fs, 'cotacoesFonte', atual.id, 'versoes', String(n)), versao, { exists: false }),
    wAuditoria(fs, 'PRICE_REPUBLISHED', uid, { ...extras, motivo }),
  ];
  if (override) writes.push(wAuditoria(fs, 'ADMIN_OVERRIDE', uid, { ...extras, motivo, depois: { acao: 'republicar', versao: n } }));
  await gravarCotacao(fs, writes, doc);
  return json(200, { ok: true, cotacao });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 16 * 1024);
    const acao = corpo.acao;
    if (!['minhaEmpresa', 'criar', 'atualizar', 'republicar', 'excluir', 'restaurar', 'sessao'].includes(acao)) return json(400, { error: 'Ação inválida.' });
    const ehAdmin = isAdminEmail(auth.email, auth.email_verified);
    // Publicar exige e-mail confirmado: o convite circula por WhatsApp e a
    // conta nasce com e-mail NÃO confirmado. Excluir não exige (tirar do ar
    // um preço errado não pode esperar a confirmação).
    const publica = acao === 'criar' || acao === 'atualizar' || acao === 'republicar' || acao === 'restaurar';
    if (publica && auth.email_verified !== true && !ehAdmin) {
      return json(403, { error: MSG_CONFIRMAR_EMAIL, precisaConfirmarEmail: true });
    }
    const s: Sessao = { fs: await abrirFirestore(request, env), uid: auth.uid, ehAdmin };
    // Conta BLOQUEADA pelo admin (Painel Admin → Usuários → Bloquear) também
    // não publica nem altera. Os outros status de assinatura (teste vencido,
    // cancelada, suspensa por pagamento) não pesam: a fonte não paga para publicar.
    if (publica && !ehAdmin) {
      const nSub = nomeDoc(s.fs, 'subscriptions', auth.uid);
      const sub = (await lerDocs(s.fs, [nSub])).get(nSub);
      if (sub?.dados.status === 'Bloqueada') return json(403, { error: MSG_CONTA_BLOQUEADA });
    }
    if (acao === 'minhaEmpresa') return await minhaEmpresa(s);
    if (acao === 'sessao') return await registrarSessao(s, corpo.evento);
    if (acao === 'criar') return await criar(s, corpo);
    if (acao === 'atualizar') return await atualizar(s, corpo);
    if (acao === 'republicar') return await republicar(s, corpo);
    return await excluirOuRestaurar(s, corpo, acao);
  } catch (e) {
    return respostaDeErro(e, 'fonte-cotacoes');
  }
};
