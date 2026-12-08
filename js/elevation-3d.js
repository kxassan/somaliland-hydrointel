/**
 * elevation-3d.js — Cinema / GIS-Studio 3D Terrain & Subsurface Depth Viewer
 * Built with Three.js 0.170.0 + OrbitControls over high-resolution Mapzen Terrarium DEM,
 * multi-scale horizon AO, smooth ADM1 land/bathymetry masks, Esri World Imagery,
 * GPU anti-aliased elevation contours (fwidth), S->N geological cutaway slice wall,
 * and calibrated hydrogeological horizons (SWL Water Table & Crystalline Basement).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const ASSET_VERSION = '20261208m10';
const DEM_URL = `./data/terrain3d_dem.png?v=${ASSET_VERSION}`;
const MASK_AO_URL = `./data/terrain3d_mask_ao.png?v=${ASSET_VERSION}`;
const SAT_URL = `./data/terrain3d_sat.jpg?v=${ASSET_VERSION}`;
const WATEX_URL = `./data/terrain3d_watex.png?v=${ASSET_VERSION}`;
const GMAPS_OVERLAY_URL = `./data/terrain3d_gmaps_overlay.png?v=${ASSET_VERSION}`;
const META_URL = `./data/terrain3d_meta.json?v=${ASSET_VERSION}`;

const CAMERA_PRESETS = {
  all: { mode: 'all', label: 'Full Region' },
  hargeisa: {
    lat: 9.575,
    lng: 44.07,
    dist: 10.5,
    offset: { x: -0.22, y: 0.84, z: 0.72 },
    label: 'Hargeisa / Golis',
  },
  erigavo: { lat: 10.62, lng: 47.37, dist: 24, label: 'Shimbiris / Erigavo' },
  bosaso: {
    lat: 11.27,
    lng: 49.18,
    dist: 10.5,
    offset: { x: -0.22, y: 0.84, z: -0.74 },
    label: 'Bosaso / Al Miskat',
  },
  dharoor: { lat: 10.45, lng: 49.95, dist: 26, label: 'Dharoor Rift' },
  garowe: { lat: 8.45, lng: 48.55, dist: 26, label: 'Garowe / Nugaal' },
};

const CITY_LABELS = [
  { name: 'Hargeisa', lat: 9.5617, lng: 44.0618 },
  { name: 'Berbera', lat: 10.4396, lng: 45.0143 },
  { name: 'Borama', lat: 9.9360, lng: 43.1820 },
  { name: 'Burao', lat: 9.5221, lng: 45.5336 },
  { name: 'Erigavo', lat: 10.6162, lng: 47.3679 },
  { name: 'Las Anod', lat: 8.4774, lng: 47.3597 },
  { name: 'Bosaso', lat: 11.2842, lng: 49.1816 },
  { name: 'Qardho', lat: 9.5050, lng: 49.0880 },
  { name: 'Garowe', lat: 8.4060, lng: 48.4850 },
  { name: 'Galkayo', lat: 6.7697, lng: 47.4308 },
  { name: 'Eyl', lat: 7.9803, lng: 49.8164 },
  { name: 'Iskushuban', lat: 10.2833, lng: 50.2333 },
];

const PEAK_SEEDS = [
  { key: 'shimbiris', name: 'Shimbiris', lat: 10.736, lng: 47.245, searchRadiusDeg: 0.35 },
  { key: 'almiskat', name: 'Al Miskat', lat: 11.10, lng: 49.55, searchRadiusDeg: 0.30 },
  { key: 'golis', name: 'Golis Escarpment', lat: 9.88, lng: 44.55, searchRadiusDeg: 0.25 },
  { key: 'karkar', name: 'Karkar Highlands', lat: 9.85, lng: 49.50, searchRadiusDeg: 0.28 },
];

const DRAPE_MODE_INDEX = {
  satellite: 0,
  elevation: 1,
  swl: 2,
  yield: 3,
  watex: 4,
};

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${url}`));
    img.src = url;
  });
}

function loadImageWithTimeout(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out loading image: ${url}`));
      }
    }, timeoutMs);
    loadImage(url)
      .then((img) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(img);
        }
      })
      .catch((err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });
  });
}

function lngToTileX(lng, z) {
  return ((lng + 180) / 360) * (1 << z);
}

function latToTileY(lat, z) {
  const latRad = (clamp(lat, -85.0511, 85.0511) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * (1 << z);
}

function tileXToLng(tx, z) {
  return (tx / (1 << z)) * 360 - 180;
}

function tileYToLat(ty, z) {
  const mercN = Math.PI - (2 * Math.PI * ty) / (1 << z);
  return (180 / Math.PI) * Math.atan(Math.sinh(mercN));
}

function getOuterRings(feature) {
  const geom = feature?.geometry;
  if (!geom) return [];
  if (geom.type === 'Polygon' && Array.isArray(geom.coordinates?.[0])) {
    return [geom.coordinates[0]];
  }
  if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
    return geom.coordinates
      .map((poly) => (Array.isArray(poly?.[0]) ? poly[0] : null))
      .filter(Boolean);
  }
  return [];
}

function resampleRing(ring, maxStepDeg = 0.025) {
  if (!Array.isArray(ring) || ring.length < 2) return [];
  const out = [];
  for (let i = 0; i < ring.length - 1; i += 1) {
    const a = ring[i];
    const b = ring[i + 1];
    if (!a || !b) continue;
    const lngA = Number(a[0]);
    const latA = Number(a[1]);
    const lngB = Number(b[0]);
    const latB = Number(b[1]);
    if (!Number.isFinite(latA) || !Number.isFinite(lngA) || !Number.isFinite(latB) || !Number.isFinite(lngB)) {
      continue;
    }
    const dist = Math.hypot(lngB - lngA, latB - latA);
    const steps = Math.max(1, Math.ceil(dist / maxStepDeg));
    for (let s = 0; s < steps; s += 1) {
      const t = s / steps;
      out.push([lngA + (lngB - lngA) * t, latA + (latB - latA) * t]);
    }
  }
  const last = ring[ring.length - 1];
  if (last && Number.isFinite(Number(last[0])) && Number.isFinite(Number(last[1]))) {
    out.push([Number(last[0]), Number(last[1])]);
  }
  return out;
}

function createBadgeSprite(titleText, subtitleText, isPeak = false) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const fullText = subtitleText ? `${titleText} · ${subtitleText}` : titleText;
  ctx.font = isPeak
    ? '700 28px "Inter", system-ui, sans-serif'
    : '600 26px "Inter", system-ui, sans-serif';
  const textWidth = ctx.measureText(fullText).width;
  const iconPad = isPeak ? 32 : 18;
  const pillW = clamp(Math.ceil(textWidth + 52 + iconPad), 170, 488);
  const pillH = 58;
  const pillX = (canvas.width - pillW) / 2;
  const pillY = (canvas.height - pillH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.72)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = isPeak ? 'rgba(20, 15, 7, 0.88)' : 'rgba(7, 13, 27, 0.84)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 16);
  ctx.fill();
  ctx.restore();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isPeak ? 'rgba(251, 191, 36, 0.85)' : 'rgba(56, 189, 248, 0.65)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 16);
  ctx.stroke();

  if (isPeak) {
    const triX = pillX + 24;
    const triY = canvas.height / 2;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(triX, triY - 10);
    ctx.lineTo(triX + 10, triY + 8);
    ctx.lineTo(triX - 10, triY + 8);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(pillX + 20, canvas.height / 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const textCenterX = pillX + iconPad + (pillW - iconPad) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isPeak ? '#fef3c7' : '#f8fafc';
  ctx.fillText(fullText, textCenterX, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;

  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(isPeak ? 9.6 : 8.4, isPeak ? 2.4 : 2.1, 1);
  sprite.renderOrder = 20;
  return { sprite, tex, mat, canvas, ctx };
}

function redrawBadgeSprite(item, titleText, subtitleText, isPeak) {
  const { canvas, ctx, tex } = item;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const fullText = subtitleText ? `${titleText} · ${subtitleText}` : titleText;
  ctx.font = isPeak
    ? '700 28px "Inter", system-ui, sans-serif'
    : '600 26px "Inter", system-ui, sans-serif';
  const textWidth = ctx.measureText(fullText).width;
  const iconPad = isPeak ? 32 : 18;
  const pillW = clamp(Math.ceil(textWidth + 52 + iconPad), 170, 488);
  const pillH = 58;
  const pillX = (canvas.width - pillW) / 2;
  const pillY = (canvas.height - pillH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.72)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = isPeak ? 'rgba(20, 15, 7, 0.88)' : 'rgba(7, 13, 27, 0.84)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 16);
  ctx.fill();
  ctx.restore();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = isPeak ? 'rgba(251, 191, 36, 0.85)' : 'rgba(56, 189, 248, 0.65)';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 16);
  ctx.stroke();

  if (isPeak) {
    const triX = pillX + 24;
    const triY = canvas.height / 2;
    ctx.fillStyle = '#fbbf24';
    ctx.beginPath();
    ctx.moveTo(triX, triY - 10);
    ctx.lineTo(triX + 10, triY + 8);
    ctx.lineTo(triX - 10, triY + 8);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(pillX + 20, canvas.height / 2, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const textCenterX = pillX + iconPad + (pillW - iconPad) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isPeak ? '#fef3c7' : '#f8fafc';
  ctx.fillText(fullText, textCenterX, canvas.height / 2 + 1);
  tex.needsUpdate = true;
}

// Common GLSL snippet for 4-tap manual bilinear Terrarium decode & ACES tone mapping
const GLSL_COMMON_DEM = /* glsl */ `
  uniform sampler2D uDemTex;
  uniform vec2 uDemSize;

  float decodeTerrarium(vec3 c) {
    return (c.r * 65280.0 + c.g * 255.0 + c.b * (255.0 / 256.0)) - 32768.0;
  }

  float sampleElevM(vec2 uv) {
    vec2 texel = 1.0 / uDemSize;
    vec2 fuv = clamp(uv, vec2(0.0), vec2(1.0)) * uDemSize - 0.5;
    vec2 i0 = floor(fuv);
    vec2 f = fract(fuv);
    vec2 uv00 = clamp((i0 + 0.5) * texel, 0.5 * texel, 1.0 - 0.5 * texel);
    vec2 uv10 = clamp(uv00 + vec2(texel.x, 0.0), 0.5 * texel, 1.0 - 0.5 * texel);
    vec2 uv01 = clamp(uv00 + vec2(0.0, texel.y), 0.5 * texel, 1.0 - 0.5 * texel);
    vec2 uv11 = clamp(uv00 + texel, 0.5 * texel, 1.0 - 0.5 * texel);

    float e00 = decodeTerrarium(texture2D(uDemTex, uv00).rgb);
    float e10 = decodeTerrarium(texture2D(uDemTex, uv10).rgb);
    float e01 = decodeTerrarium(texture2D(uDemTex, uv01).rgb);
    float e11 = decodeTerrarium(texture2D(uDemTex, uv11).rgb);

    return mix(mix(e00, e10, f.x), mix(e01, e11, f.x), f.y);
  }
`;

const GLSL_ACES_SRGB = /* glsl */ `
  vec3 acesFilm(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  vec3 linearToSrgb(vec3 c) {
    return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  }
`;

/**
 * Create the WebGL 3D Elevation & Subsurface Depth Viewer.
 */
