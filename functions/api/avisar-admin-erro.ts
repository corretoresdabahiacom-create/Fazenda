// Notifica o CELULAR do administrador quando um usuário envia um aviso
// de erro pelo rodapé do app.
//
// POR QUE ESTE ENDPOINT EXISTE, EM VEZ DE CHAMAR /api/send-push:
// send-push é protegido por requireAdmin() — só administrador dispara
// push, de propósito. Quem envia um aviso de erro é um usuário comum,
// então ele precisa de uma porta própria, mais estreita:
//   - o remetente NÃO escolhe o destinatário: são sempre as contas de
//     administrador, conferidas no Firebase Authentication (não no
//     índice userDirectory, que o próprio usuário edita);
//   - só dispara para um relato que existe, é do próprio remetente, foi
//     criado há pouco e ainda não gerou push;
//   - no máximo um push a cada INTERVALO_MS por usuário.
//
// O TEXTO É DO USUÁRIO — e isso é declarado, não escondido. O corpo do
// push é o começo do relato, que o próprio remetente escreveu. Para que
// isso não sirva de "mensagem oficial do app" na tela de bloqueio do
// administrador, o título é fixo e o corpo sempre começa com o e-mail de
// quem enviou e a tela: fica evidente que é o relato de um usuário.
//
// O aviso no Painel Admin NÃO depende deste endpoint: o relato já está
// no Firestore antes desta chamada, e o Painel escuta a coleção. Se o
// push falhar — chaves não configuradas, token vencido, celular sem a
// notificação ativada — nada se perde. Por isso o app ignora a resposta.

import {
  GoogleServiceAccountEnv,
  requireUser,
  getGoogleAccessToken,
  firestoreGetDoc,
  firestoreGetDocComCriacao,
  firestoreMergeDoc,
  firestoreQueryByFieldIn,
  authLookupPorUid,
} from './_googleAuth';
import { ADMIN_EMAILS } from '../../shared/adminEmails';

type Env = GoogleServiceAccountEnv;

const json = (status: number, corpo: Record<string, unknown>) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

// Só relatos recém-criados geram push. A idade é medida pelo createTime
// que o PRÓPRIO Firestore registra, não pelo campo "criadoEm" que o
// celular grava: celular com relógio errado é comum no campo, e com o
// relógio do aparelho um telefone 5 minutos atrasado nunca avisaria o
// admin — além de o valor ser forjável.
const JANELA_MS = 5 * 60 * 1000;

