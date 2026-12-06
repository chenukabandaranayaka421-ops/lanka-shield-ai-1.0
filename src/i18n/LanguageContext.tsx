import React, { createContext, useCallback, useContext, useMemo } from 'react';
import { HazardMapLayer } from '../lib/geoBoundaries';
import { HazardType, LanguageCode, ReportStatus } from '../types/disaster';
import {
  DISTRICT_NAMES,
  HAZARD_I18N,
  LANGUAGE_META,
  MAP_LAYER_I18N,
  PROVINCE_NAMES,
  REPORT_STATUS_I18N,
  SEVERITY_I18N,
  UI_TEXT,
  UiTranslationKey,
} from './translations';

interface LanguageContextValue {
  lang: LanguageCode;
  setLang: (next: LanguageCode) => void;
  t: (key: UiTranslationKey, vars?: Record<string, string | number>) => string;
  districtName: (districtId: string, fallback?: string) => string;
  provinceName: (provinceId: string, fallback?: string) => string;
  hazardLabel: (hazard: HazardType, short?: boolean) => string;
  severityLabel: (severity: string) => string;
  reportStatusLabel: (status: ReportStatus) => string;
  mapLayerLabel: (layer: HazardMapLayer, short?: boolean) => string;
  languageNativeName: string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{
  lang: LanguageCode;
  setLang: (next: LanguageCode) => void;
  children: React.ReactNode;
}> = ({ lang, setLang, children }) => {
  const t = useCallback(
    (key: UiTranslationKey, vars?: Record<string, string | number>) => {
      let text: string = UI_TEXT[lang]?.[key] ?? UI_TEXT.en[key];
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          text = text.replace(`{${k}}`, String(v));
        }
      }
      return text;
    },
    [lang]
  );

  const districtName = useCallback(
    (districtId: string, fallback?: string) => {
      const normalized = districtId.toLowerCase().replace(/[\s-]+/g, '_');
      return (
        DISTRICT_NAMES[normalized]?.[lang] ||
        fallback ||
        districtId.replace(/_/g, ' ')
      );
    },
    [lang]
  );

  const provinceName = useCallback(
    (provinceId: string, fallback?: string) => {
      const normalized = provinceId.toLowerCase().replace(/[\s-]+/g, '_');
      return (
        PROVINCE_NAMES[normalized]?.[lang] ||
        fallback ||
        provinceId.replace(/_/g, ' ')
      );
    },
    [lang]
  );

  const hazardLabel = useCallback(
    (hazard: HazardType, short = false) => {
      const entry = HAZARD_I18N[hazard]?.[lang] || HAZARD_I18N[hazard]?.en;
      if (!entry) return hazard;
      return short ? entry.shortLabel : entry.label;
    },
    [lang]
  );

  const severityLabel = useCallback(
    (severity: string) => {
      return SEVERITY_I18N[severity]?.[lang] || SEVERITY_I18N[severity]?.en || severity;
    },
    [lang]
  );

  const reportStatusLabel = useCallback(
    (status: ReportStatus) => {
      return REPORT_STATUS_I18N[status]?.[lang] || REPORT_STATUS_I18N[status]?.en || status;
    },
    [lang]
  );

  const mapLayerLabel = useCallback(
    (layer: HazardMapLayer, short = false) => {
      const entry = MAP_LAYER_I18N[layer]?.[lang] || MAP_LAYER_I18N[layer]?.en;
      if (!entry) return layer;
      return short ? entry.shortLabel : entry.label;
    },
    [lang]
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      setLang,
      t,
      districtName,
      provinceName,
      hazardLabel,
      severityLabel,
      reportStatusLabel,
      mapLayerLabel,
      languageNativeName: LANGUAGE_META[lang].nativeLabel,
    }),
    [
      lang,
      setLang,
      t,
      districtName,
      provinceName,
      hazardLabel,
      severityLabel,
      reportStatusLabel,
      mapLayerLabel,
    ]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
