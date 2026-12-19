// WELD station — MIG / TIG / Stick on a clamped butt-joint coupon pair.
//
// Physics lives in src/sim/weld-sim.js (two-layer FTCS heat field with a moving Gaussian
// arc q = η·V·I, latent-heat plateau, Marangoni-enhanced pool conduction, burn-through,
// seam fusion) and a 0.25 mm bead heightfield built from overlapping "dimes".
// Rendering: src/sim/weld-render.js (displaced coupon mesh, per-texel ripple normals,
// blackbody pool, heat-tint LUTs, arc plasma), props in src/sim/weld-props.js.
//
// Research references: research/01-welding.md §1 (process windows), §1.7 (defect→cause),
// §2.1 (arc voltage V = V0 + E·L, η), §2.2 (Easterling fusion width), §2.4 (ripples
// λ = v/f), §2.5 (mass balance h = 1.5·A_d/w), §4 (arc/helmet/spatter/slag), §5.6 (VRTEX scoring).
import * as THREE from 'three';
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
import { METALS } from '../core/metals.js';
import { blackbody, blackbodyChroma } from '../core/blackbody.js';
import { WeldSim, HEAT, BEADG } from '../sim/weld-sim.js';
import { buildCouponGeometry, createCouponMaterial, makeTintLUT, makeDataTex, createArcColumn, createGlowSprite, createSpatterBalls } from '../sim/weld-render.js';
import {
  TABLE_TOP, WORK_Z, buildTable, buildClamps, buildMachine, Cable, buildGroundClamp,
  buildMigGun, buildTigTorch, buildFillerRod, buildStinger, buildChipHammer,
} from '../sim/weld-props.js';

const WELD_METALS = ['mild', 'stainless', 'aluminum', 'titanium', 'copper'];
const toHalf = THREE.DataUtils.toHalfFloat;

// Process windows (research/01 §1, key-constants cheat sheet)
const PROC = {
  mig: {
    label: 'MIG', name: 'MIG · GMAW short-circuit', eta: 0.85, amps: [40, 300], ampDef: 150, h: [4, 34], hDef: 12, hBand: [9, 15],
    hName: 'CTWD', v: [4.5, 8], lean: 10, ripHz: 3.2, shieldR: 9, rMin: 2.0, fume: 14, spatter: 22, kind: 'mig', bottom: 0.15,
  },
  tig: {
    label: 'TIG', name: 'TIG · GTAW DCEN / AC', eta: 0.7, amps: [10, 300], ampDef: 110, h: [0.2, 8], hDef: 2.4, hBand: [1.5, 3.2],
    hName: 'Arc length', v: [1.6, 4], lean: 15, ripHz: 2.4, shieldR: 12, rMin: 1.6, fume: 1.5, spatter: 0.4, kind: 'tig', bottom: 0.1,
  },
  stick: {
    label: 'Stick', name: 'Stick · SMAW E7018 Ø3.2', eta: 0.8, amps: [60, 200], ampDef: 120, h: [0, 10], hDef: 3.2, hBand: [2.2, 4.2],
    hName: 'Arc length', v: [1.8, 4.2], lean: -12, ripHz: 2.6, shieldR: 0, rMin: 2.6, fume: 30, spatter: 20, kind: 'stick', bottom: 0.25,
  },
};
// travel-speed band scaling by metal (conductivity/heat-sink behaviour)
const METAL_V = { mild: 1, stainless: 1.05, aluminum: 1.35, titanium: 0.95, copper: 0.75 };
const FILLER_COL = { mild: 0xc8865a, stainless: 0xc9ccd0, aluminum: 0xb8bcc2, titanium: 0xb9b6b0, copper: 0xd88a5e };
const ARC_COL = { mig: [0.75, 0.85, 1.0], tig: [0.72, 0.8, 1.0], stick: [1.0, 0.82, 0.58] };
const SCORE_X0 = -75, NBINS = 150;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _col = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const bandScore = (x, lo, hi, band) => (x >= lo && x <= hi ? 1 : clamp(1 - (x < lo ? lo - x : x - hi) / band, 0, 1));

export class WeldStation extends Station {
  constructor(ctx) {
    super(ctx, { id: 'weld', name: 'Weld', x: STATIONS_X.weld, icon: '🔥' });
    this.sim = new WeldSim();
    this.proc = 'mig';
    this.metalId = 'mild';
    this.thick = 6;
    this.amps = PROC.mig.ampDef;
    this.vTrim = 0;
    this.height = PROC.mig.hDef;
    this.lean = PROC.mig.lean;
    this.assist = true;
    this.metronome = true;
    this.tool = 'torch';
    this.trigger = false;
    this.keys = {};
    this.hand = new THREE.Vector2(-70, 0); this.handVel = new THREE.Vector2(); this.target = new THREE.Vector2(-70, 0);
    this.hasPointer = false;
    this.arcOn = false; this.arcOffT = 10; this.arcT = 0;
    this.vAlong = 0; this.dir = 1; this.travelAngle = 10; this.workAngle = 0;
    this.pool = { w: 0, cx: 0, cz: 0, area: 0, tmax: 20 };
    this.poolW = 0;
    this.ripPhase = 0; this.lastDime = null;
    this.electrode = 350; this.rodLen = 450; this.stuck = false; this.contaminated = false;
    this.dabT = -1; this.dabTimes = [];
    this.auto = null;
    this.finished = false;
    this.balls = { x: new Float32Array(600), y: new Float32Array(600), z: new Float32Array(600), r: new Float32Array(600), t: new Float32Array(600), n: 0, dirty: false };
    this.laser = new Float32Array(240 * 3); this.laserN = 0;
    this.hudT = 0; this.ampHist = [];
    this._resetScore();
  }

  // ======================================================================== build
  build() {
    const g = this.group;
    buildTable(g);
    this.machine = buildMachine(g);
    // work space: mm units, origin at the table top under the coupon centre
    this.work = new THREE.Group();
    this.work.position.set(0, TABLE_TOP, WORK_Z);
    this.work.scale.setScalar(0.001);
    g.add(this.work);

    this.heatTex = makeDataTex(HEAT.nx, HEAT.nz);
    this.beadTex = makeDataTex(BEADG.nx, BEADG.nz);
    this.tintTex = makeTintLUT('mild');
    this.couponMat = createCouponMaterial(this.heatTex, this.beadTex, this.tintTex);
    this.coupon = new THREE.Mesh(buildCouponGeometry(this.thick, 1.2), this.couponMat);
    this.coupon.castShadow = this.coupon.receiveShadow = true;
    this.work.add(this.coupon);
    this.clamps = buildClamps(this.work, this.thick);
    buildGroundClamp(this.work);

    // torches
    this.mig = buildMigGun(); this.tig = buildTigTorch(); this.stinger = buildStinger();
    this.work.add(this.mig.root, this.tig.root, this.stinger.root);
    this.filler = buildFillerRod(FILLER_COL.mild);
    this.work.add(this.filler.root);
    this.hammer = buildChipHammer();
    this.hammer.visible = false;
    this.work.add(this.hammer);
    this.hammerAnim = -1; this.hammerPos = new THREE.Vector3();

    // cables (station-local metres)
    this.torchCable = new Cable(g, 0.011, 0x1a1a1a, 40, 8);
    this.groundCable = new Cable(g, 0.008, 0x262626, 24, 6);
    const gc = this.machine.outlet.clone().add(new THREE.Vector3(0.06, 0, 0));
    this.groundCable.update([
      new THREE.Vector3(0.1, TABLE_TOP - 0.02, WORK_Z - 0.02), new THREE.Vector3(0.2, TABLE_TOP - 0.25, 0.25),
      new THREE.Vector3(-0.3, 0.03, 0.45), new THREE.Vector3(-0.7, 0.03, 0.3), gc,
    ]);

    // arc plasma + glow
    this.arcCol = createArcColumn(); this.arcGlow = createGlowSprite();
    this.work.add(this.arcCol, this.arcGlow);
    this.arcCol.visible = this.arcGlow.visible = false;

    // spatter balls stuck to plate/table
    this.spat = createSpatterBalls(600);
    this.work.add(this.spat.mesh);

    // lights: arc (blue-white flicker) + hot-metal glow. No shadows (brief rule 4).
    this.arcLight = new THREE.PointLight(0xc8d8ff, 0, 3, 2);
    this.poolLight = new THREE.PointLight(0xff8030, 0, 1.2, 2);
    this.arcLight.position.set(0, TABLE_TOP + 0.05, WORK_Z);
    this.poolLight.position.set(0, TABLE_TOP + 0.03, WORK_Z);
    g.add(this.arcLight, this.poolLight);

    this._applySetup();
  }

  // ======================================================================== setup
  _applySetup() {
    const metal = METALS[this.metalId];
    this.sim.setup({ id: this.metalId, metal, thickness: this.thick, gap: 1.2 });
    const u = this.couponMat.userData.uniforms;
    this.couponMat.color.setRGB(...metal.pbr.f0);
    this.couponMat.roughness = metal.pbr.rough;
    u.uTs.value = this.sim.Ts; u.uTl.value = this.sim.Tl;
    u.uMill.value = this.metalId === 'mild' ? 1 : 0;
    u.uGlow.value = this.metalId === 'aluminum' ? 0.25 : this.metalId === 'copper' ? 0.8 : 1;
    u.uThick.value = this.thick;
    u.uAl.value = this.metalId === 'aluminum' ? 1 : 0;
    u.uFresh.value = this.proc === 'mig' ? 1 : 0;
    this.tintTex.dispose();
    this.tintTex = makeTintLUT(this.metalId);
    u.uTint.value = this.tintTex;
    // geometry depends on thickness
    this.coupon.geometry.dispose();
    this.coupon.geometry = buildCouponGeometry(this.thick, 1.2);
    for (const c of this.clamps) { this.work.remove(c); c.geometry.dispose(); }
    this.clamps = buildClamps(this.work, this.thick);
    this.filler.rod.material.color.set(FILLER_COL[this.metalId]);
    this.filler.tipMat.color.set(FILLER_COL[this.metalId]);
    this.newCoupons(true);
  }

