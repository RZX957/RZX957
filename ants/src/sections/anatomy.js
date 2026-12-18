// ─────────────────────────────────────────────────────────────────────────────
//  02 · Anatomy & castes — a macro studio turntable with interactive hotspots,
//  caste/species morphs (dissolve), an X-ray organ view and a walk cycle.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createAnt, CASTES } from '../lib/antModel.js';
import { patchAntMaterials, buildWings, createComposer, createStageRenderer, crumbGeometry, softDotTexture, easeInOut, studioEnvironment, Ticker } from './antKit.js';
import './anatomy.css';

const CASTE_INFO = {
  worker: { name: 'Worker', text: 'Sterile females that do nearly everything: forage, dig, nurse and defend. Within one colony workers can vary a lot in size.' },
  soldier: { name: 'Soldier', text: 'Major workers whose oversized heads are packed with mandible muscle. They crack seeds, guard the entrances, and in some species plug the nest doorway with their own heads.' },
  queen: { name: 'Queen', text: 'The colony\'s egg-layer, shown here as a winged virgin before her mating flight. Afterwards she snaps off her wings and lives for decades on stored sperm.' },
  male: { name: 'Male', text: 'Born from unfertilised eggs. Males are winged, big-eyed and short-lived: their one job is the mating flight, and most die within days of it.' },
};
const SPECIES = [
  ['formica', 'Wood ant'], ['fire', 'Fire ant'], ['carpenter', 'Carpenter'], ['leafcutter', 'Leafcutter'], ['honeypot', 'Honeypot'],
];

const HOTSPOTS = [
  { id: 'mandibles', title: 'Mandibles', text: 'Jaws that open sideways, not up and down. The same pair cuts, digs, carries, fights and gently holds larvae.' },
  { id: 'eye', title: 'Compound eye', text: 'Made of many lenses (ommatidia), from hundreds in foragers to a handful or none in underground species. Desert ants navigate by the polarised pattern of the sky.' },
  { id: 'antenna', title: 'Antenna', text: 'A long scape, an elbow, then a whip of up to 11 segments (the funiculus). Antennae smell, taste and touch, and they read the colony\'s scent badge to tell nestmates from strangers.' },
  { id: 'head', title: 'Head', text: 'Holds the brain and the huge muscles that close the mandibles. In soldier castes it can grow wider than the rest of the body.' },
  { id: 'mesosoma', title: 'Mesosoma', text: 'The "thorax", fused with the first abdominal segment. It is almost solid muscle driving the six legs, and in queens it also carries the wing muscles.' },
  { id: 'petiole', title: 'Petiole', text: 'The narrow waist, one node in wood ants and two in fire ants. It lets the gaster swing forward to sting or spray acid.' },
  { id: 'gaster', title: 'Gaster', text: 'Holds the crop (the "social stomach"), the gut, the heart and the venom or acid glands. Its armour plates telescope apart as it fills.' },
  { id: 'leg', title: 'Leg', text: 'Coxa, trochanter, femur, tibia and a five-part tarsus ending in claws and a sticky pad. Walking ants use an alternating tripod: three feet always on the ground.' },
  { id: 'setae', title: 'Setae', text: 'Fine sensory hairs that feel touch, air currents and gravity. Some species use them to trap air or carry chemicals.' },
  { id: 'wings', title: 'Wings', text: 'Two pairs, hooked together in flight. They are used once, on the nuptial flight. Queens then break them off and you can still see the stubs.', alate: true },
];
const ORGANS = [
  { id: 'brain', title: 'Brain', color: 0xff6fb0, text: 'Roughly a quarter-million neurons. Its "mushroom bodies" handle learning, smell memory and route memory.' },
  { id: 'crop', title: 'Crop · social stomach', color: 0xffb340, text: 'Food stored here is not digested. It is shared mouth-to-mouth (trophallaxis), so the whole colony effectively has one stomach.' },
  { id: 'heart', title: 'Heart · dorsal vessel', color: 0xff4040, text: 'Ants have an open circulation: a tube along the back pumps colourless haemolymph forward toward the head.' },
  { id: 'nerve', title: 'Ventral nerve cord', color: 0xfff27a, text: 'A chain of ganglia runs along the belly from head to gaster, so legs and gaster can be controlled locally.' },
  { id: 'venom', title: 'Venom / acid gland', color: 0x7dffa8, text: 'Many ants sting. Formicines like this Formica can\'t: they spray formic acid from a nozzle called the acidopore.' },
];

