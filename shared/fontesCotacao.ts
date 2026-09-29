// Contrato ÚNICO do módulo "Fontes Verificadas de Cotação" — usado pelo
// app (src/) e pelo servidor (functions/api/). Tudo o que decide permissão
// e validação mora aqui, em funções puras testáveis; o servidor é quem
// aplica (o app só mostra).
//
// Coleções no Firestore (TODAS gravadas só pelo servidor; ver firestore.rules):
//   fontesCotacao/{empresaId}            dados completos da empresa (só admin lê)
//   fontesCotacaoPublico/{empresaId}     o que o público vê da empresa (logados leem)
//   usuariosFonte/{uid}                  vínculo usuário→empresa (o próprio e o admin leem)
//   convitesFonte/{conviteId}            convites (só admin lê; token guardado só como hash)
//   cotacoesFonte/{cotacaoId}            cotação atual (logados leem)
//   cotacoesFonte/{cotacaoId}/versoes/{n} cada versão (logados leem)
//   auditoriaFonte/{eventoId}            trilha de auditoria (só admin lê)
//   auditoriaFonteNegados/{id}           só ACCESS_DENIED, separado para não
//                                        empurrar os eventos reais (só admin lê;
//                                        no máximo 1 por usuário por minuto)
//
// Catálogos reaproveitados (já existem, mantidos pelo admin):
//   cotacoesManuais_produtos/{id}        { nome, categoria, icone }
//   cotacoesManuais_localizacoes/{id}    { pais, estado, local, tipoLocal }

export type StatusEmpresa = 'PENDING' | 'VERIFIED' | 'SUSPENDED' | 'INACTIVE';
export type PapelFonte = 'SOURCE_MANAGER' | 'SOURCE_USER';
export type StatusConvite = 'PENDENTE' | 'ENVIADO' | 'UTILIZADO' | 'EXPIRADO' | 'CANCELADO';
export type FobCif = 'FOB' | 'CIF' | 'NAO_INFORMADO';
export type RegimeInspecao = 'SIF' | 'SIE' | 'SIM' | 'SISBI' | 'NAO_SE_APLICA' | 'NAO_INFORMADO';
export type TipoEmpresa = 'FRIGORIFICO' | 'COOPERATIVA' | 'EMPRESA_COMPRADORA' | 'COMPRADOR_AUTORIZADO' | 'ASSOCIACAO' | 'OUTRA';

export const TIPOS_EMPRESA: Record<TipoEmpresa, string> = {
  FRIGORIFICO: 'Frigorífico', COOPERATIVA: 'Cooperativa', EMPRESA_COMPRADORA: 'Empresa compradora',
  COMPRADOR_AUTORIZADO: 'Comprador autorizado', ASSOCIACAO: 'Associação', OUTRA: 'Outra instituição',
};
export const ROTULO_FOB_CIF: Record<FobCif, string> = { FOB: 'FOB', CIF: 'CIF', NAO_INFORMADO: 'Não informado' };
export const ROTULO_INSPECAO: Record<RegimeInspecao, string> = {
  SIF: 'SIF', SIE: 'SIE', SIM: 'SIM', SISBI: 'SISBI', NAO_SE_APLICA: 'Não se aplica', NAO_INFORMADO: 'Não informado',
};

export interface EmpresaFonte {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;               // só dígitos
  cnpjValido: boolean;        // dígitos verificadores conferem (validarCnpj)
  inscricaoEstadual?: string;
  estado: string;             // UF
  cidade: string;
  endereco?: string;
  telefone?: string;
  site?: string;
  tipo: TipoEmpresa;
  produtosAutorizados: string[];  // ids de cotacoesManuais_produtos
  pracasAutorizadas: string[];    // ids de cotacoesManuais_localizacoes
  status: StatusEmpresa;
  responsavel: { nome: string; cargo?: string; email: string; telefone?: string };
  criadoPorUid: string; criadoEm: string;
  atualizadoPorUid?: string; atualizadoEm?: string;
  // Muda a cada gravação da projeção pública (serializa quem calcula o selo).
  projecaoRequestId?: string;
}

// Projeção pública (LGPD: só o necessário para identificar a fonte).
export interface EmpresaFontePublica {
  id: string; nomeFantasia: string; tipo: TipoEmpresa; estado: string; cidade: string;
  verificada: boolean;        // ver fonteVerificada()
  status: StatusEmpresa;
}

