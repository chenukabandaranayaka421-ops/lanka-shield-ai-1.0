import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bot,
  Calendar,
  Clock,
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  Droplets,
  ExternalLink,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sun,
  Sunrise,
  Sunset,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import { SEVERITY_METADATA } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import { UiTranslationKey } from '../i18n/translations';
import {
  AlertSeverity,
  DailyForecastPoint,
  DistrictRecord,
  WeeklyForecastPayload,
} from '../types/disaster';

interface WeeklyForecastProps {
  districts: DistrictRecord[];
  selectedDistrictId: string;
  onSelectDistrict: (districtId: string) => void;
  forecastPayload: WeeklyForecastPayload | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onAskAiAboutDistrict: (districtId: string) => void;
  onSimulateDistrict: (districtId: string) => void;
}

const RISK_RANK: Record<AlertSeverity, number> = {
  normal: 0,
  advisory: 1,
  watch: 2,
  warning: 3,
  critical: 4,
};

function getWmoPresentation(code: number): {
  labelKey: UiTranslationKey;
  Icon: React.FC<{ className?: string }>;
  iconColorClass: string;
} {
  if (code === 0) {
    return { labelKey: 'wmoClear', Icon: Sun, iconColorClass: 'text-amber-300' };
  }
  if (code === 1 || code === 2) {
    return { labelKey: 'wmoPartlyCloudy', Icon: CloudSun, iconColorClass: 'text-amber-200' };
  }
  if (code === 3) {
    return { labelKey: 'wmoOvercast', Icon: Cloud, iconColorClass: 'text-slate-300' };
  }
  if (code === 45 || code === 48) {
    return { labelKey: 'wmoFog', Icon: CloudFog, iconColorClass: 'text-slate-400' };
  }
  if (code >= 51 && code <= 57) {
    return { labelKey: 'wmoDrizzle', Icon: CloudDrizzle, iconColorClass: 'text-sky-300' };
  }
  if ((code >= 61 && code <= 64) || code === 66) {
    return { labelKey: 'wmoRain', Icon: CloudRain, iconColorClass: 'text-cyan-300' };
  }
  if (code === 65 || code === 67 || code === 82) {
    return { labelKey: 'wmoHeavyRain', Icon: CloudRain, iconColorClass: 'text-blue-400' };
  }
  if (code >= 80 && code <= 81) {
    return { labelKey: 'wmoShowers', Icon: CloudDrizzle, iconColorClass: 'text-cyan-300' };
  }
  if (code >= 95) {
    return { labelKey: 'wmoThunderstorm', Icon: CloudLightning, iconColorClass: 'text-violet-300' };
  }
  return { labelKey: 'wmoPartlyCloudy', Icon: CloudSun, iconColorClass: 'text-slate-300' };
}

function formatShortDate(dateIso: string, lang: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3) return dateIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const locale = lang === 'si' ? 'si-LK' : lang === 'ta' ? 'ta-LK' : 'en-US';
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return dateIso.slice(5);
  }
}

function formatWeekday(dateIso: string, lang: string): string {
  const parts = dateIso.split('-').map(Number);
  if (parts.length !== 3) return dateIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const locale = lang === 'si' ? 'si-LK' : lang === 'ta' ? 'ta-LK' : 'en-US';
  try {
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      timeZone: 'UTC',
    }).format(dt);
  } catch {
    return dateIso.slice(5);
  }
}

function formatSunClock(iso?: string): string {
  if (!iso) return '—';
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : iso.slice(-5);
}

function formatHourClock(iso: string): string {
  const match = iso.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : iso;
}

