// Chess: a marble board on a round dais inside the island. The tall pieces play through a famous game of 1858, one move
// at a time.
import * as THREE from 'three';
import { std, U, COMMON } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  bend,
  ext,
  turn,
  cyl,
  torus,
  tube,
  circle,
  trace,
  shapes,
  mat4,
  instances,
  join,
  lin,
  FONT,
} from '../kit.js';
import { spline, clamp, lerp, smooth, rand, easeOut } from './lib.js';
import { folk } from '../people.js';

// 0 to 1 the shorter an upright phone is: the card then leaves only a strip, which needs a wider lens
const short = () => (innerWidth < innerHeight ? Math.min(1, Math.max(0, (844 - innerHeight) / 180)) : 0);
export const shot = {
  pos: [-3.3, 7.6, 20.9],
  hour: 8.4,
  get look() {
    return [0.3, 0.8 - 0.4 * short(), 3.5];
  },
  get fov() {
    return 48.5 + 16.5 * short();
  },
};
export const plan = { clear: [[0, 0, 24, 5]], ground: [{ x: 0, z: 0, r: 13.2, kind: 'lawn', soft: 1 }] };

const SQ = 2.1;
const Y0 = 0.5;
const RD = 12.45;
const BRASS = 0xc89a4a;
const sx = (f) => (3.5 - f) * SQ;
// h8 is near left: Black sits towards the road, so that the mating rook comes at the viewer and the king falls close by
const sz = (r) => (r - 3.5) * SQ;

// ---------------------------------------------------------------- the game: from, to (castling moves the rook as well)
const GAME =
  'e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 c1g5 b7b5 c3b5 c6b5 c4b5 b8d7 e1c1 a8d8 d1d7 d8d7 h1d1 e7e6 b5d7 f6d7 b3b8 d7b8 d1d8'.split(
    ' ',
  );
const KINDS = 'PRNBQK';
const BACK = 'RNBQKBNR';
const id = (s) => s.charCodeAt(0) - 97 + (s.charCodeAt(1) - 49) * 8;
/**
 * Every position of the game: for each of the 32 pieces its square, or -1 - n when it stands n-th among the captured.
 */
function positions() {
  const pc = [];
  for (const w of [1, 0])
    for (let f = 0; f < 8; f++) {
      pc.push({ k: BACK[f], w, s: f + (w ? 0 : 56) });
      pc.push({ k: 'P', w, s: f + (w ? 8 : 48) });
    }
  const at = pc.map((p) => p.s);
  const all = [at.slice()];
  const mv = [];
  const lost = [0, 0];
  for (const m of GAME) {
    const a = id(m.slice(0, 2));
    const b = id(m.slice(2));
    const i = at.indexOf(a);
    const c = at.indexOf(b);
    const o = { i, a, b, c: -1, r: -1 };
    if (c >= 0) {
      o.c = c;
      at[c] = -1 - lost[pc[c].w]++;
    }
    at[i] = b;
    if (pc[i].k === 'K' && Math.abs(a - b) === 2) {
      o.r = at.indexOf(b < a ? a - 4 : a + 3);
      at[o.r] = (a + b) / 2;
    }
    mv.push(o);
    all.push(at.slice());
  }
  return { pc, all, mv };
}

// ------------------------------------------------------------- sculpting: smooth shapes blended together, then skinned
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a, b, k) => -smin(-a, -b, k);
/**
 * Surface of f = 0 inside a box, with normals from the field itself. twin: true mirrors left to right, 'z' front to
 * back.
 */
function skin(f, lo, hi, h, twin = false) {
  const n = lo.map((a, i) => Math.ceil((hi[i] - a) / h) + 1);
  const [nx, ny, nz] = n;
  const D = new Float32Array(nx * ny * nz);
  const at = (i, j, k) => (k * ny + j) * nx + i;
  const tz = twin === 'z';
  const tx = twin && !tz;
  if (tx) lo = [(-h * (nx - 1)) / 2, lo[1], lo[2]];
  if (tz) lo = [lo[0], lo[1], (-h * (nz - 1)) / 2];
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        D[at(i, j, k)] =
          tx && i > nx - 1 - i
            ? D[at(nx - 1 - i, j, k)]
            : tz && k > nz - 1 - k
              ? D[at(i, j, nz - 1 - k)]
              : f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const vid = new Int32Array(nx * ny * nz).fill(-1);
  const P = [];
  const N = [];
  const I = [];
  const e = h * 0.12;
  const nn = nx * ny;
  const OF = [0, 1, nx, nx + 1, nn, nn + 1, nn + nx, nn + nx + 1];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let x = 0;
        let y = 0;
        let z = 0;
        let c = 0;
        const o = at(i, j, k);
        let m = 0;
        for (let q = 0; q < 8; q++) if ((v[q] = D[o + OF[q]]) < 0) m |= 1 << q;
        if (!m || m === 255) continue;
        for (let a = 0; a < 8; a++)
          for (const s of [1, 2, 4]) {
            if (a & s) continue;
            const b = a | s;
            if (v[a] < 0 === v[b] < 0) continue;
            const t = v[a] / (v[a] - v[b]);
            x += (a & 1) + (s === 1 ? t : 0);
            y += ((a >> 1) & 1) + (s === 2 ? t : 0);
            z += ((a >> 2) & 1) + (s === 4 ? t : 0);
            c++;
          }
        let px = lo[0] + (i + x / c) * h;
        let py = lo[1] + (j + y / c) * h;
        let pz = lo[2] + (k + z / c) * h;
        const d = f(px, py, pz);
        const gx = f(px + e, py, pz) - d;
        const gy = f(px, py + e, pz) - d;
        const gz = f(px, py, pz + e) - d;
        const l = Math.hypot(gx, gy, gz) || 1;
        const q = clamp(d, -h * 0.5, h * 0.5) * 0.8;
        px -= (gx / l) * q;
        py -= (gy / l) * q;
        pz -= (gz / l) * q;
        vid[at(i, j, k)] = P.length / 3;
        P.push(px, py, pz);
        N.push(gx / l, gy / l, gz / l);
      }
  const quad = (a, b, c, d, fl) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    fl ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = D[at(i, j, k)] < 0;
        if (s !== D[at(i + 1, j, k)] < 0)
          quad(vid[at(i, j - 1, k - 1)], vid[at(i, j, k - 1)], vid[at(i, j, k)], vid[at(i, j - 1, k)], s);
        if (s !== D[at(i, j + 1, k)] < 0)
          quad(vid[at(i - 1, j, k - 1)], vid[at(i - 1, j, k)], vid[at(i, j, k)], vid[at(i, j, k - 1)], s);
        if (s !== D[at(i, j, k + 1)] < 0)
          quad(vid[at(i - 1, j - 1, k)], vid[at(i, j - 1, k)], vid[at(i, j, k)], vid[at(i - 1, j, k)], s);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
