import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BookOpenCheck,
  Bot,
  ExternalLink,
  History,
  ImagePlus,
  Loader2,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { SEVERITY_METADATA } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import { askGeminiAssistant, explainOfficialWarning } from '../lib/apiClient';
import { loadUserAiAnalyses, saveAiAnalysis } from '../lib/firestoreService';
import {
  AiAnalysisRecord,
  DistrictRecord,
  GeminiAssistantResponse,
  GeminiWarningExplanationResponse,
  LanguageCode,
  OfficialAlertRecord,
} from '../types/disaster';

interface GeminiAssistantProps {
  user: User | null;
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  selectedDistrictId: string;
  onSelectDistrict: (id: string) => void;
  onRequireSignIn: () => void;
}

const STARTER_PROMPTS: Record<LanguageCode, string[]> = {
  en: [
    'Explain the current demo baseline warnings for this district and key preparedness steps.',
    'What signs indicate an impending hillside landslide according to NBRO guidelines?',
    'How should households along the Kelani or Kalu river basin prepare during heavy monsoon rain?',
  ],
  si: [
    'මෙම දිස්ත්‍රික්කයේ පවතින ආපදා අවදානම් තත්ත්වය සහ ආරක්ෂිත පියවර පැහැදිලි කරන්න.',
    'නායයෑම් පූර්ව ලක්ෂණ මොනවාද සහ NBRO උපදෙස් අනුව කළ යුත්තේ කුමක්ද?',
    'ගංවතුර අවදානමකදී පවුලේ ආරක්ෂාව සඳහා ගත යුතු හදිසි පියවර මොනවාද?',
  ],
  ta: [
    'இந்த மாவட்டத்தின் தற்போதைய பேரிடர் அபாய நிலை மற்றும் பாதுகாப்பு நடவடிக்கைகளை விளக்கவும்.',
    'நிலச்சரிவுக்கான முன் அறிகுறிகள் என்ன, NBRO வழிகாட்டுதல்கள் என்ன கூறுகின்றன?',
    'கடுமையான மழை மற்றும் வெள்ள அபாயத்தின் போது குடும்பங்கள் எவ்வாறு தயாராக வேண்டும்?',
  ],
};

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  en: 'English',
  si: 'සිංහල (Sinhala)',
  ta: 'தமிழ் (Tamil)',
};

function confidenceBadgeStyle(level: string): string {
  const normalized = level.toLowerCase();
  if (normalized === 'high') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  if (normalized === 'low') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
}

