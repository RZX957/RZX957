// Particle systems.
//  SparkSystem  — up to 40k incandescent spark streaks. CPU integrates (gravity, quadratic
//                 drag, radiative cooling, floor/box collisions, carbon micro-explosion
//                 "bursts" that fork into star-shaped children = real spark-testing
//                 signatures), GPU renders camera-facing ribbons stretched along velocity
//                 (shutter-time motion blur) with blackbody colour, additive HDR.
//  SmokeSystem  — soft billboards for steam, weld fume, forge smoke, foundry fumes.
//  DebrisSystem — instanced tumbling chips: mill-scale flakes that pop off under the
//                 hammer still glowing, slag chips, grinding swarf, shards. Bounce + tinkle.
import * as THREE from 'three';
import { BLACKBODY_GLSL } from './blackbody.js';

const tmpV = new THREE.Vector3();

export class SparkSystem {
  constructor(scene, capacity = 40000) {
    this.cap = capacity;
    this.n = 0;
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.temp = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.size = new Float32Array(capacity);
    this.burstAt = new Float32Array(capacity);   // age at which it bursts (<0 never)
    this.branches = new Uint8Array(capacity);
    this.cool = new Float32Array(capacity);       // cooling time constant
    this.drag = new Float32Array(capacity);
    this.bounces = new Uint8Array(capacity);
    this.floorY = 0;
    this.boxes = [];       // [{min:Vector3,max:Vector3}] collision boxes (tops + sides)
    this.glow = 0;         // summed brightness, drives a dynamic light
    this.centroid = new THREE.Vector3();

    const geo = new THREE.InstancedBufferGeometry();
    // quad: x = along streak (0 head .. 1 tail), y = side (-1..1)
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iVel = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iData = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos);
    geo.setAttribute('iVel', this.iVel);
    geo.setAttribute('iData', this.iData);
    geo.instanceCount = 0;
    this.geo = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: { uShutter: { value: 1 / 40 }, uGain: { value: 3.0 }, uPixel: { value: 0.0009 } },
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec3 iVel; attribute vec2 iData;
        uniform float uShutter, uPixel;
        varying float vT; varying vec2 vQ; varying float vFade;
        void main() {
          vT = iData.x;
          vec4 head = modelViewMatrix * vec4(iPos, 1.0);
          vec4 tail = modelViewMatrix * vec4(iPos - iVel * uShutter, 1.0);
          vec2 d = tail.xy - head.xy;
          float len = length(d);
          // keep a minimum on-screen width that scales with distance (thin but visible)
          float w = max(iData.y, uPixel * -head.z);
          vec2 dir = len > 1e-5 ? d / len : vec2(1.0, 0.0);
          vec2 nrm = vec2(-dir.y, dir.x);
          vec4 p = mix(head, tail, position.x);
          p.xy += nrm * position.y * w;
          p.xy -= dir * w * (1.0 - position.x) * 0.5; // round the head a little
          // energy conservation: longer streak -> dimmer per pixel
          vFade = clamp(w * 3.0 / (len + w * 3.0), 0.25, 1.0);
          vQ = position.xy;
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */`
        ${BLACKBODY_GLSL}
        uniform float uGain;
        varying float vT; varying vec2 vQ; varying float vFade;
        void main() {
          float side = 1.0 - vQ.y * vQ.y;
          float along = mix(1.0, 0.35, vQ.x);  // head brighter than tail
          vec3 c = fw_blackbody(vT) * uGain * side * along * vFade;
          // the white-hot core of very hot sparks
          c += vec3(1.0, 0.9, 0.7) * smoothstep(1500.0, 2200.0, vT) * side * side * 4.0;
          gl_FragColor = vec4(c, 1.0);
        }`,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
    scene.add(this.mesh);
  }