export interface UsuarioFonte {
  uid: string;
  empresaId: string;
  papel: PapelFonte;
  ativo: boolean;
  email: string;
  nome: string;
  termoVersao?: string;
  termoHash?: string;
  termoAceitoEm?: string;
  criadoEm: string;
  revogadoEm?: string; revogadoPorUid?: string;
  /** Suspensão (reversível) pelo admin: ativo=false enquanto durar. Revogação é definitiva. */
  suspensoEm?: string; suspensoPorUid?: string;
  /**
   * Restrição POR PESSOA, definida pelo admin: subconjunto dos produtos/praças
   * autorizados da empresa. Ausente = pode tudo o que a empresa pode.
   */
  produtosPermitidos?: string[];
  pracasPermitidas?: string[];
}

export interface ConviteFonte {
  id: string;
  empresaId: string;
  email: string;
  nome: string;
  papel: PapelFonte;
  tokenHash: string;          // SHA-256 hex do token; o token em si nunca é gravado
  status: StatusConvite;
  expiraEm: string;           // ISO
  criadoPorUid: string; criadoEm: string;
  usadoEm?: string; usadoPorUid?: string;
  canceladoEm?: string; canceladoPorUid?: string;
}

export interface CotacaoFonte {
  id: string;
  empresaId: string;
  empresaNome: string;        // nome fantasia (público)
  produtoId: string;
  produtoNome: string;
  unidade: string;            // ex.: "R$/@"
  localizacaoId: string;
  estado: string;
  praca: string;              // "local" da localização
  precoVista: number | null;  // prazo à vista = 0 dias (implícito)
  precoPrazo: number | null;
  prazoDias: number | null;   // dias do preço a prazo (obrigatório se precoPrazo)
  fobCif: FobCif;
  inspecao: RegimeInspecao;
  observacao?: string;
  versao: number;             // 1, 2, 3...
  alertaAnomalia?: string;    // texto do aviso mostrado ao publicar, se houve
  criadoPorUid: string; criadoEm: string;
  atualizadoPorUid: string; atualizadoEm: string;
  /** Mantido pelo servidor: true = não excluída. A leitura pública só vê as ativas (regras). */
  ativa?: boolean;
  /** Quando o preço foi publicado (criação, alteração ou "confirmar preço").
   *  O público só vê a cotação por 7 dias a partir daqui — regra em
   *  shared/validadePublicacao.ts. Excluir/restaurar não mexe neste campo. */
  publicadoEm?: string;
  /** Quem publicou por último (recebe o aviso do último dia útil). Correção
   *  do admin não troca: o aviso continua indo para a empresa. */
  publicadoPorUid?: string;
  excluidoEm?: string; excluidoPorUid?: string; motivoExclusao?: string;
}

// Campos que o usuário pode mandar (todo o resto o servidor define).
export interface DadosCotacaoEntrada {
  produtoId: string;
  localizacaoId: string;
  unidade: string;
  precoVista: number | null;
  precoPrazo: number | null;
  prazoDias: number | null;
  fobCif: FobCif;
  inspecao: RegimeInspecao;
  observacao?: string;
}

export const CAMPOS_EDITAVEIS: (keyof DadosCotacaoEntrada)[] =
  ['unidade', 'precoVista', 'precoPrazo', 'prazoDias', 'fobCif', 'inspecao', 'observacao'];

export interface AlteracaoCampo { campo: string; antes: unknown; depois: unknown }

export interface VersaoCotacao {
  versao: number;
  precoVista: number | null;
  precoPrazo: number | null;
  prazoDias: number | null;
  fobCif: FobCif;
  inspecao: RegimeInspecao;
  unidade: string;
  observacao?: string;
  alteracoes: AlteracaoCampo[];     // vazio na versão 1
  operacao: 'CRIACAO' | 'ALTERACAO' | 'EXCLUSAO' | 'RESTAURACAO' | 'REPUBLICACAO';
  porUid: string; empresaId: string; em: string; motivo?: string;
  alertaAnomalia?: string;
  adminOverride?: boolean;
}

