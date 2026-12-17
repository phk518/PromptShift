import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const UP = new THREE.Vector3(0, 1, 0);
const ANIM_DURATION_MS = 1400;
const _projVec = new THREE.Vector3();

const DOM = {
  canvas: document.getElementById('stage-canvas'),
  stageLandmarks: document.getElementById('stage-landmarks'),
  stageLegend: document.getElementById('stage-legend'),
  stageStatePill: document.getElementById('stage-state-pill'),
  nodeTooltip: document.getElementById('node-tooltip'),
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
  shiftScrubber: document.getElementById('shift-scrubber'),
  scrubberPct: document.getElementById('scrubber-pct'),
  btnResetCam: document.getElementById('btn-reset-cam'),
  btnColorMode: document.getElementById('btn-color-mode'),
  btnFocusMode: document.getElementById('btn-focus-mode'),
};

const OUTCOME_COLORS = {
  corrected: new THREE.Color('#22c55e'),
  regressed: new THREE.Color('#ef4444'),
  unchanged_correct: new THREE.Color('#475569'),
  unchanged_wrong: new THREE.Color('#f59e0b'),
};

const OUTCOME_META = {
  corrected: { hex: '#22c55e', label: 'FIXED (GOOD)', short: 'Fixed (Good)' },
  regressed: { hex: '#ef4444', label: 'BROKE (BAD)', short: 'Broke (Bad)' },
  unchanged_wrong: { hex: '#f59e0b', label: 'STILL WRONG', short: 'Still Wrong' },
  unchanged_correct: { hex: '#64748b', label: 'STILL RIGHT', short: 'Still Right' },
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
  colorMode: 'outcome',
  focusChangesOnly: true,
  isOrbitDragging: false,
  cameraTargetGoal: null,
  landmarks: [],
  panelsModule: null,
  templates: null,
  crystalMesh: null,
  beaconMesh: null,
  arrowMesh: null,
  trailLines: null,
  selectedTrailLine: null,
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
      if (child.isLineSegments || child.isLine) child.geometry.dispose();
    }
    if ((child.isLineSegments || child.isLine) && child.material) {
      child.material.dispose();
    }
  }
  if (DOM.stageLandmarks) DOM.stageLandmarks.innerHTML = '';
  state.landmarks = [];
  state.crystalMesh = null;
  state.beaconMesh = null;
  state.arrowMesh = null;
  state.trailLines = null;
  state.selectedTrailLine = null;
  state.selectionRing = null;
  state.crystalPointIds = [];
  state.beaconPointIds = [];
}

function buildCategoryLandmarks(points, labelColors) {
  if (!DOM.stageLandmarks) return;
  DOM.stageLandmarks.innerHTML = '';
  state.landmarks = [];

  const accum = new Map();
  for (const p of points) {
    const lbl = String(p.true_label || '');
    if (!lbl) continue;
    let entry = accum.get(lbl);
    if (!entry) {
      entry = {
        n: 0,
        bx: 0, by: 0, bz: 0,
        ax: 0, ay: 0, az: 0,
      };
      accum.set(lbl, entry);
    }
    entry.n += 1;
    entry.bx += Number(p.before?.x || 0);
    entry.by += Number(p.before?.y || 0);
    entry.bz += Number(p.before?.z || 0);
    entry.ax += Number(p.after?.x || 0);
    entry.ay += Number(p.after?.y || 0);
    entry.az += Number(p.after?.z || 0);
  }

  for (const [lbl, entry] of accum.entries()) {
    if (entry.n === 0) continue;
    const inv = 1 / entry.n;
    const col = labelColors.get(lbl) || CLASS_PALETTE[0];
    const el = document.createElement('div');
    el.className = 'landmark-pill';
    el.innerHTML = `<span class="landmark-dot" style="background:#${col.getHexString()};"></span><span>${escapeHtml(lbl.replace(/_/g, ' '))}</span>`;
    DOM.stageLandmarks.appendChild(el);

    const beforeVec = new THREE.Vector3(entry.bx * inv, entry.by * inv + 0.42, entry.bz * inv);
    const afterVec = new THREE.Vector3(entry.ax * inv, entry.ay * inv + 0.42, entry.az * inv);
    state.landmarks.push({
      label: lbl,
      el,
      beforeVec,
      afterVec,
      worldVec: afterVec.clone(),
      lastX: -9999,
      lastY: -9999,
      visible: false,
    });
  }
}

