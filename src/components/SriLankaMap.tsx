/// <reference types="google.maps" />
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AdvancedMarker,
  APILoadingStatus,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  Clock,
  Database,
  ExternalLink,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Satellite,
  ShieldAlert,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  evaluateDistrictMapLayer,
  fetchSriLankaGeodata,
  GeoBoundaryCollection,
  GeoBoundaryFeature,
  GEOBOUNDARIES_PROVENANCE,
  geoGeometryToSvgPath,
  HAZARD_LAYER_META,
  HazardMapLayer,
  LayerEvaluation,
  normalizeDistrictGeoId,
  normalizeProvinceGeoId,
} from '../lib/geoBoundaries';
import {
  CommunityReportRecord,
  DistrictRecord,
  HazardObservationRecord,
  HazardType,
  ProvinceRecord,
} from '../types/disaster';

const SRI_LANKA_CENTER = { lat: 7.8731, lng: 80.7718 };
const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

export interface SriLankaMapProps {
  allDistricts: DistrictRecord[];
  filteredDistrictIds: string[];
  provinces: ProvinceRecord[];
  observations: HazardObservationRecord[];
  reports: CommunityReportRecord[];
  selectedDistrictId: string;
  selectedProvinceId: string;
  selectedHazard: HazardType | 'all';
  onSelectDistrict: (districtId: string) => void;
  quotaExceeded: boolean;
  fromFirestore: boolean;
}

interface HoveredDistrictState {
  geoId: string;
  shapeName: string;
  shapeISO: string;
  district?: DistrictRecord;
  evaluation: LayerEvaluation;
  inFilter: boolean;
}

interface InfoPopupState {
  position: { lat: number; lng: number };
  shapeName: string;
  shapeISO: string;
  district?: DistrictRecord;
  evaluation: LayerEvaluation;
}

function processGeoJsonPoints(
  geometry: google.maps.Data.Geometry,
  callback: (latLng: google.maps.LatLng) => void,
  thisArg: google.maps.LatLngBounds
) {
  geometry.forEachLatLng((latLng) => {
    callback.call(thisArg, latLng);
  });
}

interface GeodataBundle {
  districtsGeo: GeoBoundaryCollection;
  provincesGeo: GeoBoundaryCollection;
  loadedAtIso: string;
}

