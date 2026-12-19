// Fully procedural Web Audio. No samples: every crinkle, clang and whoosh is
// synthesised, so the game ships tiny and never sounds exactly the same twice.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.volume = 0.9;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
    this.master.connect(comp).connect(c.destination);
    // short room reverb (generated impulse) for space
    this.reverb = c.createConvolver();
    this.reverb.buffer = this._impulse(1.1, 2.8);
    this.revSend = c.createGain(); this.revSend.gain.value = 0.22;
    this.revSend.connect(this.reverb).connect(this.master);
    // noise buffers
    this.white = this._noise(2, 'white');
    this.brown = this._noise(4, 'brown');
    this._startAmbience();
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? this.volume : 0, this.ctx.currentTime, 0.05);
  }

  _noise(sec, type) {
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * sec, c.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w;
    }
    return buf;
  }

  _impulse(sec, decay) {
    const c = this.ctx;
    const len = c.sampleRate * sec;
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  _out(node, wet = 0.0, pan = 0) {
    let n = node;
    if (pan && this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
      n.connect(p); n = p;
    }
    n.connect(this.master);
    if (wet > 0) { const s = this.ctx.createGain(); s.gain.value = wet; n.connect(s).connect(this.revSend); }
  }

  // One short burst of filtered noise.
  _grain(t, dur, freq, q, gain, type = 'bandpass', pan = 0, wet = 0.1) {
    const c = this.ctx;
    const src = c.createBufferSource();
    src.buffer = this.white;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.004, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g);
    this._out(g, wet, pan);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }

  _tone(t, freq, dur, gain, type = 'sine', wet = 0.2, attack = 0.002, pan = 0) {
    const c = this.ctx;
    const o = c.createOscillator(); o.type = type; o.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); this._out(g, wet, pan);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  get ok() { return !!this.ctx && this.enabled; }

  // ---- paper -------------------------------------------------------------
  // intensity 0..1, called every frame while crumpling; schedules crackles
  crumpleTick(dt, intensity) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime;
    const rate = 30 + intensity * 260; // crackles per second
    let n = rate * dt;
    while (n > 0) {
      if (Math.random() < n) {
        const t = now + Math.random() * dt;
        const big = Math.random() < 0.12;
        this._grain(t, big ? 0.03 + Math.random() * 0.05 : 0.006 + Math.random() * 0.018,
          big ? 1200 + Math.random() * 2500 : 2500 + Math.random() * 6000,
          0.6 + Math.random() * 2.5, (big ? 0.5 : 0.22) * (0.4 + intensity * 0.8), 'bandpass', (Math.random() - 0.5) * 0.4, 0.06);
      }
      n -= 1;
    }
    // low rustle bed
    if (Math.random() < dt * 14) this._grain(now, 0.08, 900 + Math.random() * 500, 0.5, 0.08 * intensity, 'bandpass', 0, 0.05);
  }

  crumpleFinish() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 14; i++) this._grain(now + i * 0.008 + Math.random() * 0.01, 0.02 + Math.random() * 0.03, 1500 + Math.random() * 4000, 1, 0.5, 'bandpass', 0, 0.08);
    this._grain(now, 0.09, 500, 0.7, 0.35, 'lowpass');
  }

  pickup() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    // page slide off the stack
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = this.white;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(1800, now); f.frequency.exponentialRampToValueAtTime(5200, now + 0.25);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    src.connect(f).connect(g); this._out(g, 0.1);
    src.start(now, Math.random(), 0.4);
    // flap
    this._grain(now + 0.2, 0.05, 700, 0.8, 0.12, 'lowpass');
  }

  whoosh(speed) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime;
    const s = Math.min(1, speed / 10);
    const src = c.createBufferSource(); src.buffer = this.white;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(400 + s * 300, now);
    f.frequency.exponentialRampToValueAtTime(1600 + s * 1800, now + 0.09);
    f.frequency.exponentialRampToValueAtTime(500, now + 0.4);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.25 + s * 0.35, now + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    src.connect(f).connect(g); this._out(g, 0.15);
    src.start(now, Math.random(), 0.5);
  }

  // ---- impacts -------------------------------------------------------------
  impact(kind, speed, pan = 0, dist = 3) {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    const v = Math.min(1, speed / 6) * Math.max(0.25, 1.4 - dist * 0.12);
    if (kind === 'rim') {
      // thin steel rim: inharmonic partials
      const base = 640 + Math.random() * 60;
      [1, 2.32, 4.25, 6.63, 9.1].forEach((m, i) => this._tone(now, base * m, 0.5 / (1 + i * 0.6), 0.16 * v / (1 + i * 0.7), 'sine', 0.35, 0.001, pan));
      this._grain(now, 0.015, 5000, 1, 0.3 * v, 'highpass', pan);
    } else if (kind === 'binwall') {
      this._tone(now, 180 + Math.random() * 30, 0.18, 0.25 * v, 'triangle', 0.3, 0.002, pan);
      this._tone(now, 410, 0.12, 0.08 * v, 'sine', 0.3, 0.002, pan);
      this._grain(now, 0.05, 900, 0.8, 0.3 * v, 'bandpass', pan);
    } else if (kind === 'binbottom') {
      this._tone(now, 120, 0.2, 0.28 * v, 'sine', 0.25, 0.002, pan);
      this._grain(now, 0.06, 700, 0.7, 0.35 * v, 'lowpass', pan);
    } else if (kind === 'floor' || kind === 'box' || kind === 'wall') {
      this._grain(now, 0.05 + Math.random() * 0.03, kind === 'box' ? 1100 : 700, 0.7, 0.4 * v, 'lowpass', pan, 0.25);
      for (let i = 0; i < 4; i++) this._grain(now + Math.random() * 0.03, 0.01, 3000 + Math.random() * 3000, 1.5, 0.12 * v, 'bandpass', pan);
    } else if (kind === 'ball') {
      for (let i = 0; i < 5; i++) this._grain(now + Math.random() * 0.03, 0.012, 2500 + Math.random() * 4000, 1.5, 0.15 * v, 'bandpass', pan);
    }
  }

  // ---- rewards -------------------------------------------------------------
  score(kind, streak) {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    // pentatonic ladder that climbs with the streak — the core dopamine loop
    const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31];
    const step = Math.min(streak, scale.length - 4);
    const root = 523.25; // C5
    const notes = kind === 'swish' ? [0, 1, 2, 3] : kind === 'miss' ? [] : [0, 2];
    notes.forEach((k, i) => {
      const f = root * Math.pow(2, scale[step + k] / 12);
      this._tone(now + i * 0.065, f, 0.5, 0.11, 'triangle', 0.45, 0.004);
      this._tone(now + i * 0.065, f * 2, 0.3, 0.035, 'sine', 0.45, 0.004);
    });
    if (kind === 'swish') {
      // net-like soft swish
      this._grain(now, 0.22, 3200, 0.6, 0.18, 'bandpass', 0, 0.2);
    }
  }

  miss() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    this._tone(now, 220, 0.25, 0.06, 'triangle', 0.3, 0.01);
    this._tone(now + 0.1, 185, 0.35, 0.05, 'triangle', 0.3, 0.01);
  }

  coin(i = 0) {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    this._tone(now, 1318 + i * 40, 0.12, 0.06, 'square', 0.1, 0.001);
    this._tone(now + 0.05, 1760 + i * 40, 0.2, 0.05, 'square', 0.15, 0.001);
  }

  jobDone() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this._tone(now + i * 0.09, f, 0.9, 0.1, 'triangle', 0.5, 0.005);
    });
  }

  // ---- shredder ------------------------------------------------------------
  shred(dur = 1.1) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime;
    const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 95;
    const lfo = c.createOscillator(); lfo.frequency.value = 31;
    const lg = c.createGain(); lg.gain.value = 18; lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.18, now + 0.05);
    g.gain.setValueAtTime(0.18, now + dur - 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    o.connect(f).connect(g); this._out(g, 0.1);
    o.start(now); lfo.start(now); o.stop(now + dur + 0.05); lfo.stop(now + dur + 0.05);
    // paper being chewed
    for (let t = 0.05; t < dur - 0.1; t += 0.012 + Math.random() * 0.02) {
      this._grain(now + t, 0.015, 2000 + Math.random() * 5000, 1.2, 0.18, 'bandpass', 0, 0.05);
    }
  }

  // ---- story / ui ----------------------------------------------------------
  ring() {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime;
    // electro-mechanical phone bell: two tones, tremolo at 20 Hz
    for (let burst = 0; burst < 2; burst++) {
      const t0 = now + burst * 0.45;
      [440, 480].forEach((fq) => {
        const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = fq * 1.5;
        const trem = c.createOscillator(); trem.frequency.value = 20;
        const tg = c.createGain(); tg.gain.value = 0.5;
        const g = c.createGain(); g.gain.value = 0;
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.07, t0 + 0.02);
        g.gain.setValueAtTime(0.07, t0 + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
        const am = c.createGain(); am.gain.value = 0.5;
        trem.connect(tg).connect(am.gain);
        o.connect(am).connect(g); this._out(g, 0.15);
        o.start(t0); trem.start(t0); o.stop(t0 + 0.45); trem.stop(t0 + 0.45);
      });
    }
  }

  click() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    this._grain(now, 0.012, 3000, 1, 0.2, 'bandpass');
    this._tone(now, 1200, 0.04, 0.03, 'square', 0, 0.001);
  }

  type() {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    this._grain(now, 0.02, 1800 + Math.random() * 1500, 1.5, 0.12, 'bandpass', (Math.random() - 0.5) * 0.3, 0.05);
  }

  _startAmbience() {
    const c = this.ctx;
    // room tone + fluorescent hum
    const src = c.createBufferSource(); src.buffer = this.brown; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260;
    const g = c.createGain(); g.gain.value = 0.09;
    src.connect(f).connect(g).connect(this.master);
    src.start();
    const hum = c.createOscillator(); hum.frequency.value = 120;
    const hg = c.createGain(); hg.gain.value = 0.006;
    hum.connect(hg).connect(this.master); hum.start();
    // distant scanner beeps
    const beep = () => {
      if (this.ok) {
        const t = c.currentTime;
        this._tone(t, 1975, 0.08, 0.012, 'sine', 0.8, 0.002, 0.6);
        this._tone(t + 0.12, 1975, 0.08, 0.012, 'sine', 0.8, 0.002, 0.6);
      }
      setTimeout(beep, 6000 + Math.random() * 9000);
    };
    setTimeout(beep, 4000);
  }
}

export const sfx = new Sfx();
