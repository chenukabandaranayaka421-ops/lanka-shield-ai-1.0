import {
  DistrictRecord,
  DistrictWeeklyForecast,
  HazardObservationRecord,
  HazardType,
  SimulationRunRecord,
} from '../types/disaster';

export type LiveHorizonMode = 'live_now' | 'forecast_24h' | 'forecast_7d_peak' | 'live_surge';

export interface LiveHorizonCalibration {
  mode: LiveHorizonMode;
  hazardType: HazardType;
  intensityInput: number;
  saturationInput: number;
  mitigationInput: number;
  leadTimeHours: number;
  label: string;
  targetDateIso?: string;
}

export interface ScenarioParameters {
  districtId: string;
  hazardType: HazardType;
  intensityInput: number;
  saturationInput: number;
  mitigationInput: number;
  leadTimeHours: number;
  label?: string;
}

export interface AssetExposureEstimate {
  category: string;
  centralPct: number;
  lowPct: number;
  highPct: number;
  status: string;
  localContextNote: string;
}

export interface IllustrativeScenarioResult {
  intensityConfig: {
    label: string;
    min: number;
    max: number;
    unit: string;
    normMax: number;
  };
  geospatialBaseline: {
    districtWeight: number;
    geeHydroSlopeFactor: number;
    hasLiveStationFeed: boolean;
    stationSummary: string;
  };
  intensityNorm: number;
  mitigationMultiplier: number;
  leadTimeCredit: number;
  centralImpactScore: number;
  lowImpactScore: number;
  highImpactScore: number;
  uncertaintySpreadPct: number;
  estimatedAffectedPop: number;
  lowAffectedPop: number;
  highAffectedPop: number;
  estimatedHouseholdsDisplaced: number;
  estimatedReliefCentersNeeded: number;
  affectedAssets: AssetExposureEstimate[];
  topStressedAsset: string;
  formulaSteps: string;
  assumptions: string[];
  uncertaintyDrivers: string[];
}

export interface ComparedScenario {
  id: string;
  label: string;
  districtId: string;
  districtName: string;
  provinceName: string;
  params: ScenarioParameters;
  result: IllustrativeScenarioResult;
  source: 'staged' | 'saved_firestore' | 'preset';
  createdAtIso: string;
}

export const HAZARD_SCENARIO_DEFAULTS: Record<
  HazardType,
  {
    label: string;
    min: number;
    max: number;
    defaultVal: number;
    unit: string;
    normMax: number;
    presets: Array<{ name: string; intensity: number; saturation: number; mitigation: number; leadHours: number }>;
  }
> = {
  flood: {
    label: '24h Basin Rainfall Intensity (mm)',
    min: 0,
    max: 350,
    defaultVal: 120,
    unit: 'mm',
    normMax: 280,
    presets: [
      { name: 'Moderate Monsoon Pulse', intensity: 95, saturation: 65, mitigation: 25, leadHours: 18 },
      { name: 'Severe Riverine Surge', intensity: 185, saturation: 85, mitigation: 20, leadHours: 12 },
      { name: 'Extreme Catchment Deluge', intensity: 270, saturation: 94, mitigation: 10, leadHours: 6 },
    ],
  },
  landslide: {
    label: '24h Slope Rainfall Intensity (mm)',
    min: 0,
    max: 320,
    defaultVal: 100,
    unit: 'mm',
    normMax: 240,
    presets: [
      { name: 'NBRO Level-1 Threshold', intensity: 75, saturation: 72, mitigation: 30, leadHours: 24 },
      { name: 'NBRO Level-2 Slope Watch', intensity: 140, saturation: 86, mitigation: 20, leadHours: 12 },
      { name: 'Critical Cut-Slope Failure', intensity: 220, saturation: 96, mitigation: 10, leadHours: 4 },
    ],
  },
  cyclone: {
    label: 'Peak Sustained Wind Gust (km/h)',
    min: 5,
    max: 180,
    defaultVal: 65,
    unit: 'km/h',
    normMax: 155,
    presets: [
      { name: 'Deep Depression Gale', intensity: 70, saturation: 55, mitigation: 30, leadHours: 36 },
      { name: 'Cyclonic Storm Landfall', intensity: 110, saturation: 75, mitigation: 25, leadHours: 24 },
      { name: 'Severe Cyclonic Gust', intensity: 150, saturation: 88, mitigation: 15, leadHours: 12 },
    ],
  },
  drought: {
    label: 'Dry-Spell Soil Moisture Deficit Index (days)',
    min: 0,
    max: 150,
    defaultVal: 45,
    unit: 'days',
    normMax: 120,
    presets: [
      { name: 'Seasonal Dry Deficit', intensity: 45, saturation: 35, mitigation: 30, leadHours: 48 },
      { name: 'Prolonged Tank Depletion', intensity: 85, saturation: 65, mitigation: 20, leadHours: 48 },
      { name: 'Severe Dry-Zone Stress', intensity: 125, saturation: 85, mitigation: 15, leadHours: 48 },
    ],
  },
  coastal: {
    label: 'Coastal Wind & Surge Stress (cm)',
    min: 0,
    max: 300,
    defaultVal: 80,
    unit: 'cm',
    normMax: 240,
    presets: [
      { name: 'Spring Tide Swell', intensity: 75, saturation: 45, mitigation: 30, leadHours: 24 },
      { name: 'Monsoon Coastal Overwash', intensity: 145, saturation: 68, mitigation: 20, leadHours: 12 },
      { name: 'Extreme Surge Run-Up', intensity: 230, saturation: 85, mitigation: 10, leadHours: 6 },
    ],
  },
  extreme_rainfall: {
    label: 'Short-Duration Cloudburst Intensity (mm/24h)',
    min: 0,
    max: 380,
    defaultVal: 130,
    unit: 'mm',
    normMax: 290,
    presets: [
      { name: 'Convective Squall', intensity: 115, saturation: 60, mitigation: 25, leadHours: 12 },
      { name: 'Urban Drainage Overflow', intensity: 185, saturation: 80, mitigation: 15, leadHours: 6 },
      { name: 'Mesoscale Cloudburst', intensity: 275, saturation: 92, mitigation: 10, leadHours: 3 },
    ],
  },
};

