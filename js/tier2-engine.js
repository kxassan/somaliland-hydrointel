/**
 * tier2-engine.js — Tier-2 Geophysical, Petrophysical & Live Field-Ingestion Engine
 * Pure ES module (zero external dependencies) providing:
 *  - Calibrated Somaliland MoWRD/HWA field-test borehole sample dataset
 *  - Schlumberger VES CSV parser & 4-layer 1D geoelectric sounding interpreter
 *  - Proprietary borehole CSV parser & domain validator
 *  - Live Residual Ordinary Kriging calibration with spherical variograms & partial-pivoted solver
 *  - Cooper-Jacob 72-hour transient radial-flow pumping-test simulator
 */

const EARTH_RADIUS_KM = 6371.0088;
const MIN_NODE_SEPARATION_KM = 0.05; // 50 m duplicate-collar merge threshold

const DEFAULT_VARIOGRAMS = {
  swl: { nugget: 30.03, sill: 170.14, range_km: 8.5 },
  yield_hr: { nugget: 6.18, sill: 71.05, range_km: 4.5 },
  tds: { nugget: 3592.8, sill: 10778.4, range_km: 14.0 },
};

/**
 * 6 realistic national Somaliland MoWRD field-test borehole records spanning all 6 regions:
 * Borama (Awdal), Hargeisa/Laasdhure (Maroodi Jeex), Berbera (Sahil),
 * Burao (Togdheer), Erigavo (Sanaag), and Las Anod (Sool).
 */
export const SAMPLE_MOWRD_WELLS = [
  {
    code: 'MOWRD-BRM-01',
    name: 'MoWRD Borama / Amoud Valley Test Well',
    lat: 9.936,
    lng: 43.182,
    swl_m: 38.5,
    depth_m: 125,
    yield_m3_hr: 22.0,
    tds_mg_l: 680,
  },
  {
    code: 'MOWRD-LD-02',
    name: 'MoWRD Laasdhure Basin Observation Well',
    lat: 9.749,
    lng: 44.112,
    swl_m: 46.0,
    depth_m: 192,
    yield_m3_hr: 58.5,
    tds_mg_l: 615,
  },
  {
    code: 'MOWRD-BRB-03',
    name: 'MoWRD Dubar / Berbera Coastal Plain Well',
    lat: 10.345,
    lng: 45.065,
    swl_m: 14.5,
    depth_m: 85,
    yield_m3_hr: 34.0,
    tds_mg_l: 1320,
  },
  {
    code: 'MOWRD-BRO-04',
    name: 'MoWRD Burao Togdheer Wadi Test Well',
    lat: 9.522,
    lng: 45.534,
    swl_m: 88.0,
    depth_m: 195,
    yield_m3_hr: 28.5,
    tds_mg_l: 1150,
  },
  {
    code: 'MOWRD-ERG-05',
    name: 'MoWRD Erigavo Auradu Karst Test Well',
    lat: 10.616,
    lng: 47.368,
    swl_m: 62.0,
    depth_m: 165,
    yield_m3_hr: 68.0,
    tds_mg_l: 790,
  },
  {
    code: 'MOWRD-LSA-06',
    name: 'MoWRD Las Anod Taleex-Auradu Test Well',
    lat: 8.477,
    lng: 47.360,
    swl_m: 112.0,
    depth_m: 240,
    yield_m3_hr: 18.0,
    tds_mg_l: 2350,
  },
  {
    code: 'PSAWEN-BSO-07',
    name: 'PSAWEN Bosaso Baalade Fan Test Well',
    lat: 11.242,
    lng: 49.188,
    swl_m: 42.0,
    depth_m: 165,
    yield_m3_hr: 38.0,
    tds_mg_l: 1420,
  },
  {
    code: 'PSAWEN-GRW-08',
    name: 'PSAWEN / NUWACO Garowe Auradu Test Well',
    lat: 8.465,
    lng: 48.545,
    swl_m: 118.0,
    depth_m: 260,
    yield_m3_hr: 32.0,
    tds_mg_l: 1480,
  },
  {
    code: 'PSAWEN-GLK-09',
    name: 'PSAWEN / GALWACO Galkayo Karkar Test Well',
    lat: 6.785,
    lng: 47.432,
    swl_m: 148.0,
    depth_m: 225,
    yield_m3_hr: 22.0,
    tds_mg_l: 1460,
  },
];

