import * as THREE from 'three';
import { World } from './world.js';
import { Hands } from './hands.js';
import { Input } from './input.js';
import { Game } from './game.js';
import { sfx } from './audio.js';
import { Post, Flares } from './post.js';

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
const quality = isMobile
  ? { shadowMap: 1024, maxDpr: 1.75, shelfBooks: 700, binSegments: 28, antialias: true }
  : { shadowMap: 2048, maxDpr: 2, shelfBooks: 1500, binSegments: 40, antialias: true };

const canvas = document.getElementById('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
} catch (e) {
  document.getElementById('loading').textContent = 'WebGL is not available on this device.';
  throw e;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
// r187: PCFSoftShadowMap is deprecated (warns + falls back); PCF honours light.shadow.radius
renderer.shadowMap.type = THREE.PCFShadowMap;

const deviceDpr = () => window.devicePixelRatio || 1;
let dpr = Math.min(deviceDpr(), quality.maxDpr);
renderer.setPixelRatio(dpr);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 40);
camera.position.set(0, 1.24, 0.58);
scene.add(camera);

const world = new World(scene, renderer, quality);
const hands = new Hands(camera);
const input = new Input(canvas);
const game = new Game({ renderer, scene, camera, world, hands, input, quality });
const post = new Post(renderer, scene, camera);
const flares = new Flares(camera);
const flareLights = world.basement.flarePoints.map((p) => flares.add(p, 0xffc98a, 1));
flares.add(new THREE.Vector3(-0.6, 0.95, -7.76), 0x46ffb0, 0.6); // scanner slit

function viewport() {
  const vv = window.visualViewport;
  // visualViewport excludes the iOS URL bar / keyboard; fall back to inner*
  const w = Math.round(vv ? vv.width : window.innerWidth) || window.innerWidth;
  const h = Math.round(vv ? vv.height : window.innerHeight) || window.innerHeight;
  return { w: Math.max(1, Math.min(w, window.innerWidth)), h: Math.max(1, Math.min(h, window.innerHeight)) };
}

let lastSize = '';
function resize(force) {
  const { w, h } = viewport();
  const key = `${w}x${h}@${dpr}`;
  if (!force && key === lastSize) return;
  lastSize = key;
  renderer.setSize(w, h, false);
  post.setSize(w, h, dpr);
  const aspect = w / h;
  camera.aspect = aspect;
  // Field of view: aim for a natural horizontal FOV (default 78deg, adjustable in
  // settings), derive the vertical FOV from the aspect, and clamp so portrait
  // doesn't fisheye and ultra-wide doesn't tunnel.
  const hfov = THREE.MathUtils.degToRad(game.save.fov || 78);
  let vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect) * 180 / Math.PI;
  vfov = Math.max(aspect > 1.9 ? 46 : 52, Math.min(86, vfov));
  game.baseFov = vfov;
  // portrait: pitch down so bins sit above the held page.
  // landscape: the page used to sit dead-centre and hide every bin; hold it low
  // (top of page ~60% down the screen) and pitch the view down so bins read above it.
  // In-between aspects blend the two framings.
  const k = Math.max(0, Math.min(1, (aspect - 0.9) / 0.3));
  game.lookY = -0.3 + 0.45 * k;
  game.sheetPos.set(0, -0.1 - 0.1 * k, -0.4 - 0.03 * k);
  camera.fov = vfov;
  camera.updateProjectionMatrix();
  document.documentElement.style.setProperty('--vh', `${h}px`);
  document.body.classList.toggle('short', h < 500);
  document.body.classList.toggle('landscape', aspect > 1.2);
}
const onResize = () => resize();
window.addEventListener('resize', onResize);
window.visualViewport && window.visualViewport.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(() => resize(true), 250));
resize(true);

