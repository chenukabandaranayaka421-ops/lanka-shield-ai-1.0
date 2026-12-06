import { DISTRICTS_DATA } from '../src/data/sriLankaData';
import {
  HazardType,
  OfficialAlertRecord,
  OfficialAlertSeverity,
  OfficialWarningsPayload,
} from '../src/types/disaster';

const CACHE_TTL_MS = 5 * 60 * 1000; // 5-minute cache for official DMC portal feeds
let cachedPayload: OfficialWarningsPayload | null = null;
let cachedAtMs = 0;
let inFlightFetch: Promise<OfficialWarningsPayload> | null = null;

interface DmcFeedConfig {
  reportTypeId: number;
  maxItems: number;
  defaultAgency: string;
  defaultHazard: HazardType;
  portalUrl: string;
}

const DMC_FEEDS: DmcFeedConfig[] = [
  {
    reportTypeId: 2,
    maxItems: 5,
    defaultAgency: 'Dept. of Meteorology / DMC',
    defaultHazard: 'extreme_rainfall',
    portalUrl: 'https://www.dmc.gov.lk/index.php?option=com_dmcreports&view=reports&report_type_id=2&lang=en',
  },
  {
    reportTypeId: 5,
    maxItems: 3,
    defaultAgency: 'NBRO / DMC',
    defaultHazard: 'landslide',
    portalUrl: 'https://www.dmc.gov.lk/index.php?option=com_dmcreports&view=reports&report_type_id=5&lang=en',
  },
  {
    reportTypeId: 6,
    maxItems: 3,
    defaultAgency: 'Irrigation Dept. / DMC',
    defaultHazard: 'flood',
    portalUrl: 'https://www.dmc.gov.lk/index.php?option=com_dmcreports&view=reports&report_type_id=6&lang=en',
  },
  {
    reportTypeId: 1,
    maxItems: 2,
    defaultAgency: 'Disaster Management Centre (DMC 117)',
    defaultHazard: 'flood',
    portalUrl: 'https://www.dmc.gov.lk/index.php?option=com_dmcreports&view=reports&report_type_id=1&lang=en',
  },
];

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stableShortHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizeTitle(rawTitle: string, reportTypeId: number): string {
  const cleaned = decodeHtmlEntities(rawTitle);
  const lower = cleaned.toLowerCase();
  if (lower === 'water level') {
    return 'River Water Level & Rainfall Bulletin';
  }
  if (lower === 'landslide ew report') {
    return 'NBRO Landslide Early Warning Bulletin';
  }
  if (lower === 'situation report' && reportTypeId === 1) {
    return 'DMC National Disaster Situation Report';
  }
  // Capitalize first char cleanly if lowercase
  if (cleaned.length > 0 && cleaned[0] === cleaned[0].toLowerCase()) {
    return cleaned[0].toUpperCase() + cleaned.slice(1);
  }
  return cleaned;
}

function detectDistrictAndProvince(
  title: string,
  pdfPath: string,
  reportTypeId: number
): { districtId: string; provinceId: string; isNationalScope: boolean } {
  const combined = `${title} ${pdfPath}`.toLowerCase();
  for (const dist of DISTRICTS_DATA) {
    const idNorm = dist.id.replace('_', ' ');
    if (
      combined.includes(dist.name.toLowerCase()) ||
      combined.includes(idNorm)
    ) {
      return { districtId: dist.id, provinceId: dist.provinceId, isNationalScope: false };
    }
  }

  if (combined.includes('bay of bengal') || combined.includes('cyclone') || combined.includes('depression') || combined.includes('low-pressure') || combined.includes('low pressure')) {
    return { districtId: 'trincomalee', provinceId: 'eastern', isNationalScope: true };
  }
  if (combined.includes('multiday') || combined.includes('sea') || combined.includes('marine') || combined.includes('naval') || combined.includes('fisher')) {
    return { districtId: 'galle', provinceId: 'southern', isNationalScope: true };
  }
  if (reportTypeId === 5 || combined.includes('landslide')) {
    return { districtId: 'ratnapura', provinceId: 'sabaragamuwa', isNationalScope: true };
  }
  if (reportTypeId === 6 || combined.includes('water level') || combined.includes('flood')) {
    return { districtId: 'ratnapura', provinceId: 'sabaragamuwa', isNationalScope: true };
  }
  if (combined.includes('heavy rain') || combined.includes('thunderstorm')) {
    return { districtId: 'colombo', provinceId: 'western', isNationalScope: true };
  }
  return { districtId: 'colombo', provinceId: 'western', isNationalScope: true };
}