/**
 * Sample Schlumberger VES sounding CSV (13 AB/2 spacings, 1.5–400 m).
 */
export const SAMPLE_VES_CSV = [
  'ab2_m,rho_a_ohm_m',
  '1.5,112.4',
  '3,96.8',
  '5,78.5',
  '10,56.2',
  '15,44.8',
  '25,35.6',
  '40,29.4',
  '65,27.8',
  '100,31.5',
  '150,42.0',
  '220,68.4',
  '300,118.5',
  '400,192.0',
].join('\n');

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function roundTo(val, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function normalizeHeader(h) {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function findColumnIndex(headers, aliases) {
  for (const alias of aliases) {
    const idx = headers.indexOf(alias);
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Parses and validates proprietary borehole CSV uploads against full Somaliland bounds.
 * @param {string} csvText
 * @returns {{ rows: Array<object>, errors: Array<string> }}
 */
export function parseBoreholeCSV(csvText) {
  const rows = [];
  const errors = [];

  if (typeof csvText !== 'string' || !csvText.trim()) {
    errors.push('CSV input is empty.');
    return { rows, errors };
  }

  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    errors.push('CSV must include a header row and at least one borehole data row.');
    return { rows, errors };
  }

  const headers = splitCsvLine(lines[0]).map(normalizeHeader);
  const idxCode = findColumnIndex(headers, ['code', 'well_id', 'borehole_id', 'id', 'bh_code']);
  const idxName = findColumnIndex(headers, ['name', 'well_name', 'site_name', 'location']);
  const idxLat = findColumnIndex(headers, ['lat', 'latitude', 'y']);
  const idxLng = findColumnIndex(headers, ['lng', 'lon', 'long', 'longitude', 'x']);
  const idxSwl = findColumnIndex(headers, ['swl_m', 'swl', 'static_water_level', 'water_level_m']);
  const idxDepth = findColumnIndex(headers, ['depth_m', 'depth', 'total_depth_m', 'drill_depth_m']);
  const idxYield = findColumnIndex(headers, ['yield_m3_hr', 'yield_hr', 'yield', 'q_m3_hr', 'discharge_m3_hr']);
  const idxTds = findColumnIndex(headers, ['tds_mg_l', 'tds', 'salinity_mg_l']);
  const idxEc = findColumnIndex(headers, ['ec_us_cm', 'ec']);

  const missingCols = [];
  if (idxLat === -1) missingCols.push('lat');
  if (idxLng === -1) missingCols.push('lng');
  if (idxSwl === -1) missingCols.push('swl_m');
  if (idxDepth === -1) missingCols.push('depth_m');
  if (idxYield === -1) missingCols.push('yield_m3_hr');
  if (idxTds === -1 && idxEc === -1) missingCols.push('tds_mg_l');

  if (missingCols.length > 0) {
    errors.push(`Missing required CSV column(s): ${missingCols.join(', ')}.`);
    return { rows, errors };
  }

  let autoSeq = 1;
  for (let i = 1; i < lines.length; i++) {
    const rowNum = i + 1;
    const cols = splitCsvLine(lines[i]);
    const lat = Number(cols[idxLat]);
    const lng = Number(cols[idxLng]);
    const swl = Number(cols[idxSwl]);
    const depth = Number(cols[idxDepth]);
    const yieldHr = Number(cols[idxYield]);

    let tds = idxTds !== -1 ? Number(cols[idxTds]) : NaN;
    if (!Number.isFinite(tds) && idxEc !== -1) {
      const ec = Number(cols[idxEc]);
      if (Number.isFinite(ec) && ec > 0) {
        tds = Math.round(ec * 0.65);
      }
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      errors.push(`Row ${rowNum}: Non-numeric lat/lng coordinates.`);
      continue;
    }
    if (lat < 4.10 || lat > 12.20 || lng < 42.40 || lng > 51.70) {
      errors.push(
        `Row ${rowNum}: Coordinates (${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E) are outside the Somaliland & Puntland domain (4.10–12.20°N, 42.40–51.70°E).`
      );
      continue;
    }
    if (!Number.isFinite(swl) || swl <= 0 || swl > 400) {
      errors.push(`Row ${rowNum}: Invalid swl_m (${cols[idxSwl]}). Expected 0 < swl_m <= 400 m.`);
      continue;
    }
    if (!Number.isFinite(depth) || depth <= 0 || depth > 1500 || depth < swl) {
      errors.push(`Row ${rowNum}: Invalid depth_m (${cols[idxDepth]}). Expected depth_m >= swl_m and <= 1500 m.`);
      continue;
    }
    if (!Number.isFinite(yieldHr) || yieldHr < 0 || yieldHr > 300) {
      errors.push(`Row ${rowNum}: Invalid yield_m3_hr (${cols[idxYield]}). Expected 0 <= yield <= 300 m³/hr.`);
      continue;
    }
    if (!Number.isFinite(tds) || tds < 50 || tds > 25000) {
      errors.push(`Row ${rowNum}: Invalid tds_mg_l (${idxTds !== -1 ? cols[idxTds] : ''}). Expected 50–25,000 mg/L.`);
      continue;
    }

    const rawCode = idxCode !== -1 ? (cols[idxCode] || '').trim() : '';
    const code = rawCode || `FLD-${String(autoSeq++).padStart(2, '0')}`;
    const rawName = idxName !== -1 ? (cols[idxName] || '').trim() : '';
    const name = rawName || `Field Borehole ${code}`;

    rows.push({
      code,
      name,
      lat: roundTo(lat, 5),
      lng: roundTo(lng, 5),
      swl_m: roundTo(swl, 1),
      depth_m: roundTo(depth, 1),
      yield_m3_hr: roundTo(yieldHr, 1),
      tds_mg_l: Math.round(tds),
    });
  }

  return { rows, errors };
}

function sphericalCov(hKm, nugget, sill, rangeKm, includeNuggetAtZero = true) {
  if (hKm <= 1e-9) {
    return includeNuggetAtZero ? sill + nugget : sill;
  }
  if (hKm >= rangeKm) return 0;
  const u = hKm / rangeKm;
  return sill * (1 - 1.5 * u + 0.5 * u * u * u);
}

/**
 * Partial-pivoted Gauss-Jordan inversion for symmetric Ordinary Kriging systems.
 */
function invertMatrix(matrix) {
  const n = matrix.length;
  const aug = new Array(n);
  for (let i = 0; i < n; i++) {
    const row = new Float64Array(n * 2);
    for (let j = 0; j < n; j++) {
      row[j] = matrix[i][j];
    }
    row[n + i] = 1;
    aug[i] = row;
  }

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let pivotAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const candidate = Math.abs(aug[r][col]);
      if (candidate > pivotAbs) {
        pivotAbs = candidate;
        pivotRow = r;
      }
    }

    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    let diag = aug[col][col];
    if (Math.abs(diag) < 1e-10) {
      diag = diag >= 0 ? 1e-6 : -1e-6;
      aug[col][col] = diag;
    }

    const invDiag = 1 / diag;
    for (let c = 0; c < n * 2; c++) {
      aug[col][c] *= invDiag;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < n * 2; c++) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  const inv = new Array(n);
  for (let i = 0; i < n; i++) {
    inv[i] = Array.from(aug[i].subarray(n, n * 2));
  }
  return inv;
}

function buildKrigingSolver(nodes, vario, residualKey) {
  const n = nodes.length;
  const rangeKm = Math.max(1.0, Number(vario?.range_km) || 8.5);
  const sill = Math.max(1e-3, Number(vario?.sill) || 50);
  const nugget = Math.max(sill * 0.05, Number(vario?.nugget) || sill * 0.15);

  const dim = n + 1;
  const K = Array.from({ length: dim }, () => new Array(dim).fill(0));
  for (let i = 0; i < n; i++) {
    K[i][i] = sill + nugget;
    K[i][n] = 1;
    K[n][i] = 1;
    for (let j = i + 1; j < n; j++) {
      const d = haversineKm(nodes[i].lat, nodes[i].lng, nodes[j].lat, nodes[j].lng);
      const c = sphericalCov(d, nugget, sill, rangeKm, true);
      K[i][j] = c;
      K[j][i] = c;
    }
  }
  K[n][n] = 0;

  const Kinv = invertMatrix(K);
  const residuals = nodes.map((pt) => pt[residualKey]);

  return {
    predict(lat, lng, smoothAtObs = true) {
      if (n === 0) return { delta: 0, std: 0 };
      const rhs = new Array(dim);
      for (let i = 0; i < n; i++) {
        const d = haversineKm(lat, lng, nodes[i].lat, nodes[i].lng);
        rhs[i] = sphericalCov(d, nugget, sill, rangeKm, !smoothAtObs);
      }
      rhs[n] = 1;

      let delta = 0;
      let covDot = 0;
      let mu = 0;

      for (let i = 0; i < n; i++) {
        let w = 0;
        const row = Kinv[i];
        for (let j = 0; j < dim; j++) {
          w += row[j] * rhs[j];
        }
        delta += w * residuals[i];
        covDot += w * rhs[i];
      }

      const muRow = Kinv[n];
      for (let j = 0; j < dim; j++) {
        mu += muRow[j] * rhs[j];
      }

      const variance = Math.max(0, sill + nugget - covDot - mu);
      return {
        delta: Number.isFinite(delta) ? delta : 0,
        std: Number.isFinite(variance) ? Math.sqrt(variance) : 0,
      };
    },
  };
}

function mergeNearbyNodes(points) {
  const nodes = [];
  for (const pt of points) {
    let target = null;
    for (const node of nodes) {
      if (haversineKm(pt.lat, pt.lng, node.lat, node.lng) < MIN_NODE_SEPARATION_KM) {
        target = node;
        break;
      }
    }
    if (!target) {
      nodes.push({
        lat: pt.lat,
        lng: pt.lng,
        rSwl: pt.rSwl,
        rYield: pt.rYield,
        rTds: pt.rTds,
        weightSum: pt.isCustom ? 2 : 1,
      });
    } else {
      // Weight newly uploaded field data cleanly while keeping coordinates strictly >= 50 m apart
      const w = pt.isCustom ? 2 : 1;
      const tot = target.weightSum + w;
      target.rSwl = (target.rSwl * target.weightSum + pt.rSwl * w) / tot;
      target.rYield = (target.rYield * target.weightSum + pt.rYield * w) / tot;
      target.rTds = (target.rTds * target.weightSum + pt.rTds * w) / tot;
      target.weightSum = tot;
    }
  }
  return nodes;
}

function computeRegressionMetrics(observed, predicted) {
  const n = observed.length;
  if (n === 0) return { rmse: 0, r2: 1 };
  const meanObs = observed.reduce((acc, v) => acc + v, 0) / n;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const err = observed[i] - predicted[i];
    sse += err * err;
    const dev = observed[i] - meanObs;
    sst += dev * dev;
  }
  const rmse = Math.sqrt(sse / n);
  const r2 = sst > 1e-9 ? 1 - sse / sst : 1;
  return {
    rmse: roundTo(rmse, 2),
    r2: roundTo(clamp(r2, -1, 1), 3),
  };
}

function normalizeCalibrationPoints(list, baseSampler, gridData, isCustom) {
  const out = [];
  if (!Array.isArray(list)) return out;
  const b = gridData?.meta?.bounds || { south: 4.25, north: 12.05, west: 42.65, east: 51.50 };
  const eps = 1e-5;
  for (const item of list) {
    const lat = Number(item?.lat);
    const lng = Number(item?.lng);
    const swl = Number(item?.swl_m);
    const yieldHr = Number(item?.yield_m3_hr);
    const tds = Number(item?.tds_mg_l);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      !Number.isFinite(swl) ||
      !Number.isFinite(yieldHr) ||
      !Number.isFinite(tds)
    ) {
      continue;
    }
    let base = baseSampler(lat, lng);
    if (!base || !base.inBounds) {
      const clampedLat = clamp(lat, b.south + eps, b.north - eps);
      const clampedLng = clamp(lng, b.west + eps, b.east - eps);
      base = baseSampler(clampedLat, clampedLng);
    }
    if (!base || !base.inBounds) continue;

    out.push({
      lat,
      lng,
      obsSwl: swl,
      obsYield: yieldHr,
      obsTds: tds,
      baseSwl: base.swl,
      baseYield: base.yieldHr,
      baseTds: base.tds,
      rSwl: swl - base.swl,
      rYield: yieldHr - base.yieldHr,
      rTds: tds - base.tds,
      isCustom,
    });
  }
  return out;
}