export const WeeklyForecast: React.FC<WeeklyForecastProps> = ({
  districts,
  selectedDistrictId,
  onSelectDistrict,
  forecastPayload,
  loading,
  error,
  onRefresh,
  onAskAiAboutDistrict,
  onSimulateDistrict,
}) => {
  const { lang, t, districtName, provinceName, severityLabel } = useLanguage();
  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);
  const [matrixSearch, setMatrixSearch] = useState<string>('');
  const [matrixSort, setMatrixSort] = useState<'rain' | 'risk' | 'name'>('rain');

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.id === selectedDistrictId) || districts[0],
    [districts, selectedDistrictId]
  );

  const forecastById = useMemo(() => {
    const map = new Map<string, WeeklyForecastPayload['districts'][number]>();
    (forecastPayload?.districts || []).forEach((item) => map.set(item.districtId, item));
    return map;
  }, [forecastPayload]);

  const districtForecast = useMemo(
    () => (selectedDistrict ? forecastById.get(selectedDistrict.id) || null : null),
    [forecastById, selectedDistrict]
  );

  useEffect(() => {
    if (districtForecast && selectedDayIdx >= districtForecast.days.length) {
      setSelectedDayIdx(0);
    }
  }, [districtForecast, selectedDayIdx]);

  const selectedDay: DailyForecastPoint | null = useMemo(() => {
    if (!districtForecast || districtForecast.days.length === 0) return null;
    return districtForecast.days[selectedDayIdx] || districtForecast.days[0];
  }, [districtForecast, selectedDayIdx]);

  const weeklyStats = useMemo(() => {
    if (!districtForecast || districtForecast.days.length === 0) {
      return {
        minTempC: 0,
        maxTempC: 0,
        peakRiverM3s: null as number | null,
        maxDailyRainMm: 1,
      };
    }
    const minTempC = Math.min(...districtForecast.days.map((d) => d.tempMinC));
    const maxTempC = Math.max(...districtForecast.days.map((d) => d.tempMaxC));
    const riverValues = districtForecast.days
      .map((d) => d.riverDischargeM3s)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const peakRiverM3s = riverValues.length > 0 ? Math.max(...riverValues) : null;
    const maxDailyRainMm = Math.max(10, ...districtForecast.days.map((d) => d.rainSumMm));
    return { minTempC, maxTempC, peakRiverM3s, maxDailyRainMm };
  }, [districtForecast]);

  const chartGeometry = useMemo(() => {
    const days = districtForecast?.days || [];
    if (days.length === 0) {
      return {
        maxPoints: '',
        minPoints: '',
        nodes: [] as Array<{ x: number; yMax: number; yMin: number; day: DailyForecastPoint }>,
      };
    }
    const allTemps = days.flatMap((d) => [d.tempMaxC, d.tempMinC]);
    const tMin = Math.floor(Math.min(...allTemps) - 2);
    const tMax = Math.ceil(Math.max(...allTemps) + 2);
    const span = Math.max(4, tMax - tMin);
    const width = 560;
    const height = 110;
    const padX = 32;
    const padY = 14;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const nodes = days.map((day, idx) => {
      const x =
        days.length === 1
          ? width / 2
          : padX + (idx / (days.length - 1)) * usableW;
      const yMax = padY + ((tMax - day.tempMaxC) / span) * usableH;
      const yMin = padY + ((tMax - day.tempMinC) / span) * usableH;
      return { x, yMax, yMin, day };
    });

    return {
      maxPoints: nodes.map((n) => `${n.x.toFixed(1)},${n.yMax.toFixed(1)}`).join(' '),
      minPoints: nodes.map((n) => `${n.x.toFixed(1)},${n.yMin.toFixed(1)}`).join(' '),
      nodes,
    };
  }, [districtForecast]);

  const matrixRows = useMemo(() => {
    const list = districts
      .map((dist) => {
        const fc = forecastById.get(dist.id);
        return { dist, fc };
      })
      .filter(({ dist }) => {
        if (!matrixSearch.trim()) return true;
        const q = matrixSearch.trim().toLowerCase();
        return (
          dist.name.toLowerCase().includes(q) ||
          districtName(dist.id, dist.name).toLowerCase().includes(q) ||
          dist.provinceName.toLowerCase().includes(q) ||
          provinceName(dist.provinceId, dist.provinceName).toLowerCase().includes(q)
        );
      });

    list.sort((a, b) => {
      if (matrixSort === 'rain') {
        return (b.fc?.weeklyRainTotalMm ?? 0) - (a.fc?.weeklyRainTotalMm ?? 0);
      }
      if (matrixSort === 'risk') {
        const rankDiff =
          RISK_RANK[b.fc?.peakRiskLevel ?? 'normal'] -
          RISK_RANK[a.fc?.peakRiskLevel ?? 'normal'];
        if (rankDiff !== 0) return rankDiff;
        return (b.fc?.weeklyRainTotalMm ?? 0) - (a.fc?.weeklyRainTotalMm ?? 0);
      }
      return districtName(a.dist.id, a.dist.name).localeCompare(
        districtName(b.dist.id, b.dist.name)
      );
    });

    return list;
  }, [districts, forecastById, matrixSearch, matrixSort, districtName, provinceName]);

  const maxMatrixRain = useMemo(() => {
    if (matrixRows.length === 0) return 50;
    return Math.max(25, ...matrixRows.map((r) => r.fc?.weeklyRainTotalMm ?? 0));
  }, [matrixRows]);

  const getDayLabel = (idx: number, dateIso: string) => {
    if (idx === 0) return t('weeklyToday');
    if (idx === 1) return t('weeklyTomorrow');
    return formatWeekday(dateIso, lang);
  };

  // Initial Loading View (no cached payload yet)
  if (!forecastPayload && loading) {
    return (
      <div className="space-y-5">
        <div className="panel-surface border border-slate-800/90 rounded-xl p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[320px]">
          <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-400/30 flex items-center justify-center">
            <RefreshCw className="w-5 h-5 text-cyan-300 animate-spin" />
          </div>
          <div className="font-display font-semibold text-base text-slate-100">
            {t('weeklyLoadingTitle')}
          </div>
          <p className="text-xs text-slate-400 max-w-md">{t('weeklyLoadingSub')}</p>
        </div>
      </div>
    );
  }

  // Error / Empty Fallback View (no cached payload)
  if (!forecastPayload && error) {
    return (
      <div className="space-y-5">
        <div className="panel-surface border border-red-500/30 rounded-xl p-8 flex flex-col items-center justify-center text-center gap-3 min-h-[280px]">
          <div className="w-11 h-11 rounded-xl bg-red-500/10 border border-red-500/30 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5 text-red-400" />
          </div>
          <div className="font-display font-semibold text-base text-slate-100">
            {t('weeklyErrorTitle')}
          </div>
          <p className="text-xs text-slate-400 max-w-md">{error}</p>
          <button
            type="button"
            onClick={onRefresh}
            className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('weeklyRetryBtn')}</span>
          </button>
        </div>
      </div>
    );
  }

  const selectedDayWmo = selectedDay ? getWmoPresentation(selectedDay.weatherCode) : null;
  const SelectedDayIcon = selectedDayWmo?.Icon || CloudSun;
  const selectedDaySeverityMeta = selectedDay
    ? SEVERITY_METADATA[selectedDay.predictedRiskLevel] || SEVERITY_METADATA.normal
    : SEVERITY_METADATA.normal;

  return (
    <div className="space-y-6">
      {/* Live Provenance & District Control Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 px-4 py-3.5 rounded-xl panel-surface border border-slate-800/90">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono font-semibold text-emerald-300 shrink-0 mt-0.5 sm:mt-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {t('liveBadge')}
          </span>
          <div className="min-w-0">
            <h1 className="font-display font-semibold text-sm sm:text-base text-slate-100 tracking-tight">
              {t('weeklyForecastTitle')}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">{t('weeklyForecastSub')}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <label className="flex items-center gap-2 bg-[#060D1A] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs">
            <span className="text-slate-400 text-[11px]">{t('weeklyDistrictCol')}:</span>
            <select
              value={selectedDistrict?.id || ''}
              onChange={(e) => {
                onSelectDistrict(e.target.value);
                setSelectedDayIdx(0);
              }}
              className="bg-transparent text-slate-100 font-medium focus:outline-none cursor-pointer pr-1"
              aria-label={t('weeklyDistrictCol')}
            >
              {districts.map((d) => (
                <option key={d.id} value={d.id} className="bg-[#0B1528] text-slate-100">
                  {districtName(d.id, d.name)} ({provinceName(d.provinceId, d.provinceName)})
                </option>
              ))}
            </select>
          </label>

          {forecastPayload?.fetchedAtIso && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {t('liveUpdatedAt', {
                time: new Date(forecastPayload.fetchedAtIso).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </span>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-cyan-300 hover:border-cyan-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? t('weeklyRefreshing') : t('weeklyRefreshBtn')}</span>
          </button>
        </div>
      </div>

      {districtForecast && selectedDistrict && (
        <>
          {/* 4-KPI 7-Day District Outlook Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 panel-surface border border-slate-800/90 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-800/90 overflow-hidden">
            {[
              {
                label: t('weeklyKpiTotalRain'),
                value: `${districtForecast.weeklyRainTotalMm.toFixed(1)} mm`,
                valueClass:
                  districtForecast.weeklyRainTotalMm >= 120
                    ? 'text-cyan-300'
                    : 'text-slate-50',
                sub: `${t('weeklyPeakDayCol')}: ${formatShortDate(districtForecast.peakRainDayIso, lang)}`,
                topGlow: 'from-cyan-500/45 via-cyan-400/15 to-transparent',
              },
              {
                label: t('weeklyKpiPeakWind'),
                value: `${districtForecast.peakWindGustKmh.toFixed(0)} km/h`,
                valueClass:
                  districtForecast.peakWindGustKmh >= 55 ? 'text-amber-300' : 'text-slate-50',
                sub: districtName(selectedDistrict.id, selectedDistrict.name),
                topGlow: 'from-amber-400/45 via-amber-400/15 to-transparent',
              },
              {
                label: t('weeklyKpiTempRange'),
                value: `${weeklyStats.minTempC.toFixed(0)}° – ${weeklyStats.maxTempC.toFixed(0)}°C`,
                valueClass: 'text-orange-300',
                sub: `${provinceName(selectedDistrict.provinceId, selectedDistrict.provinceName)}`,
                topGlow: 'from-orange-400/45 via-orange-400/15 to-transparent',
              },
              {
                label: t('weeklyKpiPeakRiver'),
                value:
                  weeklyStats.peakRiverM3s !== null
                    ? `${weeklyStats.peakRiverM3s.toFixed(0)} m³/s`
                    : '—',
                valueClass: 'text-emerald-300',
                sub: selectedDistrict.riverBasin,
                topGlow: 'from-emerald-400/45 via-emerald-400/15 to-transparent',
              },
            ].map((kpi, idx) => (
              <motion.div
                key={kpi.label}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
                className="relative p-4 sm:p-5 space-y-1.5 hover:bg-slate-800/25 transition-colors"
              >
                <div
                  className={`absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r ${kpi.topGlow} opacity-80`}
                />
                <div className="text-xs font-medium text-slate-400">{kpi.label}</div>
                <div
                  className={`text-2xl sm:text-[26px] font-display font-bold tracking-tight tabular-nums leading-none ${kpi.valueClass}`}
                >
                  {kpi.value}
                </div>
                <div className="text-[11px] text-slate-400 truncate">{kpi.sub}</div>
              </motion.div>
            ))}
          </div>

          {/* 7-Day Interactive Selector Cards */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200 uppercase tracking-wider">
                <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                <span>
                  {t('weeklyDaySelectorTitle')} — {districtName(selectedDistrict.id, selectedDistrict.name)}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {formatShortDate(districtForecast.days[0]?.dateIso || '', lang)} –{' '}
                {formatShortDate(
                  districtForecast.days[districtForecast.days.length - 1]?.dateIso || '',
                  lang
                )}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
              {districtForecast.days.map((day, idx) => {
                const isSelected = idx === selectedDayIdx;
                const { Icon, labelKey, iconColorClass } = getWmoPresentation(day.weatherCode);
                const riskMeta =
                  SEVERITY_METADATA[day.predictedRiskLevel] || SEVERITY_METADATA.normal;

                return (
                  <motion.button
                    key={day.dateIso}
                    type="button"
                    onClick={() => setSelectedDayIdx(idx)}
                    aria-pressed={isSelected}
                    whileHover={{ y: -2 }}
                    whileTap={{ scale: 0.985 }}
                    className={`relative text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                      isSelected
                        ? 'bg-[#0F1E38] border-cyan-400/60 shadow-[0_6px_22px_-8px_rgba(34,211,238,0.4)]'
                        : 'panel-surface border-slate-800/90 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div>
                        <div className="text-xs font-semibold text-slate-100 leading-tight">
                          {getDayLabel(idx, day.dateIso)}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {formatShortDate(day.dateIso, lang)}
                        </div>
                      </div>
                      <Icon className={`w-5 h-5 shrink-0 ${iconColorClass}`} />
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] text-slate-300 truncate">{t(labelKey)}</div>
                      <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                        <span className="text-base font-bold text-slate-50">
                          {day.tempMaxC.toFixed(0)}°
                        </span>
                        <span className="text-xs text-slate-400">
                          / {day.tempMinC.toFixed(0)}°
                        </span>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-cyan-300 tabular-nums">
                        <Droplets className="w-3 h-3 text-cyan-400" />
                        {day.rainSumMm.toFixed(1)}mm
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${riskMeta.bgClass} ${riskMeta.textClass} ${riskMeta.borderClass}`}
                      >
                        {severityLabel(day.predictedRiskLevel)}
                      </span>
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Inspector Card */}
          <AnimatePresence mode="wait">
            {selectedDay && selectedDayWmo && (
              <motion.div
                key={`${selectedDistrict.id}-${selectedDay.dateIso}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="panel-surface border border-slate-800/90 rounded-xl p-4 sm:p-5 space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800/90">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-cyan-500/10 border border-cyan-500/25 flex items-center justify-center shrink-0">
                      <SelectedDayIcon
                        className={`w-6 h-6 ${selectedDayWmo.iconColorClass}`}
                      />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display font-semibold text-base sm:text-lg text-slate-100">
                          {districtName(selectedDistrict.id, selectedDistrict.name)} —{' '}
                          {getDayLabel(selectedDayIdx, selectedDay.dateIso)} (
                          {formatShortDate(selectedDay.dateIso, lang)})
                        </h2>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${selectedDaySeverityMeta.bgClass} ${selectedDaySeverityMeta.textClass} ${selectedDaySeverityMeta.borderClass}`}
                        >
                          {severityLabel(selectedDay.predictedRiskLevel)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                        {t(selectedDayWmo.labelKey)} · {t('weeklySelectedDayTitle')} ·{' '}
                        {selectedDay.tempMinC.toFixed(1)}°C – {selectedDay.tempMaxC.toFixed(1)}°C
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAskAiAboutDistrict(selectedDistrict.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-cyan-300 hover:border-cyan-400 transition-colors cursor-pointer"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>{t('weeklyAskAiBtn')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSimulateDistrict(selectedDistrict.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-amber-300 hover:border-amber-400 transition-colors cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      <span>{t('weeklySimulateBtn')}</span>
                    </button>
                    <a
                      href="https://meteo.gov.lk"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-slate-300 hover:border-slate-500 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{t('officialMetPortal')}</span>
                    </a>
                  </div>
                </div>

                {/* 6 Day Telemetry Metrics */}
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Droplets className="w-3.5 h-3.5 text-cyan-400" />
                      <span>{t('weeklyRainfall')}</span>
                    </div>
                    <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
                      {selectedDay.rainSumMm.toFixed(1)} mm
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <CloudRain className="w-3.5 h-3.5 text-sky-400" />
                      <span>{t('weeklyRainProb')}</span>
                    </div>
                    <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
                      {selectedDay.rainProbMaxPct}%
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Wind className="w-3.5 h-3.5 text-amber-300" />
                      <span>{t('weeklyWindGust')}</span>
                    </div>
                    <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
                      {selectedDay.windSpeedMaxKmh.toFixed(0)} / {selectedDay.windGustMaxKmh.toFixed(0)}{' '}
                      km/h
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Sun className="w-3.5 h-3.5 text-orange-300" />
                      <span>{t('weeklyUvIndex')}</span>
                    </div>
                    <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
                      UV {selectedDay.uvIndexMax.toFixed(1)}
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Sunrise className="w-3.5 h-3.5 text-amber-300" />
                      <span>{t('weeklySunWindow')}</span>
                    </div>
                    <div className="font-mono font-semibold text-xs text-slate-100 tabular-nums flex items-center gap-1.5 pt-0.5">
                      <span>{formatSunClock(selectedDay.sunriseIso)}</span>
                      <span className="text-slate-500">/</span>
                      <Sunset className="w-3 h-3 text-orange-400" />
                      <span>{formatSunClock(selectedDay.sunsetIso)}</span>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                      <Waves className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t('weeklyRiverFlow')}</span>
                    </div>
                    <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
                      {selectedDay.riverDischargeM3s !== null
                        ? `${selectedDay.riverDischargeM3s.toFixed(0)} m³/s`
                        : '—'}
                    </div>
                    {selectedDay.riverDischargeMeanM3s !== null && (
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        {t('weeklyRiverMeanNote', {
                          mean: selectedDay.riverDischargeMeanM3s.toFixed(0),
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Contextual Day Guidance */}
                <div className="px-3.5 py-2.5 rounded-lg bg-[#060D1A]/75 border border-slate-800/90 text-xs text-slate-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-100 mr-1.5">
                      {t('weeklyPreparednessTitle', {
                        day: getDayLabel(selectedDayIdx, selectedDay.dateIso),
                      })}
                      :
                    </span>
                    <span>
                      {selectedDay.predictedRiskLevel === 'warning' ||
                      selectedDay.predictedRiskLevel === 'critical'
                        ? t('weeklyPreparednessHigh')
                        : selectedDay.predictedRiskLevel === 'watch' ||
                          selectedDay.predictedRiskLevel === 'advisory'
                        ? t('weeklyPreparednessElevated')
                        : t('weeklyPreparednessNormal')}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-cyan-400 whitespace-nowrap shrink-0">
                    {t('dmcHotline')}
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* 7-Day Trend Chart + Next 24h Hourly Progression */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left: 7-Day Rainfall & Temperature SVG + Bar Trajectory */}
            <div className="lg:col-span-7 panel-surface border border-slate-800/90 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Thermometer className="w-4 h-4 text-orange-300" />
                  <h3 className="font-display font-semibold text-sm text-slate-100">
                    {t('weeklyTrendTitle')}
                  </h3>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-orange-400" />
                    Tmax
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-cyan-400" />
                    Tmin
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-sky-400/70" />
                    mm
                  </span>
                </div>
              </div>

              {/* Dual Temperature Polyline SVG */}
              <div className="rounded-lg bg-[#060D1A]/85 border border-slate-800/80 p-3">
                <svg
                  viewBox="0 0 560 110"
                  className="w-full h-28 overflow-visible"
                  role="img"
                  aria-label={t('weeklyTrendTitle')}
                >
                  {[25, 55, 85].map((y) => (
                    <line
                      key={y}
                      x1="16"
                      y1={y}
                      x2="544"
                      y2={y}
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeDasharray="3 4"
                    />
                  ))}
                  {chartGeometry.maxPoints && (
                    <polyline
                      fill="none"
                      stroke="#fb923c"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={chartGeometry.maxPoints}
                    />
                  )}
                  {chartGeometry.minPoints && (
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={chartGeometry.minPoints}
                    />
                  )}
                  {chartGeometry.nodes.map((node, i) => (
                    <g
                      key={node.day.dateIso}
                      onClick={() => setSelectedDayIdx(i)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={node.x}
                        cy={node.yMax}
                        r={i === selectedDayIdx ? 5 : 3.5}
                        fill={i === selectedDayIdx ? '#fdba74' : '#fb923c'}
                        stroke="#060D1A"
                        strokeWidth="1.5"
                      />
                      <text
                        x={node.x}
                        y={node.yMax - 8}
                        textAnchor="middle"
                        className="fill-orange-200 text-[10px] font-mono tabular-nums"
                      >
                        {node.day.tempMaxC.toFixed(0)}°
                      </text>
                      <circle
                        cx={node.x}
                        cy={node.yMin}
                        r={i === selectedDayIdx ? 4.5 : 3}
                        fill={i === selectedDayIdx ? '#7dd3fc' : '#38bdf8'}
                        stroke="#060D1A"
                        strokeWidth="1.5"
                      />
                      <text
                        x={node.x}
                        y={node.yMin + 13}
                        textAnchor="middle"
                        className="fill-sky-300 text-[10px] font-mono tabular-nums"
                      >
                        {node.day.tempMinC.toFixed(0)}°
                      </text>
                    </g>
                  ))}
                </svg>

                {/* Daily Rainfall Bars */}
                <div className="mt-3 pt-3 border-t border-slate-800/80 grid grid-cols-7 gap-2 items-end">
                  {districtForecast.days.map((day, idx) => {
                    const pct = Math.min(
                      100,
                      Math.round((day.rainSumMm / weeklyStats.maxDailyRainMm) * 100)
                    );
                    const isSelected = idx === selectedDayIdx;
                    return (
                      <button
                        key={day.dateIso}
                        type="button"
                        onClick={() => setSelectedDayIdx(idx)}
                        className={`flex flex-col items-center gap-1.5 rounded-md p-1 transition-colors cursor-pointer ${
                          isSelected ? 'bg-slate-800/60' : 'hover:bg-slate-800/30'
                        }`}
                      >
                        <div className="text-[10px] font-mono text-cyan-300 tabular-nums">
                          {day.rainSumMm.toFixed(1)}
                        </div>
                        <div className="w-full max-w-[26px] h-14 bg-slate-900/90 rounded-sm flex items-end overflow-hidden border border-slate-800">
                          <motion.div
                            initial={{ height: 0 }}
                            animate={{ height: `${Math.max(day.rainSumMm > 0 ? 8 : 2, pct)}%` }}
                            transition={{ duration: 0.35, delay: idx * 0.03 }}
                            className={`w-full rounded-t-xs ${
                              day.rainSumMm >= 50
                                ? 'bg-gradient-to-t from-cyan-500 to-amber-400'
                                : 'bg-gradient-to-t from-sky-600 to-cyan-400'
                            }`}
                          />
                        </div>
                        <div className="text-[10px] text-slate-400 truncate max-w-full">
                          {getDayLabel(idx, day.dateIso)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Next 24-Hour Progression (3h Intervals) */}
            <div className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-400" />
                  <h3 className="font-display font-semibold text-sm text-slate-100">
                    {t('weeklyHourlyTitle')}
                  </h3>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2.5">
                {districtForecast.next24hHourly.map((slice, idx) => (
                  <motion.div
                    key={slice.timeIso}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.18, delay: idx * 0.025 }}
                    className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-[11px] font-mono text-slate-300 tabular-nums">
                        {formatHourClock(slice.timeIso)}
                      </div>
                      <div className="text-[11px] text-slate-400 tabular-nums">
                        {t('weeklyHumidity')}: {slice.humidityPct}%
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-sm font-semibold text-slate-100">
                        {slice.tempC.toFixed(0)}°C
                      </div>
                      <div className="text-[11px] text-cyan-300">
                        {slice.rainMm.toFixed(1)}mm · {slice.rainProbPct}%
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </div>

          {/* All 25 Districts — 7-Day Outlook Matrix */}
          <div className="panel-surface border border-slate-800/90 rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-semibold text-sm sm:text-base text-slate-100">
                  {t('weeklyMatrixTitle')}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">{t('weeklyMatrixSub')}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={matrixSearch}
                    onChange={(e) => setMatrixSearch(e.target.value)}
                    placeholder={t('weeklyDistrictSearchPlaceholder')}
                    className="pl-8 pr-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700/90 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500 w-52"
                  />
                </div>

                <label className="inline-flex items-center gap-1.5 bg-[#060D1A] border border-slate-700/90 rounded-lg px-2.5 py-1.5 text-xs">
                  <span className="text-slate-400 text-[11px]">{t('weeklySortLabel')}:</span>
                  <select
                    value={matrixSort}
                    onChange={(e) => setMatrixSort(e.target.value as 'rain' | 'risk' | 'name')}
                    className="bg-transparent text-slate-100 font-medium focus:outline-none cursor-pointer"
                  >
                    <option value="rain" className="bg-[#0B1528]">
                      {t('weeklySortPeakRain')}
                    </option>
                    <option value="risk" className="bg-[#0B1528]">
                      {t('weeklySortPeakRisk')}
                    </option>
                    <option value="name" className="bg-[#0B1528]">
                      {t('weeklySortName')}
                    </option>
                  </select>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto -mx-2 px-2">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 pr-3 font-medium">{t('weeklyDistrictCol')}</th>
                    <th className="py-2.5 px-3 font-medium">{t('weeklyPeakDayCol')}</th>
                    <th className="py-2.5 px-3 font-medium">{t('weeklyKpiTotalRain')}</th>
                    <th className="py-2.5 px-3 font-medium hidden sm:table-cell">
                      {t('weeklyKpiPeakWind')}
                    </th>
                    <th className="py-2.5 px-3 font-medium hidden md:table-cell">
                      {t('weeklyKpiTempRange')}
                    </th>
                    <th className="py-2.5 pl-3 font-medium text-right">{t('weeklyOutlookCol')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {matrixRows.map(({ dist, fc }) => {
                    const isActive = dist.id === selectedDistrict.id;
                    const risk = fc?.peakRiskLevel || 'normal';
                    const riskMeta = SEVERITY_METADATA[risk] || SEVERITY_METADATA.normal;
                    const rainTotal = fc?.weeklyRainTotalMm ?? 0;
                    const barPct = Math.min(100, Math.round((rainTotal / maxMatrixRain) * 100));
                    const minT = fc?.days.length
                      ? Math.min(...fc.days.map((d) => d.tempMinC))
                      : null;
                    const maxT = fc?.days.length
                      ? Math.max(...fc.days.map((d) => d.tempMaxC))
                      : null;

                    return (
                      <tr
                        key={dist.id}
                        onClick={() => {
                          onSelectDistrict(dist.id);
                          setSelectedDayIdx(0);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isActive
                            ? 'bg-cyan-500/10 hover:bg-cyan-500/15'
                            : 'hover:bg-slate-800/35'
                        }`}
                      >
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-slate-100 flex items-center gap-1.5">
                            {isActive && (
                              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 shrink-0" />
                            )}
                            <span>{districtName(dist.id, dist.name)}</span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {provinceName(dist.provinceId, dist.provinceName)} · {dist.riverBasin}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                          {fc ? formatShortDate(fc.peakRainDayIso, lang) : '—'}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono font-semibold text-cyan-300 tabular-nums w-16">
                              {rainTotal.toFixed(1)} mm
                            </span>
                            <div className="hidden sm:block w-24 h-1.5 rounded-full bg-slate-900 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-300"
                                style={{ width: `${Math.max(4, barPct)}%` }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums hidden sm:table-cell">
                          {fc ? `${fc.peakWindGustKmh.toFixed(0)} km/h` : '—'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums hidden md:table-cell">
                          {minT !== null && maxT !== null
                            ? `${minT.toFixed(0)}° – ${maxT.toFixed(0)}°C`
                            : '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium border ${riskMeta.bgClass} ${riskMeta.textClass} ${riskMeta.borderClass}`}
                          >
                            {severityLabel(risk)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Model Provenance & Official Agency Disclaimer */}
          <div className="px-4 py-2.5 rounded-lg bg-[#060D1A]/80 border border-slate-800/80 text-[11px] text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>{t('weeklyDisclaimer')}</span>
            <span className="font-mono text-cyan-400 shrink-0">{forecastPayload?.source}</span>
          </div>
        </>
      )}
    </div>
  );
};
