/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Os casos abaixo são exatamente o que a tela de Cotações mostrava em
// 21/09/2026 (conferido em tela, com o app publicado) — incluindo o
// mais grave: cotação em dólar exibida com "R$" na frente.

import { describe, it, expect } from 'vitest';
import {
  formatarPreco, moedaExibida, unidadeSemMoeda, precoComUnidade, precoTextoComMoeda, moedasConflitam,
} from './formatoPreco';

describe('Moeda exibida vem da unidade da fonte, depois do campo currency', () => {
  it('reconhece dólar pela unidade, mesmo com currency errado', () => {
    expect(moedaExibida('US$/@ (15kg)', 'BRL')).toBe('USD');
  });

  it('reconhece real', () => {
    expect(moedaExibida('R$/@ (15kg)', 'BRL')).toBe('BRL');
    expect(moedaExibida('Saca 60kg', 'BRL')).toBe('BRL');
  });

  it('sem pista na unidade, usa o currency', () => {
    expect(moedaExibida('@', 'USD')).toBe('USD');
    expect(moedaExibida(null, null)).toBe('BRL');
  });
});

describe('BUG REAL: cotação em dólar aparecia como "R$ 67.93 US$/@"', () => {
  it('Boi no Mundo (Brasil, US$ 67,93/@) sai em dólar e em formato brasileiro', () => {
    const { preco, unidade, moeda } = precoComUnidade(67.93, 'US$/@ (15kg)', 'USD');
    expect(moeda).toBe('USD');
    expect(preco).toBe('US$ 67,93');
    expect(unidade).toBe('/@ (15kg)');
    // O defeito antigo, pra nunca mais voltar:
    expect(`${preco} ${unidade}`).not.toContain('R$');
  });

  it('Argentina (US$ 82,11/@) idem', () => {
    expect(precoComUnidade(82.11, 'US$/@ (15kg)', 'USD').preco).toBe('US$ 82,11');
  });
});

describe('BUG REAL: separador decimal americano', () => {
  it('"352.90" vira "352,90"', () => {
    expect(formatarPreco(352.9)).toBe('R$ 352,90');
  });

  it('milhar usa ponto e decimal usa vírgula (Café da AIBA)', () => {
    expect(formatarPreco(1497.5)).toBe('R$ 1.497,50');
  });

  it('valor alto do Bitcoin não vira notação estranha', () => {
    expect(formatarPreco(444955.12)).toBe('R$ 444.955,12');
  });

  it('casas decimais configuráveis (câmbio usa 4)', () => {
    expect(formatarPreco(5.1237, 'BRL', 4)).toBe('R$ 5,1237');
  });
});

describe('BUG REAL: moeda duplicada ("R$ 352.90 R$/@")', () => {
  it('tira o R$ da unidade quando ele já vai no símbolo', () => {
    const { preco, unidade } = precoComUnidade(352.9, 'R$/@ (15kg)', 'BRL');
    expect(`${preco} ${unidade}`).toBe('R$ 352,90 /@ (15kg)');
  });

  it('unidade sem moeda continua intacta', () => {
    expect(unidadeSemMoeda('Saca 60kg')).toBe('Saca 60kg');
    expect(unidadeSemMoeda('Arroba (@)')).toBe('Arroba (@)');
    expect(unidadeSemMoeda('Tonelada')).toBe('Tonelada');
  });
});

describe('Ausência de preço nunca vira zero', () => {
  it('null, undefined e NaN devolvem null pra quem chama decidir o texto', () => {
    expect(formatarPreco(null)).toBeNull();
    expect(formatarPreco(undefined)).toBeNull();
    expect(formatarPreco(NaN)).toBeNull();
    expect(precoComUnidade(null, '@', 'BRL').preco).toBeNull();
  });
});

describe('Preço que a fonte já mandou como texto brasileiro', () => {
  it('só acrescenta o símbolo, sem remexer na pontuação', () => {
    expect(precoTextoComMoeda('1.497,50')).toBe('R$ 1.497,50');
    expect(precoTextoComMoeda('145,88')).toBe('R$ 145,88');
  });

  it('não duplica símbolo quando a fonte já mandou com ele', () => {
    expect(precoTextoComMoeda('R$ 145,88')).toBe('R$ 145,88');
  });

  it('texto vazio vira null', () => {
    expect(precoTextoComMoeda('')).toBeNull();
    expect(precoTextoComMoeda(null)).toBeNull();
  });
});

describe('Unidade e campo currency discordando: não inventa desempate', () => {
  it('currency USD com unidade em R$ não escolhe moeda — mostra o número e a unidade crua', () => {
    const { preco, unidade, conflito } = precoComUnidade(352.9, 'R$/@', 'USD');
    expect(conflito).toBe(true);
    expect(preco).toBe('352,90');        // sem símbolo: o app não afirma o que não sabe
    expect(unidade).toBe('R$/@');        // texto da fonte preservado, nada escondido
  });

  it('currency em minúsculo não cai em BRL por engano', () => {
    expect(moedaExibida('@', 'usd')).toBe('USD');
    expect(precoComUnidade(67.93, '@', 'usd').preco).toBe('US$ 67,93');
  });

  it('currency desconhecido cai no padrão BRL sem quebrar', () => {
    expect(moedaExibida('@', 'EUR')).toBe('BRL');
    expect(moedasConflitam('@', 'EUR')).toBe(false);
  });

  it('concordando, segue estripando a moeda repetida (comportamento normal)', () => {
    expect(precoComUnidade(67.93, 'US$/@ (15kg)', 'USD').conflito).toBe(false);
    expect(precoComUnidade(67.93, 'US$/@ (15kg)', 'USD').preco).toBe('US$ 67,93');
  });
});

describe('Unidade vinda do cabeçalho da coluna (é o que várias fontes entregam)', () => {
  it('"Preço (R$/@)" e "Fechamento (R$/@)" não deixam parêntese órfão', () => {
    expect(unidadeSemMoeda('Preço (R$/@)')).toBe('/@');
    expect(unidadeSemMoeda('Fechamento (R$/@)')).toBe('/@');
  });

  it('"à vista R$" perde só a moeda e continua legível', () => {
    expect(unidadeSemMoeda('à vista R$')).toBe('à vista');
  });

  it('"Boi Gordo - (R$/@ - à vista)" da Scot mantém a qualificação', () => {
    expect(unidadeSemMoeda('Boi Gordo - (R$/@ - à vista)')).toBe('/@ - à vista');
  });

  it('unidade já limpa não é mexida', () => {
    expect(unidadeSemMoeda('Saca 60kg')).toBe('Saca 60kg');
    expect(unidadeSemMoeda('@')).toBe('@');
    expect(unidadeSemMoeda('Tonelada')).toBe('Tonelada');
  });
});

import { parseValorBR } from './formatoPreco';
describe('parseValorBR', () => {
  it('lê milhar com ponto e decimal com vírgula', () => {
    expect(parseValorBR('1.500')).toBe(1500);
    expect(parseValorBR('1.500,50')).toBe(1500.5);
    expect(parseValorBR('342,5')).toBe(342.5);
    expect(parseValorBR('R$ 2.345.678,90')).toBe(2345678.9);
    expect(parseValorBR('340')).toBe(340);
    expect(parseValorBR('340.25')).toBe(340.25);
  });
  it('recusa texto que não é número', () => {
    expect(parseValorBR('')).toBeNaN();
    expect(parseValorBR('abc')).toBeNaN();
    expect(parseValorBR('1,2,3')).toBeNaN();
  });
});
