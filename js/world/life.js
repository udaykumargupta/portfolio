// Life in the valley: boulders, undergrowth, birds, ducks, butterflies, fireflies, balloons, boats, turbines, a hamlet,
// cows. Everything is instanced and mostly animated on the GPU; JavaScript only decides what is near enough to draw.
import * as THREE from 'three';
import { U, COMMON, TEX, small, spent, unpack } from '../gfx/shared.js';
import { EDGES } from '../graph.js';
import { rng, noise, fbm, forest, clearing, CLEAR } from './plant.js';
import { FOLIAGE } from './trees.js';
import { REFLECT_LAYER } from './water.js';
import { STREAM, Halos } from './roads.js';
import { rbox, ball, cyl, tube, torus, ext, turn, lin, FONT, Builder } from './kit.js';

// the hamlet's lane and yards; a paddock for the cows
export const plan = {
  clear: [
    [-42, -181, 9, 4],
    [-14, -182, 20, 5],
    [16, -180, 20, 5],
    [44, -186, 20, 5],
    [322, -166, 17, 6],
  ],
  ground: [
    ...Array.from({ length: 24 }, (_, i) => ({
      x: -34 + i * 4.2,
      z: -(181 + Math.sin(i * 0.27) * 5),
      r: 1.7,
      soft: 1.4,
      kind: 'dirt',
    })),
    { x: 12, z: -183, r: 5.5, soft: 2.5, kind: 'dirt' },
  ],
};

const { clamp, lerp, smoothstep: ss } = THREE.MathUtils;
const TAU = Math.PI * 2;
// ?life=rocks,birds in the address shows only those parts, handy while working on them
const Q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('life');
const want = (k) => !Q || Q.split(',').includes(k);

// ------------------------------------------------------------------ shared by all the instanced things

/** Growable list of instances with `k` vec4 attributes; `draw` holds the ones chosen for this frame. */
function instanced(geo, mat, max, names, { reflect = false, order = 0 } = {}) {
  const g = new THREE.InstancedBufferGeometry();
  for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]);
  if (geo.index) g.setIndex(geo.index);
  const arr = names.map((n) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(n, a);
    return a;
  });
  g.instanceCount = 0;
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.visible = false;
  mesh.renderOrder = order;
  if (reflect) mesh.layers.enable(REFLECT_LAYER);
  return {
    mesh,
    max,
    n: 0,
    arr,
    begin() {
      this.n = 0;
    },
    put(...v) {
      if (this.n >= max) return;
      const o = this.n++ * 4;
      for (let k = 0; k < arr.length; k++) {
        const s = v[k];
        const d = arr[k].array;
        d[o] = s[0];
        d[o + 1] = s[1];
        d[o + 2] = s[2];
        d[o + 3] = s[3];
      }
    },
    copy(src, i, stride) {
      if (this.n >= max) return;
      const o = this.n++ * 4;
      for (let k = 0; k < arr.length; k++) {
        const d = arr[k].array;
        const q = i * stride + k * 4;
        d[o] = src[q];
        d[o + 1] = src[q + 1];
        d[o + 2] = src[q + 2];
        d[o + 3] = src[q + 3];
      }
    },
    end() {
      for (const a of arr) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.n * 4);
        a.needsUpdate = this.n > 0;
      }
      g.instanceCount = this.n;
      mesh.visible = this.n > 0;
    },
  };
}
const DEPTHZ = '\n#ifdef DEPTH\ngl_Position.z = max( gl_Position.z, -gl_Position.w );\n#endif\n';
const shader = (vertexShader, fragmentShader, uniforms = {}, o = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: COMMON + vertexShader,
    fragmentShader: COMMON + fragmentShader,
    uniforms: { ...U, uGlow: U.uGlow, ...uniforms },
    ...o,
  });
const depthOf = (m, o = {}) =>
  new THREE.ShaderMaterial({
    vertexShader: m.vertexShader,
    fragmentShader: m.fragmentShader,
    uniforms: m.uniforms,
    defines: { ...m.defines, DEPTH: 1 },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.8,
    polygonOffsetUnits: 2,
    ...o,
  });

// ------------------------------------------------------------------ 1. boulders

const n3 = (x, y, z) => {
  const k = Math.floor(z);
  const f = z - k;
  const u = f * f * (3 - 2 * f);
  return noise(x + k * 17.3, y + k * 9.1) * (1 - u) + noise(x + k * 17.3 + 17.3, y + k * 9.1 + 9.1) * u;
};
const f3 = (x, y, z, o = 4) => {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < o; i++) {
    s += a * n3(x, y, z);
    n += a;
    x = x * 2.07 + 5.1;
    y = y * 2.07 + 2.7;
    z = z * 2.07 + 8.3;
    a *= 0.5;
  }
  return s / n;
};

