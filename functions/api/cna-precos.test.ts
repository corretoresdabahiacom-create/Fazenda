// Linhas reais de GET https://cnabrasil.org.br/apicna/precos,
// capturadas no navegador em 29/09/2026 (dados de 25/09/2026).

import { describe, it, expect } from 'vitest';
import { normalizarCna, numeroCna, dataCna } from './cna-precos';

const REAL = [
  { NOME_PRODUTO: 'ARROZ', TITULO: 'R$ / SACA 50 KG', UF: 'RS', PRACA: 'CAMPANHA', DATA: '25/09/2026', VALOR: '79.01', VARIACAO_SEMANAL: '-1.89', VARIACAO_QUINZENAL: '2.17', VARIACAO_MENSAL: '3.52', VARIACAO_ANUAL: '34.81' },
  { NOME_PRODUTO: 'BOI GORDO', TITULO: 'R$ / @', UF: 'BA', PRACA: 'BAHIA', DATA: '25/09/2026', VALOR: '338.84', VARIACAO_SEMANAL: '0.39', VARIACAO_QUINZENAL: '4.97', VARIACAO_MENSAL: '5.07', VARIACAO_ANUAL: '17.61' },
  { NOME_PRODUTO: 'BOI GORDO', TITULO: 'R$ / @', UF: 'GO', PRACA: 'GOIANIA', DATA: '25/09/2026', VALOR: '334.31', VARIACAO_SEMANAL: '1.20', VARIACAO_QUINZENAL: '2.74', VARIACAO_MENSAL: '2.64', VARIACAO_ANUAL: '17.74' },
  { NOME_PRODUTO: 'ALGODÃO', TITULO: 'R$ / CENTS-LIBRA', UF: 'BA', PRACA: 'BARREIRAS', DATA: '25/09/2026', VALOR: '3.94', VARIACAO_SEMANAL: '-3.19', VARIACAO_QUINZENAL: '-5.06', VARIACAO_MENSAL: '-6.41', VARIACAO_ANUAL: '13.87' },
];

describe('CNA: normalização das linhas reais', () => {
  it('lê todas as linhas reais com valor, unidade, praça e data', () => {
    const rows = normalizarCna(REAL);
    expect(rows).toHaveLength(4);
    expect(rows[1]).toEqual({
      produto: 'BOI GORDO', unidade: 'R$ / @', uf: 'BA', praca: 'BAHIA', data: '2026-09-25',
      valor: 338.84, variacaoSemanal: 0.39, variacaoMensal: 5.07, variacaoAnual: 17.61,
    });
  });

  it('descarta linha sem valor numérico ou sem data válida (não inventa)', () => {
    const rows = normalizarCna([
      { ...REAL[0], VALOR: '' },
      { ...REAL[0], VALOR: '79,01' },
      { ...REAL[0], VALOR: '0' },
      { ...REAL[0], DATA: '31/02/2026' },
      { ...REAL[0], DATA: '' },
      { ...REAL[0], UF: 'Rio Grande do Sul' },
      null,
    ]);
    expect(rows).toHaveLength(0);
  });

  it('variação ausente fica null, nunca zero', () => {
    const [r] = normalizarCna([{ ...REAL[0], VARIACAO_MENSAL: '' }]);
    expect(r.variacaoMensal).toBeNull();
  });

  it('resposta que não é lista vira lista vazia', () => {
    expect(normalizarCna({ erro: 'x' })).toEqual([]);
    expect(normalizarCna('<html>')).toEqual([]);
  });

  it('helpers', () => {
    expect(numeroCna('1599.79')).toBe(1599.79);
    expect(numeroCna('1.599,79')).toBeNull();
    expect(dataCna('25/09/2026')).toBe('2026-09-25');
    expect(dataCna('2026-09-25')).toBeNull();
  });
});