  newCoupons(silent = false) {
    this.sim.reset();
    this.balls.n = 0; this.balls.dirty = true;
    this.electrode = 350; this.rodLen = 450; this.stuck = false; this.contaminated = false;
    this.finished = false; this.lastDime = null; this.auto = null;
    this._resetScore();
    this._uploadHeat(true); this._uploadBead(true);
    if (!silent) { this.ctx.hud.toast('Fresh coupons clamped up', 'good'); this.ctx.audio.clang({ pitch: 1.3, damping: 0.002, strength: 0.25, bright: 0.6 }); }
  }

  _resetScore() {
    this.bins = {
      n: new Float32Array(NBINS), sp: new Float32Array(NBINS), arc: new Float32Array(NBINS), ang: new Float32Array(NBINS), aim: new Float32Array(NBINS),
      cold: new Uint8Array(NBINS), under: new Uint8Array(NBINS), dab: new Uint8Array(NBINS),
    };
    this.widths = []; this.pitches = [];
    this.defects = { pores: 0, craters: 0, tungsten: 0, spatter: 0, holes: 0, cold: 0, stubs: 0, sticks: 0 };
    this.chipped = 0;
  }

  // ======================================================================== enter / exit
  enter(params = {}) {
    const c = params.contract;
    const want = c?.metal || params.metal;
    if (want && WELD_METALS.includes(want)) this.metalId = want;
    if (c?.target?.process && PROC[c.target.process]) this._setProcess(c.target.process, true);
    this._applySetup();
    const { engine, sparks, debris } = this.ctx;
    const wx = this.x;
    engine.flyTo([wx + 0.07, TABLE_TOP + 0.12, WORK_Z + 0.16], [wx + 0.005, TABLE_TOP + 0.004, WORK_Z - 0.005], 1.2, { minDistance: 0.1, maxDistance: 2.2 });
    this.baseLens = engine.grade.uniforms.uLens.value;
    engine.grade.uniforms.uLens.value = 0.15; // ≈ shade 5 in-game: the pool must stay the readable hero
    const boxes = [
      { min: new THREE.Vector3(wx - 0.56, TABLE_TOP - 0.03, -0.32), max: new THREE.Vector3(wx + 0.56, TABLE_TOP, 0.38) },
      { min: new THREE.Vector3(wx - 0.08, TABLE_TOP, WORK_Z - 0.08), max: new THREE.Vector3(wx + 0.08, TABLE_TOP + this.thick / 1000, WORK_Z + 0.08) },
    ];
    sparks.boxes = boxes; sparks.floorY = 0;
    debris.boxes = boxes; debris.floorY = 0;
    this._panel();
    window.__weld = this;
  }

  exit() {
    this._stopArc(true);
    const { engine, audio, hud } = this.ctx;
    engine.helmetTarget = 0; engine.exposureTarget = 1; engine.slowmo = 1;
    if (this.baseLens !== undefined) engine.grade.uniforms.uLens.value = this.baseLens;
    if (this.coolLoop) { this.coolLoop.stop(); this.coolLoop = null; }
    hud.meter(false);
    this.arcLight.intensity = 0; this.poolLight.intensity = 0;
    this.trigger = false; this.keys = {};
    void audio;
  }

  // ======================================================================== HUD
  _panel() {
    const { hud, game } = this.ctx;
    const P = PROC[this.proc];
    hud.setPanel('🔥 Welding Bay', [
      { type: 'buttons', label: 'Process', buttons: ['mig', 'tig', 'stick'].map((p) => ({ label: PROC[p].label, active: this.proc === p, onClick: () => { this._setProcess(p); this._panel(); } })) },
      { type: 'select', id: 'metal', label: 'Metal', value: this.metalId,
        options: hud.metalOptions(() => true, (id) => game.metalUnlocked(id)).map(([id, l, dis]) => [id, WELD_METALS.includes(id) ? l : `${l} (not weldable here)`, dis || !WELD_METALS.includes(id)]),
        onChange: (v) => { this.metalId = v; this._applySetup(); this._panel(); } },
      { type: 'select', id: 'thick', label: 'Coupon thickness', value: String(this.thick), options: [['2', '2 mm sheet'], ['3', '3 mm'], ['6', '6 mm plate']],
        onChange: (v) => { this.thick = +v; this._applySetup(); this.ctx.sparks.boxes[1].max.y = TABLE_TOP + this.thick / 1000; } },
      { type: 'slider', id: 'amps', label: this.proc === 'tig' ? 'Amps (foot pedal · wheel)' : 'Amps (wheel)', min: P.amps[0], max: P.amps[1], step: 1, value: this.amps, unit: ' A', onChange: (v) => { this.amps = v; } },
      ...(this.proc === 'mig' ? [{ type: 'slider', id: 'vtrim', label: 'Synergic volt trim', min: -4, max: 4, step: 0.1, decimals: 1, value: this.vTrim, unit: ' V', onChange: (v) => { this.vTrim = v; } }] : []),
      { type: 'toggle', id: 'assist', label: this.proc === 'stick' ? 'Auto-feed rod (assist)' : 'Steady hand (assist)', value: this.assist, onChange: (v) => { this.assist = v; } },
      ...(this.proc === 'tig' ? [{ type: 'toggle', id: 'metro', label: 'Dab metronome', value: this.metronome, onChange: (v) => { this.metronome = v; } }] : []),
      { type: 'buttons', buttons: [
        { label: 'Preheat', onClick: () => this.preheat() },
        { label: 'Quench', key: 'X', onClick: () => this.quench() },
        ...(this.proc === 'stick' ? [{ label: 'Hammer', key: 'H', onClick: () => this.toggleHammer() }, { label: 'New rod', key: 'R', onClick: () => this.newRod() }] : []),
        ...(this.proc === 'tig' ? [{ label: 'Regrind', key: 'G', onClick: () => this.regrind() }] : []),
      ] },
      { type: 'buttons', buttons: [
        { label: 'New coupons', key: 'N', onClick: () => this.newCoupons() },
        { label: 'Finish & inspect', key: '↵', primary: true, onClick: () => this.finish() },
      ] },
      { type: 'text', html: '<div style="font-size:11px;opacity:.7;margin-top:4px">LASER trace · speed / arc / angle</div><canvas id="weld-laser" width="236" height="84" style="width:236px;height:84px;background:rgba(0,0,0,.35);border-radius:6px"></canvas>' },
    ]);
    this.laserCanvas = document.getElementById('weld-laser');
    this._hint();
  }

  _hint() {
    const P = this.proc;
    const extra = P === 'tig' ? ' · <b>Space</b> dab filler · <b>G</b> regrind' : P === 'stick' ? ' · <b>H</b> chipping hammer · <b>R</b> new rod' : '';
    this.ctx.hud.setHint(this.tool === 'hammer'
      ? '<b>Click</b> the slag to chip it off · <b>H</b> back to the torch'
      : `<b>Hold LMB</b> to strike the arc and drag along the seam · <b>Wheel</b> amps · <b>W/S</b> torch height · <b>Q/E</b> travel angle${extra} · <b>X</b> quench · <b>Enter</b> finish`);
  }

  _setProcess(p, silent = false) {
    if (!PROC[p]) return;
    this._stopArc(true);
    this.proc = p;
    const P = PROC[p];
    this.amps = P.ampDef; this.height = P.hDef; this.lean = P.lean; this.vTrim = 0;
    if (this.couponMat) this.couponMat.userData.uniforms.uFresh.value = p === 'mig' ? 1 : 0;
    this.tool = 'torch'; this.hammer.visible = false;
    if (!silent) { this.ctx.audio.ui(); this._hint(); }
  }

  // ======================================================================== actions
  preheat() {
    const t = this.metalId === 'copper' ? 350 : this.metalId === 'aluminum' ? 120 : 150;
    this.sim.preheat(t);
    this.ctx.hud.toast(`Rosebud preheat → ${t} °C`, 'good');
    this.ctx.audio.hiss({ dur: 1.2, vol: 0.25, freq: 900 });
    this._uploadHeat(true);
  }

  quench() {
    if (this.sim.maxT < 60) return;
    this.quenchT = 1.4;
    const hot = this.sim.maxT;
    this.ctx.audio.hiss({ dur: 1.6, vol: clamp(hot / 1500, 0.2, 0.8), freq: 4200, bubbles: 0.5 });
    for (let k = 0; k < 18; k++) this.ctx.smoke.emit({ pos: this.world((Math.random() - 0.5) * 0.12, TABLE_TOP + 0.01, WORK_Z + (Math.random() - 0.5) * 0.05), vel: { x: 0, y: 0.5, z: 0 }, count: 1, size: [0.02, 0.18], life: 2.2, opacity: 0.35, color: [0.85, 0.85, 0.88], buoyancy: 0.5 });
  }

  newRod() {
    if (this.proc !== 'stick') return;
    this.electrode = 350; this.stuck = false; this.height = PROC.stick.hDef;
    this.ctx.audio.tink(1.0, 0.15);
    this.ctx.hud.toast('Fresh E7018 in the stinger', 'good');
  }