function projectLandmarks() {
  if (!DOM.stageLandmarks || state.landmarks.length === 0) return;
  const w = DOM.canvas.clientWidth;
  const h = DOM.canvas.clientHeight;
  if (!w || !h) return;

  for (const lm of state.landmarks) {
    _projVec.copy(lm.worldVec).project(camera);
    if (_projVec.z > 1 || _projVec.z < -1) {
      if (lm.visible) {
        lm.el.style.display = 'none';
        lm.visible = false;
      }
      continue;
    }
    const sx = (_projVec.x * 0.5 + 0.5) * w;
    const sy = (-_projVec.y * 0.5 + 0.5) * h;
    if (!lm.visible) {
      lm.el.style.display = 'inline-flex';
      lm.visible = true;
    }
    if (Math.abs(sx - lm.lastX) > 0.25 || Math.abs(sy - lm.lastY) > 0.25) {
      lm.lastX = sx;
      lm.lastY = sy;
      lm.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }
}

function hideNodeTooltip() {
  if (DOM.nodeTooltip) DOM.nodeTooltip.style.display = 'none';
  if (DOM.canvas && !state.isOrbitDragging) DOM.canvas.style.cursor = 'grab';
}

function updateSelectedTrailSpotlight(point) {
  const line = state.selectedTrailLine;
  if (!line) return;
  if (!point) {
    line.visible = false;
    return;
  }
  const attr = line.geometry.getAttribute('position');
  attr.setXYZ(0, point.before.x, point.before.y, point.before.z);
  attr.setXYZ(1, point.after.x, point.after.y, point.after.z);
  attr.needsUpdate = true;
  line.visible = true;
}

function renderStageLegend(points, labelColors) {
  if (!DOM.stageLegend) return;
  const counts = { corrected: 0, regressed: 0, unchanged_wrong: 0, unchanged_correct: 0 };
  for (const p of points) {
    if (Object.prototype.hasOwnProperty.call(counts, p.outcome)) counts[p.outcome] += 1;
  }

  let rowsHtml = '';
  if (state.colorMode === 'outcome') {
    rowsHtml = ['corrected', 'regressed', 'unchanged_wrong', 'unchanged_correct']
      .map((key) => {
        const meta = OUTCOME_META[key];
        return `<div class="legend-row">
          <span class="legend-dot" style="background:${meta.hex};"></span>
          <span>${meta.short}</span>
          <span class="legend-sub">${counts[key]}</span>
        </div>`;
      })
      .join('');
  } else {
    rowsHtml = Array.from(labelColors.entries())
      .map(([lbl, col]) => `<div class="legend-row">
        <span class="legend-dot" style="background:#${col.getHexString()};"></span>
        <span>${escapeHtml(lbl)}</span>
      </div>`)
      .join('');
    rowsHtml += `<div class="legend-row" style="margin-top:4px;border-top:1px solid var(--border);padding-top:4px;">
      <span class="legend-dot" style="background:#22c55e;"></span>
      <span>Green arrow = Fixed</span>
    </div>
    <div class="legend-row">
      <span class="legend-dot" style="background:#ef4444;"></span>
      <span>Red arrow = Broke</span>
    </div>`;
  }

  DOM.stageLegend.innerHTML = `
    <div class="legend-title">${state.colorMode === 'outcome' ? 'Outcome Guide' : 'Category Guide'}</div>
    ${rowsHtml}
    <div class="legend-row" style="margin-top:4px;border-top:1px solid var(--border);padding-top:4px;color:var(--muted);font-size:0.69rem;">
      <span class="legend-ring"></span><span>Ring: Borderline</span>
      <span class="legend-ring" style="border-color:#facc15;margin-left:6px;"></span><span>Selected</span>
    </div>
  `;
}

function updateViewHud() {
  const pct = Math.round(Math.min(1, Math.max(0, state.animT)) * 100);
  if (DOM.shiftScrubber) DOM.shiftScrubber.value = String(pct);
  if (DOM.scrubberPct) DOM.scrubberPct.textContent = `${pct}%`;

  if (DOM.btnViewBefore && DOM.btnViewAfter) {
    DOM.btnViewBefore.classList.toggle('active', !state.isPlaying && state.animT < 0.5);
    DOM.btnViewAfter.classList.toggle('active', !state.isPlaying && state.animT >= 0.5);
  }
  if (DOM.stageStatePill) {
    if (state.isPlaying) {
      DOM.stageStatePill.textContent = `ANIMATING (${pct}%)`;
    } else if (pct === 0) {
      DOM.stageStatePill.textContent = 'VIEWING: BEFORE';
    } else if (pct === 100) {
      DOM.stageStatePill.textContent = 'VIEWING: AFTER';
    } else {
      DOM.stageStatePill.textContent = `SHIFT PROGRESS: ${pct}%`;
    }
  }
  if (DOM.btnColorMode) {
    const isOutcome = state.colorMode === 'outcome';
    DOM.btnColorMode.textContent = isOutcome ? 'Color: Good vs Bad' : 'Color: Category';
    DOM.btnColorMode.classList.toggle('active', isOutcome);
  }
  if (DOM.btnFocusMode) {
    DOM.btnFocusMode.textContent = state.focusChangesOnly
      ? 'Focus: Changes & Errors'
      : 'Show: All 60 Trails';
    DOM.btnFocusMode.classList.toggle('active', state.focusChangesOnly);
  }
}

function rebuildVisualization(payload) {
  if (!state.templates || !payload || !Array.isArray(payload.points)) return;
  clearViz();

  const points = payload.points;
  state.pointById = new Map(points.map((p) => [p.id, p]));
  if (points.length === 0) return;

  const labelColors = getLabelColorMap(points);
  renderStageLegend(points, labelColors);
  updateViewHud();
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
  const trailPoints = [];

  for (let i = 0; i < count; i++) {
    const p = points[i];
    state.crystalPointIds.push(p.id);
    const nodeColor =
      state.colorMode === 'outcome'
        ? OUTCOME_COLORS[p.outcome] || OUTCOME_COLORS.unchanged_correct
        : labelColors.get(String(p.true_label)) || CLASS_PALETTE[0];
    crystalMesh.setColorAt(i, nodeColor);

    const includeTrail = !state.focusChangesOnly || p.outcome !== 'unchanged_correct';
    if (p.is_borderline && includeTrail) {
      borderlineIndices.push(i);
    }

    if (includeTrail) {
      trailPoints.push(p);
      const dx = p.after.x - p.before.x;
      const dy = p.after.y - p.before.y;
      const dz = p.after.z - p.before.z;
      if (dx * dx + dy * dy + dz * dz > 1e-5) {
        arrowEntries.push(p);
      }
    }
  }
  if (crystalMesh.instanceColor) crystalMesh.instanceColor.needsUpdate = true;
  vizGroup.add(crystalMesh);
  state.crystalMesh = crystalMesh;

  // Borderline beacons (shown for highlighted nodes, or all borderline in Show All mode)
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
      pos.copy(p1).addScaledVector(dir, -0.2);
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
  if (trailPoints.length > 0) {
    const linePositions = new Float32Array(trailPoints.length * 6);
    const lineColors = new Float32Array(trailPoints.length * 6);
    for (let i = 0; i < trailPoints.length; i++) {
      const p = trailPoints[i];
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
      opacity: state.focusChangesOnly ? 0.85 : 0.45,
    });
    const trailLines = new THREE.LineSegments(lineGeo, lineMat);
    trailLines.name = 'trajectory_trails';
    vizGroup.add(trailLines);
    state.trailLines = trailLines;
  }

  // Selected trajectory spotlight line (updated in-place without reallocating)
  const selLineGeo = new THREE.BufferGeometry();
  selLineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const selLineMat = new THREE.LineBasicMaterial({
    color: 0xfacc15,
    transparent: true,
    opacity: 0.98,
  });
  const selLine = new THREE.Line(selLineGeo, selLineMat);
  selLine.renderOrder = 2;
  selLine.visible = false;
  selLine.name = 'selected_trajectory_spotlight';
  vizGroup.add(selLine);
  state.selectedTrailLine = selLine;

  // Selection ring indicator
  const ringGeo = new THREE.TorusGeometry(0.28, 0.024, 8, 32);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.visible = false;
  vizGroup.add(ring);
  state.selectionRing = ring;

  buildCategoryLandmarks(points, labelColors);
  updateSelectedTrailSpotlight(state.selectedPointId ? state.pointById.get(state.selectedPointId) : null);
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

    let k = p.is_borderline ? 1.35 : 1.0;
    if (state.focusChangesOnly) {
      k = p.outcome === 'unchanged_correct' ? 0.52 : p.is_borderline ? 1.5 : 1.25;
    }
    scl.set(k, k, k);
    mat4.compose(pos, quat, scl);
    state.crystalMesh.setMatrixAt(i, mat4);
  }
  state.crystalMesh.instanceMatrix.needsUpdate = true;

  if (state.beaconMesh && state.beaconPointIds.length > 0) {
    scl.set(1.2, 1.2, 1.2);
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

  for (const lm of state.landmarks) {
    lm.worldVec.lerpVectors(lm.beforeVec, lm.afterVec, t);
  }
}

