import { describe, it, expect } from 'vitest';
import { lerCsvEstacaoInmet, chuvaDiariaDoAno, offsetDaUf } from './inmetHistorico';

const CABECALHO = [
  'REGIAO:;NE', 'UF:;BA', 'ESTACAO:;SALVADOR', 'CODIGO (WMO):;A401',
  'LATITUDE:;-13,01666666', 'LONGITUDE:;-38,5', 'ALTITUDE:;51,41', 'DATA DE FUNDACAO:;13/05/00',
];

// Gera as 24 leituras horárias (UTC) que formam o dia LOCAL `dia` em UTC-3:
// de dia 04:00 UTC até dia+1 03:00 UTC.
function diaLocalCompleto(dia: string, mmPorHora: (h: number) => string, formato: 'novo' | 'antigo' = 'novo'): string[] {
  const linhas: string[] = [];
  const base = Date.parse(`${dia}T04:00:00Z`);
  for (let h = 0; h < 24; h++) {
    const t = new Date(base + h * 3600000).toISOString();
    const d = t.slice(0, 10), hh = t.slice(11, 13);
    linhas.push(formato === 'novo'
      ? `${d.replace(/-/g, '/')};${hh}00 UTC;${mmPorHora(h)};1000`
      : `${d};${hh}:00;${mmPorHora(h)};1000`);
  }
  return linhas;
}

describe('lerCsvEstacaoInmet + chuvaDiariaDoAno', () => {
  it('lê o formato atual e soma no dia local', () => {
    const csv = [...CABECALHO, 'Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);PRESSAO',
      ...diaLocalCompleto('2026-03-10', h => (h === 0 ? '1,2' : h === 23 ? ',8' : '0'))].join('\r\n');
    const lido = lerCsvEstacaoInmet(csv)!;
    expect(lido.estacao).toEqual({ codigo: 'A401', nome: 'SALVADOR', uf: 'BA', lat: -13.01666666, lon: -38.5 });
    const chuva = chuvaDiariaDoAno(lido.leituras, 2026, offsetDaUf('BA'));
    expect(chuva).toHaveLength(365);
    expect(chuva[68]).toBe(2); // 10/03 = dia 69 do ano; 1,2 + 0,8
    expect(chuva[67]).toBeNull(); // 09/03 sem leituras
  });

  it('lê o formato antigo (DATA (YYYY-MM-DD);HORA (UTC))', () => {
    const csv = [...CABECALHO, 'DATA (YYYY-MM-DD);HORA (UTC);PRECIPITAÇÃO TOTAL, HORÁRIO (mm);PRESSAO',
      ...diaLocalCompleto('2018-01-02', () => '0,5', 'antigo')].join('\n');
    const lido = lerCsvEstacaoInmet(csv)!;
    expect(chuvaDiariaDoAno(lido.leituras, 2018, offsetDaUf('BA'))[1]).toBe(12);
  });

  it('dia com leitura faltando ou -9999 fica null (não vira dia seco)', () => {
    const linhas = diaLocalCompleto('2026-03-10', () => '1');
    linhas[5] = linhas[5].replace(';1;', ';-9999;');
    const csv = [...CABECALHO, 'Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);PRESSAO', ...linhas].join('\n');
    const lido = lerCsvEstacaoInmet(csv)!;
    expect(chuvaDiariaDoAno(lido.leituras, 2026, offsetDaUf('BA'))[68]).toBeNull();
  });

  it('usa o fuso da UF: em MT o dia local vai de 04:00 a 04:00 UTC', () => {
    expect(offsetDaUf('MT')).toBe(-4 * 3600);
    const cab = CABECALHO.map(l => l.replace('UF:;BA', 'UF:;MT'));
    const linhas: string[] = [];
    const base = Date.parse('2026-03-10T05:00:00Z');
    for (let h = 0; h < 24; h++) {
      const t = new Date(base + h * 3600000).toISOString();
      linhas.push(`${t.slice(0, 10).replace(/-/g, '/')};${t.slice(11, 13)}00 UTC;1;1000`);
    }
    const lido = lerCsvEstacaoInmet([...cab, 'Data;Hora UTC;PRECIPITAÇÃO TOTAL, HORÁRIO (mm);X', ...linhas].join('\n'))!;
    const chuva = chuvaDiariaDoAno(lido.leituras, 2026, offsetDaUf(lido.estacao.uf));
    expect(chuva[68]).toBe(24);
    expect(chuva[67]).toBeNull();
  });

  it('recusa arquivo sem cabeçalho de estação', () => {
    expect(lerCsvEstacaoInmet('Data;Hora UTC;PRECIPITAÇÃO\n2026/01/01;0000 UTC;0')).toBeNull();
    expect(lerCsvEstacaoInmet('qualquer coisa')).toBeNull();
  });
});