/** Six characters of stone. Each is a block split along a few planes, rounded by weather, then cracked and pitted. */
const STONES = [
  { cut: 13, hard: 26, s: [1.12, 0.78, 0.94], rough: 0.1, bed: 0.03, seed: 3 }, // everyday boulder
  { cut: 9, hard: 38, s: [1.3, 0.62, 0.86], rough: 0.07, bed: 0.05, seed: 11 }, // slab with bedding
  { cut: 10, hard: 40, s: [0.82, 1.18, 0.74], rough: 0.09, bed: 0.04, seed: 26 }, // standing shard
  { cut: 26, hard: 7, s: [1.06, 0.72, 1.0], rough: 0.06, bed: 0.0, seed: 38 }, // river-worn
  { cut: 12, hard: 30, s: [1.42, 0.86, 0.9], rough: 0.13, bed: 0.022, seed: 47 }, // long whaleback with a split
  { cut: 8, hard: 46, s: [0.98, 0.9, 1.06], rough: 0.08, bed: 0.034, seed: 59 }, // fresh, angular block
];
function stone(S) {
  const r = rng(S.seed * 7919);
  const P = [];
  for (let i = 0; i < S.cut; i++) {
    const y = 1 - (2 * (i + 0.5)) / S.cut;
    const a = i * 2.39996 + r() * 1.1;
    const q = Math.sqrt(1 - y * y);
    P.push([
      Math.cos(a) * q + (r() - 0.5) * 0.4,
      y + (r() - 0.5) * 0.35,
      Math.sin(a) * q + (r() - 0.5) * 0.4,
      0.74 + r() * 0.34,
    ]);
  }
  for (const p of P) {
    const l = Math.hypot(p[0], p[1], p[2]);
    p[0] /= l;
    p[1] /= l;
    p[2] /= l;
  }
  const o = S.seed * 3.7;
  const ca = r() * TAU;
  const cn = [Math.cos(ca), 0.25, Math.sin(ca)];
  const cd = 0.12 + r() * 0.2;
  const tilt = (r() - 0.5) * 0.5;
  return (d) => {
    let sum = 0;
    for (const p of P) {
      const k = (d[0] * p[0] + d[1] * p[1] + d[2] * p[2]) / p[3];
      if (k > 0) sum += Math.pow(k, S.hard);
    }
    let R = Math.pow(sum + 1e-5, -1 / S.hard);
    R = Math.min(R, 1.35);
    const x = d[0] * R;
    const y = d[1] * R;
    const z = d[2] * R;
    R +=
      (f3(x * 1.3 + o, y * 1.3 + o, z * 1.3, 3) - 0.5) * 0.24 +
      (f3(x * 4.2 + o, y * 4.2, z * 4.2 + o, 4) - 0.5) * S.rough * 2.1;
    if (S.bed) {
      const t = (y + x * tilt + 0.1 * f3(x * 2, y * 2, z * 2, 2)) * 8.5;
      const f = t - Math.floor(t);
      R -= S.bed * (1 - ss(f, 0, 0.35)) * (0.4 + 1.2 * n3(Math.floor(t) * 3.1 + o, x * 1.5, z * 1.5));
    } // bedding planes weather back
    const c = Math.abs(x * cn[0] + y * cn[1] + z * cn[2] - cd - 0.1 * (n3(x * 3, y * 3, z * 3 + o) - 0.5));
    R -= 0.11 * (1 - ss(c, 0.0, 0.055)); // one deep crack
    return [d[0] * R * S.s[0], d[1] * R * S.s[1], d[2] * R * S.s[2]];
  };
}
function sphereDirs(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  const map = new Map();
  const dirs = [];
  const ix = [];
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = v.map((c) => Math.round(c * 4096)).join();
    let j = map.get(k);
    if (j === undefined) {
      map.set(k, (j = dirs.length));
      dirs.push(v);
    }
    ix.push(j);
  }
  return { dirs, ix };
}
function stoneMeshes(details) {
  const fns = STONES.map(stone);
  return details.map((det) => {
    const { dirs, ix } = sphereDirs(det);
    const W = dirs.length;
    const H = STONES.length * 2;
    const D = new Float32Array(W * H * 4);
    const e = 0.35 / Math.max(5, det);
    fns.forEach((fn, s) =>
      dirs.forEach((d, i) => {
        const a = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const t = nrm(cross(a, d));
        const b = cross(d, t);
        const off = (k, m) => nrm([d[0] + t[0] * k + b[0] * m, d[1] + t[1] * k + b[1] * m, d[2] + t[2] * k + b[2] * m]);
        const p = fn(d);
        const p1 = fn(off(e, 0));
        const p2 = fn(off(-e, 0));
        const q1 = fn(off(0, e));
        const q2 = fn(off(0, -e));
        const n = nrm(cross(sub(p1, p2), sub(q1, q2)));
        const l = Math.hypot(...p);
        const m = (Math.hypot(...p1) + Math.hypot(...p2) + Math.hypot(...q1) + Math.hypot(...q2)) / 4;
        const o = (s * 2 * W + i) * 4;
        const u = ((s * 2 + 1) * W + i) * 4;
        D.set([...p, clamp(0.5 + (l - m) * 16, 0, 1)], o);
        D.set([...n, 0], u);
      }),
    );
    const tex = new THREE.DataTexture(D, W, H, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(dirs.flat(), 3));
    g.setIndex(ix);
    return { g, tex, tris: ix.length / 3 };
  });
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const nrm = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

const ROCK_FAR = 230; // seen from this many times its own size
const ROCKV = /* glsl */ `
  attribute vec4 iA, iB;
  uniform sampler2D uShape;
  varying vec3 vWPos, vN, vL, vLN;
  varying vec4 vK;
  void main() {
    int s = int( iB.z ), v = gl_VertexID;
    vec4 p = texelFetch( uShape, ivec2( v, s * 2 ), 0 );
    vec3 n = texelFetch( uShape, ivec2( v, s * 2 + 1 ), 0 ).xyz;
    float seed = iB.w, S = iA.w * ( 1. - smoothstep( ${(ROCK_FAR * 0.8).toFixed(1)}, ${ROCK_FAR.toFixed(1)}, distance( uEye, iA.xyz ) / iA.w ) );
    float t = ( fract( seed * 91.7 ) - .5 ) * .7;
    mat2 T = mat2( cos( t ), sin( t ), -sin( t ), cos( t ) ), R = mat2( iB.x, iB.y, -iB.y, iB.x );
    vec3 P = p.xyz, N = n;
    P.xy = T * P.xy;
    N.xy = T * N.xy;
    P.xz = R * P.xz;
    N.xz = R * N.xz;
    vWPos = iA.xyz + P * S;
    vN = N;
    vL = p.xyz * iA.w + seed * 37.;
    vLN = n;
    vK = vec4( p.w, seed, iA.w, 0. );
    gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    ${DEPTHZ}
  }
`;
const ROCKF = /* glsl */ `
  varying vec3 vWPos, vN, vL, vLN;
  varying vec4 vK;
  uniform sampler2DArray uAlb, uNrm;
  uniform sampler2D uHt;
  #ifdef DEPTH
  void main() { gl_FragColor = vec4( 1. ); }
  #else
  // the same scanned cliff the mountains are made of, projected on three sides
  void tri( float L, vec3 q, vec3 w, vec3 dx, vec3 dy, out vec4 c, out vec4 m ) {
    vec4 a = textureGrad( uAlb, vec3( q.zy, L ), dx.zy, dy.zy ), b = textureGrad( uAlb, vec3( q.xz, L ), dx.xz, dy.xz ),
        d = textureGrad( uAlb, vec3( q.xy, L ), dx.xy, dy.xy );
    c = a * w.x + b * w.y + d * w.z;
    c.rgb *= c.rgb;
    vec4 na = textureGrad( uNrm, vec3( q.zy, L ), dx.zy, dy.zy ),
        nb = textureGrad( uNrm, vec3( q.xz, L ), dx.xz, dy.xz ),
        nd = textureGrad( uNrm, vec3( q.xy, L ), dx.xy, dy.xy );
    vec2 A = na.xy * 2. - 1., B = nb.xy * 2. - 1., C = nd.xy * 2. - 1.;
    m = vec4( vec3( 0., A.y, A.x ) * w.x + vec3( B.x, 0., B.y ) * w.y + vec3( C.xy, 0. ) * w.z,
        na.z * w.x + nb.z * w.y + nd.z * w.z );
  }
  void main() {
    vec3 P = vWPos, N0 = normalize( vN ), V = normalize( cameraPosition - P );
    vec3 w = pow( abs( normalize( vLN ) ), vec3( 5. ) );
    w /= w.x + w.y + w.z;
    vec4 c, m, c2, m2;
    vec3 q = vL * .46, dx = dFdx( q ), dy = dFdy( q );
    tri( 5., q, w, dx, dy, c, m );
    tri( 4., q * 2.7, w, dx * 2.7, dy * 2.7, c2, m2 );
    float n1 = texture2D( uNoise, vL.xz * .13 + vL.y * .09 ).r, n2 = texture2D( uNoise, vL.xy * .37 + vL.z * .21 ).g,
        g2 = dot( c2.rgb, vec3( .333 ) );
    vec3 alb = mix( c.rgb, vec3( dot( c.rgb, vec3( .333 ) ) ), .35 + .3 * vK.y ) * ( .55 + 2.2 * g2 )
        * mix( vec3( 1.02, 1., .96 ), vec3( .80, .82, .84 ), fract( vK.y * 5.3 ) ) * 1.12;
    vec3 N = normalize( N0 + ( m.xyz + m2.xyz * .7 ) * .85 );
    float cav = vK.x, ao = mix( .35, 1., smoothstep( .1, .55, cav ) );
    alb *= mix( .55, 1.15, smoothstep( .2, .75, cav ) );
    float gh = textureLod( uHt, ( P.xz + 512.5 ) / 1025., 0. ).r, up = P.y - gh, wet = smoothstep( .22, .02, P.y );
    float lich = smoothstep( .60, .72, n2 * .6 + n1 * .4 + c2.a * .16 ) * smoothstep( -.2, .5, N0.y );
    alb = mix( alb, vec3( .34, .35, .27 ) * ( .7 + .6 * n1 ), lich * .55 );
    float moss = smoothstep( .28, .62, N.y * .62 + ( n1 - .5 ) * 1.5 + ( n2 - .5 ) * .5
        + ( fract( vK.y * 11.3 ) - .62 ) * .8 + ( .5 - cav ) * .5 ) * smoothstep( .5, 1.1, P.y );
    if ( moss > .02 ) { // a cushion of fibres: the scanned turf, much smaller
      vec4 c3, m3;
      tri( 1., q * 3.1, w, dx * 3.1, dy * 3.1, c3, m3 );
      float f = dot( c3.rgb, vec3( .333 ) ) * 3.1, k = moss * mix( .72, .95, smoothstep( .5, 1.2, f + moss ) );
      alb = mix( alb, mix( vec3( .040, .062, .010 ), vec3( .104, .118, .026 ), n2 * .7 + n1 * .3 )
          * mix( .35, 1.25, smoothstep( .25, 1.5, f ) ), k );
      N = normalize( mix( N, normalize( N0 + m.xyz * .5 + m3.xyz * 1.5 ), k ) );
    }
    float soil = smoothstep( .30 * min( vK.z, 1.4 ) * ( .4 + n2 ), 0., up ) * step( .3, P.y );
    alb = mix( alb, vec3( .085, .068, .042 ), soil * .7 );
    ao *= mix( 1., .42, smoothstep( .45 * min( vK.z, 1.2 ), 0., up ) );
    alb *= 1. - .45 * wet;
    float ro = mix( mix( .86, 1., moss ), .30, wet ), sh = sunShadow( P, N0 ),
        ndl = max( dot( N, uSunDir ), 0. ) * smoothstep( -.05, .2, dot( N0, uSunDir ) );
    vec3 H = normalize( V + uSunDir );
    float a = ro * ro, nh = max( dot( N, H ), 0. ), D = a * a / ( PI * pow( nh * nh * ( a * a - 1. ) + 1., 2. ) );
    vec3 col = uSunCol * sh * ndl * ( alb / PI + .04 * D * .3 * ( 1. - moss ) ) + skyIrradiance( N ) * alb * ao / PI
        + skyReflect( reflect( -V, N ), ro ) * ( .02 + .10 * pow( 1. - max( dot( N, V ), 0. ), 5. ) ) * ao
        * ( 1. - moss * .7 ) + alb * lampLight( P, N, .1 ) * ao;
    gl_FragColor = vec4( applyFog( col, P ), 1. );
  }
  #endif
`;

class Rocks {
  constructor(W, root) {
    const q = W.q;
    const T = W.terrain;
    const lo = q.name === 'low';
    this.list = [];
    this.W = W;
    this.place(W);
    const S = stoneMeshes(lo ? [7, 4, 1] : [15, 6, 2]);
    const N = this.list.length;
    this.data = new Float32Array(N * 8);
    this.list.forEach((o, i) => this.data.set(o, i * 8));
    this.count = N;
    this.sets = S.map(({ g, tex }, i) => {
      const mat = shader(ROCKV, ROCKF, {
        uShape: { value: tex },
        uAlb: T.u.uAlb,
        uNrm: T.u.uNrm,
        uHt: { value: T.tHeight },
      });
      const I = instanced(g, mat, [70, 420, 1500][i], ['iA', 'iB'], { reflect: i > 0 });
      W.shadows.add(I.mesh, { material: depthOf(mat, { side: THREE.FrontSide }), from: 0, to: i === 2 ? 2 : 1 });
      root.add(I.mesh);
      return I;
    });
  }
  /** x, n, size (radius), how much of it is buried 0…1, shape */
  add(x, n, s, bury = 0.35, kind = -1) {
    const T = this.W.terrain;
    const r = this.r;
    const k = kind < 0 ? (r() * 6) | 0 : kind;
    let y = 1e9;
    for (const [a, b] of [
      [0, 0],
      [0.55, 0],
      [-0.55, 0],
      [0, 0.55],
      [0, -0.55],
    ])
      y = Math.min(y, T.height(x + a * s, -n + b * s));
    y = Math.max(y, T.height(x, -n) - s * 0.8);
    const sl = T.normal(x, -n, _v, 1).y;
    bury += (1 - sl) * 0.9;
    const a = r() * TAU;
    const h = STONES[k].s[1];
    this.list.push([x, y + s * h * (1 - 2 * bury), -n, s, Math.cos(a), Math.sin(a), k, r()]);
    const rd = T.road(x, -n);
    if (s > 0.55 && rd < 15.5) this.W.env.solid(x, -n, s * 0.92);
    if (s > 0.8) CLEAR.push([x, n, s, 1.2]);
  }
  /** A fallen group: one or two big ones, then smaller ones leaning out downhill, then gravel. */
  cluster(x, n, s, count, { spread = 2.2, min = 0.09, bury = 0.34, kinds = null, keep = null } = {}) {
    const T = this.W.terrain;
    const r = this.r;
    const g = T.normal(x, -n, new THREE.Vector3(), 2);
    const dx = g.x * 1.6;
    const dn = -g.z * 1.6;
    const kd = () => (kinds ? kinds[(r() * kinds.length) | 0] : -1);
    const ok = (a, b, z) => T.road(a, -b) > 0.9 + z * 1.15 && clearing(a, b) > 0.5 && (!keep || keep(a, b));
    if (ok(x, n, s)) this.add(x, n, s, bury, kd());
    for (let i = 1; i < count; i++) {
      const f = Math.pow(1 - i / count, 1.5);
      const z = Math.max(min, s * (0.1 + 0.52 * f) * (0.6 + 0.7 * r()));
      const a = r() * TAU;
      const d = s * 0.85 + z * 0.6 + Math.pow(r(), 1.7) * s * spread * (1.5 - f);
      const px = x + Math.cos(a) * d + dx * d * r();
      const pn = n + Math.sin(a) * d + dn * d * r();
      if (ok(px, pn, z)) this.add(px, pn, z, 0.18 + r() * 0.34, kd());
    }
  }
  place(W) {
    const T = W.terrain;
    const r = (this.r = rng(2024));
    const k = W.q.detail;
    const nv = new THREE.Vector3();
    const H = (x, n) => T.height(x, -n);
    const slope = (x, n, e = 2) => 1 - T.normal(x, -n, nv, e).y;
    const half = (e) => e.pts.length;
    // beside the road, where a driver sees them from close by: groups with long gaps, where the ground rises or a wood
    // begins
    for (const e of EDGES) {
      let s = 14 + r() * 26;
      while (s < half(e) - 14) {
        const i = s | 0;
        const p = e.pts[i];
        const q = e.pts[i + 1];
        const side = r() < 0.5 ? -1 : 1;
        const d = 3.7 + 2.4 + Math.pow(r(), 1.6) * 9;
        const x = p[0] - (q[1] - p[1]) * side * d;
        const n = p[1] + (q[0] - p[0]) * side * d;
        const g = slope(x, n);
        const f = forest(T, x, n);
        const y = H(x, n);
        const w = 0.16 + g * 3.0 + f * 0.55 + (fbm(x / 38 + 9, n / 38, 2) > 0.54 ? 0.45 : 0);
        s += 7 + r() * 13;
        if (y < 0.5 || r() > w || clearing(x, n) < 0.7) continue;
        const z = 0.32 + Math.pow(r(), 2.4) * 1.5 + g * 1.2;
        this.cluster(x, n, Math.min(z, 2.1), (3 + r() * 9) | 0, { spread: 2.0 + r() * 1.6 });
        s += r() < 0.3 ? 30 : 0;
      }
    }
    // scree under steep ground, blocks lodged on the slopes
    for (let i = 0; i < 5200; i++) {
      const x = -500 + r() * 1000;
      const n = -330 + r() * 650;
      const y = H(x, n);
      if (y < 0.4 || y > 110) continue;
      const a = slope(x, n, 2);
      if (a > 0.34 || a < 0.012) continue;
      T.normal(x, -n, nv, 6);
      const up = H(x - nv.x * 14, n + nv.z * 14);
      const steep = slope(x - nv.x * 9, n + nv.z * 9, 3);
      const w = ss(steep, 0.14, 0.42) * 0.55 + ss(a, 0.1, 0.25) * 0.05;
      if (up < y || r() > w) continue;
      this.cluster(x, n, 0.45 + Math.pow(r(), 2.2) * 2.3, (2 + r() * 6) | 0, {
        spread: 2.6,
        bury: 0.42,
        kinds: [0, 1, 2, 4, 5],
      });
    }
    // the stream: worn stones in the bed and along both banks
    for (let i = 1; i < STREAM.length; i++) {
      const [ax, an] = STREAM[i - 1];
      const [bx, bn] = STREAM[i];
      const L = Math.hypot(bx - ax, bn - an) || 1;
      for (let j = 0; j < 7; j++) {
        const t = r();
        const o = (r() < 0.5 ? -1 : 1) * (0.6 + Math.pow(r(), 0.8) * 4.6);
        const x = lerp(ax, bx, t) - ((bn - an) / L) * o;
        const n = lerp(an, bn, t) + ((bx - ax) / L) * o;
        if (T.road(x, -n) < 1.4) continue;
        this.add(x, n, 0.14 + Math.pow(r(), 2.6) * 0.95, 0.3 + r() * 0.25, r() < 0.7 ? 3 : 0);
      }
    }
    // lake shore: long bare stretches, then a point of rocks running into the water
    for (let i = 0; i < 26000; i++) {
      const x = -330 + r() * 600;
      const n = -160 + r() * 350;
      const y = H(x, n);
      if (y < -0.75 || y > 0.55) continue;
      const c = noise(x / 23 + 4.4, n / 23 + 1.7);
      const w = ss(c, 0.6, 0.8);
      if (r() > w * 0.16) continue;
      const z = 0.12 + Math.pow(r(), 3.2) * 1.35;
      this.cluster(x, n, z, (1 + r() * 4 * w) | 0, { spread: 2.4, bury: 0.36, kinds: [3, 3, 0, 4], min: 0.08 });
    }
    // lone erratics out in the meadows
    for (let i = 0, c = 0; i < 400 && c < 15; i++) {
      const x = -430 + r() * 800;
      const n = -290 + r() * 540;
      if (T.road(x, -n) < 12 || H(x, n) < 2 || H(x, n) > 60 || clearing(x, n) < 1 || slope(x, n) > 0.12) continue;
      c++;
      this.cluster(x, n, 0.8 + r() * 1.5, (3 + r() * 5) | 0, { bury: 0.45 });
    }
    if (k < 1) this.list = this.list.filter((o) => o[3] > 0.45 || r() < k);
  }
  update(cam) {
    const D = this.data;
    const S = this.sets;
    const p = cam.position;
    const kd = this.W.q.detail;
    const e = fr.planes;
    S.forEach((s) => s.begin());
    for (let i = 0, o = 0; i < this.count; i++, o += 8) {
      const s = D[o + 3];
      const dx = D[o] - p.x;
      const dy = D[o + 1] - p.y;
      const dz = D[o + 2] - p.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const k = d / s;
      if (k > ROCK_FAR || d > 900) continue;
      if (d > 30) {
        let out = false;
        for (let j = 0; j < 4; j++) {
          const q = e[j];
          if (q.normal.x * D[o] + q.normal.y * D[o + 1] + q.normal.z * D[o + 2] + q.constant < -s * 1.5 - 12) {
            out = true;
            break;
          }
        }
        if (out) continue;
      }
      S[k < 11 * kd ? 0 : k < 44 * kd ? 1 : 2].copy(D, i, 8);
    }
    S.forEach((s) => s.end());
  }
}

// ----------------------------------------------------------------- 2. undergrowth: ferns, bushes, reeds, fallen leaves

const A = 2048;
const AH = 1024; // atlas: scanned fern fronds on the left, painted sprigs on the right
const FROND = [
  [55, 75, 165, 652],
  [213, 18, 310, 522],
  [344, 18, 452, 340],
  [352, 345, 432, 656],
  [486, 75, 572, 560],
].map((c) => c.map((v) => (v / 680) * 1024));
const CELL = {
  sprigA: [1040, 10, 360, 490],
  sprigB: [1040, 520, 360, 490],
  reed: [1420, 10, 60, 1000],
  reedB: [1490, 10, 60, 1000],
  tail: [1560, 10, 70, 1000],
  leaf: [1650, 10, 380, 380],
  petal: [1650, 410, 380, 380],
  bloom: [1650, 800, 380, 214],
};
/** Ask for the fern scans early, together with all other pictures. */
export function prepare(W, base) {
  const tex = (W.plants = new THREE.DataTexture(null, 1, 1));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  const scans = ['fern_c.webp', 'fern_a.webp'].map((n) => unpack(base + 'assets/tex/' + n));
  const drawn = Promise.all(scans).then((s) => {
    tex.image = plantAtlas(s);
    tex.needsUpdate = true;
  });
  W.later(drawn);
}
function plantAtlas([fc, fa]) {
  const cv = document.createElement('canvas');
  cv.width = A;
  cv.height = AH;
  const c = cv.getContext('2d', { willReadFrequently: true });
  const r = rng(77);
  const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
  c.drawImage(fa, 0, 0, 1024, 1024);
  const al = c.getImageData(0, 0, 1024, 1024).data.slice();
  c.clearRect(0, 0, A, AH);
  const leaf = (x, y, a, L, w, h, s, l) => {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    const g = c.createLinearGradient(0, -w, 0, w);
    g.addColorStop(0, hsl(h, s, l * 1.18));
    g.addColorStop(0.48, hsl(h, s, l));
    g.addColorStop(0.52, hsl(h + 4, s, l * 0.8));
    g.addColorStop(1, hsl(h + 6, s, l * 0.95));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(L * 0.25, -w * 1.25, L * 0.7, -w, L, 0);
    c.bezierCurveTo(L * 0.7, w, L * 0.25, w * 1.25, 0, 0);
    c.fill();
    c.strokeStyle = hsl(h - 12, s * 0.8, l * 1.5, 0.55);
    c.lineWidth = Math.max(1, L * 0.022);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(L * 0.94, 0);
    for (let i = 1; i < 6; i++) {
      const t = (i / 6.5) * L;
      c.moveTo(t, 0);
      c.lineTo(t + L * 0.12, -w * 0.62);
      c.moveTo(t, 0);
      c.lineTo(t + L * 0.12, w * 0.62);
    }
    c.stroke();
    c.restore();
  };
  const clip = (n, f) => {
    const [x, y, w, h] = CELL[n];
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    f(w, h);
    c.restore();
  };
  const sprig = (n, hue, sat, lum, L, wd, side) =>
    clip(n, (w, h) => {
      const twig = (x0, y0, a, len, d) => {
        let x = x0;
        let y = y0;
        c.strokeStyle = hsl(28, 30, 17);
        c.lineCap = 'round';
        const P = [];
        for (let i = 0; i <= 10; i++) {
          P.push([x, y, a]);
          a += (r() - 0.5) * 0.16;
          x += (Math.cos(a) * len) / 10;
          y += (Math.sin(a) * len) / 10;
        }
        c.lineWidth = 5 - d * 1.6;
        c.beginPath();
        P.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
        c.stroke();
        if (d < 1)
          for (let i = 2; i < 10; i += 2)
            twig(P[i][0], P[i][1], P[i][2] + (i % 4 ? 0.75 : -0.75) + (r() - 0.5) * 0.2, len * 0.42, d + 1);
        for (let i = d ? 1 : 4; i <= 10; i++)
          for (const s of [-1, 1])
            leaf(
              P[i][0],
              P[i][1],
              P[i][2] + s * (side + r() * 0.35) * (i === 10 ? 0.3 : 1),
              L * (0.72 + r() * 0.5),
              wd * (0.8 + r() * 0.4),
              hue + (r() - 0.5) * 22,
              sat + (r() - 0.5) * 12,
              lum * (0.75 + r() * 0.5),
            );
      };
      twig(w / 2, h - 4, -Math.PI / 2, h * 0.8, 0);
    });
  sprig('sprigA', 88, 42, 25, 58, 14, 0.85);
  sprig('sprigB', 72, 34, 27, 34, 7, 0.65);
  const blade = (n, w0, hue) =>
    clip(n, (w, h) => {
      const g = c.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, hsl(58, 34, 26));
      g.addColorStop(0.25, hsl(hue, 38, 24));
      g.addColorStop(0.8, hsl(hue - 8, 40, 32));
      g.addColorStop(1, hsl(48, 42, 44));
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(w / 2 - w0, h);
      c.quadraticCurveTo(w / 2 - w0 * 1.1, h * 0.4, w / 2, 4);
      c.quadraticCurveTo(w / 2 + w0 * 1.1, h * 0.4, w / 2 + w0, h);
      c.fill();
      c.strokeStyle = hsl(hue, 30, 42, 0.35);
      c.lineWidth = 2;
      for (const k of [-0.5, 0, 0.5]) {
        c.beginPath();
        c.moveTo(w / 2 + k * w0, h);
        c.lineTo(w / 2 + k * 3, h * 0.12);
        c.stroke();
      }
    });
  blade('reed', 23, 82);
  blade('reedB', 17, 66);
  clip('tail', (w, h) => {
    c.strokeStyle = hsl(70, 28, 32);
    c.lineWidth = 9;
    c.beginPath();
    c.moveTo(w / 2, h);
    c.lineTo(w / 2, 40);
    c.stroke();
    const g = c.createLinearGradient(w / 2 - 22, 0, w / 2 + 22, 0);
    g.addColorStop(0, hsl(24, 48, 15));
    g.addColorStop(0.4, hsl(26, 46, 27));
    g.addColorStop(1, hsl(22, 48, 12));
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(w / 2 - 21, 110, 42, 210, 20);
    c.fill();
  });
  clip('leaf', (w, h) => {
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++)
        leaf(
          w * (0.05 + 0.5 * i),
          h * (0.25 + 0.5 * j),
          0,
          w * 0.42,
          h * [0.11, 0.15, 0.09, 0.13][j * 2 + i],
          [30, 22, 40, 16][j * 2 + i],
          [48, 52, 50, 44][j * 2 + i],
          [30, 25, 37, 22][j * 2 + i],
        );
  });
  clip('petal', (w, h) => {
    for (let j = 0; j < 2; j++)
      for (let i = 0; i < 2; i++) {
        c.save();
        c.translate(w * (0.25 + 0.5 * i), h * (0.25 + 0.5 * j));
        c.rotate(i + j * 2);
        const g = c.createRadialGradient(0, 40, 4, 0, 0, 80);
        g.addColorStop(0, hsl(275, 40, 86));
        g.addColorStop(1, hsl(262 + i * 10, 42, 62 + j * 6));
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(0, 74);
        c.bezierCurveTo(-74, 20, -56, -72, 0, -52);
        c.bezierCurveTo(56, -72, 74, 20, 0, 74);
        c.fill();
        c.restore();
      }
  });
  const D = c.getImageData(0, 0, A, AH);
  const d = D.data;
  const tmp = document.createElement('canvas');
  tmp.width = tmp.height = 1024;
  const t = tmp.getContext('2d', { willReadFrequently: true });
  t.drawImage(fc, 0, 0, 1024, 1024);
  const f = t.getImageData(0, 0, 1024, 1024).data;
  for (let y = 0; y < AH; y++)
    for (let x = 0; x < 1024; x++) {
      const o = (y * A + x) * 4;
      const i = (y * 1024 + x) * 4;
      d[o] = f[i];
      d[o + 1] = f[i + 1];
      d[o + 2] = f[i + 2];
      d[o + 3] = al[i];
    }
  for (const k in CELL) {
    const [x0, y0, w, h] = CELL[k];
    let R = 0;
    let G = 0;
    let B = 0;
    let n = 1;
    for (let p = 0; p < 2; p++)
      for (let y = y0 - 8; y < y0 + h + 8; y++)
        for (let x = x0 - 8; x < x0 + w + 8; x++) {
          if (y < 0 || y >= AH || x >= A) continue;
          const o = (y * A + x) * 4;
          if (!p) {
            if (d[o + 3] > 200) {
              R += d[o];
              G += d[o + 1];
              B += d[o + 2];
              n++;
            }
          } else if (d[o + 3] < 128) {
            d[o] = R / n;
            d[o + 1] = G / n;
            d[o + 2] = B / n;
          }
        }
  } // cut-out edges keep the leaf's colour in the mip maps
  let width = A;
  let height = AH;
  let data = new Uint8Array(d.buffer);
  if (TEX.k < 1) {
    width >>= 1;
    height >>= 1;
    const o = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        for (let k = 0; k < 4; k++) {
          const i = (y * 2 * A + x * 2) * 4 + k;
          o[(y * width + x) * 4 + k] = (data[i] + data[i + 4] + data[i + A * 4] + data[i + A * 4 + 4]) >> 2;
        }
    data = o;
  }
  return { data, width, height };
}

