// ─────────────────────────────────────────────────────────────────────────────
//  03 · Emergence — the ant as a superorganism of particles
//
//  • The hero ant (createAnt) is voxelised on the CPU: triangles are rasterised
//    into a sparse grid, then thickened inward along the surface normal into a
//    2-voxel shell. Each voxel stores which body part it came from and its
//    position in that part's frame, so we can re-pose it for every gait frame.
//  • K gait frames of "home" positions + normals are packed into a float atlas.
//    The GPU sim (GPUComputationRenderer) blends between frames, so the voxel
//    ant walks in place in sync with the real mesh ant.
//  • Velocity sim: spring-to-home (staggered "condense"), curl-noise smoke when
//    released, a view-ray tunnel under the cursor, refilling blast holes.
//  • Three renderers over the same particles: bevelled VOXELS, anisotropic
//    GAUSSIAN SPLATS (true 3DGS covariance projection, 2-pass core+halo) and
//    CS2-style volumetric SMOKE billboards. Plus the real MESH ant.
//  • Masking lens: two representations are rendered to two targets and
//    composited through a refractive circular lens.
// ─────────────────────────────────────────────────────────────────────────────
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GPUComputationRenderer } from 'three/examples/jsm/misc/GPUComputationRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createAnt, CASTES, PALETTES } from '../lib/antModel.js';
import { LensPass } from '../lib/lensPass.js';
import './voxel.css';

const SPEED = 0.2;              // gait speed used for both the mesh and the voxel frames
const TARGET_LEN = 1.5;         // every caste is fitted to this length (world units)
const FISHEYE = 0.12, ZOOM = 1.14;

// ── GLSL: simplex noise + curl ─────────────────────────────────────────────
const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
vec3 snoise3(vec3 x){ return vec3(snoise(x), snoise(vec3(x.y-19.1,x.z+33.4,x.x+47.2)), snoise(vec3(x.z+74.2,x.x-124.5,x.y+99.4))); }
vec3 curlNoise(vec3 p){
  const float e = 0.1;
  vec3 dx=vec3(e,0.0,0.0), dy=vec3(0.0,e,0.0), dz=vec3(0.0,0.0,e);
  vec3 px0=snoise3(p-dx), px1=snoise3(p+dx), py0=snoise3(p-dy), py1=snoise3(p+dy), pz0=snoise3(p-dz), pz1=snoise3(p+dz);
  float x = py1.z-py0.z-pz1.y+pz0.y; float y = pz1.x-pz0.x-px1.z+px0.z; float z = px1.y-px0.y-py1.x+py0.x;
  return vec3(x,y,z)/(2.0*e) * 0.35;
}`;

const HOME_FN = /* glsl */`
uniform sampler2D tHome; uniform float uFrameA, uFrameB, uBlend, uK;
vec4 homeAt(vec2 uv){
  vec4 a = texture2D(tHome, vec2(uv.x, (uv.y + uFrameA) / uK));
  vec4 b = texture2D(tHome, vec2(uv.x, (uv.y + uFrameB) / uK));
  return vec4(mix(a.xyz, b.xyz, uBlend), a.w);
}`;

const VEL_SHADER = /* glsl */`
uniform float uTime, uDt, uCondense, uStiff, uTurb;
uniform vec3 uRayO, uRayD; uniform float uRayR, uRayOn;
uniform vec4 uBlasts[4]; uniform float uBlastR;
uniform vec4 uImpulse; uniform float uImpulseR;
uniform vec3 uCenter, uCloud; uniform float uGaitRate;
${HOME_FN}
${NOISE}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(tPos, uv); vec4 V = texture2D(tVel, uv);
  vec4 H = homeAt(uv); vec3 home = H.xyz; float seed = H.w;
  float k = smoothstep(seed * 0.75, seed * 0.75 + 0.25, uCondense);

  // view-ray tunnel (a bullet through CS smoke)
  vec3 rel = P.xyz - uRayO; vec3 perp = rel - uRayD * dot(rel, uRayD); float dr = length(perp);
  vec3 relH = home - uRayO; float drH = length(relH - uRayD * dot(relH, uRayD));
  float tunnel = uRayOn * (1.0 - smoothstep(uRayR * 0.7, uRayR * 1.1, drH + fract(seed * 31.7) * uRayR * 0.25));
  vec3 acc = perp / max(dr, 1e-4) * uRayOn * (1.0 - smoothstep(0.0, uRayR * 1.25, dr)) * 16.0;

  // grenade holes that refill from the rim inwards
  float hole = 0.0;
  for (int i = 0; i < 4; i++) {
    float age = uTime - uBlasts[i].w;
    if (age >= 0.0 && age < 8.0) {
      float R = uBlastR * (1.0 - smoothstep(0.5, 7.0, age + fract(seed * 17.31) * 1.2));
      float wob = 0.85 + 0.3 * fract(seed * 7.77);
      hole = max(hole, 1.0 - smoothstep(R * 0.75 * wob, R * wob, length(home - uBlasts[i].xyz)));
    }
  }
  k *= (1.0 - tunnel) * (1.0 - hole);

  if (uImpulse.w > 0.0) {
    vec3 d = P.xyz - uImpulse.xyz; float r = length(d);
    V.xyz += d / max(r, 1e-3) * uImpulse.w * exp(-r * r / (uImpulseR * uImpulseR)) * (0.55 + 0.9 * fract(seed * 91.7));
  }

  acc += (home - P.xyz) * uStiff * k;
  float fr = 1.0 - k;
  if (fr > 0.01) {
    vec3 cn = curlNoise(P.xyz * 1.8 + vec3(0.0, -uTime * 0.13, uTime * 0.06));
    acc += cn * uTurb * fr;
    vec3 q = (P.xyz - uCenter) / uCloud; float qd = length(q);
    acc -= (P.xyz - uCenter) * smoothstep(0.75, 1.35, qd) * 5.0 * fr;
    acc.y += 0.08 * fr;
  }
  // damp relative to the home's own velocity (gait) so walking legs don't lag behind
  vec3 hA = texture2D(tHome, vec2(uv.x, (uv.y + uFrameA) / uK)).xyz;
  vec3 hB = texture2D(tHome, vec2(uv.x, (uv.y + uFrameB) / uK)).xyz;
  vec3 vHome = (hB - hA) * uGaitRate * k;
  float damp = mix(1.3, 16.0, k);
  V.xyz += acc * uDt;
  V.xyz = vHome + (V.xyz - vHome) * exp(-damp * uDt);
  gl_FragColor = vec4(V.xyz, 1.0);
}`;

const POS_SHADER = /* glsl */`
uniform float uDt;
${HOME_FN}
void main(){
  vec2 uv = gl_FragCoord.xy / resolution.xy;
  vec4 P = texture2D(tPos, uv); vec4 V = texture2D(tVel, uv);
  P.xyz += V.xyz * uDt;
  P.y = max(P.y, 0.002);
  vec4 H = homeAt(uv);
  P.w = length(H.xyz - P.xyz);
  gl_FragColor = P;
}`;

// ── render shaders ─────────────────────────────────────────────────────────
const COMMON_VS = /* glsl */`
attribute vec2 aRef; attribute vec3 aColor; attribute float aAO; attribute float aRand;
uniform sampler2D tPos, tVel, tNormal; uniform float uFrameA, uFrameB, uBlend, uK, uTime;
uniform vec3 uKey, uCenter; uniform float uVS;
vec3 normalAt(vec2 uv){
  vec3 a = texture2D(tNormal, vec2(uv.x, (uv.y + uFrameA) / uK)).xyz;
  vec3 b = texture2D(tNormal, vec2(uv.x, (uv.y + uFrameB) / uK)).xyz;
  return normalize(mix(a, b, uBlend) + 1e-5);
}
mat3 axisAngle(vec3 a, float ang){ float c=cos(ang), s=sin(ang), t=1.0-c;
  return mat3(t*a.x*a.x+c, t*a.x*a.y+s*a.z, t*a.x*a.z-s*a.y,
              t*a.x*a.y-s*a.z, t*a.y*a.y+c, t*a.y*a.z+s*a.x,
              t*a.x*a.z+s*a.y, t*a.y*a.z-s*a.x, t*a.z*a.z+c); }
