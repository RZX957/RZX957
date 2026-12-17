// FORGEWORKS — welding bay props: slotted welding table, C-clamps, welder machine with a
// live display, argon cylinder, ground clamp, torches (MIG gun, TIG torch + filler rod,
// stick electrode holder), chipping hammer, and a re-shapeable cable tube.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TABLE_TOP = 0.86;      // m, table surface height (station local)
export const WORK_Z = 0.05;         // m, coupon centre z

const M = {
  steel: () => new THREE.MeshStandardMaterial({ color: 0x3a3b3d, metalness: 0.9, roughness: 0.55 }),
};

function geoAt(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return geo.clone().applyMatrix4(m);
}
const box = (w, h, d, x, y, z) => geoAt(new THREE.BoxGeometry(w, h, d), x, y, z);
const cyl = (r0, r1, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) => geoAt(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, ry, rz);

function scorchTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#5c5d60'; g.fillRect(0, 0, 512, 512);
  let s = 17; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 9000; i++) { const v = 60 + r() * 50 | 0; g.fillStyle = `rgba(${v},${v},${v + 3},0.2)`; g.fillRect(r() * 512, r() * 512, 2 + r() * 3, 1 + r() * 2); }
  for (let i = 0; i < 60; i++) { // old spatter, scorch rings, grinder marks
    const x = r() * 512, y = r() * 512, rad = 4 + r() * 40;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, `rgba(${20 + r() * 30 | 0},${15 + r() * 20 | 0},${30 + r() * 40 | 0},0.5)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 7); g.fill();
  }
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(25,22,20,${0.5 + r() * 0.5})`; g.beginPath(); g.arc(r() * 512, r() * 512, 0.8 + r() * 1.6, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(190,190,200,0.12)';
  for (let i = 0; i < 120; i++) { const x = r() * 512, y = r() * 512; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 60, y + (r() - 0.5) * 10); g.stroke(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}

/** Slotted steel welding table. Slats run front-back with gaps at x = ±0.06 + k·0.12. */
export function buildTable(group) {
  const top = [], frame = [];
  for (let k = -4; k <= 4; k++) top.push(box(0.1, 0.03, 0.7, k * 0.12, TABLE_TOP - 0.015, 0.03));
  frame.push(box(1.12, 0.06, 0.05, 0, TABLE_TOP - 0.06, -0.3), box(1.12, 0.06, 0.05, 0, TABLE_TOP - 0.06, 0.36));
  for (const x of [-0.52, 0.52]) for (const z of [-0.28, 0.34]) frame.push(box(0.05, TABLE_TOP - 0.03, 0.05, x, (TABLE_TOP - 0.03) / 2, z));
  frame.push(box(1.0, 0.025, 0.6, 0, 0.2, 0.03));                         // lower shelf
  for (const x of [-0.52, 0.52]) frame.push(box(0.05, 0.05, 0.62, x, 0.2, 0.03));
  const tex = scorchTexture(); tex.repeat.set(1, 3);
  const topMesh = new THREE.Mesh(mergeGeometries(top), new THREE.MeshStandardMaterial({ map: tex, metalness: 0.85, roughness: 0.6, color: 0xbbbbbb }));
  topMesh.castShadow = topMesh.receiveShadow = true;
  const frameMesh = new THREE.Mesh(mergeGeometries(frame), new THREE.MeshStandardMaterial({ color: 0x1d2124, metalness: 0.7, roughness: 0.5 }));
  frameMesh.castShadow = frameMesh.receiveShadow = true;
  group.add(topMesh, frameMesh);
  // clutter on the shelf: a box of rods and a wire brush
  const brush = mergeGeometries([box(0.2, 0.02, 0.03, 0, 0, 0), box(0.07, 0.025, 0.028, 0.07, -0.02, 0)]);
  const bm = new THREE.Mesh(brush, new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 }));
  bm.position.set(0.32, TABLE_TOP + 0.01, 0.27); bm.rotation.y = 0.4; bm.castShadow = true; group.add(bm);
  return { topMesh, frameMesh };
}

