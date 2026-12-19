// PRESS — 300-tonne H-frame hydraulic press / materials-testing station.
//
// "Hydraulic Press Channel" energy, physically grounded:
//  • Machine model: constant-power pump drives the oil column; the frame + oil act as a
//    spring K_m in series with the specimen, so load BUILDS (needle climbing, creaks)
//    before anything visible happens — and a brittle sample releases that stored energy.
//      F = K_eff (d_pump − d_contact),  K_eff = (1/K_m + 1/k_s)⁻¹,  k_s = E·A/H
//    Plastic flow solved implicitly (Newton) so F never exceeds the specimen's flow load:
//      F_y = σ_flow(ε, T, ε̇) · (V/H) · (1 + 2μR/(3H))    (Siebel friction hill)
//  • Specimens: cylinder Ø40×50, cube 40, ball Ø40 → volume-conserving barrel/flatten
//    (src/sim/press-sample.js); Charpy-notched bar in 3-point bend (plastic hinge, crack
//    tip opening, LEFM snap: K_I = Yσ√(πa) ≥ K_IC).
//  • Constitutive model, DBTT, cryo embrittlement, Johnson–Cook softening, adiabatic
//    heating: src/sim/press-physics.js (research 02 §5, 04 §1).
//  • Brittle failure: impact-centred Voronoi plane-clipping into convex shards, energy
//    from stored elastic strain energy U = F²/(2k_s) (= σ²V/2E) → shard velocities,
//    rigid bodies with tumbling contacts, slow-mo, hit-stop, flash, crack + tinkle audio.
import * as THREE from 'three';
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
import { METALS } from '../core/metals.js';
import { createHotMetalMaterial } from '../core/hotmetal.js';
import { blackbodyChroma, heatName } from '../core/blackbody.js';
import { tempColorCss } from '../ui/hud.js';
import { PressMaterial, heatedTemp } from '../sim/press-physics.js';
import { buildPressProps, PRESS_DIM } from '../sim/press-props.js';
import { ProfileSolid, NotchedBar, CrackMap } from '../sim/press-sample.js';
import { voronoiCells, clipFaces, facesToBody, Body, stepBodies, ShardBatch, createFractureMaterial } from '../sim/press-fracture.js';