export type EventoAuditoria =
  | 'COMPANY_CREATED' | 'COMPANY_UPDATED' | 'COMPANY_SUSPENDED' | 'COMPANY_REACTIVATED'
  | 'PERMISSION_CHANGED' | 'INVITE_CREATED' | 'INVITE_CANCELLED' | 'INVITE_ACCEPTED'
  | 'PASSWORD_CREATED' | 'TERM_ACCEPTED' | 'USER_CREATED' | 'USER_DISABLED'
  | 'PRICE_CREATED' | 'PRICE_UPDATED' | 'PRICE_DELETED' | 'PRICE_RESTORED' | 'ADMIN_OVERRIDE'
  // Mesmo preço confirmado de novo: publica por mais 7 dias.
  | 'PRICE_REPUBLISHED'
  | 'ACCESS_DENIED'
  // Primeira verificação (vinda de "pendente") e inativação têm nome próprio;
  // COMPANY_REACTIVATED é só a volta de suspensa/inativa.
  | 'COMPANY_VERIFIED' | 'COMPANY_INACTIVATED'
  // Produto/praça do catálogo criado, alterado ou apagado (muda o que as
  // empresas podem publicar); auditores habilitados/revogados.
  | 'CATALOG_CHANGED' | 'AUDITOR_ADDED' | 'AUDITOR_REMOVED'
  // Acesso de um usuário de fonte suspenso (reversível) e reativado.
  | 'USER_SUSPENDED' | 'USER_REACTIVATED'
  // Entrada/saída no app de quem é fonte ativa; troca de e-mail pelo admin.
  | 'LOGIN' | 'LOGOUT' | 'EMAIL_CHANGED';

/** Perfil AUDITOR: só lê (empresas, convites, usuários, cotações, histórico e auditoria). */
export interface AuditorFonte {
  uid: string;
  email: string;
  ativo: boolean;
  criadoEm: string;
  criadoPorUid: string;
  revogadoEm?: string;
  revogadoPorUid?: string;
}

export interface RegistroAuditoria {
  id: string;
  evento: EventoAuditoria;
  porUid: string | null;
  empresaId?: string;
  alvo?: string;              // ex.: "cotacoesFonte/abc"
  cotacaoId?: string;
  antes?: unknown; depois?: unknown;
  motivo?: string;
  ip?: string; userAgent?: string; requestId: string;
  em: string;
}

export const VALIDADE_CONVITE_DIAS = 7;
export const PRAZO_MAXIMO_DIAS = 365;
export const PRECO_MAXIMO = 1_000_000;

// ---------- Termo de Responsabilidade ----------
export const TERMO_FONTE_VERSAO = '2026-09-24';
export const TERMO_FONTE_TEXTO = [
  'TERMO DE RESPONSABILIDADE — FONTE DE COTAÇÃO DO AGRO GESTÃO',
  '1. As informações que eu inserir são de minha responsabilidade e da empresa que represento.',
  '2. Os preços informados correspondem às condições comerciais efetivamente praticadas ou informadas pela empresa, na data indicada.',
  '3. Não inserirei informações deliberadamente falsas ou enganosas.',
  '4. Toda criação, alteração e exclusão de cotação fica registrada, com autoria, data e hora, e o histórico é mantido.',
  '5. A empresa que represento poderá ser identificada publicamente como fonte da informação, pelo nome fantasia, tipo, cidade e estado. Meus dados pessoais (e-mail, telefone, CPF) não são exibidos.',
  '6. Meu acesso é pessoal e intransferível; não compartilharei login e senha.',
].join('\n');

// ---------- Validações puras ----------
export function soDigitos(v: string): string { return String(v ?? '').replace(/\D/g, ''); }

