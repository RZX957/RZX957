// Rendering core: WebGL2 + HDR half-float pipeline.
//   RenderPass (MSAA) -> UnrealBloom (HDR incandescence) -> HeatHaze (screen-space
//   refraction above hot spots) -> Grade (exposure eye-adaptation, welding-helmet lens,
//   flash, chromatic aberration, vignette, grain) -> OutputPass (AgX tone map + sRGB).
// Game feel: trauma-squared camera shake (Perlin-ish), hit-stop, FOV punch, slow-mo.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const MAX_HOT = 8;

const HazeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uHot: { value: Array.from({ length: MAX_HOT }, () => new THREE.Vector4()) },
    uCount: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uAspect; uniform vec4 uHot[${MAX_HOT}]; uniform int uCount;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
    float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
    void main(){
      vec2 off = vec2(0.0);
      for (int i = 0; i < ${MAX_HOT}; i++) {
        if (i >= uCount) break;
        vec4 s = uHot[i];               // xy = screen uv of source, z = radius, w = strength
        vec2 d = vUv - s.xy; d.x *= uAspect;
        // plume rises above the source: elongated upward, fades sideways
        float up = clamp(d.y / (s.z * 3.0), -0.3, 1.0);
        float side = abs(d.x) / (s.z * (1.0 + up * 1.5));
        float mask = smoothstep(1.0, 0.0, side) * smoothstep(-0.3, 0.05, up) * smoothstep(1.0, 0.4, up);
        vec2 q = vec2(d.x * 40.0, d.y * 22.0 - uTime * 3.5);
        off += mask * s.w * vec2(n(q) - 0.5, n(q + 17.3) - 0.5);
      }
      gl_FragColor = texture2D(tDiffuse, vUv + off * 0.012);
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1 },
    uHelmet: { value: 0 },       // 0..1 auto-darkening lens engaged
    uLens: { value: 0.006 },     // lens transmittance when dark (shade ~11)
    uFlash: { value: new THREE.Vector3(0, 0, 0) },
    uChroma: { value: 0.0015 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.035 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uTime, uExposure, uHelmet, uLens, uChroma, uVignette, uGrain; uniform vec3 uFlash;
    varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p + uTime, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 ca = c * r2 * uChroma * 8.0;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv - ca).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv + ca).b;
      col *= uExposure;
      // welding lens: shade ~#11 cuts visible light ~1/1000 and tints green
      vec3 lens = vec3(0.30, 0.60, 0.22);
      col = mix(col, col * lens * uLens, uHelmet);
      col += uFlash;
      float vig = 1.0 - uVignette * smoothstep(0.08, 0.55, r2 * 1.6);
      col *= vig;
      // helmet frame edge
      if (uHelmet > 0.01) {
        vec2 a = abs(c) * vec2(1.0, 1.55);
        float frame = smoothstep(0.30, 0.34, max(a.x, a.y));
        col = mix(col, vec3(0.0), frame * uHelmet);
      }
      col += (rnd(vUv * 731.0) - 0.5) * uGrain * (0.2 + 0.8 * dot(col, vec3(0.333)) + 0.02);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }`,
};

export class Engine {
  constructor(container) {
    this.container = container;
    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.02, 200);
    this.camera.position.set(0, 1.6, 2.2);
    this.baseFov = 45;

    // ----- post stack ------------------------------------------------------
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55, 0.55, 0.92);
    this.composer.addPass(this.bloom);
    this.haze = new ShaderPass(HazeShader);
    this.composer.addPass(this.haze);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    // ----- controls / camera rig --------------------------------------------
    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_ROTATE };
    this.controls.enablePan = false;
    this.controls.minDistance = 0.3;
    this.controls.maxDistance = 6;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.camTween = null;

    this.trauma = 0;         // 0..1, shake = trauma^2
    this.hitstop = 0;        // seconds of frozen sim remaining
    this.slowmo = 1;
    this.fovPunch = 0;
    this.flash = new THREE.Vector3();
    this.exposureTarget = 1;
    this.exposure = 1;
    this.helmet = 0; this.helmetTarget = 0;
    this.hotSpots = [];
    this.time = 0;
    this.quality = 1;
    this._frameTimes = [];
    this._shakeOffset = new THREE.Vector3();

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.haze.uniforms.uAspect.value = w / h;
  }

  /** Smoothly fly the camera to a pose. */
  flyTo(position, target, duration = 1.2, limits = null) {
    this.camTween = {
      p0: this.camera.position.clone(), t0: this.controls.target.clone(),
      p1: new THREE.Vector3(...position), t1: new THREE.Vector3(...target),
      k: 0, dur: duration,
    };
    if (limits) Object.assign(this.controls, limits);
  }

  addTrauma(a) { this.trauma = Math.min(1, this.trauma + a); }
  addHitstop(s) { this.hitstop = Math.max(this.hitstop, s); }
  punch(f) { this.fovPunch += f; }
  addFlash(r, g, b) { this.flash.x += r; this.flash.y += g; this.flash.z += b; }

  /** Register a heat-haze source for this frame (world position, world radius, strength). */
  heatSource(pos, radius, strength) {
    if (this.hotSpots.length < MAX_HOT) this.hotSpots.push([pos.clone ? pos.clone() : pos, radius, strength]);
  }

  /** Returns sim dt (0 during hitstop). */
  beginFrame(rawDt) {
    this.time += rawDt;
    let dt = rawDt * this.slowmo;
    if (this.hitstop > 0) { this.hitstop -= rawDt; dt = 0; }
    this.hotSpots.length = 0;
    // adaptive quality: watch frame time and scale pixel ratio
    this._frameTimes.push(rawDt);
    if (this._frameTimes.length > 90) {
      const avg = this._frameTimes.reduce((a, b) => a + b, 0) / this._frameTimes.length;
      this._frameTimes.length = 0;
      const pr = this.renderer.getPixelRatio();
      const maxPr = Math.min(window.devicePixelRatio, 2);
      if (avg > 1 / 45 && pr > 0.6) this.setPixelRatio(Math.max(0.6, pr - 0.2));
      else if (avg < 1 / 58 && pr < maxPr) this.setPixelRatio(Math.min(maxPr, pr + 0.1));
    }
    return dt;
  }

  setPixelRatio(pr) {
    this.renderer.setPixelRatio(pr);
    this.resize();
  }

  render(rawDt) {
    const cam = this.camera;
    // camera tween
    if (this.camTween) {
      const tw = this.camTween;
      tw.k = Math.min(1, tw.k + rawDt / tw.dur);
      const e = tw.k < 0.5 ? 4 * tw.k ** 3 : 1 - (-2 * tw.k + 2) ** 3 / 2;
      cam.position.lerpVectors(tw.p0, tw.p1, e);
      this.controls.target.lerpVectors(tw.t0, tw.t1, e);
      if (tw.k >= 1) this.camTween = null;
    }
    // undo last frame's shake before controls update
    cam.position.sub(this._shakeOffset);
    this.controls.update();
    // trauma shake
    this.trauma = Math.max(0, this.trauma - rawDt * 1.6);
    const s = this.trauma * this.trauma;
    const t = this.time * 38;
    this._shakeOffset.set(
      (Math.sin(t * 1.13) + Math.sin(t * 2.71 + 1.3) * 0.5) * 0.012 * s,
      (Math.sin(t * 1.37 + 2.1) + Math.sin(t * 3.13) * 0.5) * 0.012 * s,
      Math.sin(t * 0.97 + 4.2) * 0.006 * s,
    );
    cam.position.add(this._shakeOffset);
    // fov punch
    this.fovPunch *= Math.exp(-rawDt * 9);
    cam.fov = this.baseFov - this.fovPunch;
    cam.updateProjectionMatrix();

    // exposure adaptation (eye/camera), helmet lens
    this.exposure += (this.exposureTarget - this.exposure) * (1 - Math.exp(-rawDt * 3));
    this.helmet += (this.helmetTarget - this.helmet) * (1 - Math.exp(-rawDt * (this.helmetTarget > this.helmet ? 40 : 6)));
    this.flash.multiplyScalar(Math.exp(-rawDt * 14));

    const g = this.grade.uniforms;
    g.uTime.value = this.time;
    g.uExposure.value = this.exposure;
    g.uHelmet.value = this.helmet;
    g.uFlash.value.copy(this.flash);

    // project heat-haze sources
    const hz = this.haze.uniforms;
    hz.uTime.value = this.time;
    let n = 0;
    const v = new THREE.Vector3();
    for (const [p, r, str] of this.hotSpots) {
      v.copy(p).project(cam);
      if (v.z > 1 || v.z < -1) continue;
      const dist = cam.position.distanceTo(p);
      const sr = r / (dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) * 0.5;
      hz.uHot.value[n].set(v.x * 0.5 + 0.5, v.y * 0.5 + 0.5, Math.max(0.01, sr), str);
      if (++n >= MAX_HOT) break;
    }
    hz.uCount.value = n;
    this.haze.enabled = n > 0;
    this.composer.render(rawDt);
  }
}
