import { DISTRICTS_DATA } from '../src/data/sriLankaData';
import {
  AlertSeverity,
  HazardObservationRecord,
  HazardType,
  RealtimeDistrictTelemetry,
  RealtimeTelemetryPayload,
} from '../src/types/disaster';

const CACHE_TTL_MS = 3 * 60 * 1000; // 3-minute cache to protect upstream rate limits
let cachedPayload: RealtimeTelemetryPayload | null = null;
let cachedAtMs = 0;
let inFlightFetch: Promise<RealtimeTelemetryPayload> | null = null;

interface OpenMeteoForecastItem {
  current?: {
    time?: string;
    temperature_2m?: number;
    relative_humidity_2m?: number;
    precipitation?: number;
    rain?: number;
    wind_speed_10m?: number;
    wind_gusts_10m?: number;
    weather_code?: number;
  };
  hourly?: {
    time?: string[];
    precipitation?: Array<number | null>;
    soil_moisture_0_to_7cm?: Array<number | null>;
  };
}

interface OpenMeteoFloodItem {
  daily?: {
    time?: string[];
    river_discharge?: Array<number | null>;
    river_discharge_mean?: Array<number | null>;
  };
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function computeSum24hRain(hourly?: OpenMeteoForecastItem['hourly']): number {
  const vals = hourly?.precipitation;
  if (!Array.isArray(vals) || vals.length === 0) return 0;
  // Take up to last 24 valid hourly slots up to current hour (or past 24 hours of window)
  const times = hourly?.time || [];
  const nowColomboIsoPrefix = new Date(Date.now() + 5.5 * 3600 * 1000)
    .toISOString()
    .slice(0, 13);
  let endIdx = vals.length - 1;
  if (times.length === vals.length) {
    const matchIdx = times.findIndex((t) => t >= nowColomboIsoPrefix);
    if (matchIdx >= 0) {
      endIdx = matchIdx;
    }
  }
  const startIdx = Math.max(0, endIdx - 23);
  let sum = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const v = vals[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      sum += v;
    }
  }
  return round1(sum);
}

function computeSoilSaturationPct(hourly?: OpenMeteoForecastItem['hourly'], fallbackPct = 50): number {
  const smArr = hourly?.soil_moisture_0_to_7cm;
  if (!Array.isArray(smArr) || smArr.length === 0) return fallbackPct;
  const times = hourly?.time || [];
  const nowColomboIsoPrefix = new Date(Date.now() + 5.5 * 3600 * 1000)
    .toISOString()
    .slice(0, 13);
  let idx = smArr.length - 1;
  if (times.length === smArr.length) {
    const matchIdx = times.findIndex((t) => t >= nowColomboIsoPrefix);
    if (matchIdx >= 0) idx = matchIdx;
  }
  for (let i = idx; i >= 0; i--) {
    const v = smArr[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      // Top-layer volumetric soil moisture in m3/m3 (0.05 dry .. 0.45 saturated)
      return Math.round(clamp((v / 0.45) * 100, 8, 100));
    }
  }
  return fallbackPct;
}

function computeLatestFloodMetrics(flood?: OpenMeteoFloodItem): {
  discharge: number | null;
  mean: number | null;
  ratio: number;
  stageLabel: string;
} {
  const daily = flood?.daily;
  if (!daily || !Array.isArray(daily.river_discharge) || daily.river_discharge.length === 0) {
    return { discharge: null, mean: null, ratio: 1, stageLabel: 'Live Basin Monitor' };
  }
  // Index 1 is today (with past_days=1), fallback to index 0
  const todayIdx = daily.river_discharge.length > 1 ? 1 : 0;
  const rawDis = daily.river_discharge[todayIdx] ?? daily.river_discharge[0];
  const rawMean = daily.river_discharge_mean?.[todayIdx] ?? daily.river_discharge_mean?.[0];
  if (typeof rawDis !== 'number' || !Number.isFinite(rawDis)) {
    return { discharge: null, mean: null, ratio: 1, stageLabel: 'Live Basin Monitor' };
  }
  const discharge = round1(rawDis);
  const mean = typeof rawMean === 'number' && Number.isFinite(rawMean) && rawMean > 0 ? round1(rawMean) : null;
  const ratio = mean ? discharge / mean : 1;

  let stageLabel = `Normal (${discharge} m³/s)`;
  if (ratio >= 2.2) {
    stageLabel = `Major Flood Flow (${discharge} m³/s)`;
  } else if (ratio >= 1.65) {
    stageLabel = `Minor Flood Flow (${discharge} m³/s)`;
  } else if (ratio >= 1.25) {
    stageLabel = `Alert Flow (${discharge} m³/s)`;
  } else if (ratio <= 0.45 && discharge < 25) {
    stageLabel = `Low Flow (${discharge} m³/s)`;
  }
  return { discharge, mean, ratio, stageLabel };
}

