import { describe, it, expect } from 'vitest';
import {
  filtrarCotacoesFonte, mediasSeparadas, serieHistorico, lerPreco, FILTROS_VAZIOS, textoVista, textoPrazo,
  unidadePadrao, problemaSenha, empresaVerificada, jsonCurto, mediasParaPublico, valorCampoTexto, rotuloCampo, regiaoDeEstado,
} from './cotacoesFonteFiltros';
import type { CotacaoFonte, EmpresaFontePublica, VersaoCotacao } from '../../shared/fontesCotacao';

const AGORA = new Date('2026-09-24T12:00:00Z');

function cot(p: Partial<CotacaoFonte>): CotacaoFonte {
  return {
    id: 'c', empresaId: 'e1', empresaNome: 'Frig A', produtoId: 'boi', produtoNome: 'Boi Gordo', unidade: 'R$/@',
    localizacaoId: 'l1', estado: 'BA', praca: 'Feira de Santana', precoVista: null, precoPrazo: null, prazoDias: null,
    fobCif: 'FOB', inspecao: 'SIF', versao: 1, criadoPorUid: 'u', criadoEm: '2026-09-23T10:00:00Z',
    atualizadoPorUid: 'u', atualizadoEm: '2026-09-23T10:00:00Z', ...p,
  };
}

const publicas: Record<string, EmpresaFontePublica> = {
  e1: { id: 'e1', nomeFantasia: 'Frig A', tipo: 'FRIGORIFICO', estado: 'BA', cidade: 'X', verificada: true, status: 'VERIFIED' },
  e2: { id: 'e2', nomeFantasia: 'Coop B', tipo: 'COOPERATIVA', estado: 'BA', cidade: 'Y', verificada: false, status: 'PENDING' },
};

describe('mediasSeparadas — à vista e a prazo nunca se misturam', () => {
  it('calcula cada média só com o seu tipo de preço', () => {
    const lista = [
      cot({ precoVista: 300, precoPrazo: null }),
      cot({ precoVista: 320, precoPrazo: 400, prazoDias: 30 }),
      cot({ precoVista: null, precoPrazo: 420, prazoDias: 30 }),
    ];
    const m = mediasSeparadas(lista);
    expect(m.vista).toEqual({ media: 310, min: 300, max: 320, n: 2 });
    expect(m.prazo).toEqual({ media: 410, min: 400, max: 420, n: 2 });
    expect(m.prazosDias).toEqual([30]);
  });

  it('só à vista: média a prazo fica vazia (não usa o preço à vista)', () => {
    const m = mediasSeparadas([cot({ precoVista: 350 }), cot({ precoVista: 360 })]);
    expect(m.vista?.media).toBe(355);
    expect(m.prazo).toBeNull();
  });

  it('só a prazo: média à vista fica vazia (não usa o preço a prazo)', () => {
    const m = mediasSeparadas([cot({ precoPrazo: 370, prazoDias: 15 }), cot({ precoPrazo: 390, prazoDias: 45 })]);
    expect(m.vista).toBeNull();
    expect(m.prazo?.media).toBe(380);
    expect(m.prazosDias).toEqual([15, 45]);
  });

  it('lista vazia não inventa número', () => {
    expect(mediasSeparadas([])).toEqual({ vista: null, prazo: null, prazosDias: [], unidades: [] });
  });
});