// ------------------------------------------------------------------ quality
// Modes: 'auto' adapts DPR (and shadow refresh rate) to hold ~55+ fps;
// 'low' = DPR 1 cap, no shadows; 'high' = full DPR + shadows, only drops DPR
// if the device really can't keep up.
const DPR_STEPS = [0.6, 0.75, 0.9, 1, 1.25, 1.5, 1.75, 2];
let mode = 'auto';
let dprCap = Math.min(deviceDpr(), quality.maxDpr);
let dprFloor = 0.6;
let shadowEvery = 1;      // update shadow map every N frames (1 = every frame)
let frameNo = 0;

function setMaterialsDirty() {
  scene.traverse((o) => {
    const m = o.material;
    if (!m) return;
    if (Array.isArray(m)) m.forEach((x) => { x.needsUpdate = true; });
    else m.needsUpdate = true;
  });
}

function setShadows(on) {
  if (renderer.shadowMap.enabled === on) return;
  renderer.shadowMap.enabled = on;
  renderer.shadowMap.needsUpdate = true;
  setMaterialsDirty();
}

function setDpr(v) {
  v = Math.max(dprFloor, Math.min(dprCap, v));
  if (Math.abs(v - dpr) < 0.01) return;
  dpr = v;
  renderer.setPixelRatio(dpr);
  resize(true);
}

function setQuality(m) {
  mode = ['low', 'high', 'auto'].includes(m) ? m : 'auto';
  const dev = deviceDpr();
  post.setLevel(mode);
  if (mode === 'low') {
    dprCap = Math.min(dev, 1); dprFloor = 0.6;
    setShadows(false);
    setDpr(dprCap);
  } else if (mode === 'high') {
    dprCap = Math.min(dev, 2); dprFloor = Math.min(dev, 1);
    setShadows(true); shadowEvery = 1;
    setDpr(dprCap);
  } else {
    dprCap = Math.min(dev, quality.maxDpr); dprFloor = 0.6;
    setShadows(true); shadowEvery = 1;
    setDpr(dprCap);
  }
  perf.reset(true);
}

// Adaptive controller with hysteresis: drop fast when fps tanks, climb slowly
// only after a sustained surplus, and never re-climb right after a drop.
const perf = {
  frames: 0, acc: 0, low: 0, high: 0, cooldown: 0, fps: 60,
  reset(full) { this.frames = 0; this.acc = 0; this.low = 0; this.high = 0; if (full) this.cooldown = 1.5; },
  tick(dt) {
    this.frames++; this.acc += dt;
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.acc < 1) return;
    const fps = this.frames / this.acc;
    this.fps = fps;
    this.frames = 0; this.acc = 0;
    if (mode === 'low') return;
    if (fps < 46) { this.low++; this.high = 0; } else if (fps > 57) { this.high++; this.low = 0; } else { this.low = 0; this.high = 0; }
    if (this.low >= 2) { this.low = 0; this.stepDown(fps); this.cooldown = 8; }
    else if (this.high >= 5 && this.cooldown <= 0) { this.high = 0; this.stepUp(); this.cooldown = 4; }
  },
  stepDown(fps) {
    // first trade shadow refresh rate (cheap visually), then pixels
    if (mode === 'auto' && shadowEvery === 1 && dpr <= 1.01) { shadowEvery = 2; return; }
    const below = DPR_STEPS.filter((s) => s < dpr - 0.01 && s >= dprFloor);
    if (below.length) setDpr(fps < 30 && below.length > 1 ? below[below.length - 2] : below[below.length - 1]);
    else if (mode === 'auto') shadowEvery = Math.min(3, shadowEvery + 1);
  },
  stepUp() {
    if (shadowEvery > 1) { shadowEvery--; return; }
    const above = DPR_STEPS.filter((s) => s > dpr + 0.01 && s <= dprCap);
    if (above.length) setDpr(above[0]);
    else if (dpr < dprCap - 0.01) setDpr(dprCap);
  },
};