export function createElevation3DViewer(containerEl, gridData, vectorsData, callbacks = {}) {
  if (!containerEl) {
    throw new Error('3D viewer container not found.');
  }

  const meta = gridData?.meta || {};
  const bounds = meta.bounds || { south: 4.25, north: 12.05, west: 42.65, east: 51.5 };
  const rows = Number(meta.rows) || 216;
  const cols = Number(meta.cols) || 248;
  const grids = gridData?.grids || {};
  const maskGrid = grids.mask || [];
  const elevGrid = grids.elev || [];
  const swlGrid = grids.swl || [];
  const basementGrid = grids.basement_depth_m || [];
  const yieldGrid = grids.yield_day || [];
  const watexGrid = grids.sat_target_score || [];

  const midLat = 0.5 * (bounds.south + bounds.north);
  const spanXKm = (bounds.east - bounds.west) * 111.32 * Math.cos((midLat * Math.PI) / 180);
  const spanZKm = (bounds.north - bounds.south) * 110.604;
  const WORLD_W = 100;
  const WORLD_D = WORLD_W * (spanZKm / Math.max(1, spanXKm));
  const BASE_Y_PER_M = WORLD_W / (Math.max(1, spanXKm) * 1000);

  // State defaults matching contract
  let currentDrape = 'satellite';
  let currentExag = 30;
  let currentOpacity = 1.0;
  let contoursEnabled = true;
  let contourInterval = 100;
  let cutawaySlice = 0; // 0..85, S->N
  let gmapsCitiesVisible = true;
  let isVisible = false;
  let rafId = null;
  let activePoint = null;
  let cameraAnim = null;
  let isDestroyed = false;

  // High-res CPU elevation, mask & WATEX/vadose buffers (populated once assets load)
  let demW = cols;
  let demH = rows;
  let highResElevM = null;
  let highResMask = null;
  let watexW = 0;
  let watexH = 0;
  let highResWatex = null;
  let highResVadoseM = null;
  let metaData = null;

  let assetsSettled = false;
  let readyResolved = false;
  let resolveReady = null;
  const readyPromise = new Promise((resolve) => {
    resolveReady = resolve;
  });

  function elevToY(meters, exag = currentExag) {
    return meters * BASE_Y_PER_M * exag;
  }

  function computeClipZ(pct = cutawaySlice) {
    return (0.5 - clamp(pct, 0, 85) / 100.0) * WORLD_D;
  }

  function latLngToWorld(lat, lng) {
    const u = clamp((lng - bounds.west) / (bounds.east - bounds.west || 1), 0, 1);
    const vFromNorth = clamp((bounds.north - lat) / (bounds.north - bounds.south || 1), 0, 1);
    return {
      x: (u - 0.5) * WORLD_W,
      z: (vFromNorth - 0.5) * WORLD_D,
    };
  }

  function worldToLatLng(x, z) {
    const u = clamp(x / WORLD_W + 0.5, 0, 1);
    const vFromNorth = clamp(z / WORLD_D + 0.5, 0, 1);
    return {
      lat: bounds.north - vFromNorth * (bounds.north - bounds.south),
      lng: bounds.west + u * (bounds.east - bounds.west),
    };
  }

  function sampleGridBilinear(arr, lat, lng, arrRows = rows, arrCols = cols) {
    const rf = clamp(((bounds.north - lat) / (bounds.north - bounds.south || 1)) * (arrRows - 1), 0, arrRows - 1);
    const cf = clamp(((lng - bounds.west) / (bounds.east - bounds.west || 1)) * (arrCols - 1), 0, arrCols - 1);
    const r0 = Math.min(Math.floor(rf), arrRows - 2);
    const c0 = Math.min(Math.floor(cf), arrCols - 2);
    const dr = rf - r0;
    const dc = cf - c0;
    const v00 = arr[r0 * arrCols + c0] ?? 0;
    const v01 = arr[r0 * arrCols + (c0 + 1)] ?? v00;
    const v10 = arr[(r0 + 1) * arrCols + c0] ?? v00;
    const v11 = arr[(r0 + 1) * arrCols + (c0 + 1)] ?? v00;
    return (v00 * (1 - dc) + v01 * dc) * (1 - dr) + (v10 * (1 - dc) + v11 * dc) * dr;
  }

  function sampleHighResElevM(lat, lng) {
    if (highResElevM && demW > 1 && demH > 1) {
      return sampleGridBilinear(highResElevM, lat, lng, demH, demW);
    }
    return sampleGridBilinear(elevGrid, lat, lng, rows, cols);
  }

  function sampleHighResMask(lat, lng) {
    if (highResMask && demW > 1 && demH > 1) {
      return sampleGridBilinear(highResMask, lat, lng, demH, demW);
    }
    return sampleGridBilinear(maskGrid, lat, lng, rows, cols) * 255;
  }

  /** Bilinearly sample high-res mountain vadose depth offset (meters). */
  function sampleHighResVadoseM(lat, lng) {
    if (highResVadoseM && watexW > 1 && watexH > 1) {
      return sampleGridBilinear(highResVadoseM, lat, lng, watexH, watexW);
    }
    return 0;
  }

  /** Compute mountain-damped subsurface water depth matching GPU waterTableMesh. */
  function computeMountainDampedSwlM(rawSwlM, rawBaseM, lat, lng) {
    const baseDepth = Math.max(rawBaseM, 90.0);
    const extraVadose = sampleHighResVadoseM(lat, lng);
    return Math.min(Math.max(rawSwlM, 24.0) + extraVadose, Math.max(baseDepth - 45.0, 24.0));
  }

  // -------------------------------------------------------------------------
  // Scene, Camera, Renderer & OrbitControls
  // -------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060c1a);

  const width = Math.max(containerEl.clientWidth || 800, 320);
  const height = Math.max(containerEl.clientHeight || 600, 240);
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 650);
  camera.position.set(0, 50, 74);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.488;
  controls.minDistance = 2.2;
  controls.maxDistance = 175;
  controls.target.set(0, 0.5, 0);
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };

  // -------------------------------------------------------------------------
  // Fallback Textures & Hydro Data Texture
  // -------------------------------------------------------------------------
  function buildFallbackDemTexture() {
    const data = new Uint8Array(cols * rows * 4);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const i = r * cols + c;
        const val = clamp((elevGrid[i] || 0) + 32768.0, 0, 65535.996);
        const R = Math.floor(val / 256);
        const G = Math.floor(val) % 256;
        const B = Math.floor((val - Math.floor(val)) * 256);
        const p = i * 4;
        data[p] = R;
        data[p + 1] = G;
        data[p + 2] = B;
        data[p + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function buildFallbackMaskAoTexture() {
    const data = new Uint8Array(cols * rows * 4);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const i = r * cols + c;
        const m = maskGrid[i] === 1 ? 255 : 0;
        const p = i * 4;
        data[p] = m;
        data[p + 1] = 215; // neutral AO
        data[p + 2] = m > 0 ? 255 : 40;
        data[p + 3] = 255;
      }
    }
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function buildFallbackSatTexture() {
    const data = new Uint8Array([
      138, 120, 96, 255, 138, 120, 96, 255,
      138, 120, 96, 255, 138, 120, 96, 255,
    ]);
    const tex = new THREE.DataTexture(data, 2, 2, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  function buildFallbackWatexHiTexture() {
    const data = new Uint8Array([0, 255, 0, 255]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function buildFallbackGmapsOverlayTexture() {
    const data = new Uint8Array([0, 0, 0, 0]);
    const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  function buildHydroDataTexture() {
    const data = new Uint8Array(cols * rows * 4);
    for (let i = 0; i < cols * rows; i += 1) {
      const p = i * 4;
      data[p] = Math.round(clamp((swlGrid[i] || 0) / 320.0, 0, 1) * 255);
      data[p + 1] = Math.round(clamp((yieldGrid[i] || 0) / 1800.0, 0, 1) * 255);
      data[p + 2] = Math.round(clamp((watexGrid[i] || 0) / 100.0, 0, 1) * 255);
      data[p + 3] = Math.round(clamp((basementGrid[i] || 0) / 3000.0, 0, 1) * 255);
    }
    const tex = new THREE.DataTexture(data, cols, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.flipY = true;
    tex.premultiplyAlpha = false;
    tex.colorSpace = THREE.NoColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    return tex;
  }

  let demTex = buildFallbackDemTexture();
  let maskAoTex = buildFallbackMaskAoTexture();
  let satTex = buildFallbackSatTexture();
  let watexHiTex = buildFallbackWatexHiTexture();
  let gmapsOverlayTex = buildFallbackGmapsOverlayTexture();
  const hydroDataTex = buildHydroDataTexture();
  let hasSatTex = 0.0;
  let hasWatexHiTex = 0.0;
  let hasGmapsOverlay = 0.0;

  const DETAIL_CANVAS_SIZE = 2048;
  const gmapsDetailCanvas = document.createElement('canvas');
  gmapsDetailCanvas.width = DETAIL_CANVAS_SIZE;
  gmapsDetailCanvas.height = DETAIL_CANVAS_SIZE;
  const gmapsDetailCtx = gmapsDetailCanvas.getContext('2d');
  gmapsDetailCtx.clearRect(0, 0, DETAIL_CANVAS_SIZE, DETAIL_CANVAS_SIZE);

  const URBAN_KEY_SIZE = 1024;
  const gmapsMercHCanvas = document.createElement('canvas');
  const gmapsMercHCtx = gmapsMercHCanvas.getContext('2d');
  const gmapsMercRCanvas = document.createElement('canvas');
  gmapsMercRCanvas.width = URBAN_KEY_SIZE;
  gmapsMercRCanvas.height = URBAN_KEY_SIZE;
  const gmapsMercRCtx = gmapsMercRCanvas.getContext('2d', { willReadFrequently: true });
  const gmapsEquiRCanvas = document.createElement('canvas');
  gmapsEquiRCanvas.width = URBAN_KEY_SIZE;
  gmapsEquiRCanvas.height = URBAN_KEY_SIZE;
  const gmapsEquiRCtx = gmapsEquiRCanvas.getContext('2d');
  const gmapsUrbanImgData = gmapsEquiRCtx.createImageData(URBAN_KEY_SIZE, URBAN_KEY_SIZE);

  const gmapsDetailTex = new THREE.CanvasTexture(gmapsDetailCanvas);
  gmapsDetailTex.flipY = true;
  gmapsDetailTex.colorSpace = THREE.NoColorSpace;
  gmapsDetailTex.minFilter = THREE.LinearMipmapLinearFilter;
  gmapsDetailTex.magFilter = THREE.LinearFilter;
  gmapsDetailTex.generateMipmaps = true;
  gmapsDetailTex.wrapS = THREE.ClampToEdgeWrapping;
  gmapsDetailTex.wrapT = THREE.ClampToEdgeWrapping;
  gmapsDetailTex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  gmapsDetailTex.needsUpdate = true;

  // Shared uniforms referenced across terrain, ocean, subsurface sheets, borders, skirt, sliceWall
  const sharedUniforms = {
    uDemTex: { value: demTex },
    uDemSize: { value: new THREE.Vector2(cols, rows) },
    uMaskAoTex: { value: maskAoTex },
    uSatTex: { value: satTex },
    uHasSatTex: { value: hasSatTex },
    uWatexHiTex: { value: watexHiTex },
    uHasWatexHiTex: { value: hasWatexHiTex },
    uWatexFilter: { value: new THREE.Vector2(0.0, 100.0) },
    uShowGmapsCities: { value: 1.0 },
    uGmapsOverlayTex: { value: gmapsOverlayTex },
    uHasGmapsOverlay: { value: hasGmapsOverlay },
    uGmapsDetailTex: { value: gmapsDetailTex },
    uGmapsDetailBounds: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHasGmapsDetail: { value: 0.0 },
    uHydroDataTex: { value: hydroDataTex },
    uElevScale: { value: BASE_Y_PER_M * currentExag },
    uNormalReliefScale: { value: currentExag },
    uMetersPerTexel: { value: new THREE.Vector2((spanXKm * 1000) / cols, (spanZKm * 1000) / rows) },
    uDrapeMode: { value: DRAPE_MODE_INDEX[currentDrape] },
    uOpacity: { value: currentOpacity },
    uContoursEnabled: { value: contoursEnabled ? 1.0 : 0.0 },
    uContourInterval: { value: contourInterval },
    uClipEnabled: { value: 0.0 },
    uClipZ: { value: computeClipZ(0) },
    uTime: { value: 0.0 },
    uSunDir: { value: new THREE.Vector3(-0.62, 0.52, -0.58).normalize() },
    uWorldSize: { value: new THREE.Vector2(WORLD_W, WORLD_D) },
    uBounds: { value: new THREE.Vector4(bounds.south, bounds.north, bounds.west, bounds.east) },
  };

  // -------------------------------------------------------------------------
  // 1. Atmospheric Sky Dome
  // -------------------------------------------------------------------------
  const skyGeo = new THREE.SphereGeometry(320, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: sharedUniforms.uSunDir,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 uSunDir;
      ${GLSL_ACES_SRGB}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.25, 1.0);
        vec3 zenithCol = vec3(0.012, 0.028, 0.068);
        vec3 midSkyCol = vec3(0.032, 0.075, 0.165);
        vec3 horizonCol = vec3(0.088, 0.175, 0.295);
        vec3 nadirCol = vec3(0.008, 0.016, 0.036);

        vec3 col = mix(horizonCol, midSkyCol, smoothstep(0.0, 0.28, max(h, 0.0)));
        col = mix(col, zenithCol, smoothstep(0.22, 0.85, max(h, 0.0)));
        if (h < 0.0) {
          col = mix(horizonCol, nadirCol, smoothstep(0.0, -0.22, h));
        }

        // Warm NW sun scatter & solar halo
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float horizonGlow = exp(-abs(h) * 8.0);
        col += vec3(0.28, 0.19, 0.11) * pow(sunDot, 4.0) * (0.35 + 0.65 * horizonGlow);
        col += vec3(0.95, 0.82, 0.58) * pow(sunDot, 48.0) * 0.45;
        col += vec3(1.2, 1.1, 0.9) * pow(sunDot, 360.0) * 0.7;

        col = linearToSrgb(acesFilm(col));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.renderOrder = -10;
  scene.add(skyDome);

  // -------------------------------------------------------------------------
  // 2. Bathymetric Ocean Shader (NO GridHelper)
  // -------------------------------------------------------------------------
  const OCEAN_SCALE = 2.8;
  const oceanGeo = new THREE.PlaneGeometry(WORLD_W * OCEAN_SCALE, WORLD_D * OCEAN_SCALE, 1, 1);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uMaskAoTex: sharedUniforms.uMaskAoTex,
      uTime: sharedUniforms.uTime,
      uSunDir: sharedUniforms.uSunDir,
      uWorldSize: sharedUniforms.uWorldSize,
      uBounds: sharedUniforms.uBounds,
      uClipEnabled: sharedUniforms.uClipEnabled,
      uClipZ: sharedUniforms.uClipZ,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vViewPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vViewPos = (modelViewMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPos;
      varying vec3 vViewPos;
      uniform sampler2D uMaskAoTex;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec2 uWorldSize;
      uniform vec4 uBounds;
      uniform float uClipEnabled;
      uniform float uClipZ;
      ${GLSL_ACES_SRGB}

      void main() {
        vec2 uv = vec2(
          vWorldPos.x / uWorldSize.x + 0.5,
          0.5 - vWorldPos.z / uWorldSize.y
        );
        bool inDomain = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;

        float landMask = 0.0;
        float shelf = 0.0;
        if (inDomain) {
          vec3 m = texture2D(uMaskAoTex, uv).rgb;
          landMask = m.r;
          shelf = m.b;
        }

        // Discard beneath unclipped landmass so ocean never hides subsurface X-Ray layers
        bool isSlicedSide = (uClipEnabled > 0.5 && vWorldPos.z > uClipZ);
        if (inDomain && landMask > 0.52 && !isSlicedSide) {
          discard;
        }

        // Dual-octave animated subtle waves
        float t = uTime * 0.55;
        vec2 p = vWorldPos.xz * 0.42;
        float w1 = sin(p.x * 1.7 + p.y * 1.1 + t) * cos(p.y * 1.9 - p.x * 0.8 + t * 0.7);
        float w2 = sin(p.x * 3.8 - p.y * 2.9 - t * 1.25) * 0.5;
        float wave = w1 + w2;

        vec3 n = normalize(vec3(
          (cos(p.x * 1.7 + p.y * 1.1 + t) * 0.045 + cos(p.x * 3.8 - p.y * 2.9 - t * 1.25) * 0.025),
          1.0,
          (sin(p.y * 1.9 - p.x * 0.8 + t * 0.7) * 0.045 - sin(p.x * 3.8 - p.y * 2.9 - t * 1.25) * 0.025)
        ));

        vec3 deepOcean = vec3(0.008, 0.028, 0.072);
        vec3 midOcean = vec3(0.015, 0.068, 0.145);
        vec3 shallowShelf = vec3(0.032, 0.215, 0.285);
        vec3 waterCol = mix(deepOcean, midOcean, smoothstep(0.0, 0.48, shelf));
        waterCol = mix(waterCol, shallowShelf, smoothstep(0.45, 0.96, shelf));
        waterCol += vec3(0.006, 0.014, 0.022) * wave;

        // Sun specular shimmer & Fresnel
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 sunDir = normalize(uSunDir);
        vec3 halfVec = normalize(sunDir + viewDir);
        float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 4.0);
        float spec = pow(max(dot(n, halfVec), 0.0), 110.0);
        waterCol += vec3(0.08, 0.16, 0.26) * fresnel * 0.65;
        waterCol += vec3(0.95, 0.88, 0.72) * spec * 0.42;

        // Delicate shoreline foam
        float foamZone = smoothstep(0.84, 0.98, shelf) * (1.0 - smoothstep(0.32, 0.56, landMask));
        float foamPulse = 0.65 + 0.35 * sin(shelf * 38.0 - t * 2.2 + p.x * 0.6);
        waterCol = mix(waterCol, vec3(0.45, 0.78, 0.88), foamZone * foamPulse * 0.42);

        // Faint 1-degree lat/lng graticule over ocean
        float lat = uBounds.x + uv.y * (uBounds.y - uBounds.x);
        float lng = uBounds.z + uv.x * (uBounds.w - uBounds.z);
        float gLat = abs(fract(lat - 0.5) - 0.5) / max(fwidth(lat), 1e-4);
        float gLng = abs(fract(lng - 0.5) - 0.5) / max(fwidth(lng), 1e-4);
        float grat = max(1.0 - smoothstep(0.0, 1.2, gLat), 1.0 - smoothstep(0.0, 1.2, gLng));
        waterCol = mix(waterCol, vec3(0.14, 0.42, 0.64), grat * 0.14 * (1.0 - smoothstep(0.25, 0.55, landMask)));

        // Radial horizon fade into sky
        float rad = length(vWorldPos.xz);
        float horizonFade = smoothstep(78.0, 138.0, rad);
        vec3 horizonSky = vec3(0.088, 0.175, 0.295);
        waterCol = mix(waterCol, horizonSky, horizonFade);

        float alpha = mix(0.94, 0.0, smoothstep(105.0, 142.0, rad));
        if (isSlicedSide) {
          alpha *= 0.28;
        }
        waterCol = linearToSrgb(acesFilm(waterCol));
        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = -0.04;
  oceanMesh.renderOrder = -2;
  scene.add(oceanMesh);

  // -------------------------------------------------------------------------
  // 3. High-Density 3D Terrain Mesh + Custom ShaderMaterial
  // -------------------------------------------------------------------------
  const terrainGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D, 384, 336);
  terrainGeo.rotateX(-Math.PI / 2);

  const terrainMat = new THREE.ShaderMaterial({
    transparent: false,
    depthWrite: true,
    side: THREE.FrontSide,
    uniforms: sharedUniforms,
    vertexShader: /* glsl */ `
      uniform float uElevScale;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;
      varying float vElevM;
      ${GLSL_COMMON_DEM}

      void main() {
        vUv = uv;
        float elevM = sampleElevM(uv);
        vElevM = elevM;
        vec3 displaced = position;
        displaced.y = elevM * uElevScale;
        vec4 wp = modelMatrix * vec4(displaced, 1.0);
        vWorldPos = wp.xyz;
        vViewPos = (modelViewMatrix * vec4(displaced, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMaskAoTex;
      uniform sampler2D uSatTex;
      uniform float uHasSatTex;
      uniform sampler2D uWatexHiTex;
      uniform float uHasWatexHiTex;
      uniform vec2 uWatexFilter;
      uniform float uShowGmapsCities;
      uniform sampler2D uGmapsOverlayTex;
      uniform float uHasGmapsOverlay;
      uniform sampler2D uGmapsDetailTex;
      uniform vec4 uGmapsDetailBounds;
      uniform float uHasGmapsDetail;
      uniform sampler2D uHydroDataTex;
      uniform float uNormalReliefScale;
      uniform vec2 uMetersPerTexel;
      uniform int uDrapeMode;
      uniform float uOpacity;
      uniform float uContoursEnabled;
      uniform float uContourInterval;
      uniform float uClipEnabled;
      uniform float uClipZ;
      uniform vec3 uSunDir;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vViewPos;
      varying float vElevM;

      ${GLSL_COMMON_DEM}
      ${GLSL_ACES_SRGB}

      vec3 ramp5(float val, float v0, vec3 c0, float v1, vec3 c1, float v2, vec3 c2, float v3, vec3 c3, float v4, vec3 c4) {
        if (val <= v0) return c0;
        if (val <= v1) return mix(c0, c1, (val - v0) / max(1e-5, v1 - v0));
        if (val <= v2) return mix(c1, c2, (val - v1) / max(1e-5, v2 - v1));
        if (val <= v3) return mix(c2, c3, (val - v2) / max(1e-5, v3 - v2));
        if (val <= v4) return mix(c3, c4, (val - v3) / max(1e-5, v4 - v3));
        return c4;
      }

      vec3 hypsometricColor(float elevM, float slope) {
        vec3 cCoast = vec3(0.055, 0.275, 0.215);
        vec3 cLow   = vec3(0.245, 0.425, 0.165);
        vec3 cPlain = vec3(0.575, 0.445, 0.145);
        vec3 cEscarp = vec3(0.495, 0.215, 0.085);
        vec3 cHigh  = vec3(0.365, 0.225, 0.155);
        vec3 cAlpine = vec3(0.455, 0.485, 0.535);
        vec3 cSummit = vec3(0.920, 0.940, 0.975);

        vec3 col = cCoast;
        if (elevM < 220.0) {
          col = mix(cCoast, cLow, clamp(elevM / 220.0, 0.0, 1.0));
        } else if (elevM < 620.0) {
          col = mix(cLow, cPlain, (elevM - 220.0) / 400.0);
        } else if (elevM < 1100.0) {
          col = mix(cPlain, cEscarp, (elevM - 620.0) / 480.0);
        } else if (elevM < 1580.0) {
          col = mix(cEscarp, cHigh, (elevM - 1100.0) / 480.0);
        } else if (elevM < 2050.0) {
          col = mix(cHigh, cAlpine, (elevM - 1580.0) / 470.0);
        } else {
          col = mix(cAlpine, cSummit, clamp((elevM - 2050.0) / 400.0, 0.0, 1.0));
        }

        // Cliff & escarpment bedrock shading
        float rockMask = smoothstep(0.14, 0.42, slope);
        vec3 bedrock = mix(vec3(0.22, 0.17, 0.14), vec3(0.36, 0.34, 0.33), smoothstep(900.0, 2100.0, elevM));
        return mix(col, bedrock, rockMask * 0.62);
      }

      void main() {
        if (uClipEnabled > 0.5 && vWorldPos.z > uClipZ) {
          discard;
        }

        vec3 maskAo = texture2D(uMaskAoTex, vUv).rgb;
        float landMask = maskAo.r;
        if (landMask < 0.32) {
          discard;
        }

        // High-res per-pixel elevation & finite-difference normal
        float elevM = sampleElevM(vUv);
        vec2 texel = 1.0 / uDemSize;
        float eL = sampleElevM(vUv - vec2(texel.x, 0.0));
        float eR = sampleElevM(vUv + vec2(texel.x, 0.0));
        float eD = sampleElevM(vUv - vec2(0.0, texel.y));
        float eU = sampleElevM(vUv + vec2(0.0, texel.y));

        float dhDx = (eR - eL) / (2.0 * uMetersPerTexel.x);
        float dhDz = (eD - eU) / (2.0 * uMetersPerTexel.y);
        float physSlope = length(vec2(dhDx, dhDz));

        float reliefScale = max(12.0, uNormalReliefScale);
        vec3 N = normalize(vec3(-dhDx * reliefScale, 1.0, -dhDz * reliefScale));

        // Base surface albedo per drape mode
        vec3 albedo = vec3(0.35);
        if (uDrapeMode == 0 && uHasSatTex > 0.5) {
          vec3 satCol = texture2D(uSatTex, vUv).rgb;
          // Subtle cliff rock relief & natural tonal contrast
          float rockBoost = smoothstep(0.16, 0.48, physSlope);
          vec3 cliffTint = vec3(0.24, 0.21, 0.18);
          albedo = mix(satCol * 1.06, mix(satCol, cliffTint, 0.32), rockBoost);
        } else if (uDrapeMode == 2) {
          float swlM = texture2D(uHydroDataTex, vUv).r * 320.0;
          albedo = ramp5(
            swlM,
            15.0,  vec3(0.004, 0.650, 0.380),
            65.0,  vec3(0.002, 0.455, 0.695),
            105.0, vec3(0.915, 0.365, 0.008),
            165.0, vec3(0.265, 0.115, 0.910),
            250.0, vec3(0.765, 0.018, 0.075)
          );
        } else if (uDrapeMode == 3) {
          float yieldD = texture2D(uHydroDataTex, vUv).g * 1800.0;
          albedo = ramp5(
            yieldD,
            30.0,   vec3(0.330, 0.015, 0.015),
            90.0,   vec3(0.830, 0.110, 0.012),
            250.0,  vec3(0.830, 0.450, 0.010),
            600.0,  vec3(0.008, 0.470, 0.680),
            1400.0, vec3(0.045, 0.675, 0.330)
          );
        } else if (uDrapeMode == 4) {
          float watex = uHasWatexHiTex > 0.5 ? texture2D(uWatexHiTex, vUv).r * 100.0 : texture2D(uHydroDataTex, vUv).b * 100.0;
          vec3 slateLow = mix(vec3(0.024, 0.036, 0.062), vec3(0.062, 0.052, 0.045), smoothstep(0.14, 0.44, physSlope));
          vec3 watexAlbedo = ramp5(
            watex,
            40.0, slateLow,
            54.0, vec3(0.915, 0.365, 0.008),
            68.0, vec3(0.008, 0.470, 0.680),
            81.0, vec3(0.010, 0.480, 0.250),
            90.0, vec3(0.985, 0.745, 0.055)
          );
          float passLo = uWatexFilter.x <= 0.5 ? 1.0 : smoothstep(uWatexFilter.x - 1.5, uWatexFilter.x + 0.5, watex);
          float passHi = uWatexFilter.y >= 99.5 ? 1.0 : (1.0 - smoothstep(uWatexFilter.y - 0.5, uWatexFilter.y + 1.5, watex));
          float inFilter = passLo * passHi;
          vec3 mutedContext = uHasSatTex > 0.5
            ? vec3(dot(texture2D(uSatTex, vUv).rgb, vec3(0.299, 0.587, 0.114))) * 0.34
            : vec3(0.04, 0.05, 0.075);
          albedo = mix(mutedContext, watexAlbedo, inFilter);
        } else {
          albedo = hypsometricColor(elevM, physSlope);
        }

        // Imhof multi-directional hillshade + Horizon AO
        vec3 sunDir = normalize(uSunDir);
        vec3 fillDir = normalize(vec3(0.58, 0.42, 0.68));
        float ndlSun = max(dot(N, sunDir), 0.0);
        float ndlFill = max(dot(N, fillDir), 0.0);
        float ao = mix(0.36, 1.0, maskAo.g);

        vec3 skyAmbient = mix(vec3(0.09, 0.13, 0.21), vec3(0.24, 0.31, 0.44), N.y * 0.5 + 0.5);
        vec3 lighting = skyAmbient * ao
                      + vec3(1.12, 1.02, 0.88) * ndlSun * (0.55 + 0.45 * ao)
                      + vec3(0.22, 0.34, 0.52) * ndlFill * 0.45;

        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfVec = normalize(sunDir + viewDir);
        float rockSpec = pow(max(dot(N, halfVec), 0.0), 28.0) * smoothstep(0.12, 0.42, physSlope) * 0.14;

        vec3 litColor = albedo * lighting + vec3(0.95, 0.88, 0.75) * rockSpec;

        // Subtle coastal rim highlight near landMask boundary
        float coastEdge = 1.0 - smoothstep(0.32, 0.48, landMask);
        litColor = mix(litColor, vec3(0.55, 0.49, 0.38) * lighting, coastEdge * 0.35);

        // GPU Anti-Aliased Elevation Contours (fwidth)
        if (uContoursEnabled > 0.5) {
          float minorStep = max(uContourInterval, 10.0);
          float majorStep = minorStep * 5.0;

          float cMinor = elevM / minorStep;
          float fwMinor = fwidth(cMinor);
          float flatFade = smoothstep(0.0005, 0.0035, fwMinor);
          float dMinor = abs(fract(cMinor - 0.5) - 0.5) / max(fwMinor, 1e-4);
          float minorLine = (1.0 - smoothstep(0.0, 1.35, dMinor)) * flatFade;

          float cMajor = elevM / majorStep;
          float fwMajor = fwidth(cMajor);
          float dMajor = abs(fract(cMajor - 0.5) - 0.5) / max(fwMajor, 1e-4);
          float majorLine = (1.0 - smoothstep(0.0, 1.85, dMajor)) * smoothstep(0.0002, 0.0018, fwMajor);
          float majorCasing = (1.0 - smoothstep(0.0, 3.1, dMajor)) * smoothstep(0.0002, 0.0018, fwMajor);

          // Shoreline accent at ~2.5 m
          float fwElev = max(fwidth(elevM), 0.5);
          float shoreLine = (1.0 - smoothstep(0.0, 1.4, abs(elevM - 2.5) / fwElev)) * smoothstep(0.32, 0.75, landMask);

          if (uDrapeMode == 0) {
            // Satellite: warm ivory/gold with subtle dark casing for maximum contrast
            litColor = mix(litColor, vec3(0.02, 0.03, 0.05), majorCasing * 0.48);
            litColor = mix(litColor, vec3(0.98, 0.90, 0.62), minorLine * 0.44);
            litColor = mix(litColor, vec3(1.00, 0.84, 0.28), majorLine * 0.86);
            litColor = mix(litColor, vec3(0.28, 0.82, 0.98), shoreLine * 0.45);
          } else {
            // Cartographic Hypsometric & Data ramps: crisp ink/espresso contours
            litColor = mix(litColor, vec3(0.95, 0.92, 0.84), majorCasing * 0.16);
            litColor = mix(litColor, vec3(0.06, 0.05, 0.04), minorLine * 0.36);
            litColor = mix(litColor, vec3(0.02, 0.02, 0.03), majorLine * 0.78);
            litColor = mix(litColor, vec3(0.22, 0.78, 0.96), shoreLine * 0.45);
          }
        }

        // Atmospheric aerial perspective fade + ACES Filmic -> sRGB
        float dist = length(vViewPos);
        float fogFactor = smoothstep(75.0, 235.0, dist);
        vec3 aerialHaze = vec3(0.075, 0.145, 0.255);
        litColor = mix(litColor, aerialHaze, fogFactor * 0.62);

        vec3 finalCol = linearToSrgb(acesFilm(litColor));

        // Post-ACES sRGB Google Maps retina cities, town labels, roads & urban street structure
        if (uShowGmapsCities > 0.5) {
          vec4 gmCol = vec4(0.0);
          if (uHasGmapsDetail > 0.5) {
            vec2 dSpan = max(uGmapsDetailBounds.zw - uGmapsDetailBounds.xy, vec2(1e-5));
            vec2 dUv = (vUv - uGmapsDetailBounds.xy) / dSpan;
            if (dUv.x >= 0.0 && dUv.x <= 1.0 && dUv.y >= 0.0 && dUv.y <= 1.0) {
              float edgeFeather =
                smoothstep(0.0, 0.025, dUv.x) * smoothstep(0.0, 0.025, 1.0 - dUv.x) *
                smoothstep(0.0, 0.025, dUv.y) * smoothstep(0.0, 0.025, 1.0 - dUv.y);
              gmCol = texture2D(uGmapsDetailTex, dUv);
              gmCol.a *= edgeFeather;
            }
          } else if (uHasGmapsOverlay > 0.5) {
            gmCol = texture2D(uGmapsOverlayTex, vUv);
          }
          float gmAlpha = clamp(gmCol.a * (1.0 - fogFactor * 0.42), 0.0, 0.98);
          finalCol = mix(finalCol, gmCol.rgb, gmAlpha);
        }

        gl_FragColor = vec4(finalCol, uOpacity);
      }
    `,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.renderOrder = 0;
  scene.add(terrainMesh);

  // -------------------------------------------------------------------------
  // 4. Subsurface Horizons (Water Table & Crystalline Basement Shader Sheets)
  // -------------------------------------------------------------------------
  function createSubsurfaceSheet(isWaterTable) {
    const geo = new THREE.PlaneGeometry(WORLD_W, WORLD_D, 384, 336);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
      uniforms: {
        ...sharedUniforms,
        uIsWaterTable: { value: isWaterTable ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform sampler2D uHydroDataTex;
        uniform sampler2D uWatexHiTex;
        uniform float uHasWatexHiTex;
        uniform float uElevScale;
        uniform float uIsWaterTable;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vDepthM;
        ${GLSL_COMMON_DEM}

        void main() {
          vUv = uv;
          float elevM = sampleElevM(uv);
          vec4 hydro = texture2D(uHydroDataTex, uv);
          float rawDepthM = uIsWaterTable > 0.5 ? (hydro.r * 320.0) : (hydro.a * 3000.0);
          float baseDepth = max(hydro.a * 3000.0, 90.0);
          float extraVadose = (uIsWaterTable > 0.5 && uHasWatexHiTex > 0.5)
            ? texture2D(uWatexHiTex, uv).b * 1000.0
            : 0.0;
          float depthM = uIsWaterTable > 0.5
            ? min(max(rawDepthM, 24.0) + extraVadose, max(baseDepth - 45.0, 24.0))
            : baseDepth;
          float worldBias = uIsWaterTable > 0.5 ? 0.14 : 0.24;
          vDepthM = depthM;
          vec3 displaced = position;
          displaced.y = (elevM - depthM) * uElevScale - worldBias;
          vec4 wp = modelMatrix * vec4(displaced, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMaskAoTex;
        uniform float uClipEnabled;
        uniform float uClipZ;
        uniform float uIsWaterTable;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying float vDepthM;
        ${GLSL_ACES_SRGB}

        void main() {
          if (uClipEnabled > 0.5 && vWorldPos.z > uClipZ) {
            discard;
          }
          float landMask = texture2D(uMaskAoTex, vUv).r;
          if (landMask < 0.60) {
            discard;
          }

          vec3 col;
          float alpha;
          if (uIsWaterTable > 0.5) {
            // Cyan-teal luminescent water table with subtle 25m iso-depth lines
            float t = clamp(vDepthM / 260.0, 0.0, 1.0);
            col = mix(vec3(0.05, 0.85, 0.92), vec3(0.02, 0.36, 0.72), t);
            float iso = 1.0 - smoothstep(0.0, 1.3, abs(fract(vDepthM / 25.0 - 0.5) - 0.5) / max(fwidth(vDepthM / 25.0), 1e-4));
            col += vec3(0.18, 0.42, 0.48) * iso * 0.45;
            alpha = 0.56;
          } else {
            // Deep violet-indigo crystalline basement with 250m contour lines
            float t = clamp(vDepthM / 2400.0, 0.0, 1.0);
            col = mix(vec3(0.58, 0.16, 0.88), vec3(0.24, 0.10, 0.62), t);
            float iso = 1.0 - smoothstep(0.0, 1.3, abs(fract(vDepthM / 250.0 - 0.5) - 0.5) / max(fwidth(vDepthM / 250.0), 1e-4));
            col += vec3(0.25, 0.12, 0.35) * iso * 0.4;
            alpha = 0.44;
          }

          col = linearToSrgb(acesFilm(col));
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = isWaterTable ? 2 : 1;
    return mesh;
  }

  const waterTableMesh = createSubsurfaceSheet(true);
  const basementMesh = createSubsurfaceSheet(false);
  scene.add(basementMesh, waterTableMesh);

  // -------------------------------------------------------------------------
  // 5. Draped 3D ADM1 Borders (`borders` layer, default ON)
  // -------------------------------------------------------------------------
  const borderFeatures = (vectorsData?.features || []).filter(
    (f) => f?.properties?.feature_type === 'region_boundary'
  );
  const resampledRings = [];
  for (const feat of borderFeatures) {
    for (const ring of getOuterRings(feat)) {
      const dense = resampleRing(ring, 0.025);
      if (dense.length >= 2) {
        resampledRings.push(dense);
      }
    }
  }

  let borderSegCount = 0;
  for (const ring of resampledRings) {
    borderSegCount += ring.length - 1;
  }
  const borderPositions = new Float32Array(borderSegCount * 6);
  const borderGeo = new THREE.BufferGeometry();
  borderGeo.setAttribute('position', new THREE.BufferAttribute(borderPositions, 3));

  const borderMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uClipEnabled: sharedUniforms.uClipEnabled,
      uClipZ: sharedUniforms.uClipZ,
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uClipEnabled;
      uniform float uClipZ;
      varying vec3 vWorldPos;
      void main() {
        if (uClipEnabled > 0.5 && vWorldPos.z > uClipZ) {
          discard;
        }
        gl_FragColor = vec4(0.49, 0.83, 0.99, 0.78);
      }
    `,
  });
  const bordersLines = new THREE.LineSegments(borderGeo, borderMat);
  bordersLines.renderOrder = 6;
  scene.add(bordersLines);

  function updateBordersGeometry() {
    let ptr = 0;
    const lift = 0.07;
    for (const ring of resampledRings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [lng1, lat1] = ring[i];
        const [lng2, lat2] = ring[i + 1];
        const p1 = latLngToWorld(lat1, lng1);
        const p2 = latLngToWorld(lat2, lng2);
        const y1 = elevToY(sampleHighResElevM(lat1, lng1)) + lift;
        const y2 = elevToY(sampleHighResElevM(lat2, lng2)) + lift;
        borderPositions[ptr] = p1.x;
        borderPositions[ptr + 1] = y1;
        borderPositions[ptr + 2] = p1.z;
        borderPositions[ptr + 3] = p2.x;
        borderPositions[ptr + 4] = y2;
        borderPositions[ptr + 5] = p2.z;
        ptr += 6;
      }
    }
    borderGeo.getAttribute('position').needsUpdate = true;
    borderGeo.computeBoundingSphere();
  }

  // -------------------------------------------------------------------------
  // 6. Museum-Grade Perimeter Skirt (`skirt` layer, default ON)
  // -------------------------------------------------------------------------
  const skirtSegments = [];
  function rebuildPerimeterSkirtSegments() {
    skirtSegments.length = 0;
    const probeDeg = 0.015;
    for (const ring of resampledRings) {
      for (let i = 0; i < ring.length - 1; i += 1) {
        const [lng1, lat1] = ring[i];
        const [lng2, lat2] = ring[i + 1];
        const dLng = lng2 - lng1;
        const dLat = lat2 - lat1;
        const len = Math.hypot(dLng, dLat);
        if (len < 1e-6) continue;
        const midLng = 0.5 * (lng1 + lng2);
        const midLat = 0.5 * (lat1 + lat2);
        const nx = (-dLat / len) * probeDeg;
        const ny = (dLng / len) * probeDeg;
        const mPos = sampleHighResMask(midLat + ny, midLng + nx);
        const mNeg = sampleHighResMask(midLat - ny, midLng - nx);
        // Keep outer national/coastal perimeter segments (land on one side, ocean/outside on the other)
        const posIsLand = mPos >= 115;
        const negIsLand = mNeg >= 115;
        if (posIsLand !== negIsLand || (midLat > bounds.north - 0.05 || midLat < bounds.south + 0.05 || midLng < bounds.west + 0.05 || midLng > bounds.east - 0.05)) {
          skirtSegments.push([lat1, lng1, lat2, lng2]);
        }
      }
    }
  }

  const skirtGeo = new THREE.BufferGeometry();
  const skirtMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uClipEnabled: sharedUniforms.uClipEnabled,
      uClipZ: sharedUniforms.uClipZ,
      uSunDir: sharedUniforms.uSunDir,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aNormal;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      void main() {
        vColor = aColor;
        vNormal = normalize(mat3(modelMatrix) * aNormal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uClipEnabled;
      uniform float uClipZ;
      uniform vec3 uSunDir;
      varying vec3 vColor;
      varying vec3 vNormal;
      varying vec3 vWorldPos;
      ${GLSL_ACES_SRGB}
      void main() {
        if (uClipEnabled > 0.5 && vWorldPos.z > uClipZ) {
          discard;
        }
        vec3 n = normalize(vNormal);
        if (!gl_FrontFacing) n = -n;
        float ndl = max(dot(n, normalize(uSunDir)), 0.0);
        float fill = max(dot(n, normalize(vec3(0.6, 0.3, 0.7))), 0.0);
        vec3 col = vColor * (0.48 + 0.65 * ndl + 0.25 * fill);
        col = linearToSrgb(acesFilm(col));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
  skirtMesh.renderOrder = 3;
  scene.add(skirtMesh);

  function updateSkirtGeometry() {
    if (!skirtSegments.length) {
      skirtGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
      skirtGeo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(0), 3));
      skirtGeo.setAttribute('aNormal', new THREE.BufferAttribute(new Float32Array(0), 3));
      return;
    }
    const vertCount = skirtSegments.length * 12; // 2 bands * 2 tris * 3 verts
    const verts = new Float32Array(vertCount * 3);
    const colsArr = new Float32Array(vertCount * 3);
    const norms = new Float32Array(vertCount * 3);

    const topCol = [0.68, 0.49, 0.28];
    const midCol = [0.16, 0.26, 0.38];
    const deepCol = [0.07, 0.06, 0.22];

    let ptr = 0;
    const writeTri = (ax, ay, az, ac, bx, by, bz, bc, cx, cy, cz, cc, nx, nz) => {
      verts[ptr] = ax; verts[ptr + 1] = ay; verts[ptr + 2] = az;
      colsArr[ptr] = ac[0]; colsArr[ptr + 1] = ac[1]; colsArr[ptr + 2] = ac[2];
      norms[ptr] = nx; norms[ptr + 1] = 0; norms[ptr + 2] = nz;
      ptr += 3;
      verts[ptr] = bx; verts[ptr + 1] = by; verts[ptr + 2] = bz;
      colsArr[ptr] = bc[0]; colsArr[ptr + 1] = bc[1]; colsArr[ptr + 2] = bc[2];
      norms[ptr] = nx; norms[ptr + 1] = 0; norms[ptr + 2] = nz;
      ptr += 3;
      verts[ptr] = cx; verts[ptr + 1] = cy; verts[ptr + 2] = cz;
      colsArr[ptr] = cc[0]; colsArr[ptr + 1] = cc[1]; colsArr[ptr + 2] = cc[2];
      norms[ptr] = nx; norms[ptr + 1] = 0; norms[ptr + 2] = nz;
      ptr += 3;
    };

    const sampleBasementLocalMax = (lat, lng) => {
      const rf = Math.round(clamp(((bounds.north - lat) / (bounds.north - bounds.south || 1)) * (rows - 1), 0, rows - 1));
      const cf = Math.round(clamp(((lng - bounds.west) / (bounds.east - bounds.west || 1)) * (cols - 1), 0, cols - 1));
      let maxVal = 0;
      for (let dr = -3; dr <= 3; dr += 1) {
        const rr = rf + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -3; dc <= 3; dc += 1) {
          const cc = cf + dc;
          if (cc < 0 || cc >= cols) continue;
          const v = basementGrid[rr * cols + cc] || 0;
          if (v > maxVal) maxVal = v;
        }
      }
      return maxVal;
    };

    for (let k = 0; k < skirtSegments.length; k += 1) {
      const [lat1, lng1, lat2, lng2] = skirtSegments[k];
      const p1 = latLngToWorld(lat1, lng1);
      const p2 = latLngToWorld(lat2, lng2);
      const dx = p2.x - p1.x;
      const dz = p2.z - p1.z;
      const len = Math.max(1e-5, Math.hypot(dx, dz));
      const nx = -dz / len;
      const nz = dx / len;

      const e1 = sampleHighResElevM(lat1, lng1);
      const e2 = sampleHighResElevM(lat2, lng2);
      const rawSwl1 = sampleGridBilinear(swlGrid, lat1, lng1);
      const rawSwl2 = sampleGridBilinear(swlGrid, lat2, lng2);
      const baseGrid1 = sampleGridBilinear(basementGrid, lat1, lng1);
      const baseGrid2 = sampleGridBilinear(basementGrid, lat2, lng2);
      const swl1 = computeMountainDampedSwlM(rawSwl1, baseGrid1, lat1, lng1);
      const swl2 = computeMountainDampedSwlM(rawSwl2, baseGrid2, lat2, lng2);
      const base1 = sampleBasementLocalMax(lat1, lng1);
      const base2 = sampleBasementLocalMax(lat2, lng2);

      const yTop1 = elevToY(e1);
      const yTop2 = elevToY(e2);
      const yMid1 = elevToY(e1 - swl1);
      const yMid2 = elevToY(e2 - swl2);
      const yBot1 = elevToY(Math.min(e1 - base1 - 120, -500)) - 0.55;
      const yBot2 = elevToY(Math.min(e2 - base2 - 120, -500)) - 0.55;

      writeTri(p1.x, yTop1, p1.z, topCol, p2.x, yTop2, p2.z, topCol, p1.x, yMid1, p1.z, midCol, nx, nz);
      writeTri(p2.x, yTop2, p2.z, topCol, p2.x, yMid2, p2.z, midCol, p1.x, yMid1, p1.z, midCol, nx, nz);
      writeTri(p1.x, yMid1, p1.z, midCol, p2.x, yMid2, p2.z, midCol, p1.x, yBot1, p1.z, deepCol, nx, nz);
      writeTri(p2.x, yMid2, p2.z, midCol, p2.x, yBot2, p2.z, deepCol, p1.x, yBot1, p1.z, deepCol, nx, nz);
    }

    skirtGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    skirtGeo.setAttribute('aColor', new THREE.BufferAttribute(colsArr, 3));
    skirtGeo.setAttribute('aNormal', new THREE.BufferAttribute(norms, 3));
    skirtGeo.computeBoundingSphere();
  }

  // -------------------------------------------------------------------------
  // 7. Dynamic Cutaway Cross-Section Slice Wall (at z = uClipZ, facing South)
  // -------------------------------------------------------------------------
  const SLICE_COLS = 256;
  const SLICE_ROWS = 4; // 0: surface, 1: SWL, 2: basement, 3: deep floor
  const sliceVertCount = (SLICE_COLS + 1) * SLICE_ROWS;
  const slicePosArr = new Float32Array(sliceVertCount * 3);
  const sliceMetaArr = new Float32Array(sliceVertCount * 4); // (u, yTop, ySwl, yBase)
  const sliceIndices = [];
  for (let r = 0; r < SLICE_ROWS - 1; r += 1) {
    for (let c = 0; c < SLICE_COLS; c += 1) {
      const i00 = r * (SLICE_COLS + 1) + c;
      const i01 = i00 + 1;
      const i10 = (r + 1) * (SLICE_COLS + 1) + c;
      const i11 = i10 + 1;
      sliceIndices.push(i00, i10, i01, i01, i10, i11);
    }
  }
  const sliceWallGeo = new THREE.BufferGeometry();
  sliceWallGeo.setIndex(sliceIndices);
  sliceWallGeo.setAttribute('position', new THREE.BufferAttribute(slicePosArr, 3));
  sliceWallGeo.setAttribute('aMeta', new THREE.BufferAttribute(sliceMetaArr, 4));

  const sliceWallMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uMaskAoTex: sharedUniforms.uMaskAoTex,
      uClipV: { value: 0.0 },
      uElevScale: sharedUniforms.uElevScale,
      uSunDir: sharedUniforms.uSunDir,
    },
    vertexShader: /* glsl */ `
      attribute vec4 aMeta;
      varying float vU;
      varying float vY;
      varying float vTopY;
      varying float vSwlY;
      varying float vBaseY;
      void main() {
        vU = aMeta.x;
        vTopY = aMeta.y;
        vSwlY = aMeta.z;
        vBaseY = aMeta.w;
        vY = position.y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMaskAoTex;
      uniform float uClipV;
      uniform float uElevScale;
      uniform vec3 uSunDir;
      varying float vU;
      varying float vY;
      varying float vTopY;
      varying float vSwlY;
      varying float vBaseY;
      ${GLSL_ACES_SRGB}

      void main() {
        float landMask = texture2D(uMaskAoTex, vec2(vU, uClipV)).r;
        if (landMask < 0.48) {
          discard;
        }

        float depthBelowSurfM = max(0.0, (vTopY - vY) / max(1e-5, uElevScale));
        vec3 col;

        if (vY >= vSwlY) {
          // Vadose / unsaturated zone
          float t = clamp((vTopY - vY) / max(0.05, vTopY - vSwlY), 0.0, 1.0);
          col = mix(vec3(0.56, 0.37, 0.21), vec3(0.32, 0.23, 0.16), t);
        } else if (vY >= vBaseY) {
          // Saturated sedimentary/karst aquifer zone
          float t = clamp((vSwlY - vY) / max(0.05, vSwlY - vBaseY), 0.0, 1.0);
          col = mix(vec3(0.06, 0.28, 0.38), vec3(0.11, 0.14, 0.32), t);
        } else {
          // Deep crystalline basement complex
          float t = clamp((vBaseY - vY) / 3.0, 0.0, 1.0);
          col = mix(vec3(0.14, 0.08, 0.28), vec3(0.04, 0.04, 0.11), t);
        }

        // Subtle geological bedding strata striations
        float strataWave = sin(depthBelowSurfM * 0.11) * 0.5 + 0.5;
        col *= 0.88 + 0.22 * strataWave;

        // Directional illumination on south-facing wall
        vec3 n = gl_FrontFacing ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 0.0, -1.0);
        float light = 0.72 + 0.38 * max(dot(n, normalize(vec3(-0.35, 0.45, 0.82))), 0.0);
        col *= light;

        // Glowing cyan Water Table horizon line
        float fwSwl = max(fwidth(vY - vSwlY), 0.035);
        float dSwl = abs(vY - vSwlY);
        float swlCore = 1.0 - smoothstep(0.0, fwSwl * 2.4 + 0.055, dSwl);
        float swlGlow = exp(-dSwl * dSwl * 16.0);
        col += vec3(0.05, 0.92, 1.05) * (swlCore * 1.15 + swlGlow * 0.48);

        // Glowing violet Crystalline Basement horizon line
        float fwBase = max(fwidth(vY - vBaseY), 0.035);
        float dBase = abs(vY - vBaseY);
        float baseCore = 1.0 - smoothstep(0.0, fwBase * 2.4 + 0.055, dBase);
        float baseGlow = exp(-dBase * dBase * 16.0);
        col += vec3(0.76, 0.35, 1.10) * (baseCore * 1.10 + baseGlow * 0.44);

        // Subtle bright surface rim
        float dTop = abs(vY - vTopY);
        float topRim = 1.0 - smoothstep(0.0, max(fwidth(vTopY - vY), 0.03) * 2.2 + 0.04, dTop);
        col = mix(col, vec3(0.95, 0.86, 0.58), topRim * 0.72);

        col = linearToSrgb(acesFilm(col));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const sliceWallMesh = new THREE.Mesh(sliceWallGeo, sliceWallMat);
  sliceWallMesh.visible = false;
  sliceWallMesh.renderOrder = 4;
  scene.add(sliceWallMesh);

  function updateSliceWallGeometry() {
    if (cutawaySlice <= 0) {
      sliceWallMesh.visible = false;
      return;
    }
    sliceWallMesh.visible = true;
    const clipZ = computeClipZ(cutawaySlice);
    const vFromNorth = clipZ / WORLD_D + 0.5;
    const clipV = clamp(1.0 - vFromNorth, 0, 1);
    const clipLat = bounds.north - vFromNorth * (bounds.north - bounds.south);
    sliceWallMat.uniforms.uClipV.value = clipV;

    for (let c = 0; c <= SLICE_COLS; c += 1) {
      const u = c / SLICE_COLS;
      const x = (u - 0.5) * WORLD_W;
      const lng = bounds.west + u * (bounds.east - bounds.west);

      const e = sampleHighResElevM(clipLat, lng);
      const rawSwlM = sampleGridBilinear(swlGrid, clipLat, lng);
      const rawBaseM = sampleGridBilinear(basementGrid, clipLat, lng);
      const baseM = Math.max(rawBaseM, 90.0);
      const swlM = computeMountainDampedSwlM(rawSwlM, rawBaseM, clipLat, lng);

      const yTop = elevToY(e);
      const ySwl = Math.min(yTop - 0.03, elevToY(e - swlM));
      const yBase = Math.min(ySwl - 0.05, elevToY(e - baseM));
      const yBot = Math.min(yBase - 0.35, elevToY(Math.min(e - baseM - 250, -600)));
      const rowYs = [yTop, ySwl, yBase, yBot];

      for (let r = 0; r < SLICE_ROWS; r += 1) {
        const idx = r * (SLICE_COLS + 1) + c;
        const p3 = idx * 3;
        slicePosArr[p3] = x;
        slicePosArr[p3 + 1] = rowYs[r];
        slicePosArr[p3 + 2] = clipZ;

        const p4 = idx * 4;
        sliceMetaArr[p4] = u;
        sliceMetaArr[p4 + 1] = yTop;
        sliceMetaArr[p4 + 2] = ySwl;
        sliceMetaArr[p4 + 3] = yBase;
      }
    }
    sliceWallGeo.getAttribute('position').needsUpdate = true;
    sliceWallGeo.getAttribute('aMeta').needsUpdate = true;
    sliceWallGeo.computeBoundingSphere();
  }

  // -------------------------------------------------------------------------
  // 8. Calibrated Boreholes & Vertical Subsurface Shafts (68 wells)
  // -------------------------------------------------------------------------
  const boreholesGroup = new THREE.Group();
  const bhRecords = (vectorsData?.features || [])
    .filter((f) => f?.properties?.feature_type === 'borehole')
    .map((f) => {
      const c = f.geometry?.coordinates || [];
      const p = f.properties || {};
      const lat = Number(c[1]);
      const lng = Number(c[0]);
      const depthM = Number(p.depth_m) || 120;
      const swlM = Number(p.swl_m) || 40;
      const yHr = Number(p.yield_m3_hr) || 0;
      const color = yHr > 40 ? 0x10b981 : yHr >= 15 ? 0x06b6d4 : yHr >= 5 ? 0xf59e0b : 0xf43f5e;
      return { lat, lng, surfElev: 0, depthM, swlM, color };
    })
    .filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));

  const shaftGeo = new THREE.BufferGeometry();
  const shaftVerts = new Float32Array(bhRecords.length * 6);
  const collarDotGeo = new THREE.SphereGeometry(0.28, 12, 12);
  const swlDotGeo = new THREE.SphereGeometry(0.22, 10, 10);
  const swlDotMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });

  const collarMeshes = [];
  const swlMeshes = [];
  for (const bh of bhRecords) {
    const collar = new THREE.Mesh(collarDotGeo, new THREE.MeshBasicMaterial({ color: bh.color }));
    const swlDot = new THREE.Mesh(swlDotGeo, swlDotMat);
    collarMeshes.push({ mesh: collar, bh });
    swlMeshes.push({ mesh: swlDot, bh });
    boreholesGroup.add(collar, swlDot);
  }
  const shaftLines = new THREE.LineSegments(
    shaftGeo,
    new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.78 })
  );
  shaftLines.renderOrder = 5;
  boreholesGroup.add(shaftLines);
  scene.add(boreholesGroup);

  function updateBoreholesGeometry() {
    for (let i = 0; i < bhRecords.length; i += 1) {
      const bh = bhRecords[i];
      bh.surfElev = sampleHighResElevM(bh.lat, bh.lng);
      const { x, z } = latLngToWorld(bh.lat, bh.lng);
      const yTop = elevToY(bh.surfElev);
      const yBot = elevToY(bh.surfElev - bh.depthM);
      const ySwl = elevToY(bh.surfElev - bh.swlM);
      const p = i * 6;
      shaftVerts[p] = x; shaftVerts[p + 1] = yTop; shaftVerts[p + 2] = z;
      shaftVerts[p + 3] = x; shaftVerts[p + 4] = yBot; shaftVerts[p + 5] = z;
      collarMeshes[i].mesh.position.set(x, yTop + 0.24, z);
      swlMeshes[i].mesh.position.set(x, ySwl, z);
    }
    shaftGeo.setAttribute('position', new THREE.BufferAttribute(shaftVerts, 3));
    shaftGeo.getAttribute('position').needsUpdate = true;
    shaftGeo.computeBoundingSphere();
  }

  // -------------------------------------------------------------------------
  // 9. High-DPI Peak & City Labels (512x128) + Pin Leaders
  // -------------------------------------------------------------------------
  const labelsGroup = new THREE.Group();
  const labelPinMat = new THREE.LineBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.85,
  });
  const cityPinMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.65,
  });

  const labelItems = [];

  for (const peak of PEAK_SEEDS) {
    const badge = createBadgeSprite(peak.name, '-- m', true);
    const pinGeo = new THREE.BufferGeometry();
    pinGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const pinLine = new THREE.Line(pinGeo, labelPinMat);
    pinLine.renderOrder = 19;
    labelsGroup.add(badge.sprite, pinLine);
    labelItems.push({
      ...badge,
      isPeak: true,
      seedLat: peak.lat,
      seedLng: peak.lng,
      searchRadiusDeg: peak.searchRadiusDeg,
      key: peak.key,
      name: peak.name,
      lat: peak.lat,
      lng: peak.lng,
      surfElev: 0,
      pinGeo,
      pinLine,
    });
  }

  for (const city of CITY_LABELS) {
    const badge = createBadgeSprite(city.name, '-- m', false);
    const pinGeo = new THREE.BufferGeometry();
    pinGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    const pinLine = new THREE.Line(pinGeo, cityPinMat);
    pinLine.renderOrder = 18;
    labelsGroup.add(badge.sprite, pinLine);
    labelItems.push({
      ...badge,
      isPeak: false,
      name: city.name,
      lat: city.lat,
      lng: city.lng,
      surfElev: 0,
      pinGeo,
      pinLine,
    });
  }
  scene.add(labelsGroup);

  function findLocalPeakLatLng(seedLat, seedLng, radiusDeg) {
    if (!highResElevM || demW <= 1 || demH <= 1) {
      return { lat: seedLat, lng: seedLng, elevM: sampleHighResElevM(seedLat, seedLng) };
    }
    const rMin = clamp(Math.floor(((bounds.north - (seedLat + radiusDeg)) / (bounds.north - bounds.south)) * (demH - 1)), 0, demH - 1);
    const rMax = clamp(Math.ceil(((bounds.north - (seedLat - radiusDeg)) / (bounds.north - bounds.south)) * (demH - 1)), 0, demH - 1);
    const cMin = clamp(Math.floor((((seedLng - radiusDeg) - bounds.west) / (bounds.east - bounds.west)) * (demW - 1)), 0, demW - 1);
    const cMax = clamp(Math.ceil((((seedLng + radiusDeg) - bounds.west) / (bounds.east - bounds.west)) * (demW - 1)), 0, demW - 1);

    let bestVal = -Infinity;
    let bestR = Math.round(0.5 * (rMin + rMax));
    let bestC = Math.round(0.5 * (cMin + cMax));
    for (let r = rMin; r <= rMax; r += 1) {
      for (let c = cMin; c <= cMax; c += 1) {
        const idx = r * demW + c;
        if (highResMask && highResMask[idx] < 128) continue;
        const val = highResElevM[idx];
        if (val > bestVal) {
          bestVal = val;
          bestR = r;
          bestC = c;
        }
      }
    }
    const lat = bounds.north - (bestR / (demH - 1)) * (bounds.north - bounds.south);
    const lng = bounds.west + (bestC / (demW - 1)) * (bounds.east - bounds.west);
    return { lat, lng, elevM: bestVal > -Infinity ? bestVal : sampleHighResElevM(seedLat, seedLng) };
  }

  function updateLabels(refreshText = false) {
    const clipZ = computeClipZ(cutawaySlice);
    for (const item of labelItems) {
      if (refreshText && item.isPeak) {
        if (item.key === 'shimbiris' && metaData?.shimbiris_peak?.elev_m) {
          item.lat = Number(metaData.shimbiris_peak.lat) || item.seedLat;
          item.lng = Number(metaData.shimbiris_peak.lng) || item.seedLng;
          item.surfElev = Number(metaData.shimbiris_peak.elev_m);
        } else {
          const found = findLocalPeakLatLng(item.seedLat, item.seedLng, item.searchRadiusDeg);
          item.lat = found.lat;
          item.lng = found.lng;
          item.surfElev = found.elevM;
        }
      } else if (refreshText) {
        item.surfElev = sampleHighResElevM(item.lat, item.lng);
      }

      if (refreshText) {
        const elevLabel = `${Math.round(item.surfElev).toLocaleString('en-US')} m`;
        redrawBadgeSprite(item, item.name, elevLabel, item.isPeak);
      }

      const { x, z } = latLngToWorld(item.lat, item.lng);
      const ySurf = elevToY(item.surfElev);
      const stemH = item.isPeak ? 3.1 : 2.1;
      const ySprite = ySurf + stemH + 0.65;

      const hiddenBySlice = cutawaySlice > 0 && z > clipZ;
      item.sprite.visible = !hiddenBySlice;
      item.pinLine.visible = !hiddenBySlice;

      item.sprite.position.set(x, ySprite, z);
      const pinPos = item.pinGeo.getAttribute('position').array;
      pinPos[0] = x; pinPos[1] = ySurf; pinPos[2] = z;
      pinPos[3] = x; pinPos[4] = ySurf + stemH; pinPos[5] = z;
      item.pinGeo.getAttribute('position').needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // 10. Active Site Selection Beacon
  // -------------------------------------------------------------------------
  const beaconGroup = new THREE.Group();
  const beaconPinMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const beaconRingMat = new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide });
  const beaconPole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 4.5, 10), beaconPinMat);
  const beaconHead = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 14), beaconRingMat);
  const beaconRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.88, 24), beaconRingMat);
  beaconRing.rotation.x = -Math.PI / 2;
  beaconGroup.add(beaconPole, beaconHead, beaconRing);
  beaconGroup.visible = false;
  scene.add(beaconGroup);

  function selectPointMarker(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    activePoint = { lat, lng };
    const { x, z } = latLngToWorld(lat, lng);
    const y = elevToY(sampleHighResElevM(lat, lng));
    beaconGroup.position.set(x, y, z);
    beaconPole.position.y = 2.25;
    beaconHead.position.y = 4.65;
    beaconRing.position.y = 0.2;
    beaconGroup.visible = !(cutawaySlice > 0 && z > computeClipZ(cutawaySlice));
  }

  // -------------------------------------------------------------------------
  // 11. Fast CPU-Displaced Picking Proxy (192 x 168)
  // -------------------------------------------------------------------------
  const PICK_SEGS_W = 191;
  const PICK_SEGS_D = 167;
  const pickingGeo = new THREE.PlaneGeometry(WORLD_W, WORLD_D, PICK_SEGS_W, PICK_SEGS_D);
  pickingGeo.rotateX(-Math.PI / 2);
  const pickingMesh = new THREE.Mesh(
    pickingGeo,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
  pickingMesh.updateMatrixWorld(true);

  function updatePickingProxy() {
    const pos = pickingGeo.getAttribute('position');
    const arr = pos.array;
    for (let i = 0; i < pos.count; i += 1) {
      const p = i * 3;
      const x = arr[p];
      const z = arr[p + 2];
      const { lat, lng } = worldToLatLng(x, z);
      arr[p + 1] = elevToY(sampleHighResElevM(lat, lng));
    }
    pos.needsUpdate = true;
    pickingGeo.computeBoundingBox();
    pickingGeo.computeBoundingSphere();
  }

  function updateAllDynamicGeometries(refreshLabelText = false) {
    updateBordersGeometry();
    updateSkirtGeometry();
    updateSliceWallGeometry();
    updateBoreholesGeometry();
    updateLabels(refreshLabelText);
    updatePickingProxy();
    if (activePoint) {
      selectPointMarker(activePoint.lat, activePoint.lng);
    }
  }

  // Initial sync using fallback DEM until high-res textures finish loading
  rebuildPerimeterSkirtSegments();
  updateAllDynamicGeometries(true);

  // -------------------------------------------------------------------------
  // 12. Async High-Res Asset Loading & CPU Decode
  // -------------------------------------------------------------------------
  function decodeDemImage(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const arr = new Float32Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const p = i * 4;
      arr[i] = (pixels[p] * 256.0 + pixels[p + 1] + pixels[p + 2] / 256.0) - 32768.0;
    }
    return { w, h, arr };
  }

  function decodeMaskImage(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const arr = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      arr[i] = pixels[i * 4];
    }
    return { w, h, arr };
  }

  function decodeWatexImage(img) {
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const watexArr = new Float32Array(w * h);
    const vadoseArr = new Float32Array(w * h);
    for (let i = 0; i < w * h; i += 1) {
      const p = i * 4;
      watexArr[i] = (pixels[p] / 255.0) * 100.0;
      vadoseArr[i] = (pixels[p + 2] / 255.0) * 1000.0;
    }
    return { w, h, watexArr, vadoseArr };
  }

  (async function loadHighResAssets() {
    const [demRes, maskRes, satRes, watexRes, gmapsRes, metaRes] = await Promise.allSettled([
      loadImage(DEM_URL).catch((err) => Promise.reject(err)),
      loadImage(MASK_AO_URL).catch((err) => Promise.reject(err)),
      loadImage(SAT_URL).catch((err) => Promise.reject(err)),
      loadImage(WATEX_URL).catch((err) => Promise.reject(err)),
      loadImage(GMAPS_OVERLAY_URL).catch((err) => Promise.reject(err)),
      fetch(META_URL).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);

    if (isDestroyed) return;

    if (metaRes.status === 'fulfilled' && metaRes.value) {
      metaData = metaRes.value;
    }

    if (demRes.status === 'fulfilled') {
      const demImg = demRes.value;
      const decoded = decodeDemImage(demImg);
      demW = decoded.w;
      demH = decoded.h;
      highResElevM = decoded.arr;

      const prevDemTex = demTex;
      demTex = new THREE.Texture(demImg);
      demTex.flipY = true;
      demTex.colorSpace = THREE.NoColorSpace;
      demTex.minFilter = THREE.NearestFilter;
      demTex.magFilter = THREE.NearestFilter;
      demTex.generateMipmaps = false;
      demTex.wrapS = THREE.ClampToEdgeWrapping;
      demTex.wrapT = THREE.ClampToEdgeWrapping;
      demTex.needsUpdate = true;

      sharedUniforms.uDemTex.value = demTex;
      sharedUniforms.uDemSize.value.set(demW, demH);
      sharedUniforms.uMetersPerTexel.value.set((spanXKm * 1000) / demW, (spanZKm * 1000) / demH);
      prevDemTex.dispose();
    } else {
      console.warn('[Hydro3D] High-res DEM load failed, using grid fallback:', demRes.reason);
    }

    if (maskRes.status === 'fulfilled') {
      const maskImg = maskRes.value;
      const decodedMask = decodeMaskImage(maskImg);
      highResMask = decodedMask.arr;

      const prevMaskTex = maskAoTex;
      maskAoTex = new THREE.Texture(maskImg);
      maskAoTex.flipY = true;
      maskAoTex.colorSpace = THREE.NoColorSpace;
      maskAoTex.minFilter = THREE.LinearFilter;
      maskAoTex.magFilter = THREE.LinearFilter;
      maskAoTex.generateMipmaps = false;
      maskAoTex.wrapS = THREE.ClampToEdgeWrapping;
      maskAoTex.wrapT = THREE.ClampToEdgeWrapping;
      maskAoTex.needsUpdate = true;

      sharedUniforms.uMaskAoTex.value = maskAoTex;
      prevMaskTex.dispose();
    } else {
      console.warn('[Hydro3D] High-res mask/AO load failed, using grid fallback:', maskRes.reason);
    }

    if (satRes.status === 'fulfilled') {
      const satImg = satRes.value;
      const prevSatTex = satTex;
      satTex = new THREE.Texture(satImg);
      satTex.flipY = true;
      satTex.colorSpace = THREE.SRGBColorSpace;
      satTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      satTex.minFilter = THREE.LinearMipmapLinearFilter;
      satTex.magFilter = THREE.LinearFilter;
      satTex.generateMipmaps = true;
      satTex.wrapS = THREE.ClampToEdgeWrapping;
      satTex.wrapT = THREE.ClampToEdgeWrapping;
      satTex.needsUpdate = true;

      hasSatTex = 1.0;
      sharedUniforms.uSatTex.value = satTex;
      sharedUniforms.uHasSatTex.value = 1.0;
      prevSatTex.dispose();
    } else {
      console.warn('[Hydro3D] High-res satellite imagery load failed, using hypsometric fallback:', satRes.reason);
    }

    if (watexRes.status === 'fulfilled') {
      try {
        const watexImg = watexRes.value;
        const decodedWatex = decodeWatexImage(watexImg);
        watexW = decodedWatex.w;
        watexH = decodedWatex.h;
        highResWatex = decodedWatex.watexArr;
        highResVadoseM = decodedWatex.vadoseArr;

        const prevWatexTex = watexHiTex;
        watexHiTex = new THREE.Texture(watexImg);
        watexHiTex.flipY = true;
        watexHiTex.colorSpace = THREE.NoColorSpace;
        watexHiTex.minFilter = THREE.LinearFilter;
        watexHiTex.magFilter = THREE.LinearFilter;
        watexHiTex.generateMipmaps = false;
        watexHiTex.wrapS = THREE.ClampToEdgeWrapping;
        watexHiTex.wrapT = THREE.ClampToEdgeWrapping;
        watexHiTex.needsUpdate = true;

        hasWatexHiTex = 1.0;
        sharedUniforms.uWatexHiTex.value = watexHiTex;
        sharedUniforms.uHasWatexHiTex.value = 1.0;
        prevWatexTex.dispose();
      } catch (err) {
        console.warn('[Hydro3D] High-res WATEX decode failed, using grid fallback:', err);
      }
    } else {
      console.warn('[Hydro3D] High-res WATEX texture load failed, using grid fallback:', watexRes.reason);
    }

    if (gmapsRes.status === 'fulfilled') {
      const gmapsImg = gmapsRes.value;
      const prevGmapsTex = gmapsOverlayTex;
      gmapsOverlayTex = new THREE.Texture(gmapsImg);
      gmapsOverlayTex.flipY = true;
      gmapsOverlayTex.colorSpace = THREE.NoColorSpace;
      gmapsOverlayTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      gmapsOverlayTex.minFilter = THREE.LinearFilter;
      gmapsOverlayTex.magFilter = THREE.LinearFilter;
      gmapsOverlayTex.generateMipmaps = false;
      gmapsOverlayTex.wrapS = THREE.ClampToEdgeWrapping;
      gmapsOverlayTex.wrapT = THREE.ClampToEdgeWrapping;
      gmapsOverlayTex.needsUpdate = true;

      hasGmapsOverlay = 1.0;
      sharedUniforms.uGmapsOverlayTex.value = gmapsOverlayTex;
      sharedUniforms.uHasGmapsOverlay.value = 1.0;
      prevGmapsTex.dispose();
    } else {
      console.warn('[Hydro3D] Google Maps national overlay load failed, continuing without national overlay:', gmapsRes.reason);
    }

    rebuildPerimeterSkirtSegments();
    updateAllDynamicGeometries(true);
    assetsSettled = true;

    if (isVisible) {
      updateGmapsDetailTiles(true);
      renderer.render(scene, camera);
      if (!readyResolved) {
        readyResolved = true;
        resolveReady?.();
      }
    }
  })();

  // -------------------------------------------------------------------------
  // 12b. Live Full-Viewport HiDPI (scale=2) Google Maps Overlay & City Grids
  // -------------------------------------------------------------------------
  const gmapsTileCache = new Map();
  let gmapsDebounceTimer = null;
  let gmapsFetchGen = 0;
  let gmapsInFlightPromise = null;
  let gmapsInFlightKey = null;
  let lastDrawnGmapsKey = null;

  function selectGmapsZoomAndGrid(cameraDist) {
    if (cameraDist >= 46) return { z: 8, gridN: 6 };
    if (cameraDist >= 24) return { z: 9, gridN: 6 };
    if (cameraDist >= 13) return { z: 10, gridN: 6 };
    if (cameraDist >= 7.0) return { z: 11, gridN: 6 };
    if (cameraDist >= 3.8) return { z: 12, gridN: 6 };
    return { z: 13, gridN: 5 };
  }

  function getCachedOrFetchGmapsTile(lyrs, z, tx, ty) {
    const key = `${lyrs}/${z}/${tx}/${ty}`;
    if (gmapsTileCache.has(key)) {
      const cached = gmapsTileCache.get(key);
      gmapsTileCache.delete(key);
      gmapsTileCache.set(key, cached);
      return Promise.resolve(cached);
    }
    const sub = (tx + ty) & 3;
    const url = `https://mt${sub}.google.com/vt/lyrs=${lyrs}&x=${tx}&y=${ty}&z=${z}&scale=2`;
    return loadImageWithTimeout(url, 9000)
      .then((img) => {
        if (gmapsTileCache.has(key)) {
          gmapsTileCache.delete(key);
        } else if (gmapsTileCache.size >= 360) {
          const oldest = gmapsTileCache.keys().next().value;
          if (oldest !== undefined) gmapsTileCache.delete(oldest);
        }
        gmapsTileCache.set(key, img);
        return img;
      })
      .catch(() => null);
  }

  function drawMercatorCanvasEquirect(srcCanvas, srcCols, z, srcTx0, srcTy0, dstCtx, dstX, dstY, dstW, dstH) {
    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    const tilePxH = srcH / srcCols;
    const latMax = tileYToLat(srcTy0, z);
    const latMin = tileYToLat(srcTy0 + srcCols, z);
    const STRIP_H = 2;

    dstCtx.save();
    dstCtx.imageSmoothingEnabled = true;
    dstCtx.imageSmoothingQuality = 'high';
    for (let py = 0; py < dstH; py += STRIP_H) {
      const stripOutH = Math.min(STRIP_H, dstH - py);
      const latTop = latMax - (py / dstH) * (latMax - latMin);
      const latBot = latMax - ((py + stripOutH) / dstH) * (latMax - latMin);
      const syTop = clamp((latToTileY(latTop, z) - srcTy0) * tilePxH, 0, srcH - 1);
      const syBot = clamp((latToTileY(latBot, z) - srcTy0) * tilePxH, syTop + 0.25, srcH);
      dstCtx.drawImage(
        srcCanvas,
        0,
        syTop,
        srcW,
        Math.max(0.25, syBot - syTop),
        dstX,
        dstY + py,
        dstW,
        stripOutH
      );
    }
    dstCtx.restore();
  }

  function compositeUrbanFootprintsPassA(z, gridN, tx0, ty0, latMin, latMax, rTx0, rTy0, rTiles) {
    gmapsMercRCtx.clearRect(0, 0, URBAN_KEY_SIZE, URBAN_KEY_SIZE);
    const cellPx = URBAN_KEY_SIZE / 4; // 256 px per tile inside 1024x1024 buffer
    let loadedR = 0;
    for (const item of rTiles) {
      if (item.img) {
        gmapsMercRCtx.drawImage(item.img, item.dx * cellPx, item.dy * cellPx, cellPx, cellPx);
        loadedR += 1;
      }
    }
    if (loadedR === 0) return;

    const mercPixels = gmapsMercRCtx.getImageData(0, 0, URBAN_KEY_SIZE, URBAN_KEY_SIZE).data;
    const dst = gmapsUrbanImgData.data;
    const rLatMax = tileYToLat(rTy0, z);
    const rLatMin = tileYToLat(rTy0 + 4, z);

    for (let py = 0; py < URBAN_KEY_SIZE; py += 1) {
      const lat = rLatMax - ((py + 0.5) / URBAN_KEY_SIZE) * (rLatMax - rLatMin);
      const mercY = latToTileY(lat, z);
      const sy = clamp(Math.round((mercY - rTy0) * cellPx - 0.5), 0, URBAN_KEY_SIZE - 1);
      const srcRowOff = sy * URBAN_KEY_SIZE * 4;
      const dstRowOff = py * URBAN_KEY_SIZE * 4;
      const ey = clamp(Math.min(py, URBAN_KEY_SIZE - 1 - py) / (URBAN_KEY_SIZE * 0.06), 0, 1);

      for (let px = 0; px < URBAN_KEY_SIZE; px += 1) {
        const sp = srcRowOff + px * 4;
        const dp = dstRowOff + px * 4;
        const srcA = mercPixels[sp + 3];
        if (srcA < 16) {
          dst[dp + 3] = 0;
          continue;
        }

        const r = mercPixels[sp];
        const g = mercPixels[sp + 1];
        const b = mercPixels[sp + 2];
        const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
        const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
        const sat = maxC - minC;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        // Completely skip dark text & POIs (handled cleanly by native retina Pass B lyrs=h)
        if (luma < 185 || sat > 45) {
          dst[dp + 3] = 0;
        }
        // Skip warm rural desert (#f5f0e6) & ocean water (#aad3df etc.)
        else if (r >= 232 && g >= 225 && (r - b) >= 6) {
          dst[dp + 3] = 0;
        } else if (b >= 205 && (b - r) >= 16 && luma >= 180) {
          dst[dp + 3] = 0;
        }
        // Residential street grid lines (#e7ebee / #eff0f2 / light grey-blue roads)
        else if (
          (luma >= 195 && luma < 241 && (b - r) >= 1 && Math.abs(g - r) <= 14) ||
          (luma >= 185 && luma < 208 && Math.abs(b - r) <= 10 && Math.abs(g - r) <= 10)
        ) {
          const ex = clamp(Math.min(px, URBAN_KEY_SIZE - 1 - px) / (URBAN_KEY_SIZE * 0.06), 0, 1);
          dst[dp] = 255;
          dst[dp + 1] = 252;
          dst[dp + 2] = 242;
          dst[dp + 3] = Math.round(232 * Math.min(ex, ey));
        }
        // Strictly built-up urban city/town blocks (#f6f5f5 / #f7f7f7 neutral near-white)
        else if (r >= 242 && g >= 242 && b >= 242 && Math.abs(r - b) <= 4 && Math.abs(r - g) <= 4) {
          const ex = clamp(Math.min(px, URBAN_KEY_SIZE - 1 - px) / (URBAN_KEY_SIZE * 0.06), 0, 1);
          dst[dp] = 255;
          dst[dp + 1] = 224;
          dst[dp + 2] = 132;
          dst[dp + 3] = Math.round(92 * Math.min(ex, ey));
        } else {
          dst[dp + 3] = 0;
        }
      }
    }

    gmapsEquiRCtx.putImageData(gmapsUrbanImgData, 0, 0);
    const destX = ((rTx0 - tx0) / gridN) * DETAIL_CANVAS_SIZE;
    const destW = (4 / gridN) * DETAIL_CANVAS_SIZE;
    const destY = ((latMax - rLatMax) / (latMax - latMin)) * DETAIL_CANVAS_SIZE;
    const destH = ((rLatMax - rLatMin) / (latMax - latMin)) * DETAIL_CANVAS_SIZE;

    gmapsDetailCtx.save();
    gmapsDetailCtx.globalCompositeOperation = 'source-over';
    gmapsDetailCtx.imageSmoothingEnabled = true;
    gmapsDetailCtx.imageSmoothingQuality = 'high';
    gmapsDetailCtx.drawImage(gmapsEquiRCanvas, destX, destY, destW, destH);
    gmapsDetailCtx.restore();
  }

  function renderGmapsDetailGrid(z, gridN, tx0, ty0, gridKey, hTiles, rTx0, rTy0, rTiles) {
    const tileRes = 512; // scale=2 retina PNG tiles
    const mercSize = gridN * tileRes;
    if (gmapsMercHCanvas.width !== mercSize || gmapsMercHCanvas.height !== mercSize) {
      gmapsMercHCanvas.width = mercSize;
      gmapsMercHCanvas.height = mercSize;
    }
    gmapsMercHCtx.clearRect(0, 0, mercSize, mercSize);

    let loadedH = 0;
    for (const item of hTiles) {
      if (item.img) {
        gmapsMercHCtx.drawImage(item.img, item.dx * tileRes, item.dy * tileRes, tileRes, tileRes);
        loadedH += 1;
      }
    }
    if (loadedH === 0 && (!rTiles || rTiles.length === 0)) {
      return false;
    }

    const lngMin = tileXToLng(tx0, z);
    const lngMax = tileXToLng(tx0 + gridN, z);
    const latMax = tileYToLat(ty0, z);
    const latMin = tileYToLat(ty0 + gridN, z);

    gmapsDetailCtx.clearRect(0, 0, DETAIL_CANVAS_SIZE, DETAIL_CANVAS_SIZE);

    // Pass A: Urban footprints & residential streets (z >= 11 central 4x4 tiles, zero text keying)
    if (z >= 11 && Array.isArray(rTiles) && rTiles.length > 0) {
      compositeUrbanFootprintsPassA(z, gridN, tx0, ty0, latMin, latMax, rTx0, rTy0, rTiles);
    }

    // Pass B: Native Retina (scale=2) Google Maps roads, borders & crisp black-outlined labels
    if (loadedH > 0) {
      gmapsDetailCtx.save();
      gmapsDetailCtx.globalCompositeOperation = 'source-over';
      drawMercatorCanvasEquirect(
        gmapsMercHCanvas,
        gridN,
        z,
        tx0,
        ty0,
        gmapsDetailCtx,
        0,
        0,
        DETAIL_CANVAS_SIZE,
        DETAIL_CANVAS_SIZE
      );
      gmapsDetailCtx.restore();
    }

    gmapsDetailTex.needsUpdate = true;

    const lngSpan = bounds.east - bounds.west || 1;
    const latSpan = bounds.north - bounds.south || 1;
    const uMin = (lngMin - bounds.west) / lngSpan;
    const uMax = (lngMax - bounds.west) / lngSpan;
    const vMin = (latMin - bounds.south) / latSpan;
    const vMax = (latMax - bounds.south) / latSpan;
    sharedUniforms.uGmapsDetailBounds.value.set(uMin, vMin, uMax, vMax);
    sharedUniforms.uHasGmapsDetail.value = 1.0;
    lastDrawnGmapsKey = gridKey;
    return true;
  }

  function runGmapsDetailUpdate() {
    if (isDestroyed || !gmapsCitiesVisible || !isVisible) {
      sharedUniforms.uHasGmapsDetail.value = 0.0;
      return;
    }
    const cameraDist = camera.position.distanceTo(controls.target);
    const { z, gridN } = selectGmapsZoomAndGrid(cameraDist);
    const n = 1 << z;

    const center = worldToLatLng(controls.target.x, controls.target.z);
    const cxFrac = lngToTileX(center.lng, z);
    const cyFrac = latToTileY(center.lat, z);
    const halfGrid = Math.floor(gridN / 2);
    const tx0 = clamp(Math.round(cxFrac) - halfGrid, 0, n - gridN);
    const ty0 = clamp(Math.round(cyFrac) - halfGrid, 0, n - gridN);

    const rHalf = 2;
    const rTx0 = clamp(Math.round(cxFrac) - rHalf, tx0, tx0 + gridN - 4);
    const rTy0 = clamp(Math.round(cyFrac) - rHalf, ty0, ty0 + gridN - 4);
    const gridKey = `${z}/${gridN}/${tx0}/${ty0}/${z >= 11 ? `${rTx0},${rTy0}` : 'h'}`;

    if (gridKey === lastDrawnGmapsKey) {
      sharedUniforms.uHasGmapsDetail.value = 1.0;
      return;
    }
    if (gridKey === gmapsInFlightKey && gmapsInFlightPromise) {
      return;
    }

    const myGen = ++gmapsFetchGen;
    gmapsInFlightKey = gridKey;

    const hJobs = [];
    for (let dy = 0; dy < gridN; dy += 1) {
      for (let dx = 0; dx < gridN; dx += 1) {
        const tx = tx0 + dx;
        const ty = ty0 + dy;
        hJobs.push(getCachedOrFetchGmapsTile('h', z, tx, ty).then((img) => ({ dx, dy, img })));
      }
    }

    const rJobs = [];
    if (z >= 11) {
      for (let dy = 0; dy < 4; dy += 1) {
        for (let dx = 0; dx < 4; dx += 1) {
          const tx = rTx0 + dx;
          const ty = rTy0 + dy;
          rJobs.push(getCachedOrFetchGmapsTile('r', z, tx, ty).then((img) => ({ dx, dy, img })));
        }
      }
    }

    const promise = Promise.all([Promise.all(hJobs), Promise.all(rJobs)])
      .then(([hTiles, rTiles]) => {
        if (myGen !== gmapsFetchGen || isDestroyed) return;
        if (!gmapsCitiesVisible || !isVisible) {
          sharedUniforms.uHasGmapsDetail.value = 0.0;
          return;
        }
        const ok = renderGmapsDetailGrid(z, gridN, tx0, ty0, gridKey, hTiles, rTx0, rTy0, rTiles);
        if (ok && isVisible) {
          renderer.render(scene, camera);
        }
      })
      .finally(() => {
        if (myGen === gmapsFetchGen) {
          gmapsInFlightPromise = null;
          gmapsInFlightKey = null;
        }
      });

    gmapsInFlightPromise = promise;
  }

  function updateGmapsDetailTiles(forceImmediate = false) {
    if (isDestroyed) return;
    if (!gmapsCitiesVisible || !isVisible) {
      if (gmapsDebounceTimer !== null) {
        clearTimeout(gmapsDebounceTimer);
        gmapsDebounceTimer = null;
      }
      sharedUniforms.uHasGmapsDetail.value = 0.0;
      return;
    }
    if (forceImmediate) {
      if (gmapsDebounceTimer !== null) {
        clearTimeout(gmapsDebounceTimer);
        gmapsDebounceTimer = null;
      }
      runGmapsDetailUpdate();
      return;
    }
    if (gmapsDebounceTimer !== null) {
      clearTimeout(gmapsDebounceTimer);
    }
    gmapsDebounceTimer = setTimeout(() => {
      gmapsDebounceTimer = null;
      runGmapsDetailUpdate();
    }, 150);
  }

  async function waitForGmapsDetail() {
    if (isDestroyed || !gmapsCitiesVisible || !isVisible) return;
    if (gmapsDebounceTimer !== null) {
      clearTimeout(gmapsDebounceTimer);
      gmapsDebounceTimer = null;
      runGmapsDetailUpdate();
    } else if (!gmapsInFlightPromise && !lastDrawnGmapsKey) {
      runGmapsDetailUpdate();
    }
    while (gmapsInFlightPromise) {
      const pending = gmapsInFlightPromise;
      await pending;
      if (gmapsInFlightPromise === pending) break;
    }
  }

  // -------------------------------------------------------------------------
  // 13. Raycasting Click & Throttled Hover
  // -------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downPos = null;
  let isPointerDown = false;
  let lastHoverMs = 0;

  function pickTerrainAtClientXY(clientX, clientY) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(pickingMesh, false);
    if (!hits.length) return null;

    const clipZ = computeClipZ(cutawaySlice);
    for (const hit of hits) {
      const pt = hit.point;
      if (cutawaySlice > 0 && pt.z > clipZ) continue;
      const { lat, lng } = worldToLatLng(pt.x, pt.z);
      const maskVal = sampleHighResMask(lat, lng);
      if (maskVal < 82) continue; // ~0.32 * 255
      const elevM = sampleHighResElevM(lat, lng);
      return { lat, lng, elevM, inBounds: true };
    }
    return null;
  }

  function onPointerDown(e) {
    isPointerDown = true;
    downPos = { x: e.clientX, y: e.clientY };
  }

  function onPointerMove(e) {
    if (!isVisible || isPointerDown) return;
    const now = performance.now();
    if (now - lastHoverMs < 45) return;
    lastHoverMs = now;
    if (typeof callbacks.onHoverPoint !== 'function') return;
    const picked = pickTerrainAtClientXY(e.clientX, e.clientY);
    if (picked) {
      callbacks.onHoverPoint(picked);
    }
  }

  function onPointerUp(e) {
    isPointerDown = false;
    if (!downPos || !isVisible) {
      downPos = null;
      return;
    }
    const distPx = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (distPx > 6) return;

    const picked = pickTerrainAtClientXY(e.clientX, e.clientY);
    if (!picked) return;
    selectPointMarker(picked.lat, picked.lng);
    callbacks.onSelectPoint?.(picked.lat, picked.lng);
  }

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointermove', onPointerMove);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  // -------------------------------------------------------------------------
  // 14. Smooth Camera Presets & Animation Loop
  // -------------------------------------------------------------------------
  function applyCameraPose(target, pos, immediate = false) {
    if (immediate) {
      cameraAnim = null;
      controls.target.copy(target);
      camera.position.copy(pos);
      controls.update();
      return;
    }
    cameraAnim = {
      startMs: performance.now(),
      durationMs: 750,
      fromTarget: controls.target.clone(),
      fromPos: camera.position.clone(),
      toTarget: target,
      toPos: pos,
    };
  }

  function focusLatLng(lat, lng, dist = 25, immediate = false, offset = null) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const { x, z } = latLngToWorld(lat, lng);
    const y = elevToY(sampleHighResElevM(lat, lng));
    const ox = offset?.x ?? -0.25;
    const oy = offset?.y ?? 0.72;
    const oz = offset?.z ?? 0.92;
    const target = new THREE.Vector3(x, y, z);
    const pos = new THREE.Vector3(x + dist * ox, y + dist * oy, z + dist * oz);
    applyCameraPose(target, pos, Boolean(immediate));
    if (immediate) {
      updateGmapsDetailTiles(true);
    }
  }

  function fitAll(immediate = false) {
    applyCameraPose(
      new THREE.Vector3(0, 0.5, 0),
      new THREE.Vector3(0, 50, 74),
      Boolean(immediate)
    );
    if (immediate) {
      updateGmapsDetailTiles(true);
    }
  }

  function focusPreset(key, immediate = false) {
    const preset = CAMERA_PRESETS[key];
    if (!preset || preset.mode === 'all') {
      fitAll(immediate);
      return;
    }
    focusLatLng(preset.lat, preset.lng, preset.dist || 24, immediate, preset.offset || null);
  }

  const onControlsChange = () => {
    if (!isVisible || isDestroyed || !gmapsCitiesVisible) return;
    updateGmapsDetailTiles(false);
  };
  controls.addEventListener('change', onControlsChange);

  function resize() {
    const w = Math.max(containerEl.clientWidth || 0, 300);
    const h = Math.max(containerEl.clientHeight || 0, 220);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  let resizeObserver = null;
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      if (isVisible) resize();
    });
    resizeObserver.observe(containerEl);
  }
  const onWindowResize = () => {
    if (isVisible) resize();
  };
  window.addEventListener('resize', onWindowResize);

  function renderFrame(now) {
    if (!isVisible || isDestroyed) {
      rafId = null;
      return;
    }
    sharedUniforms.uTime.value = now * 0.001;

    if (cameraAnim) {
      const t = clamp((now - cameraAnim.startMs) / cameraAnim.durationMs, 0, 1);
      const eased = 1 - (1 - t) ** 3;
      controls.target.lerpVectors(cameraAnim.fromTarget, cameraAnim.toTarget, eased);
      camera.position.lerpVectors(cameraAnim.fromPos, cameraAnim.toPos, eased);
      if (t >= 1) {
        cameraAnim = null;
        updateGmapsDetailTiles(true);
      }
    }

    const camDist = camera.position.distanceTo(controls.target);
    if (beaconGroup.visible) {
      beaconGroup.scale.setScalar(clamp(camDist * 0.042, 0.16, 1.0));
      const pulse = 1 + 0.18 * Math.sin(now * 0.005);
      beaconRing.scale.set(pulse, pulse, 1);
    }

    const labelScale = clamp(camDist * 0.145, 2.1, 9.6);
    for (const item of labelItems) {
      const mult = item.isPeak ? 1.0 : 0.875;
      item.sprite.scale.set(labelScale * mult, labelScale * mult * 0.25, 1);
    }

    controls.update();
    renderer.render(scene, camera);

    if (assetsSettled && !readyResolved) {
      readyResolved = true;
      resolveReady?.();
    }

    rafId = requestAnimationFrame(renderFrame);
  }

  function syncTerrainMaterialFlags() {
    const isXray = currentOpacity < 0.99;
    const needDouble = isXray || cutawaySlice > 0;
    const nextSide = needDouble ? THREE.DoubleSide : THREE.FrontSide;
    const nextTransparent = isXray;
    const nextDepthWrite = !isXray;

    if (
      terrainMat.transparent !== nextTransparent ||
      terrainMat.depthWrite !== nextDepthWrite ||
      terrainMat.side !== nextSide
    ) {
      terrainMat.transparent = nextTransparent;
      terrainMat.depthWrite = nextDepthWrite;
      terrainMat.side = nextSide;
      terrainMat.needsUpdate = true;
    }
  }

  function setVisible(visible) {
    isVisible = Boolean(visible);
    if (isVisible) {
      resize();
      updateGmapsDetailTiles(true);
      if (!rafId) {
        rafId = requestAnimationFrame(renderFrame);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  const layerMap = {
    waterTable: waterTableMesh,
    basement: basementMesh,
    boreholes: boreholesGroup,
    borders: bordersLines,
    skirt: skirtMesh,
    labels: labelsGroup,
  };

  return {
    setVisible,
    whenReady() {
      return readyPromise;
    },
    setSurfaceDrape(mode) {
      const valid = Object.prototype.hasOwnProperty.call(DRAPE_MODE_INDEX, mode) ? mode : 'satellite';
      currentDrape = valid;
      sharedUniforms.uDrapeMode.value = DRAPE_MODE_INDEX[valid];
    },
    setWatexFilter(minVal = 0, maxVal = 100) {
      const lo = clamp(Math.round(Number(minVal) || 0), 0, 100);
      const hi = clamp(Math.round(Number(maxVal ?? 100)), lo, 100);
      sharedUniforms.uWatexFilter.value.set(lo, hi);
    },
    setContoursEnabled(enabled) {
      contoursEnabled = Boolean(enabled);
      sharedUniforms.uContoursEnabled.value = contoursEnabled ? 1.0 : 0.0;
    },
    setContourInterval(meters) {
      const m = Number(meters);
      contourInterval = [50, 100, 200, 500].includes(m) ? m : 100;
      sharedUniforms.uContourInterval.value = contourInterval;
    },
    setCutawaySlice(pct) {
      const val = clamp(Number(pct) || 0, 0, 85);
      cutawaySlice = val;
      sharedUniforms.uClipEnabled.value = val > 0 ? 1.0 : 0.0;
      sharedUniforms.uClipZ.value = computeClipZ(val);
      syncTerrainMaterialFlags();
      updateSliceWallGeometry();
      updateLabels(false);
      if (activePoint) {
        selectPointMarker(activePoint.lat, activePoint.lng);
      }
    },
    setExaggeration(exag) {
      const val = clamp(Number(exag) || 30, 5, 75);
      currentExag = val;
      sharedUniforms.uElevScale.value = BASE_Y_PER_M * val;
      sharedUniforms.uNormalReliefScale.value = val;
      updateAllDynamicGeometries(false);
    },
    setTerrainOpacity(opacity) {
      currentOpacity = clamp(Number(opacity), 0.2, 1.0);
      sharedUniforms.uOpacity.value = currentOpacity;
      syncTerrainMaterialFlags();
    },
    setLayerVisibility(key, visible) {
      if (key === 'gmapsCities') {
        gmapsCitiesVisible = Boolean(visible);
        sharedUniforms.uShowGmapsCities.value = gmapsCitiesVisible ? 1.0 : 0.0;
        if (gmapsCitiesVisible) {
          updateGmapsDetailTiles(true);
        } else {
          if (gmapsDebounceTimer !== null) {
            clearTimeout(gmapsDebounceTimer);
            gmapsDebounceTimer = null;
          }
          sharedUniforms.uHasGmapsDetail.value = 0.0;
        }
        return;
      }
      const obj = layerMap[key];
      if (obj) obj.visible = Boolean(visible);
    },
    waitForGmapsDetail,
    focusLatLng,
    focusPreset,
    fitAll,
    selectPointMarker,
    destroy() {
      isDestroyed = true;
      setVisible(false);
      if (gmapsDebounceTimer !== null) {
        clearTimeout(gmapsDebounceTimer);
        gmapsDebounceTimer = null;
      }
      gmapsTileCache.clear();
      controls.removeEventListener('change', onControlsChange);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', onWindowResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);

      for (const item of labelItems) {
        item.pinGeo.dispose();
        item.tex.dispose();
        item.mat.dispose();
      }
      labelPinMat.dispose();
      cityPinMat.dispose();

      skyGeo.dispose();
      skyMat.dispose();
      oceanGeo.dispose();
      oceanMat.dispose();
      terrainGeo.dispose();
      terrainMat.dispose();
      waterTableMesh.geometry.dispose();
      waterTableMesh.material.dispose();
      basementMesh.geometry.dispose();
      basementMesh.material.dispose();
      borderGeo.dispose();
      borderMat.dispose();
      skirtGeo.dispose();
      skirtMat.dispose();
      sliceWallGeo.dispose();
      sliceWallMat.dispose();
      shaftGeo.dispose();
      collarDotGeo.dispose();
      swlDotGeo.dispose();
      swlDotMat.dispose();
      pickingGeo.dispose();
      pickingMesh.material.dispose();

      demTex.dispose();
      maskAoTex.dispose();
      satTex.dispose();
      watexHiTex.dispose();
      gmapsOverlayTex.dispose();
      gmapsDetailTex.dispose();
      hydroDataTex.dispose();

      controls.dispose();
      renderer.dispose();
    },
  };
}
