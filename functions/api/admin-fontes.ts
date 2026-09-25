// Painel Admin — Fontes Verificadas de Cotação.
// POST { acao, ... } — só administradores (requireAdmin).
// Ações: salvarEmpresa, alterarStatusEmpresa, gerarConvite, cancelarConvite,
// revogarUsuario, listar. Tudo validado aqui; autoria e datas são do servidor.
// Nada é apagado: status muda e a auditoria guarda o antes/depois.

import { requireAdmin, GoogleServiceAccountEnv } from './_googleAuth';
import {
  json, ErroHttp, credenciaisOk, abrirFirestore, Fs, nomeDoc, idValido, lerDocs, consultar, gravar, filtroIgual, filtroE,
  wSet, wMerge, wAuditoria, idAleatorio, base64Url, sha256Hex, lerCorpo, respostaDeErro, empresaDeDoc, usuarioDeDoc,
  usuariosDaEmpresa, temUsuarioComTermo, projecaoPublica, wPublico, emailValido, Doc, wTocarEmpresa, wApagar, ConflitoFirestore,
  contaPorEmail, ESCOPO_FIRESTORE, ESCOPO_AUTH,
} from './_fontesFirestore';
import {
  EmpresaFonte, StatusEmpresa, PapelFonte, ConviteFonte, TIPOS_EMPRESA, VALIDADE_CONVITE_DIAS, soDigitos, validarCnpj, AuditorFonte, UsuarioFonte,
} from '../../shared/fontesCotacao';

type Env = GoogleServiceAccountEnv;

export const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const STATUS: StatusEmpresa[] = ['PENDING', 'VERIFIED', 'SUSPENDED', 'INACTIVE'];
const PAPEIS: PapelFonte[] = ['SOURCE_MANAGER', 'SOURCE_USER'];
const MAX_IDS_AUTORIZADOS = 100;
const own = (o: object, k: unknown) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

// ---------- Validação de texto ----------
function campo(v: unknown, rotulo: string, min: number, max: number, erros: string[]): string | undefined {
  if (v === undefined || v === null || v === '') { if (min > 0) erros.push(`Informe ${rotulo}.`); return undefined; }
  if (typeof v !== 'string') { erros.push(`${rotulo} inválido.`); return undefined; }
  const t = v.trim().replace(/\s+/g, ' ');
  if (!t) { if (min > 0) erros.push(`Informe ${rotulo}.`); return undefined; }
  if (t.length < min || t.length > max) { erros.push(`${rotulo}: de ${min} a ${max} caracteres.`); return undefined; }
  return t;
}
function listaIds(v: unknown, colecao: string, rotulo: string, erros: string[]): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_IDS_AUTORIZADOS || !v.every(x => idValido(colecao, x))) {
    erros.push(`Lista de ${rotulo} inválida.`);
    return [];
  }
  return [...new Set(v as string[])];
}
const motivoObrigatorio = (m: unknown): string => {
  const t = typeof m === 'string' ? m.trim() : '';
  if (t.length < 3 || t.length > 500) throw new ErroHttp(400, 'Informe o motivo (3 a 500 caracteres).');
  return t;
};

type EntradaEmpresa = Omit<EmpresaFonte, 'id' | 'status' | 'criadoPorUid' | 'criadoEm' | 'atualizadoPorUid' | 'atualizadoEm'>;

