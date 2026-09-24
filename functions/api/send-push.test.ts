import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('./_googleAuth', async (original) => ({
  ...(await original<typeof import('./_googleAuth')>()),
  requireAdmin: vi.fn(async () => ({ uid: 'admin', email: 'admin@x', email_verified: true })),
  getGoogleAccessToken: vi.fn(async () => 'token-google'),
}));

import { normalizarAlvos, tokenInvalido, onRequestPost, MAX_TOKENS_POR_CHAMADA } from './send-push';

const UNREGISTERED = JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.',
  details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } });
const TOKEN_MALFORMADO = JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT',
  message: 'The registration token is not a valid FCM registration token',
  details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'INVALID_ARGUMENT' }] } });
const PAYLOAD_RUIM = JSON.stringify({ error: { code: 400, status: 'INVALID_ARGUMENT',
  message: 'Invalid value at \'message.data[0].value\'',
  details: [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'message.data[0].value' }] }] } });
const PROJETO_ERRADO = JSON.stringify({ error: { code: 404, status: 'NOT_FOUND', message: 'Requested entity was not found.' } });

describe('tokenInvalido', () => {
  it('remove só quando o FCM aponta o token', () => {
    expect(tokenInvalido(404, UNREGISTERED)).toBe(true);
    expect(tokenInvalido(400, TOKEN_MALFORMADO)).toBe(true);
  });
  it('não apaga tokens por erro que não é do token', () => {
    expect(tokenInvalido(400, PAYLOAD_RUIM)).toBe(false);
    expect(tokenInvalido(404, PROJETO_ERRADO)).toBe(false);
    expect(tokenInvalido(500, 'erro interno')).toBe(false);
    expect(tokenInvalido(403, JSON.stringify({ error: { details: [{ errorCode: 'SENDER_ID_MISMATCH' }] } }))).toBe(false);
  });
});

describe('normalizarAlvos', () => {
  it('junta token repetido e mantém as contas de cada um', () => {
    expect(normalizarAlvos({
      alvos: [{ token: 'a', uids: ['u1'] }, { token: 'b', uids: ['u1'] }, { token: 'a', uids: ['u2'] }],
      tokens: ['c', 'a', '', 5],
    })).toEqual([{ token: 'a', uids: ['u1', 'u2'] }, { token: 'b', uids: ['u1'] }, { token: 'c', uids: [] }]);
  });
});

describe('POST /api/send-push', () => {
  afterEach(() => vi.unstubAllGlobals());

  const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'e', FIREBASE_PRIVATE_KEY: 'k' };
  const chamar = (corpo: unknown) => onRequestPost({
    request: new Request('https://x/api/send-push', { method: 'POST', body: JSON.stringify(corpo) }),
    env,
  } as any);

  it('limita o lote, devolve 200 com resumo e remove só os tokens mortos', async () => {
    const escritas: any[] = [];
    let chamadasFcm = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      if (url.includes('fcm.googleapis.com')) {
        chamadasFcm++;
        const token = JSON.parse(init.body).message.token as string;
        if (token === 't0') return new Response(UNREGISTERED, { status: 404 });
        if (token === 't1') return new Response('falha temporária', { status: 503 });
        return new Response('{}', { status: 200 });
      }
      if (url.includes(':batchWrite')) {
        escritas.push(...JSON.parse(init.body).writes);
        return new Response(JSON.stringify({ status: [{}] }), { status: 200 });
      }
      throw new Error('fetch inesperado: ' + url);
    }));

    const alvos = Array.from({ length: MAX_TOKENS_POR_CHAMADA + 5 }, (_, i) => ({ token: `t${i}`, uids: [`u${i}`] }));
    const res = await chamar({ alvos, title: 'Oi', body: 'Teste' });
    expect(res.status).toBe(200);
    const resumo = await res.json() as any;
    expect(chamadasFcm).toBe(MAX_TOKENS_POR_CHAMADA);
    expect(resumo).toMatchObject({
      enviados: MAX_TOKENS_POR_CHAMADA - 2, falhas: 2, invalidos: 1, removidos: 1,
      restantes: 5, processados: MAX_TOKENS_POR_CHAMADA,
    });
    expect(escritas).toHaveLength(1);
    expect(escritas[0].transform.document).toMatch(/documents\/userDirectory\/u0$/);
    expect(escritas[0].transform.fieldTransforms[0]).toEqual({
      fieldPath: 'fcmTokens', removeAllFromArray: { values: [{ stringValue: 't0' }] },
    });
    expect(escritas[0].currentDocument).toEqual({ exists: true });
  });

  it('falha na limpeza não derruba o resumo do envio', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('fcm.googleapis.com')) return new Response(UNREGISTERED, { status: 404 });
      return new Response('negado', { status: 403 });
    }));
    const res = await chamar({ alvos: [{ token: 'x', uids: ['u'] }], title: 'Oi' });
    expect(res.status).toBe(200);
    const resumo = await res.json() as any;
    expect(resumo).toMatchObject({ enviados: 0, falhas: 1, invalidos: 1, removidos: 0, restantes: 0 });
    expect(resumo.erroLimpeza).toMatch(/403/);
  });

  it('sem tokens ou sem título: 400', async () => {
    expect((await chamar({ alvos: [], title: 'Oi' })).status).toBe(400);
    expect((await chamar({ tokens: ['a'] })).status).toBe(400);
  });
});