/** Strips and cards with a soft normal, wind weight and occlusion per vertex. */
class Leaves {
  constructor() {
    this.p = [];
    this.n = [];
    this.u = [];
    this.w = [];
    this.i = [];
  }
  strip(P, S, N, cell, W2, seg, ph, { ao = [0.35, 1], flip = false } = {}) {
    const [x0, y0, w, h] = cell;
    const b = this.p.length / 3;
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const c = P(t);
      const s = S(t);
      const n = N(t);
      const q = W2(t);
      for (const e of [-1, 1]) {
        this.p.push(c[0] + s[0] * q * e, c[1] + s[1] * q * e, c[2] + s[2] * q * e);
        this.n.push(...n);
        this.u.push((x0 + w * (0.5 + 0.5 * e * (flip ? -1 : 1))) / A, (y0 + h * (1 - t)) / AH);
        this.w.push(t, ph, lerp(ao[0], ao[1], t), 0);
      }
      if (k < seg) {
        const o = b + k * 2;
        this.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
    return this;
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('nrm', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('wind', new THREE.Float32BufferAttribute(this.w, 4));
    g.setIndex(this.i);
    return g;
  }
}
function fernGeo(seg) {
  const L = new Leaves();
  const r = rng(9);
  const n = 12;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + (r() - 0.5) * 0.5;
    const len = 0.72 + r() * 0.42;
    const up = 1.02 + r() * 0.34;
    const dr = 1.5 + r() * 0.5;
    const c = [Math.cos(a), Math.sin(a)];
    const f = FROND[i % 5];
    const cell = [f[0], f[1], f[2] - f[0], f[3] - f[1]];
    const P = (t) => {
      let x = 0;
      let y = 0;
      for (let k = 0; k < 8; k++) {
        const q = up - ((dr * (k + 0.5)) / 8) * t;
        x += (Math.cos(q) * t * len) / 8;
        y += (Math.sin(q) * t * len) / 8;
      }
      return [c[0] * (0.03 + x), y, c[1] * (0.03 + x)];
    };
    L.strip(
      P,
      () => [-c[1], 0.1, c[0]],
      (t) => {
        const q = up - dr * t;
        return nrm([-Math.sin(q) * c[0] * 0.7, Math.cos(q) + 0.5, -Math.sin(q) * c[1] * 0.7]);
      },
      cell,
      () => len * 0.105,
      seg,
      r(),
    );
  }
  return L.geo();
}
function bushGeo(cards, seg) {
  const L = new Leaves();
  const r = rng(31);
  for (let i = 0; i < cards; i++) {
    const y = Math.pow((i + 0.5) / cards, 0.8);
    const a = i * 2.39996;
    const q = Math.sqrt(1 - y * y * 0.86);
    const d = nrm([Math.cos(a) * q, y * 0.95 + 0.12, Math.sin(a) * q]);
    const l = 0.62 + r() * 0.26;
    const o = [d[0] * 0.24, 0.02 + y * 0.18, d[2] * 0.24];
    const s0 = nrm(cross(d, [r() - 0.5, 1.2, r() - 0.5]));
    const tw = r() * 2.4 - 1.2;
    const b = cross(d, s0);
    const s = [0, 1, 2].map((k) => s0[k] * Math.cos(tw) + b[k] * Math.sin(tw));
    L.strip(
      (t) => [o[0] + d[0] * l * t, o[1] + d[1] * l * t - t * t * 0.1 * q, o[2] + d[2] * l * t],
      () => s,
      (t) => nrm([d[0] + s[0] * 0.1, d[1] + 0.35, d[2]]),
      CELL.sprigA,
      () => l * 0.4,
      seg,
      r(),
      { ao: [0.12, 1], flip: r() < 0.5 },
    );
  }
  return L.geo();
}
function reedGeo(n) {
  const L = new Leaves();
  const r = rng(57);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r()) * 0.42;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const tail = i % 9 === 4;
    const h = tail ? 1.02 + r() * 0.2 : 0.55 + r() * 0.55;
    const b = a + (r() - 0.5) * 2;
    const k = tail ? 0.05 : 0.1 + r() * 0.3;
    const f = r() * TAU;
    const bx = Math.cos(b);
    const bz = Math.sin(b);
    L.strip(
      (t) => [x + bx * k * t * t, h * t * (1 - k * 0.35 * t), z + bz * k * t * t],
      () => [Math.cos(f), 0, Math.sin(f)],
      () => nrm([bx * 0.4, 0.8, bz * 0.4]),
      tail ? CELL.tail : r() < 0.6 ? CELL.reed : CELL.reedB,
      () => (tail ? 0.034 : 0.021),
      3,
      r(),
      { ao: [0.25, 1] },
    );
  }
  return L.geo();
}
function litterGeo(n) {
  const L = new Leaves();
  const r = rng(83);
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const d = Math.sqrt(r());
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    const s = 0.03 + r() * 0.026;
    const f = r() * TAU;
    const k = (r() * 4) | 0;
    const C = CELL.leaf;
    const cell = [C[0] + (k & 1) * 190, C[1] + (k >> 1) * 190, 190, 190];
    const u = [Math.cos(f), Math.sin(f)];
    const t1 = (r() - 0.3) * 0.9;
    L.strip(
      (t) => [
        x + u[0] * s * (t - 0.5) * 2,
        0.012 + Math.abs(t - 0.5) * s * t1 + r() * 0.01,
        z + u[1] * s * (t - 0.5) * 2,
      ],
      () => [-u[1], 0, u[0]],
      () => [0, 1, 0],
      cell,
      () => s,
      1,
      r(),
      { ao: [0.9, 0.9] },
    );
  }
  return L.geo();
}

const PLANTV = /* glsl */ `
  attribute vec3 nrm;
  attribute vec4 wind, iA, iB;
  uniform vec2 uFar;
  uniform sampler2D uHt;
  varying vec3 vWPos, vN;
  varying vec2 vUv;
  varying vec4 vK;
  void main() {
    vec3 base = iA.xyz;
    float d = distance( uEye, base ), s = iA.w * ( 1. - smoothstep( uFar.x, uFar.y, d + fract( iB.w * 17. ) * 8. ) );
    mat2 R = mat2( iB.x, iB.y, -iB.y, iB.x );
    vec3 L = position, N = nrm;
    vUv = uv;
    float h = wind.x, seed = iB.w;
    #ifdef LITTER
    L.xz = R * L.xz * s;
    vec2 q = base.xz + L.xz;
    vec2 cd = q - uCar.xy;
    float cl = length( cd ), gone = smoothstep( 1.1, .5, cl ) * step( .1, uCar.w );
    float y = textureLod( uHt, ( q + 512.5 ) / 1025., 0. ).r;
    vWPos = vec3( q.x, y + L.y * step( .01, s ) + .004 - gone * .3 - step( s, .02 ) * 1., q.y );
    vUv.y += iB.z * ${(400 / AH).toFixed(5)};
    #else
    L.xz = R * L.xz;
    N.xz = R * N.xz;
    L.y *= .8 + .45 * fract( seed * 7.7 );
    vUv.y += iB.z * ${(510 / AH).toFixed(5)};
    float gust = textureLod( uNoise, base.xz * .0085 - uWind.xy * uWind.w * .0085, 0. ).r,
        str = uWind.z * ( .25 + 1.3 * smoothstep( .3, .75, gust ) ), t = uTime, ph = wind.y * 6.2832 + seed * 17.;
    vec3 o_ = vec3( 0. );
    o_.xz += uWind.xy * h * h * str * ( .085 + .05 * sin( t * 1.7 + seed * 9. ) ) * FLEX;
    o_ += vec3( sin( t * 2.6 + ph ), .6 * sin( t * 2.1 + ph * 1.7 ), cos( t * 2.9 + ph ) ) * .022 * h * str * FLEX;
    vec2 cd = base.xz - uCar.xy;
    float cl = length( cd ), p_ = 1. - smoothstep( .9, 2.6, cl );
    o_.xz += cd / max( cl, .1 ) * p_ * h * .5;
    o_.y -= p_ * h * .35;
    vWPos = base + ( L + o_ ) * s;
    #endif
    vN = N;
    vK = vec4( wind.z, fract( seed * 3.3 ), fract( seed * 9.1 ), h );
    gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    ${DEPTHZ}
  }
`;
const PLANTF =
  FOLIAGE +
  /* glsl */ `
    varying vec3 vWPos, vN;
    varying vec2 vUv;
    varying vec4 vK;
    uniform sampler2D uC;
    void main() {
      vec4 t = texture2D( uC, vUv );
      vec2 dx = dFdx( vUv ) * vec2( ${A}., ${AH}. ), dy = dFdy( vUv ) * vec2( ${A}., ${AH}. );
      float ml = max( 0., .5 * log2( max( dot( dx, dx ), dot( dy, dy ) ) ) ), a = t.a * ( 1. + ml * .22 );
      #ifdef DEPTH
      if ( a < .45 ) discard;
      gl_FragColor = vec4( 1. );
      #else
      a = clamp( ( a - .45 ) / max( fwidth( a ), .02 ) + .5, 0., 1. );
      if ( a < .04 ) discard;
      vec3 alb = t.rgb * TINT;
      alb *= mix( vec3( .72, .86, .70 ), vec3( 1.25, 1.10, .80 ), vK.y );
      float br = smoothstep( .84, .97, vK.z + ( 1. - vK.w ) * .06 );
      alb = mix( alb, dot( alb, vec3( .3, .6, .1 ) ) * vec3( 1.9, 1.15, .45 ), br * DRY );
      gl_FragColor = vec4( applyFog( foliage( alb, normalize( vN ), vWPos, vK.x, THIN ), vWPos ), a );
      #endif
    }
  `;

class Undergrowth {
  static async create(W, root) {
    const u = new Undergrowth();
    u.W = W;
    const T = W.terrain;
    const lo = W.q.name === 'low';
    const kind = (geo, max, far, o, def, cast) => {
      const mat = shader(
        PLANTV,
        PLANTF,
        { uC: { value: W.plants }, uHt: { value: T.tHeight }, uFar: { value: new THREE.Vector2(far * 0.78, far) } },
        {
          side: THREE.DoubleSide,
          alphaToCoverage: W.q.msaa > 0,
          defines: { FLEX: '1.', TINT: 'vec3( 1. )', DRY: '.8', THIN: '1.', ...def },
        },
      );
      const I = instanced(geo, mat, max, ['iA', 'iB'], o);
      if (cast) W.shadows.add(I.mesh, { material: depthOf(mat), from: 0, to: 1 });
      root.add(I.mesh);
      return { I, far, list: [], data: null };
    };
    const D = W.q.detail;
    u.k = {
      fern: kind(fernGeo(lo ? 3 : 5), 620, 62 * D, {}, { TINT: 'vec3( .92, .98, .80 )' }, true),
      bush: kind(bushGeo(lo ? 26 : 44, 2), 420, 105 * D, {}, { FLEX: '.6', DRY: '.55' }, true),
      reed: kind(reedGeo(lo ? 20 : 34), 520, 120 * D, { reflect: true }, { FLEX: '1.5' }, !lo),
      litter: kind(litterGeo(lo ? 30 : 64), 300, 34 * D, {}, { LITTER: 1, DRY: '0.', THIN: '.3' }, false),
    };
    return u;
  }
  put(k, x, n, s, v = 0) {
    const r = this.r;
    const a = r() * TAU;
    const y = this.W.terrain.height(x, -n);
    this.k[k].list.push(x, y - 0.02, -n, s, Math.cos(a), Math.sin(a), v, r());
  }
  /** Needs the finished forest: ferns stand in the shade of real trees, petals lie under real blossom. */
  plant() {
    const W = this.W;
    const T = W.terrain;
    const r = (this.r = rng(4711));
    const H = (x, n) => T.height(x, -n);
    const rd = (x, n) => T.road(x, -n);
    const trees = [];
    for (const k of W.forest.kinds) {
      if (!k.data) continue;
      for (let i = 0; i < k.data.length; i += 8) {
        const x = k.data[i];
        const n = -k.data[i + 2];
        if (Math.abs(x) < 500 && Math.abs(n) < 500) trees.push([k.n, x, n, k.data[i + 3], rd(x, n)]);
      }
    }
    this.trees = trees;
    const free = (x, n, m = 1.0) =>
      rd(x, n) > m &&
      clearing(x, n) > 0.45 &&
      H(x, n) > 0.9 &&
      T.normal(x, -n, _v, 1).y > 0.78 &&
      !W.env.hit(x, -n, 0.12);
    for (const [k, x, n, s, d] of trees) {
      if (d > 15.9 && r() < 0.86) continue;
      const leafy = k === 'leafy' || k === 'bloom';
      const near = d < 15.9;
      const patch = noise(x / 27 + 2, n / 27 + 6);
      if (!leafy && patch > 0.42)
        for (let i = 0, m = near ? 5 : 3; i < m; i++) {
          const a = r() * TAU;
          const q = 0.6 + Math.pow(r(), 0.7) * 3.4;
          const px = x + Math.cos(a) * q;
          const pn = n + Math.sin(a) * q;
          if (free(px, pn, 1.3)) this.put('fern', px, pn, 0.75 + r() * 0.65);
        }
      if (leafy && patch > 0.45) {
        const m = 1 + r() * 3;
        const a0 = r() * TAU;
        for (let i = 0; i < m; i++) {
          const a = a0 + (r() - 0.5) * 1.8;
          const q = 1.4 + r() * 3.2;
          const px = x + Math.cos(a) * q;
          const pn = n + Math.sin(a) * q;
          if (free(px, pn, 1.9)) this.put('bush', px, pn, 0.7 + Math.pow(r(), 1.5) * 0.9, r() < 0.5 ? 1 : 0);
        }
      }
      if (leafy && d < 15.9)
        for (let i = 0, m = k === 'bloom' ? 7 : 4; i < m; i++) {
          const a = r() * TAU;
          const q = Math.sqrt(r()) * 5.2 * s * 2;
          const px = x + Math.cos(a) * q;
          const pn = n + Math.sin(a) * q;
          if (H(px, pn) > 0.9) this.put('litter', px, pn, 1.1 + r() * 0.9, k === 'bloom' ? 1 : 0);
        }
    }
    // hedgerow stretches along the verge, broken by long gaps
    for (const e of EDGES)
      for (let i = 8; i < e.pts.length - 8; i++) {
        const p = e.pts[i];
        const q = e.pts[i + 1];
        for (const side of [-1, 1]) {
          const w = noise(p[0] / 31 + side * 40, p[1] / 31 + 12);
          if (r() > ss(w, 0.55, 0.78) * 0.7) continue;
          const d = 3.7 + 2.3 + Math.pow(r(), 1.4) * 6.5;
          const x = p[0] - (q[1] - p[1]) * side * d;
          const n = p[1] + (q[0] - p[0]) * side * d;
          if (!free(x, n, 1.7)) continue;
          const f = forest(T, x, n);
          if (f > 0.3 && r() < 0.6) this.put('fern', x, n, 0.7 + r() * 0.6);
          else this.put('bush', x, n, 0.5 + Math.pow(r(), 2) * 0.95, (w * 7) % 1 < 0.5 ? 1 : 0);
        }
      }
    // ferns keep company with the larger rocks
    for (const o of W.stops.life?.parts?.rocks?.list || W.lifeRocks || [])
      if (o[3] > 0.5 && T.road(o[0], o[2]) < 15.5)
        for (let i = 0; i < 2 + r() * 3; i++) {
          const a = r() * TAU;
          const d = o[3] * (0.95 + r() * 0.5);
          const x = o[0] + Math.cos(a) * d;
          const n = -o[2] + Math.sin(a) * d;
          if (rd(x, n) > 1.4 && H(x, n) > 0.9) this.put(r() < 0.75 ? 'fern' : 'bush', x, n, 0.34 + r() * 0.4, 1);
        }
    // reeds: a few dense beds in the shallows, open shore between them; and along the quiet end of the stream
    for (let i = 0; i < 60000; i++) {
      const x = -330 + r() * 600;
      const n = -160 + r() * 350;
      const y = H(x, n);
      if (y < -0.45 || y > 0.42) continue;
      const w = ss(noise(x / 34 + 21, n / 34 + 5), 0.52, 0.68) * ss(noise(x / 5, n / 5), 0.25, 0.6);
      if (r() > w * 0.62 || rd(x, n) < 2 || clearing(x, n) < 0.3) continue;
      this.put('reed', x, n, 1.0 + r() * 0.75);
    }
    for (const [x, n] of STREAM)
      if (H(x, n) < 11)
        for (let i = 0; i < 5; i++) {
          const a = r() * TAU;
          const d = 2.6 + r() * 1.8;
          const px = x + Math.cos(a) * d;
          const pn = n + Math.sin(a) * d;
          if (rd(px, pn) > 1.5) this.put(r() < 0.6 ? 'reed' : 'fern', px, pn, 0.5 + r() * 0.4);
        }
    for (const k in this.k) {
      const K = this.k[k];
      K.data = new Float32Array(K.list);
      K.list = null;
      K.count = K.data.length / 8;
    }
  }
  update(cam) {
    const p = cam.position;
    const e = fr.planes;
    for (const k in this.k) {
      const { I, far, data: D, count } = this.k[k];
      const f2 = far * far;
      I.begin();
      for (let i = 0, o = 0; i < count; i++, o += 8) {
        const dx = D[o] - p.x;
        const dz = D[o + 2] - p.z;
        const q = dx * dx + dz * dz;
        if (q > f2) continue;
        const dy = D[o + 1] - p.y;
        if (q + dy * dy > f2) continue;
        if (q > 140) {
          let out = false;
          for (let j = 0; j < 4; j++) {
            const a = e[j];
            if (a.normal.x * D[o] + a.normal.y * D[o + 1] + a.normal.z * D[o + 2] + a.constant < -4) {
              out = true;
              break;
            }
          }
          if (out) continue;
        }
        I.copy(D, i, 8);
      }
      I.end();
    }
  }
}
const _v = new THREE.Vector3();

// ----------------------------------------- small models: one merged mesh each, coloured per vertex, moved per instance

