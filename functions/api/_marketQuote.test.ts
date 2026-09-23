/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// SEÇÃO 35 do documento original: 15 cenários de teste obrigatórios.
// Cada teste abaixo referencia explicitamente qual cenário cobre.

import { describe, it, expect } from 'vitest';
import { detectDivergence } from '../../src/lib/alertLogic';
import {
  isValidPrice, findPriceCell,
  normalizeNoticiasAgricolas, normalizeIeaSp, normalizeIncaperEs, normalizeEpagriSc,
  normalizeAiba, normalizeTradingEconomics, normalizeBoiMundo, normalizeScotPracas,
  unidadeCanonica, filtrarPorUnidade,
  parseDataCotacao, normalizarDataIso, textoEhDataOuPeriodo, isLinhaRodape, detectarLocal,
  extrairDataTabela, resumirAtualidade, diaLocalBR, parsePrecoBR,
} from './_marketQuote';

describe('Cenário 1: API retorna preço', () => {
  it('normaliza um preço válido corretamente (IEA-SP)', () => {
    const data = {
      recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '342,50' }],
      sourceUrl: 'http://exemplo.gov.br', fetchedAt: '2026-09-09T12:00:00.000Z',
    };
    const result = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(342.5);
    expect(result[0].isAvailable).toBe(true);
  });
});

describe('Cenário 2: API retorna null', () => {
  it('trata preço null como indisponível, nunca como zero', () => {
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: null }] };
    const result = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].price).toBeNull();
    expect(result[0].isAvailable).toBe(false);
  });
});

describe('Cenário 3: API está indisponível (resposta vazia/nula)', () => {
  it('não quebra e devolve lista vazia quando a resposta é null', () => {
    expect(normalizeNoticiasAgricolas(null, 'boi_gordo', 'Boi Gordo')).toEqual([]);
    expect(normalizeIeaSp(null, 'boi_gordo', 'Boi Gordo')).toEqual([]);
    expect(normalizeAiba(null, 'soja', 'Soja')).toEqual([]);
    expect(normalizeTradingEconomics(null, 'boi_gordo', 'Boi Gordo')).toEqual([]);
    expect(normalizeBoiMundo(null, 'boi_gordo', 'Boi Gordo')).toEqual([]);
  });

  it('não quebra com objeto vazio {}', () => {
    expect(normalizeNoticiasAgricolas({}, 'boi_gordo', 'Boi Gordo')).toEqual([]);
    expect(normalizeIeaSp({}, 'boi_gordo', 'Boi Gordo')).toEqual([]);
  });
});

describe('Cenário 4: API retorna preço antigo (desatualizado)', () => {
  it('preserva o fetchedAt pra quem for checar desatualização depois', () => {
    const dataAntiga = '2020-01-01T00:00:00.000Z';
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '300,00' }], fetchedAt: dataAntiga };
    const result = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].fetchedAt).toBe(dataAntiga);
    // A checagem de "é antigo?" fica pro alertLogic.test.ts (isStale) —
    // aqui só confirmamos que o dado passa adiante sem se perder.
  });
});

describe('Cenário 5: API retorna estado inexistente', () => {
  it('AIBA sempre marca Bahia fixo (fonte é regional) — não aceita outro estado por engano', () => {
    const data = { rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '136,67', data: '09/09/2026' }], sourceUrl: 'x' };
    const result = normalizeAiba(data, 'soja', 'Soja');
    expect(result[0].state).toBe('Bahia');
    expect(result[0].stateCode).toBe('BA');
  });

  it('Notícias Agrícolas agora detecta estado quando a linha é literalmente um nome de estado ou UF (antes sempre ficava null)', () => {
    const data = {
      tables: [{ heading: 'Boi Gordo por Estado', source: 'Scot Consultoria', rows: [
        ['Estado', 'R$/@'],
        ['Bahia', '312,72'],
        ['SP', '349,50'],
        ['Feira de Santana', '308,00'], // cidade real, não deve virar "estado"
      ]}],
      sourceUrl: 'x',
    };
    const result = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].state).toBe('Bahia');
    expect(result[1].state).toBe('São Paulo');
    expect(result[2].state).toBeNull(); // cidade continua sem estado detectado, é esperado
    expect(result[2].municipality).toBe('Feira de Santana');
  });
});

describe('Cenário 6: API retorna produto inexistente (sem correspondência)', () => {
  it('retorna lista vazia quando não há nenhuma linha', () => {
    const dataVazia = { rows: [], sourceUrl: 'x' };
    expect(normalizeAiba(dataVazia, 'ovelha', 'Ovelha')).toEqual([]);
  });

  // BUG REAL ENCONTRADO EM PRODUÇÃO (auditoria externa) e corrigido:
  // os normalizadores percorriam TODAS as linhas de uma fonte que traz
  // vários produtos numa resposta só (ex: AIBA devolve Soja, Milho,
  // Sorgo, Café etc. juntos) e rotulavam CADA linha com o produto
  // PEDIDO, mesmo quando a linha era de outro produto — pedir "milho"
  // podia devolver o preço da Soja rotulado como Milho. Esse era
  // exatamente o ponto cego do teste acima (só testava lista vazia,
  // nunca lista com produtos MISTURADOS).
  it('NÃO confunde uma linha de outro produto com o produto pedido — bug real encontrado por auditoria externa', () => {
    const data = {
      rows: [
        { produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '136,67', data: '09/09/2026' },
        { produto: 'Milho', unidade: 'Saca 60kg', preco: '65,00', data: '08/09/2026' },
        { produto: 'Café', unidade: 'Saca 60kg', preco: '1540,00', data: '08/09/2026' },
      ],
      sourceUrl: 'x',
    };
    // Pedindo "milho", só a linha de Milho deve voltar — nunca Soja ou Café rotulados como Milho.
    const resultadoMilho = normalizeAiba(data, 'milho', 'Milho');
    expect(resultadoMilho).toHaveLength(1);
    expect(resultadoMilho[0].price).toBe(65);

    // Pedindo "soja", só a linha de Soja deve voltar.
    const resultadoSoja = normalizeAiba(data, 'soja', 'Soja');
    expect(resultadoSoja).toHaveLength(1);
    expect(resultadoSoja[0].price).toBe(136.67);

    // Pedindo um produto que não está em nenhuma linha (ex: arroz nessa amostra), nada deve voltar.
    expect(normalizeAiba(data, 'arroz', 'Arroz')).toEqual([]);
  });

  it('IEA-SP não confunde Boi Gordo com Boi Gordo (China) — são produtos diferentes', () => {
    const data = {
      recebidosPelosProdutores: [
        { produto: 'Boi gordo', unidade: '@', preco: '342,50' },
        { produto: 'Boi gordo (China)', unidade: '@', preco: '348,75' },
      ],
      sourceUrl: 'x',
    };
    const resultado = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(resultado).toHaveLength(1);
    expect(resultado[0].price).toBe(342.5);
  });

  it('Incaper reconhece variantes "Castrado"/"Inteiro" como Boi Gordo, mas não confunde com Vaca Gorda', () => {
    const data = {
      precos: [
        { produto: 'Boi Gordo Castrado', minimo: 'R$ 340,00', medio: 'R$ 340,00', maximo: 'R$ 340,00' },
        { produto: 'Vaca Gorda', minimo: 'R$ 310,00', medio: 'R$ 321,86', maximo: 'R$ 330,00' },
      ],
      sourceUrl: 'x',
    };
    const resultadoBoi = normalizeIncaperEs(data, 'boi_gordo', 'Boi Gordo');
    expect(resultadoBoi).toHaveLength(1);
    expect(resultadoBoi[0].price).toBe(340);

    const resultadoVaca = normalizeIncaperEs(data, 'vaca', 'Vaca');
    expect(resultadoVaca).toHaveLength(1);
    expect(resultadoVaca[0].price).toBe(321.86);
  });
});

