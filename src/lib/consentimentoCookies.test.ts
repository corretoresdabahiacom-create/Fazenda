import { describe, it, expect, beforeEach } from 'vitest';
import {
  lerConsentimento, gravarConsentimento, revogarConsentimento, permiteTerceiros,
  ouvirConsentimento, VERSAO_CONSENTIMENTO, type Armazenamento,
} from './consentimentoCookies';

function memoria(): Armazenamento & { dados: Record<string, string> } {
  const dados: Record<string, string> = {};
  return {
    dados,
    getItem: k => (k in dados ? dados[k] : null),
    setItem: (k, v) => { dados[k] = v; },
    removeItem: k => { delete dados[k]; },
  };
}

describe('consentimento de cookies', () => {
  let arm: ReturnType<typeof memoria>;
  beforeEach(() => { arm = memoria(); revogarConsentimento(arm); });

  it('sem escolha, terceiros ficam bloqueados', () => {
    expect(lerConsentimento(arm)).toBeNull();
    expect(permiteTerceiros(arm)).toBe(false);
  });

  it('grava e lê a escolha', () => {
    gravarConsentimento(true, arm, new Date('2026-12-14T10:00:00Z'));
    expect(lerConsentimento(arm)).toEqual({ versao: VERSAO_CONSENTIMENTO, terceiros: true, em: '2026-12-14T10:00:00.000Z' });
    expect(permiteTerceiros(arm)).toBe(true);
    gravarConsentimento(false, arm);
    expect(permiteTerceiros(arm)).toBe(false);
  });

  it('escolha de versão antiga não vale: o banner aparece de novo', () => {
    arm.setItem('agro_consentimento_cookies', JSON.stringify({ versao: '2000-01-01', terceiros: true, em: '' }));
    expect(lerConsentimento(arm)).toBeNull();
    expect(permiteTerceiros(arm)).toBe(false);
  });

  it('valor corrompido não quebra e conta como sem escolha', () => {
    arm.setItem('agro_consentimento_cookies', '{nao é json');
    expect(lerConsentimento(arm)).toBeNull();
  });

  it('avisa os ouvintes ao gravar e ao revogar', () => {
    let chamadas = 0;
    const parar = ouvirConsentimento(() => { chamadas += 1; });
    gravarConsentimento(true, arm);
    revogarConsentimento(arm);
    parar();
    gravarConsentimento(true, arm);
    expect(chamadas).toBe(2);
  });
});
