import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export type SupportedLanguage = 'en' | 'si' | 'ta';
export type ConfidenceLevel = 'low' | 'moderate' | 'high';

export interface SourceReference {
  agency: string;
  title: string;
  url: string;
  note: string;
}

export const OFFICIAL_SRI_LANKA_SOURCES: SourceReference[] = [
  {
    agency: 'Disaster Management Centre (DMC)',
    title: 'National Emergency Operations & Hotline 117',
    url: 'https://www.dmc.gov.lk',
    note: 'Authoritative authority for national disaster bulletins and evacuations.',
  },
  {
    agency: 'Department of Meteorology',
    title: 'Sri Lanka Weather, Heavy Rain & Cyclone Advisories',
    url: 'https://meteo.gov.lk',
    note: 'Official meteorological forecasts, rainfall alerts, and marine warnings.',
  },
  {
    agency: 'National Building Research Organisation (NBRO)',
    title: 'Landslide Early Warnings & Slope Assessments',
    url: 'https://www.nbro.gov.lk',
    note: 'Official Level 1–3 landslide evacuation advisories across hill-country districts.',
  },
  {
    agency: 'Irrigation Department of Sri Lanka',
    title: 'River Basin Water Levels & Flood Gauges',
    url: 'https://www.irrigation.gov.lk',
    note: 'Official river gauge thresholds for Kelani, Kalu, Gin, Nilwala, and Mahaweli basins.',
  },
  {
    agency: 'Coast Conservation & Coastal Resource Management Dept.',
    title: 'Coastal Erosion & Storm Surge Advisories',
    url: 'https://www.coastal.gov.lk',
    note: 'Coastal hazard and shoreline surge monitoring.',
  },
];

const ALLOWED_SOURCE_HOST_SUFFIXES = [
  'dmc.gov.lk',
  'meteo.gov.lk',
  'nbro.gov.lk',
  'irrigation.gov.lk',
  'coastal.gov.lk',
  'gov.lk',
  'geoboundaries.org',
];

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const ALLOWED_LANGUAGES = new Set<string>(['en', 'si', 'ta']);
export const ALLOWED_IMAGE_MIMES = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);
export const VALID_HAZARDS = [
  'flood',
  'landslide',
  'cyclone',
  'drought',
  'coastal',
  'extreme_rainfall',
] as const;

export class ValidationError extends Error {
  status: number;
  code: string;
  constructor(message: string, code = 'VALIDATION_ERROR', status = 400) {
    super(message);
    this.name = 'ValidationError';
    this.status = status;
    this.code = code;
  }
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateLanguage(lang: unknown): SupportedLanguage {
  if (lang === undefined || lang === null || lang === '') return 'en';
  if (typeof lang !== 'string' || !ALLOWED_LANGUAGES.has(lang)) {
    throw new ValidationError('Language must be one of: en (English), si (Sinhala), or ta (Tamil).', 'INVALID_LANGUAGE');
  }
  return lang as SupportedLanguage;
}

export function validateRequiredString(
  val: unknown,
  field: string,
  minLen: number,
  maxLen: number
): string {
  if (typeof val !== 'string') {
    throw new ValidationError(`${field} must be a text string.`, 'INVALID_FIELD_TYPE');
  }
  const trimmed = val.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    throw new ValidationError(
      `${field} must be between ${minLen} and ${maxLen} characters.`,
      'INVALID_FIELD_LENGTH'
    );
  }
  return trimmed;
}

export function validateOptionalString(
  val: unknown,
  field: string,
  maxLen: number,
  fallback = ''
): string {
  if (val === undefined || val === null) return fallback;
  if (typeof val !== 'string') {
    throw new ValidationError(`${field} must be a string.`, 'INVALID_FIELD_TYPE');
  }
  return val.trim().slice(0, maxLen);
}

export function validateOptionalImage(
  imageBase64: unknown,
  imageMimeType: unknown
): { mimeType: string; data: string } | null {
  if (imageBase64 === undefined || imageBase64 === null || imageBase64 === '') {
    return null;
  }
  if (typeof imageBase64 !== 'string') {
    throw new ValidationError('Uploaded image data must be a base64 string.', 'INVALID_IMAGE_DATA');
  }
  if (typeof imageMimeType !== 'string' || !ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
    throw new ValidationError('Uploaded image must be JPEG, PNG, or WebP.', 'INVALID_IMAGE_MIME');
  }
  const cleaned = imageBase64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new ValidationError('Uploaded image contains invalid base64 characters.', 'INVALID_IMAGE_BASE64');
  }
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4);
  if (estimatedBytes > 4 * 1024 * 1024) {
    throw new ValidationError('Uploaded image exceeds the 4 MB maximum size limit.', 'IMAGE_TOO_LARGE');
  }
  return { mimeType: imageMimeType, data: cleaned };
}

