// FORGE — the blacksmith's station. Heat a bar in a coal forge, draw it out / taper /
// bend / twist / fold on the anvil, quench (water, brine, oil), wire-brush the scale,
// temper while watching the oxide colours run, etch pattern-welded steel.
import * as THREE from 'three';
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
import { METALS, forgeState } from '../core/metals.js';
import { createHotMetalMaterial, NOISE_GLSL } from '../core/hotmetal.js';
import { blackbody, blackbodyChroma, heatName, BLACKBODY_GLSL } from '../core/blackbody.js';
import { ForgedBar, flowStress, QUENCH } from '../sim/forge-bar.js';
import { tempColorCss } from '../ui/hud.js';

const ANVIL_TOP = 0.80;
const FACE = { x0: -0.19, x1: 0.23, z: 0.15, w: 0.11 };
const FIRE = new THREE.Vector3(-1.25, 0.86, -0.32);
const TANKS = { water: new THREE.Vector3(1.02, 0, -0.12), oil: new THREE.Vector3(0.98, 0, 0.42), brine: new THREE.Vector3(1.02, 0, -0.12) };
const WATER_Y = 0.56;

// target profiles: u = 0 at the tip .. 1 at the handle. Returns [thickness a, width b] in m (null = free)
const TARGETS = {
  flat: { label: 'Flat bar 8 mm', fn: (u) => (u < 0.82 ? [0.008, null] : [null, null]) },
  taper: { label: 'Square taper to a point', fn: (u) => (u < 0.45 ? [0.003 + 0.017 * u / 0.45, 0.003 + 0.017 * u / 0.45] : [0.02, 0.02]) },
  twist: { label: 'Decorative twist (≥ 1 turn)', fn: () => [0.02, 0.02], twist: Math.PI * 2 },
  blade: { label: 'Blade: 4 mm spine, 30 mm wide', fn: (u) => (u < 0.08 ? [0.0025, 0.018] : u < 0.7 ? [0.004, 0.03] : [null, null]) },
};

export class ForgeStation extends Station {
  constructor(ctx) {
    super(ctx, { id: 'forge', name: 'Forge', x: STATIONS_X.forge, icon: '🔨' });
    this.metalId = 'mild';
    this.tool = 'face';
    this.roll = 0; this.rollVis = 0;
    this.pose = 'anvil';
    this.slide = 0;
    this.fireT = 1150; this.bellows = 0; this.bellowsHeld = false;
    this.quenchMedium = 'water';
    this.charge = 0; this.charging = false; this.swing = -1; this.cooldown = 0;
    this.targetId = null;
    this.twisting = false;
    this.etch = 0; this.etchTarget = 0;
    this.combo = 0;
    this.hoverStation = -1;
    this._tmp = new THREE.Vector3(); this._tmp2 = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
  }