/** Valida e normaliza os dados da empresa vindos do Painel. */
export function lerEmpresaEntrada(b: any): { dados: EntradaEmpresa; erros: string[] } {
  const erros: string[] = [];
  const e = b && typeof b === 'object' ? b : {};
  const r = e.responsavel && typeof e.responsavel === 'object' ? e.responsavel : {};
  const cnpj = soDigitos(typeof e.cnpj === 'string' ? e.cnpj : '');
  if (cnpj.length !== 14) erros.push('CNPJ deve ter 14 dígitos.');
  const estado = typeof e.estado === 'string' ? e.estado.trim().toUpperCase() : '';
  if (!UFS.includes(estado)) erros.push('Estado (UF) inválido.');
  if (!own(TIPOS_EMPRESA, e.tipo)) erros.push('Tipo de empresa inválido.');
  const site = campo(e.site, 'o site', 0, 200, erros);
  if (site && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(site)) erros.push('Site deve começar com http:// ou https://.');
  const emailResp = (campo(r.email, 'o e-mail do responsável', 3, 200, erros) || '').toLowerCase();
  if (emailResp && !emailValido(emailResp)) erros.push('E-mail do responsável inválido.');
  const telefone = campo(e.telefone, 'o telefone', 0, 30, erros);
  const telResp = campo(r.telefone, 'o telefone do responsável', 0, 30, erros);
  const dados: EntradaEmpresa = {
    razaoSocial: campo(e.razaoSocial, 'a razão social', 2, 150, erros) || '',
    nomeFantasia: campo(e.nomeFantasia, 'o nome fantasia', 2, 100, erros) || '',
    cnpj,
    cnpjValido: validarCnpj(cnpj),
    inscricaoEstadual: campo(e.inscricaoEstadual, 'a inscrição estadual', 0, 30, erros),
    estado,
    cidade: campo(e.cidade, 'a cidade', 2, 100, erros) || '',
    endereco: campo(e.endereco, 'o endereço', 0, 200, erros),
    telefone,
    site,
    tipo: e.tipo,
    produtosAutorizados: listaIds(e.produtosAutorizados, 'cotacoesManuais_produtos', 'produtos', erros),
    pracasAutorizadas: listaIds(e.pracasAutorizadas, 'cotacoesManuais_localizacoes', 'praças', erros),
    responsavel: {
      nome: campo(r.nome, 'o nome do responsável', 2, 100, erros) || '',
      cargo: campo(r.cargo, 'o cargo do responsável', 0, 100, erros),
      email: emailResp,
      telefone: telResp,
    },
  };
  // Remove chaves opcionais vazias (não gravar "undefined").
  for (const k of Object.keys(dados.responsavel)) if ((dados.responsavel as any)[k] === undefined) delete (dados.responsavel as any)[k];
  return { dados, erros };
}

const CAMPOS_EMPRESA: (keyof EntradaEmpresa)[] = ['razaoSocial', 'nomeFantasia', 'cnpj', 'cnpjValido', 'inscricaoEstadual', 'estado',
  'cidade', 'endereco', 'telefone', 'site', 'tipo', 'responsavel'];
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const nomeGuardaCnpj = (fs: Fs, cnpj: string) => nomeDoc(fs, 'fontesCnpj', cnpj);