  regrind() {
    if (!this.contaminated) return;
    this.contaminated = false;
    this.ctx.audio.loop('regrind', 'grinder').set({ vol: 0.25, rpm: 300, load: 0.4 });
    setTimeout(() => { const l = this.ctx.audio.loops.get('regrind'); l && l.stop(); }, 700);
    this.ctx.hud.toast('Tungsten reground to a fresh point', 'good');
  }

  toggleHammer() {
    if (this.arcOn) return;
    this.tool = this.tool === 'hammer' ? 'torch' : 'hammer';
    this.hammer.visible = this.tool === 'hammer';
    this.ctx.audio.ui();
    this._hint();
  }

  dab() {
    if (this.proc !== 'tig' || this.dabT >= 0) return;
    this.dabT = 0; this.dabDone = false;
  }

  /** Scripted pass for automation/demo: {x0,x1,z,speed,dabHz} */
  autopilot(o = {}) {
    this.auto = { x0: o.x0 ?? -70, x1: o.x1 ?? 70, z: o.z ?? 0, speed: o.speed ?? null, dabHz: o.dabHz ?? 1.8, t: 0, weave: o.weave ?? 0, stopAt: o.stopAt ?? null };
    this.hand.set(this.auto.x0, this.auto.z); this.target.copy(this.hand);
    this.tool = 'torch'; this.hammer.visible = false;
  }

  // ======================================================================== input
  _pointerMM(out) {
    const p = this.pickPlane(UP, _v.set(this.x, TABLE_TOP + this.thick / 1000, WORK_Z), _v2);
    if (!p) return false;
    out.set((p.x - this.x) * 1000, (p.z - WORK_Z) * 1000);
    return true;
  }

  onPointerDown(e) {
    if (this.ctx.hud.modalOpen) return;
    this.hasPointer = this._pointerMM(this.target);
    if (this.tool === 'hammer') { this.chipAt(this.target.x, this.target.y); return; }
    if (this.finished) { this.ctx.hud.toast('Coupon graded — press <b>N</b> for fresh coupons', ''); return; }
    this.auto = null;
    this.trigger = true;
    if (this.stuck) { this.ctx.hud.toast('Rod is stuck! Release and press <b>R</b>', 'bad'); }
  }
  onPointerMove() { this.hasPointer = this._pointerMM(this.target); }
  onPointerUp() { this.trigger = false; }

  onWheel(e) {
    if (e.ctrlKey || e.altKey) return false; // let the camera zoom
    const P = PROC[this.proc];
    if (e.shiftKey) { this.height = clamp(this.height - Math.sign(e.deltaY) * (this.proc === 'mig' ? 1 : 0.3), P.h[0], P.h[1]); return true; }
    this.amps = clamp(Math.round(this.amps - Math.sign(e.deltaY) * (this.proc === 'tig' ? 4 : 5)), P.amps[0], P.amps[1]);
    const c = this.ctx.hud.controls.amps; if (c) c.set(this.amps);
    return true;
  }

  onKeyDown(e) {
    const k = e.key.toLowerCase();
    this.keys[k] = true;
    if (e.repeat) return;
    if (k === ' ') { e.preventDefault?.(); this.dab(); }
    else if (k === 'enter') this.finish();
    else if (k === 'n') this.newCoupons();
    else if (k === 'x') this.quench();
    else if (k === 'h' && this.proc === 'stick') this.toggleHammer();
    else if (k === 'r') this.newRod();
    else if (k === 'g') this.regrind();
  }
  onKeyUp(e) { this.keys[e.key.toLowerCase()] = false; }

  // ======================================================================== slag chipping
  chipAt(x, z) {
    const sim = this.sim, { audio, debris, engine, hud } = this.ctx;
    this.hammerAnim = 0; this.hammerPos.set(x, 0, z);
    const s = sim.slagAt(x, z, 3.5);
    if (s < 0.05) { audio.tink(1.1, 0.12); return false; }
    const T = sim.sampleT(x, z);
    const bi = clamp(Math.round(x - SCORE_X0), 0, NBINS - 1);
    // adhesion A = A0·(1 + 2·badQuality)·f(T): good, cool slag releases in long ribbons (§4.5)
    let q = 0, n = 0;
    for (let i = Math.max(0, bi - 10); i <= Math.min(NBINS - 1, bi + 10); i++) if (this.bins.n[i] > 0) { q += this._binQ(i); n++; }
    q = n ? q / n : 0.5;
    const A = (1 + 2 * (1 - q)) * (T > 450 ? 3.2 : T > 220 ? 1.7 : 1);
    const L = clamp((62 / A) * (0.75 + Math.random() * 0.5), 4, 70);
    const xa = x - L * (0.3 + Math.random() * 0.2), xb = xa + L;
    const res = sim.removeSlag(xa, xb);
    if (!res.n) return false;
    this.chipped += res.n;
    const big = L > 30;
    const zc = res.z;
    const cnt = clamp(Math.round(res.n / 120), 4, 46);
    for (let k = 0; k < cnt; k++) {
      const xx = xa + Math.random() * L;
      debris.emit({
        pos: this.world(xx / 1000, TABLE_TOP + (this.thick + 2) / 1000, WORK_Z + (zc + (Math.random() - 0.5) * 6) / 1000),
        vel: { x: (Math.random() - 0.5) * 0.6, y: big ? 1.0 : 1.6, z: 0.5 + Math.random() * 0.4 }, spread: big ? 0.6 : 1.2, count: 1,
        size: big ? [0.0016, 0.0042] : [0.0007, 0.0018], temp: T, color: [0.06, 0.05, 0.045], life: 6, jitter: 0.004, pitch: 1.05,
      });
    }
    audio.clang({ pitch: 2.6, damping: 0.003, strength: big ? 0.5 : 0.3, bright: 0.95, size: 0.25 });
    engine.addTrauma(big ? 0.22 : 0.1); engine.addHitstop(big ? 0.06 : 0.025);
    if (big) {
      engine.slowmo = 0.35; this.slowT = 0.7;
      const sc = this.toScreen(this.world(x / 1000, TABLE_TOP + 0.01, WORK_Z + zc / 1000));
      hud.pop(L > 45 ? 'CLEAN PEEL!' : 'Nice chip!', sc.x, sc.y - 30, '#ffd27a', 1.2);
      audio.ui('good');
    }
    if (sim.totalSlag() === 0) { hud.toast('Slag off — look at those ripples ✨', 'good'); audio.ui('perfect'); }
    this._uploadBead();
    return true;
  }

  // ======================================================================== arc control
  _startArc() {
    const { engine, audio } = this.ctx;
    this.arcOn = true; this.arcT = 0;
    this.sim.prevC = null; this.lastDime = null;
    this.arcLoop = audio.loop('arc', PROC[this.proc].kind);
    engine.addFlash(0.25, 0.28, 0.32);
    if (this.proc === 'stick') engine.addTrauma(0.08);
    audio.ui('click'); // auto-darkening lens snap
    this.ampHist.length = 0;
  }

  _stopArc(silent = false) {
    if (!this.arcOn) return;
    this.arcOn = false; this.arcOffT = 0;
    if (this.arcLoop) { this.arcLoop.stop(); this.arcLoop = null; }
    this.arcCol.visible = this.arcGlow.visible = false;
    if (silent) return;
    // crater: abrupt stop with a big pool and no pause/pedal taper (§1.7, §2.4)
    const P = this.pool;
    const tapered = this.ampHist.length > 30 && this.ampHist[0] > this.amps * 1.3;
    if (P.w > 3 && this.vAlongAbs > 1.2 && !tapered) {
      const H = this.lastDime ? this.lastDime.H : 1;
      this.sim.carveCrater(P.cx, P.cz, P.w * 0.45, Math.max(0.3, H * 0.55));
      this.defects.craters++;
      this.ctx.hud.toast('Crater at the stop — pause or taper the amps before breaking the arc', '');
    }
  }

