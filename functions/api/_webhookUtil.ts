// Utilitários comuns aos webhooks de pagamento.

import { PLAN_PRICES } from './_planPrice';

const PLANOS_VALIDOS = new Set([...Object.keys(PLAN_PRICES), 'Agro Total']);

/** "uid|plano" (PayPal custom_id) ou só "uid" (formato antigo). */
export function lerReferencia(ref: unknown): { uid: string | null; plan: string | null } {
  const [uid, plan] = String(ref || '').split('|');
  return {
    uid: uid && /^[A-Za-z0-9_-]{1,128}$/.test(uid) ? uid : null,
    plan: plan && PLANOS_VALIDOS.has(plan) ? plan : null,
  };
}

export function planoValido(plan: unknown): string | null {
  return typeof plan === 'string' && PLANOS_VALIDOS.has(plan) ? plan : null;
}

/** Comparação de strings em tempo constante (assinaturas HMAC). */
export function iguaisTempoConstante(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// Depois que a assinatura do aviso foi validada, um erro nosso (ex:
// Firestore fora do ar) precisa devolver 5xx para o gateway TENTAR DE
// NOVO. Antes todo erro devolvia 200 e o pagamento confirmado se perdia:
// o cliente pagava e a conta não era ativada.
export const respostaParaRetentar = () => new Response('erro temporário', { status: 500 });
export const respostaOk = () => new Response('ok', { status: 200 });

// ---------------------------------------------------------------------------
// Cancelamento x webhooks (23/09/2026)
//
// O cancelamento pelo app (/api/cancelar-assinatura) para a cobrança no
// gateway e marca "Cancelada". Os webhooks de pagamento, porém, gravam
// "Ativa" a cada pagamento aprovado — e gateways REENVIAM avisos antigos
// (retentativa depois de um erro, "payment.updated" etc.). Sem as duas
// funções abaixo, o reenvio de um pagamento de ANTES do cancelamento
// desfazia o cancelamento para sempre.
// ---------------------------------------------------------------------------

/**
 * true quando o pagamento é anterior (ou igual) ao cancelamento já
 * registrado — ou seja, é um aviso velho e NÃO pode reativar a conta.
 * Pagamento sem data legível, ou conta que não está cancelada, devolve
 * false (o webhook segue como sempre).
 */
export function pagamentoAnteriorAoCancelamento(
  assinaturaAtual: Record<string, any> | null | undefined,
  dataDoPagamento: unknown,
): boolean {
  if (!assinaturaAtual || assinaturaAtual.status !== 'Cancelada') return false;
  const cancelou = Date.parse(String(assinaturaAtual.canceledAt || ''));
  const pagou = Date.parse(String(dataDoPagamento || ''));
  if (!isFinite(cancelou) || !isFinite(pagou)) return false;
  return pagou <= cancelou;
}

/**
 * Quem cancelou, quando o aviso de cancelamento vem do GATEWAY (a pessoa
 * cancelou no site do Mercado Pago/Stripe/PayPal, ou o gateway encerrou).
 *  - já estava Cancelada no app: mantém o que está (undefined = não mexe);
 *  - estava Suspensa/Bloqueada: 'usuario_sem_periodo' — cancelar não
 *    devolve o acesso que o admin tirou;
 *  - qualquer outro caso: 'user' — tem direito ao resto do período.
 * Gravar sempre um valor explícito também apaga um 'admin' antigo, de um
 * cancelamento anterior, que negaria o período a quem tem direito.
 */
export function canceladoPorNoGateway(assinaturaAtual: Record<string, any> | null | undefined): string | undefined {
  const status = String(assinaturaAtual?.status || '');
  if (status === 'Cancelada') return undefined;
  if (status === 'Suspensa' || status === 'Bloqueada') return 'usuario_sem_periodo';
  return 'user';
}