describe('Cenário 7: API retorna unidade diferente', () => {
  it('preserva a unidade exata informada pela fonte, sem converter sozinho', () => {
    const dataArroba = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '342,50' }] };
    const dataSaca = { rows: [{ produto: 'Milho', unidade: 'Saca 60kg', preco: '65,00', data: '08/09/2026' }], sourceUrl: 'x' };
    expect(normalizeIeaSp(dataArroba, 'boi_gordo', 'Boi Gordo')[0].unit).toBe('@');
    expect(normalizeAiba(dataSaca, 'milho', 'Milho')[0].unit).toBe('Saca 60kg');
  });
});

describe('Cenário 8: API retorna preço zero', () => {
  it('NUNCA trata preço 0 como disponível (regra da seção 16)', () => {
    expect(isValidPrice(0)).toBe(false);
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '0,00' }] };
    const result = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].price).toBeNull();
    expect(result[0].isAvailable).toBe(false);
  });
});

describe('Cenário 9: API retorna preço negativo', () => {
  it('NUNCA trata preço negativo como disponível', () => {
    expect(isValidPrice(-50)).toBe(false);
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '-50,00' }] };
    const result = normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].price).toBeNull();
    expect(result[0].isAvailable).toBe(false);
  });
});

describe('Cenário 10: API retorna preço muito acima da média (anomalia)', () => {
  it('isValidPrice sozinho não julga "muito alto" — isso é responsabilidade do priceSanity.ts, testado separadamente', () => {
    // Preço de R$ 50.000/@ é tecnicamente um número válido (positivo,
    // finito) — a detecção de "isso não faz sentido pro mercado" é uma
    // camada diferente (ver priceSanity.test.ts), de propósito: aqui só
    // validamos que o formato do NÚMERO está correto, não o quão
    // plausível ele é.
    expect(isValidPrice(50000)).toBe(true);
  });
});

describe('Cenário 11: API ultrapassa rate limit', () => {
  it('não se aplica — nenhuma fonte ativa hoje é uma API com cota', () => {
    // Documentado explicitamente: todas as fontes ativas são páginas
    // públicas raspadas (sem chave de API, sem limite de requisições
    // conhecido), então não existe lógica de rate-limit pra testar
    // ainda. Ver functions/api/adapters-status.ts pra fontes que
    // futuramente teriam esse problema (Datagro, Scot granular).
    expect(true).toBe(true);
  });
});

describe('Cenário 12: Fonte muda estrutura JSON', () => {
  it('não quebra quando faltam campos esperados', () => {
    expect(() => normalizeNoticiasAgricolas({ tables: [{ heading: 'X' }] }, 'boi_gordo', 'Boi Gordo')).not.toThrow();
    expect(() => normalizeIeaSp({ recebidosPelosProdutores: [{}] }, 'boi_gordo', 'Boi Gordo')).not.toThrow();
    expect(() => normalizeEpagriSc({ boiGordo: {} }, 'boi_gordo', 'Boi Gordo')).not.toThrow();
  });

  it('não quebra quando um campo vem com tipo errado (número em vez de string)', () => {
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: 342.5 }] };
    expect(() => normalizeIeaSp(data, 'boi_gordo', 'Boi Gordo')).not.toThrow();
  });

  it('findPriceCell não confunde rótulo de contrato (Out/2026) com preço — bug real encontrado e corrigido', () => {
    expect(findPriceCell(['Out/2026', '377,50'])).toBe('377,50');
    expect(findPriceCell(['Set/26', '362,30'])).toBe('362,30');
    expect(findPriceCell(['SP', '348,35'])).toBe('348,35');
  });
});

describe('Cenário 13: Duas fontes apresentam preços diferentes', () => {
  it('cada fonte devolve seu próprio MarketQuote independente — a comparação é feita pelo alertLogic (ver alertLogic.test.ts)', () => {
    const ieaData = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '342,50' }], sourceUrl: 'iea' };
    const aibaData = { rows: [{ produto: 'Boi Gordo', unidade: '@', preco: '350,00', data: '09/09/2026' }], sourceUrl: 'aiba' };
    const q1 = normalizeIeaSp(ieaData, 'boi_gordo', 'Boi Gordo');
    const q2 = normalizeAiba(aibaData, 'boi_gordo', 'Boi Gordo');
    expect(q1[0].price).toBe(342.5);
    expect(q2[0].price).toBe(350);
    expect(q1[0].source).not.toBe(q2[0].source);
  });
});

describe('Cenário 14: Bahia não possui determinada cotação', () => {
  it('retorna lista vazia em vez de inventar quando a AIBA não tem linhas', () => {
    const data = { rows: [], sourceUrl: 'https://aiba.org.br/cotacoes/' };
    expect(normalizeAiba(data, 'ovelha', 'Ovelha')).toEqual([]);
  });
});

describe('Cenário 15: Fonte possui somente preço nacional', () => {
  it('TradingEconomics não define estado (é referência nacional) — nunca finge ser de um estado específico', () => {
    const data = { preco: 347.7, unidade: 'R$/@ (15kg)', sourceUrl: 'x', fetchedAt: '2026-09-09T00:00:00.000Z' };
    const result = normalizeTradingEconomics(data, 'boi_gordo', 'Boi Gordo');
    expect(result[0].state).toBeNull();
    // sourceKind 'mercado', não 'internacional' — ver bug abaixo.
    expect(result[0].sourceKind).toBe('mercado');
  });
});

describe('Bug real reportado em auditoria: TradingEconomics rotulado como "Estados Unidos"', () => {
  it('NÃO marca marketPlace como "Estados Unidos" nem sourceKind como "internacional" — é o mesmo indicador B3/CEPEA, só espelhado por outro agregador (não é preço americano de verdade)', () => {
    const data = { preco: 352.9, unidade: 'R$/@ (15kg)', sourceUrl: 'https://tradingeconomics.com/commodity/beef', fetchedAt: '2026-09-20T16:01:01.917Z' };
    const result = normalizeTradingEconomics(data, 'boi_gordo', 'Boi Gordo');
    expect(result).toHaveLength(1);
    expect(result[0].marketPlace).not.toBe('Estados Unidos');
    expect(result[0].marketPlace).toBeNull();
    expect(result[0].sourceKind).not.toBe('internacional');
    expect(result[0].sourceKind).toBe('mercado');
    // A fonte e a URL continuam presentes — só o rótulo de país/tipo mudou.
    expect(result[0].source).toBe('TradingEconomics');
    expect(result[0].sourceUrl).toBe('https://tradingeconomics.com/commodity/beef');
  });
});

