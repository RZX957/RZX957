import * as THREE from 'three';
import { World } from './world.js';
import { Hands } from './hands.js';
import { Input } from './input.js';
import { Game } from './game.js';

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
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

let dpr = Math.min(window.devicePixelRatio || 1, quality.maxDpr);
renderer.setPixelRatio(dpr);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 40);
camera.position.set(0, 1.24, 0.58);
scene.add(camera);

const world = new World(scene, renderer, quality);
const hands = new Hands(camera);
const input = new Input(canvas);
const game = new Game({ renderer, scene, camera, world, hands, input, quality });

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  const aspect = w / h;
  camera.aspect = aspect;
  // keep at least ~44deg of horizontal view in portrait so bins stay on screen
  const minH = 44 * Math.PI / 180;
  let vfov = 55;
  const needed = 2 * Math.atan(Math.tan(minH / 2) / aspect) * 180 / Math.PI;
  if (needed > vfov) vfov = Math.min(80, needed);
  game.baseFov = vfov;
  // portrait: pitch down so bins sit above the held page; landscape: classic view
  const portrait = aspect < 0.9;
  game.baseLook.set(0, portrait ? -0.3 : 0.6, -3);
  game.sheetPos.set(0, portrait ? -0.1 : -0.035, -0.4);
  camera.fov = vfov;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));
resize();

// adaptive resolution: hold ~55+ fps by trading pixels
let frames = 0, acc = 0;
function adapt(dt) {
  frames++; acc += dt;
  if (acc < 2) return;
  const fps = frames / acc;
  frames = 0; acc = 0;
  if (fps < 45 && dpr > 0.8) { dpr = Math.max(0.8, dpr - 0.25); renderer.setPixelRatio(dpr); resize(); }
  else if (fps > 58 && dpr < Math.min(window.devicePixelRatio || 1, quality.maxDpr)) { dpr = Math.min(quality.maxDpr, dpr + 0.125); renderer.setPixelRatio(dpr); resize(); }
}

let last = performance.now();
function frame(now) {
  const dt = (now - last) / 1000;
  last = now;
  game.update(dt);
  renderer.render(scene, camera);
  if (!document.hidden) adapt(Math.min(dt, 0.1));
  requestAnimationFrame(frame);
}

// make sure page fonts are ready before the first page texture is drawn
const fontsReady = document.fonts ? Promise.race([
  Promise.all(['17px "EB Garamond"', 'italic 17px "EB Garamond"', '600 26px "EB Garamond"', '20px "Special Elite"', '700 20px Oswald'].map((f) => document.fonts.load(f))),
  new Promise((r) => setTimeout(r, 2500)),
]) : Promise.resolve();

fontsReady.then(() => {
  requestAnimationFrame(frame);
  game.run();
});

// debug hook for automated testing
window.__pulp = { game, world, hands, camera, renderer, scene };

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
