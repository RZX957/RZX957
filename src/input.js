// Pointer gestures: press/hold, drag path, and release with flick velocity.
//
// Robust on real phones:
//  - one active pointer only (extra fingers are ignored, not re-targeted)
//  - velocity from event timeStamps incl. coalesced events, via a recency-
//    weighted least-squares fit over the last ~90 ms (no single-sample spikes)
//  - a finger that stops before lifting reads as slow (no phantom flicks)
//  - blocks iOS double-tap zoom, pinch, pull-to-refresh, text selection and
//    the long-press callout; unlocks Web Audio on touchend/click too (iOS).
import { sfx } from './audio.js';

const VEL_WINDOW = 90;     // ms of history used for release velocity
const STALL_MS = 70;       // finger resting this long before lift = no flick
const MAX_SAMPLES = 160;

// Elements that are allowed to scroll natively (call card, settings, summary).
const SCROLLABLE = '.scroll, input[type=range]';

let globalsInstalled = false;
function installGlobalGuards() {
  if (globalsInstalled) return;
  globalsInstalled = true;
  const opts = { passive: false };
  // pull-to-refresh / rubber-band / pinch: kill touchmove unless inside a scroller
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) { e.preventDefault(); return; }
    const t = e.target;
    if (t && t.closest && t.closest(SCROLLABLE)) return;
    e.preventDefault();
  }, opts);
  // iOS Safari pinch gestures
  for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, (e) => e.preventDefault(), opts);
  // double-tap zoom on the play field
  let lastEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = e.timeStamp || performance.now();
    const t = e.target;
    const interactive = t && t.closest && t.closest('button, input, a, label, select, .scroll');
    if (!interactive && now - lastEnd < 350) e.preventDefault();
    lastEnd = now;
  }, opts);
  document.addEventListener('dblclick', (e) => e.preventDefault(), opts);
  document.addEventListener('selectstart', (e) => { if (!(e.target.closest && e.target.closest('input, textarea'))) e.preventDefault(); });
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  // audio unlock: iOS only honours touchend/click as a user gesture
  const unlock = () => { try { sfx.unlock(); } catch (_) {} };
  for (const n of ['touchend', 'click', 'pointerup', 'keydown']) document.addEventListener(n, unlock, { passive: true, capture: true });
}

