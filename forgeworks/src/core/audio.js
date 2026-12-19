// 100% procedural audio (no samples). Web Audio API.
//  * Impacts: modal synthesis — sum of exponentially decaying sinusoids at the
//    inharmonic free–free bar mode ratios (1, 2.756, 5.404, 8.933, 13.34) plus anvil
//    plate modes. Decay time per mode τ = 1 / (π f η) with η the material loss factor;
//    hot metal raises η by orders of magnitude, so a cold ring becomes a dull thud.
//  * Continuous textures (welding arc frying, grinder, pour, forge roar) are baked into
//    looping buffers procedurally at start-up then shaped live with filters/gain.
//  * A generated room impulse response gives the workshop its reverb tail.

const BAR_MODES = [1, 2.756, 5.404, 8.933, 13.344];
const ANVIL_MODES = [1, 1.58, 2.33, 3.11, 4.27, 5.62];

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.loops = new Map();
  }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.8;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.003; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);
    // reverb send
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.4, 2.8);
    this.wet = ctx.createGain(); this.wet.gain.value = 0.28;
    this.reverb.connect(this.wet).connect(this.master);
    this.dry = ctx.createGain(); this.dry.connect(this.master);
    this.dry.connect(this.reverb);

    this.noise = this._noiseBuffer(3, 'white');
    this.brown = this._noiseBuffer(4, 'brown');
    this.pink = this._noiseBuffer(4, 'pink');
    this.buffers = {
      mig: this._crackleBuffer(4, { rate: 110, decay: 0.0025, bed: 0.25, hum: 0 }),
      stick: this._crackleBuffer(4, { rate: 40, decay: 0.006, bed: 0.35, hum: 0, pops: 8 }),
      tig: this._crackleBuffer(4, { rate: 6, decay: 0.002, bed: 0.55, hum: 120 }),
      fire: this._crackleBuffer(5, { rate: 9, decay: 0.012, bed: 1.0, brown: true }),
      grind: this._grindBuffer(4),
      pour: this._pourBuffer(5),
      bubbling: this._crackleBuffer(4, { rate: 70, decay: 0.004, bed: 0.4, bubbles: true }),
    };
  }

  get t() { return this.ctx ? this.ctx.currentTime : 0; }

  _impulse(seconds, decay) {
    const ctx = this.ctx, len = Math.floor(seconds * ctx.sampleRate);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const k = i / len;
        // early reflections + diffuse tail
        const er = i < ctx.sampleRate * 0.08 && Math.random() < 0.004 ? (Math.random() * 2 - 1) * 0.8 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - k, decay) * 0.5 + er) * (1 - Math.exp(-i / 200));
      }
    }
    return buf;
  }

  _noiseBuffer(seconds, type) {
    const ctx = this.ctx, len = Math.floor(seconds * ctx.sampleRate);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else if (type === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      } else d[i] = w;
    }
    return buf;
  }

  /** Poisson-distributed micro-impulses on a noise bed: MIG "frying bacon", stick crackle,
   *  fire crackle, quench bubbling. Short-circuit transfer frequency ~ 20–200 Hz. */
  _crackleBuffer(seconds, o) {
    const ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(seconds * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      brown = (brown + 0.02 * w) / 1.02;
      d[i] = (o.brown ? brown * 3 : w) * o.bed * 0.25;
      if (o.hum) d[i] += Math.sin(2 * Math.PI * o.hum * i / sr) * 0.05 + Math.sin(2 * Math.PI * o.hum * 2 * i / sr) * 0.03;
    }
    const events = Math.floor(o.rate * seconds);
    for (let e = 0; e < events; e++) {
      const at = Math.floor(Math.random() * len);
      const amp = 0.3 + Math.random() * 0.9;
      const dec = o.decay * (0.5 + Math.random());
      const n = Math.min(len - at, Math.floor(dec * sr * 6));
      const f = o.bubbles ? 400 + Math.random() * 1600 : 0;
      for (let i = 0; i < n; i++) {
        const env = Math.exp(-i / (dec * sr));
        d[at + i] += (o.bubbles ? Math.sin(2 * Math.PI * f * (1 + i / n) * i / sr) : (Math.random() * 2 - 1)) * amp * env;
      }
    }
    if (o.pops) for (let e = 0; e < o.pops * seconds; e++) { // stick-weld pops
      const at = Math.floor(Math.random() * len); const n = Math.min(len - at, 1200);
      for (let i = 0; i < n; i++) d[at + i] += (Math.random() * 2 - 1) * Math.exp(-i / 150) * 1.4;
    }
    // seamless loop
    const fade = Math.floor(sr * 0.05);
    for (let i = 0; i < fade; i++) { const k = i / fade; d[i] = d[i] * k + d[len - fade + i] * (1 - k); }
    return buf;
  }

  _grindBuffer(seconds) {
    const ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(seconds * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) {
      // resonant noise screech that wanders 3–6 kHz
      const f = 4200 + 1400 * Math.sin(i / sr * 7.3) * Math.sin(i / sr * 1.1);
      const r = 0.985, th = 2 * Math.PI * f / sr;
      const x = Math.random() * 2 - 1;
      const y = x * 0.08 + 2 * r * Math.cos(th) * y1 - r * r * y2;
      y2 = y1; y1 = y;
      d[i] = y * 0.6 + (Math.random() * 2 - 1) * 0.25 * (0.6 + 0.4 * Math.sin(i / sr * 60));
    }
    return buf;
  }

  _pourBuffer(seconds) {
    const ctx = this.ctx, sr = ctx.sampleRate, len = Math.floor(seconds * sr);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; brown = (brown + 0.03 * w) / 1.03; d[i] = brown * 2.2; }
    // glugs: low pitched bubble chirps
    for (let e = 0; e < seconds * 14; e++) {
      const at = Math.floor(Math.random() * len); const f0 = 90 + Math.random() * 220; const n = Math.min(len - at, Math.floor(sr * 0.06));
      for (let i = 0; i < n; i++) d[at + i] += Math.sin(2 * Math.PI * f0 * (1 + 2 * i / n) * i / sr) * Math.exp(-i / (sr * 0.015)) * 0.5;
    }
    return buf;
  }

  _out(pan = 0) {
    if (!this.ctx) return null;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(this.dry); return p;
    }
    return this.dry;
  }

  /**
   * Metal impact via modal synthesis.
   * @param {object} o { pitch: rel to steel, damping: loss factor η, bright: 0..1,
   *   strength: 0..1, hot: 0..1 (1 = yellow-hot, dead thud), size: 0.5..2, anvil: bool, pan }
   */
  clang(o = {}) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const strength = o.strength ?? 0.8, hot = o.hot ?? 0, size = o.size ?? 1;
    const out = this._out(o.pan);
    const bus = ctx.createGain(); bus.gain.value = 0.55 * strength; bus.connect(out);
    const f0 = 520 * (o.pitch ?? 1) / size;
    const eta = (o.damping ?? 0.0008) * (1 + hot * hot * 160);
    const bright = (o.bright ?? 0.7) * (1 - hot * 0.85);
    const modes = o.anvil ? ANVIL_MODES : BAR_MODES;
    modes.forEach((ratio, i) => {
      const f = f0 * ratio * (1 + (Math.random() - 0.5) * 0.006);
      if (f > 16000) return;
      const tau = Math.min(4.5, 1 / (Math.PI * f * eta));
      const amp = Math.pow(bright, i * 0.8) * (i === 0 ? 0.6 : 0.5) / (1 + i * 0.3);
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(amp, t + 0.0015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + tau * 4.6);
      osc.connect(g).connect(bus);
      osc.start(t); osc.stop(t + tau * 4.6 + 0.05);
    });
    // anvil adds its own deep ring (the anvil "answers" the hammer)
    if (o.anvilRing) {
      [1, 2.21, 3.7, 5.1].forEach((r, i) => {
        const f = 1180 * r * (1 + (Math.random() - 0.5) * 0.004);
        const osc = ctx.createOscillator(); osc.frequency.value = f;
        const g = ctx.createGain(); const tau = Math.min(2.5, 1 / (Math.PI * f * 0.00025));
        g.gain.setValueAtTime(0.18 * o.anvilRing / (1 + i), t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + tau * 3);
        osc.connect(g).connect(bus); osc.start(t); osc.stop(t + tau * 3 + 0.05);
      });
    }
    // contact transient: filtered noise burst + body thump
    const nb = ctx.createBufferSource(); nb.buffer = this.noise;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1800 + bright * 3000; bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.9 * (0.4 + hot * 0.8), t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + hot * 0.05);
    nb.connect(bp).connect(ng).connect(bus); nb.start(t, Math.random() * 2); nb.stop(t + 0.15);
    const th = ctx.createOscillator(); th.frequency.setValueAtTime(140, t); th.frequency.exponentialRampToValueAtTime(48, t + 0.12);
    const tg = ctx.createGain(); tg.gain.setValueAtTime(0.8 * (0.3 + hot), t); tg.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    th.connect(tg).connect(bus); th.start(t); th.stop(t + 0.2);
  }

  /** Small debris / scale flake tinkle. */
  tink(pitch = 1, vol = 0.2, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, out = this._out(pan);
    const f = 2600 * pitch * (0.8 + Math.random() * 0.5);
    [1, 2.76, 5.4].forEach((r, i) => {
      if (f * r > 16000) return; // above hearing / Nyquist on 32 kHz devices
      const o = ctx.createOscillator(); o.frequency.value = f * r;
      const g = ctx.createGain(); g.gain.setValueAtTime(vol / (1 + i * 1.5), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12 / (1 + i));
      o.connect(g).connect(out); o.start(t); o.stop(t + 0.2);
    });
  }

  /** Burst of filtered noise: steam (quench), whoosh, sizzle. */
  hiss({ dur = 1.2, vol = 0.6, freq = 4500, q = 0.7, attack = 0.01, pan = 0, bubbles = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, out = this._out(pan);
    const src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(freq, t); bp.frequency.exponentialRampToValueAtTime(freq * 0.55, t + dur); bp.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(vol * 0.35, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp).connect(bp).connect(g).connect(out);
    src.start(t, Math.random() * 2); src.stop(t + dur + 0.05);
    if (bubbles > 0) {
      const b = ctx.createBufferSource(); b.buffer = this.buffers.bubbling; b.loop = true;
      const bg = ctx.createGain(); bg.gain.setValueAtTime(bubbles, t); bg.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.3);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2500;
      b.connect(lp).connect(bg).connect(out); b.start(t); b.stop(t + dur * 1.3 + 0.05);
    }
  }

  /** Fracture: sharp crack + shower of tinkles. */
  crack(strength = 1, brittle = true, pan = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, out = this._out(pan);
    const src = ctx.createBufferSource(); src.buffer = this.noise;
    const g = ctx.createGain(); g.gain.setValueAtTime(1.2 * strength, t); g.gain.exponentialRampToValueAtTime(0.001, t + (brittle ? 0.08 : 0.25));
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = brittle ? 1500 : 400;
    src.connect(hp).connect(g).connect(out); src.start(t); src.stop(t + 0.3);
    this.clang({ pitch: brittle ? 1.6 : 0.8, damping: brittle ? 0.0006 : 0.004, strength: strength * 0.7, bright: brittle ? 0.95 : 0.4 });
    if (brittle) for (let i = 0; i < 10 * strength; i++) setTimeout(() => this.tink(1 + Math.random(), 0.12, pan + (Math.random() - 0.5) * 0.6), 120 + Math.random() * 900);
  }

  /** Soft UI blip. */
  ui(kind = 'click') {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(); o.type = 'triangle';
    const f = kind === 'good' ? 880 : kind === 'bad' ? 220 : kind === 'perfect' ? 1320 : 660;
    o.frequency.setValueAtTime(f, t);
    if (kind === 'perfect') o.frequency.setValueAtTime(f * 1.5, t + 0.08);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.08, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'perfect' ? 0.35 : 0.12));
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.4);
  }

  /**
   * Named continuous loop with live parameters. Returns a handle {set(params), stop()}.
   *  kinds: 'forge' | 'mig' | 'stick' | 'tig' | 'grinder' | 'pour' | 'hydraulic' | 'boil'
   */
  loop(name, kind) {
    if (!this.ctx) return { set() {}, stop() {} };
    if (this.loops.has(name)) return this.loops.get(name);
    const ctx = this.ctx, t = ctx.currentTime;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(this.dry);
    const nodes = [];
    const filter = ctx.createBiquadFilter();
    let osc = null, osc2 = null, src = null;
    if (kind === 'forge') {
      src = ctx.createBufferSource(); src.buffer = this.buffers.fire; src.loop = true;
      filter.type = 'lowpass'; filter.frequency.value = 500; filter.Q.value = 0.5;
      src.connect(filter).connect(out);
    } else if (kind === 'mig' || kind === 'stick' || kind === 'tig') {
      src = ctx.createBufferSource(); src.buffer = this.buffers[kind]; src.loop = true;
      filter.type = 'bandpass'; filter.frequency.value = kind === 'tig' ? 3500 : 2600; filter.Q.value = 0.5;
      src.connect(filter).connect(out);
    } else if (kind === 'grinder') {
      osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 190;
      osc2 = ctx.createOscillator(); osc2.type = 'square'; osc2.frequency.value = 380;
      const og = ctx.createGain(); og.gain.value = 0.05;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
      osc.connect(og); osc2.connect(og); og.connect(lp).connect(out);
      src = ctx.createBufferSource(); src.buffer = this.buffers.grind; src.loop = true;
      filter.type = 'highpass'; filter.frequency.value = 1200;
      const sg = ctx.createGain(); sg.gain.value = 0; nodes.push(sg);
      src.connect(filter).connect(sg).connect(out);
    } else if (kind === 'pour') {
      src = ctx.createBufferSource(); src.buffer = this.buffers.pour; src.loop = true;
      filter.type = 'lowpass'; filter.frequency.value = 900;
      src.connect(filter).connect(out);
    } else if (kind === 'hydraulic') {
      osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 58;
      osc2 = ctx.createOscillator(); osc2.type = 'sine'; osc2.frequency.value = 640;
      const g2 = ctx.createGain(); g2.gain.value = 0.15;
      filter.type = 'lowpass'; filter.frequency.value = 380;
      osc.connect(filter).connect(out); osc2.connect(g2).connect(out);
    } else if (kind === 'boil') {
      src = ctx.createBufferSource(); src.buffer = this.buffers.bubbling; src.loop = true;
      filter.type = 'lowpass'; filter.frequency.value = 2000;
      src.connect(filter).connect(out);
    }
    if (src) src.start(t, Math.random());
    if (osc) osc.start(t); if (osc2) osc2.start(t);
    const handle = {
      kind,
      set: (p = {}) => {
        const now = ctx.currentTime;
        if (p.vol !== undefined) out.gain.setTargetAtTime(p.vol, now, 0.04);
        if (p.freq !== undefined) filter.frequency.setTargetAtTime(p.freq, now, 0.05);
        if (p.rate !== undefined && src) src.playbackRate.setTargetAtTime(p.rate, now, 0.05);
        if (p.rpm !== undefined && osc) { osc.frequency.setTargetAtTime(p.rpm, now, 0.15); if (osc2) osc2.frequency.setTargetAtTime(p.rpm * 2, now, 0.15); }
        if (p.load !== undefined && nodes[0]) nodes[0].gain.setTargetAtTime(p.load, now, 0.03);
      },
      stop: () => {
        const now = ctx.currentTime;
        out.gain.setTargetAtTime(0, now, 0.08);
        setTimeout(() => { try { src && src.stop(); osc && osc.stop(); osc2 && osc2.stop(); } catch (e) { /* */ } out.disconnect(); }, 600);
        this.loops.delete(name);
      },
    };
    this.loops.set(name, handle);
    return handle;
  }

  stopAll() { for (const h of [...this.loops.values()]) h.stop(); }
}