function resolveCalibrationVariogram(rawVario, fallbackVario, isNationalScale) {
  const base = rawVario || fallbackVario;
  const rawRange = Number(base?.range_km) || fallbackVario.range_km;
  const rangeKm = isNationalScale ? Math.max(65, rawRange < 35 ? 65 : rawRange) : rawRange;
  return {
    ...base,
    range_km: rangeKm,
  };
}

/**
 * Runs Residual Ordinary Kriging calibration across base + custom field boreholes.
 * Solves an (N+1)x(N+1) spherical-variogram system with partial-pivoted Gaussian
 * elimination and nugget regularization, merging points < 50 m apart.
 */
export function runLiveKrigingCalibration(baseBoreholes, customRows, gridData, baseSampler) {
  const basePts = normalizeCalibrationPoints(baseBoreholes, baseSampler, gridData, false);
  const customPts = normalizeCalibrationPoints(customRows, baseSampler, gridData, true);
  const allPts = [...basePts, ...customPts];

  const b = gridData?.meta?.bounds || { south: 4.25, north: 12.05, west: 42.65, east: 51.50 };
  const midLat = (b.south + b.north) / 2;
  const domainWidthKm = haversineKm(midLat, b.west, midLat, b.east);
  const isNationalScale = domainWidthKm > 150;

  const variograms = gridData?.meta?.validation?.variograms || {};
  const vSwl = resolveCalibrationVariogram(variograms.swl, DEFAULT_VARIOGRAMS.swl, isNationalScale);
  const vYield = resolveCalibrationVariogram(variograms.yield_hr, DEFAULT_VARIOGRAMS.yield_hr, isNationalScale);
  const vTds = resolveCalibrationVariogram(variograms.tds, DEFAULT_VARIOGRAMS.tds, isNationalScale);

  const baseNodes = mergeNearbyNodes(basePts);
  const combinedNodes = mergeNearbyNodes(allPts);

  const beforeSwl = computeRegressionMetrics(
    allPts.map((p) => p.obsSwl),
    allPts.map((p) => p.baseSwl)
  );
  const beforeYield = computeRegressionMetrics(
    allPts.map((p) => p.obsYield),
    allPts.map((p) => p.baseYield)
  );
  const beforeTds = computeRegressionMetrics(
    allPts.map((p) => p.obsTds),
    allPts.map((p) => p.baseTds)
  );

  const before = {
    swlRmse: beforeSwl.rmse,
    swlR2: beforeSwl.r2,
    yieldRmse: beforeYield.rmse,
    yieldR2: beforeYield.r2,
    tdsRmse: Math.round(beforeTds.rmse),
  };

  if (customPts.length === 0 || combinedNodes.length === 0) {
    return {
      customCount: 0,
      totalPoints: allPts.length,
      before,
      after: { ...before },
      evaluateDelta: () => ({ dSwl: 0, dYieldHr: 0, dTds: 0, dStd: 0 }),
    };
  }

  const baseSwlSolver = buildKrigingSolver(baseNodes, vSwl, 'rSwl');
  const swlSolver = buildKrigingSolver(combinedNodes, vSwl, 'rSwl');
  const yieldSolver = buildKrigingSolver(combinedNodes, vYield, 'rYield');
  const tdsSolver = buildKrigingSolver(combinedNodes, vTds, 'rTds');

  const predAfterSwl = allPts.map((p) => p.baseSwl + swlSolver.predict(p.lat, p.lng, true).delta);
  const predAfterYield = allPts.map((p) =>
    Math.max(0.2, p.baseYield + yieldSolver.predict(p.lat, p.lng, true).delta)
  );
  const predAfterTds = allPts.map((p) =>
    clamp(p.baseTds + tdsSolver.predict(p.lat, p.lng, true).delta, 300, 4500)
  );

  const afterSwl = computeRegressionMetrics(
    allPts.map((p) => p.obsSwl),
    predAfterSwl
  );
  const afterYield = computeRegressionMetrics(
    allPts.map((p) => p.obsYield),
    predAfterYield
  );
  const afterTds = computeRegressionMetrics(
    allPts.map((p) => p.obsTds),
    predAfterTds
  );

  const after = {
    swlRmse: afterSwl.rmse,
    swlR2: afterSwl.r2,
    yieldRmse: afterYield.rmse,
    yieldR2: afterYield.r2,
    tdsRmse: Math.round(afterTds.rmse),
  };

  function evaluateDelta(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      return { dSwl: 0, dYieldHr: 0, dTds: 0, dStd: 0 };
    }
    const swlPred = swlSolver.predict(lat, lng, true);
    const baseStd = baseSwlSolver.predict(lat, lng, true).std;
    const yieldPred = yieldSolver.predict(lat, lng, true);
    const tdsPred = tdsSolver.predict(lat, lng, true);

    return {
      dSwl: roundTo(swlPred.delta, 2),
      dYieldHr: roundTo(yieldPred.delta, 2),
      dTds: roundTo(tdsPred.delta, 1),
      dStd: roundTo(Math.min(0, swlPred.std - baseStd), 2),
    };
  }

  return {
    customCount: customPts.length,
    totalPoints: allPts.length,
    before,
    after,
    evaluateDelta,
  };
}

