/**
 * Somaliland HydroIntel Pro — UI Controller
 * Manages Command Bar search, Region Quick-Jump, Mode & Layer HUDs, Site Dossier, High-DPI 2D Cross-Section Canvas,
 * Solar-Borehole Economics, Accessible Sortable Boreholes Table + Chart.js, Tier-2 Field Lab
 * (VES 1D Sounding, Live Kriging Calibration, Cooper-Jacob 72h Pumping Test), Native Dialog, and Exports.
 */

import {
  SAMPLE_MOWRD_WELLS,
  SAMPLE_VES_CSV,
  parseBoreholeCSV,
  parseVesCSV,
  interpretVesCurve,
  simulatePumpingTest,
} from './tier2-engine.js?v=20261208m11';

const PRESET_TRANSECTS = {
  berbera_hawd: {
    label: 'Berbera → Golis → Hargeisa → Hawd',
    latA: 10.4396,
    lngA: 45.0143,
    latB: 8.85,
    lngB: 44.20,
  },
  west_east: {
    label: 'Borama → Hargeisa → Burao → Erigavo',
    latA: 9.936,
    lngA: 43.182,
    latB: 10.616,
    lngB: 47.368,
  },
  geed_hargeisa: {
    label: 'Geed Deeble → Hargeisa',
    latA: 9.715,
    lngA: 44.085,
    latB: 9.5617,
    lngB: 44.0618,
  },
  nugaal_sool: {
    label: 'Burao → Las Anod → Taleex',
    latA: 9.522,
    lngA: 45.534,
    latB: 9.15,
    lngB: 48.42,
  },
  bosaso_qardho_garowe: {
    label: 'Bosaso → Al Miskat → Qardho → Garowe',
    latA: 11.2842,
    lngA: 49.1816,
    latB: 8.4060,
    lngB: 48.4850,
  },
  galkayo_garowe_eyl: {
    label: 'Galkayo → Burtinle → Garowe → Eyl',
    latA: 6.7697,
    lngA: 47.4308,
    latB: 7.9803,
    lngB: 49.8164,
  },
};