  // =============================================================== build props
  build() {
    const g = this.group;
    const steel = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.2, 0.2, 0.21), metalness: 1, roughness: 0.48, clearcoat: 0.0 });
    const steelFace = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.5, 0.51, 0.52), metalness: 1, roughness: 0.27 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.85 });

    // ---- anvil (London pattern): body extruded from its front profile, cone horn, heel, hardy hole
    // top block (face + heel) from the SIDE profile so the silhouette reads as an anvil
    const side = new THREE.Shape();
    const sp = [[FACE.x1, 0], [FACE.x1, -0.07], [FACE.x1 - 0.06, -0.09], [0.13, -0.1], [-0.12, -0.1], [FACE.x0 + 0.01, -0.075], [FACE.x0, -0.035], [FACE.x0, 0]];
    side.moveTo(sp[0][0], sp[0][1]); for (const p of sp.slice(1)) side.lineTo(p[0], p[1]);
    const topGeo = new THREE.ExtrudeGeometry(side, { depth: FACE.w, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
    topGeo.translate(0, ANVIL_TOP - 0.004, FACE.z - FACE.w / 2);
    const topBlock = new THREE.Mesh(topGeo, steel); topBlock.castShadow = topBlock.receiveShadow = true; g.add(topBlock);
    // waist + feet: lofted chamfered-rectangle sections, tapering in both views
    const loft = (levels, cx, cz) => {
      const ring = 8, pos = [], idx = [];
      for (const [y, hx, hz, ch] of levels) {
        const c = ch ?? 0.25;
        const pts = [[hx, hz * (1 - c)], [hx * (1 - c), hz], [-hx * (1 - c), hz], [-hx, hz * (1 - c)], [-hx, -hz * (1 - c)], [-hx * (1 - c), -hz], [hx * (1 - c), -hz], [hx, -hz * (1 - c)]];
        for (const [px, pz] of pts) pos.push(cx + px, y, cz + pz);
      }
      for (let l = 0; l < levels.length - 1; l++) for (let k = 0; k < ring; k++) {
        const a0 = l * ring + k, a1 = l * ring + (k + 1) % ring, b0 = a0 + ring, b1 = a1 + ring;
        idx.push(a0, a1, b0, a1, b1, b0);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
      const ng = geo.toNonIndexed(); ng.computeVertexNormals();
      return ng;
    };
    const waistGeo = loft([[0.42, 0.21, 0.15, 0.2], [0.455, 0.2, 0.14, 0.2], [0.49, 0.15, 0.1], [0.56, 0.1, 0.055], [0.64, 0.1, 0.05], [0.7, 0.17, 0.055], [ANVIL_TOP - 0.09, 0.19, FACE.w / 2]], 0.02, FACE.z);
    const anvil = new THREE.Mesh(waistGeo, steel); anvil.castShadow = anvil.receiveShadow = true; g.add(anvil);
    const face = new THREE.Mesh(new THREE.BoxGeometry(FACE.x1 - FACE.x0, 0.012, FACE.w), steelFace);
    face.position.set((FACE.x0 + FACE.x1) / 2, ANVIL_TOP - 0.006, FACE.z); face.receiveShadow = true; g.add(face);
    const hornGeo = new THREE.ConeGeometry(0.052, 0.26, 32, 1); hornGeo.rotateZ(Math.PI / 2); hornGeo.translate(-0.13, 0, 0); hornGeo.scale(1, 1.05, 0.85);
    const horn = new THREE.Mesh(hornGeo, steel); horn.position.set(FACE.x0 + 0.01, ANVIL_TOP - 0.048, FACE.z); horn.rotation.z = 0.08; horn.castShadow = true; g.add(horn);
    const hardy = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.002, 0.022), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    hardy.position.set(0.19, ANVIL_TOP + 0.0005, FACE.z); g.add(hardy);
    const pritchel = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.002, 12), new THREE.MeshBasicMaterial({ color: 0x050505 }));
    pritchel.position.set(0.15, ANVIL_TOP + 0.0005, FACE.z); g.add(pritchel);
    // stump with iron bands
    const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.42, 28), wood);
    stump.position.set(0.02, 0.21, FACE.z); stump.castShadow = stump.receiveShadow = true; g.add(stump);
    for (const y of [0.08, 0.34]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.008, 6, 40), steel);
      band.rotation.x = Math.PI / 2; band.position.set(0.02, y, FACE.z); g.add(band);
    }
    this.anvilBox = { min: new THREE.Vector3(FACE.x0 - 0.3, 0, FACE.z - 0.13), max: new THREE.Vector3(FACE.x1, ANVIL_TOP, FACE.z + 0.13) };

    // ---- coal forge: brick hearth, firepot, hood + chimney, bellows
    const brick = new THREE.MeshStandardMaterial({ color: 0x5a2e22, roughness: 0.95 });
    const hearth = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.78, 0.8), brick);
    hearth.position.set(FIRE.x, 0.39, FIRE.z); hearth.castShadow = hearth.receiveShadow = true; g.add(hearth);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.04, 0.84), new THREE.MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.7, roughness: 0.6 }));
    rim.position.set(FIRE.x, 0.79, FIRE.z); g.add(rim);
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.5, 0.5, 4, 1, true), new THREE.MeshStandardMaterial({ color: 0x202020, metalness: 0.8, roughness: 0.55, side: THREE.DoubleSide }));
    hood.rotation.y = Math.PI / 4; hood.position.set(FIRE.x, 1.75, FIRE.z - 0.05); g.add(hood);
    const flue = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.6, 20), hood.material);
    flue.position.set(FIRE.x, 3.8, FIRE.z - 0.05); g.add(flue);
    // coal bed: instanced lumps with per-instance heat -> blackbody glow
    const lumpGeo = new THREE.DodecahedronGeometry(0.028, 0);
    const lumpMat = new THREE.MeshStandardMaterial({ color: 0x151312, roughness: 0.9 });
    const nLumps = 260;
    const coalHeat = new THREE.InstancedBufferAttribute(new Float32Array(nLumps), 1);
    lumpGeo.setAttribute('cHeat', coalHeat);
    lumpMat.onBeforeCompile = (sh) => {
      sh.uniforms.uFire = this.fireUniform = { value: 1150 };
      sh.uniforms.uTime = this.coalTime = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float cHeat; varying float vCH; varying vec3 vWP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCH = cHeat; vWP = (modelMatrix * instanceMatrix * vec4(position,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uFire, uTime; varying float vCH; varying vec3 vWP;\n${NOISE_GLSL}\n${BLACKBODY_GLSL}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float flick = fw_noise(vWP * 30.0 + vec3(0.0, uTime * 1.3, uTime * 0.7));
          float cracks = smoothstep(0.45, 0.75, fw_noise(vWP * 140.0));
          float T = (uFire - 60.0) * (0.45 + 0.55 * vCH) * (0.82 + 0.3 * flick);
          T *= smoothstep(-0.1, 0.6, vCH);
          totalEmissiveRadiance += fw_blackbody(T) * mix(0.5, 2.2, cracks) * 1.6;`);
    };
    const coals = new THREE.InstancedMesh(lumpGeo, lumpMat, nLumps);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (let i = 0; i < nLumps; i++) {
      const r = Math.sqrt(Math.random()) * 0.3, a = Math.random() * Math.PI * 2;
      const px = FIRE.x + Math.cos(a) * r * 1.2, pz = FIRE.z + Math.sin(a) * r;
      const py = 0.80 + 0.06 * (1 - r / 0.3) + Math.random() * 0.035;
      q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      sc.setScalar(0.6 + Math.random() * 0.9);
      m4.compose(new THREE.Vector3(px, py, pz), q, sc);
      coals.setMatrixAt(i, m4);
      coalHeat.array[i] = Math.max(0, 1 - (r / 0.3) ** 1.6) * (0.8 + Math.random() * 0.3);
    }
    coals.castShadow = false; coals.receiveShadow = true;
    g.add(coals);
    // flames: additive noise billboards
    const flameMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFire: { value: 1150 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(0.0,0.0,0.0,1.0); vec2 s = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); mv.xy += position.xy * s; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uTime, uFire; varying vec2 vUv; ${NOISE_GLSL} ${BLACKBODY_GLSL}
        void main(){ vec2 p = vUv; float n = fw_fbm(vec3(p.x * 3.0, p.y * 2.0 - uTime * 2.2, uTime * 0.3));
          float shape = smoothstep(0.5, 0.0, abs(p.x - 0.5) * (1.6 + p.y * 1.5)) * smoothstep(1.0, 0.1, p.y) * smoothstep(0.0, 0.12, p.y);
          float f = clamp(shape * (n * 1.6 - 0.25 - p.y * 0.5), 0.0, 1.0);
          float T = mix(900.0, uFire + 200.0, f);
          gl_FragColor = vec4(fw_blackbody(T) * f * 0.55, 1.0); }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    this.flameMat = flameMat;
    this.flames = [];
    for (let i = 0; i < 7; i++) {
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flameMat);
      fl.position.set(FIRE.x + (Math.random() - 0.5) * 0.35, 0.95, FIRE.z + (Math.random() - 0.5) * 0.25);
      fl.scale.set(0.16 + Math.random() * 0.1, 0.3 + Math.random() * 0.15, 1);
      fl.userData.base = fl.scale.y; fl.userData.ph = Math.random() * 6;
      fl.renderOrder = 5;
      g.add(fl); this.flames.push(fl);
    }
    this.fireLight = new THREE.PointLight(0xff7a2a, 6, 5, 1.6);
    this.fireLight.position.set(FIRE.x, 1.05, FIRE.z + 0.1);
    g.add(this.fireLight);
    // bellows (side-blast) — leather wedge that pumps
    const bellowMat = new THREE.MeshStandardMaterial({ color: 0x3b2416, roughness: 0.75 });
    this.bellowsMesh = new THREE.Group();
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.26), wood); top.position.y = 0.09;
    const bot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.025, 0.26), wood);
    const leather = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.09, 0.24), bellowMat); leather.position.y = 0.045;
    this.bellowsTop = top; this.bellowsLeather = leather;
    this.bellowsMesh.add(top, bot, leather);
    this.bellowsMesh.position.set(FIRE.x - 0.78, 0.55, FIRE.z + 0.05);
    this.bellowsMesh.rotation.z = -0.15;
    g.add(this.bellowsMesh);

    // ---- quench: water barrel + oil bucket
    const drumMat = new THREE.MeshPhysicalMaterial({ color: 0x2b3a44, metalness: 0.9, roughness: 0.5 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.6, 36, 1, true), drumMat);
    drum.position.set(TANKS.water.x, 0.3, TANKS.water.z); drum.castShadow = true; g.add(drum);
    for (const y of [0.12, 0.48]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.222, 0.008, 6, 36), drumMat); r.rotation.x = Math.PI / 2; r.position.set(TANKS.water.x, y, TANKS.water.z); g.add(r); }
    this.waterMat = new THREE.MeshPhysicalMaterial({ color: 0x0a1416, metalness: 0, roughness: 0.04, transmission: 0, ior: 1.33, clearcoat: 1, clearcoatRoughness: 0.03 });
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.waterTime = { value: 0 };
      sh.uniforms.uBoil = this.waterBoil = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position.xy / 0.43 + 0.5;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nuniform float uTime, uBoil;\nvarying vec2 vLoc;\n${NOISE_GLSL}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float rip = sin(length(vLoc - 0.5) * 80.0 - uTime * 6.0) * 0.15 * uBoil + fw_noise(vec3(vLoc * 7.0, uTime * (0.4 + uBoil * 4.0))) * (0.08 + uBoil * 0.5);
          normal = normalize(normal + vec3(dFdx(rip), dFdy(rip), 0.0) * 1.2);`);
    };
    const water = new THREE.Mesh(new THREE.CircleGeometry(0.215, 40), this.waterMat);
    water.rotation.x = -Math.PI / 2; water.position.set(TANKS.water.x, WATER_Y, TANKS.water.z); g.add(water);
    const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 0.42, 30, 1, true), new THREE.MeshPhysicalMaterial({ color: 0x5a1a10, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
    bucket.position.set(TANKS.oil.x, 0.21, TANKS.oil.z); bucket.castShadow = true; g.add(bucket);
    const oil = new THREE.Mesh(new THREE.CircleGeometry(0.145, 30), new THREE.MeshPhysicalMaterial({ color: 0x2a1a04, roughness: 0.05, clearcoat: 1 }));
    oil.rotation.x = -Math.PI / 2; oil.position.set(TANKS.oil.x, 0.38, TANKS.oil.z); g.add(oil);

    // ---- tool rack on the wall (ambience)
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, 0.05), wood); rack.position.set(0.1, 1.65, -0.9); g.add(rack);
    for (let i = 0; i < 9; i++) {
      const tong = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.55, 6), steel);
      tong.position.set(-0.5 + i * 0.15, 1.35, -0.87); tong.rotation.z = (Math.random() - 0.5) * 0.12; g.add(tong);
    }

    // ---- hammer (1.2 kg cross-peen)
    this.hammer = new THREE.Group();
    const headMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.36, 0.36, 0.37), metalness: 1, roughness: 0.38 });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.09, 0.045), headMat); // face at -y
    head.castShadow = true;
    const faceDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.004, 24), new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.6, 0.6, 0.61), metalness: 1, roughness: 0.25 }));
    faceDisc.position.y = -0.046; head.add(faceDisc);
    const peen = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.022, 0.04, 4, 1), headMat); // cross peen on top
    peen.rotation.y = Math.PI / 4; peen.scale.set(1.6, 1, 0.45); peen.position.y = 0.065; head.add(peen);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.38, 10), wood);
    handle.rotation.set(0, 0, Math.PI / 2); handle.position.set(0.2, 0.01, 0); handle.castShadow = true;
    this.hammerHead = head;
    this.hammer.add(head, handle);
    this.hammer.rotation.y = -0.25;
    g.add(this.hammer);

    this.barLight = new THREE.PointLight(0xff8030, 0, 1.6, 2);
    g.add(this.barLight);

    // ---- the bar holder (tongs + bar)
    this.holder = new THREE.Group();
    g.add(this.holder);
    this.barPivot = new THREE.Group(); // rolls about the bar axis
    this.holder.add(this.barPivot);
    // target blueprint floats just behind the bar (never overlaps the white-hot glow)
    this.ghostGroup = new THREE.Group();
    this.ghostGroup.position.set(0, 0.03, -0.065);
    this.holder.add(this.ghostGroup);
    const tongMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(0.12, 0.12, 0.12), metalness: 1, roughness: 0.55 });
    for (const s of [-1, 1]) {
      const rein = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.012, 0.012), tongMat);
      rein.position.set(0.2, s * 0.018, 0.0); rein.rotation.z = s * 0.03; rein.castShadow = true;
      this.holder.add(rein);
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.008, 0.03), tongMat);
      jaw.position.set(-0.012, s * 0.014, 0); this.holder.add(jaw);
    }
    // ghost (target) mesh
    this.ghostMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uTime; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); float scan = 0.6 + 0.4 * sin(gl_FragCoord.y * 0.6 - uTime * 6.0); gl_FragColor = vec4(vec3(0.2, 0.7, 1.0) * (0.12 + 1.5 * f) * scan, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this._newBar('mild');
  }

  _newBar(id) {
    if (this.bar) { this.barPivot.remove(this.barMesh); this.bar.geometry.dispose(); this.ctx.hotMaterials.delete(this.barMat); }
    this.metalId = id;
    const m = METALS[id];
    this.bar = new ForgedBar(m, { N: 160, length: 0.22, a: 0.02, b: 0.02 });
    this.barMat = createHotMetalMaterial(m, { rest: true, pattern: m.pattern || 0, patternScale: 30, patternLayers: this.bar.layers || 16 });
    this.barMat.userData.uniforms.uEtch.value = 0;
    this.ctx.hotMaterials.add(this.barMat);
    this.barMesh = new THREE.Mesh(this.bar.geometry, this.barMat);
    this.barMesh.castShadow = true; this.barMesh.receiveShadow = true;
    this.barMesh.frustumCulled = false;
    this.barPivot.add(this.barMesh);
    this.bar.rebuild();
    this.roll = 0; this.rollVis = 0; this.barPivot.rotation.x = 0;
    this.etch = 0; this.etchTarget = 0;
    this.slide = 0; this.combo = 0;
    this.history = { perfect: 0, blows: 0, cracks: 0, quenched: null, overheat: 0 };
    this._updateGhost();
    this._setPose('anvil', true);
  }

  _updateGhost() {
    if (this.ghost) { this.ghostGroup.remove(this.ghost); this.ghost.geometry.dispose(); this.ghost = null; }
    if (this.ghostEdges) { this.ghostGroup.remove(this.ghostEdges); this.ghostEdges.geometry.dispose(); this.ghostEdges = null; }
    if (!this.targetId) return;
    const T = TARGETS[this.targetId];
    const gb = new ForgedBar(this.bar.m, { N: 80, length: 0.22 });
    // ghost follows the current bar's length so the comparison is honest
    const L = this.bar.length;
    let s = 0;
    for (let i = 0; i < gb.N; i++) {
      gb.ds[i] = L / gb.N;
      const u = (s + gb.ds[i] / 2) / L; s += gb.ds[i];
      const [ta, tb] = T.fn(u);
      gb.a[i] = (ta ?? this._sampleBar('a', u)) * 1.04;
      gb.b[i] = (tb ?? this._sampleBar('b', u)) * 1.04;
      if (T.twist) gb.tw[i] = (1 - u) * T.twist * (u > 0.15 && u < 0.85 ? 1 : 0);
    }
    gb.rebuild();
    this.ghost = new THREE.Mesh(gb.geometry, this.ghostMat);
    this.ghost.renderOrder = 3;
    this.ghostGroup.add(this.ghost);
    if (!this.ghostLineMat) this.ghostLineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(0.35, 1.6, 2.6), transparent: true, opacity: 0.9, depthWrite: false });
    this.ghostEdges = new THREE.LineSegments(new THREE.EdgesGeometry(gb.geometry, 25), this.ghostLineMat);
    this.ghostEdges.renderOrder = 4;
    this.ghostGroup.add(this.ghostEdges);
  }

  _sampleBar(key, u) {
    const b = this.bar; const L = b.length; let s = 0;
    for (let i = 0; i < b.N; i++) { if (s + b.ds[i] >= u * L) return b[key][i]; s += b.ds[i]; }
    return b[key][b.N - 1];
  }

  // =============================================================== poses
  _setPose(p, instant = false) {
    this.pose = p;
    if (this.bar) { const ar = p === 'anvil' ? this.roll : -1; if (this.bar.alignRoll !== ar) { this.bar.alignRoll = ar; this.bar.dirty = true; } }
    const H = Math.max(...this._thicknessOverFace());
    const poses = {
      anvil: { pos: [0.27 + this.slide, ANVIL_TOP + H / 2, FACE.z], rot: [0, 0, 0] },
      forge: { pos: [-0.93 + this.slide * 0.5, 0.925, -0.31], rot: [0, -0.04, -0.05] },
      temper: { pos: [-0.95, 1.18, -0.30], rot: [0, -0.04, -0.02] },
      quench: { pos: [TANKS[this.quenchMedium].x + 0.0, (this.quenchMedium === 'oil' ? 0.38 : WATER_Y) - 0.03, TANKS[this.quenchMedium].z], rot: [0, 0, Math.PI / 2 - 0.08] },
      rest: { pos: [0.36, ANVIL_TOP + 0.4, FACE.z + 0.25], rot: [0, 0.2, 0.15] },
    };
    const P = poses[p];
    this.poseTarget = { pos: new THREE.Vector3(...P.pos), quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(...P.rot)) };
    if (p === 'quench') { // lift above the bath first, then plunge
      this.poseTarget.pos.y += this.bar.length * 0.95 + 0.1;
      this.plunge = 0;
    }
    if (instant) { this.holder.position.copy(this.poseTarget.pos); this.holder.quaternion.copy(this.poseTarget.quat); }
    if (this.active) this._cameraForPose();
  }

  _cameraForPose() {
    const e = this.ctx.engine, x = this.x;
    const cams = {
      anvil: [[x + 0.16, 1.42, 0.82], [x + 0.02, 0.80, 0.12]],
      forge: [[x - 0.55, 1.45, 0.95], [x - 1.05, 0.86, -0.3]],
      temper: [[x - 0.55, 1.5, 0.75], [x - 0.9, 1.15, -0.3]],
      quench: [[x + 0.45, 1.35, 1.05], [x + 1.0, 0.75, -0.1]],
      rest: [[x + 0.3, 1.45, 1.1], [x + 0.2, 1.1, 0.3]],
    };
    const c = cams[this.pose];
    e.flyTo(c[0], c[1], 0.7);
  }

  _thicknessOverFace() {
    const b = this.bar; const out = [];
    for (let i = 0; i < b.N; i++) out.push(this.roll % 2 ? b.b[i] : b.a[i]);
    return out;
  }

  // =============================================================== enter / exit
  enter(params = {}) {
    const ctx = this.ctx;
    window.__forge = this;
    this.contract = params.contract || null;
    const want = params.metal || (this.contract && this.contract.metal);
    if (want && want !== this.metalId) this._newBar(want);
    this.targetId = this.contract?.target?.shape || this.targetId;
    this._updateGhost();
    ctx.sparks.floorY = 0; ctx.debris.floorY = 0;
    const off = (b) => ({ min: b.min.clone().add(new THREE.Vector3(this.x, 0, 0)), max: b.max.clone().add(new THREE.Vector3(this.x, 0, 0)) });
    ctx.sparks.boxes = [off(this.anvilBox)];
    ctx.debris.boxes = [off(this.anvilBox)];
    this.fireLoop = ctx.audio.loop('forge-fire', 'forge');
    this._buildPanel();
    this._cameraForPose();
    ctx.engine.controls.minDistance = 0.35; ctx.engine.controls.maxDistance = 3.5;
  }

  exit() {
    this.charging = false;
    this.ctx.hud.meter(false);
    if (this.fireLoop) this.fireLoop.stop();
    if (this.boilLoop) { this.boilLoop.stop(); this.boilLoop = null; }
  }

  _buildPanel() {
    const hud = this.ctx.hud, game = this.ctx.game;
    const forgeable = (m) => !!m.forge || m.cold;
    hud.setPanel('Forge', [
      { type: 'select', id: 'metal', label: 'Stock (20×20 mm bar)', value: this.metalId, options: hud.metalOptions(forgeable, (id) => game.metalUnlocked(id)), onChange: (v) => { this._newBar(v); this.ctx.audio.ui(); this._buildPanel(); } },
      { type: 'select', id: 'target', label: 'Target shape (ghost)', value: this.targetId || '', options: [['', 'None — free forging'], ...Object.entries(TARGETS).map(([k, t]) => [k, t.label])], onChange: (v) => { this.targetId = v || null; this._updateGhost(); } },
      { type: 'buttons', label: 'Move', buttons: [
        { label: '🔥 Forge', key: 'F', onClick: () => this._togglePose('forge') },
        { label: '⚒ Anvil', key: 'A', onClick: () => this._togglePose('anvil') },
        { label: '💧 Quench', key: 'Q', onClick: () => this._quench() },
        { label: '🌡 Temper', key: 'H', onClick: () => this._togglePose('temper') },
      ] },
      { type: 'buttons', label: 'Work', buttons: [
        { id: 'tool', label: this.tool === 'face' ? 'Hammer face' : 'Cross peen', key: 'E', onClick: () => this._toggleTool() },
        { label: '↻ Rotate 90°', key: 'R', onClick: () => this._rotate() },
        { label: '🌀 Twist', key: 'T hold', onClick: () => { this.twistPulse = 0.6; } },
        { label: '🪥 Brush scale', key: 'G', onClick: () => this._brush() },
        ...(this.bar.m.pattern === 1 ? [{ label: '📐 Fold', key: 'K', onClick: () => this._fold() }] : []),
        ...(this.bar.m.pattern ? [{ label: '🧪 Etch', key: 'X', onClick: () => this._etch() }] : []),
      ] },
      { type: 'buttons', label: 'Fire', buttons: [{ label: '💨 Bellows', key: 'B hold', onClick: () => { this.bellows = Math.min(1, this.bellows + 0.5); this._pumpBellows(); } }] },
      { type: 'select', id: 'quench', label: 'Quench medium', value: this.quenchMedium, options: Object.entries(QUENCH).map(([k, q]) => [k, q.name]), onChange: (v) => { this.quenchMedium = v; } },
      { type: 'buttons', buttons: [
        { label: '✔ Finish & grade', primary: true, key: '↵', onClick: () => this._finish() },
        { label: 'New bar', key: 'N', onClick: () => this._newBar(this.metalId) },
      ] },
      { type: 'text', html: `<div class="muted" style="font-size:11px;line-height:1.4">${this.bar.m.desc}</div>` },
    ]);
  }

  _togglePose(p) {
    if (this.pose === p && p !== 'anvil') p = 'anvil';
    if (this.pose === 'quench') this._stopQuench();
    this._setPose(p);
    this.ctx.audio.ui();
  }

  _toggleTool() {
    this.tool = this.tool === 'face' ? 'peen' : 'face';
    const b = this.ctx.hud.controls.tool; if (b) b.innerHTML = (this.tool === 'face' ? 'Hammer face' : 'Cross peen') + ' <span class="k">E</span>';
    this.ctx.audio.ui();
  }

  _rotate() {
    this.roll = (this.roll + 1) % 4;
    this.bar.alignRoll = this.pose === 'anvil' ? this.roll : -1; this.bar.dirty = true;
    this.ctx.audio.clang({ pitch: 1.3, damping: 0.01, strength: 0.15, hot: 0.8 });
    this.ctx.engine.addTrauma(0.05);
  }

  _brush() {
    const b = this.bar, ctx = this.ctx;
    let scale = 0; for (let i = 0; i < b.N; i++) scale += b.sc[i];
    b.clean(0.6, b.maxT() < 200 ? 0.35 : 0.05);
    if (scale > 3) {
      const wp = this._stationWorld(Math.floor(b.N * 0.4));
      ctx.debris.emit({ pos: wp, vel: { x: 0, y: 0.6, z: 0.4 }, spread: 1.2, count: Math.min(60, scale), size: [0.002, 0.006], temp: b.meanT() * 0.8, color: [0.08, 0.07, 0.07], life: 5, pitch: 1.5 });
    }
    ctx.audio.hiss({ dur: 0.35, vol: 0.25, freq: 6000, q: 0.4 });
    ctx.hud.pop('BRUSHED', ctx.input.pointerX, ctx.input.pointerY - 30, '#ccc', 0.8);
  }

  _fold() {
    const b = this.bar, m = b.m, ctx = this.ctx;
    const need = (m.weldHeat || 1250) - 80;
    if (b.meanT() < need) { ctx.hud.toast(`Too cold to forge-weld — need welding heat ≈ ${need}°C (${heatName(need)})`, 'bad'); ctx.audio.ui('bad'); return; }
    b.fold();
    this.barMat.userData.uniforms.uPatternLayers.value = b.layers;
    ctx.hud.toast(`Folded & forge-welded — <b>${b.layers} layers</b>`, 'good');
    const wp = this._stationWorld(b.N >> 1);
    ctx.sparks.emit({ pos: wp, dir: new THREE.Vector3(0, 1, 0.3).normalize(), spread: 1.4, speed: [2, 6], count: 450, temp: [1350, 1700], life: [0.3, 0.9], size: 0.0018, profile: m.spark });
    ctx.audio.clang({ pitch: 0.9, damping: 0.002, strength: 1, hot: 0.85, anvilRing: 0.3 });
    ctx.engine.addTrauma(0.5); ctx.engine.addHitstop(0.08); ctx.engine.addFlash(0.4, 0.25, 0.1);
    this._updateGhost();
  }

  _etch() {
    if (this.bar.maxT() > 120) { this.ctx.hud.toast('Let it cool before etching (ferric chloride boils on hot steel)', 'bad'); return; }
    this.bar.clean(1, 0.6);
    this.etchTarget = this.etchTarget > 0.5 ? 0 : 1;
    this.ctx.audio.hiss({ dur: 2.5, vol: 0.15, freq: 2500, q: 0.3, bubbles: 0.2 });
    this.ctx.hud.toast(this.etchTarget ? 'Etching in ferric chloride… the pattern blooms' : 'Polished back to bright', 'good');
  }

  _pumpBellows() {
    this.ctx.audio.hiss({ dur: 0.6, vol: 0.35, freq: 900, q: 0.5, attack: 0.08 });
    for (let i = 0; i < 6; i++) this.ctx.sparks.emit({ pos: this.world(FIRE.x, 0.88, FIRE.z), dir: new THREE.Vector3(0, 1, 0), spread: 0.5, speed: [0.6, 2.2], count: 4, temp: [1000, 1250], life: [0.8, 1.8], size: 0.0016, drag: 3, cool: 0.3 });
  }

  _quench() {
    const b = this.bar, ctx = this.ctx;
    if (this.pose === 'quench') { this._stopQuench(); this._setPose('anvil'); return; }
    this._setPose('quench');
    b.quenchStartT = b.maxT();
    this.history.quenched = { medium: this.quenchMedium, fromT: b.meanT() };
    ctx.audio.ui();
  }

  _stopQuench() {
    if (this.boilLoop) { this.boilLoop.stop(); this.boilLoop = null; }
    const b = this.bar;
    const hrc = b.hardnessHRC();
    if (b.m.hardenable && this.history.quenched) {
      let hard = 0; for (let i = 0; i < b.N; i++) hard += b.hard[i];
      hard /= b.N;
      if (hard > 0.5) this.ctx.hud.toast(`Hardened! ≈ <b>${hrc.toFixed(0)} HRC</b> — now temper it before it shatters`, 'good');
      else if (this.history.quenched.fromT < (b.m.austenitize || 800)) this.ctx.hud.toast(`Quenched from ${this.history.quenched.fromT.toFixed(0)}°C — below critical (${b.m.austenitize}°C). No hardening.`, 'bad');
      else this.ctx.hud.toast(`Cooled too slowly for ${b.m.name} — try ${b.m.quench === 'oil' ? 'oil' : 'water / brine'}`, 'bad');
    }
  }

  // =============================================================== input
  onPointerDown() {
    if (this.pose !== 'anvil') { if (this.pose !== 'quench') this._setPose('anvil'); return; }
    if (this.cooldown > 0 || this.swing >= 0) return;
    this.charging = true; this.charge = 0;
    this.ctx.audio.init();
  }

  onPointerUp() {
    if (!this.charging) return;
    this.charging = false;
    this.ctx.hud.meter(false);
    if (this.charge < 0.08) return;
    this.swing = 0; this.swingCharge = this.charge;
  }

  onWheel(e) {
    if (this.pose === 'anvil' || this.pose === 'forge') {
      this.slide = THREE.MathUtils.clamp(this.slide + (e.deltaY > 0 ? -0.015 : 0.015), -0.42, 0.18);
      this._setPose(this.pose);
      return true;
    }
    return false;
  }

  onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (e.repeat && k !== 't' && k !== 'b') return;
    if (k === 'f') this._togglePose('forge');
    else if (k === 'a') this._togglePose('anvil');
    else if (k === 'h') this._togglePose('temper');
    else if (k === 'q') this._quench();
    else if (k === 'r') this._rotate();
    else if (k === 'e') this._toggleTool();
    else if (k === 't') this.twisting = true;
    else if (k === 'b') { if (!this.bellowsHeld) this._pumpBellows(); this.bellowsHeld = true; }
    else if (k === 'g') this._brush();
    else if (k === 'k' && this.bar.m.pattern === 1) this._fold();
    else if (k === 'x' && this.bar.m.pattern) this._etch();
    else if (k === 'n') this._newBar(this.metalId);
    else if (k === 'enter') this._finish();
    else if (k === 'arrowleft') { this.slide = Math.max(-0.42, this.slide - 0.02); this._setPose(this.pose); }
    else if (k === 'arrowright') { this.slide = Math.min(0.18, this.slide + 0.02); this._setPose(this.pose); }
  }

  onKeyUp(e) {
    const k = e.key.toLowerCase();
    if (k === 't') this.twisting = false;
    if (k === 'b') this.bellowsHeld = false;
  }

  // =============================================================== helpers
  _stationWorld(i, out = new THREE.Vector3()) {
    out.set(this.bar.cx[i], this.bar.cy[i], 0);
    return this.barMesh.localToWorld(out);
  }

  /** Strike target: pointer ray vs bar mesh, else vs anvil plane. */
  _aim() {
    const hit = this.pick(this.barMesh, false);
    if (hit) {
      const local = this.barMesh.worldToLocal(hit.point.clone());
      return { station: this.bar.stationAt(local), point: hit.point };
    }
    const p = this.pickPlane(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, ANVIL_TOP + 0.02, 0));
    if (!p) return null;
    // nearest station in world x
    let best = -1, bd = 0.06;
    for (let i = 0; i < this.bar.N; i += 2) {
      const w = this._stationWorld(i, this._tmp);
      const d = Math.hypot(w.x - p.x, (w.z - p.z) * 0.5);
      if (d < bd) { bd = d; best = i; }
    }
    return { station: best, point: p };
  }

  /** Is station i supported by the anvil face (else it overhangs and will bend)? */
  _support(i) {
    const w = this._stationWorld(i, this._tmp2);
    const lx = w.x - this.x;
    if (lx >= FACE.x0 && lx <= FACE.x1 && Math.abs(w.z - FACE.z) < FACE.w / 2 + 0.02) return 'face';
    if (lx < FACE.x0 && lx > FACE.x0 - 0.26) return 'horn';
    return 'air';
  }

  // =============================================================== strike
  _doStrike(aim, charge) {
    const ctx = this.ctx, b = this.bar, m = b.m;
    const i = aim.station;
    if (i < 0) { ctx.audio.clang({ pitch: 1.1, damping: 0.0003, strength: 0.9, anvil: true, anvilRing: 1 }); ctx.engine.addTrauma(0.2); return; }
    const perfect = charge >= 0.72 && charge <= 0.93;
    const over = charge > 0.97;
    const E = (10 + 50 * Math.min(1, charge)) * (perfect ? 1.25 : 1) * (over ? 0.7 : 1); // J (1.2 kg hammer, 4–10 m/s)
    const T = b.T[i];
    const support = this._support(i);
    const axis = this.roll % 2 === 0 ? 'a' : 'b';
    const hot = Math.max(0, Math.min(1, (T - 450) / 750));
    const wp = this._stationWorld(i);
    wp.y += (axis === 'a' ? b.a[i] : b.b[i]) / 2;
    const scr = this.toScreen(wp);
    const state = forgeState(m, T);
    this.history.blows++;
    ctx.game.bump('hits');

    let res = null;
    if (support === 'face') {
      res = b.strike(i, E, this.tool, axis);
    } else {
      // overhanging: the bar bends over the edge / horn
      const edgeI = this._edgeStation(i);
      const ang = b.bendAt(edgeI, E, 1);
      ctx.hud.pop(`BEND ${(ang * 57.3).toFixed(0)}°`, scr.x, scr.y - 40, '#9ad0ff', 0.9);
      res = { moved: 0, scale: 0 };
    }

    // ---- feedback ---------------------------------------------------------
    const strength = 0.5 + 0.5 * charge;
    ctx.audio.clang({ pitch: m.sound.pitch * (0.02 / Math.max(0.006, b.a[i])) ** 0.15, damping: m.sound.damping, bright: m.sound.bright, strength, hot, size: 0.9, anvilRing: (1 - hot) * 0.25 + 0.15, pan: (scr.x / window.innerWidth - 0.5) });
    ctx.engine.addHitstop(perfect ? 0.075 : 0.05);
    ctx.engine.addTrauma(0.18 + 0.3 * charge);
    ctx.engine.punch(perfect ? 1.6 : 0.8);
    if (hot > 0.2) ctx.engine.addFlash(0.06 * hot, 0.03 * hot, 0.01 * hot);

    // scale flakes pop off — still glowing on the inside face
    if (res.scale > 0.1) {
      ctx.debris.emit({ pos: wp, vel: { x: 0, y: 1.4, z: 0.5 }, spread: 2.4, count: Math.min(45, 6 + res.scale * 9), size: [0.002, 0.008], temp: T - 60, color: [0.07, 0.065, 0.06], life: 7, pitch: 1.4 });
      ctx.sparks.emit({ pos: wp, dir: new THREE.Vector3(0, 1, 0.4).normalize(), spread: 1.3, speed: [1, 3.5], count: 10 + res.scale * 20, temp: [T - 150, T], life: [0.2, 0.6], size: 0.0016, drag: 2 });
    }
    // welding heat: the bar sparkles and spits (forge-welding sparks)
    if (m.weldHeat && T > m.weldHeat - 40) {
      ctx.sparks.emit({ pos: wp, dir: new THREE.Vector3(0, 1, 0.5).normalize(), spread: 1.5, speed: [2, 7], count: 220 * strength, temp: [1300, 1600], life: [0.3, 1.0], size: 0.0019, profile: m.spark });
      ctx.engine.addFlash(0.15, 0.1, 0.04);
    }
    // smoke puff from the anvil face (scale dust / water)
    ctx.smoke.emit({ pos: wp, vel: { x: 0, y: 0.25, z: 0 }, count: 2, size: [0.02, 0.18], life: 1.6, opacity: 0.12 + hot * 0.1, color: [0.3, 0.28, 0.26], glow: hot * 0.15 });

    // judgement text
    let label = null, col = '#ffd27a';
    if (res.cracked) { label = 'CRACK!'; col = '#ff5a5a'; this.history.cracks++; ctx.audio.crack(0.6, true); ctx.hud.toast(state === 'cold' || state === 'too-cold' ? `${m.name} cracked — forged too cold (${T.toFixed(0)}°C, needs ≥ ${m.forge?.[0]}°C)` : 'Cracked! Brittle material.', 'bad'); }
    else if (state === 'burning') { label = 'BURNING!'; col = '#ff4040'; }
    else if (perfect && (state === 'forge' || state === 'cold-work')) { this.combo++; label = this.combo > 2 ? `PERFECT ×${this.combo}` : 'PERFECT'; col = '#ffe98a'; this.history.perfect++; }
    else if (state === 'too-cold' || state === 'cold') { label = 'TOO COLD'; col = '#7cc8f0'; this.combo = 0; }
    else { this.combo = 0; label = res.moved > 0.0008 ? 'GOOD' : null; }
    if (label) ctx.hud.pop(label, scr.x, scr.y - 20, col, perfect ? 1.3 : 1);
    if (res.cracked && b.hard[res.crackAt ?? i] > 0.6 && T < 250) this._shatter(res.crackAt ?? i);
  }

  _edgeStation(i) {
    // walk from i toward the handle until we're over the face
    const b = this.bar;
    for (let j = i; j < b.N; j++) if (this._support(j) === 'face') return j;
    return i;
  }

  _shatter(i) {
    const ctx = this.ctx, b = this.bar;
    const wp = this._stationWorld(i);
    ctx.debris.emit({ pos: wp, vel: { x: -1.5, y: 2.2, z: 0.6 }, spread: 3, count: 40, size: [0.004, 0.014], temp: 20, color: [0.5, 0.5, 0.52], life: 10, pitch: 1.8 });
    ctx.audio.crack(1.2, true);
    ctx.engine.addHitstop(0.18); ctx.engine.addTrauma(0.8); ctx.engine.addFlash(0.3, 0.3, 0.35);
    ctx.engine.slowmo = 0.25; setTimeout(() => (ctx.engine.slowmo = 1), 700);
    b.snapAt(i);
    ctx.hud.toast('💥 SHATTERED — untempered martensite is glass-hard and glass-brittle. Temper after quenching!', 'bad');
  }

  // =============================================================== update
  _env(i) {
    // per-station thermal environment from its world position
    const w = this._stationWorld(i, this._tmp);
    const lx = w.x - this.x;
    const dF = Math.hypot((lx - FIRE.x) * 0.8, (w.y - FIRE.y) * 1.6, (w.z - FIRE.z));
    const e = { Tinf: 22, h: 12, forgeT: 0, view: 0, submerged: false };
    if (dF < 0.45) {
      // inside the fire: radiant exchange with the coal bed (view factor falls off with depth)
      e.forgeT = this.fireT; e.view = Math.exp(-(dF * dF) / (2 * 0.13 * 0.13)) * 6.0; // ×6 game-time acceleration (≈20 s to forging heat)
      e.Tinf = 500 + 600 * Math.exp(-dF * 6);
      e.h = 30;
    } else if (this.pose === 'temper' && Math.abs(lx - FIRE.x) < 0.55 && w.y > 1.0 && w.y < 1.4) {
      // hot air column above the fire: gentle, even heat for tempering
      e.Tinf = 330 + 110 * Math.exp(-((lx - FIRE.x) ** 2) / 0.08) + this.bellows * 60;
      e.h = 45;
    }
    if (this.pose === 'quench') {
      const tank = TANKS[this.quenchMedium];
      const surface = this.quenchMedium === 'oil' ? 0.38 : WATER_Y;
      if (w.y < surface && Math.hypot(lx - tank.x, w.z - tank.z) < 0.22) {
        const q = QUENCH[this.quenchMedium];
        e.Tinf = q.Tbath; e.h = q.h(this.bar.T[i]) * (1 + this.agitate * 0.6); e.submerged = true;
      }
    }
    // anvil contact chill: stations lying on the face lose heat into the 100 kg anvil
    if (this.pose === 'anvil' && lx > FACE.x0 && lx < FACE.x1) e.h += 60;
    return e;
  }

  update(dt, t, rawDt) {
    const ctx = this.ctx, b = this.bar, m = b.m;
    // ---- fire
    if (this.bellowsHeld) this.bellows = Math.min(1, this.bellows + rawDt * 1.5);
    else this.bellows = Math.max(0, this.bellows - rawDt * 0.35);
    const fireTarget = 1120 + this.bellows * 330;
    this.fireT += (fireTarget - this.fireT) * (1 - Math.exp(-rawDt / 1.5)); // bellows lag τ≈1.5 s
    if (this.fireLoop) this.fireLoop.set({ vol: 0.18 + this.bellows * 0.5, freq: 350 + this.bellows * 900, rate: 0.9 + this.bellows * 0.4 });
    this.bellowsTop.position.y = 0.09 - (this.bellowsHeld ? 0.04 * (0.5 + 0.5 * Math.sin(t * 9)) : 0);

    // ---- holder pose animation
    if (this.poseTarget) {
      const k = 1 - Math.exp(-rawDt * 9);
      let target = this.poseTarget.pos;
      if (this.pose === 'quench') {
        this.plunge = Math.min(1, (this.plunge || 0) + rawDt * 1.6);
        if (this.plunge > 0.35) target = this._tmp2.copy(target).setY(target.y - (b.length * 0.95 + 0.1) * Math.min(1, (this.plunge - 0.35) / 0.25));
        // agitate up/down like a smith does (breaks the vapour jacket)
        this.agitate = this.plunge >= 1 ? 1 : 0;
        if (this.agitate) target.y += Math.sin(t * 7) * 0.025;
      } else this.agitate = 0;
      if (this.pose === 'anvil') {
        const H = Math.max(...this._thicknessOverFace());
        this.poseTarget.pos.y = ANVIL_TOP + H / 2;
      }
      this.holder.position.lerp(target, k);
      this.holder.quaternion.slerp(this.poseTarget.quat, k);
    }
    this.rollVis += (this.roll * Math.PI / 2 - this.rollVis) * (1 - Math.exp(-rawDt * 14));
    this.barPivot.rotation.x = this.rollVis;
    this.holder.updateMatrixWorld(true);

    // ---- thermal + metallurgy (sim dt; frozen during hit-stop)
    if (dt > 0) {
      const res = b.stepThermal(dt, (i) => this._env(i));
      // quench drama: steam, boiling, oil flare
      if (this.pose === 'quench') {
        const flux = res.quenchFlux; // W
        const q = QUENCH[this.quenchMedium];
        const tank = TANKS[this.quenchMedium];
        const surf = this.world(tank.x, (this.quenchMedium === 'oil' ? 0.38 : WATER_Y) + 0.01, tank.z);
        if (flux > 500) {
          const s = Math.min(1, flux / 60000);
          if (!this.boilLoop) { this.boilLoop = ctx.audio.loop('quench-boil', 'boil'); ctx.audio.hiss({ dur: 1.8, vol: 0.9 * s + 0.2, freq: 5200, q: 0.6, bubbles: 0.5 }); ctx.engine.addTrauma(0.15); b.clean(0.5, 0); }
          this.boilLoop.set({ vol: 0.5 * s, freq: 1200 + 2000 * s });
          ctx.smoke.emit({ pos: surf, vel: { x: 0, y: 0.8 + s, z: 0 }, spread: 0.18, count: Math.ceil(s * 4 * q.steam), size: [0.05, 0.45], life: 2.2, opacity: 0.22 * q.steam + 0.05, color: [0.85, 0.87, 0.9], buoyancy: 0.9 });
          if (q.flare && b.maxT() > 350) {
            ctx.smoke.emit({ pos: surf, vel: { x: 0, y: 1.2, z: 0 }, spread: 0.12, count: 2, size: [0.05, 0.25], life: 0.6, opacity: 0.25, color: [0.15, 0.08, 0.02], glow: 1.2, buoyancy: 1.5 });
          }
          this.waterBoil && (this.waterBoil.value = s);
        } else if (this.boilLoop) { this.boilLoop.set({ vol: 0 }); }
      } else if (this.waterBoil) this.waterBoil.value *= 0.95;

      // twist (hold T)
      if (this.twisting || this.twistPulse > 0) {
        this.twistPulse = Math.max(0, (this.twistPulse || 0) - dt);
        const hotEnough = b.maxT() > (m.forge ? m.forge[0] - 60 : 200);
        if (hotEnough) {
          b.twist(dt * 2.2);
          if (Math.random() < dt * 8) ctx.audio.clang({ pitch: 0.6, damping: 0.02, strength: 0.08, hot: 0.9 });
        } else if (Math.random() < dt * 3) ctx.hud.pop('TOO COLD TO TWIST', ctx.input.pointerX, ctx.input.pointerY - 30, '#7cc8f0', 0.7);
      }
      // overheating / burning steel: white sparkles fizz off the surface
      if (m.forge && b.maxT() > m.forge[1] + 60) {
        this.history.overheat += dt;
        let hi = 0; for (let i = 1; i < b.N; i++) if (b.T[i] > b.T[hi]) hi = i;
        if (Math.random() < 0.6) ctx.sparks.emit({ pos: this._stationWorld(hi), dir: new THREE.Vector3(0, 1, 0), spread: 1.2, speed: [0.6, 2.5], count: 6, temp: [1450, 1700], life: [0.15, 0.5], size: 0.0016, profile: m.spark });
      }
      // melting!
      if (b.maxT() > m.melt) {
        for (let i = 0; i < b.N; i++) if (b.T[i] > m.melt) { b.a[i] *= 0.995; b.b[i] *= 0.995; b.dirty = true; }
        if (Math.random() < 0.15) ctx.hud.toast(`${m.name} is MELTING at ${b.maxT().toFixed(0)}°C — pull it out!`, 'bad');
      }
    }

    // ---- hammer
    const aim = this.pose === 'anvil' ? this._aim() : null;
    this.hoverStation = aim ? aim.station : -1;
    if (this.charging) {
      this.charge = Math.min(1, this.charge + rawDt / 0.75);
      ctx.hud.meter(true, this.charge, this.charge > 0.97 ? 'OVERSWING' : 'POWER', [0.72, 0.93]);
    }
    const ham = this.hammer;
    let hp;
    if (aim && aim.point) {
      hp = aim.station >= 0 ? this._stationWorld(aim.station, this._tmp) : aim.point.clone();
      const ax = this.roll % 2 === 0 ? 'a' : 'b';
      const top = aim.station >= 0 ? this.bar[ax][aim.station] / 2 : 0;
      hp.y = (aim.station >= 0 ? hp.y : ANVIL_TOP) + top;
      this._lastAim = aim;
    } else {
      hp = this._tmp.set(this.x + 0.05, ANVIL_TOP + 0.3, FACE.z + 0.05);
    }
    const lift = this.swing >= 0 ? (1 - Math.min(1, this.swing / 0.07)) * (0.06 + 0.32 * this.swingCharge) : (this.charging ? 0.06 + 0.32 * this.charge : 0.16);
    const tilt = this.swing >= 0 ? (1 - Math.min(1, this.swing / 0.07)) * 0.9 * this.swingCharge : (this.charging ? this.charge * 0.9 : 0.25);
    this.hammerHead.rotation.x += ((this.tool === 'peen' ? Math.PI : 0) - this.hammerHead.rotation.x) * (1 - Math.exp(-rawDt * 12));
    const reach = this.tool === 'peen' ? 0.087 : 0.048;
    if (this.pose === 'anvil') {
      ham.position.set(hp.x - this.x, hp.y + reach + lift, hp.z);
      ham.rotation.set(0, -1.0, -tilt);
    } else {
      // set down on the anvil heel while the bar is elsewhere
      ham.position.lerp(this._tmp2.set(0.17, ANVIL_TOP + 0.024, FACE.z + 0.02), 1 - Math.exp(-rawDt * 10));
      ham.rotation.set(0, -1.2, Math.PI / 2);
    }
    if (this.swing >= 0) {
      this.swing += rawDt;
      if (this.swing >= 0.07 && !this._struck) {
        this._struck = true;
        const a = this._lastAim;
        if (a) {
          // overswing scatters the blow
          let st = a.station;
          if (this.swingCharge > 0.97 && st >= 0) st = THREE.MathUtils.clamp(st + Math.round((Math.random() - 0.5) * 16), 0, b.N - 1);
          this._doStrike({ station: st, point: a.point }, this.swingCharge);
        }
      }
      if (this.swing > 0.16) { this.swing = -1; this._struck = false; this.cooldown = 0.12; }
    }
    this.cooldown = Math.max(0, this.cooldown - rawDt);

    // ---- visuals
    if (b.dirty) b.rebuild(); else b.refreshHeat();
    this.etch += (this.etchTarget - this.etch) * (1 - Math.exp(-rawDt * 0.8));
    this.barMat.userData.uniforms.uEtch.value = this.etch;
    this.ghostMat.uniforms.uTime.value = t;
    this.ghostGroup.visible = this.pose === 'anvil';
    if (this.targetId && (b.blows !== this._ghostBlows)) { this._ghostBlows = b.blows; this._updateGhost(); }
    this._fireVisuals(t, rawDt);
    // heat haze over hot metal and the fire
    const maxT = b.maxT();
    if (maxT > 400) {
      let hi = 0; for (let i = 1; i < b.N; i++) if (b.T[i] > b.T[hi]) hi = i;
      ctx.engine.heatSource(this._stationWorld(hi, this._tmp), 0.08, Math.min(1, (maxT - 400) / 700) * 0.8);
    }
    ctx.engine.heatSource(this.world(FIRE.x, 0.95, FIRE.z), 0.25, 0.6 + this.bellows * 0.4);
    // light from the glowing bar
    if (maxT > 500) {
      const mid = this._stationWorld(Math.floor(b.N * 0.4), this._tmp);
      this.barLight.position.copy(mid).sub(this.group.position); this.barLight.position.y += 0.22; this.barLight.position.z += 0.12;
      blackbodyChroma(maxT, this.barLight.color);
      this.barLight.intensity = Math.min(0.9, Math.pow(Math.max(0, maxT - 500) / 600, 2.2) * 0.6) * (m.noGlow ? 0.1 : 1);
    } else this.barLight.intensity = 0;

    this._readouts(aim);
  }

  _fireVisuals(t, dt) {
    const fire = this.fireT;
    if (this.fireUniform) this.fireUniform.value = fire;
    if (this.coalTime) this.coalTime.value = t;
    if (this.waterTime) this.waterTime.value = t;
    this.flameMat.uniforms.uTime.value = t;
    this.flameMat.uniforms.uFire.value = fire;
    for (const f of this.flames) f.scale.y = f.userData.base * (0.8 + this.bellows * 0.9 + Math.sin(t * 5 + f.userData.ph) * 0.12);
    const c = blackbodyChroma(fire - 150, this._fc || (this._fc = new THREE.Color()));
    this.fireLight.color.copy(c);
    this.fireLight.intensity = (5 + this.bellows * 6) * (0.85 + 0.15 * Math.sin(t * 13) * Math.sin(t * 7.3));
    // embers and smoke
    if (Math.random() < dt * (3 + this.bellows * 25)) this.ctx.sparks.emit({ pos: this.world(FIRE.x + (Math.random() - 0.5) * 0.3, 0.9, FIRE.z + (Math.random() - 0.5) * 0.2), dir: new THREE.Vector3(0, 1, 0), spread: 0.35, speed: [0.5, 1.8], count: 1, temp: [950, 1200], life: [1, 2.4], size: 0.0016, drag: 4, cool: 0.25 });
    if (Math.random() < dt * 6) this.ctx.smoke.emit({ pos: this.world(FIRE.x, 1.05, FIRE.z), vel: { x: 0, y: 0.5, z: 0.05 }, spread: 0.2, size: [0.08, 0.5], life: 3, opacity: 0.08, color: [0.25, 0.23, 0.22], glow: 0.1 });
  }

  idle(dt, t) {
    // forge keeps glowing in the background; bar keeps cooling
    if (!this.bar) return;
    this.bellows = Math.max(0, this.bellows - dt * 0.35);
    this.fireT += (1120 - this.fireT) * (1 - Math.exp(-dt / 1.5));
    this._fireVisuals(t, dt);
    if (dt > 0 && this.bar.maxT() > 30) { this.bar.stepThermal(dt, (i) => this._env(i)); this.bar.refreshHeat(); }
    if (this.barLight) this.barLight.intensity = 0;
  }

  _readouts(aim) {
    const b = this.bar, m = b.m, hud = this.ctx.hud;
    const i = aim && aim.station >= 0 ? aim.station : -1;
    const T = i >= 0 ? b.T[i] : b.maxT();
    const fw = m.forge;
    const st = forgeState(m, T);
    const stLabel = { forge: '✔ Forging heat', 'too-cold': '⚠ Too cold', cold: '❄ Cold', burning: '🔥 Burning!', molten: '☠ Molten', 'cold-work': 'Cold-workable', 'no-forge': '✖ Not forgeable' }[st];
    const maxR = 1500;
    const L = b.length * 1000;
    let amin = 1e9, amax = 0, bmax = 0; for (let k = 0; k < b.N; k++) { amin = Math.min(amin, b.a[k]); amax = Math.max(amax, b.a[k]); bmax = Math.max(bmax, b.b[k]); }
    let sc = 0; for (let k = 0; k < b.N; k++) sc += b.sc[k]; sc /= b.N;
    const twistTurns = (b.tw[0]) / (Math.PI * 2);
    const ro = [
      { label: i >= 0 ? 'Temperature @ hammer' : 'Peak temperature', value: `${T.toFixed(0)} °C`, color: tempColorCss(T), bar: Math.min(1, T / maxR), barColor: tempColorCss(Math.max(600, T)), mark: fw ? fw[0] / maxR : null },
      { label: 'Colour / state', value: `${heatName(T)} · ${stLabel}` },
      { label: 'Forging window', value: fw ? `${fw[0]}–${fw[1]} °C` : (m.cold ? 'Cold work' : '—') },
      { label: 'Flow stress', value: `${flowStress(m, T, i >= 0 ? b.eps[i] : 0).toFixed(0)} MPa` },
      { label: 'Fire', value: `${this.fireT.toFixed(0)} °C${this.bellows > 0.05 ? ' 💨' : ''}`, color: tempColorCss(this.fireT) },
      { label: 'Bar L × W × T', value: `${L.toFixed(0)} × ${(bmax * 1000).toFixed(1)} × ${(amin * 1000).toFixed(1)}–${(amax * 1000).toFixed(1)} mm` },
      { label: 'Scale / hardness', value: `${(sc * 100).toFixed(0)}% · ${b.hardnessHRC().toFixed(0)} HRC` },
      { label: 'Blows · tool', value: `${b.blows} · ${this.tool === 'face' ? 'face' : 'peen'} · ${this.roll * 90}°${Math.abs(twistTurns) > 0.05 ? ` · ${twistTurns.toFixed(2)} turns` : ''}` },
    ];
    if (m.austenitize) ro.push({ label: 'Magnet test', value: T > 770 ? '🧲 non-magnetic (>Curie 770°C)' : '🧲 sticks' });
    if (b.layers) ro.push({ label: 'Layers', value: `${b.layers}` });
    hud.setReadouts(ro);
    const hints = {
      anvil: '<b>Hold LMB</b> raise hammer · <b>release</b> in the green zone · <b>Wheel/←→</b> slide bar · <b>R</b> rotate · <b>E</b> face/peen · <b>F</b> forge · <b>Q</b> quench',
      forge: '<b>B</b> bellows · <b>Wheel</b> push deeper · watch the colour, then <b>A</b> back to the anvil',
      temper: 'Hot air above the fire — watch the oxide colours run: straw → bronze → purple → blue. <b>A</b> to pull out',
      quench: 'Agitating in the bath… <b>Q</b> to pull out',
      rest: '',
    };
    hud.setHint(hints[this.pose] || '');
  }

  // =============================================================== grading
  _finish() {
    const ctx = this.ctx, b = this.bar, m = b.m;
    if (b.maxT() > 250) { ctx.hud.toast('Let the piece cool (quench it or wait) before grading', 'bad'); return; }
    const stats = [];
    let q = 0.55;
    const target = this.targetId ? TARGETS[this.targetId] : null;
    if (target) {
      let err = 0, n = 0;
      const L = b.length; let s = 0;
      for (let i = 0; i < b.N; i++) {
        const u = (s + b.ds[i] / 2) / L; s += b.ds[i];
        const [ta, tb] = target.fn(u);
        const A = this.roll % 2 ? b.b[i] : b.a[i], B = this.roll % 2 ? b.a[i] : b.b[i];
        if (ta != null) { err += Math.min(1, Math.abs(A - ta) / Math.max(0.0025, ta * 0.35)); n++; }
        if (tb != null) { err += Math.min(1, Math.abs(B - tb) / Math.max(0.0025, tb * 0.35)); n++; }
      }
      let shape = n ? 1 - err / n : 0.5;
      if (target.twist) { const turns = Math.abs(b.tw[0]) / (Math.PI * 2); shape = Math.min(1, turns) * 0.7 + shape * 0.3; stats.push(['Twist', `${turns.toFixed(2)} turns`]); }
      stats.push(['Shape match', `${(shape * 100).toFixed(0)}%`]);
      q = shape * 0.75 + 0.25;
    } else {
      stats.push(['Free forging', `${b.blows} blows`]);
      q = Math.min(1, 0.45 + this.history.perfect / Math.max(1, b.blows) * 0.6);
    }
    stats.push(['Perfect blows', `${this.history.perfect} / ${this.history.blows}`]);
    q += Math.min(0.08, this.history.perfect * 0.006);
    if (this.history.cracks) { q -= 0.12 * this.history.cracks; stats.push(['Cracks', `${this.history.cracks}`]); }
    if (this.history.overheat > 2) { q -= 0.1; stats.push(['Burnt (overheated)', `${this.history.overheat.toFixed(1)} s`]); }
    const needHT = this.contract?.target?.heatTreat;
    const hrc = b.hardnessHRC();
    let hard = 0, pk = 0; for (let i = 0; i < b.N; i++) { hard += b.hard[i]; pk += b.pk[i]; } hard /= b.N; pk /= b.N;
    if (m.hardenable) stats.push(['Hardness', `${hrc.toFixed(0)} HRC${hard > 0.5 ? (pk > 180 ? ' (tempered)' : ' (untempered!)') : ''}`]);
    if (needHT) {
      const ok = hard > 0.5 && pk > 190 && pk < 340;
      q = q * 0.7 + (ok ? 0.3 : hard > 0.5 ? 0.12 : 0);
      stats.push(['Heat treatment', ok ? '✔ hardened & tempered' : hard > 0.5 ? 'hardened, temper off' : '✖ not hardened']);
    }
    if (b.layers) { stats.push(['Damascus layers', `${b.layers}`]); q += Math.min(0.1, Math.log2(b.layers / 16) * 0.025); }
    stats.push(['Final length', `${(b.length * 1000).toFixed(0)} mm (from 220)`]);
    stats.push(['Mass conserved', `${(b.mass * 1000).toFixed(1)} g`]);
    const r = ctx.game.complete({ station: 'forge', metal: this.metalId, quality: q, title: target ? target.label : 'Free forging' });
    ctx.audio.ui(r.grade === 'S' || r.grade === 'A' ? 'perfect' : 'good');
    this._setPose('rest');
    ctx.hud.showResult({ title: `${m.name} — ${target ? target.label : 'Free forging'}`, grade: r.grade, stats, reward: r.reward, onClose: () => { this._newBar(this.metalId); } });
  }
}