/**
 * Parses Schlumberger VES CSV ("ab2_m,rho_a_ohm_m").
 * @param {string} csvText
 * @returns {{ ab2_m: number[], rho_a: number[], errors: string[] }}
 */
export function parseVesCSV(csvText) {
  const pairs = [];
  const errors = [];

  if (typeof csvText !== 'string' || !csvText.trim()) {
    errors.push('VES CSV input is empty.');
    return { ab2_m: [], rho_a: [], errors };
  }

  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    errors.push('No sounding rows found in CSV.');
    return { ab2_m: [], rho_a: [], errors };
  }

  const firstCols = splitCsvLine(lines[0]);
  const hasHeader =
    !Number.isFinite(Number(firstCols[0])) || !Number.isFinite(Number(firstCols[1]));

  let idxAb2 = 0;
  let idxRho = 1;
  let startRow = 0;

  if (hasHeader) {
    const headers = firstCols.map(normalizeHeader);
    idxAb2 = findColumnIndex(headers, ['ab2_m', 'ab2', 'ab_2', 'spacing_m', 'spacing']);
    idxRho = findColumnIndex(headers, [
      'rho_a_ohm_m',
      'rho_a',
      'rhoa',
      'rho',
      'apparent_resistivity',
      'resistivity_ohm_m',
    ]);
    if (idxAb2 === -1 || idxRho === -1) {
      errors.push('VES CSV header must include ab2_m and rho_a_ohm_m columns.');
      return { ab2_m: [], rho_a: [], errors };
    }
    startRow = 1;
  }

  for (let i = startRow; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const ab2 = Number(cols[idxAb2]);
    const rho = Number(cols[idxRho]);
    if (!Number.isFinite(ab2) || ab2 <= 0 || ab2 > 2000) {
      errors.push(`Row ${i + 1}: Invalid AB/2 spacing (${cols[idxAb2]}). Expected 0 < AB/2 <= 2000 m.`);
      continue;
    }
    if (!Number.isFinite(rho) || rho <= 0 || rho > 50000) {
      errors.push(`Row ${i + 1}: Invalid apparent resistivity (${cols[idxRho]}). Expected > 0 Ω·m.`);
      continue;
    }
    pairs.push({ ab2, rho });
  }

  pairs.sort((a, b) => a.ab2 - b.ab2);

  // Deduplicate identical AB/2 spacings by geometric average
  const dedup = [];
  for (const p of pairs) {
    const prev = dedup[dedup.length - 1];
    if (prev && Math.abs(prev.ab2 - p.ab2) < 1e-6) {
      prev.rho = Math.sqrt(prev.rho * p.rho);
    } else {
      dedup.push({ ...p });
    }
  }

  if (dedup.length < 4) {
    errors.push('At least 4 valid AB/2 sounding points are required to invert a 4-layer geoelectric column.');
  }

  return {
    ab2_m: dedup.map((p) => roundTo(p.ab2, 2)),
    rho_a: dedup.map((p) => roundTo(p.rho, 2)),
    errors,
  };
}

