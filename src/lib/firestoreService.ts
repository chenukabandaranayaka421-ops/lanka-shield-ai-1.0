import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DISTRICTS_DATA,
  INITIAL_HAZARD_OBSERVATIONS,
  INITIAL_OFFICIAL_ALERTS,
  PROVINCES_DATA,
} from '../data/sriLankaData';
import {
  AiAnalysisRecord,
  AuditLogRecord,
  CommunityReportRecord,
  DistrictRecord,
  HazardObservationRecord,
  HazardType,
  LanguageCode,
  OfficialAlertRecord,
  OfficialAlertSeverity,
  ProvinceRecord,
  ReportStatus,
  SimulationRunRecord,
  UserProfileRecord,
  UserRole,
} from '../types/disaster';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';

function toIsoString(val: unknown, fallbackIso: string): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return fallbackIso;
}

export function sanitizeId(prefix: string): string {
  const randomPart = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export function clampStr(input: string, maxLen: number): string {
  return input.trim().slice(0, maxLen);
}

export async function resolveUserRole(user: User | null): Promise<UserRole> {
  if (!user || !user.emailVerified) return 'citizen';
  if (user.email === BOOTSTRAPPED_ADMIN_EMAIL) return 'admin';
  try {
    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    if (adminSnap.exists()) return 'admin';
    const reviewerSnap = await getDoc(doc(db, 'reviewers', user.uid));
    if (reviewerSnap.exists()) return 'reviewer';
    return 'citizen';
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `admins_or_reviewers/${user.uid}`);
  }
}

export async function checkIsAdmin(user: User | null): Promise<boolean> {
  return (await resolveUserRole(user)) === 'admin';
}