// ---------- Ações ----------
async function salvarEmpresa(fs: Fs, adminUid: string, corpo: any) {
  const entrada = corpo.empresa;
  const { dados, erros } = lerEmpresaEntrada(entrada);
  if (erros.length) throw new ErroHttp(400, erros.join(' '), { erros });
  const idInformado = entrada?.id;
  if (idInformado !== undefined && idInformado !== null && idInformado !== '' && !idValido('fontesCotacao', idInformado)) {
    throw new ErroHttp(400, 'Id da empresa inválido.');
  }
  const novo = !idInformado;
  const id = novo ? idAleatorio() : String(idInformado);
  const nomeEmp = nomeDoc(fs, 'fontesCotacao', id);

  // Uma leitura em lote: catálogo autorizado + empresa atual.
  const nomesProd = dados.produtosAutorizados.map(p => nomeDoc(fs, 'cotacoesManuais_produtos', p));
  const nomesLoc = dados.pracasAutorizadas.map(p => nomeDoc(fs, 'cotacoesManuais_localizacoes', p));
  // CNPJ único de verdade: o documento-guarda fontesCnpj/{cnpj} é criado com
  // exists:false no MESMO commit da empresa (a consulta sozinha não impede
  // dois cadastros simultâneos). A consulta continua para empresas antigas.
  const nomeGuarda = nomeGuardaCnpj(fs, dados.cnpj);
  const [lidos, mesmoCnpj, usuarios] = await Promise.all([
    lerDocs(fs, [...nomesProd, ...nomesLoc, nomeGuarda, ...(novo ? [] : [nomeEmp])]),
    consultar(fs, { from: [{ collectionId: 'fontesCotacao' }], where: filtroIgual('cnpj', dados.cnpj), limit: 5 }),
    novo ? Promise.resolve([]) : usuariosDaEmpresa(fs, id),
  ]);
  const atualDoc = novo ? null : lidos.get(nomeEmp);
  if (!novo && !atualDoc) throw new ErroHttp(404, 'Empresa não encontrada.');
  const atual = atualDoc ? empresaDeDoc(atualDoc) : null;

  // Item apagado do catálogo que JÁ estava autorizado sai da lista (com
  // aviso) em vez de travar o cadastro; item novo inexistente é erro.
  const faltaProd = dados.produtosAutorizados.filter((_, i) => !lidos.get(nomesProd[i]));
  const faltaLoc = dados.pracasAutorizadas.filter((_, i) => !lidos.get(nomesLoc[i]));
  const eraDaEmpresa = (lista: string[] | undefined) => (x: string) => (lista || []).includes(x);
  const novoProdFalta = faltaProd.filter(x => !eraDaEmpresa(atual?.produtosAutorizados)(x));
  const novoLocFalta = faltaLoc.filter(x => !eraDaEmpresa(atual?.pracasAutorizadas)(x));
  if (novoProdFalta.length) throw new ErroHttp(400, `Produto(s) não encontrado(s) no catálogo: ${novoProdFalta.join(', ')}.`);
  if (novoLocFalta.length) throw new ErroHttp(400, `Praça(s) não encontrada(s) no catálogo: ${novoLocFalta.join(', ')}.`);
  const guarda = lidos.get(nomeGuarda);
  if (mesmoCnpj.some(d => d.id !== id) || (guarda && guarda.dados.empresaId !== id)) throw new ErroHttp(409, 'Já existe uma empresa cadastrada com este CNPJ.');
  const avisos: string[] = [];
  if (faltaProd.length) {
    dados.produtosAutorizados = dados.produtosAutorizados.filter(x => !faltaProd.includes(x));
    avisos.push(`${faltaProd.length} produto(s) que não existem mais no catálogo saíram da lista autorizada.`);
  }
  if (faltaLoc.length) {
    dados.pracasAutorizadas = dados.pracasAutorizadas.filter(x => !faltaLoc.includes(x));
    avisos.push(`${faltaLoc.length} praça(s) que não existem mais no catálogo saíram da lista autorizada.`);
  }

  const empresa: EmpresaFonte = {
    ...dados,
    id,
    status: atual?.status ?? 'PENDING',
    criadoPorUid: atual?.criadoPorUid ?? adminUid,
    criadoEm: atual?.criadoEm ?? fs.agora,
    atualizadoPorUid: adminUid,
    atualizadoEm: fs.agora,
    projecaoRequestId: fs.requestId,
  };

  const writes: any[] = [];
  const alvo = `fontesCotacao/${id}`;
  const permAntes = { produtosAutorizados: atual?.produtosAutorizados ?? [], pracasAutorizadas: atual?.pracasAutorizadas ?? [] };
  const permDepois = { produtosAutorizados: empresa.produtosAutorizados, pracasAutorizadas: empresa.pracasAutorizadas };
  const mudouPerm = !igual(permAntes, permDepois);

  if (novo) {
    const { id: _i, ...semId } = empresa;
    writes.push(wAuditoria(fs, 'COMPANY_CREATED', adminUid, { empresaId: id, alvo, depois: semId }));
  } else {
    const antes: Record<string, unknown> = {}, depois: Record<string, unknown> = {};
    for (const c of CAMPOS_EMPRESA) {
      if (!igual((atual as any)[c], (empresa as any)[c])) { antes[c] = (atual as any)[c] ?? null; depois[c] = (empresa as any)[c] ?? null; }
    }
    if (!Object.keys(depois).length && !mudouPerm) return json(200, { ok: true, semAlteracao: true, empresa: atual });
    if (Object.keys(depois).length) writes.push(wAuditoria(fs, 'COMPANY_UPDATED', adminUid, { empresaId: id, alvo, antes, depois }));
  }
  if (mudouPerm) writes.push(wAuditoria(fs, 'PERMISSION_CHANGED', adminUid, { empresaId: id, alvo, antes: permAntes, depois: permDepois }));

  const { id: _id, ...gravavel } = empresa;
  writes.unshift(
    wSet(nomeEmp, gravavel, novo ? { exists: false } : { updateTime: atualDoc!.updateTime }),
    wPublico(fs, empresa, temUsuarioComTermo(usuarios)),
  );
  // Guarda do CNPJ: cria se não existe (inclusive para empresa antiga) e,
  // se o CNPJ mudou, apaga a guarda do CNPJ anterior desta empresa.
  if (!guarda) writes.push(wSet(nomeGuarda, { empresaId: id }, { exists: false }));
  if (atual && atual.cnpj !== dados.cnpj && /^\d{14}$/.test(String(atual.cnpj))) {
    const nomeVelha = nomeGuardaCnpj(fs, atual.cnpj);
    const velha = (await lerDocs(fs, [nomeVelha])).get(nomeVelha);
    if (velha && velha.dados.empresaId === id) writes.push(wApagar(nomeVelha, { updateTime: velha.updateTime }));
  }
  try {
    await gravar(fs, writes);
  } catch (e) {
    if (e instanceof ConflitoFirestore) throw new ErroHttp(409, 'Outra gravação aconteceu ao mesmo tempo, ou este CNPJ acabou de ser cadastrado em outra empresa. Recarregue e confira.');
    throw e;
  }
  return json(200, { ok: true, empresa, publico: projecaoPublica(empresa, temUsuarioComTermo(usuarios)), ...(avisos.length ? { avisos } : {}) });
}

