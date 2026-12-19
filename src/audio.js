// PULP — fully procedural Web Audio. No sample files.
//
// At unlock we synthesise small banks of one-shot AudioBuffers (paper crackle
// grains, wire-bin clinks, mallet notes, typewriter ticks …) directly in JS.
// Playing a sound is then just BufferSource -> Gain -> shared panner, which is
// far cheaper than live oscillator/filter graphs and sounds much more real.
// A tiny generative lo-fi groove reacts to the player's streak.

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const pick = (a) => a[(Math.random() * a.length) | 0];
const midiRate = (m, base) => Math.pow(2, (m - base) / 12);

const MAX_VOICES = 72;      // hard cap on concurrently playing one-shots
const CRACKLE_VOICES = 40;  // crackles give way earlier than everything else
const MUSIC_GAIN = 0.2;     // music bus level (it should sit well under the sfx)

// pentatonic reward ladder (MIDI), C major pentatonic starting on G4
const LADDER = [67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98];
// lo-fi progression: Am9 | Fmaj9 | Cmaj7 | G6   (2 bars each)
const CHORDS = [
  { bass: 45, pad: [55, 60, 64, 71], tones: [69, 72, 76, 79, 83] },
  { bass: 41, pad: [57, 60, 64, 67], tones: [69, 72, 76, 77, 79] },
  { bass: 48, pad: [55, 59, 64, 67], tones: [67, 71, 72, 76, 79] },
  { bass: 43, pad: [55, 59, 62, 64], tones: [67, 71, 74, 76, 79] },
];
const ARP = [69, 72, 74, 76, 79, 81, 84];

// ---------------------------------------------------------------- offline DSP
class Biquad {
  constructor(type, f, q, sr) { this.sr = sr; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(type, f, q); }
  set(type, f, q) {
    const w = TAU * clamp(f, 10, this.sr * 0.45) / this.sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q);
    let b0, b1, b2;
    if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; }
    else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; }
    else { b0 = al; b1 = 0; b2 = -al; } // band-pass, 0 dB peak
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = -2 * cs / a0; this.a2 = (1 - al) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
  block(d, from = 0, to = d.length) { for (let i = from; i < to; i++) d[i] = this.run(d[i]); return d; }
}

// Add an exponentially decaying sinusoid (one vibration mode) starting at i0.
function addMode(d, i0, f, decay, amp, sr, ph = 0) {
  if (!(f > 0) || f >= sr * 0.47 || !amp) return;
  i0 = Math.max(0, Math.round(i0));
  const w = TAU * f / sr, r = Math.exp(-1 / (decay * sr)), c = 2 * r * Math.cos(w), r2 = r * r;
  let y2 = amp * Math.sin(ph - 2 * w) / r2, y1 = amp * Math.sin(ph - w) / r;
  const n = Math.min(d.length - i0, Math.ceil(decay * sr * 7));
  for (let k = 0; k < n; k++) { const y = c * y1 - r2 * y2; d[i0 + k] += y; y2 = y1; y1 = y; }
}
// Run an excitation through a bank of resonators (modal synthesis) and add to out.
function resonate(out, exc, modes, sr) {
  for (const [f, decay, amp] of modes) {
    if (f >= sr * 0.47) continue;
    const w = TAU * f / sr, r = Math.exp(-1 / (decay * sr)), c = 2 * r * Math.cos(w), r2 = r * r, g = amp * Math.sin(w);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < out.length; i++) { const y = exc[i] * g + c * y1 - r2 * y2; out[i] += y; y2 = y1; y1 = y; }
  }
}
// White-noise burst with exponential decay (tau seconds), optional attack.
function addBurst(d, i0, tau, amp, sr, attack = 0) {
  i0 = Math.max(0, Math.round(i0));
  const T = tau * sr, A = attack * sr, n = Math.min(d.length - i0, Math.ceil(T * 7 + A));
  for (let k = 0; k < n; k++) {
    const e = k < A ? k / A : Math.exp(-(k - A) / T);
    d[i0 + k] += amp * e * (Math.random() * 2 - 1);
  }
}
// One paper "facet snap": an ultra short noise tick plus 1-3 stiff resonances.
function addClick(d, i0, amp, sr, fLo = 2200, fHi = 11000) {
  addBurst(d, i0, rnd(0.00025, 0.0014), amp, sr);
  const m = 1 + ((Math.random() * 3) | 0);
  for (let j = 0; j < m; j++) addMode(d, i0, rnd(fLo, fHi), rnd(0.0005, 0.0028), amp * rnd(0.2, 0.65), sr, rnd(0, TAU));
}
function normalize(d, peak = 1) {
  let m = 0;
  for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
  if (m > 0) { const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; }
  return d;
}
function fadeOut(d, frac = 0.1) {
  const n = Math.max(1, Math.floor(d.length * frac)), s = d.length - n;
  for (let i = 0; i < n; i++) d[s + i] *= 1 - i / n;
  return d;
}
function fadeIn(d, n) { for (let i = 0; i < n && i < d.length; i++) d[i] *= i / n; return d; }
// smooth random control signal (low-passed noise), values roughly in -1..1
function smoothNoise(n, hz, sr) {
  const out = new Float32Array(n), lp = new Biquad('lp', hz, 0.6, sr);
  const k = Math.sqrt(sr / hz) * 0.5;
  for (let i = 0; i < n; i++) out[i] = lp.run((Math.random() * 2 - 1) * k);
  return out;
}
// power-law (Gutenberg–Richter-like) amplitude: crumpling emits clicks whose
// energies are power-law distributed, so most are tiny and a few are loud.
const powerAmp = (beta = 1.5, range = 1000) => Math.sqrt(Math.min(range, Math.pow(1 - Math.random(), -1 / (beta - 1))) / range);

