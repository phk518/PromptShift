import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const UP = new THREE.Vector3(0, 1, 0);
const ANIM_DURATION_MS = 1400;

const DOM = {
  canvas: document.getElementById('stage-canvas'),
  badgeSource: document.getElementById('badge-source'),
  badgeProviderModel: document.getElementById('badge-provider-model'),
  badgeEncoder: document.getElementById('badge-encoder'),
  presetSelect: document.getElementById('preset-select'),
  promptBefore: document.getElementById('prompt-before'),
  promptAfter: document.getElementById('prompt-after'),
  transformInstruction: document.getElementById('transform-instruction'),
  btnShift: document.getElementById('btn-shift'),
  loadingIndicator: document.getElementById('loading-indicator'),
  loadingText: document.getElementById('loading-text'),
  elapsedTimer: document.getElementById('elapsed-timer'),
  metricsBar: document.getElementById('metrics-bar'),
  pointInspector: document.getElementById('point-inspector'),
  topShifts: document.getElementById('top-shifts'),
  btnViewBefore: document.getElementById('btn-view-before'),
  btnViewAfter: document.getElementById('btn-view-after'),
  btnReplayAnim: document.getElementById('btn-replay-anim'),
};

const OUTCOME_COLORS = {
  corrected: new THREE.Color('#22c55e'),
  regressed: new THREE.Color('#ef4444'),
  unchanged_correct: new THREE.Color('#64748b'),
  unchanged_wrong: new THREE.Color('#f59e0b'),
};

const CLASS_PALETTE = [
  new THREE.Color('#38bdf8'),
  new THREE.Color('#f97316'),
  new THREE.Color('#a855f7'),
  new THREE.Color('#14b8a6'),
];

const state = {
  presets: [],
  payload: null,
  selectedPointId: null,
  animT: 1.0,
  isPlaying: false,
  animStartTime: 0,
  activeTimerId: null,
  isShifting: false,
  panelsModule: null,
  templates: null,
  crystalMesh: null,
  beaconMesh: null,
  arrowMesh: null,
  trailLines: null,
  selectionRing: null,
  crystalPointIds: [],
  beaconPointIds: [],
  pointById: new Map(),
};

// ---------------------------------------------------------------------------
// Three.js Scene Setup
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  canvas: DOM.canvas,
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#05070b');

const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.35);
scene.add(ambientLight);

const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
keyLight.position.set(6.5, 9.0, 7.5);
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x7dd3fc, 1.35);
rimLight.position.set(-7.5, 5.0, -6.5);
scene.add(rimLight);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(6.6, 4.9, 7.4);