/** 4 C-clamps (instanced) holding the coupons to the table. mm units in work space. */
export function buildClamps(work, thick) {
  const frame = mergeGeometries([
    box(10, 12, 46, 0, thick + 32, -14),     // top jaw
    box(12, 110, 10, 0, thick - 18, -36),    // spine (passes through a slat gap)
    box(10, 12, 40, 0, -66, -18),            // lower jaw under the table top
    cyl(8, 8, 14, 0, thick + 32, 4, 0, 0, 0, 12),
  ]);
  const screw = mergeGeometries([
    cyl(4, 4, 46, 0, thick + 30, 4, 0, 0, 0, 10),
    cyl(7, 8, 5, 0, thick + 2.5, 4, 0, 0, 0, 14),        // swivel pad on the plate
    cyl(2.5, 2.5, 70, 0, thick + 56, 4, 0, 0, Math.PI / 2, 8), // T-bar
  ]);
  const fm = new THREE.InstancedMesh(frame, new THREE.MeshStandardMaterial({ color: 0x8a1a10, metalness: 0.35, roughness: 0.45 }), 4);
  const sm = new THREE.InstancedMesh(screw, new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 1, roughness: 0.25 }), 4);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
  let k = 0;
  for (const [x, z, flip] of [[-60, -66, 0], [60, -66, 0], [-60, 66, 1], [60, 66, 1]]) {
    q.setFromEuler(new THREE.Euler(0, flip ? Math.PI : 0, 0));
    m4.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1));
    fm.setMatrixAt(k, m4); sm.setMatrixAt(k, m4); k++;
  }
  fm.castShadow = sm.castShadow = true;
  work.add(fm, sm);
  return [fm, sm];
}

