/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { CloudRain, Wind, Thermometer, Snowflake } from 'lucide-react';
import { Property } from '../types';
import {
  fetchWeatherSnapshot, WeatherSnapshot, WeatherAlertItem, formatarMedida,
  RAIN_THRESHOLD_MM, WIND_THRESHOLD_KMH,
} from '../lib/weatherRules';
import { useFirebase } from '../contexts/FirebaseContext';

const iconByType: Record<WeatherAlertItem['type'], typeof CloudRain> = {
  chuva_pulverizacao: CloudRain,
  vento_aplicacao_aerea: Wind,
  estresse_termico: Thermometer,
  risco_geada: Snowflake,
};

// Painel independente e aditivo: busca a previsão real (Open-Meteo,
// gratuito) para a propriedade ativa e mostra os alertas operacionais.
// Não bloqueia nada — é só um aviso visível no Dashboard.
export default function ClimaAlertsPanel({ activeProperty }: { activeProperty: Property | null }) {
  const { settings } = useFirebase();
  const [snapshot, setSnapshot] = useState<WeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sem localização na propriedade, usa a que o "Detectar localização" do
  // Painel grava nas configurações (settings.location / settings.city).
  const localProp = activeProperty?.location;
  const localCfg = settings?.location;
  const local = localProp ?? localCfg ?? null;
  const origemLocal = localProp
    ? `propriedade ${activeProperty?.name ?? ''}`.trim()
    : localCfg ? `${settings?.city || 'localização detectada'} (detectada no Painel)` : null;

  useEffect(() => {
    if (!local) {
      setSnapshot(null);
      return;
    }
    setLoading(true);
    setError(null);
    fetchWeatherSnapshot(local.lat, local.lng)
      .then(setSnapshot)
      .catch(() => setError('Não foi possível buscar o clima agora.'))
      .finally(() => setLoading(false));
  }, [local?.lat, local?.lng]);

  if (!local) {
    return (
      <div className="mt-6 bg-theme-card rounded-2xl border border-dashed border-theme p-4">
        <p className="text-sm font-bold text-theme-secondary flex items-center gap-1.5">
          <CloudRain size={16} /> Alertas Climáticos
        </p>
        <p className="text-xs text-theme-secondary mt-1">
          Cadastre a localização da propriedade (em Propriedades → Editar: GPS ou latitude/longitude) ou use
          "Detectar localização" no Painel para ativar os alertas de clima que influenciam pulverização,
          aplicação aérea e bem-estar animal.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mt-6 bg-theme-card rounded-2xl border border-theme p-4">
        <p className="text-sm text-theme-secondary">Buscando previsão do tempo...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-6 bg-theme-card rounded-2xl border border-theme p-4">
        <p className="text-sm text-theme-secondary">{error}</p>
      </div>
    );
  }

  if (!snapshot) return null;

  const semDado = [
    snapshot.precipitationToday == null && 'chuva',
    snapshot.windSpeedMaxToday == null && 'vento',
    (snapshot.tempMinToday == null || snapshot.tempMaxToday == null) && 'temperatura',
  ].filter(Boolean) as string[];

  return (
    <div className="mt-6">
      <h2 className="text-sm font-bold text-theme-secondary uppercase tracking-wide mb-3 flex items-center gap-1.5">
        <CloudRain size={16} /> Alertas Climáticos — hoje
      </h2>
      {snapshot.alerts.length === 0 ? (
        <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded-xl p-3">
          <p className="text-xs text-green-700 dark:text-green-300 font-semibold">
            {semDado.length === 0 ? 'Nenhum limite configurado no app foi ultrapassado hoje' : 'Nenhum alerta com os dados recebidos'}:
            {' '}{formatarMedida(snapshot.tempMinToday, '°')}–{formatarMedida(snapshot.tempMaxToday, '°C')},
            {' '}{formatarMedida(snapshot.precipitationToday, ' mm')} de chuva, vento máximo {formatarMedida(snapshot.windSpeedMaxToday, ' km/h')}
            {snapshot.windGustMaxToday != null && <> (rajadas até {formatarMedida(snapshot.windGustMaxToday, ' km/h')})</>}.
          </p>
          {semDado.length > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1">
              Sem dado de {semDado.join(', ')} na previsão de hoje — não dá para dizer se há restrição.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {snapshot.alerts.map((a) => {
            const Icon = iconByType[a.type];
            const isUrgent = a.severity === 'urgente';
            return (
              <div
                key={a.type}
                className={`rounded-xl p-3 border flex items-start gap-2 ${
                  isUrgent ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800' : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
                }`}
              >
                <Icon size={16} className={isUrgent ? 'text-red-600 shrink-0 mt-0.5' : 'text-amber-600 shrink-0 mt-0.5'} />
                <div>
                  <p className={`text-xs font-bold ${isUrgent ? 'text-red-700 dark:text-red-300' : 'text-amber-700 dark:text-amber-300'}`}>{a.title}</p>
                  <p className={`text-xs ${isUrgent ? 'text-red-600 dark:text-red-300' : 'text-amber-600 dark:text-amber-300'}`}>{a.message}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[10px] text-theme-secondary mt-2">
        Fonte: {snapshot.fonte} (previsão para hoje){origemLocal ? ` · Local: ${origemLocal}` : ''} · Limites configurados no app: chuva {RAIN_THRESHOLD_MM} mm, vento {WIND_THRESHOLD_KMH} km/h.
      </p>
    </div>
  );
}