export function deriveLiveScenarioPreset(
  district: DistrictRecord,
  weeklyForecast: DistrictWeeklyForecast | null | undefined,
  mode: LiveHorizonMode,
  hazardOverride?: HazardType
): LiveHorizonCalibration {
  const hazardType = hazardOverride || district.primaryHazard || 'flood';
  const cfg = HAZARD_SCENARIO_DEFAULTS[hazardType];
  const clampIntensity = (val: number) =>
    Math.round(Math.min(cfg.max, Math.max(cfg.min, val)));
  const clampSat = (val: number) => Math.round(Math.min(100, Math.max(5, val)));

  const days = weeklyForecast?.days || [];
  const today = days[0];
  const tomorrow = days[1] || today;

  // Peak day in the 7-day forecast window based on rainfall or wind gusts
  let peakDayIdx = 0;
  let peakDay = today;
  if (days.length > 0) {
    days.forEach((d, idx) => {
      const scoreCurr = hazardType === 'cyclone' ? d.windGustMaxKmh : d.rainSumMm;
      const scoreBest = peakDay
        ? hazardType === 'cyclone'
          ? peakDay.windGustMaxKmh
          : peakDay.rainSumMm
        : -1;
      if (scoreCurr > scoreBest) {
        peakDay = d;
        peakDayIdx = idx;
      }
    });
  }

  // River discharge boost to antecedent basin saturation when GloFAS flow exceeds mean
  const riverBoost =
    district.riverDischargeM3s !== undefined &&
    district.riverDischargeMeanM3s !== undefined &&
    district.riverDischargeMeanM3s > 0
      ? Math.max(
          0,
          Math.min(20, Math.round(((district.riverDischargeM3s / district.riverDischargeMeanM3s) - 1) * 14))
        )
      : 0;

  const baseLiveIntensity = (() => {
    if (hazardType === 'cyclone') {
      return district.windGustKmh;
    }
    if (hazardType === 'coastal') {
      return Math.round(district.windGustKmh * 1.65 + district.rainfall24hMm * 0.45);
    }
    if (hazardType === 'drought') {
      return Math.max(0, Math.round((100 - district.soilSaturationPct) * 1.15));
    }
    return district.rainfall24hMm;
  })();

  if (mode === 'live_now') {
    return {
      mode,
      hazardType,
      intensityInput: clampIntensity(baseLiveIntensity),
      saturationInput: clampSat(district.soilSaturationPct + riverBoost * 0.5),
      mitigationInput: 25,
      leadTimeHours: 2,
      label: `Live Now (${district.name})`,
    };
  }

  if (mode === 'forecast_24h') {
    const rain24 = tomorrow
      ? Math.max(today?.rainSumMm ?? 0, tomorrow.rainSumMm)
      : district.rainfall24hMm * 1.15;
    const wind24 = tomorrow
      ? Math.max(today?.windGustMaxKmh ?? 0, tomorrow.windGustMaxKmh)
      : district.windGustKmh * 1.1;

    const forecastIntensity =
      hazardType === 'cyclone'
        ? wind24
        : hazardType === 'coastal'
        ? wind24 * 1.65 + rain24 * 0.45
        : hazardType === 'drought'
        ? Math.max(0, (100 - district.soilSaturationPct) * 1.2 + (rain24 < 3 ? 12 : -10))
        : rain24;

    const sat24 = district.soilSaturationPct + Math.min(18, Math.round(rain24 * 0.14));
    return {
      mode,
      hazardType,
      intensityInput: clampIntensity(forecastIntensity),
      saturationInput: clampSat(sat24),
      mitigationInput: 25,
      leadTimeHours: 24,
      label: `24h Live Forecast (${district.name})`,
      targetDateIso: tomorrow?.dateIso,
    };
  }

  if (mode === 'forecast_7d_peak') {
    const peakRain = peakDay ? peakDay.rainSumMm : Math.max(45, district.rainfall24hMm * 1.4);
    const peakWind = peakDay ? peakDay.windGustMaxKmh : Math.max(40, district.windGustKmh * 1.3);
    const peakRiverBoost =
      peakDay?.riverDischargeM3s && peakDay?.riverDischargeMeanM3s && peakDay.riverDischargeMeanM3s > 0
        ? Math.max(0, Math.min(24, Math.round(((peakDay.riverDischargeM3s / peakDay.riverDischargeMeanM3s) - 1) * 15)))
        : riverBoost;

    const peakIntensity =
      hazardType === 'cyclone'
        ? peakWind
        : hazardType === 'coastal'
        ? peakWind * 1.7 + peakRain * 0.5
        : hazardType === 'drought'
        ? Math.max(0, (100 - district.soilSaturationPct) * 1.3 + 15)
        : peakRain;

    const peakSat = district.soilSaturationPct + Math.min(25, Math.round(peakRain * 0.16)) + peakRiverBoost * 0.4;
    return {
      mode,
      hazardType,
      intensityInput: clampIntensity(peakIntensity),
      saturationInput: clampSat(peakSat),
      mitigationInput: 25,
      leadTimeHours: Math.min(48, Math.max(12, peakDayIdx * 24 || 24)),
      label: `7-Day Peak (${peakDay?.dateIso || district.name})`,
      targetDateIso: peakDay?.dateIso,
    };
  }

  // 'live_surge': +50% real-time intensification stress test
  const surgeReference = Math.max(
    baseLiveIntensity,
    peakDay ? (hazardType === 'cyclone' ? peakDay.windGustMaxKmh : peakDay.rainSumMm) : baseLiveIntensity
  );
  const surgeMinFloor =
    hazardType === 'cyclone' ? 85 : hazardType === 'drought' ? 65 : 95;
  const surgeIntensity = Math.max(surgeMinFloor, Math.round(surgeReference * 1.5));

  return {
    mode: 'live_surge',
    hazardType,
    intensityInput: clampIntensity(surgeIntensity),
    saturationInput: clampSat(district.soilSaturationPct + 16 + riverBoost * 0.5),
    mitigationInput: 20,
    leadTimeHours: 6,
    label: `Live +50% Surge (${district.name})`,
  };
}

