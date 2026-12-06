import React, { useMemo, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { ExternalLink, Globe2, PhoneCall, Satellite, ShieldCheck } from 'lucide-react';
import {
  GEE_ARCHITECTURE_PIPELINES,
  HAZARD_METADATA,
  OFFICIAL_AGENCIES,
  SEVERITY_METADATA,
} from '../data/sriLankaData';
import { useLanguage } from '../i18n/LanguageContext';
import {
  DistrictRecord,
  HazardObservationRecord,
  HazardType,
  OfficialAlertRecord,
} from '../types/disaster';

interface MultiHazardHubProps {
  districts: DistrictRecord[];
  alerts: OfficialAlertRecord[];
  observations: HazardObservationRecord[];
  isRealtimeLive?: boolean;
  realtimeUpdatedAtIso?: string;
  isOfficialWarningsLive?: boolean;
  officialWarningsUpdatedAtIso?: string;
  onSelectDistrict: (districtId: string) => void;
}

export const MultiHazardHub: React.FC<MultiHazardHubProps> = ({
  districts,
  alerts,
  observations,
  isRealtimeLive = false,
  realtimeUpdatedAtIso,
  isOfficialWarningsLive = false,
  officialWarningsUpdatedAtIso,
  onSelectDistrict,
}) => {
  const { t, districtName, hazardLabel, severityLabel } = useLanguage();
  const [activeHazard, setActiveHazard] = useState<HazardType>('flood');
  const [epistemicTab, setEpistemicTab] = useState<'official' | 'gee' | 'observations'>('official');

  const rankedDistricts = useMemo(() => {
    return [...districts].sort(
      (a, b) => b.hazardWeights[activeHazard] - a.hazardWeights[activeHazard]
    );
  }, [districts, activeHazard]);

  const filteredAlerts = useMemo(
    () => alerts.filter((a) => a.status === 'active'),
    [alerts]
  );

  return (
    <div className="space-y-6">
      {/* Epistemic Separation Switcher */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-display font-bold text-slate-100">
            {t('multiHazardTitle')}
          </h2>
          <p className="text-xs text-slate-400">{t('multiHazardSub')}</p>
        </div>
        <LayoutGroup id="hub-epistemic-tabs">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#060D1A] border border-slate-800 rounded-lg shrink-0">
            {(
              [
                {
                  id: 'official',
                  label: isOfficialWarningsLive
                    ? t('kpiOfficialWarnings')
                    : t('tabOfficialBulletins'),
                },
                { id: 'gee', label: t('tabEarthEngine') },
                { id: 'observations', label: t('tabHazardObservations') },
              ] as const
            ).map((tab) => {
              const active = epistemicTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEpistemicTab(tab.id)}
                  className={`relative px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active ? 'text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="hub-epistemic-active-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute inset-0 rounded-md bg-cyan-500 pointer-events-none"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      </div>

      <AnimatePresence mode="wait">
        {epistemicTab === 'official' && (
          <motion.div
            key="hub-tab-official"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-6"
          >
            {/* Official Sri Lanka Agencies Directory */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {OFFICIAL_AGENCIES.map((agency) => (
                <div
                  key={agency.shortName}
                  className="panel-surface border border-slate-800/90 hover:border-cyan-500/45 rounded-xl p-4 flex flex-col justify-between gap-3 surface-interactive"
                >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-cyan-400">
                      {agency.shortName}
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-200 tabular-nums">
                      <PhoneCall className="w-3 h-3 text-emerald-400" />
                      {agency.hotline}
                    </span>
                  </div>
                  <h3 className="text-sm font-display font-semibold text-slate-100">
                    {agency.name}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">{agency.scope}</p>
                </div>
                <a
                  href={agency.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-400 hover:text-cyan-300"
                >
                  <span>{t('visitOfficialPortal')}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ))}
          </div>

          {/* Active Advisory Records */}
          <div className="panel-surface border border-slate-800/90 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <h3 className="text-sm font-display font-semibold text-slate-100">
                  {t('trackedAdvisoryRecords', { count: filteredAlerts.length })}
                </h3>
              </div>
              {isOfficialWarningsLive ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {t('officialLiveRecordsTag')}
                  {officialWarningsUpdatedAtIso
                    ? ` · ${new Date(officialWarningsUpdatedAtIso).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </span>
              ) : (
                <span className="text-xs text-amber-400">
                  {t('demoBaselineAdminRecords')}
                </span>
              )}
            </div>
            <div className="divide-y divide-slate-800/80">
              {filteredAlerts.map((alert) => {
                const sev = SEVERITY_METADATA[alert.severity] || SEVERITY_METADATA.advisory;
                return (
                  <div key={alert.id} className="p-4 sm:p-5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {!alert.isDemoRecord ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono font-semibold text-emerald-300">
                            {t('officialBadge')}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-400">
                            {t('demoReference')}
                          </span>
                        )}
                        <span className={`font-semibold ${sev.textClass}`}>
                          {severityLabel(alert.severity)}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="text-slate-300 font-medium capitalize">
                          {hazardLabel(alert.hazardType)}
                        </span>
                        <span className="text-slate-600">·</span>
                        <button
                          type="button"
                          onClick={() => onSelectDistrict(alert.districtId)}
                          className="text-cyan-400 hover:underline capitalize cursor-pointer"
                        >
                          {alert.isNationalScope
                            ? t('nationalAdvisoryScope')
                            : `${districtName(alert.districtId)} ${t('districtSuffix')}`}
                        </button>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {alert.publishedTimeLabel || new Date(alert.updatedAtIso).toLocaleString()}
                      </span>
                    </div>
                    <h4 className="text-sm font-semibold text-slate-100">{alert.title}</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {alert.officialInstructions}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
                      <span>{alert.issuingAgency}</span>
                      <a
                        href={alert.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300 font-medium"
                      >
                        {alert.sourceUrl.endsWith('.pdf') ? t('openOfficialPdf') : t('verifyOfficialSource')}{' '}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
            </div>
          </motion.div>
        )}

        {epistemicTab === 'gee' && (
          <motion.div
            key="hub-tab-gee"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-6"
          >
            <div className="bg-[#0B1629] border border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-cyan-400 text-xs font-medium">
                <Satellite className="w-4 h-4" />
                <span>{t('geeArchTitle')}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-w-4xl">
                {t('geeArchBody')}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {GEE_ARCHITECTURE_PIPELINES.map((pipe) => (
                <div
                  key={pipe.id}
                  className="group bg-[#0B1629] border border-slate-800 hover:border-cyan-500/40 rounded-xl overflow-hidden flex flex-col surface-interactive"
                >
                  <div className="aspect-video w-full bg-[#060D1A] relative overflow-hidden border-b border-slate-800">
                    <img
                      src={pipe.imagePath}
                      alt={pipe.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#060D1A] via-transparent to-transparent opacity-80" />
                    <div className="absolute bottom-2.5 left-3 right-3 text-[11px] font-mono text-cyan-300 truncate">
                      {pipe.dataset}
                    </div>
                  </div>
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-2">
                      <h3 className="text-sm font-display font-semibold text-slate-100">
                        {pipe.title}
                      </h3>
                      <div className="text-xs text-slate-300">{pipe.targetHazards}</div>
                      <div className="p-2.5 rounded-lg bg-[#060D1A] border border-slate-800/80 font-mono text-[11px] text-cyan-300 leading-relaxed">
                        {pipe.pipelineFormula}
                      </div>
                    </div>
                    <div className="space-y-1 pt-2 border-t border-slate-800/80 text-[11px] text-slate-400">
                      <div>Cadence: {pipe.cadence}</div>
                      <div className="text-amber-300/90">Limitation: {pipe.limitation}</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </motion.div>
        )}

        {epistemicTab === 'observations' && (
          <motion.div
            key="hub-tab-observations"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            className="bg-[#0B1629] border border-slate-800 rounded-xl divide-y divide-slate-800"
          >
          <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-cyan-400" />
              <h3 className="text-sm font-display font-semibold text-slate-100">
                {t('multiLayerObsTitle')}
              </h3>
            </div>
            {isRealtimeLive ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {t('liveTelemetryTag')}
                {realtimeUpdatedAtIso
                  ? ` · ${new Date(realtimeUpdatedAtIso).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : ''}
              </span>
            ) : (
              <span className="text-xs text-slate-400">{t('baselineTelemetryTag')}</span>
            )}
          </div>
          {observations.map((obs) => (
            <div key={obs.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  {!obs.isDemoRecord ? (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-semibold text-emerald-300">
                      {t('liveBadge')}
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-400">
                      {t('demoReference')}
                    </span>
                  )}
                  <span className="capitalize text-cyan-400 font-medium">
                    {obs.observationLayer.replace('_', ' ')}
                  </span>
                  <span>·</span>
                  <span>{districtName(obs.districtId)}</span>
                  <span>·</span>
                  <span>{hazardLabel(obs.hazardType, true)}</span>
                  <span>·</span>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {new Date(obs.observedAtIso).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">{obs.summary}</p>
                <a
                  href={obs.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-cyan-400 hover:underline"
                >
                  {obs.sourceName} <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <div className="text-left sm:text-right shrink-0">
                <div className="text-lg font-mono font-bold text-slate-100 tabular-nums">
                  {obs.metricValue} <span className="text-xs font-normal text-slate-400">{obs.metricUnit}</span>
                </div>
                <div className="text-[11px] uppercase font-mono text-amber-400">
                  {obs.riskBand}
                </div>
              </div>
            </div>
          ))}
        </motion.div>
      )}
      </AnimatePresence>

      {/* 25-District Cross-Hazard Comparative Bar Chart */}
      <div className="panel-surface border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-display font-semibold text-slate-100">
              {t('susceptibilityComparisonTitle')}
            </h3>
            <p className="text-xs text-slate-400">{t('susceptibilityComparisonSub')}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(HAZARD_METADATA) as HazardType[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setActiveHazard(h)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                  activeHazard === h
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'bg-[#060D1A] border border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                {hazardLabel(h, true)}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5 pt-2">
          {rankedDistricts.map((d, idx) => {
            const val = d.hazardWeights[activeHazard];
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSelectDistrict(d.id)}
                className="flex items-center gap-2.5 text-left group cursor-pointer py-1"
              >
                <span className="w-24 text-xs text-slate-300 group-hover:text-cyan-400 transition-colors truncate">
                  {districtName(d.id, d.name)}
                </span>
                <div className="flex-1 h-2 bg-[#060D1A] border border-slate-800/80 rounded-sm overflow-hidden">
                  <motion.div
                    key={`${activeHazard}-${d.id}`}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: val / 100 }}
                    transition={{
                      duration: 0.36,
                      delay: Math.min(idx * 0.012, 0.2),
                      ease: [0.16, 1, 0.3, 1],
                    }}
                    className="h-full w-full"
                    style={{
                      transformOrigin: 'left',
                      backgroundColor: HAZARD_METADATA[activeHazard].colorHex,
                    }}
                  />
                </div>
                <span className="w-8 text-right font-mono text-xs text-slate-200 tabular-nums">
                  {val}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
