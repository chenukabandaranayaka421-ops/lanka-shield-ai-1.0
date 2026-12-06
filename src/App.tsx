import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from 'motion/react';
import {
  Activity,
  Bot,
  CloudSunRain,
  ExternalLink,
  Languages,
  LayoutDashboard,
  Loader2,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { AdminCommandCenter } from './components/AdminCommandCenter';
import { CommunityReporting } from './components/CommunityReporting';
import { GeminiAssistant } from './components/GeminiAssistant';
import { ImpactSimulator } from './components/ImpactSimulator';
import { MultiHazardHub } from './components/MultiHazardHub';
import { NationalDashboard } from './components/NationalDashboard';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls';
import { WeeklyForecast } from './components/WeeklyForecast';
import {
  DISTRICTS_DATA,
  INITIAL_HAZARD_OBSERVATIONS,
  INITIAL_OFFICIAL_ALERTS,
  PROVINCES_DATA,
} from './data/sriLankaData';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import { LANGUAGE_META, UiTranslationKey } from './i18n/translations';
import {
  fetchOfficialWarnings,
  fetchRealtimeTelemetry,
  fetchWeeklyForecast,
} from './lib/apiClient';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  consumeGoogleRedirectResult,
  formatFirebaseAuthError,
  FormattedAuthError,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  ensureUserProfile,
  loadPublicIntelligenceFromFirestore,
  resolveUserRole,
  subscribeCommunityReports,
  subscribeOfficialAlerts,
  updateUserPreferredLanguage,
} from './lib/firestoreService';
import {
  AlertSeverity,
  AppSection,
  CommunityReportRecord,
  DistrictRecord,
  HazardObservationRecord,
  LanguageCode,
  OfficialAlertRecord,
  OfficialWarningsPayload,
  ProvinceRecord,
  RealtimeTelemetryPayload,
  UserRole,
  WeeklyForecastPayload,
} from './types/disaster';

const STORAGE_LANG_KEY = 'lanka_shield_lang';

const NAV_ITEMS: Array<{
  id: AppSection;
  labelKey: UiTranslationKey;
  tabKey: UiTranslationKey;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'dashboard', labelKey: 'navDashboard', tabKey: 'tabDashboard', icon: LayoutDashboard },
  { id: 'forecast', labelKey: 'navForecast', tabKey: 'tabForecast', icon: CloudSunRain },
  { id: 'hazards', labelKey: 'navHazards', tabKey: 'tabHazards', icon: Activity },
  { id: 'assistant', labelKey: 'navAssistant', tabKey: 'tabAssistant', icon: Bot },
  { id: 'reporting', labelKey: 'navReporting', tabKey: 'tabReporting', icon: MapPin },
  { id: 'simulator', labelKey: 'navSimulator', tabKey: 'tabSimulator', icon: SlidersHorizontal },
  { id: 'admin', labelKey: 'navAdmin', tabKey: 'navAdmin', icon: ShieldCheck },
];

function getInitialLanguage(): LanguageCode {
  if (typeof window === 'undefined') return 'en';
  const stored = window.localStorage.getItem(STORAGE_LANG_KEY);
  if (stored === 'en' || stored === 'si' || stored === 'ta') return stored;
  return 'en';
}

function getSectionFromLocation(): AppSection {
  if (typeof window === 'undefined') return 'dashboard';
  const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (
    path === '/admin' ||
    path.endsWith('/admin') ||
    hash === '#/admin' ||
    hash === '#admin'
  ) {
    return 'admin';
  }
  return 'dashboard';
}