describe('Bug real reportado em auditoria: "Boi no Mundo" descartava 7 de 8 países', () => {
  it('valida preço em US$/@ contra a faixa em dólar, não a faixa em real — sem isso, todo país com preço abaixo de 150 (a faixa BRL do boi gordo) era descartado como "inválido"', () => {
    // Valores reais observados em produção (US$/@) — todos exceto a
    // China ficavam abaixo do piso da faixa em real (150) e eram
    // descartados por engano antes desta correção.
    const data = {
      paises: [
        { pais: 'Brasil', atual: '67,93', haUmAno: '60,00' },
        { pais: 'Argentina', atual: '82,11', haUmAno: '70,00' },
        { pais: 'Uruguai', atual: '87,00', haUmAno: '75,00' },
        { pais: 'Paraguai', atual: '82,65', haUmAno: '70,00' },
        { pais: 'Austrália', atual: '99,16', haUmAno: '90,00' },
        { pais: 'Irlanda', atual: '110,64', haUmAno: '100,00' },
        { pais: 'Estados Unidos', atual: '114,37', haUmAno: '105,00' },
        { pais: 'China', atual: '159,79', haUmAno: '150,00' },
      ],
      unidade: 'US$/@ (15kg)', sourceUrl: 'x', fetchedAt: '2026-09-20T15:58:44.008Z',
    };
    const result = normalizeBoiMundo(data, 'boi_gordo', 'Boi Gordo');
    expect(result).toHaveLength(8);
    expect(result.every(q => q.isAvailable)).toBe(true);
    expect(result.every(q => q.price !== null)).toBe(true);
    expect(result.find(q => q.marketPlace === 'Brasil')?.price).toBe(67.93);
    expect(result.find(q => q.marketPlace === 'Estados Unidos')?.price).toBe(114.37);
    expect(result.find(q => q.marketPlace === 'China')?.price).toBe(159.79);
  });

  it('continua descartando valor grosseiramente errado em dólar (ex: erro de leitura que gera 3 ou 5000)', () => {
    const data = {
      paises: [
        { pais: 'Brasil', atual: '67,93', haUmAno: '60,00' },
        { pais: 'Erro de leitura (perto de zero)', atual: '3,00', haUmAno: '60,00' },
        { pais: 'Erro de leitura (absurdo)', atual: '5000,00', haUmAno: '60,00' },
      ],
      unidade: 'US$/@ (15kg)', sourceUrl: 'x', fetchedAt: '2026-09-20T15:58:44.008Z',
    };
    const result = normalizeBoiMundo(data, 'boi_gordo', 'Boi Gordo');
    expect(result.find(q => q.marketPlace === 'Brasil')?.isAvailable).toBe(true);
    expect(result.find(q => q.marketPlace === 'Erro de leitura (perto de zero)')?.isAvailable).toBe(false);
    expect(result.find(q => q.marketPlace === 'Erro de leitura (absurdo)')?.isAvailable).toBe(false);
  });

  it('isValidPrice: mesmo valor numérico pode ser válido em USD e inválido em BRL (e vice-versa) — a faixa depende da moeda', () => {
    // 68 é plausível como boi gordo em US$/@ mas bem abaixo da faixa em R$/@.
    expect(isValidPrice(68, 'boi_gordo', 'USD')).toBe(true);
    expect(isValidPrice(68, 'boi_gordo', 'BRL')).toBe(false);
    // 352,90 é plausível em R$/@ mas muito acima de qualquer boi em US$/@.
    expect(isValidPrice(352.9, 'boi_gordo', 'BRL')).toBe(true);
    expect(isValidPrice(352.9, 'boi_gordo', 'USD')).toBe(false);
    // Sem moeda especificada, mantém o comportamento antigo (assume BRL).
    expect(isValidPrice(352.9, 'boi_gordo')).toBe(true);
  });
});