/** The horse: neck, chest, head, jaw, ears, eyes and a carved mane. z is forward, base of the neck at y = 0.7. */
function horse(x0, y, z) {
  const x = Math.abs(x0);
  const el = (cx, cy, cz, a, b, c) => {
    const X = (x - cx) / a;
    const Y = (y - cy) / b;
    const Z = (z - cz) / c;
    const k = Math.hypot(X, Y, Z);
    return (k - 1) * Math.min(a, b, c) * (0.55 + 0.45 / Math.max(1, k));
  };
  const cone = (ax, ay, az, ra, bx, by, bz, rb, sx_ = 1) => {
    const px = x / sx_ - ax;
    const py = y - ay;
    const pz = z - az;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz));
    return (Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - lerp(ra, rb, t)) * Math.min(1, sx_ + 0.12);
  };
  let d = cone(0, 0.7, -0.02, 0.56, 0, 1.2, -0.16, 0.5, 0.82);
  d = smin(d, cone(0, 1.2, -0.16, 0.5, 0, 1.72, -0.19, 0.4, 0.74), 0.16);
  d = smin(d, cone(0, 1.72, -0.19, 0.4, 0, 2.14, -0.02, 0.3, 0.7), 0.14);
  d = smin(d, el(0, 1.06, 0.26, 0.34, 0.44, 0.32), 0.22);
  // head
  let h = cone(0, 2.2, 0.06, 0.27, 0, 2.13, 0.36, 0.245, 0.8);
  h = smin(h, cone(0, 2.13, 0.36, 0.235, 0, 1.8, 0.8, 0.15, 0.8), 0.1);
  h = smin(h, el(0.03, 1.68, 0.91, 0.135, 0.125, 0.15), 0.09);
  h = smin(h, el(0.075, 1.97, 0.26, 0.15, 0.27, 0.23), 0.08);
  h = smin(h, cone(0, 1.83, 0.42, 0.1, 0, 1.585, 0.8, 0.072, 0.95), 0.09);
  h = smin(h, el(0.135, 2.165, 0.44, 0.07, 0.05, 0.11), 0.06);
  h = smax(h, -el(0.205, 2.1, 0.465, 0.06, 0.05, 0.075), 0.04);
  h = Math.min(h, el(0.158, 2.103, 0.462, 0.044, 0.04, 0.052)); // brow, socket, eye
  h = smax(h, -el(0.12, 1.715, 1.005, 0.04, 0.03, 0.05), 0.04);
  {
    const t = (z - 0.7) / 0.42;
    const my = 1.672 - 0.055 * t;
    if (t > 0) h = smax(h, 0.014 - Math.max(Math.abs(y - my), 0.72 - z), 0.03);
  } // nostril, mouth
  {
    const gz = el(0.2, 1.86, 0.62, 0.05, 0.05, 0.22);
    h = smax(h, -gz, 0.09);
  }
  d = smin(d, h, 0.1);
  {
    const q = Math.hypot(y - 1.93, z - 0.24) - 0.31;
    d += 0.03 * Math.exp(-q * q * 700) * smooth(0.05, 0.14, x) * smooth(0.35, 0.1, z);
  } // jaw line
  // mane: thick locks combed back from a crest, their tips curling
  {
    const cx = [-0.02, 2.36, -0.1];
    const t = clamp((2.42 - y) / 1.55);
    const cz = -0.17 - 0.44 * Math.sin(t * 2.1) * (1 - 0.25 * t);
    const w = 0.135 + 0.05 * t;
    const a = Math.hypot(x / w, (z - cz) / (0.205 + 0.07 * t));
    const m = (a - 1) * 0.115;
    const s = y * 1.0 + (z - cz) * 0.95 - x * 0.35;
    const lock = 1 - 2 * Math.pow(Math.abs(Math.sin(s * 9.5)), 1.6);
    const env = smooth(-0.04, 0.12, -(z - cz) + 0.1) * smooth(0.98, 1.3, y);
    const m2 = Math.max(m, y - 2.47, 0.92 - y) + 0.021 * env * lock;
    d = smin(d, m2, 0.035);
  }
  d = smin(d, el(0, 2.36, 0.24, 0.085, 0.13, 0.17) - 0.012 * Math.sin((z * 0.6 - y + x * 1.2) * 46), 0.03); // forelock
  // ears
  {
    const ex = x - 0.135 - (y - 2.4) * 0.12;
    const ez = z - 0.02 - (y - 2.4) * 0.1;
    const t = clamp((y - 2.32) / 0.44);
    const r = 0.092 * Math.sin(Math.min(1, t * 0.85 + 0.3) * Math.PI) + 0.004;
    let q = Math.max(Math.hypot(ex, ez * 0.85) - r, y - 2.76, 2.28 - y) * 0.8;
    q = smax(q, -(Math.hypot(ex - 0.01, ez - 0.062) - r * 0.62), 0.02);
    d = smin(d, q, 0.045);
  }
  return d;
}

/** Polished stone. Instance or vertex colour: r = kind (1 white marble, 0.5 green stone, 0 black granite), g = seed. */
function stoneMat({ rough = 0.13 } = {}) {
  const f = /* glsl */ `
    vec4 tri( vec3 p, vec3 n ) {
      n = abs( n );
      n *= n;
      n *= n;
      n *= n;
      n *= n;
      n /= n.x + n.y + n.z + 1e-4;
      return texture2D( uNoise, p.zy ) * n.x + texture2D( uNoise, p.xz + .37 ) * n.y + texture2D( uNoise, p.xy + .71 )
          * n.z;
    }
    vec4 stone( vec3 p, vec3 n, float kind, float seed, out float ro ) {
      p += seed * vec3( 17.3, 9.1, 23.7 );
      vec2 a = vec2( p.x + p.y * .42, p.z - p.y * .63 ), b = vec2( p.y + p.z * .37, p.x - p.z * .55 );
      float w = texture2D( uNoise, a * .045 ).r - .5, v = abs( texture2D( uNoise, b * .060 + w * .22 ).r - .5 ),
          v2 = abs( texture2D( uNoise, a * .13 + w * .30 + 3.1 ).r - .5 ), cl = texture2D( uNoise, b * .11 ).g,
          gr = tri( p * .55, n ).g, sp = tri( p * 1.35, n ).b;
      vec3 c;
      if ( kind > .75 ) {
        float k = smoothstep( .050, .0, v ) * .62 + smoothstep( .022, .0, v2 ) * .30;
        c = mix( vec3( .72, .685, .62 ), vec3( .60, .565, .51 ), cl );
        c = mix( c, vec3( .27, .255, .25 ), k * ( .45 + .55 * cl ) );
        c *= .94 + .12 * gr;
        ro = 1. + k * .5;
      } else if ( kind > .55 ) {
        c = mix( vec3( .20, .188, .168 ), vec3( .30, .282, .25 ), gr ) * ( .86 + .28 * cl );
        c = mix( c, vec3( .07 ), smoothstep( .12, .03, sp ) * .5 );
        ro = 2.6;
      } else if ( kind > .25 ) {
        float k = smoothstep( .040, .0, v ) * .55 + smoothstep( .018, .0, v2 ) * .55;
        c = mix( vec3( .058, .082, .070 ), vec3( .100, .128, .105 ), cl ) * ( .75 + .5 * gr );
        c = mix( c, vec3( .34, .38, .32 ), k * .55 );
        ro = 1.15;
      } else {
        float fl = smoothstep( .10, .02, sp ), f2 = smoothstep( .60, .74, tri( p * .9 + 5., n ).g );
        c = vec3( .0100, .0105, .0122 ) * ( .55 + .9 * gr ) + vec3( .060, .066, .080 ) * fl + vec3( .020, .023, .030 )
            * f2 + vec3( .09, .075, .05 ) * smoothstep( .008, .0, v ) * .35;
        ro = .75 + .35 * fl;
      }
      return vec4( c, 1. );
    }
  `;
  return std(
    { vertexColors: true, roughness: rough },
    {
      key: 'chessStone' + rough,
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vSP, vSN;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvSP = position; vSN = normal;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying vec3 vSP, vSN; float gRo;\n' + f,
        ],
        ['#include <color_fragment>', 'diffuseColor = stone( vSP, normalize( vSN ), vColor.r, vColor.g, gRo );'],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * gRo;'],
      ],
    },
  );
}

/** Plain lettering 1 m tall. */
function sign(str, depth, weight = 800) {
  const res = 150;
  const c = document.createElement('canvas').getContext('2d');
  const fs = res / 0.72;
  const font = `${weight} ${fs}px ${FONT}`;
  c.font = font;
  const w = Math.ceil(c.measureText(str).width) + 20;
  const h = Math.ceil(res * 1.6);
  const by = res * 1.2;
  return join(
    shapes(
      trace(
        (k) => {
          k.font = font;
          k.textBaseline = 'alphabetic';
          k.fillText(str, 10, by);
        },
        w,
        h,
        0.8,
      ),
      1 / res,
      w / 2,
      by,
    ).map((s) => ext(s, depth, 0)),
  );
}

