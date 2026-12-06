import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bot,
  Calculator,
  CheckCircle2,
  Clock,
  CloudLightning,
  Droplets,
  ExternalLink,
  GitCompare,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Save,
  SlidersHorizontal,
  Thermometer,
  Trash2,
  Waves,
  Wind,
} from 'lucide-react';
import { HAZARD_METADATA, SEVERITY_METADATA } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import { generateScenarioBrief } from '../lib/apiClient';
import { loadUserSimulationRuns, saveSimulationRun } from '../lib/firestoreService';
import {
  fetchSriLankaGeodata,
  GeoBoundaryFeature,
  GEOBOUNDARIES_PROVENANCE,
  geoGeometryToFittedSvgPath,
  normalizeDistrictGeoId,
} from '../lib/geoBoundaries';
import {
  buildComparedScenarioFromSavedRun,
  ComparedScenario,
  computeIllustrativeScenario,
  deriveLiveScenarioPreset,
  HAZARD_SCENARIO_DEFAULTS,
  LiveHorizonMode,
  ScenarioParameters,
} from '../lib/impactModel';
import {
  DistrictRecord,
  GeminiScenarioBriefResponse,
  HazardObservationRecord,
  HazardType,
  LanguageCode,
  OfficialAlertRecord,
  SimulationRunRecord,
  WeeklyForecastPayload,
} from '../types/disaster';

interface ImpactSimulatorProps {
  user: User | null;
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  observations: HazardObservationRecord[];
  selectedDistrictId: string;
  onSelectDistrict: (id: string) => void;
  onRequireSignIn: () => void;
  weeklyForecastPayload?: WeeklyForecastPayload | null;
  isRealtimeLive?: boolean;
  realtimeLoading?: boolean;
  realtimeUpdatedAtIso?: string;
  onRefreshRealtime?: () => void;
}

function deriveParametersFromAlert(
  alert: OfficialAlertRecord,
  district: DistrictRecord | undefined
): { intensity: number; saturation: number; mitigation: number; leadHours: number } {
  const cfg = HAZARD_SCENARIO_DEFAULTS[alert.hazardType] || HAZARD_SCENARIO_DEFAULTS.flood;
  const presetIndex =
    alert.severity === 'critical'
      ? 2
      : alert.severity === 'warning' || alert.severity === 'watch'
      ? 1
      : 0;
  const basePreset = cfg.presets[presetIndex] || cfg.presets[0];

  let intensity = basePreset.intensity;
  if (district) {
    if (
      (alert.hazardType === 'flood' ||
        alert.hazardType === 'landslide' ||
        alert.hazardType === 'extreme_rainfall') &&
      district.rainfall24hMm > 0
    ) {
      intensity = Math.min(cfg.max, Math.max(basePreset.intensity, district.rainfall24hMm));
    } else if (alert.hazardType === 'cyclone' && district.windGustKmh > 0) {
      intensity = Math.min(cfg.max, Math.max(basePreset.intensity, district.windGustKmh + 25));
    }
  }

  const saturation = district
    ? Math.min(100, Math.max(basePreset.saturation, district.soilSaturationPct))
    : basePreset.saturation;

  return {
    intensity,
    saturation,
    mitigation: basePreset.mitigation,
    leadHours: basePreset.leadHours,
  };
}

