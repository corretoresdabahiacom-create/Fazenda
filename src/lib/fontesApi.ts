/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Cliente dos endpoints de "Fontes Verificadas de Cotação".
// Os formatos de pedido e resposta ficam TODOS aqui, num lugar só; os
// tipos de dados vêm do contrato (shared/fontesCotacao.ts).
//
// Nunca registrar senha nem token em log: estas funções não fazem
// console.* com o corpo do pedido.

import { authFetch } from './authFetch';
import type { VersaoPublica } from './cotacoesFonteFiltros';
import type {
  EmpresaFonte, ConviteFonte, UsuarioFonte, RegistroAuditoria, StatusEmpresa, PapelFonte,
  DadosCotacaoEntrada, CotacaoFonte, AuditorFonte,
} from '../../shared/fontesCotacao';

/** Erro de endpoint com o status HTTP e o corpo (para campos como precisaLogin). */
export class ErroFontesApi extends Error {
  status: number;
  corpo: Record<string, unknown>;
  constructor(mensagem: string, status: number, corpo: Record<string, unknown>) {
    super(mensagem);
    this.name = 'ErroFontesApi';
    this.status = status;
    this.corpo = corpo;
  }
}

async function postar<T>(url: string, corpo: unknown, comLogin: boolean): Promise<T> {
  const init: RequestInit = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(corpo),
  };
  let resp: Response;
  try {
    resp = comLogin ? await authFetch(url, init) : await fetch(url, init);
  } catch {
    throw new ErroFontesApi('Sem conexão com o servidor. Verifique a internet e tente de novo.', 0, {});
  }
  let json: Record<string, unknown> = {};
  try { json = await resp.json(); } catch { /* resposta sem JSON */ }
  if (!resp.ok) {
    const msg = typeof json.error === 'string' && json.error ? json.error : `O servidor recusou o pedido (erro ${resp.status}).`;
    throw new ErroFontesApi(msg, resp.status, json);
  }
  return json as T;
}

// ---------- Admin ----------

export interface ListaAdminFontes {
  empresas: EmpresaFonte[];
  convites: ConviteFonte[];
  usuarios: UsuarioFonte[];
  /** Perfis AUDITOR (só leitura). Pode não vir. */
  auditores?: AuditorFonte[];
}

/** Aba "Auditoria": lida à parte, só quando aberta. */
export interface AuditoriaFontes {
  auditoria: RegistroAuditoria[];
  /** Eventos ACCESS_DENIED (tentativas negadas), separados. */
  auditoriaNegados?: RegistroAuditoria[];
}

const ADMIN = '/api/admin-fontes';

export const adminFontes = {
  listar: () => postar<ListaAdminFontes>(ADMIN, { acao: 'listar' }, true),
  listarAuditoria: () => postar<AuditoriaFontes>(ADMIN, { acao: 'listarAuditoria' }, true),
  alterarPermissoesUsuario: (uid: string, produtos: string[] | null, pracas: string[] | null, motivo: string) =>
    postar<{ ok: true; semAlteracao?: boolean }>(ADMIN, { acao: 'alterarPermissoesUsuario', uid, produtos, pracas, motivo }, true),
  trocarEmail: (uid: string, email: string, motivo: string) =>
    postar<{ ok: true; semAlteracao?: boolean }>(ADMIN, { acao: 'trocarEmail', uid, email, motivo }, true),
  salvarEmpresa: (empresa: Partial<EmpresaFonte>) =>
    postar<{ empresa: EmpresaFonte; avisos?: string[] }>(ADMIN, { acao: 'salvarEmpresa', empresa }, true),
  alterarStatusEmpresa: (empresaId: string, status: StatusEmpresa, motivo: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'alterarStatusEmpresa', empresaId, status, motivo }, true),
  gerarConvite: (empresaId: string, email: string, nome: string, papel: PapelFonte) =>
    postar<{ conviteId: string; link: string }>(ADMIN, { acao: 'gerarConvite', empresaId, email, nome, papel }, true),
  cancelarConvite: (conviteId: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'cancelarConvite', conviteId }, true),
  revogarUsuario: (uid: string, motivo: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'revogarUsuario', uid, motivo }, true),
  suspenderUsuario: (uid: string, motivo: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'suspenderUsuario', uid, motivo }, true),
  reativarUsuario: (uid: string, motivo: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'reativarUsuario', uid, motivo }, true),
  alterarPapel: (uid: string, papel: PapelFonte, motivo: string) =>
    postar<{ ok: true; semAlteracao?: boolean }>(ADMIN, { acao: 'alterarPapel', uid, papel, motivo }, true),
  adicionarAuditor: (email: string) =>
    postar<{ ok: true; semAlteracao?: boolean }>(ADMIN, { acao: 'adicionarAuditor', email }, true),
  removerAuditor: (uid: string, motivo: string) =>
    postar<{ ok: true }>(ADMIN, { acao: 'removerAuditor', uid, motivo }, true),
};

// ---------- Auditor (só leitura) ----------

export const auditoriaFontes = {
  listar: () => postar<ListaAdminFontes>('/api/auditoria-fontes', { acao: 'listar' }, true),
  listarAuditoria: () => postar<AuditoriaFontes>('/api/auditoria-fontes', { acao: 'listarAuditoria' }, true),
};

// ---------- Catálogo de produtos e praças (admin, com auditoria) ----------

const CATALOGO = '/api/admin-catalogo';

