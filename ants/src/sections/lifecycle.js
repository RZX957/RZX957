// ─────────────────────────────────────────────────────────────────────────────
//  04 · Metamorphosis — a nursery chamber deep in the soil. One specimen morphs
//  egg → larva → (cocoon) pupa → callow adult as the timeline is scrubbed, while
//  nurse workers tend the brood around it.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { createAnt } from '../lib/antModel.js';
import {
  patchAntMaterials, createComposer, createStageRenderer, crumbGeometry, softDotTexture,
  silkTextures, soilTextures, studioEnvironment, Ticker, smooth, easeInOut,
} from './antKit.js';
import './lifecycle.css';

const STAGES = [
  {
    k: 'Egg', dur: '≈ 1–3 weeks', day: 0,
    text: 'Laid by the queen and barely half a millimetre long. Nurses lick the eggs constantly to keep fungus off, and stick them into clumps that are easy to grab in an emergency.',
    facts: ['Fertilised eggs become females: workers or queens', 'Unfertilised eggs become males', 'Some eggs are laid only as food ("trophic eggs")'],
  },
  {
    k: 'Larva', dur: '≈ 1–3 weeks', day: 14,
    text: 'A legless, eyeless eating machine. Nurses feed it mouth-to-mouth and bring it pieces of prey. Whether a female larva grows into a worker or a queen depends mostly on how it is fed.',
    facts: ['Moults its skin several times as it grows', 'Hooked hairs let nurses hang larvae in clusters', 'Larvae digest solid food for adults, who can\'t swallow it'],
  },
  {
    k: 'Pupa', dur: '≈ 1–3 weeks', day: 32,
    text: 'The fully grown larva spins a silk cocoon. Wood ants do; fire ants stay naked. Inside, its body is rebuilt as an "exarate" pupa, with legs and antennae folded against it, slowly darkening.',
    facts: ['The dark spot on the cocoon is the meconium, the larva\'s stored waste', 'Eyes darken first, then the rest of the cuticle', 'Nurses move pupae to the warmest chambers'],
  },
  {
    k: 'Adult', dur: 'weeks → decades', day: 52,
    text: 'Nurses tear open the cocoon to help her out. For a few days she is a pale "callow" whose armour is still hardening. She will nurse first, then build, and only take the risky foraging jobs at the end of her life.',
    facts: ['Workers live months to a few years; queens up to ~30 years', 'Egg → adult takes ≈ 6–10 weeks, faster when warm', 'Adults never grow: an ant\'s size is fixed at eclosion'],
  },
];
const EVENTS = [
  [0.0, 0.55, 'An embryo forms inside the chorion'],
  [0.55, 0.92, 'Hatching'],
  [0.92, 1.4, 'Fed by nurses through trophallaxis'],
  [1.4, 1.95, 'Spinning a silk cocoon'],
  [1.95, 2.4, 'Inside: the exarate pupa'],
  [2.4, 2.78, 'Sclerotisation: the cuticle darkens'],
  [2.78, 2.95, 'Eclosion: nurses help her out'],
  [2.95, 3.01, 'A pale callow joins the colony'],
];
const DAYS = [0, 14, 32, 52, 60];

// ── small JS noise for terrain ──────────────────────────────────────────────
function hash3(x, y, z) { let h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return h - Math.floor(h); }
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v), w);
}
const fbm = (x, y, z) => vnoise(x, y, z) * 0.55 + vnoise(x * 2.1, y * 2.1, z * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3, z * 4.3) * 0.17;