function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { lang, setLang } = useLanguage();
  return (
    <div
      className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#060D1A] border border-slate-700/80"
      role="group"
      aria-label="Language switcher"
    >
      {!compact && <Languages className="w-3.5 h-3.5 text-cyan-400 mx-1.5 shrink-0" />}
      {(['en', 'si', 'ta'] as LanguageCode[]).map((code) => {
        const active = lang === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-cyan-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-white'
            }`}
            title={LANGUAGE_META[code].englishName}
          >
            {compact ? LANGUAGE_META[code].shortLabel : LANGUAGE_META[code].nativeLabel}
          </button>
        );
      })}
    </div>
  );
}

export default function App() {
  const [lang, setLangState] = useState<LanguageCode>(getInitialLanguage);
  const [user, setUser] = useState<User | null>(null);

  const handleSetLanguage = useCallback(
    (next: LanguageCode) => {
      setLangState(next);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_LANG_KEY, next);
      }
      if (user && user.emailVerified) {
        updateUserPreferredLanguage(user, next).catch((err) => {
          console.warn('Could not sync language preference to Firestore:', err);
        });
      }
    },
    [user]
  );

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <MotionConfig reducedMotion="user">
      <LanguageProvider lang={lang} setLang={handleSetLanguage}>
        <AppShell user={user} setUser={setUser} onHydrateLanguage={setLangState} />
      </LanguageProvider>
    </MotionConfig>
  );
}

function AppShell({
  user,
  setUser,
  onHydrateLanguage,
}: {
  user: User | null;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  onHydrateLanguage: (next: LanguageCode) => void;
}) {
  const { lang, t } = useLanguage();
  const [activeSection, setActiveSection] = useState<AppSection>(getSectionFromLocation);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const navigateSection = useCallback((next: AppSection) => {
    setActiveSection(next);
    if (typeof window !== 'undefined') {
      const normalizedPath = window.location.pathname.replace(/\/+$/, '').toLowerCase();
      if (next === 'admin' && normalizedPath !== '/admin') {
        window.history.pushState(null, '', '/admin');
      } else if (next !== 'admin' && normalizedPath === '/admin') {
        window.history.pushState(null, '', '/');
      }
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveSection(getSectionFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Auth & Role State
  const [authReady, setAuthReady] = useState(false);
  const [userRole, setUserRole] = useState<UserRole>('citizen');
  const [authError, setAuthError] = useState<FormattedAuthError | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const isBootstrappedOwner = Boolean(
    user &&
      user.emailVerified &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const canSeeAdminNav = isBootstrappedOwner || userRole === 'admin';
  const visibleNavItems = NAV_ITEMS.filter((item) => item.id !== 'admin' || canSeeAdminNav);

  // Google Maps Demo Key Quota State
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Domain Data State
  const [provinces, setProvinces] = useState<ProvinceRecord[]>(PROVINCES_DATA);
  const [baseDistricts, setBaseDistricts] = useState<DistrictRecord[]>(DISTRICTS_DATA);
  const [baseAlerts, setBaseAlerts] = useState<OfficialAlertRecord[]>(INITIAL_OFFICIAL_ALERTS);
  const [baseObservations, setBaseObservations] = useState<HazardObservationRecord[]>(
    INITIAL_HAZARD_OBSERVATIONS
  );
  const [reports, setReports] = useState<CommunityReportRecord[]>([]);
  const [fromFirestore, setFromFirestore] = useState(false);
  const [selectedDistrictId, setSelectedDistrictId] = useState<string>('ratnapura');

  // Real-Time Weather & River Telemetry + Official Warnings + 7-Day Forecast State
  const [realtimePayload, setRealtimePayload] = useState<RealtimeTelemetryPayload | null>(null);
  const [realtimeLoading, setRealtimeLoading] = useState<boolean>(false);
  const [officialWarningsPayload, setOfficialWarningsPayload] =
    useState<OfficialWarningsPayload | null>(null);
  const [officialWarningsLoading, setOfficialWarningsLoading] = useState<boolean>(false);
  const [weeklyForecastPayload, setWeeklyForecastPayload] =
    useState<WeeklyForecastPayload | null>(null);
  const [weeklyForecastLoading, setWeeklyForecastLoading] = useState<boolean>(false);
  const [weeklyForecastError, setWeeklyForecastError] = useState<string | null>(null);

  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  const refreshPublicData = useCallback(async () => {
    const data = await loadPublicIntelligenceFromFirestore();
    setProvinces(data.provinces);
    setBaseDistricts(data.districts);
    setBaseAlerts(data.alerts);
    setBaseObservations(data.observations);
    setFromFirestore(data.fromFirestore);
  }, []);

  const refreshRealtime = useCallback(async (forceRefresh = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setRealtimeLoading(true);
    try {
      const live = await fetchRealtimeTelemetry(forceRefresh);
      setRealtimePayload(live);
    } catch (err) {
      console.warn('Real-time telemetry unavailable; keeping baseline values:', err);
    } finally {
      setRealtimeLoading(false);
    }
  }, []);

  const refreshOfficialWarnings = useCallback(async (forceRefresh = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setOfficialWarningsLoading(true);
    try {
      const warnings = await fetchOfficialWarnings(forceRefresh);
      setOfficialWarningsPayload(warnings);
    } catch (err) {
      console.warn('Live official warnings feed unavailable:', err);
    } finally {
      setOfficialWarningsLoading(false);
    }
  }, []);

  const refreshWeeklyForecast = useCallback(async (forceRefresh = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    setWeeklyForecastLoading(true);
    setWeeklyForecastError(null);
    try {
      const forecast = await fetchWeeklyForecast(forceRefresh);
      setWeeklyForecastPayload(forecast);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch 7-day forecast.';
      setWeeklyForecastError(msg);
      console.warn('Live 7-day forecast unavailable:', err);
    } finally {
      setWeeklyForecastLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const syncFirestoreBoot = async () => {
      const ok = await testConnection();
      if (active && ok) {
        await refreshPublicData();
      }
    };

    syncFirestoreBoot();
    refreshRealtime(false);
    refreshOfficialWarnings(false);
    refreshWeeklyForecast(false);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshRealtime(false);
        refreshOfficialWarnings(false);
        refreshWeeklyForecast(false);
      }
    }, 180_000);

    const handleOnline = () => {
      syncFirestoreBoot();
      refreshRealtime(true);
      refreshOfficialWarnings(true);
      refreshWeeklyForecast(true);
    };
    window.addEventListener('online', handleOnline);
    return () => {
      active = false;
      window.clearInterval(intervalId);
      window.removeEventListener('online', handleOnline);
    };
  }, [refreshPublicData, refreshRealtime, refreshOfficialWarnings, refreshWeeklyForecast]);

  const districts = React.useMemo<DistrictRecord[]>(() => {
    if (!realtimePayload || realtimePayload.districts.length === 0) {
      return baseDistricts;
    }
    const severityRank: Record<AlertSeverity, number> = {
      normal: 0,
      advisory: 1,
      watch: 2,
      warning: 3,
      critical: 4,
    };
    const byId = new Map(realtimePayload.districts.map((item) => [item.districtId, item]));
    return baseDistricts.map((base) => {
      const live = byId.get(base.id);
      if (!live) return base;
      const resolvedAlertLevel = fromFirestore
        ? severityRank[live.liveAlertLevel] > severityRank[base.activeAlertLevel]
          ? live.liveAlertLevel
          : base.activeAlertLevel
        : live.liveAlertLevel;
      return {
        ...base,
        activeAlertLevel: resolvedAlertLevel,
        rainfall24hMm: live.rainfall24hMm,
        soilSaturationPct: live.soilSaturationPct,
        windGustKmh: live.windGustKmh,
        riverStageStatus: live.riverStageStatus,
        geeFloodIndex: live.liveFloodIndex,
        geeSlopeRisk: live.liveSlopeRisk,
        updatedAtIso: live.observedAtIso,
        isLiveTelemetry: true,
        liveObservedAt: live.localTime,
        temperatureC: live.temperatureC,
        humidityPct: live.humidityPct,
        currentRainMm: live.currentRainMm,
        windSpeedKmh: live.windSpeedKmh,
        weatherCode: live.weatherCode,
        riverDischargeM3s: live.riverDischargeM3s ?? undefined,
        riverDischargeMeanM3s: live.riverDischargeMeanM3s ?? undefined,
      };
    });
  }, [baseDistricts, realtimePayload, fromFirestore]);

  const observations = React.useMemo<HazardObservationRecord[]>(() => {
    if (!realtimePayload || realtimePayload.observations.length === 0) {
      return baseObservations;
    }
    return [...realtimePayload.observations, ...baseObservations];
  }, [realtimePayload, baseObservations]);

  const alerts = React.useMemo<OfficialAlertRecord[]>(() => {
    const liveAlerts = officialWarningsPayload?.alerts || [];
    if (liveAlerts.length === 0) {
      return baseAlerts;
    }
    const baseIds = new Set(baseAlerts.map((a) => a.id));
    const baseUrls = new Set(baseAlerts.map((a) => a.sourceUrl));
    const uniqueLive = liveAlerts.filter(
      (a) => !baseIds.has(a.id) && !baseUrls.has(a.sourceUrl)
    );
    const merged = [...uniqueLive, ...baseAlerts];
    return merged.sort((a, b) => {
      if (a.isDemoRecord !== b.isDemoRecord) {
        return a.isDemoRecord ? 1 : -1;
      }
      return new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime();
    });
  }, [officialWarningsPayload, baseAlerts]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        const isOwner =
          Boolean(firebaseUser.emailVerified) &&
          firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
        if (isOwner) {
          setUserRole('admin');
        }
        try {
          const profile = await ensureUserProfile(firebaseUser, lang);
          const hasLocalChoice =
            typeof window !== 'undefined' && Boolean(window.localStorage.getItem(STORAGE_LANG_KEY));
          if (!hasLocalChoice && profile.preferredLanguage) {
            onHydrateLanguage(profile.preferredLanguage);
          }
          const resolvedRole = await resolveUserRole(firebaseUser);
          setUserRole(isOwner ? 'admin' : resolvedRole);
        } catch (err) {
          console.error('User profile / role verification error:', err);
          setUserRole(isOwner ? 'admin' : 'citizen');
        }
      } else {
        setUserRole('citizen');
        setReports([]);
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const canModerate = userRole === 'reviewer' || userRole === 'admin';
    const unsubReports = subscribeCommunityReports(
      user,
      canModerate,
      (nextReports) => setReports(nextReports),
      (err) => console.error('Community reports subscription error:', err)
    );
    const unsubAlerts = subscribeOfficialAlerts(
      (nextAlerts) => setBaseAlerts(nextAlerts),
      (err) => console.error('Official alerts subscription error:', err)
    );
    return () => {
      unsubReports();
      unsubAlerts();
    };
  }, [authReady, user, userRole]);

  useEffect(() => {
    let active = true;
    consumeGoogleRedirectResult().catch((err) => {
      if (!active) return;
      const formatted = formatFirebaseAuthError(err);
      if (!formatted.ignored) {
        setAuthError(formatted);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleSignIn = async () => {
    if (signingIn) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      if (!formatted.ignored) {
        setAuthError(formatted);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleRedirectSignIn = async () => {
    if (signingIn) return;
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      const formatted = formatFirebaseAuthError(err);
      if (!formatted.ignored) {
        setAuthError(formatted);
      }
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
  };

  const handleAskAiAboutDistrict = (districtId: string) => {
    setSelectedDistrictId(districtId);
    navigateSection('assistant');
  };

  const handleSimulateDistrict = (districtId: string) => {
    setSelectedDistrictId(districtId);
    navigateSection('simulator');
  };

  return (
    <div className="min-h-screen bg-[#060D1A] text-slate-100 flex flex-col">
      {/* Required Google Maps Platform Demo Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-gradient-to-b from-[#091326] to-[#060D1A] border-r border-slate-800/90 shrink-0">
          <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800/90">
            <motion.img
              whileHover={{ scale: 1.06 }}
              whileTap={{ scale: 0.96 }}
              src="/src/assets/images/lanka_shield_logo_1796462377483.jpg"
              alt={t('appName')}
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover border border-cyan-400/40 shadow-[0_0_16px_rgba(34,211,238,0.2)] shrink-0"
            />
            <span className="font-display font-bold text-base tracking-tight text-slate-100 whitespace-nowrap truncate">
              {t('appName')}
            </span>
          </div>

          <LayoutGroup id="desktop-sidebar-nav">
            <nav className="flex-1 p-3 space-y-1">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateSection(item.id)}
                    className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'text-cyan-200'
                        : 'text-slate-300 hover:bg-slate-800/50 hover:text-slate-100'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="desktop-nav-active-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-gradient-to-r from-cyan-500/20 to-sky-500/10 border border-cyan-400/35 shadow-[0_2px_14px_-4px_rgba(34,211,238,0.28)] pointer-events-none"
                      />
                    )}
                    <Icon
                      className={`relative z-10 w-4 h-4 shrink-0 transition-transform duration-150 ${
                        isActive ? 'text-cyan-300 scale-105' : 'text-slate-400'
                      }`}
                    />
                    <span className="relative z-10 truncate">{t(item.labelKey)}</span>
                  </button>
                );
              })}
            </nav>
          </LayoutGroup>

          <div className="p-4 border-t border-slate-800/90 text-xs text-slate-400 space-y-2.5">
            <PWAInstallButton />
            <div className="space-y-1">
              <div className="font-medium text-slate-300">{t('emergencyLineTitle')}</div>
              <div className="font-mono text-cyan-400 tabular-nums">{t('dmcHotline')}</div>
              <div className="text-[11px] text-slate-500">{t('officialDisclaimerShort')}</div>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer Overlay */}
        <AnimatePresence>
          {mobileNavOpen && (
            <div className="fixed inset-0 z-40 lg:hidden flex">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 bg-black/70 backdrop-blur-xs"
                onClick={() => setMobileNavOpen(false)}
              />
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: 0 }}
                exit={{ x: '-100%' }}
                transition={{ type: 'spring', stiffness: 380, damping: 36 }}
                className="relative w-68 max-w-[82vw] bg-[#081122] border-r border-slate-800 flex flex-col z-50"
              >
                <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800">
                  <div className="flex items-center gap-2.5">
                    <img
                      src="/src/assets/images/lanka_shield_logo_1796462377483.jpg"
                      alt={t('appName')}
                      referrerPolicy="no-referrer"
                      className="w-7 h-7 rounded-lg object-cover border border-cyan-500/30 shrink-0"
                    />
                    <span className="font-display font-bold text-sm text-slate-100">
                      {t('appName')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <div className="p-3 border-b border-slate-800/70 flex justify-center">
                  <LanguageSwitcher />
                </div>
                <nav className="flex-1 p-3 space-y-1">
                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          navigateSection(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                          isActive
                            ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                            : 'text-slate-300 hover:bg-slate-800/50 border border-transparent'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{t(item.labelKey)}</span>
                      </button>
                    );
                  })}
                </nav>
                <div className="p-4 border-t border-slate-800/90 text-xs text-slate-400 space-y-2">
                  <PWAInstallButton />
                  <div className="font-medium text-slate-300">{t('emergencyLineTitle')}</div>
                  <div className="font-mono text-cyan-400 tabular-nums">{t('dmcHotline')}</div>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0 bg-geo-grid">
          {/* Top Bar */}
          <header className="h-16 px-3 sm:px-6 border-b border-slate-800/90 bg-[#081122]/85 backdrop-blur-md flex items-center justify-between gap-2 sm:gap-4 shrink-0">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-2 -ml-1 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2.5 text-sm min-w-0">
                <img
                  src="/src/assets/images/lanka_shield_logo_1796462377483.jpg"
                  alt={t('appName')}
                  referrerPolicy="no-referrer"
                  className="lg:hidden w-6 h-6 rounded-md object-cover border border-cyan-500/30 shrink-0"
                />
                <span className="lg:hidden font-display font-bold text-slate-100 whitespace-nowrap truncate">
                  {t('appName')}
                </span>
                <span className="hidden lg:inline font-display font-semibold text-base tracking-tight text-slate-100 whitespace-nowrap truncate">
                  {t(NAV_ITEMS.find((n) => n.id === activeSection)?.labelKey || 'navDashboard')}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <div className="hidden sm:block">
                <LanguageSwitcher />
              </div>
              <div className="sm:hidden">
                <LanguageSwitcher compact />
              </div>
              <PWAInstallButton compact />
              {user ? (
                <div className="flex items-center gap-2 sm:gap-2.5">
                  <div className="hidden md:flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 font-mono text-[11px] font-semibold flex items-center justify-center shrink-0">
                      {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                    </span>
                    <span className="text-xs text-slate-300 truncate max-w-[170px]">
                      {user.displayName || user.email}
                      {userRole !== 'citizen' ? ` (${userRole === 'admin' ? 'Admin' : 'Reviewer'})` : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-slate-800/90 border border-slate-700 text-xs font-medium text-slate-200 hover:border-slate-500 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('signOut')}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  disabled={signingIn}
                  className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-lg bg-gradient-to-r from-cyan-400 to-sky-400 text-slate-950 font-semibold text-xs hover:brightness-110 active:scale-[0.98] disabled:opacity-60 shadow-[0_4px_14px_-4px_rgba(34,211,238,0.45)] transition-all cursor-pointer whitespace-nowrap"
                >
                  {signingIn ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">{t('signInGoogle')}</span>
                  <span className="sm:hidden">{t('signInShort')}</span>
                </button>
              )}
            </div>
          </header>

          {authError && (
            <div className="mx-4 sm:mx-6 mt-4 px-4 py-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="leading-relaxed">{authError.message}</span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {authError.canTryRedirect && (
                  <button
                    type="button"
                    onClick={handleRedirectSignIn}
                    disabled={signingIn}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Try Redirect Sign-In</span>
                  </button>
                )}
                {authError.embeddedInIframe &&
                  typeof window !== 'undefined' &&
                  (window.location.protocol === 'https:' ||
                    window.location.protocol === 'http:') && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open in New Tab</span>
                    </a>
                  )}
                <button
                  type="button"
                  onClick={() => setAuthError(null)}
                  className="px-2 py-1 text-red-300 hover:text-white cursor-pointer"
                >
                  {t('dismiss')}
                </button>
              </div>
            </div>
          )}

          {/* Active Module Viewport */}
          <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:pb-6 max-w-[1440px] w-full mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={activeSection}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              >
                {activeSection === 'dashboard' && (
                  <NationalDashboard
                    provinces={provinces}
                    districts={districts}
                    alerts={alerts}
                    observations={observations}
                    reports={reports}
                    selectedDistrictId={selectedDistrictId}
                    onSelectDistrict={setSelectedDistrictId}
                    onAskAiAboutDistrict={handleAskAiAboutDistrict}
                    onSimulateDistrict={handleSimulateDistrict}
                    fromFirestore={fromFirestore}
                    quotaExceeded={quotaExceeded}
                    isRealtimeLive={Boolean(realtimePayload)}
                    realtimeLoading={realtimeLoading || officialWarningsLoading}
                    realtimeUpdatedAtIso={
                      realtimePayload?.fetchedAtIso || officialWarningsPayload?.fetchedAtIso
                    }
                    isOfficialWarningsLive={Boolean(officialWarningsPayload?.alerts?.length)}
                    officialWarningsUpdatedAtIso={officialWarningsPayload?.fetchedAtIso}
                    onRefreshRealtime={() => {
                      refreshRealtime(true);
                      refreshOfficialWarnings(true);
                    }}
                  />
                )}

                {activeSection === 'forecast' && (
                  <WeeklyForecast
                    districts={districts}
                    selectedDistrictId={selectedDistrictId}
                    onSelectDistrict={setSelectedDistrictId}
                    forecastPayload={weeklyForecastPayload}
                    loading={weeklyForecastLoading}
                    error={weeklyForecastError}
                    onRefresh={() => refreshWeeklyForecast(true)}
                    onAskAiAboutDistrict={handleAskAiAboutDistrict}
                    onSimulateDistrict={handleSimulateDistrict}
                  />
                )}

                {activeSection === 'hazards' && (
                  <MultiHazardHub
                    districts={districts}
                    alerts={alerts}
                    observations={observations}
                    isRealtimeLive={Boolean(realtimePayload)}
                    realtimeUpdatedAtIso={realtimePayload?.fetchedAtIso}
                    isOfficialWarningsLive={Boolean(officialWarningsPayload?.alerts?.length)}
                    officialWarningsUpdatedAtIso={officialWarningsPayload?.fetchedAtIso}
                    onSelectDistrict={(id) => {
                      setSelectedDistrictId(id);
                      navigateSection('dashboard');
                    }}
                  />
                )}

                {activeSection === 'assistant' && (
                  <GeminiAssistant
                    user={user}
                    districts={districts}
                    alerts={alerts}
                    selectedDistrictId={selectedDistrictId}
                    onSelectDistrict={setSelectedDistrictId}
                    onRequireSignIn={handleSignIn}
                  />
                )}

                {activeSection === 'reporting' && (
                  <CommunityReporting
                    user={user}
                    districts={districts}
                    reports={reports}
                    selectedDistrictId={selectedDistrictId}
                    onRequireSignIn={handleSignIn}
                    onReportCreated={(rep) =>
                      setReports((prev) => [rep, ...prev.filter((r) => r.id !== rep.id)])
                    }
                  />
                )}

                {activeSection === 'simulator' && (
                  <ImpactSimulator
                    user={user}
                    districts={districts}
                    alerts={alerts}
                    observations={observations}
                    selectedDistrictId={selectedDistrictId}
                    onSelectDistrict={setSelectedDistrictId}
                    onRequireSignIn={handleSignIn}
                    weeklyForecastPayload={weeklyForecastPayload}
                    isRealtimeLive={Boolean(realtimePayload)}
                    realtimeLoading={realtimeLoading || weeklyForecastLoading || officialWarningsLoading}
                    realtimeUpdatedAtIso={realtimePayload?.fetchedAtIso}
                    onRefreshRealtime={() => {
                      refreshRealtime(true);
                      refreshWeeklyForecast(true);
                      refreshOfficialWarnings(true);
                    }}
                  />
                )}

                {activeSection === 'admin' && (
                  <AdminCommandCenter
                    user={user}
                    userRole={userRole}
                    districts={districts}
                    alerts={alerts}
                    liveOfficialAlerts={officialWarningsPayload?.alerts || []}
                    reports={reports}
                    fromFirestore={fromFirestore}
                    onRequireSignIn={handleSignIn}
                    onRefreshPublicData={refreshPublicData}
                    onRefreshOfficialWarnings={() => refreshOfficialWarnings(true)}
                    onBackToDashboard={() => navigateSection('dashboard')}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          <footer className="px-6 py-4 pb-24 lg:pb-4 border-t border-slate-800/80 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <img
                src="/src/assets/images/lanka_shield_logo_1796462377483.jpg"
                alt={t('appName')}
                referrerPolicy="no-referrer"
                className="w-4 h-4 rounded object-cover border border-cyan-500/20 shrink-0"
              />
              <span>{t('footerTitle')}</span>
            </span>
            <span>{t('footerSub')}</span>
          </footer>
        </div>
      </div>

      {/* Mobile App Bottom Tab Navigation */}
      <LayoutGroup id="mobile-bottom-tabs">
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#081122]/95 backdrop-blur border-t border-slate-800 px-1 py-1.5 flex items-center justify-around"
          style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
        >
          {NAV_ITEMS.filter((item) => item.id !== 'admin').map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSection(item.id)}
                className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 px-1 py-1 rounded-lg transition-colors cursor-pointer ${
                  isActive ? 'text-cyan-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="mobile-tab-top-indicator"
                    transition={{ type: 'spring', stiffness: 480, damping: 34 }}
                    className="absolute -top-1.5 inset-x-2 h-0.5 rounded-full bg-cyan-400"
                  />
                )}
                <Icon
                  className={`w-4 h-4 transition-transform duration-150 ${
                    isActive ? 'text-cyan-400 scale-110' : 'text-slate-400'
                  }`}
                />
                <span className="text-[10px] font-medium leading-tight truncate max-w-[66px]">
                  {t(item.tabKey)}
                </span>
              </button>
            );
          })}
        </nav>
      </LayoutGroup>

      <OfflineIndicator />
    </div>
  );
}
