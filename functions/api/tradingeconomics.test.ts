/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Frases copiadas verbatim da página real em 22/09/2026
// (tradingeconomics.com/commodity/beef). A página diz duas datas: a do
// movimento do preço (18/09) e a da última atualização do texto
// (21/09). A cotação é a primeira.

import { describe, it, expect } from 'vitest';
import { dataDoPreco } from './tradingeconomics';

describe('TradingEconomics: data do preço, não da página', () => {
  it('lê a frase real da página', () => {
    const html = '<div><p>Beef rose to 352.90 BRL/15KG on September 18, 2026</p><p>Beef - data, forecasts, historical chart - was last updated on September 21 of 2026.</p></div>';
    expect(dataDoPreco(html)).toBe('2026-09-18');
  });
  it('sem a frase do preço, devolve null (a reserva assume)', () => {
    expect(dataDoPreco('<p>was last updated on September 21 of 2026</p>')).toBeNull();
  });
});
