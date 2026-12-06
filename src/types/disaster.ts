export type HazardType =
  | 'flood'
  | 'landslide'
  | 'cyclone'
  | 'drought'
  | 'coastal'
  | 'extreme_rainfall';

export type AlertSeverity = 'normal' | 'advisory' | 'watch' | 'warning' | 'critical';

export type OfficialAlertSeverity = 'advisory' | 'watch' | 'warning' | 'critical';

export type LanguageCode = 'en' | 'si' | 'ta';

export type ReportStatus = 'unverified' | 'under_review' | 'verified' | 'rejected';

export type UserRole = 'citizen' | 'reviewer' | 'admin';

export type AppSection =
  | 'dashboard'
  | 'forecast'
  | 'hazards'
  | 'assistant'
  | 'reporting'
  | 'simulator'
  | 'admin';

export interface ProvinceRecord {
  id: string;
  name: string;
  code: string;
  capital: string;
  districtCount: number;
  riskSummary: string;
  isPublic: boolean;
  updatedAtIso: string;
}

export interface DistrictRecord {
  id: string;
  name: string;
  provinceId: string;
  provinceName: string;
  code: string;
  lat: number;
  lng: number;
  populationEstimate: number;
  activeAlertLevel: AlertSeverity;
  primaryHazard: HazardType;
  rainfall24hMm: number;
  riverStageStatus: string;
  soilSaturationPct: number;
  windGustKmh: number;
  geeFloodIndex: number;
  geeSlopeRisk: number;
  terrainProfile: string;
  riverBasin: string;
  hazardWeights: Record<HazardType, number>;
  sourceAgency: string;
  sourceUrl: string;
  isDemoBaseline: boolean;
  isPublic: boolean;
  updatedAtIso: string;
  // Optional real-time Open-Meteo & GloFAS telemetry fields
  isLiveTelemetry?: boolean;
  liveObservedAt?: string;
  temperatureC?: number;
  humidityPct?: number;
  currentRainMm?: number;
  windSpeedKmh?: number;
  weatherCode?: number;
  riverDischargeM3s?: number;
  riverDischargeMeanM3s?: number;
}

export interface RealtimeDistrictTelemetry {
  districtId: string;
  observedAtIso: string;
  localTime: string;
  temperatureC: number;
  humidityPct: number;
  currentRainMm: number;
  rainfall24hMm: number;
  soilSaturationPct: number;
  windSpeedKmh: number;
  windGustKmh: number;
  weatherCode: number;
  riverDischargeM3s: number | null;
  riverDischargeMeanM3s: number | null;
  riverStageStatus: string;
  liveFloodIndex: number;
  liveSlopeRisk: number;
  liveAlertLevel: AlertSeverity;
}

export interface RealtimeTelemetryPayload {
  fetchedAtIso: string;
  source: string;
  cached: boolean;
  districts: RealtimeDistrictTelemetry[];
  observations: HazardObservationRecord[];
}

export interface DailyForecastPoint {
  dateIso: string;
  weatherCode: number;
  tempMaxC: number;
  tempMinC: number;
  rainSumMm: number;
  rainProbMaxPct: number;
  windSpeedMaxKmh: number;
  windGustMaxKmh: number;
  uvIndexMax: number;
  sunriseIso?: string;
  sunsetIso?: string;
  riverDischargeM3s: number | null;
  riverDischargeMeanM3s: number | null;
  predictedRiskLevel: AlertSeverity;
}

export interface HourlyForecastSlice {
  timeIso: string;
  tempC: number;
  rainMm: number;
  rainProbPct: number;
  humidityPct: number;
}

export interface DistrictWeeklyForecast {
  districtId: string;
  days: DailyForecastPoint[];
  next24hHourly: HourlyForecastSlice[];
  weeklyRainTotalMm: number;
  peakRainDayIso: string;
  peakWindGustKmh: number;
  peakRiskLevel: AlertSeverity;
}

export interface WeeklyForecastPayload {
  fetchedAtIso: string;
  source: string;
  cached: boolean;
  districts: DistrictWeeklyForecast[];
}

