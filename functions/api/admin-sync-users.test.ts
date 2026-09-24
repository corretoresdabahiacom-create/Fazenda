import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('./_googleAuth', async (original) => ({
  ...(await original<typeof import('./_googleAuth')>()),
  requireAdmin: vi.fn(async () => ({ uid: 'admin', email: 'admin@x', email_verified: true })),
  getGoogleAccessToken: vi.fn(async () => 'token-google'),
}));

import { onRequestPost, maisRecente, CONTAS_POR_CHAMADA } from './admin-sync-users';
import { getGoogleAccessToken } from './_googleAuth';

const env = { FIREBASE_PROJECT_ID: 'p', FIREBASE_CLIENT_EMAIL: 'e', FIREBASE_PRIVATE_KEY: 'k' };
const BASE = 'projects/p/databases/ai-studio-2b3ac47a-8172-426f-a2a5-c848844ff479/documents';

const chamar = (corpo: unknown = {}) => onRequestPost({
  request: new Request('https://x/api/admin-sync-users', { method: 'POST', body: JSON.stringify(corpo) }),
  env,
} as any);

describe('maisRecente', () => {
  it('nunca troca uma data nova por uma velha', () => {
    expect(maisRecente('2026-09-20T10:00:00.000Z', '2026-01-01T00:00:00.000Z')).toBe('2026-09-20T10:00:00.000Z');
    expect(maisRecente('2026-01-01T00:00:00.000Z', '2026-09-20T10:00:00.000Z')).toBe('2026-09-20T10:00:00.000Z');
    expect(maisRecente(undefined, '2026-09-20T10:00:00.000Z')).toBe('2026-09-20T10:00:00.000Z');
    expect(maisRecente('lixo', undefined)).toBeUndefined();
  });
});

describe('POST /api/admin-sync-users', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.mocked(getGoogleAccessToken).mockClear(); });

  it('uma página por chamada, 1 token, lote de leitura e de gravação, nunca sobrescreve assinatura', async () => {
    const urls: string[] = [];
    let escritas: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      urls.push(url);
      if (url.includes('accounts:batchGet')) {
        expect(url).toContain(`maxResults=${CONTAS_POR_CHAMADA}`);
        expect(url).toContain('nextPageToken=pag%2F1');
        return Response.json({
          users: [
            { localId: 'novo', email: 'novo@x', createdAt: String(Date.parse('2026-09-01T00:00:00Z')), lastLoginAt: String(Date.parse('2026-09-02T00:00:00Z')) },
            { localId: 'antigo', email: 'antigo@x', createdAt: String(Date.parse('2025-01-01T00:00:00Z')), lastLoginAt: String(Date.parse('2025-02-01T00:00:00Z')) },
          ],
          nextPageToken: 'pag2',
        });
      }
      if (url.endsWith(':batchGet')) {
        return Response.json([
          { missing: `${BASE}/userDirectory/novo` },
          { missing: `${BASE}/subscriptions/novo` },
          { found: { name: `${BASE}/userDirectory/antigo`, fields: {
            createdAt: { stringValue: '2024-12-31T00:00:00.000Z' },
            lastLoginAt: { stringValue: '2026-09-23T12:00:00.000Z' },
          } } },
          { found: { name: `${BASE}/subscriptions/antigo`, fields: {} } },
        ]);
      }
      if (url.endsWith(':batchWrite')) {
        escritas = JSON.parse(init.body).writes;
        return Response.json({ status: escritas.map(() => ({})) });
      }
      throw new Error('fetch inesperado: ' + url);
    }));

    const res = await chamar({ pagina: 'pag/1' });
    const corpo = await res.json() as any;
    expect(res.status).toBe(200);
    expect(corpo).toEqual({ totalSeen: 2, totalSynced: 2, assinaturasCriadas: 1, falhas: [], proximo: 'pag2' });
    expect(getGoogleAccessToken).toHaveBeenCalledTimes(1);
    expect(urls).toHaveLength(3);

    // Assinatura só da conta sem assinatura, com a pré-condição.
    const subs = escritas.filter(w => w.update.name.includes('/subscriptions/'));
    expect(subs).toHaveLength(1);
    expect(subs[0].update.name).toBe(`${BASE}/subscriptions/novo`);
    expect(subs[0].currentDocument).toEqual({ exists: false });
    expect(subs[0].update.fields.status).toEqual({ stringValue: 'Teste' });

    // Conta antiga: mantém createdAt gravado e o último acesso mais novo.
    const dirAntigo = escritas.find(w => w.update.name === `${BASE}/userDirectory/antigo`);
    expect(dirAntigo.update.fields.createdAt).toEqual({ stringValue: '2024-12-31T00:00:00.000Z' });
    expect(dirAntigo.update.fields.lastLoginAt).toEqual({ stringValue: '2026-09-23T12:00:00.000Z' });
    expect(dirAntigo.updateMask.fieldPaths).toContain('lastLoginAt');
  });

  it('assinatura criada no meio do caminho (ALREADY_EXISTS) não é falha nem é sobrescrita', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
      if (url.includes('accounts:batchGet')) return Response.json({ users: [{ localId: 'u1', email: 'u1@x', createdAt: '1' }] });
      if (url.endsWith(':batchGet')) return Response.json([{ missing: `${BASE}/userDirectory/u1` }, { missing: `${BASE}/subscriptions/u1` }]);
      const n = JSON.parse(init.body).writes.length;
      expect(n).toBe(2);
      return Response.json({ status: [{}, { code: 6, message: 'Document already exists' }] });
    }));
    const corpo = await (await chamar()).json() as any;
    expect(corpo).toMatchObject({ totalSynced: 1, assinaturasCriadas: 0, falhas: [], proximo: null });
  });

  it('falha de leitura não grava nada e devolve erro', async () => {
    const chamadas: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      chamadas.push(url);
      if (url.includes('accounts:batchGet')) return Response.json({ users: [{ localId: 'u1', email: 'u1@x' }] });
      return new Response('indisponível', { status: 503 });
    }));
    const res = await chamar();
    expect(res.status).toBe(500);
    expect(chamadas.some(u => u.endsWith(':batchWrite'))).toBe(false);
  });

  it('gravação recusada de uma conta vira falha informada', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('accounts:batchGet')) return Response.json({ users: [{ localId: 'u1', email: 'u1@x', createdAt: '1' }] });
      if (url.endsWith(':batchGet')) return Response.json([{ found: { name: `${BASE}/userDirectory/u1`, fields: {} } }, { found: { name: `${BASE}/subscriptions/u1` } }]);
      return Response.json({ status: [{ code: 7, message: 'Permission denied' }] });
    }));
    const corpo = await (await chamar()).json() as any;
    expect(corpo.totalSynced).toBe(0);
    expect(corpo.falhas).toEqual(['u1@x: Permission denied']);
  });
});