/** Collects solids with a colour and `part` = [head weight, how much light passes through, gloss, glow]. */
class Mesher {
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.a = [];
    this.i = [];
  }
  add(g, at = [0, 0, 0], col = 0xffffff, part = [0, 0, 0, 0]) {
    const M = new THREE.Matrix4().compose(
      new THREE.Vector3(at[0], at[1], at[2]),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(at[4] || 0, at[3] || 0, at[5] || 0, 'YXZ')),
      Array.isArray(at[6]) ? new THREE.Vector3(...at[6]) : new THREE.Vector3().setScalar(at[6] ?? 1),
    );
    const nm = new THREE.Matrix3().getNormalMatrix(M);
    const P = g.attributes.position;
    const N = g.attributes.normal;
    const b = this.p.length / 3;
    const v = new THREE.Vector3();
    const c = typeof col === 'number' ? lin(col) : col;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i);
      const l = typeof c === 'function' ? c(v.x, v.y, v.z) : c;
      const q = typeof part === 'function' ? part(v.x, v.y, v.z) : part;
      v.applyMatrix4(M);
      this.p.push(v.x, v.y, v.z);
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.n.push(v.x, v.y, v.z);
      this.c.push(...l);
      this.a.push(...q);
    }
    const ix = g.index ? g.index.array : null;
    const n = ix ? ix.length : P.count;
    const fl = M.determinant() < 0;
    for (let i = 0; i < n; i += 3) {
      const t = [0, 1, 2].map((k) => b + (ix ? ix[i + k] : i + k));
      this.i.push(t[0], t[fl ? 2 : 1], t[fl ? 1 : 2]);
    }
    return this;
  }
  bar(a, b, r, col, part) {
    return this.add(
      tube([a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], b], r, 2, 6),
      [0, 0, 0],
      col,
      part,
    );
  }
  /** Surface through a grid of points f(u, v) → [x, y, z]. */
  sheet(f, nu, nv, col, part) {
    const g = new THREE.PlaneGeometry(1, 1, nu, nv);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) P.setXYZ(i, ...f(P.getX(i) + 0.5, P.getY(i) + 0.5));
    g.computeVertexNormals();
    return this.add(g, [0, 0, 0], col, part);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('part', new THREE.Float32BufferAttribute(this.a, 4));
    g.setIndex(this.i);
    return g;
  }
}
// iA: position, scale. iB: yaw, pitch, roll, head angle. iC: tint rgb, seed
const MODELV = /* glsl */ `
  attribute vec3 color;
  attribute vec4 part, iA, iB, iC;
  uniform vec3 uPivot;
  varying vec3 vWPos, vN, vC, vO;
  varying vec4 vK, vI;
  mat2 rot( float a ) {
    float c = cos( a ), s = sin( a );
    return mat2( c, s, -s, c );
  }
  void main() {
    vec3 P = position, N = normal;
    vO = P;
    if ( part.x > 0. ) {
      mat2 H = rot( iB.w * part.x );
      P -= uPivot;
      P.xy = H * P.xy;
      N.xy = H * N.xy;
      P += uPivot;
    }
    mat2 a = rot( iB.z ), b = rot( iB.y ), c = rot( iB.x );
    P.yz = a * P.yz;
    N.yz = a * N.yz;
    P.xy = b * P.xy;
    N.xy = b * N.xy;
    P.xz = c * P.xz;
    N.xz = c * N.xz;
    vWPos = iA.xyz + P * iA.w;
    vN = N;
    vC = color;
    vK = part;
    vI = iC;
    gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    ${DEPTHZ}
  }
`;
const LIT = /* glsl */ `
  vec3 lit( vec3 alb, vec3 N, vec3 P, float ro, float thin ) {
    vec3 V = normalize( cameraPosition - P ), H = normalize( V + uSunDir );
    float ndl = dot( N, uSunDir ), sh = sunShadow( P + uSunDir * thin * .45, N * ( ndl < 0. ? -1. : 1. ) ), a = ro * ro,
        nh = max( dot( N, H ), 0. ), D = a * a / ( PI * pow( nh * nh * ( a * a - 1. ) + 1., 2. ) );
    vec3 c = uSunCol * sh * ( alb / PI * ( max( ndl, 0. ) + thin * max( -ndl, 0. ) ) + .01 * D * max( ndl, 0. ) )
        + ( skyIrradiance( N ) + thin * .5 * skyIrradiance( -N ) ) * alb / PI;
    float f = .03 + .5 * pow( 1. - max( dot( N, V ), 0. ), 5. ) * ( 1. - ro );
    return c + skyReflect( reflect( -V, N ), ro ) * f + alb * lampLight( P, N, .15 + thin * .5 );
  }
`;
const MODELF =
  LIT +
  /* glsl */ `
    varying vec3 vWPos, vN, vC, vO;
    varying vec4 vK, vI;
    uniform float uGlow;
    #ifdef DEPTH
    void main() { gl_FragColor = vec4( 1. ); }
    #else
    void main() {
      vec3 N = normalize( vN ) * ( gl_FrontFacing ? 1. : -1. ), alb = vC * mix( vec3( 1. ), vI.rgb, step( vK.w, .5 ) );
      float ro = mix( .85, .2, vK.z );
      SKIN vec3 c = lit( alb, N, vWPos, ro, vK.y );
      if ( vK.w > .5 ) c += vC * uGlow * ( vK.w - .5 ) * 4. * mix( .06, 1., uNight );
      gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
    }
    #endif
  `;
function model(
  W,
  root,
  geo,
  max,
  { pivot = [0, 0, 0], skin = '', two = false, to = 2, reflect = true, cast = true } = {},
) {
  const mat = shader(
    MODELV,
    MODELF.replace('SKIN', skin),
    { uPivot: { value: new THREE.Vector3(...pivot) } },
    { side: two ? THREE.DoubleSide : THREE.FrontSide },
  );
  const I = instanced(geo, mat, max, ['iA', 'iB', 'iC'], { reflect });
  if (cast) W.shadows.add(I.mesh, { material: depthOf(mat), from: 0, to });
  root.add(I.mesh);
  return I;
}
const seen = (x, y, z, r) => {
  for (let j = 0; j < 6; j++) {
    const q = fr.planes[j];
    if (q.normal.x * x + q.normal.y * y + q.normal.z * z + q.constant < -r) return false;
  }
  return true;
};
const WHITE = [1, 1, 1, 0];

// ------------------------------------------------------------------ 3. birds