export class Input {
  constructor(el) {
    this.el = el;
    this.down = false;
    this.samples = [];  // {x, y, t}
    this.handlers = {};
    this.pointerId = null;
    this.enabled = true;
    this._useNow = false; // fall back to performance.now() if timeStamps are unusable
    installGlobalGuards();
    el.style.touchAction = 'none';
    el.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e), { passive: true });
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('lostpointercapture', (e) => { if (this.down && e.pointerId === this.pointerId) this._up(e, true); });
    window.addEventListener('blur', () => this.cancel());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.cancel(); });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // touchstart preventDefault stops iOS from synthesising mouse events / magnifier
    el.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
  }
  on(name, fn) { this.handlers[name] = fn; }
  _emit(n, a) { this.handlers[n] && this.handlers[n](a); }

  _t(e) {
    const ts = e && e.timeStamp;
    if (this._useNow || !ts || !isFinite(ts)) return performance.now();
    return ts;
  }

  /** Abort the current gesture (emits 'up' with cancel=true). */
  cancel() {
    if (!this.down) return;
    this.down = false;
    try { this.el.releasePointerCapture(this.pointerId); } catch (_) {}
    const g = this.samples.length ? this.gesture() : null;
    if (g) this._emit('up', { ...g, cancel: true });
  }

  _down(e) {
    if (!this.enabled) return;
    if (this.down) return;                     // second finger: ignore
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.isPrimary === false && e.pointerType === 'touch') return;
    e.preventDefault();
    this.down = true;
    this.pointerId = e.pointerId;
    try { this.el.setPointerCapture(e.pointerId); } catch (_) {}
    const t = this._t(e);
    // sanity: timeStamp should be close to performance.now() (same origin)
    this._useNow = Math.abs(t - performance.now()) > 5000;
    const s = { x: e.clientX, y: e.clientY, t: this._useNow ? performance.now() : t };
    this.samples = [s];
    this.start = s;
    this._emit('down', s);
  }

  _push(x, y, t) {
    const S = this.samples;
    const last = S[S.length - 1];
    if (last) {
      if (t < last.t) t = last.t;              // never go back in time
      if (t === last.t && x === last.x && y === last.y) return;
      if (t === last.t) { last.x = x; last.y = y; return; } // same instant: keep latest
    }
    S.push({ x, y, t });
    if (S.length > MAX_SAMPLES) S.splice(0, S.length - MAX_SAMPLES);
  }

  _move(e) {
    if (!this.down || e.pointerId !== this.pointerId) return;
    let evs = null;
    try { evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; } catch (_) { evs = null; }
    if (!evs || !evs.length) evs = [e];
    for (const ev of evs) this._push(ev.clientX, ev.clientY, this._t(ev.timeStamp ? ev : e));
    const last = this.samples[this.samples.length - 1];
    this._emit('move', { x: last.x, y: last.y, dx: last.x - this.start.x, dy: last.y - this.start.y, info: this.gesture() });
  }

  _up(e, cancel) {
    if (!this.down || e.pointerId !== this.pointerId) return;
    this.down = false;
    try { this.el.releasePointerCapture(e.pointerId); } catch (_) {}
    const t = this._t(e);
    const last = this.samples[this.samples.length - 1];
    if (isFinite(e.clientX) && (e.clientX || e.clientY)) {
      if (!last || last.x !== e.clientX || last.y !== e.clientY) this._push(e.clientX, e.clientY, t);
      else if (t > last.t) this.samples.push({ x: last.x, y: last.y, t }); // finger rested before lift
    }
    const g = this.gesture();
    this._emit('up', { ...g, cancel: !!cancel });
  }

  // Release velocity (px/s): recency-weighted least-squares slope of x(t), y(t)
  // over the last VEL_WINDOW ms. If the finger rested before lifting, ~0.
  _velocity() {
    const S = this.samples;
    const n = S.length;
    if (n < 2) return { vx: 0, vy: 0 };
    const b = S[n - 1];
    // detect a stall: last real movement long before the release sample
    let k = n - 1;
    while (k > 0 && S[k - 1].x === b.x && S[k - 1].y === b.y) k--;
    if (b.t - S[k].t > STALL_MS && k < n - 1) return { vx: 0, vy: 0 };
    let i = n - 1;
    while (i > 0 && b.t - S[i - 1].t <= VEL_WINDOW) i--;
    if (n - 1 - i < 2 && i > 0) i--;           // need at least 3 points when available
    const m = n - i;
    if (m < 2) return { vx: 0, vy: 0 };
    let sw = 0, st = 0, sx = 0, sy = 0, stt = 0, stx = 0, sty = 0;
    for (let j = i; j < n; j++) {
      const s = S[j];
      const t = (s.t - b.t) / 1000;            // <= 0
      const w = 1 + (j - i) / m;               // newer samples weigh more
      sw += w; st += w * t; sx += w * s.x; sy += w * s.y;
      stt += w * t * t; stx += w * t * s.x; sty += w * t * s.y;
    }
    const den = sw * stt - st * st;
    if (Math.abs(den) < 1e-9) {
      const a = S[i];
      const dt = Math.max(8, b.t - a.t) / 1000;
      return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
    }
    let vx = (sw * stx - st * sx) / den;
    let vy = (sw * sty - st * sy) / den;
    // guard against absurd values from timestamp glitches
    const span = Math.max(8, b.t - S[i].t) / 1000;
    const lim = Math.max(Math.abs(b.x - S[i].x), Math.abs(b.y - S[i].y)) / span * 2.5 + 50;
    vx = Math.max(-lim, Math.min(lim, vx));
    vy = Math.max(-lim, Math.min(lim, vy));
    return { vx, vy };
  }

  // Summarise the current gesture: total displacement, release velocity
  // (px/s) and path curvature for spin.
  gesture() {
    const S = this.samples;
    const a = S[0], b = S[S.length - 1];
    const now = b.t;
    const { vx, vy } = this._velocity();
    // curvature: compare direction of first half vs second half of the stroke (last 220ms)
    let j = S.length - 1;
    while (j > 0 && now - S[j - 1].t < 220) j--;
    const p0 = S[j], pm = S[Math.floor((j + S.length - 1) / 2)], p1 = b;
    const d1x = pm.x - p0.x, d1y = pm.y - p0.y, d2x = p1.x - pm.x, d2y = p1.y - pm.y;
    const l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1;
    const curve = (d1x * d2y - d1y * d2x) / (l1 * l2); // -1..1, sign = turning direction
    return {
      x: b.x, y: b.y, sx: a.x, sy: a.y,
      dx: b.x - a.x, dy: b.y - a.y,
      vx, vy,
      ax: b.x - p0.x, ay: b.y - p0.y, // recent stroke direction for aiming
      duration: (b.t - a.t) / 1000,
      curve: (l1 > 8 && l2 > 8) ? curve : 0,
    };
  }
}
