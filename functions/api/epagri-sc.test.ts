/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// O endpoint devolvia HTTP 404 em produção. Conferido em 22/09/2026: a
// página oficial do Cepa continua publicando o mesmo arquivo
// (Historico_precos_diario.xlsx, "atualizados diariamente a partir das
// 14:00") e a URL responde com o binário — o defeito era do leitor, que
// exigia cabeçalho na primeira linha e coluna chamada exatamente
// "Data". Planilha de órgão público quase sempre tem linhas de título
// antes do cabeçalho.

import { describe, it, expect } from 'vitest';
import { acharLinhaDeCabecalho, lerAbaComo, maisRecente, dataDaPlanilha } from './_epagriPlanilha';
import { lerXlsx, MAX_ARQUIVO, MAX_DESCOMPACTADO, LIMITE_MEMORIA_ISOLATE } from './_xlsxLite';

describe('Epagri/Cepa: cabeçalho não está necessariamente na primeira linha', () => {
  const comTitulo = [
    ['Epagri/Cepa — Centro de Socioeconomia e Planejamento Agrícola'],
    ['Preços diários recebidos pelos produtores — Santa Catarina'],
    [''],
    ['Data', 'Produto', 'Praça', 'Preço'],
    ['18/09/2026', 'Boi gordo', 'Lages', '340,00'],
    ['18/09/2026', 'Vaca gorda', 'Lages', '310,00'],
  ];

  it('acha a linha de cabeçalho depois das linhas de título', () => {
    expect(acharLinhaDeCabecalho(comTitulo)).toBe(3);
  });

  it('lê as linhas de preço a partir dali', () => {
    const rows = lerAbaComo(comTitulo, 3, [], 'diario');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ data: '18/09/2026', produto: 'Boi gordo', praca: 'Lages', preco: 340 });
  });

  it('aceita variações de nome da coluna de data', () => {
    const variacao = [
      ['Data de coleta', 'Produto', 'Valor'],
      ['18/09/2026', 'Boi gordo', '340,00'],
    ];
    expect(acharLinhaDeCabecalho(variacao)).toBe(0);
    expect(lerAbaComo(variacao, 0, [], 'x')[0].preco).toBe(340);
  });

  it('preço com separador de milhar não vira número errado', () => {
    const milhar = [
      ['Data', 'Produto', 'Preço'],
      ['18/09/2026', 'Bezerro', '3.650,00'],
    ];
    expect(lerAbaComo(milhar, 0, [], 'x')[0].preco).toBe(3650);
  });

  it('formato largo (uma coluna por produto) usa a última linha com valor', () => {
    const largo = [
      ['Data', 'Boi gordo', 'Vaca gorda'],
      ['17/09/2026', '338,00', '308,00'],
      ['18/09/2026', '340,00', '310,00'],
      ['19/09/2026', '', ''],
    ];
    const rows = lerAbaComo(largo, 0, [], 'x');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({ data: '18/09/2026', produto: 'Boi gordo', preco: 340 });
  });

  it('planilha sem nada reconhecível não inventa linha', () => {
    const lixo = [['Relatório'], ['gerado automaticamente']];
    expect(acharLinhaDeCabecalho(lixo)).toBe(-1);
  });
});

// Achados da revisão independente — cada um vira teste, porque o
// primeiro deles foi um erro INTRODUZIDO pela própria correção.
describe('Formato que o leitor de planilha realmente entrega', () => {
  it('ERRO INTRODUZIDO E CORRIGIDO: número com ponto decimal não pode virar 100x', () => {
    // _xlsxLite devolve célula numérica como "347.13" (ponto decimal).
    const comPontoDecimal = [
      ['Data', 'Produto', 'Preço'],
      ['2026-09-18', 'Boi gordo', '347.13'],
    ];
    expect(lerAbaComo(comPontoDecimal, 0, [], 'x')[0].preco).toBe(347.13);
  });

  it('e o formato brasileiro com milhar continua correto', () => {
    const br = [['Data', 'Produto', 'Preço'], ['18/09/2026', 'Bezerro', '3.650,00']];
    expect(lerAbaComo(br, 0, [], 'x')[0].preco).toBe(3650);
  });

  it('cabeçalho do formato largo (sem coluna "produto") é reconhecido', () => {
    const largo = [['Data', 'Boi gordo', 'Vaca gorda'], ['2026-09-18', '340.00', '310.00']];
    expect(acharLinhaDeCabecalho(largo)).toBe(0);
    expect(lerAbaComo(largo, 0, [], 'x')).toHaveLength(2);
  });

  it('histórico em ordem decrescente não entrega o preço mais velho como atual', () => {
    const decrescente = [
      ['Data', 'Boi gordo'],
      ['18/09/2026', '340,00'],
      ['17/09/2026', '338,00'],
      ['16/09/2026', '336,00'],
    ];
    const rows = lerAbaComo(decrescente, 0, [], 'x');
    expect(rows[0]).toEqual({ data: '18/09/2026', produto: 'Boi gordo', preco: 340 });
  });

  it('número de série do Excel vira data legível em vez de ir cru pra tela', () => {
    const serial = [['Data', 'Produto', 'Preço'], ['46283', 'Boi gordo', '340.00']];
    expect(lerAbaComo(serial, 0, [], 'x')[0].data).toBe('2026-09-18');
  });
});

