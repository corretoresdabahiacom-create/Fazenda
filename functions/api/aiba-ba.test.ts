/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Item 7 da auditoria externa: a AIBA devolvia `data: ""` em todas as
// linhas. As linhas abaixo são o texto REAL da página, capturado em
// produção por /api/aiba-ba?debug em 21/09/2026 — não é estrutura
// sintética. Foi justamente a falta disso que deixou o bug passar: a
// implementação original tinha sido testada contra um layout inventado
// em que a data vinha logo depois do preço, e na página de verdade ela
// vem uma linha adiante, depois do percentual.

import { describe, it, expect } from 'vitest';
import { parseLinhas, extrairDataPagina } from './aiba-ba';

// Sequência real: nome / unidade / preço / variação / data, repetida por
// produto, e no fim o rótulo geral com a data por extenso.
const LINHAS_REAIS = [
  'Cotação atual e histórica das principais commodities do Oeste baiano.',
  'Soja Disponível', 'Saca 60kg', 'R$ 145,88', '-0,68%', '18/09/2026',
  'Soja Balcão', 'Saca 60kg', 'R$ 136,67', '+0,74%', '18/09/2026',
  'Arroz em Casca', 'Saca 60kg', 'R$ 95,00', '0,00%', '18/09/2026',
  'Café', 'Saca 60kg', 'R$ 1.497,50', '+1,70%', '18/09/2026',
  'Algodão Pluma', 'Arroba (@)', 'R$ 142,67', '-0,46%', '18/09/2026',
  'Caroço de Algodão', 'Tonelada', 'R$ 1.000,00', '+2,56%', '18/09/2026',
  'Data da cotação mais recente:', 'setembro 18, 2026',
];

describe('Item 7: AIBA — data de cada cotação', () => {
  it('extrai a data de TODAS as linhas (antes vinham todas vazias)', () => {
    const { rows } = parseLinhas(LINHAS_REAIS);
    expect(rows).toHaveLength(6);
    for (const row of rows) {
      expect(row.data, row.produto).toBe('18/09/2026');
    }
  });

  it('continua lendo produto, unidade, preço e variação corretamente', () => {
    const { rows } = parseLinhas(LINHAS_REAIS);
    expect(rows[0]).toMatchObject({
      produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', variacaoPct: '-0,68',
    });
    // Item 4: preço com milhar preservado como texto, pra parsePrecoBR converter.
    expect(rows.find(r => r.produto === 'Café')?.preco).toBe('1.497,50');
    expect(rows.find(r => r.produto === 'Caroço de Algodão')?.preco).toBe('1.000,00');
  });

  it('BUG ORIGINAL: olhar só a linha seguinte ao preço acha o percentual, nunca a data', () => {
    // A linha i+1 é o percentual — é por isso que variacaoPct vinha certo
    // e data vinha vazia em produção.
    const iPreco = LINHAS_REAIS.indexOf('R$ 145,88');
    expect(LINHAS_REAIS[iPreco + 1]).toBe('-0,68%');
    expect(LINHAS_REAIS[iPreco + 2]).toBe('18/09/2026');
  });

  it('lê a data geral da página escrita por extenso ("setembro 18, 2026")', () => {
    const { dataReferencia } = parseLinhas(LINHAS_REAIS);
    expect(dataReferencia).toBe('18/09/2026');
  });

  it('cai na data geral quando a linha do produto não tem data própria', () => {
    const semDataNaLinha = [
      'Soja Disponível', 'Saca 60kg', 'R$ 145,88', '-0,68%',
      'Data da cotação mais recente:', 'setembro 18, 2026',
    ];
    expect(parseLinhas(semDataNaLinha).rows[0].data).toBe('18/09/2026');
  });

  it('sem marcador nenhum não inventa data — fica vazio', () => {
    const semMarcador = ['Soja Disponível', 'Saca 60kg', 'R$ 145,88', '-0,68%'];
    const { rows, dataReferencia } = parseLinhas(semMarcador);
    expect(dataReferencia).toBe('');
    expect(rows[0].data).toBe('');
  });

  it('data de notícia fora do bloco de cotações não vira data da cotação', () => {
    const comNoticia = [
      'Notícias', 'Colheita avança no oeste baiano', 'Publicado em 02/03/2026',
      ...LINHAS_REAIS.slice(0, 6),
    ];
    // O marcador "Publicado em" não está na lista de marcadores aceitos,
    // e a data da notícia está fora da janela do bloco de preços.
    expect(parseLinhas(comNoticia).dataReferencia).toBe('');
  });

  it('não pega a data do produto seguinte quando um produto vem sem data', () => {
    const lacuna = [
      'Sorgo', 'Saca 60kg', 'R$ 52,00', '0,00%',
      'Milho', 'Saca 60kg', 'R$ 64,67', '0,00%', '18/09/2026',
    ];
    const { rows } = parseLinhas(lacuna);
    expect(rows[0].produto).toBe('Sorgo');
    expect(rows[0].data).toBe('');        // não herda a data do Milho
    expect(rows[1].data).toBe('18/09/2026');
  });

  it('extrairDataPagina aceita o formato numérico também', () => {
    const lines = ['R$ 10,00', 'Atualizado em: 19/09/2026'];
    expect(extrairDataPagina(lines, 0, 0)).toBe('19/09/2026');
  });
});
