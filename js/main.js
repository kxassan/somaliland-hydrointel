/**
 * Somaliland HydroIntel Pro — Application Bootstrapper
 * Loads national grid & vector datasets in parallel, initializes spatial math,
 * Leaflet map engine, and UI controller, and wires URL permalink state.
 */

import { createHydroMath } from './hydro-math.js?v=20261208m11';
import { createMapEngine } from './map-engine.js?v=20261208m11';
import { createUIController } from './ui-controller.js?v=20261208m11';

const DEFAULT_SITE = { lat: 9.71, lng: 44.08 }; // Geed Deeble Wellfield (Hargeisa)
const DEFAULT_MODE = 'depth';
const VALID_MODES = new Set([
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
const VALID_3D_DRAPES = new Set(['satellite', 'elevation', 'swl', 'yield', 'watex']);
const VALID_3D_CAMS = new Set(['all', 'hargeisa', 'erigavo', 'bosaso', 'dharoor', 'garowe']);
const VALID_3D_INTERVALS = new Set([50, 100, 200, 500]);
const DEFAULT_TRANSECT = { latA: 10.4396, lngA: 45.0143, latB: 8.85, lngB: 44.20 }; // Berbera -> Golis -> Hargeisa -> Hawd

function parseUrlState() {
  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(rawHash.includes('=') ? rawHash : '');

  const getParam = (key) => searchParams.get(key) ?? hashParams.get(key);

  const rawLat = parseFloat(getParam('lat'));
  const rawLng = parseFloat(getParam('lng'));
  const rawMode = getParam('mode');
  const rawDrape = getParam('drape');
  const rawCam = getParam('cam');
  const rawSlice = parseFloat(getParam('slice'));
  const rawContours = getParam('contours');
  const rawGmaps = getParam('gmaps');
  const rawInterval = parseInt(getParam('interval'), 10);
  const rawExag = parseFloat(getParam('exag'));
  const rawOpacity = parseFloat(getParam('opacity'));
  const rawDist = parseFloat(getParam('dist'));
  const rawWmin = parseFloat(getParam('wmin'));
  const rawWmax = parseFloat(getParam('wmax'));

  let mode = DEFAULT_MODE;
  if (rawMode === 'elevation_3d') {
    mode = 'elevation_3d';
  } else if (VALID_MODES.has(rawMode)) {
    mode = rawMode;
  }

  let contours = null;
  if (rawContours !== null) {
    contours = !(rawContours === '0' || rawContours === 'false');
  }

  let gmaps = null;
  if (rawGmaps !== null) {
    const normGmaps = String(rawGmaps).trim().toLowerCase();
    if (normGmaps === '0' || normGmaps === 'false') {
      gmaps = false;
    } else if (normGmaps === '1' || normGmaps === 'true') {
      gmaps = true;
    }
  }

  let opacity = null;
  if (Number.isFinite(rawOpacity)) {
    opacity = rawOpacity > 0 && rawOpacity <= 1
      ? Math.round(rawOpacity * 100)
      : Math.max(20, Math.min(100, Math.round(rawOpacity)));
  }

  return {
    lat: Number.isFinite(rawLat) ? rawLat : null,
    lng: Number.isFinite(rawLng) ? rawLng : null,
    mode,
    drape: VALID_3D_DRAPES.has(rawDrape) ? rawDrape : null,
    cam: VALID_3D_CAMS.has(rawCam) ? rawCam : null,
    slice: Number.isFinite(rawSlice) ? Math.max(0, Math.min(85, Math.round(rawSlice))) : null,
    contours,
    gmaps,
    interval: VALID_3D_INTERVALS.has(rawInterval) ? rawInterval : null,
    exag: Number.isFinite(rawExag) ? Math.max(5, Math.min(75, Math.round(rawExag))) : null,
    opacity,
    dist: Number.isFinite(rawDist) ? Math.max(2.2, Math.min(160, rawDist)) : null,
    wmin: Number.isFinite(rawWmin) ? Math.max(0, Math.min(100, Math.round(rawWmin))) : null,
    wmax: Number.isFinite(rawWmax) ? Math.max(0, Math.min(100, Math.round(rawWmax))) : null,
  };
}

function syncUrlState({ lat, lng, mode }) {
  try {
    const url = new URL(window.location.href);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      url.searchParams.set('lat', lat.toFixed(5));
      url.searchParams.set('lng', lng.toFixed(5));
    }
    if (mode && (VALID_MODES.has(mode) || mode === 'elevation_3d')) {
      url.searchParams.set('mode', mode);
    }
    window.history.replaceState(null, '', url.toString());
  } catch {
    // Ignore history errors in sandboxed/file:// contexts
  }
}

function hideLoadingOverlay() {
  const loader =
    document.getElementById('loading-overlay') ||
    document.getElementById('app-loading');
  if (loader) {
    loader.classList.add('is-hidden');
    loader.setAttribute('aria-hidden', 'true');
  }
}

function showFatalError(err) {
  console.error('[HydroIntel] Initialization failed:', err);
  hideLoadingOverlay();

  const existing = document.getElementById('hydro-boot-error');
  if (existing) existing.remove();

  const banner = document.createElement('div');
  banner.id = 'hydro-boot-error';
  banner.setAttribute('role', 'alert');
  banner.style.cssText = [
    'position:fixed',
    'inset:0',
    'z-index:9999',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'padding:24px',
    'background:rgba(15,23,42,0.92)',
    'color:#f8fafc',
    'font-family:Inter,system-ui,sans-serif',
  ].join(';');

  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:480px',
    'width:100%',
    'padding:24px',
    'border-radius:14px',
    'background:#1e293b',
    'border:1px solid rgba(244,63,94,0.45)',
    'box-shadow:0 20px 50px rgba(0,0,0,0.45)',
  ].join(';');

  const title = document.createElement('h2');
  title.textContent = 'Unable to Load Hydrogeological Datasets';
  title.style.cssText = 'margin:0 0 8px;font-size:18px;color:#fda4af;';

  const msg = document.createElement('p');
  msg.textContent = err?.message || 'Failed to fetch grid or vector data files.';
  msg.style.cssText = 'margin:0 0 16px;font-size:14px;line-height:1.5;color:#cbd5e1;';

  const retryBtn = document.createElement('button');
  retryBtn.type = 'button';
  retryBtn.textContent = 'Retry';
  retryBtn.style.cssText = [
    'padding:8px 16px',
    'border:none',
    'border-radius:8px',
    'background:#06b6d4',
    'color:#0f172a',
    'font-weight:600',
    'cursor:pointer',
  ].join(';');
  retryBtn.addEventListener('click', () => window.location.reload());

  card.append(title, msg, retryBtn);
  banner.appendChild(card);
  document.body.appendChild(banner);
}

