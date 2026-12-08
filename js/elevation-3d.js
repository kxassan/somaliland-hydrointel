/**
 * elevation-3d.js — Interactive 3D Terrain Elevation & Subsurface Depth Viewer
 * Built with Three.js + OrbitControls over the Copernicus GLO-30 DEM and
 * calibrated hydrogeological/geophysical horizons (SWL Water Table & Crystalline Basement).
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const CAMERA_PRESETS = {
  all: { mode: 'all', label: 'Full Region' },
  hargeisa: { lat: 9.68, lng: 44.10, dist: 24, label: 'Hargeisa / Golis' },
  erigavo: { lat: 10.62, lng: 47.37, dist: 24, label: 'Erigavo Peaks' },
  bosaso: { lat: 11.20, lng: 49.25, dist: 24, label: 'Bosaso / Al Miskat' },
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

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function lerpColorStops(val, stops) {
  if (val <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i += 1) {
    const [v1, c1] = stops[i];
    if (val <= v1) {
      const [v0, c0] = stops[i - 1];
      const t = clamp((val - v0) / Math.max(1e-6, v1 - v0), 0, 1);
      return [
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
      ];
    }
  }
  return stops[stops.length - 1][1];
}

function hexRgbNorm(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

const ELEV_STOPS = [
  [0, hexRgbNorm('#10b981')],
  [250, hexRgbNorm('#84cc16')],
  [650, hexRgbNorm('#d97706')],
  [1150, hexRgbNorm('#b45309')],
  [1650, hexRgbNorm('#94a3b8')],
  [2120, hexRgbNorm('#f8fafc')],
];

const SWL_STOPS = [
  [15, hexRgbNorm('#06d6a0')],
  [65, hexRgbNorm('#00b4d8')],
  [105, hexRgbNorm('#f59e0b')],
  [165, hexRgbNorm('#8b5cf6')],
  [250, hexRgbNorm('#e11d48')],
];

const YIELD_STOPS = [
  [30, hexRgbNorm('#991b1b')],
  [90, hexRgbNorm('#ea580c')],
  [250, hexRgbNorm('#eab308')],
  [600, hexRgbNorm('#06b6d4')],
  [1400, hexRgbNorm('#34d399')],
];

const WATEX_STOPS = [
  [20, hexRgbNorm('#1e293b')],
  [48, hexRgbNorm('#f59e0b')],
  [64, hexRgbNorm('#06b6d4')],
  [78, hexRgbNorm('#10b981')],
  [94, hexRgbNorm('#fde047')],
];

function createLabelSprite(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.font = '600 24px Inter, system-ui, sans-serif';
  const metrics = ctx.measureText(text);
  const pillW = Math.min(244, Math.ceil(metrics.width + 26));
  const pillX = (canvas.width - pillW) / 2;

  ctx.fillStyle = 'rgba(7, 12, 24, 0.78)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(pillX, 14, pillW, 36, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width / 2, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(7.2, 1.8, 1);
  sprite.renderOrder = 20;
  return sprite;
}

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
  const mask = grids.mask || [];
  const elev = grids.elev || [];
  const swl = grids.swl || [];
  const basementDepth = grids.basement_depth_m || [];
  const yieldDay = grids.yield_day || [];
  const watexScore = grids.sat_target_score || [];

  const midLat = 0.5 * (bounds.south + bounds.north);
  const spanXKm = (bounds.east - bounds.west) * 111.32 * Math.cos((midLat * Math.PI) / 180);
  const spanZKm = (bounds.north - bounds.south) * 110.604;
  const WORLD_W = 100;
  const WORLD_D = WORLD_W * (spanZKm / Math.max(1, spanXKm));
  const BASE_Y_PER_M = WORLD_W / (Math.max(1, spanXKm) * 1000);

  let currentExag = 45;
  let currentDrape = 'elevation';
  let currentOpacity = 0.85;
  let isVisible = false;
  let rafId = null;
  let activePoint = null;
  let cameraAnim = null;

  function elevToY(meters, exag = currentExag) {
    return meters * BASE_Y_PER_M * exag;
  }

  function latLngToWorld(lat, lng) {
    const u = clamp((lng - bounds.west) / (bounds.east - bounds.west || 1), 0, 1);
    const v = clamp((bounds.north - lat) / (bounds.north - bounds.south || 1), 0, 1);
    return {
      x: (u - 0.5) * WORLD_W,
      z: (v - 0.5) * WORLD_D,
    };
  }

  function worldToLatLng(x, z) {
    const u = clamp(x / WORLD_W + 0.5, 0, 1);
    const v = clamp(z / WORLD_D + 0.5, 0, 1);
    return {
      lat: bounds.north - v * (bounds.north - bounds.south),
      lng: bounds.west + u * (bounds.east - bounds.west),
    };
  }

  function sampleGridBilinear(arr, lat, lng) {
    const rf = clamp(((bounds.north - lat) / (bounds.north - bounds.south || 1)) * (rows - 1), 0, rows - 1);
    const cf = clamp(((lng - bounds.west) / (bounds.east - bounds.west || 1)) * (cols - 1), 0, cols - 1);
    const r0 = Math.min(Math.floor(rf), rows - 2);
    const c0 = Math.min(Math.floor(cf), cols - 2);
    const dr = rf - r0;
    const dc = cf - c0;
    const v00 = arr[r0 * cols + c0] ?? 0;
    const v01 = arr[r0 * cols + (c0 + 1)] ?? v00;
    const v10 = arr[(r0 + 1) * cols + c0] ?? v00;
    const v11 = arr[(r0 + 1) * cols + (c0 + 1)] ?? v00;
    return (v00 * (1 - dc) + v01 * dc) * (1 - dr) + (v10 * (1 - dc) + v11 * dc) * dr;
  }

  function sampleElevM(lat, lng) {
    return sampleGridBilinear(elev, lat, lng);
  }

  // -------------------------------------------------------------------------
  // Scene, Camera, Renderer, Lighting & Sea-Level Context
  // -------------------------------------------------------------------------
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x060b16);
  scene.fog = new THREE.FogExp2(0x060b16, 0.0024);

  const width = Math.max(containerEl.clientWidth || 800, 320);
  const height = Math.max(containerEl.clientHeight || 600, 240);
  const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 600);
  camera.position.set(0, 52, 74);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  containerEl.innerHTML = '';
  containerEl.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.488;
  controls.minDistance = 8;
  controls.maxDistance = 175;
  controls.target.set(0, 0, 0);
  controls.touches = {
    ONE: THREE.TOUCH.ROTATE,
    TWO: THREE.TOUCH.DOLLY_PAN,
  };

  scene.add(new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.78));
  const sunLight = new THREE.DirectionalLight(0xfff7ed, 1.55);
  sunLight.position.set(-55, 75, -35);
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rimLight.position.set(60, 25, 55);
  scene.add(rimLight);

  // Sea-level translucent ocean plane + faint reference grid
  const seaPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(WORLD_W * 1.45, WORLD_D * 1.45),
    new THREE.MeshBasicMaterial({
      color: 0x071d36,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  seaPlane.rotation.x = -Math.PI / 2;
  seaPlane.position.y = 0;
  scene.add(seaPlane);

  const gridHelper = new THREE.GridHelper(Math.max(WORLD_W, WORLD_D) * 1.25, 24, 0x1e3a5f, 0x0f2038);
  gridHelper.position.y = -0.02;
  scene.add(gridHelper);

  // -------------------------------------------------------------------------
  // Build Masked Indices & Grids Helpers
  // -------------------------------------------------------------------------
  const maskedQuadIndices = [];
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const i00 = r * cols + c;
      const i01 = i00 + 1;
      const i10 = (r + 1) * cols + c;
      const i11 = i10 + 1;
      if (mask[i00] === 1 && mask[i01] === 1 && mask[i10] === 1 && mask[i11] === 1) {
        maskedQuadIndices.push(i00, i10, i01, i01, i10, i11);
      }
    }
  }

  function buildSurfacePositions(heightMetersFn, exag) {
    const pos = new Float32Array(rows * cols * 3);
    for (let r = 0; r < rows; r += 1) {
      const v = r / (rows - 1);
      const z = (v - 0.5) * WORLD_D;
      for (let c = 0; c < cols; c += 1) {
        const u = c / (cols - 1);
        const x = (u - 0.5) * WORLD_W;
        const i = r * cols + c;
        const ptr = i * 3;
        pos[ptr] = x;
        pos[ptr + 1] = elevToY(heightMetersFn(i), exag);
        pos[ptr + 2] = z;
      }
    }
    return pos;
  }

  // A. Masked 3D Terrain Mesh
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setIndex(maskedQuadIndices);
  terrainGeo.setAttribute('position', new THREE.BufferAttribute(buildSurfacePositions((i) => elev[i] || 0, currentExag), 3));
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rows * cols * 3), 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.05,
    transparent: true,
    opacity: currentOpacity,
    side: THREE.DoubleSide,
  });
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  scene.add(terrainMesh);

  function updateTerrainColors(mode) {
    currentDrape = mode;
    const colAttr = terrainGeo.getAttribute('color');
    const arr = colAttr.array;
    for (let i = 0; i < rows * cols; i += 1) {
      let rgb;
      if (mode === 'swl') {
        rgb = lerpColorStops(swl[i] || 0, SWL_STOPS);
      } else if (mode === 'yield') {
        rgb = lerpColorStops(yieldDay[i] || 0, YIELD_STOPS);
      } else if (mode === 'watex') {
        rgb = lerpColorStops(watexScore[i] || 0, WATEX_STOPS);
      } else {
        rgb = lerpColorStops(elev[i] || 0, ELEV_STOPS);
      }
      const p = i * 3;
      arr[p] = rgb[0];
      arr[p + 1] = rgb[1];
      arr[p + 2] = rgb[2];
    }
    colAttr.needsUpdate = true;
  }
  updateTerrainColors(currentDrape);

  // B. 3D Geological Cutaway Skirt Block along Territory Boundary
  const boundaryEdges = [];
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const i = r * cols + c;
      if (mask[i] !== 1) continue;
      // Check 4 neighbors: emit wall segment if adjacent cell is ocean/outside
      if (r === 0 || mask[(r - 1) * cols + c] !== 1) {
        if (mask[i + 1] === 1) boundaryEdges.push([r, c, r, c + 1]);
      }
      if (r + 1 >= rows - 1 || mask[(r + 1) * cols + c] !== 1) {
        if (mask[i + 1] === 1) boundaryEdges.push([r + 1, c, r + 1, c + 1]);
      }
      if (c === 0 || mask[r * cols + (c - 1)] !== 1) {
        if (mask[(r + 1) * cols + c] === 1) boundaryEdges.push([r, c, r + 1, c]);
      }
      if (c + 1 >= cols - 1 || mask[r * cols + (c + 1)] !== 1) {
        if (mask[(r + 1) * cols + c] === 1) boundaryEdges.push([r, c + 1, r + 1, c + 1]);
      }
    }
  }

  const skirtGeo = new THREE.BufferGeometry();
  const skirtVerts = new Float32Array(boundaryEdges.length * 12 * 3); // 2 vertical bands * 2 tris * 3 verts per edge
  const skirtColors = new Float32Array(boundaryEdges.length * 12 * 3);
  const topStrata = hexRgbNorm('#b48a5a');
  const midStrata = hexRgbNorm('#475569');
  const deepStrata = hexRgbNorm('#1e1b4b');

  function updateSkirtGeometry(exag) {
    let ptr = 0;
    const writeTri = (ax, ay, az, ac, bx, by, bz, bc, cx, cy, cz, cc) => {
      skirtVerts[ptr] = ax; skirtVerts[ptr + 1] = ay; skirtVerts[ptr + 2] = az;
      skirtColors[ptr] = ac[0]; skirtColors[ptr + 1] = ac[1]; skirtColors[ptr + 2] = ac[2];
      ptr += 3;
      skirtVerts[ptr] = bx; skirtVerts[ptr + 1] = by; skirtVerts[ptr + 2] = bz;
      skirtColors[ptr] = bc[0]; skirtColors[ptr + 1] = bc[1]; skirtColors[ptr + 2] = bc[2];
      ptr += 3;
      skirtVerts[ptr] = cx; skirtVerts[ptr + 1] = cy; skirtVerts[ptr + 2] = cz;
      skirtColors[ptr] = cc[0]; skirtColors[ptr + 1] = cc[1]; skirtColors[ptr + 2] = cc[2];
      ptr += 3;
    };

    for (let k = 0; k < boundaryEdges.length; k += 1) {
      const [r1, c1, r2, c2] = boundaryEdges[k];
      const i1 = r1 * cols + c1;
      const i2 = r2 * cols + c2;
      const x1 = (c1 / (cols - 1) - 0.5) * WORLD_W;
      const z1 = (r1 / (rows - 1) - 0.5) * WORLD_D;
      const x2 = (c2 / (cols - 1) - 0.5) * WORLD_W;
      const z2 = (r2 / (rows - 1) - 0.5) * WORLD_D;

      const e1 = elev[i1] || 0;
      const e2 = elev[i2] || 0;
      const yTop1 = elevToY(e1, exag);
      const yTop2 = elevToY(e2, exag);
      const yMid1 = elevToY(e1 - (swl[i1] || 60), exag);
      const yMid2 = elevToY(e2 - (swl[i2] || 60), exag);
      const yBot1 = elevToY(Math.min(e1 - (basementDepth[i1] || 900), -500), exag);
      const yBot2 = elevToY(Math.min(e2 - (basementDepth[i2] || 900), -500), exag);

      // Upper sedimentary strata band
      writeTri(x1, yTop1, z1, topStrata, x2, yTop2, z2, topStrata, x1, yMid1, z1, midStrata);
      writeTri(x2, yTop2, z2, topStrata, x2, yMid2, z2, midStrata, x1, yMid1, z1, midStrata);
      // Lower deep basement strata band
      writeTri(x1, yMid1, z1, midStrata, x2, yMid2, z2, midStrata, x1, yBot1, z1, deepStrata);
      writeTri(x2, yMid2, z2, midStrata, x2, yBot2, z2, deepStrata, x1, yBot1, z1, deepStrata);
    }
    skirtGeo.setAttribute('position', new THREE.BufferAttribute(skirtVerts, 3));
    skirtGeo.setAttribute('color', new THREE.BufferAttribute(skirtColors, 3));
    skirtGeo.getAttribute('position').needsUpdate = true;
    skirtGeo.getAttribute('color').needsUpdate = true;
    skirtGeo.computeVertexNormals();
  }
  updateSkirtGeometry(currentExag);

  const skirtMesh = new THREE.Mesh(
    skirtGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
      side: THREE.DoubleSide,
    })
  );
  scene.add(skirtMesh);

  // C. Subsurface Water Table Surface (elev - swl)
  const waterTableGeo = new THREE.BufferGeometry();
  waterTableGeo.setIndex(maskedQuadIndices);
  waterTableGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(buildSurfacePositions((i) => (elev[i] || 0) - (swl[i] || 0), currentExag), 3)
  );
  waterTableGeo.computeVertexNormals();
  const waterTableMesh = new THREE.Mesh(
    waterTableGeo,
    new THREE.MeshPhongMaterial({
      color: 0x22d3ee,
      emissive: 0x083344,
      transparent: true,
      opacity: 0.58,
      shininess: 70,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  waterTableMesh.renderOrder = 2;
  scene.add(waterTableMesh);

  // D. Deep Crystalline Basement Horizon (elev - basement_depth_m)
  const basementGeo = new THREE.BufferGeometry();
  basementGeo.setIndex(maskedQuadIndices);
  basementGeo.setAttribute(
    'position',
    new THREE.BufferAttribute(buildSurfacePositions((i) => (elev[i] || 0) - (basementDepth[i] || 0), currentExag), 3)
  );
  basementGeo.computeVertexNormals();
  const basementMesh = new THREE.Mesh(
    basementGeo,
    new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x2e1065,
      roughness: 0.7,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  basementMesh.renderOrder = 1;
  scene.add(basementMesh);

  // E. Calibrated Boreholes & Vertical Subsurface Shafts
  const boreholesGroup = new THREE.Group();
  const bhRecords = (vectorsData?.features || [])
    .filter((f) => f?.properties?.feature_type === 'borehole')
    .map((f) => {
      const c = f.geometry?.coordinates || [];
      const p = f.properties || {};
      const lat = Number(c[1]);
      const lng = Number(c[0]);
      const surfElev = sampleElevM(lat, lng);
      const depthM = Number(p.depth_m) || 120;
      const swlM = Number(p.swl_m) || 40;
      const yHr = Number(p.yield_m3_hr) || 0;
      const color = yHr > 40 ? 0x10b981 : yHr >= 15 ? 0x06b6d4 : yHr >= 5 ? 0xf59e0b : 0xf43f5e;
      return { lat, lng, surfElev, depthM, swlM, color };
    })
    .filter((b) => Number.isFinite(b.lat) && Number.isFinite(b.lng));

  const shaftGeo = new THREE.BufferGeometry();
  const shaftVerts = new Float32Array(bhRecords.length * 6);
  const collarDotGeo = new THREE.SphereGeometry(0.28, 10, 10);
  const swlDotGeo = new THREE.SphereGeometry(0.20, 8, 8);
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
    new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 })
  );
  boreholesGroup.add(shaftLines);
  scene.add(boreholesGroup);

  // F. Major City Sprites
  const labelsGroup = new THREE.Group();
  const labelItems = CITY_LABELS.map((city) => {
    const sprite = createLabelSprite(city.name);
    const surfElev = sampleElevM(city.lat, city.lng);
    labelsGroup.add(sprite);
    return { sprite, lat: city.lat, lng: city.lng, surfElev };
  });
  scene.add(labelsGroup);

  // G. Active Site Selection Beacon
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

  function updateHeightsForExag(exag) {
    currentExag = exag;

    terrainGeo.getAttribute('position').array.set(buildSurfacePositions((i) => elev[i] || 0, exag));
    terrainGeo.getAttribute('position').needsUpdate = true;
    terrainGeo.computeVertexNormals();

    waterTableGeo.getAttribute('position').array.set(
      buildSurfacePositions((i) => (elev[i] || 0) - (swl[i] || 0), exag)
    );
    waterTableGeo.getAttribute('position').needsUpdate = true;
    waterTableGeo.computeVertexNormals();

    basementGeo.getAttribute('position').array.set(
      buildSurfacePositions((i) => (elev[i] || 0) - (basementDepth[i] || 0), exag)
    );
    basementGeo.getAttribute('position').needsUpdate = true;
    basementGeo.computeVertexNormals();

    updateSkirtGeometry(exag);

    // Update 68 borehole shafts, surface collars, and SWL nodes
    for (let i = 0; i < bhRecords.length; i += 1) {
      const bh = bhRecords[i];
      const { x, z } = latLngToWorld(bh.lat, bh.lng);
      const yTop = elevToY(bh.surfElev, exag);
      const yBot = elevToY(bh.surfElev - bh.depthM, exag);
      const ySwl = elevToY(bh.surfElev - bh.swlM, exag);
      const p = i * 6;
      shaftVerts[p] = x; shaftVerts[p + 1] = yTop; shaftVerts[p + 2] = z;
      shaftVerts[p + 3] = x; shaftVerts[p + 4] = yBot; shaftVerts[p + 5] = z;
      collarMeshes[i].mesh.position.set(x, yTop + 0.25, z);
      swlMeshes[i].mesh.position.set(x, ySwl, z);
    }
    shaftGeo.setAttribute('position', new THREE.BufferAttribute(shaftVerts, 3));
    shaftGeo.getAttribute('position').needsUpdate = true;

    for (const item of labelItems) {
      const { x, z } = latLngToWorld(item.lat, item.lng);
      item.sprite.position.set(x, elevToY(item.surfElev, exag) + 2.3, z);
    }

    if (activePoint) {
      selectPointMarker(activePoint.lat, activePoint.lng);
    }
  }

  function selectPointMarker(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    activePoint = { lat, lng };
    const { x, z } = latLngToWorld(lat, lng);
    const y = elevToY(sampleElevM(lat, lng), currentExag);
    beaconGroup.position.set(x, y, z);
    beaconPole.position.y = 2.25;
    beaconHead.position.y = 4.65;
    beaconRing.position.y = 0.2;
    beaconGroup.visible = true;
  }

  // Initial sync of borehole shafts & city labels
  updateHeightsForExag(currentExag);

  // -------------------------------------------------------------------------
  // Raycasting Click/Tap on 3D Terrain
  // -------------------------------------------------------------------------
  const raycaster = new THREE.Raycaster();
  const pointerNdc = new THREE.Vector2();
  let downPos = null;

  renderer.domElement.addEventListener('pointerdown', (e) => {
    downPos = { x: e.clientX, y: e.clientY };
  });

  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downPos || !isVisible) return;
    const distPx = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y);
    downPos = null;
    if (distPx > 6) return;

    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    raycaster.setFromCamera(pointerNdc, camera);
    const hits = raycaster.intersectObject(terrainMesh, false);
    if (!hits.length) return;
    const pt = hits[0].point;
    const { lat, lng } = worldToLatLng(pt.x, pt.z);
    selectPointMarker(lat, lng);
    callbacks.onSelectPoint?.(lat, lng);
  });

  // -------------------------------------------------------------------------
  // Smooth Camera Focus & Animation Loop
  // -------------------------------------------------------------------------
  function startCameraTween(toTarget, toPos, durationMs = 700) {
    cameraAnim = {
      startMs: performance.now(),
      durationMs,
      fromTarget: controls.target.clone(),
      fromPos: camera.position.clone(),
      toTarget,
      toPos,
    };
  }

  function focusLatLng(lat, lng, dist = 25) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const { x, z } = latLngToWorld(lat, lng);
    const y = elevToY(sampleElevM(lat, lng), currentExag);
    const target = new THREE.Vector3(x, y, z);
    const pos = new THREE.Vector3(x - dist * 0.25, y + dist * 0.72, z + dist * 0.92);
    startCameraTween(target, pos, 750);
  }

  function fitAll() {
    startCameraTween(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 52, 74), 750);
  }

  function focusPreset(key) {
    const preset = CAMERA_PRESETS[key];
    if (!preset || preset.mode === 'all') {
      fitAll();
      return;
    }
    focusLatLng(preset.lat, preset.lng, preset.dist || 24);
  }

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
  window.addEventListener('resize', () => {
    if (isVisible) resize();
  });

  function renderFrame(now) {
    if (!isVisible) {
      rafId = null;
      return;
    }
    if (cameraAnim) {
      const t = clamp((now - cameraAnim.startMs) / cameraAnim.durationMs, 0, 1);
      const eased = 1 - (1 - t) ** 3;
      controls.target.lerpVectors(cameraAnim.fromTarget, cameraAnim.toTarget, eased);
      camera.position.lerpVectors(cameraAnim.fromPos, cameraAnim.toPos, eased);
      if (t >= 1) cameraAnim = null;
    }
    if (beaconGroup.visible) {
      const pulse = 1 + 0.18 * Math.sin(now * 0.005);
      beaconRing.scale.set(pulse, pulse, 1);
    }
    controls.update();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(renderFrame);
  }

  function setVisible(visible) {
    isVisible = Boolean(visible);
    if (isVisible) {
      resize();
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
    skirt: skirtMesh,
    labels: labelsGroup,
  };

  return {
    setVisible,
    setSurfaceDrape(mode) {
      updateTerrainColors(mode);
    },
    setExaggeration(exag) {
      const val = clamp(Number(exag) || 45, 5, 120);
      updateHeightsForExag(val);
    },
    setTerrainOpacity(opacity) {
      currentOpacity = clamp(Number(opacity), 0.1, 1.0);
      terrainMat.opacity = currentOpacity;
      terrainMat.needsUpdate = true;
    },
    setLayerVisibility(key, visible) {
      const obj = layerMap[key];
      if (obj) obj.visible = Boolean(visible);
    },
    focusLatLng,
    focusPreset,
    fitAll,
    selectPointMarker,
    destroy() {
      setVisible(false);
      resizeObserver?.disconnect();
      controls.dispose();
      renderer.dispose();
    },
  };
}
