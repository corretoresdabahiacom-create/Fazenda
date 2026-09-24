// Convite de fonte de cotação — SEM login para verificar/ativar.
// POST { acao: 'verificar', token } | { acao: 'ativar', token, senha, aceitoTermo, termoVersao }
//
// O token só existe no link; aqui ele vira SHA-256 e é buscado pelo hash.
// A senha vai direto para o Firebase Authentication (que guarda só o hash
// scrypt); nunca é gravada nem registrada por nós.
// A ativação é atômica: um único commit com pré-condição no updateTime do
// convite — dois pedidos simultâneos não conseguem usar o mesmo convite.

import { verifyFirebaseIdToken, GoogleServiceAccountEnv } from './_googleAuth';
import {
  json, ErroHttp, ConflitoFirestore, credenciaisOk, abrirFirestore, Fs, nomeDoc, lerDocs, consultar, gravar, filtroIgual,
  wSet, wMerge, wAuditoria, sha256Hex, lerCorpo, respostaDeErro, empresaDeDoc, wPublico, Doc, ESCOPO_AUTH, ESCOPO_FIRESTORE, wTocarEmpresa,
} from './_fontesFirestore';
import { TERMO_FONTE_TEXTO, TERMO_FONTE_VERSAO, UsuarioFonte, EmpresaFonte } from '../../shared/fontesCotacao';

type Env = GoogleServiceAccountEnv;

export const LIMITE_CORPO_CONVITE = 10 * 1024;
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function mascararEmail(email: string): string {
  const [local, dominio] = String(email).split('@');
  if (!dominio) return '***';
  return `${local.slice(0, Math.min(2, local.length))}***@${dominio}`;
}

export function senhaValida(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 8 && s.length <= 128 && /[A-Za-zÀ-ÿ]/.test(s) && /\d/.test(s);
}

export function motivoConviteInvalido(c: Record<string, any>, agora: string): string | null {
  if (c.status === 'UTILIZADO') return 'Este convite já foi utilizado. Entre com seu e-mail e senha.';
  if (c.status === 'CANCELADO') return 'Este convite foi cancelado. Peça um novo ao administrador.';
  if (c.status !== 'PENDENTE' && c.status !== 'ENVIADO') return 'Convite inválido.';
  if (!(Date.parse(String(c.expiraEm)) > Date.parse(agora))) return 'Este convite expirou. Peça um novo ao administrador.';
  return null;
}

async function buscarConvite(fs: Fs, token: string): Promise<Doc | null> {
  const hash = await sha256Hex(token);
  const docs = await consultar(fs, { from: [{ collectionId: 'convitesFonte' }], where: filtroIgual('tokenHash', hash), limit: 1 });
  return docs[0] ?? null;
}

const empresaHabilitada = (e: EmpresaFonte | null) => !!e && e.status !== 'SUSPENDED' && e.status !== 'INACTIVE';

