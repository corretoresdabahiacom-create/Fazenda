/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

// Motor de regras Clima -> Operações. Busca a previsão real (Open-Meteo,
// gratuito, mesma fonte usada pelo ClimaAgora) para a localização da
// propriedade ativa, e avalia condições que devem influenciar decisões
// operacionais — sem bloquear nada (o usuário sempre pode prosseguir),
// só avisando com destaque.

export type WeatherAlertType =
  | 'chuva_pulverizacao'
  | 'vento_aplicacao_aerea'
  | 'estresse_termico'
  | 'risco_geada';

export interface WeatherAlertItem {
  type: WeatherAlertType;
  severity: 'aviso' | 'urgente';
  title: string;
  message: string;
}

/** Nome da fonte da previsão, para mostrar na tela. */
export const FONTE_CLIMA = 'Open-Meteo';

// null = a fonte não mandou o dado. Antes virava 0 (`?? 0`): mínima
// ausente parecia 0 °C (falso risco de geada) e chuva/vento ausentes
// pareciam "sem chuva, sem vento" (alerta que faltava).
export interface WeatherSnapshot {
  fetchedAt: string;
  fonte: string;
  precipitationToday: number | null; // mm previstos para hoje
  windSpeedMaxToday: number | null; // km/h — vento máximo do dia (não é rajada)
  windGustMaxToday: number | null; // km/h — rajada máxima do dia
  tempMaxToday: number | null; // °C
  tempMinToday: number | null; // °C
  alerts: WeatherAlertItem[];
}

// Limites configurados no próprio app (não vêm de norma nem de órgão
// oficial): chuva > 15mm, vento máximo > 25km/h, máxima > 35°C e mínima
// < 3°C geram aviso.
export const RAIN_THRESHOLD_MM = 15;
export const WIND_THRESHOLD_KMH = 25;
export const HEAT_STRESS_THRESHOLD_C = 35;
export const FROST_RISK_THRESHOLD_C = 3;

function numeroOuNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** "12,5 mm" / "sem dado" — número em pt-BR, nunca inventa valor. */
export function formatarMedida(v: number | null | undefined, unidade: string, casas = 0): string {
  if (v == null || !Number.isFinite(v)) return 'sem dado';
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}${unidade}`;
}

/** Monta o resumo e os alertas a partir da resposta do Open-Meteo. */
export function montarSnapshot(data: any, agora: Date = new Date()): WeatherSnapshot {
  const daily = data?.daily || {};
  const precipitationToday = numeroOuNull(daily.precipitation_sum?.[0]);
  const windSpeedMaxToday = numeroOuNull((daily.wind_speed_10m_max ?? daily.windspeed_10m_max)?.[0]);
  const windGustMaxToday = numeroOuNull(daily.wind_gusts_10m_max?.[0]);
  const tempMaxToday = numeroOuNull(daily.temperature_2m_max?.[0]);
  const tempMinToday = numeroOuNull(daily.temperature_2m_min?.[0]);

  const alerts: WeatherAlertItem[] = [];

  if (precipitationToday != null && precipitationToday > RAIN_THRESHOLD_MM) {
    alerts.push({
      type: 'chuva_pulverizacao',
      severity: 'aviso',
      title: 'Chuva forte prevista para hoje',
      message: `${formatarMedida(precipitationToday, ' mm')} de chuva previstos (limite configurado no app: ${RAIN_THRESHOLD_MM} mm) — considere suspender a pulverização hoje.`,
    });
  }

  if (windSpeedMaxToday != null && windSpeedMaxToday > WIND_THRESHOLD_KMH) {
    // O limite vale para o vento máximo; a rajada só aparece se a fonte mandou.
    const rajada = windGustMaxToday != null ? `, rajadas de até ${formatarMedida(windGustMaxToday, ' km/h')}` : '';
    alerts.push({
      type: 'vento_aplicacao_aerea',
      severity: 'aviso',
      title: 'Vento forte previsto para hoje',
      message: `Vento máximo de ${formatarMedida(windSpeedMaxToday, ' km/h')}${rajada} (limite configurado no app: ${WIND_THRESHOLD_KMH} km/h) — evite aplicação aérea ou pulverização hoje.`,
    });
  }

  if (tempMaxToday != null && tempMaxToday > HEAT_STRESS_THRESHOLD_C) {
    alerts.push({
      type: 'estresse_termico',
      severity: 'aviso',
      title: 'Risco de estresse térmico animal',
      message: `Máxima prevista de ${formatarMedida(tempMaxToday, '°C')} (limite configurado no app: ${HEAT_STRESS_THRESHOLD_C}°C) — garanta sombra e água para o rebanho hoje.`,
    });
  }

  if (tempMinToday != null && tempMinToday < FROST_RISK_THRESHOLD_C) {
    alerts.push({
      type: 'risco_geada',
      severity: 'urgente',
      title: 'Risco de geada',
      message: `Mínima prevista de ${formatarMedida(tempMinToday, '°C', 1)} (limite configurado no app: ${FROST_RISK_THRESHOLD_C}°C) — risco de geada esta noite/madrugada.`,
    });
  }

  return {
    fetchedAt: agora.toISOString(),
    fonte: FONTE_CLIMA,
    precipitationToday,
    windSpeedMaxToday,
    windGustMaxToday,
    tempMaxToday,
    tempMinToday,
    alerts,
  };
}

export async function fetchWeatherSnapshot(lat: number, lng: number): Promise<WeatherSnapshot> {
  // wind_gusts_10m_max = rajada real (antes o texto dizia "rajadas" usando o vento máximo).
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}` +
    `&daily=precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max,temperature_2m_max,temperature_2m_min` +
    `&wind_speed_unit=kmh&timezone=auto&forecast_days=1`;

  const res = await fetch(url);
  if (!res.ok) throw new Error('Não foi possível buscar a previsão do tempo agora.');
  const data = await res.json();
  return montarSnapshot(data);
}
