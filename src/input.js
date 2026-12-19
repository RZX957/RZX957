// Pointer gestures: press/hold, drag path, and release with flick velocity.
export class Input {
  constructor(el) {
    this.el = el;
    this.down = false;
    this.samples = [];  // {x, y, t}
    this.handlers = {};
    this.pointerId = null;
    el.addEventListener('pointerdown', (e) => this._down(e));
    window.addEventListener('pointermove', (e) => this._move(e));
    window.addEventListener('pointerup', (e) => this._up(e));
    window.addEventListener('pointercancel', (e) => this._up(e, true));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  on(name, fn) { this.handlers[name] = fn; }
  _emit(n, a) { this.handlers[n] && this.handlers[n](a); }

  _down(e) {
    if (this.down) return;
    e.preventDefault();
    this.down = true;
    this.pointerId = e.pointerId;
    try { this.el.setPointerCapture(e.pointerId); } catch (_) {}
    const s = { x: e.clientX, y: e.clientY, t: e.timeStamp || performance.now() };
    this.samples = [s];
    this.start = s;
    this._emit('down', s);
  }
  _move(e) {
    if (!this.down || e.pointerId !== this.pointerId) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs.length ? evs : [e]) {
      this.samples.push({ x: ev.clientX, y: ev.clientY, t: ev.timeStamp || e.timeStamp || performance.now() });
    }
    if (this.samples.length > 120) this.samples.splice(0, this.samples.length - 120);
    const last = this.samples[this.samples.length - 1];
    this._emit('move', { x: last.x, y: last.y, dx: last.x - this.start.x, dy: last.y - this.start.y, info: this.gesture() });
  }
  _up(e, cancel) {
    if (!this.down || e.pointerId !== this.pointerId) return;
    this.down = false;
    const last = this.samples[this.samples.length - 1];
    if (!last || last.x !== e.clientX || last.y !== e.clientY) this.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp || performance.now() });
    const g = this.gesture();
    this._emit('up', { ...g, cancel });
  }

  // Summarise the current gesture: total displacement, release velocity
  // (px/s, averaged over the last ~90 ms) and path curvature for spin.
  gesture() {
    const S = this.samples;
    const a = S[0], b = S[S.length - 1];
    const now = b.t;
    let i = S.length - 1;
    while (i > 0 && now - S[i - 1].t < 90) i--;
    const s0 = S[Math.max(0, i - 1)];
    const dt = Math.max(16, now - s0.t) / 1000;
    const vx = (b.x - s0.x) / dt, vy = (b.y - s0.y) / dt;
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
