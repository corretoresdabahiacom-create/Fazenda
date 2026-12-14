import { describe, it, expect } from 'vitest';
import { documentoDaUrl, caminhoDoDocumento } from './DocumentosLegais';

describe('endereços públicos dos documentos legais', () => {
  it('reconhece /termos, /privacidade e /cookies, com ou sem barra final', () => {
    expect(documentoDaUrl('/termos')).toBe('termos');
    expect(documentoDaUrl('/privacidade/')).toBe('privacidade');
    expect(documentoDaUrl('/Cookies')).toBe('cookies');
  });

  it('qualquer outro caminho segue para o app', () => {
    expect(documentoDaUrl('/')).toBeNull();
    expect(documentoDaUrl('')).toBeNull();
    expect(documentoDaUrl('/privacidade/extra')).toBeNull();
  });

  it('ida e volta entre documento e caminho', () => {
    for (const d of ['termos', 'privacidade', 'cookies'] as const) {
      expect(documentoDaUrl(caminhoDoDocumento(d))).toBe(d);
    }
  });
});
