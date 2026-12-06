import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  ImagePlus,
  Loader2,
  LogIn,
  MapPin,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { HAZARD_METADATA } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import { classifyCitizenReport } from '../lib/apiClient';
import { submitCommunityReport } from '../lib/firestoreService';
import {
  CommunityReportRecord,
  DistrictRecord,
  GeminiClassificationResponse,
  HazardType,
  LanguageCode,
  ReportStatus,
} from '../types/disaster';

interface CommunityReportingProps {
  user: User | null;
  districts: DistrictRecord[];
  reports: CommunityReportRecord[];
  selectedDistrictId: string;
  onRequireSignIn: () => void;
  onReportCreated: (report: CommunityReportRecord) => void;
}

const STATUS_COLOR_CLASS: Record<ReportStatus, string> = {
  unverified: 'text-amber-400',
  under_review: 'text-cyan-400',
  verified: 'text-emerald-400',
  rejected: 'text-red-400',
};

async function compressImageForFirestore(file: File): Promise<{
  previewDataUrl: string;
  aiBase64: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => {
      img.onload = () => {
        const maxDim = 640;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
        resolve({
          previewDataUrl: compressedDataUrl,
          aiBase64: compressedDataUrl.split(',')[1] || '',
          mimeType: 'image/jpeg',
        });
      };
      img.onerror = () => reject(new Error('Failed to decode uploaded image.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read uploaded file.'));
    reader.readAsDataURL(file);
  });
}