// ------------------------------------------------------------------ the six pieces
function pieces() {
  const S = 24;
  const foot = (R, h) => [
    [0, 0],
    [R - 0.02, 0],
    [R, 0.03],
    [R, 0.13],
    [R * 0.985, 0.17],
    [R * 0.9, 0.21],
    [R * 0.9, 0.24],
    ...spline(
      [
        [R * 0.945, 0.29],
        [R * 0.9, 0.38],
        [R * 0.74, 0.45],
      ],
      2,
    ),
    [R * 0.7, 0.47],
    [R * 0.7, 0.5],
    ...(h ? spline([[R * 0.665, 0.52], ...h], 4) : []),
  ];
  const collar = (r, y, t = 0.05) => [
    [r * 0.72, y - t * 0.9],
    [r, y - t * 0.5],
    [r * 1.03, y],
    [r, y + t * 0.5],
    [r * 0.74, y + t * 0.95],
  ];
  const ring = (r, y) => [
    [r * 0.9, y - 0.025],
    [r, y - 0.012],
    [r, y + 0.012],
    [r * 0.9, y + 0.025],
  ];
  const dome = (R, cy, y0, n = 8) =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a0 = Math.asin((y0 - cy) / R);
      const a = lerp(a0, Math.PI / 2, i / n);
      return [Math.max(0, Math.cos(a) * R), cy + Math.sin(a) * R];
    });
  const J = (...l) => {
    const g = join(
      l.map((q) => {
        q = q.index ? q.toNonIndexed() : q;
        return q;
      }),
    );
    return g;
  };
  const T = (p, s = S, o) => turn(p, s, { crease: 32, ...o });
  const G = {};
  G.P = T(
    [
      ...foot(0.6, [
        [0.3, 0.72],
        [0.205, 1.02],
        [0.185, 1.22],
      ]),
      ...collar(0.35, 1.29),
      [0.19, 1.355],
      ...dome(0.305, 1.6, 1.36, 8),
    ],
    20,
  );
  {
    const top = 2.3;
    const body = T([
      ...foot(0.7, [
        [0.43, 0.76],
        [0.37, 1.1],
        [0.365, 1.45],
        [0.42, 1.62],
      ]),
      ...collar(0.52, 1.69),
      [0.44, 1.76],
      [0.47, 1.8],
      [0.545, 1.9],
      [0.555, 1.98],
      [0.555, 2.04],
      [0.4, 2.04],
      [0.38, 1.94],
      [0, 1.94],
    ]);
    const m = [];
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2 + 0.12;
      const a1 = ((i + 1) / 6) * Math.PI * 2 - 0.12;
      const o = [...circle(0.555, 6, 0, 0, a0, a1), ...circle(0.4, 6, 0, 0, a0 + 0.03, a1 - 0.03).reverse()];
      const g = ext(o, top - 2.02, 0.018);
      g.rotateX(-Math.PI / 2);
      g.translate(0, (top + 2.02) / 2, 0);
      m.push(g);
    }
    G.R = J(body, ...m);
  }
  {
    const base = T([
      ...foot(0.7),
      [0.5, 0.505],
      [0.545, 0.56],
      [0.56, 0.62],
      [0.545, 0.68],
      [0.5, 0.72],
      [0.52, 0.735],
      [0.5, 0.77],
      [0, 0.8],
    ]);
    const hs = skin(horse, [-0.52, 0.72, -0.86], [0.52, 2.82, 1.1], 0.058, true);
    G.N = J(base, hs);
  }
  {
    const f = (x, y, z) => {
      const cy = y - 2.3;
      const t = clamp((cy + 0.34) / 0.86);
      const r = 0.345 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.62)), 0.8) + 0.001;
      let d = (Math.hypot(x, z) - r) * 0.82;
      d = Math.max(d, -0.33 - cy, cy - 0.5);
      const e = (x - 0.07) * 0.62 + (cy + 0.05) * 0.785;
      const c = (x - 0.07) * 0.785 - (cy + 0.05) * 0.62;
      return smax(d, -Math.max(Math.abs(c) - 0.044, -e), 0.034);
    };
    G.B = J(
      T([
        ...foot(0.68, [
          [0.36, 0.78],
          [0.235, 1.15],
          [0.195, 1.6],
          [0.215, 1.78],
        ]),
        ...collar(0.4, 1.85),
        [0.235, 1.9],
        ...ring(0.285, 1.955),
        [0.19, 2.0],
        [0.19, 2.04],
      ]),
      skin(f, [-0.42, 1.95, -0.42], [0.42, 2.83, 0.42], 0.045, 'z'),
      T([[0.06, 2.76], [0.05, 2.79], ...dome(0.085, 2.87, 2.8, 5)], 14),
    );
  }
  {
    const n = 9;
    const crown = bend(
      T(
        [
          [0.225, 2.52],
          [0.245, 2.6],
          [0.285, 2.76],
          [0.355, 2.94],
          [0.425, 3.05],
          [0.435, 3.1],
          [0.405, 3.11],
          [0.33, 3.0],
          [0.27, 2.97],
          [0, 2.99],
        ],
        54,
        { crease: 50 },
      ),
      (v) => {
        const a = Math.atan2(v.z, v.x);
        const r = Math.hypot(v.x, v.z);
        const k = smooth(0.3, 0.43, r) * smooth(2.8, 3.05, v.y);
        v.y -= k * 0.105 * (0.5 - 0.5 * Math.cos(a * n));
        const q = 1 + 0.03 * k * Math.cos(a * n);
        v.x *= q;
        v.z *= q;
      },
    );
    G.Q = J(
      T([
        ...foot(0.76, [
          [0.42, 0.8],
          [0.275, 1.25],
          [0.215, 1.85],
          [0.235, 2.14],
        ]),
        ...collar(0.46, 2.22),
        [0.27, 2.28],
        ...ring(0.335, 2.34),
        [0.24, 2.39],
        ...ring(0.285, 2.44),
        [0.215, 2.49],
        [0.225, 2.53],
      ]),
      crown,
      T(
        [
          [0.26, 2.96],
          ...spline(
            [
              [0.25, 3.03],
              [0.18, 3.14],
              [0.075, 3.2],
            ],
            3,
          ),
          ...dome(0.115, 3.32, 3.23, 7),
        ],
        20,
      ),
    );
  }
  {
    const cr = ext(
      [
        [-0.055, 0],
        [0.055, 0],
        [0.045, 0.15],
        [0.17, 0.125],
        [0.185, 0.285],
        [0.045, 0.26],
        [0.075, 0.43],
        [-0.075, 0.43],
        [-0.045, 0.26],
        [-0.185, 0.285],
        [-0.17, 0.125],
        [-0.045, 0.15],
      ],
      0.1,
      0.018,
      { seg: 2 },
    );
    cr.translate(0, 3.575, 0);
    G.K = J(
      T([
        ...foot(0.8, [
          [0.45, 0.82],
          [0.3, 1.3],
          [0.235, 2.0],
          [0.255, 2.34],
        ]),
        ...collar(0.5, 2.42, 0.055),
        [0.3, 2.48],
        ...ring(0.365, 2.545),
        [0.26, 2.6],
        ...ring(0.3, 2.65),
        [0.235, 2.7],
        ...spline(
          [
            [0.24, 2.73],
            [0.285, 2.95],
            [0.375, 3.22],
          ],
          5,
        ),
        [0.395, 3.25],
        [0.395, 3.3],
        [0.36, 3.33],
        ...spline(
          [
            [0.345, 3.36],
            [0.23, 3.47],
            [0.1, 3.53],
          ],
          4,
        ),
        [0.1, 3.55],
        [0.085, 3.59],
        [0, 3.6],
      ]),
      cr,
    );
  }
  return G;
}

/**
 * Light: the last move and the ring on the board, the shaft over the rook. Colour is added, alpha hides what lies
 * below: sunlit marble is too bright for added light alone.
 */
const lightMat = (vert, frag, uniforms, side = THREE.FrontSide) =>
  new THREE.ShaderMaterial({
    uniforms: { ...U, ...uniforms },
    transparent: true,
    depthWrite: false,
    side,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader:
      'varying vec3 vP; varying float vF; void main() { vP = position; vF = 1.; ' +
      vert +
      ' gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: COMMON + 'uniform float uGlow; varying vec3 vP; varying float vF; ' + frag,
  });