  /**
   * Emit sparks.
   * o: { pos, dir, spread (rad), speed:[a,b], count, temp:[a,b], life:[a,b], size,
   *      profile: metal.spark (bursts, branches, length...), drag, cool }
   */
  emit(o) {
    const count = Math.floor(o.count);
    const prof = o.profile || null;
    const dir = o.dir || new THREE.Vector3(0, 1, 0);
    // orthonormal basis around dir
    const up = Math.abs(dir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const t1 = new THREE.Vector3().crossVectors(dir, up).normalize();
    const t2 = new THREE.Vector3().crossVectors(dir, t1);
    for (let k = 0; k < count; k++) {
      if (this.n >= this.cap) return;
      const i = this.n++;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * Math.tan(o.spread ?? 0.3);
      tmpV.copy(dir).addScaledVector(t1, Math.cos(a) * r).addScaledVector(t2, Math.sin(a) * r).normalize();
      const sp = o.speed ? o.speed[0] + Math.random() * (o.speed[1] - o.speed[0]) : 6;
      const lenK = prof ? prof.length : 1;
      this.pos[i * 3] = o.pos.x + (Math.random() - 0.5) * (o.jitter || 0);
      this.pos[i * 3 + 1] = o.pos.y + (Math.random() - 0.5) * (o.jitter || 0);
      this.pos[i * 3 + 2] = o.pos.z + (Math.random() - 0.5) * (o.jitter || 0);
      this.vel[i * 3] = tmpV.x * sp; this.vel[i * 3 + 1] = tmpV.y * sp; this.vel[i * 3 + 2] = tmpV.z * sp;
      const tr = o.temp || [1100, 1400];
      this.temp[i] = (prof ? prof.color : tr[0]) + Math.random() * (tr[1] - tr[0]);
      const lr = o.life || [0.4, 1.2];
      this.maxLife[i] = (lr[0] + Math.random() * (lr[1] - lr[0])) * (0.35 + 0.65 * lenK);
      this.life[i] = 0;
      this.size[i] = (o.size ?? 0.0025) * (0.6 + Math.random() * 0.8);
      this.drag[i] = o.drag ?? 0.6;
      this.cool[i] = (o.cool ?? 1.0) * (prof && prof.dull ? 0.4 : 1);
      this.bounces[i] = 0;
      // carbon bursts: probability per spark = profile.bursts
      if (prof && prof.bursts > 0 && Math.random() < prof.bursts) {
        this.burstAt[i] = this.maxLife[i] * (0.35 + Math.random() * 0.5);
        this.branches[i] = Math.max(2, Math.round(prof.branches * (0.6 + Math.random() * 0.8)));
      } else this.burstAt[i] = -1;
    }
  }

  _kill(i) {
    const j = --this.n;
    if (i === j) return;
    this.pos[i * 3] = this.pos[j * 3]; this.pos[i * 3 + 1] = this.pos[j * 3 + 1]; this.pos[i * 3 + 2] = this.pos[j * 3 + 2];
    this.vel[i * 3] = this.vel[j * 3]; this.vel[i * 3 + 1] = this.vel[j * 3 + 1]; this.vel[i * 3 + 2] = this.vel[j * 3 + 2];
    this.temp[i] = this.temp[j]; this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j];
    this.size[i] = this.size[j]; this.burstAt[i] = this.burstAt[j]; this.branches[i] = this.branches[j];
    this.cool[i] = this.cool[j]; this.drag[i] = this.drag[j]; this.bounces[i] = this.bounces[j];
  }

  _burst(i) {
    const n = this.branches[i];
    const px = this.pos[i * 3], py = this.pos[i * 3 + 1], pz = this.pos[i * 3 + 2];
    const vx = this.vel[i * 3], vy = this.vel[i * 3 + 1], vz = this.vel[i * 3 + 2];
    const sp = Math.hypot(vx, vy, vz);
    for (let b = 0; b < n; b++) {
      if (this.n >= this.cap) return;
      const k = this.n++;
      // star-burst: random directions biased forward
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      const bs = 1.2 + Math.random() * 2.2;
      this.pos[k * 3] = px; this.pos[k * 3 + 1] = py; this.pos[k * 3 + 2] = pz;
      this.vel[k * 3] = vx * 0.35 + s * Math.cos(th) * bs;
      this.vel[k * 3 + 1] = vy * 0.35 + u * bs;
      this.vel[k * 3 + 2] = vz * 0.35 + s * Math.sin(th) * bs;
      this.temp[k] = this.temp[i] + 250; // the micro-explosion flashes hotter
      this.life[k] = 0; this.maxLife[k] = 0.06 + Math.random() * 0.12 * (sp / 8);
      this.size[k] = this.size[i] * 0.7; this.drag[k] = 2.5; this.cool[k] = 2.5;
      this.burstAt[k] = Math.random() < 0.25 ? this.maxLife[k] * 0.7 : -1; // secondary forks
      this.branches[k] = 2; this.bounces[k] = 0;
    }
  }

