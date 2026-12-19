// GRIND station — spark testing, abrasive cut-off, belt-grind & buff to a mirror.
//
//  ✨ Spark Test : pedestal bench grinder (Ø200 mm @ 3450 rpm → 36 m/s rim). Press a bar into the
//                 wheel; the spark stream follows each metal's spark-test signature (research/04
//                 §4.2). "Mystery metal" mini-game: name the hidden metal from its sparks.
//  🪚 Cut        : 14" abrasive chop saw (Ø355 @ 3800 rpm → 70 m/s). Plunge through a square bar;
//                 feed rate from metal strength, frictional heat conducted along the bar (1-D FD),
//                 temper colours at the cut, offcut hangs on a web then drops (rigid body).
//  🪞 Polish     : 2×72 belt grinder 80 → 220 → 600 → 1200 grit, then a rouge buff, then wipe the
//                 compound off for the mirror reveal. Per-texel scratch/roughness state, heat
//                 conduction & burn marks, quench pot.
import * as THREE from 'three';
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
import { METALS } from '../core/metals.js';
import { createHotMetalMaterial, addHeatAttribute } from '../core/hotmetal.js';
import { blackbodyChroma, heatName } from '../core/blackbody.js';
import { SparkFX, sparkSignature, dustColor } from '../sim/grind-sparks.js';
import { RigidBox } from '../sim/grind-rigid.js';
import { PolishSurface, createPolishMaterial, bladeGeometry, GRITS, SIZE } from '../sim/grind-polish.js';
import { buildProps, L } from '../sim/grind-props.js';

const BENCH_RPM = 3450, CHOP_RPM = 3800, BELT_SPEED = 25;
const SHUTTER = 1 / 40;
const KERF = 0.0032;
const CAM = {
  test: { p: [-0.5, 1.2, 1.55], t: [-0.95, 0.72, -0.3] },
  cut: { p: [1.05, 1.12, 1.2], t: [0.02, 0.62, -0.25] },
  polish: { p: [1.89, 1.36, 0.53], t: [1.70, 1.17, -0.1] },
  reveal: { p: [1.74, 1.36, 0.5], t: [1.6, 1.26, 0.14] },
};
const MYSTERY_POOL = ['mild', 'c1045', 'c1095', 'castiron', 'stainless', 'titanium', 'tungsten', 'wrought', 'meteoric', 'damascus', 'aluminum', 'copper', 'brass'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _col = new THREE.Color();

/** 1-D transient conduction along a bar from a heated end face (explicit FD):
 *  ∂T/∂t = α ∂²T/∂x² − h_c (T − T_air),  boundary flux q at x = 0,  α = k/(ρ·c_p). */
class Rod {
  constructor(n = 48, dx = 0.002) { this.n = n; this.dx = dx; this.T = new Float32Array(n); this.T2 = new Float32Array(n); this.peak = new Float32Array(n); this.reset(); }
  reset() { this.T.fill(20); this.peak.fill(20); }
  step(dt, q, m, loss = 0.006) {
    if (dt <= 0) return;
    const a = m.k / (m.density * m.cp), rc = m.density * m.cp;
    const lam = a / (this.dx * this.dx);
    const sub = Math.max(1, Math.ceil(lam * dt / 0.4)), h = dt / sub;
    const n = this.n;
    for (let s = 0; s < sub; s++) {
      const T = this.T, T2 = this.T2;
      for (let i = 0; i < n; i++) {
        const l = i > 0 ? T[i - 1] : T[i], r = i < n - 1 ? T[i + 1] : T[i];
        T2[i] = T[i] + h * lam * (l + r - 2 * T[i]) - h * loss * (T[i] - 20) + (i === 0 ? h * q / (rc * this.dx) : 0);
      }
      this.T = T2; this.T2 = T;
    }
    for (let i = 0; i < n; i++) if (this.T[i] > this.peak[i]) this.peak[i] = this.T[i];
  }
  _s(arr, d) { const f = d / this.dx; const i = Math.floor(f); if (i >= this.n - 1) return arr[this.n - 1]; if (i < 0) return arr[0]; const k = f - i; return arr[i] * (1 - k) + arr[i + 1] * k; }
  at(d) { return this._s(this.T, d); }
  peakAt(d) { return this._s(this.peak, d); }
  /** width of the band whose peak exceeded tC (temper-tint width) */
  bandAbove(tC) { let i = 0; while (i < this.n && this.peak[i] > tC) i++; return i * this.dx; }
}

/** Box bar along +x with length segments packed toward the heated end; heat attribute + per-vertex distance. */
function makeBar(len, s, segs, heated, center = false) {
  const g = new THREE.BoxGeometry(len, s, s, segs, 1, 1);
  const p = g.attributes.position, nrm = g.attributes.normal;
  const n = p.count;
  const dist = new Float32Array(n), face = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const u = (p.getX(i) + len / 2) / len;
    const w = heated === 'start' ? u * u : 1 - (1 - u) * (1 - u);
    const x = w * len;
    p.setX(i, center ? x - len / 2 : x);
    dist[i] = heated === 'start' ? x : len - x;
    face[i] = Math.abs(nrm.getX(i)) > 0.9 && dist[i] < 1e-4 ? 1 : 0;
  }
  g.computeBoundingSphere(); g.computeBoundingBox();
  const heat = addHeatAttribute(g, 20, 0, 20, 0);
  return { geo: g, dist, face, heat };
}

export class GrindStation extends Station {
  constructor(ctx) {
    super(ctx, { id: 'grind', name: 'Grind', x: STATIONS_X.grind, icon: '⚙️' });
    this.mode = 'test';
    this.metalId = 'mild';
    this.pressing = false; this.pressTarget = 0.55; this.pressure = 0; this.autoPress = false;
    this.slow = false;
    this.rpm = { bench: 0, chop: 0, belt: 0, buff: 0 };
    this.power = true;
    this.loops = {};
    this.mystery = null;
    this.spawnAcc = 0;
    this.sparkRate = 0;
  }