`;

const VOXEL_VS = /* glsl */`
${COMMON_VS}
uniform float uSize;
varying vec3 vN, vCol, vLocal, vWorld; varying float vAO, vGlow;
void main(){
  vec4 P = texture2D(tPos, aRef); vec4 V = texture2D(tVel, aRef);
  float tum = smoothstep(uVS * 3.0, uVS * 24.0, P.w);
  vec3 ax = normalize(vec3(aRand - 0.5, fract(aRand * 7.31) - 0.5, fract(aRand * 13.7) - 0.5) + V.xyz * 0.25 + 1e-4);
  mat3 R = axisAngle(ax, tum * (P.w * 22.0 + uTime * (1.0 + aRand * 3.0)));
  float s = uSize * mix(0.93, 0.55, tum);
  vec3 wp = P.xyz + R * (position * s);
  vN = normalize(R * normal); vLocal = position; vCol = aColor; vAO = aAO; vWorld = wp;
  vGlow = tum * smoothstep(0.25, 1.6, length(V.xyz));
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;
const VOXEL_FS = /* glsl */`
uniform vec3 uKey, uFill, uKeyCol, uFillCol, uRimCol, uAmb, uGlowCol;
varying vec3 vN, vCol, vLocal, vWorld; varying float vAO, vGlow;
void main(){
  vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vWorld);
  vec3 a = abs(vLocal) * 2.0;
  float mx = max(a.x, max(a.y, a.z)); float mn = min(a.x, min(a.y, a.z)); float mid = a.x + a.y + a.z - mx - mn;
  float edge = smoothstep(0.74, 0.96, mid);
  float bevel = smoothstep(0.55, 0.9, mid) * (1.0 - edge);
  vec3 base = vCol * 1.7 + 0.015;
  float key = max(dot(n, uKey), 0.0), fill = max(dot(n, uFill), 0.0);
  float hemi = 0.55 + 0.45 * n.y;
  vec3 col = base * (uKeyCol * key + uFillCol * fill * 0.45 + uAmb * hemi) * vAO;
  vec3 h = normalize(uKey + v);
  col += uKeyCol * pow(max(dot(n, h), 0.0), 48.0) * 0.45 * (1.0 - edge) * vAO;
  col += uRimCol * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.55 * vAO;
  col += base * bevel * 0.35 * key;           // catch-light on the bevel
  col *= mix(1.0, 0.38, edge);                // crisp seams
  col += uGlowCol * vGlow * vGlow * 2.0;       // ember glow while flying fast
  gl_FragColor = vec4(col, 1.0);
}`;

// True 3DGS-style projection of an anisotropic gaussian (surfel flattened along the normal)
const SPLAT_VS = /* glsl */`
${COMMON_VS}
uniform vec2 uViewport; uniform float uSigma, uSigmaN, uAlpha;
uniform vec3 uKeyCol, uFillCol, uRimCol, uAmb, uGlowCol, uFill;
varying vec2 vQ; varying vec3 vCol; varying float vA;
void main(){
  vec4 P = texture2D(tPos, aRef); vec4 V = texture2D(tVel, aRef);
  float tum = smoothstep(uVS * 3.0, uVS * 24.0, P.w);
  float glow = tum * smoothstep(0.25, 1.6, length(V.xyz));
  vec3 n = normalAt(aRef);
  vec4 cam = viewMatrix * vec4(P.xyz, 1.0);
  vec4 clip = projectionMatrix * cam;
  float st = uSigma * mix(1.0, 1.9, tum) * (0.85 + 0.3 * aRand);
  float sn = mix(uSigmaN, st, tum);
  vec3 nv = normalize(mat3(viewMatrix) * n);
  float x = cam.x, y = cam.y, z = min(cam.z, -1e-3);
  float fx = projectionMatrix[0][0] * uViewport.x * 0.5, fy = projectionMatrix[1][1] * uViewport.y * 0.5;
  vec3 j1 = vec3(fx / -z, 0.0, fx * x / (z * z));
  vec3 j2 = vec3(0.0, fy / -z, fy * y / (z * z));
  float st2 = st * st, dn = sn * sn - st2;
  vec3 S1 = st2 * j1 + dn * nv * dot(nv, j1);
  vec3 S2 = st2 * j2 + dn * nv * dot(nv, j2);
  float ca = dot(j1, S1) + 0.3, cb = dot(j1, S2), cc = dot(j2, S2) + 0.3;
  float mid = 0.5 * (ca + cc); float rad = length(vec2(0.5 * (ca - cc), cb));
  float l1 = mid + rad, l2 = max(mid - rad, 0.15);
  vec2 dg = abs(cb) < 1e-6 && abs(l1 - ca) < 1e-6 ? vec2(1.0, 0.0) : normalize(vec2(cb, l1 - ca));
  vec2 major = min(sqrt(2.0 * l1), 256.0) * dg;
  vec2 minor = min(sqrt(2.0 * l2), 256.0) * vec2(-dg.y, dg.x);
  vQ = position.xy;
  vec2 off = (position.x * major + position.y * minor) * 2.0 / uViewport;
  gl_Position = clip + vec4(off * clip.w, 0.0, 0.0);
  // baked lighting (what a 3DGS capture would have)
  vec3 wv = normalize(cameraPosition - P.xyz);
  vec3 ln = dot(n, wv) < 0.0 ? -n : n;
  float key = max(dot(ln, uKey), 0.0), fill = max(dot(ln, uFill), 0.0);
  vec3 base = aColor * 1.7 + 0.015;
  vec3 col = base * (uKeyCol * key + uFillCol * fill * 0.45 + uAmb * (0.55 + 0.45 * ln.y)) * aAO;
  col += uKeyCol * pow(max(dot(ln, normalize(uKey + wv)), 0.0), 40.0) * 0.35 * aAO;
  col += uRimCol * pow(1.0 - abs(dot(n, wv)), 3.0) * 0.5;
  col += uGlowCol * glow * glow * 1.6;
  col *= 0.94 + 0.12 * sin(uTime * 2.3 + aRand * 60.0) * (1.0 - tum);
  vCol = col;
  vA = uAlpha * mix(1.0, 0.55, tum);
}`;
const SPLAT_FS = /* glsl */`
varying vec2 vQ; varying vec3 vCol; varying float vA;
void main(){
  float A = -dot(vQ, vQ);
  if (A < -4.0) discard;
  float B = exp(A) * vA;
#ifdef CORE
  if (B < 0.6) discard;
  gl_FragColor = vec4(vCol, 1.0);
#else
  gl_FragColor = vec4(vCol * B, B);
#endif
}`;

const SMOKE_VS = /* glsl */`
${COMMON_VS}
uniform float uSmokeSize; uniform vec3 uSmokeLit, uSmokeDark, uGlowCol;
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main(){
  vec4 P = texture2D(tPos, aRef);
  float tum = smoothstep(uVS * 3.0, uVS * 30.0, P.w);
  vec3 n = normalAt(aRef);
  vec4 mv = viewMatrix * vec4(P.xyz, 1.0);
  float size = uSmokeSize * mix(1.0, 3.2, tum) * (0.6 + aRand * 0.8);
  float ang = aRand * 6.2831 + uTime * (aRand - 0.5) * 0.6;
  mat2 r = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
  mv.xy += r * position.xy * 0.5 * size;
  gl_Position = projectionMatrix * mv;
  vUv = position.xy * 0.25 + 0.5;
  // fake single scattering: lit side of the cloud vs self-shadowed core
  vec3 dir = normalize(P.xyz - uCenter + 1e-4);
  float l = mix(dot(n, uKey), dot(dir, uKey), tum) * 0.5 + 0.5;
  l = smoothstep(0.15, 1.0, l) * mix(aAO, 1.0, tum);
  vec3 col = mix(uSmokeDark, uSmokeLit, l);
  col *= mix(vec3(1.0), aColor * 5.0 + 0.2, 0.35 * (1.0 - tum));
  col += uGlowCol * tum * 0.18;
  vCol = col;
  vA = mix(0.34, 0.035, tum);
}`;
const SMOKE_FS = /* glsl */`
uniform sampler2D tPuff;
varying vec2 vUv; varying vec3 vCol; varying float vA;
void main(){
  float a = texture2D(tPuff, vUv).r * vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vCol * a, a);
}`;

const FLOOR_VS = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FLOOR_FS = /* glsl */`
varying vec3 vW; uniform float uTime;
void main(){
  vec2 p = vW.xz; float r = length(p);
  vec2 g = fract(p * 14.0) - 0.5;
  float d = smoothstep(0.07, 0.0, length(g));
  vec2 gl = abs(fract(p * 2.8) - 0.5);
  float line = smoothstep(0.495, 0.5, max(gl.x, gl.y));
  float fade = exp(-r * r * 0.45);
  float shadow = exp(-dot(p * vec2(1.6, 1.1), p * vec2(1.6, 1.1)) * 3.0);
  vec3 col = vec3(0.04, 0.03, 0.022);
  col += vec3(0.95, 0.6, 0.3) * (d * 0.12 + line * 0.035);
  col += vec3(0.9, 0.5, 0.2) * exp(-r * r * 5.0) * 0.05;
  col *= 1.0 - shadow * 0.75;
  gl_FragColor = vec4(col * fade, fade * 0.95);
}`;

const MASK_SHADER = {
  uniforms: {
    tDiffuse: { value: null }, tOut: { value: null }, tIn: { value: null },
    uRes: { value: new THREE.Vector2(1, 1) }, uLens: { value: new THREE.Vector2(0.6, 0.5) },
    uR: { value: 150 }, uOn: { value: 1 }, uZoom: { value: 1.12 }, uTime: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tOut, tIn; uniform vec2 uRes, uLens; uniform float uR, uOn, uZoom, uTime;
    varying vec2 vUv;
    void main(){
      vec2 px = vUv * uRes; vec2 c = uLens * uRes; vec2 d = px - c; float r = length(d);
      float rn = r / uR;
      vec2 dirn = d / max(r, 1.0);
      // refraction just outside the rim: the glass edge drags the background
      float halo = uOn * step(uR, r) * exp(-(r - uR) / (uR * 0.12));
      vec3 outside = texture2D(tOut, vUv - dirn * halo * uR * 0.09 / uRes).rgb;
      vec3 col = outside;
      if (uOn > 0.0) {
        float inside = 1.0 - smoothstep(uR - 1.5, uR + 0.5, r);
        float k = (1.0 / uZoom) * (1.0 - 0.16 * rn * rn);
        float ca = 0.025 * rn * rn * rn;
        vec3 inC = vec3(
          texture2D(tIn, (c + d * k * (1.0 + ca)) / uRes).r,
          texture2D(tIn, (c + d * k) / uRes).g,
          texture2D(tIn, (c + d * k * (1.0 - ca)) / uRes).b);
        vec2 g = abs(fract((px - c) / (uR * 0.2)) - 0.5);
        float grid = smoothstep(0.485, 0.5, max(g.x, g.y));
        inC += vec3(0.95, 0.7, 0.4) * grid * 0.035 * (1.0 - rn);
        float scan = smoothstep(0.0, 0.02, abs(fract(rn - uTime * 0.25) - 0.5) - 0.48);
        inC += vec3(1.0, 0.75, 0.45) * scan * 0.04;
        inC *= 1.0 - 0.45 * smoothstep(0.7, 1.0, rn);
        col = mix(outside, inC, inside);
        float ring = exp(-pow((r - uR) / 1.3, 2.0));
        float band = exp(-pow((r - uR - 5.0) / 4.0, 2.0));
        col *= 1.0 - band * 0.65 * uOn;
        col += vec3(1.0, 0.78, 0.5) * ring * 1.1;
        float ang = atan(d.y, d.x);
        float arc = smoothstep(0.55, 1.0, cos(ang - 2.25)) * exp(-pow((r - uR * 0.92) / (uR * 0.025), 2.0));
        col += vec3(1.0, 0.95, 0.9) * arc * 0.55;
        float tick = step(0.97, cos(ang * 48.0)) * step(uR + 4.0, r) * (1.0 - step(uR + 10.0, r));
        float major = step(0.995, cos(ang * 8.0)) * step(uR + 3.0, r) * (1.0 - step(uR + 15.0, r));
        col += vec3(0.95, 0.65, 0.35) * max(tick * 0.45, major * 0.9);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
};

// ── utilities ──────────────────────────────────────────────────────────────
function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

function puffTexture() {
  const S = 128, data = new Uint8Array(S * S * 4), rnd = mulberry32(7);
  const grid = 8, g = Array.from({ length: (grid + 1) * (grid + 1) }, () => rnd());
  const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; const s = (t) => t * t * (3 - 2 * t);
    const at = (i, j) => g[((j % grid) * (grid + 1)) + (i % grid)];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(xi, yi), at(xi + 1, yi), s(xf)), THREE.MathUtils.lerp(at(xi, yi + 1), at(xi + 1, yi + 1), s(xf)), s(yf)); };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S * 2 - 1, v = y / S * 2 - 1, r = Math.hypot(u, v);
    let n = 0, a = 0.5, f = 2; for (let o = 0; o < 4; o++) { n += a * vn((x / S) * f * 2 + o * 3.1, (y / S) * f * 2 + o * 1.7); a *= 0.5; f *= 2; }
    const fall = Math.max(0, 1 - r); const val = Math.pow(fall, 1.6) * THREE.MathUtils.smoothstep(n, 0.25, 0.75) * 1.4;
    const i = (y * S + x) * 4; const b = Math.min(255, val * 255); data[i] = data[i + 1] = data[i + 2] = b; data[i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat); t.needsUpdate = true; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

function backdropTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 640;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(512, 280, 10, 512, 320, 700);
  grd.addColorStop(0, '#2b1a10'); grd.addColorStop(0.35, '#140d09'); grd.addColorStop(1, '#040302');
  g.fillStyle = grd; g.fillRect(0, 0, 1024, 640);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ── voxeliser ──────────────────────────────────────────────────────────────
/**
 * Build particle data for a caste: K gait frames of home positions + normals packed
 * into float atlases (S × S·K), plus static per-particle colour / AO.
 */
function buildCaste(caste, S, K) {
  const t0 = performance.now();
  const cap = S * S;
  const ant = createAnt({ caste, palette: 'formica', hairs: true, detail: 1 });
  const L = CASTES[caste].leg;
  const freq = SPEED / (0.17 * L);
  for (let i = 0; i < 150; i++) ant.update(1 / 60, SPEED); // settle into a walking gait
  const root = ant.group;
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !o.material.transparent) meshes.push(o); });
  const stepDt = 1 / (freq * K);
  const frames = [];
  for (let f = 0; f < K; f++) {
    root.updateMatrixWorld(true);
    const inv = root.matrixWorld.clone().invert();
    frames.push(meshes.map((m) => new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)));
    ant.update(stepDt, SPEED);
  }
  // after K steps the gait phase is back at frame 0 → mesh and voxels stay in sync

  const pal = PALETTES.formica;
  const gC = new THREE.Color(pal.gaster), bC = new THREE.Color(pal.band);
  const _v = new THREE.Vector3(), _n = new THREE.Vector3();
  let area = 0;
  const bmin = new THREE.Vector3(Infinity, Infinity, Infinity), bmax = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const md = meshes.map((m, mi) => {
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
    const M = frames[0][mi], NM = new THREE.Matrix3().getNormalMatrix(M);
    const n = pos.count, P = new Float32Array(n * 3), N = new Float32Array(n * 3), Vv = new Float32Array(n);
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(M); P[i * 3] = _v.x; P[i * 3 + 1] = _v.y; P[i * 3 + 2] = _v.z;
      cx += _v.x; cy += _v.y; cz += _v.z; bmin.min(_v); bmax.max(_v);
      _n.fromBufferAttribute(nor, i).applyMatrix3(NM).normalize(); N[i * 3] = _n.x; N[i * 3 + 1] = _n.y; N[i * 3 + 2] = _n.z;
      Vv[i] = uv ? uv.getY(i) : 0;
    }
    cx /= n; cy /= n; cz /= n;
    let s = 0;
    for (let i = 0; i < n; i++) s += (P[i * 3] - cx) * N[i * 3] + (P[i * 3 + 1] - cy) * N[i * 3 + 1] + (P[i * 3 + 2] - cz) * N[i * 3 + 2];
    if (s < 0) for (let i = 0; i < N.length; i++) N[i] = -N[i];
    const idx = g.index ? g.index.array : null;
    const tri = idx ? idx.length / 3 : n / 3;
    for (let t = 0; t < tri; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      const abx = P[b * 3] - P[a * 3], aby = P[b * 3 + 1] - P[a * 3 + 1], abz = P[b * 3 + 2] - P[a * 3 + 2];
      const acx = P[c * 3] - P[a * 3], acy = P[c * 3 + 1] - P[a * 3 + 1], acz = P[c * 3 + 2] - P[a * 3 + 2];
      area += 0.5 * Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, abx * acy - aby * acx);
    }
    const col = m.material.color.clone();
    const isEye = m.material.color.getHex() === 0x050403;
    return { P, N, Vv, idx, tri, col, gaster: !!m.material.map, eye: isEye };
  });

  // voxel size from a surface-area estimate: surface + 2 interior layers ≈ 3.1 · A / h²
  const h = Math.sqrt(3.1 * area / (cap * 0.97));
  const pad = 4 * h;
  const ox = bmin.x - pad, oy = bmin.y - pad, oz = bmin.z - pad;
  const nx = Math.ceil((bmax.x - bmin.x + 2 * pad) / h), ny = Math.ceil((bmax.y - bmin.y + 2 * pad) / h), nz = Math.ceil((bmax.z - bmin.z + 2 * pad) / h);
  const grid = new Int32Array(nx * ny * nz);
  let MAXV = 1 << 18; let VC = 0;
  let vi = new Int32Array(MAXV), vlab = new Int16Array(MAXV), vkind = new Uint8Array(MAXV), vcol = new Float32Array(MAXV * 3), vnor = new Float32Array(MAXV * 3), vcnt = new Float32Array(MAXV);
  const grow = () => {
    const M2 = MAXV * 2;
    const g1 = new Int32Array(M2); g1.set(vi); vi = g1; const g2 = new Int16Array(M2); g2.set(vlab); vlab = g2; const g3 = new Uint8Array(M2); g3.set(vkind); vkind = g3;
    const g4 = new Float32Array(M2 * 3); g4.set(vcol); vcol = g4; const g5 = new Float32Array(M2 * 3); g5.set(vnor); vnor = g5; const g6 = new Float32Array(M2); g6.set(vcnt); vcnt = g6; MAXV = M2;
  };
  const invh = 1 / h;
  function mark(x, y, z, lab, r, g, b, qx, qy, qz, kind) {
    const ix = ((x - ox) * invh) | 0, iy = ((y - oy) * invh) | 0, iz = ((z - oz) * invh) | 0;
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return;
    const key = ix + nx * (iy + ny * iz);
    let id = grid[key];
    if (!id) {
      if (VC >= MAXV) grow();
      id = ++VC; grid[key] = id; const j = id - 1;
      vi[j] = key; vlab[j] = lab; vkind[j] = kind; vcnt[j] = 0;
      vcol[j * 3] = vcol[j * 3 + 1] = vcol[j * 3 + 2] = 0; vnor[j * 3] = vnor[j * 3 + 1] = vnor[j * 3 + 2] = 0;
    }
    const j = id - 1;
    if (kind === 1 && vkind[j] === 2) { vkind[j] = 1; vlab[j] = lab; vcnt[j] = 0; vcol[j * 3] = vcol[j * 3 + 1] = vcol[j * 3 + 2] = 0; vnor[j * 3] = vnor[j * 3 + 1] = vnor[j * 3 + 2] = 0; }
    else if (kind === 2 && vkind[j] === 1) return;
    vcol[j * 3] += r; vcol[j * 3 + 1] += g; vcol[j * 3 + 2] += b;
    vnor[j * 3] += qx; vnor[j * 3 + 1] += qy; vnor[j * 3 + 2] += qz; vcnt[j]++;
  }
  const tmpC = new THREE.Color();
  md.forEach((d, lab) => {
    const { P, N, Vv, idx, tri } = d;
    for (let t = 0; t < tri; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
      const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
      const cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
      const e = Math.max(Math.hypot(bx - ax, by - ay, bz - az), Math.hypot(cx - ax, cy - ay, cz - az), Math.hypot(cx - bx, cy - by, cz - bz));
      const n = Math.max(1, Math.ceil(e / (h * 0.5)));
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
        const w1 = i / n, w2 = j / n, w0 = 1 - w1 - w2;
        const px = w0 * ax + w1 * bx + w2 * cx, py = w0 * ay + w1 * by + w2 * cy, pz = w0 * az + w1 * bz + w2 * cz;
        let qx = w0 * N[a * 3] + w1 * N[b * 3] + w2 * N[c * 3], qy = w0 * N[a * 3 + 1] + w1 * N[b * 3 + 1] + w2 * N[c * 3 + 1], qz = w0 * N[a * 3 + 2] + w1 * N[b * 3 + 2] + w2 * N[c * 3 + 2];
        const ql = Math.hypot(qx, qy, qz) || 1; qx /= ql; qy /= ql; qz /= ql;
        let r = d.col.r, g = d.col.g, bb = d.col.b;
        if (d.gaster) {
          const v = w0 * Vv[a] + w1 * Vv[b] + w2 * Vv[c]; const seg = (v * 4.2) % 1;
          tmpC.copy(gC).lerp(bC, THREE.MathUtils.smoothstep(seg, 0.78, 0.97) * 0.5); r = tmpC.r; g = tmpC.g; bb = tmpC.b;
        }
        mark(px, py, pz, lab, r, g, bb, qx, qy, qz, 1);
        mark(px - qx * h, py - qy * h, pz - qz * h, lab, r, g, bb, qx, qy, qz, 2);
        mark(px - qx * 2 * h, py - qy * 2 * h, pz - qz * 2 * h, lab, r, g, bb, qx, qy, qz, 2);
      }
    }
  });

  // finalize voxels: centre, colour, normal, AO (26-neighbourhood occupancy)
  const nxy = nx * ny;
  const cen = new Float32Array(VC * 3), col = new Float32Array(VC * 3), nrm = new Float32Array(VC * 3), ao = new Float32Array(VC);
  const flesh = new THREE.Color(0x8a4216), rnd = mulberry32(caste.length * 977 + 13);
  for (let j = 0; j < VC; j++) {
    const key = vi[j], iz = (key / nxy) | 0, rem = key - iz * nxy, iy = (rem / nx) | 0, ix = rem - iy * nx;
    cen[j * 3] = ox + (ix + 0.5) * h; cen[j * 3 + 1] = oy + (iy + 0.5) * h; cen[j * 3 + 2] = oz + (iz + 0.5) * h;
    const c = vcnt[j] || 1;
    let r = vcol[j * 3] / c, g = vcol[j * 3 + 1] / c, b = vcol[j * 3 + 2] / c;
    if (vkind[j] === 2) { r = r * 0.5 + flesh.r * 0.5; g = g * 0.5 + flesh.g * 0.5; b = b * 0.5 + flesh.b * 0.5; }
    col[j * 3] = r; col[j * 3 + 1] = g; col[j * 3 + 2] = b;
    const ql = Math.hypot(vnor[j * 3], vnor[j * 3 + 1], vnor[j * 3 + 2]) || 1;
    nrm[j * 3] = vnor[j * 3] / ql; nrm[j * 3 + 1] = vnor[j * 3 + 1] / ql; nrm[j * 3 + 2] = vnor[j * 3 + 2] / ql;
    let cnt = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx | dy | dz) && grid[key + dx + nx * (dy + ny * dz)]) cnt++;
    ao[j] = 1 - 0.6 * THREE.MathUtils.smoothstep(cnt, 9, 24);
  }

  // per-voxel local coords in its body part's frame (rest pose = frame 0)
  const loc = new Float32Array(VC * 3), nloc = new Float32Array(VC * 3);
  const inv0 = frames[0].map((M) => M.clone().invert());
  const invN0 = inv0.map((M) => new THREE.Matrix3().getNormalMatrix(M));
  for (let j = 0; j < VC; j++) {
    const lab = vlab[j];
    _v.set(cen[j * 3], cen[j * 3 + 1], cen[j * 3 + 2]).applyMatrix4(inv0[lab]); loc[j * 3] = _v.x; loc[j * 3 + 1] = _v.y; loc[j * 3 + 2] = _v.z;
    _n.set(nrm[j * 3], nrm[j * 3 + 1], nrm[j * 3 + 2]).applyMatrix3(invN0[lab]).normalize(); nloc[j * 3] = _n.x; nloc[j * 3 + 1] = _n.y; nloc[j * 3 + 2] = _n.z;
  }

  // fit + centre (feet on y = 0)
  let minx = Infinity, maxx = -Infinity, miny = Infinity, minz = Infinity, maxz = -Infinity;
  let gx = 0, gy = 0, gz = 0;
  for (let j = 0; j < VC; j++) {
    const x = cen[j * 3], y = cen[j * 3 + 1], z = cen[j * 3 + 2];
    if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (z < minz) minz = z; if (z > maxz) maxz = z;
    gx += x; gy += y; gz += z;
  }
  gx /= VC; gy /= VC; gz /= VC;
  const fit = TARGET_LEN / Math.max(maxx - minx, maxz - minz);
  const ccx = (minx + maxx) / 2, ccz = (minz + maxz) / 2, ccy = miny;

  // slot assignment: subsample or duplicate to fill the texture exactly, then shuffle
  const slots = new Uint32Array(cap);
  if (VC >= cap) {
    const perm = new Uint32Array(VC); for (let i = 0; i < VC; i++) perm[i] = i;
    for (let i = 0; i < cap; i++) { const k = i + Math.floor(rnd() * (VC - i)); const t = perm[i]; perm[i] = perm[k]; perm[k] = t; slots[i] = perm[i]; }
  } else {
    for (let i = 0; i < cap; i++) slots[i] = i < VC ? i : Math.floor(rnd() * VC);
    for (let i = cap - 1; i > 0; i--) { const k = Math.floor(rnd() * (i + 1)); const t = slots[i]; slots[i] = slots[k]; slots[k] = t; }
  }

  // seeds: fill the volume from the thorax outwards, broken up by noise
  let maxR = 0;
  for (let j = 0; j < VC; j++) maxR = Math.max(maxR, Math.hypot(cen[j * 3] - gx, (cen[j * 3 + 1] - gy) * 1.5, cen[j * 3 + 2] - gz));
  const home = new Float32Array(cap * K * 4), norm = new Float32Array(cap * K * 4);
  const colors = new Float32Array(cap * 3), aos = new Float32Array(cap);
  const seeds = new Float32Array(cap);
  for (let p = 0; p < cap; p++) {
    const j = slots[p];
    const x = cen[j * 3], y = cen[j * 3 + 1], z = cen[j * 3 + 2];
    const rr = Math.hypot(x - gx, (y - gy) * 1.5, z - gz) / maxR;
    const nz = 0.5 + 0.5 * Math.sin(x * 23.1 + Math.cos(z * 17.3) * 2.0 + y * 31.7) * Math.cos(z * 13.7 - x * 9.1);
    seeds[p] = Math.min(1, Math.max(0, 0.6 * rr + 0.28 * nz + 0.12 * rnd()));
    const jit = 0.9 + 0.2 * rnd();
    colors[p * 3] = col[j * 3] * jit; colors[p * 3 + 1] = col[j * 3 + 1] * jit; colors[p * 3 + 2] = col[j * 3 + 2] * jit;
    aos[p] = ao[j];
  }
  const e = new Float32Array(16), en = new Float32Array(9);
  for (let f = 0; f < K; f++) {
    const mats = frames[f].map((M) => M.elements.slice());
    const nmats = frames[f].map((M) => new THREE.Matrix3().getNormalMatrix(M).elements.slice());
    for (let p = 0; p < cap; p++) {
      const j = slots[p], lab = vlab[j];
      const m = mats[lab], q = nmats[lab];
      const lx = loc[j * 3], ly = loc[j * 3 + 1], lz = loc[j * 3 + 2];
      const wx = m[0] * lx + m[4] * ly + m[8] * lz + m[12];
      const wy = m[1] * lx + m[5] * ly + m[9] * lz + m[13];
      const wz = m[2] * lx + m[6] * ly + m[10] * lz + m[14];
      const o = (f * cap + p) * 4;
      home[o] = (wx - ccx) * fit; home[o + 1] = (wy - ccy) * fit; home[o + 2] = (wz - ccz) * fit; home[o + 3] = seeds[p];
      const ax = nloc[j * 3], ay = nloc[j * 3 + 1], az = nloc[j * 3 + 2];
      let qx = q[0] * ax + q[3] * ay + q[6] * az, qy = q[1] * ax + q[4] * ay + q[7] * az, qz = q[2] * ax + q[5] * ay + q[8] * az;
      const ql = Math.hypot(qx, qy, qz) || 1;
      norm[o] = qx / ql; norm[o + 1] = qy / ql; norm[o + 2] = qz / ql; norm[o + 3] = 1;
    }
  }
  void e; void en;
  const mk = (arr) => { const t = new THREE.DataTexture(arr, S, S * K, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };

  root.scale.setScalar(fit);
  root.position.set(-ccx * fit, -ccy * fit, -ccz * fit);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = false; } });

  return {
    caste, ant, homeTex: mk(home), normTex: mk(norm), colors, aos, voxels: VC, h, fit, freq, gaitT: 0,
    sizeWorld: h * fit, ms: performance.now() - t0, center: new THREE.Vector3((gx - ccx) * fit, (gy - ccy) * fit, (gz - ccz) * fit),
  };
}