/** Welder power source on a cart + display canvas + argon cylinder. Station-local metres. */
export function buildMachine(group) {
  const g = new THREE.Group(); g.position.set(-0.86, 0, -0.12); g.rotation.y = 0.35; group.add(g);
  const body = new THREE.Mesh(mergeGeometries([box(0.34, 0.4, 0.56, 0, 0.42, 0), box(0.04, 0.04, 0.56, -0.15, 0.64, 0), box(0.04, 0.04, 0.56, 0.15, 0.64, 0)]),
    new THREE.MeshStandardMaterial({ color: 0x1f4f8f, metalness: 0.4, roughness: 0.4 }));
  const cart = new THREE.Mesh(mergeGeometries([
    box(0.4, 0.03, 0.66, 0, 0.2, 0), box(0.02, 0.5, 0.02, -0.18, 0.45, -0.32), box(0.02, 0.5, 0.02, 0.18, 0.45, -0.32), box(0.38, 0.02, 0.02, 0, 0.7, -0.32),
    cyl(0.06, 0.06, 0.03, -0.18, 0.06, -0.26, 0, 0, Math.PI / 2), cyl(0.06, 0.06, 0.03, 0.18, 0.06, -0.26, 0, 0, Math.PI / 2),
    cyl(0.04, 0.04, 0.03, -0.18, 0.04, 0.27, 0, 0, Math.PI / 2), cyl(0.04, 0.04, 0.03, 0.18, 0.04, 0.27, 0, 0, Math.PI / 2),
    box(0.02, 0.16, 0.02, -0.18, 0.12, 0.27), box(0.02, 0.16, 0.02, 0.18, 0.12, 0.27),
  ]), new THREE.MeshStandardMaterial({ color: 0x161616, metalness: 0.6, roughness: 0.6 }));
  const panel = new THREE.Mesh(mergeGeometries([
    box(0.3, 0.32, 0.01, 0, 0.43, 0.283),
    cyl(0.022, 0.022, 0.025, -0.08, 0.34, 0.29, Math.PI / 2), cyl(0.022, 0.022, 0.025, 0.08, 0.34, 0.29, Math.PI / 2),
    cyl(0.012, 0.012, 0.03, -0.1, 0.27, 0.29, Math.PI / 2), cyl(0.012, 0.012, 0.03, 0.0, 0.27, 0.29, Math.PI / 2), cyl(0.012, 0.012, 0.03, 0.1, 0.27, 0.29, Math.PI / 2),
  ]), new THREE.MeshStandardMaterial({ color: 0x0c0c0d, metalness: 0.3, roughness: 0.5 }));
  body.castShadow = cart.castShadow = true;
  const can = document.createElement('canvas'); can.width = 256; can.height = 112;
  const tex = new THREE.CanvasTexture(can); tex.colorSpace = THREE.SRGBColorSpace;
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.096), new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(2.2, 2.2, 2.2), toneMapped: true }));
  disp.position.set(0, 0.52, 0.29);
  g.add(body, cart, panel, disp);
  // argon cylinder behind the machine
  const cylG = new THREE.Group(); cylG.position.set(-1.12, 0, -0.55); group.add(cylG);
  const tank = new THREE.Mesh(mergeGeometries([cyl(0.11, 0.11, 1.2, 0, 0.62, 0, 0, 0, 0, 24), geoAt(new THREE.SphereGeometry(0.11, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0, 1.22, 0)]),
    new THREE.MeshStandardMaterial({ color: 0x5b6b5e, metalness: 0.5, roughness: 0.45 }));
  const valve = new THREE.Mesh(mergeGeometries([cyl(0.025, 0.03, 0.08, 0, 1.36, 0), cyl(0.035, 0.035, 0.03, 0.05, 1.4, 0, 0, 0, Math.PI / 2), cyl(0.03, 0.03, 0.02, -0.04, 1.42, 0, 0, 0, Math.PI / 2)]),
    new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 }));
  tank.castShadow = true;
  cylG.add(tank, valve);
  let last = '';
  const draw = (proc, amps, volts, arc, metal) => {
    const key = `${proc}|${amps | 0}|${volts.toFixed(1)}|${arc ? 1 : 0}|${metal}`;
    if (key === last) return; last = key;
    const c = can.getContext('2d');
    c.fillStyle = '#030805'; c.fillRect(0, 0, 256, 112);
    c.fillStyle = arc ? '#ff5a2a' : '#59ff8a'; c.font = 'bold 54px monospace'; c.textAlign = 'right';
    c.fillText(String(amps | 0).padStart(3, ' '), 120, 62); c.fillText(volts.toFixed(1), 248, 62);
    c.font = 'bold 15px monospace'; c.fillStyle = '#9dffb8'; c.textAlign = 'left';
    c.fillText('AMPS', 10, 84); c.fillText('VOLTS', 142, 84);
    c.fillStyle = '#ffd27a'; c.fillText(`${proc.toUpperCase()} · ${metal}`, 10, 104);
    if (arc) { c.fillStyle = '#ff3010'; c.beginPath(); c.arc(240, 98, 6, 0, 7); c.fill(); }
    tex.needsUpdate = true;
  };
  // world-ish anchor (station local) where cables leave the machine front
  const outlet = new THREE.Vector3(-0.86 + Math.sin(0.35) * 0.29, 0.3, -0.12 + Math.cos(0.35) * 0.29);
  return { group: g, draw, outlet };
}

