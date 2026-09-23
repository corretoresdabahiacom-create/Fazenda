// Cancelamento da cobrança recorrente no gateway de pagamento — usado
// pelo cancelamento do próprio usuário (/api/cancelar-assinatura) e pelo
// cancelamento feito pelo admin (/api/admin-cancelar-assinatura).
//
// Regra do dono do app (23/09/2026): cancelar no Agro Gestão, pelo
// usuário OU pelo admin, cancela NA HORA também no Mercado Pago, no
// Stripe ou no PayPal. Nada de "cancelar também lá, à mão".
//
// Cada gateway trata "já estava cancelada" como sucesso, então repetir a
// chamada é seguro.

export interface EnvGateways {
  MERCADOPAGO_ACCESS_TOKEN?: string;
  STRIPE_SECRET_KEY?: string;
  PAYPAL_CLIENT_ID?: string;
  PAYPAL_CLIENT_SECRET?: string;
  PAYPAL_API_BASE?: string;
}

export class FalhaNoGateway extends Error {}

// SEGURANÇA — cada função abaixo CONFERE O DONO antes de cancelar.
// Os ids vêm do documento de assinatura no Firestore, e registros antigos
// podem ter sido criados pelo próprio usuário com qualquer id dentro (a
// regra de criação só passou a fechar os campos em 23/09/2026). Sem esta
// conferência, alguém poderia gravar o id da assinatura de OUTRO cliente
// e pedir ao servidor — que usa as chaves do app — para cancelá-la.
// O dono é o uid que o próprio app gravou no gateway ao criar o checkout:
// external_reference (Mercado Pago), metadata.uid (Stripe) e custom_id
// "uid|plano" (PayPal).
//
// Resultado de cada uma: 'cancelada' (estava ativa e foi cancelada agora),
// 'nada_a_fazer' (já encerrada, inexistente, ou de outro dono — nesse caso
// fica no log). Qualquer outra falha lança FalhaNoGateway.

type Resultado = 'cancelada' | 'nada_a_fazer' | 'de_outro_dono';

// 400/403/404 na CONSULTA = id que não existe (mais) nesta conta do
// gateway — malformado, de outra conta de lojista, ou apagado. Não há
// cobrança nossa ali. Tratar como falha travaria o cancelamento da conta
// inteira por causa de um id velho. (401 continua sendo erro: é a nossa
// chave que está errada.)
const NAO_E_NOSSA = [400, 403, 404];

