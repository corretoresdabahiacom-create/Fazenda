/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Espelho, no lado do navegador, dos testes de data de
// functions/api/_marketQuote.test.ts (itens 5 e 8 da auditoria externa).
// Os textos são os mesmos, copiados verbatim da resposta de produção de
// /api/cotacoes?produto=boi_gordo em 21/09/2026 — se as duas cópias da
// lógica divergirem, um destes lados quebra.

import { describe, it, expect } from 'vitest';
import {
  parseDataCotacao, textoEhDataOuPeriodo, isLinhaRodape,
  dataDaTabela, formatarDataBR, resumirAtualidadeTabelas, diaLocalBR,
} from './dataCotacao';

const FETCHED = '2026-09-21T17:15:14.953Z';

const TABELA_CEPEA = {
  heading: 'Indicador do Boi Gordo Esalq / B3',
  source: 'Cepea/Esalq',
  rows: [
    ['Data', 'à vista R$', 'Variação (%)'],
    ['18/09/2026', '352,90', '0,10%'],
    ['Atualizado em: 18/09/2026', 'Ver histórico'],
  ],
};

const TABELA_SCOT = {
  heading: 'Mercado Físico - Scot Consultoria',
  rows: [
    ['Município', 'Boi Gordo - (R$/@ - à vista)'],
    ['SP Barretos', '346,00'],
    ['*Preços brutos, para descontar os impostos (R$/@) - **Região de Cuiabá inclui Rondonópolis - ***prazo de 20 dias Atualizado em: 17/09/2026', ''],
  ],
};

const TABELA_IMEA = {
  heading: 'Boi à Vista - IMEA',
  rows: [
    ['Munípicio', 'Média R$/@', 'Variação (%)'],
    ['Cuiabá', '324,30', '+0,03'],
    ['Atualizado em: 21/09/2026', 'Ver histórico'],
  ],
};

describe('Item 5 (tela): data que a fonte publica, não a hora da busca', () => {
  it('lê a data do rodapé da tabela', () => {
    expect(dataDaTabela(TABELA_CEPEA, FETCHED)).toBe('2026-09-18');
    expect(dataDaTabela(TABELA_SCOT, FETCHED)).toBe('2026-09-17');
    expect(dataDaTabela(TABELA_IMEA, FETCHED)).toBe('2026-09-21');
  });

  it('cai na data da 1ª coluna quando não há rodapé com data', () => {
    const t = { rows: [['Data', 'à vista R$'], ['18/09/2026', '352,90']] };
    expect(dataDaTabela(t, FETCHED)).toBe('2026-09-18');
  });

  it('tabela sem data nenhuma devolve null (a tela mostra "não informada")', () => {
    expect(dataDaTabela({ rows: [['Região', 'Preço'], ['Brasil Central', '5,65']] }, FETCHED)).toBeNull();
  });

  it('"Última atualização: 14:02 (21/09)" completa o ano pela data da busca', () => {
    expect(parseDataCotacao('Última atualização: 14:02 (21/09)', FETCHED)).toBe('2026-09-21');
  });

  it('data sem ano na virada do ano não vira data futura', () => {
    expect(parseDataCotacao('Última atualização: 18:00 (30/12)', '2027-01-02T12:00:00Z')).toBe('2026-12-30');
  });

  it('diaLocalBR respeita o fuso do Brasil', () => {
    expect(diaLocalBR('2026-09-22T01:30:00Z')).toBe('2026-09-21');
  });

  it('formatarDataBR devolve o formato que o produtor lê', () => {
    expect(formatarDataBR('2026-09-18')).toBe('18/09/2026');
    expect(formatarDataBR(null)).toBeNull();
  });
});

describe('Item 6 (tela): rótulo de data não é lugar', () => {
  it('distingue data/período de nome de praça', () => {
    for (const t of ['18/09/2026', 'Setembro/2026', '(21/09)', '09/2026']) {
      expect(textoEhDataOuPeriodo(t), t).toBe(true);
    }
    for (const t of ['SP Barretos', 'Brasil Central', 'MG Triângulo']) {
      expect(textoEhDataOuPeriodo(t), t).toBe(false);
    }
  });

  it('reconhece a linha de rodapé', () => {
    expect(isLinhaRodape(['Atualizado em: 18/09/2026', 'Ver histórico'])).toBe(true);
    expect(isLinhaRodape(['SP Barretos', '346,00'])).toBe(false);
  });
});

describe('Item 8 (tela): aviso quando os quadros não são do mesmo dia', () => {
  it('avisa sobre os 4 dias de diferença observados em produção', () => {
    const resumo = resumirAtualidadeTabelas([TABELA_CEPEA, TABELA_SCOT, TABELA_IMEA], FETCHED);
    expect(resumo.maisAntiga).toBe('2026-09-17');
    expect(resumo.maisRecente).toBe('2026-09-21');
    expect(resumo.diferencaEmDias).toBe(4);
    expect(resumo.aviso).toContain('17/09/2026');
    expect(resumo.aviso).toContain('21/09/2026');
  });

  it('tudo do mesmo dia e atual: nenhum aviso na tela', () => {
    const resumo = resumirAtualidadeTabelas([TABELA_IMEA], FETCHED);
    expect(resumo.diferencaEmDias).toBe(0);
    expect(resumo.diasDeAtraso).toBe(0);
    expect(resumo.aviso).toBeNull();
  });

  it('avisa quando a cotação mais nova já tem 3 dias', () => {
    const resumo = resumirAtualidadeTabelas([TABELA_CEPEA], FETCHED);
    expect(resumo.aviso).toContain('3 dias atrás');
  });

  it('conta os quadros sem data em vez de ignorá-los', () => {
    const semData = { rows: [['Região', 'Preço'], ['Brasil Central', '5,65']] };
    const resumo = resumirAtualidadeTabelas([TABELA_IMEA, semData], FETCHED);
    expect(resumo.semData).toBe(1);
    expect(resumo.aviso).toContain('não informa a data');
  });
});

import { hojeLocalISO } from './dataCotacao';
describe('hojeLocalISO', () => {
  it('usa o dia de Brasília, não o de UTC', () => {
    expect(hojeLocalISO(new Date('2026-09-24T01:30:00Z'))).toBe('2026-09-23');
    expect(hojeLocalISO(new Date('2026-09-23T12:00:00Z'))).toBe('2026-09-23');
  });
});

import { dataParaIso } from './dataCotacao';
describe('dataParaIso', () => {
  it('aceita ISO e DD/MM/AAAA', () => {
    expect(dataParaIso('2026-09-18')).toBe('2026-09-18');
    expect(dataParaIso('2026-09-18T10:00:00Z')).toBe('2026-09-18');
    expect(dataParaIso('18/09/2026')).toBe('2026-09-18');
    expect(dataParaIso(null)).toBeNull();
  });
});
