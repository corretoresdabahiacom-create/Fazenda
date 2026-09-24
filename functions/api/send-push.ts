// Envia notificações push de verdade via Firebase Cloud Messaging (API
// HTTP v1), usada pelo Painel Admin ao enviar notificações e (no futuro)
// por lembretes automáticos de vencimento.
//
// Precisa de 3 variáveis de ambiente no Cloudflare Pages (Settings >
// Environment variables), vindas de um Service Account do Firebase
// (Configurações do projeto > Contas de serviço > Gerar nova chave
// privada — gera um arquivo .json com esses 3 valores):
//   FIREBASE_PROJECT_ID
//   FIREBASE_CLIENT_EMAIL
//   FIREBASE_PRIVATE_KEY  (colar com as quebras de linha como \n literal)
//
// LIMITE DO PLANO GRATUITO (Cloudflare): no máximo 50 subrequests por
// chamada. Antes era um fetch por token, sem teto: com poucas dezenas de
// aparelhos a função estourava no meio e respondia 500 mesmo depois de ter
// entregado parte dos pushes. Agora cada chamada processa no máximo
// MAX_TOKENS_POR_CHAMADA tokens e diz quantos ficaram de fora; o Painel
// chama de novo com o resto. Conta: 1 (chaves do login do admin) + 1
// (token do Google) + 40 (FCM) + 1 (limpeza dos tokens mortos) = 43.

import { getGoogleAccessToken, GoogleServiceAccountEnv, requireAdmin, caminhoSeguro, DATABASE_ID } from './_googleAuth';

type Env = GoogleServiceAccountEnv;

export const MAX_TOKENS_POR_CHAMADA = 40;


export interface AlvoPush { token: string; uids: string[] }

/**
 * Junta os alvos por token (o mesmo aparelho pode estar em duas contas) e
 * aceita também o formato antigo `tokens: string[]` (sem uid — aí um token
 * morto é contado, mas não dá para removê-lo de ninguém).
 */
export function normalizarAlvos(corpo: { alvos?: unknown; tokens?: unknown }): AlvoPush[] {
  const porToken = new Map<string, Set<string>>();
  const add = (token: unknown, uids: unknown) => {
    if (typeof token !== 'string' || !token.trim()) return;
    const t = token.trim();
    if (!porToken.has(t)) porToken.set(t, new Set());
    if (Array.isArray(uids)) for (const u of uids) if (typeof u === 'string' && u) porToken.get(t)!.add(u);
  };
  if (Array.isArray(corpo.alvos)) for (const a of corpo.alvos as any[]) add(a?.token, a?.uids);
  if (Array.isArray(corpo.tokens)) for (const t of corpo.tokens) add(t, []);
  return [...porToken.entries()].map(([token, uids]) => ({ token, uids: [...uids] }));
}

/**
 * true só quando o FCM diz que o TOKEN não serve mais. Conservador de
 * propósito: um 404 ou INVALID_ARGUMENT genérico também aparece com
 * projeto errado ou mensagem malformada — e aí apagaria o token de TODO
 * mundo. Por isso exige o código UNREGISTERED, ou INVALID_ARGUMENT que
 * aponte para o token de registro.
 */
export function tokenInvalido(status: number, corpoErro: string): boolean {
  let erro: any = null;
  try { erro = JSON.parse(corpoErro)?.error ?? null; } catch { return false; }
  if (!erro) return false;
  const detalhes: any[] = Array.isArray(erro.details) ? erro.details : [];
  const codigoFcm = detalhes.find(d => typeof d?.errorCode === 'string')?.errorCode;
  if (codigoFcm === 'UNREGISTERED') return true;
  const invalido = codigoFcm === 'INVALID_ARGUMENT' || erro.status === 'INVALID_ARGUMENT' || status === 400;
  if (!invalido) return false;
  const campoToken = detalhes.some(d => Array.isArray(d?.fieldViolations)
    && d.fieldViolations.some((v: any) => v?.field === 'message.token'));
  return campoToken || /registration token/i.test(String(erro.message || ''));
}

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