// Intervalo mínimo entre dois pushes disparados pela MESMA conta. O
// controle fica na coleção "avisoPushControle", que as regras do
// Firestore fecham para qualquer cliente (regra padrão: nega tudo) —
// só este servidor, com a conta de serviço, lê e grava lá. Guardar isso
// no userDirectory não serviria: o dono edita o próprio registro e
// apagaria o campo.
const INTERVALO_MS = 2 * 60 * 1000;

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { request, env } = context;

    const usuario = await requireUser(request, env);
    if (usuario instanceof Response) return usuario;

    if (!env.FIREBASE_PROJECT_ID || !env.FIREBASE_CLIENT_EMAIL || !env.FIREBASE_PRIVATE_KEY) {
      // 200, não erro: o relato já está gravado e o Painel já o mostra.
      return json(200, { enviados: 0, motivo: 'push não configurado no servidor' });
    }

    const { relatoId } = (await request.json().catch(() => ({}))) as { relatoId?: string };
    if (!relatoId || typeof relatoId !== 'string') {
      return json(400, { error: 'Falta o id do relato.' });
    }

    const lido = await firestoreGetDocComCriacao(env, 'errorReports', relatoId);
    if (!lido) return json(404, { error: 'Relato não encontrado.' });
    const relato = lido.dados;
    if (relato.uid !== usuario.uid) return json(403, { error: 'Este relato não é seu.' });
    // Um relato gera no máximo UM push. Sem isso, o mesmo id reenviado
    // em laço tocava o celular do admin uma vez por requisição.
    if (relato.avisadoEm) return json(409, { error: 'Este relato já foi avisado.' });

    const criadoEm = Date.parse(String(lido.criadoNoServidor || ''));
    const agora = Date.now();
    if (!isFinite(criadoEm) || agora - criadoEm > JANELA_MS) {
      return json(409, { error: 'Relato fora da janela de aviso.' });
    }

    const controle = await firestoreGetDoc(env, 'avisoPushControle', usuario.uid).catch(() => null);
    const ultimo = Date.parse(String(controle?.ultimoEm || ''));
    if (isFinite(ultimo) && agora - ultimo < INTERVALO_MS) {
      // O relato continua salvo e visível no Painel; só o push é poupado.
      return json(429, { enviados: 0, motivo: 'intervalo mínimo entre avisos ainda não passou' });
    }

    // Marca ANTES de enviar: encurta a janela em que duas requisições
    // simultâneas passariam pelas duas checagens acima. Não a elimina
    // (não há transação aqui) — no pior caso saem dois pushes, não um
    // laço.
    //
    // Custo assumido desta ordem: se a busca dos aparelhos ou o envio
    // falharem daqui para baixo, este relato fica marcado e não gera
    // push numa nova tentativa. O relato continua no Painel Admin — só
    // o toque no celular se perde. Preferimos isso a um relato que
    // pudesse tocar o celular do admin mais de uma vez.
    //
    // A trava por conta (avisoPushControle) é por conta, não global:
    // quem criar muitas contas consegue um push por conta a cada
    // INTERVALO_MS. Limite global exigiria contador compartilhado com
    // transação — não há isso aqui sem KV/Durable Objects.
    const agoraIso = new Date(agora).toISOString();
    await firestoreMergeDoc(env, 'errorReports', relatoId, { avisadoEm: agoraIso });
    await firestoreMergeDoc(env, 'avisoPushControle', usuario.uid, { ultimoEm: agoraIso });

    // Candidatos pelo índice (que traz os tokens dos aparelhos)…
    const candidatos = await firestoreQueryByFieldIn(env, 'userDirectory', 'email', ADMIN_EMAILS, 100);
    // …confirmados no Firebase Authentication pelo uid do CAMINHO do
    // documento. Um usuário comum que gravasse o e-mail do admin no
    // próprio registro do índice aparece como candidato aqui, mas o
    // Authentication diz de quem aquele uid realmente é, e ele cai fora.
    const contas = await authLookupPorUid(env, candidatos.map(c => c.__id));
    const uidsAdmin = new Set(
      contas.filter(c => c.emailVerified && ADMIN_EMAILS.includes(c.email)).map(c => c.uid),
    );
    const tokens = [...new Set(
      candidatos
        .filter(c => uidsAdmin.has(c.__id))
        .flatMap(c => (Array.isArray(c.fcmTokens) ? c.fcmTokens : []))
        .filter((t: unknown): t is string => typeof t === 'string' && t.length > 0),
    )];
    if (tokens.length === 0) {
      return json(200, { enviados: 0, motivo: 'nenhum aparelho de administrador com notificação ativada' });
    }

    const remetente = String(relato.email || 'conta sem e-mail').slice(0, 80);
    const tela = String(relato.tela || 'tela não informada').slice(0, 40);
    const resumo = String(relato.mensagem || '').replace(/\s+/g, ' ').slice(0, 120);
    const accessToken = await getGoogleAccessToken(env, 'https://www.googleapis.com/auth/firebase.messaging');

    let enviados = 0;
    for (const token of tokens) {
      const res = await fetch(
        `https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: 'Aviso de erro enviado por um usuário',
                body: `${remetente} · ${tela}: "${resumo}"`,
              },
              data: { tipo: 'aviso_erro', relatoId },
              webpush: { fcm_options: { link: '/' } },
            },
          }),
        },
      );
      if (res.ok) enviados++;
    }

    return json(200, { enviados, dispositivos: tokens.length });
  } catch (error: any) {
    return json(500, { error: error?.message || 'Falha ao avisar o administrador.' });
  }
};
