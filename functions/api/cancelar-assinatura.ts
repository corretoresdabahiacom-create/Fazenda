// Cancela a assinatura do próprio usuário — PRIMEIRO no gateway de
// pagamento, depois no app.
//
// POR QUE ISSO MUDOU (23/09/2026): a tela "Minha Assinatura" só trocava
// o status para "Cancelada" no Firestore. Nada avisava o Mercado Pago, o
// Stripe ou o PayPal: o cartão continuava sendo cobrado todo mês, e o
// webhook do próximo pagamento aprovado gravava "Ativa" de novo.
//
// Ordem das operações, de propósito:
//   1. cancela NA HORA no gateway (ver _cancelamentoGateway.ts);
//   2. SÓ SE deu certo, marca "Cancelada" no Firestore.
//
// Direito ao resto do período (regra do dono do app): quem cancela mantém
// o acesso completo até o fim do período já pago — calculado pelo app
// (fimDoAcessoAposCancelamento em shared/acessoAssinatura.ts), não pelo
// gateway. Exceção: conta que já estava Suspensa ou Bloqueada. O
// cancelamento dela para a cobrança, mas não devolve o acesso
// (canceledBy = 'usuario_sem_periodo').

import { GoogleServiceAccountEnv, requireUser, firestoreGetDoc, firestoreMergeDoc } from './_googleAuth';
import { EnvGateways, cancelarCobrancaNoGateway } from './_cancelamentoGateway';

type Env = GoogleServiceAccountEnv & EnvGateways;

const json = (status: number, corpo: Record<string, unknown>) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Se o gateway já cancelou e o que falhou foi a gravação no Firestore,
  // a mensagem de erro NÃO pode dizer "nada foi alterado".
  let cobrancaParada = false;
  try {
    const { request, env } = context;
    const usuario = await requireUser(request, env);
    if (usuario instanceof Response) return usuario;

    if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      return json(503, { error: 'Cancelamento indisponível: o servidor não está configurado. Escreva para admmeuarmazem@gmail.com.' });
    }

    const sub = await firestoreGetDoc(env, 'subscriptions', usuario.uid);
    if (!sub) return json(404, { error: 'Nenhuma assinatura encontrada para esta conta.' });

    const statusAnterior = String(sub.status || '');
    if (statusAnterior === 'Cancelada') {
      // Já cancelada no app — mas pode ter sido pela versão antiga, que
      // não parava a cobrança. Tenta parar no gateway (repetir é seguro) e
      // não mexe em mais nada.
      await cancelarCobrancaNoGateway(env, sub, 'Cancelado pelo usuário no aplicativo Agro Gestão', usuario.uid).catch(e =>
        console.error('cancelar-assinatura: falha no gateway (conta já cancelada)', e?.message || e));
      return json(200, { ok: true, jaCancelada: true });
    }

    try {
      cobrancaParada = (await cancelarCobrancaNoGateway(env, sub, 'Cancelado pelo usuário no aplicativo Agro Gestão', usuario.uid)).canceladas > 0;
    } catch (e: any) {
      // Resposta de erro do gateway OU queda de rede no meio da chamada.
      // No segundo caso o gateway pode ter cancelado sem sabermos, então
      // a mensagem não afirma "nada foi alterado". Repetir é seguro.
      console.error('cancelar-assinatura: falha no gateway', sub.gateway, e?.message || e);
      return json(502, {
        error: 'Não consegui confirmar o cancelamento da cobrança no meio de pagamento. No app, a assinatura não foi marcada como cancelada — tente de novo em alguns minutos (pode repetir sem problema) ou escreva para admmeuarmazem@gmail.com.',
      });
    }

    const semPeriodo = statusAnterior === 'Suspensa' || statusAnterior === 'Bloqueada';
    await firestoreMergeDoc(env, 'subscriptions', usuario.uid, {
      status: 'Cancelada',
      canceledAt: new Date().toISOString(),
      canceledBy: semPeriodo ? 'usuario_sem_periodo' : 'user',
      updatedAt: new Date().toISOString(),
    });

    return json(200, { ok: true, cobrancaCancelada: cobrancaParada });
  } catch (error: any) {
    console.error('cancelar-assinatura:', error);
    return json(500, {
      error: cobrancaParada
        ? 'A cobrança recorrente foi cancelada no meio de pagamento, mas não consegui atualizar o status no app. Tente de novo — o pedido pode ser repetido com segurança.'
        : 'Falha ao cancelar. Nada foi alterado. Tente de novo ou escreva para admmeuarmazem@gmail.com.',
    });
  }
};
