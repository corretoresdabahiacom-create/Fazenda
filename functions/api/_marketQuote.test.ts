/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// SEÇÃO 35 do documento original: 15 cenários de teste obrigatórios.
// Cada teste abaixo referencia explicitamente qual cenário cobre.

import { describe, it, expect } from 'vitest';
import {
  isValidPrice, findPriceCell,
  normalizeNoticiasAgricolas, normalizeIeaSp, normalizeIncaperEs, normalizeEpagriSc,
  normalizeAiba, normalizeTradingEconomics, normalizeBoiMundo,
  unidadeCanonica, filtrarPorUnidade,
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
    // Só a tabela com "Indicador" no nome deve entrar quando ela existir —
    // a variante "a prazo" some da comparação, evitando divergência falsa.
    expect(result).toHaveLength(1);
    expect(result[0].price).toBe(349.5);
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

  it('IEA-SP: preço de 4 dígitos com milhar não vira NaN', () => {
    const data = { recebidosPelosProdutores: [{ produto: 'Boi gordo', unidade: '@', preco: '1.234,56' }] };
    // Fora da faixa de sanidade do boi gordo de propósito (testa só o parsing) —
    // usa um produto sem faixa de sanidade configurada pra isolar o teste.
    const result = normalizeIeaSp(data, 'produto_sem_faixa_configurada', 'X');
    expect(result[0].price).toBe(1234.56);
    expect(result[0].isAvailable).toBe(true);
  });

  it('Incaper: "R$ 1.234,56" (com prefixo de moeda e milhar) é parseado corretamente', () => {
    const data = { precos: [{ produto: 'Boi Gordo Castrado', minimo: 'R$ 1.000,00', medio: 'R$ 1.234,56', maximo: 'R$ 1.500,00' }] };
    const result = normalizeIncaperEs(data, 'produto_sem_faixa_configurada', 'X');
    expect(result[0].price).toBe(1234.56);
  });

  it('continua funcionando pra preço pequeno sem milhar (controle — não pode ter regredido)', () => {
    const data = { rows: [{ produto: 'Soja Disponível', unidade: 'Saca 60kg', preco: '145,88', data: '' }], sourceUrl: 'x' };
    const result = normalizeAiba(data, 'soja', 'Soja');
    expect(result[0].price).toBe(145.88);
  });
});