function getLanguageLabel(lang: SupportedLanguage): string {
  if (lang === 'si') return 'Sinhala (සිංහල)';
  if (lang === 'ta') return 'Tamil (தமிழ்)';
  return 'English';
}

function normalizeConfidence(val: unknown): ConfidenceLevel {
  if (typeof val !== 'string') return 'moderate';
  const lower = val.trim().toLowerCase();
  if (lower === 'low' || lower === 'moderate' || lower === 'high') {
    return lower;
  }
  if (lower.includes('low')) return 'low';
  if (lower.includes('high')) return 'high';
  return 'moderate';
}

function normalizeStringArray(val: unknown, fallback: string[]): string[] {
  if (!Array.isArray(val)) return fallback;
  const cleaned = val
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, 8);
  return cleaned.length > 0 ? cleaned : fallback;
}

function isAllowedSourceUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_SOURCE_HOST_SUFFIXES.some(
      (suffix) => host === suffix || host.endsWith(`.${suffix}`)
    );
  } catch {
    return false;
  }
}

function normalizeSourceReferences(raw: unknown): SourceReference[] {
  const out: SourceReference[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw.slice(0, 5)) {
      if (!isPlainObject(item)) continue;
      const agency = typeof item.agency === 'string' ? item.agency.trim() : '';
      const title = typeof item.title === 'string' ? item.title.trim() : '';
      const url = typeof item.url === 'string' ? item.url.trim() : '';
      const note = typeof item.note === 'string' ? item.note.trim() : '';
      if (agency && title && isAllowedSourceUrl(url)) {
        out.push({
          agency,
          title,
          url,
          note: note || 'Verify live advisories directly with the issuing agency.',
        });
      }
    }
  }
  if (out.length === 0) {
    return OFFICIAL_SRI_LANKA_SOURCES.slice(0, 3);
  }
  return out;
}

function parseJsonResponse(text: string | undefined): Record<string, unknown> {
  const raw = (text ?? '{}').trim();
  const stripped = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(stripped);
  if (!isPlainObject(parsed)) {
    throw new Error('Model returned non-object JSON payload.');
  }
  return parsed;
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('500') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('ECONNRESET') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 450 * attempt));
    }
  }
  throw lastError;
}

const SOURCE_REFERENCE_SCHEMA = {
  type: Type.ARRAY,
  description: 'Verified Sri Lankan official agency links relevant to the guidance.',
  items: {
    type: Type.OBJECT,
    properties: {
      agency: { type: Type.STRING },
      title: { type: Type.STRING },
      url: { type: Type.STRING },
      note: { type: Type.STRING },
    },
    required: ['agency', 'title', 'url', 'note'],
  },
};

export async function runAssistantQuery(body: unknown) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const question = validateRequiredString(body.question, 'Question', 2, 1500);
  const language = validateLanguage(body.language);
  const image = validateOptionalImage(body.imageBase64, body.imageMimeType);

  const districtContext = isPlainObject(body.districtContext) ? body.districtContext : null;
  const activeAlertsContext = Array.isArray(body.activeAlertsContext)
    ? body.activeAlertsContext.slice(0, 10)
    : [];

  const langLabel = getLanguageLabel(language);
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (image) {
    parts.push({ inlineData: image });
  }

  parts.push({
    text: [
      `Target Response Language: ${langLabel}`,
      districtContext
        ? `Selected District Context (Demo Baseline / Firestore State): ${JSON.stringify(districtContext).slice(0, 1800)}`
        : 'No specific district selected (National Sri Lanka scope).',
      activeAlertsContext.length > 0
        ? `Official / Demo Advisory Records Provided: ${JSON.stringify(activeAlertsContext).slice(0, 2200)}`
        : 'No active official alert records supplied for this query.',
      `Allowed Sri Lankan Agency Reference URLs:\n${OFFICIAL_SRI_LANKA_SOURCES.map(
        (s) => `- ${s.agency}: ${s.url}`
      ).join('\n')}`,
      `User Question: ${question}`,
    ].join('\n\n'),
  });

  const ai = getGeminiClient();
  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are Lanka Shield AI Assistant, Sri Lanka's national multi-hazard disaster intelligence interpreter.