// ------------------------------------------------------------------ debug overlay
let dbg = null;
if (DEBUG) {
  dbg = document.createElement('pre');
  dbg.id = 'debug';
  document.body.appendChild(dbg);
}
let dbgT = 0;
function updateDebug(dt) {
  dbgT += dt;
  if (!dbg || dbgT < 0.25) return;
  dbgT = 0;
  const i = renderer.info;
  dbg.textContent =
    `fps ${perf.fps.toFixed(0)}  dpr ${dpr.toFixed(2)} (${mode}, cap ${dprCap.toFixed(2)})\n` +
    `draw ${i.render.calls}  tris ${(i.render.triangles / 1000).toFixed(1)}k  pts ${i.render.points}\n` +
    `geo ${i.memory.geometries}  tex ${i.memory.textures}  prog ${i.programs ? i.programs.length : '?'}\n` +
    `shadow ${renderer.shadowMap.enabled ? '1/' + shadowEvery : 'off'}  phase ${game.phase}  balls ${game.balls ? game.balls.length : 0}`;
}

// ------------------------------------------------------------------ loop
let last = performance.now();
let running = false;
let rafId = 0;
function frame(now) {
  rafId = 0;
  if (!running) return;
  const dt = Math.max(0, (now - last) / 1000);
  last = now;
  game.update(dt);
  frameNo++;
  if (renderer.shadowMap.enabled) {
    renderer.shadowMap.autoUpdate = shadowEvery === 1;
    if (shadowEvery > 1 && frameNo % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
  }
  flareLights.forEach((L, i) => { const b = world.basement.bulbs[i]; L.flicker = b && b.k != null ? Math.min(1, b.k) : 1; });
  flares.update(Math.min(dt, 0.1), post.enabled);
  renderer.info.autoReset = false; renderer.info.reset();
  post.render(scene, camera, Math.min(dt, 0.1), game.slowT > 0);
  if (dt < 0.25) perf.tick(Math.min(dt, 0.1));
  updateDebug(dt);
  rafId = requestAnimationFrame(frame);
}
function start() {
  if (running) return;
  running = true;
  last = performance.now();
  perf.reset(true);
  if (!rafId) rafId = requestAnimationFrame(frame);
}
function stop() {
  running = false;
  if (rafId) cancelAnimationFrame(rafId);
  rafId = 0;
}

// pause rendering + audio while the tab is hidden; resume cleanly (no dt spike)
let booted = false;
document.addEventListener('visibilitychange', () => {
  if (!booted) return;
  if (document.hidden) {
    stop();
    try { if (sfx.ctx && sfx.ctx.state === 'running') sfx.ctx.suspend(); } catch (_) {}
  } else {
    start();
    try { if (sfx.ctx && sfx.ctx.state === 'suspended' && sfx.enabled) sfx.ctx.resume(); } catch (_) {}
  }
});
window.addEventListener('pagehide', stop);
window.addEventListener('pageshow', () => { if (booted && !document.hidden) start(); });

// make sure page fonts are ready before the first page texture is drawn
const fontsReady = document.fonts ? Promise.race([
  Promise.all(['17px "EB Garamond"', 'italic 17px "EB Garamond"', '600 26px "EB Garamond"', '20px "Special Elite"', '700 20px Oswald'].map((f) => document.fonts.load(f))),
  new Promise((r) => setTimeout(r, 2500)),
]) : Promise.resolve();

// apply persisted settings (settings panel in ui.js writes these)
setQuality(game.save.gfx || 'auto');
if (typeof sfx.setMusic === 'function') { try { sfx.setMusic(game.save.music !== false); } catch (_) {} }

fontsReady.then(() => {
  booted = true;
  if (!document.hidden) start();
  game.run();
});

// debug hook for automated testing (+ settings bridge used by ui.js)
window.__pulp = {
  game, world, hands, camera, renderer, scene, input,
  setQuality, post, flares,
  applyFov: () => resize(true),
  getQuality: () => ({ mode, dpr, dprCap, shadows: renderer.shadowMap.enabled, shadowEvery, fps: perf.fps }),
};

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
