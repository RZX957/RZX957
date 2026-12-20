// DOM layer: overlays, HUD, popups, settings. Kept dumb: game.js tells it what to show.
import { sfx } from './audio.js';
import { DISPATCHER, PAGES_PER_BOOK } from './story.js';

const $ = (id) => document.getElementById(id);
const show = (el, on = true) => el.classList.toggle('hidden', !on);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const fmt = (n) => '$' + Math.floor(n).toLocaleString();
const restart = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const pulp = () => window.__pulp || {};
const save = () => (pulp().game && pulp().game.save) || null;
const persist = () => { const g = pulp().game; if (g && g.persist) g.persist(); };

function haptic(p) {
  const s = save();
  if (s && s.haptics === false) return;
  try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) {}
}

// one-shot button handler that also guards against ghost taps right after showing
function onceClick(el, fn, guardMs = 0) {
  const shownAt = performance.now();
  const h = (e) => {
    if (performance.now() - shownAt < guardMs) return;
    el.removeEventListener('click', h);
    fn(e);
  };
  el.addEventListener('click', h);
  return () => el.removeEventListener('click', h);
}

// cash roll state
const cashState = { shown: 0, target: 0, from: 0, t0: 0, dur: 0, raf: 0 };
// HUD progress state (for book-complete celebration)
const prog = { job: -1, books: 0 };
let lastStreak = 0, lastMult = 1;
let hudRankText = '';