// Tira os tokens mortos de userDirectory/{uid}.fcmTokens numa ÚNICA
// chamada (batchWrite + removeAllFromArray): não precisa ler antes e não
// recria documento de conta apagada (currentDocument.exists).
async function removerTokens(
  env: Env, accessToken: string, porUid: Map<string, string[]>,
): Promise<{ removidos: number; erro?: string }> {
  const writes: any[] = [];
  const tokensPorWrite: number[] = [];
  for (const [uid, tokens] of porUid) {
    let caminho: string;
    try { caminho = caminhoSeguro('userDirectory', uid); } catch { continue; }
    writes.push({
      transform: {
        document: `projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents/${caminho}`,
        fieldTransforms: [{
          fieldPath: 'fcmTokens',
          removeAllFromArray: { values: tokens.map(t => ({ stringValue: t })) },
        }],
      },
      currentDocument: { exists: true },
    });
    tokensPorWrite.push(tokens.length);
  }
  if (writes.length === 0) return { removidos: 0 };
  const res = await fetch(
    `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents:batchWrite`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
    },
  );
  if (!res.ok) return { removidos: 0, erro: `Firestore respondeu HTTP ${res.status}` };
  const dados = (await res.json().catch(() => ({}))) as { status?: { code?: number }[] };
  const status = Array.isArray(dados.status) ? dados.status : [];
  let removidos = 0;
  // Status sem "code" = OK (o JSON do protobuf omite o zero).
  tokensPorWrite.forEach((n, i) => { if (status[i] && !status[i].code) removidos += n; });
  return { removidos };
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    return await enviar(context.request, context.env);
  } catch (error: any) {
    console.error('send-push error:', error);
    return json({ error: 'Falha ao enviar push: ' + (error?.message || String(error)) }, 500);
  }
};

async function enviar(request: Request, env: Env): Promise<Response> {
  // Só administradores — antes qualquer pessoa podia disparar push
  // usando a conta de serviço do Firebase.
  const auth = await requireAdmin(request, env);
  if (auth instanceof Response) return auth;

  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return json({
      error:
        'Envio de push não configurado ainda — faltam as variáveis FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY no Cloudflare Pages.',
    }, 400);
  }

  const corpo = (await request.json().catch(() => ({}))) as {
    alvos?: AlvoPush[]; tokens?: string[]; title?: string; body?: string; data?: Record<string, string>;
  };
  const alvos = normalizarAlvos(corpo);
  if (alvos.length === 0 || !corpo.title) {
    return json({ error: 'Faltam tokens de dispositivo ou título.' }, 400);
  }
  const lote = alvos.slice(0, MAX_TOKENS_POR_CHAMADA);
  const restantes = alvos.length - lote.length;

  let accessToken: string;
  try {
    // UM token de acesso para o envio e para a limpeza (cada pedido de
    // token é mais um subrequest e uma assinatura RSA).
    accessToken = await getGoogleAccessToken(
      env, 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore');
  } catch (error: any) {
    console.error('send-push token error:', error);
    return json({ error: 'Falha ao autenticar no Google: ' + (error?.message || String(error)) }, 500);
  }

  const resultados = await Promise.all(lote.map(async (alvo) => {
    try {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: alvo.token,
            notification: { title: corpo.title, body: corpo.body || '' },
            data: corpo.data || {},
            webpush: { fcm_options: { link: '/' } },
          },
        }),
      });
      if (res.ok) return { alvo, ok: true as const };
      const texto = await res.text().catch(() => '');
      return { alvo, ok: false as const, invalido: tokenInvalido(res.status, texto), erro: `HTTP ${res.status}: ${texto.slice(0, 200)}` };
    } catch (e: any) {
      return { alvo, ok: false as const, invalido: false, erro: String(e?.message || e).slice(0, 200) };
    }
  }));

  const enviados = resultados.filter(r => r.ok).length;
  const falhas = resultados.length - enviados;
  const mortos = resultados.filter(r => !r.ok && r.invalido);

  const porUid = new Map<string, string[]>();
  for (const r of mortos) for (const uid of r.alvo.uids) {
    if (!porUid.has(uid)) porUid.set(uid, []);
    porUid.get(uid)!.push(r.alvo.token);
  }
  let removidos = 0;
  let erroLimpeza: string | undefined;
  try {
    const limpeza = await removerTokens(env, accessToken, porUid);
    // Conta TOKENS removidos por conta (um token em duas contas conta 2).
    removidos = limpeza.removidos;
    erroLimpeza = limpeza.erro;
  } catch (e: any) {
    erroLimpeza = String(e?.message || e).slice(0, 200);
  }

  // Poucas mensagens distintas, para o admin ver o motivo sem uma lista enorme.
  const erros = [...new Set(resultados.filter(r => !r.ok && !r.invalido).map(r => (r as any).erro as string))].slice(0, 3);

  // 200 mesmo com falhas parciais: parte pode ter sido entregue, e o
  // resumo diz exatamente quanto.
  return json({
    enviados,
    falhas,
    invalidos: mortos.length,
    removidos,
    restantes,
    processados: lote.length,
    erros,
    ...(erroLimpeza ? { erroLimpeza } : {}),
  });
}
