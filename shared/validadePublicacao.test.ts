import { describe, it, expect } from 'vitest';
import {
  fimDaPublicacao, estaPublicado, textoFimPublicacao, diaEmBrasilia, inicioDoDiaEmBrasilia,
  fimPublicacaoFonte, fimPublicacaoManual, proximoVencimento,
  ultimoDiaUtilDoPrazo, noUltimoDiaUtil, ehDiaUtil, pascoa,
} from './validadePublicacao';

// Brasília = UTC-3 (sem horário de verão desde 2019).
const brt = (s: string) => Date.parse(s + '-03:00');

describe('Prazo de publicação: 7 dias de calendário, até 23:59:59 de Brasília', () => {
  it('exemplo do dono: segunda 08:00 → some domingo 23:59:59', () => {
    // 28/09/2026 é segunda-feira.
    const fim = fimDaPublicacao(new Date(brt('2026-09-28T08:00:00')).toISOString())!;
    expect(fim).toBe(brt('2026-10-05T00:00:00'));
    expect(estaPublicado(fim, brt('2026-10-04T23:59:59'))).toBe(true);
    expect(estaPublicado(fim, brt('2026-10-05T00:00:00'))).toBe(false);
    expect(textoFimPublicacao(fim)).toBe('domingo, 04/10 às 23:59');
  });

  it('publicado sábado → some na sexta seguinte às 23:59:59', () => {
    const fim = fimDaPublicacao(new Date(brt('2026-10-03T17:00:00')).toISOString())!;
    expect(textoFimPublicacao(fim)).toBe('sexta-feira, 09/10 às 23:59');
  });

  it('usa o dia de Brasília, não o de UTC (22:30 de domingo em Brasília já é segunda em UTC)', () => {
    const iso = new Date(brt('2026-09-27T22:30:00')).toISOString(); // 2026-09-28T01:30Z
    expect(diaEmBrasilia(Date.parse(iso))).toBe('2026-09-27');
    expect(fimDaPublicacao(iso)).toBe(brt('2026-10-04T00:00:00'));
  });

  it('meia-noite de Brasília', () => {
    expect(inicioDoDiaEmBrasilia('2026-10-05')).toBe(Date.parse('2026-10-05T03:00:00Z'));
  });

  it('sem data válida o preço não aparece', () => {
    expect(fimDaPublicacao(null)).toBeNull();
    expect(fimDaPublicacao('ontem')).toBeNull();
    expect(estaPublicado(null, Date.now())).toBe(false);
  });

  it('data da cotação anterior ao lançamento encurta o prazo; futura é ignorada', () => {
    const lancadoHoje = new Date(brt('2026-09-28T08:00:00')).toISOString();
    expect(fimDaPublicacao(lancadoHoje, '2026-09-24')).toBe(brt('2026-10-01T00:00:00'));
    expect(fimDaPublicacao(lancadoHoje, '2026-10-10')).toBe(brt('2026-10-05T00:00:00'));
    expect(fimDaPublicacao(lancadoHoje, '24/09/2026')).toBe(brt('2026-10-05T00:00:00'));
  });

  it('fonte: publicadoEm manda; cotação antiga sem o campo usa atualizadoEm', () => {
    const pub = new Date(brt('2026-09-28T08:00:00')).toISOString();
    const depois = new Date(brt('2026-10-02T10:00:00')).toISOString(); // exclusão/restauração
    expect(fimPublicacaoFonte({ publicadoEm: pub, atualizadoEm: depois })).toBe(brt('2026-10-05T00:00:00'));
    expect(fimPublicacaoFonte({ atualizadoEm: pub })).toBe(brt('2026-10-05T00:00:00'));
  });

  it('manual: sem publicadoEm usa atualizadoEm e respeita a data da cotação', () => {
    const at = new Date(brt('2026-09-28T08:00:00')).toISOString();
    expect(fimPublicacaoManual({ atualizadoEm: at, dataCotacao: '2026-09-28' })).toBe(brt('2026-10-05T00:00:00'));
    expect(fimPublicacaoManual({ dataCotacao: '2026-09-28' })).toBe(brt('2026-10-05T00:00:00'));
    expect(fimPublicacaoManual({})).toBeNull();
  });

  it('próximo vencimento ignora os já vencidos e os sem data', () => {
    expect(proximoVencimento([null, 10, 50, 30], 20)).toBe(30);
    expect(proximoVencimento([null, 10], 20)).toBeNull();
  });
});

describe('Último dia útil do prazo', () => {
  const fimDe = (s: string) => fimDaPublicacao(new Date(brt(s)).toISOString());
  it('publicado segunda → último dia útil é a sexta', () => {
    expect(ultimoDiaUtilDoPrazo(fimDe('2026-09-28T08:00:00'))).toBe('2026-10-02');
  });
  it('publicado sábado → prazo até sexta, que é o último dia útil', () => {
    expect(ultimoDiaUtilDoPrazo(fimDe('2026-10-03T17:00:00'))).toBe('2026-10-09');
  });
  it('pula feriado nacional: prazo até 15/11/2026 (domingo) → sexta 13/11', () => {
    expect(ultimoDiaUtilDoPrazo(fimDe('2026-11-09T09:00:00'))).toBe('2026-11-13');
  });
  it('pula feriado em dia de semana: 20/11/2026 é sexta → quinta 19/11', () => {
    expect(ultimoDiaUtilDoPrazo(fimDe('2026-11-16T09:00:00'))).toBe('2026-11-19');
  });
  it('Sexta-feira Santa de 2027 (26/03) não é dia útil', () => {
    expect(pascoa(2027)).toBe('2027-03-28');
    expect(ehDiaUtil('2027-03-26')).toBe(false);
    expect(ehDiaUtil('2027-03-25')).toBe(true);
  });
  it('noUltimoDiaUtil começa à 00:00 de Brasília do dia e termina quando sai do ar', () => {
    const fim = fimDe('2026-09-28T08:00:00');
    expect(noUltimoDiaUtil(fim, brt('2026-10-01T23:59:59'))).toBe(false);
    expect(noUltimoDiaUtil(fim, brt('2026-10-02T00:00:00'))).toBe(true);
    expect(noUltimoDiaUtil(fim, brt('2026-10-04T23:00:00'))).toBe(true);
    expect(noUltimoDiaUtil(fim, brt('2026-10-05T00:00:00'))).toBe(false);
  });
});