export function build(W, g) {
  const kit = W.kit;
  const b = new Builder(kit);
  const R = rand(23);
  const G = pieces();
  const { pc, all, mv } = positions();
  const white = stoneMat();
  const floor = stoneMat({ rough: 0.2 });
  const LAST = mv.length;
  const HB = SQ * 4;
  const HW = HB + 0.62;
  const RT = RD - 0.28;
  const GREY = [0.62, 0.4, 0];
  const WAL = [0.62, 0.3, 0.15];
  const INK = 0x17191d;
  // ========== dais: two courses of stone, a leaf frieze, the board let into the top with a dark border and brass lines
  b.add(
    'floor',
    turn(
      [
        [RD - 0.6, -0.5],
        [RD, -0.5],
        [RD, 0.14],
        [RD - 0.03, 0.17],
        [RD - 0.33, 0.18],
      ],
      96,
    ),
    [0, 0, 0],
    GREY,
  );
  b.add(
    'floor',
    turn(
      [
        [RD - 0.33, 0.17],
        [RD - 0.33, 0.4],
        [RD - 0.27, 0.43],
        [RD - 0.25, 0.47],
        [RT, Y0],
        [0, Y0],
      ],
      96,
    ),
    [0, 0, 0],
    GREY,
  );
  {
    const leaf = ext(
      spline(
        [
          [0, 0.0],
          [0.13, 0.075],
          [0.07, 0.15],
          [0, 0.205],
          [-0.07, 0.15],
          [-0.13, 0.075],
          [0, 0.0],
        ],
        2,
      ).slice(0, -1),
      0.06,
      0.022,
      { crease: 60 },
    );
    const n = 132;
    for (let i = 0; i < n; i++) {
      b.push(0, 0, 0, (i / n) * Math.PI * 2);
      b.add('floor', leaf, [0, i % 2 ? 0.19 : 0.395, RD - 0.325, 0, 0, i % 2 ? 0 : Math.PI], GREY);
      b.pop();
    }
    for (let i = 0; i < 48; i++) {
      const a = ((i + 0.5) / 48) * Math.PI * 2;
      const r0 = HW / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + 0.02;
      const r1 = RD - 0.3;
      if (r1 - r0 < 0.3) continue;
      b.push(0, 0, 0, a);
      b.add(
        'dial',
        new THREE.PlaneGeometry(0.014, r1 - r0).rotateX(-Math.PI / 2),
        [0, Y0 + 0.004, (r0 + r1) / 2],
        [0.035, 0.032, 0.028],
      );
      b.pop();
    }
  }
  const lim = Math.sqrt((RT - 0.02) ** 2 - HW * HW);
  const a0 = Math.atan2(lim, HW);
  const rim = [];
  for (let q = 0; q < 4; q++)
    for (let i = 0; i <= 5; i++) {
      const a = (q * Math.PI) / 2 + lerp(a0, Math.PI / 2 - a0, i / 5);
      rim.push([Math.cos(a) * (RT - 0.02), Math.sin(a) * (RT - 0.02)]);
    }
  const sqr = (h) => [
    [-h, -h],
    [-h, h],
    [h, h],
    [h, -h],
  ];
  const flat = (geo, y) => {
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, y, 0);
    return geo;
  };
  b.add('floor', flat(ext(rim, 0.06, 0.012, { holes: [sqr(HB)] }), Y0 + 0.012), [0, 0, 0], [0.5, 0.15, 0]);
  for (let f = 0; f < 8; f++)
    for (let r = 0; r < 8; r++)
      b.add(
        'floor',
        new THREE.BoxGeometry(SQ - 0.012, 0.07, SQ - 0.012),
        [sx(f), Y0, sz(r)],
        [(f + r) % 2 ? 1 : 0.5, R(), 0],
      );
  for (let q = 0; q < 4; q++) {
    b.push(0, 0, 0, (q * Math.PI) / 2);
    b.add('metal', new THREE.BoxGeometry(HB * 2 + 0.07, 0.02, 0.035), [0, Y0 + 0.036, HB + 0.02], BRASS);
    b.add('metal', new THREE.BoxGeometry(HB * 2 - 0.1, 0.012, 0.02), [0, Y0 + 0.042, HW - 0.07], BRASS);
    for (let i = 0; i < 8; i++) {
      const t = q % 2 ? String(q === 1 ? 8 - i : i + 1) : 'ABCDEFGH'[q ? i : 7 - i];
      b.add('metal', sign(t, 0.03), [(i - 3.5) * SQ, Y0 + 0.042, HB + 0.46, 0, -Math.PI / 2, 0, 0.3], BRASS);
    }
    for (let i = 0; i < 7; i++)
      b.add(
        'metal',
        flat(
          ext(
            [
              [0, 0.075],
              [0.16, 0],
              [0, -0.075],
              [-0.16, 0],
            ],
            0.02,
            0.006,
          ),
          0,
        ),
        [(i - 3) * SQ, Y0 + 0.045, HB + 0.32],
        BRASS,
      );
    b.pop();
  }

  // ================= the chess clock: walnut, two humps, a dial on either face for each player
  const CX = 4.75;
  const CZ = 9.7;
  const CA = -0.2;
  const CS = 0.9;
  const DR = 0.5;
  const DX = 0.7;
  const DY = 0.98;
  const DZ = 0.335;
  b.push(CX, Y0, CZ, CA, 0, 0, CS);
  {
    const o = [
      [-1.46, 0.14],
      [1.46, 0.14],
      [1.5, 0.24],
      [1.46, 0.34],
    ];
    const arc = (c, x0, x1) => {
      for (let i = 0; i <= 12; i++) {
        const a = lerp(x0, x1, i / 12);
        o.push([c + Math.cos(a) * 0.74, DY + Math.sin(a) * 0.74]);
      }
    };
    arc(DX, -0.12, Math.PI - 0.36);
    arc(-DX, 0.36, Math.PI + 0.12);
    o.push([-1.46, 0.34], [-1.5, 0.24]);
    b.add('planks', ext(o, 0.66, 0.045, { seg: 3, crease: 28 }), [0, 0, 0], WAL);
    b.add('planks', rbox(3.16, 0.15, 0.92, 0.035, 2), [0, 0.105, 0], [0.42, 0.2, 0.1]);
    for (const x of [-1.35, 1.35])
      for (const z of [-0.32, 0.32])
        b.add(
          'metal',
          turn(
            [
              [0.07, 0],
              [0.085, 0.02],
              [0.05, 0.05],
            ],
            14,
          ),
          [x, 0, z],
          BRASS,
        );
  }
  for (const f of [0, 1])
    for (const s of [-1, 1]) {
      b.push(s * DX, DY, 0, f * Math.PI);
      b.push(0, 0, DZ, 0, Math.PI / 2);
      b.add(
        'metal',
        turn(
          [
            [DR + 0.1, -0.01],
            [DR + 0.1, 0.03],
            [DR + 0.06, 0.075],
            [DR + 0.015, 0.07],
            [DR, 0.035],
            [DR, 0.0],
          ],
          48,
          { crease: 40 },
        ),
        [0, 0, 0],
        BRASS,
      );
      b.add(
        'dial',
        turn(
          [
            [DR + 0.01, 0.012],
            [0, 0.012],
          ],
          40,
        ),
        [0, 0, 0],
        [0.86, 0.8, 0.66],
      );
      b.pop();
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        const h = i % 5 === 0;
        const l = h ? 0.085 : 0.035;
        b.add(
          'dial',
          new THREE.PlaneGeometry(h ? 0.022 : 0.008, l),
          [Math.sin(a) * (DR - 0.035 - l / 2), Math.cos(a) * (DR - 0.035 - l / 2), DZ + 0.016, 0, 0, -a],
          [0.012, 0.012, 0.014],
        );
      }
      for (const [t, a] of [
        ['12', 0],
        ['3', 1],
        ['6', 2],
        ['9', 3],
      ])
        b.add(
          'dial',
          sign(t, 0.02, 700),
          [
            Math.sin((a * Math.PI) / 2) * (DR - 0.19),
            Math.cos((a * Math.PI) / 2) * (DR - 0.19) - 0.045,
            DZ + 0.012,
            0,
            0,
            0,
            0.09,
          ],
          [0.012, 0.012, 0.014],
        );
      b.add(
        'dial',
        new THREE.CircleGeometry(0.04, 3),
        [-0.112, DR - 0.075, DZ + 0.02, 0, 0, 0.75],
        [0.55, 0.02, 0.015],
      );
      b.pop();
    }
  b.add('metal', rbox(0.62, 0.16, 0.012, 0.004), [0, 0.42, 0.335], BRASS);
  b.pop();
  // ================= the plaque and the medal on its stand
  b.push(0.0, Y0, 11.05, -0.04);
  {
    const pr = ext(
      [
        [-0.42, 0],
        [0.46, 0],
        [0.46, 0.1],
        [-0.28, 0.8],
        [-0.42, 0.8],
      ],
      3.5,
      0.03,
      { seg: 2 },
    );
    pr.rotateY(-Math.PI / 2);
    b.add('floor', pr, [0, 0, 0], GREY);
    const tl = Math.atan2(0.74, 0.7);
    b.push(0, 0.452, 0.092, 0, -tl);
    b.add('floor', rbox(3.22, 0.8, 0.03, 0.01), [0, 0, 0], [0, 0.4, 0]);
    b.add('gold', sign('CAPTAIN', 0.12), [0, 0.095, 0.018, 0, 0, 0, 0.205], [0.95, 0.66, 0.28]);
    b.add('gold', sign('COLLEGE CHESS TEAM', 0.16), [0, -0.105, 0.018, 0, 0, 0, 0.125], [0.95, 0.66, 0.28]);
    b.add('gold', sign('2024 - 26', 0.14, 700), [0, -0.305, 0.018, 0, 0, 0, 0.125], [0.95, 0.66, 0.28]);
    for (const y of [-0.36, 0.36]) b.add('gold', new THREE.BoxGeometry(3.06, 0.01, 0.01), [0, y, 0.016], BRASS);
    b.pop();
  }
  b.pop();
  const MX = -3.1;
  const MZ = 10.6;
  const MA = 0.02;
  const MS = 1.25;
  b.push(MX, Y0, MZ, MA, 0, 0, MS);
  for (const [w, h, y] of [
    [1.54, 0.14, 0.07],
    [1.4, 0.08, 0.18],
    [1.44, 0.1, 1.25],
  ])
    b.add('floor', rbox(w, h, w * 0.68, 0.02, 1), [0, y, 0], [1, 0.7, 0]);
  b.add(
    'floor',
    rbox(
      1.24,
      1.0,
      0.8,
      0.02,
      1,
      (v) => {
        const k = 1 - 0.05 * (v.y + 0.5);
        v.x *= k;
        v.z *= k;
      },
      [1, 2, 1],
    ),
    [0, 0.71, 0],
    [0.5, 0.35, 0],
  );
  b.add('metal', rbox(1.13, 0.7, 0.02, 0.006), [0, 0.715, 0.4, 0, -0.02], 0x2a2320);
  for (const [q, y, h] of [
    ['SILVER MEDAL', 0.92, 0.1],
    ['INTRA-IIIT', 0.71, 0.13],
    ['TOURNAMENT', 0.5, 0.113],
  ])
    b.add('dial', sign(q, 0.1), [0, y, 0.412 + (0.9 - y) * 0.02, 0, -0.02, 0, h], [1.5, 1.16, 0.62]);
  b.add(
    'metal',
    tube(
      [
        [-0.4, 1.3, 0],
        [-0.41, 1.75, 0],
        [-0.36, 2.35, 0],
        [-0.17, 2.7, 0],
        [0, 2.78, 0],
        [0.17, 2.7, 0],
        [0.36, 2.35, 0],
        [0.41, 1.75, 0],
        [0.4, 1.3, 0],
      ],
      0.024,
      48,
      9,
    ),
    [0, 0, 0],
    BRASS,
  );
  for (const x of [-0.4, 0.4])
    b.add(
      'metal',
      turn(
        [
          [0.075, 0],
          [0.075, 0.02],
          [0.03, 0.06],
        ],
        16,
      ),
      [x, 1.3, 0],
      BRASS,
    );
  b.add(
    'metal',
    turn(
      [
        [0, 0],
        [0.035, 0.01],
        [0.045, 0.05],
        [0, 0.1],
      ],
      14,
    ),
    [0, 2.8, 0],
    BRASS,
  );
  b.pop();
  const ME = new THREE.Group();
  ME.position.set(MX, Y0 + 2.76 * MS, MZ);
  ME.scale.setScalar(MS);
  ME.rotation.y = MA;
  g.add(ME);
  const m = new Builder(kit);
  const rib = (s) => {
    const o = new THREE.PlaneGeometry(0.17, 0.8, 3, 6);
    o.rotateZ(s * 0.13);
    return bend(o, (v) => {
      v.z += 0.012 * s + 0.01 * Math.sin(v.y * 9);
    });
  };
  for (const s of [-1, 1]) {
    m.add('cloth', rib(s), [s * 0.052, -0.4, 0], (x) => {
      const u = Math.abs(x) / 0.17;
      return u < 0.18 ? [0.62, 0.6, 0.55] : [0.03, 0.055, 0.22];
    });
  }
  {
    const y = -1.12;
    m.add(
      'metal',
      turn(
        [
          [0, -0.03],
          [0.315, -0.03],
          [0.335, -0.012],
          [0.335, 0.012],
          [0.315, 0.032],
          [0.285, 0.03],
          [0.27, 0.016],
          [0, 0.016],
        ],
        56,
        { crease: 40 },
      ),
      [0, y, 0, 0, Math.PI / 2],
      [0.8, 0.81, 0.84],
    );
    m.add(
      'metal',
      turn(
        [
          [0, 0.016],
          [0.27, 0.016],
        ].reverse(),
        40,
      ),
      [0, y, -0.004, 0, -Math.PI / 2],
      [0.8, 0.81, 0.84],
    );
    const pw = G.P.clone();
    m.add('metal', pw, [0, y - 0.2, 0.018, 0, 0, 0, [0.2, 0.205, 0.045]], [0.88, 0.89, 0.92]);
    const lf = ext(
      spline(
        [
          [0, 0],
          [0.018, 0.03],
          [0, 0.075],
          [-0.018, 0.03],
          [0, 0],
        ],
        2,
      ).slice(0, -1),
      0.014,
      0.005,
      { crease: 60 },
    );
    for (const s of [-1, 1])
      for (let i = 0; i < 9; i++) {
        const a = -Math.PI / 2 + s * (0.35 + i * 0.27);
        m.add(
          'metal',
          lf,
          [Math.cos(a) * 0.215, y + Math.sin(a) * 0.215, 0.02, 0, 0, a + (s > 0 ? 0.25 : Math.PI - 0.25)],
          [0.88, 0.89, 0.92],
        );
      }
    m.add('metal', torus(0.05, 0.012, 20, 7), [0, y + 0.37, 0], [0.8, 0.81, 0.84]);
    m.add('metal', rbox(0.2, 0.05, 0.03, 0.01), [0, y + 0.435, 0], [0.8, 0.81, 0.84]);
  }
  // ================= somebody's score sheet, pencil, flask and tea on the edge of the dais; eight low lamps
  b.push(-7.0, Y0, 9.45, -0.5);
  b.box('planks', 0.26, 0.012, 0.36, [0, 0.008, 0], [1.1, 0.7, 0.4], 0.004);
  b.add('dial', new THREE.BoxGeometry(0.225, 0.004, 0.31), [0, 0.016, 0.01], [0.8, 0.78, 0.72]);
  for (let i = 0; i < 12; i++)
    for (const x of [-0.05, 0.05])
      b.add(
        'dial',
        new THREE.BoxGeometry(0.075 - ((i * 37) % 5) * 0.006, 0.0006, 0.005),
        [x, 0.0185, -0.09 + i * 0.019],
        [0.03, 0.04, 0.1],
      );
  b.box('metal', 0.1, 0.012, 0.03, [0, 0.022, -0.16], 0xb8bcc0, 0.004);
  b.add('dial', cyl(0.004, 0.004, 0.17, 6, 0.001), [0.07, 0.024, 0.02, 0.5, Math.PI / 2], [0.7, 0.42, 0.03]);
  b.add(
    'metal',
    turn(
      [
        [0, 0],
        [0.042, 0],
        [0.045, 0.01],
        [0.045, 0.2],
        [0.036, 0.225],
        [0.036, 0.28],
        [0.03, 0.29],
        [0, 0.29],
      ],
      20,
    ),
    [-0.32, 0, 0.05],
    0x9aa7ae,
  );
  b.add(
    'metal',
    turn(
      [
        [0.028, 0],
        [0.038, 0.055],
        [0.035, 0.055],
        [0.026, 0.006],
        [0, 0.006],
      ],
      18,
    ),
    [-0.2, 0, 0.16],
    0xc6ccd0,
  );
  b.add('dial', new THREE.CircleGeometry(0.034, 16), [-0.2, 0.045, 0.16, 0, -Math.PI / 2], [0.22, 0.07, 0.015]);
  b.pop();
  for (let q = 0; q < 4; q++)
    for (const s of [-1, 1]) {
      const a = (q * Math.PI) / 2 + s * 0.515;
      const x = Math.sin(a) * 11.95;
      const z = Math.cos(a) * 11.95;
      b.add(
        'metal',
        turn(
          [
            [0.1, 0],
            [0.1, 0.03],
            [0.035, 0.06],
            [0.028, 0.52],
            [0.075, 0.56],
            [0.075, 0.58],
            [0, 0.58],
          ],
          14,
        ),
        [x, Y0, z],
        0x8a6a34,
      );
      b.add(
        'lamp',
        turn(
          [
            [0.05, 0.58],
            ...spline(
              [
                [0.075, 0.6],
                [0.095, 0.68],
                [0.07, 0.77],
              ],
              3,
            ),
          ],
          14,
        ),
        [x, Y0, z],
        [1, 0.72, 0.4],
      );
      b.add(
        'metal',
        turn(
          [
            [0.1, 0.765],
            [0.105, 0.775],
            [0.03, 0.83],
            [0.012, 0.87],
            [0, 0.875],
          ],
          14,
        ),
        [x, Y0, z],
        0x8a6a34,
      );
      W.lamp(x * 0.93, Y0 + 1.6, z * 0.93, 7.5, 0.62);
      W.halo(x, Y0 + 0.69, z, 0.55, [1, 0.66, 0.34], 0);
    }
  const lamp = kit.glow(0.5);
  const dial = kit.surf('flat', 1, { rough: 0.6 });
  const gold = kit.surf('flat', 1, { rough: 0.3, metal: 0.55 });
  b.build(g, { mats: { floor, lamp, dial, gold } });
  m.build(ME, { to: 1, mats: { cloth: kit.surf('flat', 1, { rough: 0.8, side: THREE.DoubleSide }) } });
  W.solid(0, 0, RD + 1.5);
  W.light(0, 7.5, 3, 24, [1, 0.88, 0.72], 0.5);

  // ================= pieces
  const by = {};
  const M0 = new THREE.Matrix4();
  const P0 = V();
  const Q0 = new THREE.Quaternion();
  const Q1 = new THREE.Quaternion();
  const S1 = V(1, 1, 1);
  const AX = V();
  const UP = V(0, 1, 0);
  for (const k of KINDS) {
    const l = pc.filter((p) => p.k === k);
    l.forEach((p, i) => (p.n = i));
    by[k] = instances(
      kit,
      G[k],
      white,
      l.map(() => mat4(0, 0, 0)),
      l.map((p) => [p.w, R(), 0]),
      { from: 0, to: 2, reflect: true },
    );
    g.add(by[k]);
  }
  const KF = 0.92;
  const KB = pc.findIndex((p) => p.k === 'K' && !p.w);
  const RF = 0.8;
  const TH = 1.694;
  const HT = { P: 1.95, R: 2.35, N: 2.85, B: 3.0, Q: 3.5, K: 4.05 };
  const X = new Float32Array(96);
  const YT = Y0 + 0.036;
  const a = V();
  const c = V();
  const cur = pc.map(() => 0);
  let fallen = 0;
  const spot = (i, st, o) => {
    const s = all[st][i];
    const p = pc[i];
    if (s >= 0) return o.set(sx(s & 7), YT, sz(s >> 3));
    const n = -1 - s;
    return o.set(p.w ? -10.4 : 10.4, Y0, (n - 2.5) * 1.6 * (p.w ? 1 : -1));
  };
  const put = (i, x, y, z, lx = 0, lz = 0) => {
    const p = pc[i];
    X[i * 3] = x;
    X[i * 3 + 1] = y;
    X[i * 3 + 2] = z;
    Q0.setFromAxisAngle(UP, p.w ? 0 : Math.PI);
    const l = Math.hypot(lx, lz);
    if (l > 1e-4) Q0.premultiply(Q1.setFromAxisAngle(AX.set(lz / l, 0, -lx / l), l));
    by[p.k].setMatrixAt(p.n, M0.compose(P0.set(x, y, z), Q0, S1));
    by[p.k].instanceMatrix.needsUpdate = true;
  };
  const show = (st) => {
    fallen = 0;
    for (let i = 0; i < 32; i++) {
      spot(i, st, a);
      put(i, a.x, a.y, a.z);
    }
  };
  /**
   * The black king tips over the rim of its foot, past the rook and off the board, across the view: th = angle, yaw =
   * rolling about once it lies.
   */
  const topple = (th, yaw = 0, y = YT) => {
    const p = pc[KB];
    const j = KB * 3;
    const f = KF + yaw;
    const dx = Math.sin(f);
    const dz = Math.cos(f);
    const s = RF * (1 - Math.cos(th));
    fallen = th;
    Q0.setFromAxisAngle(UP, Math.PI + yaw * 7).premultiply(Q1.setFromAxisAngle(AX.set(dz, 0, -dx), th));
    by.K.setMatrixAt(
      p.n,
      M0.compose(P0.set(X[j] + dx * s, y + RF * Math.sin(Math.max(0, th)), X[j + 2] + dz * s), Q0, S1),
    );
    by.K.instanceMatrix.needsUpdate = true;
  };

  // ================= light on the board, clock hands
  const lu = {
    uGlow: U.uGlow,
    uA: { value: V() },
    uB: { value: V() },
    uHi: { value: 0 },
    uGo: { value: 0 },
    uTk: { value: 0 },
    uPu: { value: -9 },
    uC: { value: V() },
    uRg: { value: 0 },
    uSt: { value: 0 },
  };
  const pg = new THREE.PlaneGeometry(HB * 2, HB * 2);
  pg.rotateX(-Math.PI / 2);
  const over = new THREE.Mesh(
    pg,
    lightMat(
      '',
      /* glsl */ `
        uniform vec3 uA, uB, uC;
        uniform float uHi, uGo, uTk, uPu, uRg, uSt;
        float sq( vec3 c ) {
          vec2 q = abs( vP.xz - c.xz );
          float m = max( q.x, q.y );
          return smoothstep( ${(SQ / 2).toFixed(2)}, ${(SQ / 2 - 0.02).toFixed(2)}, m ) * ( .42 + .58 * smoothstep( ${(SQ / 2 - 0.5).toFixed(2)}, ${(SQ / 2 - 0.04).toFixed(2)}, m ) );
        }
        void main() {
          float r = length( vP.xz - uC.xz ), e = r - uRg,
              ring = exp( -e * e * 5. ) + .45 * exp( -max( -e, 0. ) * .8 ) * step( e, 0. );
          vec2 d = uB.xz - uA.xz;
          float L = max( length( d ), .01 ), s, w;
          d /= L;
          vec2 q = vP.xz - uA.xz;
          s = dot( q, d );
          w = abs( dot( q, vec2( d.y, -d.x ) ) ); // the way of the piece: s metres along it, w beside it
          float on = smoothstep( .0, .3, s ) * smoothstep( uGo * L, uGo * L - .3, s ),
              way = uTk * on * ( smoothstep( .66, .30, w ) * .72 + exp( -( w - .62 ) * ( w - .62 ) * 196. ) * .9 )
              * ( .55 + .45 * s / L ), pu = uTk * smoothstep( .95, .2, w ) * smoothstep( -.4, .2, s ) * step( s, L )
              * exp( -( L - s - uPu ) * ( L - s - uPu ) * .30 );
          float g = uHi * max( max( sq( uA ) * .75, sq( uB ) ), way ), k = min( 1., g * .82 + pu );
          vec3 c = vec3( 1., .52, .10 ) * g * 1.15 + vec3( 1., .74, .30 ) * pu * 1.3 + vec3( 1., .86, .58 ) * ring
              * uSt;
          gl_FragColor = vec4( c * uGlow, k );
        }
      `,
      lu,
    ),
  );
  over.position.y = YT + 0.004;
  over.renderOrder = 5;
  g.add(over);
  const su = { uGlow: U.uGlow, uK: { value: 0 }, uUp: { value: 0 } };
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(1.35, 0.95, 9, 48, 1, true).translate(0, 4.5, 0),
    lightMat(
      // how squarely the wall of light faces the eye: its sides melt away instead of ending in a line
      /* glsl */ `
        vF = dot( normalize( cameraPosition - ( modelMatrix * vec4( position, 1. ) ).xyz ),
            normalize( mat3( modelMatrix ) * vec3( position.x, 0., position.z ) ) );
      `,
      /* glsl */ `
        uniform float uK, uUp;
        void main() {
          float h = vP.y / 9., a = atan( vP.z, vP.x ), ray = .55 + .25 * sin( a * 9. + uTime * .7 ) + .20
              * sin( a * 23. - uTime * 1.1 );
          float up = 1. - smoothstep( .05, .95, h ), side = smoothstep( .0, .75, abs( vF ) );
          gl_FragColor = vec4( vec3( 1., .70, .30 ) * uGlow * uK * ray * up * up * side * 1.15
              * smoothstep( uUp, uUp - .35, h ), 0. );
        }
      `,
      su,
      THREE.DoubleSide,
    ),
  );
  shaft.visible = false;
  shaft.renderOrder = 24; // after the lake (20), which lies behind it and would paint over it
  g.add(shaft); // light standing on the square of the mating rook: tall enough to see from any side
  const hand = ext(
    [
      [-0.5, -0.16],
      [0.5, -0.16],
      [0.36, 0.8],
      [0, 1],
      [-0.36, 0.8],
    ],
    0.008,
    0,
  );
  const HL = [
    [0.03, 0.26, 0.02],
    [0.022, 0.39, 0.03],
    [0.009, 0.42, 0.04],
  ];
  const hands = instances(
    kit,
    hand,
    dial,
    Array.from({ length: 12 }, () => mat4(0, 0, 0)),
    Array.from({ length: 12 }, (_, i) => (i % 3 === 2 ? [0.62, 0.03, 0.02] : [0.012, 0.013, 0.016])),
    { from: 0, to: 0 },
  );
  g.add(hands);
  const plg = turn(
    [
      [0, -0.2],
      [0.05, -0.2],
      [0.05, 0.055],
      [0.13, 0.07],
      [0.145, 0.09],
      [0.14, 0.125],
      [0.09, 0.145],
      [0, 0.15],
    ],
    24,
  );
  const plung = instances(kit, plg, 'metal', [mat4(0, 0, 0), mat4(0, 0, 0)], [lin(BRASS), lin(BRASS)], {
    from: 0,
    to: 0,
  });
  g.add(plung);
  const M1 = new THREE.Matrix4();
  const M2 = new THREE.Matrix4();
  const MC = mat4(CX, Y0, CZ, CA, 0, 0, CS);
  const S2 = V();
  const used = [0, 0];
  const press = [0, 1];
  let shownT = -1;
  const clock = () => {
    const q = Math.floor(used[0] * 4) + Math.floor(used[1] * 4) * 1e4;
    if (q !== shownT) {
      shownT = q;
      for (let f = 0; f < 2; f++)
        for (let s = 0; s < 2; s++) {
          const t = Math.floor(used[f ? 1 - s : s]) + 3300;
          const an = [t / 43200 + 11 / 12, t / 3600, t / 60];
          for (let h = 0; h < 3; h++) {
            const [w, l, z] = HL[h];
            M1.makeRotationY(f * Math.PI);
            M2.compose(
              P0.set((s ? 1 : -1) * DX, DY, DZ + z),
              Q0.setFromAxisAngle(AX.set(0, 0, 1), -an[h] * Math.PI * 2),
              S2.set(w, l, 1),
            );
            hands.setMatrixAt(f * 6 + s * 3 + h, M0.multiplyMatrices(MC, M1.multiply(M2)));
          }
        }
      hands.instanceMatrix.needsUpdate = true;
    }
  };
  const plunge = () => {
    for (let s = 0; s < 2; s++) {
      M1.makeTranslation((s ? 1 : -1) * DX, DY + 0.8 - 0.075 * press[s], 0);
      plung.setMatrixAt(s, M0.multiplyMatrices(MC, M1));
    }
    plung.instanceMatrix.needsUpdate = true;
  };

  // ================= the game
  const kl = W.light(sx(3.5), 3.2, sz(7) + 1.4, 15, [1, 0.8, 0.48], 0, { day: 1 });
  const GO = 2.0;
  const LEAD = 1.5;
  const PLY = 2.6;
  const F = new Float32Array(96);
  const D = new Float32Array(32);
  const fx = V();
  let mode = 'hold';
  let st = LAST - 1;
  let t = 0;
  let next = 0;
  let ringT = -1;
  let loud = 0;
  let landed = false;
  let lead = 0;
  let down = false;
  const mark = (k) => {
    if (k < 0) {
      lu.uHi.value = 0;
      return;
    }
    const o = mv[k];
    lu.uA.value.set(sx(o.a & 7), 0, sz(o.a >> 3));
    lu.uB.value.set(sx(o.b & 7), 0, sz(o.b >> 3));
    lu.uTk.value = pc[o.i].k === 'N' ? 0 : 1;
    lu.uGo.value = 0;
  };
  const dust = (x, z, n, W) => {
    for (let i = 0; i < n; i++) {
      const q = (i / n) * 6.283 + Math.random();
      fx.set(x + Math.cos(q) * 0.7, YT + 0.08, z + Math.sin(q) * 0.7).applyMatrix4(g.matrixWorld);
      W.fx.emit({
        x: fx.x,
        y: fx.y,
        z: fx.z,
        vx: Math.cos(q - g.rotation.y) * 1.3,
        vy: 0.25,
        vz: Math.sin(q - g.rotation.y) * 1.3,
        size: 0.18,
        grow: 0.7,
        life: 0.9,
        color: [0.72, 0.68, 0.6],
        alpha: 0.22,
        drag: 2.5,
      });
    }
  };
  const gather = (to, then) => {
    mode = 'go';
    t = 0;
    st = to;
    next = then;
    for (let i = 0; i < 32; i++) {
      F[i * 3] = X[i * 3];
      F[i * 3 + 1] = X[i * 3 + 1];
      F[i * 3 + 2] = X[i * 3 + 2];
      D[i] = Math.random() * 0.45;
    }
    lu.uHi.value = 0;
  };
  const play = (k, wait = 0) => {
    mode = 'play';
    st = k;
    t = -wait;
    lead = wait;
    landed = false;
    mark(k);
  };
  const finish = (W) => {
    ringT = 0;
    down = false;
    W.sound?.('bell', sx(3), 2, sz(7), loud ? 1 : 0.35);
    if (loud) W.sound?.('chime', sx(3), 2, sz(7), 0.6);
    const o = lu.uC.value.set(sx(3), 0, sz(7));
    shaft.position.set(o.x, YT, o.z);
    for (let i = 0; i < 54; i++) {
      const q = (i / 54) * 6.283;
      fx.set(o.x + Math.cos(q) * 1.05, YT + 0.1, o.z + Math.sin(q) * 1.05).applyMatrix4(g.matrixWorld);
      W.fx.emit({
        x: fx.x,
        y: fx.y,
        z: fx.z,
        vx: (Math.random() - 0.5) * 0.7,
        vy: 2.2 + Math.random() * 3.2,
        vz: (Math.random() - 0.5) * 0.7,
        size: 0.07 + Math.random() * 0.06,
        grow: -0.02,
        life: 1.2 + Math.random() * 1.2,
        color: [1, 0.72, 0.3],
        alpha: 1,
        drag: 0.7,
        fall: 1.4,
        glow: 2.2,
        kind: 1,
        wind: 0.1,
      });
    }
  };
  const step = (W) => {
    const o = mv[st];
    const p = pc[o.i];
    const hop = p.k === 'N';
    const T = hop ? 1.15 : 1.3;
    const u = clamp((t - 0.1) / T);
    const e = u * u * (3 - 2 * u);
    lu.uGo.value = e;
    spot(o.i, st, a);
    spot(o.i, st + 1, c);
    const dx = c.x - a.x;
    const dz = c.z - a.z;
    const L = Math.hypot(dx, dz);
    const ln = (hop ? 0.16 : 0.045) * Math.sin(u * Math.PI * 2) * (u < 1 ? 1 : 0);
    put(
      o.i,
      lerp(a.x, c.x, e),
      YT + (hop ? 4.6 * 4 * u * (1 - u) * 0.95 : 0),
      lerp(a.z, c.z, e),
      (dx / L) * ln,
      (dz / L) * ln,
    );
    if (!landed && u >= 1) {
      landed = true;
      if (hop) dust(c.x, c.z, 10, W);
      if (st < LAST - 1) W.sound?.('clack', c.x, 1, c.z, 0.35);
    }
    if (o.r >= 0) {
      spot(o.r, st, a);
      spot(o.r, st + 1, c);
      const v = smooth(0.35, 1.45, t);
      put(o.r, lerp(a.x, c.x, v), YT + Math.sin(v * Math.PI) * 4.3, lerp(a.z, c.z, v));
    }
    if (o.c >= 0) {
      const h = HT[pc[o.c].k] + 0.3;
      const s0 = hop ? 0.25 : 0.1;
      const s1 = hop ? 0.95 : 0.8 * T * (1 - 0.35 / Math.max(1, L / SQ));
      if (t < 1.35) {
        spot(o.c, st, a);
        put(o.c, a.x, a.y - h * smooth(s0, Math.max(s0 + 0.45, s1), t), a.z);
      } else {
        spot(o.c, st + 1, a);
        put(o.c, a.x, a.y - h * (1 - easeOut((t - 1.35) / 0.9)), a.z);
      }
    }
  };
  /** After mate: a shudder, the fall, two small bounces, a last roll. Seconds since the rook arrived. */
  const kingFalls = (W) => {
    const s = t - 0.25;
    const f = (t - 0.6) / 1.0;
    const q = t - 1.6;
    if (s < 0) return;
    if (f < 0) return topple(-0.055 * Math.sin(clamp(s / 0.35) * Math.PI));
    if (q < 0) return topple(TH * Math.pow(f, 2.7));
    if (!down) {
      down = true;
      const j = KB * 3;
      if (mode === 'mate') W.sound?.('clack', X[j] + 1.5, 0.6, X[j + 2] + 1.0, 0.9);
      for (const v of [1.1, 2.4, 3.6]) dust(X[j] + v * Math.sin(KF), X[j + 2] + v * Math.cos(KF), 6, W);
    }
    const b =
      q < 0.3 ? 0.13 * Math.sin((q / 0.3) * Math.PI) : q < 0.48 ? 0.035 * Math.sin(((q - 0.3) / 0.18) * Math.PI) : 0;
    topple(TH - b, q < 3 ? 0.075 * Math.exp(-1.9 * q) * Math.sin(q * 4.2) : 0);
  };
  show(LAST - 1);
  mark(-1);
  clock();
  plunge();

  // ================= two of the team on the rim of the dais
  folk(W, g, [
    {
      x: -6.95,
      z: 9.15,
      y: Y0,
      at: [-2, 2],
      skin: 0x86543a,
      top: 0x2f4a66,
      sleeve: 0.55,
      legs: 0x35322e,
      pose: 'folded',
      nod: 0.22,
      solid: false,
      tall: 1.76,
    },
    {
      x: -6.05,
      z: 9.6,
      y: Y0,
      at: [-2, 1],
      she: 1,
      skin: 0xa06d47,
      top: 0xc9b48a,
      topDo: 'jacket',
      placket: 0x7a2f35,
      legs: 0x2a3242,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'point',
      solid: false,
    },
  ]);
  return {
    board: () =>
      pc.map((p, i) => [
        p.w ? p.k : p.k.toLowerCase(),
        +X[i * 3].toFixed(2),
        +X[i * 3 + 1].toFixed(2),
        +X[i * 3 + 2].toFixed(2),
      ]),
    sq: SQ,
    visit(W, instant) {
      ringT = -1;
      lu.uSt.value = 0;
      lu.uPu.value = -9;
      shaft.visible = false;
      kl.k = 0;
      if (instant) {
        st = LAST;
        show(LAST);
        mark(LAST - 1);
        lu.uHi.value = lu.uGo.value = 1;
        mode = 'mate';
        t = 6;
        down = true;
        topple(TH);
        loud = 0;
        return;
      }
      loud = 1;
      if (mode === 'hold') play(LAST - 1, LEAD);
      else gather(LAST - 1, 1);
    },
    tick(dt, W) {
      dt = Math.min(dt, 0.1);
      t += dt;
      const time = W.U.uTime.value;
      ME.rotation.x = -0.09 + Math.sin(time * 1.3) * 0.035;
      ME.rotation.y = MA + Math.sin(time * 0.7) * 0.16;
      lamp.userData.k.value = 0.35 + 2.4 * W.U.uNight.value;
      if (mode === 'play') {
        lu.uHi.value = clamp((t + lead) * 2);
        step(W);
        const w = st % 2;
        if (t < 1.4) used[w] += dt;
        else used[1 - w] += dt;
        if (st === LAST - 1 && t >= 1.45) {
          st = LAST;
          show(LAST);
          mode = 'mate';
          t = 0;
          finish(W);
          loud = 0;
        } else if (t >= PLY) {
          const k = st + 1;
          show(k);
          play(k);
        }
      } else if (mode === 'go') {
        let busy = false;
        for (let i = 0; i < 32; i++) {
          const h = HT[pc[i].k] + 0.35;
          const j = i * 3;
          spot(i, st, a);
          const lies = i === KB && fallen;
          if (!lies && Math.abs(F[j] - a.x) + Math.abs(F[j + 2] - a.z) + Math.abs(F[j + 1] - a.y) < 0.02) continue;
          const q = t - D[i];
          if (q < 0.75) {
            busy = true;
            if (lies) topple(fallen, 0, YT - 1.8 * smooth(0, 0.75, q));
            else put(i, F[j], F[j + 1] - h * smooth(0, 0.75, q), F[j + 2]);
          } else {
            if (lies) fallen = 0;
            const v = easeOut((q - 0.75) / 0.8);
            if (v < 1) busy = true;
            put(i, a.x, a.y - h * (1 - v), a.z);
          }
        }
        if (!busy && t > GO) {
          show(st);
          if (next) play(st);
          else {
            used[0] = used[1] = 0;
            mode = 'wait';
            t = 0;
          }
        }
      } else if (mode === 'wait') {
        if (t > 1.2) play(0);
      } else if (mode === 'mate') {
        if (t < 6) kingFalls(W);
        if (t > 14) gather(0, 0);
      }
      if (ringT >= 0) {
        ringT += dt;
        lu.uRg.value = 0.9 + 4.6 * ringT;
        lu.uSt.value = 1.5 * smooth(0, 0.15, ringT) * smooth(3.3, 0.8, ringT);
        lu.uPu.value = -1.5 + 11 * ringT;
        shaft.visible = ringT < 4;
        su.uUp.value = 1.3 * easeOut(ringT / 0.7);
        su.uK.value = 1.6 * smooth(0, 0.12, ringT) * smooth(4, 1.2, ringT);
        kl.k = 1.5 * smooth(0, 0.3, ringT) * smooth(3.8, 1.4, ringT);
        if (ringT > 4) {
          ringT = -1;
          lu.uSt.value = 0;
          lu.uPu.value = -9;
          kl.k = 0;
          shaft.visible = false;
        }
      }
      {
        const w = mode === 'mate' ? 0 : mode === 'play' ? (t < 1.4 ? st % 2 : 1 - (st % 2)) : mode === 'hold' ? 0 : 0;
        const k = Math.min(1, dt * 14);
        if (Math.abs(press[0] - (1 - w ? 0 : 1)) + Math.abs(press[1] - (w ? 0 : 1)) > 0.004) {
          press[0] += ((w ? 1 : 0) - press[0]) * k;
          press[1] += ((w ? 0 : 1) - press[1]) * k;
          plunge();
        }
      }
      if (mode === 'hold') used[0] += dt;
      clock();
    },
  };
}