function playTrajectory() {
  state.animT = 0;
  state.isPlaying = true;
  state.animStartTime = performance.now();
  updateViewHud();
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
  const meta = OUTCOME_META[point.outcome] || { hex: '#94a3b8', label: String(point.outcome || '') };
  const beforeOk = point.before.pred === point.true_label;
  const afterOk = point.after.pred === point.true_label;
  const beforeText = typeof point.before_text === 'string' ? point.before_text.trim() : '';
  const afterText = typeof point.after_text === 'string' ? point.after_text.trim() : '';
  const rewriteBlock =
    beforeText && afterText
      ? `<div class="rewrite-diff">
          <div class="rewrite-row"><span class="rewrite-tag">LLM Before</span>${escapeHtml(beforeText)}</div>
          <div class="rewrite-row after"><span class="rewrite-tag">LLM After</span>${escapeHtml(afterText)}</div>
        </div>`
      : '';

  DOM.pointInspector.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <strong>${escapeHtml(point.id)}</strong>
      <span style="font-size:0.7rem;font-weight:700;color:${meta.hex};text-transform:uppercase;">
        ${escapeHtml(meta.label)}
      </span>
    </div>
    <div style="font-size:0.76rem;color:#cbd5e1;margin-bottom:8px;">${escapeHtml(point.text)}</div>
    <div style="font-family:ui-monospace,monospace;font-size:0.72rem;color:#94a3b8;display:grid;gap:3px;">
      <div>True Label: <b style="color:#e6ecf5;">${escapeHtml(point.true_label)}</b> | Borderline: <b>${point.is_borderline ? 'YES' : 'NO'}</b></div>
      <div>Before: <span style="color:${beforeOk ? '#22c55e' : '#ef4444'};">${escapeHtml(point.before.pred)} (${beforeOk ? 'right' : 'wrong'}, ${Number(point.before.conf).toFixed(2)})</span></div>
      <div>After: <span style="color:${afterOk ? '#22c55e' : '#ef4444'};">${escapeHtml(point.after.pred)} (${afterOk ? 'right' : 'wrong'}, ${Number(point.after.conf).toFixed(2)})</span></div>
      <div>Shift Distance: ${Number(point.moved_distance).toFixed(3)} BU</div>
    </div>
    ${rewriteBlock}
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
  selectPoint(first ? first.id : null, false);

  if (autoPlay) {
    playTrajectory();
  } else {
    state.animT = 1.0;
    state.isPlaying = false;
    updateViewHud();
    updatePositionsForT(1.0);
  }
}