async function cancelarNoMercadoPago(env: EnvGateways, id: string, uid: string): Promise<Resultado> {
  if (!env.MERCADOPAGO_ACCESS_TOKEN) throw new FalhaNoGateway('Mercado Pago não configurado no servidor.');
  const url = `https://api.mercadopago.com/preapproval/${encodeURIComponent(id)}`;
  const consulta = await fetch(url, { headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}` } });
  if (NAO_E_NOSSA.includes(consulta.status)) return 'nada_a_fazer';
  if (!consulta.ok) throw new FalhaNoGateway(`Mercado Pago respondeu ${consulta.status} ao consultar a assinatura.`);
  const atual = (await consulta.json()) as { status?: string; external_reference?: string };
  if (String(atual.external_reference || '') !== uid) {
    console.error('Mercado Pago: assinatura de outro dono ignorada', id);
    return 'de_outro_dono';
  }
  if (atual.status === 'cancelled' || atual.status === 'finished') return 'nada_a_fazer';
  const res = await fetch(url, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'cancelled' }),
  });
  if (!res.ok) throw new FalhaNoGateway(`Mercado Pago respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return 'cancelada';
}

const STRIPE_ENCERRADAS = ['canceled', 'incomplete_expired'];

async function cancelarNoStripe(env: EnvGateways, id: string, uid: string): Promise<Resultado> {
  if (!env.STRIPE_SECRET_KEY) throw new FalhaNoGateway('Stripe não configurado no servidor.');
  const url = `https://api.stripe.com/v1/subscriptions/${encodeURIComponent(id)}`;
  const consulta = await fetch(url, { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
  if (NAO_E_NOSSA.includes(consulta.status)) return 'nada_a_fazer';
  if (!consulta.ok) throw new FalhaNoGateway(`Stripe respondeu ${consulta.status} ao consultar a assinatura.`);
  const atual = (await consulta.json()) as { status?: string; metadata?: { uid?: string } };
  if (String(atual.metadata?.uid || '') !== uid) {
    console.error('Stripe: assinatura de outro dono ignorada', id);
    return 'de_outro_dono';
  }
  if (STRIPE_ENCERRADAS.includes(String(atual.status))) return 'nada_a_fazer';
  // Cancelamento IMEDIATO (DELETE), por decisão do dono do app
  // (23/09/2026): no painel do Stripe a assinatura aparece cancelada na
  // hora, e nenhuma cobrança nova é feita. O direito ao resto do período
  // pago é controlado pelo app (lastPaymentDate / currentPeriodEnd).
  const res = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } });
  if (res.status === 404) return 'nada_a_fazer'; // encerrada entre a consulta e agora
  if (!res.ok) throw new FalhaNoGateway(`Stripe respondeu ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return 'cancelada';
}

async function cancelarNoPaypal(env: EnvGateways, id: string, uid: string, motivo: string): Promise<Resultado> {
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
  const url = `${apiBase}/v1/billing/subscriptions/${encodeURIComponent(id)}`;
  const consulta = await fetch(url, { headers: { Authorization: `Bearer ${access_token}` } });
  if (NAO_E_NOSSA.includes(consulta.status)) return 'nada_a_fazer';
  if (!consulta.ok) throw new FalhaNoGateway(`PayPal respondeu ${consulta.status} ao consultar a assinatura.`);
  const atual = (await consulta.json()) as { status?: string; custom_id?: string };
  if (String(atual.custom_id || '').split('|')[0] !== uid) {
    console.error('PayPal: assinatura de outro dono ignorada', id);
    return 'de_outro_dono';
  }
  if (['CANCELLED', 'EXPIRED'].includes(String(atual.status))) return 'nada_a_fazer';
  const res = await fetch(`${url}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: motivo }),
  });
  if (res.status === 204) return 'cancelada';
  const texto = await res.text();
  // 422 SUBSCRIPTION_STATUS_INVALID = encerrada entre a consulta e agora.
  if (res.status === 422 && texto.includes('SUBSCRIPTION_STATUS_INVALID')) return 'nada_a_fazer';
  throw new FalhaNoGateway(`PayPal respondeu ${res.status}: ${texto.slice(0, 200)}`);
}

/**
 * Qual gateway emitiu este id. Pelo FORMATO do id, não pelo campo
 * "gateway" da assinatura: vários webhooks gravam "gateway" sem o id (ex.:
 * pagamento avulso do Mercado Pago), e os dois campos podem discordar —
 * aí o cancelamento iria para o gateway errado e falharia.
 *   Stripe: "sub_..."   PayPal: "I-..."   Mercado Pago: o resto.
 */
export function gatewayDoId(id: string): 'stripe' | 'paypal' | 'mercadopago' {
  if (id.startsWith('sub_')) return 'stripe';
  if (id.startsWith('I-')) return 'paypal';
  return 'mercadopago';
}

/**
 * Todos os ids de assinatura já ligados à conta: o atual e os que ele
 * substituiu (assinaturasAnteriores, gravado pelos webhooks quando uma
 * assinatura nova toma o lugar de outra). Cancelar precisa parar TODOS —
 * uma assinatura antiga esquecida continuaria cobrando.
 */
export function idsDaConta(sub: Record<string, any>): string[] {
  const ids = new Set<string>();
  if (typeof sub.externalSubscriptionId === 'string' && sub.externalSubscriptionId) ids.add(sub.externalSubscriptionId);
  if (Array.isArray(sub.assinaturasAnteriores)) {
    for (const id of sub.assinaturasAnteriores) if (typeof id === 'string' && id) ids.add(id);
  }
  return [...ids];
}

