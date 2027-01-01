// The ground: a 1 km valley at 1 m detail, ringed by 8 km of mountains, with the road painted in from the graph.
import * as THREE from 'three';
import { std, Pass, rt, heightMap } from '../gfx/shared.js';
import { shaders, once } from '../gfx/shaders.js';
import { NODES, EDGES, ROAD_HALF, RING_HALF } from '../graph.js';
import { noise, fbm } from './plant.js';

const N = 1025;
const HALF = 512;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const LAYERS = 10;

/** Hand-placed ground: circles of paving or bare earth around landmarks. kind 1 = cobbles, 2 = dirt, 3 = mown lawn. */
export const PATCHES = [];

/**
 * Middle of the stream from its source to the lake, [x, z]. Between the two walls at x = 348.6 and 321.4 it runs
 * through a culvert under the road.
 */
const BROOK = [
  [527, 32],
  [518, 29],
  [505, 26],
  [495, 21],
  [485, 16.6],
  [476, 14.9],
  [468, 11.6],
  [459, 7],
  [450, 5.8],
  [441, 3.4],
  [432, -0.4],
  [423, 0.2],
  [414, 4.2],
  [405, 6.2],
  [397, 9.2],
  [389, 12.6],
  [381, 12.2],
  [373, 14.4],
  [365, 14.2],
  [357, 11.8],
  [350, 12.5],
  [335, 12.5],
  [320, 12.5],
  [313, 15.6],
  [306, 19.6],
  [298, 21.6],
  [290, 21.4],
  [283, 23.4],
  [276, 23.8],
  [268, 22.2],
  [260, 21],
  [251, 20.4],
  [240, 20],
  [227, 20],
];
export const CULVERT = { east: 348.6, west: 321.4, z: 12.5, r: 1.4, top: 11.4 };