export function selectPoint(pointId, focusCamera = true) {
  state.selectedPointId = pointId;
  const pt = pointId ? state.pointById.get(pointId) : null;
  renderPointInspector(pt || null);
  updateSelectedTrailSpotlight(pt || null);
  if (focusCamera && pt) {
    state.cameraTargetGoal = new THREE.Vector3(
      (pt.before.x + pt.after.x) * 0.5,
      (pt.before.y + pt.after.y) * 0.5,
      (pt.before.z + pt.after.z) * 0.5,
    );
  }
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
  updateViewHud();
  updatePositionsForT(0.0);
});

DOM.btnViewAfter.addEventListener('click', () => {
  state.isPlaying = false;
  state.animT = 1.0;
  updateViewHud();
  updatePositionsForT(1.0);
});

DOM.btnReplayAnim.addEventListener('click', () => playTrajectory());

DOM.shiftScrubber?.addEventListener('input', (e) => {
  const pct = Number(e.target.value);
  if (!Number.isFinite(pct)) return;
  state.isPlaying = false;
  state.animT = Math.min(1, Math.max(0, pct / 100));
  updateViewHud();
  updatePositionsForT(state.animT);
});

DOM.btnResetCam?.addEventListener('click', () => {
  state.cameraTargetGoal = null;
  camera.position.set(6.6, 4.9, 7.4);
  controls.target.set(0, 0, 0);
  controls.update();
});