function geometricMean(values) {
  if (!values.length) return 0;
  let logSum = 0;
  for (const v of values) {
    logSum += Math.log(Math.max(0.1, v));
  }
  return Math.exp(logSum / values.length);
}

function classifySalinityFlag(rhoOhmM) {
  if (rhoOhmM < 12) return 'Brackish Risk';
  if (rhoOhmM <= 22) return 'Moderate';
  if (rhoOhmM <= 95) return 'Fresh';
  return 'Fresh';
}

function classifyLayerFlag(rhoOhmM, isTargetAquifer = false) {
  if (rhoOhmM < 12) return 'Brackish Risk';
  if (rhoOhmM <= 22) return 'Moderate';
  if (rhoOhmM <= 95) return 'Fresh';
  return isTargetAquifer ? 'Fresh' : 'Dry / Resistive';
}

/**
 * 1D Schlumberger VES curve interpreter inferring 4 geoelectric layers:
 * Topsoil/Dry Alluvium, Vadose/Upper Zone, Target Aquifer Horizon, Deep Basement/Confining Bed.
 */
export function interpretVesCurve(ab2Arr, rhoArr) {
  const paired = [];
  const len = Math.min(Array.isArray(ab2Arr) ? ab2Arr.length : 0, Array.isArray(rhoArr) ? rhoArr.length : 0);
  for (let i = 0; i < len; i++) {
    const a = Number(ab2Arr[i]);
    const r = Number(rhoArr[i]);
    if (Number.isFinite(a) && a > 0 && Number.isFinite(r) && r > 0) {
      paired.push({ ab2: a, rho: r });
    }
  }
  paired.sort((a, b) => a.ab2 - b.ab2);

  if (paired.length < 4) {
    return {
      ab2_m: paired.map((p) => p.ab2),
      rho_a: paired.map((p) => p.rho),
      layers: [],
      aquiferWindow: '--',
      aquiferTopM: null,
      aquiferBottomM: null,
      aquiferRhoOhmM: null,
      salinityFlag: 'Moderate',
      summary: 'Insufficient sounding points (minimum 4 AB/2 spacings required).',
    };
  }

  const ab2 = paired.map((p) => p.ab2);
  const rho = paired.map((p) => p.rho);
  const n = paired.length;
  const maxAb2 = ab2[n - 1];

  // Partition shallow topsoil (up to ~6 m AB/2 or index 1..2)
  let topEnd = 1;
  while (topEnd < Math.min(3, n - 3) && ab2[topEnd] <= 6) {
    topEnd++;
  }
  topEnd = clamp(topEnd, 1, n - 3);

  // Locate target aquifer window in mid-to-deep section [topEnd + 1 .. n - 2]
  const searchStart = Math.min(n - 2, Math.max(topEnd + 1, ab2.findIndex((a) => a >= 20) !== -1 ? ab2.findIndex((a) => a >= 20) : topEnd + 1));
  const searchEnd = Math.max(searchStart, n - 2);

  let minIdx = searchStart;
  for (let i = searchStart; i <= searchEnd; i++) {
    if (rho[i] < rho[minIdx]) minIdx = i;
  }

  // Expand around the trough/conductive zone as long as resistivity stays near aquifer signature
  let aqStart = minIdx;
  let aqEnd = minIdx;
  const troughRho = rho[minIdx];
  const riseThreshold = Math.max(troughRho * 1.65, 52);

  while (aqStart > topEnd + 1 && rho[aqStart - 1] <= riseThreshold && ab2[aqStart - 1] >= 15) {
    aqStart--;
  }
  while (aqEnd < n - 2 && rho[aqEnd + 1] <= riseThreshold && ab2[aqEnd + 1] <= maxAb2 * 0.72) {
    aqEnd++;
  }

  // Ensure at least 2 samples in aquifer window when possible
  if (aqEnd === aqStart) {
    if (aqEnd < n - 2) aqEnd++;
    else if (aqStart > topEnd + 1) aqStart--;
  }
  // Ensure Vadose layer has >= 1 sample
  if (aqStart <= topEnd) {
    aqStart = Math.min(n - 2, topEnd + 1);
    aqEnd = Math.max(aqStart, aqEnd);
  }

  const l1Slice = rho.slice(0, topEnd + 1);
  const l2Slice = rho.slice(topEnd + 1, aqStart + 1);
  const l3Slice = rho.slice(aqStart, aqEnd + 1);
  const l4Slice = rho.slice(Math.min(n - 1, aqEnd + 1));

  const l1Rho = roundTo(geometricMean(l1Slice), 1);
  const l2Rho = roundTo(geometricMean(l2Slice.length ? l2Slice : [rho[topEnd]]), 1);
  const aquiferRhoOhmM = roundTo(geometricMean(l3Slice), 1);
  const l4Rho = roundTo(geometricMean(l4Slice.length ? l4Slice : [rho[n - 1]]), 1);

  const l1Bottom = Math.round(clamp(ab2[topEnd] * 0.65, 3, 18));
  const aquiferTopM = Math.round(Math.max(l1Bottom + 8, ab2[aqStart] * 0.55));
  const aquiferBottomM = Math.round(Math.max(aquiferTopM + 20, ab2[aqEnd] * 0.58));
  const l4Bottom = Math.round(Math.max(aquiferBottomM + 60, maxAb2 * 0.75));

  const salinityFlag = classifySalinityFlag(aquiferRhoOhmM);

  const layers = [
    {
      top_m: 0,
      bottom_m: l1Bottom,
      rho_ohm_m: l1Rho,
      label: 'Topsoil / Dry Alluvium',
      flag: classifyLayerFlag(l1Rho, false),
    },
    {
      top_m: l1Bottom,
      bottom_m: aquiferTopM,
      rho_ohm_m: l2Rho,
      label: 'Vadose / Upper Zone',
      flag: classifyLayerFlag(l2Rho, false),
    },
    {
      top_m: aquiferTopM,
      bottom_m: aquiferBottomM,
      rho_ohm_m: aquiferRhoOhmM,
      label: 'Target Aquifer Horizon',
      flag: salinityFlag,
    },
    {
      top_m: aquiferBottomM,
      bottom_m: l4Bottom,
      rho_ohm_m: l4Rho,
      label: 'Deep Basement / Confining Bed',
      flag: classifyLayerFlag(l4Rho, false),
    },
  ];

  const aquiferWindow = `${aquiferTopM}–${aquiferBottomM} m`;
  const qualityDesc =
    salinityFlag === 'Brackish Risk'
      ? 'conductive clay/brackish-water signature (<12 Ω·m); screen selectively and run EC logging'
      : salinityFlag === 'Moderate'
        ? 'semi-conductive fractured/sandy horizon (12–22 Ω·m); moderate mineralization possible'
        : 'fresh saturated sand/karst aquifer window (22–95 Ω·m)';

  const summary = `Target aquifer inferred at ${aquiferWindow} (${aquiferRhoOhmM} Ω·m — ${salinityFlag}): ${qualityDesc}, underlain by resistive ${l4Rho} Ω·m bedrock below ${aquiferBottomM} m.`;

  return {
    ab2_m: ab2,
    rho_a: rho,
    layers,
    aquiferWindow,
    aquiferTopM,
    aquiferBottomM,
    aquiferRhoOhmM,
    salinityFlag,
    summary,
  };
}