  // ======================================================================== main update
  update(dt, t, rawDt) {
    const { engine } = this.ctx;
    const P = PROC[this.proc];
    if (this.slowT > 0) { this.slowT -= rawDt; if (this.slowT <= 0) engine.slowmo = 1; }
    this.couponMat.userData.uniforms.uTime.value = t;

    // ---- hand: pointer target, spring follow, tremor -----------------------------
    if (this.auto) this._autoStep(dt);
    else if (this.hasPointer && this.ctx.input.buttons) this._pointerMM(this.target);
    const k = 1 - Math.exp(-rawDt * 26);
    const ox = this.hand.x, oz = this.hand.y;
    this.hand.x += (this.target.x - this.hand.x) * k;
    this.hand.y += (this.target.y - this.hand.y) * k;
    this.hand.x = clamp(this.hand.x, -79, 79); this.hand.y = clamp(this.hand.y, -70, 70);
    const idt = rawDt > 0 ? 1 / rawDt : 0;
    this.handVel.set((this.hand.x - ox) * idt, (this.hand.y - oz) * idt);
    const trem = this.assist ? 0.12 : 0.3;
    const tx = (Math.sin(t * 7.3) + Math.sin(t * 11.9 + 1.7) * 0.6) * trem, tz = (Math.sin(t * 8.1 + 2.3) + Math.sin(t * 13.3) * 0.5) * trem;

    // travel speed along the joint: EMA τ≈0.15 s (§1.0)
    this.vAlong += (this.handVel.x - this.vAlong) * (1 - Math.exp(-rawDt / 0.15));
    this.vAlongAbs = Math.abs(this.vAlong);
    if (this.vAlongAbs > 0.8) this.dir = Math.sign(this.vAlong);
    // torch angles: base lean (Q/E) + hand lag (spring lag ∝ jerk) + tremor
    if (this.keys.q) this.lean = clamp(this.lean - 25 * rawDt, -35, 35);
    if (this.keys.e) this.lean = clamp(this.lean + 25 * rawDt, -35, 35);
    const lagA = (this.target.x - this.hand.x) * this.dir, lagL = this.target.y - this.hand.y;
    this.travelAngle = this.lean + clamp(-lagA * 2.2, -20, 20) + tx * 3;
    this.workAngle = clamp(lagL * 3 + tz * 4, -30, 30);

    // ---- torch height / arc length ---------------------------------------------
    const hRate = this.proc === 'mig' ? 10 : 4;
    if (this.keys.w) this.height = clamp(this.height + hRate * rawDt, P.h[0], P.h[1]);
    if (this.keys.s) this.height = clamp(this.height - hRate * rawDt, P.h[0], P.h[1]);
    if (this.proc === 'stick' && this.arcOn && dt > 0) {
      // electrode burn-off ≈ 4–6 mm/s at 120 A (§1.1): the tip retreats, the arc lengthens
      const burn = 0.045 * this.amps * dt;
      this.electrode -= burn;
      if (this.assist) this.height += (P.hDef - this.height) * (1 - Math.exp(-dt * 3));
      else this.height += burn;
    } else if (this.assist && !this.keys.w && !this.keys.s && this.proc !== 'stick') {
      this.height += (P.hDef - this.height) * (1 - Math.exp(-rawDt * 1.5));
    }
    const hEff = Math.max(0, this.height + (this.assist ? 0.15 : 0.45) * Math.sin(t * 3.1) * (this.proc === 'mig' ? 2 : 1));

    // ---- electrical model ---------------------------------------------------------
    const el = this._electrical(hEff);
    this.el = el;

    // ---- arc on/off ---------------------------------------------------------------
    const onPlate = Math.abs(this.hand.x) < 79.5 && Math.abs(this.hand.y) < 70;
    const want = this.trigger && this.tool === 'torch' && !this.finished && onPlate && !this.stuck && !(this.proc === 'stick' && this.electrode < 50);
    if (want && !this.arcOn) this._startArc();
    if (!want && this.arcOn) this._stopArc();
    if (this.arcOn && this.proc === 'stick') {
      if (el.L < 0.35) { this._stopArc(true); this.stuck = true; this.defects.sticks++; engine.addTrauma(0.3); this.ctx.audio.clang({ pitch: 0.8, damping: 0.01, strength: 0.3 }); this.ctx.hud.toast('Rod froze to the plate! Release, press <b>R</b> for a new rod (keep a 3 mm arc)', 'bad'); }
      else if (el.L > 9) { this._stopArc(); this.ctx.hud.toast('Arc snuffed out — arc too long, feed the rod down (S)', 'bad'); }
      else if (this.electrode < 50) { this._stopArc(); this.ctx.hud.toast('Stub! Press <b>R</b> for a new rod', ''); }
    }
    if (this.arcOn && this.proc === 'tig' && el.L < 0.45 && !this.contaminated) {
      this.contaminated = true; this.defects.tungsten++;
      this.ctx.hud.toast('Dipped the tungsten! Arc is dirty — press <b>G</b> to regrind', 'bad');
      this.ctx.audio.crack(0.4, true);
    }
    this.arcT += rawDt; if (!this.arcOn) this.arcOffT += rawDt;

    // ---- physics -------------------------------------------------------------------
    const lx = this.hand.x + tx * 0.25, lz = this.hand.y + tz * 0.25; // arc landing (mm)
    this.landX = lx; this.landZ = lz;
    if (dt > 0) {
      const sootK = this.metalId === 'aluminum' ? (this.proc === 'tig' ? -0.6 : 1.2) : this.proc === 'tig' ? 0 : this.proc === 'stick' ? 0.35 : 0.22;
      const shieldOn = (this.proc !== 'stick') && (this.arcOn || this.arcOffT < this.amps / 40); // post-flow ≈ 1 s per 10 A (TIG), shorter on MIG
      const cover = this.proc === 'mig' ? (1 - smooth(16, 26, this.height)) : 1;
      if (this.arcOn) { this.shX = lx; this.shZ = lz; }
      const arc = {
        on: this.arcOn, x: lx, z: lz, q: this.arcOn ? el.q : 0, rb: el.rb, bottomFrac: P.bottom,
        shieldOn, shieldR: P.shieldR * cover, shieldX: this.shX ?? lx, shieldZ: this.shZ ?? lz, shieldDir: this.dir,
        slagShield: this.proc === 'stick', soot: this.arcOn ? sootK : 0,
      };
      if (this.arcOn || this.sim.maxT > 28 || this.quenchT > 0) {
        this.sim.step(dt, arc);
        if (this.quenchT > 0) { this.quenchT -= dt; this.sim.quench(dt, 2.2); }
        this.heatDirty = true;
      }
      if (this.arcOn) this._weldTick(dt, t, el, P);
      if (this.sim.newHoles > 0) this._burnThrough();
    }

    this._updateTorch(t, el, hEff);
    this._fx(dt, t, el, P);
    this._audio(dt, t, el);
    this._updateBalls(dt);
    // helmet: auto-darkening, 0.3 s light-state delay
    engine.helmetTarget = this.arcOn || this.arcOffT < 0.3 ? 1 : 0;
    this._inspect(rawDt);
    if (this.heatDirty) { this._uploadHeat(); this.heatDirty = false; }
    if (this.sim.dirty.x1 >= 0) this._uploadBead();
    this.hudT -= rawDt;
    if (this.hudT <= 0) { this.hudT = 1 / 12; this._readouts(el); this._laserDraw(); this.machine.draw(this.proc, el.I, el.V, this.arcOn, METALS[this.metalId].symbol); }
  }

  idle(dt) {
    this.arcLight.intensity = 0; this.poolLight.intensity = 0;
    // keep cooling the coupon cheaply while the player is elsewhere
    this._idleK = (this._idleK || 0) + 1;
    if (this.sim.maxT > 40 && this._idleK % 4 === 0 && dt > 0) { this.sim.step(Math.min(dt * 4, 0.2), null); this._uploadHeat(); }
  }

  // MIG: CV source, I from wire feed, stickout steals current; TIG: CC + pedal; Stick: drooping CC.
  _electrical(h) {
    const P = PROC[this.proc];
    let I, V, L, q, rb, Vopt = 0, stub = false;
    if (this.proc === 'mig') {
      const wfs = Math.max(1, (this.amps - 25) / 16);        // I ≈ 16·WFS[m/min] + 25 (0.9 mm wire)
      Vopt = 14 + wfs;                                       // V_opt ≈ 14 + WFS
      V = Vopt + this.vTrim;
      I = this.amps * clamp(1 - 0.02 * (h - 12), 0.55, 1.2);  // longer stickout → less current
      L = clamp(2 + 0.6 * this.vTrim + 0.05 * (h - 12), 0.3, 9);
      stub = this.vTrim < -2.2 || h < 6.5;
      this.wfs = wfs;
    } else if (this.proc === 'tig') {
      L = h; I = this.amps; V = 10 + 0.8 * L;                // V = V0 + E·L, Ar: V0 10, E 0.8
    } else {
      L = h; I = this.amps * clamp(1 - 0.02 * (L - 3.2), 0.7, 1.1); V = 13 + 2.5 * L;
    }
    q = P.eta * V * I;                                        // q = η·V·I (W)
    rb = Math.max(1.6, 0.5 * (this.proc === 'mig' ? 0.9 : this.proc === 'tig' ? 2.4 : 3.2) + 0.6 * L + 0.9); // r_b ≈ 0.5·d + 0.6·L
    if (this.contaminated) rb *= 1.4;
    return { I, V, L, q, rb, Vopt, stub };
  }

  _vBand() {
    const P = PROC[this.proc];
    const s = (this.amps / P.ampDef) * (METAL_V[this.metalId] || 1) * (this.thick < 3 ? 1.25 : 1);
    return [P.v[0] * s, P.v[1] * s];
  }

