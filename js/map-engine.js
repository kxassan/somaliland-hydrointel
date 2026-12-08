/**
 * map-engine.js — Leaflet GIS Map Engine for Somaliland HydroIntel Pro
 * Owns map initialization, basemaps, high-DPI raster overlays, synchronized split-screen
 * swipe compare, vector overlays (regional borders, contours, D8 wadis, calibrated boreholes,
 * canvas-rendered SWIMS wells), pulsing selection reticle, and interactive A→B transect drawing.
 */

const BASEMAP_CONFIGS = {
  googleHybrid: {
    url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    options: { maxZoom: 20, attribution: 'Map data © Google' }
  },
  googleSat: {
    url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    options: { maxZoom: 20, attribution: 'Imagery © Google' }
  },
  googleTerrain: {
    url: 'https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}',
    options: { maxZoom: 20, attribution: 'Terrain © Google' }
  },
  esri: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    options: { maxZoom: 19, attribution: 'Tiles © Esri' }
  },
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    options: { subdomains: 'abcd', maxZoom: 20, attribution: '© OpenStreetMap © CARTO' }
  },
  elevation: {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    options: {
      subdomains: 'abc',
      maxZoom: 18,
      maxNativeZoom: 17,
      attribution: 'Map data © OpenStreetMap contributors, SRTM | Style © OpenTopoMap (CC-BY-SA)'
    }
  }
};

const RASTER_URLS = {
  depth: './data/rasters/depth_raster.png',
  yield: './data/rasters/yield_raster.png',
  gwpz: './data/rasters/gwpz_raster.png',
  sat_targets: './data/rasters/sat_composite_raster.png?v=20261208m10',
  sat_lband: './data/rasters/sat_lband_raster.png',
  sat_sar: './data/rasters/sat_sar_raster.png',
  sat_moisture: './data/rasters/sat_ndvi_ndmi_raster.png',
  sat_thermal: './data/rasters/sat_thermal_raster.png',
  recharge: './data/rasters/recharge_raster.png',
  mag_anomaly: './data/rasters/mag_anomaly_raster.png',
  basement_depth: './data/rasters/basement_depth_raster.png'
};

const VALID_MODES = [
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
  'basement_depth'
];

function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getBoreholeColor(yieldHr) {
  const y = Number(yieldHr) || 0;
  if (y > 40) return '#10b981';   // Emerald (>40 m³/hr)
  if (y >= 15) return '#06b6d4';  // Cyan (15–40 m³/hr)
  if (y >= 5) return '#f59e0b';   // Amber (5–15 m³/hr)
  return '#f43f5e';               // Rose (<5 m³/hr)
}

function getBoreholeTierLabel(yieldHr) {
  const y = Number(yieldHr) || 0;
  if (y > 40) return 'High Production (>40 m³/hr)';
  if (y >= 15) return 'Good Production (15–40 m³/hr)';
  if (y >= 5) return 'Moderate Production (5–15 m³/hr)';
  return 'Low / Marginal (<5 m³/hr)';
}

function getSalinityRiskStyle(risk) {
  const norm = String(risk || 'Moderate').toLowerCase();
  if (norm === 'low' || norm === 'fresh') {
    return { bg: 'rgba(16, 185, 129, 0.18)', color: '#34d399', border: 'rgba(52, 211, 153, 0.45)' };
  }
  if (norm.includes('elevated') || norm.includes('high') || norm.includes('brackish')) {
    return { bg: 'rgba(244, 63, 94, 0.18)', color: '#fb7185', border: 'rgba(251, 113, 133, 0.45)' };
  }
  return { bg: 'rgba(245, 158, 11, 0.18)', color: '#fbbf24', border: 'rgba(251, 191, 36, 0.45)' };
}

function getSwimsStatusStyle(status) {
  const norm = String(status || 'Unknown').trim().toLowerCase();
  if (norm === 'functional') {
    return {
      label: 'Functional',
      fill: '#34d399',
      bg: 'rgba(52, 211, 153, 0.18)',
      border: 'rgba(52, 211, 153, 0.45)'
    };
  }
  if (norm === 'non-functional' || norm === 'non functional') {
    return {
      label: 'Non-Functional',
      fill: '#fbbf24',
      bg: 'rgba(251, 191, 36, 0.18)',
      border: 'rgba(251, 191, 36, 0.45)'
    };
  }
  if (norm === 'abandoned') {
    return {
      label: 'Abandoned',
      fill: '#fb7185',
      bg: 'rgba(251, 113, 133, 0.18)',
      border: 'rgba(251, 113, 133, 0.45)'
    };
  }
  return {
    label: 'Unknown',
    fill: '#94a3b8',
    bg: 'rgba(148, 163, 184, 0.18)',
    border: 'rgba(148, 163, 184, 0.45)'
  };
}

function getPlannedRoadStyle(status) {
  const norm = String(status || '').trim().toLowerCase();
  if (norm.includes('under construction') || norm.includes('funded') || norm.includes('tender')) {
    return {
      color: '#f97316',
      weight: 3.4,
      dashArray: '10 6',
      bg: 'rgba(249, 115, 22, 0.18)',
      border: 'rgba(249, 115, 22, 0.5)'
    };
  }
  if (norm.includes('planned') || norm.includes('master plan')) {
    return {
      color: '#facc15',
      weight: 3.0,
      dashArray: '8 6',
      bg: 'rgba(250, 204, 21, 0.16)',
      border: 'rgba(250, 204, 21, 0.5)'
    };
  }
  return {
    color: '#38bdf8',
    weight: 2.8,
    dashArray: '2 6 8 6',
    bg: 'rgba(56, 189, 248, 0.16)',
    border: 'rgba(56, 189, 248, 0.5)'
  };
}

function sanitizeHttpUrl(url) {
  const raw = String(url || '').trim();
  return /^https?:\/\//i.test(raw) ? raw : null;
}

function injectMapStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('hydro-map-engine-styles')) return;

  const style = document.createElement('style');
  style.id = 'hydro-map-engine-styles';
  style.textContent = `
    .hydro-crosshair-cursor,
    .hydro-crosshair-cursor .leaflet-grab,
    .hydro-crosshair-cursor .leaflet-interactive {
      cursor: crosshair !important;
    }

    /* Animated Pulsing Target Reticle */
    .hydro-reticle-icon {
      background: transparent;
      border: none;
      pointer-events: none;
    }
    .hydro-reticle {
      position: relative;
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hydro-reticle-ring {
      position: absolute;
      inset: 2px;
      border-radius: 50%;
      border: 2px solid #38bdf8;
      box-shadow: 0 0 12px rgba(56, 189, 248, 0.75);
      animation: hydro-reticle-pulse 1.8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    .hydro-reticle-ring-outer {
      position: absolute;
      inset: -4px;
      border-radius: 50%;
      border: 1.5px solid rgba(56, 189, 248, 0.5);
      animation: hydro-reticle-expand 1.8s cubic-bezier(0.22, 1, 0.36, 1) infinite;
    }
    .hydro-reticle-core {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #ffffff;
      border: 2px solid #0ea5e9;
      box-shadow: 0 0 8px rgba(14, 165, 233, 0.95);
      z-index: 2;
    }
    .hydro-reticle-cross-h,
    .hydro-reticle-cross-v {
      position: absolute;
      background: rgba(255, 255, 255, 0.85);
      pointer-events: none;
    }
    .hydro-reticle-cross-h {
      width: 32px;
      height: 1px;
      top: 50%;
      left: 2px;
      transform: translateY(-0.5px);
    }
    .hydro-reticle-cross-v {
      height: 32px;
      width: 1px;
      left: 50%;
      top: 2px;
      transform: translateX(-0.5px);
    }
    @keyframes hydro-reticle-pulse {
      0%, 100% { transform: scale(0.92); opacity: 0.95; }
      50% { transform: scale(1.08); opacity: 0.65; }
    }
    @keyframes hydro-reticle-expand {
      0% { transform: scale(0.7); opacity: 0.85; }
      100% { transform: scale(1.65); opacity: 0; }
    }

    /* Split-Screen Swipe Compare Divider */
    .hydro-compare-overlay {
      position: absolute;
      inset: 0;
      pointer-events: none;
      z-index: 480;
      overflow: hidden;
    }
    .hydro-compare-divider {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 50%;
      width: 0;
      pointer-events: none;
    }
    .hydro-compare-line {
      position: absolute;
      top: 0;
      bottom: 0;
      left: -1.5px;
      width: 3px;
      background: linear-gradient(180deg, rgba(56, 189, 248, 0.95), rgba(255, 255, 255, 0.95) 50%, rgba(16, 185, 129, 0.95));
      box-shadow: 0 0 14px rgba(15, 23, 42, 0.85), 0 0 6px rgba(56, 189, 248, 0.65);
      pointer-events: none;
    }
    .hydro-compare-handle {
      position: absolute;
      top: 50%;
      left: 0;
      transform: translate(-50%, -50%);
      width: 42px;
      height: 42px;
      border-radius: 9999px;
      background: rgba(15, 23, 42, 0.92);
      border: 2px solid rgba(255, 255, 255, 0.92);
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.55), 0 0 0 4px rgba(56, 189, 248, 0.25);
      color: #f8fafc;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: ew-resize;
      pointer-events: auto;
      touch-action: none;
      user-select: none;
      transition: transform 0.12s ease, box-shadow 0.15s ease, border-color 0.15s ease;
    }
    .hydro-compare-handle:hover,
    .hydro-compare-handle:focus-visible,
    .hydro-compare-handle.is-dragging {
      transform: translate(-50%, -50%) scale(1.08);
      border-color: #38bdf8;
      box-shadow: 0 6px 24px rgba(0, 0, 0, 0.65), 0 0 0 5px rgba(56, 189, 248, 0.35);
      outline: none;
    }
    .hydro-compare-pill {
      position: absolute;
      top: 194px;
      padding: 5px 11px;
      border-radius: 9999px;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.05em;
      white-space: nowrap;
      background: rgba(15, 23, 42, 0.88);
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.18);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
      pointer-events: none;
    }
    .hydro-compare-pill-left {
      right: 14px;
      color: #38bdf8;
      border-color: rgba(56, 189, 248, 0.45);
    }
    .hydro-compare-pill-right {
      left: 14px;
      color: #34d399;
      border-color: rgba(52, 211, 153, 0.45);
    }

    /* Transect A / B Markers */
    .hydro-transect-icon {
      background: transparent;
      border: none;
    }
    .hydro-transect-badge {
      width: 26px;
      height: 26px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      font-weight: 800;
      color: #0f172a;
      border: 2px solid #ffffff;
      box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55);
    }
    .hydro-transect-badge-a {
      background: #38bdf8;
    }
    .hydro-transect-badge-b {
      background: #34d399;
    }

    /* Dark Glassmorphic Popups & Tooltips */
    .hydro-leaflet-popup .leaflet-popup-content-wrapper,
    .hydro-leaflet-popup .leaflet-popup-tip {
      background: rgba(15, 23, 42, 0.94);
      color: #f1f5f9;
      border: 1px solid rgba(148, 163, 184, 0.28);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      backdrop-filter: blur(10px);
    }
    .hydro-leaflet-popup .leaflet-popup-content {
      margin: 12px 14px;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 12px;
      line-height: 1.45;
      min-width: 220px;
    }
    .hydro-leaflet-popup .leaflet-popup-close-button {
      color: #94a3b8;
    }
    .hydro-leaflet-popup .leaflet-popup-close-button:hover {
      color: #f8fafc;
    }
    .hydro-popup-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 8px;
      margin-bottom: 8px;
      border-bottom: 1px solid rgba(148, 163, 184, 0.2);
    }
    .hydro-popup-code {
      font-family: 'JetBrains Mono', monospace;
      font-weight: 700;
      font-size: 13px;
      color: #f8fafc;
    }
    .hydro-popup-badge {
      padding: 2px 7px;
      border-radius: 9999px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .hydro-popup-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 6px 10px;
      margin-bottom: 8px;
    }
    .hydro-popup-kv {
      display: flex;
      flex-direction: column;
    }
    .hydro-popup-k {
      font-size: 10px;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .hydro-popup-v {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      font-weight: 600;
      color: #f8fafc;
    }
    .hydro-popup-meta {
      font-size: 11px;
      color: #cbd5e1;
      border-top: 1px solid rgba(148, 163, 184, 0.16);
      padding-top: 6px;
    }
    .hydro-popup-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      margin-top: 8px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid rgba(56, 189, 248, 0.45);
      background: rgba(56, 189, 248, 0.16);
      color: #38bdf8;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
    }
    .hydro-popup-action-btn:hover {
      background: rgba(56, 189, 248, 0.28);
      border-color: rgba(56, 189, 248, 0.75);
      color: #f8fafc;
    }
    .hydro-bh-tooltip {
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      border: 1px solid rgba(56, 189, 248, 0.4);
      border-radius: 6px;
      padding: 4px 8px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 600;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
    }
    .hydro-bh-tooltip::before {
      border-top-color: rgba(15, 23, 42, 0.92);
    }

    /* Numbered #1-#12 WATEX Target Zone Diamond Markers */
    .hydro-target-icon {
      background: transparent;
      border: none;
    }
    .hydro-target-wrap {
      width: 34px;
      height: 34px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hydro-target-badge {
      width: 24px;
      height: 24px;
      border-radius: 5px;
      transform: rotate(45deg);
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, #10b981 0%, #0ea5e9 100%);
      border: 2px solid #a7f3d0;
      box-shadow: 0 0 12px rgba(16, 185, 129, 0.65), 0 3px 10px rgba(0, 0, 0, 0.6);
      transition: transform 0.16s ease, box-shadow 0.16s ease;
    }
    .hydro-target-badge.is-prime {
      background: linear-gradient(135deg, #fbbf24 0%, #10b981 100%);
      border-color: #fef08a;
      box-shadow: 0 0 16px rgba(251, 191, 36, 0.78), 0 3px 12px rgba(0, 0, 0, 0.65);
    }
    .hydro-target-icon:hover .hydro-target-badge {
      transform: rotate(45deg) scale(1.14);
      box-shadow: 0 0 20px rgba(251, 191, 36, 0.9), 0 4px 14px rgba(0, 0, 0, 0.7);
    }
    .hydro-target-rank {
      transform: rotate(-45deg);
      font-family: 'JetBrains Mono', monospace;
      font-size: 10.5px;
      font-weight: 800;
      line-height: 1;
      color: #0f172a;
      letter-spacing: -0.03em;
    }
    .hydro-target-tooltip {
      background: rgba(15, 23, 42, 0.95);
      color: #fde68a;
      border: 1px solid rgba(251, 191, 36, 0.5);
      border-radius: 6px;
      padding: 4px 9px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 700;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
    }
    .hydro-target-tooltip::before {
      border-top-color: rgba(15, 23, 42, 0.95);
    }

    /* Schlumberger VES Sounding Station Triangle Markers */
    .hydro-ves-icon {
      background: transparent;
      border: none;
    }
    .hydro-ves-wrap {
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hydro-ves-triangle {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: rgba(109, 40, 217, 0.92);
      border: 1.5px solid #ddd6fe;
      color: #f5f3ff;
      font-size: 11px;
      line-height: 1;
      box-shadow: 0 0 10px rgba(167, 139, 250, 0.65), 0 2px 8px rgba(0, 0, 0, 0.55);
      transition: transform 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
    }
    .hydro-ves-icon:hover .hydro-ves-triangle {
      transform: scale(1.15);
      background: #7c3aed;
      box-shadow: 0 0 16px rgba(196, 181, 253, 0.92), 0 3px 10px rgba(0, 0, 0, 0.65);
    }
    .hydro-ves-tooltip {
      background: rgba(15, 23, 42, 0.95);
      color: #ede9fe;
      border: 1px solid rgba(167, 139, 250, 0.55);
      border-radius: 6px;
      padding: 4px 9px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 600;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
    }
    .hydro-ves-tooltip::before {
      border-top-color: rgba(15, 23, 42, 0.95);
    }

    /* Proprietary / MoWRD Field Upload Boreholes */
    .hydro-custom-well-marker {
      filter: drop-shadow(0 0 6px rgba(34, 211, 238, 0.85));
    }
    .hydro-custom-tooltip {
      background: rgba(15, 23, 42, 0.95);
      color: #67e8f9;
      border: 1px solid rgba(34, 211, 238, 0.55);
      border-radius: 6px;
      padding: 4px 9px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 700;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.5);
    }
    .hydro-custom-tooltip::before {
      border-top-color: rgba(15, 23, 42, 0.95);
    }
  `;
  document.head.appendChild(style);
}