// Achado da produção em 22/09/2026: /api/epagri-sc devolvia HTTP 503
// "error code: 1102" — a Cloudflare matando o Worker por estourar
// recurso, não uma resposta nossa. As guardas de tamanho do leitor de
// planilha estavam ACIMA do teto da plataforma, então nunca disparavam:
// o processo morria antes, com um erro opaco que o /api/sources não
// conseguia sequer reportar.
describe('Limites de tamanho cabem dentro do Worker', () => {
  it('as guardas ficam abaixo dos 128 MB de memória de um isolate', () => {
    // Guarda que só dispararia depois que o processo já morreu nao e
    // guarda. Este teste trava a relacao entre os dois numeros.
    expect(MAX_DESCOMPACTADO).toBeLessThan(LIMITE_MEMORIA_ISOLATE);
    expect(MAX_ARQUIVO).toBeLessThan(MAX_DESCOMPACTADO);
  });

  it('planilha maior que o limite e recusada com o tamanho real na mensagem', () => {
    const grande = new Uint8Array(MAX_ARQUIVO + 1);
    expect(() => lerXlsx(grande)).toThrow(/grande demais.*MB.*limite/i);
  });
});

describe('maisRecente: preço de hoje, não o primeiro do arquivo', () => {
  const linha = (data: string, preco: number) => ({ data, produto: 'Boi gordo', preco });

  it('escolhe pela DATA, não pela ordem das linhas', () => {
    // A planilha cobre 2020 em diante e não há garantia de ordem
    // crescente. Pegar "a última linha" entregaria um preço de anos
    // atrás como se fosse o de hoje.
    const fora_de_ordem = [linha('2026-09-22', 340), linha('2020-03-10', 180), linha('2026-09-19', 335)];
    expect(maisRecente(fora_de_ordem)?.data).toBe('2026-09-22');
  });

  it('entende a data em formato brasileiro', () => {
    expect(maisRecente([linha('19/09/2026', 335), linha('22/09/2026', 340)])?.preco).toBe(340);
  });

  it('lista vazia devolve null em vez de inventar linha', () => {
    expect(maisRecente([])).toBeNull();
  });
});

describe('Layout real da planilha da Epagri (22/09/2026)', () => {
  const cab = ['Ano / Mês / Dia', 'Mês Preço', 'dia', 'Produto', 'nom_praca', 'Val. Minimo', 'Val. Mais Comum', 'Val. Maximo'];
  it('usa "Ano / Mês / Dia" como data e "Val. Mais Comum" como preço', () => {
    const linhas = [
      ['Preços diários', '', '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      cab,
      ['46287', 'set/26', '22', 'Boi gordo', 'Chapecó', '320.00', '330.50', '340.00'],
      ['2026-09-21', 'set/26', '21', 'Vaca gorda', 'Lages', '290', '300', '310'],
    ];
    const i = acharLinhaDeCabecalho(linhas);
    expect(i).toBe(2);
    const rows = lerAbaComo(linhas, i, [], 'x');
    expect(rows).toEqual([
      { data: '2026-09-22', produto: 'Boi gordo', praca: 'Chapecó', preco: 330.5 },
      { data: '2026-09-21', produto: 'Vaca gorda', praca: 'Lages', preco: 300 },
    ]);
  });
  it('linha sem data legível não vira preço', () => {
    const rows = lerAbaComo([cab, ['', 'set/26', '22', 'Boi gordo', 'X', '1', '330', '2']], 0, [], 'x');
    expect(rows).toHaveLength(0);
  });
  it('aceita "2026 / 9 / 22"', () => {
    expect(dataDaPlanilha('2026 / 9 / 22')).toBe('2026-09-22');
  });
});
