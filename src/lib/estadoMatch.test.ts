import { describe, it, expect } from 'vitest';
import { mencionaNome, mencionaUf } from './estadoMatch';

describe('Correspondência de estado/região nas tabelas de cotação', () => {
  it('"Mato Grosso" não casa com "Mato Grosso do Sul"', () => {
    expect(mencionaNome('Campo Grande - Mato Grosso do Sul', 'Mato Grosso')).toBe(false);
    expect(mencionaNome('Mato Grosso do Sul', 'Mato Grosso do Sul')).toBe(true);
    expect(mencionaNome('Cuiabá - Mato Grosso', 'Mato Grosso')).toBe(true);
  });
  it('ignora acento e maiúscula, mas exige palavra inteira', () => {
    expect(mencionaNome('SAO PAULO (capital)', 'São Paulo')).toBe(true);
    expect(mencionaNome('Paraná', 'Pará')).toBe(false);
  });
  it('sigla só em maiúscula e como palavra', () => {
    expect(mencionaUf('Barreiras/BA', 'BA')).toBe(true);
    expect(mencionaUf('preço se mantém', 'SE')).toBe(false);
    expect(mencionaUf('BAHIA', 'BA')).toBe(false);
  });
});