function birdGeo() {
  // looks along +x; wing = [span, side, chord, 0 body | 1 wing | 2 tail | 3 leg | 4 bill]
  const p = [];
  const n = [];
  const w = [];
  const ix = [];
  const put = (P, N, Wg) => {
    p.push(...P);
    n.push(...N);
    w.push(...Wg);
    return p.length / 3 - 1;
  };
  const R = [
    [-0.3, 0.015, 0],
    [-0.2, 0.052, -0.004],
    [-0.04, 0.082, -0.012],
    [0.1, 0.074, 0],
    [0.18, 0.047, 0.022],
    [0.235, 0.046, 0.034],
    [0.285, 0.018, 0.028],
    [0.36, 0.003, 0.018],
  ];
  const S = 7;
  const base = R.map(([x, r, y], k) =>
    Array.from({ length: S }, (_, i) => {
      const a = (i / S) * TAU;
      return put(
        [x, y + Math.cos(a) * r, Math.sin(a) * r],
        [0.1 * (k - 3), Math.cos(a), Math.sin(a)],
        [0, 0, k / 7, k > 6 ? 4 : 0],
      );
    }),
  );
  for (let k = 0; k < R.length - 1; k++)
    for (let i = 0; i < S; i++) {
      const a = base[k][i];
      const b = base[k][(i + 1) % S];
      const c = base[k + 1][i];
      const d = base[k + 1][(i + 1) % S];
      ix.push(a, b, c, b, d, c);
    }
  const SP = [
    [0, 0.13, -0.13],
    [0.34, 0.17, -0.1],
    [0.62, 0.13, -0.1],
    [0.84, 0.03, -0.115],
    [1, -0.115, -0.145],
  ];
  for (const s of [-1, 1]) {
    const row = SP.map(([t, f, b]) => [
      put([f, 0.03, s * (0.05 + t * 0.62)], [0, 1, 0], [t, s, 0, 1]),
      put([(f + b) / 2, 0.042, s * (0.05 + t * 0.62)], [0, 1, 0], [t, s, 0.5, 1]),
      put([b, 0.028, s * (0.05 + t * 0.62)], [0, 1, 0], [t, s, 1, 1]),
    ]);
    for (let k = 0; k < 4; k++)
      for (let j = 0; j < 2; j++)
        ix.push(row[k][j], row[k + 1][j], row[k][j + 1], row[k + 1][j], row[k + 1][j + 1], row[k][j + 1]);
  }
  {
    const a = put([-0.24, 0.01, 0.022], [0, 1, 0], [0, 0, 0, 2]);
    const b = put([-0.24, 0.01, -0.022], [0, 1, 0], [0, 0, 0, 2]);
    const c = put([-0.44, 0.0, 0.062], [0, 1, 0], [0, 0, 1, 2]);
    const d = put([-0.44, 0.0, -0.062], [0, 1, 0], [0, 0, 1, 2]);
    const e = put([-0.41, 0.004, 0], [0, 1, 0], [0, 0, 1, 2]);
    ix.push(a, c, e, a, e, b, b, e, d);
  }
  for (const s of [-1, 1]) {
    const z = s * 0.028;
    const a = put([0.0, -0.06, z], [1, 0, 0], [0, 0, 0, 3]);
    const b = put([0.012, -0.06, z], [1, 0, 0], [0, 0, 0, 3]);
    const c = put([0.02, -0.17, z], [1, 0, 0], [0, 0, 1, 3]);
    const d = put([0.028, -0.17, z], [1, 0, 0], [0, 0, 1, 3]);
    const e = put([0.065, -0.172, z], [1, 0, 0], [0, 0, 1, 3]);
    ix.push(a, b, c, b, d, c, c, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('wing', new THREE.Float32BufferAttribute(w, 4));
  g.setIndex(ix);
  return g;
}
// iC: beat strength (0 = glide), folded 0…1, plumage 0 slate 1 white 2 brown, seed
const BIRDV = /* glsl */ `
  attribute vec4 wing, iA, iB, iC;
  varying vec3 vWPos, vN;
  varying vec4 vK, vO;
  mat2 rot( float a ) {
    float c = cos( a ), s = sin( a );
    return mat2( c, s, -s, c );
  }
  void main() {
    vec3 P = position, N = normal;
    float k = wing.w;
    if ( k > .5 && k < 1.5 ) {
      float t = wing.x, s = wing.y, a = sin( iB.w ) * iC.x, b = sin( iB.w - 1.1 ) * iC.x;
      float in_ = min( t, .34 ), out_ = max( t - .34, 0. ), A = .12 + a * .75, B = A - .16 + b * .85;
      vec3 Q = vec3( P.x - max( b, 0. ) * t * .05, .03 + in_ * .62 * sin( A ) + out_ * .62 * sin( B ) + ( P.y - .03 ),
          s * ( .05 + in_ * .62 * cos( A ) + out_ * .62 * cos( B ) ) );
      vec3 M = normalize( vec3( 0., 1., -s * sin( mix( A, B, step( .34, t ) ) ) ) );
      vec3 F = vec3( .10 - t * .40 - wing.z * .05 * ( 1. - t ), .062 - wing.z * .055 * ( 1. - t * .7 ) - t * .035,
          s * ( .050 + .026 * wing.z * ( 1. - t ) - t * .034 ) );
      P = mix( Q, F, iC.y );
      N = mix( M, normalize( vec3( 0., .55, s ) ), iC.y );
    }
    if ( k > 2.5 && k < 3.5 ) P.y = mix( -.05, P.y, iC.y );
    mat2 r = rot( iB.z ), p = rot( iB.y ), y = rot( iB.x );
    P.yz = r * P.yz;
    N.yz = r * N.yz;
    P.xy = p * P.xy;
    N.xy = p * N.xy;
    P.xz = y * P.xz;
    N.xz = y * N.xz;
    float d = distance( uEye, iA.xyz ), S = iA.w * ( 1. + smoothstep( 80., 500., d ) * .5 );
    vWPos = iA.xyz + P * S;
    vN = N;
    vK = wing;
    vO = vec4( position, iC.z );
    gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    ${DEPTHZ}
  }
`;
const BIRDF =
  LIT +
  /* glsl */ `
    varying vec3 vWPos, vN;
    varying vec4 vK, vO;
    #ifdef DEPTH
    void main() { gl_FragColor = vec4( 1. ); }
    #else
    void main() {
      vec3 V = normalize( cameraPosition - vWPos ), N = normalize( vN );
      if ( vK.w > .5 && vK.w < 2.5 && dot( N, V ) < 0. ) N = -N;
      float under = smoothstep( .03, -.05, vO.y ), pl = vO.w;
      vec3 a;
      if ( pl < .5 ) a = mix( vec3( .030, .032, .040 ), vec3( .060, .058, .062 ), under );
      else if ( pl < 1.5 ) {
        a = vec3( .74, .75, .74 );
        if ( vK.w > .5 && vK.w < 1.5 ) a = mix( vec3( .42, .46, .52 ), vec3( .05 ), smoothstep( .80, .90, vK.x ) );
      } else {
        a = mix( vec3( .150, .088, .042 ), vec3( .56, .48, .36 ), under );
        if ( vK.w > .5 && vK.w < 1.5 ) a = mix( vec3( .17, .10, .048 ), vec3( .050, .036, .026 ),
            smoothstep( .35, .9, vK.z ) + smoothstep( .8, 1., vK.x ) );
      }
      if ( vK.w > 2.5 ) a = pl < .5 ? vec3( .03 ) : vec3( .55, .28, .05 );
      gl_FragColor = vec4( applyFog( lit( a, N, vWPos, .7, vK.w > .5 && vK.w < 2.5 ? .45 : 0. ), vWPos ), 1. );
    }
    #endif
  `;
class Birds {
  constructor(W, root) {
    this.W = W;
    const mat = shader(BIRDV, BIRDF, {}, { side: THREE.DoubleSide });
    const r = rng(808);
    this.I = instanced(birdGeo(), mat, 150, ['iA', 'iB', 'iC'], { reflect: true });
    W.shadows.add(this.I.mesh, { material: depthOf(mat), from: 0, to: 1 });
    root.add(this.I.mesh);
    this.t = r() * 100;
    const lo = W.q.name === 'low' ? 0.6 : 1;
    const flock = (n, o) => ({
      ...o,
      b: Array.from({ length: Math.round(n * lo) }, () => ({
        lag: Math.pow(r(), 0.8) * o.tail,
        x: (r() - 0.5) * 2,
        y: (r() - 0.5) * 2,
        z: (r() - 0.5) * 2,
        s: 0.86 + r() * 0.3,
        q: r() * 99,
      })),
    });
    this.flocks = [
      flock(24, { c: [-30, 24, 10], R: [98, 58], h: 9, v: 0.105, tail: 3.6, w: 7, size: 1.15, pl: 1, glide: 0.45 }),
      flock(30, { c: [40, 78, -205], R: [120, 66], h: 16, v: 0.095, tail: 5.2, w: 9, size: 0.95, pl: 0, glide: 0.3 }),
      flock(13, { c: [-190, 46, 175], R: [130, 60], h: 10, v: -0.08, tail: 6.5, w: 6, size: 1.2, pl: 1, glide: 0.4 }),
      flock(4, { c: [-398, 138, 10], R: [52, 44], h: 7, v: 0.13, tail: 14, w: 14, size: 2.1, pl: 2, glide: 0.93 }),
    ];
    // small birds feeding on the verge; they leave when a car comes close and drift back once it is gone
    this.sites = [];
    for (const e of EDGES)
      for (let s = 40 + r() * 60; s < e.len - 30; s += 95 + r() * 130) {
        const i = s | 0;
        const p = e.pts[i];
        const q = e.pts[i + 1];
        const sd = r() < 0.5 ? -1 : 1;
        const d = 3.7 + 1.5 + r() * 1.6;
        const x = p[0] - (q[1] - p[1]) * sd * d;
        const n = p[1] + (q[0] - p[0]) * sd * d;
        if (W.terrain.height(x, -n) < 1 || (e.bridge && s > e.bridge.from - 12 && s < e.bridge.to + 12)) continue;
        this.sites.push({
          x,
          z: -n,
          out: [-(q[1] - p[1]) * sd, -(q[0] - p[0]) * sd],
          pl: r() < 0.7 ? 2 : 0,
          st: 0,
          t: 0,
          b: Array.from({ length: (4 + r() * 5) | 0 }, () => ({
            x: (r() - 0.5) * 3.4,
            z: (r() - 0.5) * 3.4,
            a: r() * TAU,
            q: r() * 99,
            d: r() * 0.45,
            u: (r() - 0.5) * 1.1,
            up: 2.6 + r() * 1.6,
            s: 0.55 + r() * 0.12,
          })),
        });
      }
  }
  path(f, t, out) {
    const a = t * f.v;
    out[0] = f.c[0] + Math.cos(a) * f.R[0] + Math.cos(a * 2.31 + 1) * f.R[0] * 0.28;
    out[1] = f.c[1] + Math.sin(a * 1.7) * f.h + Math.sin(a * 0.61 + 2) * f.h * 0.6;
    out[2] = -f.c[2] + Math.sin(a) * f.R[1] + Math.sin(a * 1.73 + 2) * f.R[1] * 0.34;
    return out;
  }
  update(dt) {
    const W = this.W;
    const I = this.I;
    const p = W.cam.position;
    const car = W.car;
    const t = (this.t += dt);
    const day = 1 - U.uNight.value;
    I.begin();
    if (day > 0.35)
      for (const f of this.flocks) {
        this.path(f, t - f.tail / 2, P0);
        if (!seen(P0[0], P0[1], P0[2], 60) || Math.hypot(P0[0] - p.x, P0[2] - p.z) > 950) continue;
        for (const b of f.b) {
          const T = t - b.lag;
          this.path(f, T, P0);
          this.path(f, T + 0.35, P1);
          this.path(f, T + 0.7, P2);
          const dx = P1[0] - P0[0];
          const dy = P1[1] - P0[1];
          const dz = P1[2] - P0[2];
          const ex = P2[0] - P1[0];
          const ez = P2[2] - P1[2];
          const yaw = Math.atan2(dz, dx);
          const turn = Math.atan2(dx * ez - dz * ex, dx * ex + dz * ez);
          const k = f.w;
          const sway = Math.sin(t * 0.4 + b.q) * 0.35;
          const g = ss(Math.sin(t * (0.5 + f.glide * 0.2) + b.q * 1.7), f.glide * 2 - 1.15, f.glide * 2 - 0.65);
          I.put(
            [
              P0[0] + (b.x + sway) * k,
              P0[1] + b.y * k * 0.42 + Math.sin(t * 0.7 + b.q) * 0.6,
              P0[2] + (b.z + Math.cos(t * 0.33 + b.q) * 0.35) * k,
              f.size * b.s,
            ],
            [
              yaw,
              Math.atan2(dy, Math.hypot(dx, dz)) * 0.8 + g * 0.08,
              clamp(turn * 5, -0.8, 0.8) + Math.sin(t * 0.9 + b.q) * 0.06,
              t * (f.size > 1.8 ? 6 : 11) * b.s + b.q,
            ],
            [g * 0.9 + 0.04, 0, f.pl, b.q],
          );
        }
      }
    const cx = car ? car.x : 1e9;
    const cz = car ? car.z : 1e9;
    const cv = car ? Math.abs(car.v || 0) : 0;
    for (const s of this.sites) {
      const d = Math.hypot(s.x - cx, s.z - cz);
      const e = Math.hypot(s.x - p.x, s.z - p.z);
      if (s.st === 0 && d < 9 + Math.min(16, cv * 0.75) && cv > 0.6) {
        s.st = 1;
        s.t = 0;
      }
      if (s.st === 1) {
        s.t += dt;
        if (s.t > 9) s.st = 2;
      }
      if (s.st === 2 && d > 110 && e > 90) s.st = 0;
      if (s.st === 2 || e > 130 || (day < 0.5 && s.st === 0)) continue;
      for (const b of s.b) {
        const x = s.x + b.x;
        const z = s.z + b.z;
        const u = s.st ? s.t - b.d : 0;
        if (u <= 0) {
          const h = Math.sin(t * 0.7 + b.q);
          const peck = Math.max(0, Math.sin(t * 5 + b.q * 3)) * ss(Math.sin(t * 0.55 + b.q), 0.1, 0.5);
          const hop = ss(Math.sin(t * 0.31 + b.q * 2), 0.86, 0.97);
          const a = b.a + Math.floor((t + b.q) / 3.1) * 1.3;
          const y = W.terrain.height(x, z);
          I.put(
            [x + Math.cos(b.q) * h * 0.2, y + 0.17 * b.s + Math.abs(Math.sin(t * 9)) * hop * 0.05, z + h * 0.2, b.s],
            [a, 0.34 - peck * 0.85, 0, 0],
            [0, 1, s.pl, b.q],
          );
          continue;
        }
        const a = Math.atan2(s.out[1], s.out[0]) + b.u + Math.sin(u * 0.9 + b.q) * 0.35;
        const v = 3 + Math.min(u, 2.4) * 3.2;
        const q = u * v * 0.75;
        const X = x + Math.cos(a) * q;
        const Z = z + Math.sin(a) * q;
        const y0 = W.terrain.height(x, z);
        const y = Math.max(
          y0 + 0.1 + b.up * u * (1 - Math.exp(-u * 2.2)) + Math.sin(u * 3 + b.q) * 0.15 * Math.min(1, u),
          W.terrain.height(X, Z) + 0.6 * Math.min(1, u),
        );
        I.put(
          [X, y, Z, b.s],
          [a, 0.5 * Math.exp(-u * 0.6), Math.sin(u * 2 + b.q) * 0.3, u * 27 + b.q],
          [Math.min(1, u * 6) * (0.75 + 0.35 * Math.sin(u * 2.4 + b.q)), Math.max(0, 1 - u * 9), s.pl, b.q],
        );
      }
    }
    I.end();
  }
}
const P0 = [0, 0, 0];
const P1 = [0, 0, 0];
const P2 = [0, 0, 0];

// ------------------------------------------------------------------ on the lake: ducks, sail boats, wakes, a jetty

function duckGeo(drake) {
  const m = new Mesher();
  const body = ball(0.16, 16, 12);
  const B = body.attributes.position;
  for (let i = 0; i < B.count; i++) {
    let x = B.getX(i) / 0.16;
    let y = B.getY(i) / 0.16;
    let z = B.getZ(i) / 0.16;
    const t = x * 0.5 + 0.5;
    B.setXYZ(
      i,
      x * 0.225,
      y * (y > 0 ? 0.088 : 0.07) + 0.1 * Math.pow(Math.max(0, -x - 0.45), 1.6) + (x > 0.3 ? (x - 0.3) * 0.02 : 0),
      z * 0.108 * (0.72 + 0.4 * t),
    );
  }
  body.computeVertexNormals();
  m.add(body, [0, 0.045, 0], (x, y, z) => {
    const wing = Math.abs(z) > 0.045 && y > 0 && x < 0.1 && x > -0.17;
    return drake
      ? x > 0.11
        ? lin(0x4a2c1c)
        : x < -0.17
          ? lin(0x15171a)
          : wing
            ? lin(0x8f8878)
            : lin(0xb9b6ac)
      : wing
        ? lin(0x5b452f)
        : lin(0x8a6c4a).map((c) => c * (0.8 + 0.4 * noise(x * 60, z * 60)));
  });
  m.add(
    tube(
      [
        [0.14, 0.07, 0],
        [0.185, 0.13, 0],
        [0.19, 0.19, 0],
      ],
      0.034,
      6,
      8,
    ),
    [0, 0, 0],
    (x, y) => (drake ? (y < 0.125 ? lin(0xe6e2d8) : lin(0x17392c)) : lin(0x8a6c4a)),
    [1, 0, 0.3, 0],
  );
  const h = ball(0.047, 12, 9);
  m.add(h, [0.202, 0.208, 0, 0, 0, 0, [1.22, 0.96, 0.9]], drake ? 0x1a4233 : 0x7d6042, [1, 0, 0.5, 0]);
  m.add(
    rbox(0.07, 0.016, 0.036, 0.007, 2),
    [0.278, 0.196, 0, 0, 0, -0.14],
    drake ? 0xb9a23a : 0x9a6a34,
    [1, 0, 0.4, 0],
  );
  for (const s of [-1, 1]) m.add(ball(0.006, 6, 5), [0.226, 0.222, s * 0.036], 0x050505, [1, 0, 1, 0]);
  return m.geo();
}
function boatGeo() {
  const m = new Mesher();
  const L = 5.6;
  const hw = (t) =>
    0.92 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, 0.13 + t * 0.87))), 0.62) * (t > 0.985 ? 0.35 : 1);
  const sheer = (t) => 0.56 + 0.34 * Math.pow(Math.abs(t - 0.42) * 1.72, 2.2);
  const keel = (t) =>
    -0.26 + 0.55 * Math.pow(Math.max(0, t - 0.72) / 0.28, 2.2) + 0.16 * Math.pow(Math.max(0, 0.18 - t) / 0.18, 2);
  const X = (t) => (t - 0.47) * L;
  const plank = (v) => {
    const k = Math.floor(v * 6.99);
    const a = [0x8a5a32, 0x7c4f2b, 0x935f36, 0x80532d, 0x8b5a31, 0x774a28, 0x8e5d34][k];
    const f = v * 6.99 - k;
    return lin(a).map((c) => c * (f < 0.1 ? 0.45 : 0.9 + 0.2 * f));
  };
  for (const s of [-1, 1])
    for (const inn of [0, 1]) {
      const g = new THREE.PlaneGeometry(1, 1, 30, 28);
      const P = g.attributes.position;
      const C = [];
      for (let i = 0; i < P.count; i++) {
        const t = P.getX(i) + 0.5;
        const v = P.getY(i) + 0.5;
        const w = hw(t) - inn * 0.045;
        const k = keel(t) + inn * 0.05;
        const a = (v * Math.PI) / 2;
        const lap = inn ? 0 : 0.014 * (1 - ((v * 6.99) % 1));
        P.setXYZ(
          i,
          X(t) + (t > 0.8 ? (v - 0.5) * 0.35 * (t - 0.8) * 5 : 0),
          lerp(k, sheer(t), 1 - Math.cos(a * 0.98)),
          s * (w * Math.pow(Math.sin(a), 0.72) + lap),
        );
        C.push(v);
      }
      if (s > 0 !== !!inn) {
        const ix = g.index.array;
        for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
      }
      g.computeVertexNormals();
      let j = 0;
      m.add(
        g,
        [0, 0, 0],
        () => {
          const v = C[j++ % C.length];
          return v > 0.93 && !inn ? lin(0xe4dcc6) : inn ? plank(v).map((c) => c * 0.8) : plank(v);
        },
        [0, 0, inn ? 0.15 : 0.55, 0],
      );
    }
  for (const s of [-1, 1]) {
    const pts = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      return [X(t) + (t > 0.8 ? 0.17 * (t - 0.8) * 5 : 0), sheer(t) + 0.012, s * hw(t)];
    });
    m.add(tube(pts, 0.036, 40, 6), [0, 0, 0], 0x5c351b, [0, 0, 0.6, 0]);
  }
  m.add(rbox(3.7, 0.04, 1.3, 0.01), [-0.35, 0.08, 0], (x, y, z) =>
    lin(0x9a7348).map((c) => c * (Math.abs((z * 7.5) % 1) < 0.1 ? 0.5 : 0.95)),
  );
  for (const x of [-1.75, -0.45, 0.95])
    m.add(rbox(0.32, 0.05, 1.62 * (x > 0.5 ? 0.88 : 1), 0.015), [x, 0.42, 0], 0xa2784c, [0, 0, 0.4, 0]);
  m.add(rbox(0.05, 0.62, 0.86, 0.02), [X(0) + 0.02, 0.33, 0], 0x7a4c29, [0, 0, 0.5, 0]);
  m.add(rbox(0.36, 0.86, 0.05, 0.02), [X(0) - 0.18, 0.14, 0], 0x5c351b, [0, 0, 0.5, 0]);
  m.bar([X(0) - 0.15, 0.66, 0], [X(0) + 0.85, 0.8, 0.05], 0.022, 0xa2784c);
  const mx = 0.72;
  m.add(cyl(0.062, 0.036, 5.7, 12), [mx, 0.05, 0], 0xb98a54, [0, 0, 0.6, 0]);
  m.bar([mx - 0.05, 1.05, 0], [mx - 2.75, 1.13, 0.42], 0.036, 0xa9793f, [0, 0, 0.6, 0]);
  m.bar([mx, 4.0, 0], [mx - 1.72, 6.25, 0.3], 0.028, 0xa9793f, [0, 0, 0.5, 0]);
  for (const s of [-1, 1]) m.bar([mx, 5.1, 0], [mx - 0.25, sheer(0.55), s * 0.88], 0.007, 0x2a241c);
  m.bar([mx, 5.3, 0], [X(1) + 0.12, sheer(1), 0], 0.007, 0x2a241c);
  m.bar([mx - 2.7, 1.12, 0.41], [X(0.05), 0.62, 0.1], 0.008, 0xcbbd9a);
  // sails: four-sided gaff main and a jib, both filled by the wind; seams and two faded bands dyed into the cloth
  const cloth = (u, v) => {
    const seam = Math.abs((u * 7) % 1) < 0.07 ? 0.84 : 1;
    const band = (v > 0.2 && v < 0.27) || (v > 0.3 && v < 0.325);
    return (band ? [0.36, 0.1, 0.055] : [0.8, 0.7, 0.52]).map((c) => c * seam);
  };
  const sail = (A, B, C, D, belly) => {
    let uv = [];
    const g = new THREE.PlaneGeometry(1, 1, 14, 14);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const u = P.getX(i) + 0.5;
      const v = P.getY(i) + 0.5;
      const q = [0, 1, 2].map((k) => lerp(lerp(A[k], B[k], u), lerp(D[k], C[k], u), v));
      const f = Math.sin(Math.PI * Math.pow(u, 0.75)) * Math.sin(Math.PI * (0.12 + v * 0.8)) * belly;
      P.setXYZ(i, q[0], q[1] - Math.sin(Math.PI * u) * 0.05 * (1 - v), q[2] + f);
      uv.push([u, v]);
    }
    g.computeVertexNormals();
    let j = 0;
    m.add(g, [0, 0, 0], () => cloth(...uv[j++ % uv.length]), [0, 0.75, 0, 0]);
  };
  sail([mx - 0.09, 1.12, 0], [mx - 2.68, 1.2, 0.41], [mx - 1.7, 6.16, 0.3], [mx - 0.07, 4.05, 0], 0.52);
  sail([X(1) + 0.05, 0.98, 0], [mx + 0.25, 1.0, 0.5], [mx + 0.03, 4.75, 0.03], [mx + 0.1, 4.85, 0], 0.3);
  m.add(cyl(0.05, 0.05, 0.14, 10), [X(0) + 0.18, 1.02, 0], 0xffb35c, [0, 0, 0, 1]);
  m.add(cyl(0.065, 0.02, 0.06, 10), [X(0) + 0.18, 1.16, 0], 0x3a2a18);
  m.bar([X(0) + 0.12, 0.6, 0], [X(0) + 0.12, 1.26, 0], 0.012, 0x3a2a18);
  return m.geo();
}
const WAKE = {
  v: /* glsl */ `
    attribute vec4 iA, iB;
    varying vec3 vWPos;
    varying vec2 vU;
    varying vec2 vS;
    void main() {
      vec2 p = vec2( position.x * iB.x, position.y * iB.y );
      float c = cos( iA.w ), s = sin( iA.w );
      p = mat2( c, s, -s, c ) * p;
      vWPos = vec3( iA.x + p.x, .035, iA.z + p.y );
      vU = position.xy;
      vS = iB.zw;
      gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    }
  `,
  f: /* glsl */ `
    varying vec3 vWPos;
    varying vec2 vU, vS;
    void main() {
      float x = -vU.x, y = abs( vU.y ), n = texture2D( uNoise, vWPos.xz * .35 + uTime * .02 ).g,
          n2 = texture2D( uNoise, vWPos.xz * .11 - uTime * .015 ).r;
      float arm = x * .92 + .03, w = .05 + .06 * x, r = exp( -pow( abs( y - arm ) / w, 2. ) ),
          rip = .5 + .5 * sin( ( x * 26. - y * 17. ) - uTime * 2. + n2 * 5. );
      float mid = smoothstep( arm, arm * .2, y ) * ( .25 + .45 * smoothstep( .45, .8, n ) ) * exp( -x * 3. );
      float a = ( r * ( .30 + .70 * rip ) * ( .5 + n ) + mid ) * smoothstep( 0., .05, x ) * smoothstep( 1., .35, x )
          * smoothstep( 1., .85, y ) * vS.x;
      a = clamp( a, 0., 1. ) * .42;
      vec3 L = skyIrradiance( vec3( 0., 1., 0. ) ) * .20 + uSunCol * max( uSunDir.y, 0. ) * .16
          * sunShadow( vWPos, vec3( 0., 1., 0. ) ) + skyReflect( normalize( reflect( vWPos - cameraPosition,
          vec3( .1, 1., .1 ) ) ), .3 ) * .35 + lampLight( vWPos, vec3( 0., 1., 0. ), .5 ) * .15;
      gl_FragColor = vec4( applyFog( L, vWPos ), a );
    }
  `,
};
class Lake {
  constructor(W, root) {
    this.W = W;
    const T = W.terrain;
    const r = (this.r = rng(1212));
    const lo = W.q.name === 'low';
    this.t = r() * 50;
    this.sway = '';
    this.duck = [
      model(W, root, duckGeo(true), 10, { pivot: [0.15, 0.09, 0], to: 0 }),
      model(W, root, duckGeo(false), 14, { pivot: [0.15, 0.09, 0], to: 0 }),
    ];
    this.boat = model(W, root, boatGeo(), 3, { two: true, to: 2 });
    const wm = shader(WAKE.v, WAKE.f, {}, { transparent: true, depthWrite: false });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 0.02, -1, 0, 0.02, 1, 0, -1, 1, 0], 3));
    wg.setIndex([0, 2, 1, 0, 3, 2]);
    this.wake = instanced(wg, wm, 24, ['iA', 'iB'], { order: 21 });
    root.add(this.wake.mesh);
    // jetty: found by walking from the meadow below the chess lawn out into the water
    const jx = -76;
    let jn = -128;
    while (T.height(jx, -jn) > 0.3 && jn < -70) jn += 0.5;
    this.j = [jx, jn];
    const B = new Builder(W.kit);
    const y = 0.62;
    const len = 15.5;
    const w = 1.9;
    const base = jn - 3.4;
    B.push(jx, 0, -base, 0);
    for (let i = 0; i * 0.235 < len; i++) {
      const j = r();
      B.add(
        'greyV',
        rbox(w + (j - 0.5) * 0.14, 0.048, 0.205, 0.012),
        [(r() - 0.5) * 0.05, y + (r() - 0.5) * 0.01, -i * 0.235, (r() - 0.5) * 0.022, (r() - 0.5) * 0.012],
        lin(0xffffff, 0.62 + j * 0.4),
      );
    }
    for (const s of [-1, 1])
      B.beam('grey', [s * 0.72, y - 0.09, 0.1], [s * 0.72, y - 0.09, -len + 0.1], 0.09, 0.13, lin(0xb9ab97));
    for (let i = 0; i < 6; i++)
      for (const s of [-1, 1]) {
        const z = -1.2 - i * 2.75;
        const h = T.height(jx + s, -base + z) - 0.5;
        const top = i === 5 || (i === 3 && s > 0) ? 1.35 : i % 2 ? 0.98 : 0.74;
        B.add('grey', cyl(0.095, 0.082, top - h, 12, 0.02), [s * 0.99, h, z, 0, 0, (r() - 0.5) * 0.04], lin(0xa8998a));
        if (top > 1)
          for (let q = 0; q < 3; q++)
            B.add(
              'matte',
              torus(0.105, 0.014, 18, 6),
              [s * 0.99, 0.9 + q * 0.03, z, 0, Math.PI / 2 + 0.05],
              lin(0xb99c6a),
            );
      }
    B.add('matte', torus(0.17, 0.02, 22, 6), [0.45, y + 0.045, -len + 2.1, 0, Math.PI / 2], lin(0xb99c6a));
    B.add('matte', torus(0.13, 0.02, 20, 6), [0.45, y + 0.075, -len + 2.1, 0, Math.PI / 2], lin(0xc8ac7a));
    B.pop();
    const o = new THREE.Group();
    root.add(o);
    B.build(o, { to: 1 });
    this.jetty = o;
    W.env.wall(jx, -base, jx, -base - len, 0.95);
    CLEAR.push([jx, jn - 4, 4, 3]);
    this.post = [jx + 1, 0.95, -base - 1.2 - 3 * 2.75];
    this.end = [jx, -base - len];
    {
      const g = new THREE.BufferGeometry().setAttribute(
        'position',
        new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3),
      );
      g.dispose();
    }
    this.boats = [
      { c: [-86, 22], R: [78, 34], v: 0.021, a: 0.6 },
      { c: [66, 34], R: [72, 40], v: -0.018, a: 3.4 },
      { moor: true },
    ].map((b, i) => ({ ...b, i, q: r() * 9, halo: W.lifeHalos.add(0, -50, 0, 0.55, [1, 0.62, 0.26], 0), light: null }));
    for (const b of this.boats) {
      b.light = { p: new THREE.Vector3(0, -50, 0), r: 9, c: [1, 0.62, 0.28], k: 0.55, day: 0 };
      W.lightList.push(b.light);
    }
    // duck families: each keeps to a quiet patch near a shore
    this.fam = [];
    for (const [x, n, m] of [
      [-150, -88, 6],
      [-34, -86, 5],
      [214, 28, 4],
      [30, 146, 5],
    ]) {
      for (let k = 0; k < 60; k++) {
        const a = r() * TAU;
        const d = k * 0.7;
        const X = x + Math.cos(a) * d;
        const N = n + Math.sin(a) * d;
        if (
          T.height(X, -N) < -0.8 &&
          T.height(X + 7, -N) < -0.3 &&
          T.height(X - 7, -N) < -0.3 &&
          T.height(X, -N + 7) < -0.3 &&
          T.height(X, -N - 7) < -0.3
        ) {
          this.fam.push({
            x: X,
            z: -N,
            b: Array.from({ length: m }, (_, i) => ({
              q: r() * 99,
              k: i === 0 || i === 3 ? 0 : 1,
              lag: i * 1.15 + r() * 0.5,
              o: (r() - 0.5) * 1.5,
              s: 0.95 + r() * 0.2,
            })),
            v: 0.075 + r() * 0.03,
            R: 5 + r() * 1.6,
            a: r() * 9,
          });
          break;
        }
      }
    }
  }
  update(dt) {
    const W = this.W;
    const p = W.cam.position;
    const t = (this.t += dt);
    const wk = this.wake;
    const D = this.duck;
    const B = this.boat;
    wk.begin();
    D[0].begin();
    D[1].begin();
    B.begin();
    for (const f of this.fam) {
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      if (d > 170 || !seen(f.x, 0, f.z, 9)) continue;
      for (const b of f.b) {
        const P = (s) => {
          const a = f.a + s * f.v;
          return [
            f.x + Math.cos(a) * f.R + Math.sin(a * 2.7) * 1.3,
            f.z + Math.sin(a) * f.R * 0.8 + Math.cos(a * 1.9) * 1.3,
          ];
        };
        const s = t - b.lag * 2.6;
        const [x0, z0] = P(s);
        const [x1, z1] = P(s + 0.5);
        const yaw = Math.atan2(z1 - z0, x1 - x0) + Math.sin(t * 0.5 + b.q) * 0.12;
        const dab = ss(Math.sin(t * 0.23 + b.q * 2), 0.9, 0.98);
        const x = x0 - Math.sin(yaw) * b.o;
        const z = z0 + Math.cos(yaw) * b.o;
        D[b.k].put(
          [x, -0.018 + Math.sin(t * 1.6 + b.q) * 0.008, z, b.s * 1.12],
          [
            yaw,
            -dab * 1.25 + Math.sin(t * 1.3 + b.q) * 0.02,
            Math.sin(t * 1.9 + b.q) * 0.05,
            Math.sin(t * 0.8 + b.q) * 0.16 - 0.05,
          ],
          WHITE,
        );
        if (d < 90)
          wk.put([x + Math.cos(yaw) * 0.18, 0, z + Math.sin(yaw) * 0.18, yaw], [1.9, 0.75, 0.42 * (1 - dab), 0]);
      }
    }
    const wd = Math.atan2(U.uWind.value.y, U.uWind.value.x);
    for (const b of this.boats) {
      let x;
      let z;
      let yaw;
      let v = 1;
      let roll;
      if (b.moor) {
        x = this.end[0] + 2.35 + Math.sin(t * 0.21) * 0.08;
        z = this.end[1] + 4.2;
        yaw = -Math.PI / 2 + 0.05 + Math.sin(t * 0.17) * 0.03;
        v = 0;
        roll = Math.sin(t * 0.9) * 0.03;
      } else {
        const P = (s) => {
          const a = b.a + s * b.v;
          return [b.c[0] + Math.cos(a) * b.R[0], -b.c[1] + Math.sin(a) * b.R[1] + Math.sin(a * 3) * 4];
        };
        const q = P(t);
        const o = P(t + 1);
        x = q[0];
        z = q[1];
        yaw = Math.atan2(o[1] - z, o[0] - x);
        roll = 0.1 * Math.sin(wd - yaw) + Math.sin(t * 0.8 + b.q) * 0.035;
      }
      const pitch = Math.sin(t * 1.05 + b.q) * 0.018;
      const y = Math.sin(t * 0.9 + b.q) * 0.025 - 0.02;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const lx = x - c * 2.45;
      const lz = z - s * 2.45;
      b.light.p.set(lx, 1.15, lz);
      W.lifeHalos.set(b.halo, lx, 1.1, lz, 0.55);
      if (!seen(x, 3, z, 8)) continue;
      B.put([x, y, z, 1], [yaw, pitch, roll, 0], [1, 1, 1, b.q]);
      if (v) wk.put([x + c * 2.5, 0, z + s * 2.5, yaw], [15, 4.6, 0.8, 0]);
    }
    D[0].end();
    D[1].end();
    B.end();
    wk.end();
  }
}

