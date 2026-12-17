import * as THREE from 'three';
import { Engine } from './core/engine.js';
import { buildWorkshop, STATIONS_X } from './core/environment.js';
import { AudioEngine } from './core/audio.js';
import { SparkSystem, SmokeSystem, DebrisSystem } from './core/particles.js';
import { blackbodyChroma } from './core/blackbody.js';
import { Hud } from './ui/hud.js';
import { Game, TIERS } from './game/game.js';
import { METALS } from './core/metals.js';
import { ForgeStation } from './stations/forge.js';
import { WeldStation } from './stations/weld.js';
import { FoundryStation } from './stations/foundry.js';
import { GrindStation } from './stations/grind.js';
import { PressStation } from './stations/press.js';

const app = document.getElementById('app');
const engine = new Engine(app);
const workshop = buildWorkshop(engine);
const audio = new AudioEngine();
const hud = new Hud(document.getElementById('hud'));
const game = new Game();

const sparks = new SparkSystem(engine.scene, 40000);
const smoke = new SmokeSystem(engine.scene, 900);
let lastTink = 0;
const debris = new DebrisSystem(engine.scene, 900, (d, impact) => {
  const now = performance.now();
  if (now - lastTink > 25) { lastTink = now; audio.tink(d.pitch, Math.min(0.25, impact * 0.05)); }
});
// sparks light their surroundings
const sparkLight = new THREE.PointLight(0xffa040, 0, 4, 2);
engine.scene.add(sparkLight);

const input = {
  ndc: new THREE.Vector2(), raycaster: new THREE.Raycaster(), buttons: 0,
  shift: false, ctrl: false, pointerX: 0, pointerY: 0,
};

const ctx = {
  engine, scene: engine.scene, camera: engine.camera, audio, sparks, smoke, debris, hud, game, input,
  hotMaterials: new Set(),
};
window.FORGEWORKS = ctx; // debug / automation hook

const stations = [
  new ForgeStation(ctx),
  new WeldStation(ctx),
  new FoundryStation(ctx),
  new GrindStation(ctx),
  new PressStation(ctx),
];
const byId = Object.fromEntries(stations.map((s) => [s.id, s]));
for (const s of stations) s.build();
let active = null;

function selectStation(id, params = {}) {
  const next = byId[id];
  if (!next) return;
  if (active === next && !params.force) return;
  if (active) { active.active = false; active.exit(); }
  audio.stopAll();
  sparks.clear();
  engine.helmetTarget = 0; engine.exposureTarget = 1; engine.slowmo = 1;
  active = next;
  active.active = true;
  workshop.focus(id);
  hud.setTabs(stations, id, (sid) => { audio.ui(); selectStation(sid); });
  const c = game.activeContract;
  active.enter({ ...params, contract: c && c.station === id ? c : null });
  updateContractHud();
}

function updateContractHud() {
  const c = game.activeContract;
  hud.setWallet(game.coins, game.mode === 'career' ? game.rep : null, game.mode);
  if (!c) { hud.setContract(game.mode === 'career' ? `<div class="muted">No contract — press <b>C</b> for the job board</div>` : ''); return; }
  const m = METALS[c.metal];
  hud.setContract(`<div class="ct-title">📜 ${c.title}</div><div class="muted">${c.client}</div><div>${c.text}</div><div class="ct-meta">${m.name} · ${byId[c.station].name} · ◈ ${c.reward}</div>`);
}
game.on(updateContractHud);

function openBoard() {
  const list = game.availableContracts();
  const t = TIERS.filter((x) => x.tier <= game.tier).pop();
  const body = hud.modal(`
    <div class="board">
      <h2>Job Board</h2>
      <div class="muted">Reputation ★ ${game.rep} · Tier: ${t.name} · ${game.mode === 'free' ? 'Free Forge: everything unlocked' : 'Career'}</div>
      <div class="jobs">${list.map((c) => `
        <div class="job ${c.locked ? 'locked' : ''} ${c.done ? 'done' : ''}" data-id="${c.id}">
          <div class="jt">${c.done ? '✔ ' : ''}${c.title}</div>
          <div class="jm">${METALS[c.metal].name} · ${byId[c.station].icon} ${byId[c.station].name}</div>
          <div class="jx">${c.text}</div>
          <div class="jr">${c.locked ? '🔒 needs more reputation' : '◈ ' + c.reward}</div>
        </div>`).join('')}</div>
      <button class="btn" id="modal-ok">Close</button>
    </div>`);
  body.querySelectorAll('.job').forEach((el) => {
    el.onclick = () => {
      if (el.classList.contains('locked')) { audio.ui('bad'); return; }
      const c = game.accept(el.dataset.id);
      audio.ui('good');
      hud.closeModal();
      hud.toast(`Contract accepted: <b>${c.title}</b>`, 'good');
      selectStation(c.station, { metal: c.metal, force: true });
    };
  });
}

