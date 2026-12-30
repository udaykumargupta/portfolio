// Everything that belongs to the road: bridges, barriers, signs, milestones, street lamps, plus the stream they cross.
import * as THREE from 'three';
import { U, COMMON } from '../gfx/shared.js';
import { NODES, EDGES, ROAD_HALF, RING_HALF, edgeOf } from '../graph.js';
import {
  Builder,
  rbox,
  box,
  turn,
  cyl,
  tube,
  ext,
  circle,
  canvasTex,
  panel,
  instances,
  mat4,
  FONT,
  REFLECT_LAYER,
} from './kit.js';
import { rng, noise } from './plant.js';
import { CULVERT } from './terrain.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const GREEN = '#00663a';
export const YEL = '#f6b40e';
export const LABEL = {
  start: 'start( )',
  learn: 'learn( )',
  iiit: 'IIIT Kota',
  chess: 'Chess',
  compete: 'compete( )',
  leetcode: 'LeetCode',
  codeforces: 'Codeforces',
  codechef: 'CodeChef',
  gfg: 'GeeksforGeeks',
  build: 'build( )',
  metatradex: 'MetaTradeX',
  sponsor: 'Sponsor Connect',
  work: 'work( )',
  upstox: 'Upstox',
  coinswitch: 'CoinSwitch',
  skills: 'Skills',
  contact: 'Contact',
};

/** Point, heading and height along an edge at distance s. */
export function along(e, s) {
  s = clamp(s, 0, e.len);
  let i = 1;
  while (i < e.s.length - 1 && e.s[i] < s) i++;
  const t = (s - e.s[i - 1]) / (e.s[i] - e.s[i - 1] || 1);
  const a = e.pts[i - 1];
  const b = e.pts[i];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: lerp(a[0], b[0], t), n: lerp(a[1], b[1], t), dx: (b[0] - a[0]) / L, dn: (b[1] - a[1]) / L };
}

/** Where wheels can go: terrain, bridge decks and solid things to bump into. */
export class Env {
  constructor(terrain) {
    this.t = terrain;
    this.decks = [];
    this.cols = new Map();
    for (const e of EDGES)
      if (e.bridge) {
        const { from, to, style } = e.bridge;
        const A = along(e, from - 2);
        const B = along(e, to + 2);
        const y0 = terrain.height(A.x, -A.n);
        const y1 = terrain.height(B.x, -B.n);
        const L = to - from + 4;
        const n = Math.ceil(L);
        const pts = [];
        const rise = (s) => {
          const a = along(e, s - 1);
          const b = along(e, s + 1);
          return (terrain.height(b.x, -b.n) - terrain.height(a.x, -a.n)) / 2;
        };
        const m0 = rise(from - 3);
        const m1 = rise(to + 3);
        // the deck leaves and meets the road at the road's own slope
        const ease = (u) => (u < 14 ? u * (1 - u / 14) ** 2 : 0);
        for (let i = 0; i <= n; i++) {
          const t = i / n;
          const p = along(e, lerp(from - 2, to + 2, t));
          pts.push([
            p.x,
            p.n,
            lerp(y0, y1, t * t * (3 - 2 * t)) +
              m0 * ease(t * L) -
              m1 * ease(L - t * L) +
              Math.sin(Math.PI * t) ** 2 * (style === 'timber' ? 0.5 : 0.25) +
              0.03,
            p.dx,
            p.dn,
          ]);
        }
        const bx = pts.map((p) => p[0]);
        const bn = pts.map((p) => p[1]);
        this.decks.push({
          e,
          style,
          pts,
          half: ROAD_HALF,
          x0: Math.min(...bx) - 5,
          x1: Math.max(...bx) + 5,
          n0: Math.min(...bn) - 5,
          n1: Math.max(...bn) + 5,
        });
      }
  }
  deck(x, z) {
    const n = -z;
    for (const d of this.decks) {
      if (x < d.x0 || x > d.x1 || n < d.n0 || n > d.n1) continue;
      let bd = 1e9;
      let by = 0;
      for (let i = 1, m = d.pts.length - 1; i <= m; i++) {
        const a = d.pts[i - 1];
        const b = d.pts[i];
        const ux = b[0] - a[0];
        const un = b[1] - a[1];
        const t0 = ((x - a[0]) * ux + (n - a[1]) * un) / (ux * ux + un * un);
        const t = clamp(t0);
        const D = Math.hypot(x - a[0] - ux * t, n - a[1] - un * t);
        if (D < bd) {
          bd = D;
          by = (i === 1 && t0 < 0) || (i === m && t0 > 1) ? null : lerp(a[2], b[2], t);
        }
      }
      if (bd < d.half + 0.2 && by !== null) return by;
    }
    return null;
  }
  height(x, z) {
    const h = this.t.height(x, z);
    const d = this.deck(x, z);
    return d !== null && d > h - 0.4 ? d : h;
  }
  /**
   * The ground a wheel at x, z stands on, for a car whose middle is at cx, cz: a wheel past the edge of a deck is still
   * carried by it.
   */
  under(x, z, cx, cz) {
    const h = this.height(x, z);
    const d = this.deck(cx, cz);
    return d === null || h > d - 0.5 ? h : (this.deck((x + cx) / 2, (z + cz) / 2) ?? d);
  }
  road(x, z) {
    return this.deck(x, z) !== null ? -3 : this.t.road(x, z);
  }
  /** Solid circle. */
  solid(x, z, r) {
    const c = 8;
    for (let i = Math.floor((x - r - 2) / c); i <= Math.floor((x + r + 2) / c); i++)
      for (let j = Math.floor((z - r - 2) / c); j <= Math.floor((z + r + 2) / c); j++) {
        const k = i * 4096 + j;
        let L = this.cols.get(k);
        if (!L) this.cols.set(k, (L = []));
        L.push([x, z, r]);
      }
  }
  /** Solid wall between two points. */
  wall(x0, z0, x1, z1, r = 0.4) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(L / (r * 1.6)));
    for (let i = 0; i <= n; i++) this.solid(lerp(x0, x1, i / n), lerp(z0, z1, i / n), r);
  }
  hit(x, z, r) {
    const L = this.cols.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8));
    if (!L) return null;
    let px = 0;
    let pz = 0;
    let any = false;
    for (const [a, b, q] of L) {
      const dx = x + px - a;
      const dz = z + pz - b;
      const d = Math.hypot(dx, dz);
      const m = q + r;
      if (d < m) {
        const k = (m - d) / (d || 1);
        px += dx * k;
        pz += dz * k;
        any = true;
      }
    }
    return any ? [px, pz] : null;
  }
}

