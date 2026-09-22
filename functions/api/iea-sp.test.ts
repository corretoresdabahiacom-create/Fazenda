/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// A tabela estadual do IEA-SP vinha VAZIA em produção (zero produtos de
// São Paulo) enquanto a página publicava normalmente. Os textos e
// valores abaixo foram lidos da página real em 22/09/2026
// (ciagri.iea.agricultura.sp.gov.br/precosdiarios/Variacoes.aspx):
// data "21/9/2026", "Boi gordo @ 347,13", "Arroz em casca sc.60 kg
// 115,00", "Bezerro nelore 12 meses unidade 3650,00".
//
// A estrutura reproduz o que quebrava o leitor antigo: página ASP.NET
// com tabela de layout ENVOLVENDO a tabela de dados, e o título da
// seção partido por tags no meio da frase.

import { describe, it, expect } from 'vitest';
import { lerPagina } from './iea-sp';

const PAGINA = `
<html><body>
<table class="layout"><tr><td>
  <span class="titulo">Variações dos Preços Médios Diários <b>Recebidos pelos
  Produtores</b> no Estado de São Paulo nos Principais Escritórios de Desenvolvimento Rural</span>
  <span>Data: 21/9/2026</span>
  <table class="dados">
    <tr><th>Produto</th><th>Unidade</th><th>Preço do dia (R$)</th><th>Variação do Dia Anterior (%)</th></tr>
    <tr><td>Amendoim em casca</td><td>sc.25 kg</td><td>81,00</td><td>5,19</td></tr>
    <tr><td>Arroz em casca</td><td>sc.60 kg</td><td>115,00</td><td>--</td></tr>
    <tr><td>Bezerro nelore 12 meses</td><td>unidade</td><td>3650,00</td><td>5,44</td></tr>
    <tr><td>Boi gordo</td><td>@</td><td>347,13</td><td>0,76</td></tr>
  </table>
</td></tr></table>

<table class="layout"><tr><td>
  <span class="titulo">Variações de Preços no Mercado Atacadista de São Paulo</span>
  <span>Data: 21/9/2026</span>
  <table class="dados">
    <tr><th>Produto</th><th>Unidade</th><th>Preço do dia (R$)</th></tr>
    <tr><td>Banana nanica</td><td>cx.20 kg</td><td>95,00</td></tr>
  </table>
</td></tr></table>

<table class="layout"><tr><td>
  <span class="titulo">Variações de Preços no Mercado Interno e Internacional</span>
  <table class="dados">
    <tr><th>Produto</th><th>Mercado</th><th>Unidade</th><th>Preço do dia (R$)</th></tr>
    <tr><td>Boi gordo</td><td>Indicador ESALQ/BM&amp;F</td><td>@</td><td>352,90</td></tr>
    <tr><td>Soja</td><td>Chicago</td><td>bushel</td><td>10,50</td></tr>
  </table>
</td></tr></table>
</body></html>`;

describe('IEA-SP: leitura por estrutura, não por título no HTML cru', () => {
  it('lê a tabela estadual mesmo com o título partido por tags e tabela aninhada', () => {
    const { recebidos } = lerPagina(PAGINA);
    expect(recebidos).toHaveLength(4);
    expect(recebidos.map(r => r.produto)).toEqual([
      'Amendoim em casca', 'Arroz em casca', 'Bezerro nelore 12 meses', 'Boi gordo',
    ]);
  });

  it('traz produto, unidade e preço da linha do Boi gordo', () => {
    const boi = lerPagina(PAGINA).recebidos.find(r => r.produto === 'Boi gordo');
    expect(boi).toEqual({ produto: 'Boi gordo', unidade: '@', preco: '347,13' });
  });

  it('lê a data que a página publica acima da tabela', () => {
    expect(lerPagina(PAGINA).dataRecebidos).toBe('2026-09-21');
  });

  it('NÃO confunde o mercado atacadista com o preço recebido pelo produtor', () => {
    const { recebidos } = lerPagina(PAGINA);
    expect(recebidos.some(r => /banana/i.test(r.produto))).toBe(false);
  });

  it('separa a tabela de mercado interno/internacional pela coluna Mercado', () => {
    const { internacional } = lerPagina(PAGINA);
    expect(internacional).toHaveLength(2);
    expect(internacional[0].mercado).toBe('Indicador ESALQ/BM&F');
    expect(internacional[0].preco).toBe('352,90');
  });

  it('sem tabela reconhecível, devolve vazio e diz por quê (não inventa linha)', () => {
    const { recebidos, diagnostico } = lerPagina('<html><body><p>Sistema em manutenção</p></body></html>');
    expect(recebidos).toHaveLength(0);
    expect(diagnostico.join(' ')).toContain('Tabelas internas encontradas: 0');
  });

  it('havendo só a tabela do atacadista, não a devolve como preço ao produtor', () => {
    const soAtacado = `
      <table class="layout"><tr><td>
        <span>Variações de Preços no Mercado Atacadista de São Paulo</span>
        <table><tr><th>Produto</th><th>Unidade</th><th>Preço do dia</th></tr>
        <tr><td>Banana nanica</td><td>cx.20 kg</td><td>95,00</td></tr></table>
      </td></tr></table>`;
    expect(lerPagina(soAtacado).recebidos).toHaveLength(0);
  });
});

// Achados da revisão independente sobre esta mesma correção.
describe('Layouts de ASP.NET que quebrariam a leitura de novo', () => {
  it('título e data numa tabelinha separada (faixa de 1 linha) não somem', () => {
    // Padrão comum no ASP.NET: uma <table> só pro título, outra pro dado.
    const html = `
      <table><tr><td>Variações dos Preços Médios Diários Recebidos pelos Produtores — Data: 21/9/2026</td></tr></table>
      <table>
        <tr><th>Produto</th><th>Unidade</th><th>Preço do dia (R$)</th></tr>
        <tr><td>Boi gordo</td><td>@</td><td>347,13</td></tr>
      </table>`;
    const { recebidos, dataRecebidos } = lerPagina(html);
    expect(recebidos).toHaveLength(1);
    expect(recebidos[0].preco).toBe('347,13');
    expect(dataRecebidos).toBe('2026-09-21');
  });

  it('título como primeira linha da própria tabela (colspan) também é lido', () => {
    const html = `
      <table>
        <tr><td colspan="3">Preços Recebidos pelos Produtores — Data: 21/9/2026</td></tr>
        <tr><th>Produto</th><th>Unidade</th><th>Preço do dia</th></tr>
        <tr><td>Boi gordo</td><td>@</td><td>347,13</td></tr>
      </table>`;
    const { recebidos, dataRecebidos } = lerPagina(html);
    expect(recebidos).toHaveLength(1);
    expect(dataRecebidos).toBe('2026-09-21');
  });

  it('data sem o rótulo "Data:" não é aceita (não inventa data da cotação)', () => {
    const html = `
      <table><tr><td>Recebidos pelos Produtores — período de 01/01/2026 a 31/12/2026</td></tr></table>
      <table>
        <tr><th>Produto</th><th>Unidade</th><th>Preço do dia</th></tr>
        <tr><td>Boi gordo</td><td>@</td><td>347,13</td></tr>
      </table>`;
    expect(lerPagina(html).dataRecebidos).toBeNull();
  });
});