async function alterarStatusEmpresa(fs: Fs, adminUid: string, corpo: any) {
  const { empresaId, status } = corpo;
  if (!idValido('fontesCotacao', empresaId)) throw new ErroHttp(400, 'Empresa inválida.');
  if (!STATUS.includes(status)) throw new ErroHttp(400, 'Status inválido.');
  const motivo = motivoObrigatorio(corpo.motivo);
  const nome = nomeDoc(fs, 'fontesCotacao', empresaId);
  const [lidos, usuarios] = await Promise.all([lerDocs(fs, [nome]), usuariosDaEmpresa(fs, empresaId)]);
  const doc = lidos.get(nome);
  if (!doc) throw new ErroHttp(404, 'Empresa não encontrada.');
  const atual = empresaDeDoc(doc);
  if (atual.status === status) return json(200, { ok: true, semAlteracao: true, empresa: atual });
  if (status === 'VERIFIED' && !atual.cnpjValido) throw new ErroHttp(400, 'O CNPJ não confere (dígitos verificadores). Corrija antes de verificar a empresa.');

  const empresa: EmpresaFonte = { ...atual, status, atualizadoPorUid: adminUid, atualizadoEm: fs.agora, projecaoRequestId: fs.requestId };
  const evento = status === 'VERIFIED' ? (atual.status === 'PENDING' ? 'COMPANY_VERIFIED' : 'COMPANY_REACTIVATED')
    : status === 'PENDING' ? 'COMPANY_UPDATED' : status === 'INACTIVE' ? 'COMPANY_INACTIVATED' : 'COMPANY_SUSPENDED';
  const comTermo = temUsuarioComTermo(usuarios);
  await gravar(fs, [
    // Pré-condição na empresa: ativação/revogação em paralelo → 409, não selo velho.
    wMerge(nome, empresa, ['status', 'atualizadoPorUid', 'atualizadoEm', 'projecaoRequestId'], { updateTime: doc.updateTime }),
    wPublico(fs, empresa, comTermo),
    wAuditoria(fs, evento, adminUid, { empresaId, alvo: `fontesCotacao/${empresaId}`, antes: { status: atual.status }, depois: { status }, motivo }),
  ]);
  return json(200, { ok: true, empresa, publico: projecaoPublica(empresa, comTermo) });
}