export const ImpactSimulator: React.FC<ImpactSimulatorProps> = ({
  user,
  districts,
  alerts,
  observations,
  selectedDistrictId,
  onSelectDistrict,
  onRequireSignIn,
  weeklyForecastPayload,
  isRealtimeLive = false,
  realtimeLoading = false,
  realtimeUpdatedAtIso,
  onRefreshRealtime,
}) => {
  const { lang, t, districtName, provinceName, hazardLabel, severityLabel } = useLanguage();

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.id === selectedDistrictId) || districts[0],
    [districts, selectedDistrictId]
  );

  const districtWeeklyForecast = useMemo(
    () =>
      weeklyForecastPayload?.districts.find((fc) => fc.districtId === selectedDistrict.id) ||
      null,
    [weeklyForecastPayload, selectedDistrict.id]
  );

  const [horizonMode, setHorizonMode] = useState<LiveHorizonMode>('live_now');
  const [isCustomAdjusted, setIsCustomAdjusted] = useState<boolean>(false);
  const [hazardType, setHazardType] = useState<HazardType>(
    selectedDistrict.primaryHazard || 'flood'
  );
  const [intensityInput, setIntensityInput] = useState<number>(selectedDistrict.rainfall24hMm);
  const [saturationInput, setSaturationInput] = useState<number>(selectedDistrict.soilSaturationPct);
  const [mitigationInput, setMitigationInput] = useState<number>(25);
  const [leadTimeHours, setLeadTimeHours] = useState<number>(2);
  const [scenarioLabel, setScenarioLabel] = useState<string>('');
  const [briefLanguage, setBriefLanguage] = useState<LanguageCode>(lang);
  const [warningsScope, setWarningsScope] = useState<'all' | 'district'>('all');
  const [activeAlertBannerId, setActiveAlertBannerId] = useState<string | null>(null);

  useEffect(() => {
    setBriefLanguage(lang);
  }, [lang]);

  const [geoFeaturesById, setGeoFeaturesById] = useState<Record<string, GeoBoundaryFeature>>({});
  const [geoLoadError, setGeoLoadError] = useState<string | null>(null);

  const [comparedScenarios, setComparedScenarios] = useState<ComparedScenario[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedRuns, setSavedRuns] = useState<SimulationRunRecord[]>([]);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [aiBrief, setAiBrief] = useState<GeminiScenarioBriefResponse | null>(null);

  // Track last calibrated signature so incoming real-time updates keep live modes synchronized
  const lastDistrictIdRef = useRef<string>(selectedDistrict.id);

  const applyLiveCalibration = useCallback(
    (
      targetDist: DistrictRecord,
      targetForecast: typeof districtWeeklyForecast,
      mode: LiveHorizonMode,
      hazardOverride?: HazardType
    ) => {
      const cal = deriveLiveScenarioPreset(targetDist, targetForecast, mode, hazardOverride);
      setHazardType(cal.hazardType);
      setIntensityInput(cal.intensityInput);
      setSaturationInput(cal.saturationInput);
      setMitigationInput(cal.mitigationInput);
      setLeadTimeHours(cal.leadTimeHours);
      setScenarioLabel(cal.label);
      setHorizonMode(mode);
      setIsCustomAdjusted(false);
      setActiveAlertBannerId(null);
    },
    []
  );

  // Sync automatically with real-time telemetry / 7-day forecast whenever district or live payload updates
  useEffect(() => {
    const districtChanged = lastDistrictIdRef.current !== selectedDistrict.id;
    if (districtChanged) {
      lastDistrictIdRef.current = selectedDistrict.id;
      applyLiveCalibration(selectedDistrict, districtWeeklyForecast, horizonMode);
      setAiBrief(null);
      return;
    }
    if (!isCustomAdjusted && !activeAlertBannerId) {
      applyLiveCalibration(selectedDistrict, districtWeeklyForecast, horizonMode, hazardType);
    }
  }, [
    selectedDistrict,
    districtWeeklyForecast,
    horizonMode,
    hazardType,
    isCustomAdjusted,
    activeAlertBannerId,
    applyLiveCalibration,
  ]);

  const activeAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'active'),
    [alerts]
  );

  const districtActiveAlerts = useMemo(
    () => activeAlerts.filter((a) => a.districtId === selectedDistrict.id),
    [activeAlerts, selectedDistrict.id]
  );

  const displayedAlerts = useMemo(() => {
    if (warningsScope === 'district') return districtActiveAlerts;
    return [
      ...districtActiveAlerts,
      ...activeAlerts.filter((a) => a.districtId !== selectedDistrict.id),
    ];
  }, [warningsScope, districtActiveAlerts, activeAlerts, selectedDistrict.id]);

  // Load real ADM2 district polygons once for transparent geospatial exposure rendering
  useEffect(() => {
    let active = true;
    fetchSriLankaGeodata()
      .then(({ districtsGeo }) => {
        if (!active) return;
        const indexed: Record<string, GeoBoundaryFeature> = {};
        districtsGeo.features.forEach((f) => {
          indexed[normalizeDistrictGeoId(f.properties.shapeName)] = f;
        });
        setGeoFeaturesById(indexed);
        setGeoLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setGeoLoadError(err instanceof Error ? err.message : 'Unable to load boundary GeoJSON.');
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user) {
      setSavedRuns([]);
      return;
    }
    loadUserSimulationRuns(user)
      .then(setSavedRuns)
      .catch((err) => console.error('Failed to load simulation runs:', err));
  }, [user]);

  const currentParams: ScenarioParameters = useMemo(
    () => ({
      districtId: selectedDistrict.id,
      hazardType,
      intensityInput,
      saturationInput,
      mitigationInput,
      leadTimeHours,
      label: scenarioLabel.trim() || undefined,
    }),
    [
      selectedDistrict.id,
      hazardType,
      intensityInput,
      saturationInput,
      mitigationInput,
      leadTimeHours,
      scenarioLabel,
    ]
  );

  const result = useMemo(
    () => computeIllustrativeScenario(selectedDistrict, currentParams, observations),
    [selectedDistrict, currentParams, observations]
  );

  const selectedGeoFeature = geoFeaturesById[selectedDistrict.id];
  const districtSvgPath = useMemo(() => {
    if (!selectedGeoFeature) return '';
    return geoGeometryToFittedSvgPath(selectedGeoFeature.geometry, 220, 128, 12);
  }, [selectedGeoFeature]);

  // Build real-time multi-horizon comparison rows for the selected district
  const buildLiveHorizonsForDistrict = useCallback(
    (targetDist: DistrictRecord, targetFc: typeof districtWeeklyForecast, hazard: HazardType) => {
      const modes: LiveHorizonMode[] = [
        'live_now',
        'forecast_24h',
        'forecast_7d_peak',
        'live_surge',
      ];
      return modes.map((mode, idx) => {
        const cal = deriveLiveScenarioPreset(targetDist, targetFc, mode, hazard);
        const params: ScenarioParameters = {
          districtId: targetDist.id,
          hazardType: cal.hazardType,
          intensityInput: cal.intensityInput,
          saturationInput: cal.saturationInput,
          mitigationInput: cal.mitigationInput,
          leadTimeHours: cal.leadTimeHours,
          label: cal.label,
        };
        return {
          id: `live_${targetDist.id}_${mode}_${Date.now()}_${idx}`,
          label: cal.label,
          districtId: targetDist.id,
          districtName: targetDist.name,
          provinceName: targetDist.provinceName,
          params,
          result: computeIllustrativeScenario(targetDist, params, observations),
          source: 'preset' as const,
          createdAtIso: new Date().toISOString(),
        };
      });
    },
    [observations]
  );

  // Seed initial real-time horizons on first load or when live telemetry first hydrates
  const hasHydratedLiveComparisonRef = useRef(false);
  useEffect(() => {
    if (!selectedDistrict) return;
    if (
      comparedScenarios.length === 0 ||
      (isRealtimeLive && !hasHydratedLiveComparisonRef.current)
    ) {
      if (isRealtimeLive) hasHydratedLiveComparisonRef.current = true;
      setComparedScenarios(
        buildLiveHorizonsForDistrict(
          selectedDistrict,
          districtWeeklyForecast,
          selectedDistrict.primaryHazard || hazardType
        )
      );
    }
  }, [
    selectedDistrict,
    districtWeeklyForecast,
    isRealtimeLive,
    hazardType,
    comparedScenarios.length,
    buildLiveHorizonsForDistrict,
  ]);

  const handleHazardChange = (nextHazard: HazardType) => {
    setAiBrief(null);
    applyLiveCalibration(selectedDistrict, districtWeeklyForecast, horizonMode, nextHazard);
  };

  const handleSelectHorizon = (mode: LiveHorizonMode) => {
    setAiBrief(null);
    applyLiveCalibration(selectedDistrict, districtWeeklyForecast, mode, hazardType);
  };

  const handleApplyPreset = (preset: {
    name: string;
    intensity: number;
    saturation: number;
    mitigation: number;
    leadHours: number;
  }) => {
    setIntensityInput(preset.intensity);
    setSaturationInput(preset.saturation);
    setMitigationInput(preset.mitigation);
    setLeadTimeHours(preset.leadHours);
    setScenarioLabel(preset.name);
    setIsCustomAdjusted(true);
    setActiveAlertBannerId(null);
    setAiBrief(null);
  };

  const handleAddCurrentToCompare = () => {
    const defaultLabel = `${HAZARD_METADATA[hazardType].shortLabel} (${intensityInput}${result.intensityConfig.unit})`;
    const label = scenarioLabel.trim() || defaultLabel;
    const item: ComparedScenario = {
      id: `cmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label,
      districtId: selectedDistrict.id,
      districtName: selectedDistrict.name,
      provinceName: selectedDistrict.provinceName,
      params: { ...currentParams, label },
      result,
      source: 'staged',
      createdAtIso: new Date().toISOString(),
    };
    setComparedScenarios((prev) => [item, ...prev].slice(0, 6));
  };

  const handleLoadLiveHorizonsComparison = () => {
    setComparedScenarios(
      buildLiveHorizonsForDistrict(selectedDistrict, districtWeeklyForecast, hazardType)
    );
  };

  const handleLoadCompared = (item: ComparedScenario) => {
    onSelectDistrict(item.districtId);
    setHazardType(item.params.hazardType);
    setIntensityInput(item.params.intensityInput);
    setSaturationInput(item.params.saturationInput);
    setMitigationInput(item.params.mitigationInput);
    setLeadTimeHours(item.params.leadTimeHours);
    setScenarioLabel(item.label);
    setIsCustomAdjusted(true);
    setAiBrief(null);
  };

  const handleSaveRun = async () => {
    if (!user) {
      onRequireSignIn();
      return;
    }
    setSaving(true);
    setSaveMessage(null);
    setBriefError(null);
    try {
      const saved = await saveSimulationRun(user, {
        districtId: selectedDistrict.id,
        hazardType,
        intensityInput,
        saturationInput,
        mitigationInput,
        computedImpactScore: result.centralImpactScore,
        estimatedAffectedPop: result.estimatedAffectedPop,
      });
      setSavedRuns((prev) => [saved, ...prev].slice(0, 10));
      setSaveMessage('Real-time impact simulation run saved to Firestore.');
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Unable to save simulation run.');
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateBrief = async () => {
    setBriefLoading(true);
    setBriefError(null);
    try {
      const res = await generateScenarioBrief({
        districtName: selectedDistrict.name,
        provinceName: selectedDistrict.provinceName,
        hazardType: HAZARD_METADATA[hazardType].label,
        language: briefLanguage,
        parameters: {
          simulationHorizon: horizonMode,
          isLiveCalibrated: !isCustomAdjusted,
          intensity: `${intensityInput} ${result.intensityConfig.unit}`,
          antecedentSaturationPct: saturationInput,
          mitigationReadinessPct: mitigationInput,
          earlyWarningLeadHours: leadTimeHours,
          liveRainfall24hMm: selectedDistrict.rainfall24hMm,
          liveWindGustKmh: selectedDistrict.windGustKmh,
          liveRiverDischargeM3s: selectedDistrict.riverDischargeM3s ?? 'N/A',
          uncertaintyBand: `${result.lowImpactScore}–${result.highImpactScore} (±${result.uncertaintySpreadPct}%)`,
        },
        computedImpactScore: result.centralImpactScore,
        estimatedAffectedPop: result.estimatedAffectedPop,
        affectedCategories: result.affectedAssets.map((a) => ({
          category: a.category,
          exposurePct: a.centralPct,
          status: a.status,
        })),
      });
      setAiBrief(res);
    } catch (err) {
      setBriefError(err instanceof Error ? err.message : 'Failed to generate Gemini brief.');
    } finally {
      setBriefLoading(false);
    }
  };

  const handleLoadOfficialAlert = (alert: OfficialAlertRecord) => {
    const targetDist = districts.find((d) => d.id === alert.districtId) || selectedDistrict;
    const derived = deriveParametersFromAlert(alert, targetDist);
    onSelectDistrict(targetDist.id);
    setHazardType(alert.hazardType);
    setIntensityInput(derived.intensity);
    setSaturationInput(derived.saturation);
    setMitigationInput(derived.mitigation);
    setLeadTimeHours(derived.leadHours);
    setScenarioLabel(alert.title);
    setActiveAlertBannerId(alert.id);
    setIsCustomAdjusted(true);
    setAiBrief(null);
  };

  const presetsForHazard = HAZARD_SCENARIO_DEFAULTS[hazardType].presets;

  const horizonButtons: Array<{ id: LiveHorizonMode; label: string }> = [
    { id: 'live_now', label: t('simModeLiveNow') },
    { id: 'forecast_24h', label: t('simModeForecast24h') },
    { id: 'forecast_7d_peak', label: t('simModeForecast7dPeak') },
    { id: 'live_surge', label: t('simModeLiveSurge') },
  ];

  return (
    <div className="space-y-6">
      {/* Real-Time Telemetry & Official Agency Provenance Header */}
      <div className="px-4 py-3.5 rounded-xl panel-surface border border-slate-800/90 flex flex-col xl:flex-row xl:items-center justify-between gap-3 text-xs text-slate-300">
        <div className="flex items-start gap-3">
          {isRealtimeLive ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono font-semibold text-emerald-300 shrink-0 mt-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t('liveBadge')}
            </span>
          ) : (
            <Activity className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5">
            <div className="font-semibold text-slate-100">{t('simBannerTitle')}</div>
            <p className="text-slate-400 leading-relaxed">{t('simBannerBody')}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {realtimeUpdatedAtIso && (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-400 whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {t('liveUpdatedAt', {
                time: new Date(realtimeUpdatedAtIso).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
              })}
            </span>
          )}
          {onRefreshRealtime && (
            <button
              type="button"
              onClick={onRefreshRealtime}
              disabled={realtimeLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#060D1A] border border-slate-700 text-[11px] font-medium text-cyan-300 hover:border-cyan-500 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3 h-3 ${realtimeLoading ? 'animate-spin' : ''}`} />
              <span>{realtimeLoading ? t('syncingLive') : t('refreshLive')}</span>
            </button>
          )}
          <a
            href="https://meteo.gov.lk"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 whitespace-nowrap font-medium"
          >
            <span>{t('officialMetPortal')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
          <a
            href="https://www.dmc.gov.lk"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-cyan-300 hover:text-cyan-200 whitespace-nowrap font-medium"
          >
            <span>{t('officialDmcPortal')}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Live District Sensor Feed Strip */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
            <Activity className="w-4 h-4 text-cyan-400" />
            <span>
              {t('simLiveFeedStripTitle')} — {districtName(selectedDistrict.id, selectedDistrict.name)}
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-400">
            {selectedDistrict.isLiveTelemetry ? t('simLiveSyncedNote') : t('baselineTelemetryTag')}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          <div className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Droplets className="w-3.5 h-3.5 text-cyan-400" />
              <span>{t('colRain24h')}</span>
            </div>
            <div className="font-mono font-semibold text-sm text-cyan-300 tabular-nums">
              {selectedDistrict.rainfall24hMm.toFixed(1)} mm
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Layers className="w-3.5 h-3.5 text-amber-400" />
              <span>{t('colSoilSat')}</span>
            </div>
            <div className="font-mono font-semibold text-sm text-amber-300 tabular-nums">
              {selectedDistrict.soilSaturationPct}%
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Wind className="w-3.5 h-3.5 text-sky-400" />
              <span>{t('metricWindGusts')}</span>
            </div>
            <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
              {selectedDistrict.windGustKmh} km/h
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Thermometer className="w-3.5 h-3.5 text-orange-300" />
              <span>{t('metricTempHumidity')}</span>
            </div>
            <div className="font-mono font-semibold text-sm text-slate-100 tabular-nums">
              {selectedDistrict.temperatureC !== undefined
                ? `${selectedDistrict.temperatureC.toFixed(1)}°C`
                : '—'}{' '}
              ·{' '}
              {selectedDistrict.humidityPct !== undefined
                ? `${selectedDistrict.humidityPct}%`
                : '—'}
            </div>
          </div>

          <div className="p-2.5 rounded-lg bg-[#060D1A]/85 border border-slate-800/80 space-y-0.5 col-span-2 sm:col-span-1">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <Waves className="w-3.5 h-3.5 text-emerald-400" />
              <span>{t('metricRiverDischarge')}</span>
            </div>
            <div className="font-mono font-semibold text-sm text-emerald-300 tabular-nums">
              {selectedDistrict.riverDischargeM3s !== undefined
                ? `${selectedDistrict.riverDischargeM3s.toFixed(0)} m³/s`
                : selectedDistrict.riverStageStatus}
            </div>
          </div>
        </div>
      </div>

      {/* Main Real-Time Simulator Studio + Live Results Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: District, Live Horizon Modes, Fine-Tune Sliders & ADM2 Geo Card */}
        <div className="lg:col-span-5 space-y-5">
          <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-display font-bold text-slate-100">
                  {t('simStudioTitle')}
                </h2>
                <p className="text-xs text-slate-400">{t('simStudioSub')}</p>
              </div>
              <SlidersHorizontal className="w-5 h-5 text-cyan-400 shrink-0" />
            </div>

            {/* 4 Real-Time Horizon Simulators */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-400">
                  {isCustomAdjusted ? t('simManualOverrideBadge') : t('simLiveSyncedNote')}
                </span>
                {isCustomAdjusted && (
                  <button
                    type="button"
                    onClick={() => handleSelectHorizon(horizonMode)}
                    className="text-[11px] text-cyan-300 hover:underline font-medium cursor-pointer"
                  >
                    {t('simSyncLiveBtn')}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-1.5">
                {horizonButtons.map((btn) => {
                  const isActive = !isCustomAdjusted && horizonMode === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      onClick={() => handleSelectHorizon(btn.id)}
                      className={`px-3 py-2 rounded-lg text-xs font-medium border transition-all cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-cyan-500 text-slate-950 font-semibold border-cyan-400 shadow-[0_2px_12px_-3px_rgba(34,211,238,0.45)]'
                          : 'bg-[#060D1A] border-slate-800 text-slate-200 hover:border-cyan-500/50'
                      }`}
                    >
                      {btn.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* District & Disaster Type Selectors */}
            <div className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="sim-district" className="text-xs font-medium text-slate-300">
                  {t('targetDistrict')}
                </label>
                <select
                  id="sim-district"
                  value={selectedDistrict.id}
                  onChange={(e) => {
                    onSelectDistrict(e.target.value);
                    setIsCustomAdjusted(false);
                    setActiveAlertBannerId(null);
                    setAiBrief(null);
                  }}
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  {districts.map((d) => (
                    <option key={d.id} value={d.id}>
                      {districtName(d.id, d.name)} ({provinceName(d.provinceId, d.provinceName)}) —{' '}
                      {d.populationEstimate.toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="sim-hazard" className="text-xs font-medium text-slate-300">
                  {t('disasterScenarioType')}
                </label>
                <select
                  id="sim-hazard"
                  value={hazardType}
                  onChange={(e) => handleHazardChange(e.target.value as HazardType)}
                  className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                >
                  {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h) => (
                    <option key={h} value={h}>
                      {hazardLabel(h)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Quick Stress Threshold Presets */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-400">
                  {t('scenarioPresets')}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  {presetsForHazard.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="px-2.5 py-2 rounded-lg bg-[#060D1A] border border-slate-800 hover:border-cyan-500/60 text-left transition-colors cursor-pointer"
                    >
                      <div className="text-[11px] font-medium text-slate-200 truncate">
                        {preset.name}
                      </div>
                      <div className="text-[10px] font-mono text-cyan-400 tabular-nums">
                        {preset.intensity} {result.intensityConfig.unit}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Parameter Adjustment Sliders */}
              <div className="space-y-3 pt-2 border-t border-slate-800/80">
                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{result.intensityConfig.label}</span>
                    <span className="font-mono font-semibold text-cyan-400 tabular-nums">
                      {intensityInput} {result.intensityConfig.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={result.intensityConfig.min}
                    max={result.intensityConfig.max}
                    value={Math.min(
                      result.intensityConfig.max,
                      Math.max(result.intensityConfig.min, intensityInput)
                    )}
                    onChange={(e) => {
                      setIntensityInput(Number(e.target.value));
                      setIsCustomAdjusted(true);
                    }}
                    className="w-full accent-cyan-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{t('antecedentSaturation')}</span>
                    <span className="font-mono font-semibold text-amber-400 tabular-nums">
                      {saturationInput}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={saturationInput}
                    onChange={(e) => {
                      setSaturationInput(Number(e.target.value));
                      setIsCustomAdjusted(true);
                    }}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{t('mitigationReadiness')}</span>
                    <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                      {mitigationInput}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    value={mitigationInput}
                    onChange={(e) => {
                      setMitigationInput(Number(e.target.value));
                      setIsCustomAdjusted(true);
                    }}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-300">{t('leadTimeLabel')}</span>
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      {leadTimeHours} {t('hoursUnit')}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={48}
                    step={2}
                    value={leadTimeHours}
                    onChange={(e) => {
                      setLeadTimeHours(Number(e.target.value));
                      setIsCustomAdjusted(true);
                    }}
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="sim-label" className="text-xs text-slate-400">
                    {t('scenarioLabelOptional')}
                  </label>
                  <input
                    id="sim-label"
                    type="text"
                    maxLength={60}
                    value={scenarioLabel}
                    onChange={(e) => setScenarioLabel(e.target.value)}
                    placeholder={districtName(selectedDistrict.id, selectedDistrict.name)}
                    className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              </div>
            </div>

            {/* Simulator Actions */}
            <div className="space-y-2 pt-3 border-t border-slate-800">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleAddCurrentToCompare}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 font-medium text-xs hover:border-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 text-cyan-400" />
                  {t('addToCompare')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveRun}
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-100 font-medium text-xs hover:border-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 text-cyan-400" />
                  )}
                  {t('saveRun')}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Brief Language"
                  value={briefLanguage}
                  onChange={(e) => setBriefLanguage(e.target.value as LanguageCode)}
                  className="bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
                >
                  <option value="en">EN</option>
                  <option value="si">සිංහල</option>
                  <option value="ta">தமிழ்</option>
                </select>
                <button
                  type="button"
                  onClick={handleGenerateBrief}
                  disabled={briefLoading}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {briefLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Bot className="w-3.5 h-3.5" />
                  )}
                  {t('generateScenarioBrief')}
                </button>
              </div>
            </div>

            {saveMessage && (
              <div className="flex items-center gap-2 text-xs text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                <span>{saveMessage}</span>
              </div>
            )}
          </div>

          {/* Transparent Geospatial & Exposure Data Card (Real ADM2 Boundary SVG) */}
          <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Layers className="w-4 h-4 text-cyan-400" />
                <span>{t('transparentGeoInputs')}</span>
              </div>
              <span className="text-[11px] font-mono text-cyan-400">
                {selectedGeoFeature?.properties.shapeISO || selectedDistrict.code}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
              <div className="sm:col-span-5 bg-[#060D1A] border border-slate-800 rounded-lg p-2 flex items-center justify-center h-32">
                {geoLoadError ? (
                  <span className="text-[11px] text-amber-300 text-center px-2">
                    Boundary GeoJSON unavailable
                  </span>
                ) : districtSvgPath ? (
                  <motion.svg
                    key={selectedDistrict.id}
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    viewBox="0 0 220 128"
                    className="w-full h-full"
                  >
                    <path
                      d={districtSvgPath}
                      fill={HAZARD_METADATA[hazardType].colorHex}
                      fillOpacity={0.28}
                      stroke="#22D3EE"
                      strokeWidth="1.8"
                    />
                  </motion.svg>
                ) : (
                  <span className="text-[11px] text-slate-500">Loading ADM2 polygon...</span>
                )}
              </div>

              <div className="sm:col-span-7 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-100">
                  {districtName(selectedDistrict.id, selectedDistrict.name)} {t('districtSuffix')} ·{' '}
                  {provinceName(selectedDistrict.provinceId, selectedDistrict.provinceName)}
                </div>
                <div className="text-[11px] text-slate-400">{selectedDistrict.riverBasin}</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px]">
                  <span className="text-slate-400">{t('censusBaseline')}</span>
                  <span className="font-mono text-slate-200 tabular-nums text-right">
                    {selectedDistrict.populationEstimate.toLocaleString()}
                  </span>
                  <span className="text-slate-400">{t('hazardWeight')}</span>
                  <span className="font-mono text-cyan-300 tabular-nums text-right">
                    {result.geospatialBaseline.districtWeight} / 100
                  </span>
                  <span className="text-slate-400">{t('geeIndexInput')}</span>
                  <span className="font-mono text-amber-300 tabular-nums text-right">
                    {result.geospatialBaseline.geeHydroSlopeFactor} / 100
                  </span>
                  <span className="text-slate-400">{t('metricStationFeed')}:</span>
                  <span
                    className={`font-mono text-right ${
                      result.geospatialBaseline.hasLiveStationFeed
                        ? 'text-emerald-400'
                        : 'text-amber-300'
                    }`}
                  >
                    {result.geospatialBaseline.hasLiveStationFeed ? t('mapped') : t('baselineOnly')}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
              <span>{GEOBOUNDARIES_PROVENANCE.sourceName}</span>
              <span className="font-mono">
                {t('uncertainty')}: ±{result.uncertaintySpreadPct}%
              </span>
            </div>
          </div>
        </div>

        {/* Right Column: Live Calibrated Output, Uncertainty, Assets, Formula & AI Brief */}
        <div className="lg:col-span-7 space-y-5">
          <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-5">
            {/* Key Live Impact KPI Band */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-800">
              <div>
                <div className="text-xs text-slate-400">{t('impactIndexTitle')}</div>
                <div className="text-3xl font-display font-bold text-cyan-400 tabular-nums mt-1">
                  {result.centralImpactScore}{' '}
                  <span className="text-sm font-normal text-slate-400">/ 100</span>
                </div>
                <div className="text-[11px] font-mono text-amber-300 tabular-nums">
                  {t('uncertaintyRange')}: {result.lowImpactScore}–{result.highImpactScore} (±
                  {result.uncertaintySpreadPct}%)
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">{t('exposureBandTitle')}</div>
                <div className="text-3xl font-display font-bold text-amber-400 tabular-nums mt-1">
                  ~{result.estimatedAffectedPop.toLocaleString()}
                </div>
                <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {result.lowAffectedPop.toLocaleString()} –{' '}
                  {result.highAffectedPop.toLocaleString()} {t('residentsUnit')}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">{t('reliefScaleTitle')}</div>
                <div className="text-3xl font-display font-bold text-slate-100 tabular-nums mt-1">
                  {result.estimatedHouseholdsDisplaced.toLocaleString()}
                  <span className="text-xs font-normal text-slate-400 ml-1">hh</span>
                </div>
                <div className="text-[11px] text-slate-400 tabular-nums">
                  {t('reliefCentersNeeded', { count: result.estimatedReliefCentersNeeded })}
                </div>
              </div>
            </div>

            {/* Explainable Formula Breakdown */}
            <div className="p-3.5 rounded-lg bg-[#060D1A] border border-slate-800 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-200">
                <span className="inline-flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-cyan-400" />
                  {t('explainableEquation')}
                </span>
                <span className="text-[11px] font-mono text-emerald-300">
                  {result.geospatialBaseline.stationSummary}
                </span>
              </div>
              <div className="font-mono text-[11px] text-cyan-300 leading-relaxed tabular-nums">
                {result.formulaSteps}
              </div>
            </div>

            {/* Affected Asset Categories with Low–High Uncertainty Ranges */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  {t('affectedAssetCategories')}
                </h3>
                <span className="text-[11px] text-slate-400">{t('centralWithBand')}</span>
              </div>
              <div className="space-y-3">
                {result.affectedAssets.map((asset) => (
                  <div key={asset.category} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="text-slate-100 font-medium">{asset.category}</span>
                        <span className="text-slate-500 text-[11px] ml-2">
                          {asset.localContextNote}
                        </span>
                      </div>
                      <span className="font-mono text-slate-300 tabular-nums text-[11px]">
                        {asset.centralPct}% ({asset.lowPct}–{asset.highPct}%) · {asset.status}
                      </span>
                    </div>
                    <div className="relative h-2.5 bg-[#060D1A] border border-slate-800 rounded-sm overflow-hidden">
                      <div
                        className="absolute top-0 bottom-0 opacity-30"
                        style={{
                          left: `${asset.lowPct}%`,
                          width: `${Math.max(2, asset.highPct - asset.lowPct)}%`,
                          backgroundColor: '#E2E8F0',
                        }}
                      />
                      <div
                        className="h-full transition-all duration-300"
                        style={{
                          width: `${asset.centralPct}%`,
                          backgroundColor:
                            asset.centralPct >= 65
                              ? '#EF4444'
                              : asset.centralPct >= 38
                              ? '#F59E0B'
                              : '#06B6D4',
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Assumptions & Uncertainty Drivers */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-800 text-xs">
              <div className="space-y-1.5">
                <div className="font-semibold text-slate-200">{t('modelAssumptions')}</div>
                <ul className="list-disc list-inside space-y-1 text-slate-400">
                  {result.assumptions.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5">
                <div className="font-semibold text-amber-300">{t('uncertaintyDrivers')}</div>
                <ul className="list-disc list-inside space-y-1 text-slate-400">
                  {result.uncertaintyDrivers.map((item, idx) => (
                    <li key={idx} className="leading-relaxed">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          {/* Gemini Live Operational Brief */}
          {briefError && (
            <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              {briefError}
            </div>
          )}

          <AnimatePresence>
            {aiBrief && (
              <motion.div
                key={`brief-${aiBrief.generatedAt}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="bg-[#0B1629] border border-cyan-500/30 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-cyan-400">
                      {t('geminiScenarioBriefTitle')}
                    </span>
                    <span className="px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-[10px] font-mono uppercase text-cyan-300">
                      {t('confidence')}: {aiBrief.confidenceLevel}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {aiBrief.model} · {new Date(aiBrief.generatedAt).toLocaleTimeString()}
                  </span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-line">
                  {aiBrief.executiveSummary}
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-800 text-xs">
                  <div>
                    <div className="font-semibold text-amber-300 mb-1">
                      {t('criticalBottlenecks')}
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-slate-300">
                      {aiBrief.criticalBottlenecks.map((b, idx) => (
                        <li key={idx}>{b}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <div className="font-semibold text-emerald-300 mb-1">
                      {t('preparednessPriorities')}
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-slate-300">
                      {aiBrief.preparednessActions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1 text-xs">
                  <div className="font-semibold text-amber-300">
                    {t('confidenceRationaleLimitations')}
                  </div>
                  {aiBrief.confidenceRationale && (
                    <p className="text-slate-300">{aiBrief.confidenceRationale}</p>
                  )}
                  {aiBrief.modelingLimitations.length > 0 && (
                    <ul className="list-disc list-inside space-y-0.5 text-amber-100/80">
                      {aiBrief.modelingLimitations.map((lim, idx) => (
                        <li key={idx}>{lim}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {aiBrief.sourceReferences && aiBrief.sourceReferences.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800 text-[11px]">
                    {aiBrief.sourceReferences.map((ref, idx) => (
                      <a
                        key={idx}
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#060D1A] border border-slate-800 text-cyan-300 hover:border-cyan-500/50"
                      >
                        <span>{ref.agency}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Live Official Weather Warnings & Advisories (One-Click Live Calibration) */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CloudLightning className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-display font-bold text-slate-100">
                {t('simOfficialWarningsTitle')}
              </h3>
              <p className="text-xs text-slate-400">{t('simOfficialWarningsSub')}</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-[#060D1A] border border-slate-800 rounded-lg self-start md:self-auto">
            <button
              type="button"
              onClick={() => setWarningsScope('district')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                warningsScope === 'district'
                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t('simThisDistrictFilter', { count: districtActiveAlerts.length })}
            </button>
            <button
              type="button"
              onClick={() => setWarningsScope('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                warningsScope === 'all'
                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {t('simAllActiveFilter', { count: activeAlerts.length })}
            </button>
          </div>
        </div>

        {displayedAlerts.length === 0 ? (
          <div className="p-4 rounded-lg bg-[#060D1A] border border-slate-800 text-xs text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              {t('noDistrictOfficialWarnings', {
                district: districtName(selectedDistrict.id, selectedDistrict.name),
              })}
            </span>
            {activeAlerts.length > 0 && (
              <button
                type="button"
                onClick={() => setWarningsScope('all')}
                className="text-cyan-400 hover:underline font-medium self-start sm:self-auto cursor-pointer whitespace-nowrap"
              >
                {t('simAllActiveFilter', { count: activeAlerts.length })}
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {displayedAlerts.map((alert) => {
              const sev = SEVERITY_METADATA[alert.severity] || SEVERITY_METADATA.advisory;
              const isLoaded = activeAlertBannerId === alert.id;
              return (
                <div
                  key={alert.id}
                  className={`p-3.5 rounded-lg bg-[#060D1A] border surface-interactive flex flex-col justify-between gap-3 ${
                    isLoaded
                      ? 'border-cyan-500/70 ring-1 ring-cyan-500/30'
                      : 'border-slate-800 hover:border-cyan-500/40'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded border font-medium ${sev.bgClass} ${sev.borderClass} ${sev.textClass}`}
                        >
                          {severityLabel(alert.severity)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                            alert.isDemoRecord
                              ? 'bg-slate-800 border-slate-700 text-slate-400'
                              : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          }`}
                        >
                          {alert.isDemoRecord ? t('demoReference') : t('officialBadge')}
                        </span>
                      </div>
                      <span className="font-mono text-slate-400">
                        {alert.isNationalScope
                          ? t('nationalAdvisoryScope')
                          : districtName(alert.districtId)}{' '}
                        · {hazardLabel(alert.hazardType, true)}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-100 leading-snug">
                      {alert.title}
                    </div>
                    <p className="text-[11px] text-slate-400 line-clamp-2 leading-relaxed">
                      {alert.officialInstructions}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    <a
                      href={alert.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:text-cyan-300 truncate"
                      title={alert.issuingAgency}
                    >
                      <span className="truncate">
                        {alert.sourceUrl.endsWith('.pdf') ? t('openOfficialPdf') : alert.issuingAgency}
                      </span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleLoadOfficialAlert(alert)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-500 text-slate-950 font-semibold text-[11px] hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Play className="w-3 h-3" />
                      {t('simulateThisWarning')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Multi-Horizon Live Comparison Matrix */}
      <div className="panel-surface border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <GitCompare className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-100">
                {t('comparisonMatrixTitle', { count: comparedScenarios.length })}
              </h3>
              <p className="text-xs text-slate-400">{t('comparisonMatrixSub')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleLoadLiveHorizonsComparison}
              className="px-3 py-1.5 rounded-lg bg-[#060D1A] border border-slate-700 hover:border-cyan-400 text-xs font-medium text-cyan-300 cursor-pointer whitespace-nowrap"
            >
              {t('simMultiHorizonBtn', {
                district: districtName(selectedDistrict.id, selectedDistrict.name),
              })}
            </button>
            <button
              type="button"
              onClick={handleAddCurrentToCompare}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {t('pinCurrent')}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#0F1D35] border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 px-4">{t('colScenarioDistrict')}</th>
                <th className="py-2.5 px-4">{t('colHazardParams')}</th>
                <th className="py-2.5 px-4">{t('colImpactUncertainty')}</th>
                <th className="py-2.5 px-4 text-right">{t('colExposureBand')}</th>
                <th className="py-2.5 px-4">{t('colTopStressedAsset')}</th>
                <th className="py-2.5 px-4 text-right">{t('colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {comparedScenarios.map((item) => (
                <tr key={item.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-100">{item.label}</div>
                    <div className="text-[11px] text-slate-400">
                      {districtName(item.districtId, item.districtName)} · {item.provinceName}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-300">
                    <div>{hazardLabel(item.params.hazardType, true)}</div>
                    <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                      {item.params.intensityInput} {item.result.intensityConfig.unit} ·{' '}
                      {item.params.saturationInput}% · {item.params.mitigationInput}% ·{' '}
                      {item.params.leadTimeHours}h
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-semibold text-cyan-400 tabular-nums w-10">
                        {item.result.centralImpactScore}
                      </span>
                      <div className="w-28 h-2 bg-[#060D1A] border border-slate-800 rounded-sm overflow-hidden">
                        <div
                          className="h-full"
                          style={{
                            width: `${item.result.centralImpactScore}%`,
                            backgroundColor:
                              item.result.centralImpactScore >= 65
                                ? '#EF4444'
                                : item.result.centralImpactScore >= 40
                                ? '#F59E0B'
                                : '#06B6D4',
                          }}
                        />
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-amber-300/90 tabular-nums">
                      {item.result.lowImpactScore}–{item.result.highImpactScore} (±
                      {item.result.uncertaintySpreadPct}%)
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <div className="text-slate-100">
                      ~{item.result.estimatedAffectedPop.toLocaleString()}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {item.result.lowAffectedPop.toLocaleString()}–
                      {item.result.highAffectedPop.toLocaleString()}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-300">{item.result.topStressedAsset}</td>
                  <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => handleLoadCompared(item)}
                      className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                    >
                      {t('loadBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setComparedScenarios((prev) => prev.filter((x) => x.id !== item.id))
                      }
                      className="text-slate-400 hover:text-red-400 cursor-pointer"
                      aria-label={`Remove ${item.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5 inline" />
                    </button>
                  </td>
                </tr>
              ))}
              {comparedScenarios.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Click &ldquo;{t('pinCurrent')}&rdquo;
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Saved Firestore Runs */}
      {savedRuns.length > 0 && (
        <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-200">
              {t('savedRunsTitle', { count: savedRuns.length })}
            </div>
          </div>
          <div className="divide-y divide-slate-800/70 text-xs">
            {savedRuns.slice(0, 6).map((run) => (
              <div
                key={run.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div>
                  <span className="font-medium text-slate-200">
                    {districtName(run.districtId)} · {hazardLabel(run.hazardType, true)}
                  </span>
                  <span className="text-slate-500 ml-2 font-mono text-[11px]">
                    {new Date(run.createdAtIso).toLocaleString()}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-cyan-400 tabular-nums">
                    {run.computedImpactScore} · ~{run.estimatedAffectedPop.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const built = buildComparedScenarioFromSavedRun(
                        run,
                        districts,
                        observations
                      );
                      if (built) {
                        setComparedScenarios((prev) =>
                          [built, ...prev.filter((x) => x.id !== built.id)].slice(0, 6)
                        );
                      }
                    }}
                    className="px-2 py-1 rounded bg-[#060D1A] border border-slate-700 hover:border-cyan-400 text-[11px] text-cyan-300 cursor-pointer"
                  >
                    {t('compareBtn')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