function deriveLiveAlertLevel(params: {
  rainfall24hMm: number;
  windGustKmh: number;
  soilSaturationPct: number;
  dischargeRatio: number;
  slopeSusceptibility: number;
}): AlertSeverity {
  const { rainfall24hMm, windGustKmh, soilSaturationPct, dischargeRatio, slopeSusceptibility } = params;
  if (
    rainfall24hMm >= 150 ||
    windGustKmh >= 85 ||
    dischargeRatio >= 2.3 ||
    (rainfall24hMm >= 100 && soilSaturationPct >= 82 && slopeSusceptibility >= 55)
  ) {
    return 'critical';
  }
  if (
    rainfall24hMm >= 100 ||
    windGustKmh >= 65 ||
    dischargeRatio >= 1.75 ||
    (rainfall24hMm >= 75 && soilSaturationPct >= 75 && slopeSusceptibility >= 50)
  ) {
    return 'warning';
  }
  if (rainfall24hMm >= 50 || windGustKmh >= 50 || dischargeRatio >= 1.35 || soilSaturationPct >= 82) {
    return 'watch';
  }
  if (rainfall24hMm >= 20 || windGustKmh >= 38 || soilSaturationPct >= 70) {
    return 'advisory';
  }
  return 'normal';
}

function deriveRiskBand(score: number): HazardObservationRecord['riskBand'] {
  if (score >= 82) return 'severe';
  if (score >= 65) return 'high';
  if (score >= 45) return 'elevated';
  if (score >= 25) return 'moderate';
  return 'low';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 9000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function getSriLankaRealtimeTelemetry(forceRefresh = false): Promise<RealtimeTelemetryPayload> {
  const now = Date.now();
  if (!forceRefresh && cachedPayload && now - cachedAtMs < CACHE_TTL_MS) {
    return { ...cachedPayload, cached: true };
  }

  if (inFlightFetch) {
    return inFlightFetch;
  }

  inFlightFetch = (async () => {
    try {
      const lats = DISTRICTS_DATA.map((d) => d.lat.toFixed(4)).join(',');
      const lngs = DISTRICTS_DATA.map((d) => d.lng.toFixed(4)).join(',');

      const forecastUrl =
        `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lngs}` +
        `&current=temperature_2m,relative_humidity_2m,precipitation,rain,wind_speed_10m,wind_gusts_10m,weather_code` +
        `&hourly=precipitation,soil_moisture_0_to_7cm&past_days=1&forecast_days=1&timezone=Asia%2FColombo`;

      const floodUrl =
        `https://flood-api.open-meteo.com/v1/flood?latitude=${lats}&longitude=${lngs}` +
        `&daily=river_discharge,river_discharge_mean&past_days=1&forecast_days=2`;

      const [forecastRaw, floodRaw] = await Promise.all([
        fetchJsonWithTimeout<OpenMeteoForecastItem | OpenMeteoForecastItem[]>(forecastUrl),
        fetchJsonWithTimeout<OpenMeteoFloodItem | OpenMeteoFloodItem[]>(floodUrl).catch(() => []),
      ]);

      const forecastList: OpenMeteoForecastItem[] = Array.isArray(forecastRaw)
        ? forecastRaw
        : [forecastRaw];
      const floodList: OpenMeteoFloodItem[] = Array.isArray(floodRaw)
        ? floodRaw
        : floodRaw && typeof floodRaw === 'object'
          ? [floodRaw]
          : [];

      const fetchedAtIso = new Date().toISOString();
      const telemetryDistricts: RealtimeDistrictTelemetry[] = [];
      const liveObservations: HazardObservationRecord[] = [];

      DISTRICTS_DATA.forEach((base, idx) => {
        const fc = forecastList[idx] || {};
        const fl = floodList[idx];
        const cur = fc.current || {};

        const rainfall24hMm = computeSum24hRain(fc.hourly);
        const soilSaturationPct = computeSoilSaturationPct(fc.hourly, base.soilSaturationPct);
        const temperatureC =
          typeof cur.temperature_2m === 'number' ? round1(cur.temperature_2m) : 28.0;
        const humidityPct =
          typeof cur.relative_humidity_2m === 'number' ? Math.round(cur.relative_humidity_2m) : 75;
        const currentRainMm =
          typeof cur.precipitation === 'number' ? round1(cur.precipitation) : 0;
        const windSpeedKmh =
          typeof cur.wind_speed_10m === 'number' ? round1(cur.wind_speed_10m) : 12;
        const windGustKmh =
          typeof cur.wind_gusts_10m === 'number' ? Math.round(cur.wind_gusts_10m) : base.windGustKmh;
        const weatherCode =
          typeof cur.weather_code === 'number' ? Math.round(cur.weather_code) : 0;

        const floodMetrics = computeLatestFloodMetrics(fl);

        const floodRainFactor = clamp((rainfall24hMm / 140) * 100, 0, 100);
        const floodDischargeFactor = clamp((floodMetrics.ratio - 0.5) * 45, 0, 100);
        const liveFloodIndex = Math.round(
          clamp(
            base.hazardWeights.flood * 0.42 +
              floodRainFactor * 0.36 +
              floodDischargeFactor * 0.22,
            5,
            100
          )
        );

        const liveSlopeRisk = Math.round(
          clamp(
            base.hazardWeights.landslide * 0.55 +
              soilSaturationPct * 0.27 +
              clamp((rainfall24hMm / 150) * 100, 0, 100) * 0.18,
            3,
            100
          )
        );

        const liveAlertLevel = deriveLiveAlertLevel({
          rainfall24hMm,
          windGustKmh,
          soilSaturationPct,
          dischargeRatio: floodMetrics.ratio,
          slopeSusceptibility: base.hazardWeights.landslide,
        });

        telemetryDistricts.push({
          districtId: base.id,
          observedAtIso: fetchedAtIso,
          localTime: cur.time || fetchedAtIso,
          temperatureC,
          humidityPct,
          currentRainMm,
          rainfall24hMm,
          soilSaturationPct,
          windSpeedKmh,
          windGustKmh,
          weatherCode,
          riverDischargeM3s: floodMetrics.discharge,
          riverDischargeMeanM3s: floodMetrics.mean,
          riverStageStatus: floodMetrics.stageLabel,
          liveFloodIndex,
          liveSlopeRisk,
          liveAlertLevel,
        });

        // Pick the most salient live observation per district so all 25 districts have a live feed
        const primaryMetricIsWind =
          windGustKmh >= 45 && rainfall24hMm < 25;
        const primaryMetricIsRiver =
          floodMetrics.discharge !== null &&
          (floodMetrics.ratio >= 1.2 || base.primaryHazard === 'flood');

        let obsLayer: HazardObservationRecord['observationLayer'] = 'meteorology';
        let obsHazard: HazardType = base.primaryHazard;
        let metricValue = rainfall24hMm;
        let metricUnit = 'mm/24h';
        let riskScore = liveFloodIndex;
        let summary = `Live weather (${temperatureC}°C, ${humidityPct}% RH): ${rainfall24hMm} mm/24h rain, ${windGustKmh} km/h gusts, ${soilSaturationPct}% top-soil saturation.`;
        let sourceName = 'Open-Meteo Live Weather Telemetry';
        let sourceUrl = 'https://open-meteo.com';

        if (primaryMetricIsRiver && floodMetrics.discharge !== null) {
          obsLayer = 'hydrology';
          obsHazard = 'flood';
          metricValue = floodMetrics.discharge;
          metricUnit = 'm³/s';
          riskScore = liveFloodIndex;
          summary = `Live GloFAS river discharge ${floodMetrics.discharge} m³/s${
            floodMetrics.mean ? ` (mean ${floodMetrics.mean} m³/s)` : ''
          }; 24h basin rain ${rainfall24hMm} mm.`;
          sourceName = 'Open-Meteo GloFAS Live Hydrology';
          sourceUrl = 'https://www.globalfloods.eu';
        } else if (primaryMetricIsWind) {
          obsLayer = 'meteorology';
          obsHazard = base.hazardWeights.coastal > 60 ? 'coastal' : 'cyclone';
          metricValue = windGustKmh;
          metricUnit = 'km/h';
          riskScore = clamp(Math.round((windGustKmh / 90) * 100), 10, 100);
          summary = `Live surface wind gusts ${windGustKmh} km/h (sustained ${windSpeedKmh} km/h), ${temperatureC}°C, ${humidityPct}% RH.`;
        } else if (base.hazardWeights.landslide >= 65) {
          obsLayer = 'geotechnical';
          obsHazard = 'landslide';
          metricValue = soilSaturationPct;
          metricUnit = '% sat';
          riskScore = liveSlopeRisk;
          summary = `Live slope moisture saturation ${soilSaturationPct}% with ${rainfall24hMm} mm/24h rainfall and ${temperatureC}°C ambient temp.`;
        }

        liveObservations.push({
          id: `live_${base.id}`,
          districtId: base.id,
          hazardType: obsHazard,
          observationLayer: obsLayer,
          metricValue,
          metricUnit,
          riskBand: deriveRiskBand(riskScore),
          summary,
          sourceName,
          sourceUrl,
          isDemoRecord: false,
          isPublic: true,
          observedAtIso: fetchedAtIso,
        });
      });

      const payload: RealtimeTelemetryPayload = {
        fetchedAtIso,
        source: 'Open-Meteo Live Weather & GloFAS Hydrology API',
        cached: false,
        districts: telemetryDistricts,
        observations: liveObservations,
      };

      cachedPayload = payload;
      cachedAtMs = Date.now();
      return payload;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}