/**
 * Cooper-Jacob transient radial-flow pumping test simulator:
 * s(t) = (2.303 * Q) / (4 * pi * T) * log10((2.25 * T * t) / (r^2 * S))
 */
export function simulatePumpingTest({
  transmissivityM2Day,
  storativity = 0.0015,
  yieldM3Hr,
  durationHrs = 72,
  wellRadiusM = 0.1,
} = {}) {
  const T = Math.max(1.0, Number(transmissivityM2Day) || 65);
  const S = clamp(Number(storativity) || 0.0015, 1e-6, 0.35);
  const qHr = Math.max(0.2, Number(yieldM3Hr) || 12);
  const dur = Math.max(1, Number(durationHrs) || 72);
  const r = Math.max(0.05, Number(wellRadiusM) || 0.1);

  const qDay = qHr * 24;
  const coeff = (2.303 * qDay) / (4 * Math.PI * T);

  function drawdownAtHour(hr) {
    if (hr <= 0) return 0;
    const tDays = hr / 24;
    const arg = (2.25 * T * tDays) / (r * r * S);
    if (arg <= 1) return 0;
    return roundTo(Math.max(0, coeff * Math.log10(arg)), 2);
  }

  const baseTimes = [0, 0.25, 0.5, 1, 2, 4, 6, 8, 12, 16, 24, 36, 48, 60, 72];
  const times = baseTimes.filter((t) => t <= dur);
  if (!times.includes(dur)) times.push(dur);
  if (dur >= 24 && !times.includes(24)) {
    times.push(24);
    times.sort((a, b) => a - b);
  }

  const points = times.map((hr) => ({
    hr,
    drawdownM: drawdownAtHour(hr),
  }));

  const drawdown24hM = drawdownAtHour(Math.min(24, dur));
  const drawdown72hM = drawdownAtHour(dur);
  const specificCapacity = roundTo(qHr / Math.max(0.1, drawdown72hM), 2);
  const coneRadiusM = Math.round(Math.sqrt((2.25 * T * (dur / 24)) / S));
  const transmissivityM2Sec = Number((T / 86400).toPrecision(4));

  return {
    points,
    drawdown24hM,
    drawdown72hM,
    specificCapacity,
    coneRadiusM,
    transmissivityM2Sec,
  };
}