async function gerarConvite(fs: Fs, adminUid: string, corpo: any, origem: string) {
  const { empresaId, papel } = corpo;
  if (!idValido('fontesCotacao', empresaId)) throw new ErroHttp(400, 'Empresa inválida.');
  const erros: string[] = [];
  const email = (campo(corpo.email, 'o e-mail', 3, 200, erros) || '').toLowerCase();
  const nomePessoa = campo(corpo.nome, 'o nome', 2, 100, erros);
  if (email && !emailValido(email)) erros.push('E-mail inválido.');
  if (!PAPEIS.includes(papel)) erros.push('Papel inválido.');
  if (erros.length) throw new ErroHttp(400, erros.join(' '), { erros });

  const nomeEmp = nomeDoc(fs, 'fontesCotacao', empresaId);
  const [lidos, anteriores] = await Promise.all([
    lerDocs(fs, [nomeEmp]),
    consultar(fs, { from: [{ collectionId: 'convitesFonte' }], where: filtroE(filtroIgual('empresaId', empresaId), filtroIgual('email', email)), limit: 50 }),
  ]);
  const empDoc = lidos.get(nomeEmp);
  if (!empDoc) throw new ErroHttp(404, 'Empresa não encontrada.');
  const empresa = empresaDeDoc(empDoc);
  if (empresa.status === 'SUSPENDED' || empresa.status === 'INACTIVE') throw new ErroHttp(409, 'A empresa está suspensa ou inativa; reative antes de convidar.');

  // Token aleatório de 32 bytes; só o hash é gravado.
  const token = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await sha256Hex(token);
  const conviteId = idAleatorio();
  const expiraEm = new Date(Date.parse(fs.agora) + VALIDADE_CONVITE_DIAS * 86400_000).toISOString();
  const convite: Omit<ConviteFonte, 'id'> = {
    empresaId, email, nome: nomePessoa!, papel, tokenHash, status: 'ENVIADO', expiraEm, criadoPorUid: adminUid, criadoEm: fs.agora,
  };

  const writes: any[] = [];
  // Convites abertos anteriores para o mesmo e-mail e empresa são cancelados.
  for (const d of anteriores) {
    if (d.dados.status !== 'PENDENTE' && d.dados.status !== 'ENVIADO') continue;
    writes.push(wMerge(d.nome, { status: 'CANCELADO', canceladoEm: fs.agora, canceladoPorUid: adminUid },
      ['status', 'canceladoEm', 'canceladoPorUid'], { updateTime: d.updateTime }));
    writes.push(wAuditoria(fs, 'INVITE_CANCELLED', adminUid, { empresaId, alvo: `convitesFonte/${d.id}`, motivo: 'Substituído por um novo convite.' }));
  }
  writes.push(wSet(nomeDoc(fs, 'convitesFonte', conviteId), convite, { exists: false }));
  writes.push(wAuditoria(fs, 'INVITE_CREATED', adminUid, {
    empresaId, alvo: `convitesFonte/${conviteId}`, depois: { email, nome: nomePessoa, papel, expiraEm },
  }));
  await gravar(fs, writes);
  return json(200, { ok: true, conviteId, link: `${origem}/?convite=${token}`, expiraEm });
}

async function cancelarConvite(fs: Fs, adminUid: string, corpo: any) {
  const { conviteId } = corpo;
  if (!idValido('convitesFonte', conviteId)) throw new ErroHttp(400, 'Convite inválido.');
  const nome = nomeDoc(fs, 'convitesFonte', conviteId);
  const doc = (await lerDocs(fs, [nome])).get(nome);
  if (!doc) throw new ErroHttp(404, 'Convite não encontrado.');
  if (doc.dados.status !== 'PENDENTE' && doc.dados.status !== 'ENVIADO') throw new ErroHttp(409, 'Este convite não pode mais ser cancelado.');
  await gravar(fs, [
    wMerge(nome, { status: 'CANCELADO', canceladoEm: fs.agora, canceladoPorUid: adminUid }, ['status', 'canceladoEm', 'canceladoPorUid'], { updateTime: doc.updateTime }),
    wAuditoria(fs, 'INVITE_CANCELLED', adminUid, { empresaId: doc.dados.empresaId, alvo: `convitesFonte/${conviteId}`, motivo: typeof corpo.motivo === 'string' ? corpo.motivo.slice(0, 500) : undefined }),
  ]);
  return json(200, { ok: true });
}

/** Lê o vínculo, a empresa e os usuários da empresa (para recalcular o selo). */
async function carregarUsuario(fs: Fs, uid: unknown) {
  if (!idValido('usuariosFonte', uid)) throw new ErroHttp(400, 'Usuário inválido.');
  const nome = nomeDoc(fs, 'usuariosFonte', uid);
  const doc = (await lerDocs(fs, [nome])).get(nome);
  if (!doc) throw new ErroHttp(404, 'Usuário de fonte não encontrado.');
  const usuario = usuarioDeDoc(doc);
  const nomeEmp = nomeDoc(fs, 'fontesCotacao', usuario.empresaId);
  const [lidos, usuarios] = await Promise.all([lerDocs(fs, [nomeEmp]), usuariosDaEmpresa(fs, usuario.empresaId)]);
  return { nome, doc, usuario, empDoc: lidos.get(nomeEmp) ?? null, usuarios, uid: String(uid) };
}

