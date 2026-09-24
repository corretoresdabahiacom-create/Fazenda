import { describe, it, expect, vi } from 'vitest';

vi.mock('./firebase', () => ({ app: {}, db: {} }));
vi.mock('firebase/messaging', () => ({ getMessaging: vi.fn(), getToken: vi.fn(), isSupported: vi.fn() }));

import { tokensAtualizados, MAX_TOKENS_POR_USUARIO } from './pushNotifications';

describe('tokensAtualizados', () => {
  it('não repete e põe o token deste aparelho por último', () => {
    expect(tokensAtualizados(['a', 'b', 'a'], 'a')).toEqual(['b', 'a']);
    expect(tokensAtualizados(undefined, 'x')).toEqual(['x']);
    expect(tokensAtualizados(['a', 5, null, ''], 'b')).toEqual(['a', 'b']);
  });
  it(`guarda só os ${MAX_TOKENS_POR_USUARIO} mais recentes`, () => {
    const antigos = Array.from({ length: 8 }, (_, i) => `t${i}`);
    const nova = tokensAtualizados(antigos, 'novo');
    expect(nova).toHaveLength(MAX_TOKENS_POR_USUARIO);
    expect(nova[nova.length - 1]).toBe('novo');
    expect(nova).toEqual(['t4', 't5', 't6', 't7', 'novo']);
  });
});
