import { describe, it, expect } from 'vitest';
import { ehMarcador, dadosDaEmpresaPendentes, EMPRESA } from './empresa';

describe('dados da empresa', () => {
  it('reconhece marcadores entre colchetes', () => {
    expect(ehMarcador('[CNPJ]')).toBe(true);
    expect(ehMarcador(' [RAZÃO SOCIAL] ')).toBe(true);
    expect(ehMarcador('12.345.678/0001-90')).toBe(false);
    expect(ehMarcador('')).toBe(false);
  });

  it('lista só os campos ainda com marcador', () => {
    const pendentes = dadosDaEmpresaPendentes();
    for (const campo of pendentes) {
      expect(ehMarcador(EMPRESA[campo as keyof typeof EMPRESA])).toBe(true);
    }
    expect(pendentes).not.toContain('nomeFantasia');
    expect(pendentes).not.toContain('email');
  });
});