export class Terrain {
  /** Two height maps: `valley` with one metre per pixel, and `range`, the land around it, with eight. */
  static async fetch(base) {
    const map = async (name, lo, hi) => {
      const q = await heightMap(`${base}${name}.png`);
      const h = new Float32Array(q.length);
      const k = (hi - lo) / 65535;
      for (let i = 0; i < q.length; i++) h[i] = lo + q[i] * k;
      return h;
    };
    const t = new Terrain();
    [t.H, t.O] = await Promise.all([map('valley', -13.5, 194.761474609375), map('range', -13.5, 946.1363525390625)]);
    t.ON = 1025;
    t.OC = 8;
    return t;
  }
  outerHeight(x, z) {
    const W = this.ON;
    const u = clamp((x + 4096) / this.OC, 0, W - 1.001);
    const v = clamp((z + 4096) / this.OC, 0, W - 1.001);
    const i = u | 0;
    const j = v | 0;
    const a = u - i;
    const b = v - j;
    const k = j * W + i;
    const O = this.O;
    return (O[k] * (1 - a) + O[k + 1] * a) * (1 - b) + (O[k + W] * (1 - a) + O[k + W + 1] * a) * b;
  }
  height(x, z) {
    const u = x + HALF;
    const v = z + HALF;
    if (!(u >= 0 && v >= 0 && u < N - 1 && v < N - 1)) return this.outerHeight(x, z);
    const i = u | 0;
    const j = v | 0;
    const a = u - i;
    const b = v - j;
    const k = j * N + i;
    const H = this.H;
    return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + N] * (1 - a) + H[k + N + 1] * a) * b;
  }
  normal(x, z, out = new THREE.Vector3(), e = 1) {
    return out
      .set(this.height(x - e, z) - this.height(x + e, z), 2 * e, this.height(x, z - e) - this.height(x, z + e))
      .normalize();
  }

  /** Signed distance to the road edge (negative on it), centre-line offset and dash phase, 1 m per texel. */
  buildRoads() {
    const W = 1024;
    const K = W * W;
    const acc = new Float32Array(K);
    const lat = new Float32Array(K).fill(99);
    const best = new Float32Array(K).fill(1e9);
    const ph = new Float32Array(K);
    const mk = new Float32Array(K);
    const one = new Float32Array(K).fill(1e9);
    const SOFT = 1.9;
    const flush = (list) => {
      for (const k of list) {
        acc[k] += Math.exp(-one[k] / SOFT);
        one[k] = 1e9;
      }
    };
    for (const e of EDGES) {
      const seen = [];
      for (let i = 1; i < e.pts.length; i++) {
        const [ax, an] = e.pts[i - 1];
        const [bx, bn] = e.pts[i];
        const az = -an;
        const bz = -bn;
        const dx = bx - ax;
        const dz = bz - az;
        const L = Math.hypot(dx, dz) || 1;
        const ux = dx / L;
        const uz = dz / L;
        const R = 17;
        const onBridge = e.bridge && e.s[i] > e.bridge.from && e.s[i] < e.bridge.to;
        if (onBridge) continue;
        const i0 = Math.max(0, Math.floor(Math.min(ax, bx) + HALF - R));
        const i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx) + HALF + R));
        const j0 = Math.max(0, Math.floor(Math.min(az, bz) + HALF - R));
        const j1 = Math.min(W - 1, Math.ceil(Math.max(az, bz) + HALF + R));
        for (let j = j0; j <= j1; j++)
          for (let ii = i0; ii <= i1; ii++) {
            const px = ii + 0.5 - HALF - ax;
            const pz = j + 0.5 - HALF - az;
            const t = clamp(px * ux + pz * uz, 0, L);
            const qx = px - ux * t;
            const qz = pz - uz * t;
            const d = Math.hypot(qx, qz);
            if (d > R) continue;
            const k = j * W + ii;
            const dd = d - ROAD_HALF;
            if (one[k] === 1e9) seen.push(k);
            if (dd < one[k]) one[k] = dd;
            if (dd < best[k]) {
              best[k] = dd;
              const s = e.s[i - 1] + t;
              lat[k] = px * uz - pz * ux;
              ph[k] = (s / 9) * Math.PI * 2;
              mk[k] = sm(5, 13, s) * sm(5, 13, e.len - s);
            }
          }
      }
      flush(seen);
    }
    for (const id in NODES) {
      const v = NODES[id];
      if (!v.R) continue;
      const cz = -v.n;
      const Q = v.R + 18;
      const seen = [];
      for (let j = Math.floor(cz + HALF - Q); j <= cz + HALF + Q; j++)
        for (let i = Math.floor(v.x + HALF - Q); i <= v.x + HALF + Q; i++) {
          if (i < 0 || j < 0 || i >= W || j >= W) continue;
          const px = i + 0.5 - HALF - v.x;
          const pz = j + 0.5 - HALF - cz;
          const r = Math.hypot(px, pz);
          const d = Math.abs(r - v.R) - RING_HALF;
          const k = j * W + i;
          if (d > 15) continue;
          seen.push(k);
          one[k] = d;
          if (d < best[k] + 0.4 || Math.abs(r - v.R) < RING_HALF + 1) {
            best[k] = d;
            lat[k] = r - v.R + 40;
            ph[k] = Math.atan2(pz, px) * Math.round((v.R * 2 * Math.PI) / 9);
            mk[k] = 1;
          }
        }
      flush(seen);
    }
    this.roadD = new Float32Array(K);
    const data = new Uint16Array(K * 4);
    const hf = THREE.DataUtils.toHalfFloat;
    for (let k = 0; k < K; k++) {
      const d = acc[k] > 1e-9 ? -SOFT * Math.log(acc[k]) : 16;
      this.roadD[k] = d;
      data[k * 4] = hf(clamp(d, -8, 16));
      data[k * 4 + 1] = hf(clamp(lat[k], -20, 60));
      data[k * 4 + 2] = hf(Math.cos(ph[k]) * mk[k]);
      data[k * 4 + 3] = hf(Math.sin(ph[k]) * mk[k]);
    }
    const t = new THREE.DataTexture(data, W, W, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
  /**
   * The baked cliffs are one metre wide and tens of metres high, so along a curve they turn into a flight of upright
   * plates. Give them a foot, a wandering edge and buttresses instead; and break up the even furrows on the north
   * slope. Roads, stops and the stream keep their ground. The old heights stay in `was` until the forest stands.
   */
  weather() {
    const H0 = (this.was = this.H);
    const H = (this.H = H0.slice());
    const K = 9;
    const w = new Map();
    const x1 = 225 + HALF;
    const z0 = HALF - 60;
    const z1 = HALF + 176;
    const at = (x, z) => {
      const i = x | 0;
      const j = z | 0;
      const a = x - i;
      const b = z - j;
      const k = j * N + i;
      return (H0[k] * (1 - a) + H0[k + 1] * a) * (1 - b) + (H0[k + N] * (1 - a) + H0[k + N + 1] * a) * b;
    };
    for (let j = z0; j < z1; j++)
      for (let i = 140; i < x1; i++) {
        const k = j * N + i;
        const h = H0[k];
        const s = Math.max(Math.abs(H0[k + 1] - h), Math.abs(H0[k + N] - h));
        if (s < 2.2) continue;
        for (let b = -K; b <= K; b++)
          for (let a = -K; a <= K; a++) {
            const v = 1 - Math.hypot(a, b) / K;
            const q = k + b * N + a;
            if (v > 0 && v > (w.get(q) || 0)) w.set(q, v);
          }
      }
    const G = [-3, -2, -1, 0, 1, 2, 3].map((d) => Math.exp((-d * d) / 3.6));
    const gs = G.reduce((a, b) => a + b) ** 2;
    for (const [k, v] of w) {
      const i = k % N;
      const j = (k / N) | 0;
      const x = i - HALF;
      const z = j - HALF;
      let c = sm(0, 0.45, v) * sm(2.5, 7, this.road(x, z));
      if (c <= 0) continue;
      for (const id in NODES) {
        const n = NODES[id];
        if (n.R) c *= sm(n.R + 5, n.R + 9, Math.hypot(x - n.x, z + n.n));
      }
      const u = i + ((fbm(x / 19 + 7, z / 19, 2) - 0.5) * 9 + (noise(x / 5.3, z / 5.3 + 40) - 0.5) * 2.6) * v;
      const t = j + ((fbm(x / 19 + 50, z / 19 + 9, 2) - 0.5) * 9 + (noise(x / 5.3 + 90, z / 5.3) - 0.5) * 2.6) * v;
      let h = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) h += at(u + a, t + b) * G[a + 3] * G[b + 3];
      H[k] += (h / gs - H0[k]) * c;
    }
    // north slope: a wide average, let through in patches
    const J = 170;
    const Q = 6;
    const S = new Float64Array((J + 1) * (N + 1));
    for (let j = 0; j < J; j++) {
      let r = 0;
      for (let i = 0; i < N; i++) {
        r += H0[j * N + i];
        S[(j + 1) * (N + 1) + i + 1] = S[j * (N + 1) + i + 1] + r;
      }
    }
    for (let j = 24; j < J - Q; j++)
      for (let i = 24; i < N - 24; i++) {
        const e = Math.min(j - 24, i - 24, N - 25 - i, J - Q - j);
        const k = j * N + i;
        const a =
          (S[(j + Q + 1) * (N + 1) + i + Q + 1] -
            S[(j - Q) * (N + 1) + i + Q + 1] -
            S[(j + Q + 1) * (N + 1) + i - Q] +
            S[(j - Q) * (N + 1) + i - Q]) /
          (2 * Q + 1) ** 2;
        H[k] += (a - H0[k]) * sm(0, 22, e) * (0.62 + 0.38 * sm(0.62, 0.42, fbm(i / 44, j / 44 + 20, 3)));
      }
  }

  /**
   * Last corrections to the ground: loose spikes on the beach come off and the stream gets a bed. Everything that grows
   * or lies about is still placed by throwing dice on the ground without them, or one stone more or less would move
   * every tree in the valley: see `settle`.
   */
  mend() {
    const D = (this.dice = this.H);
    const H = (this.H = this.G = D.slice());
    const W = N - 1;
    const bad = [];
    this.spikes = [];
    // a sample that stands out over its surroundings on every side is not a hill
    for (let j = 3; j < W - 2; j++)
      for (let i = 3; i < W - 2; i++) {
        const k = j * N + i;
        const h = D[k] - 0.9;
        if (
          h > D[k + 2] &&
          h > D[k - 2] &&
          h > D[k + 2 * N] &&
          h > D[k - 2 * N] &&
          h > D[k + 2 * N + 2] &&
          h > D[k - 2 * N - 2] &&
          h > D[k + 2 * N - 2] &&
          h > D[k - 2 * N + 2] &&
          this.road(i - HALF, j - HALF) > 6
        )
          bad.push(k);
      }
    for (const k of bad) {
      let a = 0;
      let n = 0;
      for (let b = -3; b <= 3; b++)
        for (let c = -3; c <= 3; c++) {
          const q = k + b * N + c;
          const w = 1 / (b * b + c * c || 1);
          if (!bad.includes(q)) {
            a += D[q] * w;
            n += w;
          }
        }
      H[k] = a / n;
      this.spikes.push([(k % N) - HALF, ((k / N) | 0) - HALF, D[k], H[k]]);
    }
    this.stream(D, H);
  }
  /**
   * The stream: level, width and bed. Where the ground is too high for the water it gets a valley, held back on both
   * sides of the road by the walls of the culvert.
   */
  stream(D, H) {
    const P = (this.brook = []);
    const C = CULVERT;
    const at = (x, z) => {
      this.H = D;
      const h = this.height(x, z);
      this.H = H;
      return h;
    };
    const B = BROOK;
    const cr = (a, b, c, d, t) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    for (let i = 1, s = 0; i < B.length - 2; i++) {
      const n = Math.ceil(Math.hypot(B[i + 1][0] - B[i][0], B[i + 1][1] - B[i][1]));
      for (let k = 0; k < n; k++) {
        const [x, z] = [0, 1].map((c) => cr(B[i - 1][c], B[i][c], B[i + 1][c], B[i + 2][c], k / n));
        const o = P[P.length - 1];
        if (o) s += Math.hypot(x - o.x, z - o.z);
        P.push({ x, z, s });
      }
    }
    // it runs a little below the meadow, or on the bed it always had west of the road, and never uphill
    let lo = 1e9;
    for (const p of P) {
      let g = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) g += at(p.x + a * 1.4, p.z + b * 1.4) / 9;
      lo = Math.min(lo, p.x > C.west ? g - 0.34 : g + 0.24);
      p.w = Math.max(0.02, lo);
    }
    {
      const a = P.findIndex((p) => p.x < 409);
      const b = P.findIndex((p) => p.x < 316);
      const wa = P[a].w;
      const wb = Math.min(7.42, P[b].w);
      for (let i = a; i < P.length; i++)
        P[i].w = i < b ? wa + ((wb - wa) * (P[i].s - P[a].s)) / (P[b].s - P[a].s) : Math.min(P[i].w, wb);
    }
    const even = P.map((_, i) => {
      let a = 0;
      let n = 0;
      for (let k = Math.max(0, i - 4); k <= Math.min(P.length - 1, i + 4); k++) {
        a += P[k].w;
        n++;
      }
      return a / n;
    });
    P.forEach((p, i) => {
      const t = clamp(i + 0.85 * Math.sin(p.s * 0.52) + 1.5 * Math.sin(p.s * 0.31 + 1), 0, P.length - 1.001);
      const k = t | 0;
      p.y = even[k] + (even[k + 1] - even[k]) * (t - k);
    }); // now a pool, now a riffle
    for (const p of P) {
      const pond = Math.exp(-(((p.x - 412) / 9) ** 2));
      const gate =
        sm(2.5, 9, Math.min(Math.abs(p.x - C.east), Math.abs(p.x - C.west))) * (p.x < C.east && p.x > C.west ? 0 : 1);
      p.r =
        C.r +
        0.1 +
        (0.75 + 0.45 * Math.sin(p.s * 0.21) + 0.3 * Math.sin(p.s * 0.37 + 1) + 2.6 * pond + 1.6 * sm(0.5, 0.05, p.y)) *
          gate;
    }
    // nearest point of the course for every cell of a strip along it
    const R = 22;
    const near = new Map();
    for (const p of P)
      for (let j = Math.ceil(p.z - R); j <= p.z + R; j++)
        for (let i = Math.ceil(p.x - R); i <= Math.min(511, p.x + R); i++) {
          const d = (i - p.x) ** 2 + (j - p.z) ** 2;
          const k = (j + HALF) * N + i + HALF;
          const o = near.get(k);
          if (d < R * R && !(o && o[0] <= d)) near.set(k, [d, p]);
        }
    this.strip = near;
    for (const [k, [d2, p]] of near) {
      const x = (k % N) - HALF;
      const z = ((k / N) | 0) - HALF;
      const inside = x < 347.5 && x > 322.5;
      const rd = this.road(x, z);
      const g = D[k];
      if (rd < 1.6) continue;
      const e = inside ? (x > 335 ? 347 - x : x - 323) : 0;
      const a = (inside ? Math.abs(z - C.z) : Math.sqrt(d2)) - p.r;
      const f = noise(x / 7 + 3, z / 7 + 11) * 0.6 + noise(x / 2.6, z / 2.6 + 30) * 0.4;
      const m = 0.58 + 0.3 * f;
      let h =
        a < 0
          ? p.y - 0.1 - 0.46 * (1 - (1 + a / p.r) ** 2) - 0.1 * f
          : p.y - 0.1 + a * m + ((0.5 * a * a) / (a + 5)) * m * 0.3;
      if (inside) h = Math.max(h, C.top) + e * 0.62;
      const q = clamp((g - p.y) * 0.3, 0.12, 1.5);
      const t = clamp(0.5 + (0.5 * (g - h)) / q, 0, 1);
      const v = g + (h - g) * t - q * t * (1 - t); // a rounded edge where bank and meadow meet
      if (v < g) H[k] = g + (v - g) * sm(1.6, 3.6, rd);
    }
  }
  /** From here on the corrected ground counts, or (false) the one for the dice. */
  settle(on = true) {
    if (this.dice) this.H = on ? this.G : this.dice;
  }

  /** Distance from the road edge in metres, negative on the road. */
  road(x, z) {
    const i = (x + HALF) | 0;
    const j = (z + HALF) | 0;
    return i < 0 || j < 0 || i > 1023 || j > 1023 ? 16 : this.roadD[j * 1024 + i];
  }

  build(renderer, q, ground) {
    this.q = q;
    this.tRoad = this.buildRoads();
    this.weather();
    this.mend();
    this.group = new THREE.Group();
    this.group.name = 'terrain';
    const tH = new THREE.DataTexture(this.H, N, N, THREE.RedFormat, THREE.FloatType);
    tH.needsUpdate = true;
    const tO = new THREE.DataTexture(this.O, this.ON, this.ON, THREE.RedFormat, THREE.FloatType);
    tO.needsUpdate = true;
    const nrm = rt(N, N, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const onrm = rt(this.ON, this.ON, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const NP = /* glsl */ `
      uniform sampler2D uH;
      uniform int uN;
      uniform float uC;
      float h( ivec2 p ) { return texelFetch( uH, clamp( p, ivec2( 0 ), ivec2( uN - 1 ) ), 0 ).r; }
      // how much sky the ground around hides: only what rises in front of the surface counts. What lies behind it (the
      // slope itself) a tilted face never sees anyway, and uIrr already knows that
      void main() {
        ivec2 p = ivec2( gl_FragCoord.xy );
        float c = h( p );
        vec2 g = vec2( h( p + ivec2( 1, 0 ) ) - h( p - ivec2( 1, 0 ) ),
            h( p + ivec2( 0, 1 ) ) - h( p - ivec2( 0, 1 ) ) ) / ( 2. * uC );
        float a = 0., cv = 0.;
        vec3 n = normalize( vec3( -g.x, 1., -g.y ) );
        for ( int k = 0; k < 24; k ++ ) {
          float t = float( k ) * 2.39996, r = 1.5 + sqrt( float( k ) / 24. ) * 26.;
          vec2 o_ = vec2( cos( t ), sin( t ) ) * r;
          ivec2 q = ivec2( o_ );
          float d = h( p + q ) - c;
          a += clamp( min( dot( vec3( float( q.x ) * uC, d, float( q.y ) * uC ), n ), d ) / ( r * uC ) - .08, 0., 1. );
          if ( k < 8 ) cv += d / ( r * uC );
        }
        o = vec4( g, clamp( 1. - a / 24. * 1.9, 0., 1. ), .5 + cv / 8. );
      }
    `;
    const np = new Pass(NP, { uH: { value: tH }, uN: { value: N }, uC: { value: 1 } });
    this.ready = once([np], () => {
      np.render(renderer, nrm);
      np.u.uH.value = tO;
      np.u.uN.value = this.ON;
      np.u.uC.value = this.OC;
      np.render(renderer, onrm);
    });
    const half = new Uint16Array(N * N);
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(this.H[i]);
    this.tHeight = new THREE.DataTexture(half, N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.tHeight.minFilter = this.tHeight.magFilter = THREE.LinearFilter;
    this.tHeight.needsUpdate = true;
    this.tNormal = nrm.texture;
    const u = (this.u = {
      uAlb: { value: ground.alb },
      uNrm: { value: ground.nrm },
      uTN: { value: nrm.texture },
      uRoad: { value: this.tRoad },
      uMask: { value: null },
      uGrass: { value: null },
    });
    this.mat = this.material(u, false);
    this.matOuter = this.material({ ...u, uTN: { value: onrm.texture } }, true);
    this.chunks();
    this.outerMesh();
    Terrain.now = this; // the forest asks how the ground under each tree is tilted
    this.settle(false);
    return this;
  }

  material(uniforms, outer) {
    const HEAD = /* glsl */ `
      uniform sampler2DArray uAlb, uNrm;
      uniform sampler2D uTN, uRoad, uMask, uGrass;
      vec3 tC, tN;
      float tR, tA, tS = 1.;
      vec4 bA, bN;
      // two offset copies blended by low-frequency noise, so the scan never visibly repeats
      void lay( float L, vec2 uv, vec2 dx, vec2 dy, float k ) {
        float f = fract( k ), i = floor( k );
        vec2 a = sin( vec2( 3., 7. ) * i ), b = sin( vec2( 3., 7. ) * ( i + 1. ) );
        vec4 A = textureGrad( uAlb, vec3( uv + a, L ), dx, dy ), B = textureGrad( uAlb, vec3( uv + b, L ), dx, dy );
        float t = smoothstep( .25, .75, f + ( B.a - A.a ) * .35 );
        bA = mix( A, B, t );
        bN = mix( textureGrad( uNrm, vec3( uv + a, L ), dx, dy ), textureGrad( uNrm, vec3( uv + b, L ), dx, dy ), t );
        bA.rgb *= bA.rgb;
        bN.xy = bN.xy * 2. - 1.;
      }
      vec3 lC, lN, sC, sN;
      float lW, lR, lH, lAO, sW;
      void add( float w, vec3 n, float str ) {
        float h = clamp( w + ( bA.a - .5 ) * .55 * smoothstep( 0., .25, w ) * smoothstep( 1., .75, w ), 0., 1. );
        h *= h;
        sC += bA.rgb * h;
        sN += n * h;
        tR += bN.z * h;
        tA += bN.w * h;
        sW += h;
      }
    `;
    // the mountains around the map: rock, snow, woods painted as crowns
    const FAR = /* glsl */ `
      float hgt = P.y, sn = smoothstep( 400., 560., hgt + ( n1.r - .5 ) * 260. + ( n2.r - .5 ) * 220. - slope * 330.
          + G.w * 40. ), rk = smoothstep( .16, .34, slope + ( n1.g - .5 ) * .16 + smoothstep( 260., 520., hgt ) * .2 ),
          wood = ( 1. - rk ) * smoothstep( 430., 250., hgt + ( n2.r - .5 ) * 200. )
          * smoothstep( .42, .56, n2.r * .5 + n1.r * .5 + .06 );
      vec3 bw = pow( abs( Nw ), vec3( 4. ) );
      bw /= bw.x + bw.y + bw.z;
      float s = .021;
      vec3 c = vec3( 0. );
      vec3 nn = vec3( 0. );
      lay( 4., P.xz * s, dx * s, dy * s, k );
      vec4 rA = bA, rN = bN;
      vec2 q = bw.x > bw.z ? P.zy : P.xy, qx = dFdx( q ), qy = dFdy( q );
      lay( 4., q * s, qx * s, qy * s, k );
      rA = mix( rA, bA, clamp( ( bw.x + bw.z ) * 1.6, 0., 1. ) );
      rN = mix( rN, bN, clamp( ( bw.x + bw.z ) * 1.6, 0., 1. ) );
      vec3 rock = mix( vec3( dot( rA.rgb, vec3( .333 ) ) ), rA.rgb, .30 ) * vec3( 1.02, 1.0, .98 ) * 1.05
          * ( .72 + .56 * n1.r );
      lay( 0., P.xz * .045, dx * .045, dy * .045, k );
      vec3 grs = bA.rgb * vec3( 1.25, 1.28, .85 ) * ( .7 + .7 * n2.r );
      float cn = texture2D( uNoise, P.xz * .045 ).b;
      // crowns: light on top, dark in the gaps
      vec3 trees = mix( vec3( .034, .062, .018 ), vec3( .062, .078, .022 ), n1.g ) * ( 1.42 - 1.15 * cn )
          * ( .7 + .6 * n1.r );
      tC = mix( mix( grs, trees, wood ), rock, rk );
      tC = mix( tC, vec3( .80, .84, .90 ) * ( .9 + .2 * rA.a ), sn );
      tR = mix( .95, .62, sn );
      tA = mix( G.z, 1., .15 );
      vec2 bump = rN.xy * ( rk * .9 + sn * .25 ) + ( vec2( cn - texture2D( uNoise, P.xz * .045 + vec2( .012, 0. ) ).b,
          cn - texture2D( uNoise, P.xz * .045 + vec2( 0., .012 ) ).b ) ) * -3.2 * wood * ( 1. - sn );
      tS = 1. - .92 * wood * ( 1. - sn );
      tN = normalize( Nw + vec3( bump.x, 0., bump.y ) );
    `;
    // the ground one drives on: road, cobbles, gravel, shore, grass, forest floor and cliffs, each from its own scan
    const NEAR = /* glsl */ `
      vec4 rd = texture2D( uRoad, ( P.xz + 512. ) / 1024. );
      vec4 mask = texture2D( uMask, ( P.xz + 512. ) / 1024. );
      float edge = rd.r + ( n1.g - .5 ) * .5 + ( texture2D( uNoise, P.xz * .09 ).g - .5 ) * .35,
          onRoad = smoothstep( .10, -.10, edge ), gravel = smoothstep( 1.5, .15, rd.r + ( n1.r - .5 ) * 2.4 )
          * ( 1. - onRoad ), cob = smoothstep( .35, .65, mask.g + ( n1.g - .5 ) * .25 ) * ( 1. - onRoad );
      gravel = max( gravel, smoothstep( .25, .75, mask.b + ( n1.r - .5 ) * .5 ) * ( 1. - onRoad ) ) * ( 1. - cob );
      float shore = smoothstep( 1.15, .35, P.y + ( n1.r - .5 ) * 1.1 ) * ( 1. - onRoad ),
          rk = smoothstep( .20, .36, slope + ( n1.g - .5 ) * .14 ) * ( 1. - onRoad ),
          wood = smoothstep( .25, .7, mask.r + ( n1.r - .5 ) * .5 ) * ( 1. - rk );
      float free = 1. - max( max( onRoad, cob ), max( gravel, shore ) );
      float g0 = free * ( 1. - rk ) * ( 1. - wood ), pt = smoothstep( .40, .66, n1.r * .55 + n2.r * .45 );
      if ( g0 * ( 1. - pt ) > .01 ) {
        float s = .34;
        lay( 0., P.xz * s, dx * s, dy * s, k );
        bA.rgb *= vec3( 1.30, 1.30, .78 );
        add( g0 * ( 1. - pt ), vec3( bN.x, 0., bN.y ), 1. );
      }
      if ( g0 * pt > .01 ) {
        float s = .30;
        lay( 1., P.xz * s, dx * s, dy * s, k );
        bA.rgb *= vec3( .66, .74, .42 );
        add( g0 * pt, vec3( bN.x, 0., bN.y ), 1. );
      }
      if ( free * wood > .01 ) {
        float s = .33;
        lay( 2., P.xz * s, dx * s, dy * s, k );
        bA.rgb *= vec3( .72, .74, .62 );
        add( free * wood, vec3( bN.x, 0., bN.y ), 1. );
      }
      if ( gravel > .01 ) {
        float s = .36;
        lay( 3., P.xz * s, dx * s, dy * s, k );
        bA.rgb *= .78;
        add( gravel, vec3( bN.x, 0., bN.y ), 1. );
      }
      if ( shore > .01 ) {
        float s = .42;
        lay( 6., P.xz * s, dx * s, dy * s, k );
        bA.rgb *= .82;
        add( shore * ( 1. - gravel ) * ( 1. - cob ), vec3( bN.x, 0., bN.y ), 1. );
      }
      // bare rock is projected from three sides; a side is only read where the slope really shows it, which is one of
      // them almost everywhere
      if ( free * rk > .01 ) {
        vec3 w3 = pow( abs( Nw ) * vec3( 1.12, .92, 1.12 ), vec3( 5. ) ) * ( .7 + .6 * vec3( n1.g, n1.r, n1.b ) );
        w3 /= w3.x + w3.y + w3.z;
        w3 = smoothstep( .16, .84, w3 );
        w3 /= w3.x + w3.y + w3.z;
        vec4 cA = vec4( 0. );
        vec3 cN = vec3( 0. );
        vec2 cM = vec2( 0. );
        float gy = smoothstep( .3, .7, n2.r + slope * .5 ), dyx = dFdx( P.y ), dyy = dFdy( P.y );
        for ( int i = 0; i < 3; i ++ ) {
          float w = i == 0 ? w3.x : i == 1 ? w3.y : w3.z;
          if ( w < .004 ) continue;
          vec2 q = i == 0 ? P.zy : i == 1 ? P.xz : P.xy, qx = i == 0 ? vec2( dx.y, dyx ) : i == 1 ? dx
              : vec2( dx.x, dyx ), qy = i == 0 ? vec2( dy.y, dyy ) : i == 1 ? dy : vec2( dy.x, dyy );
          float s = .062, kv = i == 1 ? k : k + P.y * .11;
          lay( 5., q * s, qx * s, qy * s, kv );
          vec4 fA = bA, fN = bN;
          if ( gy > .01 ) {
            s = .021;
            lay( 4., q * s, qx * s, qy * s, kv );
            fA.rgb = mix( fA.rgb, mix( vec3( dot( bA.rgb, vec3( .333 ) ) ), bA.rgb, .35 ), gy * .75 );
            fN = mix( fN, bN, gy * .6 );
          }
          cA += fA * w;
          cM += fN.zw * w;
          cN += ( i == 0 ? vec3( 0., fN.y, fN.x ) : i == 1 ? vec3( fN.x, 0., fN.y ) : vec3( fN.xy, 0. ) ) * w;
        }
        bA = cA;
        bA.rgb *= .84;
        bN.zw = cM;
        add( free * rk, cN * 1.3, 1. );
      }
      if ( cob > .01 ) {
        float s = .40;
        vec2 uv = P.xz * s;
        bA = textureGrad( uAlb, vec3( uv, 9. ), dx * s, dy * s );
        bN = textureGrad( uNrm, vec3( uv, 9. ), dx * s, dy * s );
        bA.rgb *= bA.rgb * .8;
        bN.xy = bN.xy * 2. - 1.;
        add( cob, vec3( bN.x, 0., bN.y ), 1. );
      }
      if ( onRoad > .01 ) {
        float s = .27;
        // the scan has a strip without cracks. The road is laid from that alone, course beside course, each from
        // another
        // place along it, so nothing repeats
        float cx = P.x * s / .2, ci = floor( cx ), cf = cx - ci;
        vec2 ax = dx * s, ay = dy * s;
        vec3 cu = vec3( .175 + cf * .2, P.z * s + fract( sin( ci * 12.99 ) * 437.5 ), 7. );
        bA = textureGrad( uAlb, cu, ax, ay );
        bN = textureGrad( uNrm, cu, ax, ay );
        // its own soft stains (what a blurred read shows) come out, or they would line up in rows from afar
        vec4 lA = textureLod( uAlb, cu, 5. ), lN = textureLod( uNrm, cu, 5. );
        if ( cf < .4 ) {
          cu = vec3( .375 + cf * .2, P.z * s + fract( sin( ( ci - 1. ) * 12.99 ) * 437.5 ), 7. );
          vec4 A = textureGrad( uAlb, cu, ax, ay );
          float t = smoothstep( .04, .36, cf + ( bA.a - A.a ) * .3 );
          bA = mix( A, bA, t );
          bN = mix( textureGrad( uNrm, cu, ax, ay ), bN, t );
          lA = mix( textureLod( uAlb, cu, 5. ), lA, t );
          lN = mix( textureLod( uNrm, cu, 5. ), lN, t );
        }
        bA.rgb = max( bA.rgb + ( .345 - lA.g ) * .9, .05 );
        bA.a += ( .64 - lA.a ) * .9;
        bN.xyz += ( vec3( .5, .5, 0.77 ) - lN.xyz ) * .9;
        bA.rgb *= bA.rgb;
        bN.xy = bN.xy * 2. - 1.;
        // old stretches, few and short, keep their cracks
        float crk = smoothstep( .60, .68, textureLod( uNoise, P.xz * .0083 + .13, 0. ).r );
        if ( crk > .01 ) {
          vec4 cA = bA, cN = bN;
          lay( 7., P.xz * s, ax, ay, k );
          bA = mix( cA, bA, crk );
          bN = mix( cN, bN, crk );
        }
        float worn = textureGrad( uNoise, P.xz * .021 + .7, dx * .021, dy * .021 ).g,
            foot = length( dx ) + length( dy ), mott = textureGrad( uNoise, P.xz * .31, dx * .31, dy * .31 ).g - .5;
        // single polished stones catch a low sun; far off they would only flicker
        float glint = smoothstep( .30, .55, bA.g ) * smoothstep( .012, .003, foot );
        bA.rgb *= ( .55 + .35 * worn ) * ( 1. + .30 * mott ) * vec3( 1., .99, .97 );
        bN.z = mix( bN.z, .72, .3 ) - .30 * glint;
        ivec2 ri = ivec2( floor( P.xz + 511.5 ) );
        vec4 gs = vec4( texelFetch( uRoad, ri, 0 ).g, texelFetch( uRoad, ri + ivec2( 1, 0 ), 0 ).g,
            texelFetch( uRoad, ri + ivec2( 0, 1 ), 0 ).g, texelFetch( uRoad, ri + ivec2( 1 ), 0 ).g );
        vec2 g2 = min( gs.xy, gs.zw ), g3 = max( gs.xy, gs.zw );
        // no paint where road and roundabout share a texel
        float whole = step( max( g3.x, g3.y ) - min( g2.x, g2.y ), 8. );
        // ac: which way it is across the road, a unit vector wherever the lane is whole
        vec2 ac = vec2( gs.y + gs.w - gs.x - gs.z, gs.z + gs.w - gs.x - gs.y ) * .5;
        float ring = step( 20., gs.x ), la = ring > .5 ? rd.g - 40. : rd.g, mk = length( rd.ba ),
            aa = max( abs( dot( ac, dx ) ) + abs( dot( ac, dy ) ), .012 ),
            wear = smoothstep( .30, .62, textureGrad( uNoise, P.xz * .13, dx * .13, dy * .13 ).g + .12 ) * .80;
        float ty = ( abs( abs( la ) - 1.85 ) - .74 ) / .34, tyre = exp( -ty * ty ) * ( 1. - ring ) * whole;
        bA.rgb *= 1. - .20 * tyre;
        bN.z -= .10 * tyre;
        bN.xy *= 1. - .45 * tyre;
        float lane = ( 1. - ring ) * whole * smoothstep( .8, .95, mk ) * step( abs( length( ac ) - 1. ), .12 );
        if ( lane > .01 ) {
          // the phase of the dashes says how far along one is, modulo 9 m, and the direction leads to the middle of the
          // patch: whether there is one, and how long, is asked there, so all of it gets the same answer
          float al = atan( rd.a, rd.b ) * 1.4324, sd = la < 0. ? -1. : 1., fl = max( foot * .5, .008 );
          vec2 to = vec2( -ac.y, ac.x );
          vec4 h = textureLod( uNoise, ( P.xz - ac * ( la - sd * 1.8 ) - to * al ) * .031 + .37, 0. );
          float pd = max( abs( al ) - mix( .4, 2.2, smoothstep( .38, .58, h.r ) ), abs( abs( la ) - 1.8 ) - 1.3 ),
              is = smoothstep( .600, .625, h.g ) * lane, pat = smoothstep( fl, -fl, pd ) * is;
          bA.rgb = mix( bA.rgb, mix( bA.rgb, vec3( .066, .066, .064 ), .45 ) * .78, pat );
          bN.xy *= 1. - .35 * pat;
          // tar: around the patches, along the joint in the middle, and now and then across
          float wob = ( textureLod( uNoise, P.xz * .05, 0. ).r - .5 ) * .5, a2 = al > 0. ? al - 4.5 : al + 4.5;
          vec4 h2 = textureLod( uNoise, ( P.xz - ac * la - to * a2 ) * .043 + .71, 0. );
          float tar = is * smoothstep( .026 + fl, .026 - fl, abs( pd ) );
          tar = max( tar, smoothstep( .022 + aa, .022 - aa, abs( la - .17 + wob ) ) * smoothstep( .50, .56, worn ) );
          tar = max( tar, lane * smoothstep( .030 + fl, .030 - fl, abs( a2 + wob * 1.4 ) )
              * smoothstep( .56, .59, h2.g ) );
          bA.rgb = mix( bA.rgb, vec3( .022 ), tar * .7 );
          bN.z = mix( bN.z, .74, tar * .8 );
          bN.xy *= 1. - .2 * tar;
        }
        // wheels carry a little of the gravel in from the edge
        float dust = smoothstep( -1.25, .1, rd.r + mott * 1.6 ) * ( .35 + .65 * worn );
        bA.rgb = mix( bA.rgb, vec3( .215, .185, .145 ), dust * .5 );
        bN.z = mix( bN.z, .95, dust * .6 );
        float solid = smoothstep( .07 + aa, .07 - aa * .2, abs( abs( la ) - ( ring > .5 ? 3.05 : 3.35 ) ) )
            * ( ring > .5 ? .85 : smoothstep( .5, .9, mk ) );
        if ( ring > .5 && la > 0. ) {
          // give way: a broken double line across each mouth
          float mouth = 1. - smoothstep( -1.3, -.6, rd.r ), gw = fract( atan( rd.a, rd.b ) * 1.59155 ),
              dw = clamp( ( length( dx ) + length( dy ) ) * 1.1, .02, .5 ),
              brk = mix( smoothstep( 0., dw, gw ) * smoothstep( .64 + dw * .5, .64 - dw * .5, gw ), .64,
              smoothstep( .22, .5, dw ) );
          solid = mix( solid, smoothstep( .055 + aa, .055 - aa * .2, min( abs( la - 3.02 ), abs( la - 3.36 ) ) ) * brk,
              mouth );
        }
        float dash = smoothstep( .065 + aa, .065 - aa * .2, abs( la ) ) * step( 0., rd.b / max( mk, .01 ) - .42 )
            * smoothstep( .5, .9, mk ) * ( 1. - ring );
        float paint = max( solid, dash ) * wear * whole;
        bA.rgb = mix( bA.rgb, vec3( .62, .61, .57 ), paint );
        bN.z = mix( bN.z, .55, paint );
        add( onRoad, vec3( bN.x, 0., bN.y ) * ( 1. - paint * .6 ), 1. );
      }
      float iw = 1. / max( sW, 1e-3 );
      tC = sC * iw;
      tR *= iw;
      tA = tA * iw * mix( G.z, 1., onRoad * .7 );
      vec3 dn = sN * iw * ( 1. - far * .65 );
      tC *= mix( 1., .74 + .52 * n2.r + ( n1.r - .5 ) * .5, ( 1. - onRoad ) * ( 1. - cob ) );
      {
        vec4 gm = texture2D( uGrass, ( P.xz + 512. ) / 1024. );
        float gd = gm.r * ( 1. - onRoad ) * ( 1. - rk );
        tC = mix( tC, ( .45 * tC + vec3( .036, .060, .013 ) )
            * mix( vec3( 1. ), vec3( 1.7, 1.25, 1.2 ), smoothstep( .50, .78, n1.r * .5 + n2.r * .5 ) * .7 ), gd * .85 );
      }
      float wet = smoothstep( .55, .02, P.y ) * ( 1. - onRoad );
      tC *= 1. - .48 * wet;
      tR = mix( tR, .28, wet * .8 * ( 1. - .75 * uNight ) ); // under the moon a wet shore is no white ribbon
      tC *= mix( vec3( 1. ), vec3( .42, .62, .60 ), smoothstep( 0., -3.5, P.y ) );
      tN = normalize( Nw + dn * 1.05 );
    `;
    const BODY = /* glsl */ `
      {
        vec3 P = vWPos;
        float dist = length( P - cameraPosition );
        sC = sN = vec3( 0. );
        sW = 0.;
        tR = tA = 0.;
        ${outer ? 'vec4 G = texture2D( uTN, ( P.xz + 4096. ) / 8. / 1025. + .5 / 1025. );' : 'vec4 G = texture2D( uTN, ( P.xz + 512.5 ) / 1025. );'}
        vec3 Nw = normalize( vec3( -G.x, 1., -G.y ) );
        float slope = 1. - Nw.y, k = texture2D( uNoise, P.xz * .0031 ).r * 9.;
        vec4 n1 = texture2D( uNoise, P.xz * .0113 ), n2 = texture2D( uNoise, P.xz * .0017 + .31 );
        vec2 dx = dFdx( P.xz ), dy = dFdy( P.xz );
        float far = smoothstep( 60., 260., dist );
        ${outer ? FAR : NEAR}
      }
      diffuseColor.rgb = tC;
    `;
    const m = std(
      { roughness: 1, metalness: 0, side: THREE.FrontSide },
      {
        key: outer ? 'terrO' : 'terr',
        uniforms,
        frag: [
          ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + HEAD],
          ['#include <map_fragment>', BODY],
          ['#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( tR, .06, 1. );'],
          [
            '#include <normal_fragment_begin>',
            /* glsl */ `
              float faceDirection = 1.;
              vec3 normal = normalize( ( viewMatrix * vec4( tN, 0. ) ).xyz );
              vec3 nonPerturbedNormal = normal;
            `,
          ],
          ['#include <normal_fragment_maps>', ''],
          [
            '#include <aomap_fragment>',
            /* glsl */ `
              reflectedLight.indirectDiffuse *= tA;
              reflectedLight.indirectSpecular *= tA * tA * tS;
              // sunlit ground throws light back at whatever leans over it; uIrr reckons with dark grass only, the shore
              // and the meadows here are brighter
              reflectedLight.indirectDiffuse += tC / PI * uSunCol * uSunDir.y * vec3( .180, .162, .108 )
                  * ( .5 - .5 * tN.y ) * ( .35 + .65 * tA );
              // against a low sun the glint of flattened-out stones would swallow them: it runs into a ceiling, which
              // the joints and hollows lower
              {
                vec3 q = reflectedLight.directSpecular;
                float s = dot( q, vec3( .333 ) ), m = dot( uSunCol, vec3( .333 ) ) * .12 * smoothstep( .30, 1., tA )
                    + uNight * 9. + 1e-4;
                reflectedLight.directSpecular = q * ( m / ( m + s ) );
              }
            `,
          ],
        ],
      },
    );
    return m;
  }

  chunks() {
    const C = 64;
    const idx = {};
    const LOD = [1, 2, 4, 8];
    for (const s of LOD) {
      const n = C / s;
      const v = n + 3;
      const ix = [];
      for (let j = 0; j < n + 2; j++)
        for (let i = 0; i < n + 2; i++) {
          const a = j * v + i;
          ix.push(a, a + v, a + 1, a + 1, a + v, a + v + 1);
        }
      idx[s] = new THREE.BufferAttribute(new Uint16Array(ix), 1);
    }
    this.lods = [];
    for (let cj = 0; cj < 16; cj++)
      for (let ci = 0; ci < 16; ci++) {
        const x0 = ci * C;
        const z0 = cj * C;
        const set = [];
        let lo = 1e9;
        let hi = -1e9;
        for (let j = 0; j <= C; j += 2)
          for (let i = 0; i <= C; i += 2) {
            const h = this.H[(z0 + j) * N + x0 + i];
            lo = Math.min(lo, h);
            hi = Math.max(hi, h);
          }
        const box = new THREE.Box3(
          new THREE.Vector3(x0 - HALF, lo - 4, z0 - HALF),
          new THREE.Vector3(x0 + C - HALF, hi + 1, z0 + C - HALF),
        );
        const sph = box.getBoundingSphere(new THREE.Sphere());
        for (const s of LOD) {
          const n = C / s;
          const v = n + 3;
          const p = new Float32Array(v * v * 3);
          let o = 0;
          for (let j = -1; j <= n + 1; j++)
            for (let i = -1; i <= n + 1; i++) {
              const ii = clamp(i, 0, n);
              const jj = clamp(j, 0, n);
              const k = (z0 + jj * s) * N + x0 + ii * s;
              let y = this.H[k];
              if (ii !== i || jj !== j) {
                const side = ii !== i ? N : 1;
                const m = (ii !== i ? jj : ii) * s;
                for (let e = Math.max(-8, -m); e <= Math.min(8, C - m); e++) y = Math.min(y, this.H[k + e * side]);
                y -= 0.6 + s * 0.55;
              }
              p[o++] = x0 + ii * s - HALF;
              p[o++] = y;
              p[o++] = z0 + jj * s - HALF;
            } // the skirt hangs below anything a coarser neighbour can cut off, or a cliff on the seam shows a slit
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(p, 3));
          g.setIndex(idx[s]);
          g.boundingBox = box;
          g.boundingSphere = sph;
          const m = new THREE.Mesh(g, this.mat);
          m.matrixAutoUpdate = false;
          m.visible = false;
          m.renderOrder = 10;
          set.push(m);
          this.group.add(m);
        }
        this.lods.push({ box, set, c: box.getCenter(new THREE.Vector3()) });
      }
  }
  /** Pick a detail level per chunk. */
  update(cam, k = 1) {
    if (this.dice) {
      this.settle();
      this.base = this.dice;
      this.dice = null;
      this.settled?.();
      this.base = null;
    }
    const p = cam.position;
    for (const { box, set } of this.lods) {
      const d = box.distanceToPoint(p) / k;
      const l = d < 70 ? 0 : d < 190 ? 1 : d < 420 ? 2 : 3;
      for (let i = 0; i < 4; i++) set[i].visible = i === l;
    }
  }

  /**
   * The land beyond the detailed square: three rings, each coarser than the last, cut into tiles so that only those in
   * view are drawn.
   */
  outerMesh() {
    const k = this.q.detail < 0.8 ? 2 : 1;
    const h = (x, z) => this.outerHeight(x, z);
    const ring = (r0, r1, s, S, size) => {
      const at = (x, z) => {
        if (r1 < 4096 && Math.max(Math.abs(x), Math.abs(z)) >= r1 - 1e-3) {
          const along = Math.abs(x) >= r1 - 1e-3 ? 'z' : 'x';
          const v = along === 'z' ? z : x;
          const a = Math.floor(v / S) * S;
          const f = (v - a) / S;
          if (f > 1e-6)
            return along === 'z' ? h(x, a) * (1 - f) + h(x, a + S) * f : h(a, z) * (1 - f) + h(a + S, z) * f;
        }
        return h(x, z) - (Math.max(Math.abs(x), Math.abs(z)) <= 512 ? 0.4 : 0);
      }; // meet the coarser ring outside without gaps
      for (let tz = -r1; tz < r1; tz += size)
        for (let tx = -r1; tx < r1; tx += size) {
          const n = size / s;
          const v = n + 1;
          const id = new Int32Array(v * v).fill(-1);
          const pos = [];
          const ix = [];
          const vid = (i, j) => {
            const q = j * v + i;
            if (id[q] < 0) {
              id[q] = pos.length / 3;
              const x = tx + i * s;
              const z = tz + j * s;
              pos.push(x, at(x, z), z);
            }
            return id[q];
          };
          for (let j = 0; j < n; j++)
            for (let i = 0; i < n; i++) {
              if (Math.abs(tx + (i + 0.5) * s) < r0 && Math.abs(tz + (j + 0.5) * s) < r0) continue;
              const a = vid(i, j);
              const b = vid(i + 1, j);
              const c = vid(i, j + 1);
              const d = vid(i + 1, j + 1);
              ix.push(a, c, b, b, c, d);
            }
          if (!ix.length) continue;
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setIndex(ix);
          g.computeBoundingSphere();
          const m = new THREE.Mesh(g, this.matOuter);
          m.matrixAutoUpdate = false;
          m.renderOrder = 11;
          this.outer.push(m);
          this.group.add(m);
        }
    };
    this.outer = [];
    ring(512, 1536, 8, 16 * k, 512);
    ring(1536, 2560, 16 * k, 32 * k, 1024);
    ring(2560, 4096, 32 * k, 32 * k, 2048);
  }
}

