import {
  GeminiAssistantResponse,
  GeminiClassificationResponse,
  GeminiScenarioBriefResponse,
  GeminiWarningExplanationResponse,
  LanguageCode,
  OfficialWarningsPayload,
  RealtimeTelemetryPayload,
  WeeklyForecastPayload,
} from '../types/disaster';

export class ApiClientError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiClientError(
      'Unable to reach Lanka Shield AI server. Check your connection and try again.',
      0,
      'NETWORK_ERROR'
    );
  }

  const payload = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiClientError(
      payload.error || `Request failed with status ${res.status}`,
      res.status,
      payload.code || 'API_ERROR'
    );
  }
  return payload as T;
}

export async function askGeminiAssistant(params: {
  question: string;
  language: LanguageCode;
  districtContext?: Record<string, unknown> | null;
  activeAlertsContext?: Array<Record<string, unknown>>;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<GeminiAssistantResponse> {
  return postJson<GeminiAssistantResponse>('/api/ai/assistant', params);
}

export async function explainOfficialWarning(params: {
  title: string;
  officialInstructions: string;
  language: LanguageCode;
  districtName?: string;
  hazardType?: string;
  severity?: string;
  issuingAgency?: string;
  sourceUrl?: string;
  isDemoRecord?: boolean;
}): Promise<GeminiWarningExplanationResponse> {
  return postJson<GeminiWarningExplanationResponse>('/api/ai/explain-warning', params);
}

export async function classifyCitizenReport(params: {
  title: string;
  description: string;
  districtName: string;
  locality: string;
  reportedHazardType: string;
  language?: LanguageCode;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<GeminiClassificationResponse> {
  return postJson<GeminiClassificationResponse>('/api/ai/classify-report', params);
}

export async function generateScenarioBrief(params: {
  districtName: string;
  provinceName: string;
  hazardType: string;
  language?: LanguageCode;
  parameters: Record<string, unknown>;
  computedImpactScore: number;
  estimatedAffectedPop: number;
  affectedCategories: Array<{ category: string; exposurePct: number; status: string }>;
}): Promise<GeminiScenarioBriefResponse> {
  return postJson<GeminiScenarioBriefResponse>('/api/ai/scenario-brief', params);
}

export async function fetchRealtimeTelemetry(
  forceRefresh = false
): Promise<RealtimeTelemetryPayload> {
  const url = forceRefresh ? '/api/realtime/sri-lanka?refresh=1' : '/api/realtime/sri-lanka';
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', cache: 'no-store' });
  } catch {
    throw new ApiClientError(
      'Unable to reach Lanka Shield AI live telemetry service.',
      0,
      'NETWORK_ERROR'
    );
  }
  const payload = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiClientError(
      payload.error || `Live telemetry request failed (${res.status})`,
      res.status,
      payload.code || 'REALTIME_ERROR'
    );
  }
  return payload as RealtimeTelemetryPayload;
}

export async function fetchOfficialWarnings(
  forceRefresh = false
): Promise<OfficialWarningsPayload> {
  const url = forceRefresh ? '/api/official-warnings?refresh=1' : '/api/official-warnings';
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', cache: 'no-store' });
  } catch {
    throw new ApiClientError(
      'Unable to reach Lanka Shield AI official warnings service.',
      0,
      'NETWORK_ERROR'
    );
  }
  const payload = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiClientError(
      payload.error || `Official warnings request failed (${res.status})`,
      res.status,
      payload.code || 'OFFICIAL_WARNINGS_ERROR'
    );
  }
  return payload as OfficialWarningsPayload;
}

export async function fetchWeeklyForecast(
  forceRefresh = false
): Promise<WeeklyForecastPayload> {
  const url = forceRefresh ? '/api/forecast/weekly?refresh=1' : '/api/forecast/weekly';
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', cache: 'no-store' });
  } catch {
    throw new ApiClientError(
      'Unable to reach Lanka Shield AI 7-day weather forecast service.',
      0,
      'NETWORK_ERROR'
    );
  }
  const payload = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    throw new ApiClientError(
      payload.error || `7-day forecast request failed (${res.status})`,
      res.status,
      payload.code || 'FORECAST_ERROR'
    );
  }
  return payload as WeeklyForecastPayload;
}