function deriveHazardType(title: string, feedDefault: HazardType): HazardType {
  const lower = title.toLowerCase();
  if (lower.includes('landslide') || lower.includes('slope')) return 'landslide';
  if (lower.includes('thunderstorm') || lower.includes('lightning')) {
    return 'extreme_rainfall';
  }
  if (
    lower.includes('low-pressure') ||
    lower.includes('low pressure') ||
    lower.includes('depression') ||
    lower.includes('cyclone') ||
    lower.includes('cyclonic storm')
  ) {
    return 'cyclone';
  }
  if (lower.includes('multiday') || lower.includes('sea') || lower.includes('coastal') || lower.includes('swell')) {
    return 'coastal';
  }
  if (lower.includes('water level') || lower.includes('flood') || lower.includes('spill')) {
    return 'flood';
  }
  if (lower.includes('heavy rain') || lower.includes('rain')) {
    return 'extreme_rainfall';
  }
  return feedDefault;
}

function deriveSeverity(title: string, reportTypeId: number, pdfUrl: string): OfficialAlertSeverity {
  const lower = `${title} ${pdfUrl}`.toLowerCase();
  if (
    lower.includes('red') ||
    lower.includes('critical') ||
    lower.includes('major flood') ||
    lower.includes('evacuat') ||
    lower.includes('level 3')
  ) {
    return 'critical';
  }
  if (
    lower.includes('warning') ||
    lower.includes('heavy rain') ||
    lower.includes('thunderstorm') ||
    lower.includes('cyclone') ||
    lower.includes('depression') ||
    lower.includes('low-pressure') ||
    lower.includes('low pressure') ||
    reportTypeId === 5
  ) {
    return 'warning';
  }
  if (lower.includes('water level') || lower.includes('multiday') || reportTypeId === 6) {
    return 'watch';
  }
  return 'advisory';
}

function buildOfficialSummary(
  title: string,
  agency: string,
  dateStr: string,
  timeStr: string,
  reportTypeId: number
): string {
  const timestamp = `${dateStr} at ${timeStr} SLT`;
  if (reportTypeId === 2) {
    return `Official weather bulletin "${title}" published ${timestamp} by ${agency}. Open the official PDF bulletin for affected regions, valid hours, and public safety precautions. Emergency hotline: DMC 117.`;
  }
  if (reportTypeId === 5) {
    return `Official landslide early warning report published ${timestamp} by ${agency}. Residents in steep hill-country slopes should review the full district/DS-division PDF level (Yellow/Amber/Red) and call 117 if cracks or muddy seepage appear.`;
  }
  if (reportTypeId === 6) {
    return `Official Irrigation Department river basin water-level & rainfall status published ${timestamp}. Open the official hydro-station PDF for Kelani, Kalu, Gin, Nilwala, Attanagalu Oya, and Mahaweli gauge readings.`;
  }
  return `Official Disaster Management Centre national situation report issued ${timestamp}. Open the official PDF for verified district-level impacts, relief status, and DMC 117 instructions.`;
}

function toSriLankaIso(dateStr: string, timeStr: string): string {
  const cleanTime = /^\d{2}:\d{2}$/.test(timeStr) ? `${timeStr}:00` : '00:00:00';
  const parsed = new Date(`${dateStr}T${cleanTime}+05:30`);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString();
  }
  return parsed.toISOString();
}