describe('Bug real reportado em produção: Notícias Agrícolas comparado contra si mesmo', () => {
  it('não mistura o indicador nacional com a tabela "a prazo" (números diferentes por natureza, não uma divergência)', () => {
    const data = {
      tables: [
        { heading: 'Indicador do Boi Gordo Esalq/B3', source: 'Cepea/Esalq', rows: [['Local', 'R$/@'], ['SP', '349,50']] },
        { heading: 'Boi Gordo - Média SP a prazo', source: 'Scot Consultoria', rows: [['Local', 'R$/@'], ['SP', '156,00']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-10T00:00:00.000Z',
    };
    const result = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    // MUDANÇA DE ABORDAGEM (auditoria de cobertura por estado): antes a
    // tabela "a prazo" era DESCARTADA pra não virar divergência falsa.
    // Descartar tabela custou caro — o mesmo filtro jogava fora as
    // tabelas de mercado físico por praça, que são o dado estadual que
    // o usuário procura (29 praças na soja, 9 no café). Agora as duas
    // entram, cada uma com o TIPO certo, e quem compara preços agrupa
    // por tipo: indicador com indicador, a prazo com a prazo.
    expect(result).toHaveLength(2);
    const indicador = result.find(q => q.priceType === 'indicador');
    const aPrazo = result.find(q => q.priceType === 'a_prazo');
    expect(indicador?.price).toBe(349.5);
    expect(aPrazo?.price).toBe(156);
  });

  it('e a comparação entre fontes continua sem juntar indicador com "a prazo"', () => {
    const data = {
      tables: [
        { heading: 'Indicador do Boi Gordo Esalq/B3', source: 'Cepea/Esalq', rows: [['Local', 'R$/@'], ['SP', '349,50']] },
        { heading: 'Boi Gordo - Média SP a prazo', source: 'Scot Consultoria', rows: [['Local', 'R$/@'], ['SP', '156,00']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-10T00:00:00.000Z',
    };
    const quotes = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    // 349,50 x 156,00 daria "124% de divergência" se fossem comparados.
    const r = detectDivergence(quotes.map(q => ({
      source: q.source, price: q.price, currency: q.currency, priceType: q.priceType, unit: q.unit, date: q.date,
    })));
    expect(r.hasDivergence).toBe(false);
  });

  it('não mistura tabela de outro produto (ex: Milho) quando o pedido é Boi Gordo', () => {
    const data = {
      tables: [
        { heading: 'Indicador do Boi Gordo Esalq/B3', source: 'Cepea/Esalq', rows: [['Local', 'R$/@'], ['SP', '349,50']] },
        { heading: 'Milho - Referência CEPEA', source: 'Cepea/Esalq', rows: [['Local', 'R$/sc'], ['SP', '65,00']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-10T00:00:00.000Z',
    };
    const result = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(349.5);
  });

  it('quando NÃO existe tabela "Indicador", usa a(s) tabela(s) à vista disponível(is) em vez de ficar sem nada', () => {
    const data = {
      tables: [
        { heading: 'Boi Gordo - Média SP a prazo', source: 'Scot Consultoria', rows: [['Local', 'R$/@'], ['SP', '156,00']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-10T00:00:00.000Z',
    };
    const result = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(156);
  });
});

describe('unidadeCanonica / filtrarPorUnidade (histórico sem misturar unidades)', () => {
  it('reconhece as grafias comuns', () => {
    expect(unidadeCanonica('R$/@')).toBe('BRL/@');
    expect(unidadeCanonica('@')).toBe('BRL/@');
    expect(unidadeCanonica('Saca 60kg')).toBe('BRL/saca60');
    expect(unidadeCanonica('sc 60 kg')).toBe('BRL/saca60');
    expect(unidadeCanonica('R$/kg')).toBe('BRL/kg');
    expect(unidadeCanonica('US$/@', 'USD')).toBe('USD/@');
    expect(unidadeCanonica('R$/@ (convertido de R$/kg)')).toBe('BRL/@');
    expect(unidadeCanonica('R$')).toBe('BRL/?');
  });

  it('mantém só a unidade do ponto mais recente', () => {
    const pontos = [
      { data: '2026-01-01', preco: 130, unidade: 'BRL/saca60' },
      { data: '2026-01-02', preco: 2.2, unidade: 'BRL/kg' },
      { data: '2026-01-03', preco: 131, unidade: 'BRL/saca60' },
    ];
    const r = filtrarPorUnidade(pontos);
    expect(r.unidade).toBe('BRL/saca60');
    expect(r.pontos.map(p => p.preco)).toEqual([130, 131]);
  });

  it('com referência, descarta pontos antigos sem unidade', () => {
    const r = filtrarPorUnidade([{ data: 'a', preco: 1 }, { data: 'b', preco: 2, unidade: 'BRL/@' }], 'BRL/@');
    expect(r.pontos).toHaveLength(1);
  });

  it('histórico antigo sem unidade volta como estava', () => {
    const r = filtrarPorUnidade([{ data: 'a', preco: 1 }, { data: 'b', preco: 2 }]);
    expect(r.pontos).toHaveLength(2);
    expect(r.unidade).toBeNull();
  });
});

describe('Bug real reportado em auditoria (item 3): /api/quotes?product=cafe sempre devolvia 0 resultados', () => {
  it('normalizeNoticiasAgricolas reconhece tabela de "Café" (com acento) — antes o \\b do JS nunca casava com "é"', () => {
    // Dado real observado em produção: /api/cotacoes?produto=cafe traz
    // essas tabelas, mas /api/quotes?product=cafe devolvia 0 porque
    // TABELA_ALIASES.cafe usava /\bcaf[ée]\b/i, que nunca casa com
    // "Café" seguido de espaço (limite de palavra do JS não reconhece
    // letra acentuada como caractere de palavra).
    const data = {
      tables: [
        { heading: 'Indicador Café Arábica - Cepea/Esalq', source: 'Cepea/Esalq', rows: [['Data', 'Valor R$'], ['18/09/2026', '1.546,58']] },
        { heading: 'Milho - Referência CEPEA', source: 'Cepea/Esalq', rows: [['Data', 'R$/sc'], ['18/09/2026', '69,29']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-20T00:00:00.000Z',
    };
    const result = normalizeNoticiasAgricolas(data, 'cafe', 'Café');
    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(1546.58);
    expect(result[0].source).toBe('Cepea/Esalq');
  });

  it('não volta a casar "Cafeeiro" ou outra palavra que só começa com "café" — a correção não pode ficar frouxa demais', () => {
    const data = {
      tables: [
        { heading: 'Cafeeiro - Mudas e Insumos', source: 'x', rows: [['Item', 'Preço'], ['Muda', '5,00']] },
      ],
      sourceUrl: 'x', fetchedAt: '2026-09-20T00:00:00.000Z',
    };
    expect(normalizeNoticiasAgricolas(data, 'cafe', 'Café')).toEqual([]);
  });

  it('continua reconhecendo produtos sem acento na borda (controle — não pode ter regredido)', () => {
    const data = {
      tables: [{ heading: 'Indicador do Boi Gordo Esalq / B3', source: 'Cepea/Esalq', rows: [['Data', 'R$/@'], ['18/09/2026', '352,90']] }],
      sourceUrl: 'x', fetchedAt: '2026-09-20T00:00:00.000Z',
    };
    expect(normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo')).toHaveLength(1);
  });
});

describe('Bug real reportado em auditoria (item 4): preço com separador de milhar virava NaN e a cotação sumia', () => {
  it('AIBA: "1.497,50" (Café) e "1.000,00" (Caroço de Algodão) — valores reais observados em produção', () => {
    const data = {
      rows: [
        { produto: 'Café', unidade: 'Saca 60kg', preco: '1.497,50', variacaoPct: '+1,70', data: '' },
        { produto: 'Caroço de Algodão', unidade: 'Tonelada', preco: '1.000,00', variacaoPct: '+2,56', data: '' },
      ],
      sourceUrl: 'https://aiba.org.br/cotacoes/',
    };
    const resultadoCafe = normalizeAiba(data, 'cafe', 'Café');
    expect(resultadoCafe).toHaveLength(1);
    expect(resultadoCafe[0].price).toBe(1497.5);
    expect(resultadoCafe[0].isAvailable).toBe(true);
  });

  it('preço com milhar não vira NaN (IEA-SP, Incaper)', () => {
    expect(parsePrecoBR('1.234,56')).toBe(1234.56);
    expect(parsePrecoBR('R$ 1.234,56')).toBe(1234.56);
    expect(parsePrecoBR('1.500')).toBe(1500); // "1.500" é mil e quinhentos, não 1,5
    expect(parsePrecoBR('145,88')).toBe(145.88);
  });

  it('produto sem alias não recebe as linhas de outro produto', () => {
    // Antes, produto sem alias aceitava TODAS as linhas: Açúcar mostrava
    // o boi gordo do IEA-SP.
    const iea = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '330,00' }] };
    expect(normalizeIeaSp(iea, 'produto_sem_alias', 'X')).toHaveLength(0);
    const incaper = { precos: [{ produto: 'Boi Gordo Castrado', minimo: '300', medio: '310', maximo: '320' }] };
    expect(normalizeIncaperEs(incaper, 'produto_sem_alias', 'X')).toHaveLength(0);
  });

  it('Epagri-SC só devolve boi para boi_gordo e vaca para vaca', () => {
    const epagri = { boiGordo: { data: '2026-09-01', preco: 330 }, vacaGorda: { data: '2026-09-01', preco: 300 } };
    expect(normalizeEpagriSc(epagri, 'feijao', 'Feijão')).toHaveLength(0);
    expect(normalizeEpagriSc(epagri, 'boi_gordo', 'Boi').map(q => q.price)).toEqual([330]);
  });

  it('continua funcionando pra preço pequeno sem milhar (controle — não pode ter regredido)', () => {
    const data = { rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', data: '' }], sourceUrl: 'x' };
    const result = normalizeAiba(data, 'soja', 'Soja');
    expect(result[0].price).toBe(145.88);
  });
});

// ---------------------------------------------------------------------
// Itens 5, 6, 7 e 8 da auditoria externa — data da cotação, data vazando
// pro campo de local, AIBA sem data e defasagem entre fontes.
//
// Todos os textos usados aqui foram copiados VERBATIM da resposta de
// produção de /api/cotacoes?produto=boi_gordo em 21/09/2026 — nenhum é
// sintético, justamente porque os bugs 3 e 4 passaram batido por testes
// que usavam texto inventado.
// ---------------------------------------------------------------------

describe('Item 5: data da cotação é a da FONTE, nunca a hora da busca', () => {
  const FETCHED = '2026-09-21T17:15:14.953Z';

  it('lê "Atualizado em: 18/09/2026" do rodapé da tabela', () => {
    const table = {
      heading: 'Indicador do Boi Gordo Esalq / B3',
      rows: [
        ['Data', 'à vista R$', 'Variação (%)'],
        ['18/09/2026', '352,90', '0,10%'],
        ['Atualizado em: 18/09/2026', 'Ver histórico'],
      ],
    };
    expect(extrairDataTabela(table, FETCHED)).toBe('2026-09-18');
  });

  it('lê "Valores do dia: 18/09/2026" (formato do quadro INDICADORES CEPEA)', () => {
    const table = { rows: [['PRODUTO (R$)', 'PREÇO'], ['Boi Gordo (média SP/@)', '352,90'], ['Valores do dia: 18/09/2026']] };
    expect(extrairDataTabela(table, FETCHED)).toBe('2026-09-18');
  });

  it('lê "Última atualização: 14:02 (21/09)" completando o ano pela data da busca', () => {
    const table = { rows: [['CONTRATO', 'PREÇO'], ['Boi Gordo (SET 26)', '359,00'], ['Última atualização: 14:07 (21/09)']] };
    expect(extrairDataTabela(table, FETCHED)).toBe('2026-09-21');
  });

  it('data sem ano na virada do ano assume o ano anterior, não uma data no futuro', () => {
    // Página ainda mostrando "(30/12)" numa consulta feita em 02/01/2027.
    expect(parseDataCotacao('Última atualização: 18:00 (30/12)', '2027-01-02T12:00:00Z')).toBe('2026-12-30');
  });

  it('lê a data no fim de uma nota longa ("...prazo de 20 dias Atualizado em: 17/09/2026")', () => {
    const table = {
      rows: [
        ['Município', 'Boi Gordo - (R$/@ - à vista)'],
        ['SP Barretos', '346,00'],
        ['*Preços brutos, para descontar os impostos (R$/@) - **Região de Cuiabá inclui Rondonópolis - ***prazo de 20 dias Atualizado em: 17/09/2026', ''],
      ],
    };
    expect(extrairDataTabela(table, FETCHED)).toBe('2026-09-17');
  });

  it('tabela sem data declarada devolve null — nunca a data de hoje', () => {
    const table = { rows: [['Região', 'Preço'], ['Brasil Central', '5,65']] };
    expect(extrairDataTabela(table, FETCHED)).toBeNull();
  });

  it('BUG ORIGINAL: o campo date do MarketQuote trazia o fetchedAt', () => {
    const data = {
      fetchedAt: FETCHED,
      sourceUrl: 'https://www.noticiasagricolas.com.br/cotacoes/boi-gordo',
      tables: [{
        heading: 'Indicador do Boi Gordo Esalq / B3',
        source: 'Cepea/Esalq',
        rows: [
          ['Data', 'à vista R$', 'Variação (%)'],
          ['18/09/2026', '352,90', '0,10%'],
          ['Atualizado em: 18/09/2026', 'Ver histórico'],
        ],
      }],
    };
    const [quote] = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(quote.date).toBe('2026-09-18');   // data da fonte
    expect(quote.date).not.toBe(FETCHED);     // e não a hora da busca
    expect(quote.fetchedAt).toBe(FETCHED);    // que continua no campo certo
  });

  it('diaLocalBR usa o calendário do Brasil (UTC-3), não o UTC', () => {
    // 01:30 UTC do dia 22 ainda é dia 21 no Brasil.
    expect(diaLocalBR('2026-09-22T01:30:00Z')).toBe('2026-09-21');
  });
});

describe('Item 6: data e mês de contrato não podem virar município/praça', () => {
  const FETCHED = '2026-09-21T17:15:14.953Z';

  it('"18/09/2026" na 1ª coluna não vira município nem praça', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [{
        heading: 'Indicador do Boi Gordo Esalq / B3', source: 'Cepea/Esalq',
        rows: [['Data', 'à vista R$', 'Variação (%)'], ['18/09/2026', '352,90', '0,10%']],
      }],
    };
    const [quote] = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(quote.municipality).toBeNull();
    expect(quote.marketPlace).toBeNull();
    expect(quote.date).toBe('2026-09-18');
  });

  it('"Setembro/2026" (mês do contrato B3) vai pra referenceLabel, não pra praça', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [{
        heading: 'Boi Gordo - B3 (Pregão Regular)', source: 'B3',
        rows: [['Contrato - Mês', 'Fechamento (R$/@)', 'Variação (%)'], ['Setembro/2026', '359,70', '0,31']],
      }],
    };
    const [quote] = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(quote.municipality).toBeNull();
    expect(quote.marketPlace).toBeNull();
    expect(quote.referenceLabel).toBe('Setembro/2026');
    expect(quote.priceType).toBe('futuro');
  });

  it('CONTROLE: praça de verdade continua sendo preenchida', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [{
        heading: 'Boi Gordo Mercado Físico - Scot Consultoria', source: 'Scot',
        rows: [['Município', 'Boi Gordo - (R$/@ - à vista)'], ['SP Barretos', '346,00']],
      }],
    };
    const [quote] = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(quote.marketPlace).toBe('SP Barretos');
    expect(quote.referenceLabel).toBeNull();
  });

  it('textoEhDataOuPeriodo distingue rótulo de data de nome de lugar', () => {
    for (const t of ['18/09/2026', 'Setembro/2026', 'Set/26', '(21/09)', '09/2026', '2026-09-18']) {
      expect(textoEhDataOuPeriodo(t), t).toBe(true);
    }
    for (const t of ['SP Barretos', 'Rio Grande do Sul', 'MG Triângulo', 'Bahia', 'MT Cuiabá*', 'Brasil Central']) {
      expect(textoEhDataOuPeriodo(t), t).toBe(false);
    }
  });

  it('linha de rodapé não vira cotação fantasma (e não entra como preço 18092026)', () => {
    expect(isLinhaRodape(['Atualizado em: 18/09/2026', 'Ver histórico'])).toBe(true);
    expect(isLinhaRodape(['Última atualização: 14:02 (21/09)'])).toBe(true);
    expect(isLinhaRodape(['SP Barretos', '346,00'])).toBe(false);

    const data = {
      fetchedAt: '2026-09-21T17:15:14.953Z', sourceUrl: 'x',
      tables: [{
        heading: 'Indicador do Boi Gordo Esalq / B3', source: 'Cepea/Esalq',
        rows: [
          ['Data', 'à vista R$', 'Variação (%)'],
          ['18/09/2026', '352,90', '0,10%'],
          ['Atualizado em: 18/09/2026', 'Ver histórico'],
        ],
      }],
    };
    // Só a linha de preço vira cotação — o rodapé é descartado.
    expect(normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo')).toHaveLength(1);
  });

  it('produto SEM faixa de sanidade: a data do rodapé não entra como preço', () => {
    // Antes, "Atualizado em: 18/09/2026" virava o número 18092026 e, sem
    // faixa cadastrada pra segurar, passava como preço válido.
    const data = {
      fetchedAt: '2026-09-21T17:15:14.953Z', sourceUrl: 'x',
      tables: [{
        heading: 'Ovos', source: 'Cepea',
        rows: [['Praça', 'R$/cx'], ['Bastos', '150,00'], ['Atualizado em: 18/09/2026', 'Ver histórico']],
      }],
    };
    const quotes = normalizeNoticiasAgricolas(data, 'ovos', 'Ovos');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].price).toBe(150);
  });
});

describe('Item 7: AIBA devolvia data vazia em todas as linhas', () => {
  it('usa a data da linha quando existe', () => {
    const data = {
      rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', variacaoPct: '-0,68', data: '19/09/2026' }],
      sourceUrl: 'https://aiba.org.br/cotacoes/', fetchedAt: '2026-09-21T17:14:49.127Z',
    };
    expect(normalizeAiba(data, 'soja', 'Soja')[0].date).toBe('2026-09-19');
  });

  it('cai na data de referência da página quando a linha não tem data', () => {
    const data = {
      rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', variacaoPct: '-0,68', data: '' }],
      dataReferencia: '19/09/2026',
      sourceUrl: 'https://aiba.org.br/cotacoes/', fetchedAt: '2026-09-21T17:14:49.127Z',
    };
    expect(normalizeAiba(data, 'soja', 'Soja')[0].date).toBe('2026-09-19');
  });

  it('sem data nenhuma continua null — nunca o fetchedAt (estado real observado em produção)', () => {
    const data = {
      rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', variacaoPct: '-0,68', data: '' }],
      sourceUrl: 'https://aiba.org.br/cotacoes/', fetchedAt: '2026-09-21T17:14:49.127Z',
    };
    const [quote] = normalizeAiba(data, 'soja', 'Soja');
    expect(quote.date).toBeNull();
    expect(quote.fetchedAt).toBe('2026-09-21T17:14:49.127Z');
  });

  it('normalizarDataIso preserva texto em formato desconhecido em vez de apagar', () => {
    expect(normalizarDataIso('18/09/2026')).toBe('2026-09-18');
    expect(normalizarDataIso('2026-09-18T10:00:00Z')).toBe('2026-09-18');
    expect(normalizarDataIso('semana 38')).toBe('semana 38');
    expect(normalizarDataIso('')).toBeNull();
  });
});

describe('Item 8: defasagem entre fontes exibidas juntas', () => {
  const AGORA = '2026-09-21T17:15:00.000Z';
  const base = (source: string, date: string | null) => ({
    productId: 'boi_gordo', productLabel: 'Boi Gordo',
    state: null, stateCode: null, region: null, municipality: null, marketPlace: null, referenceLabel: null,
    price: 350, currency: 'BRL' as const, unit: 'R$/@', priceType: 'indicador' as const,
    date, fetchedAt: AGORA, source, sourceUrl: 'x', sourceKind: 'mercado' as const,
    isOfficial: false, isEstimated: false as const, isAvailable: true,
  });

  it('mede a defasagem real observada em 21/09/2026 (Cepea 18/09, Datagro 17/09, IMEA 21/09)', () => {
    const resumo = resumirAtualidade([
      base('Cepea/Esalq', '2026-09-18'),
      base('Datagro', '2026-09-17'),
      base('IMEA - Instituto Mato-grossense de Economia Agropecuária', '2026-09-21'),
    ], AGORA);
    expect(resumo.dataMaisRecente).toBe('2026-09-21');
    expect(resumo.dataMaisAntiga).toBe('2026-09-17');
    expect(resumo.diferencaEmDias).toBe(4);
    expect(resumo.mesmaData).toBe(false);
    expect(resumo.aviso).toContain('não são todas do mesmo dia');
    expect(resumo.aviso).toContain('17/09/2026');
    expect(resumo.aviso).toContain('21/09/2026');
  });

  it('todas as fontes do mesmo dia: nenhum aviso', () => {
    const resumo = resumirAtualidade([
      base('Cepea/Esalq', '2026-09-21'),
      base('Datagro', '2026-09-21'),
    ], AGORA);
    expect(resumo.mesmaData).toBe(true);
    expect(resumo.diferencaEmDias).toBe(0);
    expect(resumo.aviso).toBeNull();
  });

  it('avisa quando até a cotação mais nova já está velha', () => {
    const resumo = resumirAtualidade([base('Cepea/Esalq', '2026-09-18')], AGORA);
    expect(resumo.aviso).toContain('3 dias atrás');
  });

  it('lista as fontes que não informam data em vez de silenciar', () => {
    const resumo = resumirAtualidade([
      base('Cepea/Esalq', '2026-09-21'),
      base('TradingEconomics', null),
    ], AGORA);
    expect(resumo.fontesSemData).toEqual(['TradingEconomics']);
    expect(resumo.aviso).toContain('TradingEconomics');
  });

  it('não deixa uma fonte com muitas linhas (33 praças da Scot) pesar mais que as outras', () => {
    const quotes = [
      ...Array.from({ length: 33 }, () => base('Scot Consultoria', '2026-09-17')),
      base('Cepea/Esalq', '2026-09-18'),
    ];
    const resumo = resumirAtualidade(quotes, AGORA);
    expect(resumo.porFonte).toHaveLength(2);
    expect(resumo.diferencaEmDias).toBe(1);
  });

  it('ignora data em formato não-ISO na aritmética, mas não quebra', () => {
    const resumo = resumirAtualidade([
      base('Epagri/Cepa', 'semana 38'),
      base('Cepea/Esalq', '2026-09-21'),
    ], AGORA);
    expect(resumo.dataMaisRecente).toBe('2026-09-21');
    expect(resumo.fontesSemData).toEqual(['Epagri/Cepa']);
  });
});

// Achados da revisão independente feita sobre esta mesma correção —
// cada um virou teste antes de ser corrigido.
describe('Revisão da correção dos itens 5-8', () => {
  const FETCHED = '2026-09-21T17:15:14.953Z';

  it('extrairDataTabela cai na 1ª coluna quando não há rodapé (paridade com src/lib/dataCotacao.ts)', () => {
    const table = { rows: [['Data', 'à vista R$'], ['18/09/2026', '352,90']] };
    expect(extrairDataTabela(table, FETCHED)).toBe('2026-09-18');
  });

  it('nota de rodapé que cita municípios não vira cotação nem local', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [{
        heading: 'Boi Gordo Mercado Físico - Scot Consultoria', source: 'Scot',
        rows: [
          ['Município', 'Boi Gordo - (R$/@ - à vista)'],
          ['MT Cuiabá*', '328,50'],
          ['*Preços brutos, para descontar os impostos (R$/@) - **Região de Cuiabá inclui Rondonópolis - ***prazo de 20 dias Atualizado em: 17/09/2026', ''],
        ],
      }],
    };
    const quotes = normalizeNoticiasAgricolas(data, 'boi_gordo', 'Boi Gordo');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].marketPlace).toBe('MT Cuiabá*');
    expect(quotes[0].date).toBe('2026-09-17');
  });

  it('resumirAtualidade não quebra com lista vazia', () => {
    const r = resumirAtualidade([], FETCHED);
    expect(r.dataMaisRecente).toBeNull();
    expect(r.aviso).toBeNull();
  });

  it('parseDataCotacao devolve null pra data impossível em vez de rolar pro mês seguinte', () => {
    expect(parseDataCotacao('Atualizado em: 31/02/2026', FETCHED)).toBeNull();
    expect(parseDataCotacao('Atualizado em: 32/01/2026', FETCHED)).toBeNull();
    expect(parseDataCotacao('sem data nenhuma aqui', FETCHED)).toBeNull();
  });
});

// ---------------------------------------------------------------------
// Auditoria de fontes por estado: a tabela de praças da Scot (33 praças,
// 20 estados) existia no app mas não entrava em /api/quotes. Os dados
// abaixo são verbatim da resposta de /api/scot-pracas em 22/09/2026.
// ---------------------------------------------------------------------
describe('Scot Consultoria por praça: cobertura estadual que estava fora do /api/quotes', () => {
  const dados = {
    pracas: [
      { praca: 'SP Barretos', estado: 'São Paulo', regiao: 'Barretos', unidade: 'R$/@', boiGordoVista: '346,00', boiGordoPrazo: '350,00', vacaGorda: '326,50' },
      { praca: 'GO Goiânia', estado: 'Goiás', regiao: 'Goiânia', unidade: 'R$/@', boiGordoVista: '333,50', boiGordoPrazo: '337,00', vacaGorda: '319,50' },
      { praca: 'GO Reg. Sul', estado: 'Goiás', regiao: 'Reg. Sul', unidade: 'R$/@', boiGordoVista: '331,50', boiGordoPrazo: '335,00', vacaGorda: '316,50' },
      { praca: 'RS Oeste (kg)', estado: 'Rio Grande do Sul', regiao: 'Oeste', unidade: 'R$/kg', boiGordoVista: '12,55', boiGordoPrazo: '12,70', vacaGorda: '11,35' },
    ],
    fechamento: '18/09/2026',
    sourceUrl: 'https://www.noticiasagricolas.com.br/cotacoes/boi-gordo/boi-gordo-scot-consultoria',
    fetchedAt: '2026-09-22T09:22:28.356Z',
  };

  it('traz as praças do estado pedido, com a data de fechamento da fonte', () => {
    const quotes = normalizeScotPracas(dados, 'boi_gordo', 'Boi Gordo', 'Goiás');
    expect(quotes).toHaveLength(2);
    expect(quotes.map(q => q.marketPlace)).toEqual(['GO Goiânia', 'GO Reg. Sul']);
    expect(quotes[0].price).toBe(333.5);
    expect(quotes[0].date).toBe('2026-09-18');       // data publicada, não a da busca
    expect(quotes[0].source).toBe('Scot Consultoria');
    expect(quotes[0].isOfficial).toBe(false);        // consultoria privada
    expect(quotes[0].state).toBe('Goiás');
  });

  it('vaca usa a coluna da vaca gorda, não a do boi', () => {
    const quotes = normalizeScotPracas(dados, 'vaca', 'Vaca', 'Goiás');
    expect(quotes[0].price).toBe(319.5);
  });

  it('praça gaúcha em R$/kg não é descartada pela faixa da arroba', () => {
    // 12,55 está fora da faixa 150-600 (arroba), mas é preço por quilo.
    const quotes = normalizeScotPracas(dados, 'boi_gordo', 'Boi Gordo', 'Rio Grande do Sul');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].price).toBe(12.55);
    expect(quotes[0].isAvailable).toBe(true);
    expect(quotes[0].unit).toBe('R$/kg');   // unidade preservada, sem converter
  });

  it('sem filtro de estado, devolve todas as praças (quem chama decide)', () => {
    // /api/quotes só pede a Scot quando há estado escolhido; a função
    // em si não filtra sozinha.
    expect(normalizeScotPracas(dados, 'boi_gordo', 'Boi Gordo', null)).toHaveLength(4);
  });

  it('produto que a tabela não cobre devolve vazio em vez de improvisar', () => {
    expect(normalizeScotPracas(dados, 'soja', 'Soja', 'Goiás')).toHaveLength(0);
  });

  it('só preço à vista — prazo 30 dias não vira "outra fonte"', () => {
    const quotes = normalizeScotPracas(dados, 'boi_gordo', 'Boi Gordo', 'São Paulo');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].priceType).toBe('a_vista');
    expect(quotes[0].price).toBe(346);
  });
});