// ── larva: a swept, segmented, translucent grub with a visible gut ───────────
function buildLarva({ detail = 1, skin, gut, headMat } = {}) {
  const N = Math.round(90 * detail), R = Math.round(28 * detail);
  const group = new THREE.Group();
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array((N + 1) * (R + 1) * 3); const nor = new Float32Array(pos.length); const uv = new Float32Array((N + 1) * (R + 1) * 2);
  const idx = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < R; j++) { const a = i * (R + 1) + j, b = a + R + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  for (let i = 0; i <= N; i++) for (let j = 0; j <= R; j++) { uv[(i * (R + 1) + j) * 2] = j / R; uv[(i * (R + 1) + j) * 2 + 1] = i / N; }
  geo.setIndex(idx); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const body = new THREE.Mesh(geo, skin); body.castShadow = true; body.receiveShadow = true; group.add(body);
  const GN = Math.round(50 * detail), GR = 12;
  const ggeo = new THREE.BufferGeometry(); const gpos = new Float32Array((GN + 1) * (GR + 1) * 3); const gidx = [];
  for (let i = 0; i < GN; i++) for (let j = 0; j < GR; j++) { const a = i * (GR + 1) + j, b = a + GR + 1; gidx.push(a, a + 1, b, b, a + 1, b + 1); }
  ggeo.setIndex(gidx); ggeo.setAttribute('position', new THREE.BufferAttribute(gpos, 3));
  const gutMesh = new THREE.Mesh(ggeo, gut); group.add(gutMesh);
  const head = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), headMat); group.add(head);
  const mand = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.7, 8), new THREE.MeshStandardMaterial({ color: 0x6a3a18, roughness: 0.4 }));
  head.add(mand); mand.position.set(0, -0.35, 0.75); mand.rotation.x = Math.PI / 2 + 0.6;

  const pts = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const radius = (t) => {
    const base = 0.115 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.55) * (1.25 - 0.55 * smooth(0.45, 1.0, t)) + 0.012;
    const seg = 1 - 0.13 * Math.pow(Math.abs(Math.cos(Math.PI * t * 13)), 12);
    return base * seg;
  };
  const P = new THREE.Vector3(), T = new THREE.Vector3(), Nn = new THREE.Vector3(), B = new THREE.Vector3(), up = new THREE.Vector3(1, 0, 0);
  function update(time, { curl = 0, breathe = 1, wave = 1 } = {}) {
    const c = Math.sin(time * 1.1) * 0.05 * wave + curl;
    pts[0].set(0, 0.1, -0.33);
    pts[1].set(0, 0.17, -0.18);
    pts[2].set(0, 0.2, 0.0);
    pts[3].set(0, 0.19 + c * 0.2, 0.16);
    pts[4].set(0, 0.13 + c * 0.6, 0.27 - c * 0.1);
    pts[5].set(Math.sin(time * 0.8) * 0.02 * wave, 0.05 + c, 0.28 - c * 0.4);
    curve.updateArcLengths();
    for (let i = 0; i <= N; i++) {
      const t = i / N; curve.getPointAt(t, P); curve.getTangentAt(t, T);
      Nn.crossVectors(up, T).normalize(); B.crossVectors(T, Nn).normalize();
      const peri = 1 + 0.05 * breathe * Math.sin(time * 2.6 - t * 14) + 0.02 * Math.sin(time * 1.3);
      const r = radius(t) * peri;
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * Math.PI * 2; const ca = Math.cos(a), sa = Math.sin(a);
        const k = (i * (R + 1) + j) * 3;
        const nx = Nn.x * ca + B.x * sa, ny = Nn.y * ca + B.y * sa, nz = Nn.z * ca + B.z * sa;
        const flat = ny < 0 ? 0.85 : 1; // belly slightly flattened
        pos[k] = P.x + nx * r; pos[k + 1] = P.y + ny * r * flat; pos[k + 2] = P.z + nz * r;
        nor[k] = nx; nor[k + 1] = ny; nor[k + 2] = nz;
      }
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    geo.computeBoundingSphere();
    for (let i = 0; i <= GN; i++) {
      const t = 0.12 + (i / GN) * 0.66; curve.getPointAt(t, P); curve.getTangentAt(t, T);
      Nn.crossVectors(up, T).normalize(); B.crossVectors(T, Nn).normalize();
      const r = radius(t) * 0.42 * (0.85 + 0.15 * Math.sin(t * 40 + time * 0.7));
      for (let j = 0; j <= GR; j++) {
        const a = (j / GR) * Math.PI * 2; const k = (i * (GR + 1) + j) * 3;
        gpos[k] = P.x + (Nn.x * Math.cos(a) + B.x * Math.sin(a)) * r;
        gpos[k + 1] = P.y + (Nn.y * Math.cos(a) + B.y * Math.sin(a)) * r - r * 0.25;
        gpos[k + 2] = P.z + (Nn.z * Math.cos(a) + B.z * Math.sin(a)) * r;
      }
    }
    ggeo.attributes.position.needsUpdate = true; ggeo.computeVertexNormals(); ggeo.computeBoundingSphere();
    curve.getPointAt(1, P); curve.getTangentAt(1, T);
    head.position.copy(P).addScaledVector(T, 0.03); head.scale.setScalar(0.045);
    head.lookAt(head.position.clone().add(T));
  }
  update(0);
  return { group, update, head, body, gutMesh };
}

