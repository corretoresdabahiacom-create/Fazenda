// Recebe os avisos do Stripe quando uma assinatura é criada, um
// pagamento é confirmado, ou uma assinatura é cancelada.
//
// Configuração no Dashboard do Stripe: Developers > Webhooks > Add
// endpoint > URL = https://SEU-DOMINIO/api/stripe-webhook
// Eventos: checkout.session.completed, invoice.paid, invoice.payment_failed,
// customer.subscription.deleted
//
// Variáveis de ambiente no Cloudflare Pages:
//   STRIPE_SECRET_KEY (mesma do create-subscription-stripe)
//   STRIPE_WEBHOOK_SECRET (gerado ao criar o endpoint no Dashboard, começa com whsec_)
//   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY

import { firestoreGetDoc, firestoreMergeDoc, GoogleServiceAccountEnv } from './_googleAuth';
import {
  iguaisTempoConstante, planoValido, respostaOk, respostaParaRetentar,
  pagamentoAnteriorAoCancelamento, canceladoPorNoGateway,
} from './_webhookUtil';
import { EnvGateways, anterioresAposTroca } from './_cancelamentoGateway';

// Janela aceita entre a assinatura do Stripe e o recebimento (recomendação
// oficial: 5 min). Sem ela, um aviso antigo capturado poderia ser
// reenviado depois — ex: reativar uma assinatura já cancelada.
const TOLERANCIA_SEGUNDOS = 300;

interface Env extends GoogleServiceAccountEnv, EnvGateways {
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
}

async function verifyStripeSignature(payload: string, header: string, secret: string): Promise<boolean> {
  let timestamp: string | undefined;
  const assinaturas: string[] = []; // pode haver mais de uma v1 (troca de segredo)
  for (const part of header.split(',')) {
    const idx = part.indexOf('=');
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k === 't') timestamp = v;
    else if (k === 'v1') assinaturas.push(v);
  }
  if (!timestamp || assinaturas.length === 0) return false;
  const idade = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(idade) || idade > TOLERANCIA_SEGUNDOS) return false;

  const signedPayload = `${timestamp}.${payload}`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const computed = await crypto.subtle.sign('HMAC', key, encoder.encode(signedPayload));
  const computedHex = Array.from(new Uint8Array(computed)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return assinaturas.some((sig) => iguaisTempoConstante(computedHex, sig));
}