describe('filtrarCotacoesFonte', () => {
  const lista = [
    cot({ id: 'a', precoVista: 300 }),
    cot({ id: 'b', precoPrazo: 310, prazoDias: 30, fobCif: 'CIF', inspecao: 'SIE', localizacaoId: 'l2' }),
    cot({ id: 'c', precoVista: 305, precoPrazo: 315, prazoDias: 60, empresaId: 'e2' }),
    cot({ id: 'd', precoVista: 290, excluidoEm: '2026-09-23T11:00:00Z' }),
    cot({ id: 'e', precoVista: 280, atualizadoEm: '2026-06-01T10:00:00Z', estado: 'GO', localizacaoId: 'l3' }),
  ];
  // A maioria dos casos abaixo testa outros filtros: mostra também a empresa não verificada (e2).
  const ids = (f: Partial<typeof FILTROS_VAZIOS>) => filtrarCotacoesFonte(lista, { ...FILTROS_VAZIOS, incluirNaoVerificadas: true, ...f }, publicas, AGORA).map(c => c.id);

  it('esconde excluídas', () => expect(ids({})).toEqual(['a', 'b', 'c', 'e']));
  it('condição', () => {
    expect(ids({ condicao: 'vista' })).toEqual(['a', 'c', 'e']);
    expect(ids({ condicao: 'prazo' })).toEqual(['b', 'c']);
    expect(ids({ condicao: 'ambos' })).toEqual(['c']);
  });
  it('prazo em dias e "outros"', () => {
    expect(ids({ prazo: '30' })).toEqual(['b']);
    expect(ids({ prazo: 'outros' })).toEqual(['c']);
  });
  it('FOB/CIF e inspeção', () => {
    expect(ids({ cif: true })).toEqual(['b']);
    expect(ids({ fob: true, cif: true })).toEqual(['a', 'b', 'c', 'e']);
    expect(ids({ inspecao: 'SIE' })).toEqual(['b']);
  });
  it('por padrão esconde empresas que não estão VERIFIED; o interruptor mostra', () => {
    expect(ids({ incluirNaoVerificadas: false })).toEqual(['a', 'b', 'e']);
    expect(ids({ incluirNaoVerificadas: true })).toEqual(['a', 'b', 'c', 'e']);
    const semProjecao = filtrarCotacoesFonte([cot({ id: 'z', empresaId: 'nova', precoVista: 1 })], FILTROS_VAZIOS, publicas, AGORA);
    expect(semProjecao).toEqual([]);
  });
  it('só verificadas usa a projeção pública', () => {
    expect(ids({ soVerificadas: true, incluirNaoVerificadas: true })).toEqual(['a', 'b', 'e']);
    expect(empresaVerificada('desconhecida', publicas)).toBe(false);
  });
  it('região (IBGE) pelo estado, com nome ou sigla; estado desconhecido não entra', () => {
    expect(ids({ regiao: 'Centro-Oeste' })).toEqual(['e']); // 'GO'
    expect(ids({ regiao: 'Nordeste' })).toEqual(['a', 'b', 'c']); // 'BA'
    expect(regiaoDeEstado('São Paulo')).toBe('Sudeste');
    expect(regiaoDeEstado('sao paulo')).toBe('Sudeste');
    expect(regiaoDeEstado('XX')).toBeNull();
  });
  it('estado e data', () => {
    expect(ids({ estado: 'GO' })).toEqual(['e']);
    expect(ids({ dias: 30 })).toEqual(['a', 'b', 'c']);
  });
  it('duplicadas da mesma empresa + produto + praça: só a mais recente conta (antes dos outros filtros)', () => {
    const dup = [
      cot({ id: 'velha', precoVista: 250, precoPrazo: 260, prazoDias: 30, atualizadoEm: '2026-09-20T10:00:00Z' }),
      cot({ id: 'nova', precoVista: 300, precoPrazo: null, atualizadoEm: '2026-09-23T10:00:00Z' }),
      cot({ id: 'outraEmpresa', empresaId: 'e2', precoVista: 310 }),
      cot({ id: 'excluidaMaisNova', precoVista: 999, atualizadoEm: '2026-09-24T10:00:00Z', excluidoEm: '2026-09-24T10:00:00Z' }),
    ];
    const f = { ...FILTROS_VAZIOS, incluirNaoVerificadas: true };
    expect(filtrarCotacoesFonte(dup, f, publicas, AGORA).map(c => c.id)).toEqual(['nova', 'outraEmpresa']);
    // Filtrar "a prazo" (a nova não tem) não traz a velha de volta.
    expect(filtrarCotacoesFonte(dup, { ...f, condicao: 'prazo', empresaId: 'e1' }, publicas, AGORA).map(c => c.id)).toEqual([]);
    const m = mediasParaPublico(filtrarCotacoesFonte(dup, f, publicas, AGORA), { produtoId: 'boi' });
    expect(m.disponivel && m.grupos[0].medias.vista).toMatchObject({ n: 2, media: 305 });
  });
});