export const ui = {
  haptic,

  async typewriter(el, text, cps = 38, isSkipped = () => false) {
    el.innerHTML = '';
    const span = document.createElement('span');
    const cur = document.createElement('span'); cur.className = 'cur'; cur.innerHTML = '&nbsp;';
    el.append(span, cur);
    for (let i = 0; i < text.length; i++) {
      if (isSkipped()) { span.textContent = text; break; }
      span.textContent += text[i];
      if (text[i] !== ' ' && i % 2 === 0) sfx.type();
      await wait(text[i] === '.' || text[i] === '\n' ? 220 : 1000 / cps);
    }
    return span;
  },

  // Story slides: tap advances (or completes the current line), skip ends.
  playSlides(lines) {
    return new Promise((resolve) => {
      const root = $('intro'), txt = $('intro-text'), dots = $('intro-dots');
      show(root);
      txt.innerHTML = '';
      dots.innerHTML = lines.map(() => '<i></i>').join('');
      const mark = (k) => [...dots.children].forEach((d, j) => d.classList.toggle('on', j <= k));
      let i = 0, typing = false, skipLine = false, done = false;
      const finish = () => {
        if (done) return; done = true;
        skipLine = true;
        root.removeEventListener('pointerdown', onTap);
        $('intro-skip').removeEventListener('click', onSkip);
        document.removeEventListener('keydown', onKey);
        show(root, false); resolve();
      };
      const next = async () => {
        if (done) return;
        if (i >= lines.length) { finish(); return; }
        typing = true; skipLine = false;
        mark(i);
        await ui.typewriter(txt, lines[i], 40, () => skipLine);
        typing = false; i++;
      };
      const onTap = (e) => {
        if (e.target.closest && e.target.closest('#intro-skip')) return;
        sfx.unlock();
        if (typing) skipLine = true; else next();
      };
      const onSkip = (e) => { e.stopPropagation(); sfx.click(); finish(); };
      const onKey = (e) => {
        if (e.key === 'Escape') finish();
        else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (typing) skipLine = true; else next(); }
      };
      root.addEventListener('pointerdown', onTap);
      $('intro-skip').addEventListener('click', onSkip);
      document.addEventListener('keydown', onKey);
      next();
    });
  },

  showTitle(stats, hasSave) {
    show($('title'));
    $('title-stats').innerHTML = stats || '';
    show($('btn-reset'), hasSave);
    return new Promise((resolve) => {
      const b = $('btn-start');
      b.textContent = hasSave ? 'BACK TO WORK' : 'CLOCK IN';
      onceClick(b, () => {
        sfx.unlock(); sfx.click(); haptic(10);
        const t = $('title');
        t.style.transition = 'opacity 0.35s'; t.style.opacity = '0';
        setTimeout(() => { show(t, false); t.style.opacity = ''; t.style.transition = ''; }, 350);
        resolve();
      });
    });
  },

  hideLoading() { const l = $('loading'); if (l) l.style.display = 'none'; },

  // Phone call: ring until answered, then Dot talks, then accept.
  call(job) {
    return new Promise((resolve) => {
      const root = $('call'), card = $('phone-card');
      show(root);
      card.classList.add('ringing'); card.classList.remove('live', 'typing');
      card.scrollTop = 0;
      // restart the slide-up animation for every call
      card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
      $('call-status').textContent = 'Incoming call\u2026';
      $('call-timer').textContent = '';
      $('call-lines').innerHTML = '';
      show($('job-card'), false); show($('btn-accept'), false); show($('btn-answer'));
      sfx.ring(); haptic([60, 80, 60]);
      const ringT = setInterval(() => { sfx.ring(); haptic([60, 80, 60]); }, 2600);
      let timerT = 0;
      setTimeout(() => { try { $('btn-answer').focus({ preventScroll: true }); } catch (_) {} }, 50);
      const answer = async () => {
        clearInterval(ringT);
        sfx.unlock(); sfx.click(); haptic(12);
        card.classList.remove('ringing');
        card.classList.add('live', 'typing');
        show($('btn-answer'), false);
        $('call-status').textContent = `${DISPATCHER.name} \u00B7 on the line`;
        const t0 = performance.now();
        const tick = () => { const s = Math.floor((performance.now() - t0) / 1000); $('call-timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
        tick(); timerT = setInterval(tick, 1000);
        let skip = false;
        const skipper = (e) => { if (!(e.target.closest && e.target.closest('button'))) skip = true; };
        card.addEventListener('pointerdown', skipper);
        const follow = () => { card.scrollTop = card.scrollHeight; };
        for (const line of job.lines) {
          const p = document.createElement('p');
          $('call-lines').appendChild(p);
          follow();
          const mo = new MutationObserver(follow);
          mo.observe(p, { childList: true, subtree: true, characterData: true });
          await ui.typewriter(p, line, 55, () => skip);
          mo.disconnect();
          p.querySelector('.cur')?.remove();
          if (!skip) await wait(250);
        }
        card.removeEventListener('pointerdown', skipper);
        card.classList.remove('typing');
        $('job-title').textContent = `JOB #${job.index + 1} \u2014 ${job.title.toUpperCase()}`;
        const tags = [`<span>${job.books} book${job.books > 1 ? 's' : ''} \u00B7 ${job.books * PAGES_PER_BOOK} pages</span>`];
        if (job.wind) tags.push(`<span class="tag warn">\u{1F32C} wind ${Math.abs(job.wind).toFixed(1)} m/s</span>`);
        if (job.bins.some((b) => b.vx)) tags.push('<span class="tag warn">\u2194 moving bin</span>');
        if (job.bins.some((b) => b.kind === 'gold')) tags.push('<span class="tag gold">\u2605 gold bin x3</span>');
        if (job.bins.length > 1) tags.push(`<span class="tag">${job.bins.length} bins</span>`);
        $('job-meta').innerHTML = tags.join('');
        show($('job-card')); show($('btn-accept'));
        requestAnimationFrame(follow);
        setTimeout(follow, 120);
        try { $('btn-accept').focus({ preventScroll: true }); } catch (_) {}
        onceClick($('btn-accept'), accept, 250);
      };
      const accept = () => {
        clearInterval(timerT);
        sfx.click(); haptic(15);
        show(root, false);
        resolve();
      };
      onceClick($('btn-answer'), answer);
    });
  },

  showHud(on = true) {
    const h = $('hud');
    show(h, on);
    if (on) { h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; }
  },

  setJob(job, booksDone, pageInBook, pagesDone, totalPages) {
    const title = $('hud-title');
    const name = job.title.toUpperCase();
    if (title.dataset.k !== `${job.index}|${name}`) {
      title.dataset.k = `${job.index}|${name}`;
      title.innerHTML = '';
      const jn = document.createElement('span'); jn.className = 'jn'; jn.textContent = `#${job.index + 1}`;
      title.append(jn, document.createTextNode(name));
      title.title = `Job #${job.index + 1} \u00B7 ${job.title}`;
    }
    const curBook = Math.min(booksDone + 1, job.books);
    const page = Math.min(pageInBook + 1, PAGES_PER_BOOK);
    $('hud-sub').innerHTML = `BOOK <b>${curBook}</b>/${job.books} \u00B7 PAGE <b>${page}</b>/${PAGES_PER_BOOK}`;
    $('hud-fill').style.width = `${Math.min(100, (pagesDone / Math.max(1, totalPages)) * 100)}%`;
    const bk = $('hud-books');
    const segs = Math.min(job.books, 40);
    if (bk.childElementCount !== segs) { bk.innerHTML = '<i></i>'.repeat(segs); }
    // celebrate each newly completed book
    if (prog.job !== job.index || booksDone < prog.books) { prog.job = job.index; prog.books = booksDone; return; }
    if (booksDone > prog.books) {
      prog.books = booksDone;
      ui.bookComplete(booksDone, job.books);
    }
  },

  // HUD celebration when a book's last page is disposed (called by setJob).
  bookComplete(booksDone, totalBooks) {
    const bar = document.querySelector('.hud-bar');
    const panel = document.querySelector('.hud-panel');
    if (!bar) return;
    const segs = $('hud-books').children;
    const idx = Math.min(segs.length - 1, Math.floor(((booksDone - 1) / Math.max(1, totalBooks)) * segs.length));
    if (segs[idx]) restart(segs[idx], 'pop');
    restart(bar, 'celebrate');
    restart(panel, 'celebrate');
    // sparks flying out of the bar at the fill edge
    const r = bar.getBoundingClientRect();
    const x = r.left + r.width * Math.min(1, booksDone / Math.max(1, totalBooks));
    ui.burst(x, r.top + r.height / 2, 14, ['#ffb100', '#ff6a1a', '#fff3c4']);
    haptic([12, 40, 18]);
  },

  // tiny DOM confetti burst at screen coords
  burst(x, y, n = 10, colors = ['#ffb100', '#ff6a1a', '#fff']) {
    const root = $('popups');
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.className = 'burst';
      const a = Math.random() * Math.PI * 2, d = 40 + Math.random() * 80;
      p.style.left = x + 'px'; p.style.top = y + 'px';
      p.style.background = colors[i % colors.length];
      p.style.setProperty('--bx', Math.cos(a) * d + 'px');
      p.style.setProperty('--by', Math.sin(a) * d + 30 * Math.random() + 'px');
      p.style.setProperty('--br', (Math.random() * 720 - 360) + 'deg');
      if (Math.random() < 0.5) { p.style.width = '5px'; p.style.height = '10px'; }
      root.appendChild(p);
      setTimeout(() => p.remove(), 950);
    }
  },

  // Cash rolls up to the new value; bump=true adds a kick and a +$ delta.
  setCash(cash, bump) {
    const el = $('hud-cash');
    const st = cashState;
    const target = Math.floor(cash);
    if (!bump || !el.offsetParent) {
      cancelAnimationFrame(st.raf); st.raf = 0;
      st.shown = st.target = target; el.textContent = fmt(target);
      return;
    }
    const delta = target - st.target;
    st.from = st.shown; st.target = target; st.t0 = performance.now();
    st.dur = Math.min(900, 350 + Math.abs(target - st.from) * 6);
    if (delta > 0) {
      const d = $('cash-delta');
      d.textContent = `+$${delta.toLocaleString()}`;
      restart(d, 'go');
    }
    restart(el, 'bump');
    if (!st.raf) {
      const step = (now) => {
        const k = Math.min(1, (now - st.t0) / st.dur);
        st.shown = st.from + (st.target - st.from) * easeOut(k);
        el.textContent = fmt(k >= 1 ? st.target : st.shown);
        st.raf = k < 1 ? requestAnimationFrame(step) : 0;
        if (k >= 1) st.shown = st.target;
      };
      st.raf = requestAnimationFrame(step);
    }
  },

  setRank(r) { $('hud-rank').textContent = r; hudRankText = r; },

  // Streak chip escalates: tier 1 (2+), 2 (5+), 3 (10+), 4 (15+ inferno).
  setStreak(n, mult) {
    const chip = $('chip-streak');
    show(chip, n >= 2);
    $('streak-n').textContent = n;
    $('streak-x').textContent = 'x' + mult;
    const tier = n < 2 ? 0 : n < 5 ? 1 : n < 10 ? 2 : n < 15 ? 3 : 4;
    const prevTier = +chip.dataset.tier || 0;
    chip.dataset.tier = tier;
    chip.classList.toggle('hot', n >= 5);
    if (n > lastStreak && n >= 2) restart(chip, 'up');
    if (mult > lastMult && n >= 2) { restart(chip, 'multup'); haptic(10); }
    if (tier > prevTier && tier >= 2) {
      const r = chip.getBoundingClientRect();
      if (r.width) ui.burst(r.left + 14, r.top + r.height / 2, 8 + tier * 3, ['#ffb100', '#ff6a1a', '#ffe27a']);
    }
    lastStreak = n; lastMult = mult;
  },

  setWind(w) {
    show($('chip-wind'), !!w);
    $('wind-v').textContent = Math.abs(w).toFixed(1);
    $('wind-arrow').style.transform = `rotate(${w < 0 ? 180 : 0}deg)`;
  },

  hint(text) {
    const h = $('hint');
    if (!text) { show(h, false); return; }
    if (h.textContent !== text || h.classList.contains('hidden')) {
      h.textContent = text; show(h, false); void h.offsetWidth; show(h);
    }
  },

  popup(x, y, text, sub, cls = '') {
    const el = document.createElement('div');
    el.className = 'pop ' + cls;
    el.style.visibility = 'hidden';
    el.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
    $('popups').appendChild(el);
    // clamp using the real size so long labels never clip at the edges / under the HUD
    const W = window.innerWidth, H = window.innerHeight;
    let w = el.offsetWidth;
    if (w > W - 20) {
      // shrink the headline to fit narrow phones instead of clipping it
      const fs = parseFloat(getComputedStyle(el).fontSize) || 30;
      el.style.fontSize = Math.max(16, fs * (W - 24) / w) + 'px';
      w = el.offsetWidth;
    }
    const h = el.offsetHeight;
    const hud = $('hud');
    const hudB = hud && !hud.classList.contains('hidden') ? hud.getBoundingClientRect().bottom : 0;
    const pad = 10;
    const cx = w + pad * 2 >= W ? W / 2 : Math.max(w / 2 + pad, Math.min(W - w / 2 - pad, x));
    const minY = Math.max(hudB + h * 0.6 + 8, h / 2 + pad);
    const cy = Math.max(minY, Math.min(H - h - 60, y));
    el.style.left = cx + 'px';
    el.style.top = cy + 'px';
    el.style.visibility = '';
    if (/\b(swish|gold|big)\b/.test(cls)) ui.burst(cx, cy, /\bbig\b/.test(cls) ? 16 : 10, /\bgold\b/.test(cls) ? ['#ffd54a', '#fff3b0', '#e89a00'] : undefined);
    setTimeout(() => el.remove(), /\bbig\b/.test(cls) ? 1650 : 1300);
  },

  flash(alpha = 0.35) {
    const f = $('flash');
    f.style.transition = 'none'; f.style.opacity = alpha;
    requestAnimationFrame(() => { f.style.transition = 'opacity 0.35s'; f.style.opacity = 0; });
  },

  slowmo(on) { document.body.classList.toggle('slowmo', on); },

  summary(job, s, rank) {
    return new Promise((resolve) => {
      const root = $('summary');
      show(root);
      const panel = root.querySelector('.panel');
      panel.scrollTop = 0;
      panel.style.animation = 'none'; void panel.offsetWidth; panel.style.animation = '';
      $('sum-title').textContent = `Job #${job.index + 1}: ${job.title}`;
      const acc = s.throws ? Math.round((s.made / s.throws) * 100) : 100;
      // grade: accuracy first, then bins-over-shredder, swishes as a kicker
      const disposed = s.made + s.shredded;
      const binned = disposed ? s.made / disposed : 1;
      const score = (acc / 100) * 0.75 + binned * 0.25 + Math.min(0.08, (s.swishes / Math.max(1, s.made)) * 0.2);
      const grade = score >= 0.97 ? 'S' : score >= 0.85 ? 'A' : score >= 0.68 ? 'B' : score >= 0.5 ? 'C' : 'D';
      const g = $('sum-grade');
      g.className = 'grade g-' + grade.toLowerCase();
      g.innerHTML = `${grade}<small>GRADE</small>`;
      const rows = [
        ['Books disposed', job.books],
        ['Pages binned', s.made],
        ['Pages shredded', s.shredded],
        ['Swishes', s.swishes],
        ['Best streak', s.bestStreak, s.bestStreak >= 10],
        ['Accuracy', acc, acc >= 90, '%'],
      ];
      $('sum-grid').innerHTML = rows.map(([k, v, hi, suf = ''], i) =>
        `<span style="animation-delay:${0.45 + i * 0.07}s">${k}</span><b data-v="${v}" data-s="${suf}" class="${hi ? 'hi' : ''}" style="animation-delay:${0.45 + i * 0.07}s">0${suf}</b>`).join('');
      const promoted = hudRankText && rank !== hudRankText;
      const rk = $('sum-rank');
      rk.textContent = promoted ? `PROMOTED \u2192 ${rank}` : `Rank: ${rank}`;
      rk.classList.toggle('up', !!promoted);
      // count up stat rows, then roll the pay
      const t0 = performance.now() + 450;
      const bs = [...$('sum-grid').querySelectorAll('b')];
      const payEl = $('sum-pay');
      payEl.textContent = '$0'; payEl.classList.remove('done');
      let raf = 0, lastCoin = 0, payDone = false;
      const payStart = t0 + 700, payDur = Math.min(1600, 500 + s.pay * 4);
      const step = (now) => {
        bs.forEach((b, i) => {
          const k = Math.max(0, Math.min(1, (now - t0 - i * 70) / 450));
          b.textContent = Math.round(+b.dataset.v * easeOut(k)) + b.dataset.s;
        });
        const k = Math.max(0, Math.min(1, (now - payStart) / payDur));
        const shown = Math.round(s.pay * easeOut(k));
        payEl.textContent = fmt(shown);
        if (k > 0 && k < 1 && now - lastCoin > 70) { lastCoin = now; sfx.coin(Math.floor(k * 5)); }
        if (k >= 1 && !payDone) { payDone = true; restart(payEl, 'done'); sfx.coin(4); haptic(20); }
        if (!payDone || now < t0 + bs.length * 70 + 450) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
      const btn = $('btn-next');
      setTimeout(() => { try { btn.focus({ preventScroll: true }); } catch (_) {} }, 600);
      onceClick(btn, () => {
        cancelAnimationFrame(raf);
        sfx.click(); haptic(12);
        show(root, false);
        resolve();
      }, 500);
    });
  },

  // ---------------------------------------------------------------- settings
  openSettings() {
    const root = $('settings');
    if (!root.classList.contains('hidden')) return;
    syncSettings();
    show(root);
    const inp = pulp().input; if (inp) { inp.cancel && inp.cancel(); inp.enabled = false; }
    sfx.click();
    setTimeout(() => { try { $('set-close').focus({ preventScroll: true }); } catch (_) {} }, 30);
  },
  closeSettings() {
    const root = $('settings');
    if (root.classList.contains('hidden')) return;
    show(root, false);
    const inp = pulp().input; if (inp) inp.enabled = true;
    persist();
  },
};

function setToggle(el, on) { el.classList.toggle('on', !!on); el.setAttribute('aria-checked', on ? 'true' : 'false'); }

function syncSettings() {
  const s = save() || {};
  setToggle($('btn-sound'), s.sound !== false);
  setToggle($('set-music'), s.music !== false);
  setToggle($('set-haptics'), s.haptics !== false);
  const sens = typeof s.sens === 'number' ? s.sens : 1;
  const r = $('set-sens');
  r.value = sens;
  updateSens(sens);
  const fov = typeof s.fov === 'number' ? s.fov : 78;
  $('set-fov').value = fov; updateFov(fov);
  const q = (pulp().getQuality && pulp().getQuality().mode) || s.gfx || 'auto';
  for (const b of $('set-gfx').children) { b.classList.toggle('on', b.dataset.v === q); b.setAttribute('aria-checked', b.dataset.v === q ? 'true' : 'false'); }
}

function updateSens(v) {
  $('set-sens-v').textContent = (+v).toFixed(2) + '\u00D7';
  $('set-sens').style.setProperty('--p', `${((v - 0.6) / 1.0) * 100}%`);
}

function updateFov(v) {
  $('set-fov-v').textContent = Math.round(v) + '\u00B0';
  $('set-fov').style.setProperty('--p', `${((v - 60) / 40) * 100}%`);
}

function bindSettings() {
  $('btn-settings').addEventListener('click', (e) => { e.stopPropagation(); ui.openSettings(); });
  $('btn-settings-title').addEventListener('click', (e) => { e.stopPropagation(); ui.openSettings(); });
  $('set-close').addEventListener('click', () => { sfx.click(); ui.closeSettings(); });
  $('settings').addEventListener('pointerdown', (e) => { if (e.target.id === 'settings') ui.closeSettings(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ui.closeSettings(); });
  // sound: game.js owns the toggle logic on #btn-sound; we just reflect state after it runs
  $('btn-sound').addEventListener('click', () => setTimeout(() => { const s = save(); if (s) setToggle($('btn-sound'), s.sound !== false); }, 0));
  $('set-music').addEventListener('click', () => {
    const s = save(); if (!s) return;
    s.music = s.music === false;
    setToggle($('set-music'), s.music);
    sfx.unlock();
    try { if (typeof sfx.setMusic === 'function') sfx.setMusic(s.music); } catch (_) {}
    persist(); sfx.click();
  });
  $('set-haptics').addEventListener('click', () => {
    const s = save(); if (!s) return;
    s.haptics = s.haptics === false;
    setToggle($('set-haptics'), s.haptics);
    if (s.haptics) haptic([20, 40, 20]);
    persist(); sfx.click();
  });
  const r = $('set-sens');
  r.addEventListener('input', () => {
    const s = save(); const v = Math.max(0.6, Math.min(1.6, +r.value));
    updateSens(v);
    if (s) s.sens = v;
  });
  r.addEventListener('change', () => { persist(); sfx.click(); });
  const fr = $('set-fov');
  fr.addEventListener('input', () => {
    const s = save(); const v = Math.max(60, Math.min(100, +fr.value));
    updateFov(v);
    if (s) { s.fov = v; try { pulp().applyFov && pulp().applyFov(); } catch (_) {} }
  });
  fr.addEventListener('change', () => { persist(); sfx.click(); });
  for (const b of $('set-gfx').children) {
    b.addEventListener('click', () => {
      const s = save(); const v = b.dataset.v;
      if (s) s.gfx = v;
      try { pulp().setQuality && pulp().setQuality(v); } catch (_) {}
      for (const o of $('set-gfx').children) { o.classList.toggle('on', o === b); o.setAttribute('aria-checked', o === b ? 'true' : 'false'); }
      persist(); sfx.click();
    });
  }
}
bindSettings();