CRITICAL SAFETY & EPISTEMIC RULES:
1. Respond entirely in ${langLabel} (keep agency names like DMC, NBRO, Met Dept recognizable).
2. Explain any provided official or baseline warnings in simple, calm, actionable language suitable for citizens.
3. NEVER invent, fabricate, or extrapolate live real-time warnings, river gauges, or forecasts not present in the context.
4. NEVER replace official emergency orders. Always emphasize following DMC (Hotline 117), NBRO, Dept. of Meteorology, and Irrigation Dept.
5. Clearly specify confidenceLevel ('low' | 'moderate' | 'high'), a concrete confidenceRationale explaining why confidence is limited (e.g., demo baseline vs live station telemetry or photo visibility), explicit uncertainties/limitations, and 1–3 relevant sourceReferences chosen ONLY from the provided Sri Lankan .gov.lk URLs.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answer: { type: Type.STRING },
            officialWarningExplanation: { type: Type.STRING },
            keySafetySteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceLevel: { type: Type.STRING },
            confidenceRationale: { type: Type.STRING },
            uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendedAgency: { type: Type.STRING },
            sourceReferences: SOURCE_REFERENCE_SCHEMA,
            emergencyNotice: { type: Type.STRING },
          },
          required: [
            'answer',
            'officialWarningExplanation',
            'keySafetySteps',
            'confidenceLevel',
            'confidenceRationale',
            'uncertainties',
            'recommendedAgency',
            'sourceReferences',
            'emergencyNotice',
          ],
        },
      },
    })
  );

  const parsed = parseJsonResponse(response.text);
  return {
    answer: typeof parsed.answer === 'string' ? parsed.answer : '',
    officialWarningExplanation:
      typeof parsed.officialWarningExplanation === 'string'
        ? parsed.officialWarningExplanation
        : 'No active official warning explanation provided.',
    keySafetySteps: normalizeStringArray(parsed.keySafetySteps, [
      'Monitor official updates from DMC (Hotline 117) and the Department of Meteorology.',
    ]),
    confidenceLevel: normalizeConfidence(parsed.confidenceLevel),
    confidenceRationale:
      typeof parsed.confidenceRationale === 'string' && parsed.confidenceRationale.trim()
        ? parsed.confidenceRationale.trim()
        : 'Based on supplied baseline district metrics and advisory context; live field verification required.',
    uncertainties: normalizeStringArray(parsed.uncertainties, [
      'District context includes demonstration baseline values rather than live real-time telemetry feeds.',
    ]),
    recommendedAgency:
      typeof parsed.recommendedAgency === 'string' && parsed.recommendedAgency.trim()
        ? parsed.recommendedAgency.trim()
        : 'Disaster Management Centre (DMC — 117)',
    sourceReferences: normalizeSourceReferences(parsed.sourceReferences),
    emergencyNotice:
      typeof parsed.emergencyNotice === 'string' && parsed.emergencyNotice.trim()
        ? parsed.emergencyNotice.trim()
        : 'AI interpretation only — always follow official DMC (117), NBRO, and Met Dept. directives.',
    language,
    isAiGenerated: true,
    model: GEMINI_MODEL,
    generatedAt: new Date().toISOString(),
  };
}

