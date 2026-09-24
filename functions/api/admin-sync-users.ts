// Sincroniza TODOS os usuários já cadastrados no Firebase Authentication
// para dentro do índice usado pelo Painel Admin (userDirectory +
// subscriptions) — resolve o caso de contas antigas, criadas antes do
// índice existir, que nunca apareciam na lista porque nunca tinham
// logado de novo desde então.
//
// Só o e-mail de bootstrap admin pode chamar este endpoint.
//
// LIMITE DO PLANO GRATUITO (Cloudflare): 50 subrequests e 10 ms de CPU por
// chamada. A versão anterior fazia 6 a 8 chamadas ao Google POR CONTA (cada
// helper pedia um token de acesso novo, com uma assinatura RSA) e parava
// por volta da 7ª conta. Agora cada chamada trata UMA página de até
// CONTAS_POR_CHAMADA contas com 5 subrequests no total — login do admin,
// um token de acesso, a página do Authentication, uma leitura em lote e
// uma gravação em lote no Firestore — e devolve `proximo` para o Painel
// chamar de novo até terminar.

import { getGoogleAccessToken, requireAdmin, caminhoSeguro, GoogleServiceAccountEnv, DATABASE_ID } from './_googleAuth';

interface Env extends GoogleServiceAccountEnv {}

export const CONTAS_POR_CHAMADA = 50;


const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

const texto = (v: string) => ({ stringValue: v });

function lerTexto(campo: any): string | undefined {
  if (!campo) return undefined;
  if (typeof campo.stringValue === 'string') return campo.stringValue;
  if (typeof campo.timestampValue === 'string') return campo.timestampValue;
  return undefined;
}

function msParaIso(v: unknown): string | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : undefined;
}