// ---------------------------------------------------------------------- input
const canvas = engine.renderer.domElement;
function setNdc(e) {
  input.pointerX = e.clientX; input.pointerY = e.clientY;
  input.ndc.set((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  input.shift = e.shiftKey; input.ctrl = e.ctrlKey;
}
canvas.addEventListener('pointerdown', (e) => {
  audio.init();
  setNdc(e); input.buttons = e.buttons;
  if (e.button === 0 && active) active.onPointerDown(e);
});
window.addEventListener('pointermove', (e) => { setNdc(e); input.buttons = e.buttons; active && active.onPointerMove(e); });
window.addEventListener('pointerup', (e) => { setNdc(e); input.buttons = e.buttons; if (e.button === 0 && active) active.onPointerUp(e); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => { if (active && active.onWheel(e) === true) { e.preventDefault(); e.stopImmediatePropagation(); } }, { capture: true, passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  audio.init();
  input.shift = e.shiftKey;
  if (e.key === 'Escape') { hud.closeModal(); return; }
  if (hud.modalOpen) return;
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= stations.length && !e.repeat) { audio.ui(); selectStation(stations[n - 1].id); return; }
  if (e.key === 'c' || e.key === 'C') { openBoard(); return; }
  if (e.key === 'p' || e.key === 'P') { document.body.classList.toggle('photo'); return; }
  active && active.onKeyDown(e);
});
window.addEventListener('keyup', (e) => { input.shift = e.shiftKey; active && active.onKeyUp(e); });

// ---------------------------------------------------------------------- title
const title = document.getElementById('title');
function start(mode) {
  game.mode = mode; game.save();
  audio.init();
  title.classList.add('out');
  setTimeout(() => title.remove(), 900);
  document.body.classList.add('playing');
  selectStation('forge', { force: true });
  if (mode === 'career') setTimeout(openBoard, 600);
}
document.getElementById('btn-free').onclick = () => start('free');
document.getElementById('btn-career').onclick = () => start('career');
document.getElementById('btn-board').onclick = () => openBoard();
document.getElementById('btn-help').onclick = () => document.getElementById('help').classList.toggle('hidden');

// attract mode camera behind title
engine.camera.position.set(-1.8, 2.1, 3.2);
engine.controls.target.set(0, 0.9, -0.2);

// automation hooks for screenshot tests: ?station=weld&mode=free
const qs = new URLSearchParams(location.search);
if (qs.get('station')) {
  start(qs.get('mode') || 'free');
  selectStation(qs.get('station'), { force: true });
}

// ---------------------------------------------------------------------- loop
let lastT = performance.now();
const sparkCol = new THREE.Color();
function frame() {
  const now = performance.now();
  const rawDt = Math.min((now - lastT) / 1000, 1 / 20);
  lastT = now;
  const dt = engine.beginFrame(rawDt);
  const t = engine.time;
  workshop.update(rawDt, t);
  for (const s of stations) {
    if (s === active) s.update(dt, t, rawDt);
    else s.idle(dt, t);
  }
  sparks.update(dt);
  smoke.update(dt);
  debris.update(dt);
  for (const m of ctx.hotMaterials) if (m.userData.uniforms) m.userData.uniforms.uTime.value = t;
  // spark light
  const glow = sparks.glow;
  sparkLight.intensity = Math.min(6, glow * 0.02);
  if (glow > 0) { sparkLight.position.copy(sparks.centroid); blackbodyChroma(1250, sparkCol); sparkLight.color.copy(sparkCol); }
  engine.render(rawDt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