const controls = new OrbitControls(camera, DOM.canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.minDistance = 2.5;
controls.maxDistance = 22.0;

const vizGroup = new THREE.Group();
vizGroup.name = 'promptshift_viz_root';
scene.add(vizGroup);

function resizeRenderer() {
  const wrap = DOM.canvas.parentElement;
  if (!wrap) return;
  const w = Math.max(wrap.clientWidth, 1);
  const h = Math.max(wrap.clientHeight, 1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resizeRenderer);
resizeRenderer();

// ---------------------------------------------------------------------------
// Stage Loading (GLB with Procedural Three.js Fallback)
// ---------------------------------------------------------------------------
function findNamedMesh(root, name) {
  let found = null;
  root.traverse((obj) => {
    if (!found && obj.name === name) {
      if (obj.isMesh) {
        found = obj;
      } else {
        obj.traverse((child) => {
          if (!found && child.isMesh) found = child;
        });
      }
    }
  });
  return found;
}

function buildProceduralFallbackStage() {
  const group = new THREE.Group();
  group.name = 'procedural_stage_fallback';

  const cageMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#141820'),
    metalness: 0.88,
    roughness: 0.34,
  });

  const cageGroup = new THREE.Group();
  cageGroup.name = 'stage_cage';
  const eqGeo = new THREE.TorusGeometry(5.2, 0.025, 12, 72);
  const eqMesh = new THREE.Mesh(eqGeo, cageMat);
  eqMesh.rotation.x = Math.PI / 2;
  cageGroup.add(eqMesh);

  const mer1 = new THREE.Mesh(eqGeo, cageMat);
  cageGroup.add(mer1);
  const mer2 = new THREE.Mesh(eqGeo, cageMat);
  mer2.rotation.y = Math.PI / 2;
  cageGroup.add(mer2);
  group.add(cageGroup);

  const membraneGeo = new THREE.PlaneGeometry(8.4, 8.4, 24, 24);
  membraneGeo.rotateX(-Math.PI / 2);
  const membraneMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#38bdf8'),
    roughness: 0.25,
    metalness: 0.1,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const membrane = new THREE.Mesh(membraneGeo, membraneMat);
  membrane.name = 'boundary_membrane';
  group.add(membrane);

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.11, 0),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.15,
    }),
  );
  crystal.name = 'node_crystal';
  group.add(crystal);

  const beacon = new THREE.Mesh(
    new THREE.TorusGeometry(0.2, 0.018, 8, 24),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: new THREE.Color('#38bdf8'),
      emissiveIntensity: 0.8,
      roughness: 0.3,
    }),
  );
  beacon.rotation.x = Math.PI / 2;
  beacon.name = 'node_beacon';
  group.add(beacon);

  const arrowGeo = new THREE.ConeGeometry(0.045, 0.18, 12);
  const arrow = new THREE.Mesh(
    arrowGeo,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.3,
      metalness: 0.2,
    }),
  );
  arrow.name = 'trail_arrow';
  group.add(arrow);

  return group;
}

function configureStageTemplates(stageRoot) {
  stageRoot.traverse((obj) => {
    if (obj.name === 'boundary_membrane' && obj.isMesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m) continue;
        m.transparent = true;
        m.depthWrite = false;
        m.side = THREE.DoubleSide;
      }
      obj.renderOrder = 1;
    }
  });

  const crystalTpl = findNamedMesh(stageRoot, 'node_crystal');
  const beaconTpl = findNamedMesh(stageRoot, 'node_beacon');
  const arrowTpl = findNamedMesh(stageRoot, 'trail_arrow');

  if (!crystalTpl || !beaconTpl || !arrowTpl) {
    throw new Error(
      'GLB stage missing required template meshes: node_crystal, node_beacon, or trail_arrow',
    );
  }

  for (const tpl of [crystalTpl, beaconTpl, arrowTpl]) {
    tpl.visible = false;
    tpl.removeFromParent();
  }

  const crystalMat = (Array.isArray(crystalTpl.material) ? crystalTpl.material[0] : crystalTpl.material).clone();
  crystalMat.color.setRGB(1, 1, 1);

  const beaconMat = (Array.isArray(beaconTpl.material) ? beaconTpl.material[0] : beaconTpl.material).clone();
  beaconMat.color.setRGB(1, 1, 1);

  const arrowMat = (Array.isArray(arrowTpl.material) ? arrowTpl.material[0] : arrowTpl.material).clone();
  arrowMat.color.setRGB(1, 1, 1);

  scene.add(stageRoot);

  state.templates = {
    crystalGeo: crystalTpl.geometry,
    crystalMat,
    beaconGeo: beaconTpl.geometry,
    beaconMat,
    arrowGeo: arrowTpl.geometry,
    arrowMat,
  };
}

async function initStage() {
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.loadAsync('./assets/promptshift_stage.glb');
    configureStageTemplates(gltf.scene);
  } catch (err) {
    console.warn('[PromptShift] GLB stage load failed, using procedural Three.js fallback:', err);
    const fallbackRoot = buildProceduralFallbackStage();
    configureStageTemplates(fallbackRoot);
  }
}

