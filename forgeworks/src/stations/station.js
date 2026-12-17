// Base class every workstation extends. The whole workshop is one continuous scene;
// each station owns a Group placed at its own x offset (see STATIONS_X) and the camera
// flies between them.
//
// ctx = {
//   engine  : Engine (renderer, camera, controls, flyTo, addTrauma, addHitstop, punch,
//             addFlash, heatSource, exposureTarget, helmetTarget, slowmo)
//   scene, camera,
//   audio   : AudioEngine (clang, tink, hiss, crack, ui, loop(name, kind))
//   sparks  : SparkSystem (emit, floorY, boxes, glow, centroid)
//   smoke   : SmokeSystem (emit)
//   debris  : DebrisSystem (emit)
//   hud     : Hud (setPanel, setReadouts, setHint, toast, pop, showResult, meter)
//   game    : Game (activeContract, metalUnlocked(id), complete(result), mode)
//   input   : { ndc: Vector2, raycaster: Raycaster, buttons, shift, ctrl, pointerX, pointerY }
//   hotMaterials: Set of hot-metal materials (uTime ticking)
// }
import * as THREE from 'three';

export class Station {
  constructor(ctx, { id, name, x, icon = '' }) {
    this.ctx = ctx;
    this.id = id;
    this.name = name;
    this.icon = icon;
    this.x = x;
    this.group = new THREE.Group();
    this.group.position.x = x;
    this.group.name = id;
    ctx.scene.add(this.group);
    this.active = false;
  }

  /** Build static props + interactive objects once at start-up. */
  build() {}

  /** Becomes the active station. `params` may hold { metal, contract }. */
  enter(params = {}) {}

  /** Leaving: stop loops, hide station-specific hud. */
  exit() {}

  /** Per-frame update while active (dt = sim dt; 0 during hit-stop). rawDt always real. */
  update(dt, t, rawDt) {}

  /** Cheap per-frame update while NOT active (e.g. coals glowing, things cooling). */
  idle(dt, t) {}

  onPointerDown(e) {}
  onPointerMove(e) {}
  onPointerUp(e) {}
  onWheel(e) {}
  onKeyDown(e) {}
  onKeyUp(e) {}

  // ---- helpers -------------------------------------------------------------------
  /** Raycast the pointer against objects (array or Object3D). */
  pick(objects, recursive = true) {
    const { raycaster, ndc } = this.ctx.input;
    raycaster.setFromCamera(ndc, this.ctx.camera);
    const arr = Array.isArray(objects) ? objects : [objects];
    return raycaster.intersectObjects(arr, recursive)[0] || null;
  }

  /** Intersect pointer ray with a world-space plane. */
  pickPlane(normal, point, target = new THREE.Vector3()) {
    const { raycaster, ndc } = this.ctx.input;
    raycaster.setFromCamera(ndc, this.ctx.camera);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
    return raycaster.ray.intersectPlane(plane, target);
  }

  /** World position -> screen pixels (for hud.pop). */
  toScreen(v) {
    const p = v.clone().project(this.ctx.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, visible: p.z < 1 };
  }

  /** Station-local -> world. */
  world(x, y, z) { return new THREE.Vector3(x + this.x, y, z); }
}