  // ---- per-frame deposition, defects, scoring while arcing ------------------------
  _weldTick(dt, t, el, P) {
    const sim = this.sim;
    const pool = sim.measurePool(this.landX, this.landZ);
    this.pool = pool;
    // fusion width: blend the grid isotherm with Easterling's analytic w = 2√(2(q/v)/(π e ρc ΔT)) (§2.2)
    let w = pool.w;
    if (sim.alpha < 20 && w > 0) {
      const v = Math.max(0.8, this.vAlongAbs);
      const wa = 2 * Math.sqrt(2 * (el.q / v) / (Math.PI * Math.E * sim.rhoC * (sim.Tm - 20)));
      w = Math.sqrt(w * Math.min(wa, 3 * w));
    }
    this.poolW += (w - this.poolW) * (1 - Math.exp(-dt / 0.1)); // pool thermal inertia τ ≈ 0.1 s
    this.ampHist.push(this.amps); if (this.ampHist.length > 90) this.ampHist.shift();
    const [vlo, vhi] = this._vBand();
    const Lb = P.hBand; const hval = this.proc === 'mig' ? this.height : el.L;
    const unstable = Math.abs(hval - (Lb[0] + Lb[1]) / 2) / ((Lb[1] - Lb[0]) / 2);
    const arcBad = clamp(unstable - 1, 0, 3) + (this.proc === 'mig' ? Math.abs(this.vTrim) / 2.5 : 0) + (this.contaminated ? 1.2 : 0);
    this.arcBad = arcBad;

    // ripple events: λ = v / f (§2.4)
    let event = false, vol = 0;
    const f = P.ripHz * (1 + (Math.random() - 0.5) * 0.6 * Math.min(1, arcBad));
    if (this.proc !== 'tig') {
      this.ripPhase += f * dt;
      if (this.ripPhase >= 1) { this.ripPhase -= 1; event = true; }
      if (this.proc === 'mig') vol = 0.96 * (Math.PI * 0.45 * 0.45) * (this.wfs * 1000 / 60) / f; // A_d·λ = ε·(πd²/4)·WFS / f
      else vol = 0.65 * (Math.PI * 1.6 * 1.6) * (0.045 * this.amps) / f;                         // stick burn-off
      if (el.stub) { vol *= 1.0; }
    } else {
      // TIG: autogenous puddle pulses between dabs, real metal only from dabs
      this.ripPhase += 2.2 * dt;
      if (this.ripPhase >= 1) { this.ripPhase -= 1; event = true; vol = 0; }
      if (this.dabT >= 0.05 && !this.dabDone) {
        this.dabDone = true; event = true; vol = Math.PI * 1.2 * 1.2 * 3.0; // π(d_f/2)²·Δl, 2.4 mm rod, 3 mm dab
        this.rodLen -= 3; if (this.rodLen < 100) this.rodLen = 450;
        const r = Math.max(2, this.poolW / 2);
        for (let bi = Math.round(this.landX - r - SCORE_X0); bi <= Math.round(this.landX + r - SCORE_X0); bi++) if (bi >= 0 && bi < NBINS) this.bins.dab[bi] = 1;
        this.dabTimes.push(t); if (this.dabTimes.length > 8) this.dabTimes.shift();
        if (pool.w < 1.5) { this._popText('cold dab', '#9ab'); this.ctx.audio.tink(0.9, 0.1); }
        else this.ctx.audio.hiss({ dur: 0.12, vol: 0.08, freq: 6000 });
        if (el.L < 1.1 && Math.random() < 0.5 && !this.contaminated) {
          this.contaminated = true; this.defects.tungsten++;
          this.ctx.hud.toast('Filler touched the tungsten! Press <b>G</b> to regrind', 'bad');
        }
      }
    }
    if (event) {
      const Rpool = this.poolW / 2;
      const cold = Rpool < P.rMin * 0.75 && vol > 0;
      const R = Math.max(Rpool * 1.12, cold ? P.rMin * 0.8 : P.rMin); // wetted width w_wet ≈ 1.1·w_fusion (§2.5)
      const toe = clamp(Rpool / P.rMin, 0, 1);
      let cx = pool.area > 0.3 ? pool.cx : this.landX, cz = pool.area > 0.3 ? pool.cz : this.landZ;
      const dd = Math.hypot(cx - this.landX, cz - this.landZ);
      if (dd > R) { cx = this.landX + (cx - this.landX) * R / dd; cz = this.landZ + (cz - this.landZ) * R / dd; }
      const prev = this.lastDime;
      const ds = prev ? Math.hypot(cx - prev.x, cz - prev.z) : R;
      const Ad = vol / Math.max(ds, 0.15 * R);                      // deposit area per mm
      let H = clamp(1.5 * Ad / (2 * R), 0, Math.min(1.7 * R, 5));    // h = 1.5·A_d / w
      if (cold) H *= 1.35;                                           // ropey convex cold bead
      if (el.stub) H *= 1.25;
      const Pe = this.vAlongAbs * 2 * R / (2 * sim.alpha);           // Péclet → chevrons when fast
      const elong = clamp(Pe / 4, 0, 1.6);
      const ripA = clamp(((this.proc === 'stick' ? 0.15 : 0.09) + Math.random() * 0.05) * Math.max(H, this.proc === 'tig' ? 0.25 : 0.6) * (1 + (Math.random() - 0.3) * Math.min(1.5, arcBad)), 0.015, 0.45);
      // undercut depth (§P1.9): long arc, high volts, too fast, too hot
      const vr = this.vAlongAbs / vhi;
      const du = clamp(0.35 * (Math.max(0, (el.L - Lb[1] * (this.proc === 'mig' ? 1.6 : 1)) / Lb[1]) * 1.5 + Math.max(0, vr - 1.25) * 1.5
        + Math.max(0, el.I / PROC[this.proc].amps[1] - 0.75) * 2 + (this.proc === 'mig' ? Math.max(0, this.vTrim - 1.5) / 2 : 0)), 0, 0.8);
      const slag = this.proc === 'stick' ? 0.9 + Math.random() * 0.5 : 0;
      sim.depositDime({ cx, cz, px: prev ? prev.x : undefined, pz: prev ? prev.z : undefined, R, H, ripA, dirX: this.dir, dirZ: 0, elong, slag, undercut: du, toe, stack: true });
      if (prev && ds < 3 * R && vol > 0) { this.pitches.push(ds); }
      this.widths.push(2 * R);
      if (vol > 0 || this.proc !== 'tig' || !this.lastDime) this.lastDime = { x: cx, z: cz, H, R };
      const bi = Math.round(cx - SCORE_X0);
      if (bi >= 0 && bi < NBINS) { if (cold) this.bins.cold[bi] = 1; if (du > 0.2) this.bins.under[bi] = 1; }
    }

    // porosity hazard: long arc / CTWD, steep angles, lost gas, contamination (§1.7, P1.9)
    const ds = this.vAlongAbs * dt;
    const gasLost = this.proc === 'mig' ? smooth(18, 28, this.height) : 0;
    const pr = 0.003 * ds + (Math.max(0, unstable - 1.2) * 0.25 + Math.max(0, Math.abs(this.travelAngle) - 25) * 0.04 + gasLost * 1.2 + (this.contaminated ? 0.6 : 0)) * dt * 2.5;
    if (pool.w > 1 && Math.random() < pr) {
      const r = 0.25 + Math.random() * 0.45;
      const back = (0.5 + Math.random() * 0.4) * Math.max(1.5, this.poolW / 2);
      sim.addPore(this.landX - this.dir * back, this.landZ + (Math.random() - 0.5) * this.poolW * 0.6, r, 0.35 + r * 0.6);
      this.defects.pores++;
    }

    // scoring bins sampled along the joint (§5.6)
    const bi = Math.round(this.landX - SCORE_X0);
    if (bi >= 0 && bi < NBINS && Math.abs(this.landZ) < 8) {
      const b = this.bins;
      const sSp = bandScore(this.vAlongAbs, vlo, vhi, (vhi - vlo));
      const sArc = bandScore(hval, Lb[0], Lb[1], (Lb[1] - Lb[0]));
      const sAng = 0.5 * bandScore(this.travelAngle * Math.sign(P.lean), Math.abs(P.lean) - 5, Math.abs(P.lean) + 5, 10) + 0.5 * bandScore(Math.abs(this.workAngle), 0, 5, 10);
      const sAim = bandScore(Math.abs(this.landZ), 0, 1, 2);
      b.n[bi]++; b.sp[bi] += sSp; b.arc[bi] += sArc; b.ang[bi] += sAng; b.aim[bi] += sAim;
      this.live = { sSp, sArc, sAng, sAim };
    }
    // LASER trace ring buffer: normalised errors (0 = centre of band, ±1 = tolerance)
    const ln = this.laserN % 240;
    this.laser[ln * 3] = clamp((this.vAlongAbs - (vlo + vhi) / 2) / ((vhi - vlo) / 2), -3, 3);
    this.laser[ln * 3 + 1] = clamp((hval - (Lb[0] + Lb[1]) / 2) / ((Lb[1] - Lb[0]) / 2), -3, 3);
    this.laser[ln * 3 + 2] = clamp((this.travelAngle - P.lean) / 5, -3, 3);
    this.laserN++;
  }

  _binQ(i) {
    const b = this.bins, n = b.n[i];
    if (!n) return 0;
    return Math.pow(b.sp[i] / n, 0.3) * Math.pow(b.arc[i] / n, 0.25) * Math.pow(b.ang[i] / n, 0.2) * Math.pow(b.aim[i] / n, 0.25);
  }

  _burnThrough() {
    const c = this.sim.lastHole;
    const x = HEAT.x0 + ((c % HEAT.nx) + 0.5) * HEAT.dx, z = HEAT.z0 + (((c / HEAT.nx) | 0) + 0.5) * HEAT.dx;
    this.ctx.sparks.emit({ pos: this.world(x / 1000, TABLE_TOP - 0.001, WORK_Z + z / 1000), dir: new THREE.Vector3(0, -1, 0), spread: 0.4, speed: [0.2, 1.2], count: 6, temp: [1500, 1750], life: [0.6, 1.4], size: 0.0016, drag: 0.3, cool: 0.6 });
    const now = performance.now();
    if (!this._holeToastT || now - this._holeToastT > 1500) {
      this._holeToastT = now;
      this.ctx.hud.toast('BURN-THROUGH! Too much heat for this thickness — speed up or drop the amps', 'bad');
      this.ctx.audio.crack(0.3, false);
      this.ctx.engine.addTrauma(0.15);
    }
  }