// ---------------------------------------------------------------------------
// Visualization & InstancedMesh Management
// ---------------------------------------------------------------------------
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function getLabelColorMap(points) {
  const labels = Array.from(new Set(points.map((p) => String(p.true_label)))).sort();
  const map = new Map();
  labels.forEach((lbl, idx) => {
    map.set(lbl, CLASS_PALETTE[idx % CLASS_PALETTE.length]);
  });
  return map;
}

function clearViz() {
  while (vizGroup.children.length > 0) {
    const child = vizGroup.children[0];
    vizGroup.remove(child);
    if (child.geometry && child !== state.selectionRing?.geometry) {
      // Shared template geometries are kept on state.templates; dispose only dynamic LineSegments geometry
      if (child.isLineSegments) child.geometry.dispose();
    }
    if (child.isLineSegments && child.material) {
      child.material.dispose();
    }
  }
  state.crystalMesh = null;
  state.beaconMesh = null;
  state.arrowMesh = null;
  state.trailLines = null;
  state.selectionRing = null;
  state.crystalPointIds = [];
  state.beaconPointIds = [];
}

function rebuildVisualization(payload) {
  if (!state.templates || !payload || !Array.isArray(payload.points)) return;
  clearViz();

  const points = payload.points;
  state.pointById = new Map(points.map((p) => [p.id, p]));
  if (points.length === 0) return;

  const labelColors = getLabelColorMap(points);
  const count = points.length;

  const crystalMesh = new THREE.InstancedMesh(
    state.templates.crystalGeo,
    state.templates.crystalMat,
    count,
  );
  crystalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  crystalMesh.name = 'instanced_crystals';

  const borderlineIndices = [];
  const arrowEntries = [];

  const dummyColor = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const p = points[i];
    state.crystalPointIds.push(p.id);
    const baseColor = labelColors.get(String(p.true_label)) || CLASS_PALETTE[0];
    const outcomeTint = OUTCOME_COLORS[p.outcome];
    if (p.flipped && outcomeTint) {
      dummyColor.copy(baseColor).lerp(outcomeTint, 0.55);
    } else {
      dummyColor.copy(baseColor);
    }
    crystalMesh.setColorAt(i, dummyColor);

    if (p.is_borderline) {
      borderlineIndices.push(i);
    }
    const dx = p.after.x - p.before.x;
    const dy = p.after.y - p.before.y;
    const dz = p.after.z - p.before.z;
    if (dx * dx + dy * dy + dz * dz > 1e-5) {
      arrowEntries.push(p);
    }
  }
  if (crystalMesh.instanceColor) crystalMesh.instanceColor.needsUpdate = true;
  vizGroup.add(crystalMesh);
  state.crystalMesh = crystalMesh;

  // Borderline beacons
  if (borderlineIndices.length > 0) {
    const beaconMesh = new THREE.InstancedMesh(
      state.templates.beaconGeo,
      state.templates.beaconMat,
      borderlineIndices.length,
    );
    beaconMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    beaconMesh.name = 'instanced_borderline_beacons';
    borderlineIndices.forEach((ptIdx, bi) => {
      const p = points[ptIdx];
      state.beaconPointIds.push(p.id);
      const c = OUTCOME_COLORS[p.outcome] || new THREE.Color('#38bdf8');
      beaconMesh.setColorAt(bi, c);
    });
    if (beaconMesh.instanceColor) beaconMesh.instanceColor.needsUpdate = true;
    vizGroup.add(beaconMesh);
    state.beaconMesh = beaconMesh;
  }

  // Trail arrows (oriented along trajectory via quaternion.setFromUnitVectors(UP, dir))
  if (arrowEntries.length > 0) {
    const arrowMesh = new THREE.InstancedMesh(
      state.templates.arrowGeo,
      state.templates.arrowMat,
      arrowEntries.length,
    );
    arrowMesh.name = 'instanced_trail_arrows';
    const mat4 = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3(1, 1, 1);
    const dir = new THREE.Vector3();

    arrowEntries.forEach((p, ai) => {
      const p0 = new THREE.Vector3(p.before.x, p.before.y, p.before.z);
      const p1 = new THREE.Vector3(p.after.x, p.after.y, p.after.z);
      dir.subVectors(p1, p0).normalize();
      quat.setFromUnitVectors(UP, dir);
      // Place arrowhead slightly before destination crystal so it stays readable
      pos.copy(p1).addScaledVector(dir, -0.19);
      mat4.compose(pos, quat, scl);
      arrowMesh.setMatrixAt(ai, mat4);
      arrowMesh.setColorAt(ai, OUTCOME_COLORS[p.outcome] || new THREE.Color('#e2e8f0'));
    });
    arrowMesh.instanceMatrix.needsUpdate = true;
    if (arrowMesh.instanceColor) arrowMesh.instanceColor.needsUpdate = true;
    vizGroup.add(arrowMesh);
    state.arrowMesh = arrowMesh;
  }

  // LineSegments trajectory trails
  const linePositions = new Float32Array(count * 6);
  const lineColors = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const p = points[i];
    const base = i * 6;
    linePositions[base + 0] = p.before.x;
    linePositions[base + 1] = p.before.y;
    linePositions[base + 2] = p.before.z;
    linePositions[base + 3] = p.after.x;
    linePositions[base + 4] = p.after.y;
    linePositions[base + 5] = p.after.z;

    const c = OUTCOME_COLORS[p.outcome] || new THREE.Color('#64748b');
    lineColors[base + 0] = c.r;
    lineColors[base + 1] = c.g;
    lineColors[base + 2] = c.b;
    lineColors[base + 3] = c.r;
    lineColors[base + 4] = c.g;
    lineColors[base + 5] = c.b;
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
  });
  const trailLines = new THREE.LineSegments(lineGeo, lineMat);
  trailLines.name = 'trajectory_trails';
  vizGroup.add(trailLines);
  state.trailLines = trailLines;

  // Selection ring indicator
  const ringGeo = new THREE.TorusGeometry(0.28, 0.022, 8, 32);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = false;
  vizGroup.add(ring);
  state.selectionRing = ring;

  updatePositionsForT(state.animT);
}

