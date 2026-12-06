import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Bot,
  Clock,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react';
import { HAZARD_METADATA, SEVERITY_METADATA } from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import {
  CommunityReportRecord,
  DistrictRecord,
  HazardObservationRecord,
  HazardType,
  OfficialAlertRecord,
  ProvinceRecord,
} from '../types/disaster';
import { SriLankaMap } from './SriLankaMap';

interface NationalDashboardProps {
  provinces: ProvinceRecord[];
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  observations: HazardObservationRecord[];
  reports: CommunityReportRecord[];
  selectedDistrictId: string;
  onSelectDistrict: (districtId: string) => void;
  onAskAiAboutDistrict: (districtId: string) => void;
  onSimulateDistrict: (districtId: string) => void;
  fromFirestore: boolean;
  quotaExceeded: boolean;
  isRealtimeLive?: boolean;
  realtimeLoading?: boolean;
  realtimeUpdatedAtIso?: string;
  isOfficialWarningsLive?: boolean;
  officialWarningsUpdatedAtIso?: string;
  onRefreshRealtime?: () => void;
}

export const NationalDashboard: React.FC<NationalDashboardProps> = ({
  provinces,
  districts,
  alerts,
  observations,
  reports,
  selectedDistrictId,
  onSelectDistrict,
  onAskAiAboutDistrict,
  onSimulateDistrict,
  fromFirestore,
  quotaExceeded,
  isRealtimeLive = false,
  realtimeLoading = false,
  realtimeUpdatedAtIso,
  isOfficialWarningsLive = false,
  officialWarningsUpdatedAtIso,
  onRefreshRealtime,
}) => {
  const { t, districtName, provinceName, hazardLabel, severityLabel } = useLanguage();
  const [selectedProvinceId, setSelectedProvinceId] = useState<string>('all');
  const [selectedHazard, setSelectedHazard] = useState<HazardType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredDistricts = useMemo(() => {
    return districts.filter((d) => {
      if (selectedProvinceId !== 'all' && d.provinceId !== selectedProvinceId) return false;
      if (selectedHazard !== 'all' && d.primaryHazard !== selectedHazard && d.hazardWeights[selectedHazard] < 60) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          d.name.toLowerCase().includes(q) ||
          districtName(d.id, d.name).toLowerCase().includes(q) ||
          d.provinceName.toLowerCase().includes(q) ||
          provinceName(d.provinceId, d.provinceName).toLowerCase().includes(q) ||
          d.code.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [districts, selectedProvinceId, selectedHazard, searchQuery, districtName, provinceName]);

  const selectedDistrict = useMemo(() => {
    return (
      districts.find((d) => d.id === selectedDistrictId) ||
      filteredDistricts[0] ||
      districts[0]
    );
  }, [districts, filteredDistricts, selectedDistrictId]);

  const districtAlerts = useMemo(() => {
    if (!selectedDistrict) return [];
    return alerts.filter((a) => a.districtId === selectedDistrict.id && a.status === 'active');
  }, [alerts, selectedDistrict]);

  const districtReports = useMemo(() => {
    if (!selectedDistrict) return [];
    return reports.filter((r) => r.districtId === selectedDistrict.id);
  }, [reports, selectedDistrict]);

  const activeOfficialAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'active' && !a.isDemoRecord),
    [alerts]
  );

  const activeAlertsCount = useMemo(
    () =>
      activeOfficialAlerts.length > 0
        ? activeOfficialAlerts.length
        : alerts.filter((a) => a.status === 'active').length,
    [activeOfficialAlerts, alerts]
  );

  const elevatedDistrictsCount = useMemo(
    () =>
      districts.filter((d) =>
        ['watch', 'warning', 'critical'].includes(d.activeAlertLevel)
      ).length,
    [districts]
  );

  const verifiedReportsCount = useMemo(
    () => reports.filter((r) => r.status === 'verified').length,
    [reports]
  );

  const observationsByDistrict = useMemo(() => {
    const grouped: Record<string, HazardObservationRecord[]> = {};
    observations.forEach((o) => {
      if (!grouped[o.districtId]) grouped[o.districtId] = [];
      grouped[o.districtId].push(o);
    });
    return grouped;
  }, [observations]);

  const districtObservations = useMemo(() => {
    if (!selectedDistrict) return [];
    return observationsByDistrict[selectedDistrict.id] || [];
  }, [observationsByDistrict, selectedDistrict]);

  const filteredDistrictIds = useMemo(
    () => filteredDistricts.map((d) => d.id),
    [filteredDistricts]
  );

  return (
    <div className="space-y-6">
      {/* Epistemic Provenance Notice */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl panel-surface border border-slate-800/90 text-xs text-slate-300">
        <div className="flex items-start sm:items-center gap-2.5">
          {isRealtimeLive ? (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono font-semibold text-emerald-300 shrink-0 mt-0.5 sm:mt-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              {t('liveBadge')}
            </span>
          ) : (
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
          )}
          <span>
            <strong className="text-slate-100 font-medium">
              {isRealtimeLive ? t('liveTelemetryTitle') : t('baselineBannerTitle')}
            </strong>{' '}
            {isRealtimeLive ? t('liveTelemetryBody') : t('baselineBannerBody')}
          </span>
        </div>
        <div className="flex items-center gap-2.5 font-mono text-[11px] text-slate-400 whitespace-nowrap shrink-0">
          <Clock className="w-3.5 h-3.5 text-cyan-400" />
          <span>
            {fromFirestore ? `${t('firestoreSynced')} · ` : ''}
            {isRealtimeLive
              ? t('liveUpdatedAt', {
                  time: new Date(
                    realtimeUpdatedAtIso || selectedDistrict?.updatedAtIso || Date.now()
                  ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                })
              : `${t('baselineRef')} · ${new Date(
                  selectedDistrict?.updatedAtIso || Date.now()
                ).toLocaleDateString()}`}
          </span>
          {onRefreshRealtime && (
            <button
              type="button"
              onClick={onRefreshRealtime}
              disabled={realtimeLoading}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#060D1A] border border-slate-700 text-[11px] font-sans font-medium text-cyan-300 hover:border-cyan-500 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${realtimeLoading ? 'animate-spin' : ''}`} />
              <span>{realtimeLoading ? t('syncingLive') : t('refreshLive')}</span>
            </button>
          )}
        </div>
      </div>

      {/* National KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 panel-surface border border-slate-800/90 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-800/90 overflow-hidden">
        {[
          {
            label: t('kpiCoverage'),
            value: `${districts.length} / 25`,
            valueClass: 'text-slate-50',
            sub: t('kpiProvincesMonitored', { count: provinces.length }),
            subClass: 'text-cyan-400',
            topGlow: 'from-cyan-500/45 via-cyan-400/15 to-transparent',
          },
          {
            label:
              activeOfficialAlerts.length > 0
                ? t('kpiOfficialWarnings')
                : t('kpiActiveAdvisories'),
            value: String(activeAlertsCount),
            valueClass: activeOfficialAlerts.length > 0 ? 'text-amber-300' : 'text-slate-50',
            sub: t('kpiAdvisoriesSub'),
            subClass: activeOfficialAlerts.length > 0 ? 'text-cyan-400' : 'text-slate-400',
            topGlow: activeOfficialAlerts.length > 0 ? 'from-amber-400/50 via-amber-400/15 to-transparent' : 'from-slate-500/30 to-transparent',
          },
          {
            label: t('kpiWatchWarningCritical'),
            value: String(elevatedDistrictsCount),
            valueClass: 'text-amber-400',
            sub: t('kpiAboveAdvisory'),
            subClass: 'text-slate-400',
            topGlow: 'from-orange-400/45 via-amber-400/15 to-transparent',
          },
          {
            label: t('kpiCommunityReports'),
            value: String(verifiedReportsCount),
            valueClass: 'text-emerald-400',
            sub: t('kpiTotalTracked', { count: reports.length }),
            subClass: 'text-slate-400',
            topGlow: 'from-emerald-400/45 via-emerald-400/15 to-transparent',
          },
        ].map((kpi, idx) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24, delay: idx * 0.045, ease: [0.16, 1, 0.3, 1] }}
            className="relative p-4 sm:p-5 space-y-1.5 hover:bg-slate-800/25 transition-colors group"
          >
            <div className={`absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r ${kpi.topGlow} opacity-80 group-hover:opacity-100 transition-opacity`} />
            <div className="text-xs font-medium text-slate-400">{kpi.label}</div>
            <div className={`text-2xl sm:text-[28px] font-display font-bold tracking-tight tabular-nums leading-none ${kpi.valueClass}`}>
              {kpi.value}
            </div>
            <div className={`text-xs ${kpi.subClass}`}>{kpi.sub}</div>
          </motion.div>
        ))}
      </div>

      {/* Live Official Sri Lanka Warnings & Bulletins Strip */}
      {activeOfficialAlerts.length > 0 && (
        <motion.section
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="relative panel-surface border border-amber-500/30 rounded-xl p-4 sm:p-5 space-y-3.5 overflow-hidden"
        >
          <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/50 to-transparent pointer-events-none" />
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <h2 className="text-sm font-display font-bold text-slate-100">
                    {t('officialLiveFeedTitle')}
                  </h2>
                  {isOfficialWarningsLive && (
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-emerald-400">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      {t('officialBadge')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">{t('officialLiveFeedSub')}</p>
              </div>
            </div>
            {officialWarningsUpdatedAtIso && (
              <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                {t('officialLiveRecordsTag')} ·{' '}
                {new Date(officialWarningsUpdatedAtIso).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {activeOfficialAlerts.slice(0, 6).map((alert) => {
              const sev = SEVERITY_METADATA[alert.severity] || SEVERITY_METADATA.advisory;
              const topWash =
                alert.severity === 'critical'
                  ? 'from-red-500/10'
                  : alert.severity === 'warning'
                  ? 'from-amber-500/10'
                  : 'from-cyan-500/10';
              return (
                <div
                  key={alert.id}
                  className={`relative p-3.5 rounded-xl bg-gradient-to-b ${topWash} via-[#071122]/95 to-[#060D1A] border border-slate-800/90 hover:border-cyan-500/45 surface-interactive flex flex-col justify-between gap-3`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className={`font-semibold ${sev.textClass}`}>
                        {severityLabel(alert.severity)}
                      </span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {alert.publishedTimeLabel ||
                          new Date(alert.updatedAtIso).toLocaleDateString()}
                      </span>
                    </div>
                    <h3 className="text-[13px] font-display font-semibold text-slate-100 leading-snug">
                      {alert.title}
                    </h3>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span className="text-cyan-300/90">{alert.issuingAgency}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {alert.isNationalScope
                          ? t('nationalAdvisoryScope')
                          : `${districtName(alert.districtId)} ${t('districtSuffix')}`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-800/80 text-[11px]">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectDistrict(alert.districtId)}
                        className="text-slate-300 hover:text-cyan-300 font-medium cursor-pointer transition-colors"
                      >
                        {t('inspectDistrictBtn')}
                      </button>
                      <span className="text-slate-700" aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => onSimulateDistrict(alert.districtId)}
                        className="text-amber-300 hover:text-amber-200 font-medium cursor-pointer transition-colors"
                      >
                        {t('simulateImpact')}
                      </button>
                    </div>
                    <a
                      href={alert.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-cyan-400 hover:text-cyan-300 shrink-0"
                    >
                      <FileText className="w-3 h-3" />
                      <span>{t('openOfficialPdf')}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.section>
      )}

      {/* Filters Toolbar */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="province-select" className="text-xs font-medium text-slate-400">
              {t('filterProvince')}
            </label>
            <select
              id="province-select"
              value={selectedProvinceId}
              onChange={(e) => setSelectedProvinceId(e.target.value)}
              className="bg-[#060D1A] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
            >
              <option value="all">{t('allProvincesOption')}</option>
              {provinces.map((p) => (
                <option key={p.id} value={p.id}>
                  {provinceName(p.id, p.name)} ({p.districtCount})
                </option>
              ))}
            </select>

            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                className="w-full bg-[#060D1A] border border-slate-700 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedHazard('all')}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                selectedHazard === 'all'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'bg-[#060D1A] text-slate-300 border border-slate-800 hover:border-slate-600'
              }`}
            >
              {t('allHazards')}
            </button>
            {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setSelectedHazard(h)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  selectedHazard === h
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-[#060D1A] text-slate-300 border border-slate-800 hover:border-slate-600'
                }`}
              >
                {hazardLabel(h, true)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Geospatial Map + District Intelligence Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col gap-3">
          <SriLankaMap
            allDistricts={districts}
            filteredDistrictIds={filteredDistrictIds}
            provinces={provinces}
            observations={observations}
            reports={reports}
            selectedDistrictId={selectedDistrict?.id || 'colombo'}
            selectedProvinceId={selectedProvinceId}
            selectedHazard={selectedHazard}
            onSelectDistrict={onSelectDistrict}
            quotaExceeded={quotaExceeded}
            fromFirestore={fromFirestore}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 px-1">
            <span>{t('filterMatchText', { count: filteredDistricts.length })}</span>
            <span>{t('clickDistrictHint')}</span>
          </div>
        </div>

        {/* Selected District Inspector */}
        {selectedDistrict && (
          <div className="lg:col-span-5 panel-surface border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-5 overflow-hidden relative">
            <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-cyan-500/[0.06] to-transparent pointer-events-none" />
            <AnimatePresence mode="wait">
              <motion.div
                key={selectedDistrict.id}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="relative space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-400">
                      {provinceName(selectedDistrict.provinceId, selectedDistrict.provinceName)} · {selectedDistrict.code} · {selectedDistrict.riverBasin}
                    </div>
                    <h2 className="text-xl font-display font-bold text-slate-100 mt-0.5">
                      {districtName(selectedDistrict.id, selectedDistrict.name)} {t('districtSuffix')}
                    </h2>
                  </div>
                  <div
                    className={`px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap ${
                      SEVERITY_METADATA[selectedDistrict.activeAlertLevel].bgClass
                    } ${SEVERITY_METADATA[selectedDistrict.activeAlertLevel].borderClass} ${
                      SEVERITY_METADATA[selectedDistrict.activeAlertLevel].textClass
                    }`}
                  >
                    {severityLabel(selectedDistrict.activeAlertLevel)}
                  </div>
                </div>

                <div className="text-xs text-slate-300 leading-relaxed">
                  {selectedDistrict.terrainProfile}. {t('populationBaseline')}{' '}
                  <span className="font-mono text-slate-100 tabular-nums">
                    {selectedDistrict.populationEstimate.toLocaleString()}
                  </span>
                  . {t('coordinates')}{' '}
                  <span className="font-mono text-slate-400 tabular-nums">
                    {selectedDistrict.lat.toFixed(3)}°N, {selectedDistrict.lng.toFixed(3)}°E
                  </span>
                </div>

                {/* Telemetry Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80">
                  <div>
                    <div className="text-[11px] text-slate-400">
                      {selectedDistrict.isLiveTelemetry
                        ? t('metricRain24h').replace(/\s*\([^)]*\)/, '')
                        : t('metricRain24h')}
                    </div>
                    <div className="text-base font-mono font-semibold text-slate-100 tabular-nums">
                      {typeof selectedDistrict.rainfall24hMm === 'number'
                        ? `${selectedDistrict.rainfall24hMm} mm`
                        : t('missingData')}
                    </div>
                    {typeof selectedDistrict.currentRainMm === 'number' && (
                      <div className="text-[10px] font-mono text-cyan-400 tabular-nums">
                        {t('metricLivePrecip', { rain: selectedDistrict.currentRainMm })}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricTempHumidity')}</div>
                    <div className="text-base font-mono font-semibold text-slate-100 tabular-nums">
                      {typeof selectedDistrict.temperatureC === 'number'
                        ? `${selectedDistrict.temperatureC.toFixed(1)}°C`
                        : t('missingData')}
                    </div>
                    {typeof selectedDistrict.humidityPct === 'number' && (
                      <div className="text-[10px] font-mono text-slate-400 tabular-nums">
                        RH {selectedDistrict.humidityPct}%
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricSoilSat')}</div>
                    <div className="text-base font-mono font-semibold text-slate-100 tabular-nums">
                      {typeof selectedDistrict.soilSaturationPct === 'number'
                        ? `${selectedDistrict.soilSaturationPct}%`
                        : t('missingData')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricWindGusts')}</div>
                    <div className="text-base font-mono font-semibold text-slate-100 tabular-nums">
                      {typeof selectedDistrict.windGustKmh === 'number'
                        ? `${selectedDistrict.windGustKmh} km/h`
                        : t('missingData')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricRiverDischarge')}</div>
                    <div className="text-sm font-mono font-semibold text-cyan-300 tabular-nums">
                      {typeof selectedDistrict.riverDischargeM3s === 'number'
                        ? `${selectedDistrict.riverDischargeM3s} m³/s`
                        : selectedDistrict.riverStageStatus}
                    </div>
                    {typeof selectedDistrict.riverDischargeM3s === 'number' && (
                      <div className="text-[10px] font-mono text-slate-400 truncate">
                        {selectedDistrict.riverStageStatus}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricGeeFlood')}</div>
                    <div className="text-base font-mono font-semibold text-cyan-400 tabular-nums">
                      {typeof selectedDistrict.geeFloodIndex === 'number'
                        ? `${selectedDistrict.geeFloodIndex} / 100`
                        : t('missingData')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricGeeSlope')}</div>
                    <div className="text-base font-mono font-semibold text-amber-400 tabular-nums">
                      {typeof selectedDistrict.geeSlopeRisk === 'number'
                        ? `${selectedDistrict.geeSlopeRisk} / 100`
                        : t('missingData')}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">{t('metricStationFeed')}</div>
                    {districtObservations.length > 0 ? (
                      <div
                        className="text-xs font-medium text-emerald-400 truncate"
                        title={`${districtObservations[0].sourceName}: ${districtObservations[0].metricValue} ${districtObservations[0].metricUnit}`}
                      >
                        {t('activeCount', { count: districtObservations.length })} ({districtObservations[0].metricValue}{' '}
                        {districtObservations[0].metricUnit})
                      </div>
                    ) : (
                      <div className="text-xs font-mono text-amber-300">
                        {t('noLiveStation')}
                      </div>
                    )}
                  </div>
                </div>

                {/* Multi-Hazard Exposure Bars */}
                <div className="space-y-2 pt-3 border-t border-slate-800/80">
                  <div className="text-xs font-medium text-slate-300">
                    {t('multiHazardProfile')}
                  </div>
                  <div className="space-y-1.5">
                    {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h, barIdx) => {
                      const score = selectedDistrict.hazardWeights[h];
                      return (
                        <div key={h} className="flex items-center gap-2 text-xs">
                          <span className="w-24 text-slate-400 truncate">
                            {hazardLabel(h, true)}
                          </span>
                          <div className="flex-1 h-1.5 bg-slate-800 rounded-sm overflow-hidden">
                            <motion.div
                              initial={{ scaleX: 0 }}
                              animate={{ scaleX: score / 100 }}
                              transition={{
                                duration: 0.4,
                                delay: barIdx * 0.03,
                                ease: [0.16, 1, 0.3, 1],
                              }}
                              className="h-full w-full rounded-sm"
                              style={{
                                transformOrigin: 'left',
                                backgroundColor: HAZARD_METADATA[h].colorHex,
                              }}
                            />
                          </div>
                          <span className="w-8 text-right font-mono text-[11px] text-slate-300 tabular-nums">
                            {score}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Official / Demo Advisory Section */}
                <div className="space-y-2 pt-3 border-t border-slate-800/80">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">
                      {t('officialBaselineAdvisory', { count: districtAlerts.length })}
                    </span>
                    <a
                      href={selectedDistrict.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                    >
                      <span>{selectedDistrict.sourceAgency.split('(')[0].trim()}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  {districtAlerts.length > 0 ? (
                    <div className="space-y-2">
                      {districtAlerts.map((alert) => (
                        <div key={alert.id} className="p-3 rounded-lg bg-[#060D1A] border border-slate-800 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-100">{alert.title}</div>
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${
                                alert.isDemoRecord
                                  ? 'bg-slate-800 border-slate-700 text-slate-400'
                                  : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              }`}
                            >
                              {alert.isDemoRecord ? t('demoReference') : t('officialBadge')}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed">
                            {alert.officialInstructions}
                          </p>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                            <span>
                              {alert.issuingAgency}
                              {alert.publishedTimeLabel ? ` · ${alert.publishedTimeLabel}` : ''}
                            </span>
                            <a
                              href={alert.sourceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                            >
                              <span>{alert.sourceUrl.endsWith('.pdf') ? t('openOfficialPdf') : t('verifyOfficialSource')}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-3 rounded-lg bg-[#060D1A] border border-slate-800/70 text-xs text-slate-400">
                      {t('noActiveBulletins', { district: districtName(selectedDistrict.id, selectedDistrict.name) })}
                    </div>
                  )}

                  {districtReports.length > 0 && (
                    <div className="text-xs text-slate-400">
                      {t('communityReportsTracked', {
                        count: districtReports.length,
                        district: districtName(selectedDistrict.id, selectedDistrict.name),
                      })}
                    </div>
                  )}
                </div>
              </motion.div>
            </AnimatePresence>

            {/* Action Footer */}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-800">
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onAskAiAboutDistrict(selectedDistrict.id)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 font-semibold text-xs hover:bg-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Bot className="w-4 h-4" />
                {t('askGeminiAi')}
              </motion.button>
              <motion.button
                type="button"
                whileHover={{ y: -1 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => onSimulateDistrict(selectedDistrict.id)}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-800 text-slate-100 border border-slate-700 font-medium text-xs hover:border-cyan-500 transition-colors cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-4 h-4 text-cyan-400" />
                {t('simulateImpact')}
              </motion.button>
            </div>
          </div>
        )}
      </div>

      {/* Complete 25-District Intelligence Grid */}
      <div className="panel-surface border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('matrixTitle')}
            </h3>
            <p className="text-xs text-slate-400">{t('matrixSubtitle')}</p>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {t('showingDistricts', { count: filteredDistricts.length })}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#0F1D35] border-b border-slate-800 text-[11px] font-medium text-slate-400">
                <th className="py-2.5 px-4">{t('colDistrict')}</th>
                <th className="py-2.5 px-4">{t('colProvince')}</th>
                <th className="py-2.5 px-4">{t('colPrimaryHazard')}</th>
                <th className="py-2.5 px-4">{t('colBaselineLevel')}</th>
                <th className="py-2.5 px-4 text-right">{t('colRain24h')}</th>
                <th className="py-2.5 px-4 text-right">{t('colSoilSat')}</th>
                <th className="py-2.5 px-4 text-right">{t('colLiveTemp')}</th>
                <th className="py-2.5 px-4 text-right">{t('colGeeFlood')}</th>
                <th className="py-2.5 px-4 text-right">{t('colGeeSlope')}</th>
                <th className="py-2.5 px-4">{t('colStationFeed')}</th>
                <th className="py-2.5 px-4">{t('colSource')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-xs">
              {filteredDistricts.map((d) => {
                const isSelected = d.id === selectedDistrict?.id;
                const sev = SEVERITY_METADATA[d.activeAlertLevel] || SEVERITY_METADATA.normal;
                const obsList = observationsByDistrict[d.id] || [];
                return (
                  <tr
                    key={d.id}
                    onClick={() => onSelectDistrict(d.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-cyan-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="py-2.5 px-4 font-medium text-slate-100 whitespace-nowrap">
                      {districtName(d.id, d.name)}{' '}
                      <span className="font-mono text-[11px] text-slate-400">({d.code})</span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {provinceName(d.provinceId, d.provinceName)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-200 whitespace-nowrap">
                      {hazardLabel(d.primaryHazard, true)}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span className={`font-medium ${sev.textClass}`}>
                        {severityLabel(d.activeAlertLevel)}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {typeof d.rainfall24hMm === 'number' ? `${d.rainfall24hMm} mm` : t('missingData')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {typeof d.soilSaturationPct === 'number' ? `${d.soilSaturationPct}%` : t('missingData')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      {typeof d.temperatureC === 'number'
                        ? `${d.temperatureC.toFixed(1)}°C / ${d.windGustKmh ?? '--'}`
                        : typeof d.windGustKmh === 'number'
                        ? `${d.windGustKmh} km/h`
                        : t('missingData')}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-cyan-400 tabular-nums">
                      {typeof d.geeFloodIndex === 'number' ? (
                        <div className="inline-flex items-center justify-end gap-2">
                          <div className="w-10 h-1.5 bg-slate-800/90 rounded-sm overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-cyan-400 rounded-sm"
                              style={{ width: `${Math.min(100, d.geeFloodIndex)}%` }}
                            />
                          </div>
                          <span>{d.geeFloodIndex}</span>
                        </div>
                      ) : (
                        t('missingData')
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-amber-400 tabular-nums">
                      {typeof d.geeSlopeRisk === 'number' ? (
                        <div className="inline-flex items-center justify-end gap-2">
                          <div className="w-10 h-1.5 bg-slate-800/90 rounded-sm overflow-hidden hidden sm:block">
                            <div
                              className="h-full bg-amber-400 rounded-sm"
                              style={{ width: `${Math.min(100, d.geeSlopeRisk)}%` }}
                            />
                          </div>
                          <span>{d.geeSlopeRisk}</span>
                        </div>
                      ) : (
                        t('missingData')
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      {obsList.length > 0 ? (
                        <span className="font-mono text-[11px] text-emerald-400">
                          {obsList.length} ({obsList[0].metricValue} {obsList[0].metricUnit})
                        </span>
                      ) : (
                        <span className="font-mono text-[11px] text-amber-300">
                          {t('noLiveStation')}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <a
                        href={d.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
                      >
                        <span>{t('agencyLink')}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                );
              })}
              {filteredDistricts.length === 0 && (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-slate-400">
                    {t('noMatchingDistricts')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