// --------------------------------------------------------------------------------------
/** Re-shapeable cable: fixed topology tube, positions recomputed from a Catmull-Rom curve. */
export class Cable {
  constructor(parent, radius, color, segs = 40, radial = 8) {
    this.segs = segs; this.radial = radial; this.radius = radius;
    const n = (segs + 1) * (radial + 1);
    this.pos = new Float32Array(n * 3); this.nrm = new Float32Array(n * 3);
    const idx = [];
    for (let i = 0; i < segs; i++) for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j, b = a + radial + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.0 }));
    this.mesh.castShadow = true; this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    this.curve = new THREE.CatmullRomCurve3([new THREE.Vector3(), new THREE.Vector3(0, 0.1, 0), new THREE.Vector3(0, 0.2, 0), new THREE.Vector3(0, 0.3, 0)]);
    this._p = new THREE.Vector3(); this._t = new THREE.Vector3(); this._n = new THREE.Vector3(); this._b = new THREE.Vector3(); this._up = new THREE.Vector3(0, 1, 0);
  }

  /** points: array of Vector3 in parent space (control points) */
  update(points) {
    this.curve.points = points;
    const { segs, radial, pos, nrm } = this;
    const n = this._n, b = this._b, t = this._t, p = this._p;
    n.set(0, 0, 1);
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      this.curve.getPointAt(u, p); this.curve.getTangentAt(u, t);
      // parallel transport the normal
      b.crossVectors(t, n); if (b.lengthSq() < 1e-8) b.crossVectors(t, this._up); b.normalize();
      n.crossVectors(b, t).normalize();
      for (let j = 0; j <= radial; j++) {
        const a = (j / radial) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const k = (i * (radial + 1) + j) * 3;
        const nx = n.x * ca + b.x * sa, ny = n.y * ca + b.y * sa, nz = n.z * ca + b.z * sa;
        nrm[k] = nx; nrm[k + 1] = ny; nrm[k + 2] = nz;
        pos[k] = p.x + nx * this.radius; pos[k + 1] = p.y + ny * this.radius; pos[k + 2] = p.z + nz * this.radius;
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true;
  }
}

/** Ground clamp spring clamp on the table edge. mm, work space. */
export function buildGroundClamp(work) {
  const g = new THREE.Group(); g.position.set(108, 0, -50); g.rotation.y = -0.4; work.add(g);
  const jaw = new THREE.Mesh(mergeGeometries([
    box(46, 6, 18, 0, 8, 0), box(46, 6, 18, 0, -36, 0), box(8, 50, 18, -22, -14, 0),
    geoAt(new THREE.TorusGeometry(9, 2.2, 8, 16), -28, -14, 0, 0, Math.PI / 2, 0),
  ]), new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 1, roughness: 0.35 }));
  const handles = new THREE.Mesh(mergeGeometries([box(70, 10, 16, -60, 14, 0, 0, 0, 0.12), box(70, 10, 16, -60, -40, 0)].map((x) => x)),
    new THREE.MeshStandardMaterial({ color: 0xd03020, roughness: 0.6 }));
  jaw.castShadow = handles.castShadow = true;
  g.add(jaw, handles);
  return g;
}

// --------------------------------------------------------------------------------------
// Torches. Origin = electrode tip (arc root); local +Y = up along the electrode axis.
// Handles extend toward +Z (toward the welder / camera). mm units.

const mat = {
  black: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.6, metalness: 0.1 }),
  copper: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.955, 0.638, 0.538), metalness: 1, roughness: 0.3 }),
  brass: new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.91, 0.78, 0.42), metalness: 1, roughness: 0.32 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 1, roughness: 0.18 }),
  tungsten: new THREE.MeshStandardMaterial({ color: 0x9a9ca0, metalness: 1, roughness: 0.35 }),
  ceramic: new THREE.MeshStandardMaterial({ color: 0xe8b8a8, roughness: 0.75, metalness: 0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.85 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xd8a018, roughness: 0.5 }),
};