describe('Faixa de sanidade por unidade (R$/kg x R$/@)', () => {
  it('12,55 é válido por quilo e inválido por arroba', () => {
    expect(isValidPrice(12.55, 'boi_gordo', 'BRL', 'R$/kg')).toBe(true);
    expect(isValidPrice(12.55, 'boi_gordo', 'BRL', 'R$/@')).toBe(false);
  });

  it('"Saca 60kg" não é confundida com preço por quilo', () => {
    // 145,88 a saca é válido; se fosse lido como R$/kg, cairia fora da faixa.
    expect(isValidPrice(145.88, 'soja', 'BRL', 'Saca 60kg')).toBe(true);
  });

  it('erro grosseiro continua sendo barrado nas duas unidades', () => {
    expect(isValidPrice(1805, 'boi_gordo', 'BRL', 'R$/kg')).toBe(false);
    expect(isValidPrice(0.6, 'boi_gordo', 'BRL', 'R$/kg')).toBe(false);
  });
});

// ---------------------------------------------------------------------
// Cobertura por estado: as tabelas de MERCADO FÍSICO (o dado por praça,
// que é o que o produtor procura) estavam sendo descartadas, e as praças
// que sobravam não eram associadas ao estado. Os nomes abaixo são os que
// a fonte realmente publica, lidos das páginas de café e soja do
// Notícias Agrícolas em 22/09/2026.
// ---------------------------------------------------------------------
describe('Estado reconhecido a partir do nome da praça', () => {
  it('praça com UF colada (formato do mercado físico de soja e café)', () => {
    expect(detectarLocal('Guaxupé/MG')).toEqual({ estado: 'Minas Gerais', uf: 'MG', ehSomenteEstado: false });
    expect(detectarLocal('Não-Me-Toque/RS').estado).toBe('Rio Grande do Sul');
    expect(detectarLocal('Luís Eduardo Magalhães/BA').estado).toBe('Bahia');
    expect(detectarLocal('Brasília/DF').estado).toBe('Distrito Federal');
    expect(detectarLocal('Marechal Cândido Rondon/PR').estado).toBe('Paraná');
    expect(detectarLocal('Porto Santos/SP').estado).toBe('São Paulo');
  });

  it('estado por extenso dentro do texto da linha', () => {
    expect(detectarLocal('Média Rio Grande do Sul').estado).toBe('Rio Grande do Sul');
    expect(detectarLocal('Oeste da Bahia').estado).toBe('Bahia');
  });

  it('não confunde Mato Grosso do Sul com Mato Grosso', () => {
    expect(detectarLocal('São Gabriel do Oeste/MS').estado).toBe('Mato Grosso do Sul');
    expect(detectarLocal('Média Mato Grosso do Sul').estado).toBe('Mato Grosso do Sul');
    expect(detectarLocal('Média Mato Grosso').estado).toBe('Mato Grosso');
  });

  it('linha que É o estado não vira município (mas a praça, sim)', () => {
    expect(detectarLocal('Bahia').ehSomenteEstado).toBe(true);
    expect(detectarLocal('Oeste da Bahia').ehSomenteEstado).toBe(false);
  });

  it('praça sem UF continua sem estado — não chuta', () => {
    expect(detectarLocal('Campo Grande').estado).toBeNull();
    expect(detectarLocal('Chapadão do Sul').estado).toBeNull();
    expect(detectarLocal('')).toEqual({ estado: null, uf: null, ehSomenteEstado: false });
  });

  it('sigla de duas letras que não é UF não vira estado', () => {
    expect(detectarLocal('Cooperativa XY').estado).toBeNull();
  });
});