  update(dt) {
    if (dt <= 0) { this._upload(); return; }
    const g = -9.81;
    let glow = 0, cx = 0, cy = 0, cz = 0;
    for (let i = this.n - 1; i >= 0; i--) {
      this.life[i] += dt;
      if (this.life[i] >= this.maxLife[i] || this.temp[i] < 450) { this._kill(i); continue; }
      if (this.burstAt[i] > 0 && this.life[i] >= this.burstAt[i]) {
        this.burstAt[i] = -1;
        this._burst(i);
        // parent continues but dimmer; sometimes ends at the burst
        if (Math.random() < 0.5) { this._kill(i); continue; }
      }
      const i3 = i * 3;
      let vx = this.vel[i3], vy = this.vel[i3 + 1], vz = this.vel[i3 + 2];
      const sp = Math.hypot(vx, vy, vz);
      const d = Math.max(0, 1 - this.drag[i] * sp * dt * 0.12);
      vx *= d; vy = vy * d + g * dt; vz *= d;
      let px = this.pos[i3] + vx * dt, py = this.pos[i3 + 1] + vy * dt, pz = this.pos[i3 + 2] + vz * dt;
      // floor
      if (py < this.floorY) {
        py = this.floorY + 0.001;
        vy = -vy * (0.25 + Math.random() * 0.25); vx *= 0.55; vz *= 0.55;
        // splash into two on first impact
        if (this.bounces[i]++ === 0 && sp > 3 && Math.random() < 0.35 && this.n < this.cap) {
          this.branches[i] = 2; this._burst(i);
        }
      }
      for (const b of this.boxes) {
        if (px > b.min.x && px < b.max.x && pz > b.min.z && pz < b.max.z && py < b.max.y && py > b.min.y) {
          const prevY = this.pos[i3 + 1];
          if (prevY >= b.max.y - 0.002) { py = b.max.y + 0.001; vy = -vy * 0.3; vx *= 0.6; vz *= 0.6; }
          else { // side hit: reflect horizontally
            px = this.pos[i3]; pz = this.pos[i3 + 2]; vx = -vx * 0.3; vz = -vz * 0.3;
          }
        }
      }
      this.pos[i3] = px; this.pos[i3 + 1] = py; this.pos[i3 + 2] = pz;
      this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
      // cooling: the burning iron particle stays hot until the end of its life then fades
      const k = this.life[i] / this.maxLife[i];
      this.temp[i] -= dt * this.cool[i] * (120 + 900 * k * k);
      const b = Math.max(0, this.temp[i] - 600) / 800;
      glow += b; cx += px * b; cy += py * b; cz += pz * b;
    }
    this.glow = glow;
    if (glow > 0) this.centroid.set(cx / glow, cy / glow, cz / glow);
    this._upload();
  }

  _upload() {
    const n = this.n;
    const P = this.iPos.array, V = this.iVel.array, D = this.iData.array;
    P.set(this.pos.subarray(0, n * 3));
    V.set(this.vel.subarray(0, n * 3));
    for (let i = 0; i < n; i++) { D[i * 2] = this.temp[i]; D[i * 2 + 1] = this.size[i]; }
    this.iPos.clearUpdateRanges(); this.iPos.addUpdateRange(0, n * 3); this.iPos.needsUpdate = true;
    this.iVel.clearUpdateRanges(); this.iVel.addUpdateRange(0, n * 3); this.iVel.needsUpdate = true;
    this.iData.clearUpdateRanges(); this.iData.addUpdateRange(0, n * 2); this.iData.needsUpdate = true;
    this.geo.instanceCount = n;
  }

  clear() { this.n = 0; this._upload(); }
}

// ---------------------------------------------------------------------------------------
function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const dx = (x - 64) / 64, dy = (y - 64) / 64;
    const r = Math.sqrt(dx * dx + dy * dy);
    let n = 0, a = 1, f = 3;
    for (let o = 0; o < 4; o++) { n += a * (Math.sin(x * f * 0.05 + Math.cos(y * f * 0.043) * 2) * 0.5 + 0.5); a *= 0.5; f *= 2.1; }
    const v = Math.max(0, 1 - r) ** 1.6 * (0.55 + 0.45 * n / 1.9);
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = v * 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  return t;
}

