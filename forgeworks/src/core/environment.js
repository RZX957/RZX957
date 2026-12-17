// The workshop: a long dark smithy/fab shop. Procedural canvas textures (no asset files),
// image-based lighting from a custom PMREM'd "studio-workshop" scene so polished metal
// has something beautiful to reflect, a cool window key light with soft shadows,
// floating dust motes in the light shafts.
import * as THREE from 'three';

export const STATIONS_X = { press: -10, foundry: -5, forge: 0, weld: 5, grind: 10 };

function canvasTex(w, h, draw, { repeat = [1, 1], srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(...repeat);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function concrete(g, w, h) {
  const r = rng(7);
  g.fillStyle = '#4a4744'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 26000; i++) {
    const v = 50 + r() * 40 | 0;
    g.fillStyle = `rgba(${v},${v - 2},${v - 5},${0.08 + r() * 0.15})`;
    const s = r() * 3 + 0.5; g.fillRect(r() * w, r() * h, s, s);
  }
  // stains, scorch marks and oil
  for (let i = 0; i < 40; i++) {
    const x = r() * w, y = r() * h, rad = 10 + r() * 70;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const dark = r() < 0.6;
    gr.addColorStop(0, dark ? 'rgba(15,12,10,0.35)' : 'rgba(120,110,95,0.12)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  // expansion joints
  g.strokeStyle = 'rgba(20,18,16,0.7)'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, 1); g.lineTo(w, 1); g.moveTo(1, 0); g.lineTo(1, h); g.stroke();
}

function bricks(g, w, h) {
  const r = rng(3);
  g.fillStyle = '#2a211d'; g.fillRect(0, 0, w, h);
  const bh = h / 16, bw = w / 6;
  for (let row = 0; row < 16; row++) {
    const off = (row % 2) * bw / 2;
    for (let col = -1; col < 7; col++) {
      const x = col * bw + off, y = row * bh;
      const v = 0.75 + r() * 0.35;
      const sootK = Math.max(0, 1 - row / 9) * 0.5; // soot near the ceiling
      const rr = (92 * v) * (1 - sootK) | 0, gg = (52 * v) * (1 - sootK) | 0, bb = (40 * v) * (1 - sootK) | 0;
      g.fillStyle = `rgb(${rr},${gg},${bb})`;
      g.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      for (let k = 0; k < 30; k++) {
        g.fillStyle = `rgba(0,0,0,${r() * 0.15})`;
        g.fillRect(x + 2 + r() * (bw - 6), y + 2 + r() * (bh - 6), 2, 2);
      }
    }
  }
}

function roughnessNoise(g, w, h) {
  const r = rng(11);
  g.fillStyle = '#b0b0b0'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 12000; i++) {
    const v = 120 + r() * 120 | 0;
    g.fillStyle = `rgba(${v},${v},${v},0.25)`;
    g.fillRect(r() * w, r() * h, 2 + r() * 4, 2 + r() * 4);
  }
  for (let i = 0; i < 25; i++) { // polished, worn walking paths
    g.fillStyle = 'rgba(60,60,60,0.25)';
    g.beginPath(); g.ellipse(r() * w, r() * h, 30 + r() * 60, 10 + r() * 30, r() * 3, 0, Math.PI * 2); g.fill();
  }
}

/** Builds a softbox "workshop" scene and pre-filters it into an env map. */
function buildEnvMap(renderer) {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(30, 10, 14), new THREE.MeshBasicMaterial({ color: 0x0d0b0a, side: THREE.BackSide }));
  room.position.y = 4;
  env.add(room);
  const panel = (w, h, color, intensity, pos, rot) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos); if (rot) m.rotation.set(...rot); env.add(m);
  };
  // tall cool windows along the back wall
  for (let x = -12; x <= 12; x += 4) panel(2.2, 3.2, 0xbcd4ff, 2.6, [x, 4.2, -6.9]);
  // overhead strip lights
  for (let x = -10; x <= 10; x += 5) panel(0.3, 4, 0xfff1dc, 7, [x, 8.9, 0], [Math.PI / 2, 0, 0]);
  // warm forge glow and a big bounce card
  panel(3, 1.2, 0xff6a1a, 6, [0, 1.2, -6.8]);
  panel(8, 3, 0x8a7a66, 0.5, [0, 2, 6.9]);
  // floor bounce
  panel(30, 14, 0x2a2622, 0.6, [0, -0.99, 0], [-Math.PI / 2, 0, 0]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  return rt.texture;
}