const REGION_JUMPS = {
  hargeisa: { label: 'Hargeisa · Maroodi Jeex', lat: 9.5617, lng: 44.0618, zoom: 10 },
  borama: { label: 'Borama · Awdal', lat: 9.9360, lng: 43.1820, zoom: 10 },
  berbera: { label: 'Berbera · Sahil', lat: 10.4396, lng: 45.0143, zoom: 10 },
  burao: { label: 'Burao · Togdheer', lat: 9.5221, lng: 45.5336, zoom: 10 },
  erigavo: { label: 'Erigavo · Sanaag', lat: 10.6162, lng: 47.3679, zoom: 10 },
  lasanod: { label: 'Las Anod · Sool', lat: 8.4774, lng: 47.3597, zoom: 10 },
  garowe: { label: 'Garowe · Nugaal', lat: 8.4060, lng: 48.4850, zoom: 10 },
  bosaso: { label: 'Bosaso · Bari', lat: 11.2842, lng: 49.1816, zoom: 10 },
  qardho: { label: 'Qardho · Bari', lat: 9.5050, lng: 49.0880, zoom: 10 },
  galkayo: { label: 'Galkayo · Mudug', lat: 6.7697, lng: 47.4308, zoom: 10 },
  eyl: { label: 'Eyl · Nugaal Coast', lat: 7.9803, lng: 49.8164, zoom: 10 },
  iskushuban: { label: 'Iskushuban · Dharoor', lat: 10.2833, lng: 50.2333, zoom: 10 },
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatNum(num, decimals = 0) {
  if (!Number.isFinite(Number(num))) return '--';
  return Number(num).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatUsd(num) {
  if (!Number.isFinite(Number(num))) return '$--';
  return '$' + Math.round(Number(num)).toLocaleString('en-US');
}

function formatCoords(lat, lng) {
  if (!Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) return '--';
  return `${Number(lat).toFixed(4)}°N, ${Number(lng).toFixed(4)}°E`;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function normalizeBoreholes(vectorsData) {
  const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
  return features
    .filter((f) => f?.properties?.feature_type === 'borehole')
    .map((f) => {
      const coords = f.geometry?.coordinates || [];
      return {
        ...f.properties,
        lng: Number(f.properties?.lng ?? coords[0]),
        lat: Number(f.properties?.lat ?? coords[1]),
      };
    })
    .filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));
}

function normalizePlaces(vectorsData) {
  const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
  return features
    .filter((f) => f?.properties?.feature_type === 'place')
    .map((f) => {
      const coords = f.geometry?.coordinates || [];
      return {
        ...f.properties,
        name: f.properties?.name || f.properties?.label || 'Somaliland Location',
        category: f.properties?.category || f.properties?.type || 'District / Wellfield',
        lng: Number(f.properties?.lng ?? coords[0]),
        lat: Number(f.properties?.lat ?? coords[1]),
      };
    })
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
}

function downloadTextFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseCoordinateQuery(query) {
  const cleaned = query
    .replace(/[°NnEe]/g, ' ')
    .replace(/[;|]/g, ',')
    .trim();
  const match = cleaned.match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function getFeasibilityClass(grade) {
  const g = String(grade || '').toLowerCase();
  if (g.includes('high viability') || g.includes('bankable')) return 'badge-high';
  if (g.includes('good') || g.includes('viable')) return 'badge-medium';
  if (g.includes('moderate') || g.includes('seasonal') || g.includes('drought')) return 'badge-marginal';
  return 'badge-low';
}

function getYdReliabilityClass(reliability, status) {
  const rel = String(reliability || '').toLowerCase();
  if (status === 'dry' || rel === 'dry') return 'yd-rel-dry';
  if (
    rel.includes('seasonal') ||
    rel.includes('drought') ||
    status === 'perched' ||
    status === 'vadose' ||
    status === 'confining'
  ) {
    return 'yd-rel-seasonal';
  }
  return 'yd-rel-permanent';
}

function getWhoClass(grade) {
  const g = String(grade || '').toLowerCase();
  if (g.includes('excellent')) return 'who-excellent';
  if (g.includes('good')) return 'who-good';
  if (g.includes('fair')) return 'who-fair';
  return 'who-poor';
}

const SAT_MODES = new Set([
  'sat_targets',
  'sat_lband',
  'sat_sar',
  'sat_moisture',
  'sat_thermal',
  'gwpz',
  'recharge',
  'mag_anomaly',
  'basement_depth',
]);
const ALL_MODES = new Set([
  'depth',
  'yield',
  'compare',
  'gwpz',
  'sat_targets',
  'sat_lband',
  'sat_sar',
  'sat_moisture',
  'sat_thermal',
  'recharge',
  'mag_anomaly',
  'basement_depth',
]);

function getSustainabilityClass(grade) {
  const g = String(grade || '').toLowerCase();
  if (g.includes('overdraft') || g.includes('risk') || g.includes('deficit')) return 'sustain-risk';
  if (g.includes('watch') || g.includes('managed') || g.includes('moderate')) return 'sustain-watch';
  return 'sustain-good';
}

function getSalinityRiskClass(risk) {
  const r = String(risk || '').toLowerCase();
  if (r.includes('elevated') || r.includes('high') || r.includes('brackish')) return 'risk-elevated';
  if (r.includes('moderate') || r.includes('fair')) return 'risk-moderate';
  return 'risk-low';
}

function getTierInfo(yieldHr) {
  const q = Number(yieldHr) || 0;
  if (q >= 40) return { key: 'high', cls: 'tier-high', color: '#10b981', label: '>40' };
  if (q >= 15) return { key: 'med', cls: 'tier-med', color: '#06b6d4', label: '15–40' };
  if (q >= 5) return { key: 'low', cls: 'tier-low', color: '#f59e0b', label: '5–15' };
  return { key: 'poor', cls: 'tier-poor', color: '#f43f5e', label: '<5' };
}

function normalizeFallbackTargets(vectorsData) {
  const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
  return features
    .filter((f) => f?.properties?.feature_type === 'target_zone')
    .map((f) => {
      const coords = f.geometry?.coordinates || [];
      return {
        ...f.properties,
        lng: Number(f.properties?.lng ?? coords[0]),
        lat: Number(f.properties?.lat ?? coords[1]),
      };
    })
    .filter((t) => Number.isFinite(t.lat) && Number.isFinite(t.lng))
    .sort((a, b) => (Number(a.rank) || 99) - (Number(b.rank) || 99));
}

function getFaultMidpoint(faultFeatureOrObj) {
  const rawCoords = faultFeatureOrObj?.geometry?.coordinates || faultFeatureOrObj?.coordinates;
  const coords = Array.isArray(rawCoords) ? rawCoords : null;
  if (coords && coords.length) {
    const flat = Array.isArray(coords[0]?.[0]) ? coords[0] : coords;
    const mid = flat[Math.floor(flat.length / 2)];
    if (Array.isArray(mid) && mid.length >= 2) {
      return { lng: Number(mid[0]), lat: Number(mid[1]) };
    }
  }
  const lat = Number(faultFeatureOrObj?.lat ?? faultFeatureOrObj?.properties?.lat);
  const lng = Number(faultFeatureOrObj?.lng ?? faultFeatureOrObj?.properties?.lng);
  if (Number.isFinite(lat) && Number.isFinite(lng)) return { lat, lng };
  return null;
}

export function createUIController({ gridData, vectorsData, hydroMath, mapEngine }) {
  const places = normalizePlaces(vectorsData);
  const boreholes = normalizeBoreholes(vectorsData);
  const explorationTargets = hydroMath?.getExplorationTargets?.() || normalizeFallbackTargets(vectorsData);
  const seismicContext = hydroMath?.getSeismicContext?.() || {
    satelliteMeta: gridData?.meta?.satellite || null,
    seismicMeta: gridData?.meta?.seismic || null,
    faults: (vectorsData?.features || []).filter((f) => f?.properties?.feature_type === 'seismic_fault'),
    seismicEvents: (vectorsData?.features || []).filter((f) => f?.properties?.feature_type === 'seismic_event'),
  };

  // State
  let currentMode = 'depth';
  let currentSite = null;
  let currentTransect = null;
  let currentEconomics = null;
  let selectedBoreholeCode = null;
  let selectedTargetRank = null;
  let isDrawingTransect = false;
  let activeTab = 'dossier';
  let hasHoverTelemetry = false;

  // Borehole table sort/filter state
  let bhFilterText = '';
  let bhTierFilter = 'all';
  let bhSortKey = 'yield_m3_hr';
  let bhSortDir = 'desc';

  // Cross-section hover & depth scale state
  let transectHoverIdx = -1;
  let transectPlotMeta = null;
  let transectDepthMode = 'shallow'; // 'shallow' | 'deep'

  // Tier-2 Field Lab state
  let activeVesData = null;
  let customBoreholeCount = 0;

  // Chart.js instance
  let bhChart = null;

  // WATEX interactive filter range (0–100)
  let watexFilterMin = 0;
  let watexFilterMax = 100;

  // 3D Elevation & Subsurface Depth state
  let is3dActive = false;
  let last2dMode = 'depth';
  let current3dDrape = 'satellite';
  let current3dContoursEnabled = true;
  let current3dContourInterval = 100;
  let current3dExag = 30;
  let current3dSlice = 0;
  let current3dOpacity = 100;
  let current3dCam = 'all';
  let viewer3d = null;
  let viewer3dPromise = null;
  let currentLegendMode = 'depth';
  let legendFullTitle = 'Static Water Level (SWL)';
  let legendShortTitle = 'SWL Depth';
  let legendCollapsed = window.matchMedia('(max-width: 900px)').matches;
  let userToggled3dPanel = false;
  let focusModeActive = false;
  let savedFocusStates = null;

  // Yield vs. Drill Depth simulator state
  let currentYieldDepthCurve = null;
  let selectedCustomDepthM = null;
  let ydPlotMeta = null;
  let isScrubbingYd = false;

  // Cached DOM references
  const dom = {
    body: document.body,
    commandBar: document.querySelector('.command-bar'),
    drawer: document.getElementById('intel-drawer'),
    btnToggleDrawer: document.getElementById('btn-toggle-drawer'),
    btnFocusMode: document.getElementById('btn-focus-mode'),
    mobilePeekBar: document.getElementById('mobile-peek-bar'),
    mobilePeekLocation: document.getElementById('mobile-peek-location'),
    mobilePeekMetrics: document.getElementById('mobile-peek-metrics'),
    mobileSheetHeader: document.getElementById('mobile-sheet-header'),
    mobileSheetTitle: document.getElementById('mobile-sheet-title'),
    btnMobileDrawerClose: document.getElementById('btn-mobile-drawer-close'),
    tabButtons: [...document.querySelectorAll('.drawer-tab')],
    tabPanels: [...document.querySelectorAll('.tab-panel')],

    // Command bar
    searchCluster: document.getElementById('search-cluster'),
    btnMobileSearch: document.getElementById('btn-mobile-search'),
    searchInput: document.getElementById('site-search'),
    searchClear: document.getElementById('search-clear'),
    searchResults: document.getElementById('search-results'),
    btnMobileMode: document.getElementById('btn-mobile-mode'),
    mobileModeIcon: document.getElementById('mobile-mode-icon'),
    mobileModeLabel: document.getElementById('mobile-mode-label'),
    modeSwitcherNav: document.getElementById('mode-switcher-nav'),
    modeButtons: [...document.querySelectorAll('.mode-btn')],
    satSubmodeCard: document.getElementById('sat-submode-card'),
    submodeButtons: [...document.querySelectorAll('.submode-btn[data-mode]')],
    btnDrawTransect: document.getElementById('btn-draw-transect'),
    btnMethodology: document.getElementById('btn-methodology'),
    btnExport: document.getElementById('btn-export'),
    exportMenu: document.getElementById('export-menu'),
    actionPrint: document.getElementById('action-print-dossier'),
    actionGeojson: document.getElementById('action-export-geojson'),
    actionCsv: document.getElementById('action-export-csv'),
    actionCopyLink: document.getElementById('action-copy-link'),
    mobileToolsDropdown: document.getElementById('mobile-tools-dropdown'),
    btnMobileTools: document.getElementById('btn-mobile-tools'),
    mobileToolsMenu: document.getElementById('mobile-tools-menu'),
    mobileActionControls: document.getElementById('mobile-action-controls'),
    mobileActionTransect: document.getElementById('mobile-action-transect'),
    mobileActionMethodology: document.getElementById('mobile-action-methodology'),
    mobileActionPrint: document.getElementById('mobile-action-print'),
    mobileActionGeojson: document.getElementById('mobile-action-geojson'),
    mobileActionCsv: document.getElementById('mobile-action-csv'),
    mobileActionCopy: document.getElementById('mobile-action-copy'),

    // Map HUDs & 3D Stage
    basemapButtons: [...document.querySelectorAll('.pill-btn[data-basemap]')],
    btnOpen3dView: document.getElementById('btn-open-3d-view'),
    view3dStage: document.getElementById('view-3d-stage'),
    view3dCanvas: document.getElementById('view-3d-canvas'),
    hud3dPanel: document.getElementById('hud-3d-panel'),
    hud3dBody: document.getElementById('hud-3d-body'),
    btn3dTogglePanel: document.getElementById('btn-3d-toggle-panel'),
    btn3dExit: document.getElementById('btn-3d-exit'),
    drape3dButtons: [...document.querySelectorAll('.drape-3d-btn[data-drape]')],
    btn3dContours: document.getElementById('btn-3d-contours'),
    contour3dButtons: [...document.querySelectorAll('.contour-3d-btn[data-interval]')],
    slider3dExag: document.getElementById('slider-3d-exag'),
    val3dExag: document.getElementById('val-3d-exag'),
    slider3dSlice: document.getElementById('slider-3d-slice'),
    val3dSlice: document.getElementById('val-3d-slice'),
    slider3dOpacity: document.getElementById('slider-3d-opacity'),
    val3dOpacity: document.getElementById('val-3d-opacity'),
    layer3dChips: [...document.querySelectorAll('[data-3d-layer]')],
    cam3dButtons: [...document.querySelectorAll('.cam-3d-btn[data-cam3d]')],
    regionJump: document.getElementById('region-jump'),
    layerChips: [...document.querySelectorAll('.layer-chip[data-layer]')],
    opacitySlider: document.getElementById('opacity-slider'),
    opacityValue: document.getElementById('opacity-value'),
    transectHintBanner: document.getElementById('transect-hint-banner'),
    btnCancelTransect: document.getElementById('btn-cancel-transect'),
    legendCard: document.getElementById('legend-card'),
    btnToggleLegend: document.getElementById('btn-toggle-legend'),
    legendMiniSwatch: document.getElementById('legend-mini-swatch'),
    legendMiniBadge: document.getElementById('legend-mini-badge'),
    legendTitle: document.getElementById('legend-title'),
    legendUnit: document.getElementById('legend-unit'),
    legendBars: document.getElementById('legend-bars'),
    telCoords: document.getElementById('tel-coords'),
    telElev: document.getElementById('tel-elev'),
    telSwl: document.getElementById('tel-swl'),
    telYield: document.getElementById('tel-yield'),

    // Site Dossier
    dossierLocation: document.getElementById('dossier-location-name'),
    dossierFeasibility: document.getElementById('dossier-feasibility-badge'),
    dossierCoords: document.getElementById('dossier-coords'),
    dossierElev: document.getElementById('dossier-elev'),
    dossierGwpz: document.getElementById('dossier-gwpz'),
    kpiSwl: document.getElementById('kpi-swl'),
    kpiSwlBand: document.getElementById('kpi-swl-band'),
    kpiSwlMarker: document.getElementById('kpi-swl-marker'),
    kpiSwlRange: document.getElementById('kpi-swl-range'),
    kpiDrill: document.getElementById('kpi-drill'),
    kpiDrillRange: document.getElementById('kpi-drill-range'),
    kpiYieldHr: document.getElementById('kpi-yield-hr'),
    kpiYieldDay: document.getElementById('kpi-yield-day'),
    kpiYieldYear: document.getElementById('kpi-yield-year'),
    kpiStorage: document.getElementById('kpi-storage'),
    kpiStorage500m: document.getElementById('kpi-storage-500m'),
    dossierRecharge: document.getElementById('dossier-recharge'),
    dossierSustainabilityBadge: document.getElementById('dossier-sustainability-badge'),
    dossierKrigingStd: document.getElementById('dossier-kriging-std'),
    dossierMagNt: document.getElementById('dossier-mag-nt'),
    dossierBasement: document.getElementById('dossier-basement'),
    dossierTransmissivity: document.getElementById('dossier-transmissivity'),

    // Yield vs. Drill Depth Simulator
    ydStatusBadge: document.getElementById('yd-status-badge'),
    yieldDepthCanvas: document.getElementById('yield-depth-canvas'),
    ydDepthReadout: document.getElementById('yd-depth-readout'),
    btnYdReset: document.getElementById('btn-yd-reset'),
    btnYdApplyCapex: document.getElementById('btn-yd-apply-capex'),
    ydDepthSlider: document.getElementById('yd-depth-slider'),
    ydStratumStrip: document.getElementById('yd-stratum-strip'),
    ydStratumDot: document.getElementById('yd-stratum-dot'),
    ydStratumName: document.getElementById('yd-stratum-name'),
    ydReliabilityTag: document.getElementById('yd-reliability-tag'),
    ydStratumK: document.getElementById('yd-stratum-k'),
    ydYieldHr: document.getElementById('yd-yield-hr'),
    ydYieldDay: document.getElementById('yd-yield-day'),
    ydPctOpt: document.getElementById('yd-pct-opt'),
    ydWellCost: document.getElementById('yd-well-cost'),
    ydCostDelta: document.getElementById('yd-cost-delta'),
    ydAdvisory: document.getElementById('yd-advisory'),
    dossierWhoBadge: document.getElementById('dossier-who-badge'),
    dossierTds: document.getElementById('dossier-tds'),
    dossierEc: document.getElementById('dossier-ec'),
    salinityIndicator: document.getElementById('salinity-indicator'),
    dossierLithCode: document.getElementById('dossier-lith-code'),
    dossierLithSwatch: document.getElementById('dossier-lith-swatch'),
    dossierLithName: document.getElementById('dossier-lith-name'),
    dossierLithMeta: document.getElementById('dossier-lith-meta'),
    dossierGeophysRec: document.getElementById('dossier-geophys-rec'),
    dossierWatexScore: document.getElementById('dossier-watex-score'),
    dossierSalinityRisk: document.getElementById('dossier-salinity-risk'),
    dossierSatGrade: document.getElementById('dossier-sat-grade'),
    dossierSatMetrics: document.getElementById('dossier-sat-metrics'),
    dossierSatBullets: document.getElementById('dossier-sat-bullets'),
    nearestBhName: document.getElementById('nearest-bh-name'),
    nearestBhMeta: document.getElementById('nearest-bh-meta'),
    nearestBhDist: document.getElementById('nearest-bh-dist'),
    nearestBhSwl: document.getElementById('nearest-bh-swl'),
    nearestBhDepth: document.getElementById('nearest-bh-depth'),
    nearestBhYield: document.getElementById('nearest-bh-yield'),
    nearestBhTds: document.getElementById('nearest-bh-tds'),
    btnFlyNearestBh: document.getElementById('btn-fly-nearest-bh'),
    btnGeneratePdf: document.getElementById('btn-generate-pdf'),

    // Cross-Section
    btnTransectCustom: document.getElementById('btn-transect-custom'),
    presetButtons: [...document.querySelectorAll('.preset-btn[data-preset]')],
    transectDepthButtons: [...document.querySelectorAll('.transect-depth-btn[data-transect-depth]')],
    transectDistBadge: document.getElementById('transect-dist-badge'),
    transectElevSpan: document.getElementById('transect-elev-span'),
    transectMeanSwl: document.getElementById('transect-mean-swl'),
    transectMaxYield: document.getElementById('transect-max-yield'),
    transectCanvas: document.getElementById('transect-canvas'),
    transectHoverReadout: document.getElementById('transect-hover-readout'),
    transectLegend: document.getElementById('transect-legend'),

    // Economics
    econViabilityBadge: document.getElementById('econ-viability-badge'),
    econSiteContext: document.getElementById('econ-site-context'),
    econDepthOverrideRow: document.getElementById('econ-depth-override-row'),
    econDepthOverrideText: document.getElementById('econ-depth-override-text'),
    btnEconDepthReset: document.getElementById('btn-econ-depth-reset'),
    econDemand: document.getElementById('econ-demand'),
    econDemandReadout: document.getElementById('econ-demand-readout'),
    econHours: document.getElementById('econ-hours'),
    econHoursReadout: document.getElementById('econ-hours-readout'),
    econTanker: document.getElementById('econ-tanker'),
    econTankerReadout: document.getElementById('econ-tanker-readout'),
    econWells: document.getElementById('econ-wells'),
    econPower: document.getElementById('econ-power'),
    econPumpKw: document.getElementById('econ-pump-kw'),
    econCapex: document.getElementById('econ-capex'),
    econOm: document.getElementById('econ-om'),
    econLcow: document.getElementById('econ-lcow'),
    econSavings: document.getElementById('econ-savings'),
    econPayback: document.getElementById('econ-payback'),
    segDrill: document.getElementById('seg-drill'),
    segCasing: document.getElementById('seg-casing'),
    segSolar: document.getElementById('seg-solar'),
    segSurvey: document.getElementById('seg-survey'),
    costDrill: document.getElementById('cost-drill'),
    costCasing: document.getElementById('cost-casing'),
    costSolar: document.getElementById('cost-solar'),
    costSurvey: document.getElementById('cost-survey'),

    // Boreholes
    bhFilterInput: document.getElementById('bh-filter-input'),
    bhTierFilter: document.getElementById('bh-tier-filter'),
    bhSortSelect: document.getElementById('bh-sort-select'),
    bhCountPill: document.getElementById('bh-count-pill'),
    bhTableBody: document.getElementById('bh-table-body'),
    bhSortHeaders: [...document.querySelectorAll('.th-sort-btn[data-sort]')],
    bhChartCanvas: document.getElementById('bh-chart'),

    // Sat Scan (Tab 5)
    satProvenancePills: document.getElementById('sat-provenance-pills'),
    loocvMethodBadge: document.getElementById('loocv-method-badge'),
    loocvSwl: document.getElementById('loocv-swl'),
    loocvDrill: document.getElementById('loocv-drill'),
    loocvYield: document.getElementById('loocv-yield'),
    loocvTds: document.getElementById('loocv-tds'),
    loocvFooter: document.getElementById('loocv-footer'),
    satActiveSiteName: document.getElementById('sat-active-site-name'),
    satTargetGradeBadge: document.getElementById('sat-target-grade-badge'),
    satNdvi: document.getElementById('sat-ndvi'),
    satNdmi: document.getElementById('sat-ndmi'),
    satLstAnom: document.getElementById('sat-lst-anom'),
    satLineament: document.getElementById('sat-lineament'),
    satFaultDist: document.getElementById('sat-fault-dist'),
    satScore: document.getElementById('sat-score'),
    wbSustainBadge: document.getElementById('wb-sustain-badge'),
    wbRain: document.getElementById('wb-rain'),
    wbEt: document.getElementById('wb-et'),
    wbSoil: document.getElementById('wb-soil'),
    wbLulc: document.getElementById('wb-lulc'),
    wbRecharge: document.getElementById('wb-recharge'),
    wbSustainRatio: document.getElementById('wb-sustain-ratio'),
    satTargetsCount: document.getElementById('sat-targets-count'),
    satTargetsList: document.getElementById('sat-targets-list'),
    satUsgsSummary: document.getElementById('sat-usgs-summary'),
    satGoslSummary: document.getElementById('sat-gosl-summary'),
    satFaultsList: document.getElementById('sat-faults-list'),

    // Field Lab (Tab 6)
    vesSelect: document.getElementById('ves-select'),
    vesCsvInput: document.getElementById('ves-csv-input'),
    btnVesUpload: document.getElementById('btn-ves-upload'),
    btnVesSample: document.getElementById('btn-ves-sample'),
    btnVesDownload: document.getElementById('btn-ves-download'),
    vesSalinityBadge: document.getElementById('ves-salinity-badge'),
    vesCanvas: document.getElementById('ves-canvas'),
    vesWindowSummary: document.getElementById('ves-window-summary'),
    vesLayersList: document.getElementById('ves-layers-list'),
    bhCsvInput: document.getElementById('bh-csv-input'),
    btnLoadMowrd: document.getElementById('btn-load-mowrd'),
    btnResetMowrd: document.getElementById('btn-reset-mowrd'),
    krigingWellsActive: document.getElementById('kriging-wells-active'),
    liveKrigingStatus: document.getElementById('live-kriging-status'),
    krigingBeforeSwl: document.getElementById('kriging-before-swl'),
    krigingAfterSwl: document.getElementById('kriging-after-swl'),
    krigingBeforeYield: document.getElementById('kriging-before-yield'),
    krigingAfterYield: document.getElementById('kriging-after-yield'),
    krigingBeforeTds: document.getElementById('kriging-before-tds'),
    krigingAfterTds: document.getElementById('kriging-after-tds'),
    pumpStorativity: document.getElementById('pump-storativity'),
    pumpSiteMeta: document.getElementById('pump-site-meta'),
    pumpCanvas: document.getElementById('pump-canvas'),
    pumpDd24h: document.getElementById('pump-dd-24h'),
    pumpDd72h: document.getElementById('pump-dd-72h'),
    pumpSpecCap: document.getElementById('pump-spec-cap'),
    pumpConeRadius: document.getElementById('pump-cone-radius'),

    // Dialog & Toasts
    methodologyDialog: document.getElementById('methodology-dialog'),
    btnCloseMethodology: document.getElementById('btn-close-methodology'),
    btnMethodologyDone: document.getElementById('btn-methodology-done'),
    toastContainer: document.getElementById('toast-container'),

    // Print Dossier
    printLocation: document.getElementById('print-location'),
    printCoords: document.getElementById('print-coords'),
    printFeasibility: document.getElementById('print-feasibility'),
    printSwl: document.getElementById('print-swl'),
    printDrill: document.getElementById('print-drill'),
    printYield: document.getElementById('print-yield'),
    printGwpz: document.getElementById('print-gwpz'),
    printStorage: document.getElementById('print-storage'),
    printStorage500: document.getElementById('print-storage-500'),
    printWq: document.getElementById('print-wq'),
    printLith: document.getElementById('print-lith'),
    printRecharge: document.getElementById('print-recharge'),
    printKrigingSustain: document.getElementById('print-kriging-sustain'),
    printTier2MagBase: document.getElementById('print-tier2-mag-base'),
    printTier2Trans: document.getElementById('print-tier2-trans'),
    printYieldDepthSensitivity: document.getElementById('print-yield-depth-sensitivity'),
    printGeophys: document.getElementById('print-geophys'),
    printBhName: document.getElementById('print-bh-name'),
    printBhDist: document.getElementById('print-bh-dist'),
    printBhDepth: document.getElementById('print-bh-depth'),
    printBhYield: document.getElementById('print-bh-yield'),
    printEconDemand: document.getElementById('print-econ-demand'),
    printEconWells: document.getElementById('print-econ-wells'),
    printEconPower: document.getElementById('print-econ-power'),
    printEconCapex: document.getElementById('print-econ-capex'),
    printEconLcow: document.getElementById('print-econ-lcow'),
    printEconSavings: document.getElementById('print-econ-savings'),
    printEconBreakdown: document.getElementById('print-econ-breakdown'),
    printSatScore: document.getElementById('print-sat-score'),
    printSatSalinity: document.getElementById('print-sat-salinity'),
    printSatTelemetry: document.getElementById('print-sat-telemetry'),
    printSatBullets: document.getElementById('print-sat-bullets'),
  };

  function showToast(message, iconClass = 'fa-circle-check') {
    if (!dom.toastContainer) return;
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `<i class="fa-solid ${escapeHtml(iconClass)}" aria-hidden="true"></i><span>${escapeHtml(message)}</span>`;
    dom.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2600);
  }

  function resolvePlaceName(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return 'Somaliland & Puntland Grid';
    let bestPlace = null;
    let bestDist = Infinity;
    for (const p of places) {
      const d = haversineKm(lat, lng, p.lat, p.lng);
      if (d < bestDist) {
        bestDist = d;
        bestPlace = p;
      }
    }
    if (bestPlace && bestDist <= 6.0) return bestPlace.name;
    if (bestPlace && bestDist <= 22.0) return `Near ${bestPlace.name}`;
    return 'Somaliland & Puntland Basin';
  }

  // =========================================================================
  // 1. Mode UI & Continuous Colorbar Legend
  // =========================================================================

  const LEGEND_META = {
    depth: {
      full: 'Static Water Level (SWL)',
      short: 'SWL Depth',
      swatch: 'linear-gradient(90deg, #06d6a0 0%, #00b4d8 28%, #f59e0b 55%, #8b5cf6 78%, #e11d48 100%)',
    },
    yield: {
      full: 'Sustainable Borehole Yield',
      short: 'Yield m³/d',
      swatch: 'linear-gradient(90deg, #991b1b 0%, #ea580c 25%, #eab308 50%, #06b6d4 76%, #10b981 100%)',
    },
    compare: {
      full: 'Split Compare: Depth vs. Yield',
      short: 'SWL vs Yield',
      swatch: 'linear-gradient(90deg, #06d6a0 0%, #00b4d8 48%, #eab308 52%, #10b981 100%)',
    },
    sat_targets: {
      full: 'WATEX™ Exploration Target Score',
      short: 'WATEX™',
      swatch: 'linear-gradient(90deg, rgba(15,23,42,0.7) 0%, #f59e0b 45%, #06b6d4 65%, #10b981 82%, #fef08a 100%)',
    },
    sat_lband: {
      full: 'ALOS-2 PALSAR L-Band (23.6 cm)',
      short: 'ALOS L-Band',
      swatch: 'linear-gradient(90deg, #0f172a 0%, #334155 25%, #0284c7 55%, #06d6a0 82%, #fde047 100%)',
    },
    sat_sar: {
      full: 'Sentinel-1A SAR Structural Lineaments',
      short: 'Sentinel SAR',
      swatch: 'linear-gradient(90deg, #0f172a 0%, #334155 30%, #6366f1 60%, #c026d3 82%, #f0abfc 100%)',
    },
    sat_moisture: {
      full: 'Dry-Season Moisture Persistence',
      short: 'Moisture',
      swatch: 'linear-gradient(90deg, rgba(120,113,108,0.5) 0%, #d97706 28%, #14b8a6 62%, #10b981 84%, #6ee7b7 100%)',
    },
    sat_thermal: {
      full: 'Detrended Thermal Cooling Anomaly',
      short: 'Thermal ΔT',
      swatch: 'linear-gradient(90deg, #1d4ed8 0%, #06b6d4 28%, rgba(148,163,184,0.45) 50%, #f97316 74%, #dc2626 100%)',
    },
    recharge: {
      full: 'Net Physical Recharge (mm/yr)',
      short: 'Recharge',
      swatch: 'linear-gradient(90deg, #78350f 0%, #d97706 28%, #0ea5e9 62%, #10b981 84%, #6ee7b7 100%)',
    },
    mag_anomaly: {
      full: 'NOAA EMAG2v3 Crustal Magnetic (nT)',
      short: 'Magnetic nT',
      swatch: 'linear-gradient(90deg, #1d4ed8 0%, #0284c7 26%, #14b8a6 50%, #c026d3 78%, #f43f5e 100%)',
    },
    basement_depth: {
      full: 'Depth to Crystalline Basement (m)',
      short: 'Basement m',
      swatch: 'linear-gradient(90deg, #e11d48 0%, #f59e0b 32%, #14b8a6 58%, #0ea5e9 78%, #4f46e5 100%)',
    },
    satellite: {
      full: '3D Satellite & Subsurface Depth',
      short: '3D Satellite',
      swatch: 'linear-gradient(90deg, #10b981 0%, #84cc16 20%, #d97706 45%, #b45309 68%, #94a3b8 85%, #f8fafc 100%)',
    },
    elevation: {
      full: '3D Terrain & Subsurface Depth',
      short: '3D Relief',
      swatch: 'linear-gradient(90deg, #10b981 0%, #84cc16 20%, #d97706 45%, #b45309 68%, #94a3b8 85%, #f8fafc 100%)',
    },
    gwpz: {
      full: 'Groundwater Potential Zone (GWPZ)',
      short: 'GWPZ Index',
      swatch: 'linear-gradient(90deg, #dc2626 0%, #f97316 25%, #facc15 52%, #06b6d4 76%, #10b981 100%)',
    },
  };

  function formatCompactWatexBadge() {
    if (watexFilterMin <= 0 && watexFilterMax >= 100) return '';
    if (watexFilterMax === 100) return `≥ ${watexFilterMin}`;
    if (watexFilterMin === 0) return `≤ ${watexFilterMax}`;
    return `${watexFilterMin}–${watexFilterMax}`;
  }

  function syncLegendTitle() {
    if (dom.legendTitle) {
      dom.legendTitle.textContent = legendCollapsed ? legendShortTitle : legendFullTitle;
    }
    if (dom.legendMiniBadge) {
      const showMiniBadge = currentLegendMode === 'sat_targets' && (watexFilterMin > 0 || watexFilterMax < 100);
      dom.legendMiniBadge.hidden = !showMiniBadge;
      dom.legendMiniBadge.textContent = showMiniBadge ? formatCompactWatexBadge() : '';
    }
  }

  function setLegendOpen(open) {
    legendCollapsed = !open;
    dom.legendCard?.classList.toggle('is-collapsed', legendCollapsed);
    dom.btnToggleLegend?.setAttribute('aria-expanded', String(!legendCollapsed));
    syncLegendTitle();
  }

  function renderLegend(mode) {
    if (!dom.legendBars || !dom.legendTitle || !dom.legendUnit) return;
    currentLegendMode = mode || 'gwpz';
    const meta = LEGEND_META[currentLegendMode] || LEGEND_META.gwpz;
    legendFullTitle = meta.full;
    legendShortTitle = meta.short;
    if (dom.legendMiniSwatch) {
      dom.legendMiniSwatch.style.background = meta.swatch;
    }

    if (mode === 'depth') {
      dom.legendUnit.textContent = 'm below ground';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #06d6a0 0%, #00b4d8 28%, #f59e0b 55%, #8b5cf6 78%, #e11d48 100%);"></div>
          <div class="legend-ticks">
            <span>&lt;25 m</span><span>75 m</span><span>150 m</span><span>&gt;250 m</span>
          </div>
        </div>
      `;
    } else if (mode === 'yield') {
      dom.legendUnit.textContent = 'm³/day (20h pump)';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #991b1b 0%, #ea580c 25%, #eab308 50%, #06b6d4 76%, #10b981 100%);"></div>
          <div class="legend-ticks">
            <span>&lt;40</span><span>40–150</span><span>150–450</span><span>450–1,000</span><span>&gt;1,000</span>
          </div>
        </div>
      `;
    } else if (mode === 'compare') {
      dom.legendUnit.textContent = 'Left SWL | Right Yield';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-dual-label">Left Pane · SWL Depth (m bgl)</div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #06d6a0 0%, #00b4d8 28%, #f59e0b 55%, #8b5cf6 78%, #e11d48 100%);"></div>
          <div class="legend-ticks"><span>&lt;25 m</span><span>75 m</span><span>150 m</span><span>&gt;250 m</span></div>
        </div>
        <div>
          <div class="legend-dual-label">Right Pane · Sustainable Yield (m³/day)</div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #991b1b 0%, #ea580c 25%, #eab308 50%, #06b6d4 76%, #10b981 100%);"></div>
          <div class="legend-ticks"><span>&lt;40</span><span>150</span><span>450</span><span>&gt;1,000</span></div>
        </div>
      `;
    } else if (mode === 'sat_targets') {
      dom.legendUnit.textContent = 'DEM-Corrected Multi-Sensor Index (0–100)';
      const isFiltered = watexFilterMin > 0 || watexFilterMax < 100;
      const badgeLabel = !isFiltered
        ? 'All (0–100)'
        : watexFilterMax === 100
          ? `Filter: ≥ ${watexFilterMin}`
          : watexFilterMin === 0
            ? `Filter: ≤ ${watexFilterMax}`
            : `Filter: ${watexFilterMin}–${watexFilterMax}`;
      const bands = [
        { lo: 0, hi: 45, label: '&lt;45 Low' },
        { lo: 45, hi: 62, label: '45–62' },
        { lo: 62, hi: 76, label: '62–76' },
        { lo: 76, hi: 88, label: '76–88' },
        { lo: 88, hi: 100, label: '&gt;88 Prime' },
      ];
      dom.legendBars.innerHTML = `
        <div class="watex-filter-wrap">
          <div class="legend-filter-row">
            <span id="watex-filter-badge" class="legend-filter-badge${isFiltered ? ' is-filtered' : ''}">${badgeLabel}</span>
            <button type="button" id="watex-filter-reset" class="legend-filter-reset"${isFiltered ? '' : ' hidden'}>Reset</button>
          </div>
          <div class="legend-slider-wrap">
            <div class="legend-gradient-bar" style="background: linear-gradient(90deg, rgba(15,23,42,0.7) 0%, #f59e0b 45%, #06b6d4 65%, #10b981 82%, #fef08a 100%);">
              <div id="watex-mask-left" class="legend-range-mask-left" style="width:${watexFilterMin}%"></div>
              <div id="watex-mask-right" class="legend-range-mask-right" style="width:${100 - watexFilterMax}%"></div>
            </div>
            <input type="range" id="watex-filter-min" class="legend-range-input" min="0" max="100" step="1" value="${watexFilterMin}" aria-label="Minimum WATEX score filter" style="z-index:${watexFilterMin > 85 ? 4 : 2}">
            <input type="range" id="watex-filter-max" class="legend-range-input" min="0" max="100" step="1" value="${watexFilterMax}" aria-label="Maximum WATEX score filter" style="z-index:3">
          </div>
          <div class="legend-ticks">
            ${bands
              .map((b) => {
                const active = isFiltered && watexFilterMin === b.lo && watexFilterMax === b.hi;
                return `<button type="button" class="legend-tick-btn${active ? ' is-active' : ''}" data-range="${b.lo},${b.hi}" aria-pressed="${active}">${b.label}</button>`;
              })
              .join('')}
          </div>
        </div>
      `;

      const minInput = document.getElementById('watex-filter-min');
      const maxInput = document.getElementById('watex-filter-max');
      const resetBtn = document.getElementById('watex-filter-reset');
      const tickBtns = [...dom.legendBars.querySelectorAll('.legend-tick-btn[data-range]')];

      minInput?.addEventListener('input', () => {
        const nextMin = Math.min(Number(minInput.value) || 0, watexFilterMax - 2);
        applyWatexFilter(nextMin, watexFilterMax);
      });
      maxInput?.addEventListener('input', () => {
        const nextMax = Math.max(Number(maxInput.value) || 100, watexFilterMin + 2);
        applyWatexFilter(watexFilterMin, nextMax);
      });
      resetBtn?.addEventListener('click', () => {
        applyWatexFilter(0, 100);
      });
      for (const btn of tickBtns) {
        btn.addEventListener('click', () => {
          const [lo, hi] = (btn.dataset.range || '0,100').split(',').map(Number);
          if (watexFilterMin === lo && watexFilterMax === hi) {
            applyWatexFilter(0, 100);
          } else {
            applyWatexFilter(lo, hi);
          }
        });
      }
    } else if (mode === 'sat_lband') {
      dom.legendUnit.textContent = 'Sub-Sand Radar Return';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #0f172a 0%, #334155 25%, #0284c7 55%, #06d6a0 82%, #fde047 100%);"></div>
          <div class="legend-ticks">
            <span>Low Return</span><span>Fractured</span><span>Sub-Sand Paleochannel</span>
          </div>
        </div>
      `;
    } else if (mode === 'sat_sar') {
      dom.legendUnit.textContent = 'Backscatter & Fracture Density';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #0f172a 0%, #334155 30%, #6366f1 60%, #c026d3 82%, #f0abfc 100%);"></div>
          <div class="legend-ticks">
            <span>Low σ⁰</span><span>Bedrock</span><span>Fractured</span><span>High Lineament</span>
          </div>
        </div>
      `;
    } else if (mode === 'sat_moisture') {
      dom.legendUnit.textContent = 'Landsat-8 NDVI / NDMI';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, rgba(120,113,108,0.5) 0%, #d97706 28%, #14b8a6 62%, #10b981 84%, #6ee7b7 100%);"></div>
          <div class="legend-ticks">
            <span>Arid Soil</span><span>Sparse</span><span>Moist Wadi</span><span>Phreatophyte</span>
          </div>
        </div>
      `;
    } else if (mode === 'sat_thermal') {
      dom.legendUnit.textContent = 'LST ΔT (°C vs. Elevation)';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #1d4ed8 0%, #06b6d4 28%, rgba(148,163,184,0.45) 50%, #f97316 74%, #dc2626 100%);"></div>
          <div class="legend-ticks">
            <span>-4°C Cool</span><span>-2°C</span><span>0°C Neutral</span><span>+2°C</span><span>+4°C Warm</span>
          </div>
        </div>
      `;
    } else if (mode === 'recharge') {
      dom.legendUnit.textContent = 'mm/yr (Water Balance)';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #78350f 0%, #d97706 28%, #0ea5e9 62%, #10b981 84%, #6ee7b7 100%);"></div>
          <div class="legend-ticks">
            <span>&lt;5 Low</span><span>15–35 Mod</span><span>&gt;60 mm/yr</span>
          </div>
        </div>
      `;
    } else if (mode === 'mag_anomaly') {
      dom.legendUnit.textContent = 'nT anomaly';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #1d4ed8 0%, #0284c7 26%, #14b8a6 50%, #c026d3 78%, #f43f5e 100%);"></div>
          <div class="legend-ticks">
            <span>-25 nT Sedimentary Low</span><span>0 nT</span><span>+40 nT Basement High</span>
          </div>
        </div>
      `;
    } else if (mode === 'basement_depth') {
      dom.legendUnit.textContent = 'm below surface';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #e11d48 0%, #f59e0b 32%, #14b8a6 58%, #0ea5e9 78%, #4f46e5 100%);"></div>
          <div class="legend-ticks">
            <span>&lt;200 m</span><span>1,200 m</span><span>&gt;2,500 m Graben</span>
          </div>
        </div>
      `;
    } else if (mode === 'satellite') {
      const contourNote = current3dContoursEnabled ? ` · ${current3dContourInterval}\u00A0m\u00A0Contours` : '';
      dom.legendUnit.textContent = `Esri Imagery + COP-30 DEM${contourNote}`;
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #10b981 0%, #84cc16 20%, #d97706 45%, #b45309 68%, #94a3b8 85%, #f8fafc 100%);"></div>
          <div class="legend-ticks">
            <span>0\u00A0m Coast</span><span>800\u00A0m</span><span>1,600\u00A0m</span><span>2,460\u00A0m Shimbiris</span>
          </div>
        </div>
      `;
    } else if (mode === 'elevation') {
      const contourNote = current3dContoursEnabled ? ` · ${current3dContourInterval}\u00A0m\u00A0Contours` : '';
      dom.legendUnit.textContent = `0\u00A0m Coast — 2,460\u00A0m Shimbiris${contourNote}`;
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #10b981 0%, #84cc16 20%, #d97706 45%, #b45309 68%, #94a3b8 85%, #f8fafc 100%);"></div>
          <div class="legend-ticks">
            <span>0\u00A0m Coast</span><span>800\u00A0m</span><span>1,600\u00A0m</span><span>2,460\u00A0m Shimbiris</span>
          </div>
        </div>
      `;
    } else {
      dom.legendUnit.textContent = 'Composite Index (0–100)';
      dom.legendBars.innerHTML = `
        <div>
          <div class="legend-gradient-bar" style="background: linear-gradient(90deg, #dc2626 0%, #f97316 25%, #facc15 52%, #06b6d4 76%, #10b981 100%);"></div>
          <div class="legend-ticks">
            <span>0–25 Low</span><span>25–50</span><span>50–70 Mod</span><span>70–85 High</span><span>85–100</span>
          </div>
        </div>
      `;
    }

    syncLegendTitle();
  }

  function setLayerChipUI(layerKey, active) {
    const chip = dom.layerChips.find((c) => c.dataset.layer === layerKey);
    if (!chip) return;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  }

  const VALID_3D_DRAPES = new Set(['satellite', 'elevation', 'swl', 'yield', 'watex']);
  const VALID_3D_CONTOUR_INTERVALS = new Set([50, 100, 200, 500]);
  const VALID_3D_CAMS = new Set(['all', 'hargeisa', 'erigavo', 'bosaso', 'dharoor', 'garowe']);

  function sync3dDrape(drape) {
    const next = VALID_3D_DRAPES.has(drape) ? drape : 'satellite';
    current3dDrape = next;
    for (const b of dom.drape3dButtons) {
      const active = b.dataset.drape === next;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    viewer3d?.setSurfaceDrape?.(next);
    if (is3dActive) renderLegend(legendModeFor3dDrape(next));
  }

  function sync3dContours(enabled) {
    current3dContoursEnabled = Boolean(enabled);
    if (dom.btn3dContours) {
      dom.btn3dContours.classList.toggle('is-active', current3dContoursEnabled);
      dom.btn3dContours.setAttribute('aria-pressed', String(current3dContoursEnabled));
    }
    viewer3d?.setContoursEnabled?.(current3dContoursEnabled);
    if (is3dActive) renderLegend(legendModeFor3dDrape(current3dDrape));
  }

  function sync3dContourInterval(interval) {
    const parsed = Number(interval);
    const next = VALID_3D_CONTOUR_INTERVALS.has(parsed) ? parsed : 100;
    current3dContourInterval = next;
    for (const b of dom.contour3dButtons) {
      const active = Number(b.dataset.interval) === next;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    viewer3d?.setContourInterval?.(next);
    if (is3dActive) renderLegend(legendModeFor3dDrape(current3dDrape));
  }

  function sync3dExag(exag) {
    const parsed = Number(exag);
    const next = clamp(Number.isFinite(parsed) ? Math.round(parsed) : 30, 5, 75);
    current3dExag = next;
    if (dom.slider3dExag) dom.slider3dExag.value = String(next);
    if (dom.val3dExag) dom.val3dExag.textContent = `${next}×`;
    viewer3d?.setExaggeration?.(next);
  }

  function sync3dSlice(pct) {
    const parsed = Number(pct);
    const next = clamp(Number.isFinite(parsed) ? Math.round(parsed) : 0, 0, 85);
    current3dSlice = next;
    if (dom.slider3dSlice) dom.slider3dSlice.value = String(next);
    if (dom.val3dSlice) dom.val3dSlice.textContent = next <= 0 ? 'Off' : `${next}% S→N`;
    viewer3d?.setCutawaySlice?.(next);
  }

  function sync3dOpacity(pct) {
    const parsed = Number(pct);
    const normalized = Number.isFinite(parsed)
      ? (parsed > 0 && parsed <= 1 ? Math.round(parsed * 100) : Math.round(parsed))
      : 100;
    const next = clamp(normalized, 20, 100);
    current3dOpacity = next;
    if (dom.slider3dOpacity) dom.slider3dOpacity.value = String(next);
    if (dom.val3dOpacity) dom.val3dOpacity.textContent = next >= 100 ? 'Solid' : `${next}%`;
    viewer3d?.setTerrainOpacity?.(next / 100);
  }

  function sync3dGmapsCities(enabled) {
    if (typeof enabled !== 'boolean') return;
    const chip = dom.layer3dChips.find((c) => c.dataset['3dLayer'] === 'gmapsCities');
    if (chip) {
      chip.classList.toggle('is-active', enabled);
      chip.setAttribute('aria-pressed', String(enabled));
    }
    viewer3d?.setLayerVisibility?.('gmapsCities', enabled);
  }

  function sync3dCam(key, immediate = false) {
    const next = VALID_3D_CAMS.has(key) ? key : 'all';
    current3dCam = next;
    for (const b of dom.cam3dButtons) {
      const active = b.dataset.cam3d === next;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    }
    viewer3d?.focusPreset?.(next, immediate);
  }

  function syncWatexFilterLegendUI() {
    const minInput = document.getElementById('watex-filter-min');
    const maxInput = document.getElementById('watex-filter-max');
    const maskLeft = document.getElementById('watex-mask-left');
    const maskRight = document.getElementById('watex-mask-right');
    const badge = document.getElementById('watex-filter-badge');
    const resetBtn = document.getElementById('watex-filter-reset');
    const isFiltered = watexFilterMin > 0 || watexFilterMax < 100;

    if (minInput) {
      minInput.value = String(watexFilterMin);
      minInput.style.zIndex = watexFilterMin > 85 ? '4' : '2';
    }
    if (maxInput) {
      maxInput.value = String(watexFilterMax);
    }
    if (maskLeft) maskLeft.style.width = `${watexFilterMin}%`;
    if (maskRight) maskRight.style.width = `${100 - watexFilterMax}%`;
    if (badge) {
      badge.classList.toggle('is-filtered', isFiltered);
      badge.textContent = !isFiltered
        ? 'All (0–100)'
        : watexFilterMax === 100
          ? `Filter: ≥ ${watexFilterMin}`
          : watexFilterMin === 0
            ? `Filter: ≤ ${watexFilterMax}`
            : `Filter: ${watexFilterMin}–${watexFilterMax}`;
    }
    if (resetBtn) resetBtn.hidden = !isFiltered;
    syncLegendTitle();

    if (dom.legendBars) {
      const tickBtns = dom.legendBars.querySelectorAll('.legend-tick-btn[data-range]');
      for (const btn of tickBtns) {
        const [lo, hi] = (btn.dataset.range || '0,100').split(',').map(Number);
        const active = isFiltered && watexFilterMin === lo && watexFilterMax === hi;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      }
    }
  }

  function applyWatexFilter(minVal = 0, maxVal = 100) {
    let lo = Math.round(Number(minVal));
    let hi = Math.round(Number(maxVal));
    if (!Number.isFinite(lo)) lo = 0;
    if (!Number.isFinite(hi)) hi = 100;
    lo = Math.max(0, Math.min(100, lo));
    hi = Math.max(0, Math.min(100, hi));
    if (lo > hi) {
      const tmp = lo;
      lo = hi;
      hi = tmp;
    }
    watexFilterMin = lo;
    watexFilterMax = hi;

    syncWatexFilterLegendUI();
    mapEngine?.setWatexFilter?.(watexFilterMin, watexFilterMax);
    viewer3d?.setWatexFilter?.(watexFilterMin, watexFilterMax);
  }

  async function ensure3DViewer() {
    if (viewer3d) return viewer3d;
    if (!viewer3dPromise) {
      viewer3dPromise = import('./elevation-3d.js?v=20261208m11')
        .then((mod) => {
          viewer3d = mod.createElevation3DViewer(dom.view3dCanvas, gridData, vectorsData, {
            onSelectPoint(lat, lng) {
              mapEngine?.selectPoint?.(lat, lng);
              if (window.matchMedia('(max-width: 900px)').matches) {
                setDrawerOpen(false);
              }
            },
            onHoverPoint(pt) {
              if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) return;
              const sampled = hydroMath?.samplePoint ? hydroMath.samplePoint(pt.lat, pt.lng) : null;
              const inBounds = pt.inBounds === false ? false : Boolean(sampled?.inBounds || pt.inBounds);
              updateHoverTelemetry({
                lat: pt.lat,
                lng: pt.lng,
                inBounds,
                outsideReason: sampled?.outsideReason || 'Outside Territory',
                elev: Number.isFinite(pt.elevM) ? pt.elevM : sampled?.elev,
                swl: sampled?.inBounds ? sampled.swl : null,
                yieldDay: sampled?.inBounds ? sampled.yieldDay : null,
              });
            },
          });
          window.__hydro3d = viewer3d;
          viewer3d?.setSurfaceDrape?.(current3dDrape);
          viewer3d?.setWatexFilter?.(watexFilterMin, watexFilterMax);
          viewer3d?.setContoursEnabled?.(current3dContoursEnabled);
          viewer3d?.setContourInterval?.(current3dContourInterval);
          viewer3d?.setExaggeration?.(current3dExag);
          viewer3d?.setCutawaySlice?.(current3dSlice);
          viewer3d?.setTerrainOpacity?.(current3dOpacity / 100);
          for (const chip of dom.layer3dChips) {
            viewer3d?.setLayerVisibility?.(
              chip.dataset['3dLayer'],
              chip.classList.contains('is-active')
            );
          }
          return viewer3d;
        })
        .catch((err) => {
          viewer3dPromise = null;
          console.error('[HydroIntel] Failed to initialize 3D viewer:', err);
          showToast('3D WebGL view unavailable in this browser', 'fa-triangle-exclamation');
          return null;
        });
    }
    return viewer3dPromise;
  }

  const MOBILE_MODE_META = {
    depth: { label: 'Depth', icon: 'fa-arrow-down-short-wide' },
    yield: { label: 'Quantity', icon: 'fa-droplet' },
    compare: { label: 'Compare', icon: 'fa-table-columns' },
    sat_targets: { label: 'Satellite', icon: 'fa-satellite' },
    elevation_3d: { label: '3D Depth', icon: 'fa-cube' },
  };

  function syncMobileModeTrigger() {
    const activeKey = is3dActive
      ? 'elevation_3d'
      : SAT_MODES.has(currentMode)
        ? 'sat_targets'
        : currentMode;
    const meta = MOBILE_MODE_META[activeKey] || MOBILE_MODE_META.depth;
    if (dom.mobileModeLabel) dom.mobileModeLabel.textContent = meta.label;
    if (dom.mobileModeIcon) {
      dom.mobileModeIcon.className = `fa-solid ${meta.icon}`;
    }
  }

  function sync3dButtonsUI() {
    for (const btn of dom.modeButtons) {
      const isMatch = is3dActive
        ? btn.dataset.mode === 'elevation_3d'
        : btn.dataset.mode === (SAT_MODES.has(currentMode) ? 'sat_targets' : currentMode);
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    }
    if (dom.btnOpen3dView) {
      dom.btnOpen3dView.classList.toggle('is-active', is3dActive);
      dom.btnOpen3dView.setAttribute('aria-pressed', String(is3dActive));
    }
    syncMobileModeTrigger();
  }

  function set3dPanelOpen(open) {
    const isOpen = Boolean(open);
    if (dom.hud3dBody) dom.hud3dBody.hidden = !isOpen;
    dom.hud3dPanel?.classList.toggle('is-collapsed', !isOpen);
    dom.btn3dTogglePanel?.setAttribute('aria-expanded', String(isOpen));
  }

  function legendModeFor3dDrape(drape) {
    if (drape === 'satellite') return 'satellite';
    if (drape === 'swl') return 'depth';
    if (drape === 'yield') return 'yield';
    if (drape === 'watex') return 'sat_targets';
    return 'elevation';
  }

  function sync3dParams(params = {}, immediateCam = false) {
    if (params.drape) sync3dDrape(params.drape);
    if (params.contours !== null && params.contours !== undefined) sync3dContours(params.contours);
    if (params.interval !== null && params.interval !== undefined) sync3dContourInterval(params.interval);
    if (params.exag !== null && params.exag !== undefined) sync3dExag(params.exag);
    if (params.opacity !== null && params.opacity !== undefined) sync3dOpacity(params.opacity);
    if (params.slice !== null && params.slice !== undefined) sync3dSlice(params.slice);
    if (typeof params.gmaps === 'boolean') sync3dGmapsCities(params.gmaps);
    if (params.cam) {
      sync3dCam(params.cam, immediateCam);
    } else if (Number.isFinite(params.lat) && Number.isFinite(params.lng) && viewer3d) {
      const dist = Number.isFinite(params.dist) ? params.dist : 18;
      viewer3d.focusLatLng?.(params.lat, params.lng, dist, immediateCam);
    }
  }

  async function apply3DParams(params = {}) {
    sync3dParams(params, true);

    if (!is3dActive) {
      await set3DMode(true);
    }
    const v = await ensure3DViewer();
    if (!v || !is3dActive) return;
    v.setVisible(true);
    await v.whenReady?.();
    if (!is3dActive) return;

    sync3dParams(params, true);
    if (typeof params.gmaps === 'boolean') {
      v.setLayerVisibility?.('gmapsCities', params.gmaps);
    }
    if (params.wmin !== null && params.wmin !== undefined || params.wmax !== null && params.wmax !== undefined) {
      applyWatexFilter(params.wmin ?? 0, params.wmax ?? 100);
    } else {
      v.setWatexFilter?.(watexFilterMin, watexFilterMax);
    }
  }

  async function set3DMode(active) {
    const want3d = Boolean(active);
    if (!want3d) {
      is3dActive = false;
      if (dom.view3dStage) dom.view3dStage.hidden = true;
      dom.body.classList.remove('mode-3d-active');
      viewer3d?.setVisible(false);
      sync3dButtonsUI();
      renderLegend(currentMode);
      return;
    }

    is3dActive = true;
    dom.body.classList.add('mode-3d-active');
    if (dom.view3dStage) dom.view3dStage.hidden = false;
    sync3dButtonsUI();
    renderLegend(legendModeFor3dDrape(current3dDrape));

    // Keep 3D controls collapsed into a compact corner pill by default on both desktop & mobile
    if (!userToggled3dPanel) {
      set3dPanelOpen(false);
    }

    const v = await ensure3DViewer();
    if (!v || !is3dActive) return;
    v.setVisible(true);
    if (currentSite?.inBounds) {
      v.selectPointMarker(currentSite.lat, currentSite.lng);
    }
  }

  function setModeUI(mode) {
    if (mode === 'elevation_3d') {
      set3DMode(true);
      return;
    }
    if (is3dActive) {
      set3DMode(false);
    }
    const valid = ALL_MODES.has(mode) ? mode : 'depth';
    currentMode = valid;
    last2dMode = valid;
    const isSatMode = SAT_MODES.has(valid);

    sync3dButtonsUI();

    for (const btn of dom.submodeButtons) {
      const isMatch = btn.dataset.mode === valid;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    }

    if (valid === 'sat_sar') {
      setLayerChipUI('lineaments', true);
      mapEngine?.setLayerVisibility?.('lineaments', true);
    }

    renderLegend(valid);
  }

  // =========================================================================
  // 2. Drawer Collapse & Tabs
  // =========================================================================

  function setDrawerOpen(open) {
    if (!dom.drawer) return;
    const isOpen = Boolean(open);
    dom.drawer.classList.toggle('is-collapsed', !isOpen);
    dom.body.classList.toggle('drawer-collapsed', !isOpen);
    dom.btnToggleDrawer?.setAttribute('aria-expanded', String(isOpen));
    dom.mobilePeekBar?.setAttribute('aria-expanded', String(isOpen));
  }

  function setActiveTab(tab) {
    const target = ['dossier', 'transect', 'economics', 'boreholes', 'satellite', 'tier2', 'controls'].includes(tab)
      ? tab
      : 'dossier';
    activeTab = target;
    setDrawerOpen(true);

    for (const btn of dom.tabButtons) {
      const active = btn.dataset.tab === target;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    }

    for (const panel of dom.tabPanels) {
      const active = panel.id === `panel-${target}`;
      panel.classList.toggle('is-active', active);
      panel.hidden = !active;
    }

    if (target === 'dossier' && currentYieldDepthCurve) {
      requestAnimationFrame(() => drawYieldDepthCanvas());
    }
    if (target === 'transect' && currentTransect) {
      requestAnimationFrame(() => drawTransectCanvas(currentTransect));
    }
    if (target === 'boreholes') {
      requestAnimationFrame(() => renderBoreholeChart());
    }
    if (target === 'tier2') {
      requestAnimationFrame(() => {
        drawVesCanvas();
        drawPumpCanvas();
      });
    }
  }

  // =========================================================================
  // 3. Site Dossier & Economics
  // =========================================================================

  function resolveSiteSatData(site) {
    const sat = site?.sat;
    if (sat && typeof sat === 'object') return sat;
    const tds = Number(site?.tds);
    const salinityRisk = Number.isFinite(tds)
      ? tds < 700
        ? 'Low'
        : tds <= 1200
          ? 'Moderate'
          : 'Elevated'
      : 'Moderate';
    return {
      ndvi: null,
      ndmi: null,
      lstC: null,
      lstAnomC: null,
      sarVv: null,
      lineamentDensity: null,
      faultDistKm: null,
      targetScore: site?.gwpz ?? null,
      targetGrade: site?.gwpz >= 80 ? 'Prime WATEX Target' : site?.gwpz >= 65 ? 'High Satellite Potential' : 'Moderate Signal',
      salinityRisk,
      evidenceBullets: [
        'Multi-sensor satellite telemetry loading from WATEX fusion grids.',
        'Ground VES/TEM soundings and salinity verification recommended prior to drilling (Lotikipi protocol).',
      ],
    };
  }

  function updatePrintDossier() {
    if (!currentSite || !currentSite.inBounds) return;
    const locName = resolvePlaceName(currentSite.lat, currentSite.lng);
    const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

    if (dom.printLocation) dom.printLocation.textContent = locName;
    if (dom.printCoords) {
      dom.printCoords.textContent = `Coordinates: ${formatCoords(currentSite.lat, currentSite.lng)} | Elevation: ${formatNum(currentSite.elev, 1)} m asl | Generated: ${nowStr}`;
    }
    if (dom.printFeasibility) dom.printFeasibility.textContent = currentSite.feasibilityGrade;
    if (dom.printSwl) {
      dom.printSwl.textContent = `${formatNum(currentSite.swl, 1)} m bgl (P10–P90: ${formatNum(currentSite.swlP10, 1)}–${formatNum(currentSite.swlP90, 1)} m)`;
    }
    if (dom.printDrill) {
      dom.printDrill.textContent = `${formatNum(currentSite.drillDepth)} m (P10–P90: ${formatNum(currentSite.drillP10)}–${formatNum(currentSite.drillP90)} m)`;
    }
    if (dom.printYield) {
      dom.printYield.textContent = `${formatNum(currentSite.yieldHr, 1)} m³/hr | ${formatNum(currentSite.yieldDay)} m³/day`;
    }
    if (dom.printGwpz) {
      dom.printGwpz.textContent = `${currentSite.gwpz}/100 (${currentSite.gwpzLabel})`;
    }
    if (dom.printStorage) {
      dom.printStorage.textContent = `${formatNum(currentSite.storageM3Km2, 1)} ×10³ m³/km²`;
    }
    if (dom.printStorage500) {
      dom.printStorage500.textContent = `${formatNum(currentSite.storage500mRadiusM3)} m³`;
    }
    if (dom.printWq) {
      dom.printWq.textContent = `TDS ${formatNum(currentSite.tds)} mg/L | EC ${formatNum(currentSite.ec)} µS/cm (${currentSite.whoGrade})`;
    }
    if (dom.printLith) {
      dom.printLith.textContent = `${currentSite.lithology?.code || '--'} — ${currentSite.lithology?.name || '--'}`;
    }
    const t1 = currentSite.tier1 || null;
    if (dom.printRecharge) {
      dom.printRecharge.textContent = t1 && Number.isFinite(Number(t1.rechargeMmYr))
        ? `${formatNum(t1.rechargeMmYr, 1)} mm/yr (${formatNum(t1.rechargeM3Km2Yr)} m³/yr·km²)`
        : '--';
    }
    if (dom.printKrigingSustain) {
      const stdTxt = t1 && Number.isFinite(Number(t1.krigingStdM)) ? `±${formatNum(t1.krigingStdM, 1)} m` : '±-- m';
      const ratioTxt = t1 && Number.isFinite(Number(t1.sustainabilityRatio)) ? `${formatNum(t1.sustainabilityRatio, 2)}×` : '--';
      const gradeTxt = t1?.sustainabilityGrade || '--';
      dom.printKrigingSustain.textContent = `${gradeTxt} (${ratioTxt}) · Kriging ${stdTxt}`;
    }
    const t2 = currentSite.tier2 || null;
    if (dom.printTier2MagBase) {
      if (t2 && (Number.isFinite(Number(t2.magNt)) || Number.isFinite(Number(t2.basementDepthM)))) {
        const magStr = Number.isFinite(Number(t2.magNt))
          ? `${Number(t2.magNt) > 0 ? '+' : ''}${formatNum(t2.magNt, 1)} nT`
          : '-- nT';
        const baseStr = Number.isFinite(Number(t2.basementDepthM))
          ? `${formatNum(t2.basementDepthM)} m`
          : '-- m';
        dom.printTier2MagBase.textContent = `EMAG2 ${magStr} · Basement ${baseStr}`;
      } else {
        dom.printTier2MagBase.textContent = '--';
      }
    }
    if (dom.printTier2Trans) {
      if (t2 && Number.isFinite(Number(t2.transmissivityM2Day))) {
        const kStr = Number.isFinite(Number(t2.hydraulicKMDay)) ? ` · K = ${formatNum(t2.hydraulicKMDay, 2)} m/d` : '';
        dom.printTier2Trans.textContent = `T = ${formatNum(t2.transmissivityM2Day, 1)} m²/day${kStr}`;
      } else {
        dom.printTier2Trans.textContent = '--';
      }
    }
    if (dom.printYieldDepthSensitivity) {
      const milestones =
        currentYieldDepthCurve?.milestones ||
        hydroMath?.buildYieldDepthCurve?.(currentSite, 88)?.milestones ||
        [];
      if (milestones.length) {
        const labels = ['~50% Sat', '~75% Sat', '100% Rec', '+25% Deep'];
        dom.printYieldDepthSensitivity.textContent = milestones
          .map(
            (m, idx) =>
              `${labels[idx] || `${formatNum(m.pctOfRecommended)}%`} (${formatNum(m.depthM)} m): ${formatNum(m.yieldHr, 1)} m³/hr · ${formatUsd(m.estWellCostUsd)}`
          )
          .join(' | ');
      } else {
        dom.printYieldDepthSensitivity.textContent = '--';
      }
    }
    if (dom.printGeophys) {
      dom.printGeophys.textContent = currentSite.surveyRecommendation || '--';
    }

    const nb = currentSite.nearestBorehole;
    if (nb) {
      if (dom.printBhName) dom.printBhName.textContent = `${nb.code} — ${nb.name}`;
      if (dom.printBhDist) dom.printBhDist.textContent = `${formatNum(nb.distKm, 2)} km`;
      if (dom.printBhDepth) dom.printBhDepth.textContent = `SWL ${formatNum(nb.swl_m, 1)} m / Depth ${formatNum(nb.depth_m)} m`;
      if (dom.printBhYield) dom.printBhYield.textContent = `${formatNum(nb.yield_m3_hr, 1)} m³/hr (${formatNum(nb.yield_m3_day)} m³/day) · TDS ${formatNum(nb.tds_mg_l)} mg/L`;
    }

    if (currentEconomics) {
      const demand = Number(dom.econDemand?.value) || 500;
      const hours = Number(dom.econHours?.value) || 10;
      if (dom.printEconDemand) dom.printEconDemand.textContent = `${formatNum(demand)} m³/day (${hours} hrs/day solar)`;
      if (currentEconomics.isDry) {
        if (dom.printEconWells) dom.printEconWells.textContent = `0 (Dry @ ${currentEconomics.targetDepthM} m)`;
        if (dom.printEconPower) dom.printEconPower.textContent = `0.00 kW pump · 0.00 kWp PV (Dry)`;
        if (dom.printEconCapex) dom.printEconCapex.textContent = `${formatUsd(currentEconomics.totalCapexUsd)} (Sunk dry-hole cost)`;
        if (dom.printEconLcow) dom.printEconLcow.textContent = `N/A (${currentEconomics.viabilityLabel})`;
        if (dom.printEconSavings) dom.printEconSavings.textContent = `$0/yr · Payback N/A`;
      } else {
        if (dom.printEconWells) dom.printEconWells.textContent = `${currentEconomics.wellsNeeded} borehole(s) @ ${currentEconomics.targetDepthM} m`;
        if (dom.printEconPower) dom.printEconPower.textContent = `${formatNum(currentEconomics.pumpKw, 2)} kW pump · ${formatNum(currentEconomics.solarKwp, 2)} kWp PV (TDH ${currentEconomics.tdhM} m)`;
        if (dom.printEconCapex) dom.printEconCapex.textContent = `${formatUsd(currentEconomics.totalCapexUsd)} (O&M ${formatUsd(currentEconomics.annualOmUsd)}/yr)`;
        if (dom.printEconLcow) dom.printEconLcow.textContent = `$${formatNum(currentEconomics.lcowPerM3, 2)} / m³ (${currentEconomics.viabilityLabel})`;
        if (dom.printEconSavings) {
          const pb = currentEconomics.paybackMonths >= 999 ? 'N/A' : `${currentEconomics.paybackMonths} months`;
          dom.printEconSavings.textContent = `${formatUsd(currentEconomics.annualTankerSavingsUsd)}/yr · Payback ${pb}`;
        }
      }
      if (dom.printEconBreakdown) {
        dom.printEconBreakdown.textContent = `Drilling ${formatUsd(currentEconomics.drillingCostUsd)} | Casing ${formatUsd(currentEconomics.casingCostUsd)} | Pump & Solar ${formatUsd(currentEconomics.pumpSolarCostUsd)} | Survey & Test ${formatUsd(currentEconomics.surveyCostUsd)}`;
      }
    }

    const sat = resolveSiteSatData(currentSite);
    if (dom.printSatScore) {
      dom.printSatScore.textContent = sat.targetScore !== null && sat.targetScore !== undefined
        ? `${formatNum(sat.targetScore)}/100 (${sat.targetGrade || '--'})`
        : '--';
    }
    if (dom.printSatSalinity) {
      dom.printSatSalinity.textContent = `${sat.salinityRisk || 'Moderate'} Risk (TDS ~${formatNum(currentSite.tds)} mg/L)`;
    }
    if (dom.printSatTelemetry) {
      const lstTxt = Number.isFinite(Number(sat.lstAnomC))
        ? `${Number(sat.lstAnomC) > 0 ? '+' : ''}${formatNum(sat.lstAnomC, 2)}°C`
        : '--';
      dom.printSatTelemetry.textContent = `NDVI ${formatNum(sat.ndvi, 3)} | NDMI ${formatNum(sat.ndmi, 3)} | LST ΔT ${lstTxt} | SAR Lineament ${formatNum(sat.lineamentDensity)}/100 | Fault Dist ${formatNum(sat.faultDistKm, 2)} km`;
    }
    if (dom.printSatBullets) {
      const bullets = Array.isArray(sat.evidenceBullets) && sat.evidenceBullets.length
        ? sat.evidenceBullets.join(' · ')
        : '--';
      dom.printSatBullets.textContent = bullets;
    }
  }

  function formatYdDepthLabel(depthM) {
    const val = Math.round((Number(depthM) || 0) * 10) / 10;
    return Number.isInteger(val) ? String(val) : val.toFixed(1);
  }

  function getContrastInkColor(hexColor) {
    const hex = String(hexColor || '').replace('#', '').trim();
    if (!/^[0-9a-f]{6}$/i.test(hex)) return '#f8fafc';
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.58 ? '#060a14' : '#f8fafc';
  }

  function drawYdPill(ctx, text, centerX, centerY, opts) {
    const {
      bg = 'rgba(15, 23, 42, 0.92)',
      border = 'rgba(148, 163, 184, 0.5)',
      color = '#f8fafc',
      minX = 0,
      maxX = 320,
      minY = 0,
      maxY = 200,
    } = opts || {};
    ctx.save();
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    const textW = ctx.measureText(text).width;
    const pillW = Math.ceil(textW + 10);
    const pillH = 16;
    const x = clamp(centerX - pillW / 2, minX, Math.max(minX, maxX - pillW));
    const y = clamp(centerY - pillH / 2, minY, Math.max(minY, maxY - pillH));

    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, pillW, pillH, 4);
    } else {
      ctx.rect(x, y, pillW, pillH);
    }
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + pillW / 2, y + pillH / 2 + 0.5);
    ctx.restore();
    return { x, y, w: pillW, h: pillH };
  }

  function drawYieldDepthCanvas() {
    const canvas = dom.yieldDepthCanvas;
    const curve = currentYieldDepthCurve;
    if (!canvas || !curve?.points?.length || !currentSite?.inBounds) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width > 40 ? rect.width : 330;
    const cssHeight = rect.height > 40 ? rect.height : 238;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { top: 24, right: 20, bottom: 52, left: 46 };
    const plotW = Math.max(40, cssWidth - pad.left - pad.right);
    const plotH = Math.max(40, cssHeight - pad.top - pad.bottom);

    const maxDepth = Math.max(20, Number(curve.maxDepthM) || 300);
    const maxY = Math.max(2, (Number(curve.maxYieldHr) || 10) * 1.12);

    const xOf = (d) => pad.left + (clamp(d, 0, maxDepth) / maxDepth) * plotW;
    const yOf = (y) => pad.top + plotH - (clamp(y, 0, maxY) / maxY) * plotH;

    ydPlotMeta = { pad, plotW, plotH, maxDepth, maxY };

    // Dark plot background
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    const swlM = Number(curve.swlM) || 0;
    const wslM = Number.isFinite(Number(curve.wslM)) ? Math.max(swlM, Number(curve.wslM)) : swlM;
    const drySurfaceM = Number.isFinite(Number(curve.drySurfaceM))
      ? clamp(Number(curve.drySurfaceM), 0, swlM)
      : 0;
    const perchedZone = curve.perchedZone || null;
    const hasPerched = Boolean(
      perchedZone?.hasPerched && Number(perchedZone.bottomM) > drySurfaceM
    );
    const perchedBaseM = hasPerched
      ? clamp(Number(perchedZone.bottomM), drySurfaceM, swlM)
      : drySurfaceM;
    const hasCaprock = Boolean(curve.isConfined && wslM > swlM + 2);
    const xDryEnd = xOf(drySurfaceM);
    const xPerchedEnd = xOf(perchedBaseM);
    const xSwl = xOf(swlM);
    const xWsl = xOf(wslM);
    const layers = Array.isArray(curve.layers) ? curve.layers : [];

    // Subtle translucent vertical background bands inside main plot for deep subsurface strata
    for (const layer of layers) {
      const lx0 = xOf(layer.topM);
      const lx1 = xOf(layer.bottomM);
      const lw = lx1 - lx0;
      if (lw <= 0.4) continue;
      if (layer.isProductive && layer.topM >= wslM - 0.1) {
        ctx.save();
        ctx.globalAlpha = 0.08;
        ctx.fillStyle = layer.color || '#38bdf8';
        ctx.fillRect(lx0, pad.top, lw, plotH);
        ctx.restore();
      }
      if (layer.topM > 0 && layer.topM < maxDepth) {
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx0, pad.top);
        ctx.lineTo(lx0, pad.top + plotH);
        ctx.stroke();
        ctx.restore();
      }
    }

    // [0, drySurfaceM]: Dry surface crust tint
    const dryW = Math.max(0, xDryEnd - pad.left);
    if (dryW > 1) {
      ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
      ctx.fillRect(pad.left, pad.top, dryW, plotH);
      if (dryW >= 24) {
        ctx.save();
        ctx.font = '600 9.5px "Inter", sans-serif';
        ctx.fillStyle = 'rgba(253, 164, 175, 0.75)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Dry', pad.left + dryW / 2, pad.top + plotH * 0.55);
        ctx.restore();
      }
    }

    // [drySurfaceM, perchedBaseM]: Shallow perched lens tint when present
    if (hasPerched) {
      const perchedW = Math.max(0, xPerchedEnd - xDryEnd);
      if (perchedW > 1) {
        ctx.fillStyle = 'rgba(20, 184, 166, 0.10)';
        ctx.fillRect(xDryEnd, pad.top, perchedW, plotH);
        if (perchedW >= 42) {
          ctx.save();
          ctx.font = '600 9.5px "Inter", sans-serif';
          ctx.fillStyle = 'rgba(94, 234, 212, 0.78)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Perched', xDryEnd + perchedW / 2, pad.top + plotH * 0.62);
          ctx.restore();
        }
      }
    }

    // [perchedBaseM, swlM] (or [drySurfaceM, swlM] when !hasPerched): Vadose / capillary tint
    const vadoseStartX = hasPerched ? xPerchedEnd : xDryEnd;
    const vadoseW = Math.max(0, xSwl - vadoseStartX);
    if (vadoseW > 1) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.05)';
      ctx.fillRect(vadoseStartX, pad.top, vadoseW, plotH);
      if (vadoseW >= 42) {
        ctx.save();
        ctx.font = '600 9.5px "Inter", sans-serif';
        ctx.fillStyle = 'rgba(203, 213, 225, 0.58)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Vadose', vadoseStartX + vadoseW / 2, pad.top + plotH * 0.55);
        ctx.restore();
      }
    }

    // [swlM, wslM]: Confining Caprock zone when confined and WSL > SWL + 2
    if (hasCaprock) {
      const capW = Math.max(0, xWsl - xSwl);
      if (capW > 1) {
        ctx.fillStyle = 'rgba(100, 116, 139, 0.20)';
        ctx.fillRect(xSwl, pad.top, capW, plotH);
        if (capW >= 22) {
          ctx.save();
          ctx.font = '600 9px "Inter", sans-serif';
          ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Cap', xSwl + capW / 2, pad.top + plotH * 0.55);
          ctx.restore();
        }
      }
    }

    // Gridlines & axis ticks
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const ySteps = 4;
    for (let i = 0; i <= ySteps; i++) {
      const val = (maxY * i) / ySteps;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.stroke();
      const label = maxY >= 20 ? String(Math.round(val)) : val.toFixed(1);
      ctx.fillText(label, pad.left - 6, y);
    }

    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText('m³/hr', pad.left - 6, pad.top - 5);

    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const xSteps = 4;
    for (let i = 0; i <= xSteps; i++) {
      const d = Math.round((maxDepth * i) / xSteps);
      const x = xOf(d);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.fillText(`${d}m`, x, pad.top + plotH + 5);
    }

    // Subsurface Geology Strip below X-axis ticks
    const stripY = pad.top + plotH + 22;
    const stripH = 20;
    ctx.fillStyle = '#0b1220';
    ctx.fillRect(pad.left, stripY, plotW, stripH);

    for (const layer of layers) {
      const lx0 = xOf(layer.topM);
      const lx1 = xOf(layer.bottomM);
      const lw = lx1 - lx0;
      if (lw <= 0.2) continue;

      ctx.fillStyle = layer.color || '#334155';
      ctx.fillRect(lx0, stripY, lw, stripH);

      if (lx0 > pad.left + 0.5) {
        ctx.fillStyle = 'rgba(6, 10, 20, 0.8)';
        ctx.fillRect(lx0 - 0.5, stripY, 1, stripH);
      }

      const shortLabel = String(layer.shortLabel || '').trim();
      if (shortLabel) {
        ctx.save();
        ctx.font = '600 9px "JetBrains Mono", monospace';
        const tw = ctx.measureText(shortLabel).width;
        if (lw >= tw + 6) {
          ctx.beginPath();
          ctx.rect(lx0, stripY, lw, stripH);
          ctx.clip();
          ctx.fillStyle = getContrastInkColor(layer.color);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(shortLabel, lx0 + lw / 2, stripY + stripH / 2 + 0.5);
        }
        ctx.restore();
      }
    }

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad.left + 0.5, stripY + 0.5, Math.max(1, plotW - 1), stripH - 1);

    const pts = curve.points;

    // P10–P90 translucent confidence ribbon (continuous float depthM coordinates)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(pts[i].depthM);
      const y = yOf(pts[i].yieldP90Hr);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      ctx.lineTo(xOf(pts[i].depthM), yOf(pts[i].yieldP10Hr));
    }
    ctx.closePath();
    ctx.fill();

    // Area fill beneath yield curve
    const areaGrad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    areaGrad.addColorStop(0, 'rgba(56, 189, 248, 0.28)');
    areaGrad.addColorStop(1, 'rgba(56, 189, 248, 0.02)');
    ctx.fillStyle = areaGrad;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(pts[i].depthM);
      const y = yOf(pts[i].yieldHr);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(xOf(pts[pts.length - 1].depthM), pad.top + plotH);
    ctx.lineTo(xOf(pts[0].depthM), pad.top + plotH);
    ctx.closePath();
    ctx.fill();

    // Glowing yield curve
    ctx.save();
    ctx.shadowColor = 'rgba(56, 189, 248, 0.55)';
    ctx.shadowBlur = 8;
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(pts[i].depthM);
      const y = yOf(pts[i].yieldHr);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();

    // Dashed amber SWL reference line
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(xSwl, pad.top);
    ctx.lineTo(xSwl, pad.top + plotH);
    ctx.stroke();
    ctx.restore();

    // Optional dashed violet WSL (First Water Strike) line when confined caprock exists
    if (hasCaprock) {
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(xWsl, pad.top);
      ctx.lineTo(xWsl, pad.top + plotH);
      ctx.stroke();
      ctx.restore();
    }

    // Dashed emerald Recommended Depth reference line + dot
    const recDepthM = Number(curve.recommendedDepthM) || 0;
    const recYieldHr = Number(curve.recommendedYieldHr) || 0;
    const xRec = xOf(recDepthM);
    const yRec = yOf(recYieldHr);
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(xRec, pad.top);
    ctx.lineTo(xRec, pad.top + plotH);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#10b981';
    ctx.strokeStyle = '#060a14';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(xRec, yRec, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Automatic non-colliding pill layout for Rec, SWL, and optional WSL
    const minPillX = pad.left + 2;
    const maxPillX = pad.left + plotW - 2;
    const pillSpecs = [
      {
        text: `Rec ${Math.round(recDepthM)}m`,
        anchorX: xRec,
        bg: 'rgba(6, 78, 59, 0.92)',
        border: 'rgba(16, 185, 129, 0.72)',
        color: '#6ee7b7',
      },
      {
        text: `SWL ${formatYdDepthLabel(swlM)}m`,
        anchorX: xSwl,
        bg: 'rgba(120, 53, 15, 0.92)',
        border: 'rgba(245, 158, 11, 0.72)',
        color: '#fcd34d',
      },
    ];
    if (hasCaprock) {
      pillSpecs.push({
        text: `WSL ${formatYdDepthLabel(wslM)}m`,
        anchorX: xWsl,
        bg: 'rgba(88, 28, 135, 0.92)',
        border: 'rgba(168, 85, 247, 0.78)',
        color: '#e9d5ff',
      });
    }

    const candidateLanes = [
      pad.top + 10,
      pad.top + plotH - 18,
      pad.top + 29,
      pad.top + plotH - 37,
    ];
    const placedPills = [];

    ctx.save();
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    for (const spec of pillSpecs) {
      const pillW = Math.ceil(ctx.measureText(spec.text).width + 10);
      const pillLeft = clamp(spec.anchorX - pillW / 2, minPillX, Math.max(minPillX, maxPillX - pillW));
      const pillRight = pillLeft + pillW;

      let chosenY = candidateLanes[0];
      for (const laneY of candidateLanes) {
        const collides = placedPills.some(
          (p) => pillLeft < p.right + 4 && pillRight + 4 > p.left && Math.abs(laneY - p.y) < 18
        );
        if (!collides) {
          chosenY = laneY;
          break;
        }
      }
      placedPills.push({ left: pillLeft, right: pillRight, y: chosenY });
      drawYdPill(ctx, spec.text, spec.anchorX, chosenY, {
        bg: spec.bg,
        border: spec.border,
        color: spec.color,
        minX: minPillX,
        maxX: maxPillX,
        minY: 2,
        maxY: pad.top + plotH - 2,
      });
    }
    ctx.restore();

    // Interactive crosshair + active point + collision-free callout pill
    const activeDepthM = selectedCustomDepthM !== null ? selectedCustomDepthM : recDepthM;
    const pred = hydroMath?.predictYieldAtDepth
      ? hydroMath.predictYieldAtDepth(currentSite, activeDepthM)
      : null;

    if (pred) {
      const xAct = xOf(pred.depthM);
      const yAct = yOf(pred.yieldHr);
      const statusColors = {
        dry: '#f43f5e',
        perched: '#14b8a6',
        vadose: '#f59e0b',
        confining: '#8b5cf6',
        marginal: '#f97316',
        partial: '#38bdf8',
        optimal: '#10b981',
        diminishing: '#f59e0b',
        risk: '#a855f7',
      };
      const actColor = statusColors[pred.status] || '#38bdf8';

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.48)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(xAct, pad.top);
      ctx.lineTo(xAct, pad.top + plotH);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#060a14';
      ctx.beginPath();
      ctx.arc(xAct, yAct, 6.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = actColor;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(xAct, yAct, 4.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const calloutText = `${formatYdDepthLabel(pred.depthM)}m → ${formatNum(pred.yieldHr, 1)} m³/hr`;
      ctx.save();
      ctx.font = '600 9.5px "JetBrains Mono", monospace';
      const callW = Math.ceil(ctx.measureText(calloutText).width + 10);
      ctx.restore();
      const callLeft = clamp(xAct - callW / 2, pad.left + 3, Math.max(pad.left + 3, pad.left + plotW - 3 - callW));
      const callRight = callLeft + callW;

      const callCandidates = [
        clamp(yAct - 18, pad.top + 10, pad.top + plotH - 10),
        clamp(yAct + 18, pad.top + 10, pad.top + plotH - 10),
        pad.top + Math.round(plotH * 0.44),
        pad.top + Math.round(plotH * 0.64),
      ];
      let calloutY = callCandidates[0];
      for (const cy of callCandidates) {
        const collides = placedPills.some(
          (p) => callLeft < p.right + 4 && callRight + 4 > p.left && Math.abs(cy - p.y) < 18
        );
        if (!collides) {
          calloutY = cy;
          break;
        }
      }

      drawYdPill(ctx, calloutText, xAct, calloutY, {
        bg: 'rgba(15, 23, 42, 0.96)',
        border: actColor,
        color: '#f8fafc',
        minX: pad.left + 3,
        maxX: pad.left + plotW - 3,
        minY: pad.top + 2,
        maxY: pad.top + plotH - 2,
      });
    }
  }

  function updateYieldDepthReadouts() {
    if (!currentSite?.inBounds || !currentYieldDepthCurve || !hydroMath?.predictYieldAtDepth) return;
    const recDepthM = Number(currentYieldDepthCurve.recommendedDepthM) || Math.round(currentSite.drillDepth || 0);
    const targetDepthM = selectedCustomDepthM !== null ? selectedCustomDepthM : recDepthM;
    const pred = hydroMath.predictYieldAtDepth(currentSite, targetDepthM);

    if (dom.ydDepthReadout) {
      dom.ydDepthReadout.textContent = `${formatYdDepthLabel(pred.depthM)} m`;
    }
    if (dom.ydDepthSlider) {
      dom.ydDepthSlider.value = String(Math.round(pred.depthM));
    }
    if (dom.ydStatusBadge) {
      dom.ydStatusBadge.textContent = pred.zoneLabel || 'Recommended Optimal';
      dom.ydStatusBadge.className = `yd-status-badge yd-status-${pred.status || 'optimal'}`;
    }

    const layers = Array.isArray(currentYieldDepthCurve.layers) ? currentYieldDepthCurve.layers : [];
    const activeLayer =
      pred.currentLayer ||
      layers.find((l) => pred.depthM >= l.topM && pred.depthM <= l.bottomM) ||
      layers[layers.length - 1] ||
      null;

    if (dom.ydStratumDot) {
      dom.ydStratumDot.style.backgroundColor = activeLayer?.color || '#64748b';
    }
    if (dom.ydStratumName) {
      const layerName = activeLayer?.name || `${pred.lithCode || 'Aquifer'} Stratum`;
      if (currentYieldDepthCurve.vesAnchored) {
        const rawVesCode = String(
          currentYieldDepthCurve.vesCode || currentSite?.tier2?.nearestVes?.code || ''
        ).trim();
        const vesTag = rawVesCode
          ? (/^VES[-_]/i.test(rawVesCode) ? rawVesCode : `VES-${rawVesCode}`)
          : 'VES-Anchored';
        dom.ydStratumName.innerHTML = `${escapeHtml(layerName)} <span class="yd-ves-badge">${escapeHtml(vesTag)}</span>`;
      } else {
        dom.ydStratumName.textContent = layerName;
      }
    }
    if (dom.ydReliabilityTag) {
      const relText =
        pred.reliability || (pred.status === 'dry' ? 'Dry' : 'Permanent Regional');
      dom.ydReliabilityTag.textContent = relText;
      dom.ydReliabilityTag.className = `yd-reliability-tag ${getYdReliabilityClass(relText, pred.status)}`;
    }
    if (dom.ydStratumK) {
      const kRaw = Number(activeLayer?.kMDay);
      const kVal = Number.isFinite(kRaw) ? formatNum(kRaw, kRaw >= 1 ? 2 : 3) : '--';
      const tVal = Number.isFinite(Number(pred.cumTransmissivityM2Day))
        ? formatNum(pred.cumTransmissivityM2Day, 1)
        : '--';
      dom.ydStratumK.textContent = `K ${kVal} m/d · T ${tVal} m²/d`;
    }

    if (dom.ydYieldHr) {
      dom.ydYieldHr.textContent = `${formatNum(pred.yieldHr, 1)} m³/hr`;
    }
    if (dom.ydYieldDay) {
      dom.ydYieldDay.textContent = `${formatNum(pred.yieldDay)} m³/day`;
    }
    if (dom.ydPctOpt) {
      dom.ydPctOpt.textContent = `${formatNum(pred.pctOfRecommended)}%`;
    }
    if (dom.ydWellCost) {
      dom.ydWellCost.textContent = formatUsd(pred.estWellCostUsd);
    }
    if (dom.ydCostDelta) {
      if (pred.depthM === pred.recommendedDepthM || Math.abs(pred.costDeltaUsd) < 50) {
        dom.ydCostDelta.textContent = 'Rec. Baseline';
        dom.ydCostDelta.className = 'yd-cost-delta mono-val';
      } else if (pred.costDeltaUsd < 0) {
        dom.ydCostDelta.textContent = `-${formatUsd(Math.abs(pred.costDeltaUsd))} vs Rec.`;
        dom.ydCostDelta.className = 'yd-cost-delta yd-delta-save mono-val';
      } else {
        dom.ydCostDelta.textContent = `+${formatUsd(pred.costDeltaUsd)} vs Rec.`;
        dom.ydCostDelta.className = 'yd-cost-delta yd-delta-extra mono-val';
      }
    }
    if (dom.ydAdvisory) {
      dom.ydAdvisory.textContent = pred.advisory || '';
    }
  }

  function renderYieldDepthSection(site) {
    if (!site?.inBounds || !hydroMath?.buildYieldDepthCurve) return;
    currentYieldDepthCurve = hydroMath.buildYieldDepthCurve(site, 88);
    if (dom.ydDepthSlider) {
      dom.ydDepthSlider.min = '0';
      dom.ydDepthSlider.max = String(currentYieldDepthCurve.maxDepthM);
      dom.ydDepthSlider.step = '1';
      const activeDepth = selectedCustomDepthM !== null
        ? clamp(selectedCustomDepthM, 0, currentYieldDepthCurve.maxDepthM)
        : currentYieldDepthCurve.recommendedDepthM;
      dom.ydDepthSlider.value = String(activeDepth);
    }
    updateYieldDepthReadouts();
    if (activeTab === 'dossier') {
      requestAnimationFrame(() => drawYieldDepthCanvas());
    } else {
      drawYieldDepthCanvas();
    }
  }

  function scrubYieldDepthFromPointer(clientX) {
    const canvas = dom.yieldDepthCanvas;
    if (!canvas || !ydPlotMeta || !currentYieldDepthCurve) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const ratio = clamp((x - ydPlotMeta.pad.left) / Math.max(1, ydPlotMeta.plotW), 0, 1);
    const depthM = Math.round(ratio * ydPlotMeta.maxDepth);
    const rec = Number(currentYieldDepthCurve.recommendedDepthM) || 0;
    selectedCustomDepthM = Math.abs(depthM - rec) === 0 ? null : depthM;
    updateYieldDepthReadouts();
    drawYieldDepthCanvas();
    recalculateEconomics();
  }

  function recalculateEconomics() {
    if (!hydroMath?.calculateEconomics) return;
    const targetDailyM3 = Number(dom.econDemand?.value) || 500;
    const pumpHoursPerDay = Number(dom.econHours?.value) || 10;
    const tankerPricePerM3 = Number(dom.econTanker?.value) || 4.5;

    if (dom.econDemandReadout) dom.econDemandReadout.textContent = `${formatNum(targetDailyM3)} m³/day`;
    if (dom.econHoursReadout) dom.econHoursReadout.textContent = `${pumpHoursPerDay} hrs/day`;
    if (dom.econTankerReadout) dom.econTankerReadout.textContent = `$${formatNum(tankerPricePerM3, 2)} / m³`;

    const econ = hydroMath.calculateEconomics(currentSite, {
      targetDailyM3,
      pumpHoursPerDay,
      tankerPricePerM3,
      customDepthM: selectedCustomDepthM,
    });
    currentEconomics = econ;

    if (dom.econViabilityBadge) {
      dom.econViabilityBadge.textContent = econ.viabilityLabel;
      dom.econViabilityBadge.className = `feasibility-badge ${getFeasibilityClass(econ.viabilityLabel)}`;
    }
    if (dom.econSiteContext && currentSite?.inBounds) {
      const locName = resolvePlaceName(currentSite.lat, currentSite.lng);
      const effectiveYieldHr = Number.isFinite(Number(econ.effectiveYieldHr))
        ? econ.effectiveYieldHr
        : currentSite.yieldHr;
      const relNote =
        econ.isCustomDepth && econ.reliability && econ.reliability !== 'Permanent Regional'
          ? ` · ${escapeHtml(econ.reliability)}`
          : '';
      dom.econSiteContext.innerHTML = `Site: <strong>${escapeHtml(locName)}</strong> · Depth <span class="mono-val">${formatNum(econ.targetDepthM)} m</span> · Yield <span class="mono-val">${formatNum(effectiveYieldHr, 1)} m³/hr</span>${relNote}`;
    }

    if (dom.econDepthOverrideRow) {
      const showOverride = Boolean(econ.isCustomDepth);
      dom.econDepthOverrideRow.hidden = !showOverride;
      if (showOverride && dom.econDepthOverrideText) {
        dom.econDepthOverrideText.textContent = `Simulated Depth: ${formatNum(econ.targetDepthM)} m (Rec: ${formatNum(econ.recommendedDepthM)} m)`;
      }
    }

    if (econ.isDry) {
      if (dom.econWells) dom.econWells.textContent = '0 (Dry)';
      if (dom.econPower) dom.econPower.innerHTML = '0 <span class="kpi-unit">kWp</span>';
      if (dom.econPumpKw) dom.econPumpKw.textContent = '0.00 kW pump · 0 m TDH';
      if (dom.econCapex) dom.econCapex.textContent = formatUsd(econ.totalCapexUsd);
      if (dom.econOm) dom.econOm.textContent = 'O&M: $0/yr';
      if (dom.econLcow) dom.econLcow.innerHTML = 'N/A';
      if (dom.econSavings) dom.econSavings.textContent = '$0';
      if (dom.econPayback) dom.econPayback.innerHTML = 'N/A';
    } else {
      if (dom.econWells) dom.econWells.textContent = String(econ.wellsNeeded);
      if (dom.econPower) dom.econPower.innerHTML = `${formatNum(econ.solarKwp, 1)} <span class="kpi-unit">kWp</span>`;
      if (dom.econPumpKw) dom.econPumpKw.textContent = `${formatNum(econ.pumpKw, 2)} kW pump · ${econ.tdhM} m TDH`;
      if (dom.econCapex) dom.econCapex.textContent = formatUsd(econ.totalCapexUsd);
      if (dom.econOm) dom.econOm.textContent = `O&M: ${formatUsd(econ.annualOmUsd)}/yr`;
      if (dom.econLcow) dom.econLcow.innerHTML = `$${formatNum(econ.lcowPerM3, 2)} <span class="kpi-unit">/m³</span>`;
      if (dom.econSavings) dom.econSavings.textContent = formatUsd(econ.annualTankerSavingsUsd);
      if (dom.econPayback) {
        dom.econPayback.innerHTML = econ.paybackMonths >= 999
          ? '&gt;999 <span class="kpi-unit">mos</span>'
          : `${formatNum(econ.paybackMonths)} <span class="kpi-unit">mos</span>`;
      }
    }

    const total = Math.max(1, econ.totalCapexUsd);
    if (dom.segDrill) dom.segDrill.style.width = `${(econ.drillingCostUsd / total) * 100}%`;
    if (dom.segCasing) dom.segCasing.style.width = `${(econ.casingCostUsd / total) * 100}%`;
    if (dom.segSolar) dom.segSolar.style.width = `${(econ.pumpSolarCostUsd / total) * 100}%`;
    if (dom.segSurvey) dom.segSurvey.style.width = `${(econ.surveyCostUsd / total) * 100}%`;

    if (dom.costDrill) dom.costDrill.textContent = formatUsd(econ.drillingCostUsd);
    if (dom.costCasing) dom.costCasing.textContent = formatUsd(econ.casingCostUsd);
    if (dom.costSolar) dom.costSolar.textContent = formatUsd(econ.pumpSolarCostUsd);
    if (dom.costSurvey) dom.costSurvey.textContent = formatUsd(econ.surveyCostUsd);

    updatePrintDossier();
  }

  function updateSiteDossier(site) {
    if (!site) return;
    currentSite = site;
    selectedCustomDepthM = null;

    if (!site.inBounds) {
      const reason = site.outsideReason || 'Outside Somaliland & Puntland Territory';
      if (dom.dossierLocation) dom.dossierLocation.textContent = reason;
      if (dom.mobilePeekLocation) dom.mobilePeekLocation.textContent = reason;
      if (dom.mobileSheetTitle) dom.mobileSheetTitle.textContent = reason;
      if (dom.mobilePeekMetrics) dom.mobilePeekMetrics.textContent = 'Out of Bounds';
      if (dom.dossierFeasibility) {
        dom.dossierFeasibility.textContent = 'Out of Bounds';
        dom.dossierFeasibility.className = 'feasibility-badge badge-low';
      }
      if (dom.dossierCoords) dom.dossierCoords.textContent = formatCoords(site.lat, site.lng);
      if (dom.dossierElev) dom.dossierElev.textContent = 'Elev: -- m';
      if (dom.dossierGwpz) dom.dossierGwpz.textContent = 'GWPZ: --/100';
      showToast(
        site.outsideReason || 'Point is outside Somaliland & Puntland domain (4.25°N–12.05°N, 42.65°E–51.50°E)',
        'fa-triangle-exclamation'
      );
      return;
    }

    const locName = resolvePlaceName(site.lat, site.lng);
    if (viewer3d && site.inBounds) {
      viewer3d.selectPointMarker(site.lat, site.lng);
    }
    if (dom.dossierLocation) dom.dossierLocation.textContent = locName;
    if (dom.mobilePeekLocation) dom.mobilePeekLocation.textContent = locName;
    if (dom.mobileSheetTitle) dom.mobileSheetTitle.textContent = locName;
    if (dom.mobilePeekMetrics) {
      dom.mobilePeekMetrics.textContent = `SWL ${formatNum(site.swl, 0)} m · ${formatNum(site.yieldDay, 0)} m³/d`;
    }
    if (dom.dossierFeasibility) {
      dom.dossierFeasibility.textContent = site.feasibilityGrade;
      dom.dossierFeasibility.className = `feasibility-badge ${getFeasibilityClass(site.feasibilityGrade)}`;
    }
    if (dom.dossierCoords) dom.dossierCoords.textContent = formatCoords(site.lat, site.lng);
    if (dom.dossierElev) dom.dossierElev.textContent = `Elev: ${formatNum(site.elev, 1)} m`;
    if (dom.dossierGwpz) dom.dossierGwpz.textContent = `GWPZ: ${site.gwpz}/100`;

    // KPI 1: SWL + P10-P90 bar (scale 0..320 m for national Hawd/Nugaal basins)
    if (dom.kpiSwl) dom.kpiSwl.innerHTML = `${formatNum(site.swl, 1)} <span class="kpi-unit">m bgl</span>`;
    if (dom.kpiSwlRange) dom.kpiSwlRange.textContent = `P10–P90: ${formatNum(site.swlP10, 1)}–${formatNum(site.swlP90, 1)} m`;
    const maxSwlScale = 320;
    const p10Pct = clamp((site.swlP10 / maxSwlScale) * 100, 1, 96);
    const p90Pct = clamp((site.swlP90 / maxSwlScale) * 100, p10Pct + 2, 99);
    const swlPct = clamp((site.swl / maxSwlScale) * 100, 1, 99);
    if (dom.kpiSwlBand) {
      dom.kpiSwlBand.style.left = `${p10Pct}%`;
      dom.kpiSwlBand.style.width = `${Math.max(3, p90Pct - p10Pct)}%`;
    }
    if (dom.kpiSwlMarker) dom.kpiSwlMarker.style.left = `${swlPct}%`;

    // KPI 2: Drill Depth
    if (dom.kpiDrill) dom.kpiDrill.innerHTML = `${formatNum(site.drillDepth)} <span class="kpi-unit">m</span>`;
    if (dom.kpiDrillRange) dom.kpiDrillRange.textContent = `P10–P90: ${formatNum(site.drillP10)}–${formatNum(site.drillP90)} m`;

    // KPI 3: Sustainable Output
    if (dom.kpiYieldHr) dom.kpiYieldHr.innerHTML = `${formatNum(site.yieldHr, 1)} <span class="kpi-unit">m³/hr</span>`;
    if (dom.kpiYieldDay) dom.kpiYieldDay.textContent = `${formatNum(site.yieldDay)} m³/day (20h pump)`;
    if (dom.kpiYieldYear) dom.kpiYieldYear.textContent = `${formatNum(site.yieldYear)} m³/yr`;

    // KPI 4: Aquifer Storage
    if (dom.kpiStorage) dom.kpiStorage.innerHTML = `${formatNum(site.storageM3Km2, 1)} <span class="kpi-unit">×10³ m³/km²</span>`;
    if (dom.kpiStorage500m) dom.kpiStorage500m.textContent = `500m radius: ${formatNum(site.storage500mRadiusM3)} m³`;

    // Tier-1 Water-Balance Recharge & Kriging Confidence Strip (Site Dossier)
    const t1 = site.tier1 || null;
    if (dom.dossierRecharge) {
      dom.dossierRecharge.textContent = t1 && Number.isFinite(Number(t1.rechargeMmYr))
        ? `${formatNum(t1.rechargeMmYr, 1)} mm/yr`
        : '-- mm/yr';
    }
    if (dom.dossierSustainabilityBadge) {
      const sustainGrade = t1?.sustainabilityGrade || '--';
      dom.dossierSustainabilityBadge.textContent = sustainGrade;
      dom.dossierSustainabilityBadge.className = `sustain-badge ${t1?.sustainabilityGrade ? getSustainabilityClass(sustainGrade) : 'sustain-good'}`;
    }
    if (dom.dossierKrigingStd) {
      dom.dossierKrigingStd.textContent = t1 && Number.isFinite(Number(t1.krigingStdM))
        ? `±${formatNum(t1.krigingStdM, 1)} m`
        : '±-- m';
    }

    // Tier-2 Crustal Geophysics Strip (Site Dossier)
    const t2 = site.tier2 || null;
    if (dom.dossierMagNt) {
      dom.dossierMagNt.textContent = t2 && Number.isFinite(Number(t2.magNt))
        ? `${Number(t2.magNt) > 0 ? '+' : ''}${formatNum(t2.magNt, 1)} nT`
        : '-- nT';
    }
    if (dom.dossierBasement) {
      dom.dossierBasement.textContent = t2 && Number.isFinite(Number(t2.basementDepthM))
        ? `${formatNum(t2.basementDepthM)} m`
        : '-- m';
    }
    if (dom.dossierTransmissivity) {
      dom.dossierTransmissivity.textContent = t2 && Number.isFinite(Number(t2.transmissivityM2Day))
        ? `${formatNum(t2.transmissivityM2Day, 1)} m²/d`
        : '-- m²/d';
    }

    // WHO Water Quality
    if (dom.dossierWhoBadge) {
      dom.dossierWhoBadge.textContent = site.whoGrade;
      dom.dossierWhoBadge.className = `who-badge ${getWhoClass(site.whoGrade)}`;
    }
    if (dom.dossierTds) dom.dossierTds.textContent = `${formatNum(site.tds)} mg/L`;
    if (dom.dossierEc) dom.dossierEc.textContent = `${formatNum(site.ec)} µS/cm`;
    if (dom.salinityIndicator) {
      const pct = clamp(((site.tds - 400) / (2200 - 400)) * 100, 3, 97);
      dom.salinityIndicator.style.left = `${pct}%`;
    }

    // Lithology & Geophysics
    if (site.lithology) {
      if (dom.dossierLithCode) dom.dossierLithCode.textContent = site.lithology.code;
      if (dom.dossierLithSwatch) dom.dossierLithSwatch.style.background = site.lithology.color || '#38bdf8';
      if (dom.dossierLithName) dom.dossierLithName.textContent = site.lithology.name;
      if (dom.dossierLithMeta) {
        dom.dossierLithMeta.textContent = `Sy: ${site.lithology.specific_yield} · Drill Rate: $${site.lithology.drilling_cost_per_m}/m`;
      }
    }
    if (dom.dossierGeophysRec) dom.dossierGeophysRec.textContent = site.surveyRecommendation;

    // Satellite & Structural Evidence (Site Dossier + Tab 5 Active Telemetry)
    const sat = resolveSiteSatData(site);
    const hasScore = Number.isFinite(Number(sat.targetScore));
    const hasLst = Number.isFinite(Number(sat.lstAnomC));
    const lstText = hasLst
      ? `${Number(sat.lstAnomC) > 0 ? '+' : ''}${formatNum(sat.lstAnomC, 2)}°C`
      : '--°C';

    if (dom.dossierWatexScore) {
      dom.dossierWatexScore.textContent = hasScore ? `WATEX: ${formatNum(sat.targetScore)}/100` : 'WATEX: --/100';
    }
    if (dom.dossierSalinityRisk) {
      const riskLabel = sat.salinityRisk || 'Moderate';
      dom.dossierSalinityRisk.textContent = `${riskLabel} Risk`;
      dom.dossierSalinityRisk.className = `salinity-risk-pill ${getSalinityRiskClass(riskLabel)}`;
    }
    if (dom.dossierSatGrade) dom.dossierSatGrade.textContent = sat.targetGrade || 'WATEX Signal';
    if (dom.dossierSatMetrics) {
      dom.dossierSatMetrics.textContent = `SAR: ${formatNum(sat.lineamentDensity)} · ΔT: ${lstText} · Fault: ${formatNum(sat.faultDistKm, 1)} km`;
    }
    if (dom.dossierSatBullets) {
      const bullets = Array.isArray(sat.evidenceBullets) && sat.evidenceBullets.length
        ? sat.evidenceBullets
        : ['Confirm structural target with ground VES/TEM + EC/TDS hydrochemistry (Turkana Lotikipi lesson).'];
      dom.dossierSatBullets.innerHTML = bullets
        .map((line) => `<li>${escapeHtml(line)}</li>`)
        .join('');
    }

    if (dom.satActiveSiteName) dom.satActiveSiteName.textContent = `${locName} · ${formatCoords(site.lat, site.lng)}`;
    if (dom.satTargetGradeBadge) {
      dom.satTargetGradeBadge.textContent = sat.targetGrade || '--';
      const scoreNum = Number(sat.targetScore) || 0;
      const badgeCls = scoreNum >= 80 ? 'badge-high' : scoreNum >= 65 ? 'badge-medium' : scoreNum >= 45 ? 'badge-marginal' : 'badge-low';
      dom.satTargetGradeBadge.className = `feasibility-badge ${badgeCls}`;
    }
    if (dom.satNdvi) dom.satNdvi.textContent = formatNum(sat.ndvi, 3);
    if (dom.satNdmi) dom.satNdmi.textContent = formatNum(sat.ndmi, 3);
    if (dom.satLstAnom) dom.satLstAnom.textContent = hasLst ? `${Number(sat.lstAnomC) > 0 ? '+' : ''}${formatNum(sat.lstAnomC, 2)} °C` : '-- °C';
    if (dom.satLineament) {
      const alosVal = t1?.alosLband;
      const sarVal = sat.lineamentDensity;
      dom.satLineament.textContent = Number.isFinite(Number(alosVal))
        ? `${formatNum(alosVal, 0)} / ${formatNum(sarVal)}`
        : `${formatNum(sarVal)} /100`;
    }
    if (dom.satFaultDist) dom.satFaultDist.textContent = `${formatNum(sat.faultDistKm, 2)} km`;
    if (dom.satScore) dom.satScore.textContent = hasScore ? `${formatNum(sat.targetScore)} /100` : '-- /100';

    // Physical Water-Balance & Recharge Card (Sat Scan Tab)
    if (dom.wbSustainBadge) {
      const sustainGrade = t1?.sustainabilityGrade || '--';
      dom.wbSustainBadge.textContent = sustainGrade;
      dom.wbSustainBadge.className = `sustain-badge ${t1?.sustainabilityGrade ? getSustainabilityClass(sustainGrade) : 'sustain-good'}`;
    }
    if (dom.wbRain) {
      dom.wbRain.textContent = t1 && Number.isFinite(Number(t1.rainMmYr))
        ? `${formatNum(t1.rainMmYr, 0)} mm/yr`
        : '-- mm/yr';
    }
    if (dom.wbEt) {
      dom.wbEt.textContent = t1 && Number.isFinite(Number(t1.modisEtMm))
        ? `${formatNum(t1.modisEtMm, 0)} mm/yr`
        : '-- mm/yr';
    }
    if (dom.wbSoil) {
      dom.wbSoil.textContent = t1 && Number.isFinite(Number(t1.soilSandPct)) && Number.isFinite(Number(t1.soilClayPct))
        ? `${formatNum(t1.soilSandPct, 0)}% / ${formatNum(t1.soilClayPct, 0)}%`
        : '--% / --%';
    }
    if (dom.wbLulc) {
      dom.wbLulc.textContent = t1?.lulcName || '--';
    }
    if (dom.wbRecharge) {
      dom.wbRecharge.textContent = t1 && Number.isFinite(Number(t1.rechargeMmYr))
        ? `${formatNum(t1.rechargeMmYr, 1)} mm/yr · ${formatNum(t1.rechargeM3Km2Yr)} m³/yr·km²`
        : '-- mm/yr · -- m³/yr·km²';
    }
    if (dom.wbSustainRatio) {
      dom.wbSustainRatio.textContent = t1 && Number.isFinite(Number(t1.sustainabilityRatio))
        ? `${formatNum(t1.sustainabilityRatio, 2)}× (${formatNum(t1.recharge500mM3Yr)} vs ${formatNum(site.yieldYear)} m³/yr)`
        : '--× recharge vs. extraction';
    }

    const matchedTarget = explorationTargets.find((t) => haversineKm(site.lat, site.lng, t.lat, t.lng) <= 0.2);
    if (matchedTarget) {
      selectTarget(matchedTarget);
    }

    // Nearest Reference Borehole
    const nb = site.nearestBorehole;
    if (nb) {
      if (dom.nearestBhName) dom.nearestBhName.textContent = `${nb.code} — ${nb.name}`;
      if (dom.nearestBhMeta) dom.nearestBhMeta.textContent = `${nb.wellfield || 'Somaliland'} · ${nb.source || 'SWALIM'} (${nb.year || 'Calibrated'})`;
      if (dom.nearestBhDist) dom.nearestBhDist.textContent = `${formatNum(nb.distKm, 2)} km`;
      if (dom.nearestBhSwl) dom.nearestBhSwl.textContent = `${formatNum(nb.swl_m, 1)} m`;
      if (dom.nearestBhDepth) dom.nearestBhDepth.textContent = `${formatNum(nb.depth_m)} m`;
      if (dom.nearestBhYield) dom.nearestBhYield.textContent = `${formatNum(nb.yield_m3_hr, 1)} m³/hr`;
      if (dom.nearestBhTds) dom.nearestBhTds.textContent = `${formatNum(nb.tds_mg_l)} mg/L`;
      if (dom.btnFlyNearestBh) dom.btnFlyNearestBh.dataset.bhCode = nb.code;
    }

    if (!hasHoverTelemetry) {
      renderTelemetryValues(site);
    }

    renderYieldDepthSection(site);
    recalculateEconomics();
    renderPumpSimulator();
  }

  // =========================================================================
  // 4. Live Cursor Telemetry
  // =========================================================================

  function renderTelemetryValues(t) {
    if (!t) return;
    if (dom.telCoords) dom.telCoords.textContent = formatCoords(t.lat, t.lng);
    if (!t.inBounds) {
      if (dom.telElev) dom.telElev.textContent = t.outsideReason || 'Outside Territory';
      if (dom.telSwl) dom.telSwl.textContent = '--';
      if (dom.telYield) dom.telYield.textContent = '--';
      return;
    }
    if (dom.telElev) dom.telElev.textContent = `${formatNum(t.elev, 0)} m`;
    if (dom.telSwl) dom.telSwl.textContent = `${formatNum(t.swl, 1)} m`;
    if (dom.telYield) dom.telYield.textContent = `${formatNum(t.yieldDay)} m³/day`;
  }

  function updateHoverTelemetry(t) {
    if (!t) return;
    hasHoverTelemetry = true;
    renderTelemetryValues(t);
  }

  // =========================================================================
  // 5. Interactive High-DPI 2D Cross-Section Canvas
  // =========================================================================

  function setTransectDrawingUI(active) {
    isDrawingTransect = active;
    dom.btnDrawTransect?.setAttribute('aria-pressed', String(active));
    dom.btnTransectCustom?.setAttribute('aria-pressed', String(active));
    if (dom.transectHintBanner) dom.transectHintBanner.hidden = !active;
  }

  function updateTransectLegend() {
    if (!dom.transectLegend) return;
    if (transectDepthMode === 'deep') {
      dom.transectLegend.innerHTML = `
        <span><i class="swatch-line swatch-ground"></i> Surface</span>
        <span><i class="swatch-box swatch-auradu"></i> Auradu Limestone</span>
        <span><i class="swatch-box swatch-yesomma"></i> Yesomma / Adigrat SS</span>
        <span><i class="swatch-box swatch-basement"></i> Crystalline Basement</span>
      `;
    } else {
      dom.transectLegend.innerHTML = `
        <span><i class="swatch-line swatch-ground"></i> Ground Surface</span>
        <span><i class="swatch-line swatch-swl"></i> Water Table (SWL)</span>
        <span><i class="swatch-line swatch-drill"></i> Drill Horizon</span>
        <span><i class="swatch-box swatch-lith"></i> Lithology Strata</span>
      `;
    }
  }

  function drawDeepSeismicLabels(ctx, specs, bounds) {
    const placedBoxes = [];
    const pillH = 15;
    const padGap = 4;

    ctx.save();
    ctx.font = '600 9.5px "Inter", sans-serif';

    for (const spec of specs) {
      const w = ctx.measureText(spec.text).width + 10;
      const minX = bounds.left + 4 + w / 2;
      const maxX = Math.max(minX, bounds.right - 4 - w / 2);
      const cx = clamp(spec.anchorX, minX, maxX);

      const minY = bounds.top + 2 + pillH / 2;
      const maxY = Math.max(minY, bounds.bottom - 2 - pillH / 2);
      let cy = clamp(spec.targetY, minY, maxY);

      const overlaps = (testY) => {
        const l = cx - w / 2 - padGap;
        const r = cx + w / 2 + padGap;
        const t = testY - pillH / 2 - padGap;
        const b = testY + pillH / 2 + padGap;
        return placedBoxes.some((box) => !(r <= box.l || l >= box.r || b <= box.t || t >= box.b));
      };

      if (overlaps(cy)) {
        let resolvedY = null;
        for (let step = 4; step <= bounds.bottom - bounds.top; step += 4) {
          const downY = clamp(cy + step, minY, maxY);
          if (!overlaps(downY)) {
            resolvedY = downY;
            break;
          }
          const upY = clamp(cy - step, minY, maxY);
          if (!overlaps(upY)) {
            resolvedY = upY;
            break;
          }
        }
        if (resolvedY !== null) cy = resolvedY;
      }

      placedBoxes.push({
        l: cx - w / 2,
        r: cx + w / 2,
        t: cy - pillH / 2,
        b: cy + pillH / 2,
      });

      if (Math.abs(cy - spec.targetY) > 10) {
        ctx.save();
        ctx.strokeStyle = spec.color;
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(spec.targetX, clamp(spec.targetY, bounds.top, bounds.bottom));
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
      ctx.strokeStyle = spec.color;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.roundRect(cx - w / 2, cy - pillH / 2, w, pillH, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = spec.color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(spec.text, cx, cy);
    }

    ctx.restore();
  }

  function drawDeepSeismicCanvas(ctx, cssWidth, cssHeight, transectData, validSamples) {
    const pad = { top: 20, right: 18, bottom: 28, left: 48 };
    const plotW = cssWidth - pad.left - pad.right;
    const plotH = cssHeight - pad.top - pad.bottom;

    const samples = transectData.samples;
    const resolved = samples.map((s) => {
      if (!Number.isFinite(s.elev)) return s;
      const auraduBaseElev = Number.isFinite(s.auraduBaseElev) ? s.auraduBaseElev : s.elev - 190;
      const yesommaBaseElev = Number.isFinite(s.yesommaBaseElev) ? s.yesommaBaseElev : Math.min(auraduBaseElev - 120, s.elev - 560);
      const basementElev = Number.isFinite(s.basementElev) ? s.basementElev : Math.min(yesommaBaseElev - 80, s.elev - 950);
      return {
        ...s,
        auraduBaseElev,
        yesommaBaseElev,
        basementElev,
      };
    });

    const validResolved = resolved.filter((s) => Number.isFinite(s.elev));
    const maxElev = Math.max(...validResolved.map((s) => s.elev));
    const minBasement = Math.min(...validResolved.map((s) => s.basementElev));
    const maxY = Math.ceil((maxElev + 80) / 100) * 100;
    const depthSpan = Math.max(2200, Math.min(3500, maxElev - minBasement + 220));
    const minY = Math.floor(Math.min(minBasement - 160, maxElev - depthSpan) / 100) * 100;

    const totalDist = Math.max(0.1, transectData.totalDistKm || validSamples[validSamples.length - 1].distKm);
    const xOf = (dist) => pad.left + (dist / totalDist) * plotW;
    const yOf = (elev) => pad.top + ((maxY - elev) / Math.max(1, maxY - minY)) * plotH;

    transectPlotMeta = { pad, plotW, plotH, totalDist, minY, maxY, samples: resolved };

    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssHeight);
    bgGrad.addColorStop(0, '#070c17');
    bgGrad.addColorStop(1, '#0b1325');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ySteps = 4;
    for (let i = 0; i <= ySteps; i++) {
      const val = minY + ((maxY - minY) * i) / ySteps;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(cssWidth - pad.right, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(val)}m`, pad.left - 6, y);
    }

    const fillBand = (topKey, botKey, fillStyle) => {
      ctx.fillStyle = fillStyle;
      ctx.beginPath();
      let started = false;
      let firstX = pad.left;
      let lastX = pad.left + plotW;
      for (const s of resolved) {
        if (!Number.isFinite(s[topKey])) continue;
        const x = xOf(s.distKm);
        const y = yOf(s[topKey]);
        if (!started) {
          ctx.moveTo(x, y);
          firstX = x;
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
        lastX = x;
      }
      if (!started) return;
      if (botKey === '__bottom__') {
        ctx.lineTo(lastX, pad.top + plotH);
        ctx.lineTo(firstX, pad.top + plotH);
      } else {
        for (let i = resolved.length - 1; i >= 0; i--) {
          const s = resolved[i];
          if (!Number.isFinite(s[botKey])) continue;
          ctx.lineTo(xOf(s.distKm), yOf(s[botKey]));
        }
      }
      ctx.closePath();
      ctx.fill();
    };

    const strokeHorizon = (key, color, width = 1.6, dash = []) => {
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      let started = false;
      for (const s of resolved) {
        if (!Number.isFinite(s[key])) continue;
        const x = xOf(s.distKm);
        const y = yOf(s[key]);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    };

    // Stratigraphic layers
    fillBand('elev', 'auraduBaseElev', 'rgba(245, 158, 11, 0.24)');
    fillBand('auraduBaseElev', 'yesommaBaseElev', 'rgba(14, 165, 233, 0.24)');
    fillBand('yesommaBaseElev', 'basementElev', 'rgba(139, 92, 246, 0.22)');
    fillBand('basementElev', '__bottom__', 'rgba(225, 29, 72, 0.24)');

    strokeHorizon('auraduBaseElev', '#fbbf24', 1.6);
    strokeHorizon('yesommaBaseElev', '#38bdf8', 1.6);
    strokeHorizon('basementElev', '#fb7185', 2.0);
    strokeHorizon('waterTableElev', '#67e8f9', 1.3, [4, 3]);
    strokeHorizon('elev', '#f8fafc', 2.2);

    // Horizon labels placed along representative thirds with collision-free staggering
    const leftQ = validResolved[Math.floor(validResolved.length * 0.2)] || validResolved[0];
    const mid = validResolved[Math.floor(validResolved.length * 0.52)] || validResolved[0];
    const rightQ = validResolved[Math.floor(validResolved.length * 0.8)] || validResolved[validResolved.length - 1];
    if (mid) {
      drawDeepSeismicLabels(
        ctx,
        [
          {
            text: 'Auradu Limestone',
            anchorX: pad.left + plotW * 0.2,
            targetX: xOf(leftQ.distKm),
            targetY: yOf((leftQ.elev + leftQ.auraduBaseElev) / 2),
            color: '#fbbf24',
          },
          {
            text: 'Yesomma / Adigrat Sandstone',
            anchorX: pad.left + plotW * 0.52,
            targetX: xOf(mid.distKm),
            targetY: yOf((mid.auraduBaseElev + mid.yesommaBaseElev) / 2),
            color: '#38bdf8',
          },
          {
            text: 'Crystalline Basement Top',
            anchorX: pad.left + plotW * 0.78,
            targetX: xOf(rightQ.distKm),
            targetY: yOf(rightQ.basementElev) + 12,
            color: '#fda4af',
          },
        ],
        {
          left: pad.left,
          right: cssWidth - pad.right,
          top: pad.top,
          bottom: pad.top + plotH,
        }
      );
    }

    // X-axis distance ticks & A / B badges
    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';
    const xTicks = 4;
    for (let i = 0; i <= xTicks; i++) {
      const d = (totalDist * i) / xTicks;
      const x = xOf(d);
      ctx.textAlign = i === 0 ? 'left' : (i === xTicks ? 'right' : 'center');
      ctx.fillText(`${d.toFixed(1)} km`, x, pad.top + plotH + 7);
    }

    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#34d399';
    ctx.textAlign = 'left';
    ctx.fillText('A', pad.left + 3, 5);
    ctx.fillStyle = '#f43f5e';
    ctx.textAlign = 'right';
    ctx.fillText('B', cssWidth - pad.right - 3, 5);

    if (transectHoverIdx >= 0 && transectHoverIdx < resolved.length) {
      const hs = resolved[transectHoverIdx];
      if (Number.isFinite(hs.elev)) {
        const hx = xOf(hs.distKm);
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, pad.top);
        ctx.lineTo(hx, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, yOf(hs.elev), 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#fb7185';
        ctx.beginPath();
        ctx.arc(hx, yOf(hs.basementElev), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawTransectCanvas(transectData) {
    const canvas = dom.transectCanvas;
    if (!canvas || !transectData?.samples?.length) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width > 40 ? rect.width : 390;
    const cssHeight = rect.height > 40 ? rect.height : 270;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const validSamples = transectData.samples.filter((s) => Number.isFinite(s.elev));
    if (!validSamples.length) return;

    if (transectDepthMode === 'deep') {
      drawDeepSeismicCanvas(ctx, cssWidth, cssHeight, transectData, validSamples);
      return;
    }

    const pad = { top: 20, right: 18, bottom: 28, left: 46 };
    const plotW = cssWidth - pad.left - pad.right;
    const plotH = cssHeight - pad.top - pad.bottom;

    let minY = Infinity;
    let maxY = -Infinity;
    for (const s of validSamples) {
      if (s.bedrockElev < minY) minY = s.bedrockElev;
      if (s.drillBottomElev < minY) minY = s.drillBottomElev;
      if (s.elev > maxY) maxY = s.elev;
    }
    const ySpan = Math.max(40, maxY - minY);
    minY = Math.floor((minY - ySpan * 0.08) / 20) * 20;
    maxY = Math.ceil((maxY + ySpan * 0.1) / 20) * 20;

    const totalDist = Math.max(0.1, transectData.totalDistKm || validSamples[validSamples.length - 1].distKm);
    const xOf = (dist) => pad.left + (dist / totalDist) * plotW;
    const yOf = (elev) => pad.top + ((maxY - elev) / Math.max(1, maxY - minY)) * plotH;

    transectPlotMeta = { pad, plotW, plotH, totalDist, minY, maxY, samples: transectData.samples };

    // Background sky gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssHeight);
    bgGrad.addColorStop(0, '#070c17');
    bgGrad.addColorStop(1, '#0b1325');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Subtle elevation gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    const ySteps = 4;
    for (let i = 0; i <= ySteps; i++) {
      const val = minY + ((maxY - minY) * i) / ySteps;
      const y = yOf(val);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(cssWidth - pad.right, y);
      ctx.stroke();
      ctx.fillText(`${Math.round(val)}m`, pad.left - 6, y);
    }

    // Lithology vertical strata bands from surface down to bottom of plot
    const samples = transectData.samples;
    const stepW = plotW / Math.max(1, samples.length - 1);
    for (let i = 0; i < samples.length - 1; i++) {
      const s0 = samples[i];
      const s1 = samples[i + 1];
      if (!Number.isFinite(s0.elev) || !Number.isFinite(s1.elev)) continue;
      const x0 = xOf(s0.distKm);
      const x1 = Math.max(x0 + 1, xOf(s1.distKm) + 0.6);
      ctx.fillStyle = s0.lithColor || '#38bdf8';
      ctx.globalAlpha = 0.24;
      ctx.beginPath();
      ctx.moveTo(x0, yOf(s0.elev));
      ctx.lineTo(x1, yOf(s1.elev));
      ctx.lineTo(x1, pad.top + plotH);
      ctx.lineTo(x0, pad.top + plotH);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Saturated Zone fill between Water Table and Drill Bottom Horizon
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.beginPath();
    let startedSat = false;
    for (const s of samples) {
      if (!Number.isFinite(s.waterTableElev)) continue;
      const x = xOf(s.distKm);
      const y = yOf(s.waterTableElev);
      if (!startedSat) {
        ctx.moveTo(x, y);
        startedSat = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    for (let i = samples.length - 1; i >= 0; i--) {
      const s = samples[i];
      if (!Number.isFinite(s.drillBottomElev)) continue;
      ctx.lineTo(xOf(s.distKm), yOf(s.drillBottomElev));
    }
    ctx.closePath();
    ctx.fill();

    // Bedrock fill below drill bottom horizon
    ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx.beginPath();
    let startedBed = false;
    for (const s of samples) {
      if (!Number.isFinite(s.drillBottomElev)) continue;
      const x = xOf(s.distKm);
      const y = yOf(s.drillBottomElev);
      if (!startedBed) {
        ctx.moveTo(x, y);
        startedBed = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.lineTo(pad.left + plotW, pad.top + plotH);
    ctx.lineTo(pad.left, pad.top + plotH);
    ctx.closePath();
    ctx.fill();

    // Drill Bottom Horizon dashed amber line
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    let startedDrill = false;
    for (const s of samples) {
      if (!Number.isFinite(s.drillBottomElev)) continue;
      const x = xOf(s.distKm);
      const y = yOf(s.drillBottomElev);
      if (!startedDrill) {
        ctx.moveTo(x, y);
        startedDrill = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.restore();

    // Static Water Table line (cyan)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let startedSwl = false;
    for (const s of samples) {
      if (!Number.isFinite(s.waterTableElev)) continue;
      const x = xOf(s.distKm);
      const y = yOf(s.waterTableElev);
      if (!startedSwl) {
        ctx.moveTo(x, y);
        startedSwl = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // Ground Surface Elevation line (crisp light slate)
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    let startedSurf = false;
    for (const s of samples) {
      if (!Number.isFinite(s.elev)) continue;
      const x = xOf(s.distKm);
      const y = yOf(s.elev);
      if (!startedSurf) {
        ctx.moveTo(x, y);
        startedSurf = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    // X-axis distance ticks & A / B markers
    ctx.fillStyle = '#94a3b8';
    ctx.textBaseline = 'top';
    const xTicks = 4;
    for (let i = 0; i <= xTicks; i++) {
      const d = (totalDist * i) / xTicks;
      const x = xOf(d);
      ctx.textAlign = i === 0 ? 'left' : (i === xTicks ? 'right' : 'center');
      ctx.fillText(`${d.toFixed(1)} km`, x, pad.top + plotH + 7);
    }

    // A / B Endpoint Badges
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillStyle = '#34d399';
    ctx.textAlign = 'left';
    ctx.fillText('A', pad.left + 3, 5);
    ctx.fillStyle = '#f43f5e';
    ctx.textAlign = 'right';
    ctx.fillText('B', cssWidth - pad.right - 3, 5);

    // Interactive Hover Crosshair
    if (transectHoverIdx >= 0 && transectHoverIdx < samples.length) {
      const hs = samples[transectHoverIdx];
      if (Number.isFinite(hs.elev)) {
        const hx = xOf(hs.distKm);
        ctx.save();
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, pad.top);
        ctx.lineTo(hx, pad.top + plotH);
        ctx.stroke();
        ctx.restore();

        // Dots on ground and water table
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(hx, yOf(hs.elev), 3.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(hx, yOf(hs.waterTableElev), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function renderTransect(transectData) {
    if (!transectData?.samples?.length) return;
    currentTransect = transectData;

    const wasDrawing = isDrawingTransect;
    setTransectDrawingUI(false);

    const valid = transectData.samples.filter((s) => Number.isFinite(s.elev));
    if (valid.length) {
      const minElev = Math.min(...valid.map((s) => s.elev));
      const maxElev = Math.max(...valid.map((s) => s.elev));
      const meanSwl = valid.reduce((acc, s) => acc + (s.swl || 0), 0) / valid.length;
      const maxYield = Math.max(...valid.map((s) => s.yieldDay || 0));

      if (dom.transectDistBadge) dom.transectDistBadge.textContent = `${formatNum(transectData.totalDistKm, 2)} km`;
      if (dom.transectElevSpan) dom.transectElevSpan.textContent = `${Math.round(minElev)}–${Math.round(maxElev)} m`;
      if (dom.transectMeanSwl) dom.transectMeanSwl.textContent = `${formatNum(meanSwl, 1)} m`;
      if (dom.transectMaxYield) dom.transectMaxYield.textContent = `${formatNum(maxYield)} m³/day`;
    }

    if (wasDrawing) {
      setActiveTab('transect');
      showToast('Custom A → B cross-section profile updated', 'fa-wave-square');
    } else if (activeTab === 'transect') {
      requestAnimationFrame(() => drawTransectCanvas(transectData));
    }
  }

  // =========================================================================
  // 6. Boreholes Table & Chart.js Comparison Chart
  // =========================================================================

  function getFilteredSortedBoreholes() {
    const q = bhFilterText.trim().toLowerCase();
    const list = boreholes.filter((b) => {
      if (bhTierFilter !== 'all') {
        const tier = getTierInfo(b.yield_m3_hr).key;
        if (tier !== bhTierFilter) return false;
      }
      if (!q) return true;
      return (
        String(b.code || '').toLowerCase().includes(q) ||
        String(b.name || '').toLowerCase().includes(q) ||
        String(b.wellfield || '').toLowerCase().includes(q) ||
        String(b.aquifer || '').toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      const va = a[bhSortKey];
      const vb = b[bhSortKey];
      let cmp = 0;
      if (typeof va === 'number' && typeof vb === 'number') {
        cmp = va - vb;
      } else {
        cmp = String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true });
      }
      return bhSortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }

  function renderBoreholeTable() {
    if (!dom.bhTableBody) return;
    const rows = getFilteredSortedBoreholes();
    if (dom.bhCountPill) dom.bhCountPill.textContent = `${rows.length} / ${boreholes.length}`;

    if (!rows.length) {
      dom.bhTableBody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:16px;color:#94a3b8;">No boreholes match filter criteria.</td></tr>`;
      return;
    }

    dom.bhTableBody.innerHTML = rows
      .map((bh) => {
        const tier = getTierInfo(bh.yield_m3_hr);
        const isSel = selectedBoreholeCode && String(bh.code).toUpperCase() === selectedBoreholeCode.toUpperCase();
        return `
          <tr data-bh-code="${escapeHtml(bh.code)}" class="${isSel ? 'is-selected' : ''}" tabindex="0">
            <td data-label="Code"><span class="bh-code-badge">${escapeHtml(bh.code)}</span></td>
            <td data-label="Wellfield">${escapeHtml(bh.wellfield || bh.name)}</td>
            <td data-label="SWL (m)" class="mono-val">${formatNum(bh.swl_m, 1)}</td>
            <td data-label="Depth (m)" class="mono-val">${formatNum(bh.depth_m)}</td>
            <td data-label="Yield (m³/hr)"><span class="bh-tier-pill ${tier.cls}">${formatNum(bh.yield_m3_hr, 1)}</span></td>
            <td data-label="TDS (mg/L)" class="mono-val">${formatNum(bh.tds_mg_l)}</td>
          </tr>
        `;
      })
      .join('');
  }

  function renderBoreholeChart() {
    if (!dom.bhChartCanvas || typeof Chart === 'undefined') return;
    const list = getFilteredSortedBoreholes();

    const points = list.map((bh) => ({
      x: Number(bh.depth_m) || 0,
      y: Number(bh.yield_m3_hr) || 0,
      code: bh.code,
      wellfield: bh.wellfield,
      tierColor: getTierInfo(bh.yield_m3_hr).color,
      isSelected: selectedBoreholeCode && String(bh.code).toUpperCase() === selectedBoreholeCode.toUpperCase(),
    }));

    const dataConfig = {
      datasets: [
        {
          label: 'Reference Boreholes',
          data: points,
          backgroundColor: points.map((p) => p.tierColor),
          borderColor: points.map((p) => (p.isSelected ? '#ffffff' : 'rgba(255,255,255,0.45)')),
          borderWidth: points.map((p) => (p.isSelected ? 2.5 : 1)),
          pointRadius: points.map((p) => (p.isSelected ? 7.5 : 5)),
          pointHoverRadius: 7.5,
        },
      ],
    };

    if (bhChart) {
      bhChart.data = dataConfig;
      bhChart.update('none');
      return;
    }

    bhChart = new Chart(dom.bhChartCanvas, {
      type: 'scatter',
      data: dataConfig,
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(10, 15, 28, 0.95)',
            borderColor: 'rgba(56, 189, 248, 0.4)',
            borderWidth: 1,
            callbacks: {
              label(ctx) {
                const raw = ctx.raw;
                return `${raw.code} (${raw.wellfield}): ${raw.y} m³/hr @ ${raw.x} m`;
              },
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'Drill Depth (m)', color: '#94a3b8', font: { size: 10 } },
            ticks: { color: '#94a3b8', font: { size: 10 } },
            grid: { color: 'rgba(148, 163, 184, 0.1)' },
          },
          y: {
            title: { display: true, text: 'Yield (m³/hr)', color: '#94a3b8', font: { size: 10 } },
            ticks: { color: '#94a3b8', font: { size: 10 } },
            grid: { color: 'rgba(148, 163, 184, 0.1)' },
          },
        },
      },
    });
  }

  function selectBorehole(bh) {
    if (!bh) return;
    selectedBoreholeCode = bh.code || null;
    renderBoreholeTable();
    if (activeTab === 'boreholes') {
      renderBoreholeChart();
    }
  }

  function activateBoreholeSelection(bh) {
    if (!bh) return;
    selectBorehole(bh);
    mapEngine?.highlightBorehole?.(bh.code);
    if (Number.isFinite(bh.lat) && Number.isFinite(bh.lng)) {
      mapEngine?.selectPoint?.(bh.lat, bh.lng);
    }
  }

  // =========================================================================
  // 6b. WATEX Satellite Scan Tab (Provenance, Top 8 Targets, Seismic & Faults)
  // =========================================================================

  function selectTarget(target) {
    const rank = Number(target?.rank ?? target);
    selectedTargetRank = Number.isFinite(rank) ? rank : null;
    if (!dom.satTargetsList) return;
    const cards = dom.satTargetsList.querySelectorAll('.target-card[data-target-rank]');
    for (const card of cards) {
      const match = selectedTargetRank !== null && Number(card.dataset.targetRank) === selectedTargetRank;
      card.classList.toggle('is-selected', match);
    }
  }

  function renderSatellitePanel() {
    const satMeta = seismicContext?.satelliteMeta || {};
    const seisMeta = seismicContext?.seismicMeta || {};
    const events = Array.isArray(seismicContext?.seismicEvents) ? seismicContext.seismicEvents : [];
    const faults = Array.isArray(seismicContext?.faults) ? seismicContext.faults : [];

    const rawMetrics = hydroMath?.getValidationMetrics?.() || {};
    const val = rawMetrics?.validation ?? (rawMetrics?.swl_rmse_m !== undefined ? rawMetrics : gridData?.meta?.validation) ?? null;
    const tier1Meta = rawMetrics?.tier1 ?? gridData?.meta?.tier1 ?? null;
    const swimsFallbackTotal = (vectorsData?.features || []).filter((f) => f?.properties?.feature_type === 'swims_well').length;
    const swimsSummary = hydroMath?.getSwimsSummary?.() || { total: swimsFallbackTotal };
    const swimsCount = swimsSummary?.total || swimsFallbackTotal || 0;
    const vesCount = getVesStationsList().length;

    const swimsChipLabel = dom.layerChips.find((c) => c.dataset.layer === 'swims')?.querySelector('span:last-child');
    if (swimsChipLabel && swimsCount > 0) {
      swimsChipLabel.textContent = `SWIMS (${formatNum(swimsCount)})`;
    }
    const vesChipLabel = dom.layerChips.find((c) => c.dataset.layer === 'ves')?.querySelector('span:last-child');
    if (vesChipLabel && vesCount > 0) {
      vesChipLabel.textContent = `VES (${formatNum(vesCount)})`;
    }

    // 1. Sensor Provenance Pills (Tier-1 Multi-Sensor)
    if (dom.satProvenancePills) {
      const landsatSpan = tier1Meta?.landsat_years || '2021–25';
      const usgsCount = seisMeta.usgs_event_count ?? events.length;
      const goslCount = seisMeta.gosl_points_total ?? 46;
      dom.satProvenancePills.innerHTML = `
        <span class="prov-pill"><i class="fa-solid fa-mountain" aria-hidden="true"></i> COP-30 30m DEM</span>
        <span class="prov-pill"><i class="fa-solid fa-tower-broadcast" aria-hidden="true"></i> ALOS-2 L-Band</span>
        <span class="prov-pill"><i class="fa-solid fa-earth-africa" aria-hidden="true"></i> MODIS 5-Yr (${escapeHtml(landsatSpan)})</span>
        <span class="prov-pill"><i class="fa-solid fa-wave-square" aria-hidden="true"></i> Sentinel-1A SAR</span>
        <span class="prov-pill"><i class="fa-solid fa-layer-group" aria-hidden="true"></i> ESA WorldCover 10m</span>
        <span class="prov-pill"><i class="fa-solid fa-seedling" aria-hidden="true"></i> ISRIC SoilGrids</span>
        <span class="prov-pill"><i class="fa-solid fa-database" aria-hidden="true"></i> ${escapeHtml(formatNum(swimsCount))} SWIMS Wells</span>
        <span class="prov-pill"><i class="fa-solid fa-bolt" aria-hidden="true"></i> USGS (${escapeHtml(usgsCount)}) · WB GoSL (${escapeHtml(goslCount)})</span>
      `;
    }

    // 1b. Model Accuracy (LOOCV Kriging)
    if (dom.loocvMethodBadge) {
      dom.loocvMethodBadge.textContent = `LOOCV n=${boreholes.length}`;
    }
    if (dom.loocvSwl) {
      dom.loocvSwl.textContent = val && Number.isFinite(Number(val.swl_rmse_m))
        ? `±${formatNum(val.swl_rmse_m, 1)} m · R² ${formatNum(val.swl_r2, 2)}`
        : '--';
    }
    if (dom.loocvDrill) {
      dom.loocvDrill.textContent = val && Number.isFinite(Number(val.drill_rmse_m))
        ? `±${formatNum(val.drill_rmse_m, 1)} m`
        : '--';
    }
    if (dom.loocvYield) {
      dom.loocvYield.textContent = val && Number.isFinite(Number(val.yield_rmse_m3hr))
        ? `±${formatNum(val.yield_rmse_m3hr, 1)} m³/hr`
        : '--';
    }
    if (dom.loocvTds) {
      dom.loocvTds.textContent = val && Number.isFinite(Number(val.tds_rmse_mgl))
        ? `±${formatNum(val.tds_rmse_mgl, 0)} mg/L`
        : '--';
    }
    if (dom.loocvFooter) {
      const gridRows = Number(gridData?.meta?.rows) || 144;
      const gridCols = Number(gridData?.meta?.cols) || 256;
      const totalCells = gridRows * gridCols;
      const cellResM = Math.round(Number(gridData?.meta?.cell_size_m?.x) || 2700);
      const totalWells = boreholes.length + swimsCount;
      dom.loocvFooter.textContent = `${formatNum(totalCells)} cells @ ${formatNum(cellResM)} m · ${boreholes.length} calibrated + ${formatNum(swimsCount)} SWIMS = ${formatNum(totalWells)} wells`;
    }

    // 2. Ranked Exploration Targets
    if (dom.satTargetsCount) {
      dom.satTargetsCount.textContent = explorationTargets.length
        ? `${explorationTargets.length} Ranked`
        : 'Pending Pipeline';
    }

    if (dom.satTargetsList) {
      if (!explorationTargets.length) {
        dom.satTargetsList.innerHTML = `<div style="font-size:11.5px;color:#94a3b8;padding:6px 2px;">Run satellite fusion pipeline to populate ranked exploration targets.</div>`;
      } else {
        dom.satTargetsList.innerHTML = explorationTargets
          .map((t) => {
            const rank = Number(t.rank) || 0;
            const isSel = selectedTargetRank === rank;
            const risk = t.salinity_risk || 'Moderate';
            const riskCls = getSalinityRiskClass(risk);
            const rawSlope = t.slope_deg;
            const hasSlope =
              rawSlope !== null &&
              rawSlope !== undefined &&
              rawSlope !== '' &&
              Number.isFinite(Number(rawSlope));
            const terrainClass =
              typeof t.terrain_class === 'string' && t.terrain_class.trim()
                ? t.terrain_class.trim()
                : '';
            const terrainDetail = [terrainClass, hasSlope ? `${formatNum(rawSlope, 1)}°` : '']
              .filter(Boolean)
              .join(' · ');
            const terrainBadge = terrainDetail
              ? `<span class="salinity-risk-pill" style="background:rgba(56,189,248,0.14);color:#7dd3fc;border:1px solid rgba(56,189,248,0.34);white-space:normal;">${escapeHtml(terrainDetail)}</span>`
              : '';
            return `
              <button type="button" class="target-card ${isSel ? 'is-selected' : ''}" data-target-rank="${escapeHtml(rank)}">
                <div class="target-card-top">
                  <div class="target-id-group">
                    <span class="target-rank-badge">#${escapeHtml(rank)}</span>
                    <div class="target-title-wrap">
                      <div class="target-name">${escapeHtml(t.code || `EXP-0${rank}`)} — ${escapeHtml(t.name || 'Exploration Target')}</div>
                      <div class="target-basin">${escapeHtml(t.basin || t.lithology || 'Somaliland Rift Basin')}</div>
                    </div>
                  </div>
                  <span class="target-score-badge">${formatNum(t.target_score)}/100</span>
                </div>
                <div class="target-card-metrics">
                  <span>SWL ${formatNum(t.swl_m, 1)}m · Drill ${formatNum(t.drill_depth_m)}m</span>
                  <span>Est. ${formatNum(t.est_yield_day)} m³/day</span>
                  ${terrainBadge}
                  <span class="salinity-risk-pill ${riskCls}">${escapeHtml(risk)} Salinity</span>
                </div>
              </button>
            `;
          })
          .join('');
      }
    }

    // 3. Seismic & Rift Basin Context
    if (dom.satUsgsSummary) {
      const count = seisMeta.usgs_event_count ?? events.length;
      const maxMag = seisMeta.max_magnitude ?? (events.length ? Math.max(...events.map((e) => Number(e.mag) || 0)) : null);
      const nearestKm = seisMeta.nearest_event_km;
      const magStr = Number.isFinite(Number(maxMag)) && Number(maxMag) > 0 ? `Max M${formatNum(maxMag, 1)}` : 'M3.0+';
      const distStr = Number.isFinite(Number(nearestKm)) ? ` · ${formatNum(nearestKm, 0)} km` : '';
      dom.satUsgsSummary.textContent = `${count} quakes · ${magStr}${distStr}`;
    }

    if (dom.satGoslSummary) {
      const regionalGosl = boreholes.filter((b) => String(b.source || '').toLowerCase().includes('world bank')).length;
      const totalGosl = seisMeta.gosl_points_total ?? 46;
      dom.satGoslSummary.textContent = `${totalGosl} GoSL (${regionalGosl} local)`;
    }

    if (dom.satFaultsList) {
      const displayFaults = faults.length
        ? faults
        : [
            { name: 'Geed Deeble Graben Bounding Fault', fault_type: 'Normal Rift', trend: 'WNW–ESE', estimated_throw_m: 180, hydro_role: 'Controls thick alluvial-sandstone graben recharge.' },
            { name: 'Laasdhure–Hora Haadley Rift Step Fault', fault_type: 'Step Fault', trend: 'NW–SE', estimated_throw_m: 140, hydro_role: 'Stepped fault blocks funnel north-flowing wadi underflow.' },
            { name: 'Xumbo Weyne Sub-Basalt Structural Fault', fault_type: 'Sub-Basalt Fault', trend: 'E–W', estimated_throw_m: 110, hydro_role: 'Fractured volcanic-sedimentary confined aquifer conduit.' },
            { name: 'Hargeisa Horst Northern Escarpment Fault', fault_type: 'Escarpment Fault', trend: 'WNW–ESE', estimated_throw_m: 95, hydro_role: 'Separates shallow urban wadis from northern basin step.' },
            { name: 'Berbera–Odewayne Rift Hinge Trend', fault_type: 'Rift Hinge', trend: 'NW–SE', estimated_throw_m: 160, hydro_role: 'Regional Gulf of Aden rift fracture architecture.' },
          ];

      dom.satFaultsList.innerHTML = displayFaults
        .map((f, idx) => {
          const p = f.properties || f;
          const metaParts = [p.trend, p.fault_type, p.estimated_throw_m ? `${p.estimated_throw_m}m throw` : null].filter(Boolean);
          return `
            <button type="button" class="fault-item" data-fault-idx="${idx}">
              <div class="fault-item-head">
                <span class="fault-item-name">${escapeHtml(p.name || 'Somaliland Rift Fault')}</span>
                <span class="fault-item-meta">${escapeHtml(metaParts.join(' · '))}</span>
              </div>
              <div class="fault-item-role">${escapeHtml(p.hydro_role || p.basin || 'Structural groundwater conduit')}</div>
            </button>
          `;
        })
        .join('');
    }
  }

  // =========================================================================
  // 6c. Tier-2 Field Lab (VES Sounding, Live Kriging Upload, Pumping Test)
  // =========================================================================

  function getVesStationsList() {
    const fromMath = hydroMath?.getVesStations?.();
    if (Array.isArray(fromMath) && fromMath.length) return fromMath;
    const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];
    return features
      .filter((f) => f?.properties?.feature_type === 'ves_station')
      .map((f) => {
        const coords = f.geometry?.coordinates || [];
        return {
          ...f.properties,
          lng: Number(f.properties?.lng ?? coords[0]),
          lat: Number(f.properties?.lat ?? coords[1]),
        };
      });
  }

  function normalizeVesPayload(raw) {
    if (!raw) return null;
    const props = raw.properties || raw;
    const ab2 = Array.isArray(props.ab2_m) ? props.ab2_m.map(Number) : [];
    const rho = Array.isArray(props.rho_a) ? props.rho_a.map(Number) : [];
    if (!ab2.length || ab2.length !== rho.length) return null;

    const interpreted = typeof interpretVesCurve === 'function'
      ? interpretVesCurve(ab2, rho)
      : null;

    const layers = Array.isArray(props.layers) && props.layers.length
      ? props.layers
      : interpreted?.layers || [];
    const aquiferTopM = props.aquifer_top_m ?? props.aquiferTopM ?? interpreted?.aquiferTopM ?? '--';
    const aquiferBottomM = props.aquifer_bottom_m ?? props.aquiferBottomM ?? interpreted?.aquiferBottomM ?? '--';
    const aquiferRhoOhmM = props.aquifer_rho_ohm_m ?? props.aquiferRhoOhmM ?? interpreted?.aquiferRhoOhmM ?? '--';
    const salinityFlag = props.salinity_flag ?? props.salinityFlag ?? interpreted?.salinityFlag ?? 'Moderate';

    return {
      code: props.code || 'CUSTOM-VES',
      name: props.name || 'Custom VES Sounding',
      basin: props.basin || 'Somaliland',
      ab2_m: ab2,
      rho_a: rho,
      layers,
      aquiferTopM,
      aquiferBottomM,
      aquiferRhoOhmM,
      salinityFlag,
      maxAb2: props.max_ab2_m || Math.max(...ab2),
    };
  }

  function populateVesDropdown() {
    if (!dom.vesSelect) return;
    const stations = getVesStationsList();
    if (!stations.length) {
      dom.vesSelect.innerHTML = '<option value="">No VES stations loaded (use Sample VES)</option>';
      const parsed = parseVesCSV(SAMPLE_VES_CSV);
      if (parsed?.ab2_m?.length) {
        const interp = interpretVesCurve(parsed.ab2_m, parsed.rho_a);
        activeVesData = normalizeVesPayload({ code: 'SAMPLE-VES', name: 'Sample Schlumberger VES', ...interp });
        renderVesReadouts();
      }
      return;
    }

    dom.vesSelect.innerHTML = stations
      .map((s) => `<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} — ${escapeHtml(s.name || s.basin)}</option>`)
      .join('');

    const first = normalizeVesPayload(stations[0]);
    if (first) {
      activeVesData = first;
      renderVesReadouts();
    }
  }

  function getVesFlagClass(flag) {
    const f = String(flag || '').toLowerCase();
    if (f.includes('brackish') || f.includes('risk') || f.includes('elevated')) return 'sustain-risk';
    if (f.includes('moderate') || f.includes('fair')) return 'sustain-watch';
    return 'sustain-good';
  }

  function renderVesReadouts() {
    if (!activeVesData) return;
    if (dom.vesSalinityBadge) {
      dom.vesSalinityBadge.textContent = activeVesData.salinityFlag;
      dom.vesSalinityBadge.className = `sustain-badge ${getVesFlagClass(activeVesData.salinityFlag)}`;
    }
    if (dom.vesWindowSummary) {
      dom.vesWindowSummary.textContent = `${activeVesData.code} (${activeVesData.basin}) · Target Aquifer: ${activeVesData.aquiferTopM}–${activeVesData.aquiferBottomM} m @ ${activeVesData.aquiferRhoOhmM} Ω·m · AB/2 max ${formatNum(activeVesData.maxAb2)} m`;
    }
    if (dom.vesLayersList) {
      dom.vesLayersList.innerHTML = (activeVesData.layers || [])
        .map((layer) => {
          const cls = getVesFlagClass(layer.flag);
          const botStr = Number.isFinite(Number(layer.bottom_m)) ? `${layer.bottom_m} m` : '∞';
          return `
            <div class="t2-layer-row">
              <span class="t2-layer-depth">${escapeHtml(layer.top_m)}–${escapeHtml(botStr)}</span>
              <span class="t2-layer-name" title="${escapeHtml(layer.label)}">${escapeHtml(layer.label)}</span>
              <span class="t2-layer-rho ${cls}">${formatNum(layer.rho_ohm_m, 1)} Ω·m</span>
            </div>
          `;
        })
        .join('');
    }
    if (activeTab === 'tier2') {
      requestAnimationFrame(() => drawVesCanvas());
    }
  }

  function drawVesCanvas() {
    const canvas = dom.vesCanvas;
    if (!canvas || !activeVesData?.ab2_m?.length) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width > 40 ? rect.width : 390;
    const cssHeight = rect.height > 40 ? rect.height : 210;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { top: 18, right: 16, bottom: 32, left: 46 };
    const plotW = cssWidth - pad.left - pad.right;
    const plotH = cssHeight - pad.top - pad.bottom;

    const ab2 = activeVesData.ab2_m;
    const rho = activeVesData.rho_a;

    const minLogX = Math.log10(1);
    const maxLogX = Math.log10(Math.max(500, Math.max(...ab2) * 1.15));
    const minRho = Math.min(3, ...rho) * 0.75;
    const maxRho = Math.max(250, ...rho) * 1.25;
    const minLogY = Math.log10(Math.max(1, minRho));
    const maxLogY = Math.log10(maxRho);

    const xOf = (val) => pad.left + ((Math.log10(Math.max(1, val)) - minLogX) / (maxLogX - minLogX)) * plotW;
    const yOf = (val) => pad.top + ((maxLogY - Math.log10(Math.max(1, val))) / (maxLogY - minLogY)) * plotH;

    // Background
    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Fresh Aquifer Resistivity Window (22–95 Ohm·m)
    const yWinTop = yOf(Math.min(maxRho, 95));
    const yWinBot = yOf(Math.max(minRho, 22));
    if (yWinBot > yWinTop) {
      ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
      ctx.fillRect(pad.left, yWinTop, plotW, yWinBot - yWinTop);
      ctx.font = '600 9px "Inter", sans-serif';
      ctx.fillStyle = '#34d399';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('Fresh Aquifer Window (22–95 Ω·m)', cssWidth - pad.right - 4, yWinTop + 3);
    }

    // Log gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';

    const xTicks = [1.5, 5, 15, 40, 100, 200, 400];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const xt of xTicks) {
      if (xt > 10 ** maxLogX) continue;
      const x = xOf(xt);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.fillText(String(xt), x, pad.top + plotH + 4);
    }

    const yTicks = [5, 10, 20, 50, 100, 200, 400].filter((yt) => yt >= minRho && yt <= maxRho);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const yt of yTicks) {
      const y = yOf(yt);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(cssWidth - pad.right, y);
      ctx.stroke();
      ctx.fillText(String(yt), pad.left - 5, y);
    }

    // Axis titles
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 9.5px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('AB/2 Electrode Half-Spacing (m, log scale)', pad.left + plotW / 2, cssHeight - 2);

    ctx.save();
    ctx.translate(11, pad.top + plotH / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    ctx.fillText('ρa (Ω·m)', 0, 0);
    ctx.restore();

    // Sounding curve
    ctx.strokeStyle = '#a855f7';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < ab2.length; i++) {
      const x = xOf(ab2[i]);
      const y = yOf(rho[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Data points
    for (let i = 0; i < ab2.length; i++) {
      const x = xOf(ab2[i]);
      const y = yOf(rho[i]);
      ctx.fillStyle = '#38bdf8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(x, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  function selectVes(ves) {
    if (!ves) return;
    const code = typeof ves === 'string' ? ves : (ves.code || ves.properties?.code);
    const stations = getVesStationsList();
    const matched = code
      ? stations.find((s) => String(s.code).toUpperCase() === String(code).toUpperCase())
      : null;
    const normalized = normalizeVesPayload(matched || ves);
    if (!normalized) return;

    activeVesData = normalized;
    if (dom.vesSelect && matched) {
      dom.vesSelect.value = matched.code;
    }
    setActiveTab('tier2');
    renderVesReadouts();
  }

  function renderLiveKrigingCard(report = null) {
    const rawMetrics = hydroMath?.getValidationMetrics?.() || {};
    const baseVal = rawMetrics?.validation ?? (rawMetrics?.swl_rmse_m !== undefined ? rawMetrics : gridData?.meta?.validation) ?? {};
    const activeReport = report || hydroMath?.getLiveCalibrationReport?.() || null;

    const bSwl = activeReport?.before?.swlRmse ?? baseVal?.swl_rmse_m;
    const bYield = activeReport?.before?.yieldRmse ?? baseVal?.yield_rmse_m3hr;
    const bTds = activeReport?.before?.tdsRmse ?? baseVal?.tds_rmse_mgl;

    const aSwl = activeReport?.after?.swlRmse;
    const aYield = activeReport?.after?.yieldRmse;
    const aTds = activeReport?.after?.tdsRmse;

    if (dom.krigingBeforeSwl) dom.krigingBeforeSwl.textContent = Number.isFinite(Number(bSwl)) ? `±${formatNum(bSwl, 2)} m` : '--';
    if (dom.krigingBeforeYield) dom.krigingBeforeYield.textContent = Number.isFinite(Number(bYield)) ? `±${formatNum(bYield, 2)} m³/h` : '--';
    if (dom.krigingBeforeTds) dom.krigingBeforeTds.textContent = Number.isFinite(Number(bTds)) ? `±${formatNum(bTds, 0)} mg/L` : '--';

    if (activeReport && customBoreholeCount > 0) {
      if (dom.krigingAfterSwl) dom.krigingAfterSwl.textContent = Number.isFinite(Number(aSwl)) ? `±${formatNum(aSwl, 2)} m` : '--';
      if (dom.krigingAfterYield) dom.krigingAfterYield.textContent = Number.isFinite(Number(aYield)) ? `±${formatNum(aYield, 2)} m³/h` : '--';
      if (dom.krigingAfterTds) dom.krigingAfterTds.textContent = Number.isFinite(Number(aTds)) ? `±${formatNum(aTds, 0)} mg/L` : '--';
      if (dom.krigingWellsActive) dom.krigingWellsActive.textContent = `${boreholes.length} + ${customBoreholeCount} custom`;
      if (dom.liveKrigingStatus) {
        dom.liveKrigingStatus.textContent = `Live Ordinary Kriging recalibrated with ${customBoreholeCount} field boreholes (${activeReport.totalPoints || boreholes.length + customBoreholeCount} active control wells).`;
      }
    } else {
      if (dom.krigingAfterSwl) dom.krigingAfterSwl.textContent = 'Baseline';
      if (dom.krigingAfterYield) dom.krigingAfterYield.textContent = 'Baseline';
      if (dom.krigingAfterTds) dom.krigingAfterTds.textContent = 'Baseline';
      if (dom.krigingWellsActive) dom.krigingWellsActive.textContent = `${boreholes.length} base`;
      if (dom.liveKrigingStatus) {
        dom.liveKrigingStatus.textContent = 'Baseline Ordinary Kriging active · Upload CSV or load 9 MoWRD / PSAWEN field wells to recalibrate.';
      }
    }
  }

  function applyLiveBoreholes(rows, sourceLabel) {
    if (!Array.isArray(rows) || !rows.length) {
      showToast('No valid borehole rows found in CSV', 'fa-triangle-exclamation');
      return;
    }
    customBoreholeCount = rows.length;
    const report = hydroMath?.applyCustomBoreholes?.(rows) || null;
    mapEngine?.renderCustomBoreholes?.(rows);

    if (currentSite?.inBounds && hydroMath?.samplePoint) {
      const updated = hydroMath.samplePoint(currentSite.lat, currentSite.lng);
      updateSiteDossier(updated);
    }
    if (currentTransect && hydroMath?.sampleTransect) {
      const updatedTransect = hydroMath.sampleTransect(
        currentTransect.latA,
        currentTransect.lngA,
        currentTransect.latB,
        currentTransect.lngB
      );
      renderTransect(updatedTransect);
    }
    renderLiveKrigingCard(report);
    showToast(`Live Kriging recalibrated with ${rows.length} ${sourceLabel}`, 'fa-check-double');
  }

  let latestPumpSim = null;

  function renderPumpSimulator() {
    if (!currentSite?.inBounds || typeof simulatePumpingTest !== 'function') return;
    const t2 = currentSite.tier2 || {};
    const T = Number.isFinite(Number(t2.transmissivityM2Day)) ? Number(t2.transmissivityM2Day) : 120;
    const Q = Math.max(0.5, Number(currentSite.yieldHr) || 15);
    const S = Number(dom.pumpStorativity?.value) || 0.0015;

    const sim = simulatePumpingTest({
      transmissivityM2Day: T,
      storativity: S,
      yieldM3Hr: Q,
      durationHrs: 72,
      wellRadiusM: 0.1,
    });
    latestPumpSim = sim;

    const locName = resolvePlaceName(currentSite.lat, currentSite.lng);
    if (dom.pumpSiteMeta) {
      dom.pumpSiteMeta.textContent = `${locName} · T = ${formatNum(T, 1)} m²/day · Q = ${formatNum(Q, 1)} m³/hr`;
    }
    if (dom.pumpDd24h) dom.pumpDd24h.textContent = `${formatNum(sim.drawdown24hM, 2)} m`;
    if (dom.pumpDd72h) dom.pumpDd72h.textContent = `${formatNum(sim.drawdown72hM, 2)} m`;
    if (dom.pumpSpecCap) dom.pumpSpecCap.textContent = `${formatNum(sim.specificCapacity, 2)} m³/hr/m`;
    if (dom.pumpConeRadius) dom.pumpConeRadius.textContent = `${formatNum(sim.coneRadiusM, 0)} m`;

    if (activeTab === 'tier2') {
      requestAnimationFrame(() => drawPumpCanvas());
    }
  }

  function drawPumpCanvas() {
    const canvas = dom.pumpCanvas;
    if (!canvas || !latestPumpSim?.points?.length) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width > 40 ? rect.width : 390;
    const cssHeight = rect.height > 40 ? rect.height : 185;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const pad = { top: 16, right: 16, bottom: 28, left: 46 };
    const plotW = cssWidth - pad.left - pad.right;
    const plotH = cssHeight - pad.top - pad.bottom;

    const pts = latestPumpSim.points;
    const maxDD = Math.max(2, Math.ceil(Math.max(...pts.map((p) => p.drawdownM)) * 1.15));

    const xOf = (hr) => pad.left + (hr / 72) * plotW;
    const yOf = (dd) => pad.top + (dd / maxDD) * plotH;

    ctx.fillStyle = '#060a14';
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    // Gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    ctx.font = '9.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const ySteps = 4;
    for (let i = 0; i <= ySteps; i++) {
      const dd = (maxDD * i) / ySteps;
      const y = yOf(dd);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(cssWidth - pad.right, y);
      ctx.stroke();
      ctx.fillText(`-${dd.toFixed(1)}m`, pad.left - 5, y);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const hr of [0, 12, 24, 36, 48, 60, 72]) {
      const x = xOf(hr);
      ctx.beginPath();
      ctx.moveTo(x, pad.top);
      ctx.lineTo(x, pad.top + plotH);
      ctx.stroke();
      ctx.fillText(`${hr}h`, x, pad.top + plotH + 5);
    }

    // Fill area above drawdown curve (water-level depression cone)
    ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
    ctx.beginPath();
    ctx.moveTo(xOf(0), pad.top);
    for (const p of pts) {
      ctx.lineTo(xOf(p.hr), yOf(p.drawdownM));
    }
    ctx.lineTo(xOf(72), pad.top);
    ctx.closePath();
    ctx.fill();

    // Drawdown curve
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xOf(pts[i].hr);
      const y = yOf(pts[i].drawdownM);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 24h and 72h markers
    const markers = [
      { hr: 24, dd: latestPumpSim.drawdown24hM, color: '#fbbf24' },
      { hr: 72, dd: latestPumpSim.drawdown72hM, color: '#34d399' },
    ];
    for (const m of markers) {
      if (!Number.isFinite(m.dd)) continue;
      const mx = xOf(m.hr);
      const my = yOf(m.dd);
      ctx.fillStyle = m.color;
      ctx.strokeStyle = '#060a14';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(mx, my, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // =========================================================================
  // 7. Search Autocomplete
  // =========================================================================

  let searchItems = [];
  let searchHighlightIdx = -1;

  function buildSearchSuggestions(query) {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const results = [];
    const coordMatch = parseCoordinateQuery(trimmed);
    if (coordMatch) {
      results.push({
        type: 'coord',
        title: `Jump to ${coordMatch.lat.toFixed(4)}°N, ${coordMatch.lng.toFixed(4)}°E`,
        sub: hydroMath?.inBounds(coordMatch.lat, coordMatch.lng)
          ? 'Inside Somaliland national grid'
          : 'Outside Somaliland & Puntland territory or coastal waters',
        tag: 'COORD',
        lat: coordMatch.lat,
        lng: coordMatch.lng,
      });
    }

    const q = trimmed.toLowerCase();
    for (const t of explorationTargets) {
      const hay = `${t.code || ''} #${t.rank} ${t.name || ''} ${t.basin || ''} ${t.lithology || ''} ${t.salinity_risk || ''}`.toLowerCase();
      if (hay.includes(q)) {
        results.push({
          type: 'target',
          title: `${t.code || `EXP-0${t.rank}`} — ${t.name || 'Exploration Target'}`,
          sub: `#${t.rank} · ${t.basin || 'Rift Basin'} · Score ${t.target_score}/100 · ${formatNum(t.est_yield_day)} m³/day`,
          tag: 'TARGET',
          lat: t.lat,
          lng: t.lng,
          target: t,
        });
      }
    }

    for (const p of places) {
      if (p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) {
        results.push({
          type: 'place',
          title: p.name,
          sub: `${p.category} · ${p.lat.toFixed(3)}°N, ${p.lng.toFixed(3)}°E`,
          tag: 'PLACE',
          lat: p.lat,
          lng: p.lng,
        });
      }
    }

    for (const b of boreholes) {
      const hay = `${b.code} ${b.name} ${b.wellfield} ${b.aquifer}`.toLowerCase();
      if (hay.includes(q)) {
        results.push({
          type: 'borehole',
          title: `${b.code} — ${b.name}`,
          sub: `${b.wellfield} · ${b.yield_m3_hr} m³/hr · SWL ${b.swl_m} m`,
          tag: 'BOREHOLE',
          lat: b.lat,
          lng: b.lng,
          bh: b,
        });
      }
    }

    return results.slice(0, 10);
  }

  function renderSearchPopover(items) {
    searchItems = items;
    searchHighlightIdx = items.length ? 0 : -1;

    if (!dom.searchResults || !dom.searchInput) return;
    if (!items.length) {
      dom.searchResults.hidden = true;
      dom.searchInput.setAttribute('aria-expanded', 'false');
      return;
    }

    dom.searchResults.innerHTML = items
      .map(
        (item, idx) => `
        <button type="button" class="search-item ${idx === 0 ? 'is-highlighted' : ''}" role="option" data-idx="${idx}">
          <div class="search-item-main">
            <span class="search-item-title">${escapeHtml(item.title)}</span>
            <span class="search-item-sub">${escapeHtml(item.sub)}</span>
          </div>
          <span class="search-item-tag ${item.type === 'target' ? 'search-item-tag-target' : ''}">${escapeHtml(item.tag)}</span>
        </button>
      `
      )
      .join('');
    dom.searchResults.hidden = false;
    dom.searchInput.setAttribute('aria-expanded', 'true');
  }

  function setMobileModeMenuOpen(open) {
    const isOpen = Boolean(open);
    dom.modeSwitcherNav?.classList.toggle('is-open', isOpen);
    dom.btnMobileMode?.setAttribute('aria-expanded', String(isOpen));
  }

  function setMobileSearchOpen(open) {
    const isOpen = Boolean(open);
    dom.searchCluster?.classList.toggle('is-open', isOpen);
    dom.btnMobileSearch?.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      requestAnimationFrame(() => dom.searchInput?.focus());
    } else if (dom.searchResults) {
      dom.searchResults.hidden = true;
      dom.searchInput?.setAttribute('aria-expanded', 'false');
    }
  }

  function setMobileToolsOpen(open) {
    if (!dom.mobileToolsMenu || !dom.btnMobileTools) return;
    const isOpen = Boolean(open);
    dom.mobileToolsMenu.hidden = !isOpen;
    dom.btnMobileTools.setAttribute('aria-expanded', String(isOpen));
  }

  function setExportMenuOpen(open) {
    if (!dom.exportMenu || !dom.btnExport) return;
    dom.exportMenu.hidden = !open;
    dom.btnExport.setAttribute('aria-expanded', String(open));
  }

  function closeMobilePopovers(except = null) {
    if (except !== 'mode') setMobileModeMenuOpen(false);
    if (except !== 'search') setMobileSearchOpen(false);
    if (except !== 'tools') setMobileToolsOpen(false);
    if (except !== 'export') setExportMenuOpen(false);
  }

  function setFocusMode(active) {
    const wantFocus = Boolean(active);
    if (wantFocus === focusModeActive) return;
    focusModeActive = wantFocus;

    if (wantFocus) {
      savedFocusStates = {
        drawerOpen: !dom.drawer?.classList.contains('is-collapsed'),
        legendOpen: !legendCollapsed,
        hud3dOpen: Boolean(dom.hud3dBody && !dom.hud3dBody.hidden),
      };
      setDrawerOpen(false);
      setLegendOpen(false);
      if (is3dActive) set3dPanelOpen(false);
    } else if (savedFocusStates) {
      setDrawerOpen(savedFocusStates.drawerOpen);
      setLegendOpen(savedFocusStates.legendOpen);
      if (is3dActive) set3dPanelOpen(savedFocusStates.hud3dOpen);
      savedFocusStates = null;
    }

    if (dom.btnFocusMode) {
      dom.btnFocusMode.classList.toggle('is-active', focusModeActive);
      dom.btnFocusMode.setAttribute('aria-pressed', String(focusModeActive));
      const iconEl = dom.btnFocusMode.querySelector('i');
      if (iconEl) {
        iconEl.className = focusModeActive ? 'fa-solid fa-compress' : 'fa-solid fa-expand';
      }
    }
  }

  function applySearchSelection(item) {
    if (!item) return;
    if (dom.searchResults) dom.searchResults.hidden = true;
    dom.searchInput?.setAttribute('aria-expanded', 'false');
    setMobileSearchOpen(false);

    if (item.type === 'target' && item.target) {
      selectTarget(item.target);
      if (typeof mapEngine?.focusTarget === 'function') {
        mapEngine.focusTarget(item.target.rank);
      } else if (Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
        mapEngine?.flyTo?.(item.lat, item.lng, 12);
        mapEngine?.selectPoint?.(item.lat, item.lng);
      }
      setActiveTab('dossier');
    } else if (item.type === 'borehole' && item.bh) {
      activateBoreholeSelection(item.bh);
      setActiveTab('dossier');
    } else if (Number.isFinite(item.lat) && Number.isFinite(item.lng)) {
      mapEngine?.flyTo?.(item.lat, item.lng, 13);
      mapEngine?.selectPoint?.(item.lat, item.lng);
      if (is3dActive && viewer3d) {
        viewer3d.focusLatLng(item.lat, item.lng, 22);
      }
      setActiveTab('dossier');
    }
  }

  // =========================================================================
  // 8. Wire Event Listeners
  // =========================================================================

  function bindEvents() {
    // Mode Switcher & Satellite Sub-Mode Pills
    for (const btn of dom.modeButtons) {
      btn.addEventListener('click', () => {
        setMobileModeMenuOpen(false);
        const mode = btn.dataset.mode;
        if (mode === 'elevation_3d') {
          set3DMode(true);
          return;
        }
        setModeUI(mode);
        mapEngine?.setMode?.(mode);
      });
    }

    dom.btnMobileMode?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !dom.modeSwitcherNav?.classList.contains('is-open');
      closeMobilePopovers('mode');
      setMobileModeMenuOpen(willOpen);
    });

    dom.btnMobileSearch?.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !dom.searchCluster?.classList.contains('is-open');
      closeMobilePopovers('search');
      setMobileSearchOpen(willOpen);
    });

    dom.btnToggleLegend?.addEventListener('click', () => {
      setLegendOpen(legendCollapsed);
    });

    dom.btnFocusMode?.addEventListener('click', () => {
      setFocusMode(!focusModeActive);
    });

    dom.btnOpen3dView?.addEventListener('click', () => {
      set3DMode(true);
      if (window.matchMedia('(max-width: 900px)').matches) {
        setDrawerOpen(false);
      }
    });

    dom.btn3dExit?.addEventListener('click', () => {
      setModeUI(last2dMode);
      mapEngine?.setMode?.(last2dMode);
    });

    dom.btn3dTogglePanel?.addEventListener('click', () => {
      if (!dom.hud3dBody) return;
      userToggled3dPanel = true;
      set3dPanelOpen(dom.hud3dBody.hidden);
    });

    for (const btn of dom.drape3dButtons) {
      btn.addEventListener('click', () => {
        sync3dDrape(btn.dataset.drape || 'satellite');
      });
    }

    dom.btn3dContours?.addEventListener('click', () => {
      sync3dContours(!current3dContoursEnabled);
    });

    for (const btn of dom.contour3dButtons) {
      btn.addEventListener('click', () => {
        sync3dContourInterval(Number(btn.dataset.interval) || 100);
      });
    }

    dom.slider3dExag?.addEventListener('input', () => {
      sync3dExag(Number(dom.slider3dExag.value));
    });

    dom.slider3dSlice?.addEventListener('input', () => {
      sync3dSlice(Number(dom.slider3dSlice.value));
    });

    dom.slider3dOpacity?.addEventListener('input', () => {
      sync3dOpacity(Number(dom.slider3dOpacity.value));
    });

    for (const chip of dom.layer3dChips) {
      chip.addEventListener('click', () => {
        const nextActive = !chip.classList.contains('is-active');
        chip.classList.toggle('is-active', nextActive);
        chip.setAttribute('aria-pressed', String(nextActive));
        viewer3d?.setLayerVisibility?.(chip.dataset['3dLayer'], nextActive);
      });
    }

    for (const btn of dom.cam3dButtons) {
      btn.addEventListener('click', () => {
        sync3dCam(btn.dataset.cam3d || 'all', false);
      });
    }

    for (const btn of dom.submodeButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode;
        setModeUI(mode);
        mapEngine?.setMode?.(mode);
      });
    }

    // Sat Scan Tab: Target Cards & Fault Systems
    dom.satTargetsList?.addEventListener('click', (e) => {
      const card = e.target.closest('.target-card[data-target-rank]');
      if (!card) return;
      const rank = Number(card.dataset.targetRank);
      const target = explorationTargets.find((t) => Number(t.rank) === rank);
      if (!target) return;
      selectTarget(target);
      setLayerChipUI('targets', true);
      mapEngine?.setLayerVisibility?.('targets', true);
      if (typeof mapEngine?.focusTarget === 'function') {
        mapEngine.focusTarget(rank);
      } else {
        mapEngine?.flyTo?.(target.lat, target.lng, 12);
        mapEngine?.selectPoint?.(target.lat, target.lng);
      }
    });

    dom.satFaultsList?.addEventListener('click', (e) => {
      const btn = e.target.closest('.fault-item[data-fault-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.faultIdx);
      const faults = Array.isArray(seismicContext?.faults) ? seismicContext.faults : [];
      const fault = faults[idx];
      if (!fault) return;
      setLayerChipUI('faults', true);
      mapEngine?.setLayerVisibility?.('faults', true);
      const mid = getFaultMidpoint(fault);
      if (mid && Number.isFinite(mid.lat) && Number.isFinite(mid.lng)) {
        mapEngine?.flyTo?.(mid.lat, mid.lng, 12);
        mapEngine?.selectPoint?.(mid.lat, mid.lng);
      }
    });

    // Drawer toggle, mobile peek bar & bottom-sheet swipe-down
    dom.btnToggleDrawer?.addEventListener('click', () => {
      const isCollapsed = dom.drawer?.classList.contains('is-collapsed');
      setDrawerOpen(Boolean(isCollapsed));
    });

    dom.mobilePeekBar?.addEventListener('click', () => {
      setDrawerOpen(true);
    });

    dom.btnMobileDrawerClose?.addEventListener('click', () => {
      setDrawerOpen(false);
    });

    if (dom.mobileSheetHeader) {
      let dragStartY = null;
      let dragDeltaY = 0;
      dom.mobileSheetHeader.addEventListener(
        'touchstart',
        (e) => {
          if (e.target.closest('button')) return;
          dragStartY = e.touches?.[0]?.clientY ?? null;
          dragDeltaY = 0;
        },
        { passive: true }
      );
      dom.mobileSheetHeader.addEventListener(
        'touchmove',
        (e) => {
          if (dragStartY === null) return;
          const curY = e.touches?.[0]?.clientY ?? dragStartY;
          dragDeltaY = curY - dragStartY;
        },
        { passive: true }
      );
      dom.mobileSheetHeader.addEventListener(
        'touchend',
        () => {
          if (dragStartY !== null && dragDeltaY > 55) {
            setDrawerOpen(false);
          }
          dragStartY = null;
          dragDeltaY = 0;
        },
        { passive: true }
      );
    }

    const syncCommandBarHeight = () => {
      if (!dom.commandBar) return;
      const h = Math.ceil(dom.commandBar.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--cmd-actual-h', `${h}px`);
      }
    };
    syncCommandBarHeight();
    if (typeof ResizeObserver !== 'undefined' && dom.commandBar) {
      const cmdRo = new ResizeObserver(syncCommandBarHeight);
      cmdRo.observe(dom.commandBar);
    }
    window.addEventListener('resize', syncCommandBarHeight);
    window.visualViewport?.addEventListener('resize', syncCommandBarHeight);

    // Prevent browser/trackpad pinch-zoom from scaling the HUD overlay outside the viewport
    const appShell = document.querySelector('.app-shell') || document.body;
    appShell.addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    window.addEventListener(
      'gesturestart',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );
    window.addEventListener(
      'gesturechange',
      (e) => {
        e.preventDefault();
      },
      { passive: false }
    );

    for (const btn of dom.tabButtons) {
      btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
    }

    // Basemap selector pills
    for (const btn of dom.basemapButtons) {
      btn.addEventListener('click', () => {
        const key = btn.dataset.basemap;
        for (const b of dom.basemapButtons) {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        mapEngine?.setBasemap?.(key);
      });
    }

    // Region Quick-Jump selector
    dom.regionJump?.addEventListener('change', () => {
      const val = dom.regionJump.value;
      if (val === 'all') {
        if (is3dActive && viewer3d) {
          viewer3d.fitAll();
          return;
        }
        if (typeof mapEngine?.fitNationalBounds === 'function') {
          mapEngine.fitNationalBounds();
        } else {
          mapEngine?.flyTo?.(9.75, 45.8, 7);
        }
        return;
      }
      const region = REGION_JUMPS[val];
      if (!region) return;
      if (is3dActive && viewer3d) {
        viewer3d.focusLatLng(region.lat, region.lng, 24);
      }
      if (typeof mapEngine?.flyToRegion === 'function') {
        mapEngine.flyToRegion(region.lat, region.lng, region.zoom);
      } else {
        mapEngine?.flyTo?.(region.lat, region.lng, region.zoom);
      }
      mapEngine?.selectPoint?.(region.lat, region.lng);
      setActiveTab('dossier');
    });

    // Layer toggle chips
    for (const chip of dom.layerChips) {
      chip.addEventListener('click', () => {
        const nextActive = !chip.classList.contains('is-active');
        chip.classList.toggle('is-active', nextActive);
        chip.setAttribute('aria-pressed', String(nextActive));
        mapEngine?.setLayerVisibility?.(chip.dataset.layer, nextActive);
      });
    }

    // Opacity slider
    dom.opacitySlider?.addEventListener('input', () => {
      const pct = Number(dom.opacitySlider.value);
      if (dom.opacityValue) dom.opacityValue.textContent = `${pct}%`;
      mapEngine?.setOpacity?.(pct / 100);
    });

    // Transect Draw toggle & Cancel
    function toggleTransectDraw() {
      if (isDrawingTransect) {
        setTransectDrawingUI(false);
        mapEngine?.cancelTransectMode?.();
      } else {
        setTransectDrawingUI(true);
        mapEngine?.startTransectMode?.();
        showToast('Click Point A then Point B on map to extract cross-section', 'fa-pen-ruler');
      }
    }

    dom.btnDrawTransect?.addEventListener('click', toggleTransectDraw);
    dom.btnTransectCustom?.addEventListener('click', toggleTransectDraw);
    dom.btnCancelTransect?.addEventListener('click', () => {
      setTransectDrawingUI(false);
      mapEngine?.cancelTransectMode?.();
    });

    // Preset Transects & Deep Seismic Toggle
    for (const btn of dom.transectDepthButtons) {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.transectDepth === 'deep' ? 'deep' : 'shallow';
        transectDepthMode = nextMode;
        for (const b of dom.transectDepthButtons) {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        }
        updateTransectLegend();
        if (currentTransect) {
          drawTransectCanvas(currentTransect);
        }
      });
    }

    for (const btn of dom.presetButtons) {
      btn.addEventListener('click', () => {
        const preset = PRESET_TRANSECTS[btn.dataset.preset];
        if (!preset) return;
        for (const b of dom.presetButtons) b.classList.toggle('is-active', b === btn);
        setTransectDrawingUI(false);
        const data = mapEngine?.renderPresetTransect?.(preset.latA, preset.lngA, preset.latB, preset.lngB);
        if (data && !currentTransect) {
          renderTransect(data);
        }
        requestAnimationFrame(() => {
          if (currentTransect) drawTransectCanvas(currentTransect);
        });
      });
    }

    // Cross-Section Canvas Hover Crosshair
    if (dom.transectCanvas) {
      dom.transectCanvas.addEventListener('mousemove', (e) => {
        if (!transectPlotMeta || !currentTransect?.samples?.length) return;
        const rect = dom.transectCanvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const { pad, plotW, samples } = transectPlotMeta;
        const rel = clamp((x - pad.left) / Math.max(1, plotW), 0, 1);
        const idx = Math.round(rel * (samples.length - 1));
        transectHoverIdx = idx;
        const s = samples[idx];
        drawTransectCanvas(currentTransect);

        if (dom.transectHoverReadout && s && Number.isFinite(s.elev)) {
          const extra = transectDepthMode === 'deep' && Number.isFinite(s.basementElev)
            ? `<span>Basement: ${formatNum(s.elev - s.basementElev, 0)} m</span>`
            : `<span>Yield: ${formatNum(s.yieldDay)} m³/day</span>`;
          dom.transectHoverReadout.innerHTML = `
            <span><strong>${formatNum(s.distKm, 2)} km</strong></span>
            <span>Elev: ${formatNum(s.elev, 0)} m</span>
            <span>SWL: ${formatNum(s.swl, 1)} m</span>
            ${extra}
            <span>${escapeHtml(s.lithName)}</span>
          `;
          dom.transectHoverReadout.hidden = false;
        }
      });

      dom.transectCanvas.addEventListener('mouseleave', () => {
        transectHoverIdx = -1;
        if (dom.transectHoverReadout) dom.transectHoverReadout.hidden = true;
        if (currentTransect) drawTransectCanvas(currentTransect);
      });

      if (typeof ResizeObserver !== 'undefined') {
        const ro = new ResizeObserver(() => {
          if (activeTab === 'transect' && currentTransect) {
            drawTransectCanvas(currentTransect);
          }
        });
        ro.observe(dom.transectCanvas);
      }
    }

    // Nearest borehole fly button
    dom.btnFlyNearestBh?.addEventListener('click', () => {
      const code = dom.btnFlyNearestBh.dataset.bhCode;
      if (!code) return;
      const match = boreholes.find((b) => String(b.code).toUpperCase() === code.toUpperCase());
      if (match) {
        activateBoreholeSelection(match);
      } else {
        mapEngine?.highlightBorehole?.(code);
      }
    });

    // Economics live inputs
    dom.econDemand?.addEventListener('input', recalculateEconomics);
    dom.econHours?.addEventListener('input', recalculateEconomics);
    dom.econTanker?.addEventListener('input', recalculateEconomics);
    dom.btnEconDepthReset?.addEventListener('click', () => {
      selectedCustomDepthM = null;
      updateYieldDepthReadouts();
      drawYieldDepthCanvas();
      recalculateEconomics();
    });

    // Yield vs. Drill Depth simulator events
    if (dom.yieldDepthCanvas) {
      dom.yieldDepthCanvas.addEventListener('pointerdown', (e) => {
        isScrubbingYd = true;
        try {
          dom.yieldDepthCanvas.setPointerCapture(e.pointerId);
        } catch {
          // Ignore pointer capture errors
        }
        scrubYieldDepthFromPointer(e.clientX);
      });

      dom.yieldDepthCanvas.addEventListener('pointermove', (e) => {
        if (!isScrubbingYd) return;
        scrubYieldDepthFromPointer(e.clientX);
      });

      const stopYdScrub = (e) => {
        if (!isScrubbingYd) return;
        isScrubbingYd = false;
        try {
          if (dom.yieldDepthCanvas.hasPointerCapture?.(e.pointerId)) {
            dom.yieldDepthCanvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          // Ignore pointer release errors
        }
      };
      dom.yieldDepthCanvas.addEventListener('pointerup', stopYdScrub);
      dom.yieldDepthCanvas.addEventListener('pointercancel', stopYdScrub);

      if (typeof ResizeObserver !== 'undefined') {
        const ydRo = new ResizeObserver(() => {
          if (activeTab === 'dossier' && currentYieldDepthCurve) {
            drawYieldDepthCanvas();
          }
        });
        ydRo.observe(dom.yieldDepthCanvas);
      }
    }

    dom.ydDepthSlider?.addEventListener('input', () => {
      const val = Math.round(Number(dom.ydDepthSlider.value));
      const rec = Number(currentYieldDepthCurve?.recommendedDepthM ?? currentSite?.drillDepth ?? 0);
      selectedCustomDepthM = Math.abs(val - rec) === 0 ? null : val;
      updateYieldDepthReadouts();
      drawYieldDepthCanvas();
      recalculateEconomics();
    });

    dom.btnYdReset?.addEventListener('click', () => {
      selectedCustomDepthM = null;
      updateYieldDepthReadouts();
      drawYieldDepthCanvas();
      recalculateEconomics();
    });

    dom.btnYdApplyCapex?.addEventListener('click', () => {
      recalculateEconomics();
      setActiveTab('economics');
      document.getElementById('drawer-body')?.scrollTo({ top: 0, behavior: 'smooth' });
      const activeDepth = currentEconomics?.targetDepthM;
      if (Number.isFinite(activeDepth)) {
        showToast(`Applied ${formatNum(activeDepth)} m drill depth to CapEx simulator`, 'fa-solar-panel');
      }
    });

    window.addEventListener('resize', () => {
      if (activeTab === 'dossier' && currentYieldDepthCurve) {
        drawYieldDepthCanvas();
      }
    });

    // Boreholes filters & sorting
    dom.bhFilterInput?.addEventListener('input', () => {
      bhFilterText = dom.bhFilterInput.value;
      renderBoreholeTable();
      if (activeTab === 'boreholes') renderBoreholeChart();
    });

    dom.bhTierFilter?.addEventListener('change', () => {
      bhTierFilter = dom.bhTierFilter.value;
      renderBoreholeTable();
      if (activeTab === 'boreholes') renderBoreholeChart();
    });

    dom.bhSortSelect?.addEventListener('change', () => {
      const [key, dir] = dom.bhSortSelect.value.split(':');
      bhSortKey = key || 'yield_m3_hr';
      bhSortDir = dir || 'desc';
      renderBoreholeTable();
    });

    for (const thBtn of dom.bhSortHeaders) {
      thBtn.addEventListener('click', () => {
        const key = thBtn.dataset.sort;
        if (bhSortKey === key) {
          bhSortDir = bhSortDir === 'asc' ? 'desc' : 'asc';
        } else {
          bhSortKey = key;
          bhSortDir = key === 'yield_m3_hr' ? 'desc' : 'asc';
        }
        for (const b of dom.bhSortHeaders) {
          b.classList.toggle('is-active-sort', b === thBtn);
          if (b === thBtn) {
            b.setAttribute('aria-sort', bhSortDir === 'asc' ? 'ascending' : 'descending');
          } else {
            b.removeAttribute('aria-sort');
          }
        }
        if (dom.bhSortSelect) {
          const val = `${bhSortKey}:${bhSortDir}`;
          if ([...dom.bhSortSelect.options].some((o) => o.value === val)) {
            dom.bhSortSelect.value = val;
          }
        }
        renderBoreholeTable();
      });
    }

    dom.bhTableBody?.addEventListener('click', (e) => {
      const row = e.target.closest('tr[data-bh-code]');
      if (!row) return;
      const code = row.dataset.bhCode;
      const bh = boreholes.find((b) => String(b.code).toUpperCase() === String(code).toUpperCase());
      if (bh) activateBoreholeSelection(bh);
    });

    dom.bhTableBody?.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('tr[data-bh-code]');
      if (!row) return;
      e.preventDefault();
      const code = row.dataset.bhCode;
      const bh = boreholes.find((b) => String(b.code).toUpperCase() === String(code).toUpperCase());
      if (bh) activateBoreholeSelection(bh);
    });

    // Search Autocomplete
    dom.searchInput?.addEventListener('input', () => {
      const val = dom.searchInput.value;
      if (dom.searchClear) dom.searchClear.hidden = !val.length;
      renderSearchPopover(buildSearchSuggestions(val));
    });

    dom.searchInput?.addEventListener('focus', () => {
      if (dom.searchInput.value.trim()) {
        renderSearchPopover(buildSearchSuggestions(dom.searchInput.value));
      }
    });

    dom.searchInput?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' && searchItems.length) {
        e.preventDefault();
        searchHighlightIdx = (searchHighlightIdx + 1) % searchItems.length;
      } else if (e.key === 'ArrowUp' && searchItems.length) {
        e.preventDefault();
        searchHighlightIdx = (searchHighlightIdx - 1 + searchItems.length) % searchItems.length;
      } else if (e.key === 'Enter' && searchItems.length) {
        e.preventDefault();
        applySearchSelection(searchItems[Math.max(0, searchHighlightIdx)]);
        return;
      } else if (e.key === 'Escape') {
        if (dom.searchResults) dom.searchResults.hidden = true;
        dom.searchInput.blur();
        return;
      } else {
        return;
      }

      const nodes = dom.searchResults?.querySelectorAll('.search-item') || [];
      nodes.forEach((n, i) => n.classList.toggle('is-highlighted', i === searchHighlightIdx));
    });

    dom.searchClear?.addEventListener('click', () => {
      if (dom.searchInput) {
        dom.searchInput.value = '';
        dom.searchInput.focus();
      }
      dom.searchClear.hidden = true;
      renderSearchPopover([]);
    });

    dom.searchResults?.addEventListener('click', (e) => {
      const btn = e.target.closest('.search-item[data-idx]');
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      applySearchSelection(searchItems[idx]);
    });

    // Export & Mobile Tools Dropdowns
    dom.btnExport?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = dom.exportMenu?.hidden ?? true;
      closeMobilePopovers('export');
      setExportMenuOpen(isHidden);
    });

    dom.btnMobileTools?.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = dom.mobileToolsMenu?.hidden ?? true;
      closeMobilePopovers('tools');
      setMobileToolsOpen(isHidden);
    });

    function triggerPrint() {
      setExportMenuOpen(false);
      setMobileToolsOpen(false);
      updatePrintDossier();
      window.print();
    }

    function exportGeojsonAction() {
      setExportMenuOpen(false);
      setMobileToolsOpen(false);
      if (!hydroMath?.exportSiteGeoJSON) return;
      const geojson = hydroMath.exportSiteGeoJSON(currentSite, currentTransect);
      downloadTextFile('somaliland-site-dossier.geojson', geojson, 'application/geo+json');
      showToast('Exported site & transect GeoJSON', 'fa-draw-polygon');
    }

    function exportCsvAction() {
      setExportMenuOpen(false);
      setMobileToolsOpen(false);
      if (!hydroMath?.exportBoreholesCSV) return;
      const csv = hydroMath.exportBoreholesCSV(boreholes);
      downloadTextFile('somaliland-boreholes-swalim.csv', csv, 'text/csv;charset=utf-8');
      showToast(`Exported ${boreholes.length} SWALIM boreholes CSV`, 'fa-table');
    }

    async function copyPermalinkAction() {
      setExportMenuOpen(false);
      setMobileToolsOpen(false);
      const url = window.location.href;
      try {
        await navigator.clipboard.writeText(url);
        showToast('Shareable site permalink copied to clipboard', 'fa-link');
      } catch {
        showToast('Permalink ready in browser address bar', 'fa-link');
      }
    }

    dom.actionPrint?.addEventListener('click', triggerPrint);
    dom.btnGeneratePdf?.addEventListener('click', triggerPrint);
    dom.mobileActionPrint?.addEventListener('click', triggerPrint);

    dom.actionGeojson?.addEventListener('click', exportGeojsonAction);
    dom.mobileActionGeojson?.addEventListener('click', exportGeojsonAction);

    dom.actionCsv?.addEventListener('click', exportCsvAction);
    dom.mobileActionCsv?.addEventListener('click', exportCsvAction);

    dom.actionCopyLink?.addEventListener('click', copyPermalinkAction);
    dom.mobileActionCopy?.addEventListener('click', copyPermalinkAction);

    dom.mobileActionControls?.addEventListener('click', () => {
      setMobileToolsOpen(false);
      setActiveTab('controls');
    });

    dom.mobileActionTransect?.addEventListener('click', () => {
      setMobileToolsOpen(false);
      toggleTransectDraw();
    });

    dom.mobileActionMethodology?.addEventListener('click', () => {
      setMobileToolsOpen(false);
      if (dom.methodologyDialog && !dom.methodologyDialog.open) {
        dom.methodologyDialog.showModal();
      }
    });

    // Tier-2 Field Lab Events (VES Sounding, Live Kriging Upload, Cooper-Jacob Pumping)
    dom.vesSelect?.addEventListener('change', () => {
      const code = dom.vesSelect.value;
      const stations = getVesStationsList();
      const match = stations.find((s) => String(s.code).toUpperCase() === String(code).toUpperCase());
      if (match) {
        activeVesData = normalizeVesPayload(match);
        renderVesReadouts();
        if (typeof mapEngine?.focusVes === 'function') {
          mapEngine.focusVes(match.code);
        }
      }
    });

    dom.btnVesUpload?.addEventListener('click', () => {
      dom.vesCsvInput?.click();
    });

    dom.vesCsvInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseVesCSV(text);
        if (!parsed?.ab2_m?.length) {
          showToast(parsed?.errors?.[0] || 'Invalid VES CSV (expect ab2_m, rho_a_ohm_m)', 'fa-triangle-exclamation');
          return;
        }
        const interp = interpretVesCurve(parsed.ab2_m, parsed.rho_a);
        activeVesData = normalizeVesPayload({
          code: file.name.replace(/\.[^.]+$/, '').slice(0, 16) || 'CUSTOM-VES',
          name: file.name,
          basin: 'Uploaded Field CSV',
          ...interp,
        });
        renderVesReadouts();
        showToast(`Loaded VES sounding (${parsed.ab2_m.length} spacings)`, 'fa-wave-square');
      } catch {
        showToast('Failed to read VES CSV file', 'fa-triangle-exclamation');
      }
    });

    dom.btnVesSample?.addEventListener('click', () => {
      const parsed = parseVesCSV(SAMPLE_VES_CSV);
      if (!parsed?.ab2_m?.length) return;
      const interp = interpretVesCurve(parsed.ab2_m, parsed.rho_a);
      activeVesData = normalizeVesPayload({
        code: 'SAMPLE-VES',
        name: 'Sample Schlumberger VES',
        basin: 'Somaliland National Calibration',
        ...interp,
      });
      renderVesReadouts();
      showToast('Loaded Sample Schlumberger VES curve', 'fa-wave-square');
    });

    dom.btnVesDownload?.addEventListener('click', () => {
      if (!activeVesData?.ab2_m?.length) {
        downloadTextFile('sample-ves-sounding.csv', SAMPLE_VES_CSV, 'text/csv;charset=utf-8');
        showToast('Downloaded sample VES CSV', 'fa-download');
        return;
      }
      const lines = ['ab2_m,rho_a_ohm_m'];
      for (let i = 0; i < activeVesData.ab2_m.length; i++) {
        lines.push(`${activeVesData.ab2_m[i]},${activeVesData.rho_a[i]}`);
      }
      const slug = String(activeVesData.code || 'ves-sounding').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      downloadTextFile(`${slug}.csv`, lines.join('\n') + '\n', 'text/csv;charset=utf-8');
      showToast(`Downloaded ${activeVesData.code} VES CSV`, 'fa-download');
    });

    dom.bhCsvInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseBoreholeCSV(text);
        if (!parsed?.rows?.length) {
          showToast(parsed?.errors?.[0] || 'No valid borehole rows in CSV', 'fa-triangle-exclamation');
          return;
        }
        applyLiveBoreholes(parsed.rows, file.name);
      } catch {
        showToast('Failed to parse borehole CSV file', 'fa-triangle-exclamation');
      }
    });

    dom.btnLoadMowrd?.addEventListener('click', () => {
      applyLiveBoreholes(SAMPLE_MOWRD_WELLS, 'MoWRD Field Wells');
    });

    dom.btnResetMowrd?.addEventListener('click', () => {
      customBoreholeCount = 0;
      if (dom.bhCsvInput) dom.bhCsvInput.value = '';
      hydroMath?.clearCustomBoreholes?.();
      mapEngine?.renderCustomBoreholes?.([]);
      if (currentSite?.inBounds && hydroMath?.samplePoint) {
        const updated = hydroMath.samplePoint(currentSite.lat, currentSite.lng);
        updateSiteDossier(updated);
      }
      if (currentTransect && hydroMath?.sampleTransect) {
        const updatedTransect = hydroMath.sampleTransect(
          currentTransect.latA,
          currentTransect.lngA,
          currentTransect.latB,
          currentTransect.lngB
        );
        renderTransect(updatedTransect);
      }
      renderLiveKrigingCard(null);
      const swimsFallbackTotal = (vectorsData?.features || []).filter((f) => f?.properties?.feature_type === 'swims_well').length;
      const swimsCount = hydroMath?.getSwimsSummary?.()?.total || swimsFallbackTotal || 0;
      showToast(`Reset to baseline ${boreholes.length} calibrated + ${formatNum(swimsCount)} SWIMS wells`, 'fa-rotate-left');
    });

    dom.pumpStorativity?.addEventListener('change', () => {
      renderPumpSimulator();
    });

    if (typeof ResizeObserver !== 'undefined') {
      const t2Ro = new ResizeObserver(() => {
        if (activeTab === 'tier2') {
          drawVesCanvas();
          drawPumpCanvas();
        }
      });
      if (dom.vesCanvas) t2Ro.observe(dom.vesCanvas);
      if (dom.pumpCanvas) t2Ro.observe(dom.pumpCanvas);
    }

    // Native <dialog> Methodology + Safari closedby="any" pointerdown/pointerup fallback
    const dlg = dom.methodologyDialog;
    if (dlg) {
      dom.btnMethodology?.addEventListener('click', () => {
        if (!dlg.open) dlg.showModal();
      });
      dom.btnCloseMethodology?.addEventListener('click', () => dlg.close());
      dom.btnMethodologyDone?.addEventListener('click', () => dlg.close());

      let pointerDownOnBackdrop = false;
      dlg.addEventListener('pointerdown', (e) => {
        pointerDownOnBackdrop = e.target === dlg;
      });
      dlg.addEventListener('pointerup', (e) => {
        if (pointerDownOnBackdrop && e.target === dlg) {
          dlg.close();
        }
        pointerDownOnBackdrop = false;
      });
    }

    // Global click & keyboard shortcuts
    document.addEventListener('click', (e) => {
      if (dom.exportMenu && !dom.exportMenu.hidden && !e.target.closest('#export-dropdown')) {
        setExportMenuOpen(false);
      }
      if (dom.mobileToolsMenu && !dom.mobileToolsMenu.hidden && !e.target.closest('#mobile-tools-dropdown')) {
        setMobileToolsOpen(false);
      }
      if (
        dom.modeSwitcherNav?.classList.contains('is-open') &&
        !e.target.closest('#mode-switcher-nav') &&
        !e.target.closest('#btn-mobile-mode')
      ) {
        setMobileModeMenuOpen(false);
      }
      if (
        dom.searchCluster?.classList.contains('is-open') &&
        !e.target.closest('#search-cluster') &&
        !e.target.closest('#btn-mobile-search')
      ) {
        setMobileSearchOpen(false);
      }
      if (dom.searchResults && !dom.searchResults.hidden && !e.target.closest('.search-cluster')) {
        dom.searchResults.hidden = true;
        dom.searchInput?.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !e.target.matches('input, textarea, select')) {
        e.preventDefault();
        if (window.matchMedia('(max-width: 900px)').matches) {
          closeMobilePopovers('search');
          setMobileSearchOpen(true);
        } else {
          dom.searchInput?.focus();
        }
      } else if (
        (e.key === 'm' || e.key === 'M') &&
        !e.metaKey && !e.ctrlKey && !e.altKey &&
        !e.target.matches('input, textarea, select') &&
        !e.target.isContentEditable
      ) {
        const isControlsOpen = activeTab === 'controls' && !dom.drawer?.classList.contains('is-collapsed');
        if (isControlsOpen) {
          setDrawerOpen(false);
        } else {
          setActiveTab('controls');
        }
      } else if (
        (e.key === 'h' || e.key === 'H') &&
        !e.metaKey && !e.ctrlKey && !e.altKey &&
        !e.target.matches('input, textarea, select') &&
        !e.target.isContentEditable
      ) {
        setFocusMode(!focusModeActive);
      } else if (e.key === 'Escape') {
        closeMobilePopovers();
        if (isDrawingTransect) {
          setTransectDrawingUI(false);
          mapEngine?.cancelTransectMode?.();
        }
      }
    });
  }

  // Initialize UI
  bindEvents();
  const isMobileViewport = window.matchMedia('(max-width: 900px)').matches;
  if (isMobileViewport) {
    setDrawerOpen(false);
  }
  setLegendOpen(!isMobileViewport);
  setModeUI('depth');
  renderBoreholeTable();
  renderSatellitePanel();
  populateVesDropdown();
  renderLiveKrigingCard();

  return {
    updateSiteDossier,
    updateHoverTelemetry,
    renderTransect,
    selectBorehole,
    selectTarget,
    selectVes,
    setActiveTab,
    setModeUI,
    apply3DParams,
    applyWatexFilter,
  };
}