export class SmokeSystem {
  constructor(scene, capacity = 900) {
    this.cap = capacity; this.n = 0;
    this.p = new Float32Array(capacity * 3); this.v = new Float32Array(capacity * 3);
    this.age = new Float32Array(capacity); this.max = new Float32Array(capacity);
    this.s0 = new Float32Array(capacity); this.s1 = new Float32Array(capacity);
    this.op = new Float32Array(capacity); this.col = new Float32Array(capacity * 3);
    this.rot = new Float32Array(capacity); this.buoy = new Float32Array(capacity);
    this.glowT = new Float32Array(capacity);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage); // xyz size
    this.aC = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage); // rgb alpha
    this.aR = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage); // rot, glow
    geo.setAttribute('iP', this.aP); geo.setAttribute('iC', this.aC); geo.setAttribute('iR', this.aR);
    geo.instanceCount = 0;
    this.geo = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: { map: { value: smokeTexture() } },
      vertexShader: `attribute vec4 iP; attribute vec4 iC; attribute vec2 iR; varying vec2 vUv; varying vec4 vC; varying float vG;
        void main(){ vec4 mv = modelViewMatrix * vec4(iP.xyz,1.0); float c=cos(iR.x), s=sin(iR.x);
          vec2 q = mat2(c,-s,s,c) * position.xy; mv.xy += q * iP.w; vUv = position.xy*0.5+0.5; vC = iC; vG = iR.y;
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; varying vec4 vC; varying float vG;
        void main(){ float a = texture2D(map, vUv).a * vC.a; vec3 col = vC.rgb + vec3(1.0,0.45,0.12) * vG;
          gl_FragColor = vec4(col * a, a); }`,
      transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11;
    scene.add(this.mesh);
  }

  /** o: {pos, vel, spread, count, size:[s0,s1], life, opacity, color, buoyancy, glow} */
  emit(o) {
    for (let k = 0; k < (o.count || 1); k++) {
      if (this.n >= this.cap) return;
      const i = this.n++;
      const sp = o.spread ?? 0.05;
      this.p[i * 3] = o.pos.x + (Math.random() - 0.5) * sp; this.p[i * 3 + 1] = o.pos.y + (Math.random() - 0.5) * sp; this.p[i * 3 + 2] = o.pos.z + (Math.random() - 0.5) * sp;
      const v = o.vel || { x: 0, y: 0.4, z: 0 }; const vs = o.velSpread ?? 0.15;
      this.v[i * 3] = v.x + (Math.random() - 0.5) * vs; this.v[i * 3 + 1] = v.y + (Math.random() - 0.5) * vs; this.v[i * 3 + 2] = v.z + (Math.random() - 0.5) * vs;
      this.age[i] = 0; this.max[i] = (o.life ?? 2) * (0.7 + Math.random() * 0.6);
      this.s0[i] = (o.size?.[0] ?? 0.05); this.s1[i] = (o.size?.[1] ?? 0.4);
      this.op[i] = o.opacity ?? 0.3;
      const c = o.color || [0.6, 0.6, 0.6];
      this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
      this.rot[i] = Math.random() * 6.28; this.buoy[i] = o.buoyancy ?? 0.6; this.glowT[i] = o.glow ?? 0;
    }
  }

  update(dt) {
    const P = this.aP.array, C = this.aC.array, R = this.aR.array;
    for (let i = this.n - 1; i >= 0; i--) {
      this.age[i] += dt;
      if (this.age[i] >= this.max[i]) {
        const j = --this.n;
        if (i !== j) {
          for (const [arr, w] of [[this.p, 3], [this.v, 3], [this.col, 3]]) for (let q = 0; q < w; q++) arr[i * w + q] = arr[j * w + q];
          for (const arr of [this.age, this.max, this.s0, this.s1, this.op, this.rot, this.buoy, this.glowT]) arr[i] = arr[j];
        }
        continue;
      }
      this.v[i * 3 + 1] += this.buoy[i] * dt;
      const damp = Math.exp(-dt * 1.2);
      this.v[i * 3] *= damp; this.v[i * 3 + 1] *= damp; this.v[i * 3 + 2] *= damp;
      for (let q = 0; q < 3; q++) this.p[i * 3 + q] += this.v[i * 3 + q] * dt;
      this.rot[i] += dt * 0.3;
    }
    for (let i = 0; i < this.n; i++) {
      const k = this.age[i] / this.max[i];
      P[i * 4] = this.p[i * 3]; P[i * 4 + 1] = this.p[i * 3 + 1]; P[i * 4 + 2] = this.p[i * 3 + 2];
      P[i * 4 + 3] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(k);
      C[i * 4] = this.col[i * 3]; C[i * 4 + 1] = this.col[i * 3 + 1]; C[i * 4 + 2] = this.col[i * 3 + 2];
      C[i * 4 + 3] = this.op[i] * Math.min(1, k * 8) * (1 - k) * (1 - k);
      R[i * 2] = this.rot[i]; R[i * 2 + 1] = this.glowT[i] * (1 - k) * (1 - k) * 3;
    }
    this.aP.needsUpdate = this.aC.needsUpdate = this.aR.needsUpdate = true;
    this.geo.instanceCount = this.n;
  }

  clear() { this.n = 0; this.geo.instanceCount = 0; }
}

