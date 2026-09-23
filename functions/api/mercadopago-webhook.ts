// Recebe os avisos do Mercado Pago quando uma assinatura é criada, um
// pagamento é aprovado/recusado, ou uma assinatura é cancelada — e
// atualiza o status real da assinatura no Firestore.
//
// Configuração necessária no painel do Mercado Pago (Suas integrações >
// Webhooks > Configurar notificações): URL = https://SEU-DOMINIO/api/mercadopago-webhook
// Eventos: "Assinaturas" (subscription_preapproval) e "Pagamentos" (payment)
//
// Variáveis de ambiente no Cloudflare Pages:
//   MERCADOPAGO_ACCESS_TOKEN   (mesma do create-subscription)
//   MERCADOPAGO_WEBHOOK_SECRET (gerada ao configurar o webhook no painel)
//   FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY (mesmas do push)

import { firestoreGetDoc, firestoreMergeDoc, GoogleServiceAccountEnv } from './_googleAuth';
import {
  iguaisTempoConstante, planoValido, respostaOk, respostaParaRetentar,
  pagamentoAnteriorAoCancelamento, canceladoPorNoGateway,
} from './_webhookUtil';
import { EnvGateways, anterioresAposTroca } from './_cancelamentoGateway';

interface Env extends GoogleServiceAccountEnv, EnvGateways {
  MERCADOPAGO_ACCESS_TOKEN?: string;
  MERCADOPAGO_WEBHOOK_SECRET?: string;
}

