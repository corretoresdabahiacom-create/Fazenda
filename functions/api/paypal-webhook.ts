// Recebe os avisos do PayPal sobre assinaturas e pagamentos.
//
// Configuração no PayPal Developer Dashboard: Apps & Credentials > sua
// app > Add Webhook > URL = https://SEU-DOMINIO/api/paypal-webhook
// Eventos: BILLING.SUBSCRIPTION.ACTIVATED, PAYMENT.SALE.COMPLETED,
// BILLING.SUBSCRIPTION.CANCELLED, PAYMENT.SALE.REFUSED
//
// Variáveis de ambiente (mesmas do create-subscription-paypal, mais):
//   PAYPAL_WEBHOOK_ID (mostrado ao criar o webhook no painel)

import { firestoreGetDoc, firestoreMergeDoc, GoogleServiceAccountEnv } from './_googleAuth';
import { lerReferencia, respostaOk, respostaParaRetentar, canceladoPorNoGateway } from './_webhookUtil';
import { EnvGateways, anterioresAposTroca } from './_cancelamentoGateway';

interface Env extends GoogleServiceAccountEnv, EnvGateways {
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_API_BASE?: string;
  PAYPAL_WEBHOOK_ID?: string;
}

async function getPaypalAccessToken(env: Env, apiBase: string): Promise<string> {
  const credentials = btoa(`${env.PAYPAL_CLIENT_ID}:${env.PAYPAL_CLIENT_SECRET}`);
  const res = await fetch(`${apiBase}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) throw new Error(`Falha ao autenticar no PayPal: ${await res.text()}`);
  const data = (await res.json()) as { access_token: string };
  return data.access_token;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const rawBody = await request.text();
    const event = JSON.parse(rawBody);
    const apiBase = env.PAYPAL_API_BASE || 'https://api-m.paypal.com';

    // Validação de autenticidade usando o próprio endpoint do PayPal — mais
    // simples e confiável do que reimplementar a verificação RSA manualmente.
    // Obrigatória: sem as credenciais configuradas, a notificação é recusada.
    if (!env.PAYPAL_WEBHOOK_ID || !env.PAYPAL_CLIENT_ID || !env.PAYPAL_CLIENT_SECRET) {
      console.warn('Credenciais de webhook do PayPal não configuradas — notificação recusada por segurança.');
      return new Response('ok', { status: 200 });
    }
    const accessToken = await getPaypalAccessToken(env, apiBase);
    const verifyRes = await fetch(`${apiBase}/v1/notifications/verify-webhook-signature`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        auth_algo: request.headers.get('paypal-auth-algo'),
        cert_url: request.headers.get('paypal-cert-url'),
        transmission_id: request.headers.get('paypal-transmission-id'),
        transmission_sig: request.headers.get('paypal-transmission-sig'),
        transmission_time: request.headers.get('paypal-transmission-time'),
        webhook_id: env.PAYPAL_WEBHOOK_ID,
        webhook_event: event,
      }),
    });
    const verifyData = (await verifyRes.json()) as { verification_status?: string };
    if (verifyData.verification_status !== 'SUCCESS') {
      console.warn('Assinatura de webhook do PayPal inválida — notificação ignorada.');
      return new Response('assinatura inválida', { status: 400 });
    }

    const resource = event.resource;

    // Aviso autêntico daqui em diante: erro nosso -> 500 para o PayPal
    // reenviar (antes devolvia 200 e o pagamento confirmado se perdia).
    try {
      // Antes de marcar "Ativa", confere no PayPal se a assinatura está
      // ATIVA agora — protege contra avisos repetidos ou fora de ordem
      // (ex: um "ACTIVATED" antigo chegando depois do cancelamento).
      const assinaturaAtiva = async (subscriptionId: unknown): Promise<boolean> => {
        if (typeof subscriptionId !== 'string' || !subscriptionId) return false;
        const res = await fetch(`${apiBase}/v1/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) throw new Error(`PayPal respondeu ${res.status} ao consultar a assinatura.`);
        const sub = (await res.json()) as { status?: string };
        return sub.status === 'ACTIVE';
      };

      if (event.event_type === 'BILLING.SUBSCRIPTION.ACTIVATED') {
        const { uid, plan } = lerReferencia(resource.custom_id);
        if (uid && (await assinaturaAtiva(resource.id))) {
          // Assinatura nova no lugar de outra: a antiga fica registrada em
          // assinaturasAnteriores, para o cancelamento alcançá-la também.
          const atual = await firestoreGetDoc(env, 'subscriptions', uid);
          const anteriores = anterioresAposTroca(atual, String(resource.id));
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            status: 'Ativa',
            gateway: 'paypal',
            externalSubscriptionId: resource.id,
            ...(anteriores ? { assinaturasAnteriores: anteriores } : {}),
            ...(plan ? { plan } : {}),
          });
        }
      }

      if (event.event_type === 'PAYMENT.SALE.COMPLETED') {
        const { uid, plan } = lerReferencia(resource.custom || resource.custom_id);
        if (uid && (await assinaturaAtiva(resource.billing_agreement_id))) {
          const atual = await firestoreGetDoc(env, 'subscriptions', uid);
          const anteriores = typeof resource.billing_agreement_id === 'string'
            ? anterioresAposTroca(atual, resource.billing_agreement_id)
            : undefined;
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            ...(anteriores ? { assinaturasAnteriores: anteriores } : {}),
            status: 'Ativa',
            gateway: 'paypal',
            // Reaponta a conta para a assinatura que está cobrando (ver o
            // mesmo comentário no webhook do Stripe).
            ...(typeof resource.billing_agreement_id === 'string'
              ? { externalSubscriptionId: resource.billing_agreement_id }
              : {}),
            lastPaymentDate: resource.create_time,
            lastPaymentValue: resource.amount?.total ? Number(resource.amount.total) : undefined,
            ...(plan ? { plan } : {}),
          });
        }
      }

      if (event.event_type === 'PAYMENT.SALE.REFUSED') {
        const { uid } = lerReferencia(resource.custom || resource.custom_id);
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        if (uid && atual?.status !== 'Cancelada') {
          // Recusa antiga reenviada depois do cancelamento não pode trocar
          // "Cancelada" por "Atrasada" — Atrasada tem acesso completo.
          await firestoreMergeDoc(env, 'subscriptions', uid, { status: 'Atrasada', gateway: 'paypal' });
        }
      }

      if (event.event_type === 'BILLING.SUBSCRIPTION.CANCELLED') {
        const { uid } = lerReferencia(resource.custom_id);
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        // Cancelamento de uma assinatura ANTIGA não derruba a nova.
        const outraAssinatura = typeof atual?.externalSubscriptionId === 'string'
          && atual.externalSubscriptionId && atual.externalSubscriptionId !== resource.id;
        if (uid && !outraAssinatura) {
          const quemCancelou = canceladoPorNoGateway(atual);
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            status: 'Cancelada',
            gateway: 'paypal',
            ...(quemCancelou ? { canceledBy: quemCancelou, canceledAt: new Date().toISOString() } : {}),
          });
        }
      }
    } catch (error: any) {
      console.error('paypal-webhook: falha ao processar aviso autêntico:', error);
      return respostaParaRetentar();
    }

    return respostaOk();
  } catch (error: any) {
    console.error('paypal-webhook error:', error);
    return new Response('ok', { status: 200 });
  }
};