describe('mediasParaPublico', () => {
  it('sem produto escolhido não calcula média', () => {
    const r = mediasParaPublico([cot({ precoVista: 300 })], { produtoId: '' });
    expect(r).toEqual({ disponivel: false, motivo: 'Escolha um produto para ver a média.' });
  });
  it('com produto: conta as praças e mantém à vista e a prazo separados', () => {
    const r = mediasParaPublico([
      cot({ precoVista: 300, localizacaoId: 'l1' }),
      cot({ precoPrazo: 330, prazoDias: 30, localizacaoId: 'l2' }),
      cot({ produtoId: 'vaca', precoVista: 999 }),
    ], { produtoId: 'boi' });
    if (!r.disponivel) throw new Error('esperava médias');
    expect(r.grupos).toHaveLength(1);
    expect(r.grupos[0].nPracas).toBe(2);
    expect(r.grupos[0].medias.vista?.media).toBe(300);
    expect(r.grupos[0].medias.prazo?.media).toBe(330);
  });
  it('unidades diferentes nunca entram na mesma média: um grupo por unidade', () => {
    const r = mediasParaPublico([
      cot({ precoVista: 300, unidade: 'R$/@', localizacaoId: 'l1' }),
      cot({ precoVista: 310, unidade: 'R$/@', localizacaoId: 'l2' }),
      cot({ precoVista: 20, unidade: 'R$/kg', localizacaoId: 'l3' }),
    ], { produtoId: 'boi' });
    if (!r.disponivel) throw new Error('esperava médias');
    expect(r.grupos.map(g => [g.unidade, g.medias.vista?.media])).toEqual([['R$/@', 305], ['R$/kg', 20]]);
  });
});

describe('serieHistorico', () => {
  it('ordena por versão, mantém as duas séries e ignora exclusão', () => {
    const base: Pick<VersaoCotacao, 'fobCif' | 'inspecao' | 'unidade' | 'alteracoes' | 'porUid' | 'empresaId'> = { fobCif: 'FOB', inspecao: 'SIF', unidade: 'R$/@', alteracoes: [], porUid: 'u', empresaId: 'e1' };
    const versoes: VersaoCotacao[] = [
      { ...base, versao: 2, precoVista: 310, precoPrazo: 320, prazoDias: 30, operacao: 'ALTERACAO', em: '2026-09-22T10:00:00Z' },
      { ...base, versao: 1, precoVista: 300, precoPrazo: null, prazoDias: null, operacao: 'CRIACAO', em: '2026-09-21T10:00:00Z' },
      { ...base, versao: 3, precoVista: 310, precoPrazo: 320, prazoDias: 30, operacao: 'EXCLUSAO', em: '2026-09-23T10:00:00Z' },
    ];
    const s = serieHistorico(versoes);
    expect(s.map(p => [p.versao, p.vista, p.prazo])).toEqual([[1, 300, null], [2, 310, 320]]);
  });
});

describe('formatação e entrada', () => {
  it('lerPreco aceita formato brasileiro', () => {
    expect(lerPreco('350')).toBe(350);
    expect(lerPreco('350,5')).toBe(350.5);
    expect(lerPreco('1.234,56')).toBe(1234.56);
    expect(lerPreco('R$ 1.000')).toBe(1000);
    expect(lerPreco('')).toBeNull();
    expect(lerPreco('abc')).toBeNaN();
    expect(lerPreco('350.50')).toBe(350.5);
    expect(lerPreco('1234,5')).toBe(1234.5);
    // Formato americano e 3 casas decimais: recusados, não reinterpretados.
    expect(lerPreco('1,350.50')).toBeNaN();
    expect(lerPreco('12,345')).toBeNaN();
    expect(lerPreco('12.3456')).toBeNaN();
    expect(lerPreco('1.23,45')).toBeNaN();
  });
  it('histórico: exclusão/restauração em texto, não true/false', () => {
    expect(rotuloCampo('excluido')).toBe('Situação');
    expect(valorCampoTexto('excluido', true)).toBe('Excluída');
    expect(valorCampoTexto('excluido', false)).toBe('Ativa');
  });
  it('textos do card', () => {
    expect(textoVista(cot({ precoVista: 350 }))).toBe(`À vista ${(350).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}/@`);
    expect(textoPrazo(cot({ precoPrazo: 360, prazoDias: 30 }))).toContain('/@ · 30 dias');
    expect(textoPrazo(cot({}))).toBeNull();
  });
  it('unidade padrão por categoria', () => {
    expect(unidadePadrao('Pecuária')).toBe('R$/@');
    expect(unidadePadrao('Grãos')).toBe('R$/sc 60kg');
  });
  it('senha do convite', () => {
    expect(problemaSenha('abc12', 'abc12')).toMatch(/8/);
    expect(problemaSenha('abcdefgh', 'abcdefgh')).toMatch(/letras e números/);
    expect(problemaSenha('abcd1234', 'abcd1235')).toMatch(/iguais/);
    expect(problemaSenha('abcd1234', 'abcd1234')).toBeNull();
  });
  it('jsonCurto corta textos longos', () => {
    expect(jsonCurto({ a: 1 })).toBe('{"a":1}');
    expect(jsonCurto('x'.repeat(300), 20).length).toBe(20);
  });
});
