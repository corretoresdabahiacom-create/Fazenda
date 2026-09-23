/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Tarefa diária: lembra quem terminou o teste sem confirmar o pagamento.
//
// Roda no GitHub Actions (.github/workflows/lembrete-pagamento.yml), não
// no Cloudflare: o plano gratuito do Cloudflare limita cada execução a
// 10 ms de CPU e as Pages Functions não têm tarefa agendada — o mesmo
// motivo pelo qual a planilha da Epagri já roda lá.
//
// O que faz, para cada assinatura em "Teste" com o prazo vencido e que
// ainda não recebeu todos os lembretes (regra em shared/lembretePagamento.ts):
//   1. cria um aviso INDIVIDUAL no app (aparece no Painel da pessoa);
//   2. manda notificação push para os aparelhos dela, se ela ativou;
//   3. anota na assinatura quantos lembretes já foram e quando.
// O acesso em si já está cortado pelas regras (somente leitura): esta
// tarefa só avisa.
//
// Uso:
//   npx tsx scripts/lembrete-pagamento.ts            → envia de verdade
//   npx tsx scripts/lembrete-pagamento.ts --simular  → só lista, não envia nada
// Precisa de FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL e FIREBASE_PRIVATE_KEY
// (as mesmas do Cloudflare), como segredos do repositório no GitHub.

import {
  getGoogleAccessToken, firestoreGetDoc, firestoreMergeDoc, firestoreQueryByFieldIn,
  type GoogleServiceAccountEnv,
} from '../functions/api/_googleAuth';
import { proximoLembrete, textoDoLembrete } from '../shared/lembretePagamento';

const LIMITE_CONSULTA = 1000;
const simular = process.argv.includes('--simular');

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
          data: { tipo: 'lembrete_pagamento' },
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
  const assinaturas = await firestoreQueryByFieldIn(env, 'subscriptions', 'status', ['Teste', 'Trial'], LIMITE_CONSULTA);
  console.log(`${assinaturas.length} conta(s) em teste encontradas.${simular ? ' (SIMULAÇÃO: nada será enviado)' : ''}`);
  if (assinaturas.length >= LIMITE_CONSULTA) {
    // A consulta não tem ordem nem paginação: contas além do limite podem
    // ficar sem lembrete. Isto só aparece com muitas contas em teste —
    // quando acontecer, é hora de paginar a consulta.
    console.warn(`ATENÇÃO: atingiu o limite de ${LIMITE_CONSULTA} contas; algumas podem ter ficado sem lembrete. Avise o desenvolvedor.`);
  }

  let enviados = 0;
  let falhas = 0;
  for (const sub of assinaturas) {
    const uid = sub.__id as string;
    const numero = proximoLembrete(sub, agora);
    if (numero === null) continue;
    const { titulo, mensagem } = textoDoLembrete(sub, numero);
    console.log(`→ ${sub.email || uid}: lembrete nº ${numero}${sub.checkoutPendente?.id ? ' (checkout pendente)' : ''}`);
    if (simular) continue;

    try {
      const dir = await firestoreGetDoc(env, 'userDirectory', uid).catch(() => null);
      if (dir?.deleted) {
        console.log('  conta marcada como excluída no Painel Admin: pulada.');
        continue;
      }

      // O contador é gravado PRIMEIRO. Se algo falhar depois, a pessoa
      // perde este lembrete (e recebe o próximo na semana seguinte) — em
      // vez de receber o mesmo aviso de novo, com o "fechar" desfeito.
      await firestoreMergeDoc(env, 'subscriptions', uid, {
        lembretePagamentoEnviados: numero,
        lembretePagamentoUltimoEm: agora.toISOString(),
      });

      // Id fixo por conta e número: o mesmo lembrete nunca vira dois avisos.
      const idAviso = `lembrete_pagamento_${uid}_${numero}`;
      await firestoreMergeDoc(env, 'adminNotifications', idAviso, {
        id: idAviso,
        title: titulo,
        message: mensagem,
        targetType: 'individual',
        targetUserId: uid,
        createdAt: agora.toISOString(),
        createdBy: 'lembrete automático',
        readBy: [],
      });

      const tokens = Array.isArray(dir?.fcmTokens) ? dir!.fcmTokens.filter((t: unknown) => typeof t === 'string') : [];
      const pushes = await enviarPush(env, tokens, titulo, mensagem).catch(() => 0);
      enviados++;
      console.log(`  aviso no app gravado; push entregue em ${pushes} de ${tokens.length} aparelho(s).`);
    } catch (e: any) {
      falhas++;
      console.error(`  FALHOU para ${uid}: ${e?.message || e}`);
    }
  }

  console.log(`Fim: ${enviados} lembrete(s) enviado(s), ${falhas} falha(s).`);
  if (falhas > 0) process.exit(1);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
