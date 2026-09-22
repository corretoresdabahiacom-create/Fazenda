/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A âncora usada pelo adapter do "Boi no Mundo" para achar a data da
// cotação na HOME do portal da Scot.
//
// Os textos abaixo vieram de /api/scot-boi-mundo?debug=1 na produção, em
// 22/09/2026. O diagnóstico varre a página inteira e já lia a data certa
// na linha 244, mas dataPublicada vinha null: a linha fica longe do
// título "Boi no Mundo", fora da janela de 600/2500 caracteres que a
// âncora antiga abria ao redor dele.

import { describe, it, expect } from 'vitest';
import { extrairDataPublicada } from './_dataPublicacao';

// Mesma expressão usada em scot-boi-mundo.ts — se mudar lá, muda aqui.
const ANCORA = /atualizad[oa]\s+em[^\n]{0,80}US\$/i;
const AGORA = '2026-09-22T16:52:04.952Z'; // instante real da resposta

// Linhas verbatim do diagnóstico de produção.
const LINHA_DATA = 'Atualizado em: 21 de setembro - Preços US$/@';
const CABECALHO_DO_PORTAL = 'Terça-feira, 22 de setembro de 2026';
const MANCHETE = 'Cotações de fêmeas caem em São Paulo';

describe('Scot "Boi no Mundo": âncora na legenda da tabela', () => {
  it('acha a data mesmo com o título longe da legenda', () => {
    // Reproduz o que quebrava: "Boi no Mundo" e a legenda separados por
    // muito mais que os 2500 caracteres da janela.
    const html = `
      <h2>Boi no Mundo</h2>
      ${'<p>enchimento do portal</p>'.repeat(300)}
      <table><tr><td>Brasil</td><td>67,86</td></tr></table>
      <p>${LINHA_DATA}</p>`;
    expect(extrairDataPublicada(html, { ancora: ANCORA, agora: AGORA })).toBe('2026-09-21');
  });

  it('a data do cabeçalho do portal não vira data de cotação', () => {
    // Linha 14 do diagnóstico. Tem data válida, mas nenhum marcador —
    // é o dia de hoje no topo do site, não a data do levantamento.
    const html = `<p>${CABECALHO_DO_PORTAL}</p><p>${MANCHETE}</p>`;
    expect(extrairDataPublicada(html, { ancora: ANCORA, agora: AGORA })).toBeNull();
  });

  it('manchete datada com "Atualizado em" não ganha da legenda', () => {
    // O motivo de a âncora existir: numa home de notícias, um bloco de
    // manchete pode trazer o marcador. A âncora exige "atualizado em" E
    // a unidade em dólar na MESMA linha — só a legenda tem as duas.
    const html = `
      <div class="noticias"><p>Atualizado em: 15 de agosto</p><h3>${MANCHETE}</h3></div>
      <h2>Boi no Mundo</h2>
      <p>${LINHA_DATA}</p>`;
    expect(extrairDataPublicada(html, { ancora: ANCORA, agora: AGORA })).toBe('2026-09-21');
  });

  it('sem a legenda, devolve null em vez de inventar', () => {
    const html = `<h2>Boi no Mundo</h2><p>${CABECALHO_DO_PORTAL}</p>`;
    expect(extrairDataPublicada(html, { ancora: ANCORA, agora: AGORA })).toBeNull();
  });

  it('a âncora casa a linha real da produção', () => {
    expect(ANCORA.test(LINHA_DATA)).toBe(true);
    expect(ANCORA.test(CABECALHO_DO_PORTAL)).toBe(false);
    expect(ANCORA.test(MANCHETE)).toBe(false);
  });
});
