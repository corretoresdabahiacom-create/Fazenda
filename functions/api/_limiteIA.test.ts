import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('./_googleAuth', async (original) => ({
  ...(await original<typeof import('./_googleAuth')>()),
  getGoogleAccessToken: vi.fn(async () => 'token-teste'),
}));

import { respostaSeLimiteIA, diaDeBrasilia, limiteDiario, LIMITE_IA_PADRAO } from './_limiteIA';

const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'x@y', FIREBASE_PRIVATE_KEY: 'k', AI_LIMITE_DIARIO: '3' };
const auth = { uid: 'u1', email: 'fulano@exemplo.com', email_verified: true };

function respostaCom(usos: number, ok = true) {
  return vi.fn(async () => new Response(JSON.stringify({ writeResults: [{ transformResults: [{ integerValue: String(usos) }] }] }), { status: ok ? 200 : 500 }));
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('limite diário de IA', () => {
  it('usa o dia de Brasília (23h do dia 1 em Brasília = 02h UTC do dia 2)', () => {
    expect(diaDeBrasilia(Date.UTC(2026, 8, 2, 2, 0))).toBe('2026-09-01');
    expect(diaDeBrasilia(Date.UTC(2026, 8, 2, 3, 0))).toBe('2026-09-02');
  });
  it('limite padrão e configurado', () => {
    expect(limiteDiario({})).toBe(LIMITE_IA_PADRAO);
    expect(limiteDiario({ AI_LIMITE_DIARIO: '10' })).toBe(10);
    expect(limiteDiario({ AI_LIMITE_DIARIO: 'abc' })).toBe(LIMITE_IA_PADRAO);
  });
  it('libera até o limite e bloqueia acima com 429', async () => {
    const f = respostaCom(3); vi.stubGlobal('fetch', f);
    expect(await respostaSeLimiteIA(auth, env)).toBeNull();
    const corpo = JSON.parse((f.mock.calls[0] as any[])[1].body);
    expect(corpo.writes[0].updateTransforms[0]).toEqual({ fieldPath: 'usos', increment: { integerValue: '1' } });
    vi.stubGlobal('fetch', respostaCom(4));
    const r = await respostaSeLimiteIA(auth, env);
    expect(r?.status).toBe(429);
  });
  it('falha ao contar não bloqueia', async () => {
    vi.stubGlobal('fetch', respostaCom(999, false));
    expect(await respostaSeLimiteIA(auth, env)).toBeNull();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('rede'); }));
    expect(await respostaSeLimiteIA(auth, env)).toBeNull();
  });
  it('sem credencial do servidor não conta nem bloqueia', async () => {
    const f = respostaCom(999); vi.stubGlobal('fetch', f);
    expect(await respostaSeLimiteIA(auth, { AI_LIMITE_DIARIO: '1' })).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});