/** Dígitos verificadores do CNPJ (Receita Federal). Não consulta a Receita. */
export function validarCnpj(entrada: string): boolean {
  const c = soDigitos(entrada);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (base: string, pesos: number[]) => {
    const s = base.split('').reduce((acc, d, i) => acc + Number(d) * pesos[i], 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const d1 = calc(c.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = calc(c.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return d1 === Number(c[12]) && d2 === Number(c[13]);
}

/** Selo "Fonte verificada": só critérios objetivos. */
export function fonteVerificada(e: Pick<EmpresaFonte, 'status' | 'cnpjValido' | 'responsavel'>, algumUsuarioComTermo: boolean): boolean {
  return e.status === 'VERIFIED' && e.cnpjValido === true && !!e.responsavel?.nome && !!e.responsavel?.email && algumUsuarioComTermo;
}

const precoOk = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= PRECO_MAXIMO);

/** Valida os dados de uma cotação. Devolve a lista de erros (vazia = ok). */
export function validarDadosCotacao(d: Partial<DadosCotacaoEntrada>): string[] {
  const erros: string[] = [];
  if (!d.produtoId || typeof d.produtoId !== 'string') erros.push('Escolha o produto.');
  if (!d.localizacaoId || typeof d.localizacaoId !== 'string') erros.push('Escolha a praça.');
  if (!d.unidade || typeof d.unidade !== 'string' || d.unidade.length > 30) erros.push('Informe a unidade (ex.: R$/@).');
  const vista = d.precoVista ?? null, prazo = d.precoPrazo ?? null, dias = d.prazoDias ?? null;
  if (!precoOk(vista)) erros.push('Preço à vista inválido.');
  if (!precoOk(prazo)) erros.push('Preço a prazo inválido.');
  if (vista === null && prazo === null) erros.push('Informe o preço à vista, o preço a prazo ou os dois.');
  if (prazo !== null) {
    if (!(typeof dias === 'number' && Number.isInteger(dias) && dias >= 1 && dias <= PRAZO_MAXIMO_DIAS)) {
      erros.push(`Informe o prazo do preço a prazo em dias (1 a ${PRAZO_MAXIMO_DIAS}).`);
    }
  } else if (dias !== null) {
    erros.push('Prazo em dias só vale junto com o preço a prazo.');
  }
  if (!d.fobCif || !Object.prototype.hasOwnProperty.call(ROTULO_FOB_CIF, d.fobCif)) erros.push('Informe FOB, CIF ou "não informado".');
  if (!d.inspecao || !Object.prototype.hasOwnProperty.call(ROTULO_INSPECAO, d.inspecao)) erros.push('Informe o regime de inspeção.');
  if (d.observacao !== undefined && (typeof d.observacao !== 'string' || d.observacao.length > 500)) erros.push('Observação com até 500 caracteres.');
  return erros;
}

/** O que mudou entre a cotação atual e os novos dados (só campos editáveis). */
export function diferencas(atual: Partial<DadosCotacaoEntrada>, novo: Partial<DadosCotacaoEntrada>): AlteracaoCampo[] {
  const saida: AlteracaoCampo[] = [];
  for (const campo of CAMPOS_EDITAVEIS) {
    // Texto vazio = sem valor (limpar a observação não é "mudar de nada para nada").
    const norm = (v: unknown) => (v === '' || v === undefined ? null : v);
    const a = norm(atual[campo]), b = norm(novo[campo]);
    if (a !== b) saida.push({ campo, antes: a, depois: b });
  }
  return saida;
}

export interface ContextoPermissao {
  uid: string;
  ehAdmin: boolean;
  usuario: UsuarioFonte | null;
  empresa: EmpresaFonte | null;
}

/** Pode PUBLICAR (criar) nesta empresa/produto/praça? null = sim; texto = motivo da recusa. */
export function motivoParaNaoPublicar(ctx: ContextoPermissao, produtoId: string, localizacaoId: string): string | null {
  const { usuario, empresa } = ctx;
  if (!usuario || !usuario.ativo) return 'Seu acesso de fonte de cotação não está ativo.';
  if (!empresa || empresa.id !== usuario.empresaId) return 'Empresa não encontrada.';
  if (empresa.status !== 'VERIFIED') return 'A empresa não está autorizada a publicar cotações agora.';
  if (usuario.termoVersao !== TERMO_FONTE_VERSAO) return 'Aceite o Termo de Responsabilidade antes de publicar.';
  if (!empresa.produtosAutorizados.includes(produtoId)) return 'Produto não autorizado para sua empresa.';
  if (!empresa.pracasAutorizadas.includes(localizacaoId)) return 'Praça não autorizada para sua empresa.';
  if (Array.isArray(usuario.produtosPermitidos) && !usuario.produtosPermitidos.includes(produtoId)) return 'Produto não liberado para você (restrição definida pelo administrador).';
  if (Array.isArray(usuario.pracasPermitidas) && !usuario.pracasPermitidas.includes(localizacaoId)) return 'Praça não liberada para você (restrição definida pelo administrador).';
  return null;
}

/**
 * Pode ALTERAR/EXCLUIR esta cotação? Regra: o autor; o gerente da MESMA
 * empresa; ou o admin (override, sempre auditado). Nunca outra empresa.
 */
export function motivoParaNaoAlterar(ctx: ContextoPermissao, cot: Pick<CotacaoFonte, 'criadoPorUid' | 'empresaId' | 'produtoId' | 'localizacaoId' | 'excluidoEm'>): string | null {
  if (ctx.ehAdmin) return null;
  const { usuario } = ctx;
  if (!usuario || !usuario.ativo) return 'Seu acesso de fonte de cotação não está ativo.';
  if (cot.empresaId !== usuario.empresaId) return 'Esta cotação é de outra empresa.';
  const ehAutor = cot.criadoPorUid === ctx.uid;
  const ehGerente = usuario.papel === 'SOURCE_MANAGER';
  if (!ehAutor && !ehGerente) return 'Você só pode alterar as cotações que você criou.';
  return motivoParaNaoPublicar(ctx, cot.produtoId, cot.localizacaoId);
}

/**
 * Pode EXCLUIR esta cotação? Mais brando que alterar: o autor (ou o gerente
 * da mesma empresa) retira a cotação mesmo com a empresa suspensa, o
 * produto/praça desautorizado ou o termo desatualizado — tirar do ar um
 * preço nunca deve ficar bloqueado. Ainda exige vínculo ATIVO e mesma empresa.
 */
export function motivoParaNaoExcluir(ctx: ContextoPermissao, cot: Pick<CotacaoFonte, 'criadoPorUid' | 'empresaId'>): string | null {
  if (ctx.ehAdmin) return null;
  const { usuario } = ctx;
  if (!usuario || !usuario.ativo) return 'Seu acesso de fonte de cotação não está ativo.';
  if (cot.empresaId !== usuario.empresaId) return 'Esta cotação é de outra empresa.';
  if (cot.criadoPorUid !== ctx.uid && usuario.papel !== 'SOURCE_MANAGER') return 'Você só pode excluir as cotações que você criou.';
  return null;
}

/**
 * Aviso de possível erro de digitação: compara com a mediana das cotações
 * recentes do mesmo produto+praça, SEPARANDO à vista e a prazo. Não bloqueia.
 */
/**
 * Compara o preço novo com a mediana das cotações recentes da mesma praça.
 * Só entra na comparação o que é comparável: mesma unidade (R$/@ não se
 * compara com R$/kg) e, para o preço a prazo, o mesmo prazo em dias.
 * Sem unidade/prazo informados (chamadas antigas), não filtra.
 */
type PrecoComparavel = { precoVista: number | null; precoPrazo: number | null; unidade?: string; prazoDias?: number | null };
export function avisoAnomalia(novo: PrecoComparavel, recentes: PrecoComparavel[], limite = 0.25): string | null {
  const mesmaUnidade = (r: PrecoComparavel) => novo.unidade === undefined || r.unidade === novo.unidade;
  const mesmoPrazo = (r: PrecoComparavel) => novo.prazoDias === undefined || (r.prazoDias ?? null) === (novo.prazoDias ?? null);
  const mediana = (l: number[]) => { const s = [...l].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const partes: string[] = [];
  const checar = (nome: string, valor: number | null, lista: (number | null)[]) => {
    const vals = lista.filter((v): v is number => typeof v === 'number' && v > 0);
    if (valor === null || vals.length < 3) return;
    const med = mediana(vals);
    const dif = (valor - med) / med;
    if (Math.abs(dif) > limite) partes.push(`o ${nome} está significativamente ${dif > 0 ? 'acima' : 'abaixo'} dos valores recentes desta praça (mediana ${med.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })})`);
  };
  checar('preço à vista', novo.precoVista, recentes.filter(mesmaUnidade).map(r => r.precoVista));
  checar('preço a prazo', novo.precoPrazo, recentes.filter(r => mesmaUnidade(r) && mesmoPrazo(r)).map(r => r.precoPrazo));
  return partes.length ? `Atenção: ${partes.join('; ')}. Confirme se o preço está correto.` : null;
}
