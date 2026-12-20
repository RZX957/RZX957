// Game flow + the core interaction loop:
//   page rises -> HOLD to crumple -> FLICK to throw   (or SWIPE DOWN to shred)
// Pages keep coming forever. Jobs escalate: job N = N books.
import * as THREE from 'three';
import { PaperSheet, makeShredStrips, curlStrip, PAGE_H, BALL_R } from './paper.js';
import { Ball, PhysicsWorld } from './physics.js';
import { makeBook, makePage } from './gibberish.js';
import { sfx } from './audio.js';
import { ui } from './ui.js';
import { INTRO, ENDING, jobDef, rankFor, PAGES_PER_BOOK, CAMPAIGN_BOOKS } from './story.js';
import { clamp, easeOutBack, easeOutCubic, smoothstep, lerp } from './rng.js';
import { DESK_Y } from './world.js';

const SAVE_KEY = 'pulp_save_v1';
const MAX_BALLS = 42;
const SHEET_POS = new THREE.Vector3(0, -0.03, -0.4);
const SHEET_ROT = new THREE.Euler(-0.1, 0, 0);
const PITCH = 36 * Math.PI / 180;

let hapticsOn = true;
function vibrate(p) { if (!hapticsOn) return; try { if (navigator.vibrate) navigator.vibrate(p); } catch (_) {} }

let _dotTex = null;
function dotTex() {
  if (_dotTex) return _dotTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  _dotTex = new THREE.CanvasTexture(c);
  return _dotTex;
}

export class Game {
  constructor(ctx) {
    Object.assign(this, ctx); // renderer, scene, camera, world, hands, input, quality
    this.physics = new PhysicsWorld();
    this.physics.boxes = this.world.boxes;
    this.physics.bins = this.world.bins;
    this.physics.onImpact = (b, k, s, bin) => this.onImpact(b, k, s, bin);
    this.physics.onBinEnter = (b, bin) => this.onResolve(b, bin);
    this.timeScale = 1; this.slowT = 0; this.slowCooldown = 0;
    this.balls = [];
    this.strips = [];
    this.phase = 'idle';
    this.holder = new THREE.Group();
    this.camera.add(this.holder);
    this.sheet = null;
    this.crumpleT = 0;
    this.holding = false;
    this.shake = 0;
    this.lookTarget = new THREE.Vector3();
    this.baseLook = new THREE.Vector3(0, 0.62, -3);
    this.basePos = new THREE.Vector3(0, 1.24, 0.58);
    this.sheetPos = SHEET_POS.clone();
    this.hands.sheetPos = this.sheetPos;
    // walkable player: position on the floor + heading (0 = facing -z, the bins)
    this.player = { x: 0, z: 0.58, yaw: 0, vx: 0, vz: 0, vyaw: 0, bob: 0 };
    this.lookY = 0.15;   // set by main.js resize() for portrait/landscape framing
    this.keys = new Set();
    this.stick = { x: 0, y: 0, active: false };
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.time = 0;
    this.hintTimer = 0;
    this.save = this.load();
    this._setupTrail();
    this._setupConfetti();
    this._setupPreview();
    this._bindInput();
    this._bindMovement();
  }