function updatePositionsForT(tRaw) {
  if (!state.payload || !state.crystalMesh) return;
  const t = easeInOutCubic(Math.min(1, Math.max(0, tRaw)));
  const points = state.payload.points;

  const mat4 = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const x = THREE.MathUtils.lerp(p.before.x, p.after.x, t);
    const y = THREE.MathUtils.lerp(p.before.y, p.after.y, t);
    const z = THREE.MathUtils.lerp(p.before.z, p.after.z, t);
    pos.set(x, y, z);

    const k = p.is_borderline ? 1.35 : 1.0;
    scl.set(k, k, k);
    mat4.compose(pos, quat, scl);
    state.crystalMesh.setMatrixAt(i, mat4);
  }
  state.crystalMesh.instanceMatrix.needsUpdate = true;

  if (state.beaconMesh && state.beaconPointIds.length > 0) {
    scl.set(1.15, 1.15, 1.15);
    state.beaconPointIds.forEach((ptId, bi) => {
      const p = state.pointById.get(ptId);
      if (!p) return;
      pos.set(
        THREE.MathUtils.lerp(p.before.x, p.after.x, t),
        THREE.MathUtils.lerp(p.before.y, p.after.y, t),
        THREE.MathUtils.lerp(p.before.z, p.after.z, t),
      );
      mat4.compose(pos, quat, scl);
      state.beaconMesh.setMatrixAt(bi, mat4);
    });
    state.beaconMesh.instanceMatrix.needsUpdate = true;
  }

  if (state.selectionRing && state.selectedPointId) {
    const sel = state.pointById.get(state.selectedPointId);
    if (sel) {
      state.selectionRing.visible = true;
      state.selectionRing.position.set(
        THREE.MathUtils.lerp(sel.before.x, sel.after.x, t),
        THREE.MathUtils.lerp(sel.before.y, sel.after.y, t),
        THREE.MathUtils.lerp(sel.before.z, sel.after.z, t),
      );
    } else {
      state.selectionRing.visible = false;
    }
  }
}

