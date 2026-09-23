// Cancela a assinatura do próprio usuário — PRIMEIRO no gateway de
// pagamento, depois no app.
//
// POR QUE ISSO MUDOU (23/09/2026): a tela "Minha Assinatura" só trocava
// o status para "Cancelada" no Firestore. Nada avisava o Mercado Pago, o
// Stripe ou o PayPal: o cartão continuava sendo cobrado todo mês, e o
// webhook do próximo pagamento aprovado gravava "Ativa" de novo. O
// usuário achava que tinha cancelado e seguia pagando.
//
// Ordem das operações, de propósito:
//   1. cancela no gateway;
//   2. SÓ SE deu certo, marca "Cancelada" no Firestore.
// Se o gateway falhar, nada muda no app e a pessoa recebe o erro — é
// melhor "não consegui cancelar, tente de novo" do que "cancelado" com a
// cobrança ainda ativa.
//
// Direito ao resto do período (regra do dono do app): quem cancela mantém
// o acesso completo até o fim do período já pago — ver
// fimDoAcessoAposCancelamento em shared/acessoAssinatura.ts. No Stripe o
// cancelamento é "no fim do período" (cancel_at_period_end), então a
// fatura já paga é respeitada lá também. Exceção: conta que já estava
// Suspensa ou Bloqueada. O cancelamento dela para a cobrança, mas não
// devolve o acesso (canceledBy = 'usuario_sem_periodo').

import {
  GoogleServiceAccountEnv,
  requireUser,
  firestoreGetDoc,
  firestoreMergeDoc,
} from './_googleAuth';

interface Env extends GoogleServiceAccountEnv {
  MERCADOPAGO_ACCESS_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_API_BASE?: string;
}

const json = (status: number, corpo: Record<string, unknown>) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

class FalhaNoGateway extends Error {}

async function cancelarNoMercadoPago(env: Env, id: string) {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) throw new FalhaNoGateway('Mercado Pago não configurado no servidor.');
  const res = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled' }),
  });
  if (res.ok) return;
  const texto = await res.text();
  // Já cancelada lá (no site do Mercado Pago, ou numa tentativa anterior
  // cuja resposta se perdeu): o objetivo — parar a cobrança — já está
  // cumprido. Sem esta conferência, a pessoa nunca mais conseguia
  // cancelar pelo app.
  const consulta = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}` },
  }).catch(() => null);
  if (consulta?.ok) {
    const atual = (await consulta.json().catch(() => ({}))) as { status?: string };
    if (atual.status === 'cancelled') return;
  }
  throw new FalhaNoGateway(`Mercado Pago respondeu ${res.status}: ${texto.slice(0, 200)}`);
}

async function cancelarNoStripe(env: Env, id: string) {
  if (!env.STRIPE_SECRET_KEY) throw new FalhaNoGateway('Stripe não configurado no servidor.');
  // cancel_at_period_end: para de renovar, mas mantém a assinatura até o
  // fim do período que a pessoa já pagou. Quando ele acaba, o Stripe
  // manda customer.subscription.deleted e o webhook grava "Cancelada".
  const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ cancel_at_period_end: 'true' }),
  });
  if (res.ok) return;
  const texto = await res.text();
  // O Stripe recusa alterar uma assinatura já encerrada. Se ela já está
  // "canceled" (ou já marcada para encerrar), a cobrança já parou.
  const consulta = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  }).catch(() => null);
  if (consulta?.ok) {
    const atual = (await consulta.json().catch(() => ({}))) as { status?: string; cancel_at_period_end?: boolean };
    if (atual.status === 'canceled' || atual.cancel_at_period_end === true) return;
  }
  throw new FalhaNoGateway(`Stripe respondeu ${res.status}: ${texto.slice(0, 200)}`);
}

async function cancelarNoPaypal(env: Env, id: string) {
  if (!env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) throw new FalhaNoGateway('PayPal não configurado no servidor.');
  const apiBase = env.PAYPAL_API_BASE || 'https://api-m.paypal.com';
  const tokenRes = await fetch(`${apiBase}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!tokenRes.ok) throw new FalhaNoGateway(`Falha ao autenticar no PayPal (${tokenRes.status}).`);
  const { access_token } = (await tokenRes.json()) as { access_token: string };
  const res = await fetch(`${apiBase}/v1/billing/subscriptions/${encodeURIComponent(id)}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Cancelado pelo usuário no aplicativo Agro Gestão' }),
  });
  if (res.status === 204) return;
  // 422 SUBSCRIPTION_STATUS_INVALID = a assinatura já não está ativa lá
  // (cancelada antes, direto no site do PayPal). Para o nosso objetivo —
  // parar a cobrança — isso é sucesso.
  const texto = await res.text();
  if (res.status === 422 && texto.includes('SUBSCRIPTION_STATUS_INVALID')) return;
  throw new FalhaNoGateway(`PayPal respondeu ${res.status}: ${texto.slice(0, 200)}`);
}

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
    if (statusAnterior === 'Cancelada') return json(200, { ok: true, jaCancelada: true });

    const externo = typeof sub.externalSubscriptionId === 'string' ? sub.externalSubscriptionId : '';
    const gateway = String(sub.gateway || '');
    if (externo) {
      try {
        if (gateway === 'mercadopago') await cancelarNoMercadoPago(env, externo);
        else if (gateway === 'stripe') await cancelarNoStripe(env, externo);
        else if (gateway === 'paypal') await cancelarNoPaypal(env, externo);
        else {
          return json(409, {
            error: 'Não foi possível identificar a forma de pagamento desta assinatura. Escreva para admmeuarmazem@gmail.com para cancelar.',
          });
        }
      } catch (e: any) {
        // Qualquer falha aqui — resposta de erro do gateway OU queda de
        // rede no meio da chamada. No segundo caso o gateway pode ter
        // cancelado sem conseguirmos saber, então a mensagem não afirma
        // "nada foi alterado". Repetir é seguro: cada gateway acima trata
        // "já estava cancelada" como sucesso.
        console.error('cancelar-assinatura: falha no gateway', gateway, e?.message || e);
        return json(502, {
          error: 'Não consegui confirmar o cancelamento da cobrança no meio de pagamento. A assinatura continua ativa no app — tente de novo em alguns minutos (pode repetir sem problema) ou escreva para admmeuarmazem@gmail.com.',
        });
      }
      cobrancaParada = true;
    }
    // Sem externalSubscriptionId não há cobrança recorrente para parar
    // (teste sem forma de pagamento): basta marcar no app.

    const semPeriodo = statusAnterior === 'Suspensa' || statusAnterior === 'Bloqueada';
    await firestoreMergeDoc(env, 'subscriptions', usuario.uid, {
      status: 'Cancelada',
      canceledAt: new Date().toISOString(),
      canceledBy: semPeriodo ? 'usuario_sem_periodo' : 'user',
      updatedAt: new Date().toISOString(),
    });

    return json(200, { ok: true, cobrancaCancelada: !!externo });
  } catch (error: any) {
    console.error('cancelar-assinatura:', error);
    return json(500, {
      error: cobrancaParada
        ? 'A cobrança recorrente foi cancelada no meio de pagamento, mas não consegui atualizar o status no app. Tente de novo — o pedido pode ser repetido com segurança.'
        : 'Falha ao cancelar. Nada foi alterado. Tente de novo ou escreva para admmeuarmazem@gmail.com.',
    });
  }
};
