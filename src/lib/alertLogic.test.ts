/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import { detectDivergence, isStale, isCotacaoDefasada, checkTargetReached } from './alertLogic';

describe('detectDivergence (Cenário 13: duas fontes com preços diferentes)', () => {
  it('não alerta quando os preços estão próximos', () => {
    const result = detectDivergence([
      { source: 'Cepea', price: 348.35, currency: 'BRL' },
      { source: 'IEA-SP', price: 342.5, currency: 'BRL' },
    ]);
    expect(result.hasDivergence).toBe(false);
  });

  it('alerta quando a diferença passa de 10%', () => {
    const result = detectDivergence([
      { source: 'Cepea', price: 348.35, currency: 'BRL' },
      { source: 'FonteErrada', price: 250.0, currency: 'BRL' },
    ]);
    expect(result.hasDivergence).toBe(true);
    expect(result.maisAlta?.source).toBe('Cepea');
    expect(result.maisBaixa?.source).toBe('FonteErrada');
  });

  it('ignora entradas de moeda diferente (não compara USD com BRL)', () => {
    const result = detectDivergence([
      { source: 'Cepea', price: 348.35, currency: 'BRL' },
      { source: 'Boi no Mundo', price: 67.31, currency: 'USD' },
    ]);
    expect(result.hasDivergence).toBe(false);
  });

  it('não quebra com uma única fonte', () => {
    const result = detectDivergence([{ source: 'Cepea', price: 348.35, currency: 'BRL' }]);
    expect(result.hasDivergence).toBe(false);
  });

  it('não quebra com lista vazia', () => {
    expect(detectDivergence([]).hasDivergence).toBe(false);
  });

  it('ignora entradas com preço nulo ou zero', () => {
    const result = detectDivergence([
      { source: 'A', price: null, currency: 'BRL' },
      { source: 'B', price: 0, currency: 'BRL' },
      { source: 'C', price: 300, currency: 'BRL' },
    ]);
    expect(result.hasDivergence).toBe(false); // só 1 preço válido, não dá pra comparar
  });
});

describe('isStale (Cenário 4: preço antigo)', () => {
  it('detecta cotação com mais de 48h', () => {
    const tresDiasAtras = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
    expect(isStale(tresDiasAtras)).toBe(true);
  });

  it('não marca como desatualizado dentro de 48h', () => {
    const umaHoraAtras = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    expect(isStale(umaHoraAtras)).toBe(false);
  });

  it('retorna null (não assume) quando não há data pra checar', () => {
    expect(isStale(undefined)).toBeNull();
  });

  it('retorna null com data inválida, em vez de quebrar', () => {
    expect(isStale('isso não é uma data')).toBeNull();
  });

  it('respeita um limite de horas customizado', () => {
    const duasHorasAtras = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    expect(isStale(duasHorasAtras, 1)).toBe(true);
    expect(isStale(duasHorasAtras, 24)).toBe(false);
  });
});

describe('checkTargetReached (alvo de preço definido pelo usuário)', () => {
  it('dispara quando o preço atual é igual ou maior que o alvo', () => {
    expect(checkTargetReached(350, 340)).toBe(true);
    expect(checkTargetReached(340, 340)).toBe(true);
  });

  it('não dispara quando o preço está abaixo do alvo', () => {
    expect(checkTargetReached(330, 340)).toBe(false);
  });

  it('nunca dispara sem preço ou sem alvo definido', () => {
    expect(checkTargetReached(null, 340)).toBe(false);
    expect(checkTargetReached(350, null)).toBe(false);
    expect(checkTargetReached(null, null)).toBe(false);
  });

  it('nunca dispara com preço ou alvo zero/negativo (dado inválido)', () => {
    expect(checkTargetReached(0, 340)).toBe(false);
    expect(checkTargetReached(350, -10)).toBe(false);
  });
});

describe('detectDivergence — não confunde à vista com futuro (bug real reportado)', () => {
  it('não alerta comparando um preço à vista com um preço futuro da mesma fonte', () => {
    const result = detectDivergence([
      { source: 'Notícias Agrícolas', price: 349.50, currency: 'BRL', priceType: 'indicador' },
      { source: 'Notícias Agrícolas', price: 377.50, currency: 'BRL', priceType: 'futuro' },
    ]);
    expect(result.hasDivergence).toBe(false);
  });

  it('ainda detecta divergência real entre duas fontes À VISTA de verdade', () => {
    const result = detectDivergence([
      { source: 'Cepea', price: 349.50, currency: 'BRL', priceType: 'indicador' },
      { source: 'FonteErrada', price: 156.00, currency: 'BRL', priceType: 'indicador' },
    ]);
    expect(result.hasDivergence).toBe(true);
  });
});