async function verifyMpSignature(
  xSignature: string,
  xRequestId: string | null,
  dataId: string | null,
  secret: string,
): Promise<boolean> {
  let ts: string | null = null;
  let v1: string | null = null;
  for (const part of xSignature.split(',')) {
    const [k, v] = part.trim().split('=');
    if (k === 'ts') ts = v;
    else if (k === 'v1') v1 = v;
  }
  if (!ts || !v1) return false;

  const parts: string[] = [];
  if (dataId) parts.push(`id:${dataId.toLowerCase()}`);
  if (xRequestId) parts.push(`request-id:${xRequestId}`);
  parts.push(`ts:${ts}`);
  const manifest = parts.join(';') + ';';

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(manifest));
  const hex = Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return iguaisTempoConstante(hex, v1);
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    const url = new URL(request.url);
    const bodyText = await request.text();
    const body = bodyText ? JSON.parse(bodyText) : {};

    const dataId = body?.data?.id || url.searchParams.get('data.id') || url.searchParams.get('id');
    const type = body?.type || url.searchParams.get('type') || url.searchParams.get('topic');

    // Validação de autenticidade OBRIGATÓRIA — sem a chave secreta
    // configurada, nenhuma notificação é processada (por segurança, nunca
    // confiamos num aviso não assinado, mesmo que pareça legítimo).
    if (!env.MERCADOPAGO_WEBHOOK_SECRET) {
      console.warn('MERCADOPAGO_WEBHOOK_SECRET não configurado — notificação recusada por segurança.');
      return new Response('ok', { status: 200 });
    }
    const xSignature = request.headers.get('x-signature');
    const xRequestId = request.headers.get('x-request-id');
    const valid = xSignature ? await verifyMpSignature(xSignature, xRequestId, dataId, env.MERCADOPAGO_WEBHOOK_SECRET) : false;
    if (!valid) {
      console.warn('Assinatura de webhook do Mercado Pago inválida — notificação ignorada.');
      return new Response('ok', { status: 200 }); // 200 para o MP não ficar retentando um payload malicioso
    }

    if (!dataId || !type) {
      return new Response('ok', { status: 200 });
    }

    if (!env.MERCADOPAGO_ACCESS_TOKEN) {
      console.warn('MERCADOPAGO_ACCESS_TOKEN não configurado — não é possível consultar detalhes do evento.');
      return new Response('ok', { status: 200 });
    }

    // Aviso autêntico daqui em diante: erro nosso -> 500 para o Mercado
    // Pago reenviar (antes devolvia 200 e o pagamento se perdia).
    try {
      if (type === 'subscription_preapproval' || type === 'preapproval') {
        const res = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(dataId)}`, {
          headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}` },
        });
        if (!res.ok) throw new Error(`Mercado Pago respondeu ${res.status} ao consultar a assinatura.`);
        const preapproval = (await res.json()) as any;
        const uid = preapproval.external_reference;
        if (uid) {
          // O plano vem do título criado no checkout: "Agro Gestão — Plano X".
          const plan = planoValido(String(preapproval.reason || '').split('Plano ').pop());
          const atual = await firestoreGetDoc(env, 'subscriptions', uid);
          const idNoApp = typeof atual?.externalSubscriptionId === 'string' ? atual.externalSubscriptionId : '';
          const agora = new Date().toISOString();

          if (preapproval.status === 'authorized') {
            // Pagamento confirmado: esta passa a ser a assinatura da conta
            // (inclusive quando é uma assinatura NOVA de quem tinha
            // cancelado). Se havia outra (Stripe, PayPal ou outro checkout
            // do Mercado Pago), ela fica registrada em assinaturasAnteriores
            // para o cancelamento alcançá-la também.
            const anteriores = anterioresAposTroca(atual, String(preapproval.id));
            await firestoreMergeDoc(env, 'subscriptions', uid, {
              ...(anteriores ? { assinaturasAnteriores: anteriores } : {}),
              status: 'Ativa',
              gateway: 'mercadopago',
              externalSubscriptionId: preapproval.id,
              currentPeriodStart: preapproval.auto_recurring?.start_date,
              currentPeriodEnd: preapproval.auto_recurring?.end_date,
              checkoutPendente: null,
              ...(plan ? { plan } : {}),
            });
          } else if (preapproval.status === 'paused' || preapproval.status === 'cancelled') {
            // Pausa/cancelamento só valem para a assinatura QUE ESTÁ NA
            // CONTA. Um checkout antigo, ou um que a pessoa abriu e
            // abandonou (o Mercado Pago o encerra como "cancelled"), não
            // pode derrubar a assinatura nova nem transformar um teste em
            // "Cancelada".
            if (!idNoApp || idNoApp !== preapproval.id) {
              if (atual?.checkoutPendente?.id === preapproval.id) {
                await firestoreMergeDoc(env, 'subscriptions', uid, { checkoutPendente: null });
              }
              return respostaOk();
            }
            const novoStatus = preapproval.status === 'paused' ? 'Suspensa' : 'Cancelada';
            const quemCancelou = novoStatus === 'Cancelada' ? canceladoPorNoGateway(atual) : undefined;
            await firestoreMergeDoc(env, 'subscriptions', uid, {
              status: novoStatus,
              ...(quemCancelou ? { canceledBy: quemCancelou, canceledAt: agora } : {}),
              gateway: 'mercadopago',
            });
          } else {
            // "pending" (e qualquer status desconhecido): a pessoa ABRIU o
            // checkout, mas o pagamento não foi confirmado.
            //
            // ANTES: isto gravava status "Teste" + externalSubscriptionId,
            // e o id fazia o teste nunca vencer — quem abria o pagamento e
            // desistia ficava com acesso completo para sempre. Também
            // sobrescrevia o id da assinatura real de quem já pagava.
            //
            // Agora só fica registrado que há um checkout pendente (o
            // lembrete de pagamento usa isso). Status, gateway e id da
            // assinatura não mudam: sem confirmação, o prazo do teste vale.
            // Sem registro de assinatura na conta, nada é gravado: um
            // documento só com "checkoutPendente" (sem status) faria o app
            // tratar a conta como acesso completo para sempre.
            if (!atual) return respostaOk();
            await firestoreMergeDoc(env, 'subscriptions', uid, {
              checkoutPendente: {
                gateway: 'mercadopago',
                id: String(preapproval.id || ''),
                desde: atual?.checkoutPendente?.id === preapproval.id && atual?.checkoutPendente?.desde
                  ? atual.checkoutPendente.desde
                  : agora,
              },
            });
          }
        }
      }

      if (type === 'payment') {
        const res = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(dataId)}`, {
          headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}` },
        });
        if (!res.ok) throw new Error(`Mercado Pago respondeu ${res.status} ao consultar o pagamento.`);
        const payment = (await res.json()) as any;
        const uid = payment.external_reference;
        // ANTES: qualquer status diferente de "approved" virava "Atrasada" —
        // inclusive "pending"/"in_process" (Pix/boleto ainda não compensado),
        // marcando como inadimplente quem acabou de pagar. Agora só recusa,
        // cancelamento, estorno e chargeback contam como problema.
        const problemas = ['rejected', 'cancelled', 'refunded', 'charged_back'];
        const atual = uid ? await firestoreGetDoc(env, 'subscriptions', uid) : null;
        if (uid && payment.status === 'approved') {
          // Reenvio de um pagamento de ANTES do cancelamento: não reativa.
          if (pagamentoAnteriorAoCancelamento(atual, payment.date_approved || payment.date_created)) {
            return respostaOk();
          }
          await firestoreMergeDoc(env, 'subscriptions', uid, {
            status: 'Ativa',
            gateway: 'mercadopago',
            lastPaymentDate: payment.date_approved || payment.date_created,
            lastPaymentValue: payment.transaction_amount,
          });
        } else if (uid && problemas.includes(payment.status) && atual?.status !== 'Cancelada') {
          // Recusa antiga reenviada depois do cancelamento não pode trocar
          // "Cancelada" por "Atrasada" — Atrasada tem acesso completo.
          await firestoreMergeDoc(env, 'subscriptions', uid, { status: 'Atrasada', gateway: 'mercadopago' });
        }
      }
    } catch (error: any) {
      console.error('mercadopago-webhook: falha ao processar aviso autêntico:', error);
      return respostaParaRetentar();
    }

    return respostaOk();
  } catch (error: any) {
    console.error('mercadopago-webhook error:', error);
    // Mesmo em erro, responde 200 para o Mercado Pago não ficar retentando
    // indefinidamente um payload que sempre vai falhar da mesma forma —
    // o erro já foi registrado no log para investigação manual.
    return new Response('ok', { status: 200 });
  }
};