export function buildMigGun() {
  const root = new THREE.Group();
  const wire = new THREE.Mesh(cyl(0.45, 0.45, 1, 0, 0.5, 0, 0, 0, 0, 6), new THREE.MeshStandardMaterial({ color: 0xc08a5a, metalness: 1, roughness: 0.3 }));
  root.add(wire);
  const head = new THREE.Group(); root.add(head); // positioned at contact-tip end (y = stickout)
  const nozzleProfile = [new THREE.Vector2(7, -3), new THREE.Vector2(8.6, -3), new THREE.Vector2(9.2, 10), new THREE.Vector2(10.5, 46), new THREE.Vector2(8.6, 46), new THREE.Vector2(7.6, 10), new THREE.Vector2(7, -3)];
  const nozzle = new THREE.Mesh(new THREE.LatheGeometry(nozzleProfile, 28), mat.brass);
  const tip = new THREE.Mesh(mergeGeometries([cyl(2.2, 3.2, 10, 0, 5, 0, 0, 0, 0, 12), cyl(4.5, 4.5, 14, 0, 16, 0, 0, 0, 0, 12)]), mat.copper);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 40, 0), new THREE.Vector3(0, 80, 0), new THREE.Vector3(0, 118, 18), new THREE.Vector3(0, 138, 52)]);
  const neck = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 8, 12), mat.chrome);
  const hdir = new THREE.Vector3(0, 0.35, 1).normalize();
  const hq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), hdir);
  const handleGeo = mergeGeometries([cyl(14, 17, 120, 0, 0, 0, 0, 0, 0, 16), cyl(17, 17, 8, 0, 64, 0, 0, 0, 0, 16)]);
  handleGeo.applyQuaternion(hq); handleGeo.translate(0, 138 + hdir.y * 60, 52 + hdir.z * 60);
  const handle = new THREE.Mesh(handleGeo, mat.black);
  const trig = new THREE.Mesh(box(6, 18, 22, 0, 118, 84), mat.black);
  head.add(nozzle, tip, neck, handle, trig);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const cableAnchor = new THREE.Object3D(); cableAnchor.position.set(0, 138 + hdir.y * 122, 52 + hdir.z * 122); head.add(cableAnchor);
  return {
    root, cableAnchor, wire, head,
    setStickout(mm) { wire.scale.y = Math.max(0.5, mm); head.position.y = mm; },
  };
}

export function buildTigTorch() {
  const root = new THREE.Group();
  const tung = new THREE.Mesh(mergeGeometries([cyl(0.05, 1.2, 3, 0, 1.5, 0, 0, 0, 0, 10), cyl(1.2, 1.2, 40, 0, 23, 0, 0, 0, 0, 10)]), mat.tungsten);
  const cup = new THREE.Mesh(new THREE.LatheGeometry([new THREE.Vector2(4, 5), new THREE.Vector2(6.5, 5), new THREE.Vector2(9.5, 26), new THREE.Vector2(8, 26), new THREE.Vector2(4, 6)], 24), mat.ceramic);
  const body = new THREE.Mesh(mergeGeometries([cyl(10, 10, 30, 0, 40, 0, 0, 0, 0, 16), cyl(8, 8, 80, 0, 95, 0, 0, 0, 0, 14), geoAt(new THREE.SphereGeometry(8, 12, 8), 0, 135, 0)]), mat.black);
  const hdir = new THREE.Vector3(0, 0.5, 1).normalize();
  const hq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), hdir);
  const parts = [];
  for (let k = 0; k < 9; k++) parts.push(cyl(12, 12, 9, 0, -50 + k * 12, 0, 0, 0, 0, 14));
  parts.push(cyl(10.5, 10.5, 115, 0, 0, 0, 0, 0, 0, 14));
  const hg = mergeGeometries(parts); hg.applyQuaternion(hq); hg.translate(0, 45 + hdir.y * 70, hdir.z * 70);
  const handle = new THREE.Mesh(hg, mat.rubber);
  root.add(tung, cup, body, handle);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const cableAnchor = new THREE.Object3D(); cableAnchor.position.set(0, 45 + hdir.y * 130, hdir.z * 130); root.add(cableAnchor);
  return { root, cableAnchor };
}