export const adminCatalogo = {
  salvarProduto: (id: string | undefined, item: { nome: string; categoria: string; icone: string }) =>
    postar<{ ok: true; id: string }>(CATALOGO, { acao: 'salvarProduto', id, item }, true),
  excluirProduto: (id: string) =>
    postar<{ ok: true; empresasAfetadas: number }>(CATALOGO, { acao: 'excluirProduto', id }, true),
  salvarLocalizacao: (id: string | undefined, item: { pais: string; estado: string; local: string; tipoLocal: string }) =>
    postar<{ ok: true; id: string }>(CATALOGO, { acao: 'salvarLocalizacao', id, item }, true),
  excluirLocalizacao: (id: string) =>
    postar<{ ok: true; empresasAfetadas: number }>(CATALOGO, { acao: 'excluirLocalizacao', id }, true),
};

// ---------- Convite (sem login) ----------

export interface VerificacaoConvite {
  valido: boolean;
  motivo?: string;
  empresaNome: string;
  emailMascarado: string;
  nome: string;
  termoVersao: string;
  termoTexto: string;
  /** O e-mail do convite já tem conta: a pessoa entra com a senha dela em vez de criar outra. */
  contaExistente?: boolean;
}

const CONVITE = '/api/fonte-convite';

export const conviteFonte = {
  verificar: (token: string) => postar<VerificacaoConvite>(CONVITE, { acao: 'verificar', token }, false),
  /**
   * Ativa o convite. comLogin=true quando o e-mail já tinha conta: a
   * pessoa entrou antes e o servidor usa o ID token (a senha é ignorada).
   * Resposta 409 com precisaLogin=true vira ErroFontesApi (corpo.precisaLogin).
   */
  ativar: (token: string, senha: string, termoVersao: string, comLogin = false) =>
    postar<{ ok: true; email: string }>(CONVITE, { acao: 'ativar', token, senha, aceitoTermo: true, termoVersao }, comLogin),
};

// ---------- Cotações da fonte (com login) ----------

/** O que a fonte pode ver da própria empresa (sem dados privados). */
export interface MinhaEmpresaFonte {
  id: string;
  nomeFantasia: string;
  status: StatusEmpresa;
  produtosAutorizados: string[];
  pracasAutorizadas: string[];
}

/** Uma das três: {cotacao} | {precisaConfirmar:true, aviso} | {semAlteracao:true}. */
export interface RespostaGravarCotacao {
  cotacao?: CotacaoFonte;
  precisaConfirmar?: boolean;
  aviso?: string;
  semAlteracao?: boolean;
}

const COTACOES = '/api/fonte-cotacoes';

export const fonteCotacoes = {
  /** EXTRA pedido ao servidor: dados da empresa do usuário logado. */
  minhaEmpresa: () => postar<{ empresa: MinhaEmpresaFonte; usuario: UsuarioFonte }>(COTACOES, { acao: 'minhaEmpresa' }, true),
  criar: (dados: DadosCotacaoEntrada, confirmarAnomalia = false) =>
    postar<RespostaGravarCotacao>(COTACOES, { acao: 'criar', dados, confirmarAnomalia }, true),
  atualizar: (cotacaoId: string, dados: DadosCotacaoEntrada, motivo?: string, confirmarAnomalia = false) =>
    postar<RespostaGravarCotacao>(COTACOES, { acao: 'atualizar', cotacaoId, dados, motivo, confirmarAnomalia }, true),
  /** "Confirmar preço": mesmo preço, publicado por mais 7 dias. */
  republicar: (cotacaoId: string, motivo?: string) =>
    postar<{ ok: true }>(COTACOES, { acao: 'republicar', cotacaoId, motivo }, true),
  excluir: (cotacaoId: string, motivo: string) =>
    postar<{ ok: true }>(COTACOES, { acao: 'excluir', cotacaoId, motivo }, true),
  restaurar: (cotacaoId: string, motivo: string) =>
    postar<{ ok: true }>(COTACOES, { acao: 'restaurar', cotacaoId, motivo }, true),
  /** Registra LOGIN/LOGOUT de quem é fonte ativa (o servidor ignora os demais). */
  sessao: (evento: 'LOGIN' | 'LOGOUT') =>
    postar<{ ok: true; registrado: boolean }>(COTACOES, { acao: 'sessao', evento }, true),
};

// ---------- Equipe (gerente da empresa-fonte) ----------

export interface MembroEquipe { uid: string; nome: string; email: string; papel: PapelFonte; ativo: boolean; suspensoEm?: string; revogadoEm?: string }
export interface ConviteEquipe { id: string; nome: string; email: string; papel: PapelFonte; status: string; expiraEm: string; criadoEm: string }

const EQUIPE = '/api/fonte-equipe';

export const fonteEquipe = {
  listar: () => postar<{ usuarios: MembroEquipe[]; convites: ConviteEquipe[] }>(EQUIPE, { acao: 'listar' }, true),
  convidar: (email: string, nome: string) => postar<{ conviteId: string; link: string; expiraEm: string }>(EQUIPE, { acao: 'convidar', email, nome }, true),
  cancelarConvite: (conviteId: string) => postar<{ ok: true }>(EQUIPE, { acao: 'cancelarConvite', conviteId }, true),
  suspender: (uid: string, motivo: string) => postar<{ ok: true }>(EQUIPE, { acao: 'suspender', uid, motivo }, true),
  reativar: (uid: string, motivo: string) => postar<{ ok: true }>(EQUIPE, { acao: 'reativar', uid, motivo }, true),
  revogar: (uid: string, motivo: string) => postar<{ ok: true }>(EQUIPE, { acao: 'revogar', uid, motivo }, true),
};

// ---------- Histórico público (só versão, data e preços) ----------
export const historicoPublico = (cotacaoId: string) =>
  postar<{ versoes: VersaoPublica[] }>('/api/historico-cotacao', { cotacaoId }, true);
