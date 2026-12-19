// FOUNDRY — melt scrap in a propane crucible furnace, skim the dross, lift the crucible,
// tilt-pour a necking, glowing stream into an open mold, watch the 2.5D fill freeze
// (crust creeping in from the walls, last-to-freeze shrink dip), then knock out the
// still-glowing casting and get graded on its defects.
//
// Physics references (research/03-casting-molten.md):
//   melt      — lumped enthalpy G(T) = m·H(T) + C_cru·T, latent plateau at the melting
//               point (§2.1); furnace gas temperature set by throttle/blower (§1.1);
//               dross ∝ k·exp((T−T_l)/250) (oxidising flame/lid open increases it, §1.3);
//               hydrogen pickup ∝ superheat (§1.3); brass zinc flare above ~1000 °C.
//   pour      — tilt→head LUT, weir Q = C_d(2/3)w√(2g)h^1.5, continuity-necked tube (§3.3).
//   mold fill — virtual-pipe shallow water + enthalpy + mold heat sink (§3.5, §2.1).
//   defects   — misrun, cold shut, shrinkage, gas porosity, inclusions (§1.7).
//   reveal    — knock-out; casting mesh from the frozen heightfield; glow by blackbody.
import * as THREE from 'three';
import { Station } from './station.js';
import { STATIONS_X } from '../core/environment.js';
import { METALS } from '../core/metals.js';
import { blackbody, blackbodyChroma, heatName } from '../core/blackbody.js';
import { createHotMetalMaterial, addHeatAttribute } from '../core/hotmetal.js';
import { tempColorCss } from '../ui/hud.js';
import { createMoltenMaterial, setMoltenMetal, createFlameMaterial, refractoryTexture, drumTexture, sandTexture, woodTexture } from '../sim/foundry-molten.js';
import { MOLDS, MOLD_IDS, MOLD_MATERIALS, buildMoldShape, buildMoldGeometry, MoldSim, LiquidSurface, buildCastingGeometry, NX, NZ, DX, HX, HZ, MOLD_W, MOLD_D } from '../sim/foundry-mold.js';
import { CRU, CrucibleLUT, Melt, DrossField, PourStream, Droplets } from '../sim/foundry-pour.js';

// Casting-specific extras per metal (research/03 §1.4 table + materials.json "molten").
//  cl: liquid cp (J/kg·K)  shrink: volumetric solidification shrink %  (cast iron < 0: graphite expansion)
//  glowLiquid/glowCrust: game emissivity of clean liquid vs oxide (ε_oxide ≫ ε_metal)
//  drossK: oxidation rate /s at T_l   scrapDross: oxide skins brought in by scrap   gas: H/O pickup
export const FOUNDRY_METAL = {
  lead: { cl: 145, shrink: 3.5, oxide: [0.40, 0.34, 0.26], film: true, glowLiquid: 1.6, glowCrust: 2.0, drossK: 0.0035, scrapDross: 0.30, gas: 0.04, skin: 0.9, skinRate: 0.010, spangle: 0.7, sparks: 0, flux: 'tallow' },
  tin: { cl: 240, shrink: 2.8, oxide: [0.62, 0.58, 0.46], film: true, glowLiquid: 1.6, glowCrust: 2.0, drossK: 0.0025, scrapDross: 0.22, gas: 0.04, skin: 0.8, skinRate: 0.008, spangle: 1.0, sparks: 0, flux: 'tallow' },
  aluminum: { cl: 1180, shrink: 6.6, oxide: [0.40, 0.41, 0.43], glowLiquid: 0.22, glowCrust: 0.9, drossK: 0.006, scrapDross: 0.5, gas: 0.6, skin: 1.0, skinRate: 0.02, spangle: 0.25, sparks: 0, flux: 'degas' },
  copper: { cl: 495, shrink: 4.9, oxide: [0.10, 0.035, 0.025], glowLiquid: 1.5, glowCrust: 2.1, drossK: 0.004, scrapDross: 0.35, gas: 0.35, skin: 0.55, skinRate: 0.008, spangle: 0.2, sparks: 0.12, flux: 'charcoal' },
  brass: { cl: 450, shrink: 5.5, oxide: [0.82, 0.82, 0.78], glowLiquid: 1.5, glowCrust: 1.8, drossK: 0.005, scrapDross: 0.35, gas: 0.12, skin: 0.6, skinRate: 0.01, spangle: 0.25, sparks: 0.15, flux: 'borax', zinc: true },
  bronze: { cl: 480, shrink: 5.0, oxide: [0.12, 0.09, 0.06], glowLiquid: 1.5, glowCrust: 2.1, drossK: 0.003, scrapDross: 0.3, gas: 0.22, skin: 0.55, skinRate: 0.008, spangle: 0.3, sparks: 0.12, flux: 'borax' },
  silver: { cl: 310, shrink: 5.0, oxide: [0.16, 0.14, 0.14], glowLiquid: 1.4, glowCrust: 2.0, drossK: 0.0018, scrapDross: 0.15, gas: 0.4, skin: 0.3, skinRate: 0.004, spangle: 0.4, sparks: 0.04, flux: 'borax' },
  gold: { cl: 150, shrink: 5.5, oxide: [0.55, 0.42, 0.12], glowLiquid: 1.5, glowCrust: 1.8, drossK: 0.0003, scrapDross: 0.05, gas: 0.02, skin: 0.1, skinRate: 0.0, spangle: 0.35, sparks: 0, flux: 'borax' },
  castiron: { cl: 830, shrink: -1.0, oxide: [0.09, 0.08, 0.075], glowLiquid: 1.5, glowCrust: 1.9, drossK: 0.005, scrapDross: 0.45, gas: 0.1, skin: 0.7, skinRate: 0.01, spangle: 0.15, sparks: 1.0, flux: 'limestone' },
};
const METAL_LIST = Object.keys(FOUNDRY_METAL);
const TA = 20;

/** Physical property bundle shared by melt + mold sims. */
function castProps(id) {
  const m = METALS[id], c = FOUNDRY_METAL[id];
  const rho = m.density * 0.93; // liquid is ~7 % less dense
  const sigma = m.surfaceTension;
  const lc = Math.sqrt(sigma / (rho * 9.81));                  // capillary length
  const puddle = 2 * lc * Math.sin(140 / 2 * Math.PI / 180);    // sessile puddle height, θ ≈ 140°
  return {
    rho, Ts: m.melt, Tl: Math.max(m.liquidus, m.melt + 0.5), cs: m.cp, cl: c.cl, L: m.latent * 1000, k: m.k,
    beta: c.shrink / 100, mu: m.viscosity, muRef: 1, sigma, hFront: Math.max(0.0008, puddle * 0.25),
    eps: Math.max(0.08, m.emissivity), skinRate: c.skinRate, pour: m.pour,
  };
}

// ----------------------------------------------------------------------- layout
const _dunk = new THREE.Vector3();
const F = new THREE.Vector3(-1.3, 0, -0.5);   // furnace centre (station-local)
const DRUM_R = 0.25, DRUM_TOP = 0.525, PLINTH_TOP = 0.36, INNER_R = 0.17;
const TABLE = { x0: -0.48, x1: 1.34, z0: -0.42, z1: 0.22, top: 0.72 };
const SAND_Y = 0.743;
const MOLD_Z = -0.1;
const MOLD_X = { ingot: -0.25, bar: 0.07, coin: 0.39, gear: 0.71, sand: 1.04 };
const BUCKET = new THREE.Vector3(1.72, 0, 0.62);
const LIP_X = CRU.Ri + 0.006;
const EMIT_DT = 1 / 220;

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _col = new THREE.Color();
const _up = new THREE.Vector3(0, 1, 0);