export async function ensureUserProfile(
  user: User,
  preferredLanguage: LanguageCode = 'en'
): Promise<UserProfileRecord> {
  const path = `users/${user.uid}`;
  const docRef = doc(db, 'users', user.uid);
  try {
    const existingSnap = await getDoc(docRef);
    const nowIso = new Date().toISOString();
    if (existingSnap.exists()) {
      const data = existingSnap.data();
      const rawRole = String(data.role || 'citizen');
      const normalizedRole: UserRole =
        rawRole === 'admin' || rawRole === 'reviewer' ? rawRole : 'citizen';
      return {
        uid: String(data.uid || user.uid),
        displayName: String(data.displayName || user.displayName || 'Citizen Responder'),
        email: String(data.email || user.email || ''),
        role: user.email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified ? 'admin' : normalizedRole,
        preferredLanguage: (data.preferredLanguage as LanguageCode) || 'en',
        homeDistrictId: data.homeDistrictId ? String(data.homeDistrictId) : undefined,
        createdAtIso: toIsoString(data.createdAt, nowIso),
        updatedAtIso: toIsoString(data.updatedAt, nowIso),
      };
    }

    const displayName = clampStr(user.displayName || user.email?.split('@')[0] || 'Sri Lanka User', 100);
    const email = clampStr(user.email || '', 160);
    const initialRole: UserRole =
      user.email === BOOTSTRAPPED_ADMIN_EMAIL && user.emailVerified ? 'admin' : 'citizen';

    await setDoc(docRef, {
      uid: user.uid,
      displayName,
      email,
      role: initialRole,
      preferredLanguage,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return {
      uid: user.uid,
      displayName,
      email,
      role: initialRole,
      preferredLanguage,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferredLanguage(
  user: User,
  preferredLanguage: LanguageCode
): Promise<void> {
  if (!user.emailVerified) return;
  const path = `users/${user.uid}`;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      preferredLanguage,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadPublicIntelligenceFromFirestore(): Promise<{
  provinces: ProvinceRecord[];
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  observations: HazardObservationRecord[];
  fromFirestore: boolean;
}> {
  try {
    const [provSnap, distSnap, alertSnap, obsSnap] = await Promise.all([
      getDocs(query(collection(db, 'provinces'), where('isPublic', '==', true), limit(20))),
      getDocs(query(collection(db, 'districts'), where('isPublic', '==', true), limit(30))),
      getDocs(query(collection(db, 'officialAlerts'), where('isPublic', '==', true), limit(40))),
      getDocs(query(collection(db, 'hazardObservations'), where('isPublic', '==', true), limit(40))),
    ]);

    const districtLookup: Record<string, DistrictRecord> = {};
    for (const d of DISTRICTS_DATA) {
      districtLookup[d.id] = d;
    }

    const provinces: ProvinceRecord[] = provSnap.empty
      ? PROVINCES_DATA
      : provSnap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            name: String(d.name),
            code: String(d.code),
            capital: String(d.capital),
            districtCount: Number(d.districtCount || 2),
            riskSummary: String(d.riskSummary || ''),
            isPublic: Boolean(d.isPublic),
            updatedAtIso: toIsoString(d.updatedAt, new Date().toISOString()),
          };
        });

    const districts: DistrictRecord[] = distSnap.empty
      ? DISTRICTS_DATA
      : DISTRICTS_DATA.map((base) => {
          const match = distSnap.docs.find((s) => s.id === base.id);
          if (!match) return base;
          const d = match.data();
          return {
            ...base,
            activeAlertLevel: d.activeAlertLevel || base.activeAlertLevel,
            primaryHazard: d.primaryHazard || base.primaryHazard,
            rainfall24hMm: Number(d.rainfall24hMm ?? base.rainfall24hMm),
            riverStageStatus: String(d.riverStageStatus || base.riverStageStatus),
            soilSaturationPct: Number(d.soilSaturationPct ?? base.soilSaturationPct),
            windGustKmh: Number(d.windGustKmh ?? base.windGustKmh),
            geeFloodIndex: Number(d.geeFloodIndex ?? base.geeFloodIndex),
            geeSlopeRisk: Number(d.geeSlopeRisk ?? base.geeSlopeRisk),
            sourceAgency: String(d.sourceAgency || base.sourceAgency),
            sourceUrl: String(d.sourceUrl || base.sourceUrl),
            isDemoBaseline: Boolean(d.isDemoBaseline ?? base.isDemoBaseline),
            updatedAtIso: toIsoString(d.updatedAt, base.updatedAtIso),
          };
        });

    const alerts: OfficialAlertRecord[] = alertSnap.empty
      ? INITIAL_OFFICIAL_ALERTS
      : alertSnap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            title: String(d.title),
            hazardType: d.hazardType as HazardType,
            severity: d.severity as OfficialAlertSeverity,
            status: (d.status as 'active' | 'archived') || 'active',
            districtId: String(d.districtId),
            provinceId: String(d.provinceId),
            issuingAgency: String(d.issuingAgency),
            sourceUrl: String(d.sourceUrl),
            officialInstructions: String(d.officialInstructions),
            isDemoRecord: Boolean(d.isDemoRecord),
            isPublic: Boolean(d.isPublic),
            createdByUid: String(d.createdByUid),
            createdAtIso: toIsoString(d.createdAt, new Date().toISOString()),
            updatedAtIso: toIsoString(d.updatedAt, new Date().toISOString()),
          };
        });

    const observations: HazardObservationRecord[] = obsSnap.empty
      ? INITIAL_HAZARD_OBSERVATIONS
      : obsSnap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            districtId: String(d.districtId),
            hazardType: d.hazardType as HazardType,
            observationLayer: d.observationLayer,
            metricValue: Number(d.metricValue),
            metricUnit: String(d.metricUnit),
            riskBand: d.riskBand,
            summary: String(d.summary),
            sourceName: String(d.sourceName),
            sourceUrl: String(d.sourceUrl),
            isDemoRecord: Boolean(d.isDemoRecord),
            isPublic: Boolean(d.isPublic),
            observedAtIso: toIsoString(d.observedAt, new Date().toISOString()),
          };
        });

    return {
      provinces,
      districts,
      alerts,
      observations,
      fromFirestore: !distSnap.empty || !alertSnap.empty,
    };
  } catch (error) {
    console.warn('Falling back to baseline Sri Lanka dataset while Firestore loads:', error);
    return {
      provinces: PROVINCES_DATA,
      districts: DISTRICTS_DATA,
      alerts: INITIAL_OFFICIAL_ALERTS,
      observations: INITIAL_HAZARD_OBSERVATIONS,
      fromFirestore: false,
    };
  }
}

