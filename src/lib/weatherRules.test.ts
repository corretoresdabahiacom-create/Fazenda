/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { montarSnapshot, fetchWeatherSnapshot, formatarMedida } from './weatherRules';

const diario = (d: Record<string, (number | null)[]>) => ({ daily: d });

describe('montarSnapshot', () => {
  it('dado ausente fica null e não gera alerta (antes virava 0 °C = falsa geada)', () => {
    const s = montarSnapshot(diario({ precipitation_sum: [null], temperature_2m_min: [null], temperature_2m_max: [null] }));
    expect(s.tempMinToday).toBeNull();
    expect(s.precipitationToday).toBeNull();
    expect(s.windSpeedMaxToday).toBeNull();
    expect(s.alerts).toEqual([]);
  });

  it('usa a rajada real no texto e o vento máximo no limite', () => {
    const s = montarSnapshot(diario({ wind_speed_10m_max: [30], wind_gusts_10m_max: [52] }));
    const vento = s.alerts.find(a => a.type === 'vento_aplicacao_aerea')!;
    expect(vento.message).toContain('Vento máximo de 30 km/h');
    expect(vento.message).toContain('rajadas de até 52 km/h');
    expect(vento.message).toContain('limite configurado no app');
  });

  it('sem rajada na resposta, não fala em rajada', () => {
    const s = montarSnapshot(diario({ wind_speed_10m_max: [30] }));
    expect(s.alerts[0].message).not.toMatch(/rajada/i);
  });

  it('rajada alta com vento máximo abaixo do limite não alerta', () => {
    const s = montarSnapshot(diario({ wind_speed_10m_max: [20], wind_gusts_10m_max: [45] }));
    expect(s.alerts).toEqual([]);
  });

  it('geada, calor e chuva acima dos limites', () => {
    const s = montarSnapshot(diario({ precipitation_sum: [20], temperature_2m_max: [36], temperature_2m_min: [2.5] }));
    expect(s.alerts.map(a => a.type).sort()).toEqual(['chuva_pulverizacao', 'estresse_termico', 'risco_geada']);
    expect(s.alerts.find(a => a.type === 'risco_geada')!.message).toContain('2,5°C');
  });

  it('nunca afirma fonte oficial nem "limites seguros"', () => {
    const s = montarSnapshot(diario({ precipitation_sum: [20], wind_speed_10m_max: [40], temperature_2m_max: [40], temperature_2m_min: [0] }));
    for (const a of s.alerts) expect(a.message).not.toMatch(/seguro|embrapa|andef/i);
    expect(s.fonte).toBe('Open-Meteo');
  });
});

describe('formatarMedida', () => {
  it('sem dado', () => {
    expect(formatarMedida(null, ' mm')).toBe('sem dado');
    expect(formatarMedida(12.5, ' mm', 1)).toBe('12,5 mm');
  });
});

describe('fetchWeatherSnapshot', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('pede a rajada máxima diária ao Open-Meteo', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(diario({ precipitation_sum: [1] })), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await fetchWeatherSnapshot(-20.5, -48.5);
    const url = String((fetchMock.mock.calls[0] as unknown[])[0]);
    expect(url).toContain('api.open-meteo.com');
    expect(url).toContain('wind_gusts_10m_max');
    expect(url).toContain('wind_speed_10m_max');
  });
});