describe('detectDivergence — não confunde diferença REGIONAL com erro de dado', () => {
  it('preço nacional vs preço de estado não deve ser tratado como divergência de fonte', () => {
    // Cenário real: indicador nacional Cepea (apurado em SP) vs preço
    // físico da Bahia. Uma diferença de ~5% entre praças é NORMAL no
    // mercado de boi — não é erro de dado. Quem monta a lista deve
    // filtrar por escopo ANTES de comparar; este teste documenta o
    // motivo, comparando só o que é do mesmo estado.
    const soDaBahia = [
      { source: 'Datagro', price: 334.17, currency: 'BRL' as const, priceType: 'indicador' },
    ];
    // Uma fonte só = nada pra comparar = nenhum alerta falso.
    expect(detectDivergence(soDaBahia).hasDivergence).toBe(false);
  });

  it('duas fontes do MESMO escopo com diferença grande continuam gerando alerta', () => {
    const mesmaPraca = [
      { source: 'Fonte A', price: 334.17, currency: 'BRL' as const, priceType: 'indicador' },
      { source: 'Fonte B', price: 180.00, currency: 'BRL' as const, priceType: 'indicador' },
    ];
    expect(detectDivergence(mesmaPraca).hasDivergence).toBe(true);
  });
});

describe('detectDivergence — grupos por tipo e unidade (auditoria)', () => {
  it('cotação sem priceType não é comparada com "indicador"', () => {
    const r = detectDivergence([
      { source: 'A', price: 300, currency: 'BRL', priceType: 'indicador' },
      { source: 'B', price: 400, currency: 'BRL' },
    ]);
    expect(r.hasDivergence).toBe(false);
  });

  it('não compara unidades diferentes', () => {
    const r = detectDivergence([
      { source: 'A', price: 130, currency: 'BRL', priceType: 'a_vista', unit: 'Saca 60kg' },
      { source: 'B', price: 320, currency: 'BRL', priceType: 'a_vista', unit: 'R$/@' },
    ]);
    expect(r.hasDivergence).toBe(false);
  });

  it('grupo "indicador" com 1 item não esconde "a_vista" com 2', () => {
    const r = detectDivergence([
      { source: 'I', price: 300, currency: 'BRL', priceType: 'indicador' },
      { source: 'A', price: 300, currency: 'BRL', priceType: 'a_vista' },
      { source: 'B', price: 400, currency: 'BRL', priceType: 'a_vista' },
    ]);
    expect(r.hasDivergence).toBe(true);
  });
});

// ---------------------------------------------------------------------
// Itens 5 e 8 da auditoria externa, na camada de alertas.
// ---------------------------------------------------------------------

describe('Item 5: alerta de cotação desatualizada olha a data da FONTE', () => {
  const AGORA = '2026-09-21T17:00:00Z';

  it('BUG ORIGINAL: o alerta usava fetchedAt, que é sempre "agora" — nunca disparava', () => {
    // A cotação é de 5 dias atrás, mas o app buscou agora mesmo.
    // isStale compara com o relógio real: usa a hora atual de verdade
    // (com AGORA fixo, o teste quebrava 48 h depois de escrito).
    expect(isStale(new Date().toISOString())).toBe(false);                       // era isso que o alerta checava
    expect(isCotacaoDefasada('2026-09-16', 3, AGORA)).toBe(true); // e isto é o que importa
  });

  it('cotação do dia não dispara alerta', () => {
    expect(isCotacaoDefasada('2026-09-21', 3, AGORA)).toBe(false);
  });

  it('não alarma na segunda-feira por causa do fim de semana', () => {
    // Sexta 18/09 vista na segunda 21/09 = 3 dias, dentro do limite.
    expect(isCotacaoDefasada('2026-09-18', 3, AGORA)).toBe(false);
  });

  it('sem data da fonte não afirma nada (null, não false)', () => {
    expect(isCotacaoDefasada(null, 3, AGORA)).toBeNull();
    expect(isCotacaoDefasada('', 3, AGORA)).toBeNull();
    expect(isCotacaoDefasada('semana 38', 3, AGORA)).toBeNull();
  });
});

describe('Item 8: divergência entre fontes de datas diferentes', () => {
  const q = (source: string, price: number, date: string | null) => ({
    source, price, currency: 'BRL' as const, priceType: 'indicador', unit: 'R$/@', date,
  });

  it('marca como NÃO sendo do mesmo dia quando as pontas têm datas distintas', () => {
    const r = detectDivergence([q('Cepea/Esalq', 352.9, '2026-09-18'), q('Datagro', 300.0, '2026-09-17')]);
    expect(r.hasDivergence).toBe(true);
    expect(r.mesmaData).toBe(false);
    expect(r.diferencaEmDias).toBe(1);
    expect(r.maisAlta!.date).toBe('2026-09-18');
    expect(r.maisBaixa!.date).toBe('2026-09-17');
  });

  it('mesma data: divergência real entre fontes, sem ressalva', () => {
    const r = detectDivergence([q('Cepea/Esalq', 352.9, '2026-09-18'), q('Datagro', 300.0, '2026-09-18')]);
    expect(r.mesmaData).toBe(true);
    expect(r.diferencaEmDias).toBe(0);
  });

  it('sem data em alguma ponta não inventa conclusão (mesmaData indefinido)', () => {
    const r = detectDivergence([q('Cepea/Esalq', 352.9, '2026-09-18'), q('TradingEconomics', 300.0, null)]);
    expect(r.hasDivergence).toBe(true);
    expect(r.mesmaData).toBeUndefined();
    expect(r.diferencaEmDias).toBeNull();
  });

  it('CONTROLE: comportamento antigo preservado pra quem não passa data', () => {
    const r = detectDivergence([q('A', 100, null), q('B', 200, null)]);
    expect(r.hasDivergence).toBe(true);
    expect(r.percentualDiferenca).toBe(1);
  });
});

