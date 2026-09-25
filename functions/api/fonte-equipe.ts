// Equipe da empresa-fonte, gerida pelo GERENTE (SOURCE_MANAGER) da própria empresa.
// POST { acao: 'listar' | 'convidar' | 'cancelarConvite' | 'suspender' | 'reativar' | 'revogar', ... }
//
// O gerente só age sobre a PRÓPRIA empresa e só sobre usuários comuns
// (SOURCE_USER), nunca sobre outro gerente nem sobre si mesmo. Convite gerado
// aqui é sempre de usuário comum. Tudo vai para a mesma auditoria do admin,
// com o gerente como autor. Papel, permissões por pessoa e troca de e-mail
// continuam só com o admin.

import { requireUser, GoogleServiceAccountEnv } from './_googleAuth';
import {
  json, ErroHttp, credenciaisOk, abrirFirestore, Fs, nomeDoc, idValido, lerDocs, consultar, filtroIgual,
  lerCorpo, respostaDeErro, usuarioDeDoc, empresaDeDoc, usuariosDaEmpresa,
} from './_fontesFirestore';
import { criarConvite, cancelarConvite, suspenderUsuario, reativarUsuario, revogarUsuario } from './admin-fontes';
import { UsuarioFonte } from '../../shared/fontesCotacao';

type Env = GoogleServiceAccountEnv;

async function gerente(fs: Fs, uid: string): Promise<UsuarioFonte> {
  const n = nomeDoc(fs, 'usuariosFonte', uid);
  const d = (await lerDocs(fs, [n])).get(n);
  const u = d ? usuarioDeDoc(d) : null;
  if (!u || u.ativo !== true || u.papel !== 'SOURCE_MANAGER') throw new ErroHttp(403, 'Só o gerente ativo da empresa gerencia a equipe.');
  return u;
}

async function alvoDaEquipe(fs: Fs, g: UsuarioFonte, uid: unknown): Promise<UsuarioFonte> {
  if (!idValido('usuariosFonte', uid)) throw new ErroHttp(400, 'Usuário inválido.');
  if (uid === g.uid) throw new ErroHttp(403, 'Você não pode mudar o seu próprio acesso.');
  const n = nomeDoc(fs, 'usuariosFonte', uid);
  const d = (await lerDocs(fs, [n])).get(n);
  const u = d ? usuarioDeDoc(d) : null;
  if (!u || u.empresaId !== g.empresaId) throw new ErroHttp(404, 'Usuário não encontrado na sua empresa.');
  if (u.papel !== 'SOURCE_USER') throw new ErroHttp(403, 'Gerente não altera o acesso de outro gerente. Fale com o administrador.');
  return u;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 8 * 1024);
    const acao = corpo.acao;
    if (!['listar', 'convidar', 'cancelarConvite', 'suspender', 'reativar', 'revogar'].includes(acao)) return json(400, { error: 'Ação inválida.' });
    if (acao !== 'listar' && auth.email_verified !== true) return json(403, { error: 'Confirme o seu e-mail antes de gerenciar a equipe.', precisaConfirmarEmail: true });
    const fs = await abrirFirestore(request, env);
    const g = await gerente(fs, auth.uid);

    if (acao === 'listar') {
      const [usuarios, convites] = await Promise.all([
        usuariosDaEmpresa(fs, g.empresaId),
        consultar(fs, { from: [{ collectionId: 'convitesFonte' }], where: filtroIgual('empresaId', g.empresaId), limit: 200 }),
      ]);
      return json(200, {
        usuarios: usuarios.map(u => ({ uid: u.uid, nome: u.nome, email: u.email, papel: u.papel, ativo: u.ativo, suspensoEm: u.suspensoEm, revogadoEm: u.revogadoEm })),
        convites: convites
          .map(d => ({ id: d.id, nome: d.dados.nome, email: d.dados.email, papel: d.dados.papel, status: d.dados.status, expiraEm: d.dados.expiraEm, criadoEm: d.dados.criadoEm }))
          .filter(c => (c.status === 'PENDENTE' || c.status === 'ENVIADO') && Date.parse(String(c.expiraEm)) > Date.parse(fs.agora)),
      });
    }
    if (acao === 'convidar') {
      const nEmp = nomeDoc(fs, 'fontesCotacao', g.empresaId);
      const emp = (await lerDocs(fs, [nEmp])).get(nEmp);
      if (!emp || empresaDeDoc(emp).status !== 'VERIFIED') throw new ErroHttp(409, 'A empresa precisa estar verificada para convidar pessoas.');
      return await criarConvite(fs, auth.uid, { empresaId: g.empresaId, email: corpo.email, nome: corpo.nome, papel: 'SOURCE_USER' }, new URL(request.url).origin);
    }
    if (acao === 'cancelarConvite') {
      if (!idValido('convitesFonte', corpo.conviteId)) throw new ErroHttp(400, 'Convite inválido.');
      const n = nomeDoc(fs, 'convitesFonte', corpo.conviteId);
      const c = (await lerDocs(fs, [n])).get(n);
      if (!c || c.dados.empresaId !== g.empresaId) throw new ErroHttp(404, 'Convite não encontrado na sua empresa.');
      return await cancelarConvite(fs, auth.uid, { conviteId: corpo.conviteId });
    }
    await alvoDaEquipe(fs, g, corpo.uid);
    const dados = { uid: corpo.uid, motivo: corpo.motivo };
    if (acao === 'suspender') return await suspenderUsuario(fs, auth.uid, dados);
    if (acao === 'reativar') return await reativarUsuario(fs, auth.uid, dados);
    return await revogarUsuario(fs, auth.uid, dados);
  } catch (e) {
    return respostaDeErro(e, 'fonte-equipe');
  }
};
