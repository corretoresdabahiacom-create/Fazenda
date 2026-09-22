/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Auditoria de fontes (22/09/2026): IEA-SP, Incaper, TradingEconomics e
// Scot "Boi no Mundo" respondiam sem data nenhuma, e a tela mostrava
// "data não informada pela fonte" para todas elas. Os formatos testados
// aqui cobrem o que cada uma dessas páginas publica.

import { describe, it, expect } from 'vitest';
import { extrairDataPublicada, acharData, candidatosDeData } from './_dataPublicacao';

describe('acharData reconhece os formatos que as fontes usam', () => {
  it('numérico brasileiro', () => {
    expect(acharData('18/09/2026')).toBe('2026-09-18');
    expect(acharData('Atualizado em: 1/9/2026')).toBe('2026-09-01');
    expect(acharData('18/09/26')).toBe('2026-09-18');
  });

  it('por extenso em português (os dois jeitos)', () => {
    expect(acharData('18 de setembro de 2026')).toBe('2026-09-18');
    expect(acharData('setembro 18, 2026')).toBe('2026-09-18');
  });

  it('por extenso em inglês (TradingEconomics)', () => {
    expect(acharData('September 18, 2026')).toBe('2026-09-18');
    expect(acharData('Sep 18 2026')).toBe('2026-09-18');
  });

  it('ISO', () => {
    expect(acharData('2026-09-18T10:00:00Z')).toBe('2026-09-18');
  });

  it('data impossível não é "consertada" pro mês seguinte', () => {
    expect(acharData('31/02/2026')).toBeNull();
    expect(acharData('sem data aqui')).toBeNull();
  });
});

describe('extrairDataPublicada só aceita data anunciada por um marcador', () => {
  it('lê "Atualizado em" (padrão das fontes brasileiras)', () => {
    const html = '<div><p>Preços diários</p><p>Atualizado em: 18/09/2026</p></div>';
    expect(extrairDataPublicada(html)).toBe('2026-09-18');
  });

  it('lê marcador e data em linhas separadas (layout real da AIBA)', () => {
    const html = '<div><span>Data da cotação mais recente:</span><span>setembro 18, 2026</span></div>';
    expect(extrairDataPublicada(html)).toBe('2026-09-18');
  });

  it('lê "Last Updated" em página em inglês', () => {
    const html = '<div><span>Last Updated</span><span>September 21, 2026</span></div>';
    expect(extrairDataPublicada(html)).toBe('2026-09-21');
  });

  it('lê "Preços referentes a" e "Data de referência"', () => {
    expect(extrairDataPublicada('<p>Preços referentes a 19/09/2026</p>')).toBe('2026-09-19');
    expect(extrairDataPublicada('<p>Data de referência: 19/09/2026</p>')).toBe('2026-09-19');
  });

  it('IGNORA data sem marcador — data de notícia não é data de cotação', () => {
    const html = `
      <div class="menu"><a>Notícia publicada 02/03/2026</a></div>
      <table><tr><td>Boi Gordo</td><td>R$ 352,90</td></tr></table>
      <footer>© 2026 Instituto</footer>`;
    expect(extrairDataPublicada(html)).toBeNull();
  });

  it('não confunde script/estilo com conteúdo', () => {
    const html = '<script>var d="Atualizado em 01/01/2020";</script><p>Atualizado em 18/09/2026</p>';
    expect(extrairDataPublicada(html)).toBe('2026-09-18');
  });
});

describe('Modo diagnóstico (para conferir o layout real de uma fonte)', () => {
  it('devolve as linhas candidatas com a data lida', () => {
    const html = '<p>Atualizado em</p><p>18/09/2026</p><p>Boi Gordo</p>';
    const candidatos = candidatosDeData(html);
    expect(candidatos.length).toBeGreaterThan(0);
    expect(candidatos[0].dataLida).toBe('2026-09-18');
    expect(candidatos[0].texto).toContain('Atualizado em');
  });

  it('respeita o limite pra não devolver a página inteira', () => {
    const html = Array.from({ length: 50 }, () => '<p>Atualizado em 18/09/2026</p>').join('');
    expect(candidatosDeData(html, 5)).toHaveLength(5);
  });
});

