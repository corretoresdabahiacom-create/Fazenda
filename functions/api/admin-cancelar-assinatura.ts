// Cancelamento feito pelo ADMIN no Painel Admin — igual ao do usuário:
// PRIMEIRO cancela a cobrança no Mercado Pago / Stripe / PayPal, e só
// depois marca "Cancelada" no app.
//
// Regra do dono do app (23/09/2026): cancelar no Agro Gestão, pelo
// usuário ou pelo admin, cancela na hora também no gateway. Antes o botão
// do admin só trocava o status no Firestore: a cobrança continuava no
// cartão do cliente, e o próximo pagamento aprovado reativava a conta.
//
// Cancelamento pelo admin (fraude, uso indevido...) NÃO mantém o resto do
// período pago: canceledBy = 'admin' (ver canceladaAindaComAcesso).

import {
  GoogleServiceAccountEnv, requireAdmin, firestoreGetDoc, firestoreMergeDoc, caminhoSeguro,
} from './_googleAuth';
import { EnvGateways, cancelarCobrancaNoGateway } from './_cancelamentoGateway';

type Env = GoogleServiceAccountEnv & EnvGateways;

const json = (status: number, corpo: Record<string, unknown>) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

export const onRequestPost: PagesFunction<Env> = async (context) => {
  let cobrancaParada = false;
  let deOutroDono: string[] = [];
  try {
    const { request, env } = context;
    const admin = await requireAdmin(request, env);
    if (admin instanceof Response) return admin;

    if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      return json(503, { error: 'Servidor sem as credenciais do Firebase (FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY).' });
    }

    const { uid, motivo } = (await request.json().catch(() => ({}))) as { uid?: string; motivo?: string };
    if (!uid || typeof uid !== 'string') return json(400, { error: 'Falta o uid da conta.' });
    try { caminhoSeguro('subscriptions', uid); } catch { return json(400, { error: 'uid inválido.' }); }

    const sub = await firestoreGetDoc(env, 'subscriptions', uid);
    if (!sub) {
      // Conta sem registro de assinatura (nunca passou pelo login novo):
      // não há cobrança para parar. Cria o registro já "Cancelada" — sem
      // ele o app trata a conta como acesso completo.
      const agora = new Date().toISOString();
      await firestoreMergeDoc(env, 'subscriptions', uid, {
        userId: uid,
        status: 'Cancelada',
        createdAt: agora,
        canceledAt: agora,
        canceledBy: 'admin',
        suspendedReason: typeof motivo === 'string' && motivo ? motivo.slice(0, 200) : 'Cancelado pelo admin',
        suspendedBy: admin.email || 'admin',
      });
      return json(200, { ok: true, cobrancaCancelada: false, gateway: null });
    }

    // Mesmo se já estiver "Cancelada" no app, tenta parar a cobrança no
    // gateway: pode ter sido cancelada antes só no app (versão antiga do
    // botão), com o cartão ainda sendo cobrado. Repetir é seguro.
    try {
      const r = await cancelarCobrancaNoGateway(env, sub, 'Cancelado pelo administrador do Agro Gestão', uid);
      cobrancaParada = r.canceladas > 0;
      deOutroDono = r.deOutroDono;
    } catch (e: any) {
      console.error('admin-cancelar-assinatura: falha no gateway', sub.gateway, e?.message || e);
      return json(502, {
        error: `Não consegui confirmar o cancelamento no meio de pagamento: ${String(e?.message || e).slice(0, 200)}. A conta continua como estava no app. Tente de novo (pode repetir sem problema).`,
      });
    }

    const agora = new Date().toISOString();
    await firestoreMergeDoc(env, 'subscriptions', uid, {
      status: 'Cancelada',
      canceledAt: sub.status === 'Cancelada' && sub.canceledAt ? sub.canceledAt : agora,
      canceledBy: 'admin',
      suspendedReason: typeof motivo === 'string' && motivo ? motivo.slice(0, 200) : 'Cancelado pelo admin',
      suspendedBy: admin.email || 'admin',
      updatedAt: agora,
    });

    return json(200, { ok: true, cobrancaCancelada: cobrancaParada, gateway: sub.gateway || null, deOutroDono });
  } catch (error: any) {
    console.error('admin-cancelar-assinatura:', error);
    return json(500, {
      error: cobrancaParada
        ? 'A cobrança foi cancelada no meio de pagamento, mas não consegui gravar "Cancelada" no app. Tente de novo — pode repetir sem problema.'
        : `Falha ao cancelar: ${String(error?.message || error).slice(0, 200)}. Nada foi alterado.`,
    });
  }
};