function GeoJsonSvgFallbackMap({
  geodata,
  geoError,
  districtById,
  filteredSet,
  selectedDistrictId,
  selectedProvinceId,
  selectedHazard,
  activeLayer,
  observations,
  reports,
  showProvinces,
  showReports,
  onSelectDistrict,
  reason,
}: {
  geodata: GeodataBundle | null;
  geoError: string | null;
  districtById: Record<string, DistrictRecord>;
  filteredSet: Record<string, boolean>;
  selectedDistrictId: string;
  selectedProvinceId: string;
  selectedHazard: HazardType | 'all';
  activeLayer: HazardMapLayer;
  observations: HazardObservationRecord[];
  reports: CommunityReportRecord[];
  showProvinces: boolean;
  showReports: boolean;
  onSelectDistrict: (id: string) => void;
  reason: string;
}) {
  const [hovered, setHovered] = useState<HoveredDistrictState | null>(null);

  if (geoError) {
    return (
      <div className="h-[460px] lg:h-[580px] w-full bg-[#071122] rounded-xl border border-red-500/40 flex flex-col items-center justify-center p-6 text-center gap-3">
        <AlertTriangle className="w-8 h-8 text-red-400" />
        <div className="text-sm font-semibold text-red-200">
          Boundary GeoJSON Data Unavailable
        </div>
        <p className="text-xs text-slate-400 max-w-md">{geoError}</p>
      </div>
    );
  }

  if (!geodata) {
    return (
      <div className="h-[460px] lg:h-[580px] w-full bg-[#071122] rounded-xl border border-slate-800 flex items-center justify-center text-xs text-slate-400">
        Loading 25 Sri Lanka district & 9 province GeoJSON boundaries...
      </div>
    );
  }

  const projectPoint = (lat: number, lng: number) => {
    const x = ((lng - 79.45) / (82.0 - 79.45)) * 390 + 35;
    const y = ((9.92 - lat) / (9.92 - 5.86)) * 530 + 35;
    return { x, y };
  };

  return (
    <div className="relative h-[460px] lg:h-[580px] w-full bg-[#071122] rounded-xl border border-slate-800 overflow-hidden flex flex-col">
      <div className="px-4 py-2 border-b border-slate-800/80 flex items-center justify-between bg-[#0B1629]">
        <span className="text-xs font-medium text-slate-200">
          GeoJSON Boundary Vector Engine (25 ADM2 Districts · 9 ADM1 Provinces)
        </span>
        <span className="text-[11px] font-mono text-amber-400">{reason}</span>
      </div>

      <div className="flex-1 relative flex items-center justify-center p-2 overflow-hidden ocean-map-stage">
        <svg viewBox="0 0 460 600" className="h-full max-h-[520px] w-auto select-none">
          <defs>
            <pattern
              id="missingHatch"
              width="6"
              height="6"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="6" fill="#334155" fillOpacity="0.65" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#94A3B8" strokeWidth="1.5" strokeOpacity="0.55" />
            </pattern>
            <filter id="selectedDistrictGlow" x="-20%" y="-20%" width="140%" height="140%">
              <feDropShadow dx="0" dy="0" stdDeviation="3.5" floodColor="#22D3EE" floodOpacity="0.55" />
            </filter>
          </defs>

          {/* Subtle Cartographic Lat/Lon Reference Hairlines */}
          <g className="pointer-events-none" stroke="#1E293B" strokeOpacity="0.55" strokeWidth="0.7" strokeDasharray="3 4">
            <line x1="20" y1="150" x2="440" y2="150" />
            <line x1="20" y1="300" x2="440" y2="300" />
            <line x1="20" y1="450" x2="440" y2="450" />
            <line x1="150" y1="20" x2="150" y2="580" />
            <line x1="310" y1="20" x2="310" y2="580" />
          </g>

          {/* 25 Official District Polygons */}
          {geodata.districtsGeo.features.map((feature: GeoBoundaryFeature) => {
            const geoId = normalizeDistrictGeoId(feature.properties.shapeName);
            const district = districtById[geoId];
            const inFilter = district ? Boolean(filteredSet[district.id]) : false;
            const evaluation = evaluateDistrictMapLayer(
              district,
              activeLayer,
              selectedHazard,
              observations
            );
            const isSelected = district?.id === selectedDistrictId;
            const pathD = geoGeometryToSvgPath(feature.geometry);

            const fillOpacity = !inFilter
              ? 0.14
              : isSelected
              ? 0.85
              : evaluation.fillOpacity;

            return (
              <g
                key={feature.properties.shapeISO || geoId}
                onClick={() => {
                  if (district) onSelectDistrict(district.id);
                }}
                onMouseEnter={() =>
                  setHovered({
                    geoId,
                    shapeName: feature.properties.shapeName,
                    shapeISO: feature.properties.shapeISO,
                    district,
                    evaluation,
                    inFilter,
                  })
                }
                onMouseLeave={() => setHovered(null)}
                className={district ? 'cursor-pointer' : 'cursor-not-allowed'}
              >
                <path
                  d={pathD}
                  fill={evaluation.hasMissingData ? 'url(#missingHatch)' : evaluation.fillColor}
                  fillOpacity={fillOpacity}
                  stroke={
                    isSelected
                      ? '#22D3EE'
                      : hovered?.geoId === geoId
                      ? '#67E8F9'
                      : evaluation.hasMissingData
                      ? '#94A3B8'
                      : '#0F172A'
                  }
                  strokeWidth={isSelected ? 2.1 : hovered?.geoId === geoId ? 1.5 : 0.85}
                  filter={isSelected ? 'url(#selectedDistrictGlow)' : undefined}
                  className="transition-all duration-200"
                />
              </g>
            );
          })}

          {/* Selected District Live Telemetry Radar Beacon */}
          {(() => {
            const activeDist = districtById[selectedDistrictId];
            if (!activeDist) return null;
            const { x, y } = projectPoint(activeDist.lat, activeDist.lng);
            return (
              <g className="pointer-events-none">
                <motion.circle
                  key={`radar-${activeDist.id}`}
                  cx={x}
                  cy={y}
                  r={4}
                  fill="none"
                  stroke="#22D3EE"
                  strokeWidth={1.6}
                  initial={{ r: 4, opacity: 0.85 }}
                  animate={{ r: 17, opacity: 0 }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                />
                <circle
                  cx={x}
                  cy={y}
                  r={3}
                  fill="#22D3EE"
                  stroke="#020617"
                  strokeWidth={1.2}
                />
              </g>
            );
          })()}

          {/* 9 Official Province Borders */}
          {showProvinces &&
            geodata.provincesGeo.features.map((prov: GeoBoundaryFeature) => {
              const provId = normalizeProvinceGeoId(prov.properties.shapeName);
              const isSelectedProv =
                selectedProvinceId !== 'all' && provId === selectedProvinceId;
              return (
                <path
                  key={prov.properties.shapeISO || provId}
                  d={geoGeometryToSvgPath(prov.geometry)}
                  fill="none"
                  stroke={isSelectedProv ? '#22D3EE' : '#94A3B8'}
                  strokeWidth={isSelectedProv ? 2.2 : 1.0}
                  strokeOpacity={
                    selectedProvinceId === 'all' ? 0.55 : isSelectedProv ? 0.95 : 0.2
                  }
                  strokeDasharray={isSelectedProv ? undefined : '3 2'}
                  className="pointer-events-none"
                />
              );
            })}

          {/* Citizen Incident Point Reports */}
          {showReports &&
            reports.slice(0, 25).map((r) => {
              const { x, y } = projectPoint(r.lat, r.lng);
              return (
                <circle
                  key={r.id}
                  cx={x}
                  cy={y}
                  r={3.5}
                  fill={
                    r.status === 'verified'
                      ? '#34D399'
                      : r.status === 'under_review'
                      ? '#FBBF24'
                      : '#38BDF8'
                  }
                  stroke="#020617"
                  strokeWidth={1.2}
                  className="pointer-events-none"
                />
              );
            })}
        </svg>

        {/* Hover Readout */}
        <AnimatePresence>
          {hovered && (
            <motion.div
              key={hovered.geoId}
              initial={{ opacity: 0, y: -4, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.97 }}
              transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="absolute top-3 right-3 z-10 w-60 rounded-lg bg-[#0B1629]/95 border border-slate-700 p-3 shadow-xl pointer-events-none space-y-1 backdrop-blur-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-100 truncate">
                  {hovered.shapeName}
                </span>
                <span className="text-[10px] font-mono text-cyan-400">
                  {hovered.shapeISO}
                </span>
              </div>
              <div className="text-[11px] text-slate-400">
                {hovered.district
                  ? `${hovered.district.provinceName} · ${
                      hovered.inFilter ? 'In Active Filter' : 'Dimmed (Outside Filter)'
                    }`
                  : 'Unmapped Geographic Polygon'}
              </div>
              <div
                className={`text-xs font-mono font-semibold ${
                  hovered.evaluation.hasMissingData ? 'text-amber-300' : 'text-cyan-300'
                }`}
              >
                {hovered.evaluation.valueLabel}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function GoogleMapsGeoEngine({
  geodata,
  geoError,
  allDistricts,
  districtById,
  filteredSet,
  selectedDistrictId,
  selectedProvinceId,
  selectedHazard,
  activeLayer,
  observations,
  reports,
  showProvinces,
  showReports,
  mapTypeId,
  fitSignal,
  onSelectDistrict,
  quotaExceeded,
}: {
  geodata: GeodataBundle | null;
  geoError: string | null;
  allDistricts: DistrictRecord[];
  districtById: Record<string, DistrictRecord>;
  filteredSet: Record<string, boolean>;
  selectedDistrictId: string;
  selectedProvinceId: string;
  selectedHazard: HazardType | 'all';
  activeLayer: HazardMapLayer;
  observations: HazardObservationRecord[];
  reports: CommunityReportRecord[];
  showProvinces: boolean;
  showReports: boolean;
  mapTypeId: 'roadmap' | 'hybrid';
  fitSignal: number;
  onSelectDistrict: (id: string) => void;
  quotaExceeded: boolean;
}) {
  const { districtName, provinceName, hazardLabel, severityLabel, mapLayerLabel } = useLanguage();
  const status = useApiLoadingStatus();
  const [hovered, setHovered] = useState<HoveredDistrictState | null>(null);
  const [infoPopup, setInfoPopup] = useState<InfoPopupState | null>(null);

  if (geoError) {
    return (
      <div className="h-[460px] lg:h-[580px] w-full bg-[#071122] rounded-xl border border-red-500/40 flex flex-col items-center justify-center p-6 text-center gap-3">
        <AlertTriangle className="w-8 h-8 text-red-400" />
        <div className="text-sm font-semibold text-red-200">
          Boundary GeoJSON Data Unavailable
        </div>
        <p className="text-xs text-slate-400 max-w-md">{geoError}</p>
      </div>
    );
  }

  if (
    quotaExceeded ||
    status === APILoadingStatus.FAILED ||
    status === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <GeoJsonSvgFallbackMap
        geodata={geodata}
        geoError={geoError}
        districtById={districtById}
        filteredSet={filteredSet}
        selectedDistrictId={selectedDistrictId}
        selectedProvinceId={selectedProvinceId}
        selectedHazard={selectedHazard}
        activeLayer={activeLayer}
        observations={observations}
        reports={reports}
        showProvinces={showProvinces}
        showReports={showReports}
        onSelectDistrict={onSelectDistrict}
        reason="Vector GeoJSON Fallback Active"
      />
    );
  }

  return (
    <div className="relative h-[460px] lg:h-[580px] w-full rounded-xl overflow-hidden border border-slate-800 bg-[#071122]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        colorScheme="DARK"
        mapTypeId={mapTypeId}
        defaultCenter={SRI_LANKA_CENTER}
        defaultZoom={7.6}
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <DataLayerController
          geodata={geodata}
          allDistricts={allDistricts}
          districtById={districtById}
          filteredSet={filteredSet}
          selectedDistrictId={selectedDistrictId}
          selectedProvinceId={selectedProvinceId}
          selectedHazard={selectedHazard}
          activeLayer={activeLayer}
          observations={observations}
          showProvinces={showProvinces}
          fitSignal={fitSignal}
          onHover={setHovered}
          onFeatureClick={(popup) => {
            if (popup.district) {
              onSelectDistrict(popup.district.id);
            }
            setInfoPopup(popup);
          }}
        />

        {/* Citizen Point Incident Reports ONLY (Never used for district boundaries) */}
        {showReports &&
          reports.slice(0, 30).map((rep) => (
            <AdvancedMarker
              key={rep.id}
              position={{ lat: rep.lat, lng: rep.lng }}
              zIndex={600}
              title={`Citizen Report: ${rep.title} (${rep.status})`}
            >
              <div
                className={`w-3.5 h-3.5 rounded-full border-2 shadow ${
                  rep.status === 'verified'
                    ? 'bg-emerald-400 border-slate-950'
                    : rep.status === 'under_review'
                    ? 'bg-amber-400 border-slate-950'
                    : 'bg-cyan-400 border-slate-950'
                }`}
              />
            </AdvancedMarker>
          ))}

        {infoPopup && (
          <InfoWindow
            position={infoPopup.position}
            onCloseClick={() => setInfoPopup(null)}
            maxWidth={290}
          >
            <div className="p-1 text-slate-900 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="font-semibold text-sm">
                  {infoPopup.district
                    ? districtName(infoPopup.district.id, infoPopup.shapeName)
                    : infoPopup.shapeName}
                </div>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-200 text-slate-800">
                  {infoPopup.shapeISO}
                </span>
              </div>

              {infoPopup.district ? (
                <>
                  <div className="text-xs text-slate-600">
                    {provinceName(infoPopup.district.provinceId, infoPopup.district.provinceName)} · {infoPopup.district.riverBasin}
                  </div>
                  <div className="text-xs font-medium">
                    {mapLayerLabel(activeLayer, true)}:{' '}
                    <span
                      className={
                        infoPopup.evaluation.hasMissingData
                          ? 'text-amber-700 font-semibold'
                          : 'text-cyan-800 font-semibold'
                      }
                    >
                      {infoPopup.evaluation.valueLabel}
                    </span>
                  </div>
                  {infoPopup.evaluation.hasMissingData && infoPopup.evaluation.missingReason && (
                    <div className="text-[11px] bg-amber-100 text-amber-900 px-2 py-1 rounded">
                      {infoPopup.evaluation.missingReason}
                    </div>
                  )}
                  <div className="text-[11px] font-mono text-slate-700">
                    {infoPopup.district.rainfall24hMm}mm · {infoPopup.district.soilSaturationPct}% · {infoPopup.district.geeFloodIndex} · {infoPopup.district.geeSlopeRisk}
                  </div>
                  <div className="text-[10px] text-slate-500 border-t border-slate-200 pt-1">
                    {infoPopup.district.sourceAgency} · {new Date(infoPopup.district.updatedAtIso).toLocaleDateString()}
                  </div>
                </>
              ) : (
                <div className="text-xs bg-amber-100 text-amber-900 px-2 py-1.5 rounded">
                  Missing telemetry record for polygon {infoPopup.shapeName} ({infoPopup.shapeISO}).
                </div>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Hover Inspector HUD */}
      <AnimatePresence>
        {hovered && (
          <motion.div
            key={hovered.geoId}
            initial={{ opacity: 0, y: -4, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.97 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="absolute top-3 right-3 z-10 w-64 rounded-lg bg-[#0B1629]/95 border border-slate-700 p-3 shadow-xl pointer-events-none space-y-1 backdrop-blur-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-100 truncate">
                {hovered.district
                  ? districtName(hovered.district.id, hovered.shapeName)
                  : hovered.shapeName}
              </span>
              <span className="text-[10px] font-mono text-cyan-400 shrink-0">
                {hovered.shapeISO}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {hovered.district
                ? provinceName(hovered.district.provinceId, hovered.district.provinceName)
                : 'Unmapped Boundary Feature'}
            </div>
            <div
              className={`text-xs font-mono font-semibold ${
                hovered.evaluation.hasMissingData ? 'text-amber-300' : 'text-cyan-300'
              }`}
            >
              {mapLayerLabel(activeLayer, true)}: {hovered.evaluation.valueLabel}
            </div>
            {hovered.district && (
              <div className="text-[10px] text-slate-400">
                {hazardLabel(hovered.district.primaryHazard, true)} ·{' '}
                {severityLabel(hovered.district.activeAlertLevel)}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {!geodata && (
        <div className="absolute inset-0 bg-[#071122]/80 flex items-center justify-center z-20 text-xs text-slate-300">
          Loading official 25-district & 9-province GeoJSON boundaries...
        </div>
      )}
    </div>
  );
}

function DataLayerController({
  geodata,
  allDistricts,
  districtById,
  filteredSet,
  selectedDistrictId,
  selectedProvinceId,
  selectedHazard,
  activeLayer,
  observations,
  showProvinces,
  fitSignal,
  onHover,
  onFeatureClick,
}: {
  geodata: GeodataBundle | null;
  allDistricts: DistrictRecord[];
  districtById: Record<string, DistrictRecord>;
  filteredSet: Record<string, boolean>;
  selectedDistrictId: string;
  selectedProvinceId: string;
  selectedHazard: HazardType | 'all';
  activeLayer: HazardMapLayer;
  observations: HazardObservationRecord[];
  showProvinces: boolean;
  fitSignal: number;
  onHover: (state: HoveredDistrictState | null) => void;
  onFeatureClick: (popup: InfoPopupState) => void;
}) {
  const map = useMap();
  const loadedGeoRef = useRef(false);
  const provinceDataRef = useRef<google.maps.Data | null>(null);

  // Keep latest evaluation context in refs for event listeners
  const latestCtxRef = useRef({
    districtById,
    filteredSet,
    selectedHazard,
    activeLayer,
    observations,
    onHover,
    onFeatureClick,
  });
  latestCtxRef.current = {
    districtById,
    filteredSet,
    selectedHazard,
    activeLayer,
    observations,
    onHover,
    onFeatureClick,
  };

  // Load 25 district polygons into map.data & 9 province outlines into provinceDataRef once
  useEffect(() => {
    if (!map || !geodata || loadedGeoRef.current) return;
    loadedGeoRef.current = true;

    map.data.addGeoJson(geodata.districtsGeo as unknown as object);

    const provLayer = new google.maps.Data();
    provLayer.setMap(showProvinces ? map : null);
    provLayer.addGeoJson(geodata.provincesGeo as unknown as object);
    provinceDataRef.current = provLayer;

    const clickListener = map.data.addListener(
      'click',
      (event: google.maps.Data.MouseEvent) => {
        const ctx = latestCtxRef.current;
        const shapeName = String(event.feature.getProperty('shapeName') || '');
        const shapeISO = String(event.feature.getProperty('shapeISO') || '');
        const geoId = normalizeDistrictGeoId(shapeName);
        const district = ctx.districtById[geoId];
        const evaluation = evaluateDistrictMapLayer(
          district,
          ctx.activeLayer,
          ctx.selectedHazard,
          ctx.observations
        );
        const position = event.latLng
          ? { lat: event.latLng.lat(), lng: event.latLng.lng() }
          : district
          ? { lat: district.lat, lng: district.lng }
          : SRI_LANKA_CENTER;

        ctx.onFeatureClick({
          position,
          shapeName,
          shapeISO,
          district,
          evaluation,
        });
      }
    );

    const overListener = map.data.addListener(
      'mouseover',
      (event: google.maps.Data.MouseEvent) => {
        const ctx = latestCtxRef.current;
        const shapeName = String(event.feature.getProperty('shapeName') || '');
        const shapeISO = String(event.feature.getProperty('shapeISO') || '');
        const geoId = normalizeDistrictGeoId(shapeName);
        const district = ctx.districtById[geoId];
        const inFilter = district ? Boolean(ctx.filteredSet[district.id]) : false;
        const evaluation = evaluateDistrictMapLayer(
          district,
          ctx.activeLayer,
          ctx.selectedHazard,
          ctx.observations
        );

        map.data.overrideStyle(event.feature, {
          strokeWeight: 2.6,
          strokeColor: '#67E8F9',
          fillOpacity: inFilter ? 0.82 : 0.3,
          zIndex: 50,
        });

        ctx.onHover({
          geoId,
          shapeName,
          shapeISO,
          district,
          evaluation,
          inFilter,
        });
      }
    );

    const outListener = map.data.addListener(
      'mouseout',
      (event: google.maps.Data.MouseEvent) => {
        map.data.revertStyle(event.feature);
        latestCtxRef.current.onHover(null);
      }
    );

    return () => {
      clickListener.remove();
      overListener.remove();
      outListener.remove();
      map.data.forEach((f) => map.data.remove(f));
      if (provinceDataRef.current) {
        provinceDataRef.current.setMap(null);
        provinceDataRef.current = null;
      }
      loadedGeoRef.current = false;
    };
  }, [map, geodata]);

  // Dynamically restyle 25 district polygons whenever activeLayer, filters, or selection change
  useEffect(() => {
    if (!map || !loadedGeoRef.current) return;

    map.data.setStyle((feature) => {
      const shapeName = String(feature.getProperty('shapeName') || '');
      const geoId = normalizeDistrictGeoId(shapeName);
      const district = districtById[geoId];
      const inFilter = district ? Boolean(filteredSet[district.id]) : false;
      const isSelected = district?.id === selectedDistrictId;
      const evaluation = evaluateDistrictMapLayer(
        district,
        activeLayer,
        selectedHazard,
        observations
      );

      return {
        fillColor: evaluation.fillColor,
        fillOpacity: !inFilter
          ? 0.12
          : isSelected
          ? Math.min(0.84, evaluation.fillOpacity + 0.18)
          : evaluation.fillOpacity,
        strokeColor: isSelected
          ? '#22D3EE'
          : evaluation.hasMissingData
          ? '#94A3B8'
          : inFilter
          ? '#0F172A'
          : '#1E293B',
        strokeWeight: isSelected ? 2.8 : evaluation.hasMissingData && inFilter ? 1.5 : 1.0,
        strokeOpacity: inFilter || isSelected ? 0.95 : 0.45,
        zIndex: isSelected ? 30 : inFilter ? 10 : 1,
        clickable: true,
      };
    });
  }, [
    map,
    geodata,
    allDistricts,
    districtById,
    filteredSet,
    selectedDistrictId,
    selectedHazard,
    activeLayer,
    observations,
  ]);

  // Style and toggle 9 province boundary outlines
  useEffect(() => {
    const provLayer = provinceDataRef.current;
    if (!map || !provLayer) return;

    provLayer.setMap(showProvinces ? map : null);
    provLayer.setStyle((feature) => {
      const shapeName = String(feature.getProperty('shapeName') || '');
      const provId = normalizeProvinceGeoId(shapeName);
      const isSelectedProv =
        selectedProvinceId !== 'all' && provId === selectedProvinceId;

      return {
        fillOpacity: 0,
        clickable: false,
        strokeColor: isSelectedProv ? '#22D3EE' : '#CBD5E1',
        strokeWeight: isSelectedProv ? 2.4 : 1.1,
        strokeOpacity:
          selectedProvinceId === 'all' ? 0.48 : isSelectedProv ? 0.95 : 0.16,
        zIndex: isSelectedProv ? 25 : 5,
      };
    });
  }, [map, showProvinces, selectedProvinceId, geodata]);

  // Auto-fit bounds to selected province (or full Sri Lanka on Reset Extent)
  useEffect(() => {
    if (!map || !loadedGeoRef.current) return;

    const bounds = new google.maps.LatLngBounds();
    let count = 0;

    if (selectedProvinceId !== 'all') {
      map.data.forEach((feature) => {
        const shapeName = String(feature.getProperty('shapeName') || '');
        const district = districtById[normalizeDistrictGeoId(shapeName)];
        if (district && district.provinceId === selectedProvinceId) {
          const geom = feature.getGeometry();
          if (geom) {
            processGeoJsonPoints(geom, bounds.extend, bounds);
            count++;
          }
        }
      });
    } else if (fitSignal > 0) {
      map.data.forEach((feature) => {
        const geom = feature.getGeometry();
        if (geom) {
          processGeoJsonPoints(geom, bounds.extend, bounds);
          count++;
        }
      });
    }

    if (count > 0 && !bounds.isEmpty()) {
      map.fitBounds(bounds, 28);
    }
  }, [map, selectedProvinceId, fitSignal, districtById]);

  return null;
}

export const SriLankaMap: React.FC<SriLankaMapProps> = ({
  allDistricts,
  filteredDistrictIds,
  provinces,
  observations,
  reports,
  selectedDistrictId,
  selectedProvinceId,
  selectedHazard,
  onSelectDistrict,
  quotaExceeded,
  fromFirestore,
}) => {
  const { t, mapLayerLabel } = useLanguage();
  const [geodata, setGeodata] = useState<GeodataBundle | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [activeLayer, setActiveLayer] = useState<HazardMapLayer>('alert_level');
  const [mapTypeId, setMapTypeId] = useState<'roadmap' | 'hybrid'>('roadmap');
  const [showProvinces, setShowProvinces] = useState(true);
  const [showReports, setShowReports] = useState(true);
  const [fitSignal, setFitSignal] = useState(0);

  useEffect(() => {
    let active = true;
    fetchSriLankaGeodata()
      .then((bundle) => {
        if (!active) return;
        setGeodata(bundle);
        setGeoError(null);
      })
      .catch((err) => {
        if (!active) return;
        setGeoError(err instanceof Error ? err.message : 'Unable to load boundary GeoJSON.');
      });
    return () => {
      active = false;
    };
  }, []);

  const districtById = useMemo(() => {
    const record: Record<string, DistrictRecord> = {};
    allDistricts.forEach((d) => {
      record[d.id] = d;
    });
    return record;
  }, [allDistricts]);

  const filteredSet = useMemo(() => {
    const record: Record<string, boolean> = {};
    filteredDistrictIds.forEach((id) => {
      record[id] = true;
    });
    return record;
  }, [filteredDistrictIds]);

  // Boundary & Missing Data Completeness Audit
  const completenessAudit = useMemo(() => {
    const totalAdm2Polygons = geodata?.districtsGeo.features.length ?? 0;
    const totalAdm1Polygons = geodata?.provincesGeo.features.length ?? 0;

    let unmappedBoundaryCount = 0;
    let missingTelemetryCount = 0;

    if (geodata) {
      geodata.districtsGeo.features.forEach((f) => {
        const geoId = normalizeDistrictGeoId(f.properties.shapeName);
        const district = districtById[geoId];
        if (!district) {
          unmappedBoundaryCount++;
          missingTelemetryCount++;
          return;
        }
        const evalResult = evaluateDistrictMapLayer(
          district,
          activeLayer,
          selectedHazard,
          observations
        );
        if (evalResult.hasMissingData) {
          missingTelemetryCount++;
        }
      });
    }

    const latestDistrictTs = allDistricts.reduce((latest, d) => {
      const ts = new Date(d.updatedAtIso).getTime();
      return Number.isFinite(ts) && ts > latest ? ts : latest;
    }, 0);

    return {
      totalAdm2Polygons,
      totalAdm1Polygons,
      unmappedBoundaryCount,
      missingTelemetryCount,
      populatedCount: Math.max(0, totalAdm2Polygons - missingTelemetryCount),
      latestTimestampLabel: latestDistrictTs
        ? new Date(latestDistrictTs).toLocaleString()
        : 'Timestamp unavailable',
    };
  }, [geodata, districtById, activeLayer, selectedHazard, observations, allDistricts]);

  const layerMeta = HAZARD_LAYER_META[activeLayer];
  const hasMapsKey = Boolean(MAPS_API_KEY && MAPS_API_KEY.trim() !== '');

  const handleResetExtent = useCallback(() => {
    setFitSignal((s) => s + 1);
  }, []);

  return (
    <div className="space-y-3">
      {/* Hazard Layer Selector Strip */}
      <div className="bg-[#0B1629] border border-slate-800 rounded-xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
            <Layers className="w-4 h-4 text-cyan-400" />
            <span>{t('geospatialLayerTitle')}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {hasMapsKey && !quotaExceeded && (
              <button
                type="button"
                onClick={() => setMapTypeId((p) => (p === 'roadmap' ? 'hybrid' : 'roadmap'))}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#060D1A] border border-slate-700 text-[11px] font-medium text-slate-200 hover:border-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Satellite className="w-3 h-3 text-cyan-400" />
                {mapTypeId === 'roadmap' ? t('satelliteHybrid') : t('darkVector')}
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowProvinces((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showProvinces
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                  : 'bg-[#060D1A] border-slate-700 text-slate-400 hover:border-slate-500'
              }`}
            >
              <MapIcon className="w-3 h-3" />
              {t('provincesBtn', { count: provinces.length })}
            </button>
            <button
              type="button"
              onClick={() => setShowReports((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                showReports
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                  : 'bg-[#060D1A] border-slate-700 text-slate-400 hover:border-slate-500'
              }`}
            >
              <MapPin className="w-3 h-3" />
              {t('reportsBtn', { count: reports.length })}
            </button>
            {hasMapsKey && !quotaExceeded && (
              <button
                type="button"
                onClick={handleResetExtent}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#060D1A] border border-slate-700 text-[11px] font-medium text-slate-200 hover:border-cyan-400 transition-colors cursor-pointer whitespace-nowrap"
              >
                <LocateFixed className="w-3 h-3 text-cyan-400" />
                {t('fitExtent')}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(HAZARD_LAYER_META) as HazardMapLayer[]).map((layerKey) => {
            const active = activeLayer === layerKey;
            return (
              <button
                key={layerKey}
                type="button"
                onClick={() => setActiveLayer(layerKey)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'bg-[#060D1A] text-slate-300 border border-slate-800 hover:border-slate-600'
                }`}
              >
                {mapLayerLabel(layerKey, true)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive GeoJSON Map Canvas */}
      {hasMapsKey ? (
        <APIProvider apiKey={MAPS_API_KEY!} libraries={['marker']} language="en" region="LK">
          <GoogleMapsGeoEngine
            geodata={geodata}
            geoError={geoError}
            allDistricts={allDistricts}
            districtById={districtById}
            filteredSet={filteredSet}
            selectedDistrictId={selectedDistrictId}
            selectedProvinceId={selectedProvinceId}
            selectedHazard={selectedHazard}
            activeLayer={activeLayer}
            observations={observations}
            reports={reports}
            showProvinces={showProvinces}
            showReports={showReports}
            mapTypeId={mapTypeId}
            fitSignal={fitSignal}
            onSelectDistrict={onSelectDistrict}
            quotaExceeded={quotaExceeded}
          />
        </APIProvider>
      ) : (
        <div className="space-y-2">
          <GeoJsonSvgFallbackMap
            geodata={geodata}
            geoError={geoError}
            districtById={districtById}
            filteredSet={filteredSet}
            selectedDistrictId={selectedDistrictId}
            selectedProvinceId={selectedProvinceId}
            selectedHazard={selectedHazard}
            activeLayer={activeLayer}
            observations={observations}
            reports={reports}
            showProvinces={showProvinces}
            showReports={showReports}
            onSelectDistrict={onSelectDistrict}
            reason="Maps Key Pending — GeoJSON Vector Mode"
          />
          <div className="flex items-center gap-2 text-xs text-slate-400 px-1">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span>
              True 25-district GeoJSON polygons active. Configure VITE_GOOGLE_MAPS_API_KEY to overlay Google Maps tiles.
            </span>
          </div>
        </div>
      )}

      {/* Dynamic Legend + Missing Data Audit + Source Provenance */}
      <div className="bg-[#0B1629] border border-slate-800 rounded-xl p-3.5 space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">{mapLayerLabel(activeLayer)}</span>
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
            <span className="text-cyan-300 tabular-nums">
              Boundaries: {completenessAudit.totalAdm2Polygons}/25 ADM2 ·{' '}
              {completenessAudit.totalAdm1Polygons}/9 ADM1
            </span>
            <span
              className={
                completenessAudit.missingTelemetryCount > 0
                  ? 'text-amber-300 tabular-nums'
                  : 'text-emerald-400 tabular-nums'
              }
            >
              Layer Coverage: {completenessAudit.populatedCount}/25 Populated ·{' '}
              {completenessAudit.missingTelemetryCount} Missing/Unobserved
            </span>
          </div>
        </div>

        {/* Dynamic Swatches */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
          {layerMeta.legend.map((item) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span
                className={`w-3 h-3 rounded-sm shrink-0 ${
                  item.isMissingSwatch ? 'border border-slate-400' : ''
                }`}
                style={{ backgroundColor: item.colorHex }}
                aria-hidden="true"
              />
              <span className={item.isMissingSwatch ? 'text-amber-200 font-medium' : ''}>
                {item.label}
              </span>
            </span>
          ))}
        </div>

        {/* Source Attribution & Timestamps */}
        <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-400">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <Database className="w-3 h-3 text-cyan-400" />
              <span>Polygons: {GEOBOUNDARIES_PROVENANCE.sourceName} ({GEOBOUNDARIES_PROVENANCE.license})</span>
            </span>
            <a
              href={GEOBOUNDARIES_PROVENANCE.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-cyan-400 hover:text-cyan-300"
            >
              <span>Boundary Source</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <span>· Layer: {layerMeta.attribution}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 font-mono text-slate-400 whitespace-nowrap shrink-0">
            <Clock className="w-3 h-3 text-cyan-400" />
            <span>
              {fromFirestore ? 'Firestore' : 'Baseline'}: {completenessAudit.latestTimestampLabel} ·{' '}
              {GEOBOUNDARIES_PROVENANCE.boundaryTimestamp}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