  // ---- automation helper -------------------------------------------------------------
  _autoStep(dt) {
    const a = this.auto;
    const [vlo, vhi] = this._vBand();
    const v = a.speed ?? (vlo + vhi) / 2;
    a.t += dt;
    const x = a.x0 + Math.sign(a.x1 - a.x0) * v * a.t;
    const done = (a.x1 > a.x0 ? x >= a.x1 : x <= a.x1) || (a.stopAt != null && a.t >= a.stopAt);
    this.target.set(x, a.z + (a.weave ? Math.sin(a.t * 6) * a.weave : 0));
    this.trigger = !done;
    if (this.proc === 'tig' && !done) { a.dabAcc = (a.dabAcc || 0) + dt * a.dabHz; if (a.dabAcc >= 1) { a.dabAcc -= 1; this.dab(); } }
    if (done) { this.auto = null; this.trigger = false; }
  }

  // ======================================================================== torch visuals
  _updateTorch(t, el, h) {
    const P = this.proc;
    this.mig.root.visible = P === 'mig'; this.tig.root.visible = P === 'tig'; this.stinger.root.visible = P === 'stick';
    this.filler.root.visible = P === 'tig' && this.tool === 'torch';
    // electrode axis (tip → handle): tilted back against travel for push, forward for drag
    const ta = THREE.MathUtils.degToRad(this.travelAngle), wa = THREE.MathUtils.degToRad(this.workAngle);
    _v.set(-Math.sin(ta) * this.dir, Math.cos(ta) * Math.cos(wa), Math.sin(wa) + 0.0001).normalize();
    this.axis = this.axis || new THREE.Vector3();
    this.axis.copy(_v);
    const top = this.thick + this.sim.beadHeightAt(this.landX, this.landZ) * 0.7;
    const L = el.L;
    let tool;
    if (P === 'mig') { tool = this.mig; this.mig.setStickout(Math.max(1, h - L)); }
    else if (P === 'tig') tool = this.tig;
    else { tool = this.stinger; this.stinger.setLength(Math.max(52, this.electrode)); }
    tool.root.position.set(this.landX + _v.x * L, top + _v.y * L, this.landZ + _v.z * L);
    tool.root.quaternion.setFromUnitVectors(UP, _v);
    // stick tip / TIG rod glow
    if (P === 'stick') {
      const glow = this.arcOn ? 1700 : Math.max(20, (this._tipT || 20) - 400 * 0.016);
      this._tipT = glow;
      this.stinger.coreMat.emissive.copy(blackbody(glow, _col, 1.6));
    }
    if (P === 'tig') {
      // filler rod enters the leading edge of the pool at ~18° (§1.4); dab = quick in-and-out
      let dabK = 0;
      if (this.dabT >= 0) { this.dabT += 0.016; dabK = Math.sin(clamp(this.dabT / 0.12, 0, 1) * Math.PI); if (this.dabT > 0.12) this.dabT = -1; }
      const lead = Math.max(2.5, this.poolW / 2 + 1.5) * (1 - dabK * 0.55);
      const rx = this.landX + this.dir * lead, rz = this.landZ + 1.5, ry = top + 1.8 - dabK * 1.4;
      const rdir = _v2.set(this.dir * Math.cos(0.32) * 0.92, Math.sin(0.32), 0.38).normalize();
      this.filler.root.position.set(rx, ry, rz);
      this.filler.root.quaternion.setFromUnitVectors(UP, rdir);
      this.filler.setLength(this.rodLen);
      const tipT = this.arcOn ? 900 + dabK * 700 : 20;
      this._rodT = (this._rodT || 20) + (tipT - (this._rodT || 20)) * 0.2;
      this.filler.tipMat.emissive.copy(blackbody(this._rodT, _col, 1.4));
    }
    // hammer
    if (this.hammer.visible) {
      let swing = 0;
      if (this.hammerAnim >= 0) { this.hammerAnim += 0.016; swing = Math.sin(clamp(this.hammerAnim / 0.18, 0, 1) * Math.PI); if (this.hammerAnim > 0.18) this.hammerAnim = -1; }
      const hx = this.hasPointer ? this.target.x : 0, hz = this.hasPointer ? this.target.y : 0;
      // chisel edge hovers above the strike point; handle rises away from the viewer
      this.hammer.position.set(hx, this.thick + 3 + 30 * (1 - swing), hz - 2);
      this.hammer.rotation.set(-0.55 - swing * 0.35, -0.6, 0.25);
    }
    // torch cable: anchor → slack loop → machine
    tool.root.updateMatrixWorld(true);
    tool.cableAnchor.getWorldPosition(_v); _v.x -= this.x;
    const a0 = this._cp0 || (this._cp0 = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    a0[0].copy(_v);
    a0[1].set(_v.x - 0.05, _v.y + 0.02, _v.z + 0.12);
    a0[2].set(_v.x * 0.5 - 0.35, TABLE_TOP - 0.25, 0.42);
    a0[3].set(-0.7, 0.05, 0.35);
    a0[4].copy(this.machine.outlet);
    this.torchCable.update(a0);
  }

  // ======================================================================== FX
  _fx(dt, t, el, P) {
    const { sparks, smoke, engine } = this.ctx;
    const wx = this.x + this.landX / 1000, wy = TABLE_TOP + (this.thick + 1) / 1000, wz = WORK_Z + this.landZ / 1000;
    const u = this.couponMat.userData.uniforms;
    if (this.arcOn) {
      const flick = this.proc === 'tig' ? 0.92 + 0.08 * Math.sin(t * 90) * Math.random() : this.proc === 'mig' ? 0.65 + 0.55 * Math.random() : 0.5 + 0.8 * Math.random();
      const bad = clamp(this.arcBad || 0, 0, 2);
      const fl = flick * (1 - 0.35 * bad * Math.random());
      const col = this.contaminated ? [0.7, 1.0, 0.55] : ARC_COL[this.proc];
      // plasma column along the electrode axis
      const L = Math.max(0.4, el.L);
      this.arcCol.visible = this.arcGlow.visible = true;
      this.arcCol.position.set(this.landX, this.thick + 0.2, this.landZ);
      this.arcCol.quaternion.setFromUnitVectors(UP, this.axis);
      const spread = el.rb * (this.proc === 'stick' ? 1.2 : 1.0) * (1 + 0.3 * bad);
      this.arcCol.scale.set(spread, L, spread);
      this.arcCol.material.uniforms.uColor.value.setRGB(col[0], col[1], col[2]);
      this.arcCol.material.uniforms.uI.value = 22 * fl * (el.I / 120);
      this.arcGlow.position.set(this.landX + this.axis.x * L * 0.4, this.thick + 0.2 + this.axis.y * L * 0.4, this.landZ + this.axis.z * L * 0.4);
      this.arcGlow.scale.setScalar(20 + el.I * 0.04);
      const gu = this.arcGlow.material.uniforms;
      gu.uColor.value.setRGB(col[0], col[1], col[2]);
      gu.uCore.value = 2400 * fl * (0.5 + el.I / 240);
      gu.uHalo.value = 3 * fl * (0.5 + el.I / 240);
      gu.uHaloCol.value.setRGB(this.proc === 'stick' ? 1.0 : 0.55, this.proc === 'stick' ? 0.55 : 0.45, this.proc === 'stick' ? 0.25 : 1.0);
      // arc light: the flicker drives the whole bay (§4.1)
      this.arcLight.color.setRGB(col[0], col[1], col[2]);
      this.arcLight.intensity = (5 + el.I * 0.16) * fl;
      this.arcLight.position.set(wx + this.axis.x * 0.012, wy + 0.012, wz + this.axis.z * 0.012);
      u.uArc.value.set(this.landX, this.landZ, 0.25 + el.I / 400, Math.max(1.6, el.rb * 0.8));
      // spatter (§4.3): short hot droplets that bounce on the table
      const rate = P.spatter * (1 + 2.2 * clamp(this.arcBad || 0, 0, 3) + (el.stub ? 4 : 0)) * (this.metalId === 'aluminum' ? 0.5 : 1);
      const n = Math.floor(rate * dt + Math.random());
      if (n > 0 && dt > 0) {
        _v.set(-this.dir * 0.4, 1, 0.25).normalize();
        sparks.emit({ pos: _v2.set(wx, wy + 0.001, wz), dir: _v, spread: 1.15, speed: [1.2, 4.2], count: n, temp: [1750, 2350], life: [0.2, 0.75], size: 0.0007, drag: 0.9, cool: 1.3, jitter: 0.002 });
        for (let k = 0; k < n; k++) if (Math.random() < 0.07) this._stickBall();
      }
      if (this.proc === 'stick' && Math.random() < 0.3) sparks.emit({ pos: _v2.set(wx, wy + 0.002, wz), dir: UP, spread: 0.9, speed: [0.6, 1.8], count: 2, temp: [1300, 1500], life: [0.3, 0.6], size: 0.0012, drag: 1.5 });
      // fume plume lit by the arc (§4.4)
      if (dt > 0 && Math.random() < P.fume * dt * (this.metalId === 'aluminum' && this.proc === 'mig' ? 2 : 1)) {
        smoke.emit({ pos: _v2.set(wx, wy + 0.008, wz), vel: { x: 0, y: 0.25, z: 0 }, spread: 0.006, velSpread: 0.06, count: 1, size: [0.008, 0.11], life: 2.4, opacity: this.proc === 'stick' ? 0.22 : 0.14, color: [0.42, 0.4, 0.37], buoyancy: 0.3, glow: 0.35 });
      }
      engine.heatSource(_v2.set(wx, wy + 0.01, wz), 0.035, 0.9);
      // stubbing shake
      if (el.stub && Math.random() < 0.25) engine.addTrauma(0.05);
    } else {
      this.arcLight.intensity = 0;
      u.uArc.value.z = 0;
    }
    // hot metal glow light + heat haze on the cooling bead
    const hot = clamp((this.sim.maxT - 500) / 1200, 0, 1) * (this.metalId === 'aluminum' ? 0.25 : 1);
    if (hot > 0) {
      blackbodyChroma(Math.min(this.sim.maxT, 1500), _col);
      this.poolLight.color.copy(_col);
      this.poolLight.intensity = hot * hot * 1.6;
      const px = this.lastDime ? this.lastDime.x : this.landX, pz = this.lastDime ? this.lastDime.z : this.landZ;
      this.poolLight.position.set(this.x + px / 1000, TABLE_TOP + (this.thick + 12) / 1000, WORK_Z + pz / 1000);
      if (!this.arcOn) engine.heatSource(_v2.set(this.poolLight.position.x, TABLE_TOP + 0.01, this.poolLight.position.z), 0.03, hot * 0.6);
    } else this.poolLight.intensity = 0;
  }

  _stickBall() {
    const B = this.balls;
    const i = B.n < 600 ? B.n++ : Math.floor(Math.random() * 600);
    const a = Math.random() * Math.PI * 2, r = 3 + Math.pow(Math.random(), 1.7) * 38;
    const x = this.landX + Math.cos(a) * r - this.dir * Math.random() * 6, z = this.landZ + Math.sin(a) * r * 0.8;
    const onPlate = Math.abs(x) < 80 && Math.abs(z) < 80;
    const rad = 0.18 + Math.random() * Math.random() * 0.5;
    B.x[i] = x; B.z[i] = z; B.r[i] = rad; B.t[i] = 1500;
    B.y[i] = onPlate ? this.thick + Math.max(0, this.sim.beadHeightAt(x, z)) + rad * 0.55 : rad * 0.55;
    B.dirty = true;
    this.defects.spatter++;
  }

  _updateBalls(dt) {
    const B = this.balls, S = this.spat;
    let hot = false;
    for (let i = 0; i < B.n; i++) if (B.t[i] > 30) { B.t[i] = 20 + (B.t[i] - 20) * Math.exp(-dt * 1.4); hot = true; }
    if (!B.dirty && !hot) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < B.n; i++) {
      m.makeScale(B.r[i], B.r[i] * 0.8, B.r[i]); m.setPosition(B.x[i], B.y[i], B.z[i]);
      S.mesh.setMatrixAt(i, m); S.temps.array[i] = B.t[i];
    }
    S.mesh.count = B.n;
    S.mesh.instanceMatrix.needsUpdate = true; S.temps.needsUpdate = true;
    B.dirty = false;
  }