/** O mais recente entre dois instantes ISO (ignora o que não for data). */
export function maisRecente(a?: string, b?: string): string | undefined {
  const ta = Date.parse(String(a ?? ''));
  const tb = Date.parse(String(b ?? ''));
  if (!Number.isFinite(ta)) return Number.isFinite(tb) ? b : undefined;
  if (!Number.isFinite(tb)) return a;
  return tb > ta ? b : a;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { request, env } = context;

    if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      return json({ error: 'Configuração do servidor incompleta.' }, 500);
    }

    const auth = await requireAdmin(request, env);
    if (auth instanceof Response) return auth;

    const corpo = (await request.json().catch(() => ({}))) as { pagina?: unknown };
    const pagina = typeof corpo.pagina === 'string' && corpo.pagina ? corpo.pagina : undefined;

    // UM token para Authentication e Firestore na chamada inteira.
    const accessToken = await getGoogleAccessToken(
      env, 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore');
    const base = `projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents`;
    const firestore = `https://firestore.googleapis.com/v1/${base}`;
    const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' };

    const resContas = await fetch(
      `https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:batchGet?maxResults=${CONTAS_POR_CHAMADA}` +
      (pagina ? `&nextPageToken=${encodeURIComponent(pagina)}` : ''),
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!resContas.ok) {
      return json({ error: `Falha ao listar usuários do Firebase Authentication: ${(await resContas.text()).slice(0, 300)}` }, 500);
    }
    const dadosContas = (await resContas.json()) as { users?: any[]; nextPageToken?: string };
    const contas = (dadosContas.users || []).filter(c => typeof c?.localId === 'string' && c.localId);
    const proximo = dadosContas.nextPageToken || null;
    const falhas: string[] = [];

    // Caminhos seguros (uid com "/" etc. é recusado e informado).
    const validas: { acc: any; dir: string; sub: string }[] = [];
    for (const acc of contas) {
      try {
        validas.push({
          acc,
          dir: `${base}/${caminhoSeguro('userDirectory', acc.localId)}`,
          sub: `${base}/${caminhoSeguro('subscriptions', acc.localId)}`,
        });
      } catch (e: any) {
        falhas.push(`${acc.email || acc.localId}: ${String(e?.message || e).slice(0, 120)}`);
      }
    }
    if (validas.length === 0) {
      return json({ totalSeen: contas.length, totalSynced: 0, assinaturasCriadas: 0, falhas, proximo });
    }

    // Leitura em lote: createdAt/lastLoginAt do índice e se a assinatura existe.
    const resLeitura = await fetch(`${firestore}:batchGet`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        documents: validas.flatMap(v => [v.dir, v.sub]),
        mask: { fieldPaths: ['createdAt', 'lastLoginAt'] },
      }),
    });
    if (!resLeitura.ok) {
      // Sem leitura não dá para saber se a assinatura existe: nada é
      // gravado nesta página (o Painel mostra o erro e pode repetir).
      return json({ error: `Falha ao ler o Firestore: ${(await resLeitura.text()).slice(0, 300)}`, pagina: pagina ?? null }, 500);
    }
    const lidos = (await resLeitura.json()) as { found?: { name?: string; fields?: Record<string, any> }; missing?: string }[];
    const encontrados = new Map<string, Record<string, any>>();
    const ausentes = new Set<string>();
    for (const l of Array.isArray(lidos) ? lidos : []) {
      if (l.found?.name) encontrados.set(l.found.name, l.found.fields || {});
      else if (typeof l.missing === 'string') ausentes.add(l.missing);
    }

    const writes: any[] = [];
    const donos: { i: number; tipo: 'dir' | 'sub' }[] = [];
    for (let i = 0; i < validas.length; i++) {
      const { acc, dir, sub } = validas[i];
      const nome = acc.email || acc.localId;
      // Resposta sem este documento (nem "achado" nem "ausente"): não
      // arrisca — a conta fica de fora e é informada.
      if ((!encontrados.has(dir) && !ausentes.has(dir)) || (!encontrados.has(sub) && !ausentes.has(sub))) {
        falhas.push(`${nome}: leitura sem resposta do Firestore`);
        continue;
      }
      const dirAtual = encontrados.get(dir);
      const criadoAuth = msParaIso(acc.createdAt);
      const createdAt = lerTexto(dirAtual?.createdAt) || criadoAuth;
      // lastLoginAt do Authentication é o último LOGIN; o app grava a cada
      // abertura. Nunca troca uma data mais nova por uma mais velha (isso
      // marcava como "inativo há 90 dias" quem usa o app todo dia).
      const lastLoginAt = maisRecente(lerTexto(dirAtual?.lastLoginAt), msParaIso(acc.lastLoginAt) || criadoAuth);

      const campos: Record<string, any> = { userId: texto(acc.localId), email: texto(acc.email || '') };
      if (acc.displayName) campos.displayName = texto(acc.displayName);
      if (createdAt) campos.createdAt = texto(createdAt);
      if (lastLoginAt) campos.lastLoginAt = texto(lastLoginAt);
      writes.push({ update: { name: dir, fields: campos }, updateMask: { fieldPaths: Object.keys(campos) } });
      donos.push({ i, tipo: 'dir' });

      // subscriptions: só cria se ainda não existir — nunca sobrescreve
      // um status já definido (ativo, cancelado etc.) de alguém real. A
      // pré-condição "documento não existe" do próprio Firestore garante
      // isso mesmo se a assinatura for criada entre a leitura e a gravação.
      if (ausentes.has(sub)) {
        writes.push({
          update: {
            name: sub,
            fields: {
              userId: texto(acc.localId),
              email: texto(acc.email || ''),
              plan: texto('Agro Total'),
              status: texto('Teste'),
              createdAt: texto(criadoAuth || new Date().toISOString()),
            },
          },
          currentDocument: { exists: false },
        });
        donos.push({ i, tipo: 'sub' });
      }
    }

    let totalSynced = 0;
    let assinaturasCriadas = 0;
    if (writes.length) {
      const resEscrita = await fetch(`${firestore}:batchWrite`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ writes }),
      });
      if (!resEscrita.ok) {
        return json({ error: `Falha ao gravar no Firestore: ${(await resEscrita.text()).slice(0, 300)}`, pagina: pagina ?? null }, 500);
      }
      const escrita = (await resEscrita.json()) as { status?: { code?: number; message?: string }[] };
      const status = Array.isArray(escrita.status) ? escrita.status : [];
      const falhouConta = new Set<number>();
      donos.forEach((d, w) => {
        const st = status[w];
        const nome = validas[d.i].acc.email || validas[d.i].acc.localId;
        if (st && !st.code) {
          if (d.tipo === 'sub') assinaturasCriadas++;
          return;
        }
        // 6 = ALREADY_EXISTS / 9 = FAILED_PRECONDITION: a assinatura
        // apareceu entre a leitura e a gravação — ficou intocada, como deve.
        if (d.tipo === 'sub' && st && (st.code === 6 || st.code === 9)) return;
        falhouConta.add(d.i);
        falhas.push(`${nome}: ${String(st?.message || 'gravação sem resposta').slice(0, 120)}`);
      });
      const tratadas = new Set(donos.map(d => d.i));
      for (const i of tratadas) if (!falhouConta.has(i)) totalSynced++;
    }

    return json({ totalSeen: contas.length, totalSynced, assinaturasCriadas, falhas, proximo });
  } catch (error: any) {
    console.error('admin-sync-users error:', error);
    return json({ error: 'Falha ao sincronizar usuários: ' + (error.message || String(error)) }, 500);
  }
};
