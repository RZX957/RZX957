// The basement of Omnivore AI's scanning facility. Everything is built from
// primitives + procedural canvas textures (placeholder art, swap freely).
import * as THREE from 'three';
import { RoomEnvironment } from 'three';
import { mulberry32 } from './rng.js';

export const DESK_Y = 0.75;

function canvasTex(w, h, draw, repeat = [1, 1], srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function noiseFill(g, w, h, base, amt, rng, speck = 0) {
  const img = g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const n = (rng() - 0.5) * amt;
    const s = speck && rng() < speck ? -40 : 0;
    img.data[i * 4] = base[0] + n + s;
    img.data[i * 4 + 1] = base[1] + n + s;
    img.data[i * 4 + 2] = base[2] + n + s;
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
}

function concreteTex() {
  const rng = mulberry32(5);
  return canvasTex(512, 512, (g, w, h) => {
    noiseFill(g, w, h, [118, 116, 112], 26, rng, 0.01);
    // blotches
    for (let i = 0; i < 70; i++) {
      const x = rng() * w, y = rng() * h, r = 20 + rng() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const a = rng() * 0.12;
      gr.addColorStop(0, rng() < 0.5 ? `rgba(60,55,50,${a})` : `rgba(170,165,160,${a})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // saw-cut seams
    g.strokeStyle = 'rgba(40,38,36,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 1); g.lineTo(w, 1); g.moveTo(1, 0); g.lineTo(1, h); g.stroke();
  }, [4, 6]);
}

function blockWallTex() {
  const rng = mulberry32(7);
  return canvasTex(512, 512, (g, w, h) => {
    noiseFill(g, w, h, [150, 156, 152], 18, rng);
    g.strokeStyle = 'rgba(80,84,82,0.7)'; g.lineWidth = 4;
    const bh = 64, bw = 128;
    for (let y = 0; y <= h; y += bh) {
      g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke();
      const off = (y / bh) % 2 ? bw / 2 : 0;
      for (let x = off; x <= w; x += bw) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + bh); g.stroke(); }
    }
    // grime at bottom
    const gr = g.createLinearGradient(0, h * 0.7, 0, h);
    gr.addColorStop(0, 'rgba(50,45,40,0)'); gr.addColorStop(1, 'rgba(50,45,40,0.25)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, [6, 2.5]);
}

function woodTex() {
  const rng = mulberry32(11);
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#6b4a2f'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y++) {
      const v = Math.sin(y * 0.18 + Math.sin(y * 0.031) * 4) * 0.5 + 0.5;
      g.fillStyle = `rgba(${40 + v * 30},${25 + v * 18},${12 + v * 8},${0.25 + rng() * 0.2})`;
      g.fillRect(0, y, w, 1);
    }
    for (let i = 0; i < 2000; i++) {
      g.fillStyle = `rgba(30,18,8,${rng() * 0.15})`;
      g.fillRect(rng() * w, rng() * h, 10 + rng() * 60, 1);
    }
  }, [1, 1]);
}

function meshTex() {
  // diamond wire mesh with alpha for a see-through office bin
  return canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#fff'; g.lineWidth = 7;
    const s = 32;
    for (let i = -h; i < w + h; i += s) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i + h, h); g.stroke();
      g.beginPath(); g.moveTo(i, h); g.lineTo(i + h, 0); g.stroke();
    }
  }, [10, 3], false);
}

function screenTex(lines, color = '#4dff9a') {
  const t = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#020a06'; g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    g.font = '700 46px Oswald, Impact, sans-serif';
    g.fillText(lines[0], 24, 70);
    g.font = '28px "Special Elite", monospace';
    lines.slice(1).forEach((l, i) => g.fillText(l, 24, 120 + i * 40));
    for (let y = 0; y < h; y += 4) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, w, 2); }
  });
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const BOOK_COLORS = [0x7a1f1f, 0x1f3a5a, 0x2f4f2f, 0x5a4a1f, 0x3a2a4a, 0x8a6a3a, 0x1a1a1a, 0x6a2a1a, 0x204040, 0x9a8a6a];

export class World {
  constructor(scene, renderer, quality) {
    this.scene = scene;
    this.renderer = renderer;
    this.quality = quality;
    this.boxes = [];
    this.bins = [];
    this.anim = [];
    this.time = 0;
    this._build();
  }

  addBox(mesh, tag = 'box') {
    mesh.updateWorldMatrix(true, false);
    const bb = new THREE.Box3().setFromObject(mesh);
    this.boxes.push({ min: bb.min.clone(), max: bb.max.clone(), tag });
  }

  _build() {
    const S = this.scene;
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envTex = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    S.environment = envTex;
    S.environmentIntensity = 0.32;
    S.background = new THREE.Color(0x14171b);
    S.fog = new THREE.Fog(0x14171b, 7, 15);

    // ---- lights
    const hemi = new THREE.HemisphereLight(0xcfe2ff, 0x2a2522, 0.55);
    S.add(hemi);
    const key = new THREE.DirectionalLight(0xf2f6ff, 1.9);
    key.position.set(1.2, 3.1, -1.2);
    key.target.position.set(0, 0, -2.5);
    key.castShadow = true;
    const sm = this.quality.shadowMap;
    key.shadow.mapSize.set(sm, sm);
    key.shadow.camera.left = -3; key.shadow.camera.right = 3;
    key.shadow.camera.top = 4.5; key.shadow.camera.bottom = -3.5;
    key.shadow.camera.near = 0.5; key.shadow.camera.far = 8;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
    key.shadow.radius = 4;
    S.add(key, key.target);
    this.key = key;

    const lamp = new THREE.SpotLight(0xffc98a, 6, 3.2, 0.75, 0.6, 1.6);
    lamp.position.set(0.55, 1.45, -0.05);
    lamp.target.position.set(0.05, DESK_Y, -0.1);
    S.add(lamp, lamp.target);

    const scanGlow = new THREE.PointLight(0x46ffb0, 4, 5, 1.8);
    scanGlow.position.set(0, 1.4, -7.2);
    S.add(scanGlow);
    this.scanGlow = scanGlow;

    // ---- room
    const floorMat = new THREE.MeshStandardMaterial({ map: concreteTex(), roughness: 0.82, metalness: 0.0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 12.5), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, -3.75);
    floor.receiveShadow = true;
    S.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ map: blockWallTex(), roughness: 0.9 });
    const mkWall = (w, h, x, y, z, ry) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
      m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; S.add(m); return m;
    };
    mkWall(8, 3.2, 0, 1.6, -10, 0);
    mkWall(12.5, 3.2, -4, 1.6, -3.75, Math.PI / 2);
    mkWall(12.5, 3.2, 4, 1.6, -3.75, -Math.PI / 2);
    mkWall(8, 3.2, 0, 1.6, 2.5, Math.PI);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(8, 12.5), new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 1 }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(0, 3.2, -3.75); S.add(ceil);
    // safety stripe on floor
    const stripeTex = canvasTex(256, 32, (g, w, h) => {
      g.fillStyle = '#d9a400'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#151515';
      for (let x = -h; x < w; x += 40) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 20, 0); g.lineTo(x + 40, 0); g.lineTo(x + 20, h); g.fill(); }
    }, [12, 1]);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 0.12), new THREE.MeshStandardMaterial({ map: stripeTex, roughness: 0.7 }));
    stripe.rotation.x = -Math.PI / 2; stripe.position.set(0, 0.002, -6.2); stripe.receiveShadow = true; S.add(stripe);

    // fluorescent panels
    const panelMat = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xe8f0ff, emissiveIntensity: 2.2 });
    for (let z = -8; z <= 1; z += 3) for (const x of [-1.6, 1.6]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.3), panelMat);
      p.position.set(x, 3.17, z); S.add(p);
    }
    this.panelMat = panelMat;

    this._buildDesk();
    this._buildAtmosphere(panelMat);
    this._buildShelves();
    this._buildScanner();
    this._buildFan();
    this.binTemplates = { mesh: this._makeMeshBinMaterials() };
  }

  // Fake volumetric light shafts + floating dust that drifts with the fan's wind.
  _buildAtmosphere() {
    const S = this.scene;
    const shaftTex = canvasTex(64, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(255,255,255,0.9)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      const gx = g.createLinearGradient(0, 0, w, 0);
      gx.addColorStop(0, 'rgba(0,0,0,1)'); gx.addColorStop(0.5, 'rgba(0,0,0,0)'); gx.addColorStop(1, 'rgba(0,0,0,1)');
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = gx; g.fillRect(0, 0, w, h);
    });
    shaftTex.wrapS = shaftTex.wrapT = THREE.ClampToEdgeWrapping;
    const shaftMat = new THREE.MeshBasicMaterial({ map: shaftTex, color: 0xcfe0ff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (let z = -8; z <= -2; z += 3) for (const x of [-1.6, 1.6]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.3, 3.1, 20, 1, true), shaftMat);
      cone.position.set(x, 1.6, z);
      S.add(cone);
    }
    // dust motes
    const N = this.quality.shelfBooks > 1000 ? 420 : 220;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3);
    const rng = mulberry32(21);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (rng() - 0.5) * 4.5; pos[i * 3 + 1] = 0.2 + rng() * 2.7; pos[i * 3 + 2] = -7 + rng() * 7.2;
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = canvasTex(32, 32, (c, w, h) => {
      const gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = gr; c.fillRect(0, 0, w, h);
    });
    const m = new THREE.PointsMaterial({ map: dot, size: 0.012, color: 0xfff4e0, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    this.dust = new THREE.Points(g, m);
    this.dust.frustumCulled = false;
    this.dustSeed = new Float32Array(N).map(() => rng() * 100);
    S.add(this.dust);
  }

  _updateDust(dt, t) {
    const a = this.dust.geometry.attributes.position;
    const arr = a.array, n = a.count;
    const wx = (this.windX || 0) * 0.55;
    for (let i = 0; i < n; i++) {
      const sd = this.dustSeed[i];
      arr[i * 3] += (Math.sin(t * 0.3 + sd) * 0.02 + wx) * dt;
      arr[i * 3 + 1] += Math.sin(t * 0.21 + sd * 1.7) * 0.012 * dt;
      arr[i * 3 + 2] += Math.cos(t * 0.17 + sd) * 0.015 * dt;
      if (arr[i * 3] > 2.25) arr[i * 3] -= 4.5;
      if (arr[i * 3] < -2.25) arr[i * 3] += 4.5;
    }
    a.needsUpdate = true;
  }

  _buildDesk() {
    const S = this.scene;
    const wood = new THREE.MeshStandardMaterial({ map: woodTex(), roughness: 0.55, metalness: 0.0 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 0.45, metalness: 0.8 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.75), wood);
    top.position.set(0, DESK_Y - 0.02, -0.08);
    top.castShadow = true; top.receiveShadow = true;
    S.add(top); this.addBox(top, 'desk');
    this.deskTop = top;
    for (const [x, z] of [[-0.7, -0.4], [0.7, -0.4], [-0.7, 0.25], [0.7, 0.25]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, DESK_Y - 0.04, 0.05), metal);
      leg.position.set(x, (DESK_Y - 0.04) / 2, z); leg.castShadow = true; S.add(leg);
    }
    const modesty = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.45, 0.02), metal);
    modesty.position.set(0, DESK_Y - 0.3, -0.43); modesty.castShadow = true; S.add(modesty); this.addBox(modesty);

    // book stack (left). Its height shrinks as the job progresses.
    this.bookStack = new THREE.Group();
    this.bookStack.position.set(-0.58, DESK_Y, -0.05);
    this.bookStack.rotation.y = 0.25;
    S.add(this.bookStack);

    // rotary phone placeholder (right)
    const phone = new THREE.Group();
    const red = new THREE.MeshStandardMaterial({ color: 0x8e1b16, roughness: 0.35, metalness: 0.05 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.2), red);
    base.position.y = 0.04; base.castShadow = true; phone.add(base);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 24), new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.4 }));
    dial.rotation.x = -0.6; dial.position.set(0, 0.08, 0.05); phone.add(dial);
    const handset = new THREE.Group();
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.16, 4, 10), red);
    bar.rotation.z = Math.PI / 2; handset.add(bar);
    for (const sx of [-0.09, 0.09]) { const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.04, 14), red); cup.position.set(sx, -0.02, 0); handset.add(cup); }
    handset.position.set(0, 0.115, -0.02);
    handset.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    phone.add(handset);
    phone.position.set(0.52, DESK_Y, -0.32); phone.rotation.y = -0.5; phone.scale.setScalar(0.85);
    S.add(phone);
    this.phone = phone; this.handset = handset;
    this.addBox(base);

    // desk lamp
    const lampG = new THREE.Group();
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 20), metal); lampG.add(lb);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.6, 8), metal);
    arm.position.set(0, 0.3, 0); arm.rotation.z = 0.2; lampG.add(arm);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.12, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x1c4a3a, metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide }));
    shade.position.set(-0.06, 0.6, 0); shade.rotation.z = 0.9; lampG.add(shade);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), new THREE.MeshStandardMaterial({ emissive: 0xffd9a0, emissiveIntensity: 4, color: 0 }));
    bulb.position.set(-0.09, 0.57, 0); lampG.add(bulb);
    lampG.position.set(0.62, DESK_Y, 0.1);
    lampG.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    S.add(lampG);

    // desktop shredder (front-left)
    const shred = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.13), new THREE.MeshStandardMaterial({ color: 0x1a1b1e, roughness: 0.4, metalness: 0.3 }));
    body.position.y = 0.06; body.castShadow = true; body.receiveShadow = true; shred.add(body);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.004, 0.012), new THREE.MeshBasicMaterial({ color: 0x000000 }));
    slot.position.set(0, 0.121, 0); shred.add(slot);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshStandardMaterial({ emissive: 0x33ff66, emissiveIntensity: 3, color: 0 }));
    led.position.set(0.12, 0.1, 0.066); shred.add(led);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.03), new THREE.MeshBasicMaterial({ map: canvasTex(256, 64, (g, w, h) => { g.fillStyle = '#1a1b1e'; g.fillRect(0, 0, w, h); g.fillStyle = '#d9a400'; g.font = '700 40px Oswald, Impact'; g.fillText('SHRED-O-MATIC', 6, 46); }) }));
    label.position.set(-0.05, 0.07, 0.066); shred.add(label);
    shred.position.set(-0.34, DESK_Y, -0.3);
    shred.rotation.y = 0.25;
    S.add(shred);
    this.shredder = shred; this.shredLed = led;
    this.addBox(body);
  }

  setBookStack(count) {
    const g = this.bookStack;
    while (g.children.length) { const c = g.children.pop(); c.geometry.dispose(); }
    const rng = mulberry32(count * 13 + 1);
    let y = 0;
    const n = Math.min(count, 12);
    for (let i = 0; i < n; i++) {
      const h = 0.03 + rng() * 0.03;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.17 + rng() * 0.05, h, 0.24 + rng() * 0.04),
        this._bookMat(BOOK_COLORS[Math.floor(rng() * BOOK_COLORS.length)]));
      b.position.set((rng() - 0.5) * 0.02, y + h / 2, (rng() - 0.5) * 0.02);
      b.rotation.y = (rng() - 0.5) * 0.25;
      b.castShadow = true; b.receiveShadow = true;
      g.add(b);
      y += h;
    }
  }

  _bookMat(color) {
    this._bm = this._bm || {};
    if (!this._bm[color]) {
      const pages = new THREE.MeshStandardMaterial({ color: 0xe9e1cc, roughness: 0.9 });
      const cover = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
      // box face order: +x -x +y -y +z -z  -> pages on 3 sides, cover top/bottom/spine
      this._bm[color] = [pages, cover, cover, cover, pages, pages];
    }
    return this._bm[color];
  }

  _buildShelves() {
    const S = this.scene;
    const rng = mulberry32(3);
    const metal = new THREE.MeshStandardMaterial({ color: 0x5a6068, roughness: 0.6, metalness: 0.6 });
    const bookGeo = new THREE.BoxGeometry(1, 1, 1);
    const bookMat = new THREE.MeshStandardMaterial({ roughness: 0.7 });
    const maxBooks = this.quality.shelfBooks;
    const books = new THREE.InstancedMesh(bookGeo, bookMat, maxBooks);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    let k = 0;
    for (const side of [-1, 1]) {
      for (let unit = 0; unit < 4; unit++) {
        const z = -2.2 - unit * 1.9;
        const x = side * 3.7;
        for (let lvl = 0; lvl < 5; lvl++) {
          const y = 0.25 + lvl * 0.55;
          const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.03, 1.8), metal);
          shelf.position.set(x, y, z); shelf.receiveShadow = true; S.add(shelf);
          let bz = z - 0.85;
          while (bz < z + 0.85 && k < maxBooks) {
            const t = 0.025 + rng() * 0.035, h = 0.26 + rng() * 0.16, d = 0.2 + rng() * 0.08;
            if (rng() < 0.06) { bz += 0.08; continue; } // gaps: books already shredded
            q.setFromEuler(new THREE.Euler(rng() < 0.08 ? side * 0.25 : 0, 0, 0));
            m4.compose(new THREE.Vector3(x - side * (0.2 - d / 2), y + 0.015 + h / 2, bz + t / 2), q, new THREE.Vector3(d, h, t));
            books.setMatrixAt(k, m4);
            col.setHex(BOOK_COLORS[Math.floor(rng() * BOOK_COLORS.length)]).multiplyScalar(0.6 + rng() * 0.6);
            books.setColorAt(k, col);
            k++; bz += t + 0.002;
          }
        }
        for (const dz of [-0.9, 0.9]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 2.6, 0.04), metal);
          post.position.set(x - side * 0.2, 1.3, z + dz); S.add(post);
        }
      }
    }
    books.count = k;
    books.instanceMatrix.needsUpdate = true;
    S.add(books);
  }

  _buildScanner() {
    const S = this.scene;
    const g = new THREE.Group();
    const shell = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.3, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.5, metalness: 0.6 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.7, 1.2), shell);
    body.position.y = 0.85; body.castShadow = true; body.receiveShadow = true; g.add(body);
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.35, 0.05), dark);
    mouth.position.set(0, 0.95, 0.61); g.add(mouth);
    const slit = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.03, 0.02), new THREE.MeshStandardMaterial({ emissive: 0x46ffb0, emissiveIntensity: 5, color: 0 }));
    slit.position.set(0, 0.95, 0.64); g.add(slit);
    this.scanSlit = slit;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), new THREE.MeshBasicMaterial({ map: screenTex(['OMNIVORE AI', 'BOOKSCAN 9000', 'INGESTING... 99.7%']), toneMapped: false }));
    scr.position.set(0.75, 1.45, 0.61); g.add(scr);
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.25), new THREE.MeshBasicMaterial({ map: canvasTex(512, 128, (c, w, h) => { c.fillStyle = '#d8dde3'; c.fillRect(0, 0, w, h); c.fillStyle = '#15181c'; c.font = '700 84px Oswald, Impact'; c.fillText('OMNIVORE', 20, 100); c.fillStyle = '#2bd38a'; c.beginPath(); c.arc(470, 64, 26, 0, Math.PI * 2); c.fill(); }) }));
    logo.position.set(-0.6, 1.45, 0.61); g.add(logo);
    // conveyor feeding books in
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 3.2), dark);
    belt.position.set(0, 0.85, 2.2); belt.castShadow = true; g.add(belt);
    this.beltBooks = [];
    for (let i = 0; i < 6; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.32), this._bookMat(BOOK_COLORS[i % BOOK_COLORS.length]));
      b.position.set(0, 0.905, 0.7 + i * 0.55); b.castShadow = true; g.add(b);
      this.beltBooks.push(b);
    }
    g.position.set(-0.6, 0, -8.4);
    S.add(g);
    this.scanner = g;
    this.addBox(body);
  }

  _buildFan() {
    const S = this.scene;
    const g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0xe6e2d6, roughness: 0.5, metalness: 0.2 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.2, metalness: 1 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 10), chrome); pole.position.y = 0.55; g.add(pole);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.05, 24), m); base.position.y = 0.025; g.add(base);
    const head = new THREE.Group(); head.position.y = 1.15; g.add(head);
    const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.14, 16), m); motor.rotation.x = Math.PI / 2; motor.position.z = -0.08; head.add(motor);
    const cage = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.006, 6, 40), chrome); head.add(cage);
    const blades = new THREE.Group(); head.add(blades);
    for (let i = 0; i < 3; i++) {
      const bl = new THREE.Mesh(new THREE.CircleGeometry(0.1, 10, 0, 1.1), new THREE.MeshStandardMaterial({ color: 0x7fb8d8, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
      bl.rotation.z = i * 2.094; bl.position.z = 0.01; blades.add(bl);
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.visible = false;
    S.add(g);
    this.fan = g; this.fanHead = head; this.fanBlades = blades;
  }

  setWind(wx) {
    // put the fan on the side the wind blows from
    this.windX = wx;
    if (!wx) { this.fan.visible = false; return; }
    this.fan.visible = true;
    const side = wx > 0 ? -1 : 1;
    this.fan.position.set(side * 2.3, 0, -2.4);
    this.fan.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
  }

  _makeMeshBinMaterials() {
    const mt = meshTex();
    return {
      wire: new THREE.MeshStandardMaterial({ color: 0x2a2d31, metalness: 0.85, roughness: 0.35, alphaMap: mt, alphaTest: 0.04, alphaToCoverage: true, transparent: false, side: THREE.DoubleSide }),
      rim: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 1, roughness: 0.25 }),
      bottom: new THREE.MeshStandardMaterial({ color: 0x24272b, metalness: 0.7, roughness: 0.5 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd4a017, metalness: 1, roughness: 0.2, emissive: 0x3a2a00 }),
      plastic: new THREE.MeshStandardMaterial({ color: 0x1f6b45, roughness: 0.55 }),
    };
  }

  // def: {x, z, h, rTop, rBot, vx, minX, maxX, kind: 'mesh'|'gold'|'plastic', value}
  addBin(def) {
    const M = this.binTemplates.mesh;
    const g = new THREE.Group();
    const segs = this.quality.binSegments;
    const wallMat = def.kind === 'plastic' ? M.plastic : M.wire;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(def.rTop, def.rBot, def.h, segs, 1, true), wallMat);
    wall.position.y = def.h / 2; wall.castShadow = true; wall.receiveShadow = true; g.add(wall);
    const rimMat = def.kind === 'gold' ? M.gold : M.rim;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(def.rTop, 0.008, 8, segs), rimMat);
    rim.rotation.x = Math.PI / 2; rim.position.y = def.h; rim.castShadow = true; g.add(rim);
    const band = new THREE.Mesh(new THREE.TorusGeometry(def.rBot + 0.002, 0.006, 6, segs), rimMat);
    band.rotation.x = Math.PI / 2; band.position.y = 0.01; g.add(band);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(def.rBot, segs), M.bottom);
    bottom.rotation.x = -Math.PI / 2; bottom.position.y = 0.004; bottom.receiveShadow = true; g.add(bottom);
    // contact shadow blob so the bin feels grounded even on low shadow quality
    const blob = new THREE.Mesh(new THREE.CircleGeometry(def.rBot * 1.6, 24), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.35, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.003; g.add(blob);
    g.position.set(def.x, 0, def.z);
    this.scene.add(g);
    const bin = { ...def, y: 0, group: g, rim, wobble: 0, wobbleV: 0 };
    this.bins.push(bin);
    return bin;
  }

  clearBins() {
    for (const b of this.bins) {
      this.scene.remove(b.group);
      b.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    }
    this.bins.length = 0;
  }

  hitBin(bin, strength) {
    bin.wobbleV += Math.min(strength, 4) * 0.6;
  }

  update(dt, t) {
    this.time = t;
    // scanner slit pulse + belt
    this.scanSlit.material.emissiveIntensity = 3.5 + Math.sin(t * 7) * 1.5;
    this.scanGlow.intensity = 3 + Math.sin(t * 7) * 1.0;
    for (const b of this.beltBooks) {
      b.position.z -= dt * 0.25;
      if (b.position.z < 0.65) b.position.z += 3.3;
    }
    this._updateDust(dt, t);
    // panel flicker, very occasionally
    this.panelMat.emissiveIntensity = Math.random() < 0.004 ? 0.6 : 2.2;
    if (this.fan.visible) {
      this.fanBlades.rotation.z += dt * 30;
      this.fanHead.rotation.y = Math.sin(t * 0.5) * 0.15;
    }
    for (const b of this.bins) {
      b.group.position.x = b.x;
      // spring wobble
      b.wobbleV += (-b.wobble * 120 - b.wobbleV * 9) * dt;
      b.wobble += b.wobbleV * dt;
      b.group.rotation.z = b.wobble * 0.05;
      b.group.rotation.x = b.wobble * 0.03;
    }
  }
}