async function fetchHtmlWithTimeout(url: string, timeoutMs = 9000): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'LankaShieldAI/1.0 (+https://www.dmc.gov.lk)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseDmcReportTable(html: string, feed: DmcFeedConfig): OfficialAlertRecord[] {
  const tbodyMatch = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  const section = tbodyMatch ? tbodyMatch[1] : html;
  const rows = [...section.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  const parsedAlerts: OfficialAlertRecord[] = [];

  for (const row of rows) {
    if (parsedAlerts.length >= feed.maxItems) break;

    const rowHtml = row[1];
    const pdfMatch = rowHtml.match(/href=["']([^"']*\.pdf[^"']*)["']/i);
    if (!pdfMatch) continue;

    const cells = [...rowHtml.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((c) =>
      decodeHtmlEntities(c[1].replace(/<[^>]+>/g, ' '))
    );
    if (cells.length < 3) continue;

    const rawTitle = cells[0];
    const dateStr = cells[1];
    const timeStr = cells[2];

    if (!rawTitle || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;

    const title = normalizeTitle(rawTitle, feed.reportTypeId).slice(0, 160);
    const pdfRelOrAbs = pdfMatch[1].trim();
    const sourceUrl = (
      pdfRelOrAbs.startsWith('http')
        ? pdfRelOrAbs
        : `https://www.dmc.gov.lk${pdfRelOrAbs.startsWith('/') ? '' : '/'}${pdfRelOrAbs}`
    ).slice(0, 240);

    const { districtId, provinceId, isNationalScope } = detectDistrictAndProvince(
      title,
      sourceUrl,
      feed.reportTypeId
    );
    const hazardType = deriveHazardType(title, feed.defaultHazard);
    const severity = deriveSeverity(title, feed.reportTypeId, sourceUrl);
    const isoTimestamp = toSriLankaIso(dateStr, timeStr);
    const compactDate = dateStr.replace(/-/g, '');
    const id = `dmc_t${feed.reportTypeId}_${compactDate}_${stableShortHash(sourceUrl)}`.slice(0, 64);

    parsedAlerts.push({
      id,
      title,
      hazardType,
      severity,
      status: 'active',
      districtId,
      provinceId,
      issuingAgency: feed.defaultAgency.slice(0, 120),
      sourceUrl,
      officialInstructions: buildOfficialSummary(
        title,
        feed.defaultAgency,
        dateStr,
        timeStr || '00:00',
        feed.reportTypeId
      ).slice(0, 1200),
      isDemoRecord: false,
      isPublic: true,
      createdByUid: 'official_dmc_feed',
      createdAtIso: isoTimestamp,
      updatedAtIso: isoTimestamp,
      isNationalScope,
      publishedTimeLabel: `${dateStr} ${timeStr || ''} SLT`.trim(),
    });
  }

  return parsedAlerts;
}

export async function getSriLankaOfficialWarnings(
  forceRefresh = false
): Promise<OfficialWarningsPayload> {
  const now = Date.now();
  if (!forceRefresh && cachedPayload && now - cachedAtMs < CACHE_TTL_MS) {
    return { ...cachedPayload, cached: true };
  }

  if (inFlightFetch) {
    return inFlightFetch;
  }

  inFlightFetch = (async () => {
    try {
      const results = await Promise.allSettled(
        DMC_FEEDS.map(async (feed) => {
          const html = await fetchHtmlWithTimeout(feed.portalUrl);
          return parseDmcReportTable(html, feed);
        })
      );

      const collected: OfficialAlertRecord[] = [];
      const seenUrls = new Set<string>();

      for (const r of results) {
        if (r.status === 'fulfilled') {
          for (const item of r.value) {
            if (!seenUrls.has(item.sourceUrl)) {
              seenUrls.add(item.sourceUrl);
              collected.push(item);
            }
          }
        }
      }

      collected.sort(
        (a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime()
      );

      if (collected.length === 0 && cachedPayload) {
        return { ...cachedPayload, cached: true };
      }

      const payload: OfficialWarningsPayload = {
        fetchedAtIso: new Date().toISOString(),
        source: 'Disaster Management Centre (dmc.gov.lk) · Met Dept · NBRO · Irrigation Dept',
        cached: false,
        alerts: collected,
      };

      if (collected.length > 0) {
        cachedPayload = payload;
        cachedAtMs = Date.now();
      }
      return payload;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}
