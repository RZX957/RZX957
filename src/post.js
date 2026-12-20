// Post-processing stack: HDR render -> bloom -> tone map (OutputPass) ->
// film pass (grain, vignette, chromatic aberration, gritty grade).
// Plus procedural lens-flare textures for the bare basement bulbs.
import * as THREE from 'three';
import { EffectComposer, RenderPass, UnrealBloomPass, ShaderPass, OutputPass } from 'three';

const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: 0.07 },
    uVignette: { value: 0.42 },
    uCA: { value: 0.0016 },
    uRes: { value: new THREE.Vector2(1, 1) },
    uSlow: { value: 0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime, uGrain, uVignette, uCA, uSlow;
    uniform vec2 uRes;
    varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
    void main() {
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // chromatic aberration grows toward the edges (cheap lens)
      vec2 off = c * r2 * (uCA * 16.0 + uSlow * 0.02);
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // gritty grade: crush blacks a touch, cool shadows, warm highlights
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 0.88 - uSlow * 0.25);
      col += vec3(-0.012, 0.0, 0.018) * (1.0 - l) + vec3(0.02, 0.008, -0.015) * l;
      col = max(col - 0.012, 0.0) * 1.03;
      // vignette
      col *= 1.0 - smoothstep(0.18, 0.75, r2 * (1.0 + uVignette)) * (uVignette + uSlow * 0.25);
      // film grain: luminance-weighted, animated, at screen-pixel scale
      vec2 px = floor(vUv * uRes);
      float g = hash(px + fract(uTime * 7.31) * 113.0) - 0.5;
      col += g * uGrain * (0.55 + 0.45 * (1.0 - l));
      // occasional faint horizontal scan flicker for that CCTV-basement feel
      col *= 1.0 - 0.015 * step(0.985, hash(vec2(floor(uTime * 24.0), 3.1)));
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.film = new ShaderPass(FilmShader);
    this.composer.addPass(this.film);
    this.enabled = true;
    this.time = 0;
  }

  setSize(w, h, dpr) {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    // bloom at reduced resolution: it's blurry anyway, saves a lot on phones
    this.bloom.setSize(Math.max(1, Math.round(w * dpr * 0.5)), Math.max(1, Math.round(h * dpr * 0.5)));
    this.film.uniforms.uRes.value.set(w * dpr, h * dpr);
  }

  setLevel(level) {
    // 'low' = plain render, 'auto'/'high' = full stack
    this.enabled = level !== 'low';
  }

  render(scene, camera, dt, slow) {
    if (!this.enabled) { this.renderer.render(scene, camera); return; }
    this.time += dt;
    const u = this.film.uniforms;
    u.uTime.value = this.time;
    u.uSlow.value += ((slow ? 1 : 0) - u.uSlow.value) * Math.min(1, dt * 6);
    this.composer.render(dt);
  }
}

// ------------------------------------------------------------- lens flares
function flareTex(draw, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let FLARES = null;
function flareTextures() {
  if (FLARES) return FLARES;
  const core = flareTex((g, s) => {
    const h = s / 2;
    let gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.08, 'rgba(255,240,210,0.9)');
    gr.addColorStop(0.3, 'rgba(255,190,120,0.25)');
    gr.addColorStop(1, 'rgba(255,160,80,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
    // anamorphic streak
    gr = g.createLinearGradient(0, 0, s, 0);
    gr.addColorStop(0, 'rgba(160,200,255,0)'); gr.addColorStop(0.5, 'rgba(200,225,255,0.85)'); gr.addColorStop(1, 'rgba(160,200,255,0)');
    g.fillStyle = gr; g.fillRect(0, h - 1.5, s, 3);
    // star spikes
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = 'rgba(255,230,200,0.35)'; g.lineWidth = 1.5;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + 0.3;
      g.beginPath(); g.moveTo(h, h); g.lineTo(h + Math.cos(a) * h, h + Math.sin(a) * h); g.stroke();
    }
  }, 256);
  const hex = flareTex((g, s) => {
    const h = s / 2;
    g.beginPath();
    for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](h + Math.cos(a) * h * 0.9, h + Math.sin(a) * h * 0.9); }
    g.closePath();
    const gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, 'rgba(255,255,255,0.08)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0.05)');
    g.fillStyle = gr; g.fill();
  });
  const ring = flareTex((g, s) => {
    const h = s / 2;
    const gr = g.createRadialGradient(h, h, h * 0.6, h, h, h);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(180,255,220,0.25)'); gr.addColorStop(0.75, 'rgba(255,180,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  });
  FLARES = { core, hex, ring };
  return FLARES;
}

// Screen-space lens flares: sprites laid along the line from each light through
// the screen centre (classic camera-lens ghosting). No framebuffer reads, so it
// works with the MSAA composer target and costs a handful of sprites.
export class Flares {
  constructor(camera) {
    this.camera = camera;
    this.group = new THREE.Group();
    this.group.renderOrder = 999;
    camera.add(this.group);
    this.lights = [];
    this.v = new THREE.Vector3();
    this.d = new THREE.Vector3();
  }

  add(worldPos, color = 0xffd6a0, size = 1) {
    const T = flareTextures();
    const mk = (tex, scale, f, tint, op) => {
      const m = new THREE.SpriteMaterial({ map: tex, color: tint, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false, toneMapped: false });
      const sp = new THREE.Sprite(m);
      sp.renderOrder = 999; sp.frustumCulled = false;
      this.group.add(sp);
      return { sp, scale: scale * size, f, op };
    };
    const c = new THREE.Color(color);
    const els = [
      mk(T.core, 0.16, 0, c, 0.9),
      mk(T.hex, 0.022, 0.45, new THREE.Color(0x88aaff), 0.5),
      mk(T.hex, 0.036, 0.72, new THREE.Color(0xffaa66), 0.45),
      mk(T.ring, 0.15, 0.98, c, 0.2),
      mk(T.hex, 0.016, 1.2, new THREE.Color(0x99ffcc), 0.5),
    ];
    const L = { pos: worldPos.clone(), els, vis: 0, flicker: 1 };
    this.lights.push(L);
    return L;
  }

  update(dt, enabled) {
    const cam = this.camera;
    for (const L of this.lights) {
      this.v.copy(L.pos).project(cam);
      // fade out behind the camera and toward/off the screen edges
      let target = 0;
      if (enabled && this.v.z < 1) {
        const e = Math.max(Math.abs(this.v.x), Math.abs(this.v.y));
        target = Math.max(0, 1 - Math.max(0, e - 0.75) / 0.35) * L.flicker;
      }
      L.vis += (target - L.vis) * Math.min(1, dt * 10);
      const D = 1; // sprites live 1 m in front of the camera
      const hy = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * D, hx = hy * cam.aspect;
      for (const el of L.els) {
        // ghost position: interpolate from light (f=0) through centre to mirrored point (f=1)
        const x = this.v.x * (1 - 2 * el.f), y = this.v.y * (1 - 2 * el.f);
        el.sp.position.set(x * hx, y * hy, -D);
        const s = el.scale * (el.f === 0 ? 1 : 1 + 0.4 * Math.hypot(this.v.x, this.v.y));
        el.sp.scale.set(s, s, 1);
        el.sp.material.opacity = el.op * L.vis;
        el.sp.visible = L.vis > 0.01;
      }
    }
  }
}