/** Soft lights that stay visible from far away: lamp heads, lanterns, beacons. */
export class Halos {
  constructor(max = 640) {
    this.n = 0;
    this.max = max;
    const g = (this.g = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.P = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.C = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    g.setAttribute('iP', this.P);
    g.setAttribute('iC', this.C);
    g.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...U, uGlow: U.uGlow },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        vertexShader:
          COMMON +
          /* glsl */ `
            attribute vec4 iP, iC;
            varying vec2 vU;
            varying vec3 vC;
            void main() {
              vec4 v = viewMatrix * vec4( iP.xyz, 1. );
              float d = -v.z, s = max( iP.w, d * .0042 ), on = iC.w < 0. ? 1. : mix( iC.w, 1., uNight );
              vU = position.xy;
              float tw = .9 + .1 * sin( uTime * 3. + iP.x * 7. );
              vec3 z = applyFog( vec3( 0. ), iP.xyz ), o = applyFog( vec3( 1. ), iP.xyz ) - z;
              vC = iC.rgb * on * tw * max( o, 0. ) * min( 1., iP.w / s * 2.4 );
              v.xy += position.xy * s;
              v.z += min( .5, d * .1 );
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            uniform float uGlow;
            varying vec2 vU;
            varying vec3 vC;
            void main() {
              float r = length( vU ), a = max( 0., 1. - r );
              a = a * a * .32 + pow( a, 9. ) * 2.6;
              gl_FragColor = vec4( vC * a * uGlow, 0. );
            }
          `,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 58;
    this.mesh.layers.enable(REFLECT_LAYER);
  }
  /** day: brightness by day relative to night (0…1). Returns an index for later changes. */
  add(x, y, z, size, rgb, day = 0) {
    const i = this.n++;
    this.P.setXYZW(i, x, y, z, size);
    this.C.setXYZW(i, rgb[0], rgb[1], rgb[2], day);
    this.g.instanceCount = this.n;
    this.P.needsUpdate = this.C.needsUpdate = true;
    return i;
  }
  set(i, x, y, z, size) {
    this.P.setXYZW(i, x, y, z, size);
    this.P.needsUpdate = true;
  }
  color(i, rgb, day) {
    this.C.setXYZW(i, rgb[0], rgb[1], rgb[2], day ?? this.C.getW(i));
    this.C.needsUpdate = true;
  }
}

const F = (w, px, f = FONT) => `${w} ${px}px ${f}`;
export const rr = (c, x, y, w, h, r) => {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
};
const tick = (c, x, y, s, col = '#fff') => {
  c.strokeStyle = col;
  c.lineWidth = s * 0.24;
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(x - s * 0.5, y);
  c.lineTo(x - s * 0.12, y + s * 0.38);
  c.lineTo(x + s * 0.55, y - s * 0.42);
  c.stroke();
};