// Achados da revisão independente — cada um virou teste.
describe('Falsos positivos que a revisão encontrou', () => {
  const AGORA = '2026-09-22T09:00:00Z';

  it('manchete de notícia com data NÃO vence a tabela de cotação', () => {
    // Cenário real: o adapter do "Boi no Mundo" lê a HOME do portal da
    // Scot, cheia de manchete datada. A primeira versão pegava a data
    // da manchete porque ia de cima pra baixo e parava na primeira.
    const html = `
      <div class="noticias"><h2>Preços de reposição seguem firmes</h2><span>15/08/2026</span></div>
      <h3>Boi no Mundo</h3>
      <table><tr><td>Brasil</td><td>67,93</td></tr></table>
      <p>Atualizado em: 22/09/2026</p>`;
    expect(extrairDataPublicada(html, { ancora: /boi\s+no\s+mundo/i, agora: AGORA })).toBe('2026-09-22');
  });

  it('havendo dois marcadores, vale o mais recente', () => {
    const html = '<p>Atualizado em 15/08/2026</p><p>Atualizado em 22/09/2026</p>';
    expect(extrairDataPublicada(html, { agora: AGORA })).toBe('2026-09-22');
  });

  it('rótulo de contrato futuro no fim da página não vira data de cotação', () => {
    const html = '<p>Updated on Oct 15 2027</p>';
    expect(extrairDataPublicada(html, { agora: AGORA })).toBeNull();
  });

  it('data absurda (ano 9999, 1900) é recusada', () => {
    expect(extrairDataPublicada('<p>Atualizado em 01/01/9999</p>', { agora: AGORA })).toBeNull();
    expect(extrairDataPublicada('<p>Atualizado em 01/01/1900</p>', { agora: AGORA })).toBeNull();
  });

  it('"Preços de ..." sozinho não é mais marcador; "Preços do dia" continua sendo', () => {
    expect(extrairDataPublicada('<p>Preços de reposição 15/08/2026</p>', { agora: AGORA })).toBeNull();
    expect(extrairDataPublicada('<p>Preços do dia 22/09/2026</p>', { agora: AGORA })).toBe('2026-09-22');
  });

  it('âncora limita a busca ao trecho da tabela', () => {
    const html = `
      <p>Atualizado em 01/01/2026</p>
      ${'<p>enchimento</p>'.repeat(400)}
      <h3>Boi no Mundo</h3><p>Atualizado em 20/09/2026</p>`;
    expect(extrairDataPublicada(html, { ancora: /boi\s+no\s+mundo/i, agora: AGORA })).toBe('2026-09-20');
  });
});

describe('Formatos conferidos nas páginas reais das fontes (22/09/2026)', () => {
  const AGORA = '2026-09-22T09:00:00Z';

  it('TradingEconomics escreve o ano com "of" no meio', () => {
    expect(acharData('September 21 of 2026')).toBe('2026-09-21');
    expect(extrairDataPublicada('<p>Beef was last updated on September 21 of 2026</p>', { agora: AGORA }))
      .toBe('2026-09-21');
  });

  it('IEA-SP publica "Data: 21/9/2026" (mês com um dígito)', () => {
    expect(acharData('Data: 21/9/2026')).toBe('2026-09-21');
  });
});

// Colhido de /api/scot-boi-mundo?debug=1 na produção, em 22/09/2026. O
// endpoint devolvia os 8 países com preço mas dataPublicada: null, e o
// diagnóstico mostrou por quê: a linha com o marcador é
// "Atualizado em: 21 de setembro - Preços US$/@" — dia e mês, SEM ANO, e
// todos os formatos que o módulo reconhecia exigiam ano de 4 dígitos.
describe('Scot "Boi no Mundo": data sem ano', () => {
  const AGORA = '2026-09-22T16:31:05.228Z'; // instante real da resposta

  it('lê a linha exata que a produção devolveu', () => {
    expect(acharData('Atualizado em: 21 de setembro - Preços US$/@', AGORA)).toBe('2026-09-21');
  });

  it('fecha o caso de ponta a ponta, com o marcador', () => {
    const html = '<p>Atualizado em: 21 de setembro - Pre&ccedil;os US$/@</p>';
    expect(extrairDataPublicada(html, { agora: AGORA })).toBe('2026-09-21');
  });

  it('a data do cabeçalho do site não vira data de cotação', () => {
    // A mesma resposta trazia "Terça-feira, 22 de setembro de 2026" na
    // linha 14 — é a data de hoje no topo do portal, não a da cotação.
    // Sem marcador, continua sendo ignorada.
    expect(extrairDataPublicada('<p>Terça-feira, 22 de setembro de 2026</p>', { agora: AGORA })).toBeNull();
  });

  it('vira o ano pra trás quando o ano corrente jogaria a data no futuro', () => {
    // Página lida em 02/01 mostrando "28 de dezembro": é de dezembro do
    // ano anterior, não do que está começando.
    expect(acharData('Atualizado em: 28 de dezembro', '2027-01-02T12:00:00.000Z')).toBe('2026-12-28');
  });

  it('não atropela os formatos com ano explícito', () => {
    expect(acharData('18 de setembro de 2026', AGORA)).toBe('2026-09-18');
    expect(acharData('Atualizado em: 18/09/2026', AGORA)).toBe('2026-09-18');
  });

  it('dia e mês impossíveis continuam recusados', () => {
    expect(acharData('30 de fevereiro', AGORA)).toBeNull();
    expect(acharData('Atualizado em: 21 de setembril', AGORA)).toBeNull();
  });
});