/** Load the scanned ground materials into two texture arrays on the GPU; `ready` when all layers are in. */
export function loadGround(renderer, size, loadTex) {
  const alb = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: 8,
  });
  const nrm = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    anisotropy: 8,
  });
  const pA = new Pass(
    /* glsl */ `
      uniform sampler2D a, h;
      void main() { o = vec4( sqrt( texture( a, vUv ).rgb ), texture( h, vUv ).r ); }
    `,
    { a: { value: null }, h: { value: null } },
  );
  const pN = new Pass(
    'uniform sampler2D n, h; void main() { o = vec4( texture( n, vUv ).rgb, texture( h, vUv ).g ); }',
    { n: { value: null }, h: { value: null } },
  );
  const made = shaders.want([pA.mesh, pN.mesh]).done;
  let left = LAYERS;
  const ready = Promise.all(
    Array.from({ length: LAYERS }, async (_, i) => {
      const set = [loadTex(`g${i}_c.webp`, true), loadTex(`g${i}_n.jpg`), loadTex(`g${i}_h.jpg`)];
      const [c, n, h] = await Promise.all(set.map((t) => t.ready));
      await made;
      // the first layer makes room for the smaller sizes, the last one fills them in for all
      alb.texture.generateMipmaps = nrm.texture.generateMipmaps = left === LAYERS || left === 1;
      left--;
      pA.u.a.value = c;
      pA.u.h.value = h;
      pA.render(renderer, alb, i);
      pN.u.n.value = n;
      pN.u.h.value = h;
      pN.render(renderer, nrm, i);
      [c, n, h].forEach((t) => t.dispose());
    }),
  );
  return { alb: alb.texture, nrm: nrm.texture, ready };
}
