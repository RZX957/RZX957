// Physics regression tests. Run: node tests/physics.test.mjs  (no dependencies)
import { Ball, PhysicsWorld, PHYS } from '../src/physics.js';

const H = 1 / 240;
const PITCH = 36 * Math.PI / 180;
const LAUNCH = { x: 0.06, y: 1.17, z: 0.04 };
let failures = 0, passes = 0;

function test(name, fn) {
  try { fn(); passes++; console.log(`  ok   ${name}`); }
  catch (e) { failures++; console.log(`  FAIL ${name}\n       ${e.message}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

function makeBin(over = {}) {
  return { x: 0, z: -2.5, y: 0, h: 0.42, rTop: 0.165, rBot: 0.125, vx: 0, minX: -1, maxX: 1, kind: 'mesh', ...over };
}

// world that records every onBinEnter call per ball
function makeWorld(bins = [makeBin()]) {
  const w = new PhysicsWorld();
  w.bins = bins;
  w.log = new Map();
  w.onBinEnter = (b, bin) => {
    if (!w.log.has(b)) w.log.set(b, []);
    w.log.get(b).push({ bin, touched: { ...b.touched }, age: b.age });
  };
  return w;
}
function run(w, seconds, each) { const n = Math.round(seconds / H); for (let i = 0; i < n; i++) { w.step(H); each && each(i); } }
function throwBall(w, speed, yaw = 0, spin = { x: -14, y: 0, z: 0 }, seed = 1) {
  const v = { x: Math.sin(yaw) * Math.cos(PITCH) * speed, y: Math.sin(PITCH) * speed, z: -Math.cos(yaw) * Math.cos(PITCH) * speed };
  const b = new Ball(LAUNCH, v, spin);
  b.userData.seed = seed;
  return w.add(b);
}
function radial(b, bin) { return Math.hypot(b.p.x - bin.x, b.p.z - bin.z); }
function insideShell(w, b, bin) {
  const y = b.p.y - bin.y;
  return y > 0 && y < bin.h && radial(b, bin) < w.binRadiusAt(bin, y);
}
// speed that brings the ball through the rim plane at horizontal distance D (no bins in the way)
function speedFor(D, yaw = 0, spin) {
  const reach = (s) => {
    const w = makeWorld([]);
    const b = throwBall(w, s, yaw, spin);
    let prevY = b.p.y, prevD = 0;
    for (let i = 0; i < 2400; i++) {
      w.step(H);
      const d = Math.hypot(b.p.x - LAUNCH.x, b.p.z - LAUNCH.z);
      if (b.v.y < 0 && b.p.y <= 0.42 && prevY > 0.42) return prevD + (d - prevD) * (prevY - 0.42) / (prevY - b.p.y);
      prevY = b.p.y; prevD = d;
    }
    return 0;
  };
  let lo = 2, hi = 14;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (reach(m) < D) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
function onlyCall(w, b) {
  const calls = w.log.get(b) || [];
  assert(calls.length === 1, `onBinEnter fired ${calls.length} times (expected exactly 1)`);
  return calls[0];
}

console.log('PULP physics tests');

test('straight swish into a bin', () => {
  const bin = makeBin();
  const w = makeWorld([bin]);
  const D = Math.hypot(bin.x - LAUNCH.x, bin.z - LAUNCH.z);
  const s = speedFor(D);
  const b = throwBall(w, s);
  run(w, 4);
  const c = onlyCall(w, b);
  assert(c.bin === bin, 'ball should score');
  assert(!c.touched.rim && !c.touched.binWall && !c.touched.floor, `swish expected, touched=${JSON.stringify(c.touched)}`);
  assert(b.state === 'in' && b.sleeping && insideShell(w, b, bin), 'ball should rest inside');
});

test('rim hit then in', () => {
  let ins = 0;
  for (let k = 0; k < 6; k++) {
    const bin = makeBin();
    const w = makeWorld([bin]);
    // drop onto the rim, centre slightly inside the rim circle
    const b = w.add(new Ball({ x: bin.x - bin.rTop + 0.012 + k * 0.002, y: bin.h + 0.35, z: bin.z }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 0 }));
    b.userData.seed = k;
    run(w, 5);
    const c = onlyCall(w, b);
    assert(c.touched.rim, 'should have touched the rim');
    if (c.bin === bin) { ins++; assert(insideShell(w, b, bin) && b.sleeping, 'should settle inside'); }
  }
  assert(ins >= 5, `only ${ins}/6 inside-biased rim hits went in`);
});

test('rim hit then out = miss', () => {
  for (let k = 0; k < 6; k++) {
    const bin = makeBin();
    const w = makeWorld([bin]);
    const b = w.add(new Ball({ x: bin.x - bin.rTop - 0.014 - k * 0.002, y: bin.h + 0.35, z: bin.z }, { x: -0.1, y: -1.2, z: 0 }, { x: 0, y: 0, z: 0 }));
    b.userData.seed = k;
    run(w, 6);
    const c = onlyCall(w, b);
    assert(c.touched.rim, 'should have touched the rim');
    assert(c.bin === null && b.state === 'miss', 'rim-out must be a miss');
    assert(!insideShell(w, b, bin), 'ball must end outside');
  }
});

test('thrown rim shots: near-rim in/out both happen, every ball resolves once, none hover', () => {
  const bin = makeBin();
  const D = Math.hypot(bin.x - LAUNCH.x, bin.z - LAUNCH.z);
  let ins = 0, outs = 0, rims = 0;
  for (let k = -12; k <= 12; k++) {
    const w = makeWorld([makeBin()]);
    const s = speedFor(D + k * 0.0125 + (k > 0 ? 0.09 : -0.09));
    const b = throwBall(w, s, 0, { x: -14, y: 0, z: 0 }, k + 40);
    run(w, 8);
    const c = onlyCall(w, b);
    if (c.touched.rim) rims++;
    if (c.bin) ins++; else outs++;
    assert(b.sleeping || b.state !== 'flying', 'ball still undecided');
    if (c.bin) assert(insideShell(w, b, w.bins[0]), 'scored ball must end inside');
    else assert(!insideShell(w, b, w.bins[0]), 'missed ball must end outside');
  }
  assert(rims >= 8 && ins > 2 && outs > 2, `rims=${rims} ins=${ins} outs=${outs}`);
});

test('ball balanced on top of the rim does not hover', () => {
  for (const off of [-0.003, 0, 0.003]) {
    const bin = makeBin();
    const w = makeWorld([bin]);
    const b = w.add(new Ball({ x: bin.x + bin.rTop + off, y: bin.h + PHYS.rimTube + PHYS.radius, z: bin.z }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
    b.userData.seed = 7;
    run(w, 4);
    onlyCall(w, b);
    assert(b.p.y < bin.h, `still perched on the rim (y=${b.p.y.toFixed(3)})`);
  }
});

test('no tunnelling at 12.5 m/s into the bin wall from outside (and out from inside)', () => {
  let n = 0;
  for (const yy of [0.05, 0.12, 0.2, 0.3, 0.38, 0.41]) {
    for (const ang of [0, 0.4, -0.7, 1.2]) {
      for (const vy of [0, -3, 3]) {
        const bin = makeBin();
        const w = makeWorld([bin]);
        const dx = Math.cos(ang), dz = Math.sin(ang);
        const b = w.add(new Ball({ x: bin.x - dx * 0.6, y: yy, z: bin.z - dz * 0.6 }, { x: dx * 12.5, y: vy, z: dz * 12.5 }, { x: 0, y: 0, z: 0 }));
        b.userData.seed = n++;
        let bad = false;
        run(w, 1.5, () => { if (insideShell(w, b, bin)) bad = true; });
        assert(!bad, `tunnelled in at y=${yy} ang=${ang} vy=${vy}`);
        assert((w.log.get(b) || [])[0]?.bin !== bin, 'must not score');
        // from the inside, outward
        const w2 = makeWorld([makeBin()]);
        const b2 = w2.add(new Ball({ x: bin.x, y: Math.min(yy, 0.3), z: bin.z }, { x: dx * 12.5, y: Math.min(vy, 0), z: dz * 12.5 }, { x: 0, y: 0, z: 0 }));
        let out = false;
        run(w2, 1.5, () => { const y = b2.p.y; if (y < w2.bins[0].h - 0.05 && !insideShell(w2, b2, w2.bins[0])) out = true; });
        assert(!out, `tunnelled out at y=${yy} ang=${ang}`);
      }
    }
  }
});

test('fast thrown ball onto the bin outer wall never scores', () => {
  // flat line drives at the wall
  for (let k = 0; k < 10; k++) {
    const bin = makeBin({ z: -1.2 });
    const w = makeWorld([bin]);
    const b = w.add(new Ball({ x: 0, y: 0.15 + k * 0.025, z: 0 }, { x: 0, y: 0.5, z: -12.5 }, { x: -14, y: 0, z: 0 }));
    b.userData.seed = k;
    run(w, 6);
    const c = onlyCall(w, b);
    assert(c.bin === null, `scored through the wall at y=${(0.15 + k * 0.025).toFixed(3)}`);
  }
});

test('20 balls dropped into a bin all settle inside, sleeping, state in', () => {
  const bin = makeBin();
  const w = makeWorld([bin]);
  const balls = [];
  let seed = 3;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  let i = 0;
  run(w, 12, (step) => {
    if (i < 20 && step % 36 === 0) {
      const a = rnd() * Math.PI * 2, rr = rnd() * 0.05;
      const b = w.add(new Ball({ x: bin.x + Math.cos(a) * rr, y: 1.0 + rnd() * 0.3, z: bin.z + Math.sin(a) * rr },
        { x: (rnd() - 0.5) * 0.3, y: -2 - rnd() * 2, z: (rnd() - 0.5) * 0.3 }, { x: (rnd() - 0.5) * 20, y: (rnd() - 0.5) * 20, z: (rnd() - 0.5) * 20 }));
      b.userData.seed = i++;
      balls.push(b);
    }
  });
  for (const b of balls) {
    const c = onlyCall(w, b);
    assert(c.bin === bin, `every ball should score (ball at ${b.p.x.toFixed(3)},${b.p.y.toFixed(3)},${b.p.z.toFixed(3)} touched=${JSON.stringify(c.touched)})`);
    assert(b.state === "in" && b.sleeping, `ball not asleep (v=${Math.hypot(b.v.x, b.v.y, b.v.z).toFixed(3)} w=${Math.hypot(b.w.x, b.w.y, b.w.z).toFixed(2)} sup=${b._support.toFixed(2)} rimT=${b._rimT.toFixed(2)} sleepT=${b.sleepT.toFixed(2)} y=${b.p.y.toFixed(3)})`);
    assert(insideShell(w, b, bin), 'ball escaped the shell');
  }
  let worst = 0;
  for (let a = 0; a < balls.length; a++) for (let c = a + 1; c < balls.length; c++) {
    const A = balls[a].p, B = balls[c].p;
    worst = Math.max(worst, 2 * PHYS.radius - Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z));
  }
  assert(worst < 0.008, `balls interpenetrate by ${(worst * 1000).toFixed(1)} mm`);
});

test('ball rolling on the floor settles and fires miss exactly once', () => {
  const w = makeWorld([makeBin({ x: 2.5 })]);
  const b = w.add(new Ball({ x: 0, y: 0.5, z: 0 }, { x: 0.3, y: -1, z: -2.5 }, { x: 0, y: 0, z: 0 }));
  b.userData.seed = 2;
  let rolled = 0, maxT = 0;
  run(w, 8, () => { if (b.p.y < PHYS.radius + 0.002) rolled++; });
  const c = onlyCall(w, b);
  assert(c.bin === null && b.state === 'miss' && b.sleeping, 'should be a settled miss');
  assert(c.age < 4, `miss took too long (${c.age.toFixed(2)} s)`);
  assert(rolled > 30, 'ball should have rolled on the floor');
  const dist = Math.hypot(b.p.x, b.p.z);
  assert(dist > 0.4 && dist < 2.5, `roll distance ${dist.toFixed(2)} m out of range`);
});

test('moving bin pushes balls instead of passing through them', () => {
  const bin = makeBin({ x: -0.8, z: -2, vx: 0.45, minX: -0.9, maxX: 0.9 });
  const w = makeWorld([bin]);
  const balls = [];
  for (let k = 0; k < 5; k++) {
    const b = w.add(new Ball({ x: -0.3 + k * 0.25, y: PHYS.radius, z: -2 + (k - 2) * 0.05 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
    b.userData.seed = k; balls.push(b);
  }
  let bad = null;
  run(w, 10, () => { for (const b of balls) if (insideShell(w, b, bin)) bad = b; });
  assert(!bad, 'a floor ball ended up inside the moving bin');
  for (const b of balls) assert((w.log.get(b) || []).every((c) => c.bin === null), 'pushed ball must not score');
});

test('balls inside a moving bin ride along and stay inside', () => {
  const bin = makeBin({ x: 0, z: -3, vx: 0.45, minX: -0.9, maxX: 0.9 });
  const w = makeWorld([bin]);
  const balls = [];
  for (let k = 0; k < 6; k++) {
    const b = w.add(new Ball({ x: (k % 3 - 1) * 0.05, y: 0.6 + k * 0.08, z: -3 + (k % 2) * 0.04 }, { x: 0.45, y: -1, z: 0 }, { x: 0, y: 0, z: 0 }));
    b.userData.seed = k; balls.push(b);
  }
  run(w, 10);
  for (const b of balls) {
    assert(onlyCall(w, b).bin === bin, 'should score');
    assert(insideShell(w, b, bin), 'ball fell out of the moving bin');
  }
});

test('ball on desk box comes to rest on top; removing a supporting ball wakes the pile', () => {
  const w = makeWorld([]);
  w.boxes = [{ min: { x: -0.6, y: 0, z: -0.4 }, max: { x: 0.6, y: 0.75, z: 0.1 }, tag: 'desk' }];
  const b = w.add(new Ball({ x: 0, y: 1.2, z: -0.1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
  run(w, 3);
  assert(b.sleeping && Math.abs(b.p.y - (0.75 + PHYS.radius)) < 0.003, `ball not resting on desk (y=${b.p.y.toFixed(3)})`);
  const top = w.add(new Ball({ x: 0.002, y: 0.95, z: -0.1 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
  run(w, 3);
  w.remove(b);
  run(w, 3);
  assert(Math.abs(top.p.y - (0.75 + PHYS.radius)) < 0.004, `top ball left floating (y=${top.p.y.toFixed(3)})`);
});

test('a ball spawned inside a (stale) box is not teleported out of it', () => {
  const w = makeWorld([]);
  w.boxes = [{ min: { x: -1.3, y: 0, z: -0.6 }, max: { x: 1.3, y: 1.7, z: 0.6 }, tag: 'box' }];
  const b = throwBall(w, 5.6);
  const y0 = b.p.y;
  w.step(H);
  assert(Math.abs(b.p.y - y0) < 0.05, `ball jumped ${(b.p.y - y0).toFixed(3)} m`);
  run(w, 3);
  assert(!b.touched.box, 'leaving a stale box must not count as a box touch');
});

test('landing-distance table stays within 10% of the tuned mapping', () => {
  const base = { 2.6: 1.22, 3.5: 1.73, 4.5: 2.31, 5.6: 2.96, 6.5: 3.48, 7.5: 4.05, 8.5: 4.58, 10: 5.33, 11: 5.81, 12.5: 6.46 };
  console.log('       speed  land(m)  m per m/s  vs v1   flight(s)');
  for (const s of Object.keys(base).map(Number).sort((a, b) => a - b)) {
    const w = makeWorld([]);
    const b = throwBall(w, s);
    let land = null, t = 0;
    w.onImpact = (bb, kind) => { if (kind === 'floor' && !land) land = { d: Math.hypot(b.p.x - LAUNCH.x, b.p.z - LAUNCH.z), t }; };
    while (!land && t < 5) { w.step(H); t += H; }
    const dev = land.d / base[s] - 1;
    console.log(`       ${s.toFixed(1).padStart(5)}  ${land.d.toFixed(2).padStart(6)}   ${(land.d / s).toFixed(3)}      ${(dev * 100).toFixed(1).padStart(5)}%  ${land.t.toFixed(2)}`);
    assert(Math.abs(dev) < 0.1, `speed ${s}: ${land.d.toFixed(2)} m deviates ${(dev * 100).toFixed(1)}%`);
  }
});

test('curve shot: 26 rad/s side spin bends ~0.3 m over 4 m, flutter stays small', () => {
  const s = speedFor(4);
  const lat = (wy, seed) => {
    const w = makeWorld([]);
    const b = throwBall(w, s, 0, { x: -14, y: wy, z: 0 }, seed);
    let x = null; w.onImpact = (bb, k) => { if (k === 'floor' && x === null) x = b.p.x - LAUNCH.x; };
    while (x === null) w.step(H);
    return x;
  };
  const c1 = lat(26, 1), c2 = lat(-26, 1);
  assert(Math.abs(c1) > 0.2 && Math.abs(c1) < 0.45 && Math.sign(c1) === -Math.sign(c2), `curve ${c1.toFixed(3)} / ${c2.toFixed(3)}`);
  const xs = []; for (let k = 0; k < 12; k++) xs.push(lat(0, k * 7.7));
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
  console.log(`       curve at 4 m: ${c1.toFixed(3)} m, no-spin flutter spread sd ${(sd * 100).toFixed(1)} cm`);
  assert(sd > 0.003 && sd < 0.06, `flutter spread ${sd.toFixed(3)} m`);
});

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