export const CommunityReporting: React.FC<CommunityReportingProps> = ({
  user,
  districts,
  reports,
  selectedDistrictId,
  onRequireSignIn,
  onReportCreated,
}) => {
  const { lang, t, districtName, provinceName, hazardLabel, severityLabel, reportStatusLabel } =
    useLanguage();

  const initialDistrict = useMemo(
    () => districts.find((d) => d.id === selectedDistrictId) || districts[0],
    [districts, selectedDistrictId]
  );

  const [districtId, setDistrictId] = useState(initialDistrict.id);
  const [locality, setLocality] = useState('');
  const [lat, setLat] = useState(initialDistrict.lat);
  const [lng, setLng] = useState(initialDistrict.lng);
  const [hazardType, setHazardType] = useState<HazardType>('flood');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [photoPreviewDataUrl, setPhotoPreviewDataUrl] = useState<string | undefined>(undefined);
  const [aiImageBase64, setAiImageBase64] = useState<string | undefined>(undefined);
  const [aiImageMime, setAiImageMime] = useState<string | undefined>(undefined);

  const [language, setLanguage] = useState<LanguageCode>(lang);

  useEffect(() => {
    setLanguage(lang);
  }, [lang]);

  const [classifying, setClassifying] = useState(false);
  const [classification, setClassification] = useState<GeminiClassificationResponse | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<ReportStatus | 'all'>('all');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleDistrictChange = (newId: string) => {
    setDistrictId(newId);
    const dist = districts.find((d) => d.id === newId);
    if (dist) {
      setLat(dist.lat);
      setLng(dist.lng);
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Upload JPEG, PNG, or WebP images only.');
      return;
    }
    try {
      setError(null);
      const { previewDataUrl, aiBase64, mimeType } = await compressImageForFirestore(file);
      setPhotoPreviewDataUrl(previewDataUrl);
      setAiImageBase64(aiBase64);
      setAiImageMime(mimeType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const handleRunClassifier = async () => {
    const minDesc = aiImageBase64 ? 3 : 8;
    if (title.trim().length < 3 || description.trim().length < minDesc) {
      setError(
        aiImageBase64
          ? 'Enter a brief headline (3+ chars) and short photo note (3+ chars) before classifying.'
          : 'Enter a headline (3+ chars) and at least 8 characters of description before classifying.'
      );
      return;
    }
    setError(null);
    setClassifying(true);
    try {
      const dist = districts.find((d) => d.id === districtId);
      const res = await classifyCitizenReport({
        title: title.trim(),
        description: description.trim(),
        districtName: dist?.name || districtId,
        locality: locality.trim() || 'District Area',
        reportedHazardType: hazardType,
        language,
        imageBase64: aiImageBase64,
        imageMimeType: aiImageMime,
      });
      setClassification(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini classifier request failed.');
    } finally {
      setClassifying(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireSignIn();
      return;
    }
    if (title.trim().length < 4 || description.trim().length < 10 || locality.trim().length < 2) {
      setError('Please complete title (4+ chars), locality (2+ chars), and description (10+ chars).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);

    try {
      let aiResult = classification;
      if (!aiResult) {
        try {
          const dist = districts.find((d) => d.id === districtId);
          aiResult = await classifyCitizenReport({
            title: title.trim(),
            description: description.trim(),
            districtName: dist?.name || districtId,
            locality: locality.trim(),
            reportedHazardType: hazardType,
            language,
            imageBase64: aiImageBase64,
            imageMimeType: aiImageMime,
          });
          setClassification(aiResult);
        } catch {
          // Allow report submission even if AI classifier is temporarily unavailable
        }
      }

      const created = await submitCommunityReport(user, {
        districtId,
        locality: locality.trim(),
        lat,
        lng,
        hazardType,
        title: title.trim(),
        description: description.trim(),
        photoPreviewDataUrl,
        aiHazardCategory: aiResult?.suggestedHazard,
        aiSeveritySuggestion: aiResult?.suggestedSeverity,
        aiSummary: aiResult?.summary,
      });

      onReportCreated(created);
      setSuccessMsg('Incident report saved to Firestore with status: Unverified (pending moderator review).');
      setTitle('');
      setLocality('');
      setDescription('');
      setPhotoPreviewDataUrl(undefined);
      setAiImageBase64(undefined);
      setAiImageMime(undefined);
      setClassification(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredReports = useMemo(() => {
    return reports.filter((r) => (statusFilter === 'all' ? true : r.status === statusFilter));
  }, [reports, statusFilter]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Submission Form */}
      <div className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-lg font-display font-bold text-slate-100">
            {t('submitReportTitle')}
          </h2>
          <p className="text-xs text-slate-400">
            {t('submitReportSub')}
          </p>
        </div>

        {!user && (
          <div className="p-3.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between gap-3">
            <span className="text-xs text-cyan-100">
              {t('signInToReport')}
            </span>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              {t('signInShort')}
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="rep-district" className="text-xs font-medium text-slate-300">
                {t('fieldDistrict')}
              </label>
              <select
                id="rep-district"
                value={districtId}
                onChange={(e) => handleDistrictChange(e.target.value)}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {districts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {districtName(d.id, d.name)} ({provinceName(d.provinceId, d.provinceName)})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="rep-hazard" className="text-xs font-medium text-slate-300">
                {t('fieldHazard')}
              </label>
              <select
                id="rep-hazard"
                value={hazardType}
                onChange={(e) => setHazardType(e.target.value as HazardType)}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              >
                {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h) => (
                  <option key={h} value={h}>
                    {hazardLabel(h)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1 space-y-1">
              <label htmlFor="rep-locality" className="text-xs font-medium text-slate-300">
                {t('fieldLocality')}
              </label>
              <input
                id="rep-locality"
                type="text"
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                placeholder={t('fieldLocalityPlaceholder')}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rep-lat" className="text-xs font-medium text-slate-300">
                {t('fieldLat')}
              </label>
              <input
                id="rep-lat"
                type="number"
                step="0.0001"
                min={5.0}
                max={10.5}
                value={lat}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) setLat(n);
                }}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 tabular-nums"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="rep-lng" className="text-xs font-medium text-slate-300">
                {t('fieldLng')}
              </label>
              <input
                id="rep-lng"
                type="number"
                step="0.0001"
                min={79.0}
                max={82.5}
                value={lng}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) setLng(n);
                }}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-slate-100 tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="rep-title" className="text-xs font-medium text-slate-300">
              {t('fieldHeadline')}
            </label>
            <input
              id="rep-title"
              type="text"
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('fieldHeadlinePlaceholder')}
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="rep-desc" className="text-xs font-medium text-slate-300">
              {t('fieldDetails')}
            </label>
            <textarea
              id="rep-desc"
              rows={3}
              maxLength={1500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('fieldDetailsPlaceholder')}
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg p-3 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          {/* Photo Attachment */}
          <div className="space-y-2">
            {!photoPreviewDataUrl ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-slate-700 bg-[#060D1A] text-xs text-slate-300 hover:border-cyan-500 transition-colors cursor-pointer"
              >
                <ImagePlus className="w-4 h-4 text-cyan-400" />
                {t('attachFieldPhoto')}
              </button>
            ) : (
              <div className="relative rounded-lg overflow-hidden border border-slate-700 bg-[#060D1A]">
                <img
                  src={photoPreviewDataUrl}
                  alt="Field incident preview"
                  className="w-full h-36 object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setPhotoPreviewDataUrl(undefined);
                    setAiImageBase64(undefined);
                    setAiImageMime(undefined);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-950/80 text-red-400 hover:text-red-300 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handlePhotoSelect}
              className="hidden"
            />
          </div>

          {/* AI Triage Language Selector */}
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-300">
              {t('aiTriageLanguage')}
            </label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#060D1A] border border-slate-800 rounded-lg">
              {([
                { code: 'en', label: 'English' },
                { code: 'si', label: 'සිංහල' },
                { code: 'ta', label: 'தமிழ்' },
              ] as const).map((item) => (
                <button
                  key={item.code}
                  type="button"
                  onClick={() => setLanguage(item.code)}
                  className={`px-2 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    language === item.code
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Gemini Triage Preview */}
          {classification && (
            <div className="p-3.5 rounded-lg bg-[#060D1A] border border-cyan-500/30 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-cyan-400 font-semibold">
                  {t('geminiTriageSuggestion')}
                </span>
                <div className="flex items-center gap-2 font-mono text-[11px] uppercase">
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-amber-300">
                    {t('severityLabel')}: {severityLabel(classification.suggestedSeverity)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-cyan-300">
                    {t('confidence')}: {classification.confidenceLevel}
                  </span>
                </div>
              </div>

              <p className="text-slate-200 leading-relaxed">{classification.summary}</p>

              <div className="text-[11px] text-slate-300 bg-[#0B1629] border border-slate-800 rounded p-2">
                <strong className="text-cyan-300">{t('imageAnalysis')}</strong>{' '}
                {classification.imageObservations}
              </div>

              {classification.credibilitySignals.length > 0 && (
                <div className="space-y-0.5">
                  <div className="text-[11px] font-semibold text-emerald-300">
                    {t('credibilitySignals')}
                  </div>
                  <ul className="list-disc list-inside text-[11px] text-slate-300 space-y-0.5">
                    {classification.credibilitySignals.map((sig, idx) => (
                      <li key={idx}>{sig}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-2 rounded bg-amber-500/5 border border-amber-500/20 space-y-1 text-[11px]">
                <div className="font-semibold text-amber-300">
                  {t('confidenceLimitations')} ({classification.confidenceLevel})
                </div>
                <p className="text-slate-300">{classification.confidenceRationale}</p>
                {classification.uncertainties.length > 0 && (
                  <ul className="list-disc list-inside text-amber-100/80">
                    {classification.uncertainties.map((u, idx) => (
                      <li key={idx}>{u}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1 border-t border-slate-800">
                <span>
                  {t('suggestedCategory')} <strong className="text-slate-200">{classification.suggestedHazard}</strong> · {t('agencyLabel')} {classification.recommendedAgency}
                </span>
                {classification.sourceReferences && classification.sourceReferences.length > 0 && (
                  <a
                    href={classification.sourceReferences[0].url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                  >
                    <span>{classification.sourceReferences[0].agency}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleRunClassifier}
              disabled={classifying}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 hover:border-cyan-500 transition-colors cursor-pointer whitespace-nowrap"
            >
              {classifying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              )}
              {t('aiClassifyBtn')}
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MapPin className="w-3.5 h-3.5" />
              )}
              {t('submitReportBtn')}
            </button>
          </div>
        </form>
      </div>

      {/* Verification Feed */}
      <div className="lg:col-span-7 panel-surface border border-slate-800/90 rounded-xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('feedTitle', { count: filteredReports.length })}
            </h3>
            <p className="text-xs text-slate-400">
              {t('feedSub')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#060D1A] border border-slate-800 rounded-lg">
            {(['all', 'unverified', 'under_review', 'verified'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {st === 'all' ? t('filterAll') : reportStatusLabel(st)}
              </button>
            ))}
          </div>
        </div>

        <div className="divide-y divide-slate-800/80 flex-1">
          {filteredReports.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <MapPin className="w-7 h-7 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-300">
                {t('noReportsFilter')}
              </div>
              <p className="text-xs text-slate-400">
                {user ? t('emptyReportsSignedIn') : t('emptyReportsSignedOut')}
              </p>
            </div>
          ) : (
            filteredReports.map((rep) => {
              const colorClass = STATUS_COLOR_CLASS[rep.status] || STATUS_COLOR_CLASS.unverified;
              return (
                <div key={rep.id} className="p-4 sm:p-5 flex flex-col sm:flex-row gap-4">
                  {rep.photoPreviewDataUrl && (
                    <img
                      src={rep.photoPreviewDataUrl}
                      alt={rep.title}
                      className="w-full sm:w-28 h-24 object-cover rounded-lg border border-slate-800 shrink-0"
                    />
                  )}
                  <div className="flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-semibold ${colorClass}`}>
                          {reportStatusLabel(rep.status)}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-200 font-medium">
                          {districtName(rep.districtId)} ({rep.locality})
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-400">
                          {hazardLabel(rep.hazardType, true)}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 tabular-nums">
                        <Clock className="w-3 h-3" />
                        {new Date(rep.createdAtIso).toLocaleString()}
                      </span>
                    </div>

                    <h4 className="text-sm font-semibold text-slate-100">{rep.title}</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">{rep.description}</p>

                    {rep.aiSummary && (
                      <div className="text-[11px] text-cyan-300/90 bg-[#060D1A] border border-slate-800 rounded-md px-2.5 py-1.5">
                        {t('aiTriageLabel')} {rep.aiSummary} ({rep.aiSeveritySuggestion || 'pending'})
                      </div>
                    )}

                    {rep.reviewerNotes && (
                      <div className="text-[11px] text-slate-400">
                        {t('moderatorNote')} {rep.reviewerNotes}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