export async function runExplainWarning(body: unknown) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const title = validateRequiredString(body.title, 'Warning title', 3, 250);
  const officialInstructions = validateRequiredString(
    body.officialInstructions,
    'Official warning text',
    8,
    3000
  );
  const language = validateLanguage(body.language);
  const districtName = validateOptionalString(body.districtName, 'District name', 100, 'Sri Lanka');
  const hazardType = validateOptionalString(body.hazardType, 'Hazard type', 40, 'multi-hazard');
  const severity = validateOptionalString(body.severity, 'Severity', 40, 'advisory');
  const issuingAgency = validateOptionalString(
    body.issuingAgency,
    'Issuing agency',
    160,
    'Disaster Management Centre (DMC)'
  );
  const sourceUrl = validateOptionalString(
    body.sourceUrl,
    'Source URL',
    300,
    'https://www.dmc.gov.lk'
  );
  const isDemoRecord = Boolean(body.isDemoRecord);

  const langLabel = getLanguageLabel(language);
  const ai = getGeminiClient();

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: JSON.stringify({
        targetLanguage: langLabel,
        districtName,
        hazardType,
        severity,
        issuingAgency,
        sourceUrl,
        isDemoRecord,
        warningTitle: title,
        officialText: officialInstructions,
        officialReferences: OFFICIAL_SRI_LANKA_SOURCES.map((s) => `${s.agency}: ${s.url}`),
      }),
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You translate technical Sri Lankan disaster advisories into clear, simple, calm everyday language in ${langLabel}.
CRITICAL RULES:
1. Respond entirely in ${langLabel}. Avoid jargon; explain technical terms (e.g., catchment runoff, alert level, slope saturation) simply.
2. Preserve exact meaning without exaggerating or inventing any new danger levels or evacuations.
3. Explicitly note in 'limitations' if the record is marked isDemoRecord=true or lacks micro-level Grama Niladhari street boundaries.
4. Provide confidenceLevel ('low'|'moderate'|'high'), confidenceRationale, limitations, and valid .gov.lk sourceReferences.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            plainLanguageSummary: { type: Type.STRING },
            whatThisMeansForResidents: { type: Type.STRING },
            whoNeedsImmediateAction: { type: Type.STRING },
            simpleActionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceLevel: { type: Type.STRING },
            confidenceRationale: { type: Type.STRING },
            limitations: { type: Type.ARRAY, items: { type: Type.STRING } },
            sourceReferences: SOURCE_REFERENCE_SCHEMA,
            emergencyNotice: { type: Type.STRING },
          },
          required: [
            'plainLanguageSummary',
            'whatThisMeansForResidents',
            'whoNeedsImmediateAction',
            'simpleActionSteps',
            'confidenceLevel',
            'confidenceRationale',
            'limitations',
            'sourceReferences',
            'emergencyNotice',
          ],
        },
      },
    })
  );

  const parsed = parseJsonResponse(response.text);
  return {
    plainLanguageSummary:
      typeof parsed.plainLanguageSummary === 'string' ? parsed.plainLanguageSummary : '',
    whatThisMeansForResidents:
      typeof parsed.whatThisMeansForResidents === 'string' ? parsed.whatThisMeansForResidents : '',
    whoNeedsImmediateAction:
      typeof parsed.whoNeedsImmediateAction === 'string' ? parsed.whoNeedsImmediateAction : '',
    simpleActionSteps: normalizeStringArray(parsed.simpleActionSteps, [
      'Follow local Grama Niladhari and DMC (117) advisories.',
    ]),
    confidenceLevel: normalizeConfidence(parsed.confidenceLevel),
    confidenceRationale:
      typeof parsed.confidenceRationale === 'string' && parsed.confidenceRationale.trim()
        ? parsed.confidenceRationale.trim()
        : 'Summary is directly grounded in the supplied bulletin text.',
    limitations: normalizeStringArray(parsed.limitations, [
      'Plain-language summary does not replace site-specific Grama Niladhari or DMC instructions.',
    ]),
    sourceReferences: normalizeSourceReferences(parsed.sourceReferences),
    emergencyNotice:
      typeof parsed.emergencyNotice === 'string' && parsed.emergencyNotice.trim()
        ? parsed.emergencyNotice.trim()
        : 'Always follow official DMC (117), NBRO, and Met Dept. directives.',
    language,
    isAiGenerated: true,
    model: GEMINI_MODEL,
    generatedAt: new Date().toISOString(),
  };
}

