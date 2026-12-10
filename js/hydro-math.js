/**
 * Somaliland HydroIntel Pro — Hydrogeological Spatial Math & Engineering Economics Engine
 * Pure ES Module providing bilinear grid sampling, territory masking, P10/P90 uncertainty bands,
 * cross-section transects (shallow & 0–3,500 m Deep Seismic), solar pumping ROI economics,
 * Tier-2 geophysics, live Kriging field calibration, and GeoJSON/CSV exports.
 */

import { runLiveKrigingCalibration, simulatePumpingTest } from './tier2-engine.js?v=20261208m11';

const EARTH_RADIUS_KM = 6371.0088;

const DEFAULT_LITHOLOGIES = [
  { id: 0, code: 'ALLUV', name: 'Quaternary Wadi Alluvium', specific_yield: 0.18, drilling_cost_per_m: 135, color: '#38bdf8' },
  { id: 1, code: 'GD_BASIN', name: 'Geed Deeble / Laasdhure Alluvial-Sandstone Basin', specific_yield: 0.14, drilling_cost_per_m: 165, color: '#10b981' },
  { id: 2, code: 'AURADU', name: 'Karstified Auradu Limestone', specific_yield: 0.08, drilling_cost_per_m: 175, color: '#06b6d4' },
  { id: 3, code: 'TALEEX', name: 'Taleex Evaporite / Gypsum-Dolomite', specific_yield: 0.045, drilling_cost_per_m: 170, color: '#eab308' },
  { id: 4, code: 'KARKAR', name: 'Karkar / Hawd Deep Plateau Limestone', specific_yield: 0.055, drilling_cost_per_m: 185, color: '#f59e0b' },
  { id: 5, code: 'GUBAN', name: 'Guban Coastal Plain & Sabkha', specific_yield: 0.07, drilling_cost_per_m: 145, color: '#0ea5e9' },
  { id: 6, code: 'VOLC_ART', name: 'Confined Volcanic-Capped Aquifer', specific_yield: 0.11, drilling_cost_per_m: 190, color: '#8b5cf6' },
  { id: 7, code: 'BASEMENT', name: 'Precambrian Crystalline Basement Complex', specific_yield: 0.012, drilling_cost_per_m: 215, color: '#ef4444' },
];

const LITH_UNCERTAINTY_BY_CODE = {
  ALLUV: 0.10,
  GD_BASIN: 0.12,
  AURADU: 0.18,
  TALEEX: 0.17,
  KARKAR: 0.16,
  GUBAN: 0.15,
  VOLC_ART: 0.14,
  BASEMENT: 0.24,
  PEDIMENT: 0.16,
};

const SURVEY_RECOMMENDATIONS_BY_CODE = {
  ALLUV: 'Schlumberger VES (AB/2 = 100–150 m) along the wadi thalweg to map saturated gravel thickness and clay lenses prior to shallow rotary drilling.',
  GD_BASIN: 'Deep Schlumberger VES (AB/2 = 300–500 m) or TEM sounding grid (150 m spacing) to delineate thick sandstone paleochannels and avoid brackish clay interbeds.',
  AURADU: '2D Electrical Resistivity Tomography (ERT) + azimuthal VES (AB/2 = 300–450 m) to locate karstic dissolution conduits and fracture intersections in Auradu Limestone.',
  TALEEX: 'High sulfate/gypsum salinity warning (Taleex Evaporites): run combined TEM + multi-spacing VES (AB/2 = 300–500 m) with EC/SO4 depth-zoning to isolate fresher Auradu karst beneath gypsum horizons.',
  KARKAR: 'Deep TEM sounding + Schlumberger VES (AB/2 >= 500 m) across the Karkar/Hawd plateau to resolve deep static water levels (>150 m) and target productive limestone fracture corridors.',
  GUBAN: 'Coastal seawater-intrusion interface VES/ERT profiling (AB/2 = 150–300 m) perpendicular to the Gulf of Aden shoreline to map the freshwater-saline wedge and avoid brackish over-pumping.',
  VOLC_ART: 'Combined TEM + deep VES (AB/2 >= 400 m) to penetrate conductive volcanic caprock and pinpoint the confined sub-basalt aquifer horizon.',
  BASEMENT: '2D ERT + magnetic/VLF lineament profiling with VES (AB/2 = 300 m) targeting deep fault/fracture zones; avoid drilling outside confirmed structural lineaments.',
  PEDIMENT: 'Multi-station VES profiling (AB/2 = 250 m) perpendicular to seasonal drainage lines to identify weathered regolith pockets and limestone contacts.',
};

const BEDROCK_OFFSET_BY_CODE = {
  ALLUV: 20,
  GD_BASIN: 35,
  AURADU: 28,
  TALEEX: 26,
  KARKAR: 32,
  GUBAN: 24,
  VOLC_ART: 30,
  BASEMENT: 10,
  PEDIMENT: 18,
};

const DEFAULT_BASEMENT_BY_CODE = {
  ALLUV: 780,
  GD_BASIN: 1280,
  AURADU: 720,
  TALEEX: 1450,
  KARKAR: 1650,
  GUBAN: 2400,
  VOLC_ART: 640,
  BASEMENT: 95,
  PEDIMENT: 260,
};

const MAX_OVER_DRILL_GAIN_BY_CODE = {
  GD_BASIN: 0.14,
  AURADU: 0.12,
  KARKAR: 0.12,
  VOLC_ART: 0.10,
  TALEEX: 0.06,
  GUBAN: 0.05,
  ALLUV: 0.04,
  BASEMENT: 0.03,
  PEDIMENT: 0.06,
};

const YIELD_SPREAD_BY_CODE = {
  ALLUV: 0.14,
  GD_BASIN: 0.15,
  VOLC_ART: 0.16,
  GUBAN: 0.17,
  KARKAR: 0.18,
  TALEEX: 0.19,
  AURADU: 0.20,
  BASEMENT: 0.22,
  PEDIMENT: 0.18,
};

const MAX_SALINITY_GAIN_BY_CODE = {
  GUBAN: 0.65,
  TALEEX: 0.38,
  ALLUV: 0.06,
  GD_BASIN: 0.07,
  AURADU: 0.07,
  KARKAR: 0.08,
  VOLC_ART: 0.06,
  BASEMENT: 0.05,
  PEDIMENT: 0.06,
};

const PERCHED_CONFIG_BY_CODE = {
  GD_BASIN: {
    dryRange: [6, 9],
    baseRange: [20, 29],
    swlBuffer: 4,
    name: 'Perched Wadi Alluvium',
    shortLabel: 'Perched',
    color: '#14b8a6',
    salinityFactor: 1.0,
    peakFn: (p, _f, rec) => Math.min(8.0, rec * 0.42, 1.8 + 4.8 * p),
  },
  ALLUV: {
    dryRange: [4, 7],
    baseRange: [12, 18],
    swlBuffer: 3,
    name: 'Perched Togga Sand',
    shortLabel: 'Perched',
    color: '#14b8a6',
    salinityFactor: 1.0,
    peakFn: (p, _f, rec) => Math.min(8.0, rec * 0.42, 2.0 + 4.5 * p),
  },
  AURADU: {
    dryRange: [5, 9],
    baseRange: [17, 25],
    swlBuffer: 4,
    name: 'Auradu Epikarst Lens (Perched)',
    shortLabel: 'Epikarst',
    color: '#0d9488',
    salinityFactor: 1.0,
    peakFn: (p, f) => 0.8 + 2.6 * clamp(0.6 * p + 0.4 * f, 0, 1),
  },
  VOLC_ART: {
    dryRange: [5, 9],
    baseRange: [16, 23],
    swlBuffer: 4,
    name: 'Weathered Basalt Regolith (Perched)',
    shortLabel: 'Perched Reg.',
    color: '#14b8a6',
    salinityFactor: 1.0,
    peakFn: (p) => 0.6 + 1.9 * p,
  },
  TALEEX: {
    dryRange: [6, 10],
    baseRange: [17, 25],
    swlBuffer: 4,
    name: 'Gypsum-Perched Shallow Lens',
    shortLabel: 'Perched',
    color: '#2dd4bf',
    salinityFactor: 1.25,
    peakFn: (p) => 0.5 + 1.7 * p,
  },
  KARKAR: {
    dryRange: [8, 13],
    baseRange: [20, 29],
    swlBuffer: 4,
    name: 'Caliche / Red-Soil Perched Pocket',
    shortLabel: 'Perched',
    color: '#14b8a6',
    salinityFactor: 1.0,
    peakFn: (p) => 0.3 + 1.3 * p,
  },
  GUBAN: {
    dryRange: [4, 7],
    baseRange: [12, 18],
    swlBuffer: 3,
    name: 'Shallow Coastal Sand Lens',
    shortLabel: 'Perched',
    color: '#14b8a6',
    salinityFactor: 1.05,
    peakFn: (p) => 1.0 + 2.5 * p,
  },
  BASEMENT: {
    dryRange: [5, 9],
    baseRange: [16, 24],
    swlBuffer: 4,
    name: 'Basal Saprolite Regolith (Perched)',
    shortLabel: 'Saprolite',
    color: '#0d9488',
    salinityFactor: 1.0,
    peakFn: (p, f) => 0.3 + 1.5 * clamp(0.55 * p + 0.45 * f, 0, 1),
  },
  PEDIMENT: {
    dryRange: [5, 9],
    baseRange: [16, 23],
    swlBuffer: 4,
    name: 'Perched Pediment Regolith',
    shortLabel: 'Perched',
    color: '#14b8a6',
    salinityFactor: 1.0,
    peakFn: (p) => 0.5 + 1.8 * p,
  },
};