export interface OfficialAlertRecord {
  id: string;
  title: string;
  hazardType: HazardType;
  severity: OfficialAlertSeverity;
  status: 'active' | 'archived';
  districtId: string;
  provinceId: string;
  issuingAgency: string;
  sourceUrl: string;
  officialInstructions: string;
  isDemoRecord: boolean;
  isPublic: boolean;
  createdByUid: string;
  createdAtIso: string;
  updatedAtIso: string;
  isNationalScope?: boolean;
  publishedTimeLabel?: string;
}

export interface OfficialWarningsPayload {
  fetchedAtIso: string;
  source: string;
  cached: boolean;
  alerts: OfficialAlertRecord[];
}

export interface HazardObservationRecord {
  id: string;
  districtId: string;
  hazardType: HazardType;
  observationLayer: 'hydrology' | 'meteorology' | 'geotechnical' | 'satellite_gee';
  metricValue: number;
  metricUnit: string;
  riskBand: 'low' | 'moderate' | 'elevated' | 'high' | 'severe';
  summary: string;
  sourceName: string;
  sourceUrl: string;
  isDemoRecord: boolean;
  isPublic: boolean;
  observedAtIso: string;
}

export interface CommunityReportRecord {
  id: string;
  reporterUid: string;
  reporterName: string;
  districtId: string;
  locality: string;
  lat: number;
  lng: number;
  hazardType: HazardType;
  title: string;
  description: string;
  hasPhoto: boolean;
  photoPreviewDataUrl?: string;
  status: ReportStatus;
  aiHazardCategory?: string;
  aiSeveritySuggestion?: string;
  aiSummary?: string;
  reviewerNotes?: string;
  reviewedByUid?: string;
  createdAtIso: string;
  updatedAtIso: string;
  isSampleDemo?: boolean;
}

export interface AiAnalysisRecord {
  id: string;
  userId: string;
  districtId: string;
  language: LanguageCode;
  question: string;
  answerSummary: string;
  uncertainties?: string;
  createdAtIso: string;
}

export interface SimulationRunRecord {
  id: string;
  userId: string;
  districtId: string;
  hazardType: HazardType;
  intensityInput: number;
  saturationInput: number;
  mitigationInput: number;
  computedImpactScore: number;
  estimatedAffectedPop: number;
  isSimulated: boolean;
  createdAtIso: string;
}

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  preferredLanguage: LanguageCode;
  homeDistrictId?: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetCollection: string;
  targetId: string;
  details: string;
  createdAtIso: string;
}

export type ConfidenceLevel = 'low' | 'moderate' | 'high';

export interface AiSourceReference {
  agency: string;
  title: string;
  url: string;
  note: string;
}

export interface GeminiAssistantResponse {
  answer: string;
  officialWarningExplanation: string;
  keySafetySteps: string[];
  uncertainties: string[];
  confidenceLevel: ConfidenceLevel | string;
  confidenceRationale: string;
  recommendedAgency: string;
  sourceReferences: AiSourceReference[];
  emergencyNotice: string;
  language: LanguageCode;
  isAiGenerated: boolean;
  model: string;
  generatedAt: string;
}

export interface GeminiWarningExplanationResponse {
  plainLanguageSummary: string;
  whatThisMeansForResidents: string;
  whoNeedsImmediateAction: string;
  simpleActionSteps: string[];
  confidenceLevel: ConfidenceLevel | string;
  confidenceRationale: string;
  limitations: string[];
  sourceReferences: AiSourceReference[];
  emergencyNotice: string;
  language: LanguageCode;
  isAiGenerated: boolean;
  model: string;
  generatedAt: string;
}

export interface GeminiClassificationResponse {
  suggestedHazard: HazardType;
  suggestedSeverity: string;
  summary: string;
  imageObservations: string;
  textSignals: string[];
  credibilitySignals: string[];
  recommendedAgency: string;
  confidence: string;
  confidenceLevel: ConfidenceLevel | string;
  confidenceRationale: string;
  uncertainties: string[];
  sourceReferences: AiSourceReference[];
  language?: LanguageCode;
  isAiClassification: boolean;
  model: string;
  generatedAt: string;
}

export interface GeminiScenarioBriefResponse {
  executiveSummary: string;
  criticalBottlenecks: string[];
  preparednessActions: string[];
  confidenceLevel: ConfidenceLevel | string;
  confidenceRationale: string;
  modelingLimitations: string[];
  sourceReferences: AiSourceReference[];
  language?: LanguageCode;
  isSimulatedBrief: boolean;
  model: string;
  generatedAt: string;
}
