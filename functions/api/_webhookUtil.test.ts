import { describe, it, expect } from 'vitest';
import { lerReferencia, planoValido, iguaisTempoConstante } from './_webhookUtil';
import { caminhoSeguro } from './_googleAuth';

describe('Referência dos webhooks (uid|plano)', () => {
  it('lê o formato novo e o antigo', () => {
    expect(lerReferencia('abc123|3 Fazendas')).toEqual({ uid: 'abc123', plan: '3 Fazendas' });
    expect(lerReferencia('abc123')).toEqual({ uid: 'abc123', plan: null });
  });
  it('recusa uid com caracteres estranhos e plano desconhecido', () => {
    expect(lerReferencia('../x|1 Fazenda').uid).toBeNull();
    expect(lerReferencia('abc|Plano Grátis').plan).toBeNull();
    expect(planoValido('Agro Total')).toBe('Agro Total');
  });
  it('compara assinaturas corretamente', () => {
    expect(iguaisTempoConstante('abc', 'abc')).toBe(true);
    expect(iguaisTempoConstante('abc', 'abd')).toBe(false);
    expect(iguaisTempoConstante('abc', 'abcd')).toBe(false);
  });
});

describe('Caminho de documento no Firestore (servidor)', () => {
  it('aceita ids normais', () => {
    expect(caminhoSeguro('priceHistory', 'soja_Bahia')).toBe('priceHistory/soja_Bahia');
    expect(caminhoSeguro('priceHistory', 'soja_São Paulo')).toBe('priceHistory/soja_S%C3%A3o%20Paulo');
  });
  it('recusa ids que escapariam para outra coleção', () => {
    expect(() => caminhoSeguro('priceHistory', 'x/../../subscriptions/UID')).toThrow();
    expect(() => caminhoSeguro('priceHistory', 'UID?a=')).toThrow();
    expect(() => caminhoSeguro('priceHistory', '..')).toThrow();
  });
});