describe('Mercado físico deixa de ser descartado (café e soja reais)', () => {
  const FETCHED = '2026-09-22T09:00:00.000Z';

  it('café: as praças de MG/SP/BA convivem com o indicador nacional', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [
        { heading: 'Indicador Café Arábica - Cepea/Esalq', source: 'Cepea/Esalq',
          rows: [['Data', 'R$/sc'], ['21/09/2026', '1.546,58'], ['Atualizado em: 21/09/2026', 'Ver histórico']] },
        { heading: 'Café Arábica-Mercado Físico (Tipo 6 Bebida Dura Bica Corrida)', source: 'Notícias Agrícolas',
          rows: [['Praça', 'R$/sc'], ['Guaxupé/MG', '1.520,00'], ['Franca/SP', '1.510,00'], ['Oeste da Bahia', '1.505,00'],
                 ['Atualizado em: 21/09/2026', 'Ver histórico']] },
      ],
    };
    const quotes = normalizeNoticiasAgricolas(data, 'cafe', 'Café');
    expect(quotes).toHaveLength(4);   // 1 indicador + 3 praças

    const guaxupe = quotes.find(q => q.marketPlace === 'Guaxupé/MG');
    expect(guaxupe?.state).toBe('Minas Gerais');
    expect(guaxupe?.stateCode).toBe('MG');
    expect(guaxupe?.priceType).toBe('a_vista');
    expect(guaxupe?.date).toBe('2026-09-21');
    expect(guaxupe?.price).toBe(1520);

    expect(quotes.find(q => q.priceType === 'indicador')?.price).toBe(1546.58);
    expect(quotes.filter(q => q.state === 'Bahia')).toHaveLength(1);
  });

  it('soja: praça gaúcha e mato-grossense entram com o estado certo', () => {
    const data = {
      fetchedAt: FETCHED, sourceUrl: 'x',
      tables: [{
        heading: 'Soja - Mercado Físico', source: 'Notícias Agrícolas',
        rows: [['Praça', 'R$/sc'], ['Não-Me-Toque/RS', '157,00'], ['Sorriso/MT', '149,00'], ['Jataí/GO', '152,00'],
               ['Atualizado em: 18/09/2026', 'Ver histórico']],
      }],
    };
    const quotes = normalizeNoticiasAgricolas(data, 'soja', 'Soja');
    expect(quotes.map(q => q.state)).toEqual(['Rio Grande do Sul', 'Mato Grosso', 'Goiás']);
    expect(quotes.every(q => q.date === '2026-09-18')).toBe(true);
    expect(quotes.every(q => q.isAvailable)).toBe(true);
  });
});