// The strip that is kept clear for the stream, x n. The water itself follows terrain.brook, never more than two metres
// from here; these points stay as they are because every tree of the valley depends on them.
const COURSE = [
  [520, -30],
  [470, -12],
  [428, 2],
  [396, -10],
  [381, -13],
  [376, -14],
  [356, -14],
  [334, -9],
  [306, -20],
  [276, -24],
  [252, -20],
  [226, -20],
];
export const STREAM = COURSE.slice(1).flatMap((b, i) => {
  const a = COURSE[i];
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 7);
  return Array.from({ length: n }, (_, k) => [lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
});

export class Roads {
  constructor(kit, terrain, env, halos) {
    Object.assign(this, { kit, terrain, env, halos });
    this.group = new THREE.Group();
    this.lamps = [];
    this.signs = {};
    this.ticks = [];
    this.b = {};
  }
  /** Static bits are merged in 160 m tiles so whole tiles drop out of view together. */
  tile(x, n) {
    const k = Math.floor((x + 512) / 160) + ',' + Math.floor((n + 512) / 160);
    return (this.b[k] ||= new Builder(this.kit));
  }
  /** views: reading cameras by stop, { id: { c: [x, n], l: [x, n] } }, kept free of lamp posts. */
  build(views = {}) {
    this.views = views;
    for (const d of this.env.decks) d.style === 'timber' ? this.timber(d) : this.stone(d);
    this.barriers();
    this.lampposts();
    this.boards();
    this.islands();
    this.milestones();
    this.culvert();
    this.bed();
    this.stream();
    for (const k in this.b) this.b[k].build(this.group, { from: 0, to: 2 });
    this.group.updateMatrixWorld(true);
    this.bakeLamps();
    this.terrain.settle(false);
    this.terrain.settled = () => this.settled();
    return this;
  }

  timber(d) {
    const b = new Builder(this.kit);
    const r = rng(3);
    const P = d.pts;
    const L = [0];
    for (let i = 1; i < P.length; i++) L.push(L[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const T = L[L.length - 1];
    const at = (s) => {
      let i = 1;
      while (i < P.length - 1 && L[i] < s) i++;
      const t = clamp((s - L[i - 1]) / (L[i] - L[i - 1]));
      const a = P[i - 1];
      const q = P[i];
      return {
        x: lerp(a[0], q[0], t),
        n: lerp(a[1], q[1], t),
        y: lerp(a[2], q[2], t),
        dx: a[3],
        dn: a[4],
        sl: (q[2] - a[2]) / (L[i] - L[i - 1]),
      };
    };
    for (let s = 0.12; s < T; s += 0.245) {
      const p = at(s);
      const yaw = Math.atan2(p.dn, p.dx);
      const tint = 0.62 + r() * 0.42;
      b.push(p.x, p.y - 0.045 + (r() - 0.5) * 0.012, -p.n, yaw, 0, Math.atan(p.sl));
      b.add(
        'planksV',
        rbox(0.225, 0.075, 7.7 + r() * 0.14, 0.012),
        [0, 0, 0, (r() - 0.5) * 0.006],
        [tint * 0.86, tint * 0.8, tint * 0.74],
      );
      b.pop();
    }
    const side = (s, off, y) => {
      const p = at(s);
      return [p.x - p.dn * off, p.y + y, -(p.n + p.dx * off)];
    };
    for (const o of [-1, 1]) {
      for (let s = 0; s < T - 0.5; s += 2.4) {
        const e = Math.min(T, s + 2.4);
        b.beam('grey', side(s, o * 3.72, 0.07), side(e, o * 3.72, 0.07), 0.16, 0.16, 0xb09a80, 0.02);
        b.beam('greyV', side(s, o * 3.4, -0.24), side(e, o * 3.4, -0.24), 0.22, 0.3, 0x857462, 0.02);
        b.beam('greyV', side(s, 0, -0.24), side(e, 0, -0.24), 0.22, 0.3, 0x857462, 0.02);
        b.beam('grey', side(s, o * 3.8, 1.08), side(e, o * 3.8, 1.08), 0.11, 0.075, 0xc4ae92, 0.02);
        b.beam('grey', side(s, o * 3.8, 0.62), side(e, o * 3.8, 0.62), 0.07, 0.05, 0xb09a80, 0.012);
      }
      for (let s = 0, i = 0; s <= T + 0.1; s += 2.4, i++) {
        const p = side(Math.min(s, T), o * 3.8, -0.35);
        const q = side(Math.min(s, T), o * 3.8, 1.18);
        b.beam('grey', p, q, 0.14, 0.14, 0xa9947a, 0.02);
        if (i % 3 === 1) {
          const [x, y, z] = q;
          b.add('steel', cyl(0.1, 0.08, 0.05, 10), [x, y + 0.02, z], 0x26241f);
          b.add(
            'steel',
            turn(
              [
                [0.1, 0],
                [0.12, 0.03],
                [0.02, 0.12],
                [0, 0.13],
              ],
              10,
            ),
            [x, y + 0.26, z],
            0x26241f,
          );
          b.add('glow', cyl(0.062, 0.062, 0.19, 10, 0.02), [x, y + 0.07, z], [3.2, 1.75, 0.62]);
          this.halos.add(x, y + 0.17, z, 0.75, [1, 0.56, 0.2], 0.03);
          this.lamps.push({ x, y: y + 0.2, z, r: 7, k: 0.35 });
        }
      }
    }
    for (let s = 1.5; s < T; s += 7.2) {
      const p = at(s);
      for (const o of [-1, 1]) {
        const x = p.x - p.dn * o * 3.1;
        const n = p.n + p.dx * o * 3.1;
        const g = this.terrain.height(x, -n);
        if (g > p.y - 0.6) continue;
        b.beam('greyV', [x, g - 0.8, -n], [x, p.y - 0.36, -n], 0.3, 0.3, 0x6f6152, 0.06);
        if (g < 0) b.add('grey', cyl(0.19, 0.19, 0.22, 10), [x, -0.09, -n], 0x2f2a24);
      }
      const a = [p.x + p.dn * 3.1, p.y - 0.55, -(p.n - p.dx * 3.1)];
      const q = [p.x - p.dn * 3.1, p.y - 0.55, -(p.n + p.dx * 3.1)];
      b.beam('greyV', a, q, 0.2, 0.26, 0x77685a, 0.03);
      if (p.y > 2.4) {
        b.beam('greyV', a, [q[0], Math.max(0.5, p.y - 2.6), q[2]], 0.1, 0.16, 0x6f6152, 0.02);
      }
    }
    b.build(this.group, { from: 0, to: 2 });
    for (const o of [-1, 1])
      for (let s = 0; s < T; s += 1) {
        const p = side(s, o * 4.0, 0);
        this.env.solid(p[0], p[2], 0.25);
      }
  }
  stone(d) {
    const b = new Builder(this.kit);
    const P = d.pts;
    const n = P.length;
    const A = P[0];
    const B = P[n - 1];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const yaw = Math.atan2(B[1] - A[1], B[0] - A[0]);
    const at = (i, off, y) => {
      const p = P[i];
      return [p[0] - p[4] * off, p[2] + y, -(p[1] + p[3] * off)];
    };
    // carriageway with its painted lines
    const strip = (o0, o1, y, mat, c) => {
      for (let i = 1; i < n; i++)
        b.poly(mat, [at(i - 1, o1, y), at(i - 1, o0, y), at(i, o0, y), at(i, o1, y)], c, false);
    };
    strip(-3.9, 3.9, 0, 'dressed', 0x514f47);
    for (const o of [-1, 1]) strip(o * 3.35 - 0.07, o * 3.35 + 0.07, 0.008, 'dressed', 0xcfccc2);
    for (let i = 1; i < n; i++)
      if (i % 9 < 5)
        b.poly(
          'dressed',
          [at(i - 1, 0.065, 0.008), at(i - 1, -0.065, 0.008), at(i, -0.065, 0.008), at(i, 0.065, 0.008)],
          0xcfccc2,
          false,
        );
    for (const o of [-1, 1])
      for (let i = 2; i < n; i += 2) {
        const p = at(i - 2, o * 4.12, -0.15);
        const q = at(i, o * 4.12, -0.15);
        b.beam('stone', [p[0], p[1] + 0.52, p[2]], [q[0], q[1] + 0.52, q[2]], 0.42, 0.98, 0xd8ccb8, 0.03);
        b.beam('stone', [p[0], p[1] + 1.06, p[2]], [q[0], q[1] + 1.06, q[2]], 0.56, 0.12, 0xeadfca, 0.03);
        this.env.solid(p[0], p[2], 0.5);
      }
    // arch below
    const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
    const top = Math.min(A[2], B[2]);
    const bed = Math.min(
      ...[-2, 0, 2].map((k) => this.terrain.height(mid[0] + Math.cos(yaw) * k, -(mid[1] + Math.sin(yaw) * k))),
    );
    const H = top - bed;
    const ra = Math.min(L * 0.3, H * 0.8);
    b.push(mid[0], bed, -mid[1], yaw);
    const hole = [[-ra, -2], ...circle(ra, 28, 0, H * 0.92 - ra - 0.9, Math.PI, 0).map((p) => p), [ra, -2]];
    b.add(
      'stone',
      ext(
        [
          [-L / 2 - 1, -1.5],
          [-ra, -1.5],
          ...hole.slice(1, -1),
          [ra, -1.5],
          [L / 2 + 1, -1.5],
          [L / 2 + 1, B[2] - bed - 0.12],
          ...P.map((p) => [
            (p[0] - mid[0]) * Math.cos(yaw) + (p[1] - mid[1]) * Math.sin(yaw),
            p[2] - bed - 0.12,
          ]).reverse(),
          [-L / 2 - 1, A[2] - bed - 0.12],
        ],
        8.3,
        0.04,
        { crease: 25 },
      ),
      [0, 0, 0],
      0xcdbfa8,
    );
    const vo = 22;
    for (let i = 0; i < vo; i++) {
      const a = (Math.PI * (i + 0.5)) / vo;
      for (const z of [-4.18, 4.18])
        b.add(
          'stone',
          rbox(0.62, (Math.PI * ra) / vo - 0.03, 0.18, 0.03),
          [Math.cos(a) * (ra + 0.3), H * 0.92 - ra - 0.9 + Math.sin(a) * (ra + 0.3), z, 0, 0, a],
          i % 2 ? 0xe4d6bd : 0xc9b89c,
        );
    }
    b.pop();
    b.build(this.group, { from: 0, to: 3 });
  }

  barriers() {
    const T = this.terrain;
    const r = rng(11);
    for (const e of EDGES) {
      const hill = e.key === 'skills>contact' || e.a === 'compete' || e.key === 'learn>compete';
      for (const o of [-1, 1]) {
        let run = null;
        const end = () => {
          if (run && run.length > 5) hill && run.length < 40 ? this.blocks(run, r) : this.rail(run);
          run = null;
        };
        for (let s = 8; s < e.len - 8; s += 1.5) {
          const p = along(e, s);
          const y = T.height(p.x, -p.n);
          const q = (d) => T.height(p.x - p.dn * o * d, -(p.n + p.dx * o * d));
          const rd = T.road(p.x - p.dn * o * 5.4, -(p.n + p.dx * o * 5.4));
          const br = e.bridge && s > e.bridge.from - 3 && s < e.bridge.to + 3;
          if (!br && rd > 1.0 && y - Math.min(q(8), q(11)) > 1.7) {
            run ||= [];
            const x = p.x - p.dn * o * 4.9;
            const n = p.n + p.dx * o * 4.9;
            run.push([x, T.height(x, -n), -n, p.dx, p.dn, o]);
          } else end();
        }
        end();
      }
    }
  }
  /** Pressed-steel crash barrier. */
  rail(run) {
    for (let i = 1; i < run.length; i++) {
      const [x0, y0, z0, , , o] = run[i - 1];
      const [x1, y1, z1] = run[i];
      const b = this.tile(x0, -z0);
      for (const [dy, w, c] of [
        [0.7, 0.1, 0xb9bdc0],
        [0.6, 0.05, 0x8f9396],
        [0.5, 0.1, 0xb9bdc0],
      ])
        b.beam('steel', [x0, y0 + dy, z0], [x1, y1 + dy, z1], w === 0.05 ? 0.03 : 0.055, w, c, 0.012);
      if (i % 2 === 1) {
        b.beam('steel', [x0, y0 - 0.3, z0], [x0, y0 + 0.74, z0], 0.09, 0.09, 0x7d8184, 0.01);
        if (i % 6 === 1) b.box('paint', 0.07, 0.1, 0.07, [x0, y0 + 0.8, z0], 0xf2a516, 0.01);
      }
      this.env.solid(x0, z0, 0.35);
    }
  }
  /** Painted masonry blocks, as on every hill road in India. */
  blocks(run, r) {
    for (let i = 0; i + 1 < run.length; i += 2) {
      const [x0, y0, z0, dx, dn] = run[i];
      const [x1, , z1] = run[i + 1];
      const x = (x0 + x1) / 2;
      const z = (z0 + z1) / 2;
      const y = this.terrain.height(x, z);
      const b = this.tile(x, -z);
      b.push(x, y - 0.15, z, Math.atan2(dn, dx), 0, (r() - 0.5) * 0.02);
      const n = 5;
      const w = 1.55 / n;
      for (let k = 0; k < n; k++)
        b.add(
          'dressed',
          k === 0 || k === n - 1 ? rbox(w, 0.86, 0.42, 0.04) : box(w, 0.86, 0.42),
          [(k - (n - 1) / 2) * w, 0.43, 0],
          k % 2 ? 0x1a1a1b : 0xf0b416,
        );
      b.pop();
      this.env.solid(x, z, 0.75);
    }
  }

  lampposts() {
    const T = this.terrain;
    const spots = [];
    // two that would stand right in front of the tower: its plaza has light of its own
    const none = [
      [-240.7, 144.6],
      [-228.4, 130.1],
    ];
    const add = (x, n, face) => {
      if (T.road(x, -n) < 0.9 || spots.some((s) => Math.hypot(s[0] - x, s[1] - n) < 15)) return;
      if (none.some((s) => Math.hypot(s[0] - x, s[1] - n) < 2)) return;
      spots.push([x, n, face]);
    };
    for (const id in NODES) {
      const v = NODES[id];
      if (!v.R) continue;
      const k = v.kind === 'end' ? 4 : 6;
      const d = v.R + RING_HALF + 1.5;
      const w = this.views[id];
      let turn = 0.5;
      if (w) {
        let best = 1e9;
        for (const o of [0.5, 0.33, 0.67, 0.17, 0.83, 0]) {
          let cost = Math.abs(o - 0.5) * 0.02;
          for (let i = 0; i < k; i++) {
            const a = ((i + o) / k) * Math.PI * 2;
            const x = v.x + Math.cos(a) * d;
            const n = v.n + Math.sin(a) * d;
            if (T.road(x, -n) < 0.9) {
              cost += 0.05;
              continue;
            }
            const p = Math.atan2(n - w.c[1], x - w.c[0]) - Math.atan2(w.l[1] - w.c[1], w.l[0] - w.c[0]);
            const q = Math.abs(Math.atan2(Math.sin(p), Math.cos(p)));
            const r = Math.hypot(x - w.c[0], n - w.c[1]);
            cost += Math.exp(-((q / 0.3) ** 2)) * Math.min(2, 24 / r);
          }
          if (cost < best - 1e-6) {
            best = cost;
            turn = o;
          }
        }
      } // the turn that leaves the landmark's view clear
      for (let i = 0; i < k; i++) {
        const a = ((i + turn) / k) * Math.PI * 2;
        add(v.x + Math.cos(a) * d, v.n + Math.sin(a) * d, Math.atan2(-Math.sin(a), -Math.cos(a)));
      }
    }
    for (const e of EDGES) {
      // one side only, the one the camera behind the car keeps clear of: on the through road that is the right, on the
      // short ways to a stop, where one leaves by the way one came, the left
      const o = NODES[e.b].kind === 'end' || EDGES.some((q) => q.a === e.b) ? -1 : 1;
      for (let s = 22; s < e.len - 18; s += 33) {
        if (e.a === 'start' && s < 30) continue;
        if (e.bridge && s > e.bridge.from - 4 && s < e.bridge.to + 4) continue;
        const p = along(e, s);
        add(p.x - p.dn * o * 5.3, p.n + p.dx * o * 5.3, Math.atan2(-p.dx * o, p.dn * o));
      }
    }
    {
      // one on the island of work( ), where the way back from the tower joins the ring: no other reaches that place
      const v = NODES.work;
      const a = Math.PI + 0.36;
      const d = v.R - RING_HALF - 2.5;
      add(v.x + Math.cos(a) * d, v.n + Math.sin(a) * d, a);
    }
    const g = new Builder(this.kit);
    const pole = join2(g, () => {
      g.add(
        'paint',
        turn(
          [
            [0.115, 0],
            [0.115, 0.135],
            [0.07, 0.15],
            [0.066, 0.9],
            [0.046, 6.0],
            [0.046, 6.05],
          ],
          12,
        ),
        [0, 0, 0],
        0x6e7578,
      );
      g.add(
        'paint',
        tube(
          [
            [0, 5.95, 0],
            [0.12, 6.35, 0],
            [0.55, 6.58, 0],
            [1.35, 6.62, 0],
          ],
          0.029,
          16,
          8,
        ),
        [0, 0, 0],
        0x6e7578,
      );
      g.box('paint', 0.62, 0.075, 0.2, [1.52, 6.62, 0], 0x62696c, 0.03, 2);
    });
    const head = join2(g, () => g.box('glow', 0.46, 0.02, 0.14, [1.54, 6.575, 0], [1, 1, 1], 0.006));
    const M = spots.map(([x, n, f]) => mat4(x, T.height(x, -n) - 0.12, -n, f));
    this.group.add(instances(this.kit, pole, 'paint', M, null, { from: 0, to: 1 }));
    this.lampGlow = this.kit.glow(0.1);
    const h = instances(this.kit, head, this.lampGlow, M, null, { shadow: false });
    h.geometry.attributes.color.array.forEach((_, i, a) => {
      a[i] = [1, 0.74, 0.42][i % 3];
    });
    this.group.add(h);
    for (const [x, n, f] of spots) {
      const y = T.height(x, -n);
      const lx = x + Math.cos(f) * 1.5;
      const ln = n + Math.sin(f) * 1.5;
      this.halos.add(lx, y + 6.45, -ln, 1.5, [1, 0.66, 0.32], 0);
      this.lamps.push({ x: lx, y: y + 6.4, z: -ln, r: 17, k: 1 });
      this.env.solid(x, -n, 0.15);
    }
    this.spots = spots;
  }
  /** All street light, seen from above, in one texture: the ground, grass and trees read it back at night. */
  bakeLamps() {
    const W = 1024;
    const acc = new Float32Array(W * W * 4);
    const wt = new Float32Array(W * W);
    for (const l of this.lamps) {
      const R = l.r;
      const h = Math.max(1.2, l.y - this.terrain.height(l.x, l.z));
      for (let j = Math.max(0, Math.floor(l.z + 512 - R)); j <= Math.min(W - 1, l.z + 512 + R); j++)
        for (let i = Math.max(0, Math.floor(l.x + 512 - R)); i <= Math.min(W - 1, l.x + 512 + R); i++) {
          const d2 = (i + 0.5 - 512 - l.x) ** 2 + (j + 0.5 - 512 - l.z) ** 2;
          const w = 1 - d2 / (R * R);
          if (w <= 0) continue;
          const k = j * W + i;
          const e = (l.k * w * w * h * h * h) / Math.pow(d2 + h * h, 1.5);
          const c = l.c || [1, 0.64, 0.3];
          acc[k * 4] += e * c[0];
          acc[k * 4 + 1] += e * c[1];
          acc[k * 4 + 2] += e * c[2];
          acc[k * 4 + 3] += (l.y - h) * e;
          wt[k] += e;
        }
    }
    const H = new Uint16Array(W * W * 4);
    const hf = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < W * W; k++) {
      for (let c = 0; c < 3; c++) H[k * 4 + c] = hf(acc[k * 4 + c]);
      H[k * 4 + 3] = hf(wt[k] > 1e-6 ? acc[k * 4 + 3] / wt[k] : 0);
    }
    this.lampRaw = H;
    const t = new THREE.DataTexture(H, W, W, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    U.uLamp.value = t;
  }

  // ---------------------------------------------------------------- signs
  /**
   * Lines from the road to the big direction signs, [x, n, x, n]. No tree is planted where its crown would hide one.
   */
  sights() {
    this.terrain.settle();
    const out = [];
    for (const id of ['learn', 'compete', 'build', 'work']) {
      const e = edgeOf(NODES[id].parent, id);
      const at = e.len - 34;
      const p = along(e, at);
      const x = p.x - p.dn * 7.6;
      const n = p.n + p.dx * 7.6;
      for (const d of [28, 42, 58, 76, 96]) {
        if (at - d < 6) break;
        const c = along(e, at - d);
        out.push([c.x - c.dn * 1.7, c.n + c.dx * 1.7, x, n]);
      }
    }
    return out;
  }
  post(b, x, z, h, c = 0x8b9094) {
    const y = this.terrain.height(x, z);
    b.add('steel', cyl(0.055, 0.055, h + 0.4, 12, 0.01), [x, y - 0.4, z], c);
    this.env.solid(x, z, 0.15);
    return y;
  }
  boards() {
    for (const id of ['learn', 'compete', 'build', 'work']) {
      const v = NODES[id];
      const e = edgeOf(v.parent, id);
      const p = along(e, e.len - 34);
      const o = 1;
      const W = 5.6;
      const H = 3.9;
      const cx = p.x - p.dn * o * 7.6;
      const cn = p.n + p.dx * o * 7.6;
      const yaw = Math.atan2(p.dn, p.dx) - Math.PI / 2;
      const b = new Builder(this.kit);
      const y = Math.max(this.terrain.height(cx, -cn), this.terrain.height(p.x, -p.n) - 1) + 2.0;
      const g = new THREE.Group();
      for (const s of [-1, 1]) {
        const x = cx + p.dn * s * W * 0.32 * -1;
        const n = cn + p.dx * s * W * 0.32 * -1 * -1;
        const gx = cx - p.dn * s * W * 0.32 + p.dx * 0.18;
        const gn = cn + p.dx * s * W * 0.32 + p.dn * 0.18;
        const gy = this.terrain.height(gx, -gn);
        b.beam('steel', [gx, gy - 0.4, -gn], [gx, y + H - 0.2, -gn], 0.13, 0.13, 0x7e8387, 0.02);
        this.env.solid(gx, -gn, 0.2);
      }
      b.push(cx, y + H / 2, -cn, yaw);
      b.box('steel', W + 0.05, H + 0.05, 0.06, [0, 0, -0.065], 0x9a9fa3, 0.02);
      for (const q of [-0.32, 0, 0.32]) b.box('steel', W, 0.09, 0.05, [0, H * q, -0.11], 0x7e8387, 0.01);
      b.pop();
      b.build(g, { from: 0, to: 2 });
      const t = canvasTex(1024, Math.round((1024 * H) / W), () => {});
      const m = panel(this.kit, W, H, t, { retro: 0.42 });
      m.position.set(cx - p.dx * 0.0, y + H / 2, -cn);
      m.rotation.y = yaw;
      m.translateZ(0.0);
      g.add(m);
      this.group.add(g);
      this.signs[id] = { tex: t, v, inA: Math.atan2(v.n - p.n, v.x - p.x) };
    }
    this.progress(new Set(), 'learn'); // first drawing
    // small "return" plates on the way out of every leaf
    for (const id in NODES) {
      const v = NODES[id];
      if (v.kind !== 'stop' || v.children.length) continue;
      const e = edgeOf(v.parent, id);
      // at the college it stands further back: in the low morning sun its shadow would lie beside the car
      const p = along(e, e.len - (id === 'iiit' ? 26 : 15));
      const o = -1;
      const x = p.x - p.dn * o * 5.0;
      const n = p.n + p.dx * o * 5.0;
      const b = this.tile(x, n);
      const y = this.post(b, x, -n, 2.55);
      const t = canvasTex(512, 256, (c, w, h) => {
        rr(c, 4, 4, w - 8, h - 8, 26);
        c.fillStyle = GREEN;
        c.fill();
        c.lineWidth = 9;
        c.strokeStyle = '#fff';
        rr(c, 13, 13, w - 26, h - 26, 18);
        c.stroke();
        c.fillStyle = '#fff';
        c.textAlign = 'left';
        c.font = F(600, 50);
        c.fillText('return to', 172, 88);
        c.font = F(800, 74);
        c.fillText(LABEL[v.parent], 172, 164, 310);
        c.lineWidth = 17;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(122, 196);
        c.lineTo(122, 120);
        c.arc(92, 118, 30, 0, Math.PI, true);
        c.lineTo(62, 150);
        c.stroke();
        c.beginPath();
        c.moveTo(40, 132);
        c.lineTo(62, 160);
        c.lineTo(84, 132);
        c.stroke();
      });
      const yaw = Math.atan2(p.dn, p.dx) + Math.PI / 2;
      const m = panel(this.kit, 1.7, 0.85, t, { transparent: true });
      m.position.set(x, y + 2.25, -n);
      m.rotation.y = yaw;
      m.translateZ(0.092);
      this.group.add(m);
      const rq = 0.084;
      const plate = [];
      for (const [cx, cy, a0] of [
        [0.85, -0.425, -Math.PI / 2],
        [0.85, 0.425, 0],
        [-0.85, 0.425, Math.PI / 2],
        [-0.85, -0.425, Math.PI],
      ])
        for (let i = 0; i <= 5; i++) {
          const q = a0 + ((i / 5) * Math.PI) / 2;
          plate.push([cx - Math.sign(cx) * rq + Math.cos(q) * rq, cy - Math.sign(cy) * rq + Math.sin(q) * rq]);
        }
      b.push(x, y + 2.25, -n, yaw);
      b.add('paint', ext(plate, 0.012, 0), [0, 0, 0.078], 0x7d8286);
      for (const q of [-0.22, 0.22]) b.box('steel', 0.9, 0.05, 0.03, [0, q, 0.06], 0x7e8387, 0.006);
      b.pop();
    }
  }
  /** Redraw the big direction signs: ticks on finished exits, the next one in yellow. */
  progress(done, next) {
    for (const id in this.signs) {
      const { tex, v, inA } = this.signs[id];
      tex.userData.redraw((c, w, h) => {
        c.fillStyle = GREEN;
        c.fillRect(0, 0, w, h);
        c.lineWidth = 8;
        c.strokeStyle = '#fff';
        rr(c, 14, 14, w - 28, h - 28, 34);
        c.stroke();
        c.fillStyle = '#fff';
        c.textAlign = 'left';
        c.font = F(800, 74);
        c.fillText(LABEL[id], 48, 78);
        const cx = w * 0.5;
        const cy = h * 0.6;
        const R = 74;
        c.lineCap = 'butt';
        const ex = v.children.map((k) => {
          const e = edgeOf(id, k);
          const q = e.pts[Math.min(8, e.pts.length - 1)];
          const a = Math.atan2(q[1] - v.n, q[0] - v.x);
          let t = a - inA + Math.PI / 2;
          const sub = (z) => [z, ...NODES[z].children.flatMap(sub)];
          const all = sub(k).every((z) => done.has(z));
          return { k, t, all, nx: sub(k).includes(next) && !all };
        });
        const col = (z) => (z.nx ? YEL : '#fff');
        for (const z of ex.sort((a, d) => a.nx - d.nx)) {
          c.strokeStyle = col(z);
          c.lineWidth = z.k === 'compete' || NODES[z.k].children.length ? 34 : 24;
          const l = R + 96;
          c.beginPath();
          c.moveTo(cx + Math.cos(z.t) * R, cy - Math.sin(z.t) * R);
          c.lineTo(cx + Math.cos(z.t) * l, cy - Math.sin(z.t) * l);
          c.stroke();
          c.fillStyle = col(z);
          c.save();
          c.translate(cx + Math.cos(z.t) * (l + 26), cy - Math.sin(z.t) * (l + 26));
          c.rotate(-z.t);
          c.beginPath();
          c.moveTo(8, 0);
          c.lineTo(-28, -29);
          c.lineTo(-28, 29);
          c.fill();
          c.restore();
        }
        c.strokeStyle = '#fff';
        c.lineWidth = 34;
        c.beginPath();
        c.moveTo(cx, cy + R);
        c.lineTo(cx, h - 44);
        c.stroke();
        c.lineWidth = 30;
        c.beginPath();
        c.arc(cx, cy, R, 0, 7);
        c.stroke();
        for (const z of ex) {
          const l = R + 142;
          const x = cx + Math.cos(z.t) * l;
          const y = cy - Math.sin(z.t) * l;
          const cs = Math.cos(z.t);
          const right = cs > 0.3;
          const left = cs < -0.3;
          let size = 50;
          c.font = F(700, size);
          c.fillStyle = col(z);
          const s = LABEL[z.k];
          let tw = c.measureText(s).width + (z.all ? 56 : 0);
          let room = right ? w - 40 - x : left ? x - 40 : 460;
          if (tw > room) {
            size = Math.max(30, (size * room) / tw);
            c.font = F(700, size);
            tw = c.measureText(s).width + (z.all ? 56 : 0);
          }
          c.textAlign = 'left';
          const x0 = right ? x + 6 : left ? x - tw - 6 : x - tw / 2;
          const y0 = y - (right || left ? 0 : 22);
          c.fillText(s, x0, y0);
          if (z.all) tick(c, x0 + tw - 20, y0 - 2, 36, YEL);
        }
      });
    }
  }
  /** Each junction's island carries an outsized milestone with the function's name. */
  islands() {
    for (const id of ['learn', 'compete', 'build', 'work']) {
      const v = NODES[id];
      const e = edgeOf(v.parent, id);
      const q = e.pts[e.pts.length - 1];
      const y = this.terrain.height(v.x, -v.n);
      const yaw = Math.atan2(q[1] - v.n, q[0] - v.x) + Math.PI / 2;
      const b = new Builder(this.kit);
      b.push(v.x, y - 0.1, -v.n, yaw);
      for (const [w, h, y0] of [
        [5.4, 0.36, 0.1],
        [4.2, 0.34, 0.44],
      ])
        b.box('sand', w, h, w * 0.62, [0, y0 + h / 2, 0], 0xf2dcc0, 0.05, 2);
      const Rw = 1.45;
      const sh = (y0, y1, r, cap) =>
        cap
          ? [[-r, y0], [r, y0], ...circle(r, 22, 0, y1, 0, Math.PI)]
          : [
              [-r, y0],
              [r, y0],
              [r, y1],
              [-r, y1],
            ];
      b.add('dressed', ext(sh(0.78, 3.15, Rw), 0.9, 0.06, { seg: 2 }), [0, 0, 0], 0xf6f3ea);
      b.add('dressed', ext(sh(3.15, 3.35, Rw + 0.02, true), 0.94, 0.06, { seg: 2, crease: 40 }), [0, 0, 0], 0xf2ab0c);
      b.pop();
      b.build(this.group, { from: 0, to: 2 });
      this.env.solid(v.x, -v.n, 2.4);
      const t = canvasTex(768, 640, (c, w, h) => {
        c.fillStyle = '#f4f1e8';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#15171a';
        c.textAlign = 'center';
        const s = LABEL[id];
        let f = 168;
        c.font = F(800, f);
        while (c.measureText(s).width > w - 60) c.font = F(800, (f -= 6));
        c.fillText(s, w / 2, 170);
        c.fillRect(60, 290, w - 120, 7);
        c.font = F(600, 62);
        v.children.forEach((k, i, a) => {
          const fs = a.length > 4 ? 50 : 62;
          c.font = F(600, fs);
          c.fillText(LABEL[k], w / 2, 340 + (i + 0.5) * (270 / a.length));
        });
      });
      for (const s of [1, -1]) {
        const m = panel(this.kit, 2.62, 2.18, t, { rough: 0.9, retro: 0.05 });
        m.position.set(v.x, y - 0.1, -v.n);
        m.rotation.y = yaw + (s < 0 ? Math.PI : 0);
        m.translateY(1.98);
        m.translateZ(0.455);
        this.group.add(m);
      }
      this.lamps.push({ x: v.x, y: y + 5, z: -v.n, r: 9, k: 0.5 });
    }
  }
  milestones() {
    const mk = (x, n, yaw, top, bot) => {
      const b = this.tile(x, n);
      const y = this.terrain.height(x, -n);
      b.push(x, y - 0.12, -n, yaw);
      b.add(
        'dressed',
        ext(
          [
            [-0.24, 0],
            [0.24, 0],
            [0.24, 0.62],
            [-0.24, 0.62],
          ],
          0.22,
          0.02,
        ),
        [0, 0, 0],
        0xf4f1e8,
      );
      b.add(
        'dressed',
        ext([[-0.25, 0.62], [0.25, 0.62], ...circle(0.25, 14, 0, 0.72, 0, Math.PI)], 0.235, 0.02, { crease: 40 }),
        [0, 0, 0],
        0xf2ab0c,
      );
      b.pop();
      const t = canvasTex(256, 300, (c, w, h) => {
        c.fillStyle = '#f4f1e8';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#15171a';
        c.textAlign = 'center';
        let f = 62;
        c.font = F(800, f);
        while (c.measureText(top).width > w - 20) c.font = F(800, (f -= 3));
        c.fillText(top, w / 2, 98);
        c.font = F(800, 100);
        c.fillText(bot, w / 2, 206);
      });
      const m = panel(this.kit, 0.44, 0.52, t, { rough: 0.9, retro: 0.06, reflect: false });
      m.position.set(x, y + 0.24, -n);
      m.rotation.y = yaw;
      m.translateZ(0.113);
      this.group.add(m);
      this.env.solid(x, -n, 0.3);
    };
    for (const e of EDGES) {
      const s = Math.min(e.len * 0.42, 70);
      const p = along(e, s);
      if (e.bridge && s > e.bridge.from - 6 && s < e.bridge.to + 6) continue;
      const o = 1;
      mk(
        p.x - p.dn * o * 4.7,
        p.n + p.dx * o * 4.7,
        Math.atan2(p.dn, p.dx) - Math.PI / 2,
        LABEL[e.b].replace(/\( \)/, '( )'),
        Math.round((e.len - s) / 10) * 10 + ' m',
      );
    }
  }

  /**
   * Two masonry walls hold the road's embankment back where the stream goes under it. Drawn looking at the wall, origin
   * on the water in the middle of the arch.
   */
  culvert() {
    const C = CULVERT;
    const B = this.terrain.brook;
    const r = C.r;
    const b = new Builder(this.kit);
    const R = rng(23);
    const dressed = (k) => {
      const v = (0.78 + R() * 0.3) * k;
      return [0.62 * v, 0.6 * v, 0.54 * v];
    };
    for (const [x, yaw] of [
      [C.east, Math.PI / 2],
      [C.west, -Math.PI / 2],
    ]) {
      const y = B.reduce((a, p) => (Math.abs(p.x - x) < Math.abs(a.x - x) ? p : a)).y;
      const cy = 0.72;
      const top = C.top + 0.12 - y;
      const hw = 7.6;
      b.push(x, y, -(-C.z), yaw);
      const hole = circle(r, 20, 0, cy, Math.PI, 0);
      const lit = [0.6, 0.53, 0.42];
      b.add(
        'stone',
        ext([[-hw, -1.4], [-r, -1.4], ...hole, [r, -1.4], [hw, -1.4], [hw, top], [-hw, top]], 0.56, 0.02, {
          crease: 25,
        }),
        [0, 0, -0.28],
        (px, py, pz) => {
          const k = Math.abs(px) < r + 0.06 && py < cy + r + 0.06 && pz < 0 ? 0.05 : py < 0 ? 0.42 : 1;
          return lit.map((v) => v * k);
        },
      );
      // no light at the far end
      b.add('matte', box(2 * r + 0.3, r + 2.4, 0.04), [0, 0.4, -0.54], [0.004, 0.005, 0.005]);
      const n = 13;
      const L = (Math.PI * r) / n;
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * (i + 0.5)) / n;
        const key = i === (n - 1) / 2;
        const h = key ? 0.56 : 0.42;
        b.add(
          'sand',
          rbox(h, L * (1 + (0.5 * h) / r) - 0.02, 0.24, 0.025),
          [Math.cos(a) * (r + h / 2 - 0.02), cy + Math.sin(a) * (r + h / 2 - 0.02), key ? 0.06 : 0.02, 0, 0, a],
          dressed(key ? 1.15 : 1),
        );
      }
      for (const o of [-1, 1])
        for (let i = 0; i < 3; i++)
          b.add(
            'sand',
            rbox(i % 2 ? 0.62 : 0.46, 0.42, 0.24, 0.025),
            [o * (r + (i % 2 ? 0.31 : 0.23) - 0.02), cy - 0.23 - i * 0.44, 0.02],
            dressed(i ? 0.5 : 0.9),
          );
      for (let u = -hw; u < hw - 0.1; ) {
        const w = Math.min(hw - u, 0.95 + R() * 0.5);
        b.add('sand', box(w - 0.025, 0.24, 0.78), [u + w / 2, top + 0.1 + R() * 0.015, -0.29], dressed(0.88));
        u += w;
      } // coping
      for (let u = -hw; u < hw - 0.1; u += 0.78) {
        const v = 0.75 + R() * 0.5;
        for (let k = 0; k < 2; k++)
          b.add(
            'stone',
            box(0.86 + R() * 0.2, 0.5, 0.72),
            [
              u + 0.4 + R() * 0.1,
              top - 0.24 + k * 0.05 + R() * 0.07,
              -0.86 - k * 0.55,
              R() * 0.7 - 0.35,
              0.1 + R() * 0.15,
            ],
            [0.17 * v, 0.2 * v, 0.075 * v],
          );
      } // mossy rubble closes the gap to the turf
      b.pop();
    }
    b.build(this.group, { from: 0, to: 3 });
  }
  /** Gravel in the bed and grass down to the water, in the maps the ground and the meadow are drawn from. */
  bed() {
    const T = this.terrain;
    const mask = T.u.uMask.value;
    const grass = T.u.uGrass.value;
    const m = mask.image.data;
    const g = grass.image.data;
    const set = (i, j, dirt) => {
      const x = i + 0.5 - 512;
      const z = j + 0.5 - 512;
      const k = (j * 1024 + i) * 4;
      const y = T.height(x, z);
      const sl = Math.abs(T.height(x + 1, z) - y) + Math.abs(T.height(x, z + 1) - y);
      m[k + 2] = dirt * 255;
      g[k] =
        255 *
        sm(0.1, 1.3, T.road(x, z)) *
        sm(0.75, 1.7, y) *
        (1 - sm(0.95, 1.5, sl)) *
        (1 - (0.72 * m[k]) / 255) *
        (1 - m[k + 1] / 255) *
        (1 - sm(0, 0.75, dirt));
    };
    for (const [x, z] of T.spikes)
      for (let j = z + 509; j < z + 516; j++) for (let i = x + 509; i < x + 516; i++) set(i, j, 0);
    for (const [k, [d2, p]] of T.strip) {
      const i = k % 1025;
      const j = (k / 1025) | 0;
      if (i > 1022 || d2 > 324) continue;
      const x = i + 0.5 - 512;
      const z = j + 0.5 - 512;
      const up = T.height(x, z) - p.y;
      const under = x > CULVERT.west + 1 && x < CULVERT.east - 1;
      set(
        i,
        j,
        under
          ? 0
          : sm(0.42, 0.05, up + (noise(x / 1.9, z / 1.9) - 0.5) * 0.5) * sm(p.r + 3.5, p.r + 1.5, Math.sqrt(d2)),
      );
    }
    T.strip = null;
    mask.needsUpdate = grass.needsUpdate = true;
  }

  stream() {
    const T = this.terrain;
    const C = CULVERT;
    const B = T.brook;
    const P = [];
    const uv = [];
    const fl = [];
    const I = [];
    let tau = 0;
    let prev = -1;
    B.forEach((p, i) => {
      const a = B[Math.max(0, i - 1)];
      const b = B[Math.min(B.length - 1, i + 1)];
      const u = B[Math.max(0, i - 2)];
      const v = B[Math.min(B.length - 1, i + 2)];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const L = Math.hypot(dx, dz) || 1;
      const st = clamp((u.y - v.y) / (v.s - u.s) / 0.32);
      if (i) tau += (p.s - a.s) / lerp(0.75, 3.0, st);
      if (p.x < C.east - 0.55 && p.x > C.west + 0.55) {
        prev = -1;
        return;
      } // under the road
      const w = p.r + 1.3 * sm(0.5, 3, Math.min(Math.abs(p.x - C.east), Math.abs(p.x - C.west)));
      const dark = p.x > 335 ? sm(C.east + 0.8, C.east - 0.5, p.x) : sm(C.west - 0.8, C.west + 0.5, p.x);
      const o = P.length / 3;
      for (let k = 0; k <= 6; k++) {
        const q = k / 3 - 1;
        P.push(p.x + (dz / L) * q * w, p.y, p.z - (dx / L) * q * w);
        uv.push(q * w, p.s);
        fl.push(st, tau, dark);
      }
      if (prev >= 0)
        for (let k = 0; k < 6; k++) {
          const c = prev + k;
          const d = o + k;
          I.push(c, d, c + 1, c + 1, d, d + 1);
        }
      prev = o;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('fl', new THREE.Float32BufferAttribute(fl, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    // fl: how fast it falls, seconds since the source (so the pattern moves with the water, however fast that is), how
    // deep inside the culvert
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...U, uEnd: { value: B[B.length - 1].s }, uHt: { value: T.tHeight } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 fl;
          varying vec3 vWPos, vN, vF;
          varying vec2 vU;
          void main() {
            vU = uv;
            vF = fl;
            vWPos = position;
            vN = normal;
            gl_Position = projectionMatrix * viewMatrix * vec4( position, 1. );
          }
        `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec3 vWPos, vN, vF;
            varying vec2 vU;
            uniform float uEnd;
            uniform sampler2D uHt;
            void main() {
              float dep = vWPos.y - textureLod( uHt, ( vWPos.xz + 512.5 ) / 1025., 0. ).r;
              if ( dep < -.02 ) discard;
              float fast = vF.x, t = vF.y - uTime;
              vec2 q = vec2( vU.x, t * 1.1 );
              vec2 n1 = texture2D( uNoise, q * vec2( .21, .080 ) + vWPos.xz * .012 ).rg - .5,
                  n2 = texture2D( uNoise, q.yx * vec2( .19, .47 ) + .37 ).gb - .5,
                  n3 = texture2D( uNoise, q * vec2( 1.13, .43 ) + n1 * .06 + .71 ).rg - .5;
              float st = texture2D( uNoise, vec2( vU.x * .42 + n2.x * .05, t * .07 ) ).g;
              vec3 V = cameraPosition - vWPos;
              float d = length( V );
              V /= d;
              float fine = smoothstep( 90., 12., d );
              vec2 g = n1 * 1.1 + n2 * .35 + n3 * .55 * fine;
              vec3 N = normalize( normalize( vN ) * sign( vN.y + 1e-3 ) + vec3( g.x, 0., g.y )
                  * mix( .20, .72, fast ) );
              float F = .02 + .98 * pow( 1. - max( dot( N, V ), 0. ), 5. );
              float sh = sunShadow( vWPos, vec3( 0., 1., 0. ) );
              vec3 L = skyIrradiance( vec3( 0., 1., 0. ) ) + uSunCol * max( uSunDir.y, .12 ) * sh
                  + lampLight( vWPos, N, .5 );
              // banks and trees stand around it, so only a steep look up finds the sky in it
              vec3 R = reflect( -V, N );
              R.y = abs( R.y );
              float el = R.y / max( length( R.xz ), .01 ) + n1.y * .22;
              vec3 rf = mix( L * vec3( .034, .043, .024 ), skyReflect( R, .22 ), smoothstep( .02, .95, el ) );
              float lace = n1.x * .9 + n2.x * .8 + n3.x * .9 + .5, edge = smoothstep( .16, .02, dep ),
                  foam = smoothstep( .0, .34, lace - .98 + fast * .62 + edge * .10 * fast )
                  * smoothstep( .10, .40, fast );
              foam = max( foam, smoothstep( .0, .26, st + n3.y * .35 - .74 + fast * .22 )
                  * smoothstep( .30, .85, fast ) );
              float sp2 = pow( max( dot( N, normalize( V + uSunDir ) ), 0. ), 110. );
              float T = exp( -max( dep, 0. ) * ( 1.35 + .75 / max( V.y, .25 ) ) );
              vec3 c = mix( L * vec3( .0058, .0135, .0105 ), rf, F ) + uSunCol * sp2 * sh * .4;
              c = mix( c, L * .23, foam * .85 );
              float al = mix( mix( 1. - T * .92, 1., F ), .90, foam ) * smoothstep( -.01, .06, dep )
                  * smoothstep( 4., 30., uEnd - vU.y - abs( vU.x ) * 1.6 - n1.x * 14. );
              c *= 1. - .93 * vF.z;
              al = mix( al, 1., vF.z );
              gl_FragColor = vec4( applyFog( c, vWPos ), al );
            }
          `,
      }),
    );
    m.renderOrder = 21;
    m.layers.enable(REFLECT_LAYER);
    this.group.add(m);
    this.streamPts = B.map((p) => [p.x, -p.z, p.y]);
  }
  /**
   * The first picture has been drawn and everything is planted: set stones and bushes that were placed on the ground
   * without the stream onto the ground that is there.
   */
  settled() {
    const T = this.terrain;
    const C = CULVERT;
    const life = this.kit.scene.children.find((g) => g.userData.life)?.userData.life;
    const B = T.brook;
    const near = (x, z) => {
      let d = 1e9;
      let q = B[0];
      for (const p of B) {
        const e = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (e < d) {
          d = e;
          q = p;
        }
      }
      return [Math.sqrt(d), q];
    };
    const was = (x, z) => {
      T.H = T.base;
      const h = T.height(x, z);
      T.H = T.G;
      return h;
    };
    const moved = (x, z) => Math.abs(T.height(x, z) - was(x, z)) > 0.01;
    const seat = (h, x, z, s) => {
      let y = 1e9;
      for (const [a, b] of [
        [0, 0],
        [0.55, 0],
        [-0.55, 0],
        [0, 0.55],
        [0, -0.55],
      ])
        y = Math.min(y, h(x + a * s, z + b * s));
      return Math.max(y, h(x, z) - s * 0.8);
    };
    const wall = (x, z) =>
      Math.abs(z - C.z) < 8 && (Math.abs(x - C.east + 0.8) < 1.3 || Math.abs(x - C.west - 0.8) < 1.3);
    if (life?.rocks) {
      const D = life.rocks.data;
      const foot = [
        [1, -2.3],
        [1, 2.5],
        [-1, -2.4],
        [-1, 2.2],
        [1, -3.6],
        [-1, 3.7],
        [1, 3.9],
        [-1, -3.5],
      ];
      for (let o = 0, n = 0; o < D.length; o += 8) {
        const x = D[o];
        const z = D[o + 2];
        let s = D[o + 3];
        let y0;
        if (!moved(x, z)) continue;
        y0 = seat(was, x, z, s);
        if (wall(x, z)) {
          const f = foot[n++];
          if (!f) {
            D[o + 3] = 0;
            continue;
          }
          D[o] = f[0] > 0 ? C.east + 0.7 + (n % 3) * 0.35 : C.west - 0.7 - (n % 3) * 0.35;
          D[o + 2] = C.z + f[1];
          const z2 = 0.42 + ((n * 0.37) % 0.4);
          y0 -= (D[o + 1] - y0) * (z2 / s - 1);
          D[o + 3] = s = z2;
        }
        D[o + 1] += seat((a, b) => T.height(a, b), D[o], D[o + 2], s) - y0;
      }
    }
    if (life?.plants)
      for (const k in life.plants.k) {
        const D = life.plants.k[k].data;
        const tall = k === 'reed' ? 0.15 : -0.05;
        for (let o = 0; o < D.length; o += 8) {
          if (D[o] < 225 || D[o + 2] < -10 || D[o + 2] > 45) continue;
          if (wall(D[o], D[o + 2])) {
            D[o + 3] = 0;
            continue;
          }
          const [d, p] = near(D[o], D[o + 2]);
          const deep = () => near(D[o], D[o + 2])[1].y - T.height(D[o], D[o + 2]) > tall;
          if (d > p.r + 4) {
            if (T.height(D[o], D[o + 2]) < -0.6) D[o + 3] = 0;
            if (moved(D[o], D[o + 2])) D[o + 1] = T.height(D[o], D[o + 2]) - 0.02;
            continue;
          }
          if (deep()) {
            const w = (p.r + 0.2 + (tall > 0 ? 0 : 0.45) + (o % 7) * 0.12) / (d || 1);
            D[o] = p.x + (D[o] - p.x) * w;
            D[o + 2] = p.z + (D[o + 2] - p.z) * w;
            if (deep()) D[o + 3] = 0;
          }
          D[o + 1] = T.height(D[o], D[o + 2]) - 0.02;
        }
      }
    for (const x of [C.east - 0.4, C.west + 0.4]) this.env.wall(x, C.z - 7.4, x, C.z + 7.4, 0.5);
  }
}
function join2(b, fn) {
  fn();
  const g = new THREE.Group();
  const was = b.kit.shadows;
  b.kit = { M: b.kit.M, shadows: { add() {} } };
  b.build(g, { shadow: false, reflect: false });
  b.kit.shadows = was;
  let P = [];
  let N = [];
  let C = [];
  let I = [];
  let k = 0;
  for (const m of g.children) {
    const a = m.geometry;
    P.push(...a.attributes.position.array);
    N.push(...a.attributes.normal.array);
    C.push(...a.attributes.color.array);
    for (const i of a.index.array) I.push(i + k);
    k += a.attributes.position.count;
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  o.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  o.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  o.setIndex(I);
  return o;
}
/** One geometry out of builder calls, for instancing. */
export const solo = (kit, fn) => {
  const b = new Builder(kit);
  return join2(b, () => fn(b));
};