/** Selo recalculado com o usuário no novo estado (ativo ou não), no mesmo commit. */
function writesSelo(fs: Fs, empDoc: Doc | null, usuarios: UsuarioFonte[], uid: string, ativoDepois: boolean): any[] {
  if (!empDoc) return [];
  const depois = usuarios.map(u => (u.uid === uid ? { ...u, ativo: ativoDepois } : u));
  return [wTocarEmpresa(fs, empDoc), wPublico(fs, empresaDeDoc(empDoc), temUsuarioComTermo(depois))];
}

/** Cancelar o acesso — DEFINITIVO (para voltar, só com novo convite). Vale também para quem está suspenso. */
async function revogarUsuario(fs: Fs, adminUid: string, corpo: any) {
  const motivo = motivoObrigatorio(corpo.motivo);
  const { nome, doc, usuario, empDoc, usuarios, uid } = await carregarUsuario(fs, corpo.uid);
  if (usuario.revogadoEm || (!usuario.ativo && !usuario.suspensoEm)) throw new ErroHttp(409, 'Este acesso já está revogado.');
  await gravar(fs, [
    wMerge(nome, { ativo: false, revogadoEm: fs.agora, revogadoPorUid: adminUid }, ['ativo', 'revogadoEm', 'revogadoPorUid', 'suspensoEm', 'suspensoPorUid'], { updateTime: doc.updateTime }),
    wAuditoria(fs, 'USER_DISABLED', adminUid, { empresaId: usuario.empresaId, alvo: `usuariosFonte/${uid}`, antes: { ativo: usuario.ativo, suspenso: !!usuario.suspensoEm }, depois: { ativo: false, revogado: true }, motivo }),
    ...writesSelo(fs, empDoc, usuarios, uid, false),
  ]);
  return json(200, { ok: true });
}

/** Suspender — reversível: a pessoa não publica, não altera e não vê as excluídas até ser reativada. */
async function suspenderUsuario(fs: Fs, adminUid: string, corpo: any) {
  const motivo = motivoObrigatorio(corpo.motivo);
  const { nome, doc, usuario, empDoc, usuarios, uid } = await carregarUsuario(fs, corpo.uid);
  if (usuario.revogadoEm || !usuario.ativo) throw new ErroHttp(409, usuario.suspensoEm ? 'Este acesso já está suspenso.' : 'Este acesso está revogado.');
  await gravar(fs, [
    wMerge(nome, { ativo: false, suspensoEm: fs.agora, suspensoPorUid: adminUid }, ['ativo', 'suspensoEm', 'suspensoPorUid'], { updateTime: doc.updateTime }),
    wAuditoria(fs, 'USER_SUSPENDED', adminUid, { empresaId: usuario.empresaId, alvo: `usuariosFonte/${uid}`, antes: { ativo: true }, depois: { ativo: false, suspenso: true }, motivo }),
    ...writesSelo(fs, empDoc, usuarios, uid, false),
  ]);
  return json(200, { ok: true });
}

async function reativarUsuario(fs: Fs, adminUid: string, corpo: any) {
  const motivo = motivoObrigatorio(corpo.motivo);
  const { nome, doc, usuario, empDoc, usuarios, uid } = await carregarUsuario(fs, corpo.uid);
  if (usuario.ativo) throw new ErroHttp(409, 'Este acesso já está ativo.');
  if (usuario.revogadoEm || !usuario.suspensoEm) throw new ErroHttp(409, 'Acesso revogado não é reativado: gere um novo convite para a pessoa.');
  await gravar(fs, [
    // suspensoEm/suspensoPorUid listados e ausentes = apagados.
    wMerge(nome, { ativo: true }, ['ativo', 'suspensoEm', 'suspensoPorUid'], { updateTime: doc.updateTime }),
    wAuditoria(fs, 'USER_REACTIVATED', adminUid, { empresaId: usuario.empresaId, alvo: `usuariosFonte/${uid}`, antes: { ativo: false, suspenso: true }, depois: { ativo: true }, motivo }),
    ...writesSelo(fs, empDoc, usuarios, uid, true),
  ]);
  return json(200, { ok: true });
}