function smoothstep01(t) {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

const LULC_NAMES = {
  10: 'Tree Cover',
  20: 'Shrubland',
  30: 'Grassland',
  40: 'Cropland',
  50: 'Urban Built-Up',
  60: 'Bare / Sparse',
  80: 'Permanent Water',
  90: 'Wetland',
};

function toFiniteOrNull(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function roundTo(val, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function computeMedian(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function escapeCsvField(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function classifyGwpz(gwpz) {
  if (gwpz >= 85) return 'Very High';
  if (gwpz >= 70) return 'High';
  if (gwpz >= 50) return 'Moderate';
  if (gwpz >= 25) return 'Low';
  return 'Very Low';
}

function classifyWhoTds(tds) {
  if (tds < 600) return 'Excellent';
  if (tds <= 1000) return 'Good';
  if (tds <= 1500) return 'Fair';
  if (tds <= 2500) return 'Poor/Brackish';
  return 'Saline / Non-Potable';
}

function classifyFeasibility(gwpz, yieldDay, tds, drillDepth) {
  if (tds > 2500) return 'Marginal / High Risk';
  if (gwpz >= 72 && yieldDay >= 450 && tds <= 1200 && drillDepth <= 280) return 'High Viability';
  if (gwpz >= 52 && yieldDay >= 150 && tds <= 1500 && drillDepth <= 340) return 'Good Viability';
  if (gwpz >= 30 && yieldDay >= 50 && drillDepth <= 360) return 'Moderate Viability';
  return 'Marginal / High Risk';
}

function classifyTargetGrade(score) {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return 'Signal Unavailable';
  }
  if (score >= 80) return 'Prime WATEX Target';
  if (score >= 65) return 'High Satellite Potential';
  if (score >= 45) return 'Moderate Signal';
  return 'Low Exploration Signal';
}

function classifySalinityRisk(tds) {
  if (!Number.isFinite(tds)) return 'Moderate';
  if (tds < 700) return 'Low';
  if (tds <= 1200) return 'Moderate';
  return 'Elevated';
}

function classifySustainability(ratio) {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return null;
  if (ratio >= 1.0) return 'Sustainable';
  if (ratio >= 0.45) return 'Watch (Managed)';
  return 'Overdraft Risk';
}

function formatInt(val) {
  return Number.isFinite(val) ? Math.round(val).toLocaleString('en-US') : '--';
}

function buildSatEvidenceBullets({
  ndvi,
  ndmi,
  ndvi5yrStd,
  lstC,
  lstAnomC,
  sarVv,
  alosLband,
  lineamentDensity,
  faultDistKm,
  rechargeMmYr,
  recharge500mM3Yr,
  sustainabilityRatio,
  sustainabilityGrade,
  salinityRisk,
  tds,
}) {
  const bullets = [];

  if (alosLband !== null || lineamentDensity !== null || faultDistKm !== null) {
    const densityLabel =
      lineamentDensity === null
        ? 'mapped'
        : lineamentDensity >= 65
          ? 'dense'
          : lineamentDensity >= 35
            ? 'moderate'
            : 'sparse';
    const densityStr = lineamentDensity !== null ? `${lineamentDensity}/100` : '--';
    const faultStr = faultDistKm !== null ? `${faultDistKm.toFixed(1)} km` : '--';
    const sarStr = sarVv !== null ? ` (SAR VV ${sarVv.toFixed(0)}/100)` : '';
    const alosDesc =
      alosLband === null
        ? ''
        : alosLband >= 65
          ? `; ALOS-2 L-band (${alosLband.toFixed(1)}/100) reveals strong sub-sand paleochannel/fracture return`
          : alosLband >= 40
            ? `; ALOS-2 L-band (${alosLband.toFixed(1)}/100) indicates moderate subsurface backscatter`
            : `; ALOS-2 L-band (${alosLband.toFixed(1)}/100) shows weak sub-sand paleochannel signal`;
    bullets.push(
      `Sentinel-1 SAR shows ${densityLabel} lineament intensity (${densityStr}) at ${faultStr} from the nearest rift fault${sarStr}${alosDesc}.`
    );
  }

  if (ndvi !== null || ndmi !== null) {
    const moistureDesc =
      (ndvi !== null && ndvi >= 0.2) || (ndmi !== null && ndmi >= -0.02)
        ? 'elevated dry-season vegetation/moisture persistence'
        : (ndvi !== null && ndvi >= 0.12) || (ndmi !== null && ndmi >= -0.1)
          ? 'moderate wadi-corridor moisture retention'
          : 'arid bare-soil optical reflectance';
    const ndviStr = ndvi !== null ? ndvi.toFixed(3) : '--';
    const ndmiStr = ndmi !== null ? ndmi.toFixed(3) : '--';
    const persistenceStr =
      ndvi5yrStd !== null
        ? `, 5-yr dry-season σ ${ndvi5yrStd.toFixed(3)} (${
            ndvi5yrStd <= 0.025
              ? 'persistent'
              : ndvi5yrStd <= 0.055
                ? 'moderately variable'
                : 'seasonally dynamic'
          })`
        : '';
    bullets.push(
      `5-year dry-season Landsat optical composite indicates ${moistureDesc} (NDVI ${ndviStr}, NDMI ${ndmiStr}${persistenceStr}).`
    );
  }

  if (lstAnomC !== null) {
    const sign = lstAnomC > 0 ? '+' : '';
    const thermalDesc =
      lstAnomC <= -1.2
        ? 'pronounced evaporative / shallow-aquifer cooling'
        : lstAnomC <= -0.3
          ? 'mild subsurface moisture cooling'
          : lstAnomC >= 1.0
            ? 'warm dry bedrock thermal response'
            : 'near-baseline surface temperature';
    const lstStr = lstC !== null ? ` (LST ${lstC.toFixed(1)} °C)` : '';
    bullets.push(
      `Detrended Landsat thermal anomaly of ${sign}${lstAnomC.toFixed(1)} °C${lstStr} reflects ${thermalDesc}.`
    );
  }

  if (rechargeMmYr !== null) {
    const captureStr =
      recharge500mM3Yr !== null ? ` (${formatInt(recharge500mM3Yr)} m³/yr in 500 m capture zone` : '';
    const ratioStr =
      sustainabilityRatio !== null
        ? `; ${sustainabilityRatio.toFixed(2)}× demand — ${sustainabilityGrade})`
        : captureStr
          ? ')'
          : '';
    bullets.push(
      `Physical water-balance net recharge is ${rechargeMmYr.toFixed(1)} mm/yr${captureStr}${ratioStr}.`
    );
  }

  if (salinityRisk === 'Elevated') {
    bullets.push(
      `Elevated salinity risk (modeled TDS ${tds} mg/L): per Kenya's Lotikipi Basin lesson, satellite targets map water presence, not potability — run ground VES/TEM and EC/TDS testing before siting.`
    );
  } else if (salinityRisk === 'Moderate') {
    bullets.push(
      `Moderate salinity risk (modeled TDS ${tds} mg/L): verify permeable fracture zones and brackish clay lenses with ground VES/TEM and EC/TDS sampling (Lotikipi protocol).`
    );
  } else {
    bullets.push(
      `Low salinity risk (modeled TDS ${tds} mg/L): favorable potable groundwater chemistry; confirm depth-to-bedrock and EC/TDS with ground VES/TEM prior to drilling.`
    );
  }

  return bullets.slice(0, 5);
}

function buildLithologyMap(metaLithologies) {
  const map = new Map();
  for (const item of DEFAULT_LITHOLOGIES) {
    map.set(item.id, { ...item });
  }
  if (Array.isArray(metaLithologies)) {
    for (let i = 0; i < metaLithologies.length; i++) {
      const entry = metaLithologies[i];
      if (!entry) continue;
      const id = Number.isInteger(entry.id) ? entry.id : i;
      const base = map.get(id) || DEFAULT_LITHOLOGIES[id] || { id };
      map.set(id, { ...base, ...entry, id });
    }
  } else if (metaLithologies && typeof metaLithologies === 'object') {
    for (const [key, entry] of Object.entries(metaLithologies)) {
      if (!entry) continue;
      const id = Number.isInteger(entry.id) ? entry.id : Number(key);
      const base = map.get(id) || DEFAULT_LITHOLOGIES[id] || { id };
      map.set(id, { ...base, ...entry, id });
    }
  }
  return map;
}

function classifyDeepBasinRole(basementDepthM, lithCode, magNt) {
  if (basementDepthM >= 1800) {
    return 'Deep Rift / Graben Basin (Berbera–Nugaal–Guban Trough)';
  }
  if (basementDepthM >= 900) {
    return 'Deep Rift-Margin Graben (Thick Mesozoic Sandstone)';
  }
  if (basementDepthM >= 450) {
    return magNt <= -5
      ? 'Auradu–Yesomma Sedimentary Trough (Magnetic Low)'
      : 'Intermediate Auradu–Yesomma Sedimentary Basin';
  }
  if (basementDepthM >= 180) {
    return lithCode === 'AURADU' || lithCode === 'KARKAR'
      ? 'Carbonate Shelf / Karst Transition (Auradu–Karkar)'
      : 'Shallow Sedimentary Cover / Pediment Transition';
  }
  return 'Precambrian Basement Outcrop / Shallow Regolith';
}

function computeDeepStratigraphy(elev, basementDepthM, lithCode) {
  const depthM = clamp(Number(basementDepthM) || 450, 40, 3500);
  const basementElev = roundTo(elev - depthM, 1);
  let auraduThickM;
  let sandstoneThickM;

  if (lithCode === 'BASEMENT' || depthM <= 120) {
    auraduThickM = roundTo(depthM * 0.45, 1);
    sandstoneThickM = Math.round(depthM * 0.42);
  } else {
    auraduThickM = roundTo(clamp(depthM * 0.34, 40, 950), 1);
    const basalBuffer = clamp(depthM * 0.06, 8, 120);
    sandstoneThickM = Math.round(Math.max(0, depthM - auraduThickM - basalBuffer));
  }

  const auraduBaseElev = roundTo(elev - auraduThickM, 1);
  const yesommaBaseElev = roundTo(Math.max(basementElev, auraduBaseElev - sandstoneThickM), 1);

  return {
    basementDepthM: Math.round(depthM),
    sandstoneThickM: Math.max(0, Math.round(auraduBaseElev - yesommaBaseElev)),
    auraduBaseElev,
    yesommaBaseElev,
    basementElev,
  };
}

function extractBoreholes(vectorsData) {
  const features = vectorsData?.features || [];
  const boreholes = [];
  for (const feat of features) {
    if (feat?.properties?.feature_type !== 'borehole') continue;
    const coords = feat.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    boreholes.push({
      ...feat.properties,
      lng: Number(coords[0]),
      lat: Number(coords[1]),
    });
  }
  return boreholes;
}

function extractVesStations(vectorsData) {
  const features = vectorsData?.features || [];
  const stations = [];
  for (const feat of features) {
    if (feat?.properties?.feature_type !== 'ves_station') continue;
    const coords = feat.geometry?.coordinates;
    const lng = Number(Array.isArray(coords) ? coords[0] : feat.properties?.lng);
    const lat = Number(Array.isArray(coords) ? coords[1] : feat.properties?.lat);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    stations.push({
      ...feat.properties,
      lng,
      lat,
    });
  }
  return stations.sort((a, b) => String(a.code || '').localeCompare(String(b.code || '')));
}

/**
 * Creates the hydrogeological math & engineering economics instance
 * bound to the loaded gridData and vectorsData.
 */
export function createHydroMath(gridData, vectorsData) {
  const meta = gridData?.meta || {};
  const bounds = meta.bounds || { south: 4.25, north: 12.05, west: 42.65, east: 51.50 };
  const rows = Number(meta.rows) || 216;
  const cols = Number(meta.cols) || 248;
  const grids = gridData?.grids || {};
  const stats = gridData?.stats || {};
  const hasMask = Array.isArray(grids.mask) && grids.mask.length >= rows * cols;
  const lithMap = buildLithologyMap(meta.lithologies);
  const boreholes = extractBoreholes(vectorsData);
  const vesStations = extractVesStations(vectorsData);
  let customBoreholes = [];
  let activeCalibration = null;
  let baselineReportCache = null;

  function inBoxBounds(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
    return (
      lat >= bounds.south &&
      lat <= bounds.north &&
      lng >= bounds.west &&
      lng <= bounds.east
    );
  }

  function inBounds(lat, lng) {
    if (!inBoxBounds(lat, lng)) return false;
    if (!hasMask) return true;
    const idx = gridIndices(lat, lng);
    return Number(grids.mask[idx.nr * cols + idx.nc]) === 1;
  }

  function gridIndices(lat, lng) {
    const latSpan = bounds.north - bounds.south || 1;
    const lngSpan = bounds.east - bounds.west || 1;
    const rf = clamp(((bounds.north - lat) / latSpan) * (rows - 1), 0, rows - 1);
    const cf = clamp(((lng - bounds.west) / lngSpan) * (cols - 1), 0, cols - 1);
    const r0 = Math.min(Math.floor(rf), Math.max(0, rows - 2));
    const c0 = Math.min(Math.floor(cf), Math.max(0, cols - 2));
    const r1 = Math.min(r0 + 1, rows - 1);
    const c1 = Math.min(c0 + 1, cols - 1);
    return {
      rf,
      cf,
      r0,
      r1,
      c0,
      c1,
      dr: rf - r0,
      dc: cf - c0,
      nr: clamp(Math.round(rf), 0, rows - 1),
      nc: clamp(Math.round(cf), 0, cols - 1),
    };
  }

  function bilinear(arr, idx) {
    if (!arr || !arr.length) return 0;
    const v00 = arr[idx.r0 * cols + idx.c0] ?? 0;
    const v01 = arr[idx.r0 * cols + idx.c1] ?? v00;
    const v10 = arr[idx.r1 * cols + idx.c0] ?? v00;
    const v11 = arr[idx.r1 * cols + idx.c1] ?? v00;
    const top = v00 * (1 - idx.dc) + v01 * idx.dc;
    const bot = v10 * (1 - idx.dc) + v11 * idx.dc;
    return top * (1 - idx.dr) + bot * idx.dr;
  }

  function bilinearOptional(arr, idx) {
    if (!Array.isArray(arr) || !arr.length) return null;
    const raw00 = toFiniteOrNull(arr[idx.r0 * cols + idx.c0]);
    const raw01 = toFiniteOrNull(arr[idx.r0 * cols + idx.c1]);
    const raw10 = toFiniteOrNull(arr[idx.r1 * cols + idx.c0]);
    const raw11 = toFiniteOrNull(arr[idx.r1 * cols + idx.c1]);
    const fallback = raw00 ?? raw01 ?? raw10 ?? raw11;
    if (fallback === null) return null;
    const n00 = raw00 ?? fallback;
    const n01 = raw01 ?? n00;
    const n10 = raw10 ?? n00;
    const n11 = raw11 ?? n00;
    const top = n00 * (1 - idx.dc) + n01 * idx.dc;
    const bot = n10 * (1 - idx.dc) + n11 * idx.dc;
    const val = top * (1 - idx.dr) + bot * idx.dr;
    return Number.isFinite(val) ? val : null;
  }

  function sampleNearestOptional(arr, idx) {
    if (!Array.isArray(arr) || !arr.length) return null;
    return toFiniteOrNull(arr[idx.nr * cols + idx.nc]);
  }

  function findNearestBorehole(lat, lng) {
    const allWells = customBoreholes.length ? [...boreholes, ...customBoreholes] : boreholes;
    if (!allWells.length) return null;
    let best = null;
    let bestDist = Infinity;
    for (const bh of allWells) {
      const d = haversineKm(lat, lng, bh.lat, bh.lng);
      if (d < bestDist) {
        bestDist = d;
        best = bh;
      }
    }
    return best ? { ...best, distKm: roundTo(bestDist, 2) } : null;
  }

  function findNearestVes(lat, lng) {
    if (!vesStations.length) return null;
    let best = null;
    let bestDist = Infinity;
    for (const st of vesStations) {
      const d = haversineKm(lat, lng, st.lat, st.lng);
      if (d < bestDist) {
        bestDist = d;
        best = st;
      }
    }
    return best ? { ...best, distKm: roundTo(bestDist, 2) } : null;
  }

  function samplePointInternal(lat, lng, applyCustomDelta = true) {
    const inside = inBounds(lat, lng);
    const nearestBorehole = Number.isFinite(lat) && Number.isFinite(lng)
      ? findNearestBorehole(lat, lng)
      : null;

    if (!inside) {
      return {
        inBounds: false,
        lat,
        lng,
        outsideReason: 'Outside Somaliland Territory / Coastal Waters',
        elev: null,
        slope: null,
        twi: null,
        swl: null,
        swlP10: null,
        swlP90: null,
        drillDepth: null,
        drillP10: null,
        drillP90: null,
        yieldHr: null,
        yieldDay: null,
        yieldYear: null,
        storageM3Km2: null,
        storage500mRadiusM3: null,
        gwpz: null,
        gwpzLabel: 'Outside Domain',
        tds: null,
        ec: null,
        whoGrade: 'Unknown',
        lithology: null,
        nearestBorehole,
        surveyRecommendation: 'Select a point inside Somaliland national territory (8.00°N–11.55°N, 42.65°E–49.00°E).',
        feasibilityGrade: 'Outside Domain',
        sat: null,
        tier1: null,
        tier2: null,
      };
    }

    const idx = gridIndices(lat, lng);
    const elev = roundTo(bilinear(grids.elev, idx), 1);
    const slope = roundTo(bilinear(grids.slope, idx), 1);
    const twi = roundTo(bilinear(grids.twi, idx), 2);
    const baseSwlRaw = bilinear(grids.swl, idx);
    const baseDrillRaw = Math.max(baseSwlRaw + 15, bilinear(grids.drill_depth, idx));
    const baseYieldHr = Math.max(0.2, bilinear(grids.yield_hr, idx));
    const baseYieldDay = Math.max(1, bilinear(grids.yield_day, idx));
    const baseTds = clamp(bilinear(grids.tds, idx), 300, 4500);

    const customCalibrated = Boolean(applyCustomDelta && activeCalibration && customBoreholes.length > 0);
    const delta = customCalibrated
      ? activeCalibration.evaluateDelta(lat, lng)
      : { dSwl: 0, dYieldHr: 0, dTds: 0, dStd: 0 };

    const swlRaw = customCalibrated ? clamp(baseSwlRaw + delta.dSwl, 2, 340) : baseSwlRaw;
    const drillRaw = Math.max(swlRaw + 15, baseDrillRaw);
    const yieldHr = roundTo(
      customCalibrated ? clamp(baseYieldHr + delta.dYieldHr, 0.2, 200) : baseYieldHr,
      1
    );
    const hrToDayRatio = baseYieldHr > 0 ? clamp(baseYieldDay / baseYieldHr, 12, 24) : 20;
    const yieldDay = Math.round(
      customCalibrated ? Math.max(1, yieldHr * hrToDayRatio) : baseYieldDay
    );
    const yieldYear = Math.round(yieldDay * 365);
    const storageM3Km2 = roundTo(Math.max(0, bilinear(grids.storage_m3_km2, idx)), 1);
    // storage_m3_km2 is in thousand m³/km²; 500 m radius circle area is pi * 0.25 km²
    const storage500mRadiusM3 = Math.round(storageM3Km2 * 1000 * Math.PI * 0.25);
    const gwpz = Math.round(clamp(bilinear(grids.gwpz, idx), 0, 100));
    const tds = Math.round(clamp(baseTds + (customCalibrated ? delta.dTds : 0), 300, 4500));
    const ec = Math.round(tds / 0.65);

    const lithId = Number(grids.lith?.[idx.nr * cols + idx.nc] ?? 4);
    const lithology = lithMap.get(lithId) || DEFAULT_LITHOLOGIES[lithId] || DEFAULT_LITHOLOGIES[4];
    const lithCode = lithology.code || 'KARKAR';

    const swl = roundTo(swlRaw, 1);
    const drillDepth = Math.round(drillRaw);

    // Tier-1 multi-sensor, Kriging uncertainty, and physical water-balance grids
    const alosLbandRaw = bilinearOptional(grids.alos_lband, idx);
    const ndvi5yrStdRaw = bilinearOptional(grids.ndvi_5yr_std, idx);
    const lulcClassRaw = sampleNearestOptional(grids.lulc_class, idx);
    const modisEtRaw = bilinearOptional(grids.modis_et_mm, idx);
    const soilSandRaw = bilinearOptional(grids.soil_sand_pct, idx);
    const soilClayRaw = bilinearOptional(grids.soil_clay_pct, idx);
    const rainMmYrRaw = bilinearOptional(grids.rain_mm_yr, idx);
    const rechargeMmYrRaw = bilinearOptional(grids.recharge_mm_yr, idx);
    const krigingStdRaw = bilinearOptional(grids.kriging_std_m, idx);

    const alosLband = alosLbandRaw !== null ? roundTo(clamp(alosLbandRaw, 0, 100), 1) : null;
    const ndvi5yrStd = ndvi5yrStdRaw !== null ? roundTo(Math.max(0, ndvi5yrStdRaw), 3) : null;
    const lulcClass = lulcClassRaw !== null ? Math.round(lulcClassRaw) : null;
    const lulcName = lulcClass !== null ? (LULC_NAMES[lulcClass] || `Class ${lulcClass}`) : null;
    const modisEtMm = modisEtRaw !== null ? roundTo(Math.max(0, modisEtRaw), 1) : null;
    const soilSandPct = soilSandRaw !== null ? roundTo(clamp(soilSandRaw, 0, 100), 1) : null;
    const soilClayPct = soilClayRaw !== null ? roundTo(clamp(soilClayRaw, 0, 100), 1) : null;
    const rainMmYr = rainMmYrRaw !== null ? roundTo(Math.max(0, rainMmYrRaw), 1) : null;
    const rechargeMmYr = rechargeMmYrRaw !== null ? roundTo(Math.max(0, rechargeMmYrRaw), 1) : null;
    const krigingStdM = krigingStdRaw !== null
      ? roundTo(Math.max(1.5, krigingStdRaw + (customCalibrated ? delta.dStd : 0)), 1)
      : null;

    // 1 mm/yr * 1 km² = 1,000 m³/yr
    const rechargeM3Km2Yr = rechargeMmYr !== null ? Math.round(rechargeMmYr * 1000) : null;
    const recharge500mM3Yr = rechargeM3Km2Yr !== null ? Math.round(rechargeM3Km2Yr * Math.PI * 0.25) : null;
    const sustainabilityRatio = recharge500mM3Yr !== null
      ? roundTo(recharge500mM3Yr / Math.max(1, yieldYear), 2)
      : null;
    const sustainabilityGrade = classifySustainability(sustainabilityRatio);

    let swlP10;
    let swlP90;
    let drillP10;
    let drillP90;

    if (krigingStdM !== null) {
      swlP10 = Math.max(3, roundTo(swl - 1.28 * krigingStdM, 1));
      swlP90 = Math.max(swl, roundTo(swl + 1.28 * krigingStdM, 1));
      const relKriging = (1.28 * krigingStdM) / Math.max(10, swl);
      const drillBand = Math.max(
        1.28 * krigingStdM,
        drillDepth * clamp(relKriging * 0.9, 0.04, 0.35)
      );
      drillP10 = Math.max(Math.round(swlP10 + 10), Math.round(drillDepth - drillBand));
      drillP90 = Math.max(drillDepth, Math.round(drillDepth + drillBand));
    } else {
      const lithBand = LITH_UNCERTAINTY_BY_CODE[lithCode] ?? 0.16;
      const slopeBand = Math.min(0.12, (slope / 30) * 0.12);
      const relBand = lithBand + slopeBand;

      swlP10 = Math.max(2, roundTo(swl * (1 - relBand * 0.85), 1));
      swlP90 = Math.max(swl, roundTo(swl * (1 + relBand * 1.15), 1));
      drillP10 = Math.max(Math.round(swlP10 + 10), Math.round(drillDepth * (1 - relBand * 0.75)));
      drillP90 = Math.max(drillDepth, Math.round(drillDepth * (1 + relBand * 1.05)));
    }

    // Additive WATEX multi-sensor satellite & seismic interpolation
    const ndviRaw = bilinearOptional(grids.ndvi, idx);
    const ndmiRaw = bilinearOptional(grids.ndmi, idx);
    const lstCRaw = bilinearOptional(grids.lst_c, idx);
    const lstAnomRaw = bilinearOptional(grids.lst_anom_c, idx);
    const sarVvRaw = bilinearOptional(grids.sar_vv, idx);
    const lineamentRaw = bilinearOptional(grids.lineament_density, idx);
    const faultDistRaw = bilinearOptional(grids.fault_dist_km, idx);
    const targetScoreRaw = bilinearOptional(grids.sat_target_score, idx);

    const ndvi = ndviRaw !== null ? roundTo(ndviRaw, 3) : null;
    const ndmi = ndmiRaw !== null ? roundTo(ndmiRaw, 3) : null;
    const lstC = lstCRaw !== null ? roundTo(lstCRaw, 1) : null;
    const lstAnomC = lstAnomRaw !== null ? roundTo(lstAnomRaw, 2) : null;
    const sarVv = sarVvRaw !== null ? roundTo(clamp(sarVvRaw, 0, 100), 1) : null;
    const lineamentDensity = lineamentRaw !== null ? Math.round(clamp(lineamentRaw, 0, 100)) : null;
    const faultDistKm = faultDistRaw !== null ? roundTo(Math.max(0, faultDistRaw), 2) : null;
    const targetScore = targetScoreRaw !== null ? Math.round(clamp(targetScoreRaw, 0, 100)) : null;
    const targetGrade = classifyTargetGrade(targetScore);
    const salinityRisk = classifySalinityRisk(tds);
    const evidenceBullets = buildSatEvidenceBullets({
      ndvi,
      ndmi,
      ndvi5yrStd,
      lstC,
      lstAnomC,
      sarVv,
      alosLband,
      lineamentDensity,
      faultDistKm,
      rechargeMmYr,
      recharge500mM3Yr,
      sustainabilityRatio,
      sustainabilityGrade,
      salinityRisk,
      tds,
    });

    // Tier-2 Aeromagnetics, Crystalline Basement Depth, & Aquifer Transmissivity
    const magNtRaw = bilinearOptional(grids.mag_nt, idx);
    const magGradRaw = bilinearOptional(grids.mag_grad, idx);
    const basementDepthRaw = bilinearOptional(grids.basement_depth_m, idx);
    const transmissivityRaw = bilinearOptional(grids.transmissivity_m2_day, idx);

    const magNt = magNtRaw !== null ? roundTo(magNtRaw, 2) : 0;
    const magGrad = magGradRaw !== null ? roundTo(Math.max(0, magGradRaw), 2) : 0;
    const fallbackBasement = DEFAULT_BASEMENT_BY_CODE[lithCode] ?? Math.max(drillDepth + 40, 450);
    const strat = computeDeepStratigraphy(
      elev,
      basementDepthRaw !== null ? basementDepthRaw : fallbackBasement,
      lithCode
    );

    const baseTransmissivity = transmissivityRaw !== null
      ? clamp(transmissivityRaw, 2, 650)
      : clamp(baseYieldHr * 5.2, 2, 580);
    const transmissivityM2Day = roundTo(
      customCalibrated
        ? clamp(baseTransmissivity * (yieldHr / Math.max(0.2, baseYieldHr)), 2, 650)
        : baseTransmissivity,
      1
    );
    const transmissivityM2Sec = Number((transmissivityM2Day / 86400).toPrecision(4));
    const saturatedThickM = Math.max(12, drillDepth - swl);
    const hydraulicKMDay = roundTo(transmissivityM2Day / saturatedThickM, 2);
    const specificCapacity = simulatePumpingTest({
      transmissivityM2Day,
      yieldM3Hr: yieldHr,
      durationHrs: 24,
    }).specificCapacity;
    const nearestVes = findNearestVes(lat, lng);
    const deepBasinRole = classifyDeepBasinRole(strat.basementDepthM, lithCode, magNt);

    return {
      inBounds: true,
      lat: roundTo(lat, 5),
      lng: roundTo(lng, 5),
      elev,
      slope,
      twi,
      swl,
      swlP10,
      swlP90,
      drillDepth,
      drillP10,
      drillP90,
      yieldHr,
      yieldDay,
      yieldYear,
      storageM3Km2,
      storage500mRadiusM3,
      gwpz,
      gwpzLabel: classifyGwpz(gwpz),
      tds,
      ec,
      whoGrade: classifyWhoTds(tds),
      lithology,
      nearestBorehole,
      surveyRecommendation: SURVEY_RECOMMENDATIONS_BY_CODE[lithCode] || SURVEY_RECOMMENDATIONS_BY_CODE.KARKAR,
      feasibilityGrade: classifyFeasibility(gwpz, yieldDay, tds, drillDepth),
      sat: {
        ndvi,
        ndmi,
        lstC,
        lstAnomC,
        sarVv,
        lineamentDensity,
        faultDistKm,
        targetScore,
        targetGrade,
        salinityRisk,
        evidenceBullets,
      },
      tier1: {
        alosLband,
        ndvi5yrStd,
        lulcClass,
        lulcName,
        modisEtMm,
        soilSandPct,
        soilClayPct,
        rainMmYr,
        rechargeMmYr,
        rechargeM3Km2Yr,
        recharge500mM3Yr,
        krigingStdM,
        sustainabilityRatio,
        sustainabilityGrade,
      },
      tier2: {
        magNt,
        magGrad,
        basementDepthM: strat.basementDepthM,
        sandstoneThickM: strat.sandstoneThickM,
        transmissivityM2Day,
        transmissivityM2Sec,
        hydraulicKMDay,
        specificCapacity,
        nearestVes,
        deepBasinRole,
        customCalibrated,
      },
    };
  }

  function samplePoint(lat, lng) {
    return samplePointInternal(lat, lng, true);
  }

  function sampleBasePoint(lat, lng) {
    return samplePointInternal(lat, lng, false);
  }

  function sampleTransect(latA, lngA, latB, lngB, steps = 96) {
    const count = Math.max(2, Math.round(steps));
    const totalDistKm = roundTo(haversineKm(latA, lngA, latB, lngB), 2);
    const samples = [];
    let inTerritoryCount = 0;
    let outOfTerritoryCount = 0;

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const lat = latA + (latB - latA) * t;
      const lng = lngA + (lngB - lngA) * t;
      const distKm = roundTo(totalDistKm * t, 2);
      const pt = samplePoint(lat, lng);

      if (!pt.inBounds) {
        outOfTerritoryCount++;
        samples.push({
          distKm,
          lat: roundTo(lat, 5),
          lng: roundTo(lng, 5),
          inTerritory: false,
          outsideReason: pt.outsideReason || 'Outside Somaliland Territory / Coastal Waters',
          elev: null,
          waterTableElev: null,
          drillBottomElev: null,
          bedrockElev: null,
          basementElev: null,
          auraduBaseElev: null,
          yesommaBaseElev: null,
          swl: null,
          yieldDay: null,
          lithId: null,
          lithColor: '#475569',
          lithName: pt.outsideReason || 'Outside Somaliland Territory',
        });
        continue;
      }

      inTerritoryCount++;
      const lithId = pt.lithology.id;
      const lithCode = pt.lithology.code || 'KARKAR';
      const bedrockOffset = BEDROCK_OFFSET_BY_CODE[lithCode] ?? 20;
      const waterTableElev = roundTo(pt.elev - pt.swl, 1);
      const drillBottomElev = roundTo(pt.elev - pt.drillDepth, 1);
      const bedrockElev = roundTo(drillBottomElev - bedrockOffset, 1);
      const strat = computeDeepStratigraphy(pt.elev, pt.tier2?.basementDepthM, lithCode);

      samples.push({
        distKm,
        lat: pt.lat,
        lng: pt.lng,
        inTerritory: true,
        elev: pt.elev,
        waterTableElev,
        drillBottomElev,
        bedrockElev,
        basementElev: strat.basementElev,
        auraduBaseElev: strat.auraduBaseElev,
        yesommaBaseElev: strat.yesommaBaseElev,
        swl: pt.swl,
        yieldDay: pt.yieldDay,
        lithId,
        lithColor: pt.lithology.color,
        lithName: pt.lithology.name,
      });
    }

    return {
      totalDistKm,
      latA: roundTo(latA, 5),
      lngA: roundTo(lngA, 5),
      latB: roundTo(latB, 5),
      lngB: roundTo(lngB, 5),
      crossesCoastalOrOutside: outOfTerritoryCount > 0,
      inTerritoryCount,
      outOfTerritoryCount,
      samples,
    };
  }

  function resolveSafeSite(site) {
    return site && site.inBounds ? site : samplePoint(9.71, 44.08);
  }

  function resolveBasementCapM(safeSite, recommendedDepthM, lithCode) {
    const rawBasement =
      toFiniteOrNull(safeSite.tier2?.basementDepthM) ??
      DEFAULT_BASEMENT_BY_CODE[lithCode] ??
      recommendedDepthM + 80;
    return Math.max(recommendedDepthM + 15, Math.round(rawBasement));
  }

  function buildSubsurfaceProfile(site) {
    const safeSite = resolveSafeSite(site);
    const lithCode = safeSite.lithology?.code || 'PEDIMENT';
    const swlM = roundTo(Math.max(0, Number(safeSite.swl) || 0), 1);
    const recommendedDepthM = Math.max(
      Math.round(swlM) + 2,
      Math.round(Number(safeSite.drillDepth) || swlM + 15)
    );
    const basementCapM = resolveBasementCapM(safeSite, recommendedDepthM, lithCode);
    const recYieldHr = roundTo(Math.max(0.2, Number(safeSite.yieldHr) || 0.2), 1);
    const transmissivityM2Day =
      toFiniteOrNull(safeSite.tier2?.transmissivityM2Day) || Math.max(2, recYieldHr * 5.2);
    const lineamentDensity = clamp(toFiniteOrNull(safeSite.sat?.lineamentDensity) ?? 35, 0, 100);
    const soilClayPct = clamp(toFiniteOrNull(safeSite.tier1?.soilClayPct) ?? 20, 0, 100);
    const nearestVes = safeSite.tier2?.nearestVes || null;

    const rawSpan = Math.max(80, recommendedDepthM * 1.45, recommendedDepthM + 25);
    const maxDepthM = Math.min(550, Math.max(80, Math.ceil(rawSpan / 10) * 10));
    const satSpan = Math.max(5, recommendedDepthM - swlM);

    const vesAnchored = Boolean(
      nearestVes &&
      Number.isFinite(Number(nearestVes.distKm)) &&
      Number(nearestVes.distKm) <= 20 &&
      Array.isArray(nearestVes.layers) &&
      nearestVes.layers.length > 0
    );
    const vesCode = vesAnchored ? nearestVes.code || null : null;
    const vesLayers = vesAnchored ? nearestVes.layers : [];
    const vesAquiferLayer = vesAnchored
      ? vesLayers.find(
          (l, idx) =>
            idx === 2 ||
            /aquifer|karst|conduit|fracture|sandstone|lens|limestone|zone|corridor/i.test(
              l?.label || ''
            )
        ) || vesLayers[Math.min(2, vesLayers.length - 1)]
      : null;
    const vesBasalLayer = vesAnchored ? vesLayers[vesLayers.length - 1] : null;
    const vesCapLayer = vesAnchored && vesLayers.length > 1 ? vesLayers[1] : null;

    const twiNorm = clamp(((Number(safeSite.twi) || 6) - 4) / 10, 0, 1);
    const rechargeNorm = clamp((Number(safeSite.tier1?.rechargeMmYr) || 18) / 55, 0, 1);
    const moistureNorm = clamp(((Number(safeSite.sat?.ndvi) || 0.12) - 0.05) / 0.25, 0, 1);
    const clayLensFactor = clamp(1 - Math.abs((Number(safeSite.tier1?.soilClayPct) || 24) - 26) / 30, 0.35, 1);
    const fractureNorm = clamp((Number(safeSite.sat?.lineamentDensity) || 35) / 100, 0, 1);
    const slopePenalty = clamp(1 - (Number(safeSite.slope) || 0) / 18, 0.25, 1);
    const perchedIndex = clamp(
      (0.30 * twiNorm + 0.25 * rechargeNorm + 0.20 * moistureNorm + 0.15 * clayLensFactor + 0.10 * fractureNorm) *
        slopePenalty,
      0.12,
      1
    );

    const perchedCfg = PERCHED_CONFIG_BY_CODE[lithCode] || PERCHED_CONFIG_BY_CODE.PEDIMENT;
    const hasPerched = swlM > 14;
    let drySurfaceM;
    let perchedBaseM;
    let peakYieldHr = 0;
    let droughtP10Hr = 0;
    let wetP90Hr = 0;
    let perchedZone;

    let wslM = swlM;
    let isConfined = false;
    const rawSpecs = [];

    const pushSpec = (spec) => {
      const top = roundTo(clamp(spec.topM, 0, maxDepthM), 1);
      const bottom = roundTo(clamp(spec.bottomM, 0, maxDepthM), 1);
      if (bottom <= top) return;
      rawSpecs.push({ ...spec, topM: top, bottomM: bottom });
    };

    if (hasPerched) {
      const [dryMin, dryMax] = perchedCfg.dryRange;
      const [baseMin, baseMax] = perchedCfg.baseRange;
      const rawDry = dryMax - (dryMax - dryMin) * perchedIndex;
      drySurfaceM = roundTo(
        Math.min(rawDry, Math.max(2.5, swlM - perchedCfg.swlBuffer - 2.5)),
        1
      );
      const rawBase = baseMin + (baseMax - baseMin) * perchedIndex;
      perchedBaseM = roundTo(
        clamp(rawBase, drySurfaceM + 2, swlM - perchedCfg.swlBuffer),
        1
      );
      const rawPeak = perchedCfg.peakFn(perchedIndex, fractureNorm, recYieldHr);
      peakYieldHr = roundTo(clamp(rawPeak, 0.1, recYieldHr * 0.75), 1);
      droughtP10Hr =
        peakYieldHr < 1.2
          ? 0
          : roundTo(peakYieldHr * clamp(0.12 + 0.25 * rechargeNorm, 0.12, 0.36), 1);
      wetP90Hr = roundTo(peakYieldHr * clamp(1.55 + 0.25 * rechargeNorm, 1.55, 1.80), 1);

      perchedZone = {
        hasPerched: true,
        topM: drySurfaceM,
        bottomM: perchedBaseM,
        peakYieldHr,
        droughtP10Hr,
        wetP90Hr,
        name: perchedCfg.name,
        shortLabel: perchedCfg.shortLabel,
        salinityFactor: perchedCfg.salinityFactor,
        perchedIndex: roundTo(perchedIndex, 3),
      };

      pushSpec({
        name: 'Dry Topsoil & Caliche Crust',
        shortLabel: 'Dry Crust',
        rockType: 'dry_surface',
        topM: 0,
        bottomM: drySurfaceM,
        kRel: 0,
        fixedKMDay: 0,
        salinityFactor: 1.0,
        color: '#57534e',
        isConfining: false,
        isProductive: false,
        isPerched: false,
      });
      pushSpec({
        name: perchedCfg.name,
        shortLabel: perchedCfg.shortLabel,
        rockType: 'perched',
        topM: drySurfaceM,
        bottomM: perchedBaseM,
        kRel: 0,
        fixedKMDay: roundTo(clamp(0.4 + 3.6 * (peakYieldHr / 8.0), 0.4, 4.0), 2),
        salinityFactor: perchedCfg.salinityFactor,
        color: perchedCfg.color,
        isConfining: false,
        isProductive: true,
        isPerched: true,
      });
      pushSpec({
        name: 'Unsaturated Vadose Zone',
        shortLabel: 'Vadose',
        rockType: 'vadose',
        topM: perchedBaseM,
        bottomM: swlM,
        kRel: 0,
        fixedKMDay: 0,
        salinityFactor: 1.0,
        color: '#475569',
        isConfining: false,
        isProductive: false,
        isPerched: false,
      });
    } else {
      drySurfaceM =
        swlM <= 3.8
          ? roundTo(Math.max(0.5, swlM * 0.5), 1)
          : roundTo(clamp(swlM * 0.55, 2, swlM - 2), 1);
      perchedBaseM = drySurfaceM;
      perchedZone = {
        hasPerched: false,
        topM: drySurfaceM,
        bottomM: swlM,
        peakYieldHr: 0,
        droughtP10Hr: 0,
        wetP90Hr: 0,
        name: 'Capillary / Moist Alluvial Fringe',
        shortLabel: 'Capillary',
        salinityFactor: 1.0,
        perchedIndex: roundTo(perchedIndex, 3),
      };

      pushSpec({
        name: 'Dry Surface Sand',
        shortLabel: 'Dry Crust',
        rockType: 'dry_surface',
        topM: 0,
        bottomM: drySurfaceM,
        kRel: 0,
        fixedKMDay: 0,
        salinityFactor: 1.0,
        color: '#57534e',
        isConfining: false,
        isProductive: false,
        isPerched: false,
      });
      pushSpec({
        name: 'Capillary / Moist Alluvial Fringe',
        shortLabel: 'Capillary',
        rockType: 'vadose',
        topM: drySurfaceM,
        bottomM: swlM,
        kRel: 0,
        fixedKMDay: roundTo(clamp(0.15 + 0.25 * perchedIndex, 0.1, 0.5), 2),
        salinityFactor: 1.0,
        color: '#64748b',
        isConfining: false,
        isProductive: false,
        isPerched: false,
      });
    }

    const atPct = (pct) => roundTo(swlM + satSpan * pct, 1);

    switch (lithCode) {
      case 'GD_BASIN': {
        wslM = swlM;
        isConfined = false;
        const b1 = atPct(0.22);
        const b2 = atPct(0.44);
        const clayMult = clamp(1.15 - soilClayPct / 120, 0.65, 1.15);
        pushSpec({
          name: 'Upper Silty Alluvium',
          shortLabel: 'Upper Silt',
          rockType: 'alluvium',
          topM: swlM,
          bottomM: b1,
          kRel: 0.85,
          salinityFactor: 1.0,
          color: '#38bdf8',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Clay-Marl Interbed Aquitard',
          shortLabel: 'Clay Aquitard',
          rockType: 'aquitard',
          topM: b1,
          bottomM: b2,
          kRel: roundTo(0.20 * clayMult, 3),
          salinityFactor: 1.10,
          color: '#d97706',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Yesomma Sandstone Aquifer',
          shortLabel: 'Yesomma Sst',
          rockType: 'sandstone',
          topM: b2,
          bottomM: recommendedDepthM,
          kRel: 1.85,
          salinityFactor: 0.96,
          color: '#10b981',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Consolidated Basal Sandstone / Marl',
          shortLabel: 'Basal Marl',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.12,
          salinityFactor: 1.08,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'VOLC_ART': {
        wslM = roundTo(swlM + satSpan * 0.28, 1);
        isConfined = true;
        pushSpec({
          name: 'Trap Basalt Confining Caprock',
          shortLabel: 'Trap Basalt',
          rockType: 'caprock',
          topM: swlM,
          bottomM: wslM,
          kRel: 0,
          salinityFactor: 1.0,
          color: '#7c3aed',
          isConfining: true,
          isProductive: false,
        });
        pushSpec({
          name: 'Confined Sub-Basalt Sandy Limestone',
          shortLabel: 'Sub-Basalt',
          rockType: 'aquifer',
          topM: wslM,
          bottomM: recommendedDepthM,
          kRel: 1.95,
          salinityFactor: 0.98,
          color: '#2dd4bf',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Compact Basal Aquiclude',
          shortLabel: 'Basal Aquiclude',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.07,
          salinityFactor: 1.06,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'AURADU': {
        wslM = roundTo(swlM + satSpan * 0.14, 1);
        isConfined = true;
        const b1 = atPct(0.52);
        const b2 = atPct(0.90);
        const karstK = roundTo(2.15 * (0.85 + 0.45 * (lineamentDensity / 100)), 3);
        pushSpec({
          name: 'Tight Massive Upper Limestone',
          shortLabel: 'Massive Cap',
          rockType: 'caprock',
          topM: swlM,
          bottomM: wslM,
          kRel: 0,
          salinityFactor: 1.0,
          color: '#64748b',
          isConfining: true,
          isProductive: false,
        });
        pushSpec({
          name: 'Fractured Upper Carbonate',
          shortLabel: 'Frac. Carbonate',
          rockType: 'carbonate',
          topM: wslM,
          bottomM: b1,
          kRel: 0.55,
          salinityFactor: 1.0,
          color: '#0891b2',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Karstified Dissolution Conduits',
          shortLabel: 'Karst Conduits',
          rockType: 'karst',
          topM: b1,
          bottomM: b2,
          kRel: karstK,
          salinityFactor: 0.96,
          color: '#22d3ee',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Lower Fractured Auradu',
          shortLabel: 'Lower Auradu',
          rockType: 'carbonate',
          topM: b2,
          bottomM: recommendedDepthM,
          kRel: 0.65,
          salinityFactor: 1.03,
          color: '#06b6d4',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Dense Basal Carbonate',
          shortLabel: 'Basal Carbonate',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.08,
          salinityFactor: 1.10,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'KARKAR': {
        wslM = roundTo(swlM + satSpan * 0.12, 1);
        isConfined = true;
        const b1 = atPct(0.54);
        pushSpec({
          name: 'Tight Massive Carbonate Cap',
          shortLabel: 'Tight Cap',
          rockType: 'caprock',
          topM: swlM,
          bottomM: wslM,
          kRel: 0,
          salinityFactor: 1.0,
          color: '#64748b',
          isConfining: true,
          isProductive: false,
        });
        pushSpec({
          name: 'Moderately Fractured Karkar',
          shortLabel: 'Upper Karkar',
          rockType: 'carbonate',
          topM: wslM,
          bottomM: b1,
          kRel: 0.50,
          salinityFactor: 1.0,
          color: '#d97706',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Deep Karkar–Auradu Fracture Corridor',
          shortLabel: 'Frac. Corridor',
          rockType: 'karst',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: 1.70,
          salinityFactor: 1.02,
          color: '#f59e0b',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Tight Lower Carbonate',
          shortLabel: 'Lower Carbonate',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.09,
          salinityFactor: 1.12,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'TALEEX': {
        wslM = roundTo(swlM + satSpan * 0.20, 1);
        isConfined = true;
        const b1 = atPct(0.72);
        pushSpec({
          name: 'Impermeable Anhydrite-Gypsum Seal',
          shortLabel: 'Anhydrite Seal',
          rockType: 'caprock',
          topM: swlM,
          bottomM: wslM,
          kRel: 0,
          salinityFactor: 1.0,
          color: '#78716c',
          isConfining: true,
          isProductive: false,
        });
        pushSpec({
          name: 'Interbedded Dolomite & Gypsum',
          shortLabel: 'Dolomite-Gypsum',
          rockType: 'evaporite',
          topM: wslM,
          bottomM: b1,
          kRel: 1.05,
          salinityFactor: 1.12,
          color: '#eab308',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Lower Dolomitic Horizon',
          shortLabel: 'Lower Dolomite',
          rockType: 'carbonate',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: 1.40,
          salinityFactor: 1.24,
          color: '#ca8a04',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Deep Evaporite Brine',
          shortLabel: 'Evaporite Brine',
          rockType: 'brine',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.08,
          salinityFactor: 2.45,
          color: '#dc2626',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'GUBAN': {
        wslM = swlM;
        isConfined = false;
        const b1 = atPct(0.65);
        pushSpec({
          name: 'Freshwater Coastal Alluvial Lens',
          shortLabel: 'Fresh Lens',
          rockType: 'alluvium',
          topM: swlM,
          bottomM: b1,
          kRel: 1.55,
          salinityFactor: 0.95,
          color: '#0ea5e9',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Brackish Transition Sand-Clay',
          shortLabel: 'Brackish Zone',
          rockType: 'transition',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: 0.60,
          salinityFactor: 1.35,
          color: '#f59e0b',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Saline Sabkha / Seawater Wedge',
          shortLabel: 'Saline Wedge',
          rockType: 'brine',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.10,
          salinityFactor: 3.40,
          color: '#ef4444',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'ALLUV': {
        wslM = swlM;
        isConfined = false;
        const b1 = atPct(0.72);
        pushSpec({
          name: 'Coarse Wadi Gravel Aquifer',
          shortLabel: 'Wadi Gravel',
          rockType: 'alluvium',
          topM: swlM,
          bottomM: b1,
          kRel: 1.65,
          salinityFactor: 0.98,
          color: '#38bdf8',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Lower Silty Gravel',
          shortLabel: 'Silty Gravel',
          rockType: 'alluvium',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: 0.65,
          salinityFactor: 1.04,
          color: '#0284c7',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Tight Pediment / Bedrock',
          shortLabel: 'Pediment Base',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.04,
          salinityFactor: 1.10,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      case 'BASEMENT': {
        wslM = swlM;
        isConfined = false;
        const b1 = atPct(0.48);
        const shearK = roundTo(0.50 * (0.85 + 0.55 * (lineamentDensity / 100)), 3);
        pushSpec({
          name: 'Weathered Saprock Fracture Zone',
          shortLabel: 'Saprock Zone',
          rockType: 'saprock',
          topM: swlM,
          bottomM: b1,
          kRel: 1.65,
          salinityFactor: 1.0,
          color: '#f43f5e',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Deep Shear Fractures',
          shortLabel: 'Shear Fractures',
          rockType: 'fractured',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: shearK,
          salinityFactor: 1.04,
          color: '#fb7185',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Unfractured Precambrian Granite',
          shortLabel: 'Granite Base',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.012,
          salinityFactor: 1.08,
          color: '#1e293b',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }

      default: {
        wslM = swlM;
        isConfined = false;
        const b1 = atPct(0.62);
        pushSpec({
          name: 'Weathered Pediment Aquifer',
          shortLabel: 'Pediment Aq.',
          rockType: 'alluvium',
          topM: swlM,
          bottomM: b1,
          kRel: 1.35,
          salinityFactor: 1.0,
          color: '#38bdf8',
          isConfining: false,
          isProductive: true,
          isMainAquifer: true,
        });
        pushSpec({
          name: 'Semi-Consolidated Silty Gravel',
          shortLabel: 'Silty Gravel',
          rockType: 'transition',
          topM: b1,
          bottomM: recommendedDepthM,
          kRel: 0.65,
          salinityFactor: 1.05,
          color: '#0284c7',
          isConfining: false,
          isProductive: true,
        });
        pushSpec({
          name: 'Tight Bedrock Footwall',
          shortLabel: 'Bedrock Base',
          rockType: 'bedrock',
          topM: recommendedDepthM,
          bottomM: maxDepthM,
          kRel: 0.05,
          salinityFactor: 1.10,
          color: '#334155',
          isConfining: false,
          isProductive: false,
          isBasal: true,
        });
        break;
      }
    }

    // Split basal layer at basementCapM if basement lies above maxDepthM
    const splitSpecs = [];
    for (const spec of rawSpecs) {
      if (
        spec.isBasal &&
        basementCapM > spec.topM &&
        basementCapM < spec.bottomM
      ) {
        splitSpecs.push({
          ...spec,
          bottomM: roundTo(basementCapM, 1),
        });
        splitSpecs.push({
          name: 'Crystalline Basement Cap (Impermeable)',
          shortLabel: 'Basement Cap',
          rockType: 'bedrock',
          topM: roundTo(basementCapM, 1),
          bottomM: spec.bottomM,
          kRel: 0.012,
          salinityFactor: spec.salinityFactor,
          color: '#1e293b',
          isConfining: false,
          isProductive: false,
          isBasal: true,
          isPastBasement: true,
        });
      } else {
        splitSpecs.push(spec);
      }
    }

    // Exact transmissivity calibration over productive interval [wslM, recommendedDepthM]
    let rawTRec = 0;
    for (const spec of splitSpecs) {
      const overlap = Math.max(
        0,
        Math.min(spec.bottomM, recommendedDepthM) - Math.max(spec.topM, wslM)
      );
      if (overlap > 0 && spec.kRel > 0) {
        rawTRec += spec.kRel * overlap;
      }
    }
    const kScale = transmissivityM2Day / Math.max(0.01, rawTRec);
    const tinyBasementK = Math.min(0.015, 0.012 * kScale);

    const layers = splitSpecs.map((spec) => {
      let kMDay = spec.fixedKMDay !== undefined ? spec.fixedKMDay : spec.kRel * kScale;
      if (spec.isPastBasement) {
        kMDay = Math.min(kMDay, tinyBasementK);
      }

      let name = spec.name;
      if (vesAnchored) {
        if (spec.isMainAquifer && vesAquiferLayer?.label) {
          const rhoStr = Number.isFinite(Number(vesAquiferLayer.rho_ohm_m))
            ? ` · ${vesAquiferLayer.rho_ohm_m} Ω·m`
            : '';
          name = `${spec.name} [${vesAquiferLayer.label}${rhoStr}]`;
        } else if (spec.isConfining && vesCapLayer?.label && !spec.isPastBasement) {
          const rhoStr = Number.isFinite(Number(vesCapLayer.rho_ohm_m))
            ? ` (${vesCapLayer.rho_ohm_m} Ω·m)`
            : '';
          name = `${spec.name}${rhoStr}`;
        } else if (spec.isBasal && !spec.isPastBasement && vesBasalLayer?.label) {
          const rhoStr = Number.isFinite(Number(vesBasalLayer.rho_ohm_m))
            ? ` (${vesBasalLayer.rho_ohm_m} Ω·m)`
            : '';
          name = `${spec.name} [${vesBasalLayer.label}${rhoStr}]`;
        }
      }

      return {
        name,
        shortLabel: spec.shortLabel,
        rockType: spec.rockType,
        topM: spec.topM,
        bottomM: spec.bottomM,
        kMDay,
        salinityFactor: spec.salinityFactor,
        color: spec.color,
        isConfining: spec.isConfining,
        isProductive: spec.isProductive,
        isPerched: Boolean(spec.isPerched),
      };
    });

    return {
      lithCode,
      swlM,
      wslM,
      drySurfaceM,
      perchedZone,
      isConfined,
      recommendedDepthM,
      basementCapM,
      maxDepthM,
      satSpan,
      transmissivityM2Day,
      vesAnchored,
      vesCode,
      vesDistKm: vesAnchored ? roundTo(Number(nearestVes.distKm), 2) : null,
      layers,
    };
  }

  function integrateTransmissivity(layers, fromM, toM, capM = Infinity) {
    const start = Math.max(0, fromM);
    const end = Math.min(toM, capM);
    if (end <= start) return { cumT: 0, flowSalWeighted: 0 };
    let cumT = 0;
    let flowSalWeighted = 0;
    for (const layer of layers) {
      const overlap = Math.max(0, Math.min(layer.bottomM, end) - Math.max(layer.topM, start));
      if (overlap > 0 && layer.kMDay > 0) {
        const dT = layer.kMDay * overlap;
        cumT += dT;
        flowSalWeighted += dT * (layer.salinityFactor ?? 1);
      }
    }
    return { cumT, flowSalWeighted };
  }

  function findLayerAtDepth(layers, depthM) {
    if (!layers.length) return null;
    if (depthM <= layers[0].topM) return layers[0];
    for (const layer of layers) {
      if (depthM > layer.topM && depthM <= layer.bottomM) {
        return layer;
      }
    }
    return layers[layers.length - 1];
  }

  function predictYieldWithProfile(safeSite, profile, targetDepthM) {
    const {
      swlM,
      wslM,
      drySurfaceM,
      perchedZone,
      isConfined,
      recommendedDepthM,
      basementCapM,
      lithCode,
      layers,
    } = profile;
    const parsedDepth = toFiniteOrNull(targetDepthM);
    const depthM =
      parsedDepth !== null
        ? clamp(roundTo(parsedDepth, 1), 0, 2000)
        : recommendedDepthM;

    const recYieldHr = roundTo(Math.max(0.2, Number(safeSite.yieldHr) || 0.2), 1);
    const recYieldDay = Math.round(Math.max(1, Number(safeSite.yieldDay) || recYieldHr * 20));
    const hrToDayRatio = recYieldHr > 0 ? recYieldDay / recYieldHr : 20;

    const drillingCostPerM = Number(safeSite.lithology?.drilling_cost_per_m) || 175;
    const baseTds = Math.round(clamp(Number(safeSite.tds) || 800, 100, 10000));

    const prodSpan = Math.max(1, recommendedDepthM - wslM);
    const minSubmergence = Math.min(
      Math.max(0.5, prodSpan * 0.85),
      clamp(prodSpan * 0.14, 3, 8)
    );

    const estWellCostUsd = Math.round(depthM * (drillingCostPerM + 68));
    const recommendedWellCostUsd = Math.round(recommendedDepthM * (drillingCostPerM + 68));
    const costDeltaUsd = estWellCostUsd - recommendedWellCostUsd;
    const currentLayer = findLayerAtDepth(layers, depthM);
    const targetMinWet = Math.ceil(wslM + minSubmergence);

    const hasPerched = Boolean(perchedZone?.hasPerched);
    const perchedBaseM = hasPerched ? perchedZone.bottomM : drySurfaceM;
    const peakYieldHr = hasPerched ? perchedZone.peakYieldHr : 0;
    const droughtP10Hr = hasPerched ? perchedZone.droughtP10Hr : 0;
    const wetP90Hr = hasPerched ? perchedZone.wetP90Hr : 0;
    const p10Ratio = peakYieldHr > 0 ? droughtP10Hr / peakYieldHr : 0;
    const p90Ratio = peakYieldHr > 0 ? wetP90Hr / peakYieldHr : 1.55;
    const capillaryYield = roundTo(Math.min(recYieldHr * 0.18, 2.2), 1);
    const residualAtWsl = hasPerched
      ? roundTo(peakYieldHr * (isConfined && wslM > swlM ? 0.34 : 0.52), 1)
      : capillaryYield;
    const residualP10 = 0;
    const residualP90 = hasPerched
      ? residualAtWsl * p90Ratio
      : roundTo(capillaryYield * 1.45, 1);

    if (depthM <= drySurfaceM) {
      const advisory = hasPerched
        ? `Borehole terminates in dry surface soil/caliche (${depthM} m <= ${drySurfaceM} m) and yields 0 m³/hr; shallow seasonal perched water starts below ${drySurfaceM} m (~${peakYieldHr} m³/hr peak at ${perchedBaseM} m), or drill ${targetMinWet} m+ for permanent regional yield.`
        : `Borehole terminates in dry surface sand (${depthM} m <= ${drySurfaceM} m) and yields 0 m³/hr; capillary moisture starts below ${drySurfaceM} m and regional SWL is at ${swlM} m (drill ${targetMinWet} m+ for pump submergence).`;
      return {
        depthM,
        swlM,
        wslM,
        drySurfaceM,
        isConfined,
        recommendedDepthM,
        basementCapM,
        lithCode,
        currentLayer,
        cumTransmissivityM2Day: 0,
        yieldHr: 0,
        yieldDay: 0,
        yieldP10Hr: 0,
        yieldP90Hr: 0,
        pctOfRecommended: 0,
        status: 'dry',
        zoneLabel: 'Dry · Surface Soil',
        reliability: 'Dry',
        estTdsMgL: baseTds,
        salinityWarning: false,
        estWellCostUsd,
        recommendedWellCostUsd,
        costDeltaUsd,
        costPerM3Hr: null,
        advisory,
      };
    }

    if (depthM <= wslM) {
      let shallowMean = 0;
      let shallowP10 = 0;
      let shallowP90 = 0;
      let status;
      let zoneLabel;
      let reliability;
      let advisory;

      if (hasPerched && depthM <= perchedBaseM) {
        const t = smoothstep01((depthM - drySurfaceM) / Math.max(0.1, perchedBaseM - drySurfaceM));
        shallowMean = peakYieldHr * t;
        shallowP10 = shallowMean * p10Ratio;
        shallowP90 = shallowMean * p90Ratio;
        status = 'perched';
        zoneLabel = 'Perched · Seasonal';
        reliability = 'Seasonal (Drought-Prone)';
      } else if (hasPerched) {
        const s = smoothstep01((depthM - perchedBaseM) / Math.max(0.1, wslM - perchedBaseM));
        shallowMean = peakYieldHr + (residualAtWsl - peakYieldHr) * s;
        shallowP10 = droughtP10Hr * (1 - s);
        shallowP90 = shallowMean * p90Ratio;
        if (depthM > swlM) {
          status = 'confining';
          zoneLabel = 'Caprock · Perched Only';
        } else {
          status = 'vadose';
          zoneLabel = 'Vadose · Perched Only';
        }
        reliability = 'Seasonal / Low-Reliability';
      } else if (depthM <= swlM) {
        const t = smoothstep01((depthM - drySurfaceM) / Math.max(0.1, swlM - drySurfaceM));
        shallowMean = capillaryYield * t;
        shallowP10 = 0;
        shallowP90 = shallowMean * 1.45;
        status = 'vadose';
        zoneLabel = 'Capillary · Alluvial Fringe';
        reliability = 'Seasonal / Low-Reliability';
      } else {
        shallowMean = capillaryYield;
        shallowP10 = 0;
        shallowP90 = residualP90;
        status = 'confining';
        zoneLabel = 'Caprock · Perched Only';
        reliability = 'Seasonal / Low-Reliability';
      }

      const yieldHr = roundTo(Math.max(0, shallowMean), 1);
      const yieldDay = yieldHr > 0 ? Math.max(1, Math.round(yieldHr * hrToDayRatio)) : 0;
      const yieldP10Hr = Math.min(yieldHr, roundTo(Math.max(0, shallowP10), 1));
      const yieldP90Hr = Math.max(yieldHr, roundTo(Math.max(0, shallowP90), 1));
      const pctOfRecommended = Math.round((yieldHr / Math.max(0.1, recYieldHr)) * 100);
      const shallowSalFactor = perchedZone?.salinityFactor ?? 1.0;
      const estTdsMgL = Math.round(clamp(baseTds * shallowSalFactor, 100, 15000));
      const { cumT: shallowCumT } = integrateTransmissivity(
        layers,
        drySurfaceM,
        Math.min(depthM, hasPerched ? perchedBaseM : swlM)
      );
      const costPerM3Hr = yieldHr > 0 ? Math.round(estWellCostUsd / yieldHr) : null;

      if (status === 'perched') {
        advisory = `Taps ${perchedZone.name} (${drySurfaceM}–${perchedBaseM} m): ~${yieldHr} m³/hr seasonal yield (Jilaal P10 ${yieldP10Hr} m³/hr; Gu/Deyr P90 ${yieldP90Hr} m³/hr). Drill to ${recommendedDepthM} m for permanent ${recYieldHr} m³/hr regional supply.`;
      } else if (status === 'confining') {
        const capLeftM = roundTo(Math.max(0, wslM - depthM), 1);
        advisory = `Inside ${currentLayer?.name || 'confining caprock'} above deep strike (${wslM} m); shallow perched drainage yields ~${yieldHr} m³/hr (low-reliability). Drill ${capLeftM} m deeper past ${wslM} m (${targetMinWet} m total) to strike the confined regional aquifer.`;
      } else if (hasPerched) {
        const toWslM = roundTo(Math.max(0, wslM - depthM), 1);
        advisory = `Unsaturated vadose strata (${perchedBaseM}–${swlM} m) below perched lens; residual shallow seepage tapers to ~${yieldHr} m³/hr (P10 ${yieldP10Hr} m³/hr). Continue ${toWslM} m past ${wslM} m (${targetMinWet} m+ total) for permanent regional water.`;
      } else {
        advisory = `Capillary alluvial fringe (${drySurfaceM}–${swlM} m) above SWL yields ~${yieldHr} m³/hr minor seepage; extend past ${targetMinWet} m for full pump submergence and ${recYieldHr} m³/hr design yield.`;
      }

      return {
        depthM,
        swlM,
        wslM,
        drySurfaceM,
        isConfined,
        recommendedDepthM,
        basementCapM,
        lithCode,
        currentLayer,
        cumTransmissivityM2Day: roundTo(shallowCumT, 2),
        yieldHr,
        yieldDay,
        yieldP10Hr,
        yieldP90Hr,
        pctOfRecommended,
        status,
        zoneLabel,
        reliability,
        estTdsMgL,
        salinityWarning: false,
        estWellCostUsd,
        recommendedWellCostUsd,
        costDeltaUsd,
        costPerM3Hr,
        advisory,
      };
    }

    const { cumT, flowSalWeighted } = integrateTransmissivity(layers, wslM, depthM, basementCapM);
    const { cumT: recCumT, flowSalWeighted: recFlowSal } = integrateTransmissivity(
      layers,
      wslM,
      recommendedDepthM,
      basementCapM
    );
    const totalRecT = Math.max(0.01, recCumT || profile.transmissivityM2Day);
    const recAvgSalFactor = recFlowSal > 0 ? recFlowSal / totalRecT : 1;

    const basalLayer = layers.find((l) => l.topM >= recommendedDepthM) || layers[layers.length - 1];
    const basalK = Math.max(0.01, basalLayer?.kMDay || 0.05);
    const maxOverGain = MAX_OVER_DRILL_GAIN_BY_CODE[lithCode] ?? 0.06;

    const evaluateFactorAt = (d) => {
      if (d <= wslM) return 0;
      const { cumT: cT } = integrateTransmissivity(layers, wslM, d, basementCapM);
      if (d <= recommendedDepthM) {
        const normT = cT / totalRecT;
        const headEff = smoothstep01((d - wslM) / Math.max(0.5, minSubmergence));
        return normT * headEff;
      }
      const extraT = Math.max(0, cT - totalRecT);
      const refBasalT = Math.max(0.01, basalK * profile.satSpan);
      const extraTRatio = extraT / refBasalT;
      return 1 + maxOverGain * (1 - Math.exp(-2.5 * extraTRatio));
    };

    const rawFactor = evaluateFactorAt(depthM);
    const normRegional = clamp(rawFactor, 0, 1);
    const evalYieldFromFactor = (f) =>
      f <= 1
        ? residualAtWsl + (recYieldHr - residualAtWsl) * clamp(f, 0, 1)
        : recYieldHr * f;
    const rawYieldHr = depthM === recommendedDepthM ? recYieldHr : evalYieldFromFactor(rawFactor);

    let yieldHr;
    let yieldDay;
    let pctOfRecommended;

    if (depthM === recommendedDepthM) {
      yieldHr = recYieldHr;
      yieldDay = recYieldDay;
      pctOfRecommended = 100;
    } else {
      yieldHr = roundTo(Math.max(0, rawYieldHr), 1);
      yieldDay = yieldHr > 0 ? Math.max(1, Math.round(yieldHr * hrToDayRatio)) : 0;
      pctOfRecommended = Math.round((yieldHr / Math.max(0.1, recYieldHr)) * 100);
    }

    // Cliff-free P10/P90 uncertainty envelope seamlessly anchored at residualP10 / residualP90 at wslM
    const swlP10 = Number.isFinite(Number(safeSite.swlP10))
      ? Number(safeSite.swlP10)
      : Math.max(2, roundTo(swlM * 0.85, 1));
    const swlP90 = Number.isFinite(Number(safeSite.swlP90))
      ? Math.max(swlM, Number(safeSite.swlP90))
      : roundTo(swlM * 1.15, 1);
    const spread = YIELD_SPREAD_BY_CODE[lithCode] ?? 0.18;
    const rampM = clamp(prodSpan * 0.22, 6, 18);
    const bandTaper = smoothstep01((depthM - wslM) / Math.max(1, rampM));

    const p10ShiftM = Math.min(Math.max(0, swlP90 - swlM), prodSpan * 0.35);
    const factorP10 = depthM > wslM + p10ShiftM ? evaluateFactorAt(depthM - p10ShiftM) : 0;
    const p10Weight =
      factorP10 > 0
        ? smoothstep01((depthM - (wslM + p10ShiftM)) / Math.max(2, rampM * 0.6))
        : 0;
    const regP10Target = evalYieldFromFactor(factorP10) * (1 - spread * bandTaper);
    const rawP10Hr = residualP10 * (1 - p10Weight) + regP10Target * p10Weight;

    const p90BonusM = Math.max(0, swlM - swlP10) * 0.45 * bandTaper;
    const factorP90 = evaluateFactorAt(depthM + p90BonusM);
    const regP90Target =
      Math.max(rawYieldHr, evalYieldFromFactor(factorP90)) * (1 + spread * bandTaper);
    const rawP90Hr = residualP90 * (1 - normRegional) + regP90Target * normRegional;

    const yieldP10Hr = Math.min(yieldHr, roundTo(Math.max(0, rawP10Hr), 1));
    const yieldP90Hr = Math.max(yieldHr, roundTo(Math.max(0, rawP90Hr), 1));

    // Flow-weighted salinity across penetrated intervals + over-drill brine escalation
    const curAvgSalFactor = cumT > 0 ? flowSalWeighted / cumT : recAvgSalFactor;
    const flowSalRatio = curAvgSalFactor / Math.max(0.1, recAvgSalFactor);
    let salGain = 0;
    if (depthM > recommendedDepthM) {
      const overDepthRatio = (depthM - recommendedDepthM) / Math.max(20, recommendedDepthM * 0.45);
      const maxSalGain = MAX_SALINITY_GAIN_BY_CODE[lithCode] ?? 0.06;
      const steepness = lithCode === 'GUBAN' || lithCode === 'TALEEX' ? 1.9 : 1.4;
      salGain = maxSalGain * (1 - Math.exp(-steepness * overDepthRatio));
    }
    const estTdsMgL =
      depthM === recommendedDepthM
        ? baseTds
        : Math.round(clamp(baseTds * flowSalRatio * (1 + salGain), 100, 15000));

    const isOverDrilling = depthM > recommendedDepthM;
    const tdsIncreasePct = baseTds > 0 ? (estTdsMgL - baseTds) / baseTds : 0;
    const crossedWhoFairLimit = baseTds <= 1500 && estTdsMgL > 1500;
    const salinityWarning = Boolean(
      isOverDrilling &&
      (((lithCode === 'GUBAN' || lithCode === 'TALEEX') && tdsIncreasePct > 0.10) ||
        crossedWhoFairLimit)
    );

    let status;
    let zoneLabel;
    if (depthM < wslM + minSubmergence) {
      status = 'marginal';
      zoneLabel = 'Dry-Run Risk';
    } else if (salinityWarning) {
      status = 'risk';
      zoneLabel = 'Salinity Risk';
    } else if (
      depthM === recommendedDepthM ||
      Math.abs(depthM - recommendedDepthM) <= recommendedDepthM * 0.03
    ) {
      status = 'optimal';
      zoneLabel = 'Recommended Optimal';
    } else if (depthM < recommendedDepthM) {
      status = 'partial';
      zoneLabel = 'Partial Penetration';
    } else {
      status = 'diminishing';
      zoneLabel = 'Diminishing Returns';
    }
    const reliability = 'Permanent Regional';

    const costPerM3Hr = yieldHr > 0 ? Math.round(estWellCostUsd / yieldHr) : null;
    let advisory;
    if (status === 'marginal') {
      const subM = roundTo(depthM - wslM, 1);
      advisory = `Minimal ${subM} m aquifer penetration${isConfined ? ` below ${wslM} m first water strike` : ''} risks pump dry-running during drawdown; extend to ${recommendedDepthM} m for full ${recYieldHr} m³/hr design yield.`;
    } else if (status === 'risk') {
      const reason =
        lithCode === 'GUBAN'
          ? 'coastal seawater upconing'
          : lithCode === 'TALEEX'
            ? 'evaporite brine dissolution'
            : 'WHO 1,500 mg/L potability threshold exceeded';
      advisory = `Over-drilling ${roundTo(depthM - recommendedDepthM, 1)} m past optimal elevates TDS to ~${formatInt(estTdsMgL)} mg/L (${reason}) for minimal extra yield.`;
    } else if (status === 'optimal') {
      advisory = `Captures full ${lithCode} target T = ${roundTo(cumT, 1)} m²/day at ${recommendedDepthM} m for ${yieldHr} m³/hr (${formatInt(yieldDay)} m³/day)${costPerM3Hr ? ` at $${formatInt(costPerM3Hr)} per m³/hr unit CapEx` : ''}.`;
    } else if (status === 'partial') {
      const savedUsd = Math.abs(costDeltaUsd);
      const untappedHr = roundTo(Math.max(0, recYieldHr - yieldHr), 1);
      advisory = `Partial ${pctOfRecommended}% penetration (${currentLayer?.shortLabel || lithCode}, T = ${roundTo(cumT, 1)} m²/day) yields ${yieldHr} m³/hr (${formatInt(yieldDay)} m³/day) and saves $${formatInt(savedUsd)} upfront, leaving ${untappedHr} m³/hr untapped.`;
    } else {
      const extraDepthM = roundTo(depthM - recommendedDepthM, 1);
      const extraYieldHr = roundTo(Math.max(0, yieldHr - recYieldHr), 1);
      const capNote = depthM >= basementCapM ? ` (flattened at ${basementCapM} m basement cap)` : '';
      advisory = `Drilling ${extraDepthM} m beyond optimal adds $${formatInt(costDeltaUsd)} in well CapEx for only +${extraYieldHr} m³/hr diminishing gain${capNote}.`;
    }

    return {
      depthM,
      swlM,
      wslM,
      drySurfaceM,
      isConfined,
      recommendedDepthM,
      basementCapM,
      lithCode,
      currentLayer,
      cumTransmissivityM2Day: roundTo(cumT, 2),
      yieldHr,
      yieldDay,
      yieldP10Hr,
      yieldP90Hr,
      pctOfRecommended,
      status,
      zoneLabel,
      reliability,
      estTdsMgL,
      salinityWarning,
      estWellCostUsd,
      recommendedWellCostUsd,
      costDeltaUsd,
      costPerM3Hr,
      advisory,
    };
  }

  function predictYieldAtDepth(site, targetDepthM) {
    const safeSite = resolveSafeSite(site);
    const profile = buildSubsurfaceProfile(safeSite);
    return predictYieldWithProfile(safeSite, profile, targetDepthM);
  }

  function buildYieldDepthCurve(site, steps = 88) {
    const safeSite = resolveSafeSite(site);
    const profile = buildSubsurfaceProfile(safeSite);
    const {
      swlM,
      wslM,
      drySurfaceM,
      perchedZone,
      isConfined,
      recommendedDepthM,
      basementCapM,
      maxDepthM,
      lithCode,
      transmissivityM2Day,
      vesAnchored,
      vesCode,
      layers,
    } = profile;
    const recommendedYieldHr = roundTo(Math.max(0.2, Number(safeSite.yieldHr) || 0.2), 1);
    const count = clamp(Math.round(Number(steps) || 88), 16, 200);

    const depthSet = new Set([
      0,
      drySurfaceM,
      swlM,
      wslM,
      Math.min(maxDepthM, roundTo(wslM + 1, 1)),
      Math.min(maxDepthM, roundTo(wslM + 2, 1)),
      recommendedDepthM,
      maxDepthM,
    ]);
    if (perchedZone?.hasPerched) {
      depthSet.add(roundTo((drySurfaceM + perchedZone.bottomM) / 2, 1));
      depthSet.add(perchedZone.bottomM);
      depthSet.add(roundTo((perchedZone.bottomM + swlM) / 2, 1));
    } else {
      depthSet.add(roundTo((drySurfaceM + swlM) / 2, 1));
    }
    if (isConfined && wslM > swlM) {
      depthSet.add(roundTo((swlM + wslM) / 2, 1));
    }

    for (const layer of layers) {
      depthSet.add(roundTo(clamp(layer.topM, 0, maxDepthM), 1));
      depthSet.add(roundTo(clamp(layer.bottomM, 0, maxDepthM), 1));
    }

    for (let i = 0; i < count; i++) {
      const d = Math.round((i / (count - 1)) * maxDepthM);
      depthSet.add(clamp(d, 0, maxDepthM));
    }

    const sortedDepths = [...depthSet]
      .filter((d) => Number.isFinite(d) && d >= 0 && d <= maxDepthM)
      .sort((a, b) => a - b);
    const points = sortedDepths.map((d) => predictYieldWithProfile(safeSite, profile, d));

    let maxYieldHr = recommendedYieldHr;
    for (const pt of points) {
      if (pt.yieldP90Hr > maxYieldHr) maxYieldHr = pt.yieldP90Hr;
      if (pt.yieldHr > maxYieldHr) maxYieldHr = pt.yieldHr;
    }
    maxYieldHr = roundTo(Math.max(1, maxYieldHr), 1);

    const minWetM = Math.min(recommendedDepthM, Math.ceil(wslM) + 1);
    const milestoneDepths = [
      Math.max(minWetM, Math.round(wslM + 0.5 * (recommendedDepthM - wslM))),
      Math.max(minWetM, Math.round(wslM + 0.75 * (recommendedDepthM - wslM))),
      recommendedDepthM,
      Math.min(maxDepthM, Math.round(recommendedDepthM * 1.25)),
    ];
    const milestones = milestoneDepths.map((d) => predictYieldWithProfile(safeSite, profile, d));

    return {
      maxDepthM,
      maxYieldHr,
      swlM,
      wslM,
      drySurfaceM,
      perchedZone,
      isConfined,
      recommendedDepthM,
      recommendedYieldHr,
      basementCapM,
      lithCode,
      transmissivityM2Day,
      vesAnchored,
      vesCode,
      layers,
      points,
      milestones,
    };
  }

  function calculateEconomics(site, params = {}) {
    const targetDailyM3 = Math.max(1, Number(params.targetDailyM3) || 250);
    const pumpHoursPerDay = clamp(Number(params.pumpHoursPerDay) || 8, 1, 24);
    const tankerPricePerM3 = Math.max(0.25, Number(params.tankerPricePerM3) || 4.5);

    const safeSite = resolveSafeSite(site);
    const recommendedDepthM = Math.round(safeSite.drillDepth);
    const drillingCostPerM = safeSite.lithology?.drilling_cost_per_m ?? 175;

    const rawCustomDepth = toFiniteOrNull(params.customDepthM);
    const hasCustomDepth = rawCustomDepth !== null && rawCustomDepth >= 0;

    let targetDepthM = recommendedDepthM;
    let siteYieldHr = Math.max(0.5, safeSite.yieldHr || 1);
    let siteYieldDay = Math.max(2, safeSite.yieldDay || siteYieldHr * 20);
    let isCustomDepth = false;
    let depthStatus = 'optimal';
    let reliability = 'Permanent Regional';
    let drySurfaceM = null;

    if (hasCustomDepth) {
      const pred = predictYieldAtDepth(safeSite, rawCustomDepth);
      drySurfaceM = pred.drySurfaceM;
      reliability = pred.reliability || 'Permanent Regional';
      if (pred.yieldHr <= 0) {
        const dryDrillCostUsd = Math.round(pred.depthM * drillingCostPerM);
        const surveyCostUsd = 2800;
        const viabilityLabel =
          pred.depthM <= pred.drySurfaceM
            ? 'Dry Borehole (Surface Crust)'
            : pred.depthM <= pred.wslM
              ? 'Dry Borehole (Negligible Seepage)'
              : 'Dry Borehole (Insufficient Submergence)';
        return {
          isDry: true,
          isCustomDepth: true,
          wellsNeeded: 0,
          targetDepthM: pred.depthM,
          recommendedDepthM,
          effectiveYieldHr: 0,
          effectiveYieldDay: 0,
          tdhM: 0,
          pumpKw: 0,
          solarKwp: 0,
          drillingCostUsd: dryDrillCostUsd,
          casingCostUsd: 0,
          pumpSolarCostUsd: 0,
          surveyCostUsd,
          totalCapexUsd: dryDrillCostUsd + surveyCostUsd,
          annualOmUsd: 0,
          lcowPerM3: null,
          annualTankerSavingsUsd: 0,
          paybackMonths: 999,
          viabilityLabel,
          depthStatus: pred.status,
          reliability: pred.reliability || 'Dry',
        };
      }

      targetDepthM = pred.depthM;
      siteYieldHr = pred.yieldHr;
      siteYieldDay = pred.yieldDay;
      isCustomDepth = Math.abs(pred.depthM - recommendedDepthM) >= 1;
      depthStatus = pred.status;
    }

    const perWellDailyM3 = Math.max(
      hasCustomDepth ? 0.5 : 2,
      Math.min(siteYieldDay, siteYieldHr * pumpHoursPerDay)
    );
    const wellsNeeded = Math.max(1, Math.ceil(targetDailyM3 / perWellDailyM3));

    const effectiveSwlM =
      targetDepthM <= safeSite.swl
        ? Math.max(1, Math.min(targetDepthM - 2, drySurfaceM ?? targetDepthM * 0.4))
        : safeSite.swl;
    const availableSubmergence = Math.max(2, targetDepthM - effectiveSwlM);
    const drawdownM = Math.min(25, availableSubmergence * 0.35);
    const staticAndFrictionHeadM = 18; // riser losses + elevated tank head
    const tdhM = Math.round(effectiveSwlM + drawdownM + staticAndFrictionHeadM);

    const flowPerWellM3Hr = Math.min(siteYieldHr, targetDailyM3 / (wellsNeeded * pumpHoursPerDay));
    const flowM3Sec = flowPerWellM3Hr / 3600;
    const hydraulicKw = (1000 * 9.81 * flowM3Sec * tdhM) / 1000;
    const pumpEfficiency = 0.52;
    const pumpKwPerWell = Math.max(0.75, hydraulicKw / pumpEfficiency);
    const pumpKw = roundTo(pumpKwPerWell * wellsNeeded, 2);
    // Somaliland solar array oversizing factor (~1.45x motor kW for 5.8 PSH + inverter/temp derate)
    const solarKwp = roundTo(pumpKw * 1.45, 2);

    const drillingCostUsd = Math.round(wellsNeeded * targetDepthM * drillingCostPerM);
    const casingCostUsd = Math.round(wellsNeeded * targetDepthM * 68);
    const pumpSolarCostUsd = Math.round(
      wellsNeeded * (3200 + pumpKwPerWell * 1150) + solarKwp * 1350
    );
    const surveyCostUsd = Math.round(2800 + Math.max(0, wellsNeeded - 1) * 1400);
    const totalCapexUsd = drillingCostUsd + casingCostUsd + pumpSolarCostUsd + surveyCostUsd;

    const annualOmUsd = Math.round(totalCapexUsd * 0.032 + wellsNeeded * 1200);
    const crf20Yr8Pct = 0.10185;
    const annualProducedM3 = targetDailyM3 * 365;
    const lcowPerM3 = roundTo((totalCapexUsd * crf20Yr8Pct + annualOmUsd) / annualProducedM3, 2);

    const annualTankerCost = annualProducedM3 * tankerPricePerM3;
    const annualTankerSavingsUsd = Math.round(annualTankerCost - annualOmUsd);
    const paybackMonths = annualTankerSavingsUsd > 0
      ? Math.round((totalCapexUsd / annualTankerSavingsUsd) * 12)
      : 999;

    let viabilityLabel = 'High CapEx / Marginal';
    if (paybackMonths <= 18 && lcowPerM3 <= 1.2) {
      viabilityLabel = 'Highly Bankable';
    } else if (paybackMonths <= 36 && lcowPerM3 <= 2.2) {
      viabilityLabel = 'Economically Viable';
    } else if (paybackMonths <= 72) {
      viabilityLabel = 'Moderate ROI';
    }
    if (
      (depthStatus === 'perched' || depthStatus === 'vadose' || depthStatus === 'confining') &&
      paybackMonths <= 72
    ) {
      viabilityLabel = 'Seasonal Perched (Drought Risk)';
    }

    return {
      isDry: false,
      isCustomDepth,
      wellsNeeded,
      targetDepthM,
      recommendedDepthM,
      effectiveYieldHr: siteYieldHr,
      effectiveYieldDay: siteYieldDay,
      depthStatus,
      reliability,
      tdhM,
      pumpKw,
      solarKwp,
      drillingCostUsd,
      casingCostUsd,
      pumpSolarCostUsd,
      surveyCostUsd,
      totalCapexUsd,
      annualOmUsd,
      lcowPerM3,
      annualTankerSavingsUsd,
      paybackMonths,
      viabilityLabel,
    };
  }

  let cachedRegionalMetrics = null;

  function getRegionalMetrics() {
    if (cachedRegionalMetrics) return cachedRegionalMetrics;

    const totalCells = rows * cols;
    const swlArr = grids.swl || [];
    const drillArr = grids.drill_depth || [];
    const yieldDayArr = grids.yield_day || [];
    const storageArr = grids.storage_m3_km2 || [];
    const lithArr = grids.lith || [];

    const midLat = (bounds.south + bounds.north) / 2;
    const fallbackDxM = (haversineKm(midLat, bounds.west, midLat, bounds.east) * 1000) / cols;
    const fallbackDyM = (haversineKm(bounds.south, bounds.west, bounds.north, bounds.west) * 1000) / rows;
    const cellSizeM = meta.cell_size_m || { x: fallbackDxM, y: fallbackDyM };
    const cellAreaKm2 = (Number(cellSizeM.x) * Number(cellSizeM.y)) / 1e6;

    let sumSwl = 0;
    let sumDrill = 0;
    let highYieldCells = 0;
    let computedStorageM3 = 0;
    const lithBuckets = new Map();

    for (const [id, lith] of lithMap.entries()) {
      lithBuckets.set(id, {
        id,
        code: lith.code,
        name: lith.name,
        color: lith.color,
        cellCount: 0,
        sumYieldDay: 0,
        sumSwl: 0,
      });
    }

    const len = Math.min(totalCells, swlArr.length || totalCells);
    const maskArr = hasMask ? grids.mask : null;
    const maskedSwl = [];
    const maskedDrill = [];
    let maskedCount = 0;

    for (let i = 0; i < len; i++) {
      if (maskArr && Number(maskArr[i]) !== 1) continue;
      maskedCount++;

      const s = swlArr[i] ?? 0;
      const d = drillArr[i] ?? 0;
      const y = yieldDayArr[i] ?? 0;
      const st = storageArr[i] ?? 0;
      const lId = Number(lithArr[i] ?? 4);

      maskedSwl.push(s);
      maskedDrill.push(d);
      sumSwl += s;
      sumDrill += d;
      if (y >= 350) highYieldCells++;
      computedStorageM3 += st * 1000 * cellAreaKm2;

      if (!lithBuckets.has(lId)) {
        const fallback = DEFAULT_LITHOLOGIES[lId] || { id: lId, code: `L${lId}`, name: `Unit ${lId}`, color: '#94a3b8' };
        lithBuckets.set(lId, { ...fallback, cellCount: 0, sumYieldDay: 0, sumSwl: 0 });
      }
      const bucket = lithBuckets.get(lId);
      bucket.cellCount++;
      bucket.sumYieldDay += y;
      bucket.sumSwl += s;
    }

    const denom = Math.max(1, maskedCount);
    const lithologyDistribution = [...lithBuckets.values()]
      .filter((b) => b.cellCount > 0)
      .sort((a, b) => b.cellCount - a.cellCount)
      .map((b) => ({
        id: b.id,
        code: b.code,
        name: b.name,
        color: b.color,
        cellCount: b.cellCount,
        pct: roundTo((b.cellCount / denom) * 100, 1),
        areaKm2: roundTo(b.cellCount * cellAreaKm2, 1),
        meanYieldDay: Math.round(b.sumYieldDay / b.cellCount),
        meanSwl: roundTo(b.sumSwl / b.cellCount, 1),
      }));

    const tierCounts = { high: 0, medium: 0, low: 0, dryOrMarginal: 0 };
    for (const bh of boreholes) {
      const qHr = Number(bh.yield_m3_hr) || 0;
      if (qHr >= 40) tierCounts.high++;
      else if (qHr >= 15) tierCounts.medium++;
      else if (qHr >= 5) tierCounts.low++;
      else tierCounts.dryOrMarginal++;
    }

    cachedRegionalMetrics = {
      totalCells: maskedCount,
      gridCellsTotal: len,
      studyAreaKm2: roundTo(maskedCount * cellAreaKm2, 1),
      meanSwlM: roundTo(sumSwl / denom, 1),
      medianSwlM: roundTo(computeMedian(maskedSwl), 1),
      meanDrillDepthM: roundTo(sumDrill / denom, 1),
      medianDrillDepthM: roundTo(computeMedian(maskedDrill), 1),
      highYieldAreaKm2: roundTo(highYieldCells * cellAreaKm2, 1),
      totalRecoverableStorageM3: Math.round(
        Number(stats.total_recoverable_storage_m3) || computedStorageM3
      ),
      totalAnnualRechargeM3: Math.round(Number(stats.total_annual_recharge_m3) || 0),
      boreholeCount: boreholes.length,
      boreholeTierCounts: tierCounts,
      lithologyDistribution,
    };

    return cachedRegionalMetrics;
  }

  function getExplorationTargets() {
    const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
    return features
      .filter((feat) => feat?.properties?.feature_type === 'target_zone')
      .map((feat) => {
        const props = feat.properties || {};
        const coords = feat.geometry?.coordinates;
        const lng = Number(Array.isArray(coords) ? coords[0] : props.lng);
        const lat = Number(Array.isArray(coords) ? coords[1] : props.lat);
        return {
          ...props,
          lat,
          lng,
        };
      })
      .filter((target) => Number.isFinite(target.lat) && Number.isFinite(target.lng))
      .sort((a, b) => (Number(a.rank) || 999) - (Number(b.rank) || 999));
  }

  function getSeismicContext() {
    const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
    const faults = [];
    const seismicEvents = [];

    for (const feat of features) {
      const props = feat?.properties;
      const ft = props?.feature_type;
      if (ft === 'seismic_fault' || ft === 'fault') {
        faults.push({
          ...props,
          geometry: feat.geometry || null,
          coordinates: feat.geometry?.coordinates || [],
        });
      } else if (ft === 'seismic_event') {
        const coords = feat.geometry?.coordinates;
        const lng = Number(Array.isArray(coords) ? coords[0] : props?.lng);
        const lat = Number(Array.isArray(coords) ? coords[1] : props?.lat);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          seismicEvents.push({
            ...props,
            lat,
            lng,
            depthKm: Number.isFinite(Number(coords?.[2]))
              ? Number(coords[2])
              : props?.depth_km ?? null,
          });
        }
      }
    }

    return {
      satelliteMeta: meta.satellite || null,
      seismicMeta: meta.seismic || null,
      faults,
      seismicEvents,
    };
  }

  function getValidationMetrics() {
    return {
      validation: meta.validation || null,
      tier1: meta.tier1 || null,
    };
  }

  function getSwimsSummary() {
    const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
    let total = 0;
    let functional = 0;
    let nonFunctional = 0;
    let abandoned = 0;
    let unknown = 0;

    for (const feat of features) {
      const props = feat?.properties;
      if (props?.feature_type !== 'swims_well') continue;
      total++;
      const status = String(props.status || '').trim().toLowerCase();
      if (status === 'functional') {
        functional++;
      } else if (status === 'non-functional' || status === 'non_functional' || status === 'nonfunctional') {
        nonFunctional++;
      } else if (status === 'abandoned') {
        abandoned++;
      } else {
        unknown++;
      }
    }

    return {
      total,
      functional,
      nonFunctional,
      abandoned,
      unknown,
    };
  }

  function exportSiteGeoJSON(site, transect = null) {
    const features = [];

    if (site && Number.isFinite(site.lat) && Number.isFinite(site.lng)) {
      const curve = site.inBounds ? buildYieldDepthCurve(site) : null;
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [site.lng, site.lat],
        },
        properties: {
          feature_type: 'inspected_site',
          generated_at: new Date().toISOString(),
          elevation_m_asl: site.elev,
          slope_deg: site.slope,
          twi: site.twi,
          swl_m_bgl: site.swl,
          swl_p10_m: site.swlP10,
          swl_p90_m: site.swlP90,
          recommended_drill_depth_m: site.drillDepth,
          drill_p10_m: site.drillP10,
          drill_p90_m: site.drillP90,
          yield_m3_hr: site.yieldHr,
          yield_m3_day: site.yieldDay,
          yield_m3_year: site.yieldYear,
          storage_thousand_m3_km2: site.storageM3Km2,
          storage_500m_radius_m3: site.storage500mRadiusM3,
          gwpz_score: site.gwpz,
          gwpz_class: site.gwpzLabel,
          tds_mg_l: site.tds,
          ec_us_cm: site.ec,
          who_grade: site.whoGrade,
          lithology_code: site.lithology?.code ?? null,
          lithology_name: site.lithology?.name ?? null,
          feasibility_grade: site.feasibilityGrade,
          survey_recommendation: site.surveyRecommendation,
          nearest_borehole_code: site.nearestBorehole?.code ?? null,
          nearest_borehole_dist_km: site.nearestBorehole?.distKm ?? null,
          sat_ndvi: site.sat?.ndvi ?? null,
          sat_ndmi: site.sat?.ndmi ?? null,
          sat_lst_c: site.sat?.lstC ?? null,
          sat_lst_anom_c: site.sat?.lstAnomC ?? null,
          sat_sar_vv: site.sat?.sarVv ?? null,
          sat_lineament_density: site.sat?.lineamentDensity ?? null,
          sat_fault_dist_km: site.sat?.faultDistKm ?? null,
          sat_target_score: site.sat?.targetScore ?? null,
          sat_target_grade: site.sat?.targetGrade ?? null,
          sat_salinity_risk: site.sat?.salinityRisk ?? null,
          sat_evidence_bullets: Array.isArray(site.sat?.evidenceBullets)
            ? site.sat.evidenceBullets
            : [],
          tier1_alos_lband: site.tier1?.alosLband ?? null,
          tier1_ndvi_5yr_std: site.tier1?.ndvi5yrStd ?? null,
          tier1_lulc_class: site.tier1?.lulcClass ?? null,
          tier1_lulc_name: site.tier1?.lulcName ?? null,
          tier1_modis_et_mm: site.tier1?.modisEtMm ?? null,
          tier1_soil_sand_pct: site.tier1?.soilSandPct ?? null,
          tier1_soil_clay_pct: site.tier1?.soilClayPct ?? null,
          tier1_rain_mm_yr: site.tier1?.rainMmYr ?? null,
          tier1_recharge_mm_yr: site.tier1?.rechargeMmYr ?? null,
          tier1_recharge_m3_km2_yr: site.tier1?.rechargeM3Km2Yr ?? null,
          tier1_recharge_500m_m3_yr: site.tier1?.recharge500mM3Yr ?? null,
          tier1_kriging_std_m: site.tier1?.krigingStdM ?? null,
          tier1_sustainability_ratio: site.tier1?.sustainabilityRatio ?? null,
          tier1_sustainability_grade: site.tier1?.sustainabilityGrade ?? null,
          tier2_mag_nt: site.tier2?.magNt ?? null,
          tier2_mag_grad: site.tier2?.magGrad ?? null,
          tier2_basement_depth_m: site.tier2?.basementDepthM ?? null,
          tier2_sandstone_thick_m: site.tier2?.sandstoneThickM ?? null,
          tier2_transmissivity_m2_day: site.tier2?.transmissivityM2Day ?? null,
          tier2_transmissivity_m2_sec: site.tier2?.transmissivityM2Sec ?? null,
          tier2_hydraulic_k_m_day: site.tier2?.hydraulicKMDay ?? null,
          tier2_specific_capacity: site.tier2?.specificCapacity ?? null,
          tier2_nearest_ves_code: site.tier2?.nearestVes?.code ?? null,
          tier2_nearest_ves_dist_km: site.tier2?.nearestVes?.distKm ?? null,
          tier2_deep_basin_role: site.tier2?.deepBasinRole ?? null,
          tier2_custom_calibrated: site.tier2?.customCalibrated ?? false,
          first_water_strike_m: curve ? curve.wslM : null,
          dry_surface_m: curve ? curve.drySurfaceM : null,
          perched_zone: curve ? curve.perchedZone : null,
          is_confined_aquifer: curve ? curve.isConfined : null,
          ves_anchored: curve ? curve.vesAnchored : false,
          subsurface_layers: curve ? curve.layers : [],
          yield_vs_depth_milestones: curve ? curve.milestones : [],
        },
      });
    }

    if (transect?.samples?.length >= 2) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: transect.samples.map((s) => [s.lng, s.lat]),
        },
        properties: {
          feature_type: 'hydrogeological_transect',
          total_dist_km: transect.totalDistKm,
          sample_count: transect.samples.length,
          start_lat: transect.latA,
          start_lng: transect.lngA,
          end_lat: transect.latB,
          end_lng: transect.lngB,
        },
      });
    }

    return JSON.stringify(
      {
        type: 'FeatureCollection',
        name: 'Somaliland_HydroIntel_Site_Export',
        features,
      },
      null,
      2
    );
  }

  function exportBoreholesCSV(inputBoreholes) {
    const list = Array.isArray(inputBoreholes) && inputBoreholes.length
      ? inputBoreholes
      : boreholes;

    const headers = [
      'code',
      'name',
      'region',
      'wellfield',
      'lat',
      'lng',
      'depth_m',
      'swl_m',
      'yield_m3_hr',
      'yield_m3_day',
      'ec_us_cm',
      'tds_mg_l',
      'aquifer',
      'status',
      'source',
      'year',
    ];

    const lines = [headers.join(',')];
    for (const item of list) {
      const props = item?.properties ? item.properties : item || {};
      const coords = item?.geometry?.coordinates;
      const lat = props.lat ?? (Array.isArray(coords) ? coords[1] : '');
      const lng = props.lng ?? (Array.isArray(coords) ? coords[0] : '');

      const row = [
        props.code,
        props.name,
        props.region,
        props.wellfield,
        lat,
        lng,
        props.depth_m,
        props.swl_m,
        props.yield_m3_hr,
        props.yield_m3_day,
        props.ec_us_cm,
        props.tds_mg_l,
        props.aquifer,
        props.status,
        props.source,
        props.year,
      ].map(escapeCsvField);

      lines.push(row.join(','));
    }

    return lines.join('\r\n');
  }

  function applyCustomBoreholes(customRows) {
    const valid = Array.isArray(customRows)
      ? customRows.filter(
          (r) =>
            Number.isFinite(Number(r?.lat)) &&
            Number.isFinite(Number(r?.lng)) &&
            Number.isFinite(Number(r?.swl_m)) &&
            Number.isFinite(Number(r?.yield_m3_hr)) &&
            Number.isFinite(Number(r?.tds_mg_l))
        )
      : [];

    customBoreholes = valid.map((r, i) => ({
      ...r,
      code: r.code || `FLD-${String(i + 1).padStart(2, '0')}`,
      name: r.name || `Field Borehole ${i + 1}`,
      lat: Number(r.lat),
      lng: Number(r.lng),
      swl_m: Number(r.swl_m),
      depth_m: Number.isFinite(Number(r.depth_m)) ? Number(r.depth_m) : Number(r.swl_m) + 25,
      yield_m3_hr: Number(r.yield_m3_hr),
      tds_mg_l: Number(r.tds_mg_l),
      isCustom: true,
    }));

    if (customBoreholes.length === 0) {
      activeCalibration = null;
      return getLiveCalibrationReport();
    }

    activeCalibration = runLiveKrigingCalibration(
      boreholes,
      customBoreholes,
      gridData,
      sampleBasePoint
    );
    return activeCalibration;
  }

  function clearCustomBoreholes() {
    customBoreholes = [];
    activeCalibration = null;
    return getLiveCalibrationReport();
  }

  function getCustomBoreholes() {
    return customBoreholes.map((bh) => ({ ...bh }));
  }

  function getLiveCalibrationReport() {
    if (activeCalibration) return activeCalibration;
    if (!baselineReportCache) {
      baselineReportCache = runLiveKrigingCalibration(
        boreholes,
        [],
        gridData,
        sampleBasePoint
      );
    }
    return baselineReportCache;
  }

  function getVesStations() {
    return vesStations.map((st) => ({ ...st }));
  }

  function getTier2Meta() {
    return (
      meta.tier2 || {
        magnetic_source: 'NOAA NCEI EMAG2v3 (2-arc-min Crustal Aeromagnetics)',
        ves_station_count: vesStations.length,
        pumping_test_benchmark: 'Geed Deeble T = 2.86–5.18 × 10⁻³ m²/s (247–448 m²/day)',
      }
    );
  }

  return {
    inBounds,
    samplePoint,
    sampleTransect,
    buildSubsurfaceProfile,
    predictYieldAtDepth,
    buildYieldDepthCurve,
    calculateEconomics,
    getRegionalMetrics,
    getExplorationTargets,
    getSeismicContext,
    getValidationMetrics,
    getSwimsSummary,
    applyCustomBoreholes,
    clearCustomBoreholes,
    getCustomBoreholes,
    getLiveCalibrationReport,
    getVesStations,
    getTier2Meta,
    exportSiteGeoJSON,
    exportBoreholesCSV,
  };
}