export function computeIllustrativeScenario(
  district: DistrictRecord,
  params: ScenarioParameters,
  observations: HazardObservationRecord[]
): IllustrativeScenarioResult {
  const cfg = HAZARD_SCENARIO_DEFAULTS[params.hazardType];
  const intensityNorm = Math.min(100, Math.max(0, (params.intensityInput / cfg.normMax) * 100));
  const districtWeight = district.hazardWeights[params.hazardType] ?? 50;

  // Transparent GEE geospatial modifier (Sentinel-1 flood for water hazards, SRTM slope for landslides)
  const geeHydroSlopeFactor =
    params.hazardType === 'landslide'
      ? district.geeSlopeRisk
      : params.hazardType === 'flood' || params.hazardType === 'extreme_rainfall'
      ? district.geeFloodIndex
      : Math.round((district.geeFloodIndex + district.geeSlopeRisk) / 2);

  // Early-warning lead time provides modest evacuation readiness credit (up to 10%)
  const leadTimeCredit = Math.min(0.1, (Math.max(0, params.leadTimeHours) / 48) * 0.1);
  const mitigationMultiplier = Math.max(
    0.48,
    1 - (params.mitigationInput / 100) * 0.4 - leadTimeCredit
  );

  // Transparent weighted equation (coefficients sum to 1.00)
  const rawComposite =
    intensityNorm * 0.42 +
    params.saturationInput * 0.25 +
    districtWeight * 0.18 +
    geeHydroSlopeFactor * 0.15;

  const centralImpactScore = Math.max(
    0,
    Math.min(100, Number((rawComposite * mitigationMultiplier).toFixed(1)))
  );

  const districtObs = observations.filter((o) => o.districtId === district.id);
  const hasLiveStationFeed = Boolean(district.isLiveTelemetry) || districtObs.length > 0;
  const stationSummary = district.isLiveTelemetry
    ? `Live Open-Meteo (${district.rainfall24hMm.toFixed(1)} mm) & GloFAS (${
        district.riverDischargeM3s !== undefined ? `${district.riverDischargeM3s.toFixed(0)} m³/s` : 'Active'
      })`
    : districtObs.length > 0
    ? `${districtObs.length} station/GEE feed(s) available (${districtObs[0].metricValue} ${districtObs[0].metricUnit})`
    : 'Baseline telemetry only — wider uncertainty band applied';

  // Uncertainty widens when live telemetry is absent or hazard intensity is extreme
  const uncertaintySpreadPct = Number(
    (hasLiveStationFeed ? 11 + (centralImpactScore / 100) * 5 : 18 + (centralImpactScore / 100) * 8).toFixed(1)
  );
  const deltaScore = Number(((centralImpactScore * uncertaintySpreadPct) / 100).toFixed(1));
  const lowImpactScore = Math.max(0, Number((centralImpactScore - deltaScore).toFixed(1)));
  const highImpactScore = Math.min(100, Number((centralImpactScore + deltaScore).toFixed(1)));

  // Bounded corridor population exposure (illustrative heuristic max 14% at score 100)
  const exposureRate = (centralImpactScore / 100) * 0.14;
  const estimatedAffectedPop = Math.round(district.populationEstimate * exposureRate);
  const lowAffectedPop = Math.round(
    district.populationEstimate * ((lowImpactScore / 100) * 0.12)
  );
  const highAffectedPop = Math.round(
    district.populationEstimate * ((highImpactScore / 100) * 0.16)
  );

  const estimatedHouseholdsDisplaced = Math.round((estimatedAffectedPop * 0.22) / 3.8);
  const estimatedReliefCentersNeeded = Math.max(
    1,
    Math.ceil(estimatedHouseholdsDisplaced / 120)
  );

  const buildAsset = (
    category: string,
    multiplier: number,
    localContextNote: string,
    highLabel: string,
    modLabel: string,
    lowLabel: string
  ): AssetExposureEstimate => {
    const centralPct = Math.min(100, Math.round(centralImpactScore * multiplier));
    const spread = Math.round(centralPct * (uncertaintySpreadPct / 100));
    return {
      category,
      centralPct,
      lowPct: Math.max(0, centralPct - spread),
      highPct: Math.min(100, centralPct + spread),
      status: centralPct >= 65 ? highLabel : centralPct >= 38 ? modLabel : lowLabel,
      localContextNote,
    };
  };

  const affectedAssets: AssetExposureEstimate[] = [
    buildAsset(
      'Provincial Roads, Bridges & Culverts',
      params.hazardType === 'landslide' ? 0.94 : 0.9,
      `Corridor access across ${district.riverBasin}`,
      'High Disruption / Cut-Off Risk',
      'Localized Detours',
      'Passable'
    ),
    buildAsset(
      'CEB Power Distribution Feeders',
      params.hazardType === 'cyclone' ? 0.96 : 0.62,
      `${district.terrainProfile.split(',')[0]} grid corridors`,
      'Feeder Isolation Likely',
      'Intermittent Switching',
      'Nominal'
    ),
    buildAsset(
      'NWSDB Drinking Water Intakes',
      params.hazardType === 'drought' || params.hazardType === 'flood' ? 0.86 : 0.5,
      `${district.riverBasin} treatment & well intakes`,
      'Turbidity / Supply Rationing',
      'Quality Monitoring',
      'Nominal'
    ),
    buildAsset(
      'Schools & Grama Niladhari Relief Centers',
      0.58,
      'Pre-identified safe-zone public buildings',
      'Shelter Activation Band',
      'Standby Readiness',
      'Normal Operations'
    ),
    buildAsset(
      'Paddy, Estate & Agricultural Lands',
      params.hazardType === 'drought' || params.hazardType === 'flood' ? 0.9 : 0.72,
      `Low-lying agricultural belts in ${district.name}`,
      'Severe Crop / Harvest Stress',
      'Moderate Field Loss Risk',
      'Low Stress'
    ),
    buildAsset(
      'Primary Clinics & Hospital Access',
      0.54,
      `Emergency ambulance links in ${district.provinceName}`,
      'Diversion Planning Needed',
      'Alert Status',
      'Clear Access'
    ),
  ];

  const sortedAssets = [...affectedAssets].sort((a, b) => b.centralPct - a.centralPct);
  const topStressedAsset = sortedAssets[0]?.category || 'Provincial Roads';

  const formulaSteps = `Index = (0.42 × ${intensityNorm.toFixed(1)} [Intensity] + 0.25 × ${params.saturationInput} [Saturation] + 0.18 × ${districtWeight} [District Baseline] + 0.15 × ${geeHydroSlopeFactor} [GEE Index]) × ${mitigationMultiplier.toFixed(2)} [Mitigation & ${params.leadTimeHours}h Lead Offset] = ${centralImpactScore}`;

  return {
    intensityConfig: {
      label: cfg.label,
      min: cfg.min,
      max: cfg.max,
      unit: cfg.unit,
      normMax: cfg.normMax,
    },
    geospatialBaseline: {
      districtWeight,
      geeHydroSlopeFactor,
      hasLiveStationFeed,
      stationSummary,
    },
    intensityNorm: Number(intensityNorm.toFixed(1)),
    mitigationMultiplier: Number(mitigationMultiplier.toFixed(2)),
    leadTimeCredit: Number(leadTimeCredit.toFixed(2)),
    centralImpactScore,
    lowImpactScore,
    highImpactScore,
    uncertaintySpreadPct,
    estimatedAffectedPop,
    lowAffectedPop,
    highAffectedPop,
    estimatedHouseholdsDisplaced,
    estimatedReliefCentersNeeded,
    affectedAssets,
    topStressedAsset,
    formulaSteps,
    assumptions: [
      `Uses ${district.name} District ADM2 polygon centroid (${district.lat.toFixed(3)}°N, ${district.lng.toFixed(3)}°E) and ${district.populationEstimate.toLocaleString()} census population baseline.`,
      'Assumes uniform district-wide exposure scaling without site-specific 2D hydrodynamic mesh routing or Grama Niladhari parcel boundaries.',
      'Mitigation & lead-time offset reduces illustrative corridor disruption proportionally up to a bounded floor of 0.48×.',
    ],
    uncertaintyDrivers: [
      hasLiveStationFeed
        ? `Base uncertainty ±${uncertaintySpreadPct}% reflects structural model aggregation despite active station observation feeds.`
        : `Expanded ±${uncertaintySpreadPct}% uncertainty band applied because ${district.name} currently lacks a dedicated live station observation feed (baseline only).`,
      'Daytime commuter density (especially in urban Western Province corridors) can shift exposure outside residential census estimates.',
      'Google Earth Engine Sentinel-1 / SRTM indices represent baseline terrain susceptibility rather than instantaneous storm tracks.',
    ],
  };
}

export function buildComparedScenarioFromSavedRun(
  run: SimulationRunRecord,
  districts: DistrictRecord[],
  observations: HazardObservationRecord[]
): ComparedScenario | null {
  const district = districts.find((d) => d.id === run.districtId);
  if (!district) return null;
  const params: ScenarioParameters = {
    districtId: district.id,
    hazardType: run.hazardType,
    intensityInput: run.intensityInput,
    saturationInput: run.saturationInput,
    mitigationInput: run.mitigationInput,
    leadTimeHours: 12,
  };
  return {
    id: run.id,
    label: `Saved Run · ${district.name}`,
    districtId: district.id,
    districtName: district.name,
    provinceName: district.provinceName,
    params,
    result: computeIllustrativeScenario(district, params, observations),
    source: 'saved_firestore',
    createdAtIso: run.createdAtIso,
  };
}