  // ------------------------------------------------------------ persistence
  load() {
    const d = { job: 0, cash: 0, totalBooks: 0, totalPages: 0, bestStreak: 0, introSeen: false, sound: true, music: true, haptics: true, gfx: 'auto', sens: 1, throws: 0, swishes: 0, endingSeen: false };
    try { return { ...d, ...JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') }; } catch (_) { return d; }
  }
  persist() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (_) {} }

  // ------------------------------------------------------------ flow
  async run() {
    ui.hideLoading();
    sfx.setEnabled(this.save.sound);
    document.getElementById('btn-sound').textContent = this.save.sound ? '\u{1F50A}' : '\u{1F507}';
    document.getElementById('btn-sound').addEventListener('click', (e) => {
      e.stopPropagation();
      this.save.sound = !this.save.sound; sfx.unlock(); sfx.setEnabled(this.save.sound); this.persist();
      e.currentTarget.textContent = this.save.sound ? '\u{1F50A}' : '\u{1F507}';
    });
    document.getElementById('btn-reset').addEventListener('click', () => {
      if (confirm('Reset all progress?')) { localStorage.removeItem(SAVE_KEY); location.reload(); }
    });
    const s = this.save;
    const hasSave = s.totalPages > 0;
    const stats = hasSave
      ? `Rank: <b>${rankFor(s.totalBooks)}</b><br>${s.totalBooks} books \u00B7 ${s.totalPages} pages disposed<br>$${Math.floor(s.cash).toLocaleString()} earned \u00B7 best streak ${s.bestStreak}`
      : '';
    await ui.showTitle(stats, hasSave);
    if (!s.introSeen) {
      await ui.playSlides(INTRO);
      s.introSeen = true; this.persist();
    }
    for (;;) {
      const job = jobDef(s.job);
      this.setupJob(job);
      await ui.call(job);
      ui.showHud(true);
      const result = await this.playJob(job);
      ui.showHud(false);
      ui.hint('');
      s.totalBooks += job.books;
      s.job += 1;
      this.persist();
      sfx.jobDone();
      await ui.summary(job, result, rankFor(s.totalBooks));
      if (job.campaign && s.job === 10 && !s.endingSeen) {
        await ui.playSlides(ENDING);
        s.endingSeen = true; this.persist();
      }
    }
  }

  setupJob(job) {
    this.job = job;
    Object.assign(this.player, { x: 0, z: 0.58, yaw: 0, vx: 0, vz: 0, vyaw: 0 });
    for (const b of this.balls) this._removeBall(b);
    this.balls.length = 0;
    this.world.clearBins();
    for (const d of job.bins) {
      const gold = d.kind === 'gold';
      this.world.addBin({
        x: d.x, z: d.z, h: gold ? 0.38 : 0.42, rTop: gold ? 0.135 : 0.165, rBot: gold ? 0.105 : 0.125,
        vx: d.vx || 0, minX: d.minX ?? -1, maxX: d.maxX ?? 1, kind: gold ? 'gold' : 'mesh',
      });
    }
    this.physics.wind.x = job.wind || 0;
    this.world.setWind(job.wind || 0);
    ui.setWind(job.wind || 0);
    this.world.setBookStack(job.books);
    this.stats = { made: 0, throws: 0, shredded: 0, swishes: 0, bestStreak: 0, pay: 0 };
    this.streak = 0;
    this.pagesDone = 0;
    this.inFlight = 0;
    this.totalPages = job.books * PAGES_PER_BOOK;
    this.bookSeedBase = (job.index + 1) * 1009 + 7;
    this._updateHud();
    ui.setCash(this.save.cash);
    ui.setRank(rankFor(this.save.totalBooks));
    ui.setStreak(0, 1);
  }

  playJob(job) {
    return new Promise((resolve) => {
      this.finishJob = resolve;
      this.spawnPage();
    });
  }

  _updateHud() {
    const booksDone = Math.floor(this.pagesDone / PAGES_PER_BOOK);
    ui.setJob(this.job, booksDone, this.pagesDone % PAGES_PER_BOOK, this.pagesDone, this.totalPages);
  }

  _checkJobDone() {
    if (this.pagesDone >= this.totalPages && this.inFlight === 0 && this.finishJob) {
      const f = this.finishJob; this.finishJob = null;
      this.phase = 'idle';
      if (this.sheet) { this.holder.remove(this.sheet.mesh); this.sheet.dispose(); this.sheet = null; }
      this.hands.setMode('rest');
      setTimeout(() => f(this.stats), 900);
    }
  }

  // ------------------------------------------------------------ pages
  spawnPage() {
    if (!this.finishJob) return;
    if (this.pagesDone + this.inFlight >= this.totalPages) { this.phase = 'wait'; return; }
    const idx = this.pagesDone + this.inFlight;
    const bookIdx = Math.floor(idx / PAGES_PER_BOOK);
    if (!this.book || this.book.seed !== this.bookSeedBase + bookIdx) this.book = makeBook(this.bookSeedBase + bookIdx);
    const page = makePage(this.book, (idx % PAGES_PER_BOOK) + Math.floor(Math.random() * 40) * PAGES_PER_BOOK);
    this.sheet = new PaperSheet(this.book, page, this.renderer, (Math.random() * 1e9) | 0);
    this.holder.add(this.sheet.mesh);
    this.sheet.mesh.position.set(0, 0, 0);
    this.sheet.mesh.rotation.set(0, 0, 0);
    this.crumpleT = 0;
    this.holding = false;
    this.phase = 'spawn';
    this.spawnT = 0;
    this.hintTimer = 0;
    this.hands.setMode('rest');
    sfx.pickup();
    this._hintForPhase();
  }

  _hintForPhase() {
    const j = this.job ? this.job.index : 0;
    const early = this.save.throws < 3;
    if (this.phase === 'spawn' || this.phase === 'sheet') {
      if (early) ui.hint('HOLD to crumple the page');
      else if (j === 2 && this.stats.shredded === 0) ui.hint('or SWIPE DOWN to shred it');
      else ui.hint('');
    } else if (this.phase === 'ball') {
      if (early) ui.hint('FLICK UP toward a bin');
      else if (j === 1 && !this._walkHinted) { this._walkHinted = true; ui.hint(matchMedia('(pointer: fine)').matches ? 'WASD / Q E to walk around' : 'Use the WALK stick to move'); }
      else ui.hint('');
    }
  }

  // ------------------------------------------------------------ input
  _bindInput() {
    const inp = this.input;
    inp.on('down', () => {
      sfx.unlock();
      if (this.phase === 'sheet' || this.phase === 'spawn') {
        this.holding = true;
        this.phase = 'crumple';
        this.downInSheet = true;
        this.hands.setMode('grip');
      } else if (this.phase === 'crumple') {
        this.holding = true;
      }
    });
    inp.on('move', (m) => {
      if (this.phase === 'ball' && m.dy < -12) this._livePreview(m);
      // swipe down on a (nearly) flat sheet = shred
      if (this.phase === 'crumple' && this.crumpleT < 0.25 && m.dy > 55 && m.info.vy > 300 && Math.abs(m.dx) < m.dy) {
        this.startShred();
      }
    });
    inp.on('up', (g) => {
      this.holding = false;
      this._hidePreview(true);
      if (g.cancel) return;
      const H = window.innerHeight;
      const flickUp = g.vy < -0.45 * H && g.dy < -0.04 * H;
      if (flickUp && (this.phase === 'ball' || (this.phase === 'crumple' && this.crumpleT > 0.05))) {
        if (this.phase === 'crumple') this._completeCrumple();
        this.throwBall(g);
      }
    });
  }

  // ------------------------------------------------------------ crumple
  _completeCrumple() {
    this.crumpleT = 1;
    this.sheet.setCrumple(1);
    sfx.crumpleFinish();
    vibrate(18);
    this.phase = 'ball';
    this.hands.setMode('hold');
    this._hintForPhase();
  }

  updateCrumple(dt) {
    const rate = this.holding ? 1 / 0.8 : 1 / 0.33;
    const prev = this.crumpleT;
    this.crumpleT = Math.min(1, this.crumpleT + dt * rate);
    const t = this.crumpleT;
    this.sheet.setCrumple(t);
    const pulse = Math.sin(this.time * 26) * (t < 1 ? 1 : 0);
    this.hands.setCrumple(t, pulse);
    sfx.crumpleTick(dt, clamp((t - prev) / dt * 0.6, 0.2, 1));
    if (Math.floor(prev * 8) !== Math.floor(t * 8)) vibrate(6);
    // move the ball toward the middle of the hands, slight shake
    const m = this.sheet.mesh;
    m.position.set((Math.random() - 0.5) * 0.002 * (1 - t), smoothstep(0.5, 1, t) * 0.01, smoothstep(0.3, 1, t) * 0.04);
    m.rotation.z = Math.sin(t * 9) * 0.15 * t;
    if (t >= 1) this._completeCrumple();
  }

  // ------------------------------------------------------------ shred
  startShred() {
    this.phase = 'shred';
    this.holding = false;
    const sheet = this.sheet;
    this.sheet = null;
    sheet.setCrumple(0);
    this.scene.attach(sheet.mesh);
    const m = sheet.mesh;
    const sh = this.world.shredder;
    const slot = new THREE.Vector3(sh.position.x, DESK_Y + 0.121, sh.position.z);
    const job = {
      sheet, t: 0,
      from: m.position.clone(), fromQ: m.quaternion.clone(),
      to: slot.clone().add(new THREE.Vector3(0, PAGE_H / 2 + 0.01, 0)),
      toQ: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, sh.rotation.y, 0, 'YXZ')),
      strips: null, feed: 0, slot,
    };
    this.shredJob = job;
    this.hands.setMode('push');
    ui.hint('');
    vibrate(12);
  }

  updateShred(dt) {
    const j = this.shredJob;
    if (!j) return;
    j.t += dt;
    const m = j.sheet.mesh;
    const sh = this.world.shredder;
    if (j.t < 0.28) {
      const k = easeOutCubic(j.t / 0.28);
      m.position.lerpVectors(j.from, j.to, k);
      m.quaternion.slerpQuaternions(j.fromQ, j.toQ, k);
    } else {
      if (!j.strips) {
        j.strips = makeShredStrips(j.sheet, 14);
        j.group = new THREE.Group();
        j.group.position.set(sh.position.x, DESK_Y, sh.position.z);
        j.group.rotation.y = sh.rotation.y;
        this.scene.add(j.group);
        for (const s of j.strips) {
          s.rotation.x = -Math.PI / 2;
          s.position.set(s.position.x, 0.004, -PAGE_H / 2);
          j.group.add(s);
        }
        sfx.shred(1.0);
        this.hands.setMode('rest');
      }
      const feedSpeed = 0.42;
      j.feed = Math.min(PAGE_H + 0.02, j.feed + dt * feedSpeed);
      m.position.y = j.to.y - j.feed;
      m.position.x = j.to.x + (Math.random() - 0.5) * 0.002;
      sh.position.y = DESK_Y + (Math.random() - 0.5) * 0.002;
      this.world.shredLed.material.emissive.setHex(0xff3322);
      // strips exit the front of the shredder and curl onto the desk
      for (const s of j.strips) {
        s.position.z = 0.065 - PAGE_H / 2 + j.feed;
        curlStrip(s, 0.5 + j.feed * 3, this.time);
      }
      if (j.feed >= PAGE_H + 0.02) {
        this.scene.remove(m);
        sh.position.y = DESK_Y;
        this.world.shredLed.material.emissive.setHex(0x33ff66);
        for (const s of j.strips) this.strips.push({ mesh: s, life: 2.8 });
        // the material is shared with the strips: dispose geometry + texture later
        this._pendingDispose = this._pendingDispose || [];
        this._pendingDispose.push({ sheet: j.sheet, t: 3.2 });
        this.shredJob = null;
        this.pagesDone++;
        this.stats.shredded++;
        this._pay(2);
        const p = this._screen(this.tmp.set(sh.position.x, DESK_Y + 0.2, sh.position.z));
        ui.popup(p.x, p.y - 40, 'SHREDDED', '+$2', 'shred');
        this._afterPageDisposed();
        this.spawnPage();
      }
    }
  }

  // ------------------------------------------------------------ throwing
  throwBall(g) {
    const speed = this._flickSpeed(g);
    const yaw = this._solveYaw(g, speed);
    const spinY = clamp(-g.curve * 26, -26, 26);
    const sheet = this.sheet;
    this.sheet = null;
    this.phase = 'throwing';
    this.inFlight++;
    this.stats.throws++;
    this.save.throws++;
    ui.hint('');
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(PITCH), Math.sin(PITCH), -Math.cos(yaw) * Math.cos(PITCH));
    this.releasePending = true;
    this.hands.throwAnim(yaw - this.player.yaw, speed / 10, () => {
      // release: hand the ball to physics
      this.releasePending = false;
      const m = sheet.mesh;
      this.scene.attach(m);
      const pos = this.hands.getBallWorldPosition(new THREE.Vector3());
      m.position.copy(pos);
      const spin = { x: -10 - Math.random() * 8, y: spinY, z: (Math.random() - 0.5) * 8 };
      const seed = Math.random() * 100;
      const vel = this._aimAssist(pos, speed, yaw, spin, seed);
      const ball = new Ball(pos, vel, spin);
      ball.userData.seed = seed;
      this._showLanding(pos, vel, spin, seed, false);
      this.physics.add(ball);
      const rec = { ball, mesh: m, sheet, born: this.time, throwPos: pos.clone() };
      this.balls.push(rec);
      this.lastBall = rec;
      this._startTrail(rec);
      sfx.whoosh(speed);
      vibrate(14);
      this.shake = Math.max(this.shake, 0.004);
      while (this.balls.length > MAX_BALLS) {
        const i = this.balls.findIndex((r) => r.ball.state !== 'flying');
        if (i < 0) break;
        this._removeBall(this.balls.splice(i, 1)[0]);
      }
      setTimeout(() => { if (this.phase === 'throwing') this.spawnPage(); }, 220);
    });
  }

  _flickSpeed(g) {
    const H = window.innerHeight;
    const f = Math.min(9, Math.max(0, -g.vy / H));  // release speed, screen heights per second
    const len = clamp(-g.dy / H, 0, 0.8);            // stroke length, screen heights
    return clamp((1.6 + f * 1.0 + len * 3.0) * this.save.sens, 2.6, 12.5);
  }

  // Gentle aim assist: if the predicted arc (same drag/wind/spin/flutter as the real
  // ball) passes close to a bin, pull it part of the way in. Strong early, subtle later.
  _aimAssist(pos, speed, yaw, spin, seed) {
    const job = this.job ? this.job.index : 0;
    const strength = job < 3 ? 0.6 : job < 10 ? 0.45 : 0.3;
    const radius = job < 3 ? 0.32 : 0.24;
    const velFor = (sp, yw) => ({ x: Math.sin(yw) * Math.cos(PITCH) * sp, y: Math.sin(PITCH) * sp, z: -Math.cos(yw) * Math.cos(PITCH) * sp });
    let best = null;
    for (const bin of this.world.bins) {
      const b = new Ball(pos, velFor(speed, yaw), { ...spin });
      b.userData.seed = seed;
      const h = 1 / 120;
      for (let t = 0; t < 4; t += h) {
        this.physics.integrate(b, h);
        if (b.v.y < 0 && b.p.y <= bin.h) {
          let bx = bin.x;
          if (bin.vx) bx = Math.max(bin.minX, Math.min(bin.maxX, bin.x + bin.vx * t));
          const mx = b.p.x - bx, mz = b.p.z - bin.z;
          const miss = Math.hypot(mx, mz);
          if (miss < radius && (!best || miss < best.miss)) best = { bin, mx, mz, miss, bx };
          break;
        }
      }
    }
    if (!best) return velFor(speed, yaw);
    // split the miss into along-throw and lateral (right = +) parts
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    const along = best.mx * fx + best.mz * fz;
    const lateral = best.mx * -fz + best.mz * fx;
    const dist = Math.hypot(best.bx - pos.x, best.bin.z - pos.z);
    return velFor(speed - (along / 0.55) * strength, yaw - Math.atan2(lateral, dist) * strength);
  }

  // Find the yaw whose landing point projects onto the swipe direction on screen.
  _solveYaw(g, speed) {
    const len = Math.hypot(g.ax, g.ay);
    if (len < 4) return this.player.yaw;
    const target = Math.atan2(g.ax, -g.ay);
    const D = Math.max(1.2, speed * 0.55 - 0.2);
    // Fixed reference camera (ignores look-follow/shake) so the mapping never drifts.
    const ref = this._refCam || (this._refCam = new THREE.PerspectiveCamera());
    ref.fov = this.baseFov || this.camera.fov; ref.aspect = this.camera.aspect;
    ref.near = 0.03; ref.far = 40;
    ref.position.copy(this.basePos); ref.lookAt(this.baseLook);
    ref.updateProjectionMatrix(); ref.updateMatrixWorld(true);
    const cx = this.basePos.x, cz = this.basePos.z;
    const proj = (x, z) => { const p = this.tmp2.set(x, 0.4, z).project(ref); return { x: p.x * ref.aspect, y: p.y }; };
    let best = this.player.yaw, bestErr = 1e9;
    for (let i = -450; i <= 450; i += 5) {
      const yaw = this.player.yaw + i * Math.PI / 1800;
      // two points on a ray through the camera's vertical plane: heading projects straight up
      const a = proj(cx + Math.sin(yaw) * D * 0.45, cz - Math.cos(yaw) * D * 0.45);
      const b = proj(cx + Math.sin(yaw) * D, cz - Math.cos(yaw) * D);
      const ang = Math.atan2(b.x - a.x, b.y - a.y);
      const err = Math.abs(ang - target);
      if (err < bestErr) { bestErr = err; best = yaw; }
    }
    return best;
  }

  _screen(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, z: p.z };
  }

  _removeBall(rec) {
    this.physics.remove(rec.ball);
    this.scene.remove(rec.mesh);
    rec.sheet.dispose();
  }

  // ------------------------------------------------------------ physics events
  onImpact(ball, kind, speed, bin) {
    const sp = this._screen(this.tmp.set(ball.p.x, ball.p.y, ball.p.z));
    const pan = clamp((sp.x / window.innerWidth) * 2 - 1, -1, 1) * 0.7;
    const dist = Math.hypot(ball.p.x - this.camera.position.x, ball.p.z - this.camera.position.z);
    sfx.impact(kind, speed, pan, dist);
    if (bin) this.world.hitBin(bin, speed);
    if (kind === 'rim' && ball.state === 'flying' && this.lastBall && this.lastBall.ball === ball && this.slowCooldown <= 0) {
      this.slowmo(0.28, 0.75);
      vibrate(8);
    }
  }

  slowmo(scale, dur) {
    this.timeScale = scale; this.slowT = dur; this.slowCooldown = 1.2;
    ui.slowmo(true);
  }

  onResolve(ball, bin) {
    const rec = this.balls.find((r) => r.ball === ball);
    this.inFlight = Math.max(0, this.inFlight - 1);
    if (bin) this._scored(ball, bin, rec);
    else this._missed(ball);
    if (this.phase === 'wait') this.spawnPage();
    this._checkJobDone();
  }

  _scored(ball, bin, rec) {
    const t = ball.touched;
    let kind = 'rim', label = 'RIM IN', bonus = 0;
    if (t.wall || t.box) { kind = 'bank'; label = 'BANK SHOT!'; bonus = 15; }
    else if (t.floor) { kind = 'bounce'; label = 'BOUNCE IN'; bonus = 5; }
    else if (!t.rim && !t.binWall) { kind = 'swish'; label = 'SWISH!'; }
    const dist = rec ? Math.hypot(bin.x - rec.throwPos.x, bin.z - rec.throwPos.z) : 3;
    this.streak++;
    this.stats.made++;
    this.stats.bestStreak = Math.max(this.stats.bestStreak, this.streak);
    this.save.bestStreak = Math.max(this.save.bestStreak, this.streak);
    if (kind === 'swish') { this.stats.swishes++; this.save.swishes++; }
    const mult = this.streakMult();
    let pay = 10 + bonus + (kind === 'swish' ? 10 : 0) + Math.round(Math.max(0, dist - 3) * 6);
    if (bin.kind === 'gold') pay *= 3;
    pay = Math.round(pay * mult);
    this._pay(pay);
    const sp = this._screen(this.tmp.set(bin.x, bin.h + 0.25, bin.z));
    let sub = `+$${pay}`;
    if (mult > 1) sub += ` \u00B7 x${mult}`;
    let cls = kind === 'swish' ? 'swish' : '';
    if (bin.kind === 'gold') { label = 'GOLD ' + label; cls += ' gold'; }
    if (dist > 4.6) label = 'DOWNTOWN! ' + label;
    if (this.streak >= 5 && this.streak % 5 === 0) { cls += ' big'; label = `${this.streak} IN A ROW!`; }
    ui.popup(sp.x, sp.y, label, sub, cls);
    sfx.score(kind === 'swish' ? 'swish' : 'in', this.streak);
    vibrate(kind === 'swish' ? [20, 30, 40] : 25);
    if (kind === 'swish' || bin.kind === 'gold') ui.flash(0.18);
    this.shake = Math.max(this.shake, kind === 'swish' ? 0.01 : 0.005);
    this._confetti(bin, kind === 'swish' ? 26 : 12, bin.kind === 'gold');
    ui.setStreak(this.streak, mult);
    sfx.setIntensity?.(this.streak);
    this.trail.material.color.setHex(this.streak >= 5 ? 0xffa040 : 0xffffff);
    this.pagesDone++;
    this._afterPageDisposed();
  }

  _missed(ball) {
    if (this.streak >= 3) {
      const sp = this._screen(this.tmp.set(ball.p.x, ball.p.y + 0.2, ball.p.z));
      ui.popup(sp.x, sp.y, 'STREAK LOST', `${this.streak} in a row`, 'miss');
    } else {
      const sp = this._screen(this.tmp.set(ball.p.x, ball.p.y + 0.15, ball.p.z));
      ui.popup(sp.x, sp.y, 'MISS', '', 'miss');
    }
    sfx.miss();
    this.streak = 0;
    sfx.setIntensity?.(0);
    this.trail.material.color.setHex(0xffffff);
    ui.setStreak(0, 1);
  }

  streakMult() { return Math.min(4, 1 + Math.floor(this.streak / 3) * 0.5); }

  _pay(n) {
    this.save.cash += n;
    this.stats.pay += n;
    ui.setCash(this.save.cash, true);
  }

  _afterPageDisposed() {
    this.save.totalPages++;
    if (this.pagesDone % PAGES_PER_BOOK === 0) {
      const booksLeft = this.job.books - this.pagesDone / PAGES_PER_BOOK;
      this.world.setBookStack(Math.max(0, booksLeft));
      setTimeout(() => {
        ui.popup(window.innerWidth / 2, window.innerHeight * 0.32, 'BOOK DISPOSED', `"${this.book ? this.book.title : ''}"`, 'big');
        sfx.coin(3);
      }, 350);
    }
    this.persist();
    this._updateHud();
  }

  // ------------------------------------------------------------ fx
  _setupTrail() {
    const N = 64;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setDrawRange(0, 0);
    const m = new THREE.PointsMaterial({ color: 0xffffff, size: 0.012, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true });
    this.trail = new THREE.Points(g, m);
    this.trail.frustumCulled = false;
    this.scene.add(this.trail);
    this.trailN = 0; this.trailMax = N; this.trailLast = new THREE.Vector3();
  }
  _startTrail(rec) { this.trailRec = rec; this.trailN = 0; this.trail.material.opacity = 0.6; }
  _updateTrail() {
    const rec = this.trailRec;
    if (!rec) return;
    const p = rec.ball.p;
    if (rec.ball.state === 'flying' && this.trailN < this.trailMax) {
      this.tmp.set(p.x, p.y, p.z);
      if (this.trailN === 0 || this.tmp.distanceTo(this.trailLast) > 0.07) {
        this.trail.geometry.attributes.position.setXYZ(this.trailN++, p.x, p.y, p.z);
        this.trail.geometry.attributes.position.needsUpdate = true;
        this.trail.geometry.setDrawRange(0, this.trailN);
        this.trailLast.copy(this.tmp);
      }
    } else {
      // keep a ghost of the last arc so players can correct their next shot
      this.trail.material.opacity = Math.max(0.18, this.trail.material.opacity - 0.01);
    }
  }

  _setupConfetti() {
    const N = 120;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const m = new THREE.PointsMaterial({ size: 0.022, vertexColors: true, transparent: true, depthWrite: false });
    this.conf = new THREE.Points(g, m);
    this.conf.frustumCulled = false;
    this.scene.add(this.conf);
    this.confP = Array.from({ length: N }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3() }));
    this.confI = 0;
  }
  _confetti(bin, n, gold) {
    const col = this.conf.geometry.attributes.color;
    for (let i = 0; i < n; i++) {
      const k = this.confI++ % this.confP.length;
      const c = this.confP[k];
      c.life = 0.9 + Math.random() * 0.5;
      const a = Math.random() * Math.PI * 2, r = Math.random() * bin.rTop * 0.8;
      c.p.set(bin.x + Math.cos(a) * r, bin.h + 0.02, bin.z + Math.sin(a) * r);
      c.v.set(Math.cos(a) * (0.3 + Math.random() * 0.6), 1.5 + Math.random() * 1.6, Math.sin(a) * (0.3 + Math.random() * 0.6));
      const warm = gold ? [1, 0.82, 0.25] : Math.random() < 0.5 ? [0.96, 0.94, 0.88] : [1, 0.6, 0.2];
      col.setXYZ(k, warm[0], warm[1], warm[2]);
    }
    col.needsUpdate = true;
  }
  _updateConfetti(dt) {
    const pos = this.conf.geometry.attributes.position;
    for (let i = 0; i < this.confP.length; i++) {
      const c = this.confP[i];
      if (c.life > 0) {
        c.life -= dt;
        c.v.y -= 4.5 * dt; c.v.multiplyScalar(1 - 1.8 * dt);
        c.p.addScaledVector(c.v, dt);
        pos.setXYZ(i, c.p.x, c.p.y, c.p.z);
      } else pos.setXYZ(i, 0, -10, 0);
    }
    pos.needsUpdate = true;
  }

  // ------------------------------------------------------------ frame
  update(rawDt) {
    const realDt = Math.min(rawDt, 0.05);
    hapticsOn = this.save.haptics !== false;
    // slow-mo
    if (this.slowT > 0) {
      this.slowT -= realDt;
      if (this.slowT <= 0) { ui.slowmo(false); }
    }
    this.slowCooldown -= realDt;
    const targetScale = this.slowT > 0 ? 0.28 : 1;
    this.timeScale = lerp(this.timeScale, targetScale, 1 - Math.exp(-realDt * (targetScale < 1 ? 30 : 6)));
    const dt = realDt * this.timeScale;
    this.time += realDt;

    // physics fixed step
    this.acc = (this.acc || 0) + dt;
    const h = 1 / 240;
    let steps = 0;
    while (this.acc >= h && steps < 24) { this.physics.step(h); this.acc -= h; steps++; }

    // phases
    if (this.phase === 'spawn' || (this.phase === 'crumple' && this.spawnT < 1)) {
      this.spawnT = Math.min(1, (this.spawnT || 0) + realDt / 0.38);
      const k = easeOutBack(this.spawnT, 1.2);
      this.holder.position.set(lerp(-0.32, this.sheetPos.x, k), lerp(-0.4, this.sheetPos.y, k), lerp(-0.5, this.sheetPos.z, k));
      this.holder.rotation.set(lerp(-1.3, SHEET_ROT.x, k), lerp(0.5, 0, k), lerp(0.4, 0, k));
      if (this.phase === 'spawn' && this.spawnT >= 1) { this.phase = 'sheet'; }
    }
    if (this.phase === 'crumple') this.updateCrumple(realDt);
    if (this.phase === 'ball' || this.releasePending) {
      // ball follows the right hand (rigidly while the arm swings)
      const wp = this.hands.getBallWorldPosition(this.tmp);
      const lp = this.camera.worldToLocal(wp.clone());
      this.holder.position.lerp(lp, this.releasePending ? 1 : 1 - Math.exp(-realDt * 18));
      this.holder.rotation.x = lerp(this.holder.rotation.x, 0, 0.2);
      if (this.sheet) { this.sheet.mesh.position.lerp(this.tmp2.set(0, 0, 0), 0.25); }
    }
    if (this.phase === 'shred') this.updateShred(realDt);

    // hint if the player stalls
    this.hintTimer += realDt;
    if (this.hintTimer > 5 && (this.phase === 'sheet' || this.phase === 'ball')) {
      ui.hint(this.phase === 'sheet' ? 'HOLD to crumple \u00B7 SWIPE DOWN to shred' : 'FLICK UP to throw');
      this.hintTimer = -999;
    }

    // ball meshes
    const q = new THREE.Quaternion();
    for (const r of this.balls) {
      const b = r.ball;
      r.mesh.position.set(b.p.x, b.p.y, b.p.z);
      if (!b.sleeping) {
        const wl = Math.hypot(b.w.x, b.w.y, b.w.z);
        if (wl > 1e-4) {
          q.setFromAxisAngle(this.tmp.set(b.w.x / wl, b.w.y / wl, b.w.z / wl), wl * dt);
          r.mesh.quaternion.premultiply(q);
        }
      }
    }

    // shred strips settling then fading
    for (let i = this.strips.length - 1; i >= 0; i--) {
      const s = this.strips[i];
      s.life -= realDt;
      if (s.life < 0.6) s.mesh.scale.setScalar(Math.max(0.001, s.life / 0.6));
      if (s.life <= 0) {
        const parent = s.mesh.parent;
        s.mesh.removeFromParent(); s.mesh.geometry.dispose(); this.strips.splice(i, 1);
        if (parent && parent !== this.scene && parent.children.length === 0) parent.removeFromParent();
      }
    }
    if (this._pendingDispose) {
      for (let i = this._pendingDispose.length - 1; i >= 0; i--) {
        const p = this._pendingDispose[i];
        p.t -= realDt;
        if (p.t <= 0) { p.sheet.dispose(); this._pendingDispose.splice(i, 1); }
      }
    }

    this._updateMovement(realDt);
    this._updatePreview(realDt);
    this._updateTrail();
    this._updateConfetti(dt);
    this.hands.update(realDt);
    this.world.update(dt, this.time);
    this._updateCamera(realDt);
  }

  _updateCamera(dt) {
    const cam = this.camera;
    const P = this.player;
    const fx = Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    this.basePos.set(P.x, 1.24, P.z);
    this.baseLook.set(P.x + fx * 3.58, this.lookY, P.z + fz * 3.58);
    // gentle breathing + walking head-bob + look toward the ball in flight
    const br = Math.sin(this.time * 1.3) * 0.003 + Math.sin(P.bob) * 0.018;
    cam.position.set(this.basePos.x + Math.cos(P.bob * 0.5) * 0.01 * Math.min(1, Math.hypot(P.vx, P.vz)), this.basePos.y + br, this.basePos.z);
    const desired = this.tmp.copy(this.baseLook);
    const lb = this.lastBall;
    if (lb && lb.ball.state === 'flying' && !lb.ball.sleeping) {
      const k = this.slowT > 0 ? 0.35 : 0.12;
      desired.x += (lb.ball.p.x - desired.x) * k;
      desired.y += (lb.ball.p.y - desired.y) * k * 0.5;
      desired.z += (lb.ball.p.z - desired.z) * k * 0.3;
    }
    // turning should feel direct, so the look target is stiff while walking/turning
    const turning = Math.abs(P.vyaw) > 0.05 || Math.hypot(P.vx, P.vz) > 0.05;
    this.lookTarget.lerp(desired, 1 - Math.exp(-dt * (turning ? 14 : this.slowT > 0 ? 6 : 3)));
    if (this.lookTarget.lengthSq() === 0) this.lookTarget.copy(this.baseLook);
    cam.lookAt(this.lookTarget);
    // shake
    if (this.shake > 0.0001) {
      cam.rotation.x += (Math.random() - 0.5) * this.shake;
      cam.rotation.y += (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-dt * 10);
    }
    // FOV punch in slow-mo
    const fovT = this.baseFov * (this.slowT > 0 ? 0.9 : 1);
    if (Math.abs(cam.fov - fovT) > 0.01) { cam.fov = lerp(cam.fov, fovT, 1 - Math.exp(-dt * 8)); cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------ walking
  _bindMovement() {
    const down = (e) => {
      if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        this.keys.add(k);
        if (k.startsWith('arrow')) e.preventDefault();
        if (!this._walkHinted) { this._walkHinted = true; }
      }
      if (k === 'r' && this.finishJob) Object.assign(this.player, { x: 0, z: 0.58, yaw: 0 });
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
    // on-screen joystick (touch + mouse): up/down walks, left/right turns
    const el = document.createElement('div');
    el.id = 'stick';
    el.className = 'hidden';
    el.innerHTML = '<div class="stick-base"><div class="stick-knob"></div></div><button class="stick-home" aria-label="Back to desk">\u21BA</button>';
    document.body.appendChild(el);
    this.stickEl = el;
    const base = el.querySelector('.stick-base'), knob = el.querySelector('.stick-knob');
    let pid = null, cx = 0, cy = 0;
    const R = 46;
    const move = (e) => {
      if (e.pointerId !== pid) return;
      let dx = e.clientX - cx, dy = e.clientY - cy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stick.x = dx / R; this.stick.y = -dy / R;
    };
    const end = (e) => {
      if (e.pointerId !== pid) return;
      pid = null; this.stick.x = this.stick.y = 0; this.stick.active = false;
      knob.style.transform = '';
    };
    base.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      pid = e.pointerId; this.stick.active = true;
      const r = base.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2;
      try { base.setPointerCapture(pid); } catch (_) {}
      move(e);
    });
    base.addEventListener('pointermove', move);
    base.addEventListener('pointerup', end);
    base.addEventListener('pointercancel', end);
    el.querySelector('.stick-home').addEventListener('click', (e) => {
      e.stopPropagation();
      Object.assign(this.player, { x: 0, z: 0.58, yaw: 0, vx: 0, vz: 0 });
      sfx.click();
    });
  }

  _updateMovement(dt) {
    const P = this.player;
    const playing = !!this.finishJob;
    this.stickEl && this.stickEl.classList.toggle('hidden', !playing);
    const k = this.keys;
    let fwd = 0, strafe = 0, turn = 0;
    if (playing) {
      fwd = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) + this.stick.y;
      strafe = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0);
      turn = (k.has('e') || k.has('arrowright') ? 1 : 0) - (k.has('q') || k.has('arrowleft') ? 1 : 0) + this.stick.x;
      // dead zone so a resting thumb doesn't drift
      if (Math.abs(fwd) < 0.15) fwd = 0;
      if (Math.abs(turn) < 0.15) turn = 0;
    }
    fwd = clamp(fwd, -1, 1); turn = clamp(turn, -1, 1);
    const speed = k.has('shift') ? 2.6 : 1.6;
    const fx = Math.sin(P.yaw), fz = -Math.cos(P.yaw);
    const tvx = (fx * fwd + -fz * strafe) * speed, tvz = (fz * fwd + fx * strafe) * speed;
    const a = 1 - Math.exp(-dt * 10);
    P.vx += (tvx - P.vx) * a; P.vz += (tvz - P.vz) * a;
    P.vyaw += (turn * 1.9 - P.vyaw) * (1 - Math.exp(-dt * 12));
    P.yaw += P.vyaw * dt;
    let nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
    // collide the player (a 0.26 m circle) with the room, boxes and bins
    const r = 0.26, room = this.physics.room;
    nx = clamp(nx, room.minX + r, room.maxX - r);
    nz = clamp(nz, room.minZ + r, room.maxZ - r);
    for (const b of this.physics.boxes) {
      if (b.max.y < 0.25 || b.min.y > 1.7) continue;
      const cx = clamp(nx, b.min.x, b.max.x), cz = clamp(nz, b.min.z, b.max.z);
      const dx = nx - cx, dz = nz - cz, d = Math.hypot(dx, dz);
      if (d < r) {
        if (d < 1e-5) { nx = P.x; nz = P.z; continue; }
        nx = cx + dx / d * r; nz = cz + dz / d * r;
      }
    }
    for (const bin of this.world.bins) {
      const dx = nx - bin.x, dz = nz - bin.z, d = Math.hypot(dx, dz), m = r + bin.rTop + 0.02;
      if (d < m && d > 1e-5) { nx = bin.x + dx / d * m; nz = bin.z + dz / d * m; }
    }
    const moved = Math.hypot(nx - P.x, nz - P.z);
    P.x = nx; P.z = nz;
    if (moved > 1e-4) P.bob += moved * 9;
  }

  // ------------------------------------------------------------ landing preview
  _setupPreview() {
    const N = 90;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    g.setDrawRange(0, 0);
    this.arc = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffb100, size: 0.045, map: dotTex(), alphaTest: 0.02, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false }));
    this.arc.frustumCulled = false;
    this.arc.renderOrder = 5;
    this.scene.add(this.arc);
    this.arcN = N;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffb100, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.11, 0.135, 40), ringMat);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.025, 16), ringMat);
    const outer = new THREE.Mesh(new THREE.RingGeometry(0.19, 0.2, 40), ringMat);
    for (const m of [ring, dot, outer]) { m.rotation.x = -Math.PI / 2; marker.add(m); }
    marker.renderOrder = 6;
    this.marker = marker; this.markerMat = ringMat; this.markerOuter = outer;
    this.scene.add(marker);
    this.previewT = 0; this.previewLive = false;
  }

  // Simulate the arc with the same integrator the real ball uses.
  _predict(pos, vel, spin, seed) {
    const b = new Ball(pos, vel, { ...spin });
    b.userData.seed = seed;
    const h = 1 / 120, pts = [];
    let hitBin = null;
    for (let t = 0; t < 3.5; t += h) {
      const py = b.p.y;
      this.physics.integrate(b, h);
      if (pts.length < this.arcN && Math.round(t / h) % 3 === 0) pts.push(b.p.x, b.p.y, b.p.z);
      if (b.v.y < 0) {
        for (const bin of this.world.bins) {
          if (py > bin.h && b.p.y <= bin.h && Math.hypot(b.p.x - bin.x, b.p.z - bin.z) < bin.rTop - b.r * 0.4) { hitBin = bin; break; }
        }
        if (hitBin) return { pts, land: { x: b.p.x, y: hitBin.h + 0.005, z: b.p.z }, bin: hitBin };
        if (b.p.y <= b.r) return { pts, land: { x: b.p.x, y: 0.006, z: b.p.z }, bin: null };
      }
    }
    return { pts, land: { x: b.p.x, y: 0.006, z: b.p.z }, bin: null };
  }

  _applyPreview(res, opacity) {
    const a = this.arc.geometry.attributes.position;
    a.array.set(res.pts.slice(0, this.arcN * 3));
    a.needsUpdate = true;
    this.arc.geometry.setDrawRange(0, Math.floor(res.pts.length / 3));
    this.marker.position.set(res.land.x, res.land.y, res.land.z);
    const col = res.bin ? 0x5dff9a : 0xffb100;
    this.markerMat.color.setHex(col);
    this.arc.material.color.setHex(col);
    this.previewOpacity = opacity;
  }

  _livePreview(m) {
    const g = m.info;
    const speed = this._flickSpeed({ vy: Math.min(g.vy, -0.0001), dy: m.dy });
    const yaw = this._solveYaw(g, speed);
    const pos = this.hands.getBallWorldPosition(new THREE.Vector3());
    pos.y += 0.05;
    const vel = { x: Math.sin(yaw) * Math.cos(PITCH) * speed, y: Math.sin(PITCH) * speed, z: -Math.cos(yaw) * Math.cos(PITCH) * speed };
    this._applyPreview(this._predict(pos, vel, { x: -12, y: clamp(-g.curve * 26, -26, 26), z: 0 }, 1), 0.45);
    this.previewLive = true;
    this.previewT = 0.45;
  }

  _showLanding(pos, vel, spin, seed) {
    this._applyPreview(this._predict(pos, vel, spin, seed), 1);
    this.previewLive = false;
    this.previewT = 1.2;  // shown briefly after release, then fades
  }

  _hidePreview(soft) { if (this.previewLive) { this.previewT = soft ? 0.15 : 0; this.previewLive = false; } }

  _updatePreview(dt) {
    if (!this.arc) return;
    this.previewT = Math.max(0, this.previewT - dt);
    const k = Math.min(1, this.previewT / 0.4) * (this.previewOpacity || 0);
    this.markerMat.opacity = k * 0.9;
    this.arc.material.opacity = k * 0.9;
    const pulse = 1 + Math.sin(this.time * 10) * 0.08;
    this.marker.scale.setScalar(pulse);
    this.markerOuter.scale.setScalar(1 + (1 - Math.min(1, this.previewT / 1.2)) * 0.6);
    this.marker.visible = this.arc.visible = k > 0.01;
  }
}
