import { describe, it, expect } from 'vitest';
import { mensagemDeErro } from './mensagemErro';

describe('mensagemDeErro', () => {
  it('usa a mensagem legível do app', () => {
    expect(mensagemDeErro(new Error('Sua conta tem acesso somente para consulta: nada foi salvo.'), 'x'))
      .toBe('Sua conta tem acesso somente para consulta: nada foi salvo.');
  });
  it('troca texto técnico pelo padrão', () => {
    expect(mensagemDeErro(new Error('{"error":"x","authInfo":{"email":"a@b"}}'), 'padrão')).toBe('padrão');
    expect(mensagemDeErro(new Error('Failed to fetch'), 'padrão')).toBe('padrão');
    expect(mensagemDeErro(new Error('Missing or insufficient permissions.'), 'padrão')).toMatch(/recusou/);
    expect(mensagemDeErro(undefined, 'padrão')).toBe('padrão');
  });
});