// ── the chapter ────────────────────────────────────────────────────────────
export default async function mount(stageEl, ctx = {}) {
  const low = ctx.quality === 'low';
  const S = low ? 200 : 320;                 // particles = S²  (40k / 102k)
  const K = low ? 6 : 8;                     // gait frames
  const cap = S * S;
  const maxPR = low ? 1.5 : 2;

  // renderer
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, maxPR));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  stageEl.appendChild(renderer.domElement);
  const canvas = renderer.domElement;
  canvas.classList.add('vx-canvas');

  const scene = new THREE.Scene();
  scene.background = backdropTexture();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 60);
  camera.position.set(2.15, 1.25, 2.35);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.2, 0);
  controls.enableDamping = true; controls.dampingFactor = 0.06;
  controls.enablePan = false; controls.minDistance = 1.3; controls.maxDistance = 5;
  controls.maxPolarAngle = Math.PI * 0.49; controls.minPolarAngle = 0.2;
  controls.autoRotate = !ctx.reducedMotion; controls.autoRotateSpeed = 0.55;
  controls.rotateSpeed = 0.6;
  if (ctx.isMobile) { controls.enabled = false; canvas.style.touchAction = 'pan-y'; }
  // wheel scroll belongs to the page; zoom only with ctrl / pinch
  stageEl.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); else e.preventDefault(); }, { capture: true, passive: false });

  // lights (mesh ant) — the particle shaders use the same directions via uniforms
  const keyDir = new THREE.Vector3(-0.55, 0.85, 0.45).normalize();
  const fillDir = new THREE.Vector3(0.7, 0.25, -0.4).normalize();
  const key = new THREE.DirectionalLight(0xffe2bf, 2.6); key.position.copy(keyDir).multiplyScalar(5); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 2.2); rim.position.set(0.4, 1.2, -3); scene.add(rim);
  scene.add(new THREE.HemisphereLight(0x5a4030, 0x0a0604, 0.5));

  // floor + dust
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShaderMaterial({ vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, transparent: true, depthWrite: false, uniforms: { uTime: { value: 0 } } }));
  floor.rotation.x = -Math.PI / 2; floor.renderOrder = -1; scene.add(floor);
  const dust = (() => {
    const N = low ? 250 : 600, p = new Float32Array(N * 3), r = mulberry32(3);
    for (let i = 0; i < N; i++) { p[i * 3] = (r() - 0.5) * 6; p[i * 3 + 1] = r() * 2.4; p[i * 3 + 2] = (r() - 0.5) * 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, uPR: { value: 1 } },
      vertexShader: `uniform float uTime, uPR; varying float vA; void main(){ vec3 q = position; q.x += sin(uTime*0.07 + position.z*3.0)*0.15; q.y = mod(position.y + uTime*0.02, 2.4); q.z += cos(uTime*0.05 + position.x*2.0)*0.15; vec4 mv = modelViewMatrix*vec4(q,1.0); gl_Position = projectionMatrix*mv; gl_PointSize = uPR * 7.0 / -mv.z; vA = smoothstep(2.4, 1.6, q.y) * smoothstep(0.0, 0.3, q.y); }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5, 0.0, d) * 0.35 * vA; gl_FragColor = vec4(vec3(1.0,0.78,0.5)*a, a); }`,
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; scene.add(pts); return pts;
  })();

  // ── GPU simulation ──
  const gpu = new GPUComputationRenderer(S, S, renderer);
  const floatRT = renderer.extensions.has('EXT_color_buffer_float');
  if (!floatRT) gpu.setDataType(THREE.HalfFloatType);
  const pos0 = gpu.createTexture(), vel0 = gpu.createTexture();
  {
    const r = mulberry32(99), pa = pos0.image.data, va = vel0.image.data;
    for (let i = 0; i < cap; i++) {
      // a churning ellipsoidal cloud of smoke around the ant
      let x, y, z; do { x = r() * 2 - 1; y = r() * 2 - 1; z = r() * 2 - 1; } while (x * x + y * y + z * z > 1);
      pa[i * 4] = x * 1.0; pa[i * 4 + 1] = 0.35 + y * 0.35; pa[i * 4 + 2] = z * 1.0; pa[i * 4 + 3] = 1;
      va[i * 4] = (r() - 0.5) * 0.2; va[i * 4 + 1] = (r() - 0.5) * 0.2; va[i * 4 + 2] = (r() - 0.5) * 0.2; va[i * 4 + 3] = 0;
    }
  }
  const velVar = gpu.addVariable('tVel', VEL_SHADER, vel0);
  const posVar = gpu.addVariable('tPos', POS_SHADER, pos0);
  gpu.setVariableDependencies(velVar, [posVar, velVar]);
  gpu.setVariableDependencies(posVar, [posVar, velVar]);
  const homeU = { tHome: { value: null }, uFrameA: { value: 0 }, uFrameB: { value: 1 }, uBlend: { value: 0 }, uK: { value: K } };
  Object.assign(velVar.material.uniforms, homeU, {
    uTime: { value: 0 }, uDt: { value: 1 / 60 }, uCondense: { value: 0 }, uStiff: { value: 95 }, uTurb: { value: 0.5 },
    uRayO: { value: new THREE.Vector3() }, uRayD: { value: new THREE.Vector3(0, 0, -1) }, uRayR: { value: 0.085 }, uRayOn: { value: 0 },
    uBlasts: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, -100)) }, uBlastR: { value: 0.2 },
    uImpulse: { value: new THREE.Vector4() }, uImpulseR: { value: 0.3 },
    uGaitRate: { value: 1 }, uCenter: { value: new THREE.Vector3(0, 0.3, 0) }, uCloud: { value: new THREE.Vector3(1.05, 0.55, 1.05) },
  });
  Object.assign(posVar.material.uniforms, homeU, { uDt: velVar.material.uniforms.uDt });
  const gpuErr = gpu.init();
  if (gpuErr) throw new Error(gpuErr);
  const VU = velVar.material.uniforms;

  // ── per-particle static attributes (shared by all renderers) ──
  const refArr = new Float32Array(cap * 2), randArr = new Float32Array(cap);
  { const r = mulberry32(5); for (let i = 0; i < cap; i++) { refArr[i * 2] = ((i % S) + 0.5) / S; refArr[i * 2 + 1] = (Math.floor(i / S) + 0.5) / S; randArr[i] = r(); } }
  const aRef = new THREE.InstancedBufferAttribute(refArr, 2);
  const aRand = new THREE.InstancedBufferAttribute(randArr, 1);
  const aColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const aAO = new THREE.InstancedBufferAttribute(new Float32Array(cap).fill(1), 1);
  const instGeo = (base) => {
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.attributes.position);
    if (base.attributes.normal) g.setAttribute('normal', base.attributes.normal);
    g.setAttribute('aRef', aRef); g.setAttribute('aRand', aRand); g.setAttribute('aColor', aColor); g.setAttribute('aAO', aAO);
    g.instanceCount = cap; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50); return g;
  };
  const quad = new THREE.BufferGeometry();
  quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-2, -2, 0, 2, -2, 0, 2, 2, 0, -2, 2, 0]), 3));
  quad.setIndex([0, 1, 2, 0, 2, 3]);

  const shared = {
    tPos: { value: null }, tVel: { value: null }, tNormal: { value: null }, uTime: { value: 0 },
    uFrameA: homeU.uFrameA, uFrameB: homeU.uFrameB, uBlend: homeU.uBlend, uK: homeU.uK,
    uKey: { value: keyDir }, uFill: { value: fillDir }, uCenter: { value: new THREE.Vector3(0, 0.25, 0) },
    uKeyCol: { value: new THREE.Color(1.0, 0.86, 0.68).multiplyScalar(1.6) }, uFillCol: { value: new THREE.Color(0.55, 0.68, 1.0) },
    uRimCol: { value: new THREE.Color(0.65, 0.8, 1.0) }, uAmb: { value: new THREE.Color(0.32, 0.24, 0.18) },
    uGlowCol: { value: new THREE.Color(1.0, 0.5, 0.16) }, uViewport: { value: new THREE.Vector2(1, 1) }, uVS: { value: 0.006 },
  };
  const voxMat = new THREE.ShaderMaterial({ vertexShader: VOXEL_VS, fragmentShader: VOXEL_FS, uniforms: { ...shared, uSize: { value: 0.01 } } });
  const voxMesh = new THREE.Mesh(instGeo(new THREE.BoxGeometry(1, 1, 1)), voxMat); voxMesh.frustumCulled = false;
  const splatU = { ...shared, uSigma: { value: 0.01 }, uSigmaN: { value: 0.003 }, uAlpha: { value: 0.95 } };
  const splatCore = new THREE.Mesh(instGeo(quad), new THREE.ShaderMaterial({ vertexShader: SPLAT_VS, fragmentShader: SPLAT_FS, uniforms: splatU, defines: { CORE: 1 }, side: THREE.DoubleSide }));
  const splatHalo = new THREE.Mesh(splatCore.geometry, new THREE.ShaderMaterial({ vertexShader: SPLAT_VS, fragmentShader: SPLAT_FS, uniforms: splatU, side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true }));
  splatCore.frustumCulled = splatHalo.frustumCulled = false; splatCore.renderOrder = 1; splatHalo.renderOrder = 2;
  const smokeGeo = instGeo(quad);
  const smokeMesh = new THREE.Mesh(smokeGeo, new THREE.ShaderMaterial({
    vertexShader: SMOKE_VS, fragmentShader: SMOKE_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, premultipliedAlpha: true,
    uniforms: { ...shared, uSmokeSize: { value: 0.05 }, tPuff: { value: puffTexture() }, uSmokeLit: { value: new THREE.Color(0.72, 0.6, 0.5) }, uSmokeDark: { value: new THREE.Color(0.07, 0.045, 0.035) } },
  }));
  smokeMesh.frustumCulled = false; smokeMesh.renderOrder = 3;
  const meshHolder = new THREE.Group();
  scene.add(voxMesh, splatCore, splatHalo, smokeMesh, meshHolder);

  // ── castes ──
  const cache = new Map();
  let cur = null;
  function applyCaste(d) {
    cur = d;
    homeU.tHome.value = d.homeTex; shared.tNormal.value = d.normTex;
    aColor.array.set(d.colors); aColor.needsUpdate = true;
    aAO.array.set(d.aos); aAO.needsUpdate = true;
    voxMat.uniforms.uSize.value = d.sizeWorld; shared.uVS.value = d.sizeWorld;
    splatU.uSigma.value = d.sizeWorld * 0.9; splatU.uSigmaN.value = d.sizeWorld * 0.25;
    smokeMesh.material.uniforms.uSmokeSize.value = d.sizeWorld * 3.6;
    shared.uCenter.value.copy(d.center);
    meshHolder.clear(); meshHolder.add(d.ant.group);
    ui.vox.textContent = d.voxels.toLocaleString();
  }
  const getCaste = (c) => { if (!cache.has(c)) cache.set(c, buildCaste(c, S, K)); return cache.get(c); };

  // ── post: two representations → lens composite → bloom → glass lens → output ──
  const rtOpts = { type: THREE.HalfFloatType, samples: low ? 0 : 4 };
  const rtOut = new THREE.WebGLRenderTarget(1, 1, rtOpts), rtIn = new THREE.WebGLRenderTarget(1, 1, rtOpts);
  const composer = new EffectComposer(renderer);
  const maskPass = new ShaderPass(MASK_SHADER);
  maskPass.uniforms.tOut.value = rtOut.texture; maskPass.uniforms.tIn.value = rtIn.texture;
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 0.82);
  const lens = new LensPass({ uFisheye: FISHEYE, uZoom: ZOOM, uCA: 0.45, uFocusY: 0.5, uFocusWidth: 0.3, uFocusFalloff: 0.45, uMaxBlur: 7, uGlass: 0.3, uVignette: 0.9, uGrain: 0.035, uWarm: 0.05 });
  composer.addPass(maskPass); composer.addPass(bloom); composer.addPass(lens); composer.addPass(new OutputPass());

  // ── UI ──
  const MODES = ['voxel', 'splat', 'smoke', 'mesh'];
  const state = {
    out: 'voxel', in: 'mesh', follow: false, caste: 'worker', density: 1, lensR: low ? 110 : 150,
    condense: 0, target: 0, rate: 0.33, pendingCaste: null, timers: [],
    lensScreen: new THREE.Vector2(0.64, 0.52), lensPin: new THREE.Vector2(0.64, 0.52), lensCur: new THREE.Vector2(0.64, 0.52),
    pointer: new THREE.Vector2(), pointerUV: new THREE.Vector2(0.5, 0.5), over: false, lastMove: -10, rayOn: 0,
    dragLens: false, down: null, blastIdx: 0, time: 0, idle: 0, flash: 0,
  };
  const chip = (g, v, label, act) => `<button class="chip${act ? ' active' : ''}" data-g="${g}" data-v="${v}">${label}</button>`;
  const hud = document.createElement('div');
  hud.className = 'hud vx-hud';
  hud.innerHTML = `
    <p class="hud-title"><span>Superorganism · live sim</span><span class="vx-live">●</span></p>
    <div class="vx-row"><span class="vx-lab">Render</span><div class="chips">${MODES.map((m) => chip('out', m, m[0].toUpperCase() + m.slice(1), m === state.out)).join('')}</div></div>
    <div class="vx-row"><span class="vx-lab">Lens</span><div class="chips">${[...MODES, 'off'].map((m) => chip('in', m, m[0].toUpperCase() + m.slice(1), m === state.in)).join('')}</div></div>
    <div class="vx-row"><span class="vx-lab">Lens is</span><div class="chips">${chip('follow', '0', 'Pinned', !state.follow)}${chip('follow', '1', 'Following', state.follow)}<button class="chip" data-act="swap" title="Swap inside / outside">⇄ Swap</button></div></div>
    <div class="vx-row"><span class="vx-lab">Caste</span><div class="chips">${['worker', 'soldier', 'queen', 'male'].map((c) => chip('caste', c, c[0].toUpperCase() + c.slice(1), c === state.caste)).join('')}</div></div>
    <label class="ctrl"><span>Density</span><input type="range" data-k="density" min="0.15" max="1" step="0.01" value="1"><output>100%</output></label>
    <label class="ctrl"><span>Turbulence</span><input type="range" data-k="turb" min="0" max="1.5" step="0.01" value="0.5"><output>0.50</output></label>
    <label class="ctrl"><span>Lens size</span><input type="range" data-k="lens" min="70" max="240" step="1" value="${state.lensR}"><output>${state.lensR}</output></label>
    <div class="vx-btns"><button class="btn" data-act="disperse">Disperse</button><button class="btn btn--ghost" data-act="blast">Blast centre</button></div>`;
  const readout = document.createElement('div');
  readout.className = 'vx-readout';
  readout.innerHTML = `<span>Voxels <b data-r="vox">—</b></span><span>Particles <b data-r="par">${cap.toLocaleString()}</b></span><span><b data-r="fps">—</b> fps</span>`;
  const tip = document.createElement('p'); tip.className = 'tip vx-tip';
  tip.innerHTML = 'Move to cut through the swarm · Click to blast · Drag to orbit';
  const lensLabel = document.createElement('div'); lensLabel.className = 'vx-lens-label';
  stageEl.append(hud, readout, tip, lensLabel);
  const ui = { vox: readout.querySelector('[data-r=vox]'), par: readout.querySelector('[data-r=par]'), fps: readout.querySelector('[data-r=fps]') };
  const setRangeFill = (inp) => inp.style.setProperty('--p', `${((inp.value - inp.min) / (inp.max - inp.min)) * 100}%`);
  hud.querySelectorAll('input[type=range]').forEach(setRangeFill);
  const syncChips = () => hud.querySelectorAll('.chip[data-g]').forEach((b) => {
    const g = b.dataset.g, v = b.dataset.v;
    b.classList.toggle('active', (g === 'out' && v === state.out) || (g === 'in' && v === state.in) || (g === 'caste' && v === state.caste) || (g === 'follow' && (v === '1') === state.follow));
  });
  const updateLabel = () => { lensLabel.textContent = state.in === 'off' ? '' : `Lens · ${state.in}`; lensLabel.style.opacity = state.in === 'off' ? 0 : 1; };
  updateLabel();

  hud.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.g === 'out') state.out = b.dataset.v;
    else if (b.dataset.g === 'in') state.in = b.dataset.v;
    else if (b.dataset.g === 'caste') api.setCaste(b.dataset.v);
    else if (b.dataset.g === 'follow') state.follow = b.dataset.v === '1';
    else if (b.dataset.act === 'swap') { if (state.in !== 'off') [state.out, state.in] = [state.in, state.out]; }
    else if (b.dataset.act === 'disperse') api.disperse();
    else if (b.dataset.act === 'blast') api.blastAt(shared.uCenter.value.clone());
    syncChips(); updateLabel();
  });
  hud.addEventListener('input', (e) => {
    const inp = e.target; if (!inp.dataset.k) return; setRangeFill(inp);
    const v = parseFloat(inp.value), out = inp.nextElementSibling;
    if (inp.dataset.k === 'density') { state.density = v; out.textContent = `${Math.round(v * 100)}%`; }
    if (inp.dataset.k === 'turb') { VU.uTurb.value = v; out.textContent = v.toFixed(2); }
    if (inp.dataset.k === 'lens') { state.lensR = v; out.textContent = v; }
  });
  hud.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ── pointer ──
  let cssW = 1, cssH = 1;
  // inverse of LensPass barrel: screen uv → uv in the pre-distortion image
  function unwarp(u, v, out) {
    const asp = cssW / cssH; let cx = (u - 0.5) * asp, cy = v - 0.5;
    const r2 = cx * cx + cy * cy, f = (1 + FISHEYE * r2 + FISHEYE * 0.35 * r2 * r2) / ZOOM;
    out.set((cx * f) / asp + 0.5, cy * f + 0.5); return f;
  }
  const _uv = new THREE.Vector2();
  function onMove(e) {
    const r = canvas.getBoundingClientRect();
    const u = (e.clientX - r.left) / r.width, v = 1 - (e.clientY - r.top) / r.height;
    state.pointerUV.set(u, v); state.over = true; state.lastMove = state.time;
    if (state.dragLens) state.lensPin.set(u, v);
    if (state.down && Math.hypot(e.clientX - state.down.x, e.clientY - state.down.y) > 5) state.down.moved = true;
  }
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', () => { state.over = false; });
  canvas.addEventListener('pointerdown', (e) => {
    onMove(e);
    state.down = { x: e.clientX, y: e.clientY, moved: false };
    if (!state.follow && state.in !== 'off') {
      const r = canvas.getBoundingClientRect();
      const lx = state.lensCur.x * r.width, ly = (1 - state.lensCur.y) * r.height;
      if (Math.hypot(e.clientX - r.left - lx, e.clientY - r.top - ly) < state.lensR) { state.dragLens = true; controls.enabled = false; canvas.setPointerCapture(e.pointerId); }
    }
  });
  canvas.addEventListener('pointerup', (e) => {
    if (state.down && !state.down.moved) api.blastScreen(state.pointerUV.x, state.pointerUV.y);
    state.down = null;
    if (state.dragLens) { state.dragLens = false; controls.enabled = !ctx.isMobile; try { canvas.releasePointerCapture(e.pointerId); } catch { /* noop */ } }
  });
  let autoTimer = 0;
  controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(autoTimer); });
  controls.addEventListener('end', () => { autoTimer = setTimeout(() => { controls.autoRotate = !ctx.reducedMotion; }, 4000); });

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function rayFromScreen(u, v) {
    camera.updateMatrixWorld();
    unwarp(u, v, _uv);
    ndc.set(_uv.x * 2 - 1, _uv.y * 2 - 1);
    raycaster.setFromCamera(ndc, camera);
    return raycaster.ray;
  }

  // ── API (also exposed for screenshots / tests) ──
  const api = {
    state, _shared: shared, _VU: VU,
    setCaste(c) {
      if (c === state.caste && !state.pendingCaste) return;
      state.caste = c; state.pendingCaste = c; syncChips();
      api.disperse(true);
    },
    disperse(forSwitch = false) {
      state.target = 0; state.rate = 2.5;
      VU.uImpulse.value.set(shared.uCenter.value.x, shared.uCenter.value.y, shared.uCenter.value.z, 1.4); VU.uImpulseR.value = 0.9;
      state.flash = 1;
      state.timers.push({ at: state.time + (forSwitch ? 0.9 : 1.7), fn: () => {
        if (state.pendingCaste) { applyCaste(getCaste(state.pendingCaste)); state.pendingCaste = null; }
        state.target = 1; state.rate = 0.33;
      } });
    },
    blastAt(p) {
      const b = VU.uBlasts.value[state.blastIdx++ % 4];
      b.set(p.x, p.y, p.z, state.time);
      VU.uImpulse.value.set(p.x, p.y, p.z, 1.5); VU.uImpulseR.value = 0.16;
      state.flash = 1;
      lens.set('uRipple', new THREE.Vector4(state.pointerUV.x, state.pointerUV.y, lens.uniforms.uTime.value, 0.6));
    },
    blastScreen(u, v) {
      const ray = rayFromScreen(u, v);
      // depth: closest approach of the ray to the ant's centre line
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), shared.uCenter.value);
      const hit = new THREE.Vector3();
      if (ray.intersectPlane(plane, hit)) api.blastAt(hit);
    },
    setModes(o, i) { if (o) state.out = o; if (i) state.in = i; syncChips(); updateLabel(); },
    setLens(u, v, follow = false) { state.follow = follow; state.lensPin.set(u, v); state.lensCur.set(u, v); syncChips(); },
    setCondense(v) { state.condense = state.target = v; },
    fastForward(sec, dt = 1 / 30) { controls.update(); for (let t = 0; t < sec; t += dt) step(dt); },
    renderFrame(n = 1) { for (let i = 0; i < n; i++) { step(1 / 60); render(1 / 60); } },
    pointer(u, v) { state.pointerUV.set(u, v); state.over = true; state.lastMove = state.time; },
    stats() { return { voxels: cur?.voxels, particles: cap, ms: cur?.ms, h: cur?.h, condense: state.condense }; },
  };

  // ── simulation step ──
  function step(dt) {
    state.time += dt;
    for (let i = state.timers.length - 1; i >= 0; i--) if (state.time >= state.timers[i].at) { const t = state.timers[i]; state.timers.splice(i, 1); t.fn(); }
    const dc = state.target - state.condense;
    state.condense += Math.sign(dc) * Math.min(Math.abs(dc), dt * state.rate);
    // gait frames
    cur.gaitT += dt * cur.freq;
    const fp = (cur.gaitT % 1) * K, fa = Math.floor(fp);
    homeU.uFrameA.value = fa; homeU.uFrameB.value = (fa + 1) % K; homeU.uBlend.value = fp - fa; VU.uGaitRate.value = cur.freq * K;
    cur.ant.update(dt, SPEED);
    // pointer tunnel
    const want = state.over && state.time - state.lastMove < 1.4 && !state.dragLens ? 1 : 0;
    state.rayOn += (want - state.rayOn) * Math.min(1, dt * 7);
    if (state.over) { const ray = rayFromScreen(state.pointerUV.x, state.pointerUV.y); VU.uRayO.value.copy(ray.origin); VU.uRayD.value.copy(ray.direction); }
    VU.uRayOn.value = state.rayOn;
    VU.uTime.value = state.time; VU.uDt.value = dt; VU.uCondense.value = state.condense;
    gpu.compute();
    VU.uImpulse.value.w = 0;
  }

  // ── sizing ──
  let pr = renderer.getPixelRatio();
  function resize() {
    cssW = Math.max(1, stageEl.clientWidth); cssH = Math.max(1, stageEl.clientHeight);
    renderer.setSize(cssW, cssH, false);
    camera.aspect = cssW / cssH;
    camera.fov = cssW / cssH < 1 ? 42 : 30;
    camera.updateProjectionMatrix();
    const w = Math.floor(cssW * pr), h = Math.floor(cssH * pr);
    rtOut.setSize(w, h); rtIn.setSize(w, h);
    composer.setPixelRatio(pr); composer.setSize(cssW, cssH);
    maskPass.uniforms.uRes.value.set(w, h);
    shared.uViewport.value.set(w, h);
    dust.material.uniforms.uPR.value = pr * (cssH / 800);
  }
  const ro = new ResizeObserver(resize); ro.observe(stageEl);

  // ── render ──
  const setVis = (m) => { voxMesh.visible = m === 'voxel'; splatCore.visible = splatHalo.visible = m === 'splat'; smokeMesh.visible = m === 'smoke'; meshHolder.visible = m === 'mesh'; };
  let fpsAcc = 0, fpsN = 0, fpsT = 0, slow = 0;
  function render(dt) {
    controls.update(dt);
    const n = Math.max(1, Math.floor(cap * state.density));
    voxMesh.geometry.instanceCount = n; splatCore.geometry.instanceCount = n;
    smokeGeo.instanceCount = Math.floor(n * 0.4);
    shared.tPos.value = gpu.getCurrentRenderTarget(posVar).texture;
    shared.tVel.value = gpu.getCurrentRenderTarget(velVar).texture;
    shared.uTime.value = state.time; dust.material.uniforms.uTime.value = state.time;

    // lens position (screen space → pre-distortion space)
    let target;
    if (state.follow) target = state.over ? state.pointerUV : _uv.set(0.5 + 0.16 * Math.sin(state.time * 0.37), 0.5 + 0.1 * Math.sin(state.time * 0.53));
    else target = state.lensPin;
    state.lensCur.lerp(target, state.dragLens ? 1 : Math.min(1, dt * 8));
    const lensSrc = new THREE.Vector2();
    const f = unwarp(state.lensCur.x, state.lensCur.y, lensSrc);
    const on = state.in !== 'off';
    maskPass.uniforms.uLens.value.copy(lensSrc);
    maskPass.uniforms.uR.value = state.lensR * pr * f;
    maskPass.uniforms.uOn.value = on ? 1 : 0;
    maskPass.uniforms.uTime.value = state.time;
    lensLabel.style.transform = `translate(${state.lensCur.x * cssW}px, ${(1 - state.lensCur.y) * cssH - state.lensR - 6}px) translate(-50%, -100%)`;
    lens.uniforms.uMouse.value.copy(state.pointerUV);
    state.flash = Math.max(0, state.flash - dt * 2.5);
    bloom.strength = 0.5 + state.flash * 0.6;

    renderer.setRenderTarget(rtOut); setVis(state.out); renderer.render(scene, camera);
    if (on) { renderer.setRenderTarget(rtIn); setVis(state.in); renderer.render(scene, camera); }
    renderer.setRenderTarget(null);
    lens.tick(dt);
    composer.render(dt);

    // stats + adaptive resolution
    fpsAcc += dt; fpsN++; fpsT += dt;
    if (fpsT > 0.5) {
      const fps = fpsN / fpsAcc; ui.fps.textContent = Math.round(fps); ui.par.textContent = n.toLocaleString();
      slow = fps < 30 ? slow + 1 : 0;
      if (slow > 4 && pr > 1) { pr = Math.max(1, pr - 0.5); renderer.setPixelRatio(pr); resize(); slow = 0; }
      fpsAcc = fpsN = fpsT = 0;
    }
  }

  // initial caste
  applyCaste(getCaste('worker'));
  resize();
  state.timers.push({ at: 0.7, fn: () => { state.target = 1; state.rate = 0.33; } });

  let running = false, last = 0;
  function loop() {
    const now = performance.now() / 1000;
    const dt = Math.min(1 / 30, Math.max(1 / 240, now - last)); last = now;
    step(dt); render(dt);
  }
  window.__voxel = api;

  return {
    api,
    start() { if (running) return; running = true; last = performance.now() / 1000; renderer.setAnimationLoop(loop); },
    stop() { running = false; renderer.setAnimationLoop(null); },
    dispose() {
      this.stop(); ro.disconnect(); controls.dispose(); gpu.dispose(); composer.dispose(); rtOut.dispose(); rtIn.dispose();
      cache.forEach((d) => { d.homeTex.dispose(); d.normTex.dispose(); d.ant.dispose(); });
      [voxMesh, splatCore, splatHalo, smokeMesh, floor].forEach((m) => { m.geometry.dispose(); m.material.dispose(); });
      renderer.dispose(); canvas.remove(); hud.remove(); readout.remove(); tip.remove(); lensLabel.remove();
      if (window.__voxel === api) delete window.__voxel;
    },
  };
}