/** Assinaturas do Stripe ainda cobrando para este cliente (qualquer id). */
async function assinaturasStripeVivasDoCliente(env: EnvGateways, customer: string): Promise<string[]> {
  if (!env.STRIPE_SECRET_KEY || !customer) return [];
  const res = await fetch(
    `https://api.stripe.com/v1/subscriptions?customer=${encodeURIComponent(customer)}&status=all&limit=100`,
    { headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` } },
  );
  if (!res.ok) throw new FalhaNoGateway(`Stripe respondeu ${res.status} ao listar as assinaturas do cliente.`);
  const data = (await res.json()) as { data?: { id: string; status: string }[] };
  // "paused" entra: não cobra agora, mas pode voltar a cobrar sozinha.
  // O dono de cada uma é conferido depois, em cancelarNoStripe.
  return (data.data || []).filter(x => !STRIPE_ENCERRADAS.includes(x.status)).map(x => x.id);
}

/**
 * Para TODA cobrança recorrente ligada à conta (e que seja mesmo desta
 * conta — ver a conferência de dono acima), na hora. Devolve true se
 * alguma estava ativa e foi cancelada agora. Lança FalhaNoGateway se qualquer uma não puder ser
 * cancelada — nesse caso NADA deve ser marcado no app (e repetir é
 * seguro: o que já foi cancelado conta como sucesso na próxima vez).
 */
export interface ResultadoDoCancelamento {
  /** Assinaturas que estavam ativas e foram canceladas agora. */
  canceladas: number;
  /**
   * Ids ligados à conta que o gateway diz pertencerem a OUTRO usuário.
   * Não são tocados. Para o admin, é sinal de registro antigo/estranho
   * que merece conferência manual no painel do gateway.
   */
  deOutroDono: string[];
}

export async function cancelarCobrancaNoGateway(
  env: EnvGateways,
  sub: Record<string, any>,
  motivo: string,
  uid: string,
): Promise<ResultadoDoCancelamento> {
  const ids = new Set(idsDaConta(sub));
  // Stripe: além dos ids conhecidos, qualquer assinatura viva do mesmo
  // cliente. Cobre registros antigos em que o webhook do Mercado Pago
  // sobrescreveu o id do Stripe (o cliente continuava cobrado lá sem o
  // app saber). O dono de cada uma é conferido em cancelarNoStripe.
  if (typeof sub.externalCustomerId === 'string' && sub.externalCustomerId) {
    for (const id of await assinaturasStripeVivasDoCliente(env, sub.externalCustomerId)) ids.add(id);
  }
  const resultado: ResultadoDoCancelamento = { canceladas: 0, deOutroDono: [] };
  for (const id of ids) {
    const gateway = gatewayDoId(id);
    const r = gateway === 'stripe' ? await cancelarNoStripe(env, id, uid)
      : gateway === 'paypal' ? await cancelarNoPaypal(env, id, uid, motivo.slice(0, 120))
      : await cancelarNoMercadoPago(env, id, uid);
    if (r === 'cancelada') resultado.canceladas++;
    if (r === 'de_outro_dono') resultado.deOutroDono.push(id);
  }
  return resultado;
}

/**
 * Lista de ids anteriores a gravar quando uma assinatura NOVA (novoId)
 * toma o lugar da atual. Só REGISTRA — não cancela nada sozinha: um aviso
 * atrasado de uma assinatura velha poderia, do contrário, cancelar a nova.
 * Todas são canceladas quando o usuário ou o admin cancelam.
 * Devolve undefined quando não há nada a mudar.
 */
export function anterioresAposTroca(atual: Record<string, any> | null | undefined, novoId: string): string[] | undefined {
  if (!atual) return undefined;
  const antes: string[] = Array.isArray(atual.assinaturasAnteriores)
    ? atual.assinaturasAnteriores.filter((x: unknown): x is string => typeof x === 'string' && !!x)
    : [];
  const atualId = typeof atual.externalSubscriptionId === 'string' ? atual.externalSubscriptionId : '';
  // Ordem cronológica: as mais antigas primeiro, a recém-substituída por
  // último — o corte de 20 descarta as mais velhas, nunca a mais recente.
  const ids = [...new Set([...antes, atualId])].filter(id => id && id !== novoId);
  if (ids.length === antes.length && ids.every(id => antes.includes(id))) return undefined;
  return ids.slice(-20);
}