// ------------------------------------------------------------------ 5. hot-air balloons

/**
 * Five printed cloths, one square each: waves of tie-dye and block-printed rows, all drawn here. Top of the picture =
 * crown.
 */
function clothTex() {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = S * 5;
  cv.height = S;
  const c = cv.getContext('2d');
  const at = (i, bg, f) => {
    c.save();
    c.beginPath();
    c.rect(i * S, 0, S, S);
    c.clip();
    c.translate(i * S, 0);
    c.fillStyle = bg;
    c.fillRect(0, 0, S, S);
    f();
    c.restore();
  };
  const band = (y, h, col) => {
    c.fillStyle = col;
    c.fillRect(0, y, S, h);
  };
  const wave = (y, amp, per, w, col, slope = 0) => {
    c.strokeStyle = col;
    c.lineWidth = w;
    c.lineJoin = 'round';
    c.beginPath();
    for (let x = -40; x <= S + 40; x += 8) {
      const q = (x / S) * per;
      const t = Math.abs((q - Math.floor(q)) * 2 - 1) * 2 - 1;
      const v = y + t * amp * 0.8 + Math.sin(q * TAU) * amp * 0.2 + (x / S) * slope;
      x < 0 ? c.moveTo(x, v) : c.lineTo(x, v);
    }
    c.stroke();
  };
  const petal = (x, y, a, l, w, col) => {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.fillStyle = col;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(w, -l * 0.55, 0, -l);
    c.quadraticCurveTo(-w, -l * 0.55, 0, 0);
    c.fill();
    c.restore();
  };
  const dot = (x, y, r, col) => {
    c.fillStyle = col;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  };
  const buti = (x, y, s, A1, B1) => {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    for (const a of [-0.95, -0.48, 0, 0.48, 0.95]) petal(0, 6, a, 44 - Math.abs(a) * 10, 12, A1);
    petal(0, 34, Math.PI * 0.62, 22, 8, B1);
    petal(0, 34, -Math.PI * 0.62, 22, 8, B1);
    c.fillStyle = B1;
    c.fillRect(-2, 6, 4, 38);
    dot(0, 6, 6, B1);
    c.restore();
  };
  const row = (n, y, f) => {
    for (let i = 0; i < n; i++) f(((i + 0.5) * S) / n, y, i);
  };
  const leaves = (y, n, col, h = 26) =>
    row(n, y, (x) => {
      petal(x - 9, y, 0.9, h, 9, col);
      petal(x + 9, y, -0.9, h, 9, col);
    });
  at(0, '#f0e4c8', () => {
    const K = ['#1d3f72', '#e0a02c', '#1d3f72', '#c4512c', '#2f6ea0'];
    for (let i = 0; i < 26; i++) wave(-60 + i * 46, 34, 3, 19, K[i % 5]);
    band(880, 144, '#1d3f72');
    row(12, 930, (x, y) => dot(x, y, 14, '#f0e4c8'));
    band(966, 10, '#e0a02c');
  });
  at(1, '#9c2f28', () => {
    for (let j = 0; j < 7; j++)
      row(4, 150 + j * 104, (x, y) => buti(x + (j % 2 ? 128 : 0) - 64, y, 1.25, '#f2e2c0', '#e6a93a'));
    band(0, 80, '#4a1a22');
    band(80, 10, '#e6a93a');
    band(846, 14, '#e6a93a');
    band(860, 164, '#4a1a22');
    leaves(950, 14, '#e8c98c', 46);
  });
  at(2, '#17766e', () => {
    for (let i = 0; i < 5; i++) {
      wave(210 + i * 128, 62, 2, 54, i % 2 ? '#f3dcae' : '#e8734a');
      wave(262 + i * 128, 62, 2, 8, '#0d4a4a');
    }
    band(0, 110, '#f3dcae');
    row(8, 62, (x, y) => dot(x, y, 18, '#e8734a'));
    band(110, 9, '#0d4a4a');
    band(900, 124, '#0d4a4a');
    wave(960, 18, 8, 10, '#f3dcae');
  });
  at(3, '#e2871f', () => {
    const g = c.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, '#f0b43a');
    g.addColorStop(0.5, '#dd6a2c');
    g.addColorStop(1, '#a02a5a');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    for (let i = -4; i < 24; i++) wave(i * 62, 20, 4, 11, i % 3 ? '#fff0cf' : '#7a1f4e', 248);
  });
  at(4, '#f4ead2', () => {
    band(0, 170, '#24513c');
    leaves(130, 10, '#e9b64a', 60);
    band(170, 12, '#e9b64a');
    band(690, 12, '#e9b64a');
    band(702, 322, '#24513c');
    for (let j = 0; j < 3; j++)
      row(6, 772 + j * 88, (x, y) => buti(x + (j % 2 ? 85 : 0) - 42, y, 0.86, '#f4ead2', '#e9b64a'));
    c.fillStyle = '#b0402c';
    c.font = `800 210px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.save();
    c.translate(S / 2, 470);
    c.scale(1.12, 1.22);
    c.fillText('HELLO', 0, 0);
    c.restore();
  });
  const t = spent(new THREE.CanvasTexture(small(cv)));
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}
const GORES = 24;
function envelopeGeo(seg, rings) {
  // sphere on a tapering cone; every gore bulges between its load tapes
  const p = [];
  const n = [];
  const u = [];
  const ix = [];
  const R = 9.2;
  const prof = (t) => {
    const a = t * 2.3;
    if (a < 1.95) return [Math.sin(a) * R, Math.cos(a) * R * 0.98];
    const k = (a - 1.95) / 0.35;
    const s = Math.sin(1.95) * R;
    const c0 = Math.cos(1.95) * R * 0.98;
    return [lerp(s, 1.75, Math.pow(k, 0.92)), c0 - k * 7.4];
  };
  const N = GORES * seg;
  const f = (i, j) => {
    const t = j / rings;
    const [r, y] = prof(t);
    const g = (i / seg) % 1;
    const b = 1 + 0.03 * Math.sin(Math.PI * g) * ss(t, 0.02, 0.3) - 0.004;
    const a = (i / N) * TAU;
    return [Math.cos(a) * r * b, y, Math.sin(a) * r * b];
  };
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= N; i++) {
      const q = f(i, j);
      const h = 0.02;
      const a = f(i + h, j);
      const b = f(i - h, j);
      const c = f(i, Math.min(rings, j + h));
      const d = f(i, Math.max(0, j - h));
      const m = nrm(cross(sub(a, b), sub(c, d)));
      const s = m[0] * q[0] + m[2] * q[2] + m[1] * (q[1] + 2) < 0 ? -1 : 1;
      p.push(...q);
      n.push(...(j ? m.map((v) => v * s) : [0, 1, 0]));
      u.push(i / N, j / rings);
    }
  for (let j = 0; j < rings; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + N + 1;
      ix.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setIndex(ix);
  return g;
}
const ENVV = /* glsl */ `
  attribute vec4 iA, iB;
  varying vec3 vWPos, vN, vO;
  varying vec2 vU;
  varying vec4 vI;
  void main() {
    vec3 P = position, N = normal;
    float br = sin( uTime * .9 + iB.x * 9. + P.y * .4 ) * .035 * smoothstep( 2., -7., P.y );
    P.xz *= 1. + br;
    float c = cos( iA.w ), s = sin( iA.w );
    mat2 R = mat2( c, s, -s, c );
    P.xz = R * P.xz;
    N.xz = R * N.xz;
    vO = P;
    vWPos = iA.xyz + P;
    vN = N;
    vU = uv;
    vI = iB;
    gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    ${DEPTHZ}
  }
`;
const ENVF =
  LIT +
  /* glsl */ `
    varying vec3 vWPos, vN, vO;
    varying vec2 vU;
    varying vec4 vI;
    uniform sampler2D uC;
    uniform float uGlow;
    #ifdef DEPTH
    void main() { gl_FragColor = vec4( 1. ); }
    #else
    void main() {
      float x = ( 1. - vU.x ) * vI.z, k = fract( x );
      vec2 uv = vec2( ( vI.y + clamp( k, .001, .999 ) ) / 5., 1. - vU.y ),
          dx = vec2( -dFdx( vU.x ), -dFdx( vU.y ) ) * vec2( vI.z / 5., 1. ),
          dy = vec2( -dFdy( vU.x ), -dFdy( vU.y ) ) * vec2( vI.z / 5., 1. );
      vec3 alb = textureGrad( uC, uv, dx, dy ).rgb * .86;
      float g = fract( vU.x * ${GORES}. ), e = min( g, 1. - g ), aa = fwidth( vU.x * ${GORES}. );
      alb *= mix( 1., .55, smoothstep( .030 + aa, .012, e ) * smoothstep( .5, .1, aa ) );
      float hs = abs( fract( vU.y * 15. ) - .5 );
      alb *= mix( 1., .84, smoothstep( .46, .49, hs ) );
      vec3 N = normalize( vN );
      bool in_ = !gl_FrontFacing;
      if ( in_ ) N = -N;
      float cr = texture2D( uNoise, vec2( vU.x * 9., vU.y * 2.4 ) ).g - .5;
      N = normalize( N + vec3( 0., cr * .22, 0. ) + cr * .12 * vec3( N.z, 0., -N.x ) );
      vec3 c = lit( alb, N, vWPos, .55, .42 );
      if ( in_ ) c *= .55;
      // the burner lights the cloth from inside: brightest low down, spreading up into the crown
      float d = length( vO - vec3( 0., -9.4, 0. ) ), f = vI.w;
      c += alb * vec3( 1., .56, .20 ) * uGlow * ( .30 + f ) * ( 4.6 / ( 1. + d * d * .026 ) + .34 )
          * mix( .035, 1., uNight ) * ( in_ ? 1.7 : 1. );
      gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
    }
    #endif
  `;
function basketGeo() {
  const m = new Mesher();
  const wick = (x, y, z) => {
    const a = Math.abs(x) > Math.abs(z) ? z : x;
    return lin(0x9a6a38).map((c) => c * ((Math.floor(a * 14) + Math.floor(y * 16)) & 1 ? 0.62 : 1.05));
  };
  const side = rbox(1.55, 1.12, 0.09, 0.03, 1, null, [22, 18, 1]);
  for (let i = 0; i < 4; i++)
    m.add(
      side,
      [Math.sin((i * Math.PI) / 2) * 0.73, 0.56, Math.cos((i * Math.PI) / 2) * 0.73, (i * Math.PI) / 2],
      (x, y) => wick(x, y + 9, 0),
    );
  m.add(rbox(1.5, 0.08, 1.5, 0.03), [0, 0.04, 0], 0x5a3a1e);
  for (let i = 0; i < 4; i++)
    m.add(
      rbox(1.66, 0.12, 0.15, 0.055, 2),
      [Math.sin((i * Math.PI) / 2) * 0.73, 1.14, Math.cos((i * Math.PI) / 2) * 0.73, (i * Math.PI) / 2],
      0x54301a,
      [0, 0, 0.4, 0],
    );
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      m.bar([x * 0.7, 1.1, z * 0.7], [x * 0.42, 2.5, z * 0.42], 0.03, 0x6b4526);
      for (const k of [-0.22, 0.22]) {
        const a = Math.atan2(z, x) + k;
        m.bar([x * 0.44, 2.5, z * 0.44], [Math.cos(a) * 1.78, 4.35, Math.sin(a) * 1.78], 0.011, 0x24201c);
      }
    }
  m.add(torus(0.6, 0.028, 24, 6), [0, 2.5, 0, 0, Math.PI / 2], 0x77797c, [0, 0, 0.8, 0]);
  for (const s of [-1, 1]) {
    m.add(cyl(0.12, 0.15, 0.32, 12), [s * 0.19, 2.42, 0], 0x9a9da0, [0, 0, 0.9, 0]);
    m.add(cyl(0.15, 0.15, 0.82, 12, 0.05), [s * 0.5, 0.1, 0.46], 0x8b9094, [0, 0, 0.8, 0]);
  }
  for (const [x, z, c, h] of [
    [-0.28, 0.16, 0x2f5d7a, 0],
    [0.3, -0.22, 0xb6502e, 0.07],
  ]) {
    m.add(rbox(0.4, 0.66, 0.25, 0.11, 3), [x, 1.2 - h, z, x], c);
    m.add(ball(0.115, 12, 10), [x, 1.67 - h, z], 0x8a5a3c);
    m.add(ball(0.125, 12, 8), [x, 1.71 - h, z, 0, 0, 0, [1, 0.8, 1]], 0x1a1412);
    m.bar([x + 0.2, 1.45 - h, z], [x + 0.34, 1.2, z + 0.4 * Math.sign(z)], 0.045, c);
  }
  return m.geo();
}
class Balloons {
  constructor(W, root) {
    this.W = W;
    const lo = W.q.name === 'low';
    const mat = shader(ENVV, ENVF, { uC: { value: clothTex() } }, { side: THREE.DoubleSide });
    this.env = instanced(envelopeGeo(lo ? 2 : 4, lo ? 20 : 34), mat, 5, ['iA', 'iB'], { reflect: true });
    W.shadows.add(this.env.mesh, { material: depthOf(mat), from: 2, to: 2 });
    root.add(this.env.mesh);
    this.bas = model(W, root, basketGeo(), 5, { two: true, to: 0, cast: false });
    this.t = 40;
    this.b = [
      { x: -150, n: 40, y: 92, k: 0, rep: 6 },
      { x: 60, n: 120, y: 128, k: 4, rep: 3 },
      { x: 250, n: -40, y: 118, k: 1, rep: 6 },
      { x: -20, n: -120, y: 168, k: 2, rep: 6 },
      { x: -330, n: 190, y: 146, k: 3, rep: 6 },
    ].map((b, i) => ({ ...b, q: i * 2.7 + 1, f: 0, halo: W.lifeHalos.add(0, -50, 0, 1.0, [1, 0.55, 0.18], 0.35) }));
  }
  update(dt) {
    const W = this.W;
    const t = (this.t += dt);
    const E = this.env;
    const B = this.bas;
    E.begin();
    B.begin();
    for (const b of this.b) {
      const x = b.x + Math.sin(t * 0.011 + b.q) * 62 + Math.sin(t * 0.027 + b.q * 2) * 14;
      const z = -b.n + Math.cos(t * 0.009 + b.q * 1.3) * 48;
      const y = b.y + Math.sin(t * 0.037 + b.q) * 7;
      const yaw = b.q + t * 0.018 * (b.k & 1 ? 1 : -1);
      const cyc = (t * 0.21 + b.q) % 1;
      const on = cyc < 0.34 ? 1 : 0;
      b.f += (on - b.f) * Math.min(1, dt * (on ? 9 : 5));
      const f = b.f * (0.86 + 0.14 * Math.sin(t * 31 + b.q) * Math.sin(t * 19));
      W.lifeHalos.set(b.halo, x, y - 10.6, z, b.f > 0.03 ? 0.25 + 0.95 * f : 0.001);
      if (!seen(x, y - 2, z, 15)) continue;
      E.put([x, y, z, yaw], [b.q, b.k, b.rep, f]);
      B.put([x, y - 14.05 - 0.05, z, 1.12], [yaw, 0, 0, 0], WHITE);
    }
    E.end();
    B.end();
  }
}

// ------ 4. butterflies and fireflies: a box of them travels with the camera, placed by the ground maps, all on the GPU

const WRAP = /* glsl */ `
  uniform sampler2D uHt, uMap, uMask;
  vec2 wrapq( vec2 r, float B ) {
    vec2 p = r * B;
    return uEye.xz + mod( p - uEye.xz + B * .5, B ) - B * .5;
  }
  float hAt( vec2 q ) { return textureLod( uHt, ( q + 512.5 ) / 1025., 0. ).r; }
`;
class Insects {
  constructor(W, root) {
    const T = W.terrain;
    const un = { uHt: { value: T.tHeight }, uMap: { value: W.maps.grass }, uMask: { value: W.maps.mask } };
    const r = rng(99);
    const D = W.q.name === 'low' ? 0.5 : 1;
    const rnd = (n) =>
      new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n * 4 }, () => r())), 4);
    const mk = (pos, ix, n, mat, order) => {
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(ix);
      g.setAttribute('rnd', rnd(n));
      g.instanceCount = n;
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = order;
      root.add(m);
      return m;
    };
    const bv = /* glsl */ `
      attribute vec4 rnd;
      varying vec2 vU;
      varying vec3 vWPos, vL;
      varying float vS;
      void main() {
        float t = uTime + rnd.z * 60.;
        vec2 q = wrapq( rnd.xy, 46. );
        float vis = 1. - smoothstep( 15., 22., distance( q, uEye.xz ) );
        vec4 m = textureLod( uMap, ( q + 512. ) / 1024., 0. );
        float pt = textureLod( uNoise, q * .013 + .17, 0. ).r;
        vis *= step( .40, m.r * m.g ) * smoothstep( .44, .52, pt ) * ( 1. - uNight ) * step( .12, uSunDir.y );
        vec2 w = vec2( sin( t * .9 ) + .6 * sin( t * 2.3 + 1. ), cos( t * .7 + 2. ) + .6 * cos( t * 1.9 ) ),
            dw = vec2( cos( t * .9 ) * .9 + 1.38 * cos( t * 2.3 + 1. ),
            -sin( t * .7 + 2. ) * .7 - 1.14 * sin( t * 1.9 ) );
        q += w * 1.1;
        float y = hAt( q ) + .55 + .5 * rnd.w + .22 * sin( t * 3.1 ) + .1 * sin( t * 7.3 );
        vec2 f = normalize( dw + 1e-3 );
        float beat = sin( t * ( 15. + 5. * rnd.w ) + sin( t * 1.3 ) * 3. ), a = .25 + .85 * beat,
            s = .056 * ( .8 + .5 * rnd.z ) * vis;
        vec3 F = vec3( f.x, .25, f.y ), S = vec3( -f.y, 0., f.x );
        vec3 P = F * position.x + ( S * sign( position.z ) * cos( a ) + vec3( 0., 1., 0. ) * sin( a ) )
            * abs( position.z );
        vWPos = vec3( q.x, y, q.y ) + P * s;
        vU = vec2( position.x, abs( position.z ) );
        vS = rnd.w;
        vL = uSunCol * sunShadow( vWPos, vec3( 0., 1., 0. ) ) * ( .35 + .4 * abs( sin( a ) ) ) / PI
            + skyIrradiance( vec3( 0., 1., 0. ) ) / PI;
        gl_Position = vis < .01 ? vec4( 0., 0., 2., 1. ) : projectionMatrix * viewMatrix * vec4( vWPos, 1. );
      }
    `;
    const bf = /* glsl */ `
      varying vec2 vU;
      varying vec3 vWPos, vL;
      varying float vS;
      void main() {
        vec2 p = vU;
        float fore = length( ( p - vec2( .42, .55 ) ) * mat2( .80, -.6, .6, .80 ) * vec2( 1.9, 1.05 ) ),
            hind = length( ( p - vec2( -.38, .42 ) ) * vec2( 1.7, 1.9 ) ), d = min( fore / .62, hind / .62 );
        if ( d > 1. && ! ( p.y < .05 && abs( p.x ) < .5 ) ) discard;
        vec3 c = vS < .3 ? vec3( .88, .86, .78 ) : vS < .55 ? vec3( .90, .55, .06 ) : vS < .78 ? vec3( .20, .36, .82 )
            : vec3( .82, .24, .06 );
        float vein = smoothstep( .70, .92, d );
        c = mix( c, vec3( .035, .025, .02 ), vein * ( vS < .3 ? .45 : 1. ) );
        if ( p.y < .06 ) c = vec3( .03 );
        gl_FragColor = vec4( applyFog( c * vL, vWPos ), 1. );
      }
    `;
    this.fly = mk(
      [-1, 0, 0, 1, 0, 0, 1, 0, 1, -1, 0, 1, -1, 0, -1, 1, 0, -1, 1, 0, -0.001, -1, 0, -0.001],
      [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6],
      Math.round(120 * D),
      shader(WRAP + bv, bf, un, { side: THREE.DoubleSide }),
      3,
    );
    const gv = /* glsl */ `
      attribute vec4 rnd;
      varying vec2 vU;
      varying float vA;
      varying vec3 vWPos;
      void main() {
        float t = uTime * .5 + rnd.z * 90.;
        vec2 q = wrapq( rnd.xy, 76. );
        float d = distance( q, uEye.xz );
        q += vec2( sin( t * .8 ) + .5 * sin( t * 2.1 ), cos( t * .63 ) + .5 * cos( t * 1.7 ) ) * 1.5;
        float h = hAt( q ), rd = textureLod( uMap, ( q + 512. ) / 1024., 0. ).r,
            wood = textureLod( uMask, ( q + 512. ) / 1024., 0. ).r,
            near = max( smoothstep( .10, .40, wood ), smoothstep( 3.4, 1.4, h ) ),
            cl = ( .25 + .75 * smoothstep( .36, .54, textureLod( uNoise, q * .017 + .4, 0. ).r ) );
        float vis = step( rnd.w, near * cl * 1.15 ) * step( .2, max( rd, step( h, 1. ) ) )
            * smoothstep( .25, .8, uNight ) * smoothstep( 38., 28., d );
        float ph = fract( uTime * ( .20 + .12 * rnd.w ) + rnd.z * 7. ),
            b = smoothstep( 0., .10, ph ) * smoothstep( .55, .16, ph );
        vA = vis * b;
        vWPos = vec3( q.x, max( h, 0. ) + .35 + 1.5 * fract( rnd.w * 9. ) + .3 * sin( t * 1.9 ), q.y );
        vec4 v = viewMatrix * vec4( vWPos, 1. );
        float s = max( .15, -v.z * .0060 );
        v.xy += position.xy * s;
        vU = position.xy;
        gl_Position = vA < .004 ? vec4( 0., 0., 2., 1. ) : projectionMatrix * v;
      }
    `;
    const gf = /* glsl */ `
      varying vec2 vU;
      varying float vA;
      varying vec3 vWPos;
      uniform float uGlow;
      void main() {
        float a = max( 0., 1. - length( vU ) );
        gl_FragColor = vec4( vec3( .72, 1., .22 ) * ( a * a * .22 + pow( a, 8. ) * 3.2 ) * vA * uGlow, 1. );
      }
    `;
    this.glow = mk(
      [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
      [0, 1, 2, 0, 2, 3],
      Math.round(900 * D),
      shader(WRAP + gv, gf, un, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      59,
    );
  }
  update() {
    const n = U.uNight.value;
    this.fly.visible = n < 0.6 && U.uSunDir.value.y > 0.12;
    this.glow.visible = n > 0.25;
  }
}

// ----------------------------------------------------- 7. wind turbines on the ridges, a hamlet across the water, cows

function rotorGeo() {
  const m = new Mesher();
  const R = 36;
  for (let k = 0; k < 3; k++) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 10, 16, true);
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const t = P.getY(i) + 0.5;
      const c = t < 0.09 ? lerp(0.85, 1.75, ss(t, 0, 0.09)) : lerp(1.75, 0.28, Math.pow((t - 0.09) / 0.91, 0.8));
      const th = t < 0.09 ? lerp(0.85, 0.42, ss(t, 0, 0.09)) : lerp(0.42, 0.05, (t - 0.09) / 0.91);
      const a = (1 - t) * 0.42;
      const x = P.getX(i) * th;
      const z = P.getZ(i) * c + c * 0.25;
      P.setXYZ(i, x * Math.cos(a) - z * Math.sin(a) + t * t * 1.5, 1.1 + t * R, x * Math.sin(a) + z * Math.cos(a));
    }
    g.applyMatrix4(new THREE.Matrix4().makeRotationX((k * TAU) / 3));
    g.computeVertexNormals();
    m.add(g, [0, 0, 0], (x, y, z) => (Math.hypot(y, z) > 33 ? [0.55, 0.1, 0.06] : [0.8, 0.8, 0.78]), [0, 0, 0.5, 0]);
  }
  m.add(
    turn(
      [
        [0, 0],
        [1.45, 0.1],
        [1.5, 1.5],
        [1.1, 2.7],
        [0, 3.3],
      ],
      20,
    ),
    [-1.2, 0, 0, 0, 0, -Math.PI / 2],
    [0.8, 0.8, 0.78],
    [0, 0, 0.5, 0],
  );
  return m.geo();
}
function towerGeo() {
  const m = new Mesher();
  m.add(cyl(2.3, 1.35, 78, 24, 0.05), [0, -2, 0], [0.8, 0.8, 0.78], [0, 0, 0.4, 0]);
  m.add(rbox(9, 3.3, 3.2, 0.9, 3), [-2.2, 77.4, 0], [0.8, 0.8, 0.78], [0, 0, 0.5, 0]);
  m.add(cyl(2.9, 2.9, 0.8, 24), [0, -1.4, 0], [0.45, 0.44, 0.42]);
  return m.geo();
}
class Turbines {
  constructor(W, root) {
    this.W = W;
    const T = W.terrain;
    const top = (a, d0, d1) => {
      let b = [-1e9];
      for (let d = d0; d <= d1; d += 8) {
        const x = Math.cos(a) * d;
        const n = Math.sin(a) * d;
        const h = T.height(x, -n);
        if (h - d * 0.02 > b[0]) b = [h - d * 0.02, x, n, h];
      }
      return b;
    };
    this.t = [
      [304, 960, 1220],
      [311.5, 960, 1220],
      [318, 900, 1120],
      [238, 900, 1130],
      [245.5, 860, 1130],
      [252, 820, 1080],
    ].map(([a, d0, d1], i) => {
      const [, x, n, h] = top((a * Math.PI) / 180, d0, d1);
      W.lifeHalos.add(x, h + 80.5, -n, 2.6, [1, 0.07, 0.04], 0);
      return { x, z: -n, y: h, w: 0.85 + ((i * 0.37) % 1) * 0.35, q: i * 1.7, yo: (((i * 0.61) % 1) - 0.5) * 0.24 };
    });
    this.tow = model(W, root, towerGeo(), 6, { cast: false, reflect: true });
    this.rot = model(W, root, rotorGeo(), 6, { cast: false, reflect: true, two: true });
  }
  update(dt) {
    const { tow, rot } = this;
    const w = U.uWind.value;
    const yaw = Math.atan2(-w.y, -w.x);
    tow.begin();
    rot.begin();
    for (const o of this.t) {
      o.q += dt * o.w * (0.5 + 0.7 * w.z);
      if (!seen(o.x, o.y + 60, o.z, 80)) continue;
      const a = yaw + o.yo;
      const c = Math.cos(a);
      const s = Math.sin(a);
      tow.put([o.x, o.y, o.z, 1], [a, 0, 0, 0], WHITE);
      rot.put([o.x + c * 3.6, o.y + 77.4, o.z + s * 3.6, 1], [a, 0.05, o.q, 0], WHITE);
    }
    tow.end();
    rot.end();
  }
}

const LANE = (x) => 181 + Math.sin(((x + 34) / 4.2) * 0.27) * 5;
class Hamlet {
  constructor(W, root) {
    this.W = W;
    const T = W.terrain;
    const r = rng(6060);
    const B = new Builder(W.kit);
    const H = (x, n) => T.height(x, -n);
    this.ch = [];
    this.houses = [];
    const walls = [0xd9c39a, 0xe6dccb, 0xc98f6a, 0xb9c4c0, 0xdcb48a, 0xe9e0c8, 0xcfa17c];
    const XS = [-43, -31, -20, -8.5, 4, 25, 36.5, 48.5, 58];
    let k = 0;
    for (const side of [1, -1])
      for (const x0 of XS) {
        if (k >= 17 || (side < 0 && x0 === 4)) {
          continue;
        }
        k++;
        const w = 6.2 + r() * 3.4;
        const d = 4.6 + r() * 1.5;
        const two = r() < 0.42;
        const x = x0 + (r() - 0.5) * 2.6;
        const n = LANE(x) + side * (d / 2 + 3.4 + r() * 4.6);
        const hs = [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ].map(([a, b]) => H(x + (a * w) / 2, n + (b * d) / 2));
        const y0 = Math.min(...hs);
        const y1 = Math.max(...hs);
        if (y0 < 1.4 || T.road(x, -n) < 9) continue;
        const h = two ? 4.9 + r() * 0.4 : 2.7 + r() * 0.35;
        const ry = (side > 0 ? 0 : Math.PI) + (r() - 0.5) * 0.35;
        const wc = lin(walls[(r() * 7) | 0], 2.1);
        const rc = [
          [1.0, 1.25, 1.3],
          [0.8, 1.2, 1.35],
          [1.05, 1.5, 1.6],
          [0.62, 1.0, 1.2],
          [0.85, 1.15, 1.1],
        ][(r() * 5) | 0];
        const base = y1 - y0 + 0.5;
        const rise = d * (0.3 + r() * 0.08);
        const ov = 0.42;
        const L = Math.hypot(d / 2 + ov, rise * (1 + (2 * ov) / d));
        const sl = Math.atan2(rise, d / 2);
        this.houses.push([x, n]);
        CLEAR.push([x, n, 5.5, 3]);
        W.env.solid(x, -n, Math.min(w, d) * 0.62);
        B.push(x, y1 + 0.18, -n, ry);
        B.box('stone', w + 0.24, base, d + 0.24, [0, -base / 2 + 0.05, 0], 0xb8ab98, 0.05);
        B.box(
          'plaster',
          w,
          h,
          d,
          [0, h / 2, 0],
          (X, Y) => wc.map((c) => c * (0.72 + 0.28 * ss(Y, -h / 2, -h / 2 + 1.1))),
          0.05,
        );
        for (const s of [-1, 1])
          B.add(
            'plaster',
            ext(
              [
                [-d / 2, 0],
                [d / 2, 0],
                [0, rise],
              ],
              0.16,
              0,
            ),
            [s * (w / 2 - 0.09), h - 0.01, 0, Math.PI / 2],
            wc,
          );
        for (const s of [-1, 1]) {
          B.push(0, h + rise + 0.1, 0, 0, s * sl);
          B.box('tiles', w + 0.9, 0.12, L, [0, 0, (s * L) / 2], rc, 0.03);
          B.box('planks', w + 0.7, 0.1, 0.1, [0, -0.1, s * (L - 0.08)], 0x7a5a40, 0.01);
          B.pop();
        }
        B.add(
          'tiles',
          cyl(0.13, 0.13, w + 0.94, 8),
          [w / 2 + 0.47, h + rise + 0.1, 0, 0, 0, Math.PI / 2],
          rc.map((c) => c * 0.8),
        );
        const cx = (r() < 0.5 ? -1 : 1) * w * 0.29;
        const cz = d * 0.16;
        const ct = h + rise + 0.75;
        B.box('stone', 0.62, 2.3, 0.62, [cx, ct - 1.15, cz], 0xb39a86, 0.04);
        B.box('stone', 0.78, 0.14, 0.78, [cx, ct, cz], 0x9a8a7a, 0.03);
        {
          const c = Math.cos(ry);
          const s = Math.sin(ry);
          this.ch.push([x + cx * c + cz * s, y1 + 0.18 + ct + 0.15, -n - cx * s + cz * c]);
        }
        const sh = lin([0x3f6b62, 0x4a5f86, 0x7a3e30, 0x5d6b3a][(r() * 4) | 0]);
        const win = (X, Y, Z, a) => {
          B.push(X, Y, Z, a);
          B.box('glassS', 0.82, 1.02, 0.05, [0, 0, 0.012], 0xffffff, 0);
          for (const q of [-1, 1]) {
            B.box('paint', 0.07, 1.18, 0.1, [q * 0.44, 0, 0.03], 0xe9e2d2, 0.01);
            B.box('planksV', 0.42, 1.12, 0.05, [q * 0.72, 0, 0.04], sh, 0.01);
          }
          B.box('paint', 0.95, 0.07, 0.1, [0, 0.54, 0.03], 0xe9e2d2, 0.01);
          B.box('paint', 1.06, 0.08, 0.18, [0, -0.55, 0.06], 0xe9e2d2, 0.01);
          B.box('paint', 0.045, 1.02, 0.06, [0, 0, 0.03], 0xe9e2d2, 0);
          B.pop();
        };
        const cols = Math.max(2, Math.floor(w / 2.6));
        const door = (r() * cols) | 0;
        for (let f = 0; f < (two ? 2 : 1); f++)
          for (let i = 0; i < cols; i++) {
            const X = (i - (cols - 1) / 2) * (w / cols);
            const Y = 1.5 + f * 2.5;
            if (!f && i === door) {
              B.box('planksV', 0.96, 2.05, 0.08, [X, 1.05, d / 2 + 0.02], sh, 0.02);
              B.box('stone', 1.3, 0.16, 0.7, [X, 0.0, d / 2 + 0.3], 0xb8ab98, 0.03);
              B.box('planks', 1.5, 0.08, 0.8, [X, 2.36, d / 2 + 0.36, 0, 0.25], 0x7a5a40, 0.01);
            } else win(X, Y, d / 2, 0);
            win(X, Y, -d / 2, Math.PI);
          }
        for (const s of [-1, 1]) win((s * w) / 2, 1.5, 0, (s * Math.PI) / 2);
        B.pop();
      }
    for (let x = -35; x < 62; x += 2.1)
      if (noise(x / 9, 3.3) > 0.42) {
        const n = LANE(x) - 13.4 - Math.sin(x / 9) * 1.2;
        const h = H(x, n);
        if (h < 1.7) continue;
        B.box(
          'stone',
          2.2,
          0.95,
          0.42,
          [x, h + 0.28, -n, Math.cos(x / 9) * 0.13, 0, (r() - 0.5) * 0.03],
          lin(0xb5a995, 0.8 + r() * 0.3),
          0.06,
        );
      }
    const o = new THREE.Group();
    root.add(o);
    B.build(o, { to: 2 });
    this.group = o;
    for (const x of [-26, -2, 20, 42]) {
      const n = LANE(x) + 2.6;
      const y = H(x, n);
      W.roads.lamps.push({ x, y: y + 3, z: -n, r: 13, k: 0.5, c: [1, 0.64, 0.3] });
      W.lifeHalos.add(x, y + 2.7, -n, 0.55, [1, 0.62, 0.26], 0);
      B.add('metal', cyl(0.05, 0.035, 2.7, 8), [x, y - 0.1, -n], 0x2a2a2c);
      B.add('matte', cyl(0.11, 0.15, 0.24, 8), [x, y + 2.56, -n], 0xffd9a0);
    }
    B.build(o, { to: 1 });
    this.e = 0;
  }
  update(dt) {
    const h = this.W.hour;
    const on = Math.max(ss(h, 17.2, 18.6), 1 - ss(h, 7.4, 8.8));
    const p = this.W.cam.position;
    if (on < 0.05 || Math.hypot(p.x - 12, p.z + 182) > 460) return;
    this.e += dt * on * 5;
    while (this.e > 1) {
      this.e--;
      const c = this.ch[(((Math.random() * 6) | 0) * 2) % this.ch.length];
      const g = 0.42 + Math.random() * 0.12;
      this.W.fx.emit({
        x: c[0],
        y: c[1],
        z: c[2],
        vy: 0.7,
        size: 0.26,
        grow: 0.3,
        life: 8 + Math.random() * 3,
        color: [g, g, g * 1.04],
        alpha: 0.26,
        drag: 0.5,
        rise: 0.45,
        wind: 0.22,
        fade: 0.12,
      });
    }
  }
}

function cowGeo() {
  const m = new Mesher();
  const b = ball(1, 26, 18);
  const P = b.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i);
    const y = P.getY(i);
    const z = P.getZ(i);
    const e = (v, k) => Math.sign(v) * Math.pow(Math.abs(v), k);
    const X = e(x, 0.72);
    const hip = ss(-X, 0.35, 0.85);
    const sho = ss(X, 0.2, 0.7);
    const belly = 1 - Math.abs(X - 0.05);
    P.setXYZ(
      i,
      X * 0.86,
      e(y, 0.78) * (y > 0 ? 0.36 + 0.03 * hip + 0.05 * sho : 0.38 + 0.13 * belly - 0.05 * hip) +
        (y > 0 ? -0.035 * belly + 0.03 * Math.exp(-Math.pow((X - 0.62) / 0.16, 2)) : 0),
      e(z, 0.8) * (0.27 + 0.05 * belly + 0.03 * hip),
    );
  }
  b.computeVertexNormals();
  m.add(b, [0, 1.02, 0], 0xffffff);
  const leg = (x, z, f) => {
    m.add(
      tube(
        [
          [x, 1.0, z],
          [x + (f ? 0.02 : -0.05), 0.62, z * 1.02],
          [x + (f ? 0 : 0.03), 0.34, z],
          [x, 0.05, z],
        ],
        0.066,
        10,
        8,
      ),
      [0, 0, 0],
      0xffffff,
    );
    m.add(
      ball(0.13, 10, 8),
      [x + (f ? 0.01 : 0.0), 0.9, z * 0.8, 0, 0, 0, f ? [1.1, 1.8, 0.62] : [1.45, 2.0, 0.62]],
      0xffffff,
    );
    m.add(cyl(0.078, 0.062, 0.1, 10), [x + 0.015, 0, z], 0x1c1712, [0, 0, 0.3, 0.2]);
  };
  for (const s of [-1, 1]) {
    leg(0.58, s * 0.19, 1);
    leg(-0.64, s * 0.2, 0);
  }
  const n = tube(
    [
      [0.62, 1.14, 0],
      [0.9, 1.22, 0],
      [1.1, 1.32, 0],
    ],
    0.17,
    10,
    10,
  );
  m.add(n, [0, 0, 0, 0, 0, 0, [1, 1, 0.82]], 0xffffff, (x) => [ss(x, 0.62, 0.86), 0, 0, 0]);
  m.add(
    tube(
      [
        [0.66, 0.94, 0],
        [0.88, 1.03, 0],
        [1.02, 1.2, 0],
      ],
      0.09,
      8,
      8,
    ),
    [0, 0, 0, 0, 0, 0, [1, 1, 0.5]],
    0xffffff,
    (x) => [ss(x, 0.62, 0.86), 0, 0, 0],
  );
  const hd = ball(1, 18, 14);
  const h = hd.attributes.position;
  for (let i = 0; i < h.count; i++) {
    const x = h.getX(i);
    const y = h.getY(i);
    const z = h.getZ(i);
    const t = x * 0.5 + 0.5;
    h.setXYZ(i, x * 0.27, y * lerp(0.145, 0.092, t) - t * 0.05, z * lerp(0.125, 0.078, t));
  }
  hd.computeVertexNormals();
  m.add(hd, [1.25, 1.31, 0, 0, 0, -0.55], 0xffffff, [1, 0, 0, 0]);
  m.add(ball(0.072, 10, 8), [1.445, 1.165, 0, 0, 0, -0.55, [0.8, 0.95, 1.15]], 0x3a2820, [1, 0, 0.5, 0.2]);
  for (const s of [-1, 1]) {
    m.add(ball(0.1, 10, 6), [1.1, 1.4, s * 0.2, s * 0.35, s * 0.25, 0, [0.45, 0.3, 1.0]], 0xffffff, [1, 0.2, 0, 0]);
    m.add(
      tube(
        [
          [1.12, 1.45, s * 0.07],
          [1.12, 1.53, s * 0.17],
          [1.16, 1.63, s * 0.19],
        ],
        0.02,
        6,
        6,
      ),
      [0, 0, 0],
      0xcfc2a2,
      [1, 0, 0.5, 0.2],
    );
    m.add(ball(0.017, 8, 6), [1.27, 1.345, s * 0.107], 0x060404, [1, 0, 1, 0.2]);
  }
  m.add(
    tube(
      [
        [-0.84, 1.26, 0],
        [-0.94, 1.1, 0.01],
        [-0.95, 0.72, 0.02],
        [-0.93, 0.5, 0.02],
      ],
      0.022,
      10,
      6,
    ),
    [0, 0, 0],
    0xffffff,
  );
  m.add(ball(0.05, 8, 6), [-0.93, 0.45, 0.02, 0, 0, 0, [0.8, 1.8, 0.8]], 0x2a1c14, [0, 0, 0, 0.2]);
  m.add(ball(0.13, 10, 8), [-0.42, 0.68, 0, 0, 0, 0, [1.1, 0.75, 0.9]], 0xc99a86, [0, 0, 0, 0.2]);
  return m.geo();
}
class Cows {
  constructor(W, root) {
    this.W = W;
    const T = W.terrain;
    const r = rng(515);
    const nv = new THREE.Vector3();
    this.I = model(W, root, cowGeo(), 12, {
      pivot: [0.7, 1.16, 0],
      to: 1,
      reflect: false,
      skin: /* glsl */ `
        if ( vK.w < .1 ) {
          float pt = textureLod( uNoise, vO.xy * .13 + vI.w * 3.7 + vec2( 0., sign( vO.z ) * .31 ), 0. ).r,
              sp = smoothstep( .47, .50, pt + ( fract( vI.w * 7. ) - .5 ) * .16 );
          alb *= mix( vec3( .74, .69, .60 ), fract( vI.w * 5. ) < .5 ? vec3( .16, .070, .030 )
              : vec3( .040, .034, .032 ), sp );
          alb *= .82 + .3 * texture2D( uNoise, vO.xy * 1.9 ).g;
          alb *= mix( .55, 1., smoothstep( .1, .8, vO.y ) );
        }
      `,
    });
    this.c = [];
    for (let k = 0; k < 400 && this.c.length < 9; k++) {
      const a = r() * TAU;
      const d = Math.sqrt(r()) * 17;
      const x = 322 + Math.cos(a) * d;
      const n = 166 + Math.sin(a) * d * 0.8;
      if (T.road(x, -n) < 11 || this.c.some((o) => Math.hypot(o.x - x, o.z + n) < 4.2)) continue;
      T.normal(x, -n, nv, 1.5);
      const yaw = 0.6 + (r() - 0.5) * 2.4 + (r() < 0.25 ? Math.PI : 0);
      this.c.push({
        x,
        z: -n,
        y: T.height(x, -n),
        yaw,
        pitch: Math.atan2(-(nv.x * Math.cos(yaw) + nv.z * Math.sin(yaw)), nv.y),
        q: r() * 99,
        s: this.c.length === 4 ? 0.62 : 0.93 + r() * 0.12,
        seed: r(),
      });
      W.env.solid(x, -n, 0.9);
      CLEAR.push([x, n, 2, 2]);
    }
  }
  update(dt) {
    const p = this.W.cam.position;
    const t = this.W.time;
    this.I.begin();
    if (Math.hypot(p.x - 322, p.z + 166) < 330)
      for (const c of this.c) {
        if (!seen(c.x, c.y + 1, c.z, 2)) continue;
        const g = ss(Math.sin(t * 0.09 + c.q), -0.35, -0.05);
        const head = lerp(0.1 + Math.sin(t * 0.4 + c.q) * 0.1, -1.02 + Math.sin(t * 1.4 + c.q) * 0.045, g);
        this.I.put(
          [c.x, c.y - 0.03, c.z, c.s],
          [c.yaw + Math.sin(t * 0.05 + c.q) * 0.06, c.pitch, 0, head],
          [1, 1, 1, c.seed],
        );
      }
    this.I.end();
  }
}

// ------------------------------------------------------------------ 8. petals and leaves in the air

class Drift {
  constructor(W) {
    this.W = W;
    this.e = this.f = 0;
  }
  update(dt, trees) {
    const W = this.W;
    const car = W.car;
    const fx = W.fx;
    const p = W.cam.position;
    if (!trees || dt <= 0) return;
    if (!this.bloom) {
      this.bloom = trees.filter((t) => t[0] === 'bloom');
      this.leafy = trees.filter((t) => t[4] < 13);
    }
    const v = car ? Math.abs(car.v || 0) : 0;
    const cx = car ? car.x : 1e9;
    const cz = car ? car.z : 1e9;
    this.k = (this.k || 0) + dt;
    if (this.k > 0.4) {
      this.k = 0;
      this.nb = this.bloom.filter((t) => Math.hypot(t[1] - p.x, t[2] + p.z) < 34);
      this.pass = this.bloom.filter((t) => Math.hypot(t[1] - cx, t[2] + cz) < 15);
      this.wood = this.leafy.reduce((s, t) => s + (Math.hypot(t[1] - cx, t[2] + cz) < 22 ? 1 : 0), 0);
    }
    const petal = (t, k) => {
      const a = Math.random() * TAU;
      const d = Math.sqrt(Math.random()) * 5.5 * t[3] * 1.6;
      const x = t[1] + Math.cos(a) * d;
      const z = -t[2] + Math.sin(a) * d;
      const m = Math.random() * 0.12;
      fx.emit({
        x,
        y: W.terrain.height(x, z) + (3 + Math.random() * 4) * t[3] * 1.7,
        z,
        vx: (Math.random() - 0.5) * k,
        vy: 0,
        vz: (Math.random() - 0.5) * k,
        size: 0.02 + Math.random() * 0.01,
        grow: 0,
        life: 4 + Math.random() * 2,
        color: [0.5 + m, 0.35 + m, 0.76],
        alpha: 1,
        drag: 1.4,
        fall: 0.95,
        kind: 3,
        spin: (Math.random() - 0.5) * 5,
        wind: 0.35,
      });
    };
    if (this.nb?.length) {
      this.e += dt * Math.min(4, this.nb.length * 2);
      while (this.e > 1) {
        this.e--;
        petal(this.nb[(Math.random() * this.nb.length) | 0], 0.5);
      }
    }
    if (this.pass?.length && v > 5) {
      this.g = (this.g || 0) + dt * Math.min(16, v);
      while (this.g > 1) {
        this.g--;
        petal(this.pass[(Math.random() * this.pass.length) | 0], 3);
      }
    }
    if (v > 9 && this.wood > 0 && U.uCar.value.w !== undefined) {
      this.f += dt * Math.min(9, (v - 8) * 0.7) * Math.min(1, this.wood / 3);
      const s = Math.sin(car.yaw);
      const c = Math.cos(car.yaw);
      const g = Math.sign(car.v);
      while (this.f > 1) {
        this.f--;
        const o = (Math.random() - 0.5) * 2.4;
        const b = 1.6 + Math.random() * 1.2;
        const x = cx + s * b * g + c * o;
        const z = cz + c * b * g - s * o;
        const w = v * (0.25 + Math.random() * 0.3);
        const h = Math.random();
        fx.emit({
          x,
          y: W.env.height(x, z) + 0.08,
          z,
          vx: -s * w * g + c * Math.sign(o) * 1.6,
          vy: 1.4 + Math.random() * 2.4,
          vz: -c * w * g - s * Math.sign(o) * 1.6,
          size: 0.03 + Math.random() * 0.02,
          grow: 0,
          life: 2.2 + Math.random() * 1.6,
          color: h < 0.5 ? [0.52, 0.27, 0.07] : h < 0.8 ? [0.62, 0.45, 0.1] : [0.3, 0.34, 0.09],
          alpha: 1,
          drag: 1.5,
          fall: 2.6,
          kind: 2,
          spin: (Math.random() - 0.5) * 12,
          wind: 0.5,
        });
      }
    }
  }
}

// ------------------------------------------------------------------ everything together

const fr = new THREE.Frustum();
const pv = new THREE.Matrix4();

export async function build(W, g) {
  const parts = {};
  const t0 = performance.now();
  let k = 0;
  let first = true;
  const last = new THREE.Vector3(1e9, 0, 0);
  W.lifeHalos = new Halos(24);
  W.lifeHalos.mesh.material.premultipliedAlpha = true;
  g.add(W.lifeHalos.mesh); // own set: lanterns and burners move every frame, and these add light without needing alpha
  if (want('rocks')) parts.rocks = new Rocks(W, g);
  if (want('plants')) parts.plants = await Undergrowth.create(W, g);
  W.lifeRocks = parts.rocks?.list;
  if (want('birds')) parts.birds = new Birds(W, g);
  if (want('lake')) parts.lake = new Lake(W, g);
  if (want('balloons')) parts.balloons = new Balloons(W, g);
  if (want('insects')) parts.insects = new Insects(W, g);
  if (want('turbines')) parts.turbines = new Turbines(W, g);
  if (want('hamlet')) parts.hamlet = new Hamlet(W, g);
  if (want('cows')) parts.cows = new Cows(W, g);
  if (want('drift')) parts.drift = new Drift(W);
  g.userData.life = parts;
  parts.ms = performance.now() - t0;
  return {
    always: true,
    far: 1e9,
    parts,
    tick(dt, W) {
      const t2 = performance.now();
      const cam = W.cam;
      cam.updateMatrixWorld();
      fr.setFromProjectionMatrix(pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      k++;
      if (first) {
        const t1 = performance.now();
        parts.plants?.plant();
        parts.late = performance.now() - t1;
      }
      const jump = last.distanceToSquared(cam.position) > 9 || W.force || first;
      if (jump || k % 5 === 0) {
        parts.rocks?.update(cam);
        parts.plants?.update(cam);
        last.copy(cam.position);
      }
      first = false;
      parts.birds?.update(dt);
      parts.lake?.update(dt);
      parts.balloons?.update(dt);
      parts.insects?.update();
      parts.turbines?.update(dt);
      parts.hamlet?.update(dt);
      parts.cows?.update(dt);
      parts.drift?.update(dt, parts.plants?.trees);
      parts.js = performance.now() - t2;
    },
  };
}