function playTrajectory() {
  state.animT = 0;
  state.isPlaying = true;
  state.animStartTime = performance.now();
  updatePositionsForT(0);
}

// ---------------------------------------------------------------------------
// UI & Panels Wiring
// ---------------------------------------------------------------------------
function updateBadges(payload) {
  const source = String(payload?.source || 'stub').toUpperCase();
  const provider = String(payload?.provider || 'fallback').toUpperCase();
  const model = String(payload?.model || 'stub');
  const encoder = String(payload?.encoder || payload?.metrics?.encoder || 'tfidf').toLowerCase();

  DOM.badgeSource.textContent = `SOURCE: ${source}`;
  DOM.badgeSource.className = 'badge ' + (source === 'LIVE' ? 'live' : 'fallback');

  DOM.badgeProviderModel.textContent = `PROVIDER: ${provider} / ${model}`;
  DOM.badgeProviderModel.className = 'badge';

  DOM.badgeEncoder.textContent =
    encoder === 'minilm' ? 'ENCODER: MINILM-384' : 'ENCODER: TF-IDF FALLBACK';
  DOM.badgeEncoder.className = 'badge encoder';
}

function renderPointInspector(point) {
  if (!point) {
    DOM.pointInspector.innerHTML = 'Click a node in 3D or Top Shifts to inspect.';
    return;
  }
  const badgeColor =
    point.outcome === 'corrected'
      ? '#22c55e'
      : point.outcome === 'regressed'
        ? '#ef4444'
        : '#f59e0b';

  DOM.pointInspector.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong>${escapeHtml(point.id)}</strong>
      <span style="font-size:0.7rem;color:${badgeColor};text-transform:uppercase;">
        ${escapeHtml(point.outcome)}
      </span>
    </div>
    <div style="font-size:0.76rem;color:#cbd5e1;margin-bottom:8px;">${escapeHtml(point.text)}</div>
    <div style="font-family:ui-monospace,monospace;font-size:0.72rem;color:#94a3b8;display:grid;gap:3px;">
      <div>True Label: <b>${escapeHtml(point.true_label)}</b> | Borderline: <b>${point.is_borderline ? 'YES' : 'NO'}</b></div>
      <div>Before: ${escapeHtml(point.before.pred)} (${Number(point.before.conf).toFixed(2)})</div>
      <div>After: ${escapeHtml(point.after.pred)} (${Number(point.after.conf).toFixed(2)})</div>
      <div>Shift Distance: ${Number(point.moved_distance).toFixed(3)} BU</div>
    </div>
  `;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPanelsFallback(payload, onSelectPoint) {
  const m = payload?.metrics || {};
  const accBefore = `${((m.acc_before || 0) * 100).toFixed(1)}%`;
  const accAfter = `${((m.acc_after || 0) * 100).toFixed(1)}%`;
  const netGain = (m.corrected || 0) - (m.regressed || 0);
  const avgDist = Number(m.avg_shift_distance || 0).toFixed(2);

  DOM.metricsBar.innerHTML = `
    <div class="metric-card"><div class="metric-label">Acc Before</div><div class="metric-value">${accBefore}</div></div>
    <div class="metric-card"><div class="metric-label">Acc After</div><div class="metric-value">${accAfter}</div></div>
    <div class="metric-card"><div class="metric-label">Flipped (+ / -)</div><div class="metric-value">${m.flipped_count || 0} (${netGain >= 0 ? '+' : ''}${netGain})</div></div>
    <div class="metric-card"><div class="metric-label">Avg Shift Dist</div><div class="metric-value">${avgDist} BU</div></div>
  `;

  const top = [...(payload?.points || [])]
    .sort((a, b) => (b.moved_distance || 0) - (a.moved_distance || 0))
    .slice(0, 8);

  DOM.topShifts.innerHTML = '';
  for (const pt of top) {
    const el = document.createElement('div');
    el.className = 'shift-item';
    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;font-weight:600;">
        <span>${escapeHtml(pt.id)}</span>
        <span>${Number(pt.moved_distance).toFixed(2)} BU</span>
      </div>
      <div style="font-size:0.72rem;color:#8a98b0;margin-top:2px;">
        ${escapeHtml(pt.before.pred)} -> ${escapeHtml(pt.after.pred)} (${escapeHtml(pt.outcome)})
      </div>
    `;
    el.addEventListener('click', () => onSelectPoint(pt.id));
    DOM.topShifts.appendChild(el);
  }
}