/** Filler rod: long thin rod; local origin = rod tip, extends along +Y. */
export function buildFillerRod(color) {
  const tipMat = new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.3, emissive: 0x000000 });
  const rod = new THREE.Mesh(cyl(1.2, 1.2, 1, 0, 0.5, 0, 0, 0, 0, 8), new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: 0.3 }));
  const tip = new THREE.Mesh(mergeGeometries([geoAt(new THREE.SphereGeometry(1.5, 10, 8), 0, 0.4, 0), cyl(1.2, 1.2, 8, 0, 4, 0, 0, 0, 0, 8)]), tipMat);
  const root = new THREE.Group(); root.add(rod, tip);
  rod.castShadow = true;
  return { root, rod, tip, tipMat, setLength(mm) { rod.scale.y = mm; } };
}

/** Stick electrode holder ("stinger") + flux-coated electrode. */
export function buildStinger() {
  const root = new THREE.Group();
  const flux = new THREE.Mesh(cyl(2.6, 2.6, 1, 0, 0.5, 0, 0, 0, 0, 10), new THREE.MeshStandardMaterial({ color: 0x8a8070, roughness: 0.85 }));
  const coreMat = new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 1, roughness: 0.4, emissive: 0x000000 });
  const core = new THREE.Mesh(mergeGeometries([cyl(1.6, 1.6, 4, 0, 0.6, 0, 0, 0, 0, 10), cyl(2.7, 2.7, 3, 0, 3.4, 0, 0, 0, 0, 10)]), coreMat);
  const holder = new THREE.Group(); root.add(flux, core, holder);
  const hdir = new THREE.Vector3(0, 0.6, 1).normalize();
  const hq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), hdir);
  const jaw = new THREE.Mesh(mergeGeometries([box(16, 34, 22, 0, 10, 0), cyl(5, 5, 26, 0, 8, 0, Math.PI / 2, 0, 0, 10)]), mat.copper);
  const hg = mergeGeometries([cyl(15, 17, 150, 0, 0, 0, 0, 0, 0, 16), cyl(19, 19, 14, 0, -70, 0, 0, 0, 0, 16)]);
  hg.applyQuaternion(hq); hg.translate(0, 25 + hdir.y * 85, hdir.z * 85);
  const handle = new THREE.Mesh(hg, mat.yellow);
  holder.add(jaw, handle);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const cableAnchor = new THREE.Object3D(); cableAnchor.position.set(0, 25 + hdir.y * 165, hdir.z * 165); holder.add(cableAnchor);
  return {
    root, cableAnchor, coreMat,
    setLength(mm) { flux.position.y = 3; flux.scale.y = Math.max(1, mm - 3); holder.position.y = mm; },
  };
}

/** Chipping hammer (chisel + pick heads, coil-spring handle). Origin at the chisel edge. */
export function buildChipHammer() {
  const root = new THREE.Group();
  const head = new THREE.Mesh(mergeGeometries([
    geoAt(new THREE.ConeGeometry(6, 70, 4), 35, 0, 0, 0, 0, -Math.PI / 2),
    geoAt(new THREE.ConeGeometry(6, 70, 4), -35 + 70, 0, 0, 0, Math.PI / 4, Math.PI / 2),
    box(16, 14, 14, 35, 0, 0),
  ]), new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 1, roughness: 0.4 }));
  head.position.set(-35, 0, 0);
  const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => new THREE.Vector3(Math.cos(i * 1.2) * 7, 10 + i * 2.2, Math.sin(i * 1.2) * 7))), 240, 1.4, 6), mat.chrome);
  const grip = new THREE.Mesh(cyl(9, 9, 50, 0, 165, 0, 0, 0, 0, 12), new THREE.MeshStandardMaterial({ color: 0x9a2015, roughness: 0.6 }));
  const g2 = new THREE.Group(); g2.add(coil, grip);
  root.add(head, g2);
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return root;
}
