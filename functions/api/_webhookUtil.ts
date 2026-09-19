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