export default async function mount(stageEl, ctx = {}) {
  const { renderer, pr } = createStageRenderer(stageEl, ctx);
  renderer.toneMappingExposure = 1.2;
  const low = ctx.quality === 'low';
  let W = stageEl.clientWidth, H = stageEl.clientHeight;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0705);
  scene.fog = new THREE.FogExp2(0x120a06, 0.16);
  scene.environment = studioEnvironment(renderer, { key: 0xffc890, rim: 0xff9a50, fill: 0x6a5040, intensity: 0.7 });
  scene.environmentIntensity = 0.5;

  const camera = new THREE.PerspectiveCamera(30, W / H, 0.02, 40);

  // ── chamber: displaced soil floor + dome ──
  const soil = soilTextures(1024, 5);
  soil.map.repeat.set(8, 8); soil.bump.repeat.set(8, 8);
  const soilMat = new THREE.MeshStandardMaterial({ map: soil.map, bumpMap: soil.bump, bumpScale: 2.5, roughness: 0.96, color: 0xb89a80 });
  const floorG = new THREE.PlaneGeometry(14, 14, low ? 120 : 220, low ? 120 : 220); floorG.rotateX(-Math.PI / 2);
  {
    const p = floorG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      let y = (fbm(x * 0.9, 0, z * 0.9) - 0.5) * 0.25 + (fbm(x * 6, 1, z * 6) - 0.5) * 0.03;
      y -= 0.12 * Math.exp(-r * r / 3.5);     // shallow brood hollow
      y += smooth(3.2, 5.5, r) * 1.6;          // walls curving up
      p.setY(i, y);
    }
    floorG.computeVertexNormals();
  }
  const floor = new THREE.Mesh(floorG, soilMat); floor.receiveShadow = true; scene.add(floor);
  const floorH = (x, z) => { const r = Math.hypot(x, z); return (fbm(x * 0.9, 0, z * 0.9) - 0.5) * 0.25 + (fbm(x * 6, 1, z * 6) - 0.5) * 0.03 - 0.12 * Math.exp(-r * r / 3.5) + smooth(3.2, 5.5, r) * 1.6; };
  const domeG = new THREE.SphereGeometry(5.6, low ? 80 : 140, low ? 40 : 70, 0, Math.PI * 2, 0, Math.PI * 0.62);
  {
    const p = domeG.attributes.position; const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const n = v.clone().normalize();
      const d = (fbm(n.x * 3 + 5, n.y * 3, n.z * 3) - 0.5) * 1.1 + (fbm(n.x * 12, n.y * 12, n.z * 12) - 0.5) * 0.18;
      v.addScaledVector(n, d); v.y *= 0.55; p.setXYZ(i, v.x, v.y + 0.6, v.z);
    }
    domeG.computeVertexNormals();
  }
  const domeMat = soilMat.clone(); domeMat.side = THREE.BackSide; domeMat.color = new THREE.Color(0x8a7058);
  const dome = new THREE.Mesh(domeG, domeMat); dome.receiveShadow = true; scene.add(dome);

  // crumbs & quartz grains
  const crumbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const NC = low ? 260 : 520; const crumbs = new THREE.InstancedMesh(crumbGeometry(21, 1), crumbMat, NC);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  for (let i = 0; i < NC; i++) {
    let x, z; do { x = (Math.random() - 0.5) * 9; z = (Math.random() - 0.5) * 9; } while (Math.hypot(x, z) < 0.55);
    const s = 0.015 + Math.pow(Math.random(), 5) * 0.12 * (0.4 + Math.hypot(x, z) / 4);
    q.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
    m4.compose(new THREE.Vector3(x, floorH(x, z) + s * 0.25, z), q, new THREE.Vector3(s, s, s));
    crumbs.setMatrixAt(i, m4);
    const quartz = Math.random() < 0.12;
    crumbs.setColorAt(i, quartz ? col.setHSL(0.1, 0.2, 0.6 + Math.random() * 0.2) : col.setHSL(0.06 + Math.random() * 0.03, 0.4, 0.1 + Math.random() * 0.12));
  }
  crumbs.castShadow = true; crumbs.receiveShadow = true; scene.add(crumbs);

  // ── lights: shaft from a tunnel above, warm bounce, cool rim ──
  const spot = new THREE.SpotLight(0xffd2a0, 90, 14, 0.42, 0.75, 1.6);
  spot.position.set(1.8, 5.2, -1.6); spot.target.position.set(0, 0, 0);
  spot.castShadow = true; spot.shadow.mapSize.set(2048, 2048); spot.shadow.bias = -0.0004; spot.shadow.normalBias = 0.02; spot.shadow.radius = 5;
  scene.add(spot, spot.target);
  const hemi = new THREE.HemisphereLight(0xffcfa0, 0x2a140a, 0.35); scene.add(hemi);
  const bounce = new THREE.PointLight(0xff8a40, 3.5, 4, 1.6); bounce.position.set(-0.8, 0.5, 1.2); scene.add(bounce);
  const rimL = new THREE.DirectionalLight(0xffb070, 1.2); rimL.position.set(-2, 1.5, -3); scene.add(rimL);

  // volumetric shaft (additive cone) + glowing opening
  const shaftLen = spot.position.length() + 0.4;
  const shaftG = new THREE.CylinderGeometry(0.25, 2.3, shaftLen, 48, 1, true); shaftG.translate(0, -shaftLen / 2, 0);
  const shaftMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xffc080) } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; varying vec3 vP; void main(){ vY = position.y; vP = position; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
    fragmentShader: `uniform float uTime; uniform vec3 uColor; varying float vY; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){ float t = clamp(-vY / ${shaftLen.toFixed(3)}, 0.0, 1.0);
        float edge = pow(abs(dot(vN, vV)), 1.6);
        float streak = 0.75 + 0.25*sin(atan(vP.x, vP.z)*9.0 + uTime*0.2) * sin(atan(vP.x, vP.z)*4.0 - uTime*0.13);
        float a = edge * (1.0 - t) * smoothstep(0.0, 0.12, t) * 0.085 * streak;
        gl_FragColor = vec4(uColor * a, 1.0); }`,
  });
  const shaft = new THREE.Mesh(shaftG, shaftMat);
  shaft.position.copy(spot.position); shaft.lookAt(0, 0, 0); shaft.rotateX(-Math.PI / 2); scene.add(shaft);
  const opening = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(), color: 0xffd8a8, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  opening.position.copy(spot.position).multiplyScalar(0.98); opening.scale.set(1.6, 1.6, 1); scene.add(opening);

  // dust / spores drifting in the shaft
  const DN = low ? 400 : 900; const dg = new THREE.BufferGeometry(); const dp = new Float32Array(DN * 3); const ds = new Float32Array(DN);
  const sdir = spot.position.clone().normalize();
  for (let i = 0; i < DN; i++) {
    const inShaft = Math.random() < 0.7; const t = Math.random();
    const base = sdir.clone().multiplyScalar(t * spot.position.length());
    const rad = (inShaft ? (0.25 + (1 - t) * 1.9) * Math.sqrt(Math.random()) : 3.5 * Math.random());
    const a = Math.random() * Math.PI * 2;
    dp.set([base.x + Math.cos(a) * rad, Math.max(0.05, base.y + (inShaft ? 0 : (Math.random() - 0.5) * 2)), base.z + Math.sin(a) * rad], i * 3); ds[i] = Math.random() * 100;
  }
  dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('seed', new THREE.BufferAttribute(ds, 1));
  const dustMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uMap: { value: softDotTexture() }, uPR: { value: pr }, uLight: { value: spot.position.clone() } },
    vertexShader: `attribute float seed; uniform float uTime, uPR; uniform vec3 uLight; varying float vA;
      void main(){ vec3 p = position; p += vec3(sin(uTime*0.11 + seed), sin(uTime*0.07 + seed*2.0)*0.6 - 0.0, cos(uTime*0.09 + seed*1.3)) * 0.18;
        vec3 ax = normalize(uLight); float along = dot(p, ax); vec3 perp = p - ax*along; float coneR = 0.25 + (1.0 - along/length(uLight)) * 1.9;
        float lit = smoothstep(coneR, coneR*0.6, length(perp));
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        gl_PointSize = uPR * clamp(18.0 / -mv.z, 1.0, 22.0) * (0.5 + fract(seed*3.1));
        vA = (0.15 + 0.85*lit) * (0.5 + 0.5*sin(uTime*0.9 + seed*6.0)); }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vec3(1.0,0.82,0.58)*a*vA*0.55, 1.0); }`,
  });
  const dust = new THREE.Points(dg, dustMat); dust.frustumCulled = false; scene.add(dust);

  // ── materials for brood ──
  const eggMat = new THREE.MeshPhysicalMaterial({ color: 0xfff4e0, roughness: 0.06, transmission: 0.78, thickness: 0.05, ior: 1.38, clearcoat: 1, clearcoatRoughness: 0.05, iridescence: 0.25, iridescenceIOR: 1.3, attenuationColor: new THREE.Color(0xf3d8a8), attenuationDistance: 0.4, sheen: 0.5, sheenColor: new THREE.Color(0xffffff) });
  const larvaSkin = new THREE.MeshPhysicalMaterial({ color: 0xf6ecd8, roughness: 0.28, transmission: 0.82, thickness: 0.18, ior: 1.4, attenuationColor: new THREE.Color(0xf0d0a0), attenuationDistance: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.25, sheen: 0.7, sheenColor: new THREE.Color(0xfff6e0) });
  const gutMat = new THREE.MeshStandardMaterial({ color: 0x8a4e1c, roughness: 0.6, emissive: 0x3a1806, emissiveIntensity: 0.6 });
  const larvaHeadMat = new THREE.MeshPhysicalMaterial({ color: 0xead8b8, roughness: 0.35, clearcoat: 0.6 });
  const silk = silkTextures(512);
  silk.map.repeat.set(2, 1); silk.bump.repeat.set(2, 1);
  const cocoonMat = new THREE.MeshPhysicalMaterial({ map: silk.map, bumpMap: silk.bump, bumpScale: 1.4, color: 0xe8dcc8, roughness: 0.72, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xfff0d0), transparent: true, side: THREE.FrontSide });
  // silk spinning: dissolve-in using noise
  const cocoonU = { uSpin: { value: 1 }, uOpen: { value: 0 } };
  cocoonMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSpin = cocoonU.uSpin; sh.uniforms.uOpen = cocoonU.uOpen;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vOP; uniform float uSpin, uOpen;
      float ch(vec3 p){ p = fract(p*0.3183099 + 0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float cn(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f); return mix(mix(mix(ch(i),ch(i+vec3(1,0,0)),f.x), mix(ch(i+vec3(0,1,0)),ch(i+vec3(1,1,0)),f.x),f.y), mix(mix(ch(i+vec3(0,0,1)),ch(i+vec3(1,0,1)),f.x), mix(ch(i+vec3(0,1,1)),ch(i+vec3(1,1,1)),f.x),f.y), f.z); }`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float sN = cn(vOP * vec3(11.0, 11.0, 70.0)) * 0.6 + cn(vOP * vec3(40.0, 40.0, 220.0)) * 0.4;
        float fib = texture2D(bumpMap, vBumpMapUv).r;
        float tear = uOpen * smoothstep(0.05, 0.42, vOP.z) * 1.6;
        if (fib * 0.85 + sN * 0.3 < uSpin * 1.2 - 0.06 + tear) discard;`);
  };
  cocoonMat.customProgramCacheKey = () => 'cocoon-spin';
  const cocoonBgMat = new THREE.MeshPhysicalMaterial({ map: silk.map, bumpMap: silk.bump, bumpScale: 1.4, color: 0xe2d2b6, roughness: 0.75, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color(0xfff0d0) });
  const meconiumMat = new THREE.MeshStandardMaterial({ color: 0x1a0d06, roughness: 0.6 });

  function cocoonGeometry(len = 0.92, r = 0.24) {
    const g = new THREE.CapsuleGeometry(r, len - 2 * r, 12, 40); g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + (fbm(x * 9, y * 9, z * 9) - 0.5) * 0.12 - 0.08 * Math.max(0, z / len); p.setXYZ(i, x * k, y * k * 0.94, z); }
    g.computeVertexNormals();
    return g;
  }

  // ── background brood ──
  const brood = new THREE.Group(); scene.add(brood);
  // egg clump
  const eggGeo = new THREE.SphereGeometry(1, 20, 14); eggGeo.scale(0.055, 0.055, 0.085);
  const NE = 46; const eggs = new THREE.InstancedMesh(eggGeo, eggMat, NE);
  const eggPile = new THREE.Vector3(-1.35, 0, -0.55);
  for (let i = 0; i < NE; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.pow(Math.random(), 0.7) * 0.32;
    const x = eggPile.x + Math.cos(a) * r, z = eggPile.z + Math.sin(a) * r;
    const y = floorH(x, z) + 0.05 + (0.32 - r) * 0.35 * Math.random();
    q.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
    eggs.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)));
  }
  eggs.castShadow = true; brood.add(eggs);
  // background larvae
  const bgLarvae = [];
  const larvaSpots = [[1.35, -0.95, 0.4], [1.75, -0.45, 2.1], [1.05, -1.5, 4.0], [1.85, -1.35, 5.2], [0.65, -1.9, 1.0], [2.2, -0.9, 3.3]];
  larvaSpots.forEach(([x, z, rot], i) => {
    const L = buildLarva({ detail: 0.45, skin: larvaSkin, gut: gutMat, headMat: larvaHeadMat });
    const s = 0.55 + (i % 3) * 0.18; L.group.scale.setScalar(s); L.group.position.set(x, floorH(x, z) - 0.02, z); L.group.rotation.y = rot;
    L.group.rotation.z = Math.PI / 2 * (i % 2 ? 1 : -1) * 0.9; L.group.position.y += 0.18 * s;
    L.phase = Math.random() * 10; bgLarvae.push(L); brood.add(L.group);
  });
  // background cocoons
  const cGeo = cocoonGeometry(0.92, 0.24);
  const cocoonSpots = [[-0.6, -1.9, 0.3], [-0.15, -2.15, 1.2], [-1.0, -1.6, 2.6], [-0.4, -2.55, 2.0], [-1.45, -2.0, 0.9], [0.3, -2.6, 0.2], [-1.9, -1.2, 1.7], [-0.9, -2.5, 3.0]];
  cocoonSpots.forEach(([x, z, rot], i) => {
    const s = 0.62 + (i % 4) * 0.06; const c = new THREE.Mesh(cGeo, cocoonBgMat); c.scale.setScalar(s);
    c.position.set(x, floorH(x, z) + 0.22 * s, z); c.rotation.set(0, rot, (Math.random() - 0.5) * 0.4); c.castShadow = true; c.receiveShadow = true;
    const mec = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), meconiumMat); mec.scale.set(1, 1, 0.35); mec.position.set(0, 0, -0.43); c.add(mec);
    brood.add(c);
  });

  // ── nurse workers ──
  const nurses = [];
  function makeNurse(scale) {
    const ant = createAnt({ caste: 'worker', palette: 'formica', hairs: !low, detail: low ? 0.45 : 0.6 });
    patchAntMaterials(ant, { hairScale: 0.6, hairOpacity: 0.3 });
    ant.group.scale.multiplyScalar(scale);
    ant.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    scene.add(ant.group);
    return { ant, pos: new THREE.Vector3(), heading: 0, speed: 0 };
  }
  // A: carries a cocoon around the chamber
  const nA = makeNurse(0.82); nurses.push(nA); nA.pos.set(2.25, 0, -0.2); nA.heading = Math.PI;
  {
    const carried = new THREE.Mesh(cGeo, cocoonBgMat); carried.scale.setScalar(0.42);
    const head = nA.ant.parts.head; carried.position.set(0, -0.05, 0.2); carried.rotation.set(0.3, Math.PI / 2, 0); head.add(carried);
    nA.ant.parts.mandibles.forEach((m) => { m.userData.open = 0.5; });
  }
  // B: licks the egg pile
  const nB = makeNurse(0.8); nurses.push(nB);
  nB.pos.set(eggPile.x + 0.5, 0, eggPile.z + 0.6); nB.heading = Math.atan2(eggPile.x - nB.pos.x, eggPile.z - nB.pos.z);
  // C: feeder (trophallaxis with the specimen larva)
  const nC = makeNurse(0.8); nurses.push(nC);
  const nCIdle = new THREE.Vector3(1.5, 0, -0.25); nC.pos.copy(nCIdle); nC.heading = -2.2;
  const droplet = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), new THREE.MeshPhysicalMaterial({ color: 0xffb040, emissive: 0xff8a20, emissiveIntensity: 1.6, transmission: 0.4, roughness: 0.1, thickness: 0.05 }));
  scene.add(droplet);

  // ── the specimen ──
  const spec = new THREE.Group(); scene.add(spec); spec.position.y = floorH(0, 0) - 0.005;
  const egg = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), eggMat); egg.scale.set(0.075, 0.075, 0.115); egg.position.y = 0.075; egg.castShadow = true; spec.add(egg);
  // opaque (transmission only refracts opaque objects): grows into view instead of fading
  const embryo = buildLarva({ detail: 0.5, skin: new THREE.MeshStandardMaterial({ color: 0xf0d4a0, roughness: 0.5, emissive: 0x3a2210 }), gut: new THREE.MeshBasicMaterial({ color: 0xb07840 }), headMat: new THREE.MeshStandardMaterial({ color: 0xe8d0a8 }) });
  embryo.group.scale.setScalar(0.22); embryo.group.position.set(0, 0.035, -0.005); spec.add(embryo.group);
  const larva = buildLarva({ detail: low ? 0.6 : 1, skin: larvaSkin, gut: gutMat, headMat: larvaHeadMat });
  // lies on its side (as larvae do in the brood pile) so the C-curl faces the camera
  const larvaYaw = new THREE.Group(); larvaYaw.rotation.y = -0.55; spec.add(larvaYaw);
  larvaYaw.add(larva.group); larva.group.rotation.z = Math.PI / 2;
  const larvaCenter = new THREE.Object3D(); larva.group.add(larvaCenter); larvaCenter.position.set(0, 0.17, -0.02);
  const cocoon = new THREE.Mesh(cocoonGeometry(0.98, 0.26), cocoonMat); cocoon.position.y = 0.245; cocoon.castShadow = true; spec.add(cocoon);
  const mec = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), meconiumMat); mec.scale.set(1, 1, 0.3); mec.position.set(0, -0.02, -0.465); cocoon.add(mec);
  // pupa → callow → adult (same individual)
  const adult = createAnt({ caste: 'worker', palette: 'formica', hairs: true, detail: low ? 0.6 : 1 });
  const AU = patchAntMaterials(adult, { paleColor: 0xf4e6cc, hairScale: 0.55, hairOpacity: 0.3 });
  adult.group.scale.multiplyScalar(0.8); adult.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const adultRoot = new THREE.Group(); adultRoot.add(adult.group); scene.add(adultRoot);
  const restOrig = adult.parts.legs.map((l) => l.rest.clone());
  const restFold = adult.parts.legs.map((l) => new THREE.Vector3(l.side * 0.1, 0.06, l.hip.z + [0.12, -0.04, -0.2][l.idx]));
  const gasterRest = adult.parts.gaster.rotation.x;

  // ── UI ──
  const ui = document.createElement('div'); ui.className = 'lc-ui';
  ui.innerHTML = `
    <div class="hud lc-panel">
      <p class="hud-title"><span class="lc-n">Stage 1 / 4</span><span class="lc-dur">${STAGES[0].dur}</span></p>
      <h3 class="lc-title">${STAGES[0].k}</h3>
      <p class="lc-text">${STAGES[0].text}</p>
      <ul class="lc-facts">${STAGES[0].facts.map((f) => `<li>${f}</li>`).join('')}</ul>
    </div>
    <div class="lc-event"><span class="lc-day">Day 0</span><span class="lc-ev">${EVENTS[0][2]}</span></div>
    <div class="hud lc-timeline">
      <button class="lc-play" aria-label="Play" data-playing="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M8 5v14l11-7z"/><path class="i-pause" d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg></button>
      <div class="lc-track">
        <div class="lc-stops">${STAGES.map((s, i) => `<button class="lc-stop${i === 0 ? ' active' : ''}" data-i="${i}"><i>${String(i + 1).padStart(2, '0')}</i>${s.k}</button>`).join('')}</div>
        <input class="lc-range" type="range" min="0" max="3" step="0.001" value="0" aria-label="Life-cycle stage" />
        <div class="lc-ticks">${Array.from({ length: 31 }, (_, i) => `<span${i % 10 === 0 ? ' class="major"' : ''}></span>`).join('')}</div>
      </div>
    </div>`;
  stageEl.appendChild(ui);
  const range = ui.querySelector('.lc-range'); const playBtn = ui.querySelector('.lc-play');
  const panel = ui.querySelector('.lc-panel');
  let targetP = 0, displayP = 0, playing = !ctx.reducedMotion, holdT = 0, uiStage = -1, scrubbing = false;
  const setPlaying = (v) => { playing = v; playBtn.dataset.playing = String(v); playBtn.setAttribute('aria-label', v ? 'Pause' : 'Play'); };
  setPlaying(playing);
  playBtn.addEventListener('click', () => { if (!playing && targetP >= 2.999) { targetP = 0; } setPlaying(!playing); });
  range.addEventListener('input', () => { targetP = parseFloat(range.value); scrubbing = true; setPlaying(false); });
  range.addEventListener('change', () => { scrubbing = false; });
  ui.querySelectorAll('.lc-stop').forEach((b) => b.addEventListener('click', () => { targetP = +b.dataset.i; setPlaying(false); }));

  function setStageUI(i) {
    if (i === uiStage) return; uiStage = i;
    const s = STAGES[i];
    panel.classList.remove('in'); void panel.offsetWidth; panel.classList.add('in');
    ui.querySelector('.lc-n').textContent = `Stage ${i + 1} / 4`;
    ui.querySelector('.lc-dur').textContent = s.dur;
    ui.querySelector('.lc-title').textContent = s.k;
    ui.querySelector('.lc-text').textContent = s.text;
    ui.querySelector('.lc-facts').innerHTML = s.facts.map((f) => `<li>${f}</li>`).join('');
    ui.querySelectorAll('.lc-stop').forEach((b) => b.classList.toggle('active', +b.dataset.i === i));
  }
  let lastEv = '';
  function setEventUI(p) {
    const ev = EVENTS.find(([a, b]) => p >= a && p < b) || EVENTS[EVENTS.length - 1];
    const k = Math.min(3, Math.floor(p)), f = p - k;
    const day = Math.round(DAYS[k] + (DAYS[k + 1] - DAYS[k]) * f);
    ui.querySelector('.lc-day').textContent = `Day ${day}`;
    if (ev[2] !== lastEv) { lastEv = ev[2]; const el = ui.querySelector('.lc-ev'); el.classList.remove('in'); void el.offsetWidth; el.textContent = ev[2]; el.classList.add('in'); }
  }

  // ── camera rig ──
  const camKeys = [
    { p: new THREE.Vector3(0.36, 0.3, 0.55), t: new THREE.Vector3(0.02, 0.06, 0) },
    { p: new THREE.Vector3(0.55, 1.25, 1.45), t: new THREE.Vector3(0.0, 0.08, 0.05) },
    { p: new THREE.Vector3(1.3, 0.95, 1.7), t: new THREE.Vector3(0, 0.2, 0) },
    { p: new THREE.Vector3(2.7, 1.55, 3.3), t: new THREE.Vector3(0.1, 0.25, 0.4) },
  ];
  const camPos = camKeys[0].p.clone(), camTgt = camKeys[0].t.clone();
  const mouse = new THREE.Vector2(); stageEl.addEventListener('pointermove', (e) => { const r = stageEl.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5); });
  function camFor(p, outP, outT) {
    const k = Math.min(2, Math.floor(p)); const f = easeInOut(Math.min(1, p - k));
    outP.lerpVectors(camKeys[k].p, camKeys[k + 1].p, f); outT.lerpVectors(camKeys[k].t, camKeys[k + 1].t, f);
    outP.y += spec.position.y; outT.y += spec.position.y;
  }

  camFor(0, camPos, camTgt); camera.position.copy(camPos); camera.lookAt(camTgt);

  // ── post ──
  const post = createComposer(renderer, scene, camera, {
    lens: { uFisheye: 0.14, uZoom: 1.1, uCA: 0.5, uFocusY: 0.45, uFocusWidth: 0.1, uFocusFalloff: 0.3, uMaxBlur: 12, uGlass: 0.2, uVignette: 0.9, uGrain: 0.02, uWarm: 0.07 },
    bloom: { strength: 0.35, radius: 0.6, threshold: 1.0 },
  });
  post.setSize(W, H, pr);

  // ── simulation ──
  const clock = new Ticker(); let simT = 0; let walkS = 0;
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), cPos = new THREE.Vector3(), cTgt = new THREE.Vector3();

  function steerNurse(n, target, dt, faceAt) {
    tmp.subVectors(target, n.pos); tmp.y = 0; const d = tmp.length();
    const want = d > 0.04 ? Math.min(0.32, d * 1.5) : 0;
    n.speed += (want - n.speed) * Math.min(1, dt * 3);
    let desired = d > 0.04 ? Math.atan2(tmp.x, tmp.z) : (faceAt ? Math.atan2(faceAt.x - n.pos.x, faceAt.z - n.pos.z) : n.heading);
    let dh = ((desired - n.heading + Math.PI * 3) % (Math.PI * 2)) - Math.PI; n.heading += dh * Math.min(1, dt * 3);
    n.pos.x += Math.sin(n.heading) * n.speed * dt; n.pos.z += Math.cos(n.heading) * n.speed * dt;
  }
  function placeAnt(n, dt, speedScale) {
    n.ant.group.position.set(n.pos.x, floorH(n.pos.x, n.pos.z) + 0.005, n.pos.z);
    n.ant.group.rotation.y = n.heading;
    n.ant.update(dt, n.speed / speedScale);
  }

  function tick(forceDt, skipRender) {
    const rdt = clock.getDelta(); const dt = forceDt ?? Math.min(0.05, rdt); simT += dt; const t = simT;
    // autoplay with soft holds at each stage
    if (playing) {
      const near = Math.abs(targetP - Math.round(targetP));
      if (near < 0.002 && holdT < 2.6) { holdT += dt; }
      else {
        if (near > 0.01) holdT = 0;
        targetP += dt * 0.11 * (0.28 + 0.72 * smooth(0.0, 0.3, near));
        if (targetP > 3) { targetP = 3; if (holdT === 0) holdT = 0.001; }
      }
      if (targetP >= 3 && holdT >= 2.6 + 3) { targetP = 0; holdT = 0; }
      if (targetP >= 3) holdT += dt;
      if (Math.abs(targetP - Math.round(targetP)) < 0.004 && targetP < 3) targetP = Math.round(targetP) + (holdT >= 2.6 ? 0.005 : 0);
    }
    const gap = targetP - displayP;
    displayP += gap * Math.min(1, dt * (Math.abs(gap) > 0.4 ? 2.2 : 8));
    if (Math.abs(gap) < 1e-4) displayP = targetP;
    const p = displayP;
    if (!scrubbing) range.value = String(targetP);
    range.style.setProperty('--p', `${(targetP / 3) * 100}%`);
    setStageUI(Math.min(3, Math.max(0, Math.round(p))));
    setEventUI(p);

    // ── specimen states
    const eggVis = 1 - smooth(0.6, 0.85, p);
    const embryoVis = smooth(0.05, 0.5, p) * eggVis;
    const larvaIn = smooth(0.62, 0.9, p), larvaOut = smooth(1.75, 2.0, p);
    const larvaSize = THREE.MathUtils.lerp(0.32, 1.0, smooth(0.65, 1.45, p));
    const spin = smooth(1.42, 1.92, p);                 // silk accumulation
    const reveal = smooth(1.98, 2.25, p);               // cocoon turns see-through
    const open = smooth(2.74, 2.93, p);                 // eclosion
    const pupaVis = smooth(1.9, 2.0, p);
    const fold = 1 - smooth(2.78, 2.98, p);
    const pale = 1 - smooth(2.38, 3.0, p) * 0.7;
    const walk = smooth(2.97, 3.0, p);

    egg.visible = eggVis > 0.01; egg.scale.set(0.075, 0.075, 0.115).multiplyScalar(0.85 + 0.25 * smooth(0, 0.6, p)); egg.position.y = egg.scale.y;
    eggMat.opacity = 1;
    egg.material.transparent = false;
    if (eggVis < 0.999) { egg.scale.multiplyScalar(0.6 + 0.4 * eggVis); }
    embryo.group.visible = embryoVis > 0.01;
    embryo.group.scale.setScalar(0.2 * (0.25 + 0.75 * embryoVis) * egg.scale.z / 0.115); embryo.group.position.y = 0.02 + 0.06 * smooth(0, 0.6, p) - 0.03;
    if (embryo.group.visible) embryo.update(t * 0.6, { wave: 0.4, breathe: 0.3, curl: 0.06 });

    const lVis = larvaIn * (1 - larvaOut);
    larva.group.visible = lVis > 0.01;
    larva.group.scale.setScalar(larvaSize * (0.5 + 0.5 * lVis) * 0.95);
    if (larva.group.visible) larva.update(t, { curl: 0.02 + 0.06 * spin, wave: 1 - spin * 0.6, breathe: 1 });
    { const ls = larva.group.scale.x; larva.group.position.set(0.17 * ls, 0.118 * ls, 0); }

    cocoon.visible = spin > 0.005;
    cocoonU.uSpin.value = (1 - spin) + open * 0.12; cocoonU.uOpen.value = open;
    cocoonMat.opacity = THREE.MathUtils.lerp(THREE.MathUtils.lerp(1, 0.2, reveal), 0.92, open);
    cocoonMat.depthWrite = reveal < 0.5 || open > 0.5;
    cocoonMat.side = spin < 0.999 || open > 0.01 ? THREE.DoubleSide : THREE.FrontSide;
    cocoon.scale.set(1, 1, 1).multiplyScalar(0.92 + 0.08 * spin);

    adultRoot.visible = pupaVis > 0.01;
    // pose: folded pupa → unfolded callow
    adult.parts.legs.forEach((l, i) => l.rest.lerpVectors(restOrig[i], restFold[i], fold));
    if (walk > 0.001) walkS += dt * 0.26 * walk; else walkS = 0;
    const speed = walk > 0.01 ? 0.26 / 0.8 : 0;
    adult.update(dt, speed);
    adult.parts.gaster.rotation.x = THREE.MathUtils.lerp(adult.parts.gaster.rotation.x, gasterRest + 0.5, fold);
    adult.parts.head.rotation.x = 0.35 + 0.55 * fold;
    adult.parts.antennae.forEach((an) => {
      an.scapeJ.rotation.x = THREE.MathUtils.lerp(an.scapeJ.rotation.x, -0.35, fold);
      an.scapeJ.rotation.z = THREE.MathUtils.lerp(an.scapeJ.rotation.z, -an.side * 0.35, fold);
      an.elbow.rotation.x = THREE.MathUtils.lerp(an.elbow.rotation.x, 2.5, fold);
    });
    adult.parts.mandibles.forEach((m) => { m.rotation.y = THREE.MathUtils.lerp(m.rotation.y, m.userData.side * 0.1, fold); });
    // walk-off path: a gentle arc out of frame towards camera-right
    const R = 2.2; const ang = walkS / R;
    tmp.set(R - Math.cos(ang) * R, 0, Math.sin(ang) * R);
    adultRoot.position.set(tmp.x * walk, floorH(tmp.x * walk, tmp.z * walk) + 0.06 * fold - 0.004, tmp.z * walk);
    adultRoot.rotation.y = ang;
    AU.uPale.value = pale;
    AU.uDissolve.value = 1 - pupaVis;
    adult.syncHairs();

    // ── nurses
    // A: wanders the chamber periphery carrying a cocoon
    {
      const a = t * 0.11; const tg = tmp2.set(Math.cos(a) * 2.25, 0, Math.sin(a) * 1.7 - 0.2);
      // give way to the newly emerged callow
      const dx = nA.pos.x - adultRoot.position.x, dz = nA.pos.z - adultRoot.position.z, dd = Math.hypot(dx, dz);
      if (adultRoot.visible && dd < 0.9) { tg.set(nA.pos.x + dx / dd * 0.8, 0, nA.pos.z + dz / dd * 0.8); }
      steerNurse(nA, tg, dt); placeAnt(nA, dt, 0.82);
    }
    // B: licking eggs (head bobs)
    { steerNurse(nB, nB.pos, dt, eggPile); placeAnt(nB, dt, 0.8); nB.ant.parts.head.rotation.x = 0.4 + 0.35 * Math.max(0, Math.sin(t * 1.7)); }
    // C: feeds the specimen larva during the larval stage
    const feeding = smooth(0.85, 1.0, p) * (1 - smooth(1.45, 1.6, p));
    larva.head.getWorldPosition(tmp);
    const fdir = tmp.clone().sub(larvaCenter.getWorldPosition(cTgt)); fdir.y = 0; fdir.normalize();
    const feedPos = tmp2.copy(tmp).addScaledVector(fdir, 0.34 + 0.05 * larvaSize); feedPos.y = 0;
    steerNurse(nC, feeding > 0.5 ? feedPos : nCIdle, dt, feeding > 0.5 ? tmp : new THREE.Vector3(0, 0, 0));
    placeAnt(nC, dt, 0.8);
    nC.ant.parts.head.rotation.x = 0.35 + 0.35 * feeding;
    // trophallaxis droplet between mouths
    const engaged = feeding > 0.5 && nC.speed < 0.05;
    droplet.visible = engaged;
    if (engaged) {
      nC.ant.parts.mandibles[0].getWorldPosition(cPos); nC.ant.parts.mandibles[1].getWorldPosition(cTgt); cPos.add(cTgt).multiplyScalar(0.5);
      droplet.position.lerpVectors(cPos, tmp, 0.45 + 0.1 * Math.sin(t * 2));
      droplet.scale.setScalar(0.8 + 0.35 * Math.sin(t * 4));
    }
    // background larvae wiggle (cheap: every other frame)
    bgLarvae.forEach((L, i) => { if ((Math.floor(t * 30) + i) % 2 === 0) L.update(t + L.phase, { wave: 0.6, breathe: 0.8, curl: 0.03 }); });

    // ── camera
    camFor(p, cPos, cTgt);
    cPos.x += Math.sin(t * 0.31) * 0.03 + mouse.x * 0.25 * cPos.length() * 0.15; cPos.y += Math.sin(t * 0.23) * 0.02 - mouse.y * 0.15 * cPos.length() * 0.15;
    camPos.lerp(cPos, Math.min(1, dt * 2.5)); camTgt.lerp(cTgt, Math.min(1, dt * 2.5));
    camera.position.copy(camPos); camera.lookAt(camTgt);
    if (api.debugCam) { camera.position.fromArray(api.debugCam[0]); camera.lookAt(new THREE.Vector3().fromArray(api.debugCam[1])); }
    // focus the tilt-shift band on the specimen (or the walking callow)
    tmp.copy(walk > 0.5 ? adultRoot.position : spec.position); tmp.y += 0.12; tmp.project(camera);
    const lu = post.lensPass.uniforms.uFocusY; lu.value += ((tmp.y * 0.5 + 0.5) - lu.value) * Math.min(1, dt * 4);
    post.lensPass.uniforms.uFocusWidth.value = THREE.MathUtils.lerp(0.09, 0.16, smooth(2.5, 3, p));

    shaftMat.uniforms.uTime.value = t; dustMat.uniforms.uTime.value = t;
    if (!skipRender) post.render(dt);
  }

  let raf = 0, running = false;
  function loop() { if (!running) return; tick(); raf = requestAnimationFrame(loop); }

  const ro = new ResizeObserver(() => {
    W = Math.max(1, stageEl.clientWidth); H = Math.max(1, stageEl.clientHeight);
    renderer.setSize(W, H, false); camera.aspect = W / H;
    camera.fov = W / H < 0.9 ? 44 : 30;
    if (W > 900) camera.setViewOffset(W, H, -W * 0.1, H * 0.06, W, H); else camera.setViewOffset(W, H, 0, -H * 0.1, W, H);
    camera.updateProjectionMatrix();
    post.setSize(W, H, renderer.getPixelRatio());
  });
  ro.observe(stageEl);

  const api = {
    start() { if (running) return; running = true; clock.start(); loop(); },
    stop() { running = false; cancelAnimationFrame(raf); clock.stop(); },
    dispose() { api.stop(); ro.disconnect(); post.dispose(); renderer.dispose(); ui.remove(); renderer.domElement.remove(); },
    setStage(p) { targetP = displayP = p; setPlaying(false); },
    settle(n = 60) { for (let i = 0; i < n; i++) tick(1 / 30, true); camPos.copy(camera.position); },
    camera, scene, debugCam: null,
  };
  tick(0.016, true);
  return api;
}