/** Troca o papel (Usuário ↔ Gerente) de quem entrou pelo convite. */
async function alterarPapel(fs: Fs, adminUid: string, corpo: any) {
  const motivo = motivoObrigatorio(corpo.motivo);
  const papel = corpo.papel;
  if (papel !== 'SOURCE_USER' && papel !== 'SOURCE_MANAGER') throw new ErroHttp(400, 'Papel inválido.');
  const { nome, doc, usuario, uid } = await carregarUsuario(fs, corpo.uid);
  if (usuario.revogadoEm) throw new ErroHttp(409, 'Este acesso está revogado.');
  if (usuario.papel === papel) return json(200, { ok: true, semAlteracao: true });
  await gravar(fs, [
    wMerge(nome, { papel }, ['papel'], { updateTime: doc.updateTime }),
    wAuditoria(fs, 'PERMISSION_CHANGED', adminUid, { empresaId: usuario.empresaId, alvo: `usuariosFonte/${uid}`, antes: { papel: usuario.papel }, depois: { papel }, motivo }),
  ]);
  return json(200, { ok: true });
}

const semTokenHash = (d: Doc, agora: string): ConviteFonte => {
  const { tokenHash: _t, ...resto } = d.dados;
  const c = { ...resto, id: d.id } as ConviteFonte;
  // EXPIRADO é calculado na leitura (não há tarefa agendada).
  if ((c.status === 'PENDENTE' || c.status === 'ENVIADO') && !(Date.parse(c.expiraEm) > Date.parse(agora))) c.status = 'EXPIRADO';
  return c;
};

// Campos da auditoria que as telas mostram (sem IP/user agent): menos dados
// para ler e converter — a listagem precisa caber no limite de CPU.
const CAMPOS_AUDITORIA_TELA = ['evento', 'em', 'porUid', 'empresaId', 'alvo', 'cotacaoId', 'motivo', 'antes', 'depois', 'requestId'];
const projecao = (campos: string[]) => ({ fields: campos.map(fieldPath => ({ fieldPath })) });

/** Tudo o que o painel (admin) e a tela do auditor mostram. */
export async function montarListagem(fs: Fs) {
  const [empresas, convites, usuarios, auditoria, negados, auditores] = await Promise.all([
    consultar(fs, { from: [{ collectionId: 'fontesCotacao' }], limit: 500 }),
    consultar(fs, { from: [{ collectionId: 'convitesFonte' }], orderBy: [{ field: { fieldPath: 'criadoEm' }, direction: 'DESCENDING' }], limit: 500 }),
    consultar(fs, { from: [{ collectionId: 'usuariosFonte' }], limit: 1000 }),
    consultar(fs, { from: [{ collectionId: 'auditoriaFonte' }], select: projecao(CAMPOS_AUDITORIA_TELA), orderBy: [{ field: { fieldPath: 'em' }, direction: 'DESCENDING' }], limit: 200 }),
    consultar(fs, { from: [{ collectionId: 'auditoriaFonteNegados' }], select: projecao(CAMPOS_AUDITORIA_TELA), orderBy: [{ field: { fieldPath: 'em' }, direction: 'DESCENDING' }], limit: 50 }),
    consultar(fs, { from: [{ collectionId: 'auditoresFonte' }], limit: 200 }),
  ]);
  return {
    empresas: empresas.map(empresaDeDoc).sort((a, b) => String(a.nomeFantasia).localeCompare(String(b.nomeFantasia), 'pt-BR')),
    convites: convites.map(d => semTokenHash(d, fs.agora)),
    usuarios: usuarios.map(usuarioDeDoc),
    // Recusas ficam à parte: não empurram os eventos reais para fora da lista.
    auditoria: auditoria.filter(d => d.dados.evento !== 'ACCESS_DENIED').map(d => ({ ...d.dados, id: d.id })),
    auditoriaNegados: negados.map(d => ({ ...d.dados, id: d.id })),
    auditores: auditores.map(d => ({ ...(d.dados as AuditorFonte), uid: d.id })),
  };
}