function rnd(a, b) { return a + Math.random() * (b - a); }
function smooth(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
function gridIndex(n) {
  const idx = []; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  return idx;
}

export class FoundryStation extends Station {
  constructor(ctx) {
    super(ctx, { id: 'foundry', name: 'Foundry', x: STATIONS_X.foundry, icon: '🫗' });
    this.metalId = 'aluminum';
    this.moldId = 'ingot';
    this.throttle = 0.75; this.blower = false; this.lidOpen = true;
    this.melt = new Melt(); this.dross = new DrossField(24); this.lut = null;
    this.Tf = 650;              // furnace gas temperature
    this.timeScale = 1;          // automation / test acceleration (multiplies everything)
    this.warp = 12;              // melt & cooling time compression
    this.slowmoPour = false;
    this.phase = 'melt';
    this.tilt = 0; this.tiltTarget = 0; this.tiltVel = 0; this.slosh = 0; this.sloshV = 0;
    this.pourHeight = 0.14; this.aimX = 0;
    this.emitAcc = 0; this.flow = 0; this.gas = 0; this.zincLoss = 0; this.fluxT = 0; this.fluxUses = 0;
    this.pourStats = null; this.moldPreheat = 0; this.preheatT = 0;
    this.anim = null; this.casting = null; this.ko = null;
    this._frame = 0; this._roT = 0; this._spitCD = 0; this._skimCD = 0; this._cool = 0;
  }

  // ======================================================================== build
  build() {
    const g = this.group;
    this.lut = new CrucibleLUT();
    // shared materials
    this.drumMat = new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.7, metalness: 0.55, color: 0xffffff });
    const refTex = refractoryTexture();
    this.refMat = new THREE.MeshStandardMaterial({ map: refTex, emissiveMap: refTex, emissive: 0x000000, roughness: 0.95, side: THREE.BackSide });
    this.refTopMat = new THREE.MeshStandardMaterial({ map: refTex, emissiveMap: refTex, emissive: 0x000000, roughness: 0.95 });
    const steel = this.steelMat = new THREE.MeshStandardMaterial({ color: 0x2c2d30, roughness: 0.45, metalness: 0.85 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.6, metalness: 0.7 });
    const brick = new THREE.MeshStandardMaterial({ color: 0xb49a78, map: refTex, roughness: 0.9 });
    this.sandTex = sandTexture();
    const sandMat = this.sandMat = new THREE.MeshStandardMaterial({ map: this.sandTex, roughness: 0.97, color: 0xc8b090 });
    const wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.8 });

    this.buildFurnace(g, steel, darkSteel, brick);
    this.buildCrucible(g, steel);
    this.buildTable(g, steel, darkSteel, sandMat);
    this.buildMolds(g, sandMat, wood);
    this.buildProps(g, steel, darkSteel, sandMat, wood);

    // molten materials: one for every liquid (pool, stream, droplets, mold fill)
    this.liquidMat = createMoltenMaterial(METALS[this.metalId], FOUNDRY_METAL[this.metalId], { solidRough: 0.3 });
    this.castMat = createMoltenMaterial(METALS[this.metalId], FOUNDRY_METAL[this.metalId], { solidRough: 0.3, skin: 0.2 });
    this.ctx.hotMaterials.add(this.liquidMat); this.ctx.hotMaterials.add(this.castMat);

    // crucible pool (horizontal free surface, re-meshed every frame)
    const PG = 22; this.PG = PG;
    const nv = (PG + 1) * (PG + 1);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('mstate', new THREE.BufferAttribute(new Float32Array(nv * 4), 4).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('ncoord', new THREE.BufferAttribute(new Float32Array(nv * 3), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setIndex(gridIndex(PG));
    this.pool = new THREE.Mesh(pg, this.liquidMat);
    this.pool.frustumCulled = false;
    g.add(this.pool);

    this.stream = new PourStream(this.liquidMat, 120);
    g.add(this.stream.mesh);
    this.drops = new Droplets(this.liquidMat, 180);
    g.add(this.drops.mesh);

    this.liquid = new LiquidSurface(this.liquidMat);
    this.casting = new THREE.Mesh(new THREE.BufferGeometry(), this.castMat);
    this.casting.castShadow = true; this.casting.receiveShadow = true; this.casting.visible = false;
    this.casting.frustumCulled = false;
    g.add(this.casting);

    // lights (3, no shadows): furnace mouth, crucible/stream, mold
    this.furnaceLight = new THREE.PointLight(0xff7a30, 0, 3.0, 2);
    this.furnaceLight.position.set(F.x, DRUM_TOP + 0.15, F.z);
    this.streamLight = new THREE.PointLight(0xff8a40, 0, 2.5, 2);
    this.moldLight = new THREE.PointLight(0xff8a40, 0, 2.0, 2);
    g.add(this.furnaceLight, this.streamLight, this.moldLight);

    // hit callbacks (allocated once)
    this._hitSeg = (x, y, z, i) => this.segmentHit(x, y, z, i);
    this._hitDrop = (x, y, z, i) => this.dropletHit(x, y, z, i);

    this.selectMold(this.moldId, true);
    this.setMetal(this.metalId, true);
    this.newJob();
  }

  buildFurnace(g, steel, darkSteel, brick) {
    const f = this.furnace = new THREE.Group(); f.position.copy(F); g.add(f);
    // brick plinth under the drum
    const bricks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.23, 0.065, 0.11), brick, 8);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      m.makeRotationY(-a); m.setPosition(Math.cos(a) * 0.17, 0.0325, Math.sin(a) * 0.17);
      bricks.setMatrixAt(i, m);
    }
    bricks.castShadow = true; bricks.receiveShadow = true; f.add(bricks);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(DRUM_R, DRUM_R, DRUM_TOP - 0.065, 40, 1, true), this.drumMat);
    drum.position.y = (DRUM_TOP + 0.065) / 2; drum.castShadow = true; drum.receiveShadow = true; f.add(drum);
    // rolled rim + bottom band
    for (const y of [DRUM_TOP - 0.004, 0.07]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(DRUM_R + 0.004, 0.007, 8, 40), darkSteel);
      ring.rotation.x = Math.PI / 2; ring.position.y = y; f.add(ring);
    }
    // refractory lining (back faces = inside), floor, top annulus
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(INNER_R, INNER_R, DRUM_TOP - 0.1, 32, 1, true), this.refMat);
    inner.position.y = (DRUM_TOP + 0.1) / 2; f.add(inner);
    const top = new THREE.Mesh(new THREE.RingGeometry(INNER_R, DRUM_R, 40), this.refTopMat);
    top.rotation.x = -Math.PI / 2; top.position.y = DRUM_TOP; f.add(top);
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, PLINTH_TOP - 0.1, 16), this.refTopMat);
    plinth.position.y = (PLINTH_TOP + 0.1) / 2; f.add(plinth);
    const floorD = new THREE.Mesh(new THREE.CircleGeometry(INNER_R, 32), this.refTopMat);
    floorD.rotation.x = -Math.PI / 2; floorD.position.y = 0.1; f.add(floorD);
    // lid: refractory-lined steel ring with a vent hole, hinged at the back
    this.lidPivot = new THREE.Group(); this.lidPivot.position.set(0, DRUM_TOP, -DRUM_R); f.add(this.lidPivot);
    const lidGeo = new THREE.LatheGeometry([new THREE.Vector2(0.05, 0), new THREE.Vector2(DRUM_R + 0.005, 0), new THREE.Vector2(DRUM_R + 0.005, 0.075), new THREE.Vector2(0.05, 0.075), new THREE.Vector2(0.05, 0)], 40);
    const lid = new THREE.Mesh(lidGeo, this.drumMat); lid.position.z = DRUM_R; lid.castShadow = true; this.lidPivot.add(lid);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.007, 6, 16, Math.PI), darkSteel);
    handle.position.set(0, 0.075, DRUM_R + 0.18); handle.rotation.y = Math.PI / 2; this.lidPivot.add(handle);
    // burner: tangential entry at the front-right, venturi bell, valve, hose to the bottle
    const ang = 0.35, ex = Math.cos(ang) * DRUM_R, ez = Math.sin(ang) * DRUM_R;
    const bur = new THREE.Group(); bur.position.set(ex, 0.2, ez); bur.rotation.y = -ang + Math.PI / 2 - 0.25; f.add(bur);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 12), steel); pipe.rotation.z = Math.PI / 2; pipe.position.x = 0.16; bur.add(pipe);
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.09, 16, 1, true), steel); bell.rotation.z = Math.PI / 2; bell.position.x = 0.36; bur.add(bell);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.03), new THREE.MeshStandardMaterial({ color: 0xb08a2a, metalness: 0.9, roughness: 0.3 })); valve.position.set(0.43, 0, 0); bur.add(valve);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.01, 12), new THREE.MeshStandardMaterial({ color: 0xa0201a, roughness: 0.5 })); knob.position.set(0.43, 0.03, 0); bur.add(knob);
    this.burner = bur;
    // propane bottle
    const tankPos = new THREE.Vector3(-0.5, 0, -0.55);
    const tank = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.32, 8, 20), new THREE.MeshStandardMaterial({ color: 0xc8c4b8, roughness: 0.45, metalness: 0.3 }));
    tank.position.copy(tankPos).setY(0.3); tank.castShadow = true; f.add(tank);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.08, 16, 1, true), darkSteel); collar.position.copy(tankPos).setY(0.64); f.add(collar);
    _v.set(0.43, 0, 0); bur.updateMatrix(); _v.applyMatrix4(bur.matrix);
    const hoseCurve = new THREE.CatmullRomCurve3([tankPos.clone().setY(0.62), new THREE.Vector3(tankPos.x + 0.15, 0.05, tankPos.z + 0.25), new THREE.Vector3(0.15, 0.02, 0.45), new THREE.Vector3(_v.x + 0.05, 0.03, _v.z + 0.05), _v.clone()]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 40, 0.008, 6), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.7 }));
    f.add(hose);
    // flames
    this.swirlMat = createFlameMaterial({ mode: 0 });
    const swirl = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.14, 0.4, 32, 1, true), this.swirlMat);
    swirl.position.y = 0.11 + 0.2; f.add(swirl); this.swirl = swirl;
    this.ventMat = createFlameMaterial({ mode: 1 });
    const vg = new THREE.PlaneGeometry(1, 1); vg.translate(0, 0.5, 0);
    const vg2 = vg.clone(); vg2.rotateY(Math.PI / 2);
    const vent = new THREE.Group();
    vent.add(new THREE.Mesh(vg, this.ventMat), new THREE.Mesh(vg2, this.ventMat));
    vent.position.y = DRUM_TOP + 0.07; f.add(vent); this.vent = vent;
    this.burnerMat = createFlameMaterial({ mode: 2 });
    const bc = new THREE.ConeGeometry(0.025, 0.14, 12, 1, true); bc.translate(0, 0.07, 0);
    const bflame = new THREE.Mesh(bc, this.burnerMat); bflame.rotation.z = Math.PI / 2; bflame.position.set(-0.01, 0, 0); bflame.scale.set(0.7, 0.6, 0.7); bur.add(bflame);
    this.zincMat = createFlameMaterial({ mode: 3 });
    const zg = new THREE.PlaneGeometry(0.11, 0.16); zg.translate(0, 0.08, 0);
    const zg2 = zg.clone(); zg2.rotateY(Math.PI / 2);
    this.zincFlame = new THREE.Group(); this.zincFlame.add(new THREE.Mesh(zg, this.zincMat), new THREE.Mesh(zg2, this.zincMat));
    g.add(this.zincFlame);
  }

  buildCrucible(g, steel) {
    // clay-graphite "bilge" crucible, interior ≈ cylinder Ri × Hi (the LUT's shape)
    const pts = [[0, 0], [0.036, 0], [0.047, 0.008], [0.055, 0.045], [0.057, 0.08], [0.054, CRU.rimY - 0.003], [0.052, CRU.rimY], [CRU.Ri + 0.001, CRU.rimY],
      [CRU.Ri, CRU.rimY - 0.01], [CRU.Ri + 0.0015, 0.07], [CRU.Ri, 0.035], [0.04, CRU.floorY + 0.002], [0, CRU.floorY]].map(([r, y]) => new THREE.Vector2(r, y));
    this.cruMat = new THREE.MeshStandardMaterial({ color: 0x302b28, roughness: 0.78, metalness: 0.05, emissive: 0x000000 });
        const cru = new THREE.Mesh(new THREE.LatheGeometry(pts, 36), this.cruMat);
    cru.castShadow = true;
    this.cruPivot = new THREE.Group(); g.add(this.cruPivot);
    this.cruBody = new THREE.Group(); this.cruBody.position.set(-LIP_X, -CRU.rimY, 0); this.cruPivot.add(this.cruBody);
    this.cruBody.add(cru);
    // pouring shank: ring + bail + long handle back toward the caster
    const shank = this.shank = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.061, 0.006, 8, 32), steel); ring.rotation.x = Math.PI / 2; ring.position.y = 0.075; shank.add(ring);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.0, 8), steel);
    rod.position.set(-0.5, 0.075 + 0.22, 0); rod.rotation.z = Math.PI / 2 - 0.45; shank.add(rod);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 8), new THREE.MeshStandardMaterial({ color: 0x3a2010, roughness: 0.8 }));
    grip.position.set(-0.95, 0.075 + 0.44, 0); grip.rotation.x = Math.PI / 2; shank.add(grip);
    shank.visible = false; this.cruBody.add(shank);
    // scrap charge (geometry rebuilt per job)
    this.chunks = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
    this.chunks.castShadow = true; this.cruBody.add(this.chunks);
    // skimmer
    const sk = this.skimmer = new THREE.Group();
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.75, 8), steel); handle.position.y = 0.375; sk.add(handle);
    const spoon = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.026, 0.008, 20), new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.5, metalness: 0.8 }));
    sk.add(spoon);
    this.skimDross = new THREE.Mesh(new THREE.IcosahedronGeometry(0.02, 1), new THREE.MeshStandardMaterial({ color: 0x555350, roughness: 1, emissive: 0x000000 }));
    this.skimDross.scale.set(1, 0.5, 1); this.skimDross.position.y = 0.008; sk.add(this.skimDross);
    g.add(sk);
    this.skimRest = new THREE.Vector3(F.x + 0.46, 0.004, F.z + 0.26);
    sk.position.copy(this.skimRest); sk.rotation.z = 0.3;
    this.skim = null;
  }

  buildTable(g, steel, darkSteel, sandMat) {
    const w = TABLE.x1 - TABLE.x0, d = TABLE.z1 - TABLE.z0, cx = (TABLE.x0 + TABLE.x1) / 2, cz = (TABLE.z0 + TABLE.z1) / 2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.025, d), steel); top.position.set(cx, TABLE.top - 0.0125, cz);
    top.castShadow = true; top.receiveShadow = true; g.add(top);
    const lg = new THREE.BoxGeometry(0.05, TABLE.top - 0.025, 0.05);
    const legs = new THREE.InstancedMesh(lg, darkSteel, 4); const m = new THREE.Matrix4();
    [[TABLE.x0 + 0.05, TABLE.z0 + 0.05], [TABLE.x1 - 0.05, TABLE.z0 + 0.05], [TABLE.x0 + 0.05, TABLE.z1 - 0.05], [TABLE.x1 - 0.05, TABLE.z1 - 0.05]].forEach(([x, z], i) => { m.makeTranslation(x, (TABLE.top - 0.025) / 2, z); legs.setMatrixAt(i, m); });
    legs.castShadow = true; g.add(legs);
    // sand bed tray on top (catches spills)
    const tray = new THREE.Mesh(new THREE.BoxGeometry(w - 0.04, 0.02, d - 0.04), sandMat); tray.position.set(cx, SAND_Y - 0.01, cz); tray.receiveShadow = true; g.add(tray);
    const rim = new THREE.Mesh(new THREE.BoxGeometry(w - 0.02, 0.03, 0.01), darkSteel); rim.position.set(cx, SAND_Y - 0.005, TABLE.z1 - 0.015); g.add(rim);
    this.boxesLocal = [{ min: new THREE.Vector3(TABLE.x0, 0, TABLE.z0), max: new THREE.Vector3(TABLE.x1, SAND_Y, TABLE.z1) }];
  }

  buildMolds(g, sandMat, wood) {
    this.molds = {};
    const ironMat = createHotMetalMaterial(METALS.castiron, { glowGain: 1 });
    const steelMat = createHotMetalMaterial(METALS.mild, { glowGain: 1 });
    this.ctx.hotMaterials.add(ironMat); this.ctx.hotMaterials.add(steelMat);
    const graphMat = new THREE.MeshStandardMaterial({ color: 0x232325, roughness: 0.55, metalness: 0.2 });
    const sandMoldMat = new THREE.MeshStandardMaterial({ map: this.sandTex, roughness: 0.98, vertexColors: true });
    for (const id of MOLD_IDS) {
      const def = MOLDS[id];
      const shape = buildMoldShape(def);
      const geos = buildMoldGeometry(shape, def.thick);
      const mm = def.mat;
      let mat = mm === 'castiron' ? ironMat : mm === 'steel' ? steelMat : mm === 'graphite' ? graphMat : sandMoldMat;
      const heat = (mm === 'castiron' || mm === 'steel') ? addHeatAttribute(geos.top, 20, 0.8, 20, 0) : null;
      if (heat) addHeatAttribute(geos.sides, 20, 0.9, 20, 0);
      let color = null;
      if (mm === 'sand') {
        const n = geos.top.attributes.position.count; color = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
        geos.top.setAttribute('color', color);
        geos.sides.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geos.sides.attributes.position.count * 3).fill(1), 3));
      }
      const pivot = new THREE.Group();
      const topY = SAND_Y + def.thick;
      pivot.position.set(MOLD_X[id], topY, MOLD_Z + MOLD_D / 2); // front-top edge (knock-out hinge)
      const grp = new THREE.Group(); grp.position.set(0, 0, -MOLD_D / 2); pivot.add(grp);
      const topM = new THREE.Mesh(geos.top, mat); topM.receiveShadow = true; topM.castShadow = true;
      const sideM = new THREE.Mesh(geos.sides, mm === 'sand' ? sandMoldMat : mat); sideM.castShadow = true; sideM.receiveShadow = true;
      grp.add(topM, sideM);
      if (mm === 'sand') {
        // wooden flask frame around the rammed sand
        const fr = new THREE.Group();
        const t = 0.018, hgt = def.thick + 0.012;
        for (const [sx, sz, w2, d2] of [[0, -1, MOLD_W + 2 * t, t], [0, 1, MOLD_W + 2 * t, t], [-1, 0, t, MOLD_D], [1, 0, t, MOLD_D]]) {
          const b = new THREE.Mesh(new THREE.BoxGeometry(w2, hgt, d2), wood);
          b.position.set(sx * (MOLD_W / 2 + t / 2), -def.thick + hgt / 2, sz * (MOLD_D / 2 + t / 2)); b.castShadow = true; fr.add(b);
        }
        grp.add(fr); this.flaskFrame = fr;
      } else if (mm !== 'graphite') {
        // cast lugs
        for (const s of [-1, 1]) {
          const lug = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.05), mat);
          addHeatAttribute(lug.geometry, 20, 1.0, 20, 0);
          lug.position.set(s * (MOLD_W / 2 + 0.014), -def.thick * 0.5, 0); grp.add(lug);
        }
      }
      this.molds[id] = { id, def, shape, pivot, grp, top: topM, sides: sideM, heat, color, mat: MOLD_MATERIALS[mm], topY, sim: null };
      g.add(pivot);
    }
    // preheat torch flame (rose-bud) hovering over the active mold
    this.torchMat = createFlameMaterial({ mode: 2 });
    const tg = new THREE.ConeGeometry(0.03, 0.12, 12, 1, true); tg.translate(0, 0.06, 0); tg.rotateX(Math.PI);
    this.torch = new THREE.Mesh(tg, this.torchMat); this.torch.visible = false; g.add(this.torch);
  }

  buildProps(g, steel, darkSteel, sandMat, wood) {
    // quench bucket
    const b = new THREE.Group(); b.position.copy(BUCKET); g.add(b);
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.34, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0x5a5e62, roughness: 0.4, metalness: 0.85, side: THREE.DoubleSide }));
    shell.position.y = 0.17; shell.castShadow = true; b.add(shell);
    this.water = new THREE.Mesh(new THREE.CircleGeometry(0.165, 28), new THREE.MeshPhysicalMaterial({ color: 0x0b1416, roughness: 0.06, metalness: 0, transmission: 0, clearcoat: 1 }));
    this.water.rotation.x = -Math.PI / 2; this.water.position.y = 0.29; b.add(this.water);
    // sand bed & flasks (floor, back right)
    const bed = new THREE.Group(); bed.position.set(1.75, 0, -1.25); g.add(bed);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.2, 0.55), wood); box.position.y = 0.1; box.castShadow = true; box.receiveShadow = true; bed.add(box);
    const sandTop = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.02, 0.51), sandMat); sandTop.position.y = 0.2; bed.add(sandTop);
    const pile = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), sandMat); pile.scale.set(1, 0.45, 0.8); pile.position.set(0.12, 0.2, 0); bed.add(pile);
    for (let i = 0; i < 2; i++) {
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.22), wood); fl.position.set(-0.55 + i * 0.02, 0.035 + i * 0.07, 0.35); fl.rotation.y = i * 0.2; fl.castShadow = true; bed.add(fl);
    }
    // dross pail next to the furnace
    const pail = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.085, 0.16, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x3b3936, roughness: 0.7, metalness: 0.7, side: THREE.DoubleSide }));
    pail.position.set(F.x + 0.5, 0.08, F.z + 0.42); g.add(pail);
    this.pailPos = new THREE.Vector3(F.x + 0.5, 0.1, F.z + 0.42);
  }

  // ===================================================================== job setup
  setMetal(id, silent = false) {
    if (!FOUNDRY_METAL[id]) id = 'aluminum';
    this.metalId = id;
    const m = METALS[id], c = FOUNDRY_METAL[id];
    this.props = castProps(id);
    setMoltenMetal(this.liquidMat, m, c);
    setMoltenMetal(this.castMat, m, c);
    if (!silent) this.newJob();
  }

  selectMold(id, silent = false) {
    if (!MOLDS[id]) id = 'ingot';
    this.moldId = id;
    const md = this.molds[id];
    if (!md.sim) md.sim = new MoldSim(md.shape);
    this.mold = md;
    if (this.liquid.mesh.parent) this.liquid.mesh.parent.remove(this.liquid.mesh);
    md.grp.add(this.liquid.mesh);
    this.aimX = md.def.aim[0];
    if (!silent) this.newJob();
  }

  /** Fresh charge in the crucible (in the furnace), empty mold. */
  newJob() {
    const p = this.props, md = this.mold;
    this.phase = 'melt';
    // charge = cavity volume × 1.25 + sprue/riser allowance
    const vol = Math.min(this.lut.capacity * 0.42, md.shape.volume * 1.25 + 0.00006);
    this.chargeVol = vol;
    const massKg = vol * p.rho;
    this.melt.setup(p, massKg, 20);
    this.dross.clear(); this.gas = 0.05; this.zincLoss = 0; this.fluxT = 0; this.fluxUses = 0;
    this.droppedDross = 0; this.skimmed = 0;
    this._lastFl = 0;
    this.tilt = this.tiltTarget = 0; this.slosh = this.sloshV = 0;
    this.stream.clear(); this.drops.clear();
    this.placeCrucibleHome();
    this.buildScrap();
    md.sim.reset(p, md.mat, TA + this.moldPreheat * 0);
    md.sim.damp = 1;
    this.preheatT = 0;
    md.sim.gas = 0;
    this.moldResetVisual(md);
    this.liquid.update(md.sim);
    this.liquid.mesh.visible = true;
    this.pourStats = { vol: 0, sumT: 0, maxH: 0, dross: 0, startT: 0, height: 0, interrupts: 0, wasFlowing: false, spill: 0 };
    this.ko = null;
    this.resultShown = false;
  }

  moldResetVisual(md) {
    md.pivot.rotation.x = 0;
    md.top.visible = true; md.sides.visible = true;
    if (md.def.mat === 'sand' && this.flaskFrame) this.flaskFrame.visible = true;
    this.updateMoldHeat(md, true);
  }

  placeCrucibleHome() {
    this.cruPivot.position.set(F.x + LIP_X, PLINTH_TOP + CRU.rimY, F.z);
    this.cruPivot.rotation.set(0, 0, 0);
    this.shank.visible = false;
  }

  /** Scrap pile: offcuts, rod, crumpled lumps — merged, animated as it slumps & melts. */
  buildScrap() {
    const id = this.metalId;
    const pos = [], nor = [], cid = [];
    const centers = [];
    const nChunks = 9;
    for (let k = 0; k < nChunks; k++) {
      let geo;
      const t = k % 3;
      if (t === 0) geo = new THREE.BoxGeometry(rnd(0.025, 0.045), rnd(0.012, 0.02), rnd(0.018, 0.03));
      else if (t === 1) { geo = new THREE.CylinderGeometry(rnd(0.007, 0.011), rnd(0.007, 0.011), rnd(0.035, 0.06), 10); geo.rotateZ(Math.PI / 2 + rnd(-0.6, 0.6)); }
      else {
        geo = new THREE.IcosahedronGeometry(rnd(0.012, 0.018), 1);
        const pa = geo.attributes.position;
        for (let i = 0; i < pa.count; i++) { const s = 0.75 + 0.5 * Math.abs(Math.sin(pa.getX(i) * 400 + k) * Math.cos(pa.getZ(i) * 300)); pa.setXYZ(i, pa.getX(i) * s, pa.getY(i) * s * 0.7, pa.getZ(i) * s); }
      }
      if (id === 'gold' || id === 'silver') geo.scale(0.6, 0.6, 0.6); // grain/shot + small bars
      geo.rotateY(rnd(0, 6.28)); geo.rotateX(rnd(-0.4, 0.4));
      const ng = geo.index ? geo.toNonIndexed() : geo; ng.computeVertexNormals();
      const layer = Math.floor(k / 3);
      const a = k * 2.4, rr = rnd(0.008, 0.026);
      const cx = Math.cos(a) * rr, cz = Math.sin(a) * rr, cy = CRU.floorY + 0.016 + layer * 0.03 + rnd(0, 0.01);
      centers.push([cx, cy, cz, layer * 0.22 + rnd(0, 0.12)]);
      const pa = ng.attributes.position, na = ng.attributes.normal;
      for (let i = 0; i < pa.count; i++) { pos.push(pa.getX(i) + cx, pa.getY(i) + cy, pa.getZ(i) + cz); nor.push(na.getX(i), na.getY(i), na.getZ(i)); cid.push(k); }
    }
    const geo = new THREE.BufferGeometry();
    this.scrapOrig = new Float32Array(pos);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    this.scrapHeat = addHeatAttribute(geo, 20, FOUNDRY_METAL[id].scrapDross * 0.9, 20, 0);
    this.scrapCid = new Uint8Array(cid); this.scrapCenters = centers;
    this.chunks.geometry.dispose(); this.chunks.geometry = geo;
    if (this.chunks.material.dispose) this.chunks.material.dispose();
    this.ctx.hotMaterials.delete(this.chunks.material);
    this.chunks.material = createHotMetalMaterial(METALS[id]);
    this.ctx.hotMaterials.add(this.chunks.material);
    this.chunks.visible = true;
    this._scrapFl = -1;
  }

  // ===================================================================== lifecycle
  enter(params = {}) {
    window.__foundry = this;
    const ctx = this.ctx, c = params.contract;
    this.contract = c || null;
    let metal = (c && c.metal) || params.metal || this.metalId;
    if (!FOUNDRY_METAL[metal]) metal = this.metalId;
    let mold = (c && c.target && c.target.mold) || this.moldId;
    const changed = metal !== this.metalId || mold !== this.moldId;
    if (mold !== this.moldId) this.selectMold(mold, true);
    if (metal !== this.metalId) this.setMetal(metal, true);
    if (changed || this.phase === 'done') this.newJob();
    this.view(this.phase === 'melt' ? 'melt' : 'pour', 1.2);
    const W = this.x;
    ctx.sparks.boxes = this.boxesLocal.map((b) => ({ min: b.min.clone().setX(b.min.x + W), max: b.max.clone().setX(b.max.x + W) }));
    ctx.debris.boxes = ctx.sparks.boxes;
    ctx.sparks.floorY = 0; ctx.debris.floorY = 0;
    this.buildPanel();
    this._roT = 0;
  }

  exit() {
    const a = this.ctx.audio;
    for (const n of ['fd-furnace', 'pour', 'fd-boil']) { const l = a.loops && a.loops.get(n); if (l) l.stop(); }
    this.ctx.hud.meter(false);
    this.ctx.engine.slowmo = 1; this.ctx.engine.exposureTarget = 1; this.ctx.engine.helmetTarget = 0;
    this.dragging = false;
  }

  view(which, dur = 1.0) {
    const e = this.ctx.engine, W = this.x;
    if (which === 'melt') e.flyTo([F.x + W + 0.2, 1.08, F.z + 0.42], [F.x + W, 0.43, F.z - 0.02], dur, { minDistance: 0.35, maxDistance: 3.5 });
    else if (which === 'pour') {
      const mx = MOLD_X[this.moldId] + W;
      e.flyTo([mx - 0.12, SAND_Y + 0.42, MOLD_Z + 0.58], [mx + 0.02, SAND_Y + 0.1, MOLD_Z], dur, { minDistance: 0.25, maxDistance: 3.5 });
    } else if (which === 'reveal') {
      const mx = MOLD_X[this.moldId] + W;
      e.flyTo([mx + 0.05, SAND_Y + 0.3, MOLD_Z + 0.48], [mx, SAND_Y + 0.02, MOLD_Z + 0.12], dur, { minDistance: 0.2, maxDistance: 3.5 });
    } else if (which === 'quench') {
      e.flyTo([BUCKET.x + W - 0.5, 1.0, BUCKET.z + 0.6], [BUCKET.x + W, 0.4, BUCKET.z], dur, { minDistance: 0.3, maxDistance: 3.5 });
    }
  }

  buildPanel() {
    const hud = this.ctx.hud, game = this.ctx.game, c = this.contract;
    const metals = METAL_LIST.map((id) => [id, METALS[id].name + (game.metalUnlocked(id) ? '' : ' 🔒'), !game.metalUnlocked(id)]);
    const busy = () => this.phase !== 'melt';
    hud.setPanel('🫗 Foundry', [
      { type: 'select', id: 'metal', label: 'Metal', options: c ? [[c.metal, METALS[c.metal].name]] : metals, value: this.metalId, onChange: (v) => { if (busy()) { hud.toast('Finish this pour first', 'bad'); hud.controls.metal.value = this.metalId; return; } this.setMetal(v); } },
      { type: 'select', id: 'mold', label: 'Mold', options: c ? [[this.moldId, MOLDS[this.moldId].name]] : MOLD_IDS.map((id) => [id, MOLDS[id].name]), value: this.moldId, onChange: (v) => { if (busy()) { hud.toast('Finish this pour first', 'bad'); hud.controls.mold.value = this.moldId; return; } this.selectMold(v); } },
      { type: 'slider', id: 'throttle', label: 'Burner throttle', min: 0, max: 100, value: Math.round(this.throttle * 100), unit: '%', onChange: (v) => { this.throttle = v / 100; } },
      { type: 'slider', id: 'warp', label: 'Time warp (melt/cool)', min: 1, max: 30, value: this.warp, unit: '×', onChange: (v) => { this.warp = v; } },
      { type: 'buttons', label: 'Furnace', buttons: [
        { id: 'lid', label: 'Lid', key: 'L', onClick: () => this.toggleLid() },
        { id: 'blower', label: 'Blower', key: 'B', active: this.blower, onClick: () => this.toggleBlower() },
        { id: 'flux', label: 'Flux / degas', key: 'F', onClick: () => this.addFlux() },
      ] },
      { type: 'buttons', label: 'Casting', buttons: [
        { id: 'preheat', label: 'Preheat mold', key: 'H', onClick: () => this.preheat() },
        { id: 'lift', label: 'Lift & pour', key: 'E', primary: true, onClick: () => this.lift() },
        { id: 'ret', label: 'Return', key: 'R', onClick: () => this.returnCrucible() },
        { id: 'knock', label: 'Knock out', key: 'K', onClick: () => this.knockOut() },
        { id: 'quench', label: 'Quench', key: 'Q', onClick: () => this.quench() },
      ] },
      { type: 'toggle', id: 'slowmo', label: 'Slow-mo pour (T)', value: this.slowmoPour, onChange: (v) => { this.slowmoPour = v; } },
    ]);
  }

  // ========================================================================= actions
  toggleLid() {
    if (this.phase !== 'melt' && this.phase !== 'cool') return;
    this.lidOpen = !this.lidOpen; this.ctx.audio.clang({ pitch: 0.5, damping: 0.01, strength: 0.35, bright: 0.3 });
    this.ctx.hud.toast(this.lidOpen ? 'Lid open — skim, but heat escapes' : 'Lid closed — full heat');
  }
  toggleBlower() {
    this.blower = !this.blower;
    const b = this.ctx.hud.controls.blower; if (b) b.classList.toggle('active', this.blower);
    this.ctx.hud.toast(this.blower ? 'Blower on: hotter, oxidising (more dross)' : 'Blower off');
  }
  addFlux() {
    if (this.phase !== 'melt' && this.phase !== 'cool') return;
    if (this.melt.fl < 0.5) { this.ctx.hud.toast('Melt it first', 'bad'); return; }
    const c = FOUNDRY_METAL[this.metalId];
    this.fluxT = 3.0; this.fluxUses++;
    this.gas *= 0.25;
    // flux gathers oxides to the top: dross rises (skim it after!)
    this.dross.grow(0.12);
    const name = { degas: 'Degassing tablet: argon bubbles strip the hydrogen', tallow: 'Tallow flux: dross gathers into a dry powder', borax: 'Borax flux: glassy cover against oxygen', charcoal: 'Charcoal cover: deoxidised', limestone: 'Limestone: fluid slag rises' }[c.flux];
    this.ctx.hud.toast(name + ' — now skim', 'good');
    this.ctx.audio.hiss({ dur: 1.6, vol: 0.35, freq: 3200, bubbles: 0.6 });
    const p = this.poolCenterWorld(_v);
    this.ctx.smoke.emit({ pos: p, vel: { x: 0, y: 0.5, z: 0 }, count: 14, size: [0.04, 0.3], life: 3, opacity: 0.35, color: c.flux === 'tallow' ? [0.2, 0.18, 0.16] : [0.75, 0.75, 0.72], glow: 0.4 });
  }
  preheat() {
    if (this.phase === 'knock' || this.phase === 'done') return;
    if (this.mold.sim.poured > 0) { this.ctx.hud.toast('Already poured', 'bad'); return; }
    this.preheatT = 3.2;
    this.ctx.audio.hiss({ dur: 3.2, vol: 0.18, freq: 1800, q: 0.4, attack: 0.2 });
    this.ctx.hud.toast('Torching the mold: drives off moisture, slows freezing');
  }
  lift() {
    if (this.phase !== 'melt' && this.phase !== 'cool') return;
    if (this.melt.fl < 0.98) { this.ctx.hud.toast('Not fully molten yet — wait for the plateau to finish', 'bad'); this.ctx.audio.ui('bad'); return; }
    if (this.phase === 'cool' && this.mold.sim.stats().solid > 0.9) { this.ctx.hud.toast('Mold already frozen — knock it out (K)', 'bad'); return; }
    this.phase = 'lift'; this.lidOpenBefore = this.lidOpen; this.lidOpen = true;
    this.anim = { t: 0, dur: 1.7, from: this.cruPivot.position.clone(), to: this.pourPivotTarget(new THREE.Vector3()) };
    this.shank.visible = true;
    this.view('pour', 1.6);
    this.ctx.audio.clang({ pitch: 0.6, damping: 0.004, strength: 0.5, bright: 0.5 });
    if (this.mold.sim.poured === 0) this.pourStats.startT = this.melt.T;
  }
  pourPivotTarget(out) {
    const m = this.mold;
    return out.set(MOLD_X[this.moldId] + this.aimX - 0.012, m.topY + this.pourHeight + 0.02, MOLD_Z + m.def.aim[1]);
  }
  returnCrucible() {
    if (this.phase !== 'pour') return;
    this.phase = 'return';
    this.tiltTarget = 0;
    this.anim = { t: 0, dur: 1.5, from: this.cruPivot.position.clone(), to: new THREE.Vector3(F.x + LIP_X, PLINTH_TOP + CRU.rimY, F.z), wait: 0.35 };
  }
  knockOut() {
    if (this.phase !== 'cool' && this.phase !== 'pour') return;
    const sim = this.mold.sim, st = sim.stats();
    if (sim.poured <= 0) { this.ctx.hud.toast('Nothing in the mold', 'bad'); return; }
    if (st.liquidCells > 0 || st.solid < 0.97) { this.ctx.hud.toast(`Still liquid inside (${Math.round(st.solid * 100)}% solid) — wait`, 'bad'); this.ctx.audio.ui('bad'); return; }
    if (this.phase === 'pour') { this.returnCrucible(); }
    this.startKnockout();
  }
  quench() {
    if (!this.casting.visible || !this.ko || this.ko.stage !== 'rest' || this.quenchAnim) return;
    this.quenchAnim = { t: 0, from: this.casting.position.clone(), rot: this.casting.rotation.x };
    this.view('quench', 0.8);
  }

  // ========================================================================= input
  onPointerDown(e) {
    this.dragging = true; this._lastY = e.clientY;
    if (this.phase === 'melt' || this.phase === 'cool') this.trySkim();
    if (this.phase === 'pour') this.aimFromPointer();
  }
  onPointerMove(e) {
    if (!this.dragging) return;
    if (this.phase === 'pour') {
      const dy = e.clientY - (this._lastY ?? e.clientY); this._lastY = e.clientY;
      this.tiltTarget = Math.max(0, Math.min(2.1, this.tiltTarget - dy * 0.0065));
      this.aimFromPointer();
    } else if ((this.phase === 'melt' || this.phase === 'cool') && this.ctx.input.buttons & 1) this.trySkim();
  }
  onPointerUp() { this.dragging = false; if (this.skim && this.skim.stage === 'drag') this.skim.stage = 'lift'; }
  onWheel(e) {
    if (this.phase !== 'pour') return false;
    this.pourHeight = Math.max(0.06, Math.min(0.32, this.pourHeight + Math.sign(e.deltaY) * 0.01));
    return true;
  }
  onKeyDown(e) {
    const k = e.key.toLowerCase();
    if (k === 'l') this.toggleLid();
    else if (k === 'b') this.toggleBlower();
    else if (k === 'f') this.addFlux();
    else if (k === 'h') this.preheat();
    else if (k === 'e') this.lift();
    else if (k === 'r') this.returnCrucible();
    else if (k === 'k') this.knockOut();
    else if (k === 'q') this.quench();
    else if (k === 't') { this.slowmoPour = !this.slowmoPour; const c = this.ctx.hud.controls.slowmo; if (c) c.checked = this.slowmoPour; }
    else if (k === '[' || k === ']') { this.throttle = Math.max(0, Math.min(1, this.throttle + (k === ']' ? 0.1 : -0.1))); const s = this.ctx.hud.controls.throttle; if (s) s.set(Math.round(this.throttle * 100)); }
    else if (this.phase === 'pour') {
      if (k === 'w' || k === 'arrowup') this.tiltTarget = Math.min(2.1, this.tiltTarget + 0.08);
      else if (k === 's' || k === 'arrowdown') this.tiltTarget = Math.max(0, this.tiltTarget - 0.08);
      else if (k === 'a' || k === 'arrowleft') this.aimX = Math.max(-0.12, this.aimX - 0.01);
      else if (k === 'd' || k === 'arrowright') this.aimX = Math.min(0.12, this.aimX + 0.01);
      else if (k === ' ') this.tiltTarget = 0;
    }
  }
  aimFromPointer() {
    const p = this.pickPlane(_up, _v2.set(MOLD_X[this.moldId] + this.x, this.mold.topY, MOLD_Z), _v3);
    if (!p) return;
    this.aimX = Math.max(-0.12, Math.min(0.12, p.x - this.x - MOLD_X[this.moldId] - 0.02));
  }

  trySkim() {
    if (this._skimCD > 0) return;
    if (this.melt.fl < 0.6 || this.cruPivot.position.y > PLINTH_TOP + CRU.rimY + 0.01) return;
    if (!this.lidOpen) { this.ctx.hud.toast('Open the lid first (L)'); this._skimCD = 1; return; }
    this.pool.geometry.computeBoundingSphere();
    const hit = this.pick(this.pool, false);
    if (!hit) return;
    const lp = _v.copy(hit.point); lp.x -= this.x;
    const xn = (lp.x - F.x) / CRU.Ri, zn = (lp.z - F.z) / CRU.Ri;
    const rem = this.dross.skim(xn, zn, 0.55);
    this._skimCD = 0.08;
    if (!this.skim) this.skim = { stage: 'drag', t: 0, amt: 0, pos: lp.clone() };
    this.skim.pos.copy(lp); this.skim.amt += rem; this.skim.stage = 'drag'; this.skim.t = 0;
    if (rem > 0.004) {
      this.skimmed += rem;
      this.melt.removeMass(this.melt.m * rem * 0.012); // a little metal comes out with the dross
      this.melt.addHeat(-this.melt.m * 2 * this.props.cs); // cold skimmer steals heat
      if (Math.random() < 0.5) this.ctx.audio.hiss({ dur: 0.25, vol: 0.12, freq: 2400, q: 1.2 });
    }
  }

  // ==================================================================== simulation
  update(dt, t, rawDt) {
    const ctx = this.ctx, hud = ctx.hud, e = ctx.engine;
    this._frame++;
    const ts = this.timeScale;
    const sdt = dt * ts;
    this._skimCD -= rawDt; this._spitCD -= sdt;
    // ---------------------------------------------------------------- furnace
    const lidF = this.lidOpen ? 1 : 0;
    const home = this.phase === 'melt' || this.phase === 'cool' || (this.phase === 'return' && this.anim && this.anim.t > this.anim.dur);
    const gdt = sdt * this.warp; // melt/cool game time
    const tgt = 25 + this.throttle * 1150 + (this.blower ? this.throttle * 330 : 0) - lidF * 140;
    this.Tf += (tgt - this.Tf) * (1 - Math.exp(-gdt / 40));
    // melt heating / losses
    const m = this.melt, p = this.props, c = FOUNDRY_METAL[this.metalId];
    if (m.m > 1e-5) {
      const TK = m.T + 273.15;
      let P;
      if (home) P = 9 * (this.Tf - m.T) * (lidF ? 0.55 : 1) - (lidF ? 0.25 * 5.67e-8 * 0.0066 * (TK ** 4 - 293 ** 4) : 0);
      else P = -(0.6 * 5.67e-8 * (TK ** 4 - 293 ** 4) + 20 * (m.T - TA)) * 0.035 * (this.phase === 'pour' ? 1 : 1);
      m.addHeat(P * (home ? gdt : sdt));
      // dross, gas, zinc
      const liquidNow = m.fl;
      if (liquidNow > this._lastFl) { this.dross.grow((liquidNow - this._lastFl) * c.scrapDross * 0.9); }
      this._lastFl = liquidNow;
      if (liquidNow > 0.3) {
        const rate = c.drossK * Math.exp((m.T - p.Tl) / 250) * (this.blower ? 1.8 : 1) * (lidF ? 1.3 : 1) * (this.fluxUses ? 0.6 : 1);
        this.dross.grow(rate * (home ? gdt : sdt) * 0.5);
        this.gas = Math.min(1, this.gas + c.gas * 0.0016 * Math.max(0, m.T - p.Tl) / 100 * (home ? gdt : sdt));
        if (c.zinc && m.T > 1000) this.zincLoss = Math.min(1, this.zincLoss + (m.T - 1000) / 100 * 0.0012 * (home ? gdt : sdt));
      }
      this.dross.relax(sdt);
    }
    this.fluxT = Math.max(0, this.fluxT - rawDt);
    // ---------------------------------------------------------------- crucible motion
    this.updateCrucibleMotion(sdt, rawDt * ts);
    // ---------------------------------------------------------------- pour flow
    this.updatePour(sdt);
    // ---------------------------------------------------------------- mold sim
    const md = this.mold, sim = md.sim;
    if (this.preheatT > 0) {
      this.preheatT -= rawDt;
      for (let i = 0; i < sim.N; i++) { if (md.shape.cav[i] || Math.random() < 0.5) sim.Tb[i] += (260 - sim.Tb[i]) * Math.min(1, rawDt * 0.9); sim.Tm[i] = sim.Tb[i] + sim.Es[i] / sim.mold.Cm; if (sim.Tm[i] > sim.TmPeak[i]) sim.TmPeak[i] = sim.Tm[i]; }
      sim.damp = 0;
      this.torch.visible = true;
      this.torch.position.set(MOLD_X[this.moldId] + Math.sin(t * 2.3) * 0.07, md.topY + 0.13, MOLD_Z + Math.cos(t * 1.7) * 0.03);
      this.torchMat.userData.uniforms.uPower.value = 1.2;
      if (this._frame % 3 === 0) ctx.smoke.emit({ pos: this.world(this.torch.position.x, md.topY + 0.02, this.torch.position.z), vel: { x: 0, y: 0.3, z: 0 }, count: 1, size: [0.02, 0.12], life: 1, opacity: 0.12, color: [0.8, 0.8, 0.8] });
      if (this.preheatT <= 0) { this.torch.visible = false; this.moldPreheat = 1; ctx.hud.toast('Mold preheated ~250 °C — dry and ready', 'good'); }
    }
    if (sim.poured > 0 && this.phase !== 'done' && !(this.ko && this.ko.built)) {
      const flowing = this.phase === 'pour' || sim.flowAct > 1e-9;
      const mdt = flowing ? sdt : sdt * Math.max(3, this.warp * (md.def.mat === 'sand' ? 1.6 : 0.6)); // sand: Chvorinov t ∝ (V/A)², minutes
      sim.gas = this.gas * (1 + Math.max(0, (this.pourStats.vol ? this.pourStats.sumT / this.pourStats.vol : m.T) - p.pour - 60) / 150);
      sim.advance(mdt);
      this.processSimEvents(sim);
      this.liquid.update(sim);
      if (this._frame % 6 === 0) this.updateMoldHeat(md);
    }
    // phase transitions
    if (this.phase === 'cool' && this._frame % 15 === 0 && sim.poured > 0) {
      const st = sim.stats();
      if (st.solid > 0.97 && st.liquidCells === 0 && !this._solidToast) { this._solidToast = true; hud.toast('Casting is solid — <b>K</b> to knock it out', 'good'); ctx.audio.ui('good'); }
    }
    this.updateKnockout(sdt, rawDt * ts);
    // ---------------------------------------------------------------- visuals
    this.updateVisuals(sdt, t, rawDt);
    this.updateAudio(rawDt);
    this._roT -= rawDt;
    if (this._roT <= 0) { this._roT = 0.12; this.updateHud(); }
  }

  updateCrucibleMotion(sdt, rawDt) {
    const piv = this.cruPivot;
    if (this.phase === 'lift' || this.phase === 'return') {
      const a = this.anim;
      a.t += rawDt;
      if (this.phase === 'return' && a.wait > 0) { a.wait -= rawDt; a.t = 0; this.tilt += (0 - this.tilt) * Math.min(1, rawDt * 6); }
      const k = smooth(a.t / a.dur);
      // up, across, down (an arc above the furnace rim and the table)
      piv.position.lerpVectors(a.from, a.to, k);
      piv.position.y += Math.sin(k * Math.PI) * Math.max(0.12, 1.0 - Math.max(a.from.y, a.to.y));
      if (this.phase === 'return') this.tilt *= Math.exp(-rawDt * 8);
      if (a.t >= a.dur) {
        if (this.phase === 'lift') {
          this.phase = 'pour'; this.tilt = 0.1; this.tiltTarget = 0.45; this.tiltVel = 0;
          this.ctx.hud.toast('Drag <b>up</b> to tilt · move to aim · wheel = height', 'good');
        } else {
          this.placeCrucibleHome(); this.lidOpen = this.lidOpenBefore ?? true;
          this.phase = this.mold.sim.poured > 0 ? 'cool' : 'melt';
          this._solidToast = false;
          this.view(this.phase === 'cool' ? 'pour' : 'melt', 1.0);
        }
      }
    } else if (this.phase === 'pour') {
      // heavy crucible: rate-limited tilt + slosh spring (ω = √(1.84 g / R))
      const prev = this.tilt;
      const dT = this.tiltTarget - this.tilt;
      this.tilt += Math.sign(dT) * Math.min(Math.abs(dT), 1.4 * sdt);
      const acc = (this.tilt - prev) / Math.max(1e-4, sdt) - this.tiltVel;
      this.tiltVel = (this.tilt - prev) / Math.max(1e-4, sdt);
      const w = Math.sqrt(1.84 * 9.81 / CRU.Ri), z = 0.08;
      this.sloshV += (-w * w * this.slosh - 2 * z * w * this.sloshV - acc * 0.5) * sdt;
      this.slosh = Math.max(-0.25, Math.min(0.25, this.slosh + this.sloshV * sdt));
      const tgt = this.pourPivotTarget(_v);
      piv.position.lerp(tgt, 1 - Math.exp(-sdt * 6));
      // auto-return when empty
      if (this.melt.m < 1e-4 || this.melt.liquidVolume < 2e-7) { this._emptyT = (this._emptyT || 0) + sdt; if (this._emptyT > 0.9) { this._emptyT = 0; this.returnCrucible(); } } else this._emptyT = 0;
    }
    piv.rotation.z = -this.tilt;
    const lidTarget = this.lidOpen ? -1.75 : 0;
    this.lidPivot.rotation.x += (lidTarget - this.lidPivot.rotation.x) * Math.min(1, rawDt * 5);
  }

  /** Weir outflow at the lip → stream segments / dribble droplets. */
  updatePour(sdt) {
    const m = this.melt, p = this.props;
    let Q = 0;
    if (this.phase === 'pour' && m.fl > 0.95 && m.m > 0) {
      const V = m.liquidVolume;
      const h = this.lut.head(V, this.tilt + this.slosh * 0.5);
      Q = CrucibleLUT.weir(h) * (m.fl > 0.98 ? 1 : 0.3);
      this._head = h;
    } else this._head = 0;
    this.flow = Q;
    // lip point and direction in station-local coords
    this.cruBody.updateWorldMatrix(true, false);
    const lip = this.cruBody.localToWorld(_v.set(LIP_X + 0.002, CRU.rimY + 0.002, 0)); lip.x -= this.x;
    this.lipPos = this.lipPos || new THREE.Vector3(); this.lipPos.copy(lip);
    const th = this.tilt, dx = Math.cos(th), dy = -Math.sin(th);
    this.stream.update(sdt, this._hitSeg);
    if (Q > 0) {
      this.emitAcc += sdt;
      const v0 = 0.75 * Math.sqrt(2 * 9.81 * Math.max(0, this._head));
      while (this.emitAcc >= EMIT_DT) {
        this.emitAcc -= EMIT_DT;
        const dV = Math.min(Q * EMIT_DT, m.liquidVolume);
        if (dV <= 0) break;
        const ox = Math.min(1, this.dross.mean() * 0.4 + Math.max(0, this.pourHeight - 0.15) * 2.5);
        if (Q > 2.5e-6) {
          this.stream.emit(lip.x, lip.y, lip.z + Math.sin(this.ctx.engine.time * 13) * 0.0006, dx * v0 + 0.02, dy * v0, 0, Q, m.T, ox, v0 * EMIT_DT + 0.001, this.emitAcc);
        } else if (Math.random() < 0.35) {
          // dribble → bead string
          const r = Math.cbrt(dV * 3 / (4 * Math.PI) * 3);
          this.stream.emit(lip.x, lip.y, lip.z, dx * v0, dy * v0, 0, 0, m.T, ox, 0.002, this.emitAcc);
          this.drops.emit(lip.x, lip.y - 0.003, lip.z, dx * v0, dy * v0 - 0.05, 0, Math.min(0.004, r), m.T, ox);
        }
        this._segVol = dV;
        m.removeMass(dV * p.rho);
        const ps = this.pourStats;
        ps.vol += dV; ps.sumT += m.T * dV; ps.dross += ox * dV;
        // pour drags dross from near the lip with it
        this.dross.skim(0.9, 0, 0.35 * Math.min(1, Q * 4000));
      }
      if (!this.pourStats.wasFlowing) { if (this.pourStats.vol > 0) this.pourStats.interrupts++; this.pourStats.wasFlowing = true; }
    } else {
      this.emitAcc = 0;
      if (this.pourStats) this.pourStats.wasFlowing = false;
    }
    this.pourStats && (this.pourStats.height = this.pourHeight);
    this._streamT = m.T;
    this.stream.buildMesh(this.ctx.engine.time, this.lipPos, FOUNDRY_METAL[this.metalId].skin * (this.metalId === 'aluminum' ? 1 : 0.3));
    this.drops.update(sdt, this._hitDrop);
  }

  /** A stream segment reached something? */
  segmentHit(x, y, z, i) {
    const md = this.mold, sim = md.sim;
    const mx = x - MOLD_X[this.moldId], mz = z - MOLD_Z;
    const s = sim.surfaceAt(mx, mz);
    const st = this.stream;
    if (s !== null && y <= md.topY + s) {
      const vol = st.Q[i] * EMIT_DT;
      if (vol <= 0) return true;
      const vy = st.v[i * 3 + 1], v = Math.hypot(st.v[i * 3], vy, st.v[i * 3 + 2]);
      sim.addInflow(mx, mz, vol, st.T[i], st.ox[i], v);
      this._impact = this._impact || new THREE.Vector3(); this._impact.set(x, y, z); this._impactT = 0.15;
      // splash: metal We is ~5× lower than water — few, heavy droplets
      const We = this.props.rho * v * v * 0.008 / this.props.sigma;
      if (Math.random() < Math.min(0.5, Math.sqrt(We) * 0.012)) {
        const a = Math.random() * 6.28, sp = rnd(0.4, 0.9) * Math.min(2, v * 0.6);
        this.drops.emit(x, y + 0.004, z, Math.cos(a) * sp * 0.6, sp, Math.sin(a) * sp * 0.6, rnd(0.0012, 0.0026), st.T[i], st.ox[i]);
      }
      return true;
    }
    if (y <= SAND_Y) { this.spill(x, SAND_Y, z, st.Q[i] * EMIT_DT, st.T[i]); return true; }
    return false;
  }

  dropletHit(x, y, z, i) {
    const d = this.drops;
    const sim = this.mold.sim;
    const mx = x - MOLD_X[this.moldId], mz = z - MOLD_Z;
    const s = sim.surfaceAt(mx, mz);
    const vol = 4.18879 * d.r[i] ** 3;
    if (s !== null && y <= this.mold.topY + s) { sim.addInflow(mx, mz, vol, d.T[i], d.ox[i], 1); return true; }
    const onTable = x > TABLE.x0 && x < TABLE.x1 && z > TABLE.z0 && z < TABLE.z1;
    if ((onTable && y <= SAND_Y) || y <= 0.004) {
      this.spill(x, Math.max(y, 0.004), z, vol, d.T[i]);
      return true;
    }
    return false;
  }

  spill(x, y, z, vol, T) {
    if (this.pourStats) this.pourStats.spill += vol;
    if (Math.random() < 0.35) {
      const c = FOUNDRY_METAL[this.metalId];
      this.ctx.debris.emit({ pos: this.world(x, y + 0.004, z), vel: { x: rnd(-0.3, 0.3), y: 0.3, z: rnd(-0.3, 0.3) }, spread: 0.4, count: 1, size: [0.003, 0.007], temp: T, color: METALS[this.metalId].pbr.f0.map((v) => v * 0.6), life: 20, pitch: 0.7 });
      if (Math.random() < 0.3) this.ctx.smoke.emit({ pos: this.world(x, y, z), vel: { x: 0, y: 0.3, z: 0 }, count: 1, size: [0.02, 0.1], life: 1.2, opacity: 0.18, color: [0.4, 0.38, 0.35] });
      if (c.sparks) this.ctx.sparks.emit({ pos: this.world(x, y, z), dir: _up, spread: 1.2, speed: [0.5, 2], count: 3 * c.sparks, temp: [T - 150, T], life: [0.2, 0.6], size: 0.0018, profile: this.metalId === 'castiron' ? METALS.castiron.spark : null });
    }
  }

  processSimEvents(sim) {
    const ctx = this.ctx, md = this.mold;
    for (const ev of sim.events) {
      const i = ev.c % NX, j = (ev.c / NX) | 0;
      const x = MOLD_X[this.moldId] + (i - (NX - 1) / 2) * DX, z = MOLD_Z + (j - (NZ - 1) / 2) * DX;
      const y = md.topY + sim.b[ev.c] + sim.d[ev.c];
      if (ev.type === 'contact') {
        const cold = sim.Tm[ev.c] < 100;
        ctx.audio.hiss({ dur: cold ? 1.4 : 0.7, vol: cold ? 0.45 : 0.25, freq: 5200, bubbles: md.def.mat === 'sand' ? 0.4 : 0.15 });
        ctx.smoke.emit({ pos: this.world(x, y + 0.01, z), vel: { x: 0, y: 0.5, z: 0 }, count: cold ? 5 : 2, size: [0.02, 0.12], life: 1.5, opacity: cold ? 0.12 : 0.06, color: [0.7, 0.7, 0.7] });
        if (this.slowmoPour) { ctx.engine.slowmo = 0.3; this._slowT = 0.7; }
        ctx.engine.addTrauma(0.12);
      } else if (ev.type === 'spit' && this._spitCD <= 0) {
        // condensation on a cold mold flashes to steam (~1700× volume) and throws metal
        this._spitCD = 0.5;
        const n = 4 + (Math.random() * 5 | 0);
        for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, s = rnd(0.6, 1.6); this.drops.emit(x, y + 0.006, z, Math.cos(a) * s * 0.5, s * 1.4, Math.sin(a) * s * 0.5, rnd(0.0012, 0.003), this._streamT || 800, 0.2); }
        ctx.audio.crack(0.35, false); ctx.audio.hiss({ dur: 0.5, vol: 0.5, freq: 4000 });
        ctx.engine.addTrauma(0.25);
        ctx.smoke.emit({ pos: this.world(x, y + 0.01, z), vel: { x: 0, y: 0.9, z: 0 }, count: 5, size: [0.02, 0.16], life: 1.1, opacity: 0.2, color: [0.9, 0.9, 0.9] });
        this.pop('Steam spit! Preheat the mold', x, y + 0.05, z, '#9fd0ff');
      } else if (ev.type === 'drip') {
        if (this.drops.n < this.drops.cap - 10) this.drops.emit(x, y, z, (i === 0 ? -0.1 : i === NX - 1 ? 0.1 : 0), -0.05, (j === 0 ? -0.1 : j === NZ - 1 ? 0.1 : 0), rnd(0.0015, 0.003), sim.T[ev.c], sim.ox[ev.c]);
      }
    }
    sim.events.length = 0;
  }

  pop(text, x, y, z, color) {
    const s = this.toScreen(this.world(x, y, z));
    if (s.visible) this.ctx.hud.pop(text, s.x, s.y, color, 0.8);
  }

  updateMoldHeat(md, reset = false) {
    const sim = md.sim;
    const bil = (arr, k, l) => {
      const i0 = k >> 1, j0 = l >> 1, fi = (k & 1) * 0.5, fj = (l & 1) * 0.5;
      const i1 = Math.min(NX - 1, i0 + 1), j1 = Math.min(NZ - 1, j0 + 1);
      return (arr[j0 * NX + i0] * (1 - fi) + arr[j0 * NX + i1] * fi) * (1 - fj) + (arr[j1 * NX + i0] * (1 - fi) + arr[j1 * NX + i1] * fi) * fj;
    };
    if (md.heat) {
      const a = md.heat.array;
      for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
        const v = l * HX + k;
        a[v * 4] = reset ? TA : bil(sim.Tm, k, l);
        a[v * 4 + 2] = reset ? TA : bil(sim.TmPeak, k, l);
      }
      md.heat.needsUpdate = true;
    } else if (md.color) {
      // burnt sand: tan → brown → black with the peak temperature it saw (research §3.6)
      const a = md.color.array;
      for (let l = 0; l < HZ; l++) for (let k = 0; k < HX; k++) {
        const v = l * HX + k;
        const pk = reset ? TA : bil(sim.TmPeak, k, l);
        const burn = smooth((pk - 120) / 380);
        a[v * 3] = 1 - burn * 0.82; a[v * 3 + 1] = 1 - burn * 0.86; a[v * 3 + 2] = 1 - burn * 0.88;
      }
      md.color.needsUpdate = true;
    }
  }

  // =================================================================== knock-out
  startKnockout() {
    const md = this.mold, sim = md.sim;
    const res = buildCastingGeometry(sim, md.shape, this.props);
    const old = this.casting.geometry; this.casting.geometry = res.geometry; old.dispose();
    const u = this.castMat.userData.uniforms;
    u.uSolidRough.value = md.mat.rough; u.uTScale.value = 1; u.uSkin.value = 0.15;
    md.grp.add(this.casting);
    this.casting.position.set(0, 0, 0); this.casting.rotation.set(0, 0, 0); this.casting.visible = true;
    this.liquid.mesh.visible = false;
    this.castInfo = res;
    this.castT0 = sim.stats().meanT; this.castT = this.castT0;
    this.phase = 'knock';
    this.ko = { t: 0, stage: md.def.mat === 'sand' ? 'crumble' : 'flip', built: true, released: false };
    this.computeScore();
    this.view('reveal', 1.0);
    this.ctx.audio.clang({ pitch: 0.5, damping: 0.006, strength: 0.6, bright: 0.4 });
  }

  updateKnockout(sdt, rawDt) {
    const ko = this.ko; if (!ko || this.phase === 'melt') return;
    const md = this.mold, ctx = this.ctx;
    ko.t += rawDt;
    const landY = SAND_Y, landZ = MOLD_Z + 0.1;
    if (ko.stage === 'flip') {
      // rap the mold, flip it toward you about its front edge
      const k = Math.min(1, ko.t / 0.55);
      md.pivot.rotation.x = smooth(k) * 2.6;
      if (k >= 1) {
        ctx.audio.clang({ pitch: 0.42, damping: 0.003, strength: 0.9, bright: 0.5, anvilRing: 0.2 });
        ctx.engine.addTrauma(0.35); ctx.engine.punch(1.2);
        this.group.attach(this.casting);
        ko.stage = 'fall'; ko.t = 0;
        ko.p0 = this.casting.position.clone(); ko.r0 = this.casting.rotation.x;
      }
    } else if (ko.stage === 'crumble') {
      if (!ko.p0) { // first frame (frame-rate independent)
        const c = this.world(MOLD_X[this.moldId], md.topY - 0.02, MOLD_Z);
        ctx.debris.emit({ pos: c, vel: { x: 0, y: 1.2, z: 0.4 }, spread: 1.6, count: 140, size: [0.004, 0.016], color: [0.32, 0.25, 0.17], life: 6, jitter: 0.2, sound: false });
        ctx.debris.emit({ pos: c, vel: { x: 0, y: 0.8, z: 0.3 }, spread: 1.2, count: 60, size: [0.004, 0.012], color: [0.07, 0.06, 0.05], life: 6, jitter: 0.1, temp: 380, sound: false });
        ctx.smoke.emit({ pos: c, vel: { x: 0, y: 0.35, z: 0.1 }, count: 26, spread: 0.2, size: [0.05, 0.4], life: 3, opacity: 0.35, color: [0.45, 0.38, 0.3] });
        ctx.audio.crack(0.8, false); ctx.audio.hiss({ dur: 1.0, vol: 0.4, freq: 1200, q: 0.3 });
        ctx.engine.addTrauma(0.4);
        md.top.visible = false; md.sides.visible = false; if (this.flaskFrame) this.flaskFrame.visible = false;
        this.group.attach(this.casting);
        ko.p0 = this.casting.position.clone(); ko.r0 = 0;
      }
      const k = Math.min(1, ko.t / 0.7);
      this.casting.position.y = ko.p0.y + Math.sin(k * Math.PI) * 0.09;
      this.casting.position.z = ko.p0.z + k * 0.04;
      this.casting.rotation.x = smooth(k) * Math.PI;
      if (k >= 1) { this.casting.position.y = landY + 0.0005; this.landCasting(); }
    } else if (ko.stage === 'fall') {
      const k = Math.min(1, ko.t / 0.42);
      const p = this.casting.position;
      p.x = ko.p0.x;
      p.z = ko.p0.z + (landZ + MOLD_D * 0.0 - ko.p0.z) * k;
      p.y = ko.p0.y + (landY - ko.p0.y) * k * k + Math.sin(k * Math.PI) * 0.05;
      this.casting.rotation.x = ko.r0 + (Math.PI - ko.r0) * smooth(k);
      if (k >= 1) { p.y = landY + 0.0005; this.landCasting(); }
    } else if (ko.stage === 'rest' || ko.stage === 'hop') {
      if (md.def.mat !== 'sand') md.pivot.rotation.x *= Math.exp(-rawDt * 5);
      if (ko.stage === 'hop') {
        const k = Math.min(1, ko.t / 0.22);
        this.casting.position.y = SAND_Y + 0.0005 + Math.sin(k * Math.PI) * 0.012;
        if (k >= 1) { ko.stage = 'rest'; ko.t = 0; this.castingTink(0.4); }
      }
      if (!this.resultShown && ko.stage === 'rest' && ko.t > 1.4 && !this.quenchAnim) this.showResult();
    }
    // cooling of the revealed casting (lumped, Newton + radiation)
    if (this.casting.visible && ko.built) {
      const Tm = this.castT;
      const k = this.quenchAnim && this.quenchAnim.inWater ? 3.0 : 0.012 + 2e-5 * Math.max(0, Tm - 300);
      this.castT = TA + (Tm - TA) * Math.exp(-k * sdt * this.warp * 0.3);
      this.castMat.userData.uniforms.uTScale.value = Math.max(0, (this.castT - TA) / Math.max(1, this.castT0 - TA));
      if (this.castT > 150 && this._frame % 4 === 0) {
        const p = this.casting.getWorldPosition(_v); p.y += 0.02;
        ctx.smoke.emit({ pos: p, vel: { x: 0, y: 0.35, z: 0 }, count: 1, spread: 0.06, size: [0.02, 0.14], life: 2, opacity: Math.min(0.25, this.castT / 3000), color: [0.6, 0.6, 0.6] });
      }
      this.updateQuench(rawDt);
    }
  }

  landCasting() {
    const ko = this.ko; ko.stage = 'hop'; ko.t = 0;
    const ctx = this.ctx;
    this.castingTink(1);
    ctx.engine.addTrauma(0.3); ctx.engine.addHitstop(0.05);
    const p = this.casting.getWorldPosition(_v);
    ctx.smoke.emit({ pos: p, vel: { x: 0, y: 0.2, z: 0 }, count: 10, spread: 0.12, size: [0.03, 0.2], life: 1.5, opacity: 0.25, color: [0.45, 0.4, 0.33] });
    ctx.debris.emit({ pos: p, vel: { x: 0, y: 0.8, z: 0 }, spread: 1, count: 18, size: [0.002, 0.006], color: [0.35, 0.28, 0.2], life: 4, sound: false });
    this.view('reveal', 0.6);
  }

  castingTink(s) {
    const m = METALS[this.metalId];
    const hot = Math.max(0, Math.min(1, (this.castT - 300) / 900));
    const size = Math.max(0.6, Math.min(2, Math.cbrt((this.castInfo?.volume || 1e-4) / 1e-4)));
    this.ctx.audio.clang({ pitch: m.sound.pitch * 1.3, damping: m.sound.damping, bright: m.sound.bright, strength: 0.8 * s, hot, size });
    for (let i = 0; i < 3 * s; i++) setTimeout(() => this.ctx.audio.tink(0.55 + Math.random() * 0.3, 0.1 * s), 60 + i * 70);
  }

  updateQuench(rawDt) {
    const q = this.quenchAnim; if (!q) return;
    q.t += rawDt;
    const ctx = this.ctx;
    const dunk = _dunk.set(BUCKET.x, 0.2, BUCKET.z);
    if (q.t < 0.8) {
      const k = smooth(q.t / 0.8);
      this.casting.position.lerpVectors(q.from, dunk, k); this.casting.position.y += Math.sin(k * Math.PI) * 0.35;
    } else if (!q.inWater) {
      q.inWater = true;
      const hotK = Math.max(0, Math.min(1, (this.castT - 100) / 600));
      ctx.audio.hiss({ dur: 1.5 + 2.5 * hotK, vol: 0.4 + 0.5 * hotK, freq: 5000, bubbles: 0.5 + hotK });
      ctx.smoke.emit({ pos: this.world(BUCKET.x, 0.32, BUCKET.z), vel: { x: 0, y: 1.1, z: 0 }, count: 20 + 40 * hotK, spread: 0.2, size: [0.06, 0.5], life: 3, opacity: 0.4, color: [0.92, 0.92, 0.92], buoyancy: 0.8 });
      ctx.engine.addTrauma(0.2 + 0.3 * hotK);
      if (this.metalId === 'castiron' && this.castT > 500) {
        ctx.audio.crack(1, true); this.quenchCracked = true;
        ctx.hud.toast('Thermal shock: the cast iron cracked!', 'bad');
      }
    } else if (q.t > 2.6) {
      const k = smooth((q.t - 2.6) / 0.8);
      this.casting.position.lerpVectors(dunk, q.from, k); this.casting.position.y += Math.sin(k * Math.PI) * 0.3;
      if (k >= 1) { this.quenchAnim = null; this.casting.position.copy(q.from); this.castingTink(0.5); this.view('reveal', 0.8); if (!this.resultShown) this.ko.t = 0.6; }
    } else if (q.inWater && this._frame % 3 === 0) {
      ctx.smoke.emit({ pos: this.world(BUCKET.x + rnd(-0.08, 0.08), 0.3, BUCKET.z + rnd(-0.08, 0.08)), vel: { x: 0, y: 0.6, z: 0 }, count: 2, size: [0.04, 0.3], life: 2, opacity: 0.3, color: [0.9, 0.9, 0.9] });
    }
  }

  computeScore() {
    const sim = this.mold.sim, st = sim.stats(), m = METALS[this.metalId], p = this.props, ps = this.pourStats;
    const Tpour = ps.vol > 0 ? ps.sumT / ps.vol : this.melt.T;
    const win = Math.max(25, 0.4 * (m.pour - p.Tl));
    const dev = (Tpour - m.pour) / win;
    const shrink = sim.shrinkDip();
    const cavCells = this.mold.shape.cavCells;
    const fill = Math.min(1, st.fill);
    const fillScore = Math.pow(Math.max(0, Math.min(1, (fill - 0.5) / 0.47)), 1.3);
    const pen = {
      cold: Math.min(0.3, st.coldShut * 5),
      pores: Math.min(0.2, st.pores / cavCells * 5),
      incl: Math.min(0.25, st.inclusions / cavCells * 5 + (ps.vol ? ps.dross / ps.vol : 0) * 0.15),
      shrink: Math.min(0.2, Math.max(0, shrink - 0.04) * 0.9),
      temp: (1 - Math.exp(-dev * dev / 2)) * 0.22,
      flash: Math.min(0.12, Math.max(0, st.overflow - 0.03) * 0.5),
      spill: Math.min(0.1, ps.spill / Math.max(1e-7, ps.vol) * 0.6),
      zinc: Math.min(0.2, this.zincLoss * 0.5),
      interrupts: Math.min(0.1, Math.max(0, ps.interrupts - 1) * 0.03),
    };
    let tot = 0; for (const k in pen) tot += pen[k];
    const quality = Math.max(0, Math.min(1, fillScore * (1 - tot)));
    const pct = (v) => `${Math.round(v * 100)}%`;
    const mass = (this.castInfo?.volume || 0) * m.density;
    this.score = {
      quality, Tpour, dev, fill, st, shrink, pen,
      stats: [
        ['Fill', `${pct(fill)}${st.unfilled > 0.03 ? ' · misrun' : ''}`],
        ['Pour temp', `${Math.round(Tpour)} °C (ideal ${m.pour} ±${Math.round(win)})`],
        ['Cold shuts', st.coldCells ? `${st.coldCells} cells (−${pct(pen.cold)})` : 'none'],
        ['Gas porosity', st.pores ? `${st.pores} pores (−${pct(pen.pores)})` : 'sound'],
        ['Dross inclusions', st.inclusions ? `${st.inclusions} (−${pct(pen.incl)})` : 'clean'],
        ['Shrinkage dip', `${(shrink * 100).toFixed(1)}% of depth`],
        ['Flash / overflow', st.overflow > 0.03 ? `${pct(st.overflow)} (−${pct(pen.flash)})` : 'none'],
        ['Casting mass', mass > 1 ? `${mass.toFixed(2)} kg` : `${Math.round(mass * 1000)} g`],
      ],
    };
    if (this.zincLoss > 0.02) this.score.stats.push(['Zinc burn-off', `${pct(this.zincLoss)}`]);
  }

  showResult() {
    this.resultShown = true;
    const ctx = this.ctx, m = METALS[this.metalId], s = this.score;
    let q = s.quality;
    if (this.quenchCracked) { q *= 0.5; s.stats.push(['Quench', 'cracked (thermal shock)']); }
    this.phase = 'done';
    const title = `${m.name} ${MOLDS[this.moldId].name.split(' (')[0]}`;
    const r = ctx.game.complete({ station: 'foundry', metal: this.metalId, quality: q, title, stats: s.stats });
    ctx.game.bump && ctx.game.bump('pours');
    ctx.audio.ui(r.grade === 'S' || r.grade === 'A' ? 'perfect' : r.grade === 'F' || r.grade === 'D' ? 'bad' : 'good');
    const tip = this.tipFor(s);
    ctx.hud.showResult({
      title, grade: r.grade, stats: [['Quality', `${Math.round(q * 100)}%`], ...s.stats], reward: r.reward,
      extra: tip ? `<div class="muted" style="margin-top:8px">💡 ${tip}</div>` : '',
      onClose: () => { this.quenchCracked = false; this.newJob(); this.view('melt', 1.2); this.buildPanel(); },
    });
    if (this.contract && r.contract) this.contract = null;
  }

  tipFor(s) {
    const m = METALS[this.metalId];
    if (s.fill < 0.9) return s.Tpour < m.pour - 20 ? 'Misrun: the metal froze before filling — pour hotter, faster, or preheat the mold (H).' : 'Misrun: keep the stream on until the cavity is brim-full.';
    if (s.st && s.st.overflow > 0.2) return this.moldId === 'coin' ? 'Flash: the runner can only take ~10 mL/s — pour gently into the cup and let it feed the coins.' : 'Flash: metal ran over the mold face — ease off the tilt as the cavity brims.';
    if (s.pen.cold > 0.05) return 'Cold shut: fronts met too cool. Pour hotter and without stopping.';
    if (s.pen.incl > 0.05) return 'Dross inclusions: skim the melt (click the surface) right before lifting, and pour low (< 15 cm).';
    if (s.pen.pores > 0.05) return this.metalId === 'aluminum' ? 'Gas porosity: degas (F) and don\'t overheat aluminium — hydrogen solubility drops 20× on freezing.' : 'Gas porosity: avoid big superheat, flux the melt and preheat the mold.';
    if (s.pen.temp > 0.08) return s.Tpour > m.pour ? `Too hot: ${m.name} pours best near ${m.pour} °C.` : `Too cold: aim for ~${m.pour} °C at the lip.`;
    if (s.shrink > 0.1) return 'Shrink dip: top the casting up as it freezes (feed the last liquid).';
    return '';
  }

  // ===================================================================== visuals
  poolCenterWorld(out) {
    this.cruBody.updateWorldMatrix(true, false);
    return this.cruBody.localToWorld(out.set(0, CRU.floorY + 0.03, 0));
  }

  updatePool(t) {
    const m = this.melt, PG = this.PG;
    const geo = this.pool.geometry;
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, S = geo.attributes.mstate.array, C = geo.attributes.ncoord.array;
    const V = m.liquidVolume;
    if (V < 2e-7) { this.pool.visible = false; return; }
    this.pool.visible = true;
    const th = this.tilt, cth = Math.max(0.08, Math.cos(th)), sth = Math.sin(th);
    const Ri = CRU.Ri, Hi = CRU.Hi;
    const s = this.lut.level(V / this.lut.capacity, th);
    // floor centre and axis in station-local
    this.cruBody.updateWorldMatrix(true, false);
    const fl = this.cruBody.localToWorld(_v.set(0, CRU.floorY, 0)); fl.x -= this.x;
    const ac = s / cth;
    let u0 = -Ri / cth, u1 = Ri / cth;
    if (sth > 1e-3) { u0 = Math.max(u0, -ac / sth); u1 = Math.min(u1, (Hi - ac) / sth); }
    if (u1 <= u0) { this.pool.visible = false; return; }
    const cx = fl.x + sth * ac, cy = fl.y + s, cz = fl.z;
    const dross = this.dross, sl = this.slosh * 0.35;
    const boil = this.fluxT > 0 ? 0.0015 : 0;
    for (let j = 0; j <= PG; j++) for (let i = 0; i <= PG; i++) {
      const v = j * (PG + 1) + i;
      const su = i / PG, sw = j / PG * 2 - 1;
      const u = u0 + (u1 - u0) * su;
      const xc = u * cth;
      const wmax = Math.sqrt(Math.max(0, Ri * Ri - xc * xc)) * 0.985;
      const w = sw * wmax;
      const bub = boil ? boil * Math.sin(t * 30 + i * 1.7) * Math.sin(t * 23 + j * 2.1) : 0;
      P[v * 3] = cx + u; P[v * 3 + 1] = cy + u * sl + bub; P[v * 3 + 2] = cz + w;
      N[v * 3] = -sl; N[v * 3 + 1] = 1; N[v * 3 + 2] = 0;
      const ox = dross.sample(xc / Ri, w / Ri);
      // meniscus edge darkens/oxide collects on the wall
      const edge = Math.max(Math.abs(sw), Math.abs(su * 2 - 1));
      S[v * 4] = m.T; S[v * 4 + 1] = m.fl < 1 ? (1 - m.fl) * 0.5 : 0; S[v * 4 + 2] = Math.min(1, ox * 1.15 + smooth((edge - 0.85) / 0.15) * 0.25); S[v * 4 + 3] = 0;
      C[v * 3] = xc * 30; C[v * 3 + 1] = w * 30; C[v * 3 + 2] = 0;
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.normal.needsUpdate = true;
    geo.attributes.mstate.needsUpdate = true; geo.attributes.ncoord.needsUpdate = true;
  }

  updateScrap() {
    const m = this.melt;
    if (m.fl >= 1 && this._scrapFl >= 1) { this.chunks.visible = false; return; }
    this.chunks.visible = m.fl < 1;
    const geo = this.chunks.geometry, P = geo.attributes.position.array, O = this.scrapOrig, cid = this.scrapCid, H = this.scrapHeat.array;
    const level = CRU.floorY + m.fl * this.chargeVol / (Math.PI * CRU.Ri * CRU.Ri);
    // soften near the solidus: aluminium sags before it melts (no glow warning!)
    const sag = smooth((m.T - (this.props.Ts - 60)) / 60) * 0.25;
    for (let v = 0; v < cid.length; v++) {
      const k = cid[v], c = this.scrapCenters[k];
      const pr = smooth((m.fl - c[3]) / 0.32);
      const shrink = 1 - 0.85 * pr;
      const cy = c[1] + (Math.min(c[1], level - 0.004) - c[1]) * pr - sag * 0.006;
      const ox = O[v * 3] - c[0], oy = O[v * 3 + 1] - c[1], oz = O[v * 3 + 2] - c[2];
      P[v * 3] = c[0] * (1 - 0.3 * pr) + ox * shrink * (1 + sag * 0.2);
      P[v * 3 + 1] = cy + oy * shrink * (1 - pr * 0.6) * (1 - sag);
      P[v * 3 + 2] = c[2] * (1 - 0.3 * pr) + oz * shrink * (1 + sag * 0.2);
      H[v * 4] = m.T; H[v * 4 + 2] = Math.max(H[v * 4 + 2], m.T);
    }
    geo.attributes.position.needsUpdate = true; this.scrapHeat.needsUpdate = true;
    geo.computeVertexNormals();
    this._scrapFl = m.fl;
  }

  updateVisuals(sdt, t, rawDt) {
    const ctx = this.ctx, e = ctx.engine, m = this.melt, c = FOUNDRY_METAL[this.metalId];
    const W = this.x;
    const am = this._animMats || (this._animMats = [this.swirlMat, this.ventMat, this.burnerMat, this.zincMat, this.torchMat]);
    for (let i = 0; i < am.length; i++) am[i].userData.uniforms.uTime.value = t;
    const pw = this.throttle;
    this.swirlMat.userData.uniforms.uPower.value = pw; this.swirlMat.userData.uniforms.uAir.value = this.blower ? 1 : 0;
    this.burnerMat.userData.uniforms.uPower.value = pw; this.burnerMat.userData.uniforms.uAir.value = this.blower ? 1 : 0;
    const vu = this.ventMat.userData.uniforms;
    vu.uPower.value = (this.lidOpen ? 0.55 : 0.9) * pw * (0.6 + 0.4 * Math.min(1, this.Tf / 1000)); vu.uAir.value = this.blower ? 1 : 0;
    const home = this.cruPivot.position.y <= PLINTH_TOP + CRU.rimY + 0.01;
    this.vent.visible = !this.lidOpen || !home;
    if (this.lidOpen) { this.vent.position.y = DRUM_TOP - 0.05; this.vent.scale.set(0.22, 0.3 * pw + 0.05, 0.22); vu.uPower.value *= 0.6; } else { this.vent.position.y = DRUM_TOP + 0.075; this.vent.scale.set(0.09, 0.5 * pw + 0.05, 0.09); }
    // interior glow from the furnace gas temperature
    blackbody(this.Tf * 0.92, _col); this.refMat.emissive.copy(_col).multiplyScalar(0.9);
    blackbody(this.Tf * 0.8, _col); this.refTopMat.emissive.copy(_col).multiplyScalar(0.35);
    blackbody(m.T * (home ? 0.98 : 0.88), _col); this.cruMat.emissive.copy(_col).multiplyScalar(home ? 0.35 : 0.1);
    // crucible contents
    this.updatePool(t);
    this.updateScrap();
    // zinc flare over overheated brass
    const zf = c.zinc && m.T > 980 && m.fl > 0.5 ? Math.min(1, (m.T - 980) / 120) : 0;
    this.zincMat.userData.uniforms.uPower.value = zf * (0.7 + 0.3 * Math.sin(t * 17));
    this.poolCenterWorld(_v2);
    this.zincFlame.position.set(_v2.x - W, _v2.y + 0.02, _v2.z);
    this.zincFlame.visible = zf > 0.01;
    if (zf > 0 && this._frame % 2 === 0) ctx.smoke.emit({ pos: _v3.copy(_v2).setY(_v2.y + 0.08), vel: { x: 0, y: 0.6, z: 0 }, count: 1 + (zf * 2 | 0), spread: 0.04, size: [0.03, 0.35], life: 3, opacity: 0.5 * zf, color: [0.95, 0.95, 0.93], buoyancy: 0.5 });
    // fumes off the melt
    if (m.fl > 0.5 && m.T > 300 && this._frame % 5 === 0 && this.lidOpen) ctx.smoke.emit({ pos: _v3.copy(_v2).setY(_v2.y + 0.05), vel: { x: 0, y: 0.45, z: 0 }, count: 1, spread: 0.05, size: [0.03, 0.25], life: 2.4, opacity: 0.08 + this.dross.mean() * 0.1, color: [0.35, 0.33, 0.3], glow: m.T > 900 ? 0.15 : 0 });
    // skimmer animation
    this.updateSkimmer(rawDt);
    // heat haze sources
    if (this.Tf > 300) e.heatSource(_v.set(F.x + W, DRUM_TOP + 0.08, F.z), 0.12, Math.min(1.2, (this.Tf - 300) / 700) * (this.lidOpen ? 1 : 0.7));
    if (!home && m.T > 250) e.heatSource(_v.copy(_v2).setY(_v2.y + 0.06), 0.06, Math.min(1, (m.T - 250) / 800));
    const sim = this.mold.sim;
    let moldGlow = 0;
    if (sim.poured > 0 && this.liquid.mesh.visible) {
      if (this._frame % 10 === 0) this._mst = sim.stats();
      const st = this._mst || sim.stats();
      moldGlow = st.glowCells;
      if (st.maxT > 200) e.heatSource(_v.set(MOLD_X[this.moldId] + W, this.mold.topY + 0.03, MOLD_Z), 0.1, Math.min(1.2, (st.maxT - 200) / 600));
      // mold fumes / sand binder burn
      if (st.maxT > 300 && this._frame % 4 === 0) {
        const sand = this.mold.def.mat === 'sand';
        ctx.smoke.emit({ pos: this.world(MOLD_X[this.moldId] + rnd(-0.08, 0.08), this.mold.topY + 0.01, MOLD_Z + rnd(-0.04, 0.04)), vel: { x: 0, y: 0.4, z: 0 }, count: sand ? 2 : 1, spread: 0.03, size: [0.02, 0.2], life: 2, opacity: sand ? 0.25 : 0.1, color: sand ? [0.25, 0.23, 0.2] : [0.5, 0.5, 0.5], glow: sand && st.maxT > 600 ? 0.6 : 0 });
      }
      this._moldMaxT = st.maxT;
    }
    // sparks off an iron pour
    if (this.stream.flowing && c.sparks && this._impactT > 0) {
      this._impactT -= sdt;
      if (Math.random() < c.sparks * 0.9) ctx.sparks.emit({ pos: _v.copy(this._impact).setX(this._impact.x + W), dir: _up, spread: 1.1, speed: [0.6, 2.6], count: Math.ceil(2 * c.sparks), temp: [m.T - 100, m.T + 50], life: [0.25, 0.8], size: 0.0016, profile: this.metalId === 'castiron' ? METALS.castiron.spark : null, drag: 0.8 });
    }
    // lights: blackbody chroma, intensity ∝ emitting area × radiance (compressed)
    const fl = this.furnaceLight;
    const tf = this.Tf;
    blackbodyChroma(tf, fl.color);
    const flick = 0.9 + 0.1 * Math.sin(t * 23) * Math.sin(t * 7.3);
    fl.intensity = Math.max(0, (tf - 450) / 700) * (this.lidOpen ? 2.2 : 0.7) * flick * (0.4 + pw * 0.6);
    const sl = this.streamLight;
    const glowT = m.T * (c.glowLiquid > 0.5 ? 1 : 0.85);
    blackbodyChroma(Math.max(600, glowT), sl.color);
    if (this.stream.flowing) sl.position.copy(this.stream.mid); else sl.position.set(_v2.x - W, _v2.y + 0.1, _v2.z);
    sl.intensity = (home ? 0 : 1) * Math.min(0.45, Math.max(0, (glowT - 550) / 600) * Math.min(1.5, c.glowLiquid) * 0.3); // a few cm from the crucible: inverse-square is brutal
    // eye / camera adaptation: staring at 1400 °C iron stops the exposure down (like squinting at a pour)
    const hotT = home ? (this.casting.visible ? this.castT : 0) : glowT * (c.glowLiquid > 0.5 ? 1 : 0);
    e.exposureTarget = 1 / (1 + Math.max(0, hotT - 950) / 700);
    const ml = this.moldLight;
    ml.position.set(MOLD_X[this.moldId], this.mold.topY + 0.05, MOLD_Z + 0.08); // low & in front: lights the mold/table, no mirror hot-spot in the melt
    const mt = this._moldMaxT || 20;
    blackbodyChroma(Math.max(600, mt), ml.color);
    let castGlow = 0;
    if (this.casting.visible && this.ko && this.ko.built) { castGlow = Math.max(0, (this.castT - 550) / 500); this.casting.getWorldPosition(_v); ml.position.set(_v.x - W, _v.y + 0.12, _v.z); blackbodyChroma(Math.max(600, this.castT), ml.color); }
    ml.intensity = (this.liquid.mesh.visible ? Math.min(1.3, moldGlow / 900) * Math.min(1.5, c.glowLiquid) * 0.25 : 0) + castGlow * 0.3 * Math.min(1.5, c.glowLiquid);
    if (this._slowT > 0) { this._slowT -= rawDt; if (this._slowT <= 0) e.slowmo = 1; }
  }

  updateSkimmer(rawDt) {
    const sk = this.skimmer, s = this.skim;
    if (!s) { sk.position.lerp(this.skimRest, Math.min(1, rawDt * 6)); sk.rotation.z += (0.3 - sk.rotation.z) * Math.min(1, rawDt * 6); return; }
    s.t += rawDt;
    const dm = this.skimDross;
    dm.scale.setScalar(Math.min(1.6, 0.25 + s.amt * 8)); dm.scale.y *= 0.5;
    blackbody(this.melt.T * 0.9, _col); dm.material.emissive.copy(_col).multiplyScalar(0.35);
    if (s.stage === 'drag') {
      sk.position.lerp(_v.copy(s.pos).setY(s.pos.y - 0.002), Math.min(1, rawDt * 18)); sk.rotation.z += (0.45 - sk.rotation.z) * Math.min(1, rawDt * 8);
      if (s.t > 0.35 && !this.dragging) s.stage = 'lift';
    } else if (s.stage === 'lift') {
      // lift out and flick the clump into the pail
      sk.position.lerp(_v.copy(this.pailPos).setY(0.45), Math.min(1, rawDt * 7));
      if (sk.position.distanceTo(_v) < 0.05) {
        if (s.amt > 0.003) {
          const c = FOUNDRY_METAL[this.metalId];
          this.ctx.debris.emit({ pos: this.world(sk.position.x, sk.position.y, sk.position.z), vel: { x: 0, y: -0.5, z: 0 }, spread: 0.3, count: 2 + Math.min(6, s.amt * 60 | 0), size: [0.006, 0.014], temp: this.melt.T * 0.9, color: c.oxide.map((v) => v * 0.8), life: 14, pitch: 0.6 });
          this.ctx.audio.tink(0.5, 0.15);
          const sc = this.toScreen(this.world(sk.position.x, sk.position.y + 0.05, sk.position.z));
          if (sc.visible) this.ctx.hud.pop(`dross −${Math.round(s.amt * 100)}%`, sc.x, sc.y, '#c8c0b0', 0.7);
        }
        this.skim = null; dm.scale.setScalar(0.001);
      }
    }
  }

  updateAudio(rawDt) {
    const a = this.ctx.audio;
    if (!a.ctx) return;
    const roar = a.loop('fd-furnace', 'forge');
    roar.set({ vol: 0.12 + 0.35 * this.throttle * (this.lidOpen ? 1 : 0.75) + (this.blower ? 0.12 : 0), freq: 220 + 650 * this.throttle + (this.blower ? 700 : 0) + (this.lidOpen ? 250 : 0) });
    const pourL = a.loop('pour', 'pour');
    const f = Math.min(1, this.flow / 1.5e-4);
    pourL.set({ vol: this.stream.flowing ? 0.15 + 0.6 * f : 0, rate: 0.7 + 0.6 * f, freq: 500 + 1300 * f });
    const boil = a.loop('fd-boil', 'boil');
    boil.set({ vol: this.fluxT > 0 ? 0.35 : (this.liquid.mesh.visible && (this._moldMaxT || 0) > this.props.Ts && this.mold.def.mat === 'sand' ? 0.12 : 0), rate: 0.8 });
  }

  updateHud() {
    const hud = this.ctx.hud, m = this.melt, p = this.props, M = METALS[this.metalId];
    const T = m.T;
    const win = Math.max(25, 0.4 * (M.pour - p.Tl));
    let state;
    if (m.fl <= 0) state = T > p.Ts - 80 ? 'Solid · softening' : 'Solid';
    else if (m.fl < 1) state = `Melting ${Math.round(m.fl * 100)}% · plateau`;
    else state = `Liquid · +${Math.round(T - p.Tl)} K superheat`;
    const lo = p.Tl - 60, hi = M.pour + win + 160;
    const ro = [
      { label: 'Melt', value: `${Math.round(T)} °C · ${heatName(T)}`, color: tempColorCss(T) },
      { label: 'State', value: state },
      { label: `Pour ${M.pour}±${Math.round(win)} °C`, value: Math.abs(T - M.pour) <= win ? 'IN WINDOW' : T < M.pour ? 'too cold' : 'too hot', bar: (T - lo) / (hi - lo), mark: (M.pour - lo) / (hi - lo), barColor: Math.abs(T - M.pour) <= win ? '#7cf0a0' : '#f0a040' },
      { label: 'Furnace', value: `${Math.round(this.Tf)} °C${this.blower ? ' · blower' : ''}${this.lidOpen ? ' · lid open' : ''}` },
      { label: 'Dross', value: `${Math.round(this.dross.mean() * 100)}%`, bar: this.dross.mean(), barColor: '#a09080' },
      { label: 'Gas', value: `${Math.round(this.gas * 100)}%`, bar: this.gas, barColor: '#80b0f0' },
    ];
    if (FOUNDRY_METAL[this.metalId].zinc) ro.push({ label: 'Zinc loss', value: `${(this.zincLoss * 100).toFixed(1)}%` });
    const sim = this.mold.sim;
    if (this.phase === 'pour' || sim.poured > 0) {
      const st = this._mst || sim.stats();
      ro.push({ label: 'Mold fill', value: `${Math.round(Math.min(1, st.fill) * 100)}%`, bar: st.fill, barColor: '#ffb060' });
      if (this.phase === 'pour') ro.push({ label: 'Flow', value: `${(this.flow * 1e6).toFixed(0)} mL/s · tilt ${Math.round(this.tilt * 57.3)}° · ${Math.round(this.pourHeight * 100)} cm` });
      ro.push({ label: 'Solidified', value: `${Math.round(st.solid * 100)}% · mold ${Math.round(st.moldMax)} °C`, bar: st.solid, barColor: '#9090a0' });
    }
    if (this.casting.visible && this.ko && this.ko.built) ro.push({ label: 'Casting', value: `${Math.round(this.castT)} °C`, color: tempColorCss(this.castT) });
    hud.setReadouts(ro);
    // meter + hint per phase
    let hint = '';
    if (this.phase === 'melt') {
      hud.meter(m.fl < 1, m.fl, m.fl > 0 ? 'Melting (latent heat plateau)' : `Heating ${Math.round(T)} °C → ${p.Ts} °C`, null);
      hint = m.fl < 1
        ? '<b>[ ]</b> throttle · <b>B</b> blower · <b>L</b> lid (closed = hotter) · time warp in panel'
        : `Liquid! <b>Click/drag</b> the surface to skim dross · <b>F</b> flux/degas · <b>H</b> preheat mold · <b>E</b> lift at ~${M.pour} °C`;
    } else if (this.phase === 'pour') {
      hud.meter(true, Math.min(1, (this._mst || sim.stats()).fill), 'Fill the cavity', [0.97, 1]);
      hint = '<b>Hold LMB + drag up/down</b> to tilt · move to aim · <b>wheel</b> pour height · <b>Space</b> stop · <b>R</b> return · <b>T</b> slow-mo';
    } else if (this.phase === 'cool') {
      const st = this._mst || sim.stats();
      hud.meter(true, st.solid, 'Solidifying…', [0.97, 1]);
      hint = st.solid > 0.97 && !st.liquidCells ? '<b>K</b> knock out the casting!' : 'Freezing from the walls in… (<b>E</b> to top up / feed the shrink)';
    } else if (this.phase === 'knock' || this.phase === 'done') {
      hud.meter(false);
      hint = '<b>Q</b> quench in the bucket';
    } else hud.meter(false);
    hud.setHint(hint);
  }

  idle(dt) {
    this.furnaceLight.intensity = 0; this.streamLight.intensity = 0; this.moldLight.intensity = 0;
    // furnace keeps roaring off-screen; slow drift of temperatures
    this.Tf += (25 + this.throttle * 1150 - this.Tf) * (1 - Math.exp(-dt / 400));
  }
}
