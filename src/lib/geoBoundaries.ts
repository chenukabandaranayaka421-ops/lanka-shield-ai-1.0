import { SEVERITY_METADATA } from '../data/sriLankaData';
import { DistrictRecord, HazardObservationRecord, HazardType } from '../types/disaster';

export type HazardMapLayer =
  | 'alert_level'
  | 'flood_gee'
  | 'landslide_gee'
  | 'rainfall_24h'
  | 'soil_saturation'
  | 'observation_coverage';

export interface GeoJsonGeometry {
  type: 'Polygon' | 'MultiPolygon';
  coordinates: number[][][] | number[][][][];
}

export interface GeoBoundaryFeature {
  type: 'Feature';
  properties: {
    shapeName: string;
    shapeISO: string;
    shapeID: string;
    shapeGroup: string;
    shapeType: 'ADM1' | 'ADM2';
  };
  geometry: GeoJsonGeometry;
}

export interface GeoBoundaryCollection {
  type: 'FeatureCollection';
  features: GeoBoundaryFeature[];
}

export interface LayerLegendItem {
  label: string;
  colorHex: string;
  isMissingSwatch?: boolean;
}

export interface LayerEvaluation {
  fillColor: string;
  fillOpacity: number;
  valueLabel: string;
  numericValue: number | null;
  hasMissingData: boolean;
  missingReason?: string;
}

export const GEOBOUNDARIES_PROVENANCE = {
  sourceName: 'geoBoundaries gbOpen LKA (OSM / Wambacher)',
  license: 'ODbL 1.0',
  adm2Path: '/geodata/sri_lanka_districts_adm2.geojson',
  adm1Path: '/geodata/sri_lanka_provinces_adm1.geojson',
  sourceUrl: 'https://www.geoboundaries.org/api/current/gbOpen/LKA/ADM2/',
  boundaryTimestamp: '2017 Boundary / Snapshot Nov 02, 2026',
};

export const HAZARD_LAYER_META: Record<
  HazardMapLayer,
  {
    label: string;
    shortLabel: string;
    unit: string;
    attribution: string;
    legend: LayerLegendItem[];
  }