async function listar(fs: Fs) {
  return json(200, await montarListagem(fs));
}

// ---------- Auditores (perfil AUDITOR: só leitura) ----------
async function adicionarAuditor(fs: Fs, adminUid: string, corpo: any) {
  const email = typeof corpo.email === 'string' ? corpo.email.trim().toLowerCase() : '';
  if (!emailValido(email)) throw new ErroHttp(400, 'Informe um e-mail válido.');
  const conta = await contaPorEmail(fs, email);
  if (!conta) throw new ErroHttp(404, 'Não há conta no app com este e-mail. Peça para a pessoa criar a conta (e confirmar o e-mail) e tente de novo.');
  if (conta.desativada) throw new ErroHttp(409, 'Esta conta está desativada no Firebase Authentication.');
  const nome = nomeDoc(fs, 'auditoresFonte', conta.uid);
  const atual = (await lerDocs(fs, [nome])).get(nome);
  if (atual?.dados.ativo === true) return json(200, { ok: true, semAlteracao: true });
  const auditor: AuditorFonte = { uid: conta.uid, email, ativo: true, criadoEm: fs.agora, criadoPorUid: adminUid };
  await gravar(fs, [
    wSet(nome, auditor, atual ? { updateTime: atual.updateTime } : { exists: false }),
    wAuditoria(fs, 'AUDITOR_ADDED', adminUid, { alvo: `auditoresFonte/${conta.uid}`, depois: { email } }),
  ]);
  return json(200, { ok: true, auditor });
}

async function removerAuditor(fs: Fs, adminUid: string, corpo: any) {
  const { uid } = corpo;
  if (!idValido('auditoresFonte', uid)) throw new ErroHttp(400, 'Auditor inválido.');
  const motivo = motivoObrigatorio(corpo.motivo);
  const nome = nomeDoc(fs, 'auditoresFonte', uid);
  const atual = (await lerDocs(fs, [nome])).get(nome);
  if (!atual) throw new ErroHttp(404, 'Auditor não encontrado.');
  if (atual.dados.ativo !== true) return json(200, { ok: true, semAlteracao: true });
  await gravar(fs, [
    wMerge(nome, { ativo: false, revogadoEm: fs.agora, revogadoPorUid: adminUid }, ['ativo', 'revogadoEm', 'revogadoPorUid'], { updateTime: atual.updateTime }),
    wAuditoria(fs, 'AUDITOR_REMOVED', adminUid, { alvo: `auditoresFonte/${uid}`, antes: { ativo: true }, depois: { ativo: false }, motivo }),
  ]);
  return json(200, { ok: true });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const admin = await requireAdmin(request, env);
    if (admin instanceof Response) return admin;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request);
    // Só "adicionarAuditor" consulta o Firebase Authentication.
    const fs = await abrirFirestore(request, env, corpo.acao === 'adicionarAuditor' ? [ESCOPO_FIRESTORE, ESCOPO_AUTH] : [ESCOPO_FIRESTORE]);
    switch (corpo.acao) {
      case 'salvarEmpresa': return await salvarEmpresa(fs, admin.uid, corpo);
      case 'alterarStatusEmpresa': return await alterarStatusEmpresa(fs, admin.uid, corpo);
      case 'gerarConvite': return await gerarConvite(fs, admin.uid, corpo, new URL(request.url).origin);
      case 'cancelarConvite': return await cancelarConvite(fs, admin.uid, corpo);
      case 'revogarUsuario': return await revogarUsuario(fs, admin.uid, corpo);
      case 'suspenderUsuario': return await suspenderUsuario(fs, admin.uid, corpo);
      case 'reativarUsuario': return await reativarUsuario(fs, admin.uid, corpo);
      case 'alterarPapel': return await alterarPapel(fs, admin.uid, corpo);
      case 'listar': return await listar(fs);
      case 'adicionarAuditor': return await adicionarAuditor(fs, admin.uid, corpo);
      case 'removerAuditor': return await removerAuditor(fs, admin.uid, corpo);
      default: return json(400, { error: 'Ação inválida.' });
    }
  } catch (e) {
    return respostaDeErro(e, 'admin-fontes');
  }
};
