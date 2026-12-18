// Formica — section orchestrator.
// Every 3D chapter is an ES module exporting `default mount(stageEl, ctx)` that returns
// `{ start(), stop(), dispose() }`. Chapters are imported lazily, mounted when near the
// viewport and paused when off-screen so multiple WebGL scenes can share one page.
import '@fontsource-variable/fraunces';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import './style.css';

const loaders = {
  formicarium: () => import('./sections/formicarium.js'),
  anatomy: () => import('./sections/anatomy.js'),
  voxel: () => import('./sections/voxel.js'),
  lifecycle: () => import('./sections/lifecycle.js'),
  forage: () => import('./sections/forage.js'),
};

const params = new URLSearchParams(location.search);
const isMobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const ctx = {
  quality: params.get('q') || (isMobile ? 'low' : 'high'),
  isMobile,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
};
window.__formica = { ctx, scenes: {} };

const instances = new Map();

async function ensureMounted(stage) {
  const name = stage.dataset.scene;
  if (instances.has(stage)) return instances.get(stage);
  const p = (async () => {
    try {
      const mod = await loaders[name]();
      const inst = await mod.default(stage, ctx);
      window.__formica.scenes[name] = inst;
      stage.classList.add('is-ready');
      return inst;
    } catch (err) {
      console.error(`[formica] scene "${name}" failed`, err);
      stage.classList.add('is-failed');
      stage.insertAdjacentHTML('beforeend', `<div class="stage-error">This chapter needs WebGL2. <small>${String(err.message || err)}</small></div>`);
      return null;
    }
  })();
  instances.set(stage, p);
  return p;
}

const stages = [...document.querySelectorAll('[data-scene]')];
const visible = new Set();

const mountObs = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) ensureMounted(e.target);
}, { rootMargin: '120% 0px' });

const runObs = new IntersectionObserver(async (entries) => {
  for (const e of entries) {
    const inst = await ensureMounted(e.target);
    if (!inst) continue;
    if (e.isIntersecting) { visible.add(e.target); inst.start(); }
    else { visible.delete(e.target); inst.stop(); }
  }
}, { threshold: 0.01 });

stages.forEach((s) => { mountObs.observe(s); runObs.observe(s); });

// ── chrome: progress rail, nav highlighting, reveal-on-scroll ───────────────
const rail = document.querySelector('.rail-fill');
const navLinks = [...document.querySelectorAll('.nav a[href^="#"]')];
const chapters = navLinks.map((a) => document.querySelector(a.getAttribute('href'))).filter(Boolean);
function onScroll() {
  const h = document.documentElement;
  const p = h.scrollTop / Math.max(1, h.scrollHeight - h.clientHeight);
  if (rail) rail.style.transform = `scaleY(${p})`;
  const mid = innerHeight * 0.45;
  let active = 0;
  chapters.forEach((c, i) => { if (c.getBoundingClientRect().top < mid) active = i; });
  navLinks.forEach((a, i) => a.classList.toggle('active', i === active));
  document.body.classList.toggle('scrolled', h.scrollTop > 40);
}
addEventListener('scroll', onScroll, { passive: true });
onScroll();

const revealObs = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); revealObs.unobserve(e.target); }
}, { threshold: 0.15 });
document.querySelectorAll('.reveal').forEach((el) => revealObs.observe(el));

// count-up stats
const countObs = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    const el = e.target; countObs.unobserve(el);
    const to = parseFloat(el.dataset.count); const dec = (el.dataset.count.split('.')[1] || '').length;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 1600); const v = to * (1 - Math.pow(1 - k, 4));
      el.textContent = v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
}, { threshold: 0.6 });
document.querySelectorAll('[data-count]').forEach((el) => countObs.observe(el));
