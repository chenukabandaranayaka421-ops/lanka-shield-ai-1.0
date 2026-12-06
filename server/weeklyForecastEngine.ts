import { DISTRICTS_DATA } from '../src/data/sriLankaData';
import {
  AlertSeverity,
  DailyForecastPoint,
  DistrictWeeklyForecast,
  HourlyForecastSlice,
  WeeklyForecastPayload,
} from '../src/types/disaster';

const CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute cache for 7-day NWP forecasts
let cachedForecast: WeeklyForecastPayload | null = null;
let cachedAtMs = 0;
let inFlightFetch: Promise<WeeklyForecastPayload> | null = null;

interface OpenMeteoWeeklyItem {
  daily?: {
    time?: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
    wind_gusts_10m_max?: Array<number | null>;
    uv_index_max?: Array<number | null>;
    sunrise?: string[];
    sunset?: string[];
  };
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    relative_humidity_2m?: Array<number | null>;
  };
}

interface OpenMeteoFloodWeeklyItem {
  daily?: {
    time?: string[];
    river_discharge?: Array<number | null>;
    river_discharge_mean?: Array<number | null>;
  };
}

const SEVERITY_ORDER: Record<AlertSeverity, number> = {
  normal: 0,
  advisory: 1,
  watch: 2,
  warning: 3,
  critical: 4,
};

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function derivePredictedDayRisk(params: {
  rainSumMm: number;
  windGustMaxKmh: number;
  dischargeRatio: number;
  slopeSusceptibility: number;
}): AlertSeverity {
  const { rainSumMm, windGustMaxKmh, dischargeRatio, slopeSusceptibility } = params;
  if (
    rainSumMm >= 140 ||
    windGustMaxKmh >= 85 ||
    dischargeRatio >= 2.25 ||
    (rainSumMm >= 95 && slopeSusceptibility >= 70)
  ) {
    return 'critical';
  }
  if (
    rainSumMm >= 85 ||
    windGustMaxKmh >= 65 ||
    dischargeRatio >= 1.7 ||
    (rainSumMm >= 60 && slopeSusceptibility >= 60)
  ) {
    return 'warning';
  }
  if (rainSumMm >= 40 || windGustMaxKmh >= 50 || dischargeRatio >= 1.3) {
    return 'watch';
  }
  if (rainSumMm >= 15 || windGustMaxKmh >= 38) {
    return 'advisory';
  }
  return 'normal';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 10000): Promise<T> {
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

export async function getSriLankaWeeklyForecast(
  forceRefresh = false
): Promise<WeeklyForecastPayload> {
  const now = Date.now();
  if (!forceRefresh && cachedForecast && now - cachedAtMs < CACHE_TTL_MS) {
    return { ...cachedForecast, cached: true };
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
        `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset` +
        `&hourly=temperature_2m,precipitation,precipitation_probability,relative_humidity_2m` +
        `&forecast_days=7&timezone=Asia%2FColombo`;

      const floodUrl =
        `https://flood-api.open-meteo.com/v1/flood?latitude=${lats}&longitude=${lngs}` +
        `&daily=river_discharge,river_discharge_mean&forecast_days=7`;

      const [weatherRaw, floodRaw] = await Promise.all([
        fetchJsonWithTimeout<OpenMeteoWeeklyItem | OpenMeteoWeeklyItem[]>(forecastUrl),
        fetchJsonWithTimeout<OpenMeteoFloodWeeklyItem | OpenMeteoFloodWeeklyItem[]>(floodUrl).catch(
          () => []
        ),
      ]);

      const weatherList: OpenMeteoWeeklyItem[] = Array.isArray(weatherRaw)
        ? weatherRaw
        : [weatherRaw];
      const floodList: OpenMeteoFloodWeeklyItem[] = Array.isArray(floodRaw)
        ? floodRaw
        : floodRaw && typeof floodRaw === 'object'
          ? [floodRaw]
          : [];

      const nowColomboIsoPrefix = new Date(Date.now() + 5.5 * 3600 * 1000)
        .toISOString()
        .slice(0, 13);

      const districtForecasts: DistrictWeeklyForecast[] = DISTRICTS_DATA.map((base, idx) => {
        const w = weatherList[idx] || {};
        const fl = floodList[idx]?.daily;
        const daily = w.daily || {};
        const times = daily.time || [];

        const days: DailyForecastPoint[] = times.slice(0, 7).map((dateIso, dayIdx) => {
          const rainSumMm = round1(Number(daily.precipitation_sum?.[dayIdx] ?? 0));
          const tempMaxC = round1(Number(daily.temperature_2m_max?.[dayIdx] ?? 30));
          const tempMinC = round1(Number(daily.temperature_2m_min?.[dayIdx] ?? 24));
          const rainProbMaxPct = Math.round(
            Number(daily.precipitation_probability_max?.[dayIdx] ?? 0)
          );
          const windSpeedMaxKmh = round1(Number(daily.wind_speed_10m_max?.[dayIdx] ?? 12));
          const windGustMaxKmh = Math.round(Number(daily.wind_gusts_10m_max?.[dayIdx] ?? 25));
          const uvIndexMax = round1(Number(daily.uv_index_max?.[dayIdx] ?? 6));
          const weatherCode = Math.round(Number(daily.weather_code?.[dayIdx] ?? 2));

          const rawDis = fl?.river_discharge?.[dayIdx];
          const rawMean = fl?.river_discharge_mean?.[dayIdx];
          const riverDischargeM3s =
            typeof rawDis === 'number' && Number.isFinite(rawDis) ? round1(rawDis) : null;
          const riverDischargeMeanM3s =
            typeof rawMean === 'number' && Number.isFinite(rawMean) && rawMean > 0
              ? round1(rawMean)
              : null;
          const dischargeRatio =
            riverDischargeM3s !== null && riverDischargeMeanM3s
              ? riverDischargeM3s / riverDischargeMeanM3s
              : 1;

          const predictedRiskLevel = derivePredictedDayRisk({
            rainSumMm,
            windGustMaxKmh,
            dischargeRatio,
            slopeSusceptibility: base.hazardWeights.landslide,
          });

          return {
            dateIso,
            weatherCode,
            tempMaxC,
            tempMinC,
            rainSumMm,
            rainProbMaxPct,
            windSpeedMaxKmh,
            windGustMaxKmh,
            uvIndexMax,
            sunriseIso: daily.sunrise?.[dayIdx],
            sunsetIso: daily.sunset?.[dayIdx],
            riverDischargeM3s,
            riverDischargeMeanM3s,
            predictedRiskLevel,
          };
        });

        // Build 8 slices across the next 24 hours (3-hour spacing) starting from current Sri Lanka hour
        const hourly = w.hourly || {};
        const hTimes = hourly.time || [];
        let startH = hTimes.findIndex((t) => t >= nowColomboIsoPrefix);
        if (startH < 0) startH = 0;

        const next24hHourly: HourlyForecastSlice[] = [];
        for (let offset = 0; offset < 24 && startH + offset < hTimes.length; offset += 3) {
          const i = startH + offset;
          next24hHourly.push({
            timeIso: hTimes[i],
            tempC: round1(Number(hourly.temperature_2m?.[i] ?? 28)),
            rainMm: round1(Number(hourly.precipitation?.[i] ?? 0)),
            rainProbPct: Math.round(Number(hourly.precipitation_probability?.[i] ?? 0)),
            humidityPct: Math.round(Number(hourly.relative_humidity_2m?.[i] ?? 75)),
          });
        }

        const weeklyRainTotalMm = round1(days.reduce((acc, d) => acc + d.rainSumMm, 0));
        let peakRainDay = days[0];
        let peakWindGustKmh = 0;
        let peakRiskLevel: AlertSeverity = 'normal';

        for (const d of days) {
          if (!peakRainDay || d.rainSumMm > peakRainDay.rainSumMm) {
            peakRainDay = d;
          }
          if (d.windGustMaxKmh > peakWindGustKmh) {
            peakWindGustKmh = d.windGustMaxKmh;
          }
          if (SEVERITY_ORDER[d.predictedRiskLevel] > SEVERITY_ORDER[peakRiskLevel]) {
            peakRiskLevel = d.predictedRiskLevel;
          }
        }

        return {
          districtId: base.id,
          days,
          next24hHourly,
          weeklyRainTotalMm,
          peakRainDayIso: peakRainDay?.dateIso || '',
          peakWindGustKmh,
          peakRiskLevel,
        };
      });

      const payload: WeeklyForecastPayload = {
        fetchedAtIso: new Date().toISOString(),
        source: 'Open-Meteo 7-Day Numerical Weather Prediction & GloFAS Flood Forecast',
        cached: false,
        districts: districtForecasts,
      };

      cachedForecast = payload;
      cachedAtMs = Date.now();
      return payload;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}
