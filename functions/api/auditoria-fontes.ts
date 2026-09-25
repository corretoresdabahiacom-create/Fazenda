// Perfil AUDITOR das Fontes Verificadas: SÓ LEITURA.
// POST { acao: 'listar' | 'listarAuditoria' } — exige login de administrador ou de auditor
// ativo (auditoresFonte/{uid}, habilitado pelo admin). Devolve o mesmo que
// o painel do admin (empresas, convites sem hash do token, usuários,
// auditoria e recusas); não existe nenhuma ação de escrita aqui.

import { requireUser, GoogleServiceAccountEnv } from './_googleAuth';
import { isAdminEmail } from '../../shared/adminEmails';
import { json, credenciaisOk, abrirFirestore, nomeDoc, lerDocs, lerCorpo, respostaDeErro } from './_fontesFirestore';
import { montarListagem, montarAuditoria } from './admin-fontes';

type Env = GoogleServiceAccountEnv;

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 4 * 1024);
    if (corpo.acao !== 'listar' && corpo.acao !== 'listarAuditoria') return json(400, { error: 'Ação inválida.' });
    const fs = await abrirFirestore(request, env);
    if (!isAdminEmail(auth.email, auth.email_verified)) {
      const nome = nomeDoc(fs, 'auditoresFonte', auth.uid);
      const doc = (await lerDocs(fs, [nome])).get(nome);
      if (!doc || doc.dados.ativo !== true) return json(403, { error: 'Acesso só para auditores habilitados pelo administrador.' });
    }
    return json(200, corpo.acao === 'listar' ? await montarListagem(fs) : await montarAuditoria(fs));
  } catch (e) {
    return respostaDeErro(e, 'auditoria-fontes');
  }
};