async function contaPorEmail(fs: Fs, email: string): Promise<{ uid: string; desativada: boolean } | null> {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${fs.projectId}/accounts:lookup`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: [email] }),
  });
  if (!res.ok) throw new Error(`Firebase Authentication recusou a consulta (${res.status}): ${(await res.text()).slice(0, 200)}`);
  const dados = (await res.json()) as { users?: { localId?: string; email?: string; disabled?: boolean }[] };
  const u = (dados.users || []).find(x => String(x.email || '').toLowerCase() === email);
  return u?.localId ? { uid: u.localId, desativada: u.disabled === true } : null;
}

async function criarConta(fs: Fs, email: string, senha: string, nome: string): Promise<string> {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${fs.projectId}/accounts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
    // emailVerified: false — o link circula por WhatsApp, ninguém provou ser
    // dono da caixa de e-mail; o app pede a verificação depois do login.
    body: JSON.stringify({ email, password: senha, emailVerified: false, displayName: nome }),
  });
  const texto = await res.text();
  if (!res.ok) {
    if (texto.includes('EMAIL_EXISTS')) throw new ErroHttp(409, 'Já existe uma conta com este e-mail. Entre com ela e abra o link do convite de novo.', { precisaLogin: true });
    if (texto.includes('WEAK_PASSWORD')) throw new ErroHttp(400, 'Senha fraca. Use pelo menos 8 caracteres, com letras e números.');
    throw new Error(`Firebase Authentication recusou a criação da conta (${res.status}): ${texto.slice(0, 200)}`);
  }
  const uid = (JSON.parse(texto) as { localId?: string }).localId;
  if (!uid) throw new Error('Firebase Authentication não devolveu o uid da conta criada.');
  return uid;
}

async function verificar(fs: Fs, corpo: any) {
  const doc = await buscarConvite(fs, corpo.token);
  if (!doc) return json(200, { valido: false, motivo: 'Convite não encontrado ou link incompleto.' });
  const c = doc.dados;
  const motivo = motivoConviteInvalido(c, fs.agora);
  if (motivo) return json(200, { valido: false, motivo });
  const nomeEmp = nomeDoc(fs, 'fontesCotacao', String(c.empresaId));
  const [lidos, conta] = await Promise.all([lerDocs(fs, [nomeEmp]), contaPorEmail(fs, String(c.email))]);
  const empDoc = lidos.get(nomeEmp);
  const empresa = empDoc ? empresaDeDoc(empDoc) : null;
  if (!empresaHabilitada(empresa)) return json(200, { valido: false, motivo: 'A empresa deste convite não está habilitada no momento.' });
  return json(200, {
    valido: true,
    empresaNome: empresa!.nomeFantasia,
    emailMascarado: mascararEmail(String(c.email)),
    nome: String(c.nome || ''),
    contaExistente: !!conta,
    termoVersao: TERMO_FONTE_VERSAO,
    termoTexto: TERMO_FONTE_TEXTO,
  });
}

async function ativar(fs: Fs, corpo: any, request: Request) {
  const doc = await buscarConvite(fs, corpo.token);
  if (!doc) throw new ErroHttp(404, 'Convite não encontrado ou link incompleto.');
  const c = doc.dados;
  const motivo = motivoConviteInvalido(c, fs.agora);
  if (motivo) throw new ErroHttp(409, motivo);
  const email = String(c.email).toLowerCase();
  const empresaId = String(c.empresaId);

  const nomeEmp = nomeDoc(fs, 'fontesCotacao', empresaId);
  const [lidosEmp, conta] = await Promise.all([lerDocs(fs, [nomeEmp]), contaPorEmail(fs, email)]);
  const empDoc = lidosEmp.get(nomeEmp);
  const empresa = empDoc ? empresaDeDoc(empDoc) : null;
  if (!empresaHabilitada(empresa)) throw new ErroHttp(409, 'A empresa deste convite não está habilitada no momento.');

  let uid: string;
  let contaCriada = false;
  if (conta) {
    // Conta já existe: só com login dela (a senha não é tocada).
    if (conta.desativada) throw new ErroHttp(403, 'Esta conta está desativada. Fale com o administrador.');
    const idToken = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
    const quem = idToken ? await verifyFirebaseIdToken(idToken, fs.projectId) : null;
    if (!quem || quem.uid !== conta.uid || String(quem.email || '').toLowerCase() !== email) {
      throw new ErroHttp(409, 'Já existe uma conta com este e-mail. Entre com ela e abra o link do convite de novo.', { precisaLogin: true });
    }
    uid = conta.uid;
  } else {
    if (!senhaValida(corpo.senha)) throw new ErroHttp(400, 'A senha deve ter pelo menos 8 caracteres, com letras e números.');
    uid = await criarConta(fs, email, corpo.senha, String(c.nome || ''));
    contaCriada = true;
  }

  const nomeUsu = nomeDoc(fs, 'usuariosFonte', uid);
  const usuDoc = (await lerDocs(fs, [nomeUsu])).get(nomeUsu);
  if (usuDoc && usuDoc.dados.ativo === true && usuDoc.dados.empresaId !== empresaId) {
    throw new ErroHttp(409, 'Esta conta já está vinculada a outra empresa. Fale com o administrador.');
  }

  const termoHash = await sha256Hex(TERMO_FONTE_TEXTO);
  const usuario: UsuarioFonte = {
    uid, empresaId, papel: c.papel === 'SOURCE_MANAGER' ? 'SOURCE_MANAGER' : 'SOURCE_USER', ativo: true, email,
    nome: String(c.nome || ''), termoVersao: TERMO_FONTE_VERSAO, termoHash, termoAceitoEm: fs.agora, criadoEm: fs.agora,
  };
  const writes: any[] = [
    wMerge(doc.nome, { status: 'UTILIZADO', usadoEm: fs.agora, usadoPorUid: uid }, ['status', 'usadoEm', 'usadoPorUid'], { updateTime: doc.updateTime }),
    wSet(nomeUsu, usuario, usuDoc ? { updateTime: usuDoc.updateTime } : { exists: false }),
    // Pré-condição na empresa: suspensão/revogação em paralelo → 409.
    wTocarEmpresa(fs, empDoc!),
    wPublico(fs, empresa!, true),
    wAuditoria(fs, 'INVITE_ACCEPTED', uid, { empresaId, alvo: `convitesFonte/${doc.id}` }),
  ];
  if (contaCriada) writes.push(wAuditoria(fs, 'PASSWORD_CREATED', uid, { empresaId, alvo: `auth/${uid}` }));
  writes.push(
    wAuditoria(fs, 'TERM_ACCEPTED', uid, { empresaId, alvo: `usuariosFonte/${uid}`, depois: { termoVersao: TERMO_FONTE_VERSAO, termoHash } }),
    wAuditoria(fs, 'USER_CREATED', uid, { empresaId, alvo: `usuariosFonte/${uid}`, depois: { papel: usuario.papel, email } }),
  );
  try {
    await gravar(fs, writes);
  } catch (e) {
    if (e instanceof ConflitoFirestore) throw new ErroHttp(409, 'Este convite já foi utilizado.');
    throw e;
  }
  return json(200, { ok: true, email, contaCriada });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, LIMITE_CORPO_CONVITE);
    // Tudo o que dá para recusar sem o Google é recusado ANTES de gerar token.
    if (corpo.acao !== 'verificar' && corpo.acao !== 'ativar') return json(400, { error: 'Ação inválida.' });
    const tokenOk = typeof corpo.token === 'string' && FORMATO_TOKEN.test(corpo.token);
    if (corpo.acao === 'verificar' && !tokenOk) return json(200, { valido: false, motivo: 'Convite não encontrado ou link incompleto.' });
    if (corpo.acao === 'ativar') {
      if (!tokenOk) return json(404, { error: 'Convite não encontrado ou link incompleto.' });
      if (corpo.aceitoTermo !== true) return json(400, { error: 'É preciso aceitar o Termo de Responsabilidade.' });
      if (corpo.termoVersao !== TERMO_FONTE_VERSAO) return json(400, { error: 'O termo foi atualizado. Recarregue a página e leia a versão atual.' });
    }
    const fs = await abrirFirestore(request, env, [ESCOPO_FIRESTORE, ESCOPO_AUTH]);
    return corpo.acao === 'verificar' ? await verificar(fs, corpo) : await ativar(fs, corpo, request);
  } catch (e) {
    return respostaDeErro(e, 'fonte-convite');
  }
};