  // ======================================================================== audio
  _audio(dt, t, el) {
    const { audio } = this.ctx;
    if (this.arcOn && this.arcLoop) {
      const bad = clamp(this.arcBad || 0, 0, 3);
      const jit = bad > 0.3 ? (Math.random() - 0.5) * bad : 0;
      if (this.proc === 'mig') {
        // steady "frying bacon" when V/WFS & CTWD are right; erratic when the arc is long
        this.arcLoop.set({ vol: clamp(0.45 + el.I / 600 + jit * 0.25, 0.1, 0.9), rate: clamp(0.85 + el.I / 700 + jit * 0.4, 0.4, 1.8), freq: 2200 + el.V * 40 });
        if (bad > 0.4 && Math.random() < bad * 6 * dt) this._pop(0.35 + 0.2 * bad, 900 + Math.random() * 900);
        if (el.stub && Math.random() < 14 * dt) this._pop(0.5, 400);
      } else if (this.proc === 'tig') {
        this.arcLoop.set({ vol: clamp(0.12 + el.I / 500, 0.05, 0.6), rate: 0.9 + el.I / 900, freq: 3000 + el.I * 6 + (this.metalId === 'aluminum' ? 1500 : 0) });
        if (this.contaminated && Math.random() < 10 * dt) this._pop(0.25, 2500);
      } else {
        this.arcLoop.set({ vol: clamp(0.5 + jit * 0.3, 0.15, 0.95), rate: clamp(0.9 + jit * 0.5, 0.4, 1.8), freq: 2000 + el.L * 150 });
        if (Math.random() < (4 + bad * 10) * dt) this._pop(0.2 + 0.25 * bad, 700 + Math.random() * 1200);
      }
    }
    // TIG dab metronome
    if (this.proc === 'tig' && this.arcOn && this.metronome) {
      this._metro = (this._metro || 0) + dt * 1.6;
      if (this._metro >= 1) { this._metro -= 1; this._click(); }
    }
    // cooling: sizzle + thermal-contraction tinks
    const hot = this.sim.maxT;
    if (!this.arcOn && hot > 350) {
      if (!this.coolLoop) this.coolLoop = audio.loop('weldcool', 'boil');
      this.coolLoop.set({ vol: clamp((hot - 350) / 1600, 0, 0.18), freq: 5500 });
    } else if (this.coolLoop) { this.coolLoop.stop(); this.coolLoop = null; }
    if (!this.arcOn && hot > 120 && hot < 900 && Math.random() < 1.4 * dt) audio.tink(0.75 + Math.random() * 0.4, 0.04 + Math.random() * 0.03, (Math.random() - 0.5) * 0.4);
  }

  _pop(gain, freq) {
    const a = this.ctx.audio;
    if (!a.ctx || !a.noise) return;
    const ctx = a.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = a.noise;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.9;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    src.connect(f).connect(g).connect(a.dry);
    src.start(t, Math.random() * 2, 0.06);
  }

  _click() {
    const a = this.ctx.audio;
    if (!a.ctx) return;
    const ctx = a.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.frequency.value = 1900;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.03, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    o.connect(g).connect(a.dry); o.start(t); o.stop(t + 0.04);
  }

  _popText(txt, color) {
    const s = this.toScreen(this.world(this.landX / 1000, TABLE_TOP + 0.02, WORK_Z + this.landZ / 1000));
    this.ctx.hud.pop(txt, s.x, s.y - 40, color, 0.8);
  }

  // ======================================================================== textures
  _uploadHeat() {
    const s = this.sim, d = this.heatTex.image.data;
    const T = s.T1, ox = s.oxPeak, so = s.soot, ho = s.hole;
    for (let c = 0, o = 0; c < s.N; c++, o += 4) {
      d[o] = toHalf(T[c]); d[o + 1] = toHalf(ox[c]); d[o + 2] = toHalf(so[c]); d[o + 3] = toHalf(ho[c]);
    }
    this.heatTex.needsUpdate = true;
  }

  _uploadBead() {
    const s = this.sim, dr = s.dirty, d = this.beadTex.image.data, NX = BEADG.nx;
    if (dr.x1 < 0) return;
    for (let j = Math.max(0, dr.z0); j <= Math.min(BEADG.nz - 1, dr.z1); j++) {
      for (let i = Math.max(0, dr.x0); i <= Math.min(NX - 1, dr.x1); i++) {
        const c = j * NX + i, o = c * 4;
        d[o] = toHalf(s.base[c] + s.rip[c] * s.ripA[c] - s.groove[c] - s.pit[c]);
        d[o + 1] = toHalf(s.mask[c]); d[o + 2] = toHalf(s.pit[c]); d[o + 3] = toHalf(s.slag[c]);
      }
    }
    s.clearDirty();
    this.beadTex.needsUpdate = true;
  }

  // ======================================================================== HUD readouts
  _readouts(el) {
    const P = PROC[this.proc];
    const [vlo, vhi] = this._vBand();
    const hv = this.proc === 'mig' ? this.height : el.L;
    const okV = this.vAlongAbs >= vlo && this.vAlongAbs <= vhi;
    const okH = hv >= P.hBand[0] && hv <= P.hBand[1];
    const HI = this.vAlongAbs > 0.5 ? P.eta * el.V * el.I / this.vAlongAbs / 1000 : null; // kJ/mm = η·V·I / v
    const s = this.score();
    const items = [
      { label: 'Process', value: `${P.label} · ${METALS[this.metalId].name}` },
      { label: 'Current', value: `${el.I.toFixed(0)} A`, bar: (el.I - P.amps[0]) / (P.amps[1] - P.amps[0]), barColor: '#7cc8f0' },
      { label: 'Voltage', value: `${el.V.toFixed(1)} V${this.proc === 'mig' ? ` (opt ${el.Vopt.toFixed(1)})` : ''}` },
      { label: 'Travel speed', value: `${this.vAlongAbs.toFixed(1)} mm/s  [${vlo.toFixed(1)}–${vhi.toFixed(1)}]`, color: okV ? '#7cf0a0' : '#f0a040', bar: this.vAlongAbs / (vhi * 1.6), mark: ((vlo + vhi) / 2) / (vhi * 1.6), barColor: okV ? '#7cf0a0' : '#f0a040' },
      { label: P.hName, value: `${hv.toFixed(1)} mm  [${P.hBand[0]}–${P.hBand[1]}]`, color: okH ? '#7cf0a0' : '#f0a040', bar: hv / (P.hBand[1] * 1.8), mark: ((P.hBand[0] + P.hBand[1]) / 2) / (P.hBand[1] * 1.8), barColor: okH ? '#7cf0a0' : '#f0a040' },
      { label: 'Travel / work angle', value: `${this.travelAngle >= 0 ? 'push' : 'drag'} ${Math.abs(this.travelAngle).toFixed(0)}° · ${this.workAngle.toFixed(0)}°`, color: Math.abs(this.travelAngle - P.lean) < 5 ? '#7cf0a0' : '#f0a040' },
      { label: 'Heat input', value: HI != null ? `${HI.toFixed(2)} kJ/mm` : '—' },
      { label: 'Pool width', value: this.arcOn ? `${this.poolW.toFixed(1)} mm` : '—' },
      { label: 'Peak temp', value: `${this.sim.maxT.toFixed(0)} °C` },
      ...(this.proc === 'stick' ? [{ label: 'Electrode', value: `${Math.max(0, this.electrode - 50).toFixed(0)} mm left`, bar: (this.electrode - 50) / 300 }] : []),
      ...(this.proc === 'tig' ? [{ label: 'Tungsten', value: this.contaminated ? 'CONTAMINATED (G)' : 'sharp', color: this.contaminated ? '#f07c7c' : '#7cf0a0' }] : []),
      { label: 'Seam fused', value: `${(s.coverage * 100).toFixed(0)} %`, bar: s.coverage, barColor: '#ffd27a' },
      { label: 'Weld score', value: `${(s.quality * 100).toFixed(0)}`, bar: s.quality, barColor: '#ffd84a' },
    ];
    this.ctx.hud.setReadouts(items);
  }

