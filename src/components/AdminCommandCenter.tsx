import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileText,
  Loader2,
  Lock,
  LogIn,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { HAZARD_METADATA, OFFICIAL_AGENCIES } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/firebase';
import {
  assignUserRole,
  createOfficialAlert,
  loadAuditLogs,
  loadUsersForAdmin,
  moderateCommunityReport,
  seedSriLankaBaselineToFirestore,
  syncOfficialWarningsToFirestore,
  toggleOfficialAlertStatus,
} from '../lib/firestoreService';
import {
  AuditLogRecord,
  CommunityReportRecord,
  DistrictRecord,
  HazardType,
  OfficialAlertRecord,
  OfficialAlertSeverity,
  ReportStatus,
  UserProfileRecord,
  UserRole,
} from '../types/disaster';

interface AdminCommandCenterProps {
  user: User | null;
  userRole: UserRole;
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  liveOfficialAlerts?: OfficialAlertRecord[];
  reports: CommunityReportRecord[];
  fromFirestore: boolean;
  onRequireSignIn: () => void;
  onRefreshPublicData: () => Promise<void>;
  onRefreshOfficialWarnings?: () => Promise<void>;
  onBackToDashboard?: () => void;
}

export const AdminCommandCenter: React.FC<AdminCommandCenterProps> = ({
  user,
  userRole,
  districts,
  alerts,
  liveOfficialAlerts = [],
  reports,
  fromFirestore,
  onRequireSignIn,
  onRefreshPublicData,
  onRefreshOfficialWarnings,
  onBackToDashboard,
}) => {
  const { t, districtName, hazardLabel, severityLabel, reportStatusLabel } = useLanguage();
  const isOwnerAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const isAdmin = isOwnerAdmin || userRole === 'admin';
  const isReviewerOrAdmin = isAdmin || userRole === 'reviewer';

  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [userProfiles, setUserProfiles] = useState<UserProfileRecord[]>([]);
  const [reviewerNotesById, setReviewerNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Create Official Alert Form (Admin-only)
  const [newTitle, setNewTitle] = useState('');
  const [newDistrictId, setNewDistrictId] = useState(districts[0]?.id || 'ratnapura');
  const [newHazard, setNewHazard] = useState<HazardType>('flood');
  const [newSeverity, setNewSeverity] = useState<OfficialAlertSeverity>('warning');
  const [newAgency, setNewAgency] = useState('Disaster Management Centre (DMC)');
  const [newSourceUrl, setNewSourceUrl] = useState('https://www.dmc.gov.lk');
  const [newInstructions, setNewInstructions] = useState('');
  const [publishAsOfficial, setPublishAsOfficial] = useState(true);
  const [creatingAlert, setCreatingAlert] = useState(false);
  const [syncingLiveWarnings, setSyncingLiveWarnings] = useState(false);

  const refreshAudits = async () => {
    if (!user || !isReviewerOrAdmin) return;
    try {
      const logs = await loadAuditLogs();
      setAuditLogs(logs);
    } catch (err) {
      console.error('Audit load error:', err);
    }
  };

  const refreshUsers = async () => {
    if (!user || !isAdmin) return;
    try {
      const profiles = await loadUsersForAdmin();
      setUserProfiles(profiles);
    } catch (err) {
      console.error('User directory load error:', err);
    }
  };

  useEffect(() => {
    refreshAudits();
    refreshUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, userRole]);

  if (!user) {
    return (
      <div className="panel-surface border border-slate-800/90 rounded-xl p-10 text-center space-y-4 max-w-xl mx-auto">
        <Lock className="w-8 h-8 text-cyan-400 mx-auto" />
        <h2 className="text-lg font-display font-bold text-slate-100">
          {t('adminAuthRequired')}
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          {t('adminAuthSub')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onRequireSignIn}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            {t('signInGoogle')}
          </button>
          {onBackToDashboard && (
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              {t('backToDashboard')}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!isReviewerOrAdmin) {
    return (
      <div className="bg-[#0B1629] border border-amber-500/30 rounded-xl p-8 text-center space-y-3 max-w-xl mx-auto">
        <ShieldCheck className="w-8 h-8 text-amber-400 mx-auto" />
        <h2 className="text-lg font-display font-bold text-slate-100">
          {t('roleRequiredTitle')}
        </h2>
        <p className="text-xs text-slate-300 leading-relaxed">
          <span className="font-mono text-cyan-300">{user.email}</span> (
          <span className="font-mono uppercase text-amber-300">{userRole}</span>)
        </p>
        {onBackToDashboard && (
          <div className="pt-2">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#060D1A] border border-slate-700 text-xs font-medium text-slate-200 hover:border-slate-500 cursor-pointer"
            >
              {t('backToDashboard')}
            </button>
          </div>
        )}
      </div>
    );
  }

  const handleModerate = async (reportId: string, status: ReportStatus) => {
    setBusyId(reportId);
    setFeedback(null);
    try {
      await moderateCommunityReport(user, reportId, status, reviewerNotesById[reportId] || '');
      setFeedback({ type: 'ok', msg: `Report ${reportId} updated to ${status} and logged.` });
      await refreshAudits();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update report status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSeedBaseline = async () => {
    if (!isAdmin) return;
    setSyncing(true);
    setFeedback(null);
    try {
      await seedSriLankaBaselineToFirestore(user);
      await onRefreshPublicData();
      await refreshAudits();
      setFeedback({
        type: 'ok',
        msg: 'Synchronized all 9 provinces, 25 districts, and baseline demonstration alerts to Cloud Firestore.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Firestore baseline sync failed.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (newTitle.trim().length < 4 || newInstructions.trim().length < 8) {
      setFeedback({ type: 'err', msg: 'Enter alert title (4+ chars) and instructions (8+ chars).' });
      return;
    }
    const dist = districts.find((d) => d.id === newDistrictId) || districts[0];
    setCreatingAlert(true);
    setFeedback(null);
    try {
      await createOfficialAlert(user, {
        title: newTitle.trim(),
        hazardType: newHazard,
        severity: newSeverity,
        districtId: dist.id,
        provinceId: dist.provinceId,
        issuingAgency: newAgency,
        sourceUrl: newSourceUrl,
        officialInstructions: newInstructions.trim(),
        isDemoRecord: !publishAsOfficial,
      });
      setNewTitle('');
      setNewInstructions('');
      await onRefreshPublicData();
      await refreshAudits();
      setFeedback({ type: 'ok', msg: `Advisory published for ${dist.name} District and logged.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to create official alert.',
      });
    } finally {
      setCreatingAlert(false);
    }
  };

  const handleSyncLiveOfficialWarnings = async () => {
    if (!isAdmin) return;
    setSyncingLiveWarnings(true);
    setFeedback(null);
    try {
      if (onRefreshOfficialWarnings) {
        await onRefreshOfficialWarnings();
      }
      const res = await syncOfficialWarningsToFirestore(user, liveOfficialAlerts);
      await onRefreshPublicData();
      await refreshAudits();
      setFeedback({
        type: 'ok',
        msg: `Synced ${res.addedCount} new live official warning(s) to Firestore (${res.skippedCount} already persisted).`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to sync live official warnings.',
      });
    } finally {
      setSyncingLiveWarnings(false);
    }
  };

  const handleToggleAlert = async (alert: OfficialAlertRecord) => {
    if (!isAdmin) return;
    setBusyId(alert.id);
    setFeedback(null);
    try {
      const nextStatus = alert.status === 'active' ? 'archived' : 'active';
      await toggleOfficialAlertStatus(user, alert.id, nextStatus);
      await onRefreshPublicData();
      await refreshAudits();
      setFeedback({ type: 'ok', msg: `Alert ${alert.id} set to ${nextStatus}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update alert status.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (profile: UserProfileRecord, nextRole: UserRole) => {
    if (!isAdmin) return;
    setBusyId(`role_${profile.uid}`);
    setFeedback(null);
    try {
      await assignUserRole(user, profile, nextRole);
      await refreshUsers();
      await refreshAudits();
      setFeedback({
        type: 'ok',
        msg: `Updated ${profile.email} to role '${nextRole}' and recorded audit entry.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to assign user role.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Bar & Firestore Sync */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-display font-bold text-slate-100">
              {isAdmin ? t('adminTitle') : t('reviewerTitle')}
            </h2>
            <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30 font-mono text-[11px] uppercase text-cyan-300">
              {userRole}
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            <span className="font-mono text-cyan-400">{user.email}</span> ·{' '}
            <strong className="text-slate-200">
              {fromFirestore ? t('firestoreSynced') : t('baselineRef')}
            </strong>
          </p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {liveOfficialAlerts.length > 0 && (
              <button
                type="button"
                onClick={handleSyncLiveOfficialWarnings}
                disabled={syncingLiveWarnings}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold text-xs hover:bg-emerald-500/25 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {syncingLiveWarnings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                {t('syncLiveWarningsBtn')}
              </button>
            )}
            <button
              type="button"
              onClick={handleSeedBaseline}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {syncing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Database className="w-4 h-4" />}
              {t('syncBaselineBtn')}
            </button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2.5 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/10 border-red-500/30 text-red-200'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{feedback.msg}</span>
        </div>
      )}

      {/* Citizen Reports Moderation Queue (Reviewers & Admins) */}
      <div className="panel-surface border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-display font-semibold text-slate-100">
            {t('moderationQueueTitle', { count: reports.length })}
          </h3>
          <span className="text-xs text-slate-400">{t('writesAuditLog')}</span>
        </div>
        <div className="divide-y divide-slate-800/80">
          {reports.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              {t('noReportsSubmitted')}
            </div>
          ) : (
            reports.map((rep) => (
              <div key={rep.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono uppercase text-cyan-400">
                      {reportStatusLabel(rep.status)}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="font-semibold text-slate-100">{rep.title}</span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-300">{districtName(rep.districtId)}</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {rep.reporterName} · {new Date(rep.createdAtIso).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-3">
                  {rep.photoPreviewDataUrl && (
                    <img
                      src={rep.photoPreviewDataUrl}
                      alt={rep.title}
                      className="w-full sm:w-32 h-24 object-cover rounded-lg border border-slate-800 shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-2">
                    <p className="text-xs text-slate-300 leading-relaxed">{rep.description}</p>
                    {rep.aiSummary && (
                      <div className="text-[11px] text-cyan-300 bg-[#060D1A] border border-slate-800 rounded-md px-3 py-1.5">
                        {t('aiTriageLabel')} ({hazardLabel(rep.hazardType, true)} ·{' '}
                        {rep.aiSeveritySuggestion || 'unrated'}): {rep.aiSummary}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    placeholder={t('optionalModeratorNote')}
                    value={reviewerNotesById[rep.id] ?? rep.reviewerNotes ?? ''}
                    onChange={(e) =>
                      setReviewerNotesById((prev) => ({ ...prev, [rep.id]: e.target.value }))
                    }
                    className="flex-1 bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleModerate(rep.id, 'under_review')}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-cyan-300 hover:border-cyan-400 cursor-pointer whitespace-nowrap"
                    >
                      {t('underReviewBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleModerate(rep.id, 'verified')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> {t('verifyBtn')}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => handleModerate(rep.id, 'rejected')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-xs hover:bg-red-500/30 cursor-pointer whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" /> {t('rejectBtn')}
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Official Alerts Manager (Admin Write / Reviewer Read-Only) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {isAdmin ? (
          <form
            onSubmit={handleCreateAlert}
            className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3"
          >
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('publishAdvisoryTitle')}
            </h3>
            <input
              type="text"
              placeholder={t('advisoryTitlePlaceholder')}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newDistrictId}
                onChange={(e) => setNewDistrictId(e.target.value)}
                className="bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
              >
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {districtName(d.id, d.name)}
                  </option>
                ))}
              </select>
              <select
                value={newHazard}
                onChange={(e) => setNewHazard(e.target.value as HazardType)}
                className="bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
              >
                {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h) => (
                  <option key={h} value={h}>
                    {hazardLabel(h, true)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as OfficialAlertSeverity)}
                className="bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
              >
                <option value="advisory">{severityLabel('advisory')}</option>
                <option value="watch">{severityLabel('watch')}</option>
                <option value="warning">{severityLabel('warning')}</option>
                <option value="critical">{severityLabel('critical')}</option>
              </select>
              <input
                type="text"
                value={newAgency}
                onChange={(e) => setNewAgency(e.target.value)}
                placeholder={t('issuingAgencyPlaceholder')}
                className="bg-[#060D1A] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
              />
            </div>
            <input
              type="url"
              value={newSourceUrl}
              onChange={(e) => setNewSourceUrl(e.target.value)}
              placeholder="https://www.dmc.gov.lk"
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
            />
            <textarea
              rows={3}
              value={newInstructions}
              onChange={(e) => setNewInstructions(e.target.value)}
              placeholder={t('officialGuidancePlaceholder')}
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg p-3 text-xs text-slate-100"
            />
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={publishAsOfficial}
                onChange={(e) => setPublishAsOfficial(e.target.checked)}
                className="accent-cyan-500 rounded cursor-pointer"
              />
              <span>{t('publishAsOfficialLabel')}</span>
            </label>
            <button
              type="submit"
              disabled={creatingAlert}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer"
            >
              {creatingAlert ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {t('publishAlertBtn')}
            </button>
          </form>
        ) : (
          <div className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-5 flex flex-col justify-center items-center text-center space-y-2">
            <Lock className="w-6 h-6 text-amber-400" />
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('officialAlertsRestricted')}
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              {t('officialDisclaimerShort')}
            </p>
          </div>
        )}

        <div className="lg:col-span-7 panel-surface border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('alertsRecordsTitle', { count: alerts.length })}
            </h3>
            <button
              type="button"
              onClick={onRefreshPublicData}
              className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> {t('refresh')}
            </button>
          </div>
          <div className="divide-y divide-slate-800/70 max-h-[340px] overflow-y-auto">
            {alerts.map((a) => (
              <div key={a.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                        a.isDemoRecord
                          ? 'bg-slate-800 border-slate-700 text-slate-400'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                      }`}
                    >
                      {a.isDemoRecord ? t('demoReference') : t('officialBadge')}
                    </span>
                    <span className="font-semibold text-slate-100">{a.title}</span>
                  </div>
                  <div className="text-slate-400">
                    {districtName(a.districtId)} · {severityLabel(a.severity)} · {a.status} · {a.issuingAgency}
                  </div>
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    onClick={() => handleToggleAlert(a)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200 hover:border-cyan-500 cursor-pointer whitespace-nowrap"
                  >
                    {a.status === 'active' ? t('archive') : t('reactivate')}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Role-Based Access Management (Admin-only) */}
      {isAdmin && (
        <div className="panel-surface border border-slate-800/90 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-display font-semibold text-slate-100">
                {t('rbacTitle', { count: userProfiles.length })}
              </h3>
            </div>
            <span className="text-xs text-slate-400">
              Firestore RBAC
            </span>
          </div>
          <div className="divide-y divide-slate-800/70 max-h-64 overflow-y-auto text-xs">
            {userProfiles.length === 0 ? (
              <div className="p-6 text-center text-slate-400">
                {t('noReportsSubmitted')}
              </div>
            ) : (
              userProfiles.map((prof) => (
                <div
                  key={prof.uid}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-medium text-slate-100">
                      {prof.displayName}{' '}
                      <span className="font-mono text-[11px] text-cyan-400">({prof.email})</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">UID: {prof.uid}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {(['citizen', 'reviewer', 'admin'] as UserRole[]).map((roleOption) => {
                      const active = prof.role === roleOption;
                      return (
                        <button
                          key={roleOption}
                          type="button"
                          disabled={active || busyId === `role_${prof.uid}`}
                          onClick={() => handleRoleChange(prof, roleOption)}
                          className={`px-2.5 py-1 rounded-md border text-[11px] font-mono uppercase transition-colors cursor-pointer ${
                            active
                              ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-semibold'
                              : 'bg-[#060D1A] text-slate-300 border-slate-700 hover:border-cyan-500'
                          }`}
                        >
                          {roleOption}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Source Reliability & Immutable Audit Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-display font-semibold text-slate-100">
            {t('sourceReliabilityTitle')}
          </h3>
          <div className="divide-y divide-slate-800/70 text-xs">
            {OFFICIAL_AGENCIES.map((ag) => (
              <div key={ag.shortName} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-slate-200">{ag.name}</div>
                  <div className="text-[11px] text-slate-400">Hotline {ag.hotline}</div>
                </div>
                <span className="font-mono text-[11px] text-cyan-400">{t('referenceLinked')}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#0B1629] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-800 flex items-center gap-2">
            <FileText className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('auditLogTitle', { count: auditLogs.length })}
            </h3>
          </div>
          <div className="divide-y divide-slate-800/70 max-h-64 overflow-y-auto text-xs">
            {auditLogs.length === 0 ? (
              <div className="p-6 text-center text-slate-400">
                {t('noAuditEntries')}
              </div>
            ) : (
              auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <span className="font-mono text-cyan-400">{log.action}</span>{' '}
                    <span className="text-slate-300">on {log.targetCollection}/{log.targetId}</span>
                    <div className="text-[11px] text-slate-400">{log.details}</div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-400 whitespace-nowrap tabular-nums">
                    {new Date(log.createdAtIso).toLocaleString()}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