// Confere no próprio Stripe se a assinatura está ativa AGORA antes de
// marcar "Ativa". Protege contra avisos fora de ordem (ex: uma nova
// tentativa de "invoice.paid" chegando depois do cancelamento).
async function assinaturaStripeAtiva(env: Env, subscriptionId: unknown): Promise<boolean | null> {
  if (!env.STRIPE_SECRET_KEY || typeof subscriptionId !== 'string') return null;
  const res = await fetch(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` },
  });
  if (!res.ok) throw new Error(`Stripe respondeu ${res.status} ao consultar a assinatura.`);
  const sub = (await res.json()) as { status?: string };
  return sub.status === 'active' || sub.status === 'trialing';
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const rawBody = await request.text();
    const sigHeader = request.headers.get('stripe-signature');

    if (!env.STRIPE_WEBHOOK_SECRET) {
      console.warn('STRIPE_WEBHOOK_SECRET não configurado — notificação recusada por segurança.');
      return respostaParaRetentar(); // o Stripe tenta de novo quando a variável for configurada
    }
    const valid = sigHeader ? await verifyStripeSignature(rawBody, sigHeader, env.STRIPE_WEBHOOK_SECRET) : false;
    if (!valid) {
      console.warn('Assinatura de webhook do Stripe inválida ou antiga — notificação ignorada.');
      return new Response('assinatura inválida', { status: 400 });
    }

    const event = JSON.parse(rawBody);
    const obj = event.data?.object;

    // A partir daqui o aviso é autêntico: qualquer erro nosso devolve 500
    // para o Stripe reenviar (antes devolvia 200 e o pagamento se perdia).
    try {

      if (event.type === 'checkout.session.completed') {
        const uid = obj.client_reference_id || obj.metadata?.uid;
        const ativa = await assinaturaStripeAtiva(env, obj.subscription);
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        // Defesa extra: o cancelamento pelo app encerra a assinatura na
        // hora no Stripe (DELETE), então a checagem acima já barra reenvios
        // dela — mas se essa consulta falhar (null), um reenvio antigo
        // passaria. Só um reenvio da MESMA assinatura pode ser
        // "antigo"; assinatura diferente da gravada é, por definição, uma
        // nova (quem cancelou e assinou de novo) e sempre vale. A data
        // usada é a do EVENTO (event.created, mantida nos reenvios), não
        // a da sessão de checkout — que pode ter sido aberta antes do
        // cancelamento e concluída depois.
        const mesmaAssinatura = !!obj.subscription && obj.subscription === atual?.externalSubscriptionId;
        const antigo = mesmaAssinatura && pagamentoAnteriorAoCancelamento(
          atual, event.created ? new Date(event.created * 1000).toISOString() : null,
        );
        if (uid && ativa !== false && !antigo) {
          const plan = planoValido(obj.metadata?.plan);
          // Assinatura nova no lugar de outra: a antiga fica registrada em
          // assinaturasAnteriores, para o cancelamento alcançá-la também.
          const anteriores = typeof obj.subscription === 'string' ? anterioresAposTroca(atual, obj.subscription) : undefined;
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            ...(anteriores ? { assinaturasAnteriores: anteriores } : {}),
            status: 'Ativa',
            gateway: 'stripe',
            externalSubscriptionId: obj.subscription,
            externalCustomerId: obj.customer,
            ...(plan ? { plan } : {}),
          });
        }
      }

      if (event.type === 'invoice.paid') {
        // API nova do Stripe move esses campos para obj.parent.subscription_details.
        const detalhes = obj.subscription_details || obj.parent?.subscription_details;
        const uid = detalhes?.metadata?.uid;
        const ativa = await assinaturaStripeAtiva(env, obj.subscription || detalhes?.subscription);
        const pagoEm = new Date(obj.status_transitions?.paid_at ? obj.status_transitions.paid_at * 1000 : Date.now()).toISOString();
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        if (uid && ativa !== false && !pagamentoAnteriorAoCancelamento(atual, pagoEm)) {
          const plan = planoValido(detalhes?.metadata?.plan);
          // Fatura de R$ 0 (a que abre o teste de 7 dias com cartão) NÃO é
          // pagamento: se virasse lastPaymentDate, quem cancelasse no 1º
          // dia do teste ganharia um mês inteiro em vez do resto do teste.
          const houvePagamento = Number(obj.amount_paid) > 0;
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            ...(plan ? { plan } : {}),
            status: 'Ativa',
            gateway: 'stripe',
            // O id da assinatura vai junto: se outro gateway o tinha
            // sobrescrito (versão antiga do webhook do Mercado Pago), a
            // conta volta a apontar para a assinatura que está cobrando —
            // e o botão "Cancelar" volta a alcançá-la.
            ...(typeof (obj.subscription || detalhes?.subscription) === 'string'
              ? {
                  externalSubscriptionId: obj.subscription || detalhes?.subscription,
                  ...(() => {
                    const ant = anterioresAposTroca(atual, obj.subscription || detalhes?.subscription);
                    return ant ? { assinaturasAnteriores: ant } : {};
                  })(),
                }
              : {}),
            ...(houvePagamento ? { lastPaymentDate: pagoEm, lastPaymentValue: obj.amount_paid / 100 } : {}),
            currentPeriodEnd: obj.lines?.data?.[0]?.period?.end
              ? new Date(obj.lines.data[0].period.end * 1000).toISOString()
              : undefined,
          });
        }
      }

      if (event.type === 'invoice.payment_failed') {
        const uid = (obj.subscription_details || obj.parent?.subscription_details)?.metadata?.uid;
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        if (uid && atual?.status !== 'Cancelada') {
          // Recusa antiga reenviada depois do cancelamento não pode trocar
          // "Cancelada" por "Atrasada" — Atrasada tem acesso completo.
          await firestoreMergeDoc(env, 'subscriptions', uid, { status: 'Atrasada', gateway: 'stripe' });
        }
      }

      if (event.type === 'customer.subscription.deleted') {
        const uid = obj.metadata?.uid;
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        // O fim de uma assinatura ANTIGA (quem cancelou e assinou de novo
        // durante o período restante) não pode derrubar a nova.
        const outraAssinatura = typeof atual?.externalSubscriptionId === 'string'
          && atual.externalSubscriptionId && atual.externalSubscriptionId !== obj.id;
        if (uid && !outraAssinatura) {
          const quemCancelou = canceladoPorNoGateway(atual);
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            status: 'Cancelada',
            gateway: 'stripe',
            ...(quemCancelou ? { canceledBy: quemCancelou, canceledAt: new Date().toISOString() } : {}),
          });
        }
      }

    } catch (error: any) {
      console.error('stripe-webhook: falha ao processar aviso autêntico:', error);
      return respostaParaRetentar();
    }

    return respostaOk();
  } catch (error: any) {
    console.error('stripe-webhook error:', error);
    return new Response('requisição inválida', { status: 400 });
  }
};