export async function runClassifyReport(body: unknown) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const image = validateOptionalImage(body.imageBase64, body.imageMimeType);
  const title = validateRequiredString(body.title, 'Report title', 3, 200);
  // Allow slightly shorter text if an image is attached, otherwise require 8+ chars
  const minDescLen = image ? 3 : 8;
  const description = validateRequiredString(
    body.description,
    'Report description',
    minDescLen,
    2000
  );
  const language = validateLanguage(body.language);
  const districtName = validateOptionalString(body.districtName, 'District name', 100, 'Unknown');
  const locality = validateOptionalString(body.locality, 'Locality', 120, 'Unspecified');
  const reportedHazardType = validateOptionalString(
    body.reportedHazardType,
    'Reported hazard type',
    40,
    'unknown'
  );

  const langLabel = getLanguageLabel(language);
  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (image) {
    parts.push({ inlineData: image });
  }

  parts.push({
    text: JSON.stringify({
      targetResponseLanguage: langLabel,
      title,
      description,
      districtName,
      locality,
      citizenSelectedHazard: reportedHazardType,
      hasPhotoAttached: Boolean(image),
      validHazardSlugs: VALID_HAZARDS,
      allowedSourceUrls: OFFICIAL_SRI_LANKA_SOURCES.map((s) => `${s.agency}: ${s.url}`),
    }),
  });

  const ai = getGeminiClient();
  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are an automated multimodal triage classifier assisting Sri Lankan disaster moderators in reviewing citizen incident reports (text and/or photographs).
RULES:
1. 'suggestedHazard' MUST be exactly one of: ${VALID_HAZARDS.join(', ')}.
2. 'suggestedSeverity' MUST be one of: low, moderate, high, critical.
3. Write human-facing text fields (summary, imageObservations, textSignals, credibilitySignals, confidenceRationale, uncertainties) in ${langLabel}.
4. If an image is attached, describe concrete visual indicators in 'imageObservations' (water turbidity/depth, road submergence, slope crack, fallen trees, coastal wave run-up, or photo ambiguity). If no image is attached, state clearly in 'imageObservations' that triage is based solely on text.
5. Never mark a citizen report as officially verified truth — explain confidence limitations in 'uncertainties' and provide relevant Sri Lankan .gov.lk 'sourceReferences'.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestedHazard: { type: Type.STRING },
            suggestedSeverity: { type: Type.STRING },
            summary: { type: Type.STRING },
            imageObservations: { type: Type.STRING },
            textSignals: { type: Type.ARRAY, items: { type: Type.STRING } },
            credibilitySignals: { type: Type.ARRAY, items: { type: Type.STRING } },
            recommendedAgency: { type: Type.STRING },
            confidenceLevel: { type: Type.STRING },
            confidenceRationale: { type: Type.STRING },
            uncertainties: { type: Type.ARRAY, items: { type: Type.STRING } },
            sourceReferences: SOURCE_REFERENCE_SCHEMA,
          },
          required: [
            'suggestedHazard',
            'suggestedSeverity',
            'summary',
            'imageObservations',
            'textSignals',
            'credibilitySignals',
            'recommendedAgency',
            'confidenceLevel',
            'confidenceRationale',
            'uncertainties',
            'sourceReferences',
          ],
        },
      },
    })
  );

  const parsed = parseJsonResponse(response.text);
  const rawHazard = typeof parsed.suggestedHazard === 'string' ? parsed.suggestedHazard.trim() : '';
  const suggestedHazard = (VALID_HAZARDS as readonly string[]).includes(rawHazard)
    ? rawHazard
    : (VALID_HAZARDS as readonly string[]).includes(reportedHazardType)
    ? reportedHazardType
    : 'flood';

  const rawSeverity =
    typeof parsed.suggestedSeverity === 'string' ? parsed.suggestedSeverity.trim().toLowerCase() : '';
  const suggestedSeverity = ['low', 'moderate', 'high', 'critical'].includes(rawSeverity)
    ? rawSeverity
    : 'moderate';

  const confidenceLevel = normalizeConfidence(parsed.confidenceLevel);

  return {
    suggestedHazard,
    suggestedSeverity,
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    imageObservations:
      typeof parsed.imageObservations === 'string' && parsed.imageObservations.trim()
        ? parsed.imageObservations.trim()
        : image
        ? 'Photo reviewed with citizen narrative.'
        : 'No photograph attached; classification based on citizen text only.',
    textSignals: normalizeStringArray(parsed.textSignals, [title]),
    credibilitySignals: normalizeStringArray(parsed.credibilitySignals, [
      'Awaiting moderator cross-check against official agency bulletins.',
    ]),
    recommendedAgency:
      typeof parsed.recommendedAgency === 'string' && parsed.recommendedAgency.trim()
        ? parsed.recommendedAgency.trim()
        : 'Disaster Management Centre (DMC — 117)',
    confidence: confidenceLevel,
    confidenceLevel,
    confidenceRationale:
      typeof parsed.confidenceRationale === 'string' && parsed.confidenceRationale.trim()
        ? parsed.confidenceRationale.trim()
        : image
        ? 'Derived from combined citizen text and uploaded field photo; unverified until moderator review.'
        : 'Derived from unverified citizen text without visual or gauge confirmation.',
    uncertainties: normalizeStringArray(parsed.uncertainties, [
      'Citizen submission has not yet been independently verified by field officers.',
    ]),
    sourceReferences: normalizeSourceReferences(parsed.sourceReferences),
    language,
    isAiClassification: true,
    model: GEMINI_MODEL,
    generatedAt: new Date().toISOString(),
  };
}