async function applyPayload(payload, autoPlay = true) {
  state.payload = payload;
  updateBadges(payload);
  rebuildVisualization(payload);

  if (!state.panelsModule) {
    try {
      state.panelsModule = await import('./panels.js');
    } catch (_err) {
      state.panelsModule = null;
    }
  }

  if (state.panelsModule && typeof state.panelsModule.renderPanels === 'function') {
    state.panelsModule.renderPanels(payload, selectPoint);
  } else {
    renderPanelsFallback(payload, selectPoint);
  }

  const first = payload?.points?.[0] || null;
  selectPoint(first ? first.id : null);

  if (autoPlay) {
    playTrajectory();
  } else {
    state.animT = 1.0;
    state.isPlaying = false;
    updatePositionsForT(1.0);
  }
}

export function selectPoint(pointId) {
  state.selectedPointId = pointId;
  const pt = pointId ? state.pointById.get(pointId) : null;
  renderPointInspector(pt || null);
  updatePositionsForT(state.animT);
}

// ---------------------------------------------------------------------------
// API & Interactions
// ---------------------------------------------------------------------------
function setLoadingState(loading, message = 'Running shift...') {
  state.isShifting = loading;
  DOM.btnShift.disabled = loading;
  if (loading) {
    DOM.loadingText.textContent = message;
    DOM.elapsedTimer.textContent = '0.0s';
    DOM.loadingIndicator.classList.add('active');
    const started = performance.now();
    if (state.activeTimerId) clearInterval(state.activeTimerId);
    state.activeTimerId = setInterval(() => {
      const secs = (performance.now() - started) / 1000;
      DOM.elapsedTimer.textContent = `${secs.toFixed(1)}s`;
    }, 100);
  } else {
    if (state.activeTimerId) {
      clearInterval(state.activeTimerId);
      state.activeTimerId = null;
    }
    DOM.loadingIndicator.classList.remove('active');
  }
}

function populatePresetFields(presetId) {
  const preset = state.presets.find((p) => p.id === presetId);
  if (!preset) return;
  DOM.promptBefore.value = preset.prompt_before || '';
  DOM.promptAfter.value = preset.prompt_after || '';
  DOM.transformInstruction.value = preset.transform_instruction || '';
}