describe('Praças diferentes não são "fontes divergindo"', () => {
  const q = (source: string, price: number, marketPlace: string | null) => ({
    source, price, currency: 'BRL' as const, priceType: 'a_vista', unit: 'R$/sc', marketPlace, date: '2026-09-18',
  });

  it('CASO REAL: soja de Canarana/MT a R$ 134,50 e Porto Paranaguá a R$ 163,00 (21%) não é divergência', () => {
    // Porto contra interior: a diferença é frete, não desacordo de fonte.
    const r = detectDivergence([
      q('Notícias Agrícolas', 134.5, 'Canarana'),
      q('Notícias Agrícolas', 163, 'Porto Paranaguá'),
    ]);
    expect(r.hasDivergence).toBe(false);
  });

  it('mas duas fontes na MESMA praça continuam sendo comparadas', () => {
    const r = detectDivergence([
      q('Notícias Agrícolas', 134.5, 'Sorriso/MT'),
      q('IMEA', 163, 'Sorriso/MT'),
    ]);
    expect(r.hasDivergence).toBe(true);
  });

  it('e os indicadores nacionais (sem praça) também', () => {
    const r = detectDivergence([
      q('Cepea/Esalq', 134.5, null),
      q('Datagro', 163, null),
    ]);
    expect(r.hasDivergence).toBe(true);
  });
});

// Visto na produção em 22/09/2026, na tela de Cotações do café:
//
//   "Divergência entre fontes: Cepea/Esalq (R$ 1534.23) vs.
//    Cepea/Esalq (R$ 957.72) — mais de 10% de diferença."
//
// Mesma fonte nos dois lados. São o café arábica e o conilon — dois
// produtos, publicados pela mesma fonte, no mesmo dia, na mesma
// unidade. O alerta inventava um problema que não existe.
describe('Divergência: não acusar a fonte de discordar de si mesma', () => {
  const cafe = (label: string, price: number) => ({
    source: 'Cepea/Esalq', productLabel: label, price, currency: 'BRL' as const,
    unit: 'R$/saca 60kg', priceType: 'indicador', date: '2026-09-21',
  });

  it('café arábica e conilon não são divergência entre fontes', () => {
    const r = detectDivergence([cafe('Café Arábica', 1534.23), cafe('Café Conilon', 957.72)]);
    expect(r.hasDivergence).toBe(false);
  });

  it('mesma fonte nos dois extremos nunca vira alerta, mesmo sem rótulo', () => {
    // Rede de segurança: ainda que surja uma distinção que a chave de
    // agrupamento não conheça, "X vs. X" não pode ser exibido.
    const r = detectDivergence([cafe('', 1534.23), cafe('', 957.72)]);
    expect(r.hasDivergence).toBe(false);
  });

  it('vencimentos diferentes da B3 não são divergência', () => {
    const futuro = (venc: string, price: number) => ({
      source: 'B3', productLabel: 'Boi Gordo', referenceLabel: venc, price,
      currency: 'BRL' as const, unit: 'Fechamento (R$/@)', priceType: 'futuro', date: '2026-09-21',
    });
    expect(detectDivergence([futuro('Outubro/2026', 359.6), futuro('Maio/2027', 391)]).hasDivergence).toBe(false);
  });

  it('duas FONTES diferentes sobre o mesmo produto continuam sendo alertadas', () => {
    // O alerta precisa continuar existindo — é pra isto que ele serve.
    const r = detectDivergence([
      { source: 'Cepea/Esalq', productLabel: 'Café Arábica', price: 1534.23, currency: 'BRL', unit: 'R$/saca 60kg', priceType: 'indicador', date: '2026-09-21' },
      { source: 'Notícias Agrícolas', productLabel: 'Café Arábica', price: 1200.00, currency: 'BRL', unit: 'R$/saca 60kg', priceType: 'indicador', date: '2026-09-21' },
    ]);
    expect(r.hasDivergence).toBe(true);
    expect(r.maisAlta?.source).toBe('Cepea/Esalq');
    expect(r.maisBaixa?.source).toBe('Notícias Agrícolas');
  });
});