// ---------------------------------------------------------------------------------------
export class DebrisSystem {
  constructor(scene, capacity = 900, onImpact = null) {
    this.cap = capacity; this.n = 0; this.onImpact = onImpact;
    const geo = new THREE.IcosahedronGeometry(1, 0);
    geo.scale(1, 0.22, 0.8);
    const temps = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iTemp', temps);
    this.temps = temps;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.3 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float iTemp; varying float vTemp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTemp = iTemp;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vTemp;\n${BLACKBODY_GLSL}`)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += fw_blackbody(vTemp) * 1.2;');
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    scene.add(this.mesh);
    this.items = [];
    this.floorY = 0;
    this.boxes = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }

  /** o: {pos, vel, spread, count, size:[a,b], temp, color:[r,g,b], life, pitch} */
  emit(o) {
    for (let k = 0; k < (o.count || 1); k++) {
      if (this.items.length >= this.cap) this.items.shift();
      const v = o.vel || { x: 0, y: 2, z: 0 }; const s = o.spread ?? 1;
      const size = (o.size?.[0] ?? 0.004) + Math.random() * ((o.size?.[1] ?? 0.012) - (o.size?.[0] ?? 0.004));
      this.items.push({
        p: new THREE.Vector3(o.pos.x + (Math.random() - 0.5) * (o.jitter ?? 0.02), o.pos.y, o.pos.z + (Math.random() - 0.5) * (o.jitter ?? 0.02)),
        v: new THREE.Vector3(v.x + (Math.random() - 0.5) * s, v.y + Math.random() * s * 0.6, v.z + (Math.random() - 0.5) * s),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        w: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30),
        size, temp: o.temp ?? 20, color: o.color || [0.12, 0.11, 0.1], age: 0, life: o.life ?? 8,
        rest: false, pitch: o.pitch ?? 1, sound: o.sound ?? true,
      });
    }
  }

  update(dt) {
    const it = this.items;
    for (let i = it.length - 1; i >= 0; i--) {
      const d = it[i];
      d.age += dt;
      if (d.age > d.life) { it.splice(i, 1); continue; }
      d.temp = 20 + (d.temp - 20) * Math.exp(-dt / 2.2);
      if (d.rest) continue;
      d.v.y -= 9.81 * dt;
      d.v.multiplyScalar(Math.exp(-dt * 0.4));
      d.p.addScaledVector(d.v, dt);
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      let ground = this.floorY;
      for (const b of this.boxes) if (d.p.x > b.min.x && d.p.x < b.max.x && d.p.z > b.min.z && d.p.z < b.max.z && d.p.y > b.max.y - 0.05) ground = Math.max(ground, b.max.y);
      if (d.p.y < ground + d.size * 0.25) {
        d.p.y = ground + d.size * 0.25;
        const impact = -d.v.y;
        if (impact > 0.6 && d.sound && this.onImpact) this.onImpact(d, impact);
        d.v.y = impact * 0.32; d.v.x *= 0.55; d.v.z *= 0.55; d.w.multiplyScalar(0.5);
        if (impact < 0.35) { d.rest = true; d.r.x = 0; d.r.z = (Math.random() - 0.5) * 0.2; }
      }
    }
    const m = this._m, col = this.mesh.instanceColor.array, T = this.temps.array;
    for (let i = 0; i < it.length; i++) {
      const d = it[i];
      this._q.setFromEuler(d.r);
      const fade = d.age > d.life - 1 ? (d.life - d.age) : 1;
      this._s.setScalar(d.size * fade);
      m.compose(d.p, this._q, this._s);
      this.mesh.setMatrixAt(i, m);
      col[i * 3] = d.color[0]; col[i * 3 + 1] = d.color[1]; col[i * 3 + 2] = d.color[2];
      T[i] = d.temp;
    }
    this.mesh.count = it.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.temps.needsUpdate = true;
  }

  clear() { this.items.length = 0; this.mesh.count = 0; }
}