async function runShift(preferSnapshot = false) {
  if (state.isShifting) return;
  const presetId = DOM.presetSelect.value || null;
  const payloadReq = {
    preset_id: presetId,
    prompt_before: DOM.promptBefore.value,
    prompt_after: DOM.promptAfter.value,
    transform_instruction: DOM.transformInstruction.value,
    prefer_snapshot: Boolean(preferSnapshot),
  };

  setLoadingState(true, preferSnapshot ? 'Loading snapshot...' : 'Running LLM + ML shift...');
  try {
    const resp = await fetch('/api/shift', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadReq),
    });

    if (resp.status === 409) {
      const errData = await resp.json().catch(() => ({}));
      DOM.loadingText.textContent = errData.detail || 'Shift already in progress (409)';
      return;
    }

    if (resp.status === 503) {
      await loadStubFallback('Backend unmerged (503) — showing stub preview.');
      return;
    }

    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.detail || `HTTP ${resp.status}`);
    }

    const data = await resp.json();
    await applyPayload(data, true);
  } catch (err) {
    console.error('[PromptShift] Shift request failed:', err);
    DOM.pointInspector.innerHTML = `<span style="color:#ef4444;">Shift error: ${escapeHtml(err.message)}</span>`;
  } finally {
    setLoadingState(false);
  }
}

async function loadStubFallback(notice) {
  try {
    const resp = await fetch('/stubs/mock_shift.json');
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const stub = await resp.json();
    await applyPayload(stub, true);
    if (notice) {
      DOM.badgeProviderModel.textContent = `${DOM.badgeProviderModel.textContent} (${notice})`;
    }
  } catch (err) {
    console.error('[PromptShift] Could not load /stubs/mock_shift.json:', err);
  }
}

async function bootstrap() {
  await initStage();

  try {
    const resp = await fetch('/api/presets');
    const presets = resp.ok ? await resp.json() : [];
    state.presets = Array.isArray(presets) ? presets : [];
  } catch (_err) {
    state.presets = [];
  }

  DOM.presetSelect.innerHTML = '';
  if (state.presets.length > 0) {
    for (const p of state.presets) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name || p.id;
      DOM.presetSelect.appendChild(opt);
    }
    const customOpt = document.createElement('option');
    customOpt.value = '';
    customOpt.textContent = 'Custom Prompt Pair';
    DOM.presetSelect.appendChild(customOpt);

    DOM.presetSelect.value = state.presets[0].id;
    populatePresetFields(state.presets[0].id);
    await runShift(true);
  } else {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Stub Preview (Waiting for presets.json merge)';
    DOM.presetSelect.appendChild(opt);
    await loadStubFallback('Pre-merge stub');
  }
}

// ---------------------------------------------------------------------------
// DOM & Canvas Event Listeners
// ---------------------------------------------------------------------------
DOM.presetSelect.addEventListener('change', () => {
  if (DOM.presetSelect.value) {
    populatePresetFields(DOM.presetSelect.value);
  }
});

DOM.btnShift.addEventListener('click', () => runShift(false));

DOM.btnViewBefore.addEventListener('click', () => {
  state.isPlaying = false;
  state.animT = 0.0;
  updatePositionsForT(0.0);
});

DOM.btnViewAfter.addEventListener('click', () => {
  state.isPlaying = false;
  state.animT = 1.0;
  updatePositionsForT(1.0);
});

DOM.btnReplayAnim.addEventListener('click', () => playTrajectory());

// Raycast selection on click without interfering with OrbitControls dragging
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = null;

DOM.canvas.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

DOM.canvas.addEventListener('pointerup', (e) => {
  if (!pointerDownPos || !state.crystalMesh) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  pointerDownPos = null;
  if (dist > 6) return;

  const rect = DOM.canvas.getBoundingClientRect();
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(state.crystalMesh, false);
  if (hits.length > 0 && hits[0].instanceId !== undefined) {
    const ptId = state.crystalPointIds[hits[0].instanceId];
    if (ptId) selectPoint(ptId);
  }
});

// ---------------------------------------------------------------------------
// Render Loop
// ---------------------------------------------------------------------------
function animate(now) {
  requestAnimationFrame(animate);
  if (state.isPlaying) {
    const elapsed = now - state.animStartTime;
    const rawT = Math.min(1.0, elapsed / ANIM_DURATION_MS);
    state.animT = rawT;
    updatePositionsForT(rawT);
    if (rawT >= 1.0) {
      state.isPlaying = false;
    }
  }
  controls.update();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
bootstrap();