export function createMapEngine(containerId, gridData, vectorsData, hydroMath, callbacks = {}) {
  if (typeof L === 'undefined') {
    throw new Error('Leaflet (L) is not loaded in the global scope.');
  }

  injectMapStyles();

  const mapEl = typeof containerId === 'string'
    ? document.getElementById(containerId)
    : containerId;

  if (!mapEl) {
    throw new Error(`Map container "${containerId}" not found.`);
  }

  // Initialize Leaflet Map framed cleanly across Somaliland & Puntland to the left of the 440px Intelligence Drawer
  const map = L.map(mapEl, {
    center: [8.15, 47.08],
    zoom: 6,
    minZoom: 5,
    maxZoom: 18,
    zoomControl: false,
    preferCanvas: false
  });

  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // Custom panes for regional borders, vector layers, SWIMS points, calibrated boreholes, VES stations, target markers, and custom uploads above raster overlays (overlayPane zIndex 400)
  const bordersPane = map.createPane('hydroBorders');
  bordersPane.style.zIndex = '415';
  bordersPane.style.pointerEvents = 'none';

  const vectorPane = map.createPane('hydroVectors');
  vectorPane.style.zIndex = '420';

  const swimsPane = map.createPane('hydroSwims');
  swimsPane.style.zIndex = '435';

  const plannedRoadsPane = map.createPane('hydroPlannedRoads');
  plannedRoadsPane.style.zIndex = '445';

  const boreholesPane = map.createPane('hydroBoreholes');
  boreholesPane.style.zIndex = '455';

  const vesPane = map.createPane('hydroVes');
  vesPane.style.zIndex = '460';

  const targetsPane = map.createPane('hydroTargets');
  targetsPane.style.zIndex = '465';

  const customWellsPane = map.createPane('hydroCustomWells');
  customWellsPane.style.zIndex = '470';

  const transectPane = map.createPane('hydroTransect');
  transectPane.style.zIndex = '475';

  // State
  let currentMode = 'depth';
  let currentOpacity = 0.68;
  let currentBasemapKey = 'googleHybrid';
  let splitRatio = 0.5;
  let isTransectMode = false;
  let transectPointA = null;

  const layerVisibility = {
    borders: true,
    contours: true,
    wadis: true,
    boreholes: true,
    swims: true,
    ves: true,
    planned_roads: true,
    lineaments: false,
    faults: true,
    targets: true
  };

  // 1. Basemaps
  const basemapLayers = {};
  for (const [key, cfg] of Object.entries(BASEMAP_CONFIGS)) {
    basemapLayers[key] = L.tileLayer(cfg.url, cfg.options);
  }
  basemapLayers[currentBasemapKey].addTo(map);

  // 2. High-DPI Raster Overlays (mounted in Leaflet's default overlayPane)
  const metaBounds = gridData?.meta?.bounds || {
    south: 4.25,
    north: 12.05,
    west: 42.65,
    east: 51.50
  };
  const imageBounds = L.latLngBounds(
    [metaBounds.south, metaBounds.west],
    [metaBounds.north, metaBounds.east]
  );

  // Frame initial Somaliland & Puntland domain with drawer-aware padding on desktop
  if (mapEl.clientWidth >= 960) {
    map.fitBounds(imageBounds, {
      paddingTopLeft: [24, 76],
      paddingBottomRight: [450, 20],
      maxZoom: 6,
      animate: false
    });
  } else {
    map.fitBounds(imageBounds, {
      paddingTopLeft: [16, 130],
      paddingBottomRight: [16, 90],
      maxZoom: 6,
      animate: false
    });
  }

  const rasterOverlays = {};
  for (const [key, url] of Object.entries(RASTER_URLS)) {
    rasterOverlays[key] = L.imageOverlay(url, imageBounds, {
      opacity: currentOpacity,
      interactive: false,
      className: `hydro-raster-overlay hydro-raster-${key.replace(/_/g, '-')}`
    });
  }

  // 2b. Interactive High-Res WATEX Canvas Overlay Filter (0–100 Range)
  const WATEX_FILTER_W = 640;
  const WATEX_FILTER_H = 568;
  const watexLut = (() => {
    const stops = [
      [0,   15,  23,  42,  24],
      [42,  120, 53,  15,  56],
      [54,  245, 158, 11,  140],
      [64,  6,   182, 212, 182],
      [76,  16,  185, 129, 215],
      [88,  52,  211, 153, 235],
      [96,  253, 224, 71,  248],
    ];
    const lut = new Uint8Array(101 * 4);
    for (let s = 0; s <= 100; s += 1) {
      let c = stops[stops.length - 1];
      if (s <= stops[0][0]) {
        c = stops[0];
      } else {
        for (let k = 1; k < stops.length; k += 1) {
          if (s <= stops[k][0]) {
            const a = stops[k - 1];
            const b = stops[k];
            const t = (s - a[0]) / Math.max(1e-6, b[0] - a[0]);
            c = [
              s,
              Math.round(a[1] + (b[1] - a[1]) * t),
              Math.round(a[2] + (b[2] - a[2]) * t),
              Math.round(a[3] + (b[3] - a[3]) * t),
              Math.round(a[4] + (b[4] - a[4]) * t),
            ];
            break;
          }
        }
      }
      const p = s * 4;
      lut[p] = c[1];
      lut[p + 1] = c[2];
      lut[p + 2] = c[3];
      lut[p + 3] = c[4];
    }
    return lut;
  })();

  let watexFilterMin = 0;
  let watexFilterMax = 100;
  let watexScoreBuf = null;
  let watexMaskBuf = null;
  let watexDataPromise = null;

  const watexCanvas = document.createElement('canvas');
  watexCanvas.width = WATEX_FILTER_W;
  watexCanvas.height = WATEX_FILTER_H;
  watexCanvas.className = 'leaflet-image-layer leaflet-zoom-animated hydro-raster-overlay hydro-raster-sat-targets';
  watexCanvas.style.pointerEvents = 'none';
  watexCanvas.style.opacity = String(currentOpacity);
  const watexCtx = watexCanvas.getContext('2d');
  const watexImgData = watexCtx.createImageData(WATEX_FILTER_W, WATEX_FILTER_H);

  let watexCanvasBaseW = WATEX_FILTER_W;
  const WatexFilterCanvasLayer = L.Layer.extend({
    onAdd(m) {
      this._map = m;
      m.getPanes().overlayPane.appendChild(watexCanvas);
      this._reset();
    },
    onRemove() {
      watexCanvas.remove();
      this._map = null;
    },
    getEvents() {
      return {
        viewreset: this._reset,
        zoom: this._reset,
        zoomanim: this._animateZoom,
      };
    },
    _animateZoom(e) {
      if (!this._map) return;
      const nw = this._map._latLngToNewLayerPoint(imageBounds.getNorthWest(), e.zoom, e.center);
      const se = this._map._latLngToNewLayerPoint(imageBounds.getSouthEast(), e.zoom, e.center);
      const scale = Math.max(1e-4, (se.x - nw.x) / Math.max(1, watexCanvasBaseW));
      L.DomUtil.setTransform(watexCanvas, nw, scale);
    },
    _reset() {
      if (!this._map) return;
      const topLeft = this._map.latLngToLayerPoint(imageBounds.getNorthWest());
      const bottomRight = this._map.latLngToLayerPoint(imageBounds.getSouthEast());
      const size = bottomRight.subtract(topLeft);
      watexCanvasBaseW = Math.max(1, size.x);
      L.DomUtil.setPosition(watexCanvas, topLeft);
      watexCanvas.style.width = `${watexCanvasBaseW}px`;
      watexCanvas.style.height = `${Math.max(1, size.y)}px`;
    },
  });
  const watexFilterLayer = new WatexFilterCanvasLayer();

  function loadImgSimple(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Failed to load ${src}`));
      img.src = src;
    });
  }

  function ensureWatexFilterData() {
    if (watexScoreBuf && watexMaskBuf) return Promise.resolve(true);
    if (!watexDataPromise) {
      watexDataPromise = Promise.all([
        loadImgSimple('./data/terrain3d_watex.png?v=20261208m10'),
        loadImgSimple('./data/terrain3d_mask_ao.png?v=20261208m10'),
      ])
        .then(([watexImg, maskImg]) => {
          const tmpC = document.createElement('canvas');
          tmpC.width = WATEX_FILTER_W;
          tmpC.height = WATEX_FILTER_H;
          const tmpCtx = tmpC.getContext('2d', { willReadFrequently: true });

          tmpCtx.clearRect(0, 0, WATEX_FILTER_W, WATEX_FILTER_H);
          tmpCtx.drawImage(watexImg, 0, 0, WATEX_FILTER_W, WATEX_FILTER_H);
          const wPx = tmpCtx.getImageData(0, 0, WATEX_FILTER_W, WATEX_FILTER_H).data;

          tmpCtx.clearRect(0, 0, WATEX_FILTER_W, WATEX_FILTER_H);
          tmpCtx.drawImage(maskImg, 0, 0, WATEX_FILTER_W, WATEX_FILTER_H);
          const mPx = tmpCtx.getImageData(0, 0, WATEX_FILTER_W, WATEX_FILTER_H).data;

          const total = WATEX_FILTER_W * WATEX_FILTER_H;
          watexScoreBuf = new Uint8Array(total);
          watexMaskBuf = new Uint8Array(total);
          for (let i = 0; i < total; i += 1) {
            const p = i * 4;
            watexScoreBuf[i] = Math.round((wPx[p] / 255) * 100);
            watexMaskBuf[i] = mPx[p];
          }
          return true;
        })
        .catch((err) => {
          watexDataPromise = null;
          console.warn('[HydroIntel] Failed to load WATEX filter buffers:', err);
          return false;
        });
    }
    return watexDataPromise;
  }

  function redrawWatexFilterCanvas() {
    if (!watexScoreBuf || !watexMaskBuf) return;
    const dst = watexImgData.data;
    const total = WATEX_FILTER_W * WATEX_FILTER_H;
    for (let i = 0; i < total; i += 1) {
      const m = watexMaskBuf[i];
      const s = watexScoreBuf[i];
      const p = i * 4;
      if (m < 60 || s < watexFilterMin || s > watexFilterMax) {
        dst[p + 3] = 0;
      } else {
        const lp = s * 4;
        dst[p] = watexLut[lp];
        dst[p + 1] = watexLut[lp + 1];
        dst[p + 2] = watexLut[lp + 2];
        dst[p + 3] = Math.round((watexLut[lp + 3] * m) / 255);
      }
    }
    watexCtx.putImageData(watexImgData, 0, 0);
    watexCanvas.style.opacity = String(currentOpacity);
  }

  function syncWatexOverlayVisual() {
    if (currentMode !== 'sat_targets') {
      if (map.hasLayer(watexFilterLayer)) map.removeLayer(watexFilterLayer);
      return;
    }
    const isFiltered = watexFilterMin > 0 || watexFilterMax < 100;
    if (isFiltered && watexScoreBuf && watexMaskBuf) {
      if (map.hasLayer(rasterOverlays.sat_targets)) {
        map.removeLayer(rasterOverlays.sat_targets);
      }
      redrawWatexFilterCanvas();
      if (!map.hasLayer(watexFilterLayer)) {
        watexFilterLayer.addTo(map);
      }
    } else {
      if (map.hasLayer(watexFilterLayer)) {
        map.removeLayer(watexFilterLayer);
      }
      if (!map.hasLayer(rasterOverlays.sat_targets)) {
        rasterOverlays.sat_targets.addTo(map);
      }
      rasterOverlays.sat_targets.setOpacity(currentOpacity);
    }
  }

  // 3. Split-Screen Swipe Compare UI + Synchronized Clipping
  const compareOverlayEl = document.createElement('div');
  compareOverlayEl.className = 'hydro-compare-overlay';
  compareOverlayEl.style.display = 'none';

  const compareDividerEl = document.createElement('div');
  compareDividerEl.className = 'hydro-compare-divider';

  const compareLineEl = document.createElement('div');
  compareLineEl.className = 'hydro-compare-line';

  const comparePillLeft = document.createElement('div');
  comparePillLeft.className = 'hydro-compare-pill hydro-compare-pill-left';
  comparePillLeft.textContent = 'DEPTH (m bgl)';

  const comparePillRight = document.createElement('div');
  comparePillRight.className = 'hydro-compare-pill hydro-compare-pill-right';
  comparePillRight.textContent = 'QUANTITY (m³/day)';

  const compareHandleEl = document.createElement('div');
  compareHandleEl.className = 'hydro-compare-handle';
  compareHandleEl.setAttribute('role', 'slider');
  compareHandleEl.setAttribute('tabindex', '0');
  compareHandleEl.setAttribute('aria-label', 'Split screen comparison slider between Depth and Quantity');
  compareHandleEl.setAttribute('aria-valuemin', '5');
  compareHandleEl.setAttribute('aria-valuemax', '95');
  compareHandleEl.setAttribute('aria-valuenow', '50');
  compareHandleEl.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="8 7 3 12 8 17"></polyline>
      <polyline points="16 7 21 12 16 17"></polyline>
      <line x1="12" y1="4" x2="12" y2="20"></line>
    </svg>
  `;

  compareDividerEl.appendChild(compareLineEl);
  compareDividerEl.appendChild(comparePillLeft);
  compareDividerEl.appendChild(comparePillRight);
  compareDividerEl.appendChild(compareHandleEl);
  compareOverlayEl.appendChild(compareDividerEl);
  map.getContainer().appendChild(compareOverlayEl);

  L.DomEvent.disableClickPropagation(compareHandleEl);
  L.DomEvent.disableScrollPropagation(compareHandleEl);

  function clearCompareClip() {
    for (const overlay of [rasterOverlays.depth, rasterOverlays.yield]) {
      const img = overlay.getElement();
      if (img) {
        img.style.clipPath = '';
      }
    }
  }

  function applyImageClip(overlay, side, splitClientX) {
    const imgEl = overlay.getElement();
    if (!imgEl) return;

    const imgRect = imgEl.getBoundingClientRect();
    if (imgRect.width <= 0) return;

    const elemWidth = imgEl.offsetWidth || parseFloat(imgEl.style.width) || imgRect.width;
    const scaleX = elemWidth > 0 ? imgRect.width / elemWidth : 1;
    const localSplitX = (splitClientX - imgRect.left) / (scaleX || 1);

    if (side === 'left') {
      if (localSplitX <= 0) {
        imgEl.style.clipPath = `inset(0px ${elemWidth}px 0px 0px)`;
      } else if (localSplitX >= elemWidth) {
        imgEl.style.clipPath = 'inset(0px 0px 0px 0px)';
      } else {
        const rightInset = Math.max(0, elemWidth - localSplitX);
        imgEl.style.clipPath = `inset(0px ${rightInset}px 0px 0px)`;
      }
    } else {
      if (localSplitX <= 0) {
        imgEl.style.clipPath = 'inset(0px 0px 0px 0px)';
      } else if (localSplitX >= elemWidth) {
        imgEl.style.clipPath = `inset(0px 0px 0px ${elemWidth}px)`;
      } else {
        const leftInset = Math.max(0, localSplitX);
        imgEl.style.clipPath = `inset(0px 0px 0px ${leftInset}px)`;
      }
    }
  }

  function updateCompareClip() {
    if (currentMode !== 'compare') return;

    const container = map.getContainer();
    const mapRect = container.getBoundingClientRect();
    if (mapRect.width <= 0) return;

    const clampedRatio = Math.min(0.95, Math.max(0.05, splitRatio));
    const splitPx = clampedRatio * mapRect.width;
    const splitClientX = mapRect.left + splitPx;

    compareDividerEl.style.left = `${splitPx}px`;
    compareHandleEl.setAttribute('aria-valuenow', String(Math.round(clampedRatio * 100)));

    applyImageClip(rasterOverlays.depth, 'left', splitClientX);
    applyImageClip(rasterOverlays.yield, 'right', splitClientX);
  }

  rasterOverlays.depth.on('load', () => {
    if (currentMode === 'compare') updateCompareClip();
  });
  rasterOverlays.yield.on('load', () => {
    if (currentMode === 'compare') updateCompareClip();
  });

  // Pointer & Keyboard drag on split handle
  let isDraggingSplit = false;
  let activePointerId = null;

  function setSplitFromClientX(clientX) {
    const mapRect = map.getContainer().getBoundingClientRect();
    if (mapRect.width <= 0) return;
    splitRatio = Math.min(0.95, Math.max(0.05, (clientX - mapRect.left) / mapRect.width));
    updateCompareClip();
  }

  compareHandleEl.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    isDraggingSplit = true;
    activePointerId = e.pointerId;
    compareHandleEl.classList.add('is-dragging');
    if (typeof compareHandleEl.setPointerCapture === 'function') {
      compareHandleEl.setPointerCapture(e.pointerId);
    }
    setSplitFromClientX(e.clientX);
  });

  compareHandleEl.addEventListener('pointermove', (e) => {
    if (!isDraggingSplit || e.pointerId !== activePointerId) return;
    e.preventDefault();
    e.stopPropagation();
    setSplitFromClientX(e.clientX);
  });

  function endSplitDrag(e) {
    if (!isDraggingSplit) return;
    if (e && activePointerId !== null && e.pointerId !== activePointerId) return;
    isDraggingSplit = false;
    compareHandleEl.classList.remove('is-dragging');
    if (e && activePointerId !== null && typeof compareHandleEl.releasePointerCapture === 'function') {
      try {
        compareHandleEl.releasePointerCapture(activePointerId);
      } catch {
        // Ignore if capture already released
      }
    }
    activePointerId = null;
  }

  compareHandleEl.addEventListener('pointerup', endSplitDrag);
  compareHandleEl.addEventListener('pointercancel', endSplitDrag);

  compareHandleEl.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.08 : 0.02;
    let handled = true;
    if (e.key === 'ArrowLeft') {
      splitRatio = Math.max(0.05, splitRatio - step);
    } else if (e.key === 'ArrowRight') {
      splitRatio = Math.min(0.95, splitRatio + step);
    } else if (e.key === 'Home') {
      splitRatio = 0.05;
    } else if (e.key === 'End') {
      splitRatio = 0.95;
    } else {
      handled = false;
    }
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
      updateCompareClip();
    }
  });

  // Synchronize split seam during pan, zoom, and container resize
  let zoomAnimRaf = null;
  function stopZoomAnimSync() {
    if (zoomAnimRaf !== null) {
      cancelAnimationFrame(zoomAnimRaf);
      zoomAnimRaf = null;
    }
  }
  function startZoomAnimSync() {
    stopZoomAnimSync();
    const startTime = performance.now();
    const tick = () => {
      if (currentMode !== 'compare') {
        zoomAnimRaf = null;
        return;
      }
      updateCompareClip();
      if (performance.now() - startTime < 380) {
        zoomAnimRaf = requestAnimationFrame(tick);
      } else {
        zoomAnimRaf = null;
      }
    };
    zoomAnimRaf = requestAnimationFrame(tick);
  }

  map.on('move zoom viewreset zoomend moveend resize', () => {
    if (currentMode === 'compare') {
      updateCompareClip();
    }
  });
  map.on('zoomanim', () => {
    if (currentMode === 'compare') {
      startZoomAnimSync();
    }
  });
  map.on('zoomend', stopZoomAnimSync);

  if (typeof ResizeObserver !== 'undefined') {
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      if (currentMode === 'compare') {
        updateCompareClip();
      }
    });
    resizeObserver.observe(map.getContainer());
  }

  // 4. Vector Overlays from vectorsData.features
  const features = Array.isArray(vectorsData?.features) ? vectorsData.features : [];

  const regionBoundaryFeatures = features.filter((f) => f?.properties?.feature_type === 'region_boundary');
  const depthContourFeatures = features.filter((f) => f?.properties?.feature_type === 'depth_contour');
  const yieldContourFeatures = features.filter((f) => f?.properties?.feature_type === 'yield_contour');
  const wadiFeatures = features.filter((f) => f?.properties?.feature_type === 'wadi');
  const boreholeFeatures = features.filter((f) => f?.properties?.feature_type === 'borehole');
  const swimsFeatures = features.filter((f) => f?.properties?.feature_type === 'swims_well');
  const vesFeatures = features.filter((f) => f?.properties?.feature_type === 'ves_station');
  const seismicFaultFeatures = features.filter((f) => f?.properties?.feature_type === 'seismic_fault');
  const seismicEventFeatures = features.filter((f) => f?.properties?.feature_type === 'seismic_event');
  const lineamentFeatures = features.filter((f) => f?.properties?.feature_type === 'lineament');
  const plannedRoadFeatures = features.filter((f) => f?.properties?.feature_type === 'planned_road');
  const targetFeatures = features
    .filter((f) => f?.properties?.feature_type === 'target_zone')
    .sort((a, b) => (Number(a?.properties?.rank) || 99) - (Number(b?.properties?.rank) || 99));

  // Somaliland Regional Boundaries (non-interactive so clicks pass through to sample points)
  const bordersLayer = L.geoJSON(
    { type: 'FeatureCollection', features: regionBoundaryFeatures },
    {
      pane: 'hydroBorders',
      interactive: false,
      style: {
        color: '#38bdf8',
        weight: 1.8,
        dashArray: '6 4',
        fillOpacity: 0,
        opacity: 0.78
      }
    }
  );

  const depthContourLayer = L.geoJSON(
    { type: 'FeatureCollection', features: depthContourFeatures },
    {
      pane: 'hydroVectors',
      style: (feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        const isSubtle = currentMode === 'compare' || currentMode === 'gwpz';
        return {
          color: isMajor ? '#e2e8f0' : '#94a3b8',
          weight: isMajor ? (isSubtle ? 1.4 : 1.8) : 0.9,
          opacity: isSubtle ? (isMajor ? 0.5 : 0.3) : (isMajor ? 0.78 : 0.48),
          dashArray: isMajor ? null : '4 4',
          interactive: true
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const label = p.label || (p.level_m !== undefined ? `SWL ${p.level_m} m bgl` : 'Depth Contour');
        layer.bindTooltip(escapeHtml(label), {
          sticky: true,
          className: 'hydro-bh-tooltip',
          direction: 'top'
        });
      }
    }
  );

  const yieldContourLayer = L.geoJSON(
    { type: 'FeatureCollection', features: yieldContourFeatures },
    {
      pane: 'hydroVectors',
      style: (feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        const isSubtle = currentMode === 'compare';
        return {
          color: isMajor ? '#34d399' : '#10b981',
          weight: isMajor ? (isSubtle ? 1.4 : 1.8) : 0.9,
          opacity: isSubtle ? (isMajor ? 0.5 : 0.3) : (isMajor ? 0.8 : 0.5),
          dashArray: isMajor ? null : '4 4',
          interactive: true
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const label = p.label || (
          p.level_m3_day !== undefined
            ? `${p.level_m3_day} m³/day (${p.level_m3_hr ?? Math.round(p.level_m3_day / 20)} m³/hr)`
            : 'Yield Contour'
        );
        layer.bindTooltip(escapeHtml(label), {
          sticky: true,
          className: 'hydro-bh-tooltip',
          direction: 'top'
        });
      }
    }
  );

  // D8 Extracted Seasonal Wadis with subtle glow underlay + crisp dashed channel
  const wadiLayerGroup = L.layerGroup();
  const wadiGlowLayer = L.geoJSON(
    { type: 'FeatureCollection', features: wadiFeatures },
    {
      pane: 'hydroVectors',
      interactive: false,
      style: {
        color: '#38bdf8',
        weight: 5.5,
        opacity: 0.22,
        lineCap: 'round',
        lineJoin: 'round'
      }
    }
  );
  const wadiCoreLayer = L.geoJSON(
    { type: 'FeatureCollection', features: wadiFeatures },
    {
      pane: 'hydroVectors',
      style: (feature) => ({
        color: '#38bdf8',
        weight: feature?.properties?.is_main ? 2.2 : 1.6,
        opacity: 0.88,
        dashArray: '8 4',
        lineCap: 'round',
        lineJoin: 'round'
      }),
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const name = p.name || 'Seasonal Wadi Channel (D8)';
        const order = p.stream_order || p.order || 'D8 Extracted';
        const accum = p.max_flow_accum || p.flow_accum || p.cells;
        layer.bindPopup(
          `<div class="hydro-popup-header">
            <span class="hydro-popup-code" style="color:#38bdf8;">${escapeHtml(name)}</span>
            <span class="hydro-popup-badge" style="background:rgba(56,189,248,0.16);color:#38bdf8;">Wadi</span>
          </div>
          <div class="hydro-popup-grid">
            <div class="hydro-popup-kv"><span class="hydro-popup-k">Drainage</span><span class="hydro-popup-v">${escapeHtml(order)}</span></div>
            <div class="hydro-popup-kv"><span class="hydro-popup-k">Recharge Role</span><span class="hydro-popup-v">Alluvial</span></div>
            ${accum ? `<div class="hydro-popup-kv"><span class="hydro-popup-k">Flow Accum</span><span class="hydro-popup-v">${escapeHtml(accum)} cells</span></div>` : ''}
          </div>
          <div class="hydro-popup-meta">Seasonal flash-flood channel promoting focused alluvial groundwater recharge.</div>`,
          { className: 'hydro-leaflet-popup' }
        );
      }
    }
  );
  wadiLayerGroup.addLayer(wadiGlowLayer);
  wadiLayerGroup.addLayer(wadiCoreLayer);

  // Calibrated Reference Boreholes
  const boreholeLayerGroup = L.layerGroup();
  const boreholeRegistry = new Map();

  function buildBoreholePopupHtml(props) {
    const color = getBoreholeColor(props.yield_m3_hr);
    const tier = getBoreholeTierLabel(props.yield_m3_hr);
    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code">${escapeHtml(props.code)} — ${escapeHtml(props.name)}</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(props.wellfield || props.region || 'Somaliland')}</div>
        </div>
        <span class="hydro-popup-badge" style="background:${color}26;color:${color};border:1px solid ${color}55;">
          ${escapeHtml(props.status || 'Active')}
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Yield</span>
          <span class="hydro-popup-v" style="color:${color};">${escapeHtml(props.yield_m3_hr)} m³/hr (${escapeHtml(props.yield_m3_day)} m³/day)</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">SWL / Depth</span>
          <span class="hydro-popup-v">${escapeHtml(props.swl_m)} m / ${escapeHtml(props.depth_m)} m</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">TDS / EC</span>
          <span class="hydro-popup-v">${escapeHtml(props.tds_mg_l)} mg/L · ${escapeHtml(props.ec_us_cm)} µS/cm</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Aquifer</span>
          <span class="hydro-popup-v">${escapeHtml(props.aquifer || '—')}</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        ${escapeHtml(tier)}<br/>
        Source: ${escapeHtml(props.source || 'SWALIM / HWA')} (${escapeHtml(props.year || 'Ref')})
      </div>
    `;
  }

  for (const feature of boreholeFeatures) {
    if (!feature?.geometry?.coordinates) continue;
    const [lng, lat] = feature.geometry.coordinates;
    const props = { ...(feature.properties || {}), lat, lng };
    const color = getBoreholeColor(props.yield_m3_hr);
    const yieldHr = Number(props.yield_m3_hr) || 0;
    const radius = yieldHr > 40 ? 7.5 : yieldHr >= 15 ? 6.5 : 5.5;

    const marker = L.circleMarker([lat, lng], {
      pane: 'hydroBoreholes',
      radius,
      color: '#ffffff',
      weight: 2,
      opacity: 0.95,
      fillColor: color,
      fillOpacity: 0.92
    });

    marker.bindTooltip(
      `${escapeHtml(props.code)} — ${escapeHtml(props.yield_m3_day)} m³/day`,
      {
        direction: 'top',
        offset: [0, -6],
        className: 'hydro-bh-tooltip'
      }
    );

    marker.bindPopup(buildBoreholePopupHtml(props), {
      className: 'hydro-leaflet-popup',
      maxWidth: 320
    });

    marker.on('click', (e) => {
      if (isTransectMode) return;
      L.DomEvent.stopPropagation(e);
      if (typeof callbacks?.onBoreholeSelect === 'function') {
        callbacks.onBoreholeSelect(props);
      }
    });

    boreholeLayerGroup.addLayer(marker);
    if (props.code) {
      boreholeRegistry.set(String(props.code).trim().toUpperCase(), {
        marker,
        props,
        lat,
        lng
      });
    }
  }

  // FAO SWALIM SWIMS Boreholes (1,000+ live operational status wells on 60 FPS Canvas renderer)
  const swimsCanvasRenderer = L.canvas({ padding: 0.5, pane: 'hydroSwims' });
  const swimsLayerGroup = L.layerGroup();

  function buildSwimsPopupHtml(props, lat, lng) {
    const swimsId = props.swims_id ?? props.id ?? props.code ?? 'SWIMS';
    const statusStyle = getSwimsStatusStyle(props.status);
    const sourceLabel = props.source || 'FAO SWALIM SWIMS (Live)';
    const sourceType = props.source_type || 'Borehole';
    const wellName = props.name || props.village || props.location || '';

    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:${statusStyle.fill};">FAO SWALIM SWIMS Borehole #${escapeHtml(swimsId)}</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(sourceLabel)}${wellName ? ` · ${escapeHtml(wellName)}` : ''}</div>
        </div>
        <span class="hydro-popup-badge" style="background:${statusStyle.bg};color:${statusStyle.fill};border:1px solid ${statusStyle.border};">
          ${escapeHtml(statusStyle.label)}
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">GPS Coordinates</span>
          <span class="hydro-popup-v">${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Operational Status</span>
          <span class="hydro-popup-v" style="color:${statusStyle.fill};">${escapeHtml(statusStyle.label)}</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        Source Type: ${escapeHtml(sourceType)} · SWIMS ID #${escapeHtml(swimsId)}
        <button type="button" class="hydro-popup-action-btn" data-swims-sample="1">
          Sample Aquifer Model Here
        </button>
      </div>
    `;
  }

  for (const feature of swimsFeatures) {
    if (!feature?.geometry?.coordinates) continue;
    const [lng, lat] = feature.geometry.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const props = { ...(feature.properties || {}), lat, lng };
    const swimsId = props.swims_id ?? props.id ?? props.code ?? 'SWIMS';
    const statusStyle = getSwimsStatusStyle(props.status);

    const marker = L.circleMarker([lat, lng], {
      pane: 'hydroSwims',
      renderer: swimsCanvasRenderer,
      radius: 3.5,
      color: '#0f172a',
      weight: 1,
      opacity: 0.95,
      fillColor: statusStyle.fill,
      fillOpacity: 0.85
    });

    marker.bindTooltip(
      `SWIMS #${escapeHtml(swimsId)} • ${escapeHtml(statusStyle.label)}`,
      {
        direction: 'top',
        offset: [0, -5],
        className: 'hydro-bh-tooltip'
      }
    );

    marker.bindPopup(buildSwimsPopupHtml(props, lat, lng), {
      className: 'hydro-leaflet-popup',
      maxWidth: 320
    });

    marker.on('popupopen', (ev) => {
      const popupEl = ev?.popup?.getElement?.();
      if (!popupEl) return;
      const sampleBtn = popupEl.querySelector('[data-swims-sample]');
      if (sampleBtn) {
        sampleBtn.onclick = (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          selectPoint(lat, lng);
        };
      }
    });

    marker.on('click', (e) => {
      if (isTransectMode) return;
      L.DomEvent.stopPropagation(e);
      if (typeof callbacks?.onSwimsSelect === 'function') {
        callbacks.onSwimsSelect(props);
      }
      selectPoint(lat, lng);
      marker.openPopup();
    });

    swimsLayerGroup.addLayer(marker);
  }

  // Tectonic & Seismic Faults + Regional USGS Seismic Events
  const faultsLayerGroup = L.layerGroup();

  const seismicFaultLayer = L.geoJSON(
    { type: 'FeatureCollection', features: seismicFaultFeatures },
    {
      pane: 'hydroVectors',
      style: {
        color: '#fb7185',
        weight: 2.4,
        opacity: 0.9,
        dashArray: '8 4',
        lineCap: 'round',
        lineJoin: 'round',
        interactive: true
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const name = p.name || 'Somaliland Rift Fault';
        const trend = p.trend || 'Rift Trend';
        const throwM = p.estimated_throw_m ?? p.throw_m;
        layer.bindTooltip(
          `${escapeHtml(name)} • ${escapeHtml(trend)}`,
          { sticky: true, className: 'hydro-bh-tooltip', direction: 'top' }
        );
        layer.bindPopup(
          `<div class="hydro-popup-header">
            <div>
              <div class="hydro-popup-code" style="color:#fb7185;">${escapeHtml(name)}</div>
              <div style="font-size:11px;color:#94a3b8;">${escapeHtml(p.basin || 'Somaliland Rift Margin')}</div>
            </div>
            <span class="hydro-popup-badge" style="background:rgba(251,113,133,0.18);color:#fb7185;border:1px solid rgba(251,113,133,0.45);">
              ${escapeHtml(p.fault_type || 'Fault')}
            </span>
          </div>
          <div class="hydro-popup-grid">
            <div class="hydro-popup-kv">
              <span class="hydro-popup-k">Strike / Trend</span>
              <span class="hydro-popup-v">${escapeHtml(trend)}</span>
            </div>
            <div class="hydro-popup-kv">
              <span class="hydro-popup-k">Est. Throw</span>
              <span class="hydro-popup-v">${throwM !== undefined && throwM !== null ? `${escapeHtml(throwM)} m` : '—'}</span>
            </div>
          </div>
          <div class="hydro-popup-meta">
            <strong>Hydrogeological Role:</strong> ${escapeHtml(p.hydro_role || 'Structural fracture conduit and basin-bounding control.')}<br/>
            Source: ${escapeHtml(p.source || 'BGS / Somaliland Rift Architecture')}
          </div>`,
          { className: 'hydro-leaflet-popup', maxWidth: 330 }
        );
      }
    }
  );
  faultsLayerGroup.addLayer(seismicFaultLayer);

  for (const feature of seismicEventFeatures) {
    if (!feature?.geometry?.coordinates) continue;
    const [lng, lat] = feature.geometry.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    // Plot regional USGS events near/within the wider Somaliland corridor
    if (
      lat < metaBounds.south - 1.5 ||
      lat > metaBounds.north + 1.5 ||
      lng < metaBounds.west - 1.5 ||
      lng > metaBounds.east + 1.5
    ) {
      continue;
    }
    const p = feature.properties || {};
    const mag = Number(p.mag ?? p.magnitude);
    const magLabel = Number.isFinite(mag) ? `M${mag.toFixed(1)}` : 'M—';
    const radius = Number.isFinite(mag) ? Math.min(10, Math.max(4.5, 3 + (mag - 2.5) * 1.5)) : 5;
    const depthKm = p.depth_km ?? p.depth;
    const eventTime = p.time_utc || p.date || p.time || 'Historical';

    const eqMarker = L.circleMarker([lat, lng], {
      pane: 'hydroVectors',
      radius,
      color: '#fb923c',
      weight: 1.5,
      opacity: 0.78,
      fillColor: '#f43f5e',
      fillOpacity: 0.34
    });

    eqMarker.bindTooltip(
      `${escapeHtml(magLabel)} Seismic Event${p.place ? ` • ${escapeHtml(p.place)}` : ''}`,
      { direction: 'top', offset: [0, -5], className: 'hydro-bh-tooltip' }
    );

    eqMarker.bindPopup(
      `<div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:#fb923c;">${escapeHtml(magLabel)} Earthquake</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(p.place || 'Somaliland / Gulf of Aden Margin')}</div>
        </div>
        <span class="hydro-popup-badge" style="background:rgba(251,146,60,0.18);color:#fb923c;border:1px solid rgba(251,146,60,0.45);">USGS</span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv"><span class="hydro-popup-k">Magnitude</span><span class="hydro-popup-v">${escapeHtml(magLabel)}</span></div>
        <div class="hydro-popup-kv"><span class="hydro-popup-k">Focal Depth</span><span class="hydro-popup-v">${depthKm !== undefined && depthKm !== null ? `${escapeHtml(depthKm)} km` : '—'}</span></div>
      </div>
      <div class="hydro-popup-meta">Recorded: ${escapeHtml(eventTime)} · Regional rift stress indicator</div>`,
      { className: 'hydro-leaflet-popup', maxWidth: 300 }
    );

    faultsLayerGroup.addLayer(eqMarker);
  }

  // Sentinel-1 SAR Structural Lineaments (default hidden until toggled or SAR scan)
  const lineamentsLayerGroup = L.layerGroup();
  const lineamentsLayer = L.geoJSON(
    { type: 'FeatureCollection', features: lineamentFeatures },
    {
      pane: 'hydroVectors',
      style: {
        color: '#e879f9',
        weight: 1.5,
        opacity: 0.78,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: true
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const trend = p.trend || (p.azimuth_deg !== undefined ? `${p.azimuth_deg}°` : p.orientation) || 'Structural Trace';
        layer.bindTooltip(
          `SAR Lineament • ${escapeHtml(trend)}`,
          { sticky: true, className: 'hydro-bh-tooltip', direction: 'top' }
        );
      }
    }
  );
  lineamentsLayerGroup.addLayer(lineamentsLayer);

  // Numbered #1–#12 Undrilled WATEX Exploration Target Zones
  const targetsLayerGroup = L.layerGroup();
  const targetRegistry = new Map();

  function buildTargetPopupHtml(props) {
    const rank = Number(props.rank) || 0;
    const code = props.code || (rank ? `EXP-${String(rank).padStart(2, '0')}` : 'EXP');
    const score = Math.round(Number(props.target_score) || 0);
    const yieldDay = Number(props.est_yield_day) || 0;
    const yieldDayFmt = yieldDay.toLocaleString('en-US');
    const riskStyle = getSalinityRiskStyle(props.salinity_risk);
    const thermalVal = Number(props.thermal_anom_c);
    const thermalText = Number.isFinite(thermalVal)
      ? `${thermalVal > 0 ? '+' : ''}${thermalVal.toFixed(2)} °C`
      : '—';
    const faultDist = Number(props.fault_dist_km);
    const faultText = Number.isFinite(faultDist) ? `${faultDist.toFixed(1)} km` : '—';

    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:#fde68a;">#${escapeHtml(rank)} · ${escapeHtml(code)} — ${escapeHtml(props.name || 'Exploration Target')}</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(props.basin || props.region || 'Somaliland Basin')}</div>
        </div>
        <span class="hydro-popup-badge" style="background:rgba(251,191,36,0.18);color:#fde68a;border:1px solid rgba(251,191,36,0.48);">
          WATEX ${escapeHtml(score)}/100
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Pred. Yield</span>
          <span class="hydro-popup-v" style="color:#34d399;">${escapeHtml(props.est_yield_hr ?? '—')} m³/hr (${escapeHtml(yieldDayFmt)} m³/day)</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">SWL / Drill Depth</span>
          <span class="hydro-popup-v">${escapeHtml(props.swl_m ?? '—')} m / ${escapeHtml(props.drill_depth_m ?? '—')} m</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Salinity Risk</span>
          <span class="hydro-popup-v">
            <span class="hydro-popup-badge" style="background:${riskStyle.bg};color:${riskStyle.color};border:1px solid ${riskStyle.border};">${escapeHtml(props.salinity_risk || 'Moderate')}</span>
            <span style="font-size:11px;color:#cbd5e1;margin-left:4px;">${escapeHtml(props.tds_mg_l ?? '—')} mg/L</span>
          </span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Thermal / Fault</span>
          <span class="hydro-popup-v">${escapeHtml(thermalText)} · ${escapeHtml(faultText)}</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        <strong>Lithology:</strong> ${escapeHtml(props.lithology || '—')}<br/>
        <strong>VES/TEM Protocol:</strong> ${escapeHtml(props.survey_protocol || 'Conduct Schlumberger VES + TEM sounding and EC/TDS test prior to production drilling.')}
      </div>
    `;
  }

  for (const feature of targetFeatures) {
    if (!feature?.geometry?.coordinates) continue;
    const [lng, lat] = feature.geometry.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const props = { ...(feature.properties || {}), lat, lng };
    const rank = Number(props.rank) || 0;
    const code = props.code || (rank ? `EXP-${String(rank).padStart(2, '0')}` : 'EXP');
    const score = Math.round(Number(props.target_score) || 0);
    const yieldDayFmt = (Number(props.est_yield_day) || 0).toLocaleString('en-US');
    const isPrime = rank > 0 && rank <= 3;

    const targetIcon = L.divIcon({
      className: 'hydro-target-icon',
      html: `<div class="hydro-target-wrap"><div class="hydro-target-badge ${isPrime ? 'is-prime' : ''}"><span class="hydro-target-rank">#${escapeHtml(rank || '?')}</span></div></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 17],
      popupAnchor: [0, -18]
    });

    const marker = L.marker([lat, lng], {
      pane: 'hydroTargets',
      icon: targetIcon,
      zIndexOffset: 400 - rank
    });

    marker.bindTooltip(
      `${escapeHtml(code)} • Score ${escapeHtml(score)}/100 • ${escapeHtml(yieldDayFmt)} m³/day`,
      {
        direction: 'top',
        offset: [0, -14],
        className: 'hydro-target-tooltip'
      }
    );

    marker.bindPopup(buildTargetPopupHtml(props), {
      className: 'hydro-leaflet-popup',
      maxWidth: 340
    });

    marker.on('click', (e) => {
      if (isTransectMode) return;
      L.DomEvent.stopPropagation(e);
      if (typeof callbacks?.onTargetSelect === 'function') {
        callbacks.onTargetSelect(props);
      }
      selectPoint(lat, lng);
      marker.openPopup();
    });

    targetsLayerGroup.addLayer(marker);
    if (rank > 0) {
      targetRegistry.set(rank, { marker, props, lat, lng });
    }
  }

  // Schlumberger VES Sounding Stations (16 reference geophysical soundings)
  const vesLayerGroup = L.layerGroup();
  const vesRegistry = new Map();

  function formatVesRho(props) {
    if (props.aquifer_rho_range) return `${props.aquifer_rho_range} Ω·m`;
    const rho = props.aquifer_rho_ohm_m ?? props.rho_ohm_m;
    if (rho !== undefined && rho !== null && rho !== '') {
      return `${rho} Ω·m`;
    }
    return '—';
  }

  function formatVesAquiferWindow(props) {
    if (props.aquifer_window) return String(props.aquifer_window);
    if (props.aquifer_top_m !== undefined && props.aquifer_bottom_m !== undefined) {
      return `${props.aquifer_top_m}–${props.aquifer_bottom_m} m bgl`;
    }
    return '—';
  }

  function buildVesPopupHtml(props) {
    const code = props.code || 'VES';
    const name = props.name || 'VES Sounding';
    const basin = props.basin || props.region || 'Somaliland';
    const maxAb2 = props.max_ab2_m ?? 400;
    const windowLabel = formatVesAquiferWindow(props);
    const rhoLabel = formatVesRho(props);
    const salinityFlag = props.salinity_flag || 'Moderate';
    const flagStyle = getSalinityRiskStyle(salinityFlag);
    const surveyType = props.survey_type || 'Schlumberger VES + TEM Reference';

    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:#c4b5fd;">${escapeHtml(code)} — ${escapeHtml(name)}</div>
          <div style="font-size:11px;color:#94a3b8;">${escapeHtml(basin)}</div>
        </div>
        <span class="hydro-popup-badge" style="background:${flagStyle.bg};color:${flagStyle.color};border:1px solid ${flagStyle.border};">
          ${escapeHtml(salinityFlag)}
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Sounding Spread</span>
          <span class="hydro-popup-v">AB/2 max: ${escapeHtml(maxAb2)} m</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Aquifer Depth Window</span>
          <span class="hydro-popup-v">${escapeHtml(windowLabel)}</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Apparent Resistivity</span>
          <span class="hydro-popup-v" style="color:#ddd6fe;">${escapeHtml(rhoLabel)}</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Salinity Flag</span>
          <span class="hydro-popup-v" style="color:${flagStyle.color};">${escapeHtml(salinityFlag)}</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        <strong>Protocol:</strong> ${escapeHtml(surveyType)}<br/>
        1D geoelectric sounding curve synced to Field Lab analyzer.
      </div>
    `;
  }

  const vesIcon = L.divIcon({
    className: 'hydro-ves-icon',
    html: '<div class="hydro-ves-wrap"><div class="hydro-ves-triangle" aria-hidden="true">▲</div></div>',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    popupAnchor: [0, -14]
  });

  for (const feature of vesFeatures) {
    if (!feature?.geometry?.coordinates) continue;
    const [lng, lat] = feature.geometry.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const props = { ...(feature.properties || {}), lat, lng };
    const code = props.code || 'VES';
    const name = props.name || 'Sounding';
    const rhoLabel = formatVesRho(props);
    const salinityFlag = props.salinity_flag || 'Moderate';

    const marker = L.marker([lat, lng], {
      pane: 'hydroVes',
      icon: vesIcon,
      zIndexOffset: 250
    });

    marker.bindTooltip(
      `${escapeHtml(code)} • ${escapeHtml(name)} • ${escapeHtml(rhoLabel)} (${escapeHtml(salinityFlag)})`,
      {
        direction: 'top',
        offset: [0, -10],
        className: 'hydro-ves-tooltip'
      }
    );

    marker.bindPopup(buildVesPopupHtml(props), {
      className: 'hydro-leaflet-popup',
      maxWidth: 330
    });

    marker.on('click', (e) => {
      if (isTransectMode) return;
      L.DomEvent.stopPropagation(e);
      if (typeof callbacks?.onVesSelect === 'function') {
        callbacks.onVesSelect(props);
      }
      selectPoint(lat, lng);
      marker.openPopup();
    });

    vesLayerGroup.addLayer(marker);
    if (props.code) {
      vesRegistry.set(String(props.code).trim().toUpperCase(), { marker, props, lat, lng });
    }
  }

  // North Hargeisa Planned & Proposed Road Corridors
  const plannedRoadsLayerGroup = L.layerGroup();

  function buildPlannedRoadPopupHtml(props) {
    const name = props.name || 'North Hargeisa Planned Road';
    const somaliName = props.somali_name || '';
    const status = props.status || 'Planned';
    const style = getPlannedRoadStyle(status);
    const confidence = props.alignment_confidence || props.confidence || 'Indicative';
    const agency = props.agency || '—';
    const reportedKm = Number(props.length_km);
    const haversineKm = Number(props.haversine_km);
    let lengthText = '—';
    if (Number.isFinite(reportedKm) && Number.isFinite(haversineKm) && Math.abs(reportedKm - haversineKm) > 3) {
      lengthText = `${reportedKm.toFixed(1)} km (${haversineKm.toFixed(1)} km traced)`;
    } else if (Number.isFinite(reportedKm)) {
      lengthText = `${reportedKm.toFixed(1)} km`;
    } else if (Number.isFinite(haversineKm)) {
      lengthText = `${haversineKm.toFixed(1)} km`;
    }
    const waypoints = Array.isArray(props.waypoints) ? props.waypoints : [];
    const waypointsHtml = waypoints.length
      ? `<div style="margin-top:6px;"><strong>Waypoints:</strong> ${waypoints.map((w) => escapeHtml(w)).join(' → ')}</div>`
      : '';
    const summaryHtml = props.summary
      ? `<div style="margin-top:6px;">${escapeHtml(props.summary)}</div>`
      : '';
    const validSources = (Array.isArray(props.sources) ? props.sources : [])
      .map((u) => sanitizeHttpUrl(u))
      .filter(Boolean);
    const sourcesHtml = validSources.length
      ? `<div style="margin-top:6px;"><strong>Sources:</strong><ul style="margin:4px 0 0 14px;padding:0;">${validSources
          .map((u) => {
            let label = u;
            try {
              const parsed = new URL(u);
              label = `${parsed.hostname.replace(/^www\./, '')}${parsed.pathname.length > 1 ? parsed.pathname.slice(0, 28) + (parsed.pathname.length > 28 ? '…' : '') : ''}`;
            } catch {
              label = u.slice(0, 42);
            }
            return `<li style="margin-bottom:2px;"><a href="${escapeHtml(u)}" target="_blank" rel="noopener" style="color:#38bdf8;text-decoration:underline;word-break:break-all;">${escapeHtml(label)}</a></li>`;
          })
          .join('')}</ul></div>`
      : '';

    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:${style.color};">${escapeHtml(name)}</div>
          ${somaliName ? `<div style="font-size:11px;color:#94a3b8;font-style:italic;">${escapeHtml(somaliName)}</div>` : ''}
        </div>
        <span class="hydro-popup-badge" style="background:${style.bg};color:${style.color};border:1px solid ${style.border};white-space:nowrap;">
          ${escapeHtml(status)}
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Length</span>
          <span class="hydro-popup-v">${escapeHtml(lengthText)}</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Alignment Confidence</span>
          <span class="hydro-popup-v">${escapeHtml(confidence)}</span>
        </div>
        <div class="hydro-popup-kv" style="grid-column:1 / -1;">
          <span class="hydro-popup-k">Agency / Sponsor</span>
          <span class="hydro-popup-v" style="font-family:inherit;font-weight:500;">${escapeHtml(agency)}</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        ${props.date_info ? `<div><strong>Timeline:</strong> ${escapeHtml(props.date_info)}</div>` : ''}
        ${waypointsHtml}
        ${summaryHtml}
        ${sourcesHtml}
      </div>
    `;
  }

  if (plannedRoadFeatures.length > 0) {
    const plannedRoadsCasingLayer = L.geoJSON(
      { type: 'FeatureCollection', features: plannedRoadFeatures },
      {
        pane: 'hydroPlannedRoads',
        interactive: false,
        style: (feature) => {
          const style = getPlannedRoadStyle(feature?.properties?.status);
          return {
            color: '#0f172a',
            weight: style.weight + 3.2,
            opacity: 0.85,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false
          };
        }
      }
    );

    const plannedRoadsStrokeLayer = L.geoJSON(
      { type: 'FeatureCollection', features: plannedRoadFeatures },
      {
        pane: 'hydroPlannedRoads',
        style: (feature) => {
          const style = getPlannedRoadStyle(feature?.properties?.status);
          return {
            color: style.color,
            weight: style.weight,
            opacity: 0.95,
            dashArray: style.dashArray,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: true
          };
        },
        onEachFeature: (feature, layer) => {
          const props = feature?.properties || {};
          const name = props.name || 'Planned Road';
          const status = props.status || 'Planned';
          layer.bindTooltip(
            `${escapeHtml(name)} • ${escapeHtml(status)}`,
            { sticky: true, className: 'hydro-bh-tooltip', direction: 'top' }
          );
          layer.bindPopup(buildPlannedRoadPopupHtml(props), {
            className: 'hydro-leaflet-popup',
            maxWidth: 360
          });
        }
      }
    );

    plannedRoadsLayerGroup.addLayer(plannedRoadsCasingLayer);
    plannedRoadsLayerGroup.addLayer(plannedRoadsStrokeLayer);
  }

  // Proprietary / MoWRD Field Upload Boreholes (populated via renderCustomBoreholes)
  const customBoreholesLayerGroup = L.layerGroup();

  function buildCustomBoreholePopupHtml(row, lat, lng) {
    const code = row.code || 'FIELD-BH';
    const name = row.name || 'Field Borehole';
    const yieldHr = Number(row.yield_m3_hr);
    const yieldHrText = Number.isFinite(yieldHr) ? yieldHr.toFixed(1).replace(/\.0$/, '') : '—';
    const yieldDay = Number.isFinite(Number(row.yield_m3_day))
      ? Math.round(Number(row.yield_m3_day))
      : (Number.isFinite(yieldHr) ? Math.round(yieldHr * 20) : null);
    const yieldDayText = yieldDay !== null ? `${yieldDay.toLocaleString('en-US')} m³/day` : '—';
    const swlText = Number.isFinite(Number(row.swl_m)) ? `${Number(row.swl_m)} m` : '—';
    const depthText = Number.isFinite(Number(row.depth_m)) ? `${Number(row.depth_m)} m` : '—';
    const tdsVal = Number(row.tds_mg_l);
    const tdsText = Number.isFinite(tdsVal) ? `${Math.round(tdsVal).toLocaleString('en-US')} mg/L` : '—';

    return `
      <div class="hydro-popup-header">
        <div>
          <div class="hydro-popup-code" style="color:#22d3ee;">[Field Upload] ${escapeHtml(code)} — ${escapeHtml(name)}</div>
          <div style="font-size:11px;color:#94a3b8;">MoWRD / Field Calibration Well</div>
        </div>
        <span class="hydro-popup-badge" style="background:rgba(34,211,238,0.18);color:#22d3ee;border:1px solid rgba(34,211,238,0.5);">
          Live Kriging
        </span>
      </div>
      <div class="hydro-popup-grid">
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Yield</span>
          <span class="hydro-popup-v" style="color:#22d3ee;">${escapeHtml(yieldHrText)} m³/hr (${escapeHtml(yieldDayText)})</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">SWL / Depth</span>
          <span class="hydro-popup-v">${escapeHtml(swlText)} / ${escapeHtml(depthText)}</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Salinity (TDS)</span>
          <span class="hydro-popup-v">${escapeHtml(tdsText)}</span>
        </div>
        <div class="hydro-popup-kv">
          <span class="hydro-popup-k">Coordinates</span>
          <span class="hydro-popup-v">${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E</span>
        </div>
      </div>
      <div class="hydro-popup-meta">
        Ingested into live client-side Residual Ordinary Kriging calibration.
      </div>
    `;
  }

  function syncContourLayers() {
    if (!layerVisibility.contours) {
      if (map.hasLayer(depthContourLayer)) map.removeLayer(depthContourLayer);
      if (map.hasLayer(yieldContourLayer)) map.removeLayer(yieldContourLayer);
      return;
    }

    if (currentMode === 'yield') {
      if (map.hasLayer(depthContourLayer)) map.removeLayer(depthContourLayer);
      if (!map.hasLayer(yieldContourLayer)) yieldContourLayer.addTo(map);
      yieldContourLayer.setStyle((feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        return {
          color: isMajor ? '#34d399' : '#10b981',
          weight: isMajor ? 1.8 : 0.9,
          opacity: isMajor ? 0.8 : 0.5,
          dashArray: isMajor ? null : '4 4'
        };
      });
    } else if (currentMode === 'compare') {
      if (!map.hasLayer(depthContourLayer)) depthContourLayer.addTo(map);
      if (!map.hasLayer(yieldContourLayer)) yieldContourLayer.addTo(map);
      depthContourLayer.setStyle((feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        return {
          color: isMajor ? '#e2e8f0' : '#94a3b8',
          weight: isMajor ? 1.3 : 0.8,
          opacity: isMajor ? 0.48 : 0.28,
          dashArray: isMajor ? null : '4 4'
        };
      });
      yieldContourLayer.setStyle((feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        return {
          color: isMajor ? '#34d399' : '#10b981',
          weight: isMajor ? 1.3 : 0.8,
          opacity: isMajor ? 0.48 : 0.28,
          dashArray: isMajor ? null : '4 4'
        };
      });
    } else {
      // 'depth', 'gwpz', 'recharge', 'mag_anomaly', 'basement_depth', and all 'sat_*' modes show depth contours (subtle outside 'depth')
      if (!map.hasLayer(depthContourLayer)) depthContourLayer.addTo(map);
      if (map.hasLayer(yieldContourLayer)) map.removeLayer(yieldContourLayer);
      const isSubtle = currentMode !== 'depth';
      depthContourLayer.setStyle((feature) => {
        const isMajor = Boolean(feature?.properties?.is_major);
        return {
          color: isMajor ? '#e2e8f0' : '#94a3b8',
          weight: isMajor ? (isSubtle ? 1.4 : 1.8) : 0.9,
          opacity: isSubtle ? (isMajor ? 0.45 : 0.25) : (isMajor ? 0.78 : 0.48),
          dashArray: isMajor ? null : '4 4'
        };
      });
    }
  }

  // Initialize default visible layers (lineaments defaults to false)
  bordersLayer.addTo(map);
  wadiLayerGroup.addTo(map);
  swimsLayerGroup.addTo(map);
  plannedRoadsLayerGroup.addTo(map);
  boreholeLayerGroup.addTo(map);
  vesLayerGroup.addTo(map);
  faultsLayerGroup.addTo(map);
  targetsLayerGroup.addTo(map);
  customBoreholesLayerGroup.addTo(map);

  // 5. Pulsing Target Reticle & Transect Graphics
  let reticleMarker = null;
  const reticleIcon = L.divIcon({
    className: 'hydro-reticle-icon',
    html: `
      <div class="hydro-reticle">
        <div class="hydro-reticle-ring-outer"></div>
        <div class="hydro-reticle-ring"></div>
        <div class="hydro-reticle-cross-h"></div>
        <div class="hydro-reticle-cross-v"></div>
        <div class="hydro-reticle-core"></div>
      </div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18]
  });

  function createTransectEndpointIcon(label) {
    const cls = label === 'A' ? 'hydro-transect-badge-a' : 'hydro-transect-badge-b';
    return L.divIcon({
      className: 'hydro-transect-icon',
      html: `<div class="hydro-transect-badge ${cls}">${label}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
  }

  const transectLayerGroup = L.layerGroup().addTo(map);
  let transectPreviewLine = null;
  let transectPreviewMarkerA = null;
  let activeHighlightRing = null;

  function clearDraftTransect() {
    transectPointA = null;
    if (transectPreviewLine) {
      transectLayerGroup.removeLayer(transectPreviewLine);
      transectPreviewLine = null;
    }
    if (transectPreviewMarkerA) {
      transectLayerGroup.removeLayer(transectPreviewMarkerA);
      transectPreviewMarkerA = null;
    }
  }

  function drawFinalTransect(latA, lngA, latB, lngB) {
    transectLayerGroup.clearLayers();
    transectPreviewLine = null;
    transectPreviewMarkerA = null;

    // Glow + crisp line
    L.polyline([[latA, lngA], [latB, lngB]], {
      pane: 'hydroTransect',
      color: '#38bdf8',
      weight: 6,
      opacity: 0.25,
      interactive: false
    }).addTo(transectLayerGroup);

    L.polyline([[latA, lngA], [latB, lngB]], {
      pane: 'hydroTransect',
      color: '#f8fafc',
      weight: 2.5,
      dashArray: '7 5',
      opacity: 0.95,
      interactive: false
    }).addTo(transectLayerGroup);

    L.marker([latA, lngA], {
      icon: createTransectEndpointIcon('A'),
      interactive: false,
      zIndexOffset: 500
    }).addTo(transectLayerGroup);

    L.marker([latB, lngB], {
      icon: createTransectEndpointIcon('B'),
      interactive: false,
      zIndexOffset: 500
    }).addTo(transectLayerGroup);
  }

  // 6. Map Pointer Interactions (Hover Telemetry, Click Selection, Transect Draw)
  map.on('mousemove', (e) => {
    const { lat, lng } = e.latlng;
    if (typeof hydroMath?.samplePoint === 'function' && typeof callbacks?.onHover === 'function') {
      const telemetry = hydroMath.samplePoint(lat, lng);
      if (telemetry) {
        callbacks.onHover(telemetry);
      }
    }

    if (isTransectMode && transectPointA) {
      const coords = [
        [transectPointA.lat, transectPointA.lng],
        [lat, lng]
      ];
      if (!transectPreviewLine) {
        transectPreviewLine = L.polyline(coords, {
          pane: 'hydroTransect',
          color: '#38bdf8',
          weight: 2.5,
          dashArray: '6 6',
          opacity: 0.9,
          interactive: false
        }).addTo(transectLayerGroup);
      } else {
        transectPreviewLine.setLatLngs(coords);
      }
    }
  });

  map.on('click', (e) => {
    const { lat, lng } = e.latlng;

    if (isTransectMode) {
      if (!transectPointA) {
        transectLayerGroup.clearLayers();
        transectPointA = { lat, lng };
        transectPreviewMarkerA = L.marker([lat, lng], {
          icon: createTransectEndpointIcon('A'),
          interactive: false,
          zIndexOffset: 500
        }).addTo(transectLayerGroup);
      } else {
        const pointA = transectPointA;
        isTransectMode = false;
        transectPointA = null;
        map.getContainer().classList.remove('hydro-crosshair-cursor');

        drawFinalTransect(pointA.lat, pointA.lng, lat, lng);
        if (typeof hydroMath?.sampleTransect === 'function') {
          const transectData = hydroMath.sampleTransect(pointA.lat, pointA.lng, lat, lng);
          if (typeof callbacks?.onTransectComplete === 'function') {
            callbacks.onTransectComplete(transectData);
          }
        }
      }
      return;
    }

    selectPoint(lat, lng);
  });

  // 7. Exported Control Methods
  function setMode(mode) {
    const nextMode = VALID_MODES.includes(mode) ? mode : 'depth';
    currentMode = nextMode;

    // Remove all rasters first, then mount active raster(s) in overlayPane
    if (map.hasLayer(watexFilterLayer)) {
      map.removeLayer(watexFilterLayer);
    }
    for (const overlay of Object.values(rasterOverlays)) {
      if (map.hasLayer(overlay)) {
        map.removeLayer(overlay);
      }
    }
    clearCompareClip();

    if (nextMode === 'compare') {
      compareOverlayEl.style.display = 'block';
      rasterOverlays.depth.addTo(map);
      rasterOverlays.yield.addTo(map);
      rasterOverlays.depth.setOpacity(currentOpacity);
      rasterOverlays.yield.setOpacity(currentOpacity);
      updateCompareClip();
      requestAnimationFrame(updateCompareClip);
    } else if (nextMode === 'sat_targets') {
      stopZoomAnimSync();
      compareOverlayEl.style.display = 'none';
      ensureWatexFilterData().then((ok) => {
        if (ok && currentMode === 'sat_targets') syncWatexOverlayVisual();
      });
      syncWatexOverlayVisual();
    } else {
      stopZoomAnimSync();
      compareOverlayEl.style.display = 'none';
      const activeOverlay = rasterOverlays[nextMode];
      if (activeOverlay) {
        activeOverlay.addTo(map);
        activeOverlay.setOpacity(currentOpacity);
      }
    }

    syncContourLayers();
  }

  function setOpacity(val) {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    const normalized = num > 1 ? num / 100 : num;
    currentOpacity = Math.min(1, Math.max(0, normalized));

    for (const overlay of Object.values(rasterOverlays)) {
      overlay.setOpacity(currentOpacity);
    }
    watexCanvas.style.opacity = String(currentOpacity);
    if (currentMode === 'compare') {
      updateCompareClip();
    }
  }

  function setWatexFilter(minVal = 0, maxVal = 100) {
    const lo = Math.max(0, Math.min(100, Math.round(Number(minVal) || 0)));
    const hi = Math.max(lo, Math.min(100, Math.round(Number(maxVal ?? 100))));
    watexFilterMin = lo;
    watexFilterMax = hi;

    for (const { marker, props } of targetRegistry.values()) {
      const score = Number(props.target_score) || 0;
      const match = score >= watexFilterMin && score <= watexFilterMax;
      if (match) {
        if (!targetsLayerGroup.hasLayer(marker)) targetsLayerGroup.addLayer(marker);
      } else if (targetsLayerGroup.hasLayer(marker)) {
        targetsLayerGroup.removeLayer(marker);
      }
    }

    if (lo > 0 || hi < 100) {
      ensureWatexFilterData().then((ok) => {
        if (ok) syncWatexOverlayVisual();
      });
    } else {
      syncWatexOverlayVisual();
    }
  }

  function setBasemap(key) {
    if (!basemapLayers[key] || key === currentBasemapKey) return;
    if (basemapLayers[currentBasemapKey] && map.hasLayer(basemapLayers[currentBasemapKey])) {
      map.removeLayer(basemapLayers[currentBasemapKey]);
    }
    currentBasemapKey = key;
    basemapLayers[key].addTo(map);
    basemapLayers[key].bringToBack();
  }

  const toggleableLayerGroups = {
    borders: bordersLayer,
    wadis: wadiLayerGroup,
    swims: swimsLayerGroup,
    planned_roads: plannedRoadsLayerGroup,
    boreholes: boreholeLayerGroup,
    ves: vesLayerGroup,
    faults: faultsLayerGroup,
    lineaments: lineamentsLayerGroup,
    targets: targetsLayerGroup
  };

  const layerKeyAliases = {
    borders: 'borders',
    border: 'borders',
    region_boundary: 'borders',
    region_boundaries: 'borders',
    regions: 'borders',
    contours: 'contours',
    contour: 'contours',
    depth_contour: 'contours',
    yield_contour: 'contours',
    wadis: 'wadis',
    wadi: 'wadis',
    swims: 'swims',
    swim: 'swims',
    swims_well: 'swims',
    swims_wells: 'swims',
    planned_roads: 'planned_roads',
    planned_road: 'planned_roads',
    roads: 'planned_roads',
    road: 'planned_roads',
    n_roads: 'planned_roads',
    boreholes: 'boreholes',
    borehole: 'boreholes',
    ves: 'ves',
    ves_station: 'ves',
    ves_stations: 'ves',
    faults: 'faults',
    fault: 'faults',
    seismic_fault: 'faults',
    seismic_faults: 'faults',
    seismic: 'faults',
    lineaments: 'lineaments',
    lineament: 'lineaments',
    targets: 'targets',
    target: 'targets',
    target_zone: 'targets',
    target_zones: 'targets'
  };

  function setLayerVisibility(layerKey, visible) {
    const show = Boolean(visible);
    const canonical = layerKeyAliases[String(layerKey).toLowerCase()];
    if (!canonical) return;

    layerVisibility[canonical] = show;
    if (canonical === 'contours') {
      syncContourLayers();
      return;
    }

    const group = toggleableLayerGroups[canonical];
    if (!group) return;
    if (show) {
      if (!map.hasLayer(group)) group.addTo(map);
    } else if (map.hasLayer(group)) {
      map.removeLayer(group);
    }
  }

  function flyTo(lat, lng, zoom = 14) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return;
    map.flyTo([la, ln], zoom, { duration: 0.7 });
  }

  function fitNationalBounds() {
    const isDesktop = map.getContainer().clientWidth >= 960;
    map.flyToBounds(imageBounds, {
      paddingTopLeft: isDesktop ? [24, 76] : [16, 130],
      paddingBottomRight: isDesktop ? [450, 20] : [16, 90],
      maxZoom: 6,
      duration: 0.75
    });
  }

  function flyToRegion(lat, lng, zoom = 10) {
    const la = Number(lat);
    const ln = Number(lng);
    const z = Number.isFinite(Number(zoom)) ? Number(zoom) : 10;
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return;
    flyToDrawerAware(la, ln, z);
  }

  function startTransectMode() {
    clearDraftTransect();
    isTransectMode = true;
    map.getContainer().classList.add('hydro-crosshair-cursor');
  }

  function cancelTransectMode() {
    isTransectMode = false;
    map.getContainer().classList.remove('hydro-crosshair-cursor');
    clearDraftTransect();
  }

  function renderPresetTransect(latA, lngA, latB, lngB) {
    isTransectMode = false;
    map.getContainer().classList.remove('hydro-crosshair-cursor');
    clearDraftTransect();

    drawFinalTransect(latA, lngA, latB, lngB);
    const bounds = L.latLngBounds([latA, lngA], [latB, lngB]);
    const isDesktop = map.getContainer().clientWidth >= 960;
    map.fitBounds(bounds, {
      paddingTopLeft: [60, 90],
      paddingBottomRight: [isDesktop ? 460 : 60, 60],
      maxZoom: 13
    });

    if (typeof hydroMath?.sampleTransect === 'function') {
      const transectData = hydroMath.sampleTransect(latA, lngA, latB, lngB);
      if (typeof callbacks?.onTransectComplete === 'function') {
        callbacks.onTransectComplete(transectData);
      }
      return transectData;
    }
    return null;
  }

  function highlightBorehole(code) {
    if (!code) return null;
    const entry = boreholeRegistry.get(String(code).trim().toUpperCase());
    if (!entry) return null;

    const { marker, props, lat, lng } = entry;
    map.flyTo([lat, lng], Math.max(map.getZoom(), 14), { duration: 0.65 });

    if (activeHighlightRing && map.hasLayer(activeHighlightRing)) {
      map.removeLayer(activeHighlightRing);
    }
    activeHighlightRing = L.circleMarker([lat, lng], {
      pane: 'hydroBoreholes',
      radius: 16,
      color: '#38bdf8',
      weight: 2.5,
      opacity: 0.9,
      fillColor: '#38bdf8',
      fillOpacity: 0.18,
      interactive: false
    }).addTo(map);

    setTimeout(() => {
      if (activeHighlightRing && map.hasLayer(activeHighlightRing)) {
        map.removeLayer(activeHighlightRing);
        activeHighlightRing = null;
      }
    }, 2000);

    if (layerVisibility.boreholes && map.hasLayer(boreholeLayerGroup)) {
      marker.openPopup();
    } else {
      L.popup({ className: 'hydro-leaflet-popup', maxWidth: 320 })
        .setLatLng([lat, lng])
        .setContent(buildBoreholePopupHtml(props))
        .openOn(map);
    }

    return props;
  }

  function flyToDrawerAware(lat, lng, targetZoom = 12) {
    const isDesktop = map.getContainer().clientWidth >= 960;
    if (isDesktop) {
      const projected = map.project([lat, lng], targetZoom);
      const drawerAwareCenter = map.unproject([projected.x + 210, projected.y], targetZoom);
      map.flyTo(drawerAwareCenter, targetZoom, { duration: 0.7 });
    } else {
      map.flyTo([lat, lng], targetZoom, { duration: 0.7 });
    }
  }

  function openFocusPopup(marker, isLayerVisible, group, lat, lng, popupHtml, maxWidth) {
    if (isLayerVisible && map.hasLayer(group)) {
      const popup = marker.getPopup();
      if (popup) {
        const prevAutoPan = popup.options.autoPan;
        popup.options.autoPan = false;
        marker.openPopup();
        popup.options.autoPan = prevAutoPan;
      } else {
        marker.openPopup();
      }
    } else {
      L.popup({ className: 'hydro-leaflet-popup', maxWidth, autoPan: false })
        .setLatLng([lat, lng])
        .setContent(popupHtml)
        .openOn(map);
    }
  }

  function focusTarget(rank) {
    const numericRank = Number(rank);
    const entry = targetRegistry.get(numericRank);
    if (!entry) return null;

    const { marker, props, lat, lng } = entry;
    flyToDrawerAware(lat, lng, 12);
    selectPoint(lat, lng);
    openFocusPopup(
      marker,
      layerVisibility.targets,
      targetsLayerGroup,
      lat,
      lng,
      buildTargetPopupHtml(props),
      340
    );

    return props;
  }

  function focusVes(code) {
    const rawCode = typeof code === 'object' && code !== null ? code.code : code;
    if (!rawCode) return null;
    const entry = vesRegistry.get(String(rawCode).trim().toUpperCase());
    if (!entry) return null;

    const { marker, props, lat, lng } = entry;
    flyToDrawerAware(lat, lng, 12);
    selectPoint(lat, lng);
    openFocusPopup(
      marker,
      layerVisibility.ves,
      vesLayerGroup,
      lat,
      lng,
      buildVesPopupHtml(props),
      330
    );

    return props;
  }

  function renderCustomBoreholes(customRows) {
    customBoreholesLayerGroup.clearLayers();
    if (!Array.isArray(customRows) || customRows.length === 0) {
      return 0;
    }

    let renderedCount = 0;
    for (let i = 0; i < customRows.length; i += 1) {
      const row = customRows[i];
      if (!row || typeof row !== 'object') continue;
      const lat = Number(row.lat);
      const lng = Number(row.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

      const code = row.code || `FLD-${String(i + 1).padStart(2, '0')}`;
      const yieldHr = Number(row.yield_m3_hr);
      const yieldTooltip = Number.isFinite(yieldHr) ? `${yieldHr.toFixed(1).replace(/\.0$/, '')} m³/hr` : '—';

      const marker = L.circleMarker([lat, lng], {
        pane: 'hydroCustomWells',
        radius: 7,
        color: '#ffffff',
        weight: 2.5,
        opacity: 1,
        fillColor: '#22d3ee',
        fillOpacity: 0.94,
        className: 'hydro-custom-well-marker'
      });

      marker.bindTooltip(
        `[Field Upload] ${escapeHtml(code)} • ${escapeHtml(yieldTooltip)}`,
        {
          direction: 'top',
          offset: [0, -7],
          className: 'hydro-custom-tooltip'
        }
      );

      marker.bindPopup(buildCustomBoreholePopupHtml({ ...row, code }, lat, lng), {
        className: 'hydro-leaflet-popup',
        maxWidth: 320
      });

      marker.on('click', (e) => {
        if (isTransectMode) return;
        L.DomEvent.stopPropagation(e);
        selectPoint(lat, lng);
        marker.openPopup();
      });

      customBoreholesLayerGroup.addLayer(marker);
      renderedCount += 1;
    }

    return renderedCount;
  }

  function selectPoint(lat, lng) {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;

    const site = typeof hydroMath?.samplePoint === 'function'
      ? hydroMath.samplePoint(la, ln)
      : { inBounds: true, lat: la, lng: ln };

    if (site && site.inBounds !== false) {
      if (!reticleMarker) {
        reticleMarker = L.marker([la, ln], {
          icon: reticleIcon,
          interactive: false,
          zIndexOffset: 600
        }).addTo(map);
      } else {
        reticleMarker.setLatLng([la, ln]);
      }
    }

    if (typeof callbacks?.onPointSelect === 'function' && site) {
      callbacks.onPointSelect(site);
    }
    return site;
  }

  // Activate default mode ('depth')
  setMode('depth');

  return {
    setMode,
    setOpacity,
    setWatexFilter,
    setBasemap,
    setLayerVisibility,
    flyTo,
    fitNationalBounds,
    flyToRegion,
    startTransectMode,
    cancelTransectMode,
    renderPresetTransect,
    highlightBorehole,
    focusTarget,
    focusVes,
    renderCustomBoreholes,
    selectPoint,
    getMap: () => map
  };
}
