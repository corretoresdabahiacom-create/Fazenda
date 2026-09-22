/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Layout real da página do Incaper conferido em 22/09/2026
// (incaper.es.gov.br/mercado-agricola): a data da coleta fica no
// CABEÇALHO da tabela — "Preço recebido pelo produtor | 18/09/2026" —
// e a palavra "Atualizado" não aparece na página. Os três produtos e
// seus valores também são os que a página publicava nesse dia.

import { describe, it, expect } from 'vitest';
import { parsePrecos } from './incaper-es';

const PAGINA = `
<table>
  <tr><th>Preço recebido pelo produtor</th><th>18/09/2026</th><th></th><th></th></tr>
  <tr><th>Produto</th><th>Mínimo</th><th>Médio</th><th>Máximo</th></tr>
  <tr><td>Boi Gordo Castrado</td><td>R$ 340,00</td><td>R$ 341,99</td><td>R$ 353,00</td></tr>
  <tr><td>Boi Gordo Inteiro</td><td>R$ 333,00</td><td>R$ 346,75</td><td>R$ 350,00</td></tr>
  <tr><td>Vaca Gorda</td><td>R$ 310,00</td><td>R$ 323,69</td><td>R$ 336,00</td></tr>
</table>`;

describe('Incaper: data vem do cabeçalho da tabela, não de "Atualizado em"', () => {
  it('lê os três produtos publicados', () => {
    const { rows } = parsePrecos(PAGINA);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toEqual({
      produto: 'Boi Gordo Castrado', minimo: 'R$ 340,00', medio: 'R$ 341,99', maximo: 'R$ 353,00',
    });
  });

  it('captura a data do cabeçalho', () => {
    expect(parsePrecos(PAGINA).dataDoCabecalho).toBe('2026-09-18');
  });

  it('não confunde a linha de cabeçalho com um produto', () => {
    const { rows } = parsePrecos(PAGINA);
    expect(rows.some(r => /pre[çc]o recebido/i.test(r.produto))).toBe(false);
    expect(rows.some(r => /produto/i.test(r.produto))).toBe(false);
  });

  it('sem data no cabeçalho, devolve null em vez de inventar', () => {
    const semData = `
      <table>
        <tr><th>Preço recebido pelo produtor</th><th></th><th></th><th></th></tr>
        <tr><td>Boi Gordo Castrado</td><td>R$ 340,00</td><td>R$ 341,99</td><td>R$ 353,00</td></tr>
      </table>`;
    expect(parsePrecos(semData).dataDoCabecalho).toBeNull();
  });
});