export function buildWorkshop(engine) {
  const { scene, renderer } = engine;
  scene.background = new THREE.Color(0x060504);
  scene.fog = new THREE.FogExp2(0x0b0908, 0.03);
  scene.environment = buildEnvMap(renderer);
  scene.environmentIntensity = 0.55;

  const group = new THREE.Group();
  scene.add(group);

  // floor
  const floorTex = canvasTex(1024, 1024, concrete, { repeat: [8, 4] });
  const floorRough = canvasTex(512, 512, roughnessNoise, { repeat: [8, 4], srgb: false });
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(32, 16),
    new THREE.MeshStandardMaterial({ map: floorTex, roughnessMap: floorRough, roughness: 0.9, metalness: 0.0, envMapIntensity: 0.4 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // walls
  const brickTex = canvasTex(1024, 1024, bricks, { repeat: [8, 1.3] });
  const wallMat = new THREE.MeshStandardMaterial({ map: brickTex, roughness: 0.95, envMapIntensity: 0.25 });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(32, 8), wallMat);
  back.position.set(0, 4, -4.5); back.receiveShadow = true; group.add(back);
  const sideL = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), wallMat);
  sideL.position.set(-16, 4, 3.5); sideL.rotation.y = Math.PI / 2; group.add(sideL);
  const sideR = sideL.clone(); sideR.position.x = 16; sideR.rotation.y = -Math.PI / 2; group.add(sideR);

  // window frames with glowing panes on back wall (emissive -> bloom -> light shafts feel)
  const paneMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fbaff).multiplyScalar(2.2) });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 0.8 });
  for (let x = -12; x <= 12; x += 6) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), paneMat);
    pane.position.set(x + 3, 4.6, -4.48); group.add(pane);
    for (const dy of [-1.1, 0, 1.1]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, 0.06), frameMat);
      bar.position.set(x + 3, 4.6 + dy, -4.45); group.add(bar);
    }
    for (const dx of [-0.8, 0, 0.8]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.3, 0.06), frameMat);
      bar.position.set(x + 3 + dx, 4.6, -4.45); group.add(bar);
    }
  }

  // timber beams and posts
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.85 });
  for (let x = -15; x <= 15; x += 5) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.35, 9), woodMat);
    beam.position.set(x, 6.2, 0); beam.castShadow = true; group.add(beam);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.25, 6.2, 0.25), woodMat);
    post.position.set(x + 2.5, 3.1, -4.2); post.castShadow = true; group.add(post);
  }

  // lights
  const hemi = new THREE.HemisphereLight(0x8090a8, 0x201612, 0.35);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xc8d8ff, 1.4);
  key.position.set(4, 9, -8);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -14; key.shadow.camera.right = 14;
  key.shadow.camera.top = 8; key.shadow.camera.bottom = -8;
  key.shadow.camera.near = 1; key.shadow.camera.far = 30;
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  scene.add(key);
  scene.add(key.target);

  // a work lamp over every station. Only ONE shadow-casting "hero" spot exists; it follows
  // the active station (see focus()), the others are unshadowed fill. Shadow passes: 2 not 6.
  const lamps = {};
  const hero = new THREE.SpotLight(0xffe2b8, 7, 9, 0.62, 0.6, 1.6);
  hero.castShadow = true;
  hero.shadow.mapSize.set(2048, 2048);
  hero.shadow.bias = -0.0004; hero.shadow.normalBias = 0.01;
  scene.add(hero, hero.target);
  for (const [id, x] of Object.entries(STATIONS_X)) {
    const lamp = new THREE.SpotLight(0xffe2b8, 7, 9, 0.62, 0.6, 1.6);
    lamp.position.set(x + 0.4, 4.2, 1.6);
    lamp.target.position.set(x, 0.8, 0);
    lamps[id] = lamp;
    scene.add(lamp, lamp.target);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.22, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b3a2c, metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide }));
    shade.position.copy(lamp.position); shade.position.y += 0.08; group.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe2b8).multiplyScalar(6) }));
    bulb.position.copy(lamp.position); group.add(bulb);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 2), new THREE.MeshBasicMaterial({ color: 0x111111 }));
    cord.position.set(lamp.position.x, lamp.position.y + 1.1, lamp.position.z); group.add(cord);
  }

  // dust motes drifting in the window light
  const N = 1400;
  const pos = new Float32Array(N * 3);
  const r = rng(99);
  for (let i = 0; i < N; i++) { pos[i * 3] = (r() - 0.5) * 28; pos[i * 3 + 1] = r() * 6; pos[i * 3 + 2] = -4 + r() * 8; }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xd8d0c0, size: 0.012, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);

  const focus = (id) => {
    for (const [k, l] of Object.entries(lamps)) l.intensity = k === id ? 0 : 7;
    const l = lamps[id]; if (!l) return;
    hero.position.copy(l.position); hero.target.position.copy(l.target.position); hero.target.updateMatrixWorld();
  };
  focus('forge');
  return {
    group, key, focus,
    update(dt, t) {
      const p = dustGeo.attributes.position.array;
      for (let i = 0; i < N; i++) {
        p[i * 3] += Math.sin(t * 0.3 + i) * 0.0006;
        p[i * 3 + 1] += 0.0015 * Math.sin(t * 0.2 + i * 1.7) - 0.0003;
        if (p[i * 3 + 1] < 0) p[i * 3 + 1] = 6;
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}

export { canvasTex, rng };