export default async function mount(stageEl, ctx = {}) {
  const { renderer, pr } = createStageRenderer(stageEl, ctx);
  renderer.toneMappingExposure = 1.15;
  let W = stageEl.clientWidth, H = stageEl.clientHeight;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c0907);
  scene.fog = new THREE.Fog(0x0c0907, 7, 16);
  scene.environment = studioEnvironment(renderer);
  scene.environmentIntensity = 0.9;

  const camera = new THREE.PerspectiveCamera(26, W / H, 0.02, 60);
  camera.position.set(2.4, 1.15, 2.6);

  // backdrop: soft radial studio sweep
  const sweep = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { c1: { value: new THREE.Color(0x3a2616) }, c2: { value: new THREE.Color(0x060403) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 c1,c2; varying vec3 vP; void main(){ float k = smoothstep(-0.2, 0.6, vP.y*0.6 + 0.35 - abs(vP.x)*0.15); gl_FragColor = vec4(mix(c1, c2, k), 1.0); }',
  }));
  scene.add(sweep);

  // ── plinth: polished basalt disc with bevel, crumbs and sand grains ──
  const plinthR = 1.9;
  const plinthProfile = [
    new THREE.Vector2(0.0001, -0.7), new THREE.Vector2(plinthR * 0.97, -0.7), new THREE.Vector2(plinthR, -0.66),
    new THREE.Vector2(plinthR, -0.035), new THREE.Vector2(plinthR - 0.012, -0.008), new THREE.Vector2(plinthR - 0.035, 0), new THREE.Vector2(0.0001, 0),
  ];
  const stoneMat = new THREE.MeshPhysicalMaterial({ color: 0x110d0b, roughness: 0.78, metalness: 0, specularIntensity: 0.25, sheen: 0.4, sheenRoughness: 0.8, sheenColor: new THREE.Color(0x3a2a1e), envMapIntensity: 0.25 });
  const plinth = new THREE.Mesh(new THREE.LatheGeometry(plinthProfile, 128), stoneMat);
  plinth.receiveShadow = true; scene.add(plinth);
  // brass inlay ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(plinthR - 0.11, 0.006, 8, 200), new THREE.MeshStandardMaterial({ color: 0xc8904a, metalness: 1, roughness: 0.3 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.002; scene.add(ring);
  // tick marks around ring (scale bar feel)
  {
    const ticks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.004, 0.002, 0.05), ring.material, 72);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; const L = i % 6 === 0 ? 1.6 : 1; m.compose(new THREE.Vector3(Math.cos(a) * (plinthR - 0.18), 0.002, Math.sin(a) * (plinthR - 0.18)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -a + Math.PI / 2, 0)), new THREE.Vector3(1, 1, L)); ticks.setMatrixAt(i, m); }
    scene.add(ticks);
  }
  // soil crumbs and grains scattered near the rim
  {
    const crumbMat = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.95 });
    const n = 140; const crumbs = new THREE.InstancedMesh(crumbGeometry(11, 1), crumbMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = 0.9 + Math.pow(Math.random(), 0.6) * 0.85;
      const s = 0.006 + Math.pow(Math.random(), 6) * 0.045;
      q.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
      m.compose(new THREE.Vector3(Math.cos(a) * r, s * 0.25, Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
      crumbs.setMatrixAt(i, m); crumbs.setColorAt(i, c.setHSL(0.07, 0.35, 0.12 + Math.random() * 0.14));
    }
    crumbs.castShadow = true; crumbs.receiveShadow = true; scene.add(crumbs);
  }

  // ── lights: key, rim, fill + contact blob ──
  const key = new THREE.DirectionalLight(0xffe2c0, 3.2);
  key.position.set(2.0, 3.8, 1.6); key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048); key.shadow.camera.left = key.shadow.camera.bottom = -2; key.shadow.camera.right = key.shadow.camera.top = 2;
  key.shadow.camera.near = 0.5; key.shadow.camera.far = 10; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01; key.shadow.radius = 6;
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xffb066, 4.0); rim.position.set(1.5, 1.6, -3.2); scene.add(rim);
  const rim2 = new THREE.DirectionalLight(0x8fb6ff, 0.6); rim2.position.set(-2.5, 1.0, -2.0); scene.add(rim2);
  const fill = new THREE.HemisphereLight(0xc9d6ff, 0x2a1a10, 0.35); scene.add(fill);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softDotTexture(), color: 0x000000, transparent: true, opacity: 0.75, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.002; scene.add(blob);
  // warm glow behind the subject (fake light falloff on the sweep)
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDotTexture(), color: 0x8a5428, transparent: true, opacity: 0.55, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(9, 5, 1); halo.position.set(0, 1.2, -4.5); scene.add(halo);
  // drifting dust motes catching the key light
  const MOTES = 260; const moteGeo = new THREE.BufferGeometry(); const mp = new Float32Array(MOTES * 3); const mseed = new Float32Array(MOTES);
  for (let i = 0; i < MOTES; i++) { mp.set([(Math.random() - 0.5) * 6, Math.random() * 2.4, (Math.random() - 0.5) * 6], i * 3); mseed[i] = Math.random() * 100; }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(mp, 3)); moteGeo.setAttribute('seed', new THREE.BufferAttribute(mseed, 1));
  const moteMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uMap: { value: softDotTexture() }, uPR: { value: pr } },
    vertexShader: `attribute float seed; uniform float uTime, uPR; varying float vA;
      void main(){ vec3 p = position; p.x += sin(uTime*0.13 + seed)*0.25; p.y = mod(p.y + uTime*0.03 + seed*0.1, 2.4); p.z += cos(uTime*0.11 + seed*1.7)*0.25;
        vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
        float d = -mv.z; gl_PointSize = uPR * clamp(26.0 / d, 1.5, 30.0) * (0.6 + fract(seed)*0.8);
        vA = (0.25 + 0.75*fract(seed*7.3)) * smoothstep(0.0, 0.3, p.y) * smoothstep(2.4, 1.8, p.y) * (0.6 + 0.4*sin(uTime*1.3 + seed*5.0)); }`,
    fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * a * vA * 0.6, 1.0); }`,
  });
  const motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false; scene.add(motes);

  // ── controls ──
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.minDistance = 0.45; controls.maxDistance = 6.5; controls.maxPolarAngle = Math.PI * 0.49; controls.minPolarAngle = 0.15;
  controls.autoRotate = !ctx.reducedMotion; controls.autoRotateSpeed = 0.55;
  controls.enablePan = false; controls.zoomSpeed = 0.7; controls.rotateSpeed = 0.6;
  controls.target.set(0, 0.16, 0);
  // don't hijack page scrolling: wheel zooms only with ctrl/⌘ (trackpad pinch) or once the visitor has clicked into the stage
  renderer.domElement.style.touchAction = 'pan-y';
  controls.enableZoom = false;
  let engaged = false;
  stageEl.addEventListener('pointerdown', () => { engaged = true; ui.classList.add('engaged'); });
  stageEl.addEventListener('pointerleave', () => { engaged = false; ui.classList.remove('engaged'); });
  renderer.domElement.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey || engaged)) return;
    e.preventDefault();
    const off = camera.position.clone().sub(controls.target);
    const d = THREE.MathUtils.clamp(off.length() * (1 + Math.sign(e.deltaY) * Math.min(0.12, Math.abs(e.deltaY) * 0.0015)), controls.minDistance, controls.maxDistance);
    camera.position.copy(controls.target).addScaledVector(off.normalize(), d);
    flight = null; lastInteract = simT;
  }, { passive: false });
  let lastInteract = -1e9;
  controls.addEventListener('start', () => { lastInteract = simT; flight = null; });

  // ── post ──
  const post = createComposer(renderer, scene, camera, {
    lens: { uFisheye: 0.1, uZoom: 1.09, uCA: 0.4, uFocusY: 0.5, uFocusWidth: 0.16, uFocusFalloff: 0.32, uMaxBlur: 9, uGlass: 0.18, uVignette: 0.8, uGrain: 0.018, uWarm: 0.05 },
    bloom: { strength: 0.3, radius: 0.5, threshold: 1.1 },
  });
  post.setSize(W, H, pr);

  // ── DOM overlay ──
  const ui = document.createElement('div'); ui.className = 'anat-ui';
  ui.innerHTML = `
    <svg class="anat-leaders" aria-hidden="true"></svg>
    <div class="anat-pins"></div>
    <div class="hud anat-caste">
      <p class="hud-title"><span>Caste</span><span class="anat-caste-name">Worker</span></p>
      <div class="chips" data-group="caste">${Object.keys(CASTE_INFO).map((k) => `<button class="chip${k === 'worker' ? ' active' : ''}" data-v="${k}">${CASTE_INFO[k].name}</button>`).join('')}</div>
      <p class="anat-caption">${CASTE_INFO.worker.text}</p>
      <p class="hud-title anat-sp-title"><span>Species</span></p>
      <div class="chips" data-group="species">${SPECIES.map(([k, n]) => `<button class="chip${k === 'formica' ? ' active' : ''}" data-v="${k}">${n}</button>`).join('')}</div>
    </div>
    <div class="hud anat-tools">
      <button class="anat-toggle" data-t="xray" aria-pressed="false"><span class="sw"></span>X-ray</button>
      <button class="anat-toggle" data-t="walk" aria-pressed="false"><span class="sw"></span>Walk</button>
      <button class="anat-toggle" data-t="labels" aria-pressed="true"><span class="sw"></span>Labels</button>
    </div>
    <div class="anat-card hud" role="status" aria-live="polite"><p class="hud-title"><span class="t"></span><span class="k"></span></p><p class="b"></p></div>
    <p class="tip anat-tip"><span class="kbd">Drag</span> orbit · <span class="kbd">Click</span> then <span class="kbd">Scroll</span> to zoom · click a label to fly in</p>
    <button class="btn btn--ghost anat-back" hidden>← Back to full view</button>
  `;
  stageEl.appendChild(ui);
  const svg = ui.querySelector('.anat-leaders');
  const pinsEl = ui.querySelector('.anat-pins');
  const card = ui.querySelector('.anat-card');
  const backBtn = ui.querySelector('.anat-back');

  // ── ant management ──
  const state = { caste: 'worker', species: 'formica', xray: false, walk: false, labels: true };
  let current = null;        // { ant, U, organs, anchors, caste }
  const leaving = [];        // ants dissolving out
  const clock = new Ticker(); let simT = 0;

  function makeSpecimen(caste, species) {
    const ant = createAnt({ caste, palette: species, hairs: true, detail: ctx.quality === 'low' ? 0.6 : 1 });
    ant.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    buildWings(ant, caste);
    const U = patchAntMaterials(ant);
    U.uDissolve.value = 1;
    const organs = buildOrgans(ant);
    const anchors = buildAnchors(ant, caste);
    scene.add(ant.group);
    ant.update(0.016, 0);
    return { ant, U, organs, anchors, caste, appear: 0 };
  }

  function swapSpecimen() {
    if (current) { current.leaving = 0; leaving.push(current); }
    current = makeSpecimen(state.caste, state.species);
    current.ant.setXray(state.xray);
    current.U.uXray.value = state.xray ? 1 : 0;
    rebuildPins();
    frameDefault(true);
  }

  // ── organs (x-ray) ──
  function glowMat(color) {
    return new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.6), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false });
  }
  function buildOrgans(ant) {
    const P = ant.parts; const group = { list: [], mats: [] };
    const add = (parent, mesh, organId) => { mesh.renderOrder = 10; mesh.userData.organ = organId; parent.add(mesh); group.list.push(mesh); group.mats.push(mesh.material); return mesh; };
    // head metrics
    const headMesh = P.head.children[0]; headMesh.geometry.computeBoundingBox();
    const hb = headMesh.geometry.boundingBox; const hr = (hb.max.x - hb.min.x) / 2;
    // brain: paired lobes + mushroom-body caps
    const bm = glowMat(0xff6fb0);
    for (const s of [-1, 1]) {
      const g = new THREE.SphereGeometry(hr * 0.32, 24, 16); g.scale(1, 0.75, 0.9);
      add(P.head, new THREE.Mesh(g, bm), 'brain').position.set(s * hr * 0.25, hr * 0.12, -hr * 0.12);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(hr * 0.13, 16, 12), bm); cap.position.set(s * hr * 0.2, hr * 0.32, -hr * 0.05); add(P.head, cap, 'brain');
    }
    // gaster metrics (gPivot local: gaster spans z ∈ [-gLen, 0])
    const gMesh = P.gaster.children[0]; gMesh.geometry.computeBoundingBox();
    const gb = gMesh.geometry.boundingBox; const gLen = gb.max.z - gb.min.z; const gR = (gb.max.x - gb.min.x) / 2;
    // crop (social stomach): big amber balloon in front half
    const cropG = new THREE.SphereGeometry(gR * 0.5, 32, 20); cropG.scale(1, 0.85, 1.35);
    add(P.gaster, new THREE.Mesh(cropG, glowMat(0xffb340)), 'crop').position.set(0, -gR * 0.05, -gLen * 0.36);
    // proventriculus + midgut + hindgut (part of crop/digestive system)
    const gutCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -gR * 0.05, -gLen * 0.55), new THREE.Vector3(gR * 0.25, -gR * 0.2, -gLen * 0.65),
      new THREE.Vector3(-gR * 0.2, -gR * 0.25, -gLen * 0.78), new THREE.Vector3(0, -gR * 0.1, -gLen * 0.9),
    ]);
    add(P.gaster, new THREE.Mesh(new THREE.TubeGeometry(gutCurve, 40, gR * 0.09, 10), glowMat(0xd08a30)), 'crop');
    // venom/acid gland + reservoir + acidopore at the tip
    const vm = glowMat(0x7dffa8);
    const res = new THREE.SphereGeometry(gR * 0.22, 20, 14); res.scale(1, 0.9, 1.3);
    add(P.gaster, new THREE.Mesh(res, vm), 'venom').position.set(0, -gR * 0.25, -gLen * 0.8);
    for (const s of [-1, 1]) {
      const tub = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -gR * 0.25, -gLen * 0.8), new THREE.Vector3(s * gR * 0.35, -gR * 0.1, -gLen * 0.68), new THREE.Vector3(s * gR * 0.2, gR * 0.15, -gLen * 0.6), new THREE.Vector3(s * gR * 0.45, gR * 0.05, -gLen * 0.5)]);
      add(P.gaster, new THREE.Mesh(new THREE.TubeGeometry(tub, 30, gR * 0.025, 6), vm), 'venom');
    }
    const sting = new THREE.ConeGeometry(gR * 0.06, gLen * 0.12, 10); sting.rotateX(-Math.PI / 2);
    add(P.gaster, new THREE.Mesh(sting, vm), 'venom').position.set(0, -gR * 0.25, -gLen * 0.97);
    // heart: dorsal vessel through gaster (with ostia bulges) + aorta through body to head
    const hm = glowMat(0xff4040);
    const dv = new THREE.CatmullRomCurve3([new THREE.Vector3(0, gR * 0.7, -gLen * 0.85), new THREE.Vector3(0, gR * 0.82, -gLen * 0.5), new THREE.Vector3(0, gR * 0.6, -gLen * 0.1), new THREE.Vector3(0, gR * 0.25, 0.02)]);
    const heart = add(P.gaster, new THREE.Mesh(new THREE.TubeGeometry(dv, 60, gR * 0.045, 8), hm), 'heart');
    heart.userData.pulse = true;
    for (let i = 0; i < 5; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(gR * 0.07, 12, 8), hm); b.position.copy(dv.getPoint(0.1 + i * 0.16)); b.userData.pulse = true; add(P.gaster, b, 'heart'); }
    // body-space curves (aorta + nerve cord) computed in world → body local
    ant.group.updateMatrixWorld(true);
    const toBody = (obj, v) => P.body.worldToLocal(obj.localToWorld(v.clone()));
    const meso = P.mesosoma; meso.geometry.computeBoundingBox(); const mb = meso.geometry.boundingBox;
    const aorta = new THREE.CatmullRomCurve3([
      toBody(P.gaster, new THREE.Vector3(0, gR * 0.25, 0.02)),
      toBody(meso, new THREE.Vector3(0, mb.max.y * 0.5, mb.min.z + 0.02)),
      toBody(meso, new THREE.Vector3(0, mb.max.y * 0.55, (mb.min.z + mb.max.z) / 2)),
      toBody(meso, new THREE.Vector3(0, mb.max.y * 0.4, mb.max.z - 0.01)),
      toBody(P.head, new THREE.Vector3(0, hr * 0.05, -hr * 0.2)),
    ]);
    add(P.body, new THREE.Mesh(new THREE.TubeGeometry(aorta, 60, gR * 0.03, 8), hm), 'heart');
    // ventral nerve cord with ganglia
    const nm = glowMat(0xfff27a);
    const nc = new THREE.CatmullRomCurve3([
      toBody(P.head, new THREE.Vector3(0, -hr * 0.1, -hr * 0.0)),
      toBody(meso, new THREE.Vector3(0, mb.min.y * 0.55, mb.max.z - 0.02)),
      toBody(meso, new THREE.Vector3(0, mb.min.y * 0.6, (mb.min.z + mb.max.z) / 2)),
      toBody(meso, new THREE.Vector3(0, mb.min.y * 0.5, mb.min.z + 0.02)),
      toBody(P.gaster, new THREE.Vector3(0, -gR * 0.55, -gLen * 0.2)),
      toBody(P.gaster, new THREE.Vector3(0, -gR * 0.55, -gLen * 0.6)),
    ]);
    add(P.body, new THREE.Mesh(new THREE.TubeGeometry(nc, 80, gR * 0.022, 6), nm), 'nerve');
    for (const t of [0.0, 0.22, 0.36, 0.5, 0.68, 0.82, 0.95]) { const gg = new THREE.Mesh(new THREE.SphereGeometry(gR * 0.065, 12, 8), nm); gg.position.copy(nc.getPoint(t)); add(P.body, gg, 'nerve'); }
    // organ label anchors
    group.anchors = {
      brain: { obj: P.head, local: new THREE.Vector3(0, hr * 0.3, -hr * 0.1) },
      crop: { obj: P.gaster, local: new THREE.Vector3(0, gR * 0.2, -gLen * 0.36) },
      heart: { obj: P.gaster, local: new THREE.Vector3(0, gR * 0.8, -gLen * 0.62) },
      nerve: { obj: meso, local: new THREE.Vector3(0, mb.min.y * 0.6, (mb.min.z + mb.max.z) / 2) },
      venom: { obj: P.gaster, local: new THREE.Vector3(0, -gR * 0.25, -gLen * 0.86) },
    };
    group.list.forEach((m) => { m.visible = false; });
    return group;
  }

  // ── anatomical anchors ──
  function buildAnchors(ant, caste) {
    const P = ant.parts;
    const center = (mesh) => { mesh.geometry.computeBoundingSphere(); return mesh.geometry.boundingSphere.center.clone(); };
    const headMesh = P.head.children[0]; headMesh.geometry.computeBoundingBox(); const hb = headMesh.geometry.boundingBox;
    const eye = P.head.children.filter((c) => c.isMesh && c.material === ant.materials.eye).sort((a, b) => b.position.x - a.position.x)[0];
    const mand = P.mandibles[1].children[0];
    const gMesh = P.gaster.children[0]; gMesh.geometry.computeBoundingBox(); const gb = gMesh.geometry.boundingBox; const gR = (gb.max.x - gb.min.x) / 2; const gLen = gb.max.z - gb.min.z;
    const meso = P.mesosoma; meso.geometry.computeBoundingBox(); const mb = meso.geometry.boundingBox;
    const leg = P.legs.find((l) => l.id === 'R1');
    const a = {
      mandibles: { obj: mand, local: () => center(mand) },
      eye: { obj: eye, local: () => new THREE.Vector3(0.6 * eye.geometry.parameters.radius, 0, 0), pick: () => {
        const eyes = P.head.children.filter((c) => c.isMesh && c.material === ant.materials.eye && Math.abs(c.position.x) > 0.01);
        return eyes.sort((x, y) => x.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position) - y.getWorldPosition(new THREE.Vector3()).distanceTo(camera.position))[0];
      } },
      antenna: { obj: P.antennae[1].elbow, local: () => new THREE.Vector3() },
      head: { obj: P.head, local: () => new THREE.Vector3(0, hb.max.y * 0.95, -hb.max.z * 0.2) },
      mesosoma: { obj: meso, local: () => new THREE.Vector3(0, mb.max.y * 0.9, mb.min.z + (mb.max.z - mb.min.z) * 0.7) },
      petiole: { obj: P.petiole.children[1], local: () => new THREE.Vector3(0, 0.035, 0) },
      gaster: { obj: P.gaster, local: () => new THREE.Vector3(gR * 0.55, gR * 0.4, -gLen * 0.55) },
      leg: { obj: leg.knee, local: () => new THREE.Vector3() },
      setae: { obj: P.gaster, local: () => new THREE.Vector3(-gR * 0.3, gR * 0.85, -gLen * 0.72) },
    };
    if (ant.kitWings?.length) a.wings = { obj: ant.kitWings[0].children[0].children[0], local: () => new THREE.Vector3(0.5, 0, 0) };
    return a;
  }

  // ── pins ──
  let pins = [];
  function rebuildPins() {
    pinsEl.innerHTML = ''; pins = [];
    const list = state.xray ? ORGANS : HOTSPOTS.filter((h) => !h.alate || (current.caste === 'queen' || current.caste === 'male'));
    list.forEach((h, i) => {
      const el = document.createElement('button');
      el.className = 'anat-pin' + (state.xray ? ' is-organ' : '');
      el.type = 'button';
      el.innerHTML = `<span class="dot" ${h.color ? `style="--c:#${new THREE.Color(h.color).getHexString()}"` : ''}></span><span class="lbl"><i>${String(i + 1).padStart(2, '0')}</i><b>${h.title}</b></span>`;
      el.addEventListener('pointerenter', () => showCard(h));
      el.addEventListener('pointerleave', () => { if (focusId !== h.id) hideCard(); });
      el.addEventListener('focus', () => showCard(h));
      el.addEventListener('click', (e) => { e.stopPropagation(); focusOn(h); });
      pinsEl.appendChild(el);
      const anchor = state.xray ? current.organs.anchors[h.id] : current.anchors[h.id];
      pins.push({ h, el, anchor, vis: 0, screen: new THREE.Vector2(), labelPos: new THREE.Vector2(), occluded: false });
    });
    svg.innerHTML = pins.map(() => '<line/><circle r="2.2"/>').join('');
  }
  function showCard(h) {
    card.querySelector('.t').textContent = h.title;
    card.querySelector('.k').textContent = state.xray ? 'Internal' : CASTE_INFO[state.caste].name;
    card.querySelector('.b').textContent = h.text;
    card.classList.add('show');
  }
  function hideCard() { if (!focusId) card.classList.remove('show'); }

  // ── camera flights ──
  let flight = null; let focusId = null;
  const defaultFrame = () => {
    const sc = CASTES[state.caste].scale;
    return { target: new THREE.Vector3(0, 0.15 * sc, -0.08 * sc), dist: (W / H < 0.9 ? 4.2 : 3.2) * sc };
  };
  function flyTo(target, dist, dirOverride) {
    const dir = dirOverride || camera.position.clone().sub(controls.target).normalize();
    flight = { t: 0, dur: 1.4, fromT: controls.target.clone(), toT: target.clone(), fromP: camera.position.clone(), toP: target.clone().addScaledVector(dir, dist) };
  }
  function frameDefault(soft) {
    const f = defaultFrame();
    const dir = camera.position.clone().sub(controls.target).normalize();
    if (dir.y < 0.25) { dir.y = 0.35; dir.normalize(); }
    flyTo(f.target, f.dist, dir);
    if (soft) flight.dur = 1.8;
  }
  const _w = new THREE.Vector3();
  function anchorWorld(an, out = _w) {
    if (an.pick && !focusId) an.obj = an.pick();
    const l = typeof an.local === 'function' ? an.local() : an.local;
    const v = an.obj.localToWorld(out.copy(l));
    if (an.pick) { const sgn = Math.sign(an.obj.position.x) || 1; v.copy(an.obj.localToWorld(out.set(sgn * Math.abs(l.x), l.y, l.z))); }
    return v;
  }
  function focusOn(h) {
    const pin = pins.find((p) => p.h.id === h.id); if (!pin) return;
    focusId = h.id; showCard(h); card.classList.add('pinned');
    const wp = anchorWorld(pin.anchor, new THREE.Vector3());
    const sc = CASTES[state.caste].scale;
    const dist = (h.id === 'gaster' || h.id === 'mesosoma' || h.id === 'wings' || h.id === 'crop' || h.id === 'heart' || h.id === 'nerve' ? 1.15 : 0.75) * sc;
    // approach from the side the part faces: blend current view dir with the part's outward normal
    const bodyC = current.ant.parts.mesosoma.getWorldPosition(new THREE.Vector3());
    const out = wp.clone().sub(bodyC); out.y = Math.max(out.y, 0) + 0.25 * out.length(); out.normalize();
    const cur = camera.position.clone().sub(controls.target).normalize();
    const dir = cur.multiplyScalar(0.35).add(out.multiplyScalar(0.65)).normalize();
    if (dir.y < 0.2) { dir.y = 0.2; dir.normalize(); }
    flyTo(wp, dist, dir);
    controls.autoRotate = false; backBtn.hidden = false;
    pins.forEach((p) => p.el.classList.toggle('is-focus', p.h.id === h.id));
  }
  function unfocus() {
    if (!focusId) return;
    focusId = null; card.classList.remove('pinned', 'show'); backBtn.hidden = true;
    pins.forEach((p) => p.el.classList.remove('is-focus'));
    frameDefault(); controls.autoRotate = !ctx.reducedMotion;
  }
  backBtn.addEventListener('click', unfocus);

  // click empty space → return; click on ant → nearest anchor
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2(); let downAt = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { downAt = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray.intersectObject(current.ant.group, true).filter((h) => h.object.isMesh && !h.object.userData.organ);
    if (!hits.length) { unfocus(); return; }
    let best = null, bd = 1e9;
    for (const p of pins) { const d = anchorWorld(p.anchor).distanceTo(hits[0].point); if (d < bd) { bd = d; best = p; } }
    if (best) focusOn(best.h);
  });

  // ── UI wiring ──
  ui.querySelectorAll('[data-group]').forEach((grp) => grp.addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    grp.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === b));
    if (grp.dataset.group === 'caste') {
      state.caste = b.dataset.v;
      ui.querySelector('.anat-caste-name').textContent = CASTE_INFO[state.caste].name;
      const cap = ui.querySelector('.anat-caption'); cap.classList.remove('in'); void cap.offsetWidth; cap.textContent = CASTE_INFO[state.caste].text; cap.classList.add('in');
    } else state.species = b.dataset.v;
    focusId = null; card.classList.remove('pinned', 'show'); backBtn.hidden = true;
    swapSpecimen();
  }));
  ui.querySelectorAll('.anat-toggle').forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.t; state[t] = !state[t]; b.setAttribute('aria-pressed', String(state[t]));
    if (t === 'xray') { current.ant.setXray(state.xray); focusId = null; card.classList.remove('pinned', 'show'); backBtn.hidden = true; rebuildPins(); if (!state.xray) frameDefault(); }
    if (t === 'labels') ui.classList.toggle('no-labels', !state.labels);
  }));

  // ── per-frame ──
  const tmpV = new THREE.Vector3(), camDir = new THREE.Vector3();
  let frameCount = 0; let walkSpeed = 0; let lastDt = 0.016;
  let hudRects = [];
  function measureHud() { const sr = stageEl.getBoundingClientRect(); hudRects = [...ui.querySelectorAll('.anat-caste, .anat-tools')].map((el) => { const r = el.getBoundingClientRect(); return { left: r.left - sr.left, right: r.right - sr.left, top: r.top - sr.top, bottom: r.bottom - sr.top }; }); }
  function updatePins() {
    if (frameCount % 30 === 1) measureHud();
    const rect = { w: W, h: H };
    // projected ant centre for radial label offsets
    const cen = defaultFrame().target.clone().project(camera);
    const cx = (cen.x * 0.5 + 0.5) * rect.w, cy = (-cen.y * 0.5 + 0.5) * rect.h;
    const doOcc = frameCount % 3 === 0;
    const lines = svg.children;
    const solids = [];
    if (doOcc && !state.xray) current.ant.group.traverse((o) => { if (o.isMesh && !o.userData.organ && !o.material.transparent) solids.push(o); });
    camera.getWorldDirection(camDir);
    pins.forEach((p, i) => {
      const wp = anchorWorld(p.anchor, tmpV);
      const dist = wp.distanceTo(camera.position);
      if (doOcc && !state.xray) {
        ray.set(camera.position, wp.clone().sub(camera.position).normalize()); ray.far = dist - 0.015;
        const sc0 = CASTES[state.caste].scale; ray.far = dist - 0.05 * sc0; p.occluded = ray.far > 0 && ray.intersectObjects(solids, false).length > 0;
      }
      if (state.xray) p.occluded = false;
      const v = wp.clone().project(camera);
      const behind = v.z > 1;
      const sx = (v.x * 0.5 + 0.5) * rect.w, sy = (-v.y * 0.5 + 0.5) * rect.h;
      p.screen.set(sx, sy);
      let dx = sx - cx, dy = sy - cy; const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      const off = Math.min(90, 40 + len * 0.25);
      p.labelPos.set(sx + dx * off, sy + dy * off - 6);
      const underHud = hudRects.some((r) => p.labelPos.x > r.left - 20 && p.labelPos.x < r.right + 20 && p.labelPos.y > r.top - 14 && p.labelPos.y < r.bottom + 14);
      const want = (!behind && !p.occluded && !underHud && state.labels && current.appear > 0.9 && (!focusId || focusId === p.h.id)) ? 1 : 0;
      p.vis += (want - p.vis) * Math.min(1, lastDt * 9);
      const el = p.el;
      const lw = p.lw || (p.lw = el.offsetWidth || 120);
      if (dx >= 0) p.labelPos.x = Math.min(p.labelPos.x, rect.w - lw - 12); else p.labelPos.x = Math.max(p.labelPos.x, lw + 12);
      p.labelPos.y = Math.min(rect.h - 20, Math.max(20, p.labelPos.y));
      p.side = dx < 0 ? -1 : 1; p.dx = dx;
      el.classList.toggle('left', dx < 0);
      el.style.opacity = p.vis.toFixed(3);
      el.style.pointerEvents = p.vis > 0.5 ? 'auto' : 'none';
    });
    // de-overlap labels on each side (vertical relaxation)
    for (const side of [-1, 1]) {
      const col = pins.filter((p) => p.side === side && p.vis > 0.05).sort((a, b) => a.labelPos.y - b.labelPos.y);
      for (let it = 0; it < 3; it++) for (let k = 1; k < col.length; k++) {
        const a = col[k - 1], b = col[k]; const gap = 30 - (b.labelPos.y - a.labelPos.y);
        if (gap > 0 && Math.abs(a.labelPos.x - b.labelPos.x) < 220) { a.labelPos.y -= gap / 2; b.labelPos.y += gap / 2; }
      }
    }
    pins.forEach((p, i) => {
      const el = p.el; const sx = p.screen.x, sy = p.screen.y; const dx = p.dx;
      el.style.transform = `translate(${p.labelPos.x}px, ${p.labelPos.y}px) translate(${dx < 0 ? '-100%' : '0'}, -50%)`;
      const ln = lines[i * 2], c = lines[i * 2 + 1];
      if (ln) { ln.setAttribute('x1', sx); ln.setAttribute('y1', sy); ln.setAttribute('x2', p.labelPos.x); ln.setAttribute('y2', p.labelPos.y + 6); ln.style.opacity = p.vis * 0.7; c.setAttribute('cx', sx); c.setAttribute('cy', sy); c.style.opacity = p.vis; }
      if (focusId === p.h.id) {
        const fy = 1 - sy / rect.h; const lu = post.lensPass.uniforms.uFocusY; lu.value += (fy - lu.value) * Math.min(1, lastDt * 5);
        card.style.setProperty('--x', `${Math.min(rect.w - 330, Math.max(16, p.labelPos.x + (dx < 0 ? -320 : 20)))}px`);
        card.style.setProperty('--y', `${Math.min(rect.h - 170, Math.max(70, p.labelPos.y + 24))}px`);
      }
    });
  }

  let raf = 0; let running = false;
  function tick(forceDt, skipRender) {
    const rdt = clock.getDelta(); const dt = forceDt ?? Math.min(0.05, rdt); lastDt = dt; simT += dt; const t = simT; frameCount++;
    // flights
    if (flight) {
      flight.t += dt / flight.dur; const k = easeInOut(Math.min(1, flight.t));
      controls.target.lerpVectors(flight.fromT, flight.toT, k);
      camera.position.lerpVectors(flight.fromP, flight.toP, k);
      if (flight.t >= 1) flight = null;
    }
    if (!focusId && !ctx.reducedMotion && t - lastInteract > 6) controls.autoRotate = true;
    else if (t - lastInteract <= 6) controls.autoRotate = false;
    controls.update();
    if (!focusId) { const lu = post.lensPass.uniforms.uFocusY; lu.value += (0.48 - lu.value) * 0.05; }
    // specimen life
    walkSpeed += ((state.walk ? 0.32 : 0) - walkSpeed) * Math.min(1, dt * 3);
    const all = [current, ...leaving];
    for (const s of all) {
      s.ant.update(dt, walkSpeed);
      s.ant.kitWings?.forEach((w, i) => { w.rotation.z = Math.sin(t * 9 + i) * 0.006; });
    }
    current.appear = Math.min(1, current.appear + dt / 0.9);
    current.U.uDissolve.value = 1 - easeInOut(Math.min(1, Math.max(0, current.appear * 1.15 - 0.15)));
    for (let i = leaving.length - 1; i >= 0; i--) {
      const s = leaving[i]; s.leaving += dt / 0.75; s.U.uDissolve.value = easeInOut(Math.min(1, s.leaving));
      s.ant.syncHairs();
      if (s.leaving >= 1) { scene.remove(s.ant.group); s.ant.dispose(); s.organs.mats.forEach((m) => m.dispose()); leaving.splice(i, 1); }
    }
    // x-ray blend
    const xr = current.U.uXray; xr.value += ((state.xray ? 1 : 0) - xr.value) * Math.min(1, dt * 4);
    current.ant.syncHairs();
    const pulse = 0.65 + 0.35 * Math.pow(Math.max(0, Math.sin(t * 5.2)), 6);
    current.organs.list.forEach((m) => { m.visible = xr.value > 0.02; m.material.opacity = xr.value * (m.userData.pulse ? pulse : 0.8) * (1 - current.U.uDissolve.value); });
    // contact blob follows specimen size
    const sc = CASTES[state.caste].scale; blob.scale.set(0.9 * sc, 1.6 * sc, 1); blob.position.z = -0.05 * sc;
    blob.material.opacity = 0.55 * (1 - current.U.uDissolve.value * 0.6);
    moteMat.uniforms.uTime.value = t;
    // bloom bump in xray
    post.bloomPass.strength = 0.3 + xr.value * 0.5; post.bloomPass.threshold = 1.1 - xr.value * 0.5;
    updatePins();
    if (!skipRender) post.render(dt);
  }
  function loop() { if (!running) return; tick(); raf = requestAnimationFrame(loop); }

  const ro = new ResizeObserver(() => {
    W = Math.max(1, stageEl.clientWidth); H = Math.max(1, stageEl.clientHeight);
    renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    camera.fov = W / H < 0.9 ? 38 : 26;
    if (W > 900) camera.setViewOffset(W, H, -W * 0.09, H * 0.03, W, H); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    post.setSize(W, H, renderer.getPixelRatio());
  });
  ro.observe(stageEl);

  // initial
  current = makeSpecimen(state.caste, state.species);
  rebuildPins();
  { const f = defaultFrame(); controls.target.copy(f.target); camera.position.copy(f.target).add(new THREE.Vector3(-0.7, 0.36, 0.62).normalize().multiplyScalar(f.dist)); }
  current.appear = 0.6;

  // test hooks
  const api = {
    start() { if (running) return; running = true; clock.start(); loop(); },
    stop() { running = false; cancelAnimationFrame(raf); clock.stop(); },
    dispose() { api.stop(); ro.disconnect(); controls.dispose(); post.dispose(); renderer.dispose(); ui.remove(); renderer.domElement.remove(); },
    // debug / screenshot hooks
    setCaste(c) { ui.querySelector(`[data-group=caste] [data-v=${c}]`)?.click(); },
    setSpecies(s) { ui.querySelector(`[data-group=species] [data-v=${s}]`)?.click(); },
    toggle(t) { ui.querySelector(`[data-t=${t}]`)?.click(); },
    focus(id) { const p = pins.find((q) => q.h.id === id); if (p) focusOn(p.h); },
    settle(n = 120) { for (let i = 0; i < n; i++) tick(1 / 30, true); },
    camera, controls, post, scene,
  };
  return api;
}