> = {
  alert_level: {
    label: 'Official / Baseline Alert Level',
    shortLabel: 'Alert Level',
    unit: 'tier',
    attribution: 'DMC (117), Met Dept., NBRO & Irrigation Dept. Baseline',
    legend: [
      { label: 'Critical', colorHex: SEVERITY_METADATA.critical.colorHex },
      { label: 'Warning', colorHex: SEVERITY_METADATA.warning.colorHex },
      { label: 'Watch', colorHex: SEVERITY_METADATA.watch.colorHex },
      { label: 'Advisory', colorHex: SEVERITY_METADATA.advisory.colorHex },
      { label: 'Nominal', colorHex: SEVERITY_METADATA.normal.colorHex },
      { label: 'Missing Data', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
  flood_gee: {
    label: 'GEE Flood Inundation Index (Sentinel-1 SAR)',
    shortLabel: 'GEE Flood',
    unit: '/ 100',
    attribution: 'Google Earth Engine / Copernicus S1_GRD (Demo Reference)',
    legend: [
      { label: '75–100 Extreme', colorHex: '#DC2626' },
      { label: '55–74 High', colorHex: '#F97316' },
      { label: '35–54 Moderate', colorHex: '#F59E0B' },
      { label: '15–34 Low', colorHex: '#06B6D4' },
      { label: '0–14 Minimal', colorHex: '#0F766E' },
      { label: 'Missing Data', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
  landslide_gee: {
    label: 'NBRO / SRTM Slope Risk Index',
    shortLabel: 'Slope Risk',
    unit: '/ 100',
    attribution: 'NBRO & USGS SRTM 30m Slope Susceptibility (Demo Reference)',
    legend: [
      { label: '75–100 Severe', colorHex: '#DC2626' },
      { label: '55–74 High', colorHex: '#F97316' },
      { label: '35–54 Moderate', colorHex: '#F59E0B' },
      { label: '15–34 Low', colorHex: '#06B6D4' },
      { label: '0–14 Flat/Stable', colorHex: '#10B981' },
      { label: 'Missing Data', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
  rainfall_24h: {
    label: '24-Hour Rainfall Accumulation',
    shortLabel: '24h Rain',
    unit: 'mm',
    attribution: 'Dept. of Meteorology & CHIRPS/IMERG Grid (Demo Reference)',
    legend: [
      { label: '150+ mm Very Heavy', colorHex: '#7C3AED' },
      { label: '100–149 mm Heavy', colorHex: '#2563EB' },
      { label: '50–99 mm Moderate', colorHex: '#06B6D4' },
      { label: '15–49 mm Light', colorHex: '#38BDF8' },
      { label: '<15 mm Dry', colorHex: '#1E3A5F' },
      { label: 'Missing Data', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
  soil_saturation: {
    label: 'Soil Moisture Saturation',
    shortLabel: 'Soil Moisture',
    unit: '%',
    attribution: 'NBRO Antecedent Moisture & Hydrology Baseline',
    legend: [
      { label: '85–100% Saturated', colorHex: '#DC2626' },
      { label: '70–84% High', colorHex: '#F97316' },
      { label: '50–69% Moderate', colorHex: '#F59E0B' },
      { label: '<50% Low/Dry', colorHex: '#0D9488' },
      { label: 'Missing Data', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
  observation_coverage: {
    label: 'Station & GEE Observation Coverage',
    shortLabel: 'Station Coverage',
    unit: 'feeds',
    attribution: 'Active HazardObservation Records vs Baseline-Only Districts',
    legend: [
      { label: 'Severe Feed', colorHex: '#EF4444' },
      { label: 'High Feed', colorHex: '#F97316' },
      { label: 'Elevated/Mod Feed', colorHex: '#06B6D4' },
      { label: 'No Live Station (Missing)', colorHex: '#475569', isMissingSwatch: true },
    ],
  },
};

export function normalizeDistrictGeoId(shapeName: string): string {
  return shapeName
    .toLowerCase()
    .replace(/ district$/g, '')
    .replace(/[\s-]+/g, '_')
    .trim();
}

export function normalizeProvinceGeoId(shapeName: string): string {
  return shapeName
    .toLowerCase()
    .replace(/ province$/g, '')
    .replace(/[\s-]+/g, '_')
    .trim();
}

export async function fetchSriLankaGeodata(): Promise<{
  districtsGeo: GeoBoundaryCollection;
  provincesGeo: GeoBoundaryCollection;
  loadedAtIso: string;
}> {
  const [distRes, provRes] = await Promise.all([
    fetch(GEOBOUNDARIES_PROVENANCE.adm2Path),
    fetch(GEOBOUNDARIES_PROVENANCE.adm1Path),
  ]);

  if (!distRes.ok || !provRes.ok) {
    throw new Error(
      `Failed to load boundary GeoJSON files (ADM2: ${distRes.status}, ADM1: ${provRes.status}).`
    );
  }

  const [districtsGeo, provincesGeo] = (await Promise.all([
    distRes.json(),
    provRes.json(),
  ])) as [GeoBoundaryCollection, GeoBoundaryCollection];

  if (
    districtsGeo?.type !== 'FeatureCollection' ||
    !Array.isArray(districtsGeo.features) ||
    provincesGeo?.type !== 'FeatureCollection' ||
    !Array.isArray(provincesGeo.features)
  ) {
    throw new Error('Loaded Sri Lanka boundary GeoJSON failed structural validation.');
  }

  return {
    districtsGeo,
    provincesGeo,
    loadedAtIso: new Date().toISOString(),
  };
}

export function evaluateDistrictMapLayer(
  district: DistrictRecord | undefined,
  layer: HazardMapLayer,
  selectedHazard: HazardType | 'all',
  observations: HazardObservationRecord[]
): LayerEvaluation {
  if (!district) {
    return {
      fillColor: '#475569',
      fillOpacity: 0.45,
      valueLabel: 'Missing Geographic Telemetry',
      numericValue: null,
      hasMissingData: true,
      missingReason: 'Boundary polygon exists, but district telemetry record is missing.',
    };
  }

  if (layer === 'observation_coverage') {
    const obsList = observations.filter(
      (o) =>
        o.districtId === district.id &&
        (selectedHazard === 'all' || o.hazardType === selectedHazard)
    );
    if (obsList.length === 0) {
      return {
        fillColor: '#475569',
        fillOpacity: 0.45,
        valueLabel: 'No Station Observation (Baseline Only)',
        numericValue: null,
        hasMissingData: true,
        missingReason: 'No active station or satellite observation feed mapped for this filter.',
      };
    }
    const top = obsList[0];
    const bandColor =
      top.riskBand === 'severe'
        ? '#EF4444'
        : top.riskBand === 'high'
        ? '#F97316'
        : top.riskBand === 'elevated'
        ? '#F59E0B'
        : '#06B6D4';
    return {
      fillColor: bandColor,
      fillOpacity: 0.65,
      valueLabel: `${top.metricValue} ${top.metricUnit} (${top.riskBand})`,
      numericValue: top.metricValue,
      hasMissingData: false,
    };
  }

  if (layer === 'alert_level') {
    const sev = SEVERITY_METADATA[district.activeAlertLevel];
    if (!sev) {
      return {
        fillColor: '#475569',
        fillOpacity: 0.45,
        valueLabel: 'Alert Level Missing',
        numericValue: null,
        hasMissingData: true,
        missingReason: 'District alert level not populated.',
      };
    }
    return {
      fillColor: sev.colorHex,
      fillOpacity: 0.56,
      valueLabel: sev.label,
      numericValue: null,
      hasMissingData: false,
    };
  }

  if (layer === 'flood_gee') {
    const val = district.geeFloodIndex;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return {
        fillColor: '#475569',
        fillOpacity: 0.45,
        valueLabel: 'Missing GEE Flood Index',
        numericValue: null,
        hasMissingData: true,
        missingReason: 'GEE Sentinel-1 flood index unavailable.',
      };
    }
    const fillColor =
      val >= 75
        ? '#DC2626'
        : val >= 55
        ? '#F97316'
        : val >= 35
        ? '#F59E0B'
        : val >= 15
        ? '#06B6D4'
        : '#0F766E';
    return {
      fillColor,
      fillOpacity: 0.6,
      valueLabel: `${val} / 100`,
      numericValue: val,
      hasMissingData: false,
    };
  }

  if (layer === 'landslide_gee') {
    const val = district.geeSlopeRisk;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return {
        fillColor: '#475569',
        fillOpacity: 0.45,
        valueLabel: 'Missing Slope Risk',
        numericValue: null,
        hasMissingData: true,
        missingReason: 'NBRO/SRTM slope susceptibility unavailable.',
      };
    }
    const fillColor =
      val >= 75
        ? '#DC2626'
        : val >= 55
        ? '#F97316'
        : val >= 35
        ? '#F59E0B'
        : val >= 15
        ? '#06B6D4'
        : '#10B981';
    return {
      fillColor,
      fillOpacity: 0.6,
      valueLabel: `${val} / 100`,
      numericValue: val,
      hasMissingData: false,
    };
  }

  if (layer === 'rainfall_24h') {
    const val = district.rainfall24hMm;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      return {
        fillColor: '#475569',
        fillOpacity: 0.45,
        valueLabel: 'Missing Rainfall Gauge',
        numericValue: null,
        hasMissingData: true,
        missingReason: '24-hour rainfall telemetry missing.',
      };
    }
    const fillColor =
      val >= 150
        ? '#7C3AED'
        : val >= 100
        ? '#2563EB'
        : val >= 50
        ? '#06B6D4'
        : val >= 15
        ? '#38BDF8'
        : '#1E3A5F';
    return {
      fillColor,
      fillOpacity: 0.62,
      valueLabel: `${val} mm`,
      numericValue: val,
      hasMissingData: false,
    };
  }

  // soil_saturation
  const val = district.soilSaturationPct;
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    return {
      fillColor: '#475569',
      fillOpacity: 0.45,
      valueLabel: 'Missing Soil Moisture',
      numericValue: null,
      hasMissingData: true,
      missingReason: 'Soil saturation value unavailable.',
    };
  }
  const fillColor =
    val >= 85
      ? '#DC2626'
      : val >= 70
      ? '#F97316'
      : val >= 50
      ? '#F59E0B'
      : '#0D9488';
  return {
    fillColor,
    fillOpacity: 0.6,
    valueLabel: `${val}%`,
    numericValue: val,
    hasMissingData: false,
  };
}

export function projectLngLatToSvg(lng: number, lat: number): { x: number; y: number } {
  // Sri Lanka geographic bounding box: lng [79.52..81.92], lat [5.90..9.86]
  const x = ((lng - 79.45) / (82.0 - 79.45)) * 390 + 35;
  const y = ((9.92 - lat) / (9.92 - 5.86)) * 530 + 35;
  return { x, y };
}

export function geoGeometryToSvgPath(geometry: GeoJsonGeometry): string {
  const ringsToPath = (rings: number[][][]): string =>
    rings
      .map((ring) => {
        if (!Array.isArray(ring) || ring.length === 0) return '';
        return (
          ring
            .map(([lng, lat], idx) => {
              const { x, y } = projectLngLatToSvg(lng, lat);
              return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
            })
            .join(' ') + ' Z'
        );
      })
      .join(' ');

  if (geometry.type === 'Polygon') {
    return ringsToPath(geometry.coordinates as number[][][]);
  }
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as number[][][][])
      .map((polyRings) => ringsToPath(polyRings))
      .join(' ');
  }
  return '';
}

export function geoGeometryToFittedSvgPath(
  geometry: GeoJsonGeometry,
  width = 220,
  height = 140,
  pad = 14
): string {
  const allPoints: Array<[number, number]> = [];
  const collectRings = (rings: number[][][]) => {
    for (const ring of rings) {
      for (const pt of ring) {
        if (Array.isArray(pt) && pt.length >= 2) {
          allPoints.push([pt[0], pt[1]]);
        }
      }
    }
  };
  if (geometry.type === 'Polygon') {
    collectRings(geometry.coordinates as number[][][]);
  } else if (geometry.type === 'MultiPolygon') {
    for (const poly of geometry.coordinates as number[][][][]) {
      collectRings(poly);
    }
  }
  if (allPoints.length === 0) return '';

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of allPoints) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }

  const spanLng = Math.max(0.01, maxLng - minLng);
  const spanLat = Math.max(0.01, maxLat - minLat);
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  const scale = Math.min(innerW / spanLng, innerH / spanLat);
  const offsetX = (width - spanLng * scale) / 2;
  const offsetY = (height - spanLat * scale) / 2;

  const ringsToPath = (rings: number[][][]): string =>
    rings
      .map((ring) => {
        if (!Array.isArray(ring) || ring.length === 0) return '';
        return (
          ring
            .map(([lng, lat], idx) => {
              const x = offsetX + (lng - minLng) * scale;
              const y = offsetY + (maxLat - lat) * scale;
              return `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
            })
            .join(' ') + ' Z'
        );
      })
      .join(' ');

  if (geometry.type === 'Polygon') {
    return ringsToPath(geometry.coordinates as number[][][]);
  }
  if (geometry.type === 'MultiPolygon') {
    return (geometry.coordinates as number[][][][])
      .map((polyRings) => ringsToPath(polyRings))
      .join(' ');
  }
  return '';
}