export function subscribeOfficialAlerts(
  onUpdate: (alerts: OfficialAlertRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'officialAlerts';
  const q = query(collection(db, path), where('isPublic', '==', true), limit(40));
  return onSnapshot(
    q,
    (snap) => {
      if (snap.empty) {
        onUpdate(INITIAL_OFFICIAL_ALERTS);
        return;
      }
      const mapped = snap.docs
        .map((docSnap) => {
          const d = docSnap.data();
          return {
            id: String(d.id || docSnap.id),
            title: String(d.title),
            hazardType: d.hazardType as HazardType,
            severity: d.severity as OfficialAlertSeverity,
            status: (d.status as 'active' | 'archived') || 'active',
            districtId: String(d.districtId),
            provinceId: String(d.provinceId),
            issuingAgency: String(d.issuingAgency),
            sourceUrl: String(d.sourceUrl),
            officialInstructions: String(d.officialInstructions),
            isDemoRecord: Boolean(d.isDemoRecord),
            isPublic: Boolean(d.isPublic),
            createdByUid: String(d.createdByUid),
            createdAtIso: toIsoString(d.createdAt, new Date().toISOString()),
            updatedAtIso: toIsoString(d.updatedAt, new Date().toISOString()),
          };
        })
        .sort((a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime());
      onUpdate(mapped);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeCommunityReports(
  user: User,
  canModerate: boolean,
  onUpdate: (reports: CommunityReportRecord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = 'communityReports';

  if (canModerate) {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    return onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs.map((docSnap) => mapReportDoc(docSnap.id, docSnap.data()));
        onUpdate(mapped);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, path);
        } catch (wrapped) {
          onError(wrapped as Error);
        }
      }
    );
  }

  let verifiedRows: CommunityReportRecord[] = [];
  let ownRows: CommunityReportRecord[] = [];

  const mergeAndEmit = () => {
    const byId: Record<string, CommunityReportRecord> = {};
    for (const r of verifiedRows) byId[r.id] = r;
    for (const r of ownRows) byId[r.id] = r;
    const merged = Object.values(byId).sort(
      (a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime()
    );
    onUpdate(merged);
  };

  const verifiedQuery = query(
    collection(db, path),
    where('status', '==', 'verified'),
    limit(30)
  );
  const ownQuery = query(
    collection(db, path),
    where('reporterUid', '==', user.uid),
    limit(30)
  );

  const unsubVerified = onSnapshot(
    verifiedQuery,
    (snap) => {
      verifiedRows = snap.docs.map((d) => mapReportDoc(d.id, d.data()));
      mergeAndEmit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  const unsubOwn = onSnapshot(
    ownQuery,
    (snap) => {
      ownRows = snap.docs.map((d) => mapReportDoc(d.id, d.data()));
      mergeAndEmit();
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );

  return () => {
    unsubVerified();
    unsubOwn();
  };
}

function mapReportDoc(id: string, d: Record<string, unknown>): CommunityReportRecord {
  const nowIso = new Date().toISOString();
  return {
    id: String(d.id || id),
    reporterUid: String(d.reporterUid),
    reporterName: String(d.reporterName),
    districtId: String(d.districtId),
    locality: String(d.locality),
    lat: Number(d.lat),
    lng: Number(d.lng),
    hazardType: d.hazardType as HazardType,
    title: String(d.title),
    description: String(d.description),
    hasPhoto: Boolean(d.hasPhoto),
    photoPreviewDataUrl: d.photoPreviewDataUrl ? String(d.photoPreviewDataUrl) : undefined,
    status: (d.status as ReportStatus) || 'unverified',
    aiHazardCategory: d.aiHazardCategory ? String(d.aiHazardCategory) : undefined,
    aiSeveritySuggestion: d.aiSeveritySuggestion ? String(d.aiSeveritySuggestion) : undefined,
    aiSummary: d.aiSummary ? String(d.aiSummary) : undefined,
    reviewerNotes: d.reviewerNotes ? String(d.reviewerNotes) : undefined,
    reviewedByUid: d.reviewedByUid ? String(d.reviewedByUid) : undefined,
    createdAtIso: toIsoString(d.createdAt, nowIso),
    updatedAtIso: toIsoString(d.updatedAt, nowIso),
  };
}

export async function submitCommunityReport(
  user: User,
  payload: {
    districtId: string;
    locality: string;
    lat: number;
    lng: number;
    hazardType: HazardType;
    title: string;
    description: string;
    photoPreviewDataUrl?: string;
    aiHazardCategory?: string;
    aiSeveritySuggestion?: string;
    aiSummary?: string;
  }
): Promise<CommunityReportRecord> {
  const id = sanitizeId('rep');
  const path = `communityReports/${id}`;
  const clampedLat = Math.min(10.5, Math.max(5.0, payload.lat));
  const clampedLng = Math.min(82.5, Math.max(79.0, payload.lng));
  const safePhoto =
    payload.photoPreviewDataUrl && payload.photoPreviewDataUrl.length <= 115000
      ? payload.photoPreviewDataUrl
      : undefined;

  const docData: Record<string, unknown> = {
    id,
    reporterUid: user.uid,
    reporterName: clampStr(user.displayName || user.email?.split('@')[0] || 'Citizen', 80),
    districtId: payload.districtId,
    locality: clampStr(payload.locality, 120),
    lat: clampedLat,
    lng: clampedLng,
    hazardType: payload.hazardType,
    title: clampStr(payload.title, 140),
    description: clampStr(payload.description, 1500),
    hasPhoto: Boolean(safePhoto),
    status: 'unverified',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (safePhoto) docData.photoPreviewDataUrl = safePhoto;
  if (payload.aiHazardCategory) docData.aiHazardCategory = clampStr(payload.aiHazardCategory, 64);
  if (payload.aiSeveritySuggestion) docData.aiSeveritySuggestion = clampStr(payload.aiSeveritySuggestion, 32);
  if (payload.aiSummary) docData.aiSummary = clampStr(payload.aiSummary, 600);

  try {
    await setDoc(doc(db, 'communityReports', id), docData);
    const nowIso = new Date().toISOString();
    return {
      id,
      reporterUid: user.uid,
      reporterName: String(docData.reporterName),
      districtId: payload.districtId,
      locality: String(docData.locality),
      lat: clampedLat,
      lng: clampedLng,
      hazardType: payload.hazardType,
      title: String(docData.title),
      description: String(docData.description),
      hasPhoto: Boolean(safePhoto),
      photoPreviewDataUrl: safePhoto,
      status: 'unverified',
      aiHazardCategory: payload.aiHazardCategory,
      aiSeveritySuggestion: payload.aiSeveritySuggestion,
      aiSummary: payload.aiSummary,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function moderateCommunityReport(
  adminUser: User,
  reportId: string,
  nextStatus: ReportStatus,
  reviewerNotes: string
): Promise<void> {
  const path = `communityReports/${reportId}`;
  try {
    await updateDoc(doc(db, 'communityReports', reportId), {
      status: nextStatus,
      reviewerNotes: clampStr(reviewerNotes || `Status updated to ${nextStatus}`, 500),
      reviewedByUid: adminUser.uid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(adminUser, `REPORT_${nextStatus.toUpperCase()}`, 'communityReports', reportId, `Set status to ${nextStatus}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOfficialAlert(
  adminUser: User,
  payload: {
    title: string;
    hazardType: HazardType;
    severity: OfficialAlertSeverity;
    districtId: string;
    provinceId: string;
    issuingAgency: string;
    sourceUrl: string;
    officialInstructions: string;
    isDemoRecord: boolean;
  }
): Promise<OfficialAlertRecord> {
  const id = sanitizeId('alert');
  const path = `officialAlerts/${id}`;
  try {
    await setDoc(doc(db, 'officialAlerts', id), {
      id,
      title: clampStr(payload.title, 160),
      hazardType: payload.hazardType,
      severity: payload.severity,
      status: 'active',
      districtId: payload.districtId,
      provinceId: payload.provinceId,
      issuingAgency: clampStr(payload.issuingAgency, 120),
      sourceUrl: clampStr(payload.sourceUrl, 240),
      officialInstructions: clampStr(payload.officialInstructions, 1200),
      isDemoRecord: payload.isDemoRecord,
      isPublic: true,
      createdByUid: adminUser.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(adminUser, 'ALERT_CREATED', 'officialAlerts', id, `Created ${payload.severity} alert for ${payload.districtId}`);
    const nowIso = new Date().toISOString();
    return {
      id,
      ...payload,
      status: 'active',
      isPublic: true,
      createdByUid: adminUser.uid,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleOfficialAlertStatus(
  adminUser: User,
  alertId: string,
  nextStatus: 'active' | 'archived'
): Promise<void> {
  const path = `officialAlerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'officialAlerts', alertId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog(adminUser, `ALERT_${nextStatus.toUpperCase()}`, 'officialAlerts', alertId, `Changed alert status to ${nextStatus}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncOfficialWarningsToFirestore(
  adminUser: User,
  officialAlerts: OfficialAlertRecord[]
): Promise<{ addedCount: number; skippedCount: number }> {
  const candidates = officialAlerts.filter((a) => !a.isDemoRecord && a.isPublic).slice(0, 10);
  if (candidates.length === 0) {
    return { addedCount: 0, skippedCount: 0 };
  }

  try {
    const existingSnap = await getDocs(query(collection(db, 'officialAlerts'), limit(80)));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const existingUrls = new Set(
      existingSnap.docs.map((d) => String(d.data().sourceUrl || ''))
    );

    const toInsert = candidates.filter(
      (a) => !existingIds.has(a.id) && !existingUrls.has(a.sourceUrl)
    );
    const skippedCount = candidates.length - toInsert.length;

    if (toInsert.length === 0) {
      return { addedCount: 0, skippedCount };
    }

    const batch = writeBatch(db);
    for (const item of toInsert) {
      const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      batch.set(doc(db, 'officialAlerts', safeId), {
        id: safeId,
        title: clampStr(item.title.length >= 4 ? item.title : `Official Warning: ${item.title}`, 160),
        hazardType: item.hazardType,
        severity: item.severity,
        status: 'active',
        districtId: item.districtId,
        provinceId: item.provinceId,
        issuingAgency: clampStr(item.issuingAgency || 'Disaster Management Centre (DMC)', 120),
        sourceUrl: clampStr(item.sourceUrl || 'https://www.dmc.gov.lk', 240),
        officialInstructions: clampStr(
          item.officialInstructions.length >= 8
            ? item.officialInstructions
            : 'Refer to the official DMC bulletin for instructions.',
          1200
        ),
        isDemoRecord: false,
        isPublic: true,
        createdByUid: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    const auditId = sanitizeId('audit');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actorUid: adminUser.uid,
      actorEmail: clampStr(adminUser.email || 'admin@lankashield.lk', 160),
      action: 'OFFICIAL_WARNINGS_SYNCED',
      targetCollection: 'officialAlerts',
      targetId: clampStr(`sync_${toInsert.length}_bulletins`, 64),
      details: clampStr(
        `Synced ${toInsert.length} live DMC/Met/NBRO/Irrigation official warning(s) to Firestore`,
        500
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return { addedCount: toInsert.length, skippedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'officialAlerts');
  }
}

export async function seedSriLankaBaselineToFirestore(adminUser: User): Promise<void> {
  try {
    // Step 1: Write all 9 provinces first (districts rule checks exists(/provinces/{provinceId}))
    const provBatch = writeBatch(db);
    for (const p of PROVINCES_DATA) {
      provBatch.set(doc(db, 'provinces', p.id), {
        id: p.id,
        name: p.name,
        code: p.code,
        capital: p.capital,
        districtCount: p.districtCount,
        riskSummary: clampStr(p.riskSummary, 300),
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    }
    await provBatch.commit();

    // Step 2: Write all 25 districts + baseline demo official alerts + hazard observations
    const dataBatch = writeBatch(db);
    for (const d of DISTRICTS_DATA) {
      dataBatch.set(doc(db, 'districts', d.id), {
        id: d.id,
        name: d.name,
        provinceId: d.provinceId,
        provinceName: d.provinceName,
        code: d.code,
        lat: d.lat,
        lng: d.lng,
        populationEstimate: d.populationEstimate,
        activeAlertLevel: d.activeAlertLevel,
        primaryHazard: d.primaryHazard,
        rainfall24hMm: d.rainfall24hMm,
        riverStageStatus: clampStr(d.riverStageStatus, 64),
        soilSaturationPct: d.soilSaturationPct,
        windGustKmh: d.windGustKmh,
        geeFloodIndex: d.geeFloodIndex,
        geeSlopeRisk: d.geeSlopeRisk,
        sourceAgency: clampStr(d.sourceAgency, 120),
        sourceUrl: clampStr(d.sourceUrl, 240),
        isDemoBaseline: true,
        isPublic: true,
        updatedAt: serverTimestamp(),
      });
    }

    for (const a of INITIAL_OFFICIAL_ALERTS) {
      dataBatch.set(doc(db, 'officialAlerts', a.id), {
        id: a.id,
        title: clampStr(a.title, 160),
        hazardType: a.hazardType,
        severity: a.severity,
        status: a.status,
        districtId: a.districtId,
        provinceId: a.provinceId,
        issuingAgency: clampStr(a.issuingAgency, 120),
        sourceUrl: clampStr(a.sourceUrl, 240),
        officialInstructions: clampStr(a.officialInstructions, 1200),
        isDemoRecord: true,
        isPublic: true,
        createdByUid: adminUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const obs of INITIAL_HAZARD_OBSERVATIONS) {
      dataBatch.set(doc(db, 'hazardObservations', obs.id), {
        id: obs.id,
        districtId: obs.districtId,
        hazardType: obs.hazardType,
        observationLayer: obs.observationLayer,
        metricValue: obs.metricValue,
        metricUnit: obs.metricUnit,
        riskBand: obs.riskBand,
        summary: clampStr(obs.summary, 500),
        sourceName: clampStr(obs.sourceName, 120),
        sourceUrl: clampStr(obs.sourceUrl, 240),
        isDemoRecord: true,
        isPublic: true,
        observedAt: serverTimestamp(),
      });
    }

    await dataBatch.commit();
    await writeAuditLog(
      adminUser,
      'BASELINE_SYNC',
      'districts',
      'all_25_districts',
      'Synchronized 9 provinces, 25 districts, and baseline demo alerts/observations to Firestore'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'provinces_districts_seed');
  }
}

export async function saveAiAnalysis(
  user: User,
  payload: {
    districtId: string;
    language: LanguageCode;
    question: string;
    answerSummary: string;
    uncertainties?: string;
  }
): Promise<AiAnalysisRecord> {
  const id = sanitizeId('ai');
  const path = `aiAnalyses/${id}`;
  try {
    const docData: Record<string, unknown> = {
      id,
      userId: user.uid,
      districtId: payload.districtId,
      language: payload.language,
      question: clampStr(payload.question, 1000),
      answerSummary: clampStr(payload.answerSummary, 3000),
      createdAt: serverTimestamp(),
    };
    if (payload.uncertainties) {
      docData.uncertainties = clampStr(payload.uncertainties, 800);
    }
    await setDoc(doc(db, 'aiAnalyses', id), docData);
    return {
      id,
      userId: user.uid,
      districtId: payload.districtId,
      language: payload.language,
      question: String(docData.question),
      answerSummary: String(docData.answerSummary),
      uncertainties: payload.uncertainties ? clampStr(payload.uncertainties, 800) : undefined,
      createdAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserAiAnalyses(user: User): Promise<AiAnalysisRecord[]> {
  const path = 'aiAnalyses';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('userId', '==', user.uid), limit(20))
    );
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          userId: String(d.userId),
          districtId: String(d.districtId),
          language: (d.language as LanguageCode) || 'en',
          question: String(d.question),
          answerSummary: String(d.answerSummary),
          uncertainties: d.uncertainties ? String(d.uncertainties) : undefined,
          createdAtIso: toIsoString(d.createdAt, new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSimulationRun(
  user: User,
  payload: {
    districtId: string;
    hazardType: HazardType;
    intensityInput: number;
    saturationInput: number;
    mitigationInput: number;
    computedImpactScore: number;
    estimatedAffectedPop: number;
  }
): Promise<SimulationRunRecord> {
  const id = sanitizeId('sim');
  const path = `simulationRuns/${id}`;
  try {
    await setDoc(doc(db, 'simulationRuns', id), {
      id,
      userId: user.uid,
      districtId: payload.districtId,
      hazardType: payload.hazardType,
      intensityInput: payload.intensityInput,
      saturationInput: payload.saturationInput,
      mitigationInput: payload.mitigationInput,
      computedImpactScore: payload.computedImpactScore,
      estimatedAffectedPop: Math.round(payload.estimatedAffectedPop),
      isSimulated: true,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      userId: user.uid,
      ...payload,
      estimatedAffectedPop: Math.round(payload.estimatedAffectedPop),
      isSimulated: true,
      createdAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadUserSimulationRuns(user: User): Promise<SimulationRunRecord[]> {
  const path = 'simulationRuns';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('userId', '==', user.uid), limit(20))
    );
    return snap.docs
      .map((docSnap) => {
        const d = docSnap.data();
        return {
          id: String(d.id || docSnap.id),
          userId: String(d.userId),
          districtId: String(d.districtId),
          hazardType: d.hazardType as HazardType,
          intensityInput: Number(d.intensityInput),
          saturationInput: Number(d.saturationInput),
          mitigationInput: Number(d.mitigationInput),
          computedImpactScore: Number(d.computedImpactScore),
          estimatedAffectedPop: Number(d.estimatedAffectedPop),
          isSimulated: Boolean(d.isSimulated),
          createdAtIso: toIsoString(d.createdAt, new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function writeAuditLog(
  adminUser: User,
  action: string,
  targetCollection: string,
  targetId: string,
  details: string
): Promise<void> {
  const id = sanitizeId('audit');
  const path = `auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      id,
      actorUid: adminUser.uid,
      actorEmail: clampStr(adminUser.email || 'admin@lankashield.lk', 160),
      action: clampStr(action, 80),
      targetCollection: clampStr(targetCollection, 64),
      targetId: clampStr(targetId, 64),
      details: clampStr(details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadAuditLogs(): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(40))
    );
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: String(d.id || docSnap.id),
        actorUid: String(d.actorUid),
        actorEmail: String(d.actorEmail),
        action: String(d.action),
        targetCollection: String(d.targetCollection),
        targetId: String(d.targetId),
        details: String(d.details),
        createdAtIso: toIsoString(d.createdAt, new Date().toISOString()),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadUsersForAdmin(): Promise<UserProfileRecord[]> {
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(50)));
    const nowIso = new Date().toISOString();
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const rawRole = String(d.role || 'citizen');
      const role: UserRole =
        rawRole === 'admin' || rawRole === 'reviewer' ? rawRole : 'citizen';
      return {
        uid: String(d.uid || docSnap.id),
        displayName: String(d.displayName || 'User'),
        email: String(d.email || ''),
        role,
        preferredLanguage: (d.preferredLanguage as LanguageCode) || 'en',
        homeDistrictId: d.homeDistrictId ? String(d.homeDistrictId) : undefined,
        createdAtIso: toIsoString(d.createdAt, nowIso),
        updatedAtIso: toIsoString(d.updatedAt, nowIso),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function assignUserRole(
  adminUser: User,
  targetUser: UserProfileRecord,
  nextRole: UserRole
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      role: nextRole,
      updatedAt: serverTimestamp(),
    });

    const reviewerRef = doc(db, 'reviewers', targetUser.uid);
    const adminRef = doc(db, 'admins', targetUser.uid);

    if (nextRole === 'reviewer') {
      batch.set(reviewerRef, {
        uid: targetUser.uid,
        email: clampStr(targetUser.email, 160),
        grantedByUid: adminUser.uid,
        grantedAt: serverTimestamp(),
      });
      batch.delete(adminRef);
    } else if (nextRole === 'admin') {
      batch.set(adminRef, {
        uid: targetUser.uid,
        email: clampStr(targetUser.email, 160),
        grantedByUid: adminUser.uid,
        grantedAt: serverTimestamp(),
      });
      batch.delete(reviewerRef);
    } else {
      batch.delete(reviewerRef);
      batch.delete(adminRef);
    }

    const auditId = sanitizeId('audit');
    batch.set(doc(db, 'auditLogs', auditId), {
      id: auditId,
      actorUid: adminUser.uid,
      actorEmail: clampStr(adminUser.email || 'admin@lankashield.lk', 160),
      action: 'ROLE_ASSIGNED',
      targetCollection: 'users',
      targetId: clampStr(targetUser.uid, 64),
      details: clampStr(`Assigned role '${nextRole}' to ${targetUser.email}`, 500),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