// ---------------------------------------------------------------- bank builders
// each returns an array of Float32Array (mono) or {ch:[L,R]} for stereo.
const BUILDERS = {
  crackle(sr) {
    const out = [];
    for (let v = 0; v < 40; v++) {
      const dur = rnd(0.004, 0.016), d = new Float32Array(Math.ceil(dur * sr));
      const subs = Math.random() < 0.45 ? 2 + ((Math.random() * 3) | 0) : 1;
      // facet size -> resonance band: bigger facets ring lower
      const fLo = rnd(1300, 2800), fHi = fLo * rnd(2.2, 4);
      for (let s = 0; s < subs; s++) addClick(d, s === 0 ? 0 : rnd(0.0004, dur * 0.55) * sr, s === 0 ? 1 : rnd(0.2, 0.8), sr, fLo, fHi);
      new Biquad('hp', rnd(900, 1800), 0.7, sr).block(d);
      new Biquad('lp', rnd(7000, 12000), 0.7, sr).block(d);
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  crunch(sr) {
    const out = [];
    for (let v = 0; v < 14; v++) {
      const dur = rnd(0.05, 0.11), d = new Float32Array(Math.ceil(dur * sr));
      const n = 8 + ((Math.random() * 16) | 0);
      for (let i = 0; i < n; i++) addClick(d, dur * 0.7 * Math.pow(Math.random(), 1.6) * sr, Math.pow(rnd(0.25, 1), 2), sr, 1000, 6500);
      // flexing sheet body: lower, airy component
      const body = new Float32Array(d.length);
      addBurst(body, 0, rnd(0.012, 0.03), 1, sr, 0.002);
      new Biquad('bp', rnd(500, 1400), 0.8, sr).block(body);
      for (let i = 0; i < d.length; i++) d[i] += body[i] * 0.9;
      new Biquad('hp', 280, 0.7, sr).block(d);
      new Biquad('lp', 8000, 0.7, sr).block(d);
      out.push(normalize(fadeOut(d, 0.25)));
    }
    return out;
  },
  squeeze(sr) {
    const out = [];
    for (let v = 0; v < 4; v++) {
      const d = new Float32Array(Math.ceil(0.32 * sr));
      for (let i = 0; i < 90; i++) {
        const t = 0.2 * Math.pow(Math.random(), 1.6);
        addClick(d, (0.006 + t) * sr, (0.15 + powerAmp(2, 100)) * (1 - t * 2.5), sr, 1200, 8000);
      }
      const body = new Float32Array(d.length);
      addBurst(body, 0.012 * sr, 0.022, 1, sr, 0.004);
      new Biquad('lp', 520, 0.7, sr).block(body);
      addMode(body, 0.014 * sr, rnd(125, 170), 0.035, 0.5, sr);
      new Biquad('hp', 200, 0.7, sr).block(d);
      for (let i = 0; i < d.length; i++) d[i] += body[i] * 0.8;
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  rustle(sr) {
    const n = Math.ceil(2 * sr), d = new Float32Array(n), am = smoothNoise(n, 22, sr);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * clamp(0.3 + Math.abs(am[i]) * 1.2, 0, 1.6);
    for (let i = 0; i < 1200; i++) addClick(d, Math.random() * n, powerAmp(1.6, 200) * 2, sr);
    new Biquad('bp', 3800, 0.55, sr).block(d);
    // crossfade loop seam
    const xf = Math.floor(0.05 * sr);
    for (let i = 0; i < xf; i++) { const k = i / xf; d[i] = d[i] * k + d[n - xf + i] * (1 - k); }
    return [normalize(d.subarray(0, n - xf).slice(), 0.9)];
  },
  slide(sr) {
    const out = [];
    for (let v = 0; v < 3; v++) {
      const n = Math.ceil(0.46 * sr), d = new Float32Array(n), am = smoothNoise(n, 70, sr), bp = new Biquad('bp', 1800, 0.9, sr);
      const f0 = rnd(1500, 2100), f1 = rnd(4200, 5600);
      for (let i = 0; i < n; i++) {
        const x = i / n;
        if ((i & 63) === 0) bp.set('bp', f0 * Math.pow(f1 / f0, x), 0.9);
        const env = Math.pow(Math.sin(Math.PI * Math.min(1, x / 0.72)), 0.8) * (x < 0.72 ? 1 : 0);
        d[i] = bp.run((Math.random() * 2 - 1) * env * clamp(0.55 + am[i] * 0.9, 0.1, 1.5));
      }
      for (let i = 0; i < 14; i++) addClick(d, rnd(0.02, 0.3) * sr, rnd(0.02, 0.09), sr, 2500, 8000);
      // the page lifts free: soft air "flap"
      const flap = new Float32Array(n);
      addBurst(flap, 0.29 * sr, 0.028, 1, sr, 0.006);
      new Biquad('lp', 320, 0.7, sr).block(flap);
      addMode(flap, 0.292 * sr, rnd(95, 130), 0.04, 0.35, sr);
      for (let i = 0; i < n; i++) d[i] += flap[i] * 1.4;
      out.push(normalize(fadeOut(d, 0.08)));
    }
    return out;
  },
  // thin steel rim of a wire-mesh bin. Ring bending modes n(n²-1)/sqrt(n²+1),
  // each split into a slightly detuned pair -> the shimmering beat of real metal.
  rim(sr) {
    const out = [], R = [1, 2.76, 5.41, 8.94, 13.4], D = [0.5, 0.32, 0.19, 0.11, 0.065], A = [1, 0.75, 0.55, 0.36, 0.22];
    for (let v = 0; v < 6; v++) {
      const d = new Float32Array(Math.ceil(0.75 * sr)), base = rnd(760, 900), bright = v / 5;
      for (let m = 0; m < R.length; m++) {
        const a = A[m] * Math.pow(0.45 + 0.55 * bright, m), f = base * R[m] * rnd(0.985, 1.015), split = rnd(0.0015, 0.005);
        addMode(d, 0, f, D[m] * rnd(0.8, 1.2), a * 0.62, sr, rnd(0, TAU));
        addMode(d, 0, f * (1 + split), D[m] * rnd(0.8, 1.2), a * 0.38, sr, rnd(0, TAU));
      }
      // paper ball contact: a soft papery tick
      const tick = new Float32Array(d.length);
      for (let i = 0; i < 4; i++) addClick(tick, rnd(0, 0.01) * sr, rnd(0.3, 1), sr, 1500, 6000);
      addBurst(tick, 0, 0.006, 0.8, sr);
      new Biquad('bp', 2600, 0.6, sr).block(tick, 0, Math.ceil(0.05 * sr));
      // sympathetic mesh rattle
      let t = rnd(0.012, 0.02);
      for (let i = 0; i < 6; i++) { addMode(d, t * sr, rnd(2500, 6000), 0.003, 0.12 * (1 - i / 7), sr); t += rnd(0.008, 0.03); }
      for (let i = 0; i < d.length; i++) d[i] += tick[i] * 0.6;
      out.push(normalize(fadeOut(d, 0.15)));
    }
    return out; // ordered dull -> bright
  },
  binwall(sr) {
    const out = [];
    for (let v = 0; v < 6; v++) {
      const d = new Float32Array(Math.ceil(0.42 * sr));
      // ball thud on the mesh
      const thud = new Float32Array(d.length);
      addBurst(thud, 0, rnd(0.01, 0.016), 1, sr, 0.001);
      new Biquad('lp', 1100, 0.7, sr).block(thud);
      // dozens of wire segments each ringing briefly (the mesh "buzz")
      for (let i = 0; i < 26; i++) addMode(d, rnd(0, 0.006) * sr, rnd(700, 4800), rnd(0.015, 0.09), rnd(0.04, 0.22), sr, rnd(0, TAU));
      // wire-on-wire rattle, gaps growing like a settling bounce
      let t = rnd(0.008, 0.015), g = rnd(0.008, 0.014);
      for (let i = 0; i < 10; i++) { addMode(d, t * sr, rnd(1800, 6000), rnd(0.002, 0.005), 0.5 * (1 - i / 11), sr); addBurst(d, t * sr, 0.0005, 0.2 * (1 - i / 11), sr); t += g; g *= rnd(1.1, 1.35); }
      // the whole basket's low mode
      addMode(d, 0, rnd(150, 220), 0.07, 0.5, sr);
      for (let i = 0; i < 4; i++) addClick(d, rnd(0, 0.02) * sr, rnd(0.1, 0.35), sr, 1500, 5000);
      for (let i = 0; i < d.length; i++) d[i] += thud[i] * 1.2;
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  binbottom(sr) {
    const out = [];
    for (let v = 0; v < 6; v++) {
      const n = Math.ceil(0.36 * sr), d = new Float32Array(n);
      // soft low thump with a small pitch drop (bin floor + paper bed)
      const f = rnd(85, 135);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, fr = f * (1 + 0.5 * Math.exp(-t / 0.012));
        ph += TAU * fr / sr;
        d[i] += Math.sin(ph) * Math.exp(-t / 0.055) * (1 - Math.exp(-t / 0.0015));
      }
      const thud = new Float32Array(n);
      addBurst(thud, 0, rnd(0.018, 0.03), 1, sr, 0.002);
      new Biquad('bp', rnd(500, 800), 0.5, sr).block(thud);
      const crk = new Float32Array(n);
      for (let i = 0; i < 9; i++) addClick(crk, 0.035 * Math.pow(Math.random(), 1.4) * sr, rnd(0.2, 1), sr, 900, 3200);
      new Biquad('lp', 3200, 0.7, sr).block(crk);
      addMode(d, 0, rnd(320, 480), 0.05, 0.1, sr);
      for (let i = 0; i < n; i++) d[i] = d[i] * 0.3 + thud[i] * 2.2 + crk[i] * 0.45;
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  floor(sr) { // paper ball on concrete
    const out = [];
    for (let v = 0; v < 5; v++) {
      const n = Math.ceil(0.22 * sr), d = new Float32Array(n), b = new Float32Array(n);
      addBurst(b, 0, rnd(0.004, 0.008), 1, sr, 0.0008);
      new Biquad('bp', rnd(1100, 1700), 0.6, sr).block(b);
      addMode(d, 0, rnd(170, 240), 0.016, 0.45, sr);
      for (let i = 0; i < 4; i++) addClick(d, rnd(0, 0.02) * sr, rnd(0.1, 0.4), sr, 2000, 7000);
      for (let i = 0; i < n; i++) d[i] += b[i] * 1.4;
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  box(sr) { // wooden desk / machine casing: hollow "tok"
    const out = [];
    for (let v = 0; v < 5; v++) {
      const n = Math.ceil(0.3 * sr), d = new Float32Array(n), f = rnd(180, 320);
      addMode(d, 0, f, 0.06, 0.8, sr); addMode(d, 0, f * 2.38, 0.035, 0.45, sr); addMode(d, 0, f * 3.95, 0.02, 0.25, sr);
      const b = new Float32Array(n);
      addBurst(b, 0, 0.003, 1, sr);
      new Biquad('bp', 2100, 0.7, sr).block(b);
      for (let i = 0; i < 3; i++) addClick(d, rnd(0, 0.015) * sr, rnd(0.1, 0.3), sr, 2000, 7000);
      for (let i = 0; i < n; i++) d[i] += b[i] * 0.8;
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  wall(sr) {
    const out = [];
    for (let v = 0; v < 4; v++) {
      const n = Math.ceil(0.2 * sr), d = new Float32Array(n);
      addBurst(d, 0, rnd(0.006, 0.01), 1, sr, 0.001);
      new Biquad('lp', 1000, 0.7, sr).block(d);
      addMode(d, 0, rnd(130, 190), 0.02, 0.25, sr);
      for (let i = 0; i < 3; i++) addClick(d, rnd(0, 0.02) * sr, rnd(0.05, 0.15), sr, 2000, 6000);
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  ball(sr) { // paper on paper
    const out = [];
    for (let v = 0; v < 6; v++) {
      const n = Math.ceil(0.09 * sr), d = new Float32Array(n);
      for (let i = 0; i < 9; i++) addClick(d, 0.035 * Math.pow(Math.random(), 1.5) * sr, rnd(0.2, 1), sr, 1500, 7000);
      addBurst(d, 0, 0.01, 0.5, sr, 0.002);
      new Biquad('lp', 6500, 0.7, sr).block(d);
      new Biquad('hp', 500, 0.7, sr).block(d);
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  // warm mallet (marimba/celesta-ish) at C5 for the reward ladder
  mallet(sr) {
    const n = Math.ceil(1.3 * sr), d = new Float32Array(n), f = 523.25;
    addMode(d, 0, f, 0.55, 1, sr);
    addMode(d, 0, f * 2.0, 0.3, 0.1, sr);
    addMode(d, 0, f * 3.99, 0.15, 0.42, sr);
    addMode(d, 0, f * 9.85, 0.04, 0.14, sr);
    const tr = new Float32Array(n);
    addBurst(tr, 0, 0.0018, 1, sr);
    new Biquad('bp', 3200, 0.8, sr).block(tr, 0, Math.ceil(0.03 * sr));
    for (let i = 0; i < n; i++) d[i] += tr[i] * 0.18;
    fadeIn(d, 24);
    return [normalize(fadeOut(d, 0.15))];
  },
  // glassy glitter: many tiny high partials with staggered onsets
  sparkle(sr) {
    const out = [];
    for (let v = 0; v < 3; v++) {
      const n = Math.ceil(0.75 * sr), d = new Float32Array(n);
      const notes = [84, 88, 91, 96, 100, 103, 108];
      for (let i = 0; i < 16; i++) {
        const t = 0.3 * Math.pow(i / 16, 1.3) + rnd(0, 0.02), m = notes[(Math.random() * notes.length) | 0];
        addMode(d, t * sr, 440 * Math.pow(2, (m - 69) / 12) * rnd(0.998, 1.002), rnd(0.05, 0.16), rnd(0.3, 1) * (1 - i / 22), sr);
      }
      const sh = new Float32Array(n);
      addBurst(sh, 0, 0.12, 1, sr, 0.01);
      new Biquad('hp', 7000, 0.7, sr).block(sh);
      for (let i = 0; i < n; i++) d[i] += sh[i] * 0.12;
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  swish(sr) { // soft airy "fshh" of a clean make
    const out = [];
    for (let v = 0; v < 2; v++) {
      const n = Math.ceil(0.38 * sr), d = new Float32Array(n), bp = new Biquad('bp', 2500, 0.7, sr);
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        if ((i & 63) === 0) bp.set('bp', 2400 + 2400 * Math.min(1, t / 0.12), 0.7);
        const e = t < 0.02 ? t / 0.02 : Math.exp(-(t - 0.02) / 0.075);
        d[i] = bp.run((Math.random() * 2 - 1) * e);
      }
      out.push(normalize(fadeOut(d, 0.2)));
    }
    return out;
  },
  // Rhodes-ish electric piano at C4 for the music
  ep(sr) {
    const n = Math.ceil(2.2 * sr), d = new Float32Array(n), f = 261.63;
    addMode(d, 0, f, 1.1, 1, sr);
    addMode(d, 0, f * 2, 0.6, 0.28, sr);
    addMode(d, 0, f * 3, 0.35, 0.07, sr);
    addMode(d, 0, f * 7.1, 0.06, 0.12, sr); // tine bark
    addMode(d, 0, f * 1.002, 1.3, 0.25, sr, 1.0);
    fadeIn(d, 48);
    return [normalize(fadeOut(d, 0.2))];
  },
  bass(sr) { // round sub at A1
    const n = Math.ceil(1.0 * sr), d = new Float32Array(n), f = 55;
    addMode(d, 0, f, 0.45, 1, sr); addMode(d, 0, f * 2, 0.2, 0.35, sr); addMode(d, 0, f * 3, 0.1, 0.1, sr);
    fadeIn(d, 96);
    return [normalize(fadeOut(d, 0.2))];
  },
  kick(sr) {
    const n = Math.ceil(0.4 * sr), d = new Float32Array(n);
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, f = 46 + 80 * Math.exp(-t / 0.03);
      ph += TAU * f / sr;
      d[i] = Math.sin(ph) * Math.exp(-t / 0.16) * (1 - Math.exp(-t / 0.001));
    }
    const ck = new Float32Array(n); addBurst(ck, 0, 0.0015, 1, sr); new Biquad('lp', 3000, 0.7, sr).block(ck);
    for (let i = 0; i < n; i++) d[i] += ck[i] * 0.15;
    return [normalize(fadeOut(d, 0.2))];
  },
  snare(sr) { // a "paper slap" snare: thwap of a sheet + crackle
    const out = [];
    for (let v = 0; v < 3; v++) {
      const n = Math.ceil(0.3 * sr), d = new Float32Array(n);
      addBurst(d, 0, 0.045, 1, sr, 0.001);
      new Biquad('bp', 1700, 0.6, sr).block(d);
      addMode(d, 0, rnd(180, 210), 0.05, 0.45, sr);
      for (let i = 0; i < 10; i++) addClick(d, 0.04 * Math.pow(Math.random(), 1.4) * sr, rnd(0.1, 0.5), sr);
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  hat(sr) { // crisp paper-tick hat
    const out = [];
    for (let v = 0; v < 4; v++) {
      const n = Math.ceil(0.08 * sr), d = new Float32Array(n);
      addBurst(d, 0, rnd(0.008, 0.016), 1, sr);
      for (let i = 0; i < 3; i++) addClick(d, rnd(0, 0.01) * sr, rnd(0.2, 0.6), sr, 5000, 12000);
      new Biquad('hp', 6500, 0.7, sr).block(d);
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  // electro-mechanical phone bell: clapper strikes two gongs at ~20 Hz, two bursts
  bell(sr) {
    const n = Math.ceil(1.6 * sr), d = new Float32Array(n), eA = new Float32Array(n), eB = new Float32Array(n);
    for (const [s0, s1] of [[0, 0.4], [0.6, 1.0]]) {
      for (let t = s0, k = 0; t < s1; t += 1 / 40, k++) {
        const e = k % 2 ? eB : eA, i = Math.round((t + rnd(0, 0.002)) * sr);
        for (let j = 0; j < 20; j++) e[i + j] += rnd(0.7, 1) * (1 - j / 20) * (j % 2 ? -0.5 : 1);
      }
    }
    const gong = (base) => [[base, 0.6, 1], [base * 1.59, 0.45, 0.55], [base * 2.31, 0.3, 0.45], [base * 3.12, 0.2, 0.3], [base * 4.07, 0.12, 0.2], [base * 1.004, 0.7, 0.4]];
    resonate(d, eA, gong(1150), sr);
    resonate(d, eB, gong(1290), sr);
    return [normalize(fadeOut(d, 0.1))];
  },
  click(sr) {
    const out = [];
    for (let v = 0; v < 2; v++) {
      const n = Math.ceil(0.06 * sr), d = new Float32Array(n);
      addMode(d, 0, rnd(2000, 2600), 0.004, 1, sr); addMode(d, 0, rnd(4200, 5200), 0.002, 0.6, sr);
      addBurst(d, 0, 0.0008, 0.6, sr);
      addMode(d, 0.022 * sr, rnd(3000, 3600), 0.002, 0.35, sr);
      new Biquad('hp', 600, 0.7, sr).block(d);
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  type(sr) { // typewriter: key thunk + slug slapping the platen + escapement tick
    const out = [];
    for (let v = 0; v < 6; v++) {
      const n = Math.ceil(0.12 * sr), d = new Float32Array(n), s = new Float32Array(n);
      addMode(d, 0, rnd(170, 260), 0.022, 0.55, sr);
      addBurst(s, 0.004 * sr, 0.0035, 1, sr);
      new Biquad('bp', rnd(2000, 3000), 0.8, sr).block(s);
      addMode(d, 0.004 * sr, rnd(2700, 3700), 0.025, 0.12, sr);
      addMode(d, 0.028 * sr, rnd(4500, 6000), 0.0025, 0.25, sr);
      for (let i = 0; i < n; i++) d[i] += s[i];
      out.push(normalize(fadeOut(d, 0.3)));
    }
    return out;
  },
  chew(sr) { // paper being chewed by shredder cutters
    const n = Math.ceil(1.3 * sr), d = new Float32Array(n), lo = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / sr, teeth = Math.pow(Math.abs(Math.sin(Math.PI * 38 * t)), 3);
      d[i] = (Math.random() * 2 - 1) * (0.35 + 0.65 * teeth);
      lo[i] = (Math.random() * 2 - 1) * (0.3 + 0.7 * Math.pow(Math.abs(Math.sin(Math.PI * 19 * t + 0.6)), 4));
    }
    new Biquad('bp', 2600, 0.6, sr).block(d);
    new Biquad('bp', 650, 0.9, sr).block(lo);
    for (let i = 0; i < 500; i++) addClick(d, Math.random() * n, powerAmp(1.5, 300) * 3, sr, 1500, 8000);
    for (let i = 0; i < n; i++) d[i] += lo[i] * 0.8;
    fadeIn(d, Math.ceil(0.03 * sr));
    return [normalize(fadeOut(d, 0.08))];
  },
  stamp(sr) { // rubber stamp "ka-CHUNK" for job complete
    const n = Math.ceil(0.35 * sr), d = new Float32Array(n), b = new Float32Array(n);
    addMode(d, 0, 2400, 0.004, 0.3, sr);
    addBurst(b, 0.06 * sr, 0.02, 1, sr, 0.002);
    new Biquad('lp', 700, 0.7, sr).block(b);
    addMode(d, 0.06 * sr, 110, 0.06, 0.9, sr);
    addMode(d, 0.06 * sr, 260, 0.03, 0.35, sr);
    for (let i = 0; i < n; i++) d[i] += b[i];
    return [normalize(fadeOut(d, 0.3))];
  },
  beep(sr) { // distant scanner confirmation beep
    const n = Math.ceil(0.32 * sr), d = new Float32Array(n);
    for (const t0 of [0, 0.14]) for (let i = 0; i < 0.08 * sr; i++) {
      const t = i / sr; d[Math.round(t0 * sr) + i] += Math.sin(TAU * 1975 * t) * Math.min(1, t / 0.004, (0.08 - t) / 0.006);
    }
    return [d];
  },
};

// ---------------------------------------------------------------- engine
export class Sfx {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.volume = 0.9;
    this.musicOn = true;
    this.musicVolume = 1;
    this.ambienceVolume = 1;
    this.voices = 0;
    this.banks = {};
    this._cr = { last: -1, age: 0, excite: 0, cursor: 0 };
    this._lastImp = {};
    this._m = { step: 0, next: 0, level: 0, target: 0, stepDur: 60 / 80 / 4, timer: 0 };
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && this.enabled) { try { this.ctx.resume(); } catch (_) {} this._kick(); }
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let c;
    try { c = new AC({ latencyHint: 'interactive' }); } catch (_) { c = new AC(); }
    this._init(c, {});
    this._kick();
  }

  // iOS: playing a buffer inside the gesture is what really unlocks output.
  _kick() {
    try {
      const c = this.ctx, s = c.createBufferSource();
      s.buffer = c.createBuffer(1, 1, c.sampleRate); s.connect(c.destination); s.start(0);
      if (c.state !== 'running') c.resume();
    } catch (_) {}
  }

  // Build the graph on any (Offline)AudioContext. live=false for tests: no timers.
  _init(c, { live = true, ambience = true, music = true } = {}) {
    this.ctx = c;
    // master: buses -> master gain (mute) -> glue comp -> limiter -> out
    this.master = c.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    const glue = c.createDynamicsCompressor();
    glue.threshold.value = -16; glue.knee.value = 10; glue.ratio.value = 2.5; glue.attack.value = 0.004; glue.release.value = 0.18;
    const lim = c.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
    this.master.connect(glue).connect(lim).connect(c.destination);

    this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
    this.rewardBus = c.createGain(); this.rewardBus.connect(this.master);
    this.crumpleBus = c.createGain(); this.crumpleBus.gain.value = 0.85; this.crumpleBus.connect(this.sfxBus);
    this.ambBus = c.createGain(); this.ambBus.gain.value = this.ambienceVolume; this.ambBus.connect(this.master);
    this.musicDuck = c.createGain(); this.musicDuck.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.musicOn ? MUSIC_GAIN * this.musicVolume : 0; this.musicBus.connect(this.musicDuck);
    // basement reverb
    this.revIn = c.createGain();
    const conv = c.createConvolver(); conv.normalize = true;
    this.revOut = c.createGain(); this.revOut.gain.value = 0.55;
    this.revIn.connect(conv).connect(this.revOut).connect(this.master);
    // crumpling has its own small reverb send (shared node, not per grain)
    const crSend = c.createGain(); crSend.gain.value = 0.08; this.crumpleBus.connect(crSend).connect(this.revIn);
    this._pans = new Map();
    this.white = this._buf([(() => { const d = new Float32Array(c.sampleRate * 2); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return d; })()]);
    // Build only what the very first tap needs synchronously (a few ms), then
    // the rest in small idle slices so unlock never hitches a frame on mobile.
    for (const k of ['crackle', 'click']) this._bank(k);
    const jobs = ['crunch', 'squeeze', 'rustle', () => { conv.buffer = this._impulse(1.5); }, 'slide', 'rim', 'binwall', 'binbottom', 'floor', 'ball', 'mallet', 'sparkle', 'swish'];
    for (const k of Object.keys(BUILDERS)) if (!jobs.includes(k) && !this.banks[k]) jobs.push(k);
    if (ambience) jobs.splice(4, 0, () => this._startAmbience(live));
    const run = (j) => { if (typeof j === 'function') j(); else this._bank(j); };
    if (live) {
      const next = () => { const j = jobs.shift(); if (!j) return; run(j); setTimeout(next, 12); };
      setTimeout(next, 0);
    } else jobs.forEach(run);
    if (live && music) this._startMusic();
    if (live && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        try {
          if (document.hidden) { if (this.ctx.state === 'running') this.ctx.suspend(); }
          else if (this.enabled && this.ctx.state !== 'running') this.ctx.resume();
        } catch (_) {}
      });
    }
  }

  get ok() { return !!this.ctx && this.enabled; }

  setEnabled(on) {
    this.enabled = !!on;
    if (!this.ctx) return;
    const c = this.ctx;
    this.master.gain.setTargetAtTime(on ? this.volume : 0, c.currentTime, 0.04);
    if (on) { if (c.state !== 'running') { try { c.resume(); } catch (_) {} } this._m.next = 0; }
    // muted: after the fade, suspend the whole graph to save battery
    else setTimeout(() => { try { if (!this.enabled && c.state === 'running') c.suspend(); } catch (_) {} }, 250);
  }

  setMusic(on) {
    this.musicOn = !!on;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(on ? MUSIC_GAIN * this.musicVolume : 0, this.ctx.currentTime, 0.4);
    if (on) this._m.next = 0;
  }
  get music() { return this.musicOn; }
  set music(on) { this.setMusic(on); }

  setMusicVolume(v) { this.musicVolume = clamp(v, 0, 1.5); this.setMusic(this.musicOn); }
  setAmbience(v) { this.ambienceVolume = clamp(v, 0, 2); if (this.ambBus) this.ambBus.gain.setTargetAtTime(this.ambienceVolume, this.ctx.currentTime, 0.3); }

  // streak -> music intensity (0 calm .. 4 full groove). Applied on the next bar.
  setIntensity(streak) {
    const s = Math.max(0, streak | 0);
    this._m.target = s >= 12 ? 4 : s >= 7 ? 3 : s >= 3 ? 2 : s >= 1 ? 1 : 0;
  }

  // ---------------------------------------------------------------- internals
  _buf(chans) {
    const c = this.ctx, b = c.createBuffer(chans.length, chans[0].length, c.sampleRate);
    chans.forEach((d, i) => { if (b.copyToChannel) b.copyToChannel(d, i); else b.getChannelData(i).set(d); });
    return b;
  }

  _bank(name) {
    let b = this.banks[name];
    if (!b) { b = this.banks[name] = BUILDERS[name](this.ctx.sampleRate).map((d) => this._buf([d])); }
    return b;
  }

  // Concrete basement: dense early reflections, darkening diffuse tail.
  _impulse(sec) {
    const c = this.ctx, sr = c.sampleRate, n = Math.ceil(sec * sr), chans = [];
    for (let ch = 0; ch < 2; ch++) {
      const d = new Float32Array(n), lp = new Biquad('lp', 9000, 0.6, sr), pre = Math.floor(0.011 * sr);
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr;
        if ((i & 255) === 0) lp.set('lp', 9000 * Math.exp(-t * 2.2) + 600, 0.6);
        d[i] = lp.run((Math.random() * 2 - 1) * Math.exp(-t * 4.2));
      }
      for (let r = 0; r < 14; r++) { const i = pre + Math.floor(rnd(0.002, 0.07) * sr); d[i] += rnd(-0.9, 0.9) * (1 - r / 16); }
      fadeIn(d.subarray(pre), 64);
      chans.push(fadeOut(d, 0.1));
    }
    return this._buf(chans);
  }

  _pan(pan, bus) {
    const q = Math.round(clamp(pan || 0, -1, 1) * 4) / 4;
    if (!this.ctx.createStereoPanner || q === 0) return bus;
    const key = bus.__id || (bus.__id = Math.random().toString(36).slice(2));
    let p = this._pans.get(key + q);
    if (!p) { p = this.ctx.createStereoPanner(); p.pan.value = q; p.connect(bus); this._pans.set(key + q, p); }
    return p;
  }

  // Fire a one-shot buffer. prio 2 ignores the voice cap (rewards / UI).
  _play(buf, t, { gain = 1, rate = 1, pan = 0, wet = 0, bus = this.sfxBus, prio = 1, detune = 0 } = {}) {
    if (!buf || !(gain > 0)) return null;
    if (this.voices >= (prio < 2 ? MAX_VOICES : MAX_VOICES * 1.5)) return null;
    const c = this.ctx;
    const src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    if (detune && src.detune) src.detune.value = detune;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(this._pan(pan, bus));
    let s = null;
    if (wet > 0) { s = c.createGain(); s.gain.value = wet; g.connect(s); s.connect(this.revIn); }
    this.voices++;
    src.onended = () => { this.voices--; try { src.disconnect(); g.disconnect(); if (s) s.disconnect(); } catch (_) {} };
    src.start(Math.max(t, c.currentTime));
    return { src, g };
  }

  // reward mallet note (MIDI) with gentle humanisation
  _mallet(t, midi, gain, pan = 0, wet = 0.3, bus = this.rewardBus) {
    return this._play(this._bank('mallet')[0], t, { gain: gain * rnd(0.9, 1), rate: midiRate(midi, 72) * Math.pow(2, rnd(-5, 5) / 1200), pan, wet, bus, prio: 2 });
  }

  _duck(depth = 0.5, hold = 0.3) {
    const g = this.musicDuck.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(depth, t, 0.015); g.setTargetAtTime(1, t + hold, 0.35);
  }

  // ---------------------------------------------------------------- paper
  // Called every frame while crumpling (intensity 0..1). Crackles are a
  // self-exciting point process (clicks trigger more clicks -> bursts) with
  // power-law energies; density rises and facets get smaller as the ball tightens.
  crumpleTick(dt, intensity = 0.6) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime, S = this._cr;
    dt = clamp(dt || 0.016, 0.001, 0.1);
    intensity = clamp(intensity, 0, 1);
    if (now - S.last > 0.25) { S.age = 0; S.excite = 0; S.cursor = now + 0.01; }
    S.last = now;
    S.age += dt * (0.55 + intensity * 0.6);
    const p = clamp(S.age / 0.85, 0, 1);
    const LAT = 0.03, end = now + LAT + dt;
    let t = Math.max(S.cursor, now + 0.004), count = 0;
    const base = (30 + 260 * p) * (0.45 + 0.75 * intensity);
    const lvl = (0.3 + 0.85 * p) * (0.65 + 0.35 * intensity) * 1.2; // builds as the ball tightens
    const crackle = this._bank('crackle'), crunch = this.banks.crunch || crackle;
    for (;;) {
      const lam = base + S.excite, step = -Math.log(1 - Math.random()) / lam;
      t += step; S.excite *= Math.exp(-step / 0.028);
      if (t >= end || count >= 9) break;
      count++;
      const a = powerAmp(1.5, 800);
      S.excite = Math.min(420, S.excite + 30 + a * 120);
      if (this.voices >= CRACKLE_VOICES) continue;
      const big = a > 0.45 && Math.random() < 0.3 + p * 0.2;
      const pan = (Math.random() - 0.5) * 0.5;
      if (big) this._play(pick(crunch), t, { gain: (0.25 + a * 0.55) * lvl, rate: rnd(0.8, 1.05) + p * 0.15, pan, bus: this.crumpleBus });
      else this._play(pick(crackle), t, { gain: (0.05 + a * 0.75) * lvl, rate: rnd(0.75, 1.05) + p * 0.25 - a * 0.15, pan, bus: this.crumpleBus });
    }
    S.cursor = end;
    // continuous friction rustle underneath; auto-fades if ticks stop
    const r = this.banks.rustle ? this._rustle() : null;
    if (r) {
      r.gain.cancelScheduledValues(now);
      r.gain.setTargetAtTime(0.06 * (0.4 + intensity) * (1 - 0.3 * p), now, 0.03);
      r.gain.setTargetAtTime(0, now + 0.12, 0.06);
    }
  }

  _rustle() {
    if (this._rus) return this._rus;
    const c = this.ctx, src = c.createBufferSource();
    src.buffer = this._bank('rustle')[0]; src.loop = true;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(g).connect(this.crumpleBus); src.start();
    this._rus = g;
    return g;
  }

  crumpleFinish() {
    if (!this.ok) return;
    const now = this.ctx.currentTime, S = this._cr;
    S.last = -1; S.age = 0; S.excite = 0;
    this._play(pick(this._bank('squeeze')), now + 0.005, { gain: 1.5, rate: rnd(0.95, 1.08), bus: this.crumpleBus, prio: 2 });
    this._play(pick(this._bank('crunch')), now + 0.01, { gain: 0.9, rate: rnd(0.85, 1), bus: this.crumpleBus, prio: 2 });
    const crk = this._bank('crackle');
    for (let i = 0; i < 6; i++) this._play(pick(crk), now + 0.03 + 0.15 * Math.pow(Math.random(), 1.5), { gain: powerAmp(1.5, 300) * 0.8 + 0.1, rate: rnd(1.0, 1.4), pan: rnd(-0.25, 0.25), bus: this.crumpleBus });
    if (this._rus) { const g = this._rus.gain; g.cancelScheduledValues(now); g.setTargetAtTime(0.07, now, 0.01); g.setTargetAtTime(0, now + 0.12, 0.05); }
  }

  pickup() {
    if (!this.ok) return;
    this._cr.last = -1;
    this._play(pick(this._bank('slide')), this.ctx.currentTime + 0.005, { gain: 0.22, rate: rnd(0.92, 1.08), wet: 0.08 });
  }

  whoosh(speed = 6) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime;
    const s = clamp((speed - 2.5) / 10, 0, 1);
    const src = c.createBufferSource(); src.buffer = this.white; src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    const peak = 900 + s * 2300;
    bp.frequency.setValueAtTime(380 + s * 200, now);
    bp.frequency.exponentialRampToValueAtTime(peak, now + 0.055);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.5);
    // tumbling crumpled ball: flutter amplitude modulation
    const flut = c.createGain(); flut.gain.value = 0.7;
    const lfo = c.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = 11 + s * 14;
    const lg = c.createGain(); lg.gain.value = 0.3; lfo.connect(lg).connect(flut.gain);
    // recedes from the camera: darker over time
    const lp = c.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(9000, now); lp.frequency.exponentialRampToValueAtTime(1600, now + 0.55);
    const g = c.createGain(), A = 0.32 + s * 0.3;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(A, now + 0.045);
    g.gain.exponentialRampToValueAtTime(A * 0.35, now + 0.16);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
    src.connect(bp).connect(flut).connect(lp).connect(g).connect(this.sfxBus);
    const ws = c.createGain(); ws.gain.value = 0.18; g.connect(ws).connect(this.revIn);
    src.start(now, Math.random()); lfo.start(now);
    src.stop(now + 0.62); lfo.stop(now + 0.62);
    this.voices++;
    src.onended = () => { this.voices--; try { src.disconnect(); bp.disconnect(); flut.disconnect(); lfo.disconnect(); lg.disconnect(); lp.disconnect(); g.disconnect(); ws.disconnect(); } catch (_) {} };
    // arm swoosh body
    if (speed > 4) this._play(pick(this._bank('swish')), now, { gain: 0.08 + s * 0.12, rate: 0.45 + s * 0.15 });
  }

  // ---------------------------------------------------------------- impacts
  impact(kind, speed = 3, pan = 0, dist = 3) {
    if (!this.ok) return;
    const now = this.ctx.currentTime;
    const prev = this._lastImp[kind];
    const gap = kind === 'ball' ? 0.06 : 0.035;
    if (prev && now - prev.t < gap && speed < prev.s * 1.6) return; // contact chatter
    this._lastImp[kind] = { t: now, s: speed };
    const K = {
      rim: [0.55, 0.22], binwall: [0.55, 0.14], binbottom: [0.6, 0.1], floor: [0.42, 0.3],
      box: [0.4, 0.18], wall: [0.3, 0.3], ball: [0.4, 0.08],
    }[kind];
    if (!K) return;
    const vel = clamp(speed / 5, 0, 1.3);
    const att = 1 / (1 + 0.16 * Math.max(0, dist - 1.2));
    const gain = K[0] * Math.pow(vel, 1.15) * att;
    if (gain < 0.008) return;
    const wet = clamp(K[1] + 0.035 * dist, 0, 0.6);
    const bank = this._bank(kind);
    // harder hits pick brighter variants (rim bank is ordered dull -> bright)
    const idx = kind === 'rim' ? clamp(Math.floor((vel * 0.7 + Math.random() * 0.45) * bank.length), 0, bank.length - 1) : (Math.random() * bank.length) | 0;
    this._play(bank[idx], now, { gain, rate: rnd(0.95, 1.05) * (kind === 'binbottom' ? 1 + 0.08 * (1 - vel) : 1), pan, wet });
    // paper ball also crinkles a little on hard contacts
    if (vel > 0.5 && kind !== 'ball' && kind !== 'binbottom') this._play(pick(this._bank('ball')), now + 0.002, { gain: 0.12 * vel * att, pan });
  }

  // ---------------------------------------------------------------- rewards
  score(kind, streak = 1) {
    if (!this.ok) return;
    const t0 = this.ctx.currentTime + 0.012;
    const s = Math.max(1, streak | 0), swish = kind === 'swish';
    const base = Math.min(s - 1, 6);
    const seq = swish ? [0, 1, 2, 4] : [0, 2];
    const gap = swish ? 0.052 : 0.072;
    seq.forEach((k, i) => {
      const last = i === seq.length - 1, t = t0 + i * gap + rnd(0, 0.005);
      const g = (last ? 0.36 : 0.26) * (swish ? 0.95 : 1);
      this._mallet(t, LADDER[base + k], g, (i % 2 ? 0.12 : -0.12), 0.28);
      // past the top of the ladder: an octave "shine" instead of climbing further
      if (last && s >= 8) this._mallet(t + 0.003, LADDER[base + k] + 12, 0.09 + Math.min(0.06, (s - 8) * 0.008), 0, 0.4);
    });
    if (swish) {
      this._play(pick(this._bank('swish')), t0 - 0.01, { gain: 0.2, rate: rnd(0.95, 1.05), wet: 0.15, bus: this.rewardBus, prio: 2 });
      this._play(pick(this._bank('sparkle')), t0 + 0.05, { gain: 0.13, rate: rnd(0.97, 1.04), wet: 0.35, bus: this.rewardBus, prio: 2 });
    } else if (s >= 3) {
      this._play(pick(this._bank('sparkle')), t0 + 0.06, { gain: 0.04 + Math.min(0.05, s * 0.004), rate: rnd(0.97, 1.04), wet: 0.35, bus: this.rewardBus, prio: 2 });
    }
    if (s >= 5 && s % 5 === 0) this._milestone(t0 + seq.length * gap + 0.05, s);
    this._duck(0.55, 0.3 + (s % 5 === 0 ? 0.6 : 0));
  }

  _milestone(t, s) {
    const lvl = Math.min(4, Math.floor(s / 5));
    const n = 4 + lvl;
    for (let i = 0; i < n; i++) this._mallet(t + i * 0.034, LADDER[Math.min(11, 2 + i)], 0.16 + i * 0.025, (i / n - 0.5) * 0.6, 0.35);
    const tc = t + n * 0.034 + 0.03;
    // resolving C major chord: mallet top + EP body + soft sub
    [79, 84, 88].forEach((m, i) => this._mallet(tc + i * 0.008, m, 0.22, (i - 1) * 0.25, 0.5));
    const ep = this._bank('ep')[0];
    [60, 67, 76].forEach((m) => this._play(ep, tc, { gain: 0.12, rate: midiRate(m, 60), wet: 0.45, bus: this.rewardBus, prio: 2 }));
    this._play(this._bank('kick')[0], tc, { gain: 0.3, rate: 0.9, bus: this.rewardBus, prio: 2 });
    for (let i = 0; i < Math.min(3, lvl); i++) this._play(pick(this._bank('sparkle')), tc + i * 0.09, { gain: 0.12, rate: rnd(0.95, 1.1), pan: rnd(-0.5, 0.5), wet: 0.5, bus: this.rewardBus, prio: 2 });
  }

  miss() {
    if (!this.ok) return;
    const t = this.ctx.currentTime + 0.01;
    this._mallet(t, 62, 0.07, 0, 0.25);
    this._mallet(t + 0.11, 57, 0.065, 0, 0.3);
  }

  coin(i = 0) {
    if (!this.ok) return;
    const t = this.ctx.currentTime + 0.005, m = [88, 91, 93, 96, 98][((i | 0) % 5 + 5) % 5];
    this._mallet(t, m, 0.14, 0.1, 0.2);
    this._mallet(t + 0.045, m + 5, 0.09, -0.1, 0.25);
  }

  jobDone() {
    if (!this.ok) return;
    const t = this.ctx.currentTime + 0.01;
    this._play(this._bank('stamp')[0], t, { gain: 0.7, wet: 0.2, bus: this.rewardBus, prio: 2 });
    const t1 = t + 0.16;
    [72, 76, 79, 83, 86, 88].forEach((m, i) => this._mallet(t1 + i * 0.075, m, 0.2 + i * 0.02, (i / 5 - 0.5) * 0.5, 0.4));
    const ep = this._bank('ep')[0], tc = t1 + 6 * 0.075;
    [48, 55, 59, 64, 67].forEach((m, i) => this._play(ep, tc + i * 0.012, { gain: 0.14, rate: midiRate(m, 60), wet: 0.5, bus: this.rewardBus, prio: 2 }));
    this._play(this._bank('sparkle')[0], tc, { gain: 0.14, wet: 0.5, bus: this.rewardBus, prio: 2 });
    this._duck(0.4, 1.4);
  }

  // ---------------------------------------------------------------- shredder
  shred(dur = 1.1) {
    if (!this.ok) return;
    const c = this.ctx, now = c.currentTime, end = now + dur;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(40, now);
    o.frequency.exponentialRampToValueAtTime(118, now + 0.12);
    o.frequency.setTargetAtTime(98, now + 0.15, 0.08);              // load sag as paper bites
    o.frequency.setTargetAtTime(118, end - 0.15, 0.05);
    o.frequency.setTargetAtTime(30, end + 0.02, 0.12);               // spin-down
    const whine = c.createOscillator(); whine.type = 'triangle';
    whine.frequency.setValueAtTime(440, now);
    whine.frequency.exponentialRampToValueAtTime(1298, now + 0.12);
    whine.frequency.setTargetAtTime(1078, now + 0.15, 0.08);
    whine.frequency.setTargetAtTime(1298, end - 0.15, 0.05);
    whine.frequency.setTargetAtTime(330, end + 0.02, 0.12);
    const wg = c.createGain(); wg.gain.value = 0.12;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 1.5;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.08);
    g.gain.setValueAtTime(0.11, end);
    g.gain.exponentialRampToValueAtTime(0.0001, end + 0.4);
    o.connect(f); whine.connect(wg).connect(f); f.connect(g).connect(this.sfxBus);
    o.start(now); whine.start(now); o.stop(end + 0.45); whine.stop(end + 0.45);
    this.voices++;
    o.onended = () => { this.voices--; try { o.disconnect(); whine.disconnect(); wg.disconnect(); f.disconnect(); g.disconnect(); } catch (_) {} };
    // paper chewing
    const chew = this._play(this._bank('chew')[0], now + 0.1, { gain: 0.65, rate: rnd(0.95, 1.05), wet: 0.08, prio: 2 });
    if (chew) {
      const cg = chew.g.gain, ce = Math.max(now + 0.25, end - 0.1);
      cg.setValueAtTime(0.65, ce); cg.linearRampToValueAtTime(0.0001, ce + 0.08);
      chew.src.stop(ce + 0.1);
    }
    this._play(pick(this._bank('crunch')), now + 0.1, { gain: 0.5, rate: 0.8 });
  }

  // ---------------------------------------------------------------- story / ui
  ring() {
    if (!this.ok) return;
    this._play(this._bank('bell')[0], this.ctx.currentTime + 0.01, { gain: 0.21, rate: rnd(0.995, 1.005), wet: 0.3, bus: this.rewardBus, prio: 2 });
  }

  click() {
    if (!this.ok) return;
    this._play(pick(this._bank('click')), this.ctx.currentTime, { gain: 0.45, rate: rnd(0.95, 1.05), bus: this.rewardBus, prio: 2 });
  }

  type() {
    if (!this.ok) return;
    this._play(pick(this._bank('type')), this.ctx.currentTime, { gain: rnd(0.13, 0.19), rate: rnd(0.94, 1.06), pan: rnd(-0.2, 0.2), wet: 0.06, bus: this.rewardBus });
  }

  // ---------------------------------------------------------------- ambience
  _startAmbience(live) {
    const c = this.ctx, sr = c.sampleRate;
    // room tone: brown noise
    const n = sr * 4, d = new Float32Array(n);
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const xf = Math.floor(0.1 * sr);
    for (let i = 0; i < xf; i++) { const k = i / xf; d[i] = d[i] * k + d[n - xf + i] * (1 - k); }
    const src = c.createBufferSource(); src.buffer = this._buf([d.slice(0, n - xf)]); src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
    const g = c.createGain(); g.gain.value = 0.022;
    src.connect(lp).connect(g).connect(this.ambBus); src.start();
    // HVAC air
    const air = c.createBufferSource(); air.buffer = this.white; air.loop = true;
    const abp = c.createBiquadFilter(); abp.type = 'bandpass'; abp.frequency.value = 480; abp.Q.value = 0.5;
    const ag = c.createGain(); ag.gain.value = 0.004;
    air.connect(abp).connect(ag).connect(this.ambBus); air.start();
    // fluorescent hum (120 Hz + buzzy harmonics)
    [[120, 0.0022], [240, 0.001], [360, 0.0005]].forEach(([f, a]) => {
      const o = c.createOscillator(); o.frequency.value = f;
      const og = c.createGain(); og.gain.value = a;
      o.connect(og).connect(this.ambBus); o.start();
    });
    if (!live) return;
    // distant scanners: page flip whirr + confirmation beep, far away in the room
    const event = () => {
      if (this.ok && this.ctx.state === 'running' && this.banks.beep && this.banks.slide) {
        const t = c.currentTime, pan = rnd(-0.8, 0.8);
        this._play(pick(this.banks.slide), t, { gain: 0.035, rate: rnd(0.55, 0.75), pan, wet: 0.9, bus: this.ambBus });
        if (Math.random() < 0.7) this._play(this.banks.beep[0], t + 0.5, { gain: 0.01, pan, wet: 0.9, bus: this.ambBus });
      }
      setTimeout(event, 7000 + Math.random() * 10000);
    };
    setTimeout(event, 5000);
  }

  // ---------------------------------------------------------------- music
  _startMusic() {
    if (this._m.timer) return;
    this._m.timer = setInterval(() => this._musicPump(), 50);
  }

  _musicPump() {
    const c = this.ctx, M = this._m;
    if (!c || !this.musicOn || !this.enabled || c.state !== 'running') return;
    const now = c.currentTime;
    if (M.next < now - 0.05) { M.next = now + 0.06; M.step = Math.ceil(M.step / 16) * 16; } // resync after a stall
    while (M.next < now + 0.25) { this._musicStep(M.step, M.next); M.step++; M.next += M.stepDur; }
  }

  // test helper: render music synchronously from t0 for `bars` bars
  _musicRender(t0, bars, level) {
    const M = this._m; M.next = t0; M.step = 0;
    if (level !== undefined) { M.level = M.target = level; }
    for (let i = 0; i < bars * 16; i++) { this._musicStep(M.step, M.next); M.step++; M.next += M.stepDur; }
  }

  _musicStep(step, t) {
    if (!this.banks.ep || !this.banks.kick) { this._bank('ep'); this._bank('kick'); }
    const M = this._m, s16 = step % 16, bar = Math.floor(step / 16);
    if (s16 === 0) M.level = M.target;
    const L = M.level, chord = CHORDS[Math.floor(bar / 2) % 4];
    const tt = t + (s16 % 2 ? M.stepDur * 0.17 : 0); // lazy swing
    const bus = this.musicBus, wob = rnd(-6, 6);
    const ep = this.banks.ep[0];
    // pad on every chord change
    if (s16 === 0 && bar % 2 === 0) this._pad(t, chord.pad, M.stepDur * 32);
    // sparse electric piano
    if ((s16 === 0 && Math.random() < 0.8) || (s16 === 8 && L >= 1 && Math.random() < 0.6) || (s16 === 11 && Math.random() < 0.2))
      this._play(ep, tt, { gain: rnd(0.12, 0.18), rate: midiRate(pick(chord.tones), 60), detune: wob, pan: rnd(-0.4, 0.4), wet: 0.35, bus });
    if (L >= 1) {
      const k = this.banks.kick[0];
      if (s16 === 0 || s16 === 10 || (s16 === 7 && Math.random() < 0.3) || (L >= 3 && s16 === 3 && Math.random() < 0.4))
        this._play(k, t, { gain: s16 === 0 ? 0.3 : 0.22, bus });
      if (s16 === 4 || s16 === 12) this._play(pick(this._bank('snare')), tt, { gain: L >= 2 ? 0.26 : 0.17, rate: rnd(0.96, 1.04), wet: 0.25, bus });
    }
    if (L >= 2) {
      const hat = this._bank('hat');
      if (s16 % 2 === 0) this._play(pick(hat), tt, { gain: s16 % 4 === 2 ? 0.1 : 0.065, rate: rnd(0.9, 1.1), pan: 0.25, bus });
      else if (L >= 3) this._play(pick(hat), tt, { gain: rnd(0.03, 0.05), rate: rnd(0.9, 1.1), pan: 0.25, bus });
      const b = this._bank('bass')[0];
      const bn = s16 === 0 ? chord.bass : s16 === 6 && Math.random() < 0.6 ? chord.bass : s16 === 10 ? chord.bass + (Math.random() < 0.5 ? 7 : 12) : s16 === 14 && Math.random() < 0.4 ? chord.bass + 10 : 0;
      if (bn) this._play(b, tt, { gain: 0.28, rate: midiRate(bn, 33), detune: wob * 0.5, bus });
    }
    if (L >= 3 && s16 % 2 === 0 && Math.random() < 0.5)
      this._play(ep, tt, { gain: rnd(0.06, 0.1), rate: midiRate(pick(ARP), 60), detune: wob, pan: rnd(-0.6, 0.6), wet: 0.45, bus });
    if (L >= 4 && Math.random() < 0.45)
      this._play(pick(this._bank('crackle')), tt + rnd(0, 0.01), { gain: rnd(0.04, 0.09), rate: rnd(1.1, 1.5), pan: rnd(-0.7, 0.7), bus });
  }

  _pad(t, notes, len) {
    const c = this.ctx;
    if (!this._padBus) {
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100; lp.Q.value = 0.5;
      const pg = c.createGain(); pg.gain.value = 1;
      lp.connect(pg).connect(this.musicBus);
      const ps = c.createGain(); ps.gain.value = 0.4; pg.connect(ps).connect(this.revIn);
      this._padBus = lp;
    }
    for (const m of notes) {
      const f = 440 * Math.pow(2, (m - 69) / 12), g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.03, t + 1.4);
      g.gain.setValueAtTime(0.03, t + len - 1.0);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.6);
      const os = [-7, 7].map((cents) => { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = cents; o.connect(g); o.start(t); o.stop(t + len + 0.7); return o; });
      g.connect(this._padBus);
      os[0].onended = () => { try { os.forEach((o) => o.disconnect()); g.disconnect(); } catch (_) {} };
    }
  }
}

export const sfx = new Sfx();