// Achados da revisão independente sobre a correção de cobertura. O
// primeiro é grave: o texto da praça que a fonte publica NÃO é
// "Guaxupé/MG" — é "Guaxupé/MG (Cooxupé)", com a cooperativa na mesma
// célula. Conferido na página real do Notícias Agrícolas em 22/09/2026.
describe('Formato REAL da célula de praça (com a cooperativa junto)', () => {
  it('reconhece o estado mesmo com a cooperativa no fim da célula', () => {
    expect(detectarLocal('Não-Me-Toque/RS (Cotrijal)').estado).toBe('Rio Grande do Sul');
    expect(detectarLocal('Nonoai/RS (Coopertradição)').estado).toBe('Rio Grande do Sul');
    expect(detectarLocal('Ubiratã/PR (Coagru)').estado).toBe('Paraná');
    expect(detectarLocal('Marechal Cândido Rondon/PR (Copagril)').estado).toBe('Paraná');
    expect(detectarLocal('Palma Sola/SC (Coopertradição)').estado).toBe('Santa Catarina');
    expect(detectarLocal('Rio do Sul/SC (Cravil)').estado).toBe('Santa Catarina');
    expect(detectarLocal('Guaxupé/MG (Cooxupé)').estado).toBe('Minas Gerais');
  });

  it('com duas UFs na célula, vale a da PRAÇA (a primeira), não a da base', () => {
    // "Castro/PR (Base - Ponta Grossa/PR)": a praça é Castro, no Paraná.
    expect(detectarLocal('Castro/PR (Base - Ponta Grossa/PR)').estado).toBe('Paraná');
    // Caso perigoso: base em outro estado. A praça continua mandando.
    expect(detectarLocal('Sorriso/MT (Base - Paranaguá/PR)').estado).toBe('Mato Grosso');
  });

  it('nome de cooperativa terminado em duas letras não vira estado', () => {
    expect(detectarLocal('Campo Grande (Aprosoja)').estado).toBeNull();
    expect(detectarLocal('Cooperativa Central').estado).toBeNull();
  });
});