DOM.btnColorMode?.addEventListener('click', () => {
  state.colorMode = state.colorMode === 'outcome' ? 'category' : 'outcome';
  if (state.payload) rebuildVisualization(state.payload);
  else updateViewHud();
});

DOM.btnFocusMode?.addEventListener('click', () => {
  state.focusChangesOnly = !state.focusChangesOnly;
  if (state.payload) rebuildVisualization(state.payload);
  else updateViewHud();
});

// Raycast selection & lightweight hover tooltip (skip while orbiting/dragging)
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = null;
let lastHoverRayMs = 0;

controls.addEventListener('start', () => {
  state.isOrbitDragging = true;
  state.cameraTargetGoal = null;
  hideNodeTooltip();
});

controls.addEventListener('end', () => {
  state.isOrbitDragging = false;
});

DOM.canvas.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
  hideNodeTooltip();
});

DOM.canvas.addEventListener('pointerleave', () => {
  hideNodeTooltip();
});

DOM.canvas.addEventListener('pointermove', (e) => {
  if (state.isOrbitDragging || state.isPlaying || e.buttons !== 0 || pointerDownPos || !state.crystalMesh || !DOM.nodeTooltip) {
    hideNodeTooltip();
    return;
  }
  const now = performance.now();
  if (now - lastHoverRayMs < 28) return;
  lastHoverRayMs = now;

  const rect = DOM.canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObject(state.crystalMesh, false);
  if (hits.length > 0 && hits[0].instanceId !== undefined) {
    const ptId = state.crystalPointIds[hits[0].instanceId];
    const pt = ptId ? state.pointById.get(ptId) : null;
    if (pt) {
      const meta = OUTCOME_META[pt.outcome] || { hex: '#94a3b8', short: String(pt.outcome || '') };
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const tipLeft = Math.min(Math.max(localX + 14, 12), Math.max(12, rect.width - 250));
      const tipTop = Math.min(Math.max(localY - 12, 12), Math.max(12, rect.height - 64));

      DOM.nodeTooltip.innerHTML = `
        <div style="display:flex;gap:8px;align-items:center;font-weight:700;">
          <span>${escapeHtml(pt.id)}</span>
          <span style="color:${meta.hex};">${escapeHtml(meta.short)}</span>
          <span style="color:#94a3b8;margin-left:auto;">Δ ${Number(pt.moved_distance).toFixed(2)} BU</span>
        </div>
        <div style="color:#cbd5e1;margin-top:2px;font-family:ui-monospace,monospace;">
          ${escapeHtml(pt.before.pred)} -&gt; ${escapeHtml(pt.after.pred)} (true: ${escapeHtml(pt.true_label)})
        </div>
      `;
      DOM.nodeTooltip.style.transform = `translate3d(${tipLeft.toFixed(0)}px, ${tipTop.toFixed(0)}px, 0)`;
      DOM.nodeTooltip.style.display = 'block';
      DOM.canvas.style.cursor = 'pointer';
      return;
    }
  }
  hideNodeTooltip();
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
    if (ptId) selectPoint(ptId, true);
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
    updateViewHud();
    if (rawT >= 1.0) {
      state.isPlaying = false;
      updateViewHud();
    }
  }
  if (state.cameraTargetGoal) {
    controls.target.lerp(state.cameraTargetGoal, 0.14);
    if (controls.target.distanceToSquared(state.cameraTargetGoal) < 0.0004) {
      controls.target.copy(state.cameraTargetGoal);
      state.cameraTargetGoal = null;
    }
  }
  controls.update();
  projectLandmarks();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
bootstrap();