async function fetchJson(url, label) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`${label} request failed (${res.status} ${res.statusText})`);
  }
  return res.json();
}

async function bootstrap() {
  const urlState = parseUrlState();

  const [gridData, vectorsData, roadsData] = await Promise.all([
    fetchJson('./data/hydro_grid.json?v=20261208m11', 'Hydrogeological grid'),
    fetchJson('./data/hydro_vectors.geojson?v=20261208m11', 'Hydrogeological vectors'),
    fetchJson('./data/planned_roads_north_hargeisa.geojson', 'North Hargeisa planned roads').catch((err) => {
      console.warn('[HydroIntel] Optional planned roads dataset unavailable:', err?.message || err);
      return { type: 'FeatureCollection', features: [] };
    }),
  ]);

  const plannedRoadFeatures = Array.isArray(roadsData?.features)
    ? roadsData.features
        .filter((f) => f && f.geometry)
        .map((f) => ({
          ...f,
          properties: {
            ...(f.properties || {}),
            feature_type: f.properties?.feature_type || 'planned_road',
          },
        }))
    : [];

  const mapVectorsData = {
    ...(vectorsData || { type: 'FeatureCollection', features: [] }),
    features: [
      ...(Array.isArray(vectorsData?.features) ? vectorsData.features : []),
      ...plannedRoadFeatures,
    ],
  };

  const hydroMath = createHydroMath(gridData, vectorsData);

  let activeMode = urlState.mode;
  let activeCoords =
    urlState.lat !== null &&
    urlState.lng !== null &&
    hydroMath.inBounds(urlState.lat, urlState.lng)
      ? { lat: urlState.lat, lng: urlState.lng }
      : { ...DEFAULT_SITE };

  let uiController = null;

  const mapEngine = createMapEngine('map', gridData, mapVectorsData, hydroMath, {
    onPointSelect(site) {
      if (site?.inBounds) {
        activeCoords = { lat: site.lat, lng: site.lng };
        syncUrlState({ ...activeCoords, mode: activeMode });
      }
      uiController?.updateSiteDossier(site);
    },
    onHover(telemetry) {
      uiController?.updateHoverTelemetry(telemetry);
    },
    onTransectComplete(transectData) {
      uiController?.renderTransect(transectData);
    },
    onBoreholeSelect(bh) {
      uiController?.selectBorehole(bh);
      const lat = Number(bh?.lat);
      const lng = Number(bh?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && hydroMath.inBounds(lat, lng)) {
        mapEngine.selectPoint(lat, lng);
      }
    },
    onTargetSelect(target) {
      uiController?.selectTarget?.(target);
      const lat = Number(target?.lat);
      const lng = Number(target?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && hydroMath.inBounds(lat, lng)) {
        mapEngine.selectPoint(lat, lng);
      }
    },
    onVesSelect(ves) {
      uiController?.selectVes?.(ves);
      const lat = Number(ves?.lat);
      const lng = Number(ves?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && hydroMath.inBounds(lat, lng)) {
        mapEngine.selectPoint(lat, lng);
      }
    },
  });

  // Wrap mapEngine.setMode so URL stays in sync when UI switches modes
  const originalSetMode = mapEngine.setMode.bind(mapEngine);
  mapEngine.setMode = (mode) => {
    if (VALID_MODES.has(mode)) {
      activeMode = mode;
      syncUrlState({ ...activeCoords, mode: activeMode });
    }
    return originalSetMode(mode);
  };

  uiController = createUIController({
    gridData,
    vectorsData,
    hydroMath,
    mapEngine,
  });

  const roadsChipLabel = document.querySelector('.layer-chip[data-layer="planned_roads"] span:last-child');
  if (roadsChipLabel) {
    roadsChipLabel.textContent = `N. Roads (${plannedRoadFeatures.length.toLocaleString('en-US')})`;
  }

  // Apply initial mode, select initial site, and populate initial cross-section
  const is3dBoot = urlState.mode === 'elevation_3d';
  if (is3dBoot) {
    originalSetMode(DEFAULT_MODE);
    uiController.setModeUI('elevation_3d');
  } else {
    mapEngine.setMode(activeMode);
    uiController.setModeUI(activeMode);
  }

  mapEngine.selectPoint(activeCoords.lat, activeCoords.lng);
  if (urlState.lat !== null && urlState.lng !== null && hydroMath.inBounds(urlState.lat, urlState.lng)) {
    mapEngine.flyTo(activeCoords.lat, activeCoords.lng, 12);
  } else {
    mapEngine.fitNationalBounds?.();
  }

  const initialTransect = hydroMath.sampleTransect(
    DEFAULT_TRANSECT.latA,
    DEFAULT_TRANSECT.lngA,
    DEFAULT_TRANSECT.latB,
    DEFAULT_TRANSECT.lngB,
    96
  );
  uiController.renderTransect(initialTransect);

  hideLoadingOverlay();

  if (is3dBoot) {
    await uiController.apply3DParams(urlState);
  } else if (urlState.wmin !== null || urlState.wmax !== null) {
    uiController.applyWatexFilter?.(urlState.wmin ?? 0, urlState.wmax ?? 100);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  bootstrap().catch(showFatalError);
});
