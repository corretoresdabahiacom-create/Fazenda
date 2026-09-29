// Histórico PÚBLICO de uma cotação de fonte (gráfico da tela de Cotações).
// POST { cotacaoId } — exige login.
//
// As versões guardam também quem alterou (uid) e o motivo; isso é só para a
// empresa, o admin e o auditor (regras do Firestore). O público recebe daqui
// apenas o que o gráfico usa: versão, data, operação e os preços.

import { requireUser, GoogleServiceAccountEnv } from './_googleAuth';
import { json, credenciaisOk, abrirFirestore, nomeDoc, idValido, lerDocs, lerCorpo, respostaDeErro, deCampos } from './_fontesFirestore';
import { fimPublicacaoFonte, estaPublicado } from '../../shared/validadePublicacao';

type Env = GoogleServiceAccountEnv;
export const CAMPOS_PUBLICOS_VERSAO = ['versao', 'em', 'operacao', 'precoVista', 'precoPrazo', 'prazoDias'] as const;
const MAX_VERSOES = 300;

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const auth = await requireUser(request, env);
    if (auth instanceof Response) return auth;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 2 * 1024);
    if (!idValido('cotacoesFonte', corpo.cotacaoId)) return json(400, { error: 'Cotação inválida.' });
    const fs = await abrirFirestore(request, env);
    const nome = nomeDoc(fs, 'cotacoesFonte', corpo.cotacaoId);
    const cot = (await lerDocs(fs, [nome])).get(nome);
    // Excluída não tem histórico público (a empresa e o admin leem direto).
    if (!cot || cot.dados.ativa !== true) return json(404, { error: 'Cotação não encontrada.' });
    // Passados os 7 dias de publicação o preço sai do ar para o público —
    // o histórico dele também (shared/validadePublicacao.ts).
    if (!estaPublicado(fimPublicacaoFonte(cot.dados as any), Date.now())) {
      return json(404, { error: 'Esta cotação não está mais publicada (o prazo de 7 dias terminou).' });
    }
    const res = await fetch(`https://firestore.googleapis.com/v1/${nome}:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'versoes' }],
          select: { fields: CAMPOS_PUBLICOS_VERSAO.map(fieldPath => ({ fieldPath })) },
          orderBy: [{ field: { fieldPath: 'versao' }, direction: 'ASCENDING' }],
          limit: MAX_VERSOES,
        },
      }),
    });
    if (!res.ok) throw new Error(`Falha ao consultar o histórico (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const linhas = (await res.json()) as { document?: { fields?: Record<string, any> } }[];
    const versoes = (Array.isArray(linhas) ? linhas : []).filter(l => l.document).map(l => {
      const d = deCampos(l.document!.fields || {});
      // Mesmo que o select falhe, só estes campos saem.
      return Object.fromEntries(CAMPOS_PUBLICOS_VERSAO.map(k => [k, d[k] ?? null]));
    });
    return json(200, { versoes });
  } catch (e) {
    return respostaDeErro(e, 'historico-cotacao');
  }
};