describe('Tabelas que casam o nome do produto mas não são o preço dele', () => {
  const base = { fetchedAt: '2026-09-22T09:00:00.000Z', sourceUrl: 'x' };

  it('bolsa estrangeira é futuro, não preço à vista', () => {
    const data = { ...base, tables: [
      { heading: 'Café - Bolsa de Nova Iorque (NYBOT)', source: 'NYBOT',
        rows: [['Contrato', 'US$/lb'], ['Dez/26', '294,55']] },
    ] };
    const quotes = normalizeNoticiasAgricolas(data, 'cafe', 'Café');
    expect(quotes.every(q => q.priceType === 'futuro')).toBe(true);
  });

  it('farelo, óleo e prêmio não entram como preço da soja', () => {
    const data = { ...base, tables: [
      { heading: 'Farelo de Soja', source: 'x', rows: [['Praça', 'R$/t'], ['Média Rio Grande do Sul', '1.900,00']] },
      { heading: 'Óleo de Soja - Bolsa de Chicago', source: 'x', rows: [['Contrato', 'US$'], ['Out/26', '52,30']] },
      { heading: 'Prêmio Soja Paranaguá/PR', source: 'x', rows: [['Mês', 'US$/sc'], ['Setembro/26', '1,50']] },
      { heading: 'Soja - Mercado Físico', source: 'x', rows: [['Praça', 'R$/sc'], ['Sorriso/MT (Sindicato)', '149,00']] },
    ] };
    const quotes = normalizeNoticiasAgricolas(data, 'soja', 'Soja');
    expect(quotes).toHaveLength(1);
    expect(quotes[0].marketPlace).toBe('Sorriso/MT (Sindicato)');
    expect(quotes[0].state).toBe('Mato Grosso');
  });
});
