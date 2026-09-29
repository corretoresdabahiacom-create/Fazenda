/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Tarefa diária: avisa a fonte (empresa que publica cotações) quando
// começa o ÚLTIMO DIA ÚTIL do prazo de 7 dias de um preço dela — regra em
// shared/validadePublicacao.ts e shared/avisoPrazoCotacao.ts.
//
// Roda no GitHub Actions (.github/workflows/aviso-prazo-cotacao.yml),
// como o lembrete de pagamento: o Cloudflare não tem tarefa agendada.
//
// Para cada aviso:
//   1. confere que quem publicou ainda é usuário ATIVO da fonte;
//   2. grava um aviso INDIVIDUAL no app (id fixo: rodar de novo não duplica);
//   3. manda notificação push para os aparelhos da pessoa, se ela ativou.
//
// Uso:
//   npx tsx scripts/aviso-prazo-cotacao.ts            → envia de verdade
//   npx tsx scripts/aviso-prazo-cotacao.ts --simular  → só lista
// Precisa de FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY.

import {
  getGoogleAccessToken, firestoreGetDoc, firestoreMergeDoc, DATABASE_ID,
  type GoogleServiceAccountEnv,
} from '../functions/api/_googleAuth';
import { deCampos } from '../functions/api/_fontesFirestore';
import { avisosDePrazo, type CotacaoParaAviso } from '../shared/avisoPrazoCotacao';
import { DIAS_PUBLICACAO } from '../shared/validadePublicacao';

const simular = process.argv.includes('--simular');
const LIMITE = 2000;

/** Cotações ativas mexidas nos últimos 8 dias (nenhuma mais velha pode estar no ar). */
async function cotacoesRecentes(env: GoogleServiceAccountEnv): Promise<CotacaoParaAviso[]> {
  const token = await getGoogleAccessToken(env, 'https://www.googleapis.com/auth/datastore');
  const corte = new Date(Date.now() - (DIAS_PUBLICACAO + 1) * 86_400_000).toISOString();
  const res = await fetch(`https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/${DATABASE_ID}/documents:runQuery`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'cotacoesFonte' }],
        where: { compositeFilter: { op: 'AND', filters: [
          { fieldFilter: { field: { fieldPath: 'ativa' }, op: 'EQUAL', value: { booleanValue: true } } },
          { fieldFilter: { field: { fieldPath: 'atualizadoEm' }, op: 'GREATER_THAN_OR_EQUAL', value: { stringValue: corte } } },
        ] } },
        orderBy: [{ field: { fieldPath: 'atualizadoEm' }, direction: 'DESCENDING' }],
        limit: LIMITE,
      },
    }),
  });
  if (!res.ok) throw new Error(`Falha ao consultar cotacoesFonte (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const linhas = (await res.json()) as { document?: { name: string; fields?: Record<string, any> } }[];
  const docs = linhas.filter(l => l.document).map(l => ({ ...(deCampos(l.document!.fields || {}) as any), id: l.document!.name.split('/').pop()! }));
  if (docs.length >= LIMITE) console.warn(`ATENÇÃO: atingiu o limite de ${LIMITE} cotações; avise o desenvolvedor para paginar a consulta.`);
  return docs;
}

async function enviarPush(env: GoogleServiceAccountEnv, tokens: string[], titulo: string, corpo: string): Promise<number> {
  if (tokens.length === 0) return 0;
  const accessToken = await getGoogleAccessToken(env, 'https://www.googleapis.com/auth/firebase.messaging');
  let ok = 0;
  for (const token of tokens) {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: titulo, body: corpo.slice(0, 240) },
          data: { tipo: 'prazo_cotacao' },
          webpush: { fcm_options: { link: '/' } },
        },
      }),
    });
    if (res.ok) ok++;
  }
  return ok;
}

async function main() {
  const env: GoogleServiceAccountEnv = {
    FIREBASE_PROJECT_ID: process.env.FIREBASE_PROJECT_ID,
    FIREBASE_CLIENT_EMAIL: process.env.FIREBASE_CLIENT_EMAIL,
    FIREBASE_PRIVATE_KEY: process.env.FIREBASE_PRIVATE_KEY,
  };
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    console.error('Faltam os segredos FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY.');
    process.exit(1);
  }

  const agora = new Date();
  const cotacoes = await cotacoesRecentes(env);
  const avisos = avisosDePrazo(cotacoes, agora.getTime());
  console.log(`${cotacoes.length} cotação(ões) no período; ${avisos.length} no último dia útil do prazo.${simular ? ' (SIMULAÇÃO: nada será enviado)' : ''}`);

  let enviados = 0, pulados = 0, falhas = 0;
  for (const a of avisos) {
    console.log(`→ cotação ${a.cotacaoId} → usuário ${a.uid}`);
    if (simular) continue;
    try {
      if (await firestoreGetDoc(env, 'adminNotifications', a.idAviso)) { pulados++; console.log('  já avisado.'); continue; }
      const usu = await firestoreGetDoc(env, 'usuariosFonte', a.uid);
      if (!usu || usu.ativo !== true || usu.suspensoEm) { pulados++; console.log('  quem publicou não é mais usuário ativo da fonte: pulado.'); continue; }

      await firestoreMergeDoc(env, 'adminNotifications', a.idAviso, {
        id: a.idAviso,
        title: a.titulo,
        message: a.mensagem,
        targetType: 'individual',
        targetUserId: a.uid,
        createdAt: agora.toISOString(),
        createdBy: 'aviso automático de prazo',
        readBy: [],
      }, { somenteSeNaoExistir: true });

      const dir = await firestoreGetDoc(env, 'userDirectory', a.uid).catch(() => null);
      const tokens = Array.isArray(dir?.fcmTokens) ? dir!.fcmTokens.filter((t: unknown) => typeof t === 'string') : [];
      const pushes = await enviarPush(env, tokens, a.titulo, a.mensagem).catch(() => 0);
      enviados++;
      console.log(`  aviso no app gravado; push entregue em ${pushes} de ${tokens.length} aparelho(s).`);
    } catch (e: any) {
      falhas++;
      console.error(`  FALHOU: ${e?.message || e}`);
    }
  }
  console.log(`Fim: ${enviados} aviso(s) enviado(s), ${pulados} pulado(s), ${falhas} falha(s).`);
  if (falhas > 0) process.exit(1);
}

main().catch(e => { console.error(e); process.exit(1); });