  // ===================================================================== build
  build() {
    const { ctx } = this;
    this.fx = new SparkFX(ctx.sparks);
    this.props = buildProps(this.group);
    this.worldBoxes = this.props.boxes.map((b) => ({ min: b.min.clone().add(new THREE.Vector3(this.x, 0, 0)), max: b.max.clone().add(new THREE.Vector3(this.x, 0, 0)) }));

    // lights (no shadows; intensity only)
    this.contactLight = new THREE.PointLight(0xffa040, 0, 3.2, 2);
    this.contactLight.position.set(0, 1, 0);
    this.group.add(this.contactLight);
    this.revealLight = new THREE.SpotLight(0xfff4e6, 0, 3.5, 0.6, 0.75, 1.4);
    this.revealLight.position.set(1.25, 2.05, 0.75);
    this.revealLight.target.position.set(1.6, 1.15, -0.1);
    this.group.add(this.revealLight, this.revealLight.target);

    // ---- spark test sample bar (tip at local origin, axis +x = away from wheel)
    this.sample = makeBar(0.24, 0.016, 28, 'start');
    this.sampleMesh = new THREE.Mesh(this.sample.geo, createHotMetalMaterial(METALS.mild));
    this.sampleMesh.castShadow = true;
    this.sampleGroup = new THREE.Group();
    this.sampleGroup.add(this.sampleMesh);
    this.group.add(this.sampleGroup);
    this.sampleRod = new Rod(40, 0.0025);
    this.tipClean = 0; this.sampleGap = 0.03;
    // a gloved hand-ish grip block so the bar isn't floating
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.08, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a2c1e, roughness: 0.95 }));
    grip.position.set(0.2, 0, 0); grip.castShadow = true;
    this.sampleGroup.add(grip);

    // ---- cut workpiece (three meshes: long piece, web, offcut)
    this.cutMeshes = [];
    this.web = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), createHotMetalMaterial(METALS.mild));
    addHeatAttribute(this.web.geometry, 950, 0, 950, 0.4);
    this.group.add(this.web);
    this.leftRod = new Rod(48, 0.002); this.rightRod = new Rod(48, 0.002);
    this.wheelScale = 1;

    // ---- polish blade
    this.surf = new PolishSurface(METALS.mild);
    this.polishMat = createPolishMaterial(METALS.mild, this.surf);
    this.polishMat.envMap = ctx.scene.environment;
    this.blade = new THREE.Mesh(bladeGeometry(), this.polishMat);
    this.blade.castShadow = true;
    this.group.add(this.blade);
    this.rag = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.025), new THREE.MeshStandardMaterial({ color: 0xd9d2c0, roughness: 1 }));
    this.rag.visible = false;
    this.group.add(this.rag);
    // face-map HUD canvas
    this.mapEl = document.createElement('div');
    this.mapEl.style.cssText = 'position:absolute;right:14px;bottom:18px;padding:8px 10px;background:rgba(12,10,9,.72);border:1px solid rgba(255,255,255,.12);border-radius:10px;font:600 10px/1.4 sans-serif;color:#d8d0c0;letter-spacing:.08em;display:none;pointer-events:none;z-index:5';
    this.mapEl.innerHTML = '<div>BLADE FACE · <span id="gr-map-grit"></span></div>';
    this.mapCanvas = document.createElement('canvas'); this.mapCanvas.width = this.surf.W; this.mapCanvas.height = this.surf.H;
    this.mapCanvas.style.cssText = 'width:384px;height:96px;image-rendering:pixelated;display:block;margin-top:4px;border-radius:4px';
    this.mapEl.appendChild(this.mapCanvas);
    this.map2d = this.mapCanvas.getContext('2d');
    this.mapImg = this.map2d.createImageData(this.surf.W, this.surf.H);
    (document.getElementById('hud') || document.body).appendChild(this.mapEl);
    this.cubeRT = null;
    // reflection cards: emissive softboxes visible ONLY to the reflection probe (layer 7) —
    // the product-photography trick that makes a mirror read as a mirror
    this.cards = new THREE.Group();
    const card = (w, h, col, k, x, y, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide, fog: false }));
      m.position.set(x, y, z); m.lookAt(1.6, 1.25, 0.16); m.layers.set(7); this.cards.add(m); return m;
    };
    // studio sweep: a curved gradient wall around the front of the probe so a mirror never reads black
    {
      const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128;
      const g2 = cv.getContext('2d'), gr = g2.createLinearGradient(0, 128, 0, 0);
      gr.addColorStop(0, '#1a120c'); gr.addColorStop(0.35, '#3a3634'); gr.addColorStop(0.55, '#8a8885');
      gr.addColorStop(0.62, '#4a4c52'); gr.addColorStop(1, '#b8c0cc');
      g2.fillStyle = gr; g2.fillRect(0, 0, 4, 128);
      const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace;
      const sw = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 3.2, 28, 1, true, -1.45, 2.9),
        new THREE.MeshBasicMaterial({ map: tx, color: new THREE.Color(0.75, 0.75, 0.75), side: THREE.DoubleSide, fog: false }));
      sw.position.set(1.6, 1.45, 0.16); sw.layers.set(7); this.cards.add(sw);
    }
    card(1.6, 1.0, 0xfff3e2, 1.7, 2.1, 2.3, 1.55);     // big key softbox above/behind the viewer
    card(0.16, 1.6, 0xdfe8ff, 4.0, 0.7, 1.5, 1.2);      // cool window strip, left
    card(0.12, 1.2, 0xffffff, 3.0, 2.7, 1.4, 0.6);      // rim strip, right
    card(1.2, 0.35, 0xff8a3a, 1.6, 1.4, 0.6, 1.4);      // warm forge bounce, low
    this.group.add(this.cards);

    this.setMetal('mild', true);
    this.resetCut();
    this.resetPolish();
    this._placeSample(0.03);
  }

  // ===================================================================== metal / modes
  setMetal(id, silent = false) {
    if (!METALS[id]) return;
    this.metalId = id;
    this.metal = METALS[id];
    const rep = (mesh) => {
      const old = mesh.material;
      if (old && old.userData && old.userData.uniforms) this.ctx.hotMaterials.delete(old);
      const m = createHotMetalMaterial(this.metal);
      this.ctx.hotMaterials.add(m);
      mesh.material = m;
      return m;
    };
    rep(this.sampleMesh); rep(this.web);
    for (const m of this.cutMeshes) rep(m);
    this.sig = sparkSignature(id);
    this.fx.heatRate = this.sig ? (this.sig.T1 - this.sig.T0) * 2.5 : 0;
    this.surf.setMetal(this.metal);
    this.polishMat.color.setRGB(...this.metal.pbr.f0);
    this.polishMat.userData.uniforms.uTintK.value = this.surf.tintK;
    this.polishMat.userData.uniforms.uScaleColor.value.setRGB(...(this.metal.scaleColor || [0.1, 0.1, 0.1]));
    if (!silent) {
      if (this.mode === 'cut') this.resetCut();
      if (this.mode === 'polish') this.resetPolish();
      this.tipClean = 0; this.sampleRod.reset();
      this._paintSample();
      this.panel();
    }
  }

  setMode(mode, fly = true) {
    if (!CAM[mode]) return;
    if (this.mode !== mode) { this.ctx.sparks.clear(); this.fx.clear(); }
    this.mode = mode;
    this.pressing = false;
    if (mode !== 'test') this.mystery = null;
    if (fly) this._fly(mode);
    this.mapEl.style.display = mode === 'polish' && this.active ? 'block' : 'none';
    if (mode === 'polish' && !this.cubeRT) setTimeout(() => this._captureEnv(), 1400);
    this.panel();
    this.ctx.audio.ui();
  }

  _fly(key, dur = 1.2) {
    const c = CAM[key];
    this.ctx.engine.flyTo([c.p[0] + this.x, c.p[1], c.p[2]], [c.t[0] + this.x, c.t[1], c.t[2]], dur, { minDistance: 0.25, maxDistance: 3.5 });
  }

  // ===================================================================== enter / exit
  enter(params = {}) {
    const { ctx } = this;
    window.__grind = this;
    this.contract = params.contract || null;
    ctx.sparks.boxes = this.worldBoxes; ctx.sparks.floorY = 0;
    ctx.debris.boxes = this.worldBoxes; ctx.debris.floorY = 0;
    this.baseShutter = ctx.sparks.material.uniforms.uShutter.value || SHUTTER;
    let mode = this.mode;
    const metal = params.metal || (this.contract && this.contract.metal);
    if (metal && METALS[metal]) this.setMetal(metal, true);
    if (this.contract) {
      const m = this.contract.target && this.contract.target.mode;
      mode = m === 'identify' ? 'test' : m === 'polish' ? 'polish' : m === 'cut' ? 'cut' : mode;
    }
    this.mode = mode;
    this.power = true;
    this.resetCut(); this.resetPolish();
    this.tipClean = 0; this.sampleRod.reset(); this._paintSample();
    if (this.contract && this.contract.target && this.contract.target.mode === 'identify') this.startMystery(this.contract.metal);
    this.setMode(mode, true);
    ctx.hud.toast(`<b>Grind</b> — ${this.contract ? this.contract.title : 'Spark test · Cut · Polish'}`);
  }

  exit() {
    const { ctx } = this;
    for (const k of Object.keys(this.loops)) { this.loops[k].stop(); }
    this.loops = {};
    ctx.hud.meter(false);
    ctx.engine.slowmo = 1; this.slow = false;
    ctx.sparks.material.uniforms.uShutter.value = this.baseShutter || SHUTTER;
    this.mapEl.style.display = 'none';
    this.pressing = false;
    this.contactLight.intensity = 0; this.revealLight.intensity = 0;
  }

  // ===================================================================== HUD
  panel() {
    if (!this.active) return;
    const { hud, game } = this.ctx;
    const modeBtns = {
      type: 'buttons', label: 'Machine', buttons: [
        { label: '✨ Spark test', key: 'T', active: this.mode === 'test', onClick: () => this.setMode('test') },
        { label: '🪚 Cut-off', key: 'X', active: this.mode === 'cut', onClick: () => this.setMode('cut') },
        { label: '🪞 Polish', key: 'B', active: this.mode === 'polish', onClick: () => this.setMode('polish') },
      ],
    };
    const c = [modeBtns];
    const locked = !!(this.mystery || (this.contract && this.contract.metal));
    if (!locked) {
      c.push({ type: 'select', id: 'metal', label: 'Metal', options: hud.metalOptions(() => true, (id) => game.metalUnlocked(id)), value: this.metalId, onChange: (v) => { this.setMetal(v); } });
    } else if (!this.mystery) c.push({ type: 'text', html: `<div class="muted">Contract metal: <b>${this.metal.name}</b></div>` });
    if (this.mode === 'test') {
      if (this.mystery) {
        c.push({ type: 'text', html: `<div style="margin:4px 0"><b style="color:#ffd27a">🎲 Mystery sample</b><br><span class="muted">Grind it, read the sparks, name the metal.${this.mystery.wrong ? ` Wrong guesses: ${this.mystery.wrong}` : ''}</span></div>` });
        c.push({
          type: 'buttons', buttons: this.mystery.options.map((id) => ({
            id: 'g-' + id, label: METALS[id].name.replace(/ (A36|C110|C260|Ti-6Al-4V|1095\/15N20)$/, ''),
            onClick: (el) => { if (!el.disabled) this.guess(id, el); },
          })),
        });
      } else {
        c.push({ type: 'buttons', buttons: [{ label: '🎲 Mystery metal', key: 'M', primary: true, onClick: () => this.startMystery() }] });
        const sig = this.sig;
        c.push({ type: 'text', html: `<div class="muted" style="margin-top:6px">${sig ? '<b>Spark signature:</b> ' + sig.desc : '<b>No sparks:</b> non-ferrous metals don\'t burn in air — just grey dust and a loaded wheel.'}</div>` });
      }
    } else if (this.mode === 'cut') {
      c.push({ type: 'buttons', buttons: [{ label: '↺ New bar', key: 'R', onClick: () => this.resetCut() }] });
      c.push({ type: 'text', html: '<div class="muted">Keep the pressure meter in the <b style="color:#7cf0a0">green</b>: too light glazes the wheel, too hard stalls it, bends the cut and burns the steel blue.</div>' });
    } else {
      c.push({
        type: 'buttons', label: 'Abrasive', buttons: GRITS.slice(1).map((g, i) => ({
          id: 'grit' + (i + 1), label: g.label, active: this.surf.grit === i + 1, onClick: () => this.setGrit(i + 1),
        })),
      });
      c.push({ type: 'buttons', buttons: [
        { label: '💧 Quench', key: 'Q', onClick: () => this.quench() },
        { label: '✨ Wipe & finish', key: 'F', primary: this.surf.grit === 5, onClick: () => this.finishPolish() },
        { label: '↺ New blank', key: 'R', onClick: () => this.resetPolish() },
      ] });
      c.push({ type: 'text', html: '<div class="muted">Remove every scratch of the previous grit before moving on. Tilt (wheel) to cross-grind so leftovers show. Keep it cool — dunk before it straws.</div>' });
    }
    c.push({ type: 'toggle', id: 'slow', label: 'Slow-motion sparks (S)', value: this.slow, onChange: (v) => this.setSlow(v) });
    hud.setPanel('Grind · ' + (this.mode === 'test' ? 'Spark test' : this.mode === 'cut' ? 'Abrasive cut-off' : 'Belt & buff'), c);
    const hints = {
      test: 'Hold <b>LMB</b> to press the sample into the wheel · mouse <b>lower</b> = harder · <b>M</b> mystery · <b>S</b> slow-mo',
      cut: 'Hold <b>LMB</b> to plunge · mouse <b>height</b> = pressure (keep it green) · <b>R</b> new bar · <b>S</b> slow-mo',
      polish: 'Hold <b>LMB</b> to press on the belt · sweep <b>left/right</b> · wheel = tilt · <b>G</b> next grit · <b>Q</b> quench · <b>F</b> finish',
    };
    hud.setHint(hints[this.mode]);
  }

  setSlow(v) {
    this.slow = v;
    this.ctx.engine.slowmo = v ? 0.2 : 1;
    if (this.ctx.hud.controls.slow) this.ctx.hud.controls.slow.checked = v;
  }

  // ===================================================================== input
  _pressFromPointer() {
    if (this.autoPress) return;
    const y = this.ctx.input.pointerY / window.innerHeight;
    this.pressTarget = clamp((y - 0.18) / 0.64, 0.08, 1);
    const x = this.ctx.input.pointerX / window.innerWidth;
    this.sweepU = clamp((x - 0.22) / 0.56, -0.04, 1.04);
  }
  onPointerDown() { this._pressFromPointer(); this.pressing = true; }
  onPointerMove() { this._pressFromPointer(); }
  onPointerUp() { if (!this.autoPress) this.pressing = false; }
  onWheel(e) {
    if (this.mode !== 'polish') return false;
    this.tilt = clamp((this.tilt || 0) + Math.sign(e.deltaY) * 0.08, -0.7, 0.7);
    return true;
  }
  onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (k === 's') this.setSlow(!this.slow);
    else if (k === 't') this.setMode('test');
    else if (k === 'x') this.setMode('cut');
    else if (k === 'b') this.setMode('polish');
    else if (k === 'm' && this.mode === 'test' && !this.mystery) this.startMystery();
    else if (k === 'r') { if (this.mode === 'cut') this.resetCut(); else if (this.mode === 'polish') this.resetPolish(); }
    else if (k === 'q' && this.mode === 'polish') this.quench();
    else if (k === 'g' && this.mode === 'polish') this.setGrit(Math.min(5, this.surf.grit + 1));
    else if (k === 'f' && this.mode === 'polish') this.finishPolish();
    else if (k === ' ') { this.power = !this.power; this.ctx.audio.ui(); }
  }

  // automation helpers
  press(on, p) { this.autoPress = on; this.pressing = on; if (p !== undefined) this.pressTarget = p; }
  setPressure(p) { this.pressTarget = p; }
  setSweep(u) { this.sweepU = u; }

  // ===================================================================== audio
  _loop(name) {
    const a = this.ctx.audio;
    if (!a.ctx) return null;
    if (!this.loops[name]) this.loops[name] = a.loop('grind-' + name, 'grinder');
    return this.loops[name];
  }
  _motor(key, dt, maxRpm, load, active) {
    // spin-up τ ≈ 0.7 s, coast-down τ ≈ 2.5 s; load sags speed 10–30 %
    const target = active && this.power ? maxRpm * (1 - 0.28 * load) : 0;
    const tau = target > this.rpm[key] ? 0.7 : 2.5;
    this.rpm[key] += (target - this.rpm[key]) * (1 - Math.exp(-dt / tau));
    return this.rpm[key];
  }
  _sound(key, run, load, hard, fundamental) {
    const h = this._loop(key);
    if (!h) return;
    const slowK = this.slow ? 0.55 : 1;
    h.set({
      vol: (0.16 + 0.18 * load) * run,
      rpm: fundamental * (0.25 + 0.75 * run) * slowK,
      load: load * 0.6 * run,
      freq: (1500 + 2600 * hard) * (0.7 + 0.3 * run) * slowK,
      rate: (0.6 + 0.5 * run) * slowK,
    });
  }

  // ===================================================================== SPARK TEST
  _contactLocal(out) {
    const B = L.bench, a = B.contactPhi;
    return out.set(B.base.x + Math.cos(a) * B.R, B.shaftY + Math.sin(a) * B.R, B.frontZ);
  }
  _placeSample(gap) {
    const a = L.bench.contactPhi;
    const p = this._contactLocal(_v);
    this.sampleGroup.position.set(p.x + Math.cos(a) * gap, p.y + Math.sin(a) * gap, p.z);
    this.sampleGroup.rotation.set(0, 0, a);
  }
  _paintSample() {
    const u = this.sampleMesh.material.userData.uniforms;
    if (!u) return;
    if (this.mystery) { u.uScaleColor.value.setRGB(0.09, 0.1, 0.12); u.uNoScale.value = 0; }
    else { u.uScaleColor.value.setRGB(...(this.metal.scaleColor || [0.1, 0.1, 0.1])); u.uNoScale.value = this.metal.noScale ? 1 : 0; }
  }

  startMystery(forced) {
    const pool = MYSTERY_POOL.filter((id) => METALS[id] && this.ctx.game.metalUnlocked(id));
    const hidden = forced && METALS[forced] ? forced : pool[Math.floor(Math.random() * pool.length)];
    const others = pool.filter((id) => id !== hidden).sort(() => Math.random() - 0.5).slice(0, 5);
    const options = [hidden, ...others].sort(() => Math.random() - 0.5);
    this.mystery = { hidden, options, wrong: 0, t0: performance.now(), ground: 0 };
    this.setMetal(hidden, true);
    this.tipClean = 0; this.sampleRod.reset();
    this._paintSample();
    if (this.mode !== 'test') this.setMode('test'); else this.panel();
    this.ctx.audio.ui('good');
    this.ctx.hud.toast('🎲 A painted mystery bar is on the rest. <b>Read its sparks.</b>');
  }

  guess(id, el) {
    const M = this.mystery;
    if (!M) return;
    const { hud, game, audio, engine } = this.ctx;
    if (M.ground < 0.8) { hud.toast('Grind it first — hold <b>LMB</b> and watch the sparks.'); audio.ui('bad'); return; }
    if (id !== M.hidden) {
      M.wrong++;
      if (el) { el.disabled = true; el.style.opacity = '0.35'; el.style.textDecoration = 'line-through'; }
      audio.ui('bad'); engine.addTrauma(0.25);
      const s = sparkSignature(id);
      hud.toast(`Not ${METALS[id].name}. ${s ? 'Its sparks: ' + s.desc : 'That one would throw no sparks at all.'}`, 'bad');
      return;
    }
    const secs = (performance.now() - M.t0) / 1000;
    const quality = clamp(1 - 0.28 * M.wrong - Math.max(0, secs - 20) * 0.006, 0.05, 1);
    const sig = sparkSignature(M.hidden);
    audio.ui('perfect'); engine.punch(3); engine.addFlash(0.25, 0.18, 0.08);
    game.bump('sparks');
    const res = game.complete({ station: 'grind', metal: M.hidden, quality, title: 'Spark ID: ' + METALS[M.hidden].name });
    this.mystery = null;
    this._paintSample();
    this.panel();
    hud.showResult({
      title: `It was ${METALS[M.hidden].name}!`, grade: res.grade, reward: res.reward,
      stats: [['Wrong guesses', M.wrong], ['Time', secs.toFixed(1) + ' s'], ['Signature', sig ? sig.desc : 'No sparks — non-ferrous dust']],
    });
  }

  _updateTest(dt, rawDt, t) {
    const { ctx } = this;
    const active = true;
    const contactP = this.pressing ? this.pressure : 0;
    const rpm = this._motor('bench', rawDt, BENCH_RPM, contactP, active);
    const run = rpm / BENCH_RPM;
    const omega = rpm / 60 * Math.PI * 2;
    for (const w of this.props.benchWheels) w.rotation.z -= omega * dt;
    // motion blur: arc swept during the shutter (capped at a full turn)
    const blur = Math.min(Math.PI * 2, omega * SHUTTER * Math.max(this.slow ? 0.2 : 1, 0));
    this.props.benchFaceMat.userData.uBlur.value = blur;
    this.props.benchRimMat.userData.uBlur.value = blur;

    // sample approaches / backs off the wheel
    const gapTarget = this.pressing ? 0.0 - 0.0008 * this.pressure : 0.035;
    this.sampleGap += (gapTarget - this.sampleGap) * (1 - Math.exp(-rawDt * 14));
    const jitter = this.pressing ? (Math.random() - 0.5) * 0.0012 * run : 0;
    this._placeSample(Math.max(-0.001, this.sampleGap) + jitter);

    const touching = this.sampleGap < 0.002 && run > 0.08;
    const cp = this._contactLocal(_v);
    const wx = cp.x + this.x, wy = cp.y, wz = cp.z;
    let rate = 0;
    if (touching) {
      if (this.mystery) this.mystery.ground += dt;
      this.tipClean = Math.min(1, this.tipClean + dt * 0.8);
      const rim = omega * L.bench.R;
      const a = L.bench.contactPhi;
      if (this.sig) {
        // volume ∝ (pressure)^1.5 · (rim/36)  (research/04 runtime scaling)
        rate = 1700 * this.sig.rate * Math.pow(this.pressure, 1.5) * (rim / 36) + 40 * this.sig.rate;
        this.spawnAcc += rate * dt;
        const count = Math.floor(this.spawnAcc);
        this.spawnAcc -= count;
        this.fx.emit(this.sig, count, {
          px: wx, py: wy, pz: wz, dx: Math.sin(a), dy: -Math.cos(a), dz: 0, ax: 0, ay: 0, az: 1,
          speed: [rim * 0.42, rim * 0.72], spreadIn: 0.12, spreadOut: 0.06, jitterAxis: 0.007,
          lenScale: Math.pow(rim / 36, 0.7) * (0.8 + 0.3 * this.pressure), sizeScale: 1, dt,
        });
        // glowing swarf chips
        if (Math.random() < dt * 14 * this.pressure) ctx.debris.emit({ pos: { x: wx, y: wy, z: wz }, vel: { x: Math.sin(a) * 3, y: -Math.cos(a) * 3, z: 0 }, spread: 1.2, count: 1, size: [0.0008, 0.0018], temp: 820, color: [0.08, 0.07, 0.07], life: 4, pitch: 2.2, sound: false });
      } else {
        // non-ferrous: no exothermic burn → grey/metal-coloured dust, the wheel loads up
        this.spawnAcc += dt * 70 * this.pressure;
        const count = Math.floor(this.spawnAcc); this.spawnAcc -= count;
        if (count > 0) ctx.debris.emit({ pos: { x: wx, y: wy, z: wz }, vel: { x: Math.sin(a) * 4, y: -Math.cos(a) * 4, z: 0 }, spread: 1.4, count, size: [0.0012, 0.003], temp: 20, color: this.metal.pbr.f0, life: 2.5, sound: false });
        if (Math.random() < dt * 22 * this.pressure) ctx.smoke.emit({ pos: { x: wx + 0.02, y: wy - 0.015, z: wz }, vel: { x: Math.sin(a) * 1.2, y: -Math.cos(a) * 1.2, z: 0.05 }, count: 1, size: [0.008, 0.14], life: 1.3, opacity: 0.22, color: this.metal.pbr.f0.map((v) => v * 0.7 + 0.1), buoyancy: 0.06 });
        this.props.benchRimMat.color.lerp(_col.setRGB(...this.metal.pbr.f0), dt * 0.05);
      }
      // frictional heating of the sample tip
      this.sampleRod.step(dt, 1.4e6 * this.pressure * this.pressure * run, this.metal, 0.01);
    } else this.sampleRod.step(dt, 0, this.metal, 0.01);
    this.sparkRate += (rate - this.sparkRate) * (1 - Math.exp(-rawDt * 8));
    // sample heat attribute: temp from the rod, freshly ground clean tip
    const H = this.sample.heat.array, D = this.sample.dist, F = this.sample.face;
    const scale0 = this.mystery ? 1 : (this.metal.noScale ? 0 : 0.65);
    for (let i = 0; i < D.length; i++) {
      const d = D[i];
      const clean = F[i] ? this.tipClean : this.tipClean * clamp(1 - d / 0.004, 0, 1);
      H[i * 4] = this.sampleRod.at(d);
      H[i * 4 + 1] = scale0 * (1 - clean);
      H[i * 4 + 2] = this.sampleRod.peakAt(d);
      H[i * 4 + 3] = clean * 0.55;
    }
    this.sample.heat.needsUpdate = true;
    const tipT = this.sampleRod.at(0);
    if (tipT > 160) ctx.engine.heatSource(_v.set(wx + 0.02, wy + 0.02, wz), 0.05, Math.min(1, (tipT - 160) / 400));

    // juice: contact light flicker, micro-shake, audio
    const flick = 0.7 + 0.6 * Math.random();
    this.contactLight.position.set(cp.x + Math.sin(L.bench.contactPhi) * 0.22, cp.y - Math.cos(L.bench.contactPhi) * 0.22, cp.z + 0.12);
    this.contactLight.intensity = (touching && this.sig ? 0.3 + 1.2 * this.pressure * this.sig.rate : 0) * flick * (this.sig && this.sig.shape === 'white' ? 2 : 1);
    blackbodyChroma(this.sig ? this.sig.T0 : 1200, this.contactLight.color);
    if (touching) ctx.engine.addTrauma(rawDt * 1.6 * (0.16 + 0.22 * this.pressure));
    this._sound('bench', run, touching ? this.pressure : 0, (this.metal.uts || 400) / 1000, 58 * 3);

    const readouts = [
      { label: 'Metal', value: this.mystery ? '??? (mystery)' : this.metal.name },
      { label: 'Wheel', value: `${Math.round(rpm)} rpm · ${(omega * L.bench.R).toFixed(0)} m/s`, bar: run },
      { label: 'Pressure', value: `${Math.round((this.pressing ? this.pressure : 0) * 100)}%`, bar: this.pressing ? this.pressure : 0 },
      { label: 'Sparks', value: `${Math.round(this.sparkRate)} /s`, bar: Math.min(1, this.sparkRate / 2200), barColor: '#ffd27a' },
      { label: 'Tip', value: `${Math.round(tipT)}°C`, color: tipT > 450 ? '#ff7a30' : null },
    ];
    if (this.slow) readouts.push({ label: 'Time', value: 'SLOW-MO ×0.2', color: '#7cc8f0' });
    ctx.hud.setReadouts(readouts);
  }

  // ===================================================================== CUT
  resetCut() {
    const C = L.chop;
    for (const m of this.cutMeshes) { this.group.remove(m); m.geometry.dispose(); this.ctx.hotMaterials.delete(m.material); }
    this.cutMeshes = [];
    const s = C.bar;
    const lenL = (C.zCut - KERF / 2) - C.barZ0, lenR = C.barZ1 - (C.zCut + KERF / 2);
    this.barL = makeBar(lenL, s, 40, 'end');
    this.barR = makeBar(lenR, s, 30, 'start', true);
    const mk = (bar) => {
      const m = new THREE.Mesh(bar.geo, createHotMetalMaterial(this.metal));
      this.ctx.hotMaterials.add(m.material);
      m.castShadow = true; m.receiveShadow = true;
      m.rotation.y = -Math.PI / 2; // +x → +z
      this.group.add(m); this.cutMeshes.push(m);
      return m;
    };
    this.meshL = mk(this.barL); this.meshR = mk(this.barR);
    const yc = C.baseTop + s / 2;
    this.meshL.position.set(C.c.x, yc, C.barZ0);
    this.meshR.position.set(C.c.x, yc, C.zCut + KERF / 2 + lenR / 2);
    this.lenR = lenR;
    this.offcutQ0 = this.meshR.quaternion.clone();
    this.offcutP0 = this.meshR.position.clone();
    this.web.position.set(C.c.x, C.baseTop + s / 2, C.zCut);
    this.web.scale.set(s, s, KERF);
    this.web.visible = true;
    this.depth = 0; this.armAngle = 0.38; this.cutTime = 0; this.cutStarted = false; this.through = false;
    this.deflect = 0; this.deflSum = 0; this.deflN = 0; this.maxFaceT = 20; this.overPress = 0;
    this.body = null; this.graded = false; this.settleT = 0; this.lastClang = 0;
    this.leftRod.reset(); this.rightRod.reset();
    this._writeCutHeat();
  }

  _writeCutHeat() {
    const scale0 = this.metal.noScale || !this.metal.spark ? 0 : 0.55;
    for (const [bar, rod] of [[this.barL, this.leftRod], [this.barR, this.rightRod]]) {
      const H = bar.heat.array, D = bar.dist, F = bar.face;
      for (let i = 0; i < D.length; i++) {
        const d = D[i];
        H[i * 4] = rod.at(d);
        H[i * 4 + 1] = F[i] ? 0 : scale0 * clamp(d / 0.004, 0, 1);
        H[i * 4 + 2] = rod.peakAt(d);
        H[i * 4 + 3] = F[i] ? 0.75 : 0;
      }
      bar.heat.needsUpdate = true;
    }
  }

  _armFromBottom(yBottom) {
    // wheel bottom height y_b(α) = pivot.y + d·sin α − R·scale  →  α = asin(...)
    const C = L.chop;
    return Math.asin(clamp((yBottom + C.R * this.wheelScale - C.pivot.y) / C.arm, -0.9, 0.9));
  }

  _updateCut(dt, rawDt, t) {
    const { ctx } = this;
    const C = L.chop, m = this.metal, s = C.bar;
    const barTop = C.baseTop + s;
    const R = C.R * this.wheelScale;
    const wheelBottom = () => C.pivot.y + C.arm * Math.sin(this.armAngle) - R;
    let contact = false;
    if (this.pressing && !this.through) {
      // lowering the head until the wheel meets the kerf floor
      const kerfFloor = barTop - this.depth;
      const yb = wheelBottom();
      if (yb > kerfFloor + 0.0005) {
        this.armAngle = Math.max(this._armFromBottom(kerfFloor), this.armAngle - rawDt * 0.9);
      } else contact = true;
    } else if (!this.pressing || this.through) {
      const up = this.through && this.pressing ? -1 : 1;
      if (up > 0) this.armAngle = Math.min(0.38, this.armAngle + rawDt * 0.7);
      else this.armAngle = Math.max(this._armFromBottom(C.baseTop - 0.006), this.armAngle - rawDt * 0.3);
    }
    const load = contact ? this.pressure : 0;
    const rpm = this._motor('chop', rawDt, CHOP_RPM, load, true);
    const run = rpm / CHOP_RPM;
    const omega = rpm / 60 * Math.PI * 2;
    this.props.cutWheel.rotation.z -= omega * dt;
    this.props.cutWheel.scale.set(this.wheelScale, this.wheelScale, 1);
    const blur = Math.min(Math.PI * 2, omega * SHUTTER * (this.slow ? 0.2 : 1));
    this.props.cutFaceMat.userData.uBlur.value = blur;
    this.props.cutRimMat.userData.uBlur.value = blur;

    // ---- material removal: feed ∝ pressure · (450 MPa / UTS)^0.75 · rim speed
    let feed = 0, q = 0;
    const p = this.pressure;
    if (contact && run > 0.1) {
      if (!this.cutStarted) { this.cutStarted = true; ctx.audio.tink(0.6, 0.2); }
      const glaze = p < 0.35 ? 0.45 : 1;                   // too light: the wheel glazes and rubs
      const stall = p > 0.8 ? 1 - (p - 0.8) * 2.2 : 1;      // too hard: motor bogs down
      const soft = m.spark ? 1 : 0.7;                        // non-ferrous loads the wheel
      feed = 0.0052 * p * glaze * stall * soft * Math.min(3.5, Math.pow(450 / m.uts, 0.75)) * run;
      this.depth += feed * dt;
      this.cutTime += dt;
      // frictional heat flux into both faces, q ∝ p²·v  (W/m²)
      q = 4.6e6 * p * p * run * (p < 0.35 ? 1.5 : 1);
      // overpressure bends the thin disc: kerf wanders
      if (p > 0.8) { this.overPress += dt; this.deflect += (Math.random() - 0.3) * (p - 0.8) * dt * 6; }
      this.deflect *= Math.exp(-dt * 0.8);
      this.deflSum += Math.abs(this.deflect); this.deflN++;
      this.armAngle = this._armFromBottom(barTop - this.depth);
      this.wheelScale = Math.max(0.8, this.wheelScale - feed * dt * 0.012 * (m.uts / 450));
    }
    this.leftRod.step(dt, q, m); this.rightRod.step(dt, this.through ? 0 : q, m);
    const faceT = this.leftRod.at(0);
    this.maxFaceT = Math.max(this.maxFaceT, faceT);
    this._writeCutHeat();

    // ---- kerf web: remaining ligament glows in the grinding zone
    const remain = Math.max(0, s - this.depth);
    if (!this.through) {
      this.web.visible = remain > 0.0002;
      this.web.scale.y = Math.max(0.0001, remain);
      this.web.position.y = C.baseTop + remain / 2;
      const wh = this.web.geometry.attributes.heat;
      const wt = contact ? 700 + 500 * p * run : Math.max(20, wh.array[0] - rawDt * 600);
      for (let i = 0; i < wh.count; i++) { wh.array[i * 4] = wt; wh.array[i * 4 + 2] = Math.max(wh.array[i * 4 + 2], wt); }
      wh.needsUpdate = true;
      // the last 4 % hangs on a thin web and sags
      const sagK = clamp((this.depth / s - 0.92) / 0.08, 0, 1);
      if (sagK > 0) {
        const pivot = _v.set(C.c.x, C.baseTop, C.zCut + KERF / 2);
        _q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), sagK * sagK * 0.05);
        this.meshR.position.copy(this.offcutP0).sub(pivot).applyQuaternion(_q).add(pivot);
        this.meshR.quaternion.copy(_q).multiply(this.offcutQ0);
      }
      if (this.depth >= s) this._breakThrough();
    }

    // ---- sparks: exit at the trailing (-x) side of the kerf, tangent to the rim (70 m/s)
    const hubW = this.props.cutWheel.getWorldPosition(_v);
    const rim = omega * R;
    const exX = C.c.x - s / 2 + this.x, exY = Math.max(C.baseTop, barTop - this.depth) + 0.0004, exZ = C.zCut;
    let rate = 0;
    if (contact && feed > 0) {
      // spark volume ∝ material removal rate
      rate = (900 + 3800 * clamp(feed / 0.004, 0, 1.6)) * (this.sig ? this.sig.rate + 0.25 : 0);
      if (this.sig) {
        this.spawnAcc += rate * dt;
        const n = Math.floor(this.spawnAcc); this.spawnAcc -= n;
        const sb = (s / 2) / R;
        this.fx.emit(this.sig, n, {
          px: exX, py: exY, pz: exZ, dx: -Math.sqrt(1 - sb * sb), dy: sb + 0.05, dz: 0, ax: 0, ay: 0, az: 1,
          speed: [rim * 0.28, rim * 0.48], spreadIn: 0.16, spreadOut: 0.07, jitterAxis: KERF, biasIn: 0.02,
          lenScale: Math.pow(rim / 36, 0.7) * 0.8, sizeScale: 1.05, dt,
        });
        if (Math.random() < dt * 30 * p) ctx.debris.emit({ pos: { x: exX, y: exY, z: exZ }, vel: { x: -6, y: 0.6, z: 0 }, spread: 2, count: 1, size: [0.0008, 0.002], temp: 900, color: [0.08, 0.07, 0.07], life: 3, pitch: 2.4, sound: false });
      } else {
        this.spawnAcc += dt * 90 * p;
        const n = Math.floor(this.spawnAcc); this.spawnAcc -= n;
        if (n > 0) ctx.debris.emit({ pos: { x: exX, y: exY, z: exZ }, vel: { x: -5, y: 0.5, z: 0 }, spread: 1.6, count: n, size: [0.0006, 0.0018], temp: 20, color: dustColor(m), life: 2.5, sound: false });
      }
      if (Math.random() < dt * 8) ctx.smoke.emit({ pos: { x: exX - 0.02, y: exY, z: exZ }, vel: { x: -0.4, y: 0.2, z: 0 }, count: 1, size: [0.01, 0.15], life: 1.8, opacity: 0.1, color: [0.35, 0.33, 0.3], buoyancy: 0.25 });
      ctx.engine.addTrauma(rawDt * 1.6 * (0.2 + 0.25 * p));
    }
    this.sparkRate += (rate - this.sparkRate) * (1 - Math.exp(-rawDt * 8));
    if (faceT > 150) {
      ctx.engine.heatSource(_v.set(C.c.x + this.x, barTop + 0.01, C.zCut), 0.04, Math.min(1, (faceT - 150) / 500));
      if (Math.random() < rawDt * (faceT - 150) / 60) ctx.smoke.emit({ pos: { x: C.c.x + this.x, y: barTop, z: C.zCut + 0.004 }, vel: { x: 0, y: 0.25, z: 0 }, count: 1, size: [0.006, 0.08], life: 1.6, opacity: 0.12, color: [0.4, 0.38, 0.36], buoyancy: 0.35 });
    }
    this.contactLight.position.set(C.c.x - 0.25, exY + 0.03, C.zCut + 0.12);
    this.contactLight.intensity = contact && this.sig ? (0.35 + 0.9 * p) * (0.7 + 0.6 * Math.random()) : 0;
    blackbodyChroma(this.sig ? this.sig.T0 + 80 : 1000, this.contactLight.color);
    this._sound('chop', run, contact ? p : 0, (m.uts || 400) / 1000, 63 * 3.2);

    // ---- offcut rigid body
    if (this.body) {
      const imp = this.body.step(dt);
      this.meshR.position.copy(this.body.pos); this.meshR.quaternion.copy(this.body.quat);
      if (imp > 0.35 && t - this.lastClang > 0.06) {
        this.lastClang = t;
        const snd = m.sound || { pitch: 1, damping: 0.001, bright: 0.6 };
        // free–free bar: f₁ ∝ √(E/ρ)/L² — shorter offcut rings higher
        ctx.audio.clang({ pitch: snd.pitch * clamp(0.16 / this.lenR, 0.6, 1.8) * 1.6, damping: snd.damping, bright: snd.bright, strength: clamp(imp / 3, 0.15, 0.9), hot: clamp((this.rightRod.at(0) - 300) / 900, 0, 0.6), size: 0.5 });
        if (imp > 1.2) { ctx.engine.addTrauma(0.12); ctx.debris.emit({ pos: this.meshR.getWorldPosition(new THREE.Vector3()), vel: { x: 0, y: 1, z: 0 }, spread: 1, count: 3, size: [0.001, 0.002], temp: 20, color: [0.2, 0.2, 0.2], life: 2, sound: false }); }
      }
      const offT = this.rightRod.at(0);
      if (offT > 120 && Math.random() < rawDt * 6) {
        const wp = this.meshR.getWorldPosition(_v);
        ctx.smoke.emit({ pos: { x: wp.x, y: wp.y + 0.01, z: wp.z }, vel: { x: 0, y: 0.25, z: 0 }, count: 1, size: [0.008, 0.09], life: 1.8, opacity: 0.1, color: [0.4, 0.38, 0.36], buoyancy: 0.35 });
      }
      this.throughT += rawDt;
      if ((this.body.sleeping || this.throughT > 5) && !this.graded) { this.settleT += rawDt; if (this.settleT > 0.7) this._gradeCut(); }
    }

    // ---- HUD
    const sweet = [0.45, 0.78];
    const showP = this.pressing ? this.pressure : this.pressTarget;
    const inSweet = showP >= sweet[0] && showP <= sweet[1];
    ctx.hud.meter(!this.through, showP, contact ? (inSweet ? 'PRESSURE ✓' : showP > sweet[1] ? 'TOO HARD — STALLING' : 'TOO LIGHT — GLAZING') : 'PRESSURE', sweet);
    ctx.hud.setReadouts([
      { label: 'Metal', value: m.name },
      { label: 'Wheel', value: `${Math.round(rpm)} rpm · ${(omega * R).toFixed(0)} m/s`, bar: run },
      { label: 'Kerf depth', value: `${(Math.min(this.depth, s) * 1000).toFixed(1)} / ${(s * 1000).toFixed(0)} mm`, bar: this.depth / s, barColor: '#7cc8f0' },
      { label: 'Feed', value: `${(feed * 1000).toFixed(2)} mm/s` },
      { label: 'Cut face', value: `${Math.round(faceT)}°C · ${heatName(faceT)}`, color: faceT > 480 ? '#ff7a30' : faceT > 290 ? '#6f8cff' : null },
      { label: 'Kerf wander', value: `${(Math.abs(this.deflect) * 10).toFixed(2)}°`, color: Math.abs(this.deflect) > 0.05 ? '#f07c7c' : null },
      { label: 'Time', value: `${this.cutTime.toFixed(1)} s` },
    ]);
    this.props.arm.rotation.z = this.armAngle;
  }

  _breakThrough() {
    const { ctx } = this;
    const C = L.chop;
    this.through = true;
    this.web.visible = false;
    ctx.engine.addHitstop(0.07);
    ctx.engine.punch(2.5);
    ctx.engine.addTrauma(0.35);
    if (!this.slow) { ctx.engine.slowmo = 0.35; setTimeout(() => { if (!this.slow && this.active) ctx.engine.slowmo = 1; }, 650); }
    ctx.audio.crack(0.5, !!this.metal.brittle);
    // rigid body takes over the offcut
    const b = new RigidBox(new THREE.Vector3(this.lenR / 2, C.bar / 2, C.bar / 2), this.metal.density);
    b.pos.copy(this.meshR.position); b.quat.copy(this.meshR.quaternion);
    b.vel.set((Math.random() - 0.5) * 0.05, -0.05, 0.12); b.w.set(1.5 + Math.random(), (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8);
    b.supports = this.props.boxes; b.floorY = 0;
    b.e = this.metal.brittle ? 0.2 : 0.35;
    this.body = b; this.throughT = 0;
    for (let k = 0; k < 6; k++) ctx.smoke.emit({ pos: { x: C.c.x + this.x, y: C.baseTop + 0.01, z: C.zCut }, vel: { x: (Math.random() - 0.5) * 0.3, y: 0.3, z: 0.1 }, count: 1, size: [0.01, 0.12], life: 2, opacity: 0.16, color: [0.4, 0.38, 0.36], buoyancy: 0.4 });
    ctx.hud.toast('Through! Release to lift the head.', 'good');
  }

  _gradeCut() {
    const { ctx } = this;
    this.graded = true;
    const m = this.metal, s = L.chop.bar;
    // ideal time at p = 0.65 for this metal
    const ideal = s / (0.0052 * 0.65 * Math.min(3.5, Math.pow(450 / m.uts, 0.75)) * (m.spark ? 1 : 0.7));
    const timeScore = clamp(ideal / Math.max(0.1, this.cutTime), 0, 1);
    const wander = this.deflN ? (this.deflSum / this.deflN) * 10 : 0;   // degrees
    const straight = clamp(1 - wander / 0.6, 0, 1);
    const tint = this.leftRod.bandAbove(290) * 1000;                     // mm of blue
    const heatScore = clamp(1 - Math.max(0, this.maxFaceT - 380) / 500, 0, 1) * clamp(1 - Math.max(0, tint - 4) / 14, 0, 1);
    const quality = 0.3 * timeScore + 0.35 * straight + 0.35 * heatScore;
    const res = ctx.game.complete({ station: 'grind', metal: this.metalId, quality, title: 'Cut-off: ' + m.name });
    ctx.game.bump('breaks');
    ctx.hud.showResult({
      title: `${m.name} cut through`, grade: res.grade, reward: res.reward,
      stats: [
        ['Cut time', `${this.cutTime.toFixed(1)} s (ideal ${ideal.toFixed(1)} s)`],
        ['Squareness', `${wander.toFixed(2)}° off`],
        ['Peak face temp', `${Math.round(this.maxFaceT)}°C`],
        ['Heat-tint band', `${tint.toFixed(0)} mm`],
        ['Wheel left', `${Math.round(this.wheelScale * 355)} mm Ø`],
      ],
      onClose: () => this.resetCut(),
    });
  }

  // ===================================================================== POLISH
  resetPolish() {
    this.surf.reset();
    this.polishMat.userData.uniforms.uGrit.value = 1;
    this.polishPose = 1; this.tilt = 0; this.sweepU = 0.5; this.quenchT = 0; this.reveal = 0; this.wipeT = -1;
    this.revealLight.intensity = 0;
    this.warned = false;
    this.rag.visible = false;
    this.polishDone = false;
    this.panel();
  }

  setGrit(gi) {
    if (gi < 1 || gi > 5) return;
    this.surf.setGrit(gi);
    this.polishMat.userData.uniforms.uGrit.value = gi;
    const belt = this.props.beltMat;
    const cols = [0, 0x8a2a1c, 0x1f3f8a, 0x2f6b3a, 0x4a4a4e, 0x4a4a4e];
    belt.color.setHex(cols[gi]);
    this.ctx.audio.ui('good');
    this.ctx.hud.toast(gi === 5 ? 'Rouge buff — bring it to a mirror, then <b>F</b> to wipe.' : `Belt: <b>${GRITS[gi].label} grit</b>`);
    this.panel();
  }

  quench() {
    if (this.quenchT > 0) return;
    this.quenchT = 1.1;
    this.pressing = false; this.autoPress = false;
  }

  finishPolish() {
    if (this.wipeT >= 0 || this.polishDone) return;
    this.wipeT = 0;
    this.pressing = false; this.autoPress = false;
    this.rag.visible = true;
    this._fly('reveal', 1.0);
    if (!this.cubeRT) this._captureEnv();
  }

  _captureEnv() {
    // local reflection probe: render the real workshop around the blade into a cube map,
    // PMREM-filter it, so the mirror shows the shop (lamps, windows, machines) not a studio.
    const { ctx } = this;
    try {
      const r = ctx.engine.renderer;
      if (!this.cubeRT) {
        this.cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
        this.cubeCam = new THREE.CubeCamera(0.03, 40, this.cubeRT);
        for (const c of this.cubeCam.children) c.layers.enable(7);
        this.group.add(this.cubeCam);
      }
      this.cubeCam.position.set(1.6, 1.27, 0.16);
      this.cubeCam.updateMatrixWorld(true);
      const vis = this.blade.visible; this.blade.visible = false;
      const sm = ctx.sparks.mesh.visible; ctx.sparks.mesh.visible = false;
      this.cubeCam.update(r, ctx.scene);
      this.blade.visible = vis; ctx.sparks.mesh.visible = sm;
      const pm = new THREE.PMREMGenerator(r);
      const tex = pm.fromCubemap(this.cubeRT.texture).texture;
      pm.dispose();
      if (this.envTex) this.envTex.dispose();
      this.envTex = tex;
      this.polishMat.envMap = tex;
      this.polishMat.envMapIntensity = 1.0;
      this.polishMat.needsUpdate = true;
    } catch (e) { console.warn('grind env capture failed', e); }
  }

  _bladePose(dt) {
    const P = L.polish;
    const onBuff = this.surf.grit === 5;
    const thick = 0.0045 + 0.0014;
    // pressing pose against the belt (or buff), face −z toward the abrasive
    const u = this.sweepU ?? 0.5;
    let px, py, pz;
    if (onBuff) { px = P.buff.x + (u - 0.5) * SIZE.x; py = P.buff.y; pz = P.buff.z + P.buffR + thick / 2 - 0.001 * this.pressure; }
    else { px = P.beltX + (u - 0.5) * SIZE.x; py = P.pieceY; pz = P.faceZ + thick / 2 - 0.0006 * this.pressure; }
    const target = this.pressing && this.quenchT <= 0 && this.wipeT < 0 && !this.polishDone ? 0 : 1;
    this.polishPose += (target - this.polishPose) * (1 - Math.exp(-dt * (target ? 7 : 12)));
    const k = this.polishPose, e = k * k * (3 - 2 * k);
    // inspection pose: face to the camera, tilted to catch the lamp and the window
    const ix = 1.6, iy = 1.27, iz = 0.16;
    let x = px + (ix - px) * e, y = py + (iy - py) * e + Math.sin(e * Math.PI) * 0.05, z = pz + (iz - pz) * e;
    let ry = Math.PI * (1 - e) + 0.42 * e, rx = -0.3 * e, rz = this.tilt * (1 - e);
    if (this.reveal > 0) { ry += Math.sin(this.reveal * 0.9) * 0.35; rx += Math.sin(this.reveal * 0.6) * 0.08; }
    // quench dunk into the water pot
    if (this.quenchT > 0) {
      const q = 1 - this.quenchT / 1.1, dip = Math.sin(clamp(q, 0, 1) * Math.PI);
      x += (1.2 - x) * dip; z += (-0.12 - z) * dip; y += (P.top + 0.09 - y) * dip; rx += -Math.PI / 2 * dip * 0.0; ry += 0; rz += Math.PI / 2 * dip;
    }
    this.blade.position.set(x, y, z);
    this.blade.rotation.set(rx, ry, rz);
    return e;
  }

  _updatePolish(dt, rawDt, t) {
    const { ctx } = this;
    const P = L.polish, surf = this.surf, m = this.metal;
    const onBuff = surf.grit === 5;
    const e = this._bladePose(rawDt);
    const contact = e < 0.05 && this.pressing;
    const p = contact ? this.pressure : 0;
    const beltRpm = this._motor('belt', rawDt, 3450, onBuff ? 0 : p, true);
    const buffRpm = this._motor('buff', rawDt, 1750, onBuff ? p : 0, true);
    const run = beltRpm / 3450, brun = buffRpm / 1750;
    // belt motion: texture scroll + motion blur swap
    const beltV = BELT_SPEED * run;
    const map = run > 0.25 ? this.props.beltBlur : this.props.beltSharp;
    if (this.props.beltMat.map !== map) this.props.beltMat.map = map;
    map.offset.y = (map.offset.y + beltV * dt * 3) % 1;
    for (const pl of this.props.pulleys) pl.rotation.x -= beltV / 0.05 * dt;
    this.props.buff.rotation.x -= buffRpm / 60 * 6.2832 * dt;
    const bb = Math.min(6.28, buffRpm / 60 * 6.2832 * SHUTTER);
    this.props.buffFaceMat.userData.uBlur.value = bb; this.props.buffRimMat.userData.uBlur.value = bb;

    // abrasion
    let removed = 0;
    if (contact) {
      const bandW = (onBuff ? P.buffW : P.beltW) / SIZE.x;
      const r = surf.grind(dt, (this.sweepU ?? 0.5) - 0.5, onBuff ? 0 : this.tilt, bandW, p, onBuff ? brun : run);
      removed = r.removed;
      if (this.wipeT < 0) this.polishDone = false;
    }
    const maxT = surf.thermal(dt, this.quenchT > 0.2 && this.quenchT < 0.9 ? 1 : 0);
    // sparks from the belt contact (ferrous, coarse grits): stream down the belt
    const gr = GRITS[surf.grit];
    let rate = 0;
    if (contact && !onBuff) {
      const cx = P.beltX + this.x, cy = P.pieceY - SIZE.y * 0.42, cz = P.faceZ + 0.003;
      if (this.sig && gr.sparks > 0) {
        rate = 1500 * this.sig.rate * gr.sparks * Math.pow(p, 1.4) * run;
        this.spawnAcc += rate * dt;
        const n = Math.floor(this.spawnAcc); this.spawnAcc -= n;
        this.fx.emit(this.sig, n, {
          px: cx, py: cy, pz: cz, dx: 0, dy: -0.96, dz: 0.28, ax: 1, ay: 0, az: 0,
          speed: [beltV * 0.45, beltV * 0.75], spreadIn: 0.12, spreadOut: 0.1, jitterAxis: P.beltW * 0.45,
          lenScale: Math.pow(Math.max(0.1, beltV) / 36, 0.7) * 0.8, sizeScale: 0.9, dt,
        });
      } else if (Math.random() < dt * 40 * p) {
        ctx.debris.emit({ pos: { x: cx, y: cy, z: cz }, vel: { x: 0, y: -3, z: 0.5 }, spread: 0.8, count: 1, size: [0.0005, 0.0012], temp: 20, color: dustColor(m), life: 2, sound: false });
      }
      ctx.engine.addTrauma(rawDt * 1.6 * (0.1 + 0.15 * p));
    }
    if (contact && onBuff && Math.random() < dt * 14 * p) {
      ctx.smoke.emit({ pos: { x: P.buff.x + this.x, y: P.buff.y - 0.06, z: P.buff.z + P.buffR }, vel: { x: 0, y: -0.2, z: 0.3 }, count: 1, size: [0.008, 0.06], life: 1.2, opacity: 0.18, color: [0.12, 0.08, 0.07], buoyancy: 0.05 });
    }
    this.sparkRate += (rate - this.sparkRate) * (1 - Math.exp(-rawDt * 8));
    this.contactLight.position.set(P.beltX + 0.05, P.pieceY - 0.2, P.faceZ + 0.2);
    this.contactLight.intensity = rate > 0 ? (0.2 + 0.6 * p) * (0.7 + 0.6 * Math.random()) : 0;
    blackbodyChroma(this.sig ? this.sig.T0 : 1200, this.contactLight.color);
    if (maxT > 120) {
      const bp = this.blade.getWorldPosition(_v);
      ctx.engine.heatSource(bp, 0.08, Math.min(0.8, (maxT - 120) / 300));
      if (!this.warned && maxT > 170 && m.spark) { this.warned = true; ctx.hud.toast('🔥 Blade is getting hot — <b>Q</b> to dunk it before it burns straw/blue!', 'bad'); }
    }
    if (maxT < 100) this.warned = false;
    this._sound('belt', onBuff ? brun : run, contact ? p * (onBuff ? 0.4 : 1) : 0, (m.uts || 400) / 1000 * (1 - surf.grit * 0.12), 58 * 2);

    // quench
    if (this.quenchT > 0) {
      const before = this.quenchT;
      this.quenchT = Math.max(0, this.quenchT - rawDt);
      if (before > 0.55 && this.quenchT <= 0.55) {
        ctx.audio.hiss({ dur: 0.4 + Math.min(1.5, maxT / 200), vol: 0.25 + Math.min(0.5, maxT / 400), freq: 5200, bubbles: Math.min(0.6, maxT / 300) });
        for (let k = 0; k < 6 + Math.min(20, maxT / 15); k++) ctx.smoke.emit({ pos: { x: 1.2 + this.x, y: P.top + 0.11, z: -0.12 }, vel: { x: 0, y: 0.5, z: 0 }, count: 1, size: [0.02, 0.18], life: 1.6, opacity: 0.22, color: [0.85, 0.86, 0.88], buoyancy: 0.6 });
      }
    }

    // wipe → mirror reveal
    if (this.wipeT >= 0) {
      this.wipeT += rawDt;
      const w = clamp((this.wipeT - 0.6) / 1.3, 0, 1);
      if (w > 0 && w < 1) {
        surf.wipe(0, w);
        const bp = this.blade.position;
        this.rag.position.set(bp.x + (w - 0.5) * SIZE.x * 1.1, bp.y + Math.sin(this.wipeT * 18) * 0.008, bp.z + 0.02);
        this.rag.rotation.set(-0.3, 0, Math.sin(this.wipeT * 9) * 0.3);
      }
      if (w >= 1 && this.rag.visible) { this.rag.visible = false; this.reveal = 0.001; ctx.audio.ui('perfect'); ctx.engine.addFlash(0.06, 0.06, 0.07); ctx.engine.punch(1.5); }
      if (this.reveal > 0) {
        this.reveal += rawDt;
        this.revealLight.intensity = Math.min(16, this.reveal * 14);
        if (this.reveal > 2.4 && !this.polishDone) this._gradePolish();
      }
    } else this.revealLight.intensity += (2.2 - this.revealLight.intensity) * (1 - Math.exp(-rawDt * 3)); // soft key on the polish bench

    surf.upload();
    // HUD face map at ~15 Hz
    this.mapTick = (this.mapTick || 0) + rawDt;
    if (this.mapTick > 0.066) {
      this.mapTick = 0;
      const bandW = (onBuff ? P.buffW : P.beltW) / SIZE.x;
      surf.drawMap(this.map2d, this.mapImg, this.sweepU ?? 0.5, bandW, onBuff ? 0 : this.tilt, contact);
      const el = this.mapEl.querySelector('#gr-map-grit');
      if (el) el.textContent = `${gr.label}${surf.grit < 5 ? ' grit' : ''} · coverage ${Math.round(surf.coverage() * 100)}%`;
    }
    this.covTick = (this.covTick || 0) + rawDt;
    if (this.covTick > 0.25) {
      this.covTick = 0;
      this._polishStats = surf.stats();
    }
    const st = this._polishStats || { mirror: 0, burnt: 0, scaleLeft: 1, meanRough: 0.8, scratchLeft: 1 };
    ctx.hud.setReadouts([
      { label: 'Metal', value: m.name },
      { label: 'Abrasive', value: onBuff ? 'Rouge on cotton buff' : `${gr.label} grit belt · ${beltV.toFixed(0)} m/s` },
      { label: 'Pressure', value: `${Math.round(p * 100)}%`, bar: p },
      { label: 'Mill scale left', value: `${Math.round(st.scaleLeft * 100)}%`, bar: st.scaleLeft, barColor: '#6a6a7a' },
      { label: 'Mean roughness', value: st.meanRough.toFixed(3), bar: 1 - st.meanRough / 0.8, barColor: '#cfe3ff' },
      { label: 'Mirror', value: `${Math.round(st.mirror * 100)}%`, bar: st.mirror, barColor: '#ffffff' },
      { label: 'Blade temp', value: `${Math.round(maxT)}°C`, color: maxT > 200 ? '#ffb040' : maxT > 120 ? '#ffe08a' : null, bar: Math.min(1, maxT / 320), barColor: maxT > 200 ? '#ff7a30' : '#f0a040' },
      { label: 'Burn marks', value: `${(st.burnt * 100).toFixed(1)}%`, color: st.burnt > 0.01 ? '#6f8cff' : null },
    ]);
  }

  _gradePolish() {
    const { ctx } = this;
    this.polishDone = true;
    const st = this.surf.stats();
    const m = this.metal;
    const quality = clamp(Math.pow(st.mirror, 0.9) * (1 - Math.min(1, st.burnt * 3)) * (1 - 0.5 * st.scratchLeft) + 0.04, 0, 1);
    const res = ctx.game.complete({ station: 'grind', metal: this.metalId, quality, title: 'Mirror polish: ' + m.name });
    ctx.hud.showResult({
      title: `${m.name} blade — ${st.mirror > 0.9 ? 'flawless mirror' : st.mirror > 0.6 ? 'mirror finish' : 'satin finish'}`,
      grade: res.grade, reward: res.reward,
      stats: [
        ['Mirror coverage', `${(st.mirror * 100).toFixed(0)}%`],
        ['Mean roughness (GGX)', st.meanRough.toFixed(3)],
        ['Leftover scratches', `${(st.scratchLeft * 100).toFixed(0)}%`],
        ['Burn marks', `${(st.burnt * 100).toFixed(1)}%`],
        ['Mill scale left', `${(st.scaleLeft * 100).toFixed(0)}%`],
      ],
      onClose: () => { this._fly('polish', 1.0); this.reveal = 0; this.wipeT = -1; },
    });
  }

  // ===================================================================== loop
  update(dt, t, rawDt) {
    const { ctx } = this;
    // pressure: snappy attack, quick release (sparks must respond instantly)
    const pT = this.pressing ? this.pressTarget : 0;
    this.pressure += (pT - this.pressure) * (1 - Math.exp(-rawDt * (pT > this.pressure ? 18 : 25)));
    ctx.sparks.material.uniforms.uShutter.value = SHUTTER * (this.slow ? 0.25 : 1);
    if (this.mode === 'test') this._updateTest(dt, rawDt, t); else this._idleTest(rawDt, dt);
    if (this.mode === 'cut') this._updateCut(dt, rawDt, t); else this._idleCut(rawDt, dt);
    if (this.mode === 'polish') this._updatePolish(dt, rawDt, t); else this._idlePolish(rawDt);
    this.fx.update(dt);
    if (this.mode !== 'cut') ctx.hud.meter(false);
  }

  _idleTest(rawDt, dt) {
    const rpm = this._motor('bench', rawDt, BENCH_RPM, 0, false);
    const omega = rpm / 60 * 6.2832;
    for (const w of this.props.benchWheels) w.rotation.z -= omega * dt;
    const blur = Math.min(6.28, omega * SHUTTER); this.props.benchFaceMat.userData.uBlur.value = blur; this.props.benchRimMat.userData.uBlur.value = blur;
    if (this.loops.bench) this._sound('bench', rpm / BENCH_RPM, 0, 0.4, 174);
  }
  _idleCut(rawDt, dt) {
    const rpm = this._motor('chop', rawDt, CHOP_RPM, 0, false);
    const omega = rpm / 60 * 6.2832;
    this.props.cutWheel.rotation.z -= omega * dt;
    const blur = Math.min(6.28, omega * SHUTTER); this.props.cutFaceMat.userData.uBlur.value = blur; this.props.cutRimMat.userData.uBlur.value = blur;
    this.props.arm.rotation.z = this.armAngle;
    if (this.loops.chop) this._sound('chop', rpm / CHOP_RPM, 0, 0.4, 200);
    if (this.body && !this.body.sleeping) { this.body.step(dt); this.meshR.position.copy(this.body.pos); this.meshR.quaternion.copy(this.body.quat); }
    if (this.leftRod.at(0) > 25) { this.leftRod.step(dt, 0, this.metal); this.rightRod.step(dt, 0, this.metal); this._writeCutHeat(); }
  }
  _idlePolish(rawDt) {
    this._motor('belt', rawDt, 3450, 0, false); this._motor('buff', rawDt, 1750, 0, false);
    if (this.loops.belt) this._sound('belt', this.rpm.belt / 3450, 0, 0.4, 116);
    if (this.loops.buff) this._sound('buff', 0, 0, 0.4, 116);
  }

  idle(dt) {
    this.contactLight.intensity = 0;
    this.revealLight.intensity = 0;
    // machines coast down silently, hot pieces cool
    for (const k of ['bench', 'chop', 'belt', 'buff']) this.rpm[k] *= Math.exp(-dt / 2.5);
    const o1 = this.rpm.bench / 60 * 6.2832, o2 = this.rpm.chop / 60 * 6.2832;
    if (o1 > 0.1) for (const w of this.props.benchWheels) w.rotation.z -= o1 * dt;
    if (o2 > 0.1) this.props.cutWheel.rotation.z -= o2 * dt;
  }
}