const D = PRESS_DIM;
const K_MACHINE = 1.9e8;     // N/m — frame (≈3 GN/m) in series with a 0.3 m oil column (B = 1.5 GPa)
const P_PUMP = 11000;        // W — constant-power pump: v ≤ P/F (slows under load)
const V_RETRACT = 0.045;     // m/s
const V_RAPID = 0.04;        // m/s rapid approach before contact
const SHAPES = {
  cyl: { label: 'Cylinder', R: 0.02, H: 0.05 },
  cube: { label: 'Cube', R: 0.02, H: 0.04 },
  ball: { label: 'Ball', R: 0.02, H: 0.04 },
  bar: { label: 'Notched bar' },
};
const TEMP_LABEL = { room: 'Room 20 °C', hot: 'Heated', cryo: 'Cryo −196 °C' };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function makeSampleMaterial(metal, crackTex) {
  const mat = createHotMetalMaterial(metal);
  mat.envMapIntensity = 0.62;
  mat.userData.uniforms.uGlowGain.value *= 0.45; // specimen sits ~0.4 m from the lens
  const ext = { uCrack: { value: crackTex }, uFrost: { value: 0 }, uCrackGlow: { value: 1 } };
  mat.userData.ext = ext;
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    base(sh, r);
    Object.assign(sh.uniforms, ext);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPUv = uv;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPUv;\nuniform sampler2D uCrack;\nuniform float uFrost, uCrackGlow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float fwCrk = texture2D(uCrack, vPUv).r;
float fwFrost = clamp(uFrost * 1.5 - 0.5 + 0.7 * (fw_noise(vObjPos * 1400.0) - 0.5) + 0.3 * uFrost * fw_noise(vObjPos * 260.0), 0.0, 1.0);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.97), fwFrost * 0.92);
diffuseColor.rgb *= 1.0 - 0.93 * fwCrk;`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.62 + 0.3 * fw_noise(vObjPos * 2000.0), fwFrost);
roughnessFactor = mix(roughnessFactor, 0.95, fwCrk);`)
      .replace('#include <normal_fragment_begin>', `metalnessFactor = mix(metalnessFactor, 0.0, fwFrost);
#include <normal_fragment_begin>`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
totalEmissiveRadiance += fw_blackbody(vHeat.x + 70.0) * fwCrk * uCrackGlow * 2.0;
totalEmissiveRadiance *= 1.0 - 0.6 * fwFrost;`);
  };
  mat.customProgramCacheKey = () => 'fw-hotmetal-press';
  return mat;
}

export class PressStation extends Station {
  constructor(ctx) {
    super(ctx, { id: 'press', name: 'Press', x: STATIONS_X.press, icon: '🗜️' });
    this.metalId = 'copper';
    this.shape = 'cyl';
    this.tempMode = 'room';
    this.speed = 8;          // mm/s pressing speed
    this.shieldOn = true;
    this.driving = false; this.holdT = 0; this.precise = false;
    this.slowT = 0;
    this.matCache = {};
    this.bodies = [];
    this.curve = new Float32Array(4000); this.nCurve = 0;
    this._v = new THREE.Vector3(); this._c = new THREE.Color();
    this.timeAcc = 0;
  }

  // ------------------------------------------------------------------ build
  build() {
    const g = this.group;
    this.props = buildPressProps(g);
    this.crackMap = new CrackMap();
    this.blankTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.blankTex.needsUpdate = true;
    // specimens
    this.sampleRoot = new THREE.Group(); this.sampleRoot.position.y = D.bedTop; g.add(this.sampleRoot);
    this.solids = {};
    for (const k of ['cyl', 'cube', 'ball']) {
      const s = new ProfileSolid(k, SHAPES[k].R, SHAPES[k].H);
      const mesh = new THREE.Mesh(s.geo, null);
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false;
      if (k === 'cube') mesh.rotation.y = 0.55;
      this.sampleRoot.add(mesh);
      this.solids[k] = { s, mesh };
    }
    this.bar = new NotchedBar();
    this.barMeshes = this.bar.halves.map((hf) => {
      const m = new THREE.Mesh(hf.geo, []); m.castShadow = true; m.receiveShadow = true; m.visible = false;
      this.sampleRoot.add(m); return m;
    });
    // fragments: placeholder materials, swapped per metal
    this.shards = new ShardBatch(g, new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial());
    // lights (≤3, no shadows; intensity only)
    this.glowLight = new THREE.PointLight(0xff7030, 0, 1.8, 2);
    this.glowLight.position.set(0.05, D.bedTop + 0.04, 0.3);
    this.furnaceLight = new THREE.PointLight(0xff6020, 0, 1.4, 2);
    this.furnaceLight.position.copy(this.props.bench.furnace);
    // narrow "photo" spot on the specimen (no shadows)
    this.fillLight = new THREE.SpotLight(0xfff1e2, 0, 2.6, 0.13, 0.6, 2);
    this.fillLight.position.set(-0.32, 1.3, 0.62);
    this.fillLight.target.position.set(0, D.bedTop + 0.03, 0);
    g.add(this.glowLight, this.furnaceLight, this.fillLight, this.fillLight.target);
    this.studioEnv = this._studioEnv();
    // a tray of spare blanks on the bench (one instanced draw)
    const ids = ['copper', 'brass', 'aluminum', 'mild', 'castiron', 'titanium', 'tungsten', 'stainless', 'lead'];
    const im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 24), new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3 }), ids.length);
    const m4 = new THREE.Matrix4();
    ids.forEach((id, i) => {
      m4.makeTranslation((i % 3) * 0.055, 0.025, Math.floor(i / 3) * 0.055 - 0.06);
      im.setMatrixAt(i, m4);
      const f = METALS[id].pbr.f0; im.setColorAt(i, this._c.setRGB(f[0], f[1], f[2]));
    });
    im.castShadow = true;
    this.props.tray.add(im);
    this.mat = new PressMaterial(this.metalId);
    this.newSample();
    this._needle = { a: 0, v: 0, peak: 0 };
    this.idle(0, 0);
  }

  /** Pre-filtered "product shot" studio environment so specimens and fracture faces have
   *  bright softboxes to reflect (the shop env is dark at specimen height). */
  _studioEnv() {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.BoxGeometry(12, 8, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3a3530).multiplyScalar(0.75), side: THREE.BackSide })));
    const panel = (w, h, c, k, p, look) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...p); m.lookAt(0, 0, 0); env.add(m);
    };
    panel(4.5, 2.6, 0xfff4e6, 2.2, [0.8, 1.2, 3.5]);     // key softbox behind the operator
    panel(0.8, 5, 0xdfe9ff, 3.5, [-3.5, 0.6, 0.8]);      // cool strip left
    panel(0.8, 5, 0xffe2c0, 3.0, [3.5, 0.4, -0.6]);      // warm strip right
    panel(6, 4, 0xffffff, 1.3, [0, 3.8, 0]);             // overhead
    panel(10, 10, 0x4a3a30, 0.6, [0, -3.5, 0]);              // floor bounce
    panel(2, 1, 0xff7a30, 1.2, [-1.5, 0.3, -3.5]);       // forge glow far away
    const pm = new THREE.PMREMGenerator(this.ctx.engine.renderer);
    const rt = pm.fromScene(env, 0.03);
    pm.dispose();
    return rt.texture;
  }

  _materials(id) {
    if (this.matCache[id]) return this.matCache[id];
    const m = METALS[id];
    const c = {
      sample: makeSampleMaterial(m, this.crackMap.tex),
      outer: makeSampleMaterial(m, this.blankTex),
      frac: [createFractureMaterial(m, 0, 1100), createFractureMaterial(m, 1, 700), createFractureMaterial(m, 2, 1300)],
    };
    for (const mm of [c.sample, c.outer, ...c.frac]) mm.envMap = this.studioEnv;
    this.ctx.hotMaterials.add(c.sample); this.ctx.hotMaterials.add(c.outer);
    this.matCache[id] = c;
    return c;
  }

  // ------------------------------------------------------------------ sample lifecycle
  get isBar() { return this.shape === 'bar'; }
  get toolLen() { return this.isBar ? D.strikerLen : 0; }

  newSample() {
    const m = METALS[this.metalId];
    this.mat = new PressMaterial(this.metalId);
    this.mat.newSample();
    const T0 = this.tempMode === 'hot' ? heatedTemp(m) : this.tempMode === 'cryo' ? -196 : 20;
    const mats = this._materials(this.metalId);
    this.crackMap.clear();
    for (const k in this.solids) {
      const o = this.solids[k];
      o.mesh.visible = k === this.shape;
      o.mesh.material = mats.sample;
      if (k === this.shape) { o.s.ph = [Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28]; o.s.reset(); }
    }
    for (const bm of this.barMeshes) { bm.visible = this.isBar; bm.material = [mats.sample, mats.frac[this.mat.lookAt(T0) === 'crystalline' ? 0 : this.mat.lookAt(T0) === 'graphitic' ? 2 : 1]]; }
    this.props.striker.visible = this.isBar;
    this.props.supports.visible = this.isBar;
    this.shards.clear(); this.bodies = [];
    const hotSteel = !!(m.spark && m.forge) && T0 > 600;
    this.st = {
      q: 0, F: 0, dp: 0, dr: 0, rate: 0, vcmd: 0, intact: true, retract: false, stalled: false,
      T: T0, T0, chill: 0, contactT: 0, Tmax: T0, frost: this.tempMode === 'cryo' ? 0.3 : 0,
      scale: hotSteel ? 0.55 : 0, polish: this.isBar ? 0.12 : 0.2,
      crack: 0, crackOpen: 0, crackStarted: false, alphaS: 0, barCrack: 0,
      peakF: 0, peakStress: 0, measYield: null, maxRed: 0, broke: null, fracF: 0, fracV: 0,
      shardCount: 0, maxShardV: 0, energy: 0, finishAt: -1, done: false, hissed: false, stallHiss: 0,
      creak: 0, ping: 0, flake: 0, lastE: 0, lastS: 0, contactSince: -1, everContact: false,
    };
    this.brittle = this.mat.isBrittle(T0);
    if (!this.isBar) {
      const s = this.solids[this.shape].s;
      const asp = 2 * Math.PI * s.R0 / s.H0;
      if (this.brittle) this.crackMap.generate('split', 6 + Math.floor(Math.random() * 3), asp);
      else this.crackMap.generate(this.shape === 'ball' ? 'rim' : 'shear', this.shape === 'ball' ? 7 : 5, asp);
    }
    this.nCurve = 0;
    this._hc0 = this.isBar ? this.bar.configure(0, 0, 0, D.supportSpan / 2, D.supportTop, 0.01) : 0;
    this.home = this.isBar ? D.supportTop + this.bar.h + 0.03 + D.strikerLen : 0.10;
    if (this.homeVis == null) this.homeVis = this.home;
    this.dirty = true;
    this._needle && (this._needle.peak = 0);
    this._refreshPanel();
    if (this.active && this.tempMode === 'cryo') this.ctx.audio.hiss({ dur: 1.6, vol: 0.25, freq: 2600, bubbles: 0.5 });
    if (this.active && this.tempMode === 'hot') this.ctx.audio.hiss({ dur: 0.5, vol: 0.08, freq: 1800 });
  }

  // ------------------------------------------------------------------ geometry functions
  /** Specimen contact height above the bed as a function of plastic progress q. */
  Hc(q) {
    if (!this.isBar) return SHAPES[this.shape].H * Math.exp(-q);
    const st = this.st, { aP, aC } = this._split(q);
    return this.bar.configure(aP, aC, st.barCrack, D.supportSpan / 2, D.supportTop, 0.01);
  }
  _split(q) {
    const st = this.st;
    const aC = st.crackStarted ? Math.max(0, q - st.alphaS) * Math.min(1, 0.35 + st.barCrack) : 0;
    return { aP: q - aC, aC };
  }
  _barrel(q) {
    const hot = this.mat.hotness(this.st.T);
    const mu = 0.12 + 0.2 * hot;
    return Math.min(0.45, (0.1 + 0.5 * mu) * (1 - Math.exp(-1.6 * q)) * (1 + 0.8 * hot + this.st.chill * 0.6));
  }
  /** Mean load-bearing area (m²) for compression shapes. */
  _area(q) {
    const sh = SHAPES[this.shape];
    const H = sh.H * Math.exp(-q);
    if (this.shape === 'ball') {
      const R0 = sh.R, V0 = 4 / 3 * Math.PI * R0 ** 3;
      const k = Math.min(1, Math.pow(H / sh.H, 1.6));
      const Req = Math.sqrt(V0 / (Math.PI * H * (1 - k / 3)));
      const a = Req * Math.sqrt(Math.max(0, 1 - k));
      return Math.PI * a * a * (1 + 1.8 * Math.exp(-3 * a / R0)) + Math.PI * (0.06 * R0) ** 2;
    }
    const s = this.solids[this.shape].s;
    return s.V0 / H;
  }
  _E(T) { return this.mat.E * (1 - 0.55 * this.mat.Tstar(T)); }
  ks(q) {
    const T = this.st.T;
    if (this.isBar) { const b = this.bar, lig = (b.h - b.a) * (1 - 0.8 * this.st.barCrack); return 48 * this._E(T) * (b.b * lig ** 3 / 12) / D.supportSpan ** 3; }
    return this._E(T) * this._area(q) / (SHAPES[this.shape].H * Math.exp(-q));
  }
  _sigma(eps, rate) {
    const m = this.mat, T = this.st.T;
    if (this.brittle && (m.id === 'castiron' || m.id === 'tungsten')) {
      const sf = m.fractureStress(T);
      return sf * (0.86 + 0.16 * Math.min(1, eps / m.brittleStrain(T)));
    }
    return m.flow(eps, T, rate);
  }
  /** Flow (collapse) load of the specimen at progress q. */
  Fy(q, rate) {
    const st = this.st;
    if (this.isBar) {
      const b = this.bar, { aP } = this._split(q);
      const eh = aP / 0.8 + 0.002;
      const lig = (b.h - b.a) * Math.max(0.04, 1 - st.barCrack);
      const M = this._sigma(eh, rate) * b.b * lig * lig / 4;
      return 4 * M * Math.cos(Math.min(1.3, q)) / D.supportSpan;
    }
    const sh = SHAPES[this.shape], H = sh.H * Math.exp(-q), A = this._area(q);
    const hot = this.mat.hotness(st.T), mu = 0.12 + 0.2 * hot;
    const R = Math.sqrt(A / Math.PI);
    const soft = 1 - 0.3 * Math.min(1, st.crackOpen);
    return this._sigma(q, rate) * A * (1 + 2 * mu * R / (3 * H)) * soft;
  }

  // ------------------------------------------------------------------ enter / exit
  enter(params = {}) {
    const { engine, hud } = this.ctx;
    window.__press = this;
    this.contract = params.contract && params.contract.target && params.contract.target.test ? params.contract : null;
    const want = (this.contract && this.contract.metal) || params.metal;
    if (want && METALS[want] && want !== this.metalId) { this.metalId = want; this.newSample(); }
    engine.flyTo([this.x + 0.12, 1.005, 0.33], [this.x, 0.982, 0], 1.2, { minDistance: 0.18, maxDistance: 3.6 });
    this._buildPanel();
    this._ensureCurve();
    const X = this.x;
    const boxes = [
      { min: new THREE.Vector3(X - 0.37, 0.6, -0.22), max: new THREE.Vector3(X + 0.37, 0.94, 0.22) },
      { min: new THREE.Vector3(X - 0.1, 0.9, -0.1), max: new THREE.Vector3(X + 0.1, D.bedTop, 0.1) },
      { min: new THREE.Vector3(X + 0.8, 0, -0.29), max: new THREE.Vector3(X + 1.3, 0.42, 0.13) },
      { min: new THREE.Vector3(X - 1.7, 0.6, -0.22), max: new THREE.Vector3(X - 0.9, 0.86, 0.32) },
    ];
    this.ctx.sparks.boxes = boxes; this.ctx.sparks.floorY = 0;
    this.ctx.debris.boxes = boxes; this.ctx.debris.floorY = 0;
    // right-click (short) = retract
    const cv = engine.renderer.domElement;
    this._rd = (e) => { if (e.button === 2) this._rdown = { t: performance.now(), x: e.clientX, y: e.clientY }; };
    this._ru = (e) => {
      if (e.button === 2 && this._rdown && performance.now() - this._rdown.t < 280 && Math.hypot(e.clientX - this._rdown.x, e.clientY - this._rdown.y) < 6) this.retract();
      this._rdown = null;
    };
    cv.addEventListener('pointerdown', this._rd); window.addEventListener('pointerup', this._ru);
    this.hum = null;
  }

  exit() {
    const { engine, hud } = this.ctx;
    this.driving = false;
    if (this.hum) { this.hum.stop(); this.hum = null; }
    engine.slowmo = 1; this.slowT = 0;
    hud.meter(false);
    if (this.curveEl) { this.curveEl.remove(); this.curveEl = null; }
    const cv = engine.renderer.domElement;
    cv.removeEventListener('pointerdown', this._rd); window.removeEventListener('pointerup', this._ru);
    this.glowLight.intensity = 0; this.furnaceLight.intensity = 0; this.fillLight.intensity = 0;
  }

  // ------------------------------------------------------------------ UI
  _buildPanel() {
    const { hud, game } = this.ctx;
    const btn = (id, label, onClick, key) => ({ id, label, onClick, key });
    hud.setPanel('Hydraulic Press · 300 t', [
      { type: 'select', id: 'metal', label: 'Metal', options: hud.metalOptions(() => true, (id) => game.metalUnlocked(id)), value: this.metalId, onChange: (v) => this.setMetal(v) },
      { type: 'buttons', label: 'Specimen', buttons: [btn('s_cyl', 'Cylinder', () => this.setShape('cyl')), btn('s_cube', 'Cube', () => this.setShape('cube')), btn('s_ball', 'Ball', () => this.setShape('ball')), btn('s_bar', 'Notched bar', () => this.setShape('bar'))] },
      { type: 'buttons', label: 'Temperature', buttons: [btn('t_room', 'Room', () => this.setTemp('room')), btn('t_hot', '🔥 Heated', () => this.setTemp('hot')), btn('t_cryo', '❄ LN₂', () => this.setTemp('cryo'))] },
      { type: 'slider', id: 'speed', label: 'Ram speed', min: 0.5, max: 25, step: 0.5, value: this.speed, unit: ' mm/s', decimals: 1, onChange: (v) => { this.speed = v; } },
      { type: 'toggle', id: 'shield', label: 'Polycarbonate guard', value: this.shieldOn, onChange: (v) => { this.shieldOn = v; this._refreshPanel(); } },
      { type: 'buttons', buttons: [btn('b_new', 'New sample', () => this.newSample(), 'N'), btn('b_ret', 'Retract', () => this.retract(), 'R'), btn('b_fin', 'Finish', () => this.finish('manual'), 'F')] },
      { type: 'text', html: '<div id="press-info" style="font-size:11.5px;line-height:1.45;color:#cfc6b8"></div>' },
    ]);
    this._refreshPanel();
  }

  _refreshPanel() {
    for (const s of this.props.shields) s.visible = this.shieldOn;
    if (!this.active) return;
    const { hud } = this.ctx;
    const c = hud.controls || {};
    for (const k of ['cyl', 'cube', 'ball', 'bar']) c['s_' + k] && c['s_' + k].classList.toggle('active', this.shape === k);
    for (const k of ['room', 'hot', 'cryo']) c['t_' + k] && c['t_' + k].classList.toggle('active', this.tempMode === k);
    if (c.metal && c.metal.value !== this.metalId) c.metal.value = this.metalId;
    const el = document.getElementById('press-info');
    if (el && this.mat && this.st) {
      const m = METALS[this.metalId], T = this.st.T0;
      const goal = this._goalText();
      el.innerHTML = `<b style="color:#ffc069">${m.name}</b> · E ${m.E} GPa · σy ${m.yield} MPa · UTS ${m.uts} MPa · A ${m.elong}%` +
        `${m.dbtt != null ? ` · DBTT ${m.dbtt} °C` : ''}<br>${TEMP_LABEL[this.tempMode]}${this.tempMode === 'hot' ? ` (${Math.round(T)} °C)` : ''}: <i>${this.mat.describe(T)}</i>${goal ? `<br><span style="color:#7cf0a0">${goal}</span>` : ''}`;
    }
  }

  _goalText() {
    if (!this.contract) return '';
    if (this.brittle) return 'Goal: load to fracture — creep the last 20 % with Shift for a valid test';
    return this.isBar ? 'Goal: bend the notched bar through 90° without separating it' : 'Goal: 50 % height reduction without cracking';
  }

  _ensureCurve() {
    if (this.curveEl) return;
    const hudEl = document.getElementById('hud');
    if (!hudEl) return;
    const el = document.createElement('div');
    el.className = 'glass';
    el.style.cssText = 'position:absolute;right:14px;width:300px;padding:8px 10px 6px;pointer-events:none;';
    el.innerHTML = '<div style="font:600 10px/14px var(--mono,monospace);letter-spacing:.16em;color:#f0a040;text-transform:uppercase" id="press-curve-title">Stress – strain</div>';
    const cv = document.createElement('canvas');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = 280 * dpr; cv.height = 170 * dpr; cv.style.width = '280px'; cv.style.height = '170px';
    el.appendChild(cv);
    hudEl.appendChild(el);
    this.curveEl = el; this.curveCv = cv; this.curveG = cv.getContext('2d'); this.curveDpr = dpr;
    this._curveDirty = true;
  }

  // ------------------------------------------------------------------ controls
  setMetal(id) { if (!METALS[id]) return; this.metalId = id; this.newSample(); this.ctx.audio.ui(); }
  setShape(s) { this.shape = s; this.newSample(); this.ctx.audio.ui(); }
  setTemp(t) { this.tempMode = t; this.newSample(); this.ctx.audio.ui(); }
  drive(on) { this.driving = on; if (on) { this.holdT = 0; this.st.retract = false; } }
  retract() { this.driving = false; this.st.retract = true; }

  onPointerDown(e) { this.ctx.audio.init(); this.precise = e.shiftKey; this.drive(true); }
  onPointerUp() { this.driving = false; }
  onPointerMove(e) { this.precise = e.shiftKey; }
  onWheel(e) {
    this.speed = clamp(Math.round((this.speed * (e.deltaY < 0 ? 1.15 : 1 / 1.15)) * 2) / 2, 0.5, 25);
    const s = this.ctx.hud.controls.speed; if (s && s.set) s.set(this.speed);
    return true;
  }
  onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (k === ' ' && !e.repeat) { this.precise = e.shiftKey; this.drive(true); e.preventDefault?.(); }
    else if (k === 'r') this.retract();
    else if (k === 'n') this.newSample();
    else if (k === 'f') this.finish('manual');
    if (k === 'shift') this.precise = true;
  }
  onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (k === ' ') this.driving = false;
    if (k === 'shift') this.precise = false;
  }

  // ------------------------------------------------------------------ simulation
  _step(h) {
    const st = this.st, mat = this.mat;
    // ---- pump
    let v = 0;
    if (st.retract) v = -V_RETRACT;
    else if (this.driving) {
      const ramp = 0.25 + 0.75 * Math.min(1, this.holdT / 1.0);
      v = this.speed / 1000 * ramp * (this.precise ? 0.15 : 1);
      if (st.F < 1 && !this.precise) v = Math.max(v, Math.min(V_RAPID, v * 4));
    }
    if (v > 0 && st.F > 1) v = Math.min(v, P_PUMP / st.F);
    st.vcmd = v;
    st.dp = Math.max(0, st.dp + v * h);
    if (st.retract && st.dp <= 0) st.retract = false;
    const maxStroke = this.home - this.toolLen - 0.003;
    const prevQ = st.q, prevF = st.F;
    if (st.intact) {
      const ks = this.ks(st.q);
      const Ke = 1 / (1 / K_MACHINE + 1 / ks);
      const base = this.home - this.toolLen;
      let F = Ke * (st.dp - (base - this.Hc(st.q)));
      if (F <= 0) { F = 0; st.dr = st.dp; }
      else {
        const rate = Math.max(st.rate, 1e-4);
        if (F > this.Fy(st.q, rate)) {
          let q = st.q;
          for (let it = 0; it < 5; it++) {
            const r = Ke * (st.dp - (base - this.Hc(q))) - this.Fy(q, rate);
            if (r <= 1) break;
            const e = 2e-5;
            const r2 = Ke * (st.dp - (base - this.Hc(q + e))) - this.Fy(q + e, rate);
            const dr = Math.min((r2 - r) / e, -1e3);
            q += Math.min(-r / dr, 0.05);
          }
          st.q = q;
          F = Math.max(0, Ke * (st.dp - (base - this.Hc(q))));
        }
        if (F > D.capacityN) { st.dp -= (F - D.capacityN) / Ke; F = D.capacityN; st.stalled = true; } else st.stalled = false;
        st.dr = base - this.Hc(st.q) + F / ks;
      }
      st.F = F;
      if (this.isBar) this.Hc(st.q); // leave the bar configured at the final state
    } else {
      st.F = 0;
      if (st.dp > maxStroke) st.dp = maxStroke;
      const tgt = Math.min(st.dp, maxStroke);
      const dv = tgt - st.dr;
      st.dr += Math.sign(dv) * Math.min(Math.abs(dv), 0.9 * h + Math.abs(dv) * (1 - Math.exp(-h * 30)));
    }
    const dq = st.q - prevQ;
    // strain rate from the ram speed (stable: independent of the implicit solution)
    const rNow = st.F > 0 && st.intact ? Math.max(0, v) / Math.max(0.004, this.isBar ? 0.02 : this.Hc(st.q)) : 0;
    st.rate += (rNow - st.rate) * (1 - Math.exp(-h * 8));
    if (st.F > st.peakF) st.peakF = st.F;
    // ---- contact + heat transfer (lumped core + die-chill skin)
    const contact = st.intact && st.F > 0;
    if (contact && !st.everContact) { st.everContact = true; this._onFirstContact(); }
    st.contactT = contact ? st.contactT + h : 0;
    const dT = st.T - 20;
    const area = this.isBar ? 0.0168 : 0.0085;
    const massC = this.isBar ? mat.rho * 0.02 * 0.02 * 0.2 * mat.cp : mat.rho * (this.isBar ? 8e-5 : this.solids[this.shape].s.V0) * mat.cp;
    const Tk = st.T + 273.15;
    let qLoss = 10 * area * dT + (st.T > 150 ? 0.8 * 5.67e-8 * area * (Tk ** 4 - 293.15 ** 4) : 0);
    if (contact) qLoss += 900 * 0.0025 * dT;
    st.T -= qLoss / massC * h;
    st.chill += ((contact ? 0.45 : 0) - st.chill) * (1 - Math.exp(-h / (contact ? 1.2 : 3)));
    // adiabatic heating (Taylor–Quinney)
    if (dq > 0) {
      const sigma = this.isBar ? this._sigma(st.q, st.rate) : st.F / this._area(st.q);
      st.T += mat.adiabatic(sigma, dq * (this.isBar ? 0.35 : 1));
      st.creak += dq * (this.isBar ? 25 : 45);
      if (st.scale > 0.05) { st.flake += dq * 160; st.scale = Math.max(0.05, st.scale - dq * 0.9); }
    }
    st.Tmax = Math.max(st.Tmax, st.T);
    // ---- measured data
    if (st.intact) this._recordCurve();
    // ---- failure criteria
    if (st.intact && contact) this._checkFailure(h);
    if (!st.intact && prevF > 0) { /* released */ }
  }

  _engStrainStress() {
    const st = this.st;
    if (this.isBar) {
      const hc0 = this._hc0;
      const defl = Math.max(0, hc0 - this.bar.topCenter) + st.F / this.ks(st.q);
      return [defl * 1000, st.F / 1000];   // mm, kN
    }
    const sh = SHAPES[this.shape];
    const A0 = this.shape === 'ball' ? Math.PI * sh.R * sh.R : this.solids[this.shape].s.V0 / sh.H;
    const e = 1 - Math.exp(-st.q) + st.F / (this.ks(st.q) * sh.H);
    return [e, st.F / A0 / 1e6];
  }

  _recordCurve() {
    const st = this.st;
    if (st.F <= 0 && this.nCurve === 0) return;
    const [e, s] = this._engStrainStress();
    if (this.nCurve > 0) {
      const le = this.curve[(this.nCurve - 1) * 2], ls = this.curve[(this.nCurve - 1) * 2 + 1];
      if (Math.abs(e - le) < Math.max(1e-5, Math.abs(e) * 0.004) && Math.abs(s - ls) < 1.5) return;
    }
    if (this.nCurve >= 2000) { for (let i = 0; i < 1000; i++) { this.curve[i * 2] = this.curve[i * 4]; this.curve[i * 2 + 1] = this.curve[i * 4 + 1]; } this.nCurve = 1000; }
    this.curve[this.nCurve * 2] = e; this.curve[this.nCurve * 2 + 1] = s; this.nCurve++;
    this._curveDirty = true;
    st.peakStress = Math.max(st.peakStress, s);
    if (!this.isBar) {
      st.maxRed = Math.max(st.maxRed, 1 - Math.exp(-st.q));
      if (st.measYield == null && 1 - Math.exp(-st.q) >= 0.002) st.measYield = s;
    } else {
      st.maxRed = Math.max(st.maxRed, (st.q) * 2 * 180 / Math.PI); // bend angle in degrees
      if (st.measYield == null && st.q > 0.004) st.measYield = s;
    }
  }

  _checkFailure(h) {
    const st = this.st, mat = this.mat, T = st.T, A = this.isBar ? 1 : this._area(st.q);
    if (this.brittle) {
      let Dm;
      if (this.isBar) {
        const b = this.bar, Y = 1.12;
        const Pf = mat.kic(T) * 1e6 * b.b * b.h * b.h * 4 / (6 * Y * Math.sqrt(Math.PI * b.a) * D.supportSpan);
        Dm = st.F / Pf;
      } else if (this.shape === 'ball') {
        Dm = Math.max(st.F / (0.55 * mat.fractureStress(T) * Math.PI * SHAPES.ball.R ** 2), st.q / (mat.brittleStrain(T) * 3));
      } else {
        Dm = Math.max(st.F / A / mat.fractureStress(T), st.q / mat.brittleStrain(T));
      }
      st.D = Dm;
      if (!this.isBar) this.crackMap.set(clamp((Dm - 0.78) / 0.22, 0, 1), 0);
      if (Dm >= 1) this._fracture(this.isBar ? 'snap' : 'shatter');
      return;
    }
    if (this.isBar) {
      const b = this.bar, epsF = mat.epsF(T);
      const { aP } = this._split(st.q);
      const eRoot = aP / 0.8 * 1.6;
      if (!st.crackStarted && eRoot > 0.7 * epsF) { st.crackStarted = true; st.alphaS = st.q; this._onCrackStart(); }
      if (st.crackStarted) {
        st.barCrack = Math.min(1, (st.q - st.alphaS) * 0.4 / (epsF * epsF));
        if (st.barCrack >= 1) { this._fracture('tear'); return; }
      }
      if (b.slipped) this._fracture('drop');
      return;
    }
    // ductile compression: free-surface hoop strain (Kuhn) → 45° shear cracks
    const s = this.solids[this.shape].s;
    const hoop = Math.log(s.Rm / s.R0);
    const epsF = mat.epsF(T), crit = 0.6 * epsF;
    if (hoop > crit) {
      if (!st.crackStarted) { st.crackStarted = true; this._onCrackStart(); }
      st.crack = (hoop - crit) / (0.4 * epsF);
      st.crackOpen = Math.min(1.4, st.crack);
      this.crackMap.set(Math.min(1, st.crack * 1.6), Math.min(1, st.crack));
      if (epsF < 0.75 && st.crack >= 1) this._fracture('shear');
    }
  }

  _onFirstContact() {
    const st = this.st, { audio, smoke } = this.ctx;
    audio.clang({ pitch: 0.55, damping: 0.02, bright: 0.25, strength: 0.25, size: 1.4 });
    if (st.T > 350) {
      audio.hiss({ dur: 0.9, vol: 0.22, freq: 3200 });
      smoke.emit({ pos: this.world(0, D.bedTop + 0.02, 0), vel: { x: 0, y: 0.3, z: 0 }, spread: 0.06, count: 10, size: [0.02, 0.12], life: 1.4, opacity: 0.2, color: [0.5, 0.48, 0.45], buoyancy: 0.5 });
    }
  }

  _onCrackStart() {
    const { audio, hud, engine } = this.ctx;
    audio.crack(0.35, false);
    engine.addTrauma(0.15);
    const p = this.toScreen(this.world(0.03, D.bedTop + 0.03, 0.03));
    hud.pop('CRACK!', p.x, p.y, '#ff9a5a', 1.1);
  }

  // ------------------------------------------------------------------ fracture
  _fracture(kind) {
    const st = this.st, mat = this.mat, m = METALS[this.metalId];
    const { engine, audio, sparks, debris, smoke, hud, game } = this.ctx;
    if (!st.intact) return;
    st.intact = false;
    st.broke = kind;
    st.fracF = st.F;
    st.fracV = Math.abs(st.vcmd) * 1000;
    const ks = this.ks(st.q);
    const Us = st.F * st.F / (2 * ks);
    const Um = st.F * st.F / (2 * K_MACHINE);
    st.energy = Us;
    const brittle = kind === 'shatter' || kind === 'snap';
    let Ekin = brittle ? 0.38 * Us + 0.012 * Um : kind === 'shear' ? 0.2 * Us + 0.006 * Um : 0;
    if (this.tempMode === 'cryo') Ekin *= 1.25;
    const look = mat.lookAt(st.T);
    const mats = this._materials(this.metalId);
    const frac = mats.frac[look === 'crystalline' ? 0 : look === 'graphitic' ? 2 : 1];
    this.shards.mesh.material = [mats.outer, frac];
    mats.outer.userData.ext.uFrost.value = mats.sample.userData.ext.uFrost.value;
    let bodies = [];
    const origin = new THREE.Vector3(0, D.bedTop, 0);
    if (!this.isBar) {
      const sObj = this.solids[this.shape], s = sObj.s, rotY = sObj.mesh.rotation.y;
      let faces = s.polyFaces(this.shape === 'cube' ? 24 : 20, 10);
      if (rotY) {
        const c = Math.cos(rotY), sn = Math.sin(rotY);
        for (const f of faces) for (let i = 0; i < f.p.length; i += 3) { const x = f.p[i], z = f.p[i + 2]; f.p[i] = c * x + sn * z; f.p[i + 2] = -sn * x + c * z; }
      }
      let cells;
      if (kind === 'shear') {
        const a = Math.random() * Math.PI * 2;
        const n = new THREE.Vector3(Math.cos(a) * 0.707, 0.707, Math.sin(a) * 0.707);
        const d = n.y * s.H / 2;
        cells = [clipFaces(faces, n.x, n.y, n.z, d), clipFaces(faces, -n.x, -n.y, -n.z, -d)].filter((c) => c.length >= 4);
        if (Math.random() < 0.5) { // a third wedge from the conjugate band
          const n2 = new THREE.Vector3(-Math.cos(a) * 0.707, 0.707, -Math.sin(a) * 0.707);
          const big = cells[0];
          if (big) { const extra = clipFaces(big, n2.x, n2.y, n2.z, n2.y * s.H / 2 - 0.004); const rest = clipFaces(big, -n2.x, -n2.y, -n2.z, -(n2.y * s.H / 2 - 0.004)); if (extra.length >= 4 && rest.length >= 4) cells.splice(0, 1, extra, rest); }
        }
      } else {
        // impact-centred seeds: dense at the failure origin on the equator (r = R·u^p)
        const nSeeds = clamp(Math.round(9 + Us / 18 + (mat.id === 'castiron' ? 6 : 0) + (st.T > 500 ? 6 : 0)), 8, 30);
        const th0 = Math.PI * 0.5 + (Math.random() - 0.5) * 1.4;
        const o = new THREE.Vector3(Math.cos(th0) * s.Rm * 0.85, s.H * (0.4 + Math.random() * 0.2), Math.sin(th0) * s.Rm * 0.85);
        const seeds = [];
        let guard = 0;
        while (seeds.length < nSeeds && guard++ < 2000) {
          let p;
          if (seeds.length < nSeeds - 5) {
            const r = s.Rm * 1.8 * Math.pow(Math.random(), 2.2);
            p = new THREE.Vector3().randomDirection().multiplyScalar(r).add(o);
          } else p = new THREE.Vector3((Math.random() * 2 - 1) * s.Rm, Math.random() * s.H, (Math.random() * 2 - 1) * s.Rm);
          if (s.inside(p.x, p.y, p.z)) seeds.push(p);
        }
        if (rotY) { const c = Math.cos(rotY), sn = Math.sin(rotY); for (const p of seeds) { const x = p.x, z = p.z; p.x = c * x + sn * z; p.z = -sn * x + c * z; } }
        cells = voronoiCells(faces, seeds);
      }
      const smoothN = this.shape === 'cube' ? null : (x, y, z, fx, fy, fz, out) => {
        if (Math.abs(fy) > 0.9) return out.set(fx, fy, fz);
        const r = Math.hypot(x, z) || 1, sq = Math.sqrt(Math.max(0, 1 - fy * fy));
        return out.set(x / r * sq, fy, z / r * sq);
      };
      bodies = cells.map((c) => {
        const d = facesToBody(c, smoothN);
        d.com.add(origin);
        return new Body(d, mat.rho, st.T);
      });
      // velocities from stored elastic energy: E_i ∝ m_i^0.6, faster near the origin
      const cy = D.bedTop + s.H * 0.5;
      let wsum = 0; const ws = bodies.map((b) => { const w = Math.pow(b.mass, 0.6) * (0.5 + Math.random()); wsum += w; return w; });
      bodies.forEach((b, i) => {
        const Ei = Ekin * ws[i] / wsum;
        const sp = Math.min(kind === 'shear' ? 4 : 14, Math.sqrt(2 * Ei / b.mass)) + (kind === 'shear' ? 0.4 : 0.6);
        const dir = new THREE.Vector3(b.pos.x, (b.pos.y - cy) * 0.6, b.pos.z);
        if (dir.lengthSq() < 1e-8) dir.randomDirection();
        dir.normalize().add(new THREE.Vector3((Math.random() - 0.5) * 0.5, 0.25 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5)).normalize();
        b.v.copy(dir).multiplyScalar(sp);
        b.w.randomDirection().multiplyScalar(Math.min(70, sp / Math.max(0.004, b.radius) * (0.15 + Math.random() * 0.25)));
        st.maxShardV = Math.max(st.maxShardV, sp);
      });
      sObj.mesh.visible = false;
    } else {
      bodies = this._barBodies(kind);
    }
    this.bodies = bodies;
    this.shards.set(bodies, st.polish, st.scale);
    st.shardCount = bodies.length;
    // ---- juice
    const wp = this.world(0, D.bedTop + (this.isBar ? D.supportTop + 0.01 : 0.025), 0);
    const pan = 0;
    const strength = clamp(0.35 + Ekin / 60, 0.3, 1);
    if (brittle) {
      engine.addHitstop(0.075);
      this.slowT = 1.7; this.slowMin = this.isBar ? 0.25 : 0.12;
      engine.slowmo = this.slowMin;
      engine.addTrauma(clamp(0.5 + strength * 0.6, 0, 1));
      engine.punch(4 + strength * 5);
      const fl = 0.12 + strength * 0.22;
      if (this.tempMode === 'cryo') engine.addFlash(fl * 0.7, fl * 0.85, fl); else engine.addFlash(fl, fl * 0.92, fl * 0.82);
      audio.crack(1, true, pan);
      audio.clang({ pitch: 0.42, damping: 0.003, bright: 0.5, strength: 0.9, size: 1.6, anvilRing: 0.6 });
      const pc = this.toScreen(wp);
      hud.pop(`${(st.fracF / 1000).toFixed(0)} kN · ${(st.fracF / 9806.65).toFixed(1)} t`, pc.x, pc.y - 40, '#ffd27a', 1.5);
      if (this.isBar) hud.pop('SNAP!', pc.x, pc.y, '#ff6a4a', 1.8); else hud.pop('BANG!', pc.x, pc.y, '#ff6a4a', 2.0);
    } else if (kind === 'shear') {
      engine.addHitstop(0.05); this.slowT = 1.0; this.slowMin = 0.3; engine.slowmo = 0.3;
      engine.addTrauma(0.55); engine.punch(4); engine.addFlash(0.25, 0.22, 0.18);
      audio.crack(0.8, false, pan);
      audio.clang({ pitch: m.sound.pitch * 0.7, damping: m.sound.damping * 3, bright: 0.5, strength: 0.7 });
      const pc = this.toScreen(wp); hud.pop('SHEAR FAILURE', pc.x, pc.y, '#ff9a5a', 1.4);
    } else {
      audio.clang({ pitch: m.sound.pitch * 0.9, damping: m.sound.damping * 2, bright: m.sound.bright, strength: 0.6 });
      if (kind === 'tear') { audio.crack(0.6, false); engine.addTrauma(0.3); }
    }
    // sparks from violent fracture of ferrous / titanium / tungsten
    if ((brittle || kind === 'shear') && m.spark && this.metalId !== 'castiron') {
      sparks.emit({ pos: wp, dir: new THREE.Vector3(0, 0.3, 1).normalize(), spread: 1.4, speed: [3, 11], count: Math.round(180 * strength), temp: [1350, 1750], life: [0.25, 0.7], size: 0.0016, profile: m.spark, drag: 0.8 });
      sparks.emit({ pos: wp, dir: new THREE.Vector3(0, 0.3, -1).normalize(), spread: 1.4, speed: [3, 11], count: Math.round(120 * strength), temp: [1350, 1750], life: [0.25, 0.7], size: 0.0016, profile: m.spark, drag: 0.8 });
    }
    if (brittle || kind === 'shear') {
      const col = look === 'graphitic' ? [0.1, 0.1, 0.1] : [m.pbr.f0[0] * 0.5, m.pbr.f0[1] * 0.5, m.pbr.f0[2] * 0.5];
      for (let i = 0; i < 6; i++) debris.emit({ pos: wp, vel: { x: (Math.random() - 0.5) * 6, y: 1.5 + Math.random() * 2, z: (Math.random() - 0.5) * 6 }, spread: 3, count: 6, size: [0.0015, 0.005], temp: st.T, color: col, life: 7, pitch: 0.85, jitter: 0.02 });
      // dust: graphite soot for cast iron, LN₂ fog for cryo, faint metal dust otherwise
      const cryo = this.tempMode === 'cryo';
      smoke.emit({ pos: wp, vel: { x: 0, y: cryo ? -0.05 : 0.25, z: 0.2 }, velSpread: 1.2, spread: 0.06, count: cryo ? 22 : look === 'graphitic' ? 14 : 8, size: [0.03, 0.2], life: cryo ? 2.6 : 1.6, opacity: cryo ? 0.22 : look === 'graphitic' ? 0.2 : 0.1, color: cryo ? [0.88, 0.92, 0.97] : look === 'graphitic' ? [0.12, 0.12, 0.12] : [0.45, 0.45, 0.45], buoyancy: cryo ? -0.15 : 0.2 });
    }
    game.bump && game.bump('breaks');
    st.finishAt = this.ctx.engine.time + (brittle ? 2.8 : 2.2);
  }

  _barBodies(kind) {
    const st = this.st, mat = this.mat, b = this.bar;
    const off = new THREE.Vector3(0, D.bedTop, 0);
    const mk = (halves) => {
      const outer = [], outerN = [], outerL = [], inner = [], innerN = [], innerL = [], sup = [];
      let cx = 0, cy = 0, cz = 0, cnt = 0;
      for (const hf of halves) {
        const P = hf.P.array, N = hf.geo.attributes.normal.array, L = hf.geo.attributes.lpos.array, I = hf.geo.index.array;
        for (let i = 0; i < P.length; i += 3) { cx += P[i]; cy += P[i + 1]; cz += P[i + 2]; cnt++; }
        for (let k = 0; k < I.length; k++) {
          const v = I[k], dst = k < hf.nOuter ? [outer, outerN, outerL] : [inner, innerN, innerL];
          dst[0].push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); dst[1].push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); dst[2].push(L[v * 3], L[v * 3 + 1], L[v * 3 + 2]);
        }
        // supports: cross-section corners every few stations
        const ns = b.xs.length;
        for (let f = 0; f < 8; f += 2) for (let i = 0; i < ns; i += 3) { const v = f * ns * 2 + i * 2; sup.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
        for (let f = 0; f < 8; f += 2) { const v = f * ns * 2 + (ns - 1) * 2; sup.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); }
      }
      cx /= cnt; cy /= cnt; cz /= cnt;
      const sub = (a) => { for (let i = 0; i < a.length; i += 3) { a[i] -= cx; a[i + 1] -= cy; a[i + 2] -= cz; } return new Float32Array(a); };
      const data = {
        com: new THREE.Vector3(cx, cy, cz).add(off), volume: b.b * b.h * b.L / 2 * halves.length,
        outer: sub(outer), outerN: new Float32Array(outerN), outerL: new Float32Array(outerL),
        inner: sub(inner), innerN: new Float32Array(innerN), innerL: new Float32Array(innerL), supports: sub(sup),
      };
      return new Body(data, mat.rho, st.T);
    };
    let bodies;
    if (kind === 'drop') bodies = [mk(b.halves)];
    else bodies = b.halves.map((hf) => mk([hf]));
    const brittle = kind === 'snap';
    bodies.forEach((bd, i) => {
      const s = bodies.length === 1 ? 0 : (b.halves[i].sign);
      if (brittle) {
        const kick = this.tempMode === 'cryo' ? 1.6 : 1.1;
        bd.v.set(s * (0.6 + Math.random() * 0.6) * kick, (0.3 + Math.random() * 0.8) * kick, (Math.random() - 0.5) * 0.8);
        bd.w.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, s * (10 + Math.random() * 10) * kick);
        st.maxShardV = Math.max(st.maxShardV, bd.v.length());
      } else if (kind === 'tear') {
        bd.v.set(s * 0.25, -0.2, 0); bd.w.set(0, 0, s * 2.5);
      } else bd.v.set(0, -0.1, 0);
    });
    for (const m of this.barMeshes) m.visible = false;
    return bodies;
  }

  _planes() {
    if (this._pl) {
      const ramY = D.bedTop + this.homeVis - this.st.dr;
      this._plRam.d = -ramY; this._plRam.ramY = ramY;
      this._plRam.vel.set(0, this._ramVel || 0, 0);
      return this._pl;
    }
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const self = this;
    const ram = { n: V(0, -1, 0), d: 0, ramY: 1, vel: V(0, 0, 0), e: 0.2, mu: 0.5, tag: 'ram', test: (x, y, z) => Math.abs(x) < D.platenHalf[0] && Math.abs(z) < D.platenHalf[1] && y < ram.ramY + 0.1 };
    this._plRam = ram;
    this._pl = [
      { n: V(0, 1, 0), d: 0, e: 0.3, mu: 0.6, tag: 'floor', test: () => true },
      { n: V(0, 1, 0), d: D.bedTop, e: 0.25, mu: 0.5, tag: 'die', test: (x, y, z) => x * x + z * z < D.dieR * D.dieR && y > D.bedTop - 0.03 },
      { n: V(0, 1, 0), d: 0.94, e: 0.25, mu: 0.5, tag: 'bed', test: (x, y, z) => Math.abs(x) < 0.37 && Math.abs(z) < 0.22 && y > 0.88 },
      ram,
      { n: V(0, 0, -1), d: -D.shieldZ, e: 0.35, mu: 0.3, tag: 'shield', test: (x, y, z) => self.shieldOn && Math.abs(x) < D.shieldHalfX && y > D.bedTop - 0.02 && y < D.bedTop - 0.01 + D.shieldH && z < D.shieldZ + 0.06 },
      { n: V(0, 0, 1), d: -D.shieldZ, e: 0.35, mu: 0.3, tag: 'shield', test: (x, y, z) => self.shieldOn && Math.abs(x) < D.shieldHalfX && y > D.bedTop - 0.02 && y < D.bedTop - 0.01 + D.shieldH && z > -D.shieldZ - 0.06 },
      { n: V(-1, 0, 0), d: -D.uprightX, e: 0.3, mu: 0.4, tag: 'frame', test: (x, y, z) => y > 0.6 && y < D.crownBottom && Math.abs(z) < 0.21 && x < D.uprightX + 0.12 },
      { n: V(1, 0, 0), d: -D.uprightX, e: 0.3, mu: 0.4, tag: 'frame', test: (x, y, z) => y > 0.6 && y < D.crownBottom && Math.abs(z) < 0.21 && x > -D.uprightX - 0.12 },
      { n: V(0, 0, 1), d: -4.4, e: 0.2, mu: 0.5, tag: 'wall', test: () => true },
    ];
    return this._planes();
  }

  _onImpact(b, vn, pl) {
    const now = this.ctx.engine.time;
    if (now - b.lastHit < 0.07 || this._hitsThisFrame > 3) return;
    b.lastHit = now; this._hitsThisFrame++;
    const { audio, engine, sparks } = this.ctx;
    const m = METALS[this.metalId];
    const vol = Math.min(0.3, vn * 0.03 * Math.cbrt(b.mass * 10));
    if (pl.tag === 'shield') {
      audio.clang({ pitch: 0.22, damping: 0.06, bright: 0.12, strength: Math.min(0.6, vn * 0.06), size: 1.8 });
      engine.addTrauma(Math.min(0.15, vn * 0.015));
    } else if (b.mass > 0.08) {
      audio.clang({ pitch: m.sound.pitch * (1.6 - Math.min(0.8, b.mass)), damping: m.sound.damping * 4, bright: m.sound.bright * 0.8, strength: vol * 1.5, size: 0.6 });
    } else audio.tink(Math.min(1.05, m.sound.pitch * (0.8 + Math.random() * 0.4)), vol);
    if (vn > 7 && m.spark && this.metalId !== 'castiron' && pl.tag !== 'shield') {
      sparks.emit({ pos: this.world(b.pos.x, b.pos.y, b.pos.z), dir: new THREE.Vector3(b.v.x, 0.3, b.v.z).normalize(), spread: 0.6, speed: [1.5, 5], count: Math.round(vn * 3), temp: [1300, 1600], life: [0.15, 0.4], size: 0.0012, profile: m.spark });
    }
  }

  // ------------------------------------------------------------------ result
  finish(reason) {
    const st = this.st;
    if (st.done) return;
    if (st.intact && st.maxRed < (this.isBar ? 10 : 0.03)) { this.ctx.hud.toast('Load the specimen first — hold <b>LMB</b> to drive the ram'); return; }
    st.done = true;
    const { game, hud, audio } = this.ctx;
    const m = METALS[this.metalId], mat = this.mat;
    const brittleTest = st.broke === 'shatter' || st.broke === 'snap';
    let q;
    const notes = [];
    if (brittleTest) {
      const rateScore = clamp((4 - st.fracV) / 3.4, 0, 1);
      q = 0.5 + 0.5 * rateScore;
      notes.push(rateScore > 0.8 ? 'Controlled loading — valid test' : 'Loaded too fast at fracture (use Shift)');
    } else if (this.isBar) {
      const ang = st.maxRed;
      q = Math.min(1, ang / 90) - (st.broke === 'tear' ? 0.35 : 0) - st.barCrack * 0.15;
      if (st.broke === 'drop') notes.push('Bent through and dropped clear');
    } else {
      const red = st.maxRed, target = 0.5;
      q = 1 - Math.min(1, Math.abs(red - target) / 0.3) * 0.85;
      if (st.crackStarted) q -= 0.25 * Math.min(1, st.crack + 0.3);
      if (st.broke === 'shear') q *= 0.6;
      if (red < target - 0.05 && st.stalled) notes.push('Press stalled at 300 t — try it heated');
    }
    if (!this.shieldOn && (st.broke === 'shatter' || st.broke === 'shear')) { q -= 0.15; notes.push('Safety violation: guard open!'); }
    q = clamp(q, 0, 1);
    const T = st.T0;
    const refY = mat.yieldAt(T) / 1e6;
    const stats = [
      ['Specimen', `${m.name} · ${SHAPES[this.shape].label} · ${TEMP_LABEL[this.tempMode]}${this.tempMode === 'hot' ? ` (${Math.round(T)} °C)` : ''}`],
      ['Peak load', `${(st.peakF / 1000).toFixed(1)} kN (${(st.peakF / 9806.65).toFixed(2)} t)`],
    ];
    if (this.isBar) {
      stats.push(['Bend angle', `${st.maxRed.toFixed(0)}°`]);
      if (brittleTest) {
        const b = this.bar;
        const sig = 6 * (st.fracF * D.supportSpan / 4) / (b.b * b.h * b.h) / 1e6;
        stats.push(['Fracture toughness (from P_max)', `${(sig * 1.12 * Math.sqrt(Math.PI * b.a)).toFixed(1)} MPa√m (ref ~${mat.kic(T).toFixed(0)})`]);
      }
    } else {
      stats.push(['Yield σ₀.₂ (measured)', st.measYield != null ? `${st.measYield.toFixed(0)} MPa  (ref ${refY.toFixed(0)} MPa)` : '—']);
      stats.push([brittleTest ? 'Compressive strength' : 'Peak eng. stress', `${st.peakStress.toFixed(0)} MPa${brittleTest ? `  (ref ~${(mat.fractureStress(T) / 1e6 / mat.scatter).toFixed(0)})` : `  (UTS ref ${m.uts})`}`]);
      stats.push(['Height reduction', `${(st.maxRed * 100).toFixed(1)} %`]);
    }
    if (st.broke) {
      const look = mat.lookAt(st.T);
      stats.push(['Failure', { shatter: 'Brittle shatter', snap: 'Brittle snap', shear: '45° shear failure', tear: 'Ductile tearing', drop: 'Bent through (no fracture)' }[st.broke]]);
      if (st.broke !== 'drop') stats.push(['Fracture surface', look === 'crystalline' ? 'Bright, grainy, crystalline (cleavage)' : look === 'graphitic' ? 'Dark grey graphitic (flake graphite)' : 'Dull grey, fibrous (microvoid)']);
      if (st.shardCount > 1) stats.push(['Fragments', `${st.shardCount} · fastest ${st.maxShardV.toFixed(1)} m/s`]);
      if (brittleTest || st.broke === 'shear') stats.push(['Stored elastic energy', `${st.energy.toFixed(0)} J`]);
    } else if (st.crackStarted) stats.push(['Surface', 'Free-surface shear cracks on the barrel']);
    stats.push(['Max temperature', `${Math.round(st.Tmax)} °C`]);
    for (const n of notes) stats.push(['Note', n]);
    const res = game.complete({ station: 'press', metal: this.metalId, quality: q, title: 'Press test', stats });
    audio.ui(res.grade === 'S' || res.grade === 'A' ? 'perfect' : 'good');
    this.driving = false;
    hud.showResult({
      title: brittleTest ? `${m.name} — fractured at ${(st.fracF / 1000).toFixed(0)} kN` : `${m.name} — ${this.isBar ? 'bend test' : 'compression test'}`,
      grade: res.grade, stats, reward: res.reward,
      extra: this.curveCv ? `<img src="${this.curveCv.toDataURL()}" style="width:280px;margin:8px auto 0;display:block;border-radius:8px;opacity:.95">` : '',
      onClose: () => this.newSample(),
    });
    if (res.contract) this.contract = null;
  }

  // ------------------------------------------------------------------ per-frame
  update(dt, t, rawDt) {
    const { engine, audio, hud } = this.ctx;
    const st = this.st;
    this._hitsThisFrame = 0;
    // slow-motion recovery (real time)
    if (this.slowT > 0) {
      this.slowT -= rawDt;
      const k = clamp(1 - this.slowT / 1.7, 0, 1);
      engine.slowmo = this.slowT > 0 ? this.slowMin + (1 - this.slowMin) * k * k * k : 1;
    }
    if (this.driving) this.holdT += rawDt;
    if (this.driving && st.retract) st.retract = false;
    // ram home moves smoothly between test set-ups
    this.homeVis += (this.home - this.homeVis) * (1 - Math.exp(-rawDt * 4));
    if (st.dr > 1e-4) this.homeVis = this.home; // never let the visual ram disagree with the test
    // physics
    const prevDr = st.dr;
    if (dt > 0) {
      const n = Math.min(8, Math.max(1, Math.ceil(dt / (1 / 240))));
      for (let i = 0; i < n; i++) this._step(dt / n);
    }
    this._ramVel = dt > 0 ? -(st.dr - prevDr) / dt : 0;
    const ramY = D.bedTop + this.homeVis - st.dr;
    this.props.ram.position.y = ramY;
    // specimen visuals
    const mats = this._materials(this.metalId);
    const ext = mats.sample.userData.ext;
    const frostTarget = clamp((-st.T - 40) / 110, 0, 1);
    st.frost += (frostTarget - st.frost) * (1 - Math.exp(-rawDt * (frostTarget > st.frost ? 0.7 : 0.25)));
    ext.uFrost.value = st.frost;
    if (st.intact) {
      if (!this.isBar) {
        const o = this.solids[this.shape];
        const H = SHAPES[this.shape].H * Math.exp(-st.q);
        o.s.setState(H, this._barrel(st.q));
        if (this.dirty || Math.abs(o.s.H - (this._lastH || 0)) > 1e-6 || Math.abs(st.T - (this._lastT || 0)) > 2 || st.chill > 0.01) {
          const T = st.T, chill = st.chill;
          o.s.update((s) => T - (T - 20) * chill * (Math.exp(-s / 0.1) + Math.exp(-(1 - s) / 0.1)), st.scale, st.Tmax, st.polish, Math.min(0.03, st.q * 0.03));
          this._lastH = o.s.H; this._lastT = T; this.dirty = false;
        }
      } else {
        if (this.dirty || Math.abs(st.q - (this._lastQ ?? -1)) > 1e-6 || Math.abs(st.T - (this._lastT || 0)) > 2) {
          this.Hc(st.q);
          this.bar.update(st.T, st.scale, st.polish);
          this._lastQ = st.q; this._lastT = st.T; this.dirty = false;
        }
      }
      this.crackMap.draw(t);
    }
    // fragments
    if (this.bodies.length) {
      if (dt > 0) {
        const planes = this._planes();
        const n = Math.max(1, Math.ceil(dt / (1 / 240)));
        for (let i = 0; i < n; i++) stepBodies(this.bodies, dt / n, planes, (b, vn, pl) => this._onImpact(b, vn, pl));
        let hot = false;
        for (const b of this.bodies) if (b.temp > 60) { b.temp = 20 + (b.temp - 20) * Math.exp(-dt / (8 + 600 * b.radius)); hot = true; }
        this._heatTick = (this._heatTick || 0) + 1;
        this.shards.update(hot && this._heatTick % 4 === 0);
      }
      mats.outer.userData.ext.uFrost.value = st.frost;
    }
    // particles: LN₂ fog sinks, hot specimen smokes, mill-scale flakes pop off glowing
    const sp = this.world(0, D.bedTop + 0.025, 0);
    if (st.intact && st.T < -60 && Math.random() < rawDt * 30 * (-st.T / 196)) {
      const a = Math.random() * 6.28;
      this.ctx.smoke.emit({ pos: this.world(Math.cos(a) * 0.022, D.bedTop + Math.random() * 0.04, Math.sin(a) * 0.022), vel: { x: Math.cos(a) * 0.05, y: -0.06, z: Math.sin(a) * 0.05 }, velSpread: 0.04, spread: 0.01, count: 1, size: [0.012, 0.07], life: 2.0, opacity: 0.2, color: [0.86, 0.9, 0.95], buoyancy: -0.08 });
    }
    if (st.intact && st.T > 500 && Math.random() < rawDt * 3) {
      this.ctx.smoke.emit({ pos: sp, vel: { x: 0, y: 0.25, z: 0 }, spread: 0.03, count: 1, size: [0.02, 0.12], life: 1.5, opacity: 0.08, color: [0.45, 0.43, 0.4], buoyancy: 0.4 });
    }
    while (st.flake >= 1) {
      st.flake -= 1;
      const a = Math.random() * 6.28, R = this.isBar ? 0.012 : 0.028;
      this.ctx.debris.emit({ pos: this.world(Math.cos(a) * R, D.bedTop + (this.isBar ? D.supportTop + 0.01 : 0.01 + Math.random() * 0.02), Math.sin(a) * R), vel: { x: Math.cos(a) * 1.2, y: 0.8, z: Math.sin(a) * 1.2 }, spread: 0.8, count: 2, size: [0.002, 0.005], temp: st.T - 120, color: [0.1, 0.09, 0.08], life: 6, pitch: 0.8 });
    }
    if (st.intact && st.T > 300) engine.heatSource(this.world(0, D.bedTop + 0.06, 0), 0.05, clamp((st.T - 300) / 700, 0, 1) * 0.6);
    // ---- audio
    if (!this.hum && audio.ctx) this.hum = audio.loop('press', 'hydraulic');
    const load = st.F / D.capacityN;
    if (this.hum) {
      const moving = Math.abs(st.vcmd) > 1e-4 ? 1 : 0;
      this.hum.set({ vol: 0.05 + 0.12 * moving + 0.18 * load, rpm: 46 + 34 * load + moving * 6, freq: 260 + 1500 * load + moving * 200 });
    }
    if (st.creak >= 1) {
      st.creak = 0;
      audio.clang({ pitch: 0.22 + Math.random() * 0.35, damping: 0.03 + Math.random() * 0.03, bright: 0.15, strength: 0.08 + 0.25 * load, size: 1.6 });
    }
    if (this.brittle && st.intact && st.D > 0.55) {
      st.ping += rawDt * 14 * Math.pow(st.D, 6);
      if (st.ping >= 1) { st.ping = 0; audio.tink(0.75 + Math.random() * 0.35, 0.03 + 0.12 * st.D); if (st.D > 0.85) engine.addTrauma(0.05); }
    }
    if (st.stalled && t - st.stallHiss > 0.9) { st.stallHiss = t; audio.hiss({ dur: 0.7, vol: 0.12, freq: 3400 }); hud.toast('Relief valve: <b>300 t</b> — the press is stalled'); }
    // ring-out when a heavily loaded specimen is unloaded
    if (this._prevLoad > 0.1 && load < 0.02 && st.intact) audio.clang({ pitch: METALS[this.metalId].sound.pitch, damping: METALS[this.metalId].sound.damping * 2, bright: 0.6, strength: Math.min(0.7, this._prevLoad), size: 0.9 });
    this._prevLoad = load;
    if (load > 0.05 && st.intact) engine.addTrauma(rawDt * 0.25 * load * load);
    // ---- gauge needle (spring–damper: overshoots and quivers when the load drops)
    const nd = this._needle;
    const target = load * 270 * Math.PI / 180;
    const w0 = 28, z = 0.28, hdt = Math.max(dt, rawDt * 0.25);
    nd.v += (w0 * w0 * (target - nd.a) - 2 * z * w0 * nd.v) * hdt; nd.a += nd.v * hdt;
    nd.a = clamp(nd.a, -0.05, 4.8);
    nd.peak = Math.max(nd.peak, target);
    this.props.needle.rotation.z = -(nd.a - 135 * Math.PI / 180);
    this.props.peak.rotation.z = -(nd.peak - 135 * Math.PI / 180);
    // ---- lights
    const glowT = st.intact ? st.T : this.bodies.reduce((m, b) => Math.max(m, b.temp), 20);
    if (glowT > 520) { blackbodyChroma(glowT, this._c); this.glowLight.color.copy(this._c); this.glowLight.intensity = clamp((glowT - 520) / 600, 0, 1.2) ** 2 * 0.15; }
    else this.glowLight.intensity = 0;
    this.furnaceLight.intensity = 0.8 + 0.15 * Math.sin(t * 7) * Math.sin(t * 3.1);
    this.fillLight.intensity = window.__pressFill ?? 1.1;
    this.props.furnaceGlowMat.color.setRGB(2.4, 0.8, 0.2).multiplyScalar(0.9 + 0.1 * Math.sin(t * 5));
    // ---- auto-finish after a fracture / retract
    if (st.finishAt > 0 && engine.time > st.finishAt && !st.done) this.finish('auto');
    if (st.intact && st.retract && st.F === 0 && st.maxRed >= (this.isBar ? 45 : 0.2) && !st.done && st.everContact) { st.finishAt = engine.time + 0.8; }
    // ---- HUD
    this.timeAcc += rawDt;
    if (this.timeAcc > 0.08) { this.timeAcc = 0; this._hud(); }
    if (this._curveDirty && t - (this._lastCurve || 0) > 0.05) { this._drawCurve(); this._lastCurve = t; }
    if (this.curveEl) {
      const ce = document.getElementById('contract');
      const vis = ce && !ce.classList.contains('hidden');
      this.curveEl.style.bottom = (vis ? ce.offsetHeight + 28 : 16) + 'px';
    }
  }

  _hud() {
    const { hud } = this.ctx;
    const st = this.st;
    const load = st.F / D.capacityN;
    const [e, s] = this._engStrainStress();
    const state = !st.intact ? { shatter: 'SHATTERED', snap: 'SNAPPED', shear: 'SHEARED', tear: 'TORN', drop: 'BENT THROUGH' }[st.broke]
      : st.stalled ? 'STALLED · RELIEF' : st.F <= 0 ? (st.retract ? 'RETRACTING' : this.driving ? 'APPROACH' : 'READY')
        : this.brittle ? (st.D > 0.85 ? '⚠ CRITICAL' : 'ELASTIC LOADING') : st.crackStarted ? 'CRACKING' : (st.rate > 1e-4 ? 'YIELDING · FLOW' : 'LOADED');
    const items = [
      { label: 'Force', value: `${(st.F / 1000).toFixed(st.F < 1e5 ? 1 : 0)} kN · ${(st.F / 9806.65).toFixed(1)} t`, bar: load, barColor: load > 0.9 ? '#ff5040' : '#f0a040' },
      this.isBar ? { label: 'Deflection · bend', value: `${e.toFixed(1)} mm · ${st.maxRed.toFixed(0)}°` }
        : { label: 'Eng. stress · strain', value: `${s.toFixed(0)} MPa · ${(e * 100).toFixed(e < 0.02 ? 2 : 1)} %` },
      { label: 'Temperature', value: `${Math.round(st.intact || !this.bodies.length ? st.T : this.bodies[0].temp)} °C`, color: st.T > 450 ? tempColorCss(st.T) : st.T < -50 ? '#9fd8ff' : undefined },
      { label: 'Ram', value: `${(Math.abs(st.vcmd) * 1000).toFixed(1)} mm/s${this.precise ? ' · PRECISE' : ''} · set ${this.speed}` },
      { label: 'Hydraulic', value: `${(st.F / D.pistonArea / 1e5).toFixed(0)} bar` },
      { label: 'Status', value: state },
    ];
    hud.setReadouts(items);
    if (this.contract && !this.brittle && !this.isBar && st.intact) hud.meter(true, Math.min(1, st.maxRed / 0.7), `REDUCTION ${(st.maxRed * 100).toFixed(0)} % · TARGET 50 %`, [0.45 / 0.7, 0.55 / 0.7]);
    else if (st.F > 0) hud.meter(true, load, `LOAD ${(load * 100).toFixed(0)} % OF 300 t`);
    else hud.meter(false);
    const hint = !st.intact || st.done ? '<b>N</b> new sample · <b>R</b>/right-click retract'
      : st.F > 0 ? 'Hold <b>LMB</b>/<b>Space</b> to press · <b>Shift</b> precise · <b>R</b> retract · <b>F</b> finish'
        : 'Hold <b>LMB</b> to drive the ram · wheel = speed · <b>Shift</b> precise · right-drag orbit';
    hud.setHint(hint);
  }

  _drawCurve() {
    const g = this.curveG; if (!g) return;
    this._curveDirty = false;
    const dpr = this.curveDpr, W = 280 * dpr, H = 170 * dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    g.scale(dpr, dpr);
    const w = 280, h = 170, L = 38, B = 22, R = 8, T = 8;
    const bar = this.isBar;
    let xm = bar ? 10 : 0.004, ym = bar ? 5 : 50;
    for (let i = 0; i < this.nCurve; i++) { xm = Math.max(xm, this.curve[i * 2] * 1.15); ym = Math.max(ym, this.curve[i * 2 + 1] * 1.15); }
    const m = METALS[this.metalId], T0 = this.st.T0;
    const refY = this.mat.yieldAt(T0) / 1e6;
    if (!bar) ym = Math.max(ym, refY * 1.25);
    const X = (v) => L + (v / xm) * (w - L - R), Y = (v) => h - B - (v / ym) * (h - B - T);
    // grid
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1;
    g.font = '9px monospace'; g.fillStyle = 'rgba(230,220,200,0.6)';
    const nice = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n < 2 ? 0.25 : n < 5 ? 0.5 : 1) * p; };
    const sx = nice(xm), sy = nice(ym);
    for (let v = 0; v <= xm + 1e-9; v += sx) { g.beginPath(); g.moveTo(X(v), T); g.lineTo(X(v), h - B); g.stroke(); g.fillText(bar ? v.toFixed(0) : (v * 100).toFixed(v * 100 < 1 ? 2 : sx * 100 < 1 ? 1 : 0), X(v) - 6, h - B + 11); }
    for (let v = 0; v <= ym + 1e-9; v += sy) { g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke(); g.fillText(v.toFixed(sy < 1 ? 1 : 0), 2, Y(v) + 3); }
    g.fillStyle = 'rgba(240,160,64,0.85)';
    g.fillText(bar ? 'deflection mm →' : 'strain % →', w - 100, h - 2);
    g.save(); g.translate(9, T + 4); g.fillText(bar ? 'kN' : 'MPa', 0, 0); g.restore();
    // reference lines
    if (!bar) {
      g.setLineDash([4, 3]); g.strokeStyle = 'rgba(124,200,240,0.7)';
      g.beginPath(); g.moveTo(L, Y(refY)); g.lineTo(w - R, Y(refY)); g.stroke();
      g.fillStyle = 'rgba(124,200,240,0.9)'; g.fillText(`σy ref ${refY.toFixed(0)}`, w - 86, Y(refY) - 3);
      if (this.brittle) {
        const sf = this.mat.fractureStress(T0) / 1e6 / this.mat.scatter;
        if (sf < ym) { g.strokeStyle = 'rgba(255,90,70,0.7)'; g.beginPath(); g.moveTo(L, Y(sf)); g.lineTo(w - R, Y(sf)); g.stroke(); g.fillStyle = 'rgba(255,120,100,0.9)'; g.fillText(`σf ~${sf.toFixed(0)}`, w - 86, Y(sf) - 3); }
      }
      if (this.contract && !this.brittle && 0.5 < xm) { g.strokeStyle = 'rgba(124,240,160,0.8)'; g.beginPath(); g.moveTo(X(0.5), T); g.lineTo(X(0.5), h - B); g.stroke(); }
      g.setLineDash([]);
    }
    // the live curve
    if (this.nCurve > 1) {
      g.strokeStyle = '#ffb347'; g.lineWidth = 2; g.shadowColor = '#ff8a20'; g.shadowBlur = 6;
      g.beginPath();
      for (let i = 0; i < this.nCurve; i++) { const x = X(this.curve[i * 2]), y = Y(this.curve[i * 2 + 1]); if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }
      g.stroke(); g.shadowBlur = 0;
      const i = this.nCurve - 1;
      g.fillStyle = this.st.intact ? '#fff' : '#ff5040';
      g.beginPath(); g.arc(X(this.curve[i * 2]), Y(this.curve[i * 2 + 1]), this.st.intact ? 3 : 5, 0, 7); g.fill();
      if (!this.st.intact && this.st.broke !== 'drop') { g.fillStyle = '#ff7060'; g.font = 'bold 11px monospace'; g.fillText('✕ FRACTURE', Math.min(X(this.curve[i * 2]) + 6, w - 90), Y(this.curve[i * 2 + 1]) + 4); }
    }
    const tl = document.getElementById('press-curve-title');
    if (tl) tl.textContent = bar ? `3-point bend · load – deflection · ${m.name}` : `Stress – strain · ${m.name} · ${TEMP_LABEL[this.tempMode]}`;
  }

  idle(dt, t) {
    this.glowLight.intensity = 0; this.furnaceLight.intensity = 0; this.fillLight.intensity = 0;
    if (this.props) this.props.furnaceGlowMat.color.setRGB(2.0, 0.65, 0.16);
  }
}
