// Desativar / reativar a conta de um cliente pelo Painel Admin.
//
// POR QUE EXISTE: o antigo botão "Excluir" só gravava deleted=true no
// userDirectory. Nada lia esse campo — a pessoa continuava entrando e
// gravando, e ela mesma podia desfazer a marca.
//
// Desativar (reversível, nenhum dado é apagado):
//   1. para a cobrança recorrente no gateway (mesma rotina do cancelamento
//      do admin) e marca a assinatura "Cancelada" (canceledBy 'admin');
//   2. desativa o login no Firebase Authentication (disableUser) — a
//      pessoa não entra mais nem renova a sessão;
//   3. grava deleted=true no userDirectory (o app aberto sai sozinho, e a
//      regra do Firestore não deixa o dono desfazer).
// Reativar: libera o login e tira a marca. A assinatura continua
// "Cancelada" — o admin reativa o plano pelo botão "Ativar", se for o caso.
//
// Apagar os dados para sempre continua sendo feito à mão no console do
// Firebase: é irreversível e não deve depender de um toque no celular.

import {
  GoogleServiceAccountEnv, requireAdmin, firestoreGetDoc, firestoreMergeDoc, caminhoSeguro, getGoogleAccessToken,
} from './_googleAuth';
import { EnvGateways, cancelarCobrancaNoGateway } from './_cancelamentoGateway';

type Env = GoogleServiceAccountEnv & EnvGateways;

const json = (status: number, corpo: Record<string, unknown>) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

async function definirLoginDesativado(env: Env, uid: string, desativado: boolean): Promise<void> {
  const token = await getGoogleAccessToken(env, 'https://www.googleapis.com/auth/identitytoolkit');
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, disableUser: desativado }),
  });
  if (!res.ok) throw new Error(`Firebase Authentication recusou (${res.status}): ${(await res.text()).slice(0, 200)}`);
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const admin = await requireAdmin(request, env);
  if (admin instanceof Response) return admin;
  if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
    return json(503, { error: 'Servidor sem as credenciais do Firebase.' });
  }

  const { uid, acao } = (await request.json().catch(() => ({}))) as { uid?: string; acao?: string };
  if (!uid || typeof uid !== 'string') return json(400, { error: 'Falta o uid da conta.' });
  try { caminhoSeguro('userDirectory', uid); } catch { return json(400, { error: 'uid inválido.' }); }
  if (acao !== 'desativar' && acao !== 'reativar') return json(400, { error: 'Ação inválida.' });
  if (uid === admin.uid) return json(400, { error: 'Você não pode desativar a própria conta de administrador.' });

  const agora = new Date().toISOString();
  const etapas: string[] = [];
  try {
    if (acao === 'reativar') {
      await definirLoginDesativado(env, uid, false);
      etapas.push('login liberado');
      await firestoreMergeDoc(env, 'userDirectory', uid, { deleted: false, reativadoEm: agora, reativadoPor: admin.email || 'admin' });
      etapas.push('marca de desativada removida');
      return json(200, { ok: true, etapas });
    }

    // 1. Cobrança primeiro: se o gateway falhar, nada mais é feito.
    const sub = await firestoreGetDoc(env, 'subscriptions', uid);
    let cobrancaParada = false;
    let deOutroDono: string[] = [];
    if (sub) {
      const r = await cancelarCobrancaNoGateway(env, sub, 'Conta desativada pelo administrador do Agro Gestão', uid);
      cobrancaParada = r.canceladas > 0;
      deOutroDono = r.deOutroDono;
      if (cobrancaParada) etapas.push('cobrança recorrente cancelada no meio de pagamento');
      await firestoreMergeDoc(env, 'subscriptions', uid, {
        status: 'Cancelada',
        canceledAt: sub.status === 'Cancelada' && sub.canceledAt ? sub.canceledAt : agora,
        canceledBy: 'admin',
        suspendedReason: 'Conta desativada pelo admin',
        suspendedBy: admin.email || 'admin',
        updatedAt: agora,
      });
      etapas.push('assinatura marcada como Cancelada');
    }

    // 2. Login.
    await definirLoginDesativado(env, uid, true);
    etapas.push('login desativado');

    // 3. Marca no diretório (o app aberto sai sozinho).
    await firestoreMergeDoc(env, 'userDirectory', uid, { deleted: true, deletedAt: agora, desativadoPor: admin.email || 'admin' });
    etapas.push('conta marcada como desativada');

    return json(200, { ok: true, etapas, cobrancaCancelada: cobrancaParada, deOutroDono });
  } catch (e: any) {
    console.error('admin-desativar-conta:', e);
    return json(502, {
      error: `Parou no meio: ${String(e?.message || e).slice(0, 200)}.`,
      etapasConcluidas: etapas,
    });
  }
};