  _laserDraw() {
    const cv = this.laserCanvas;
    if (!cv || !cv.isConnected) return;
    const g = cv.getContext('2d'), W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const lanes = [['#7cf0a0', 'SPD'], ['#7cc8f0', 'ARC'], ['#f0a0f0', 'ANG']];
    const lh = H / 3;
    for (let k = 0; k < 3; k++) {
      const cy = lh * k + lh / 2;
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, cy - lh * 0.22, W, lh * 0.44);
      g.strokeStyle = 'rgba(255,80,60,0.6)'; g.beginPath(); g.moveTo(0, cy); g.lineTo(W, cy); g.stroke();
      g.strokeStyle = lanes[k][0]; g.lineWidth = 1.4; g.beginPath();
      const n = Math.min(240, this.laserN);
      for (let i = 0; i < n; i++) {
        const idx = (this.laserN - n + i) % 240;
        const y = cy - this.laser[idx * 3 + k] * lh * 0.22;
        const x = W - (n - i) * (W / 240);
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = lanes[k][0]; g.font = '9px monospace'; g.fillText(lanes[k][1], 3, cy - lh * 0.25);
    }
  }

  // ======================================================================== scoring
  /** VRTEX-style score (§5.6): weighted geometric mean of parameters × coverage × consistency × (1 − defects). */
  score() {
    const b = this.bins, sim = this.sim;
    let n = 0, sp = 0, arc = 0, ang = 0, aim = 0, cold = 0, under = 0, nodab = 0;
    for (let i = 0; i < NBINS; i++) {
      if (b.n[i] > 0) { n++; sp += b.sp[i] / b.n[i]; arc += b.arc[i] / b.n[i]; ang += b.ang[i] / b.n[i]; aim += b.aim[i] / b.n[i]; }
      cold += b.cold[i]; under += b.under[i];
      if (this.proc === 'tig' && b.n[i] > 0 && !b.dab[i]) nodab++;
    }
    let fused = 0, root = 0;
    for (let i = 0; i < NBINS; i++) { const hi = i + (SCORE_X0 - HEAT.x0); fused += sim.fused[hi]; root += sim.root[hi]; }
    const coverage = fused / NBINS;
    const m = (x) => (n ? x / n : 0);
    const S = { speed: m(sp), arc: m(arc), angle: m(ang), aim: m(aim) };
    const param = n ? Math.pow(Math.max(0.01, S.speed), 0.3) * Math.pow(Math.max(0.01, S.arc), 0.25) * Math.pow(Math.max(0.01, S.angle), 0.2) * Math.pow(Math.max(0.01, S.aim), 0.25) : 0;
    const cv = (arr) => { if (arr.length < 5) return 0; let a = 0; for (const x of arr) a += x; a /= arr.length; let v = 0; for (const x of arr) v += (x - a) ** 2; return Math.sqrt(v / arr.length) / (a || 1); };
    const widthCV = cv(this.widths), pitchCV = cv(this.pitches);
    const consistency = clamp(1 - Math.max(0, widthCV - 0.05) * 2.5 - Math.max(0, pitchCV - 0.15) * 0.6, 0.5, 1);
    // heat tint on stainless/titanium: unshielded oxide beyond the gold/straw band is a reject criterion
    let tint = 0;
    if (this.metalId === 'stainless' || this.metalId === 'titanium') {
      const lim = this.metalId === 'titanium' ? 480 : 540; let bad = 0, tot = 0;
      for (let j = 70; j < 90; j++) for (let i = 5; i < 155; i++) { const c = j * HEAT.nx + i; if (sim.peak[c] > 400) { tot++; if (sim.oxPeak[c] > lim) bad++; } }
      tint = tot ? bad / tot : 0;
    }
    const slagLeft = this.proc === 'stick' ? clamp(sim.totalSlag() / Math.max(1, sim.totalSlag() + this.chipped), 0, 1) : 0;
    const D = this.defects;
    const pen = Math.min(0.3, D.pores * 0.015) + Math.min(0.2, under * 0.004) + Math.min(0.3, cold * 0.006)
      + (sim.holeCount ? Math.min(0.5, 0.25 + sim.holeCount * 0.002) : 0) + Math.min(0.12, D.spatter * 0.0012)
      + D.craters * 0.03 + D.tungsten * 0.08 + tint * (this.metalId === 'titanium' ? 0.35 : 0.2)
      + (this.proc === 'tig' ? Math.min(0.25, nodab * 0.003) : 0) + slagLeft * 0.12 + D.sticks * 0.02;
    const quality = clamp(Math.pow(coverage, 1.2) * param * consistency * (1 - Math.min(0.9, pen)), 0, 1);
    return { quality, coverage, root: root / NBINS, S, widthCV, pitchCV, consistency, tint, slagLeft, pen, cold, under, nodab };
  }

  // ======================================================================== finish / reveal
  finish() {
    if (this.finished || this.ctx.hud.modalOpen) return;
    this._stopArc();
    this.trigger = false; this.auto = null;
    const s = this.score();
    if (s.coverage < 0.02 && this.widths.length < 3) { this.ctx.hud.toast('Lay down a bead first — hold LMB and drag along the seam', ''); return; }
    this.finished = true;
    const { engine, game, hud, audio } = this.ctx;
    // reveal: low glancing camera + an inspection light sweeping the bead (ripples glint)
    engine.flyTo([this.x + 0.035, TABLE_TOP + 0.075, WORK_Z + 0.12], [this.x - 0.012, TABLE_TOP + this.thick / 1000, WORK_Z], 1.3);
    this.inspectT = 0;
    audio.ui('good');
    const metal = this.metalId, P = PROC[this.proc], D = this.defects;
    const pct = (x) => `${(x * 100).toFixed(0)}%`;
    const avgW = this.widths.length ? this.widths.reduce((a, b) => a + b, 0) / this.widths.length : 0;
    const stats = [
      ['Process', `${P.name}`],
      ['Seam fused / root penetration', `${pct(s.coverage)} / ${pct(s.root)}`],
      ['Travel speed · arc · angle · aim', `${pct(s.S.speed)} · ${pct(s.S.arc)} · ${pct(s.S.angle)} · ${pct(s.S.aim)}`],
      ['Bead width (CV)', `${avgW.toFixed(1)} mm (${(s.widthCV * 100).toFixed(1)}%)`],
      ['Ripple pitch CV', `${(s.pitchCV * 100).toFixed(0)}%`],
      ['Porosity / undercut / cold lap', `${D.pores} pores · ${s.under} mm · ${s.cold} mm`],
      ['Spatter balls / craters', `${D.spatter} · ${D.craters}`],
      ['Burn-through', this.sim.holeCount ? `YES (${this.sim.holeCount} mm²)` : 'none'],
    ];
    if (this.proc === 'tig') stats.push(['Tungsten hits / unfilled', `${D.tungsten} · ${s.nodab} mm`]);
    if (this.proc === 'stick') stats.push(['Slag removed', pct(1 - s.slagLeft)]);
    if (metal === 'stainless' || metal === 'titanium') stats.push(['Heat tint beyond limit', pct(s.tint)]);
    const r = game.complete({ station: 'weld', metal, quality: s.quality, title: `${P.label} butt weld — ${METALS[metal].name}`, stats });
    game.bump('welds');
    setTimeout(() => {
      hud.showResult({ title: `${P.label} butt weld · ${METALS[metal].name} ${this.thick} mm`, grade: r.grade, stats: [['Weld score', `${(s.quality * 100).toFixed(0)} / 100`], ...stats], reward: r.reward,
        extra: '<div class="muted" style="margin-top:6px">Orbit with right-drag to admire the ripples · <b>N</b> for fresh coupons</div>' });
      audio.ui(r.grade === 'S' || r.grade === 'A' ? 'perfect' : 'good');
    }, 2300);
  }

  _inspect(dt) {
    if (this.inspectT === undefined || this.inspectT < 0) return;
    this.inspectT += dt;
    const k = clamp(this.inspectT / 3.2, 0, 1);
    if (k >= 1) { this.inspectT = -1; this.arcLight.intensity = 0; return; }
    // warm inspection lamp sweeping low along the bead so the stack of dimes catches the light
    const x = -75 + 150 * k;
    this.arcLight.color.setRGB(1, 0.92, 0.8);
    this.arcLight.intensity = 0.9 * Math.sin(k * Math.PI);
    this.arcLight.position.set(this.x + x / 1000, TABLE_TOP + 0.03, WORK_Z - 0.05);
  }
}