export const GeminiAssistant: React.FC<GeminiAssistantProps> = ({
  user,
  districts,
  alerts,
  selectedDistrictId,
  onSelectDistrict,
  onRequireSignIn,
}) => {
  const { lang, t, districtName, provinceName, severityLabel } = useLanguage();
  const [language, setLanguage] = useState<LanguageCode>(lang);

  useEffect(() => {
    setLanguage(lang);
  }, [lang]);

  const [question, setQuestion] = useState('');
  const [imageBase64, setImageBase64] = useState<string | undefined>(undefined);
  const [imageMimeType, setImageMimeType] = useState<string | undefined>(undefined);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [explainingAlertId, setExplainingAlertId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeminiAssistantResponse | null>(null);
  const [warningExplanation, setWarningExplanation] =
    useState<GeminiWarningExplanationResponse | null>(null);
  const [explainedAlertTitle, setExplainedAlertTitle] = useState<string | null>(null);
  const [history, setHistory] = useState<AiAnalysisRecord[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.id === selectedDistrictId) || districts[0],
    [districts, selectedDistrictId]
  );

  const districtActiveAlerts = useMemo(
    () => alerts.filter((a) => a.districtId === selectedDistrict.id && a.status === 'active'),
    [alerts, selectedDistrict.id]
  );

  const nationalActiveAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'active').slice(0, 6),
    [alerts]
  );

  const alertsToShowForExplain =
    districtActiveAlerts.length > 0 ? districtActiveAlerts : nationalActiveAlerts;

  useEffect(() => {
    if (!user) {
      setHistory([]);
      return;
    }
    loadUserAiAnalyses(user)
      .then(setHistory)
      .catch((err) => console.error('Failed to load AI analysis history:', err));
  }, [user]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError('Image must be under 4 MB.');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1];
      setImagePreviewUrl(dataUrl);
      setImageBase64(base64);
      setImageMimeType(file.type);
    };
    reader.readAsDataURL(file);
  };

  const clearImage = () => {
    setImagePreviewUrl(undefined);
    setImageBase64(undefined);
    setImageMimeType(undefined);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim() || loading) return;

    setLoading(true);
    setError(null);
    setWarningExplanation(null);

    try {
      const districtAlerts = districtActiveAlerts.map((a) => ({
        title: a.title,
        severity: a.severity,
        issuingAgency: a.issuingAgency,
        sourceUrl: a.sourceUrl,
        officialInstructions: a.officialInstructions,
        isDemoRecord: a.isDemoRecord,
      }));

      const res = await askGeminiAssistant({
        question: question.trim(),
        language,
        districtContext: {
          name: selectedDistrict.name,
          province: selectedDistrict.provinceName,
          activeAlertLevel: selectedDistrict.activeAlertLevel,
          primaryHazard: selectedDistrict.primaryHazard,
          rainfall24hMm: selectedDistrict.rainfall24hMm,
          soilSaturationPct: selectedDistrict.soilSaturationPct,
          riverStageStatus: selectedDistrict.riverStageStatus,
          sourceAgency: selectedDistrict.sourceAgency,
          sourceUrl: selectedDistrict.sourceUrl,
          isDemoBaseline: selectedDistrict.isDemoBaseline,
        },
        activeAlertsContext: districtAlerts,
        imageBase64,
        imageMimeType,
      });

      setResult(res);

      if (user) {
        try {
          const saved = await saveAiAnalysis(user, {
            districtId: selectedDistrict.id,
            language,
            question: question.trim(),
            answerSummary: res.answer,
            uncertainties: res.uncertainties.join(' | '),
          });
          setHistory((prev) => [saved, ...prev].slice(0, 15));
        } catch (saveErr) {
          console.warn('Could not persist AI analysis to Firestore:', saveErr);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Gemini AI assistant.');
    } finally {
      setLoading(false);
    }
  };

  const handleExplainWarning = async (alert: OfficialAlertRecord) => {
    if (explainingAlertId || loading) return;
    setExplainingAlertId(alert.id);
    setError(null);
    setResult(null);

    try {
      const dist = districts.find((d) => d.id === alert.districtId);
      const res = await explainOfficialWarning({
        title: alert.title,
        officialInstructions: alert.officialInstructions,
        language,
        districtName: dist?.name || alert.districtId,
        hazardType: alert.hazardType,
        severity: alert.severity,
        issuingAgency: alert.issuingAgency,
        sourceUrl: alert.sourceUrl,
        isDemoRecord: alert.isDemoRecord,
      });
      setExplainedAlertTitle(alert.title);
      setWarningExplanation(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to explain official warning.');
    } finally {
      setExplainingAlertId(null);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Query Builder, Multimodal Input & Simple Warning Explainer */}
      <div className="lg:col-span-5 space-y-5">
        <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-display font-bold text-slate-100">
                {t('aiEngineTitle')}
              </h2>
              <p className="text-xs text-slate-400">
                {t('aiEngineSub')}
              </p>
            </div>
            <Bot className="w-5 h-5 text-cyan-400 shrink-0" />
          </div>

          {/* Language Selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">{t('responseLanguage')}</label>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#060D1A] border border-slate-800 rounded-lg">
              {(['en', 'si', 'ta'] as LanguageCode[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLanguage(code)}
                  className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    language === code
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {LANGUAGE_LABELS[code].split(' ')[0]}
                </button>
              ))}
            </div>
          </div>

          {/* District Context Selector */}
          <div className="space-y-1.5">
            <label htmlFor="ai-district-select" className="text-xs font-medium text-slate-300">
              {t('districtContext')}
            </label>
            <select
              id="ai-district-select"
              value={selectedDistrict.id}
              onChange={(e) => onSelectDistrict(e.target.value)}
              className="w-full bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              {districts.map((d) => (
                <option key={d.id} value={d.id}>
                  {districtName(d.id, d.name)} ({provinceName(d.provinceId, d.provinceName)}) — {severityLabel(d.activeAlertLevel)}
                </option>
              ))}
            </select>
          </div>

          {/* Question & Image Form */}
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="ai-question-input" className="text-xs font-medium text-slate-300">
                {t('askAboutLabel')}
              </label>
              <textarea
                id="ai-question-input"
                rows={4}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={t('askPlaceholder')}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Multimodal Image Attachment */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">
                  {t('optionalPhotoLabel')}
                </span>
                {imagePreviewUrl && (
                  <button
                    type="button"
                    onClick={clearImage}
                    className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> {t('remove')}
                  </button>
                )}
              </div>

              {!imagePreviewUrl ? (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border border-dashed border-slate-700 bg-[#060D1A] text-xs text-slate-300 hover:border-cyan-500 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-cyan-400" />
                  {t('attachPhotoBtn')}
                </button>
              ) : (
                <div className="relative rounded-lg overflow-hidden border border-slate-700 max-h-44 bg-[#060D1A]">
                  <img
                    src={imagePreviewUrl}
                    alt="Uploaded hazard reference"
                    className="w-full h-40 object-contain"
                  />
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            <motion.button
              type="submit"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.985 }}
              disabled={loading || !question.trim()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-sm hover:bg-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('analyzingGemini')}
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  {t('runAiAssessment')}
                </>
              )}
            </motion.button>
          </form>

          {/* Starter Prompts */}
          <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
            <div className="text-[11px] font-medium text-slate-400">{t('sampleQuestions')}</div>
            <div className="space-y-1.5">
              {STARTER_PROMPTS[language].map((prompt, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setQuestion(prompt)}
                  className="w-full text-left px-3 py-2 rounded-lg bg-[#060D1A] border border-slate-800 hover:border-cyan-500/50 text-xs text-slate-300 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Simple-Language Official Warning Explainer Picker */}
        <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="w-4 h-4 text-cyan-400 shrink-0" />
            <div>
              <h3 className="text-sm font-display font-semibold text-slate-100">
                {t('explainWarningTitle')}
              </h3>
              <p className="text-[11px] text-slate-400">
                {t('explainWarningSub', { lang: LANGUAGE_LABELS[language] })}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {alertsToShowForExplain.map((alert) => {
              const sev = SEVERITY_METADATA[alert.severity] || SEVERITY_METADATA.advisory;
              const isBusy = explainingAlertId === alert.id;
              return (
                <div
                  key={alert.id}
                  className="p-3 rounded-lg bg-[#060D1A] border border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                          alert.isDemoRecord
                            ? 'bg-slate-800 border-slate-700 text-slate-400'
                            : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        }`}
                      >
                        {alert.isDemoRecord ? t('demoReference') : t('officialBadge')}
                      </span>
                      <span className={`font-semibold ${sev.textClass}`}>
                        {severityLabel(alert.severity)}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400 truncate">
                        {alert.isNationalScope ? t('nationalAdvisoryScope') : districtName(alert.districtId)}
                      </span>
                      {alert.sourceUrl.endsWith('.pdf') && (
                        <>
                          <span className="text-slate-600">·</span>
                          <a
                            href={alert.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-0.5 text-cyan-400 hover:underline"
                          >
                            PDF <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        </>
                      )}
                    </div>
                    <div className="text-xs font-medium text-slate-200 truncate">{alert.title}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleExplainWarning(alert)}
                    disabled={Boolean(explainingAlertId) || loading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-slate-800 border border-slate-700 hover:border-cyan-400 text-[11px] font-medium text-cyan-300 disabled:opacity-50 shrink-0 cursor-pointer whitespace-nowrap"
                  >
                    {isBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {t('explainBtn')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Column: Structured AI Response & Saved History */}
      <div className="lg:col-span-7 space-y-5">
        <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-300">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                {t('aiDisclaimerBanner')}
              </span>
            </div>
            {!user && (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="text-xs text-cyan-400 hover:underline whitespace-nowrap cursor-pointer"
              >
                {t('signInSaveHistory')}
              </button>
            )}
          </div>

          {error && (
            <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 flex items-start justify-between gap-2.5 text-xs text-red-200">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-red-300 hover:text-white shrink-0 cursor-pointer"
              >
                {t('dismiss')}
              </button>
            </div>
          )}

          <AnimatePresence mode="wait">
            {!result && !warningExplanation && !loading && !explainingAlertId && (
              <motion.div
                key="ai-ready"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="py-12 text-center space-y-2"
              >
                <Bot className="w-8 h-8 text-slate-600 mx-auto" />
                <div className="text-sm font-medium text-slate-300">
                  {t('readyTitle')}
                </div>
                <p className="text-xs text-slate-400 max-w-md mx-auto">
                  {t('readySub')}
                </p>
              </motion.div>
            )}

            {(loading || explainingAlertId) && (
              <motion.div
                key="ai-loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="py-12 flex flex-col items-center justify-center gap-3 text-xs text-slate-400"
              >
                <Loader2 className="w-6 h-6 text-cyan-400 animate-spin" />
                <span>{t('generatingJsonGuidance', { lang: LANGUAGE_LABELS[language] })}</span>
              </motion.div>
            )}

            {/* Structured Official Warning Plain-Language Output */}
            {warningExplanation && !loading && !explainingAlertId && (
              <motion.div
                key={`explain-${warningExplanation.generatedAt}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="space-y-4"
              >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono uppercase ${confidenceBadgeStyle(
                      warningExplanation.confidenceLevel
                    )}`}
                  >
                    {t('confidence')}: {warningExplanation.confidenceLevel}
                  </span>
                  <span className="text-slate-400">
                    {t('simpleExplanation')} · {LANGUAGE_LABELS[warningExplanation.language]}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  {warningExplanation.model} · {new Date(warningExplanation.generatedAt).toLocaleTimeString()}
                </span>
              </div>

              {explainedAlertTitle && (
                <div className="text-xs font-semibold text-cyan-300">
                  {t('bulletinLabel')} {explainedAlertTitle}
                </div>
              )}

              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                  {t('plainLanguageSummary')}
                </h3>
                <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-line">
                  {warningExplanation.plainLanguageSummary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-lg bg-[#060D1A] border border-slate-800 space-y-1">
                  <div className="text-xs font-semibold text-slate-200">
                    {t('whatThisMeansResidents')}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {warningExplanation.whatThisMeansForResidents}
                  </p>
                </div>
                <div className="p-3.5 rounded-lg bg-[#060D1A] border border-slate-800 space-y-1">
                  <div className="text-xs font-semibold text-amber-300">
                    {t('whoNeedsImmediateAction')}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {warningExplanation.whoNeedsImmediateAction}
                  </p>
                </div>
              </div>

              {warningExplanation.simpleActionSteps.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-emerald-400">
                    {t('simpleSafetySteps')}
                  </div>
                  <ul className="space-y-1 text-xs text-slate-200 list-disc list-inside">
                    {warningExplanation.simpleActionSteps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1.5">
                <div className="text-xs font-semibold text-amber-300">
                  {t('confidenceRationaleLimitations')}
                </div>
                <p className="text-xs text-slate-300">{warningExplanation.confidenceRationale}</p>
                <ul className="space-y-1 text-xs text-amber-100/80 list-disc list-inside">
                  {warningExplanation.limitations.map((lim, i) => (
                    <li key={i}>{lim}</li>
                  ))}
                </ul>
              </div>

              {warningExplanation.sourceReferences.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <div className="text-xs font-semibold text-slate-300">
                    {t('officialSourceRefs')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {warningExplanation.sourceReferences.map((ref, idx) => (
                      <a
                        key={idx}
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800 hover:border-cyan-500/50 transition-colors flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-cyan-300 truncate">{ref.agency}</div>
                          <div className="text-[11px] text-slate-400 truncate">{ref.title}</div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                {warningExplanation.emergencyNotice}
              </div>
            </motion.div>
          )}

          {/* Structured Q&A / Multimodal Result */}
          {result && !loading && !explainingAlertId && (
            <motion.div
              key={`result-${result.generatedAt}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-mono uppercase ${confidenceBadgeStyle(
                      result.confidenceLevel
                    )}`}
                  >
                    {t('confidence')}: {result.confidenceLevel}
                  </span>
                  <span>
                    {t('verifyWith')}{' '}
                    <strong className="text-slate-200">{result.recommendedAgency}</strong>
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums">
                  {result.model} · {new Date(result.generatedAt).toLocaleTimeString()}
                </span>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                  {t('aiGuidanceSummary')}
                </h3>
                <p className="text-sm text-slate-100 leading-relaxed whitespace-pre-line">
                  {result.answer}
                </p>
              </div>

              <div className="p-3.5 rounded-lg bg-[#060D1A] border border-slate-800 space-y-1.5">
                <div className="text-xs font-semibold text-slate-200">
                  {t('officialWarningExplainer')}
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {result.officialWarningExplanation}
                </p>
              </div>

              {result.keySafetySteps.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-emerald-400">
                    {t('recommendedSafetySteps')}
                  </div>
                  <ul className="space-y-1.5 text-xs text-slate-200 list-disc list-inside">
                    {result.keySafetySteps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-amber-500/5 border border-amber-500/20 space-y-1.5">
                <div className="text-xs font-semibold text-amber-300">
                  {t('confidenceLimitations')}
                </div>
                {result.confidenceRationale && (
                  <p className="text-xs text-slate-300">{result.confidenceRationale}</p>
                )}
                {result.uncertainties.length > 0 && (
                  <ul className="space-y-1 text-xs text-amber-100/80 list-disc list-inside">
                    {result.uncertainties.map((u, i) => (
                      <li key={i}>{u}</li>
                    ))}
                  </ul>
                )}
              </div>

              {result.sourceReferences && result.sourceReferences.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-slate-800">
                  <div className="text-xs font-semibold text-slate-300">
                    {t('officialSourceRefs')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {result.sourceReferences.map((ref, idx) => (
                      <a
                        key={idx}
                        href={ref.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800 hover:border-cyan-500/50 transition-colors flex items-start justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-cyan-300 truncate">{ref.agency}</div>
                          <div className="text-[11px] text-slate-400 truncate">{ref.title}</div>
                        </div>
                        <ExternalLink className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              <div className="text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                {result.emergencyNotice}
              </div>
            </motion.div>
          )}
          </AnimatePresence>
        </div>

        {/* Saved User Analyses */}
        {history.length > 0 && (
          <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <History className="w-4 h-4 text-cyan-400" />
              <span>{t('savedAiAssessments', { count: history.length })}</span>
            </div>
            <div className="divide-y divide-slate-800/70">
              {history.slice(0, 5).map((item) => (
                <div key={item.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>
                      {districtName(item.districtId)} · {item.language.toUpperCase()}
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(item.createdAtIso).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-xs font-medium text-slate-200">{item.question}</div>
                  <p className="text-xs text-slate-400 line-clamp-2">{item.answerSummary}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
