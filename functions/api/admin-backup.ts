// Backup do banco (Firestore) e limpeza de contadores — só administradores.
// POST { acao: 'colecoes' }                         → coleções da raiz
// POST { acao: 'subcolecoes', documento }           → subcoleções de um documento
// POST { acao: 'pagina', pai?, colecao, depois?, limite? } → uma página de documentos
// POST { acao: 'limparContadores' }                 → apaga contadores vencidos
//
// Por que existe: o projeto está no plano gratuito (Spark), que não tem
// exportação gerenciada nem backup automático. O painel do admin percorre as
// coleções página por página e monta um arquivo .json no aparelho.
// A página vai do Firestore direto para o app, sem ser decodificada aqui
// (o limite de CPU do Cloudflare é de 10 ms): os campos saem no formato do
// próprio Firestore (stringValue, integerValue...), que é o que a restauração
// (scripts/restaurar-backup.mjs) grava de volta sem perder tipo.

import { requireAdmin, GoogleServiceAccountEnv } from './_googleAuth';
import { json, ErroHttp, credenciaisOk, abrirFirestore, Fs, lerCorpo, respostaDeErro, gravar, wApagar, consultar } from './_fontesFirestore';

type Env = GoogleServiceAccountEnv;

const ID_COLECAO = /^[A-Za-z0-9_-]{1,100}$/;
export const LIMITE_PAGINA_PADRAO = 200;
export const LIMITE_PAGINA_MAX = 500;

function caminhoDoBanco(fs: Fs, v: unknown, rotulo: string): string {
  const t = typeof v === 'string' ? v : '';
  if (!t.startsWith(fs.base + '/') || t.includes('..') || t.length > 1000) throw new ErroHttp(400, `${rotulo} inválido.`);
  return t;
}

async function listarColecoes(fs: Fs, pai: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await fetch(`https://firestore.googleapis.com/v1/${pai}:listCollectionIds`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageSize: 300, ...(pageToken ? { pageToken } : {}) }),
    });
    if (!res.ok) throw new Error(`Falha ao listar coleções (${res.status}): ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { collectionIds?: string[]; nextPageToken?: string };
    ids.push(...(j.collectionIds || []));
    pageToken = j.nextPageToken;
  } while (pageToken && ids.length < 1000);
  return ids.sort();
}

async function pagina(fs: Fs, corpo: any): Promise<Response> {
  const pai = corpo.pai ? caminhoDoBanco(fs, corpo.pai, 'Documento pai') : fs.base;
  if (!ID_COLECAO.test(String(corpo.colecao || ''))) throw new ErroHttp(400, 'Coleção inválida.');
  const depois = corpo.depois ? caminhoDoBanco(fs, corpo.depois, 'Cursor') : null;
  const limite = Math.min(Math.max(1, Math.floor(Number(corpo.limite) || LIMITE_PAGINA_PADRAO)), LIMITE_PAGINA_MAX);
  const res = await fetch(`https://firestore.googleapis.com/v1/${pai}:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${fs.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: corpo.colecao }],
        orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
        ...(depois ? { startAt: { values: [{ referenceValue: depois }], before: false } } : {}),
        limit: limite,
      },
    }),
  });
  if (!res.ok) throw new Error(`Falha ao ler a coleção ${corpo.colecao} (${res.status}): ${(await res.text()).slice(0, 200)}`);
  // Repassa a resposta do Firestore como veio (sem decodificar aqui).
  return new Response(res.body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

/** Contadores que o plano gratuito não apaga sozinho (sem TTL). */
async function limparContadores(fs: Fs): Promise<Response> {
  const agora = fs.agora;
  const corteIA = new Date(Date.parse(agora) - 3 * 86400_000).toISOString().slice(0, 10);
  const [convite, ia] = await Promise.all([
    consultar(fs, { from: [{ collectionId: 'limiteConvite' }], where: { fieldFilter: { field: { fieldPath: 'expiraEm' }, op: 'LESS_THAN', value: { timestampValue: agora } } }, limit: 400 }),
    consultar(fs, { from: [{ collectionId: 'usoIA' }], where: { fieldFilter: { field: { fieldPath: 'dia' }, op: 'LESS_THAN', value: { stringValue: corteIA } } }, limit: 400 }),
  ]);
  const writes = [...convite, ...ia].map(d => wApagar(d.nome));
  // Um commit aceita até 500 escritas.
  if (writes.length) await gravar(fs, writes.slice(0, 500));
  const restam = convite.length === 400 || ia.length === 400;
  return json(200, { ok: true, apagados: Math.min(writes.length, 500), limiteConvite: convite.length, usoIA: ia.length, restam });
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const admin = await requireAdmin(request, env);
    if (admin instanceof Response) return admin;
    if (!credenciaisOk(env)) return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
    const corpo = await lerCorpo(request, 4 * 1024);
    const fs = await abrirFirestore(request, env);
    switch (corpo.acao) {
      case 'colecoes': return json(200, { base: fs.base, colecoes: await listarColecoes(fs, fs.base) });
      case 'subcolecoes': return json(200, { colecoes: await listarColecoes(fs, caminhoDoBanco(fs, corpo.documento, 'Documento')) });
      case 'pagina': return await pagina(fs, corpo);
      case 'limparContadores': return await limparContadores(fs);
      default: return json(400, { error: 'Ação inválida.' });
    }
  } catch (e) {
    return respostaDeErro(e, 'admin-backup');
  }
};