export async function runScenarioBrief(body: unknown) {
  if (!isPlainObject(body)) {
    throw new ValidationError('Request body must be a JSON object.');
  }

  const districtName = validateRequiredString(body.districtName, 'District name', 2, 100);
  const rawHazard = validateRequiredString(body.hazardType, 'Hazard type', 2, 80);
  const language = validateLanguage(body.language);
  const provinceName = validateOptionalString(body.provinceName, 'Province name', 100, 'Sri Lanka');
  const safeScore =
    typeof body.computedImpactScore === 'number' && Number.isFinite(body.computedImpactScore)
      ? Math.max(0, Math.min(100, body.computedImpactScore))
      : 0;
  const safePop =
    typeof body.estimatedAffectedPop === 'number' && Number.isFinite(body.estimatedAffectedPop)
      ? Math.max(0, Math.round(body.estimatedAffectedPop))
      : 0;
  const parameters = isPlainObject(body.parameters) ? body.parameters : {};
  const affectedCategories = Array.isArray(body.affectedCategories)
    ? body.affectedCategories.slice(0, 10)
    : [];

  const langLabel = getLanguageLabel(language);
  const ai = getGeminiClient();

  const response = await withGeminiRetry(() =>
    ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: JSON.stringify({
        targetLanguage: langLabel,
        districtName,
        provinceName,
        hazardType: rawHazard,
        parameters,
        computedImpactScore: safeScore,
        estimatedAffectedPop: safePop,
        affectedCategories,
        officialReferences: OFFICIAL_SRI_LANKA_SOURCES.map((s) => `${s.agency}: ${s.url}`),
      }),
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are analyzing a HYPOTHETICAL, DEMONSTRATION-ONLY impact simulation for Sri Lanka in ${langLabel}.
Strictly state that these outputs are NOT a real forecast or official warning. Highlight infrastructure bottlenecks, preparedness insights, confidenceLevel ('low'|'moderate'|'high'), confidenceRationale, modelingLimitations, and valid .gov.lk sourceReferences.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            criticalBottlenecks: { type: Type.ARRAY, items: { type: Type.STRING } },
            preparednessActions: { type: Type.ARRAY, items: { type: Type.STRING } },
            confidenceLevel: { type: Type.STRING },
            confidenceRationale: { type: Type.STRING },
            modelingLimitations: { type: Type.ARRAY, items: { type: Type.STRING } },
            sourceReferences: SOURCE_REFERENCE_SCHEMA,
          },
          required: [
            'executiveSummary',
            'criticalBottlenecks',
            'preparednessActions',
            'confidenceLevel',
            'confidenceRationale',
            'modelingLimitations',
            'sourceReferences',
          ],
        },
      },
    })
  );

  const parsed = parseJsonResponse(response.text);
  return {
    executiveSummary: typeof parsed.executiveSummary === 'string' ? parsed.executiveSummary : '',
    criticalBottlenecks: normalizeStringArray(parsed.criticalBottlenecks, []),
    preparednessActions: normalizeStringArray(parsed.preparednessActions, []),
    confidenceLevel: normalizeConfidence(parsed.confidenceLevel),
    confidenceRationale:
      typeof parsed.confidenceRationale === 'string' && parsed.confidenceRationale.trim()
        ? parsed.confidenceRationale.trim()
        : 'Hypothetical heuristic scenario sensitivity brief — not a calibrated hydrological forecast.',
    modelingLimitations: normalizeStringArray(parsed.modelingLimitations, [
      'Demonstration scenario weights only; does not replace live hydraulic or NBRO geotechnical modeling.',
    ]),
    sourceReferences: normalizeSourceReferences(parsed.sourceReferences),
    language,
    isSimulatedBrief: true,
    model: GEMINI_MODEL,
    generatedAt: new Date().toISOString(),
  };
}
