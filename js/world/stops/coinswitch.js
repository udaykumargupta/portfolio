// coinswitch: live prices run as light in the paving of a plaza, become one river and climb the seam of a slim tower at
// blue hour. A lit number counts 35 pods down to one service.
import * as THREE from 'three';
import { U, std, patch } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  ext,
  turn,
  cyl,
  bend,
  circle,
  letters,
  canvasTex,
  mat4,
  instances,
  shapes,
  trace,
  join,
  FONT,
  REFLECT_LAYER,
} from '../kit.js';
import { rand, lerp, clamp, smooth, spline } from './lib.js';
import { folk } from '../people.js';
import { litSurf, officeGlass, clearGlass, tuft, leafMat } from './building.js';

const TX = 5;
const TZ = -45;
const YAW = -0.11;
const FL = 0.55;
const PX = 2.2;
const PZ = -25.5; // tower centre, its turn, its ground floor; the place where everything meets
// a phone held upright shows only a strip above the card: there the ring of houses matters more than the tower
const tall = () => innerWidth < innerHeight;
export const shot = {
  get pos() {
    return tall() ? [-14, 9, 13] : [-8.4, 7.1, -6.6];
  },
  get look() {
    return tall() ? [3.2, 7.4, -29] : [3.6, 12.2, -38];
  },
  get fov() {
    return tall() ? 53 : 62.5;
  },
  hour: 18.9,
};
export const plan = {
  clear: [
    [0, 0, 20, 5],
    [0, -28, 24, 6],
    [6, -46, 20, 6],
    [25, -12, 13, 5],
    [25, 4, 8, 4],
    [20, -32, 12, 5],
  ],
  ground: [
    ...[
      [2, -30, 10],
      [-8, -27, 11],
      [-12, -36, 9.5],
      [-4, -46, 10],
      [10, -46, 10],
      [13, -31, 9],
      [8, -23, 4.5],
      [-13, -19, 4.5],
    ].map(([x, z, r]) => ({ x, z, r, kind: 'cobble', soft: 1 })),
    { x: 4, z: -40, r: 30, kind: 'lawn', soft: 6 },
  ],
};

const STONE = 0xefe6d8;
const PALE = 0xdcd8d0;
const BRONZE = 0x5a4c3e;
const BRASS = 0xb58a52;
const OAK = [2.3, 1.42, 0.78];

/**
 * Drag a cross-section [[side, up], …] along a path of [x, y, z]. Sharp edges round the section, smooth along the path.
 * aL: metres along, 0…1 across.
 */
function sweep(path, sec, { closed = false, ring = true } = {}) {
  const n = path.length;
  const P = [];
  const N = [];
  const Q = [];
  const I = [];
  const S = [];
  let L = 0;
  for (let i = 0; i < n; i++) {
    const a = path[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const c = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const dx = c[0] - a[0];
    const dz = c[2] - a[2];
    const l = Math.hypot(dx, dz) || 1;
    if (i) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
    S.push([-dz / l, dx / l, L]);
  }
  const m = sec.length;
  const e = ring ? m : m - 1;
  for (let k = 0; k < e; k++) {
    const [s0, u0] = sec[k];
    const [s1, u1] = sec[(k + 1) % m];
    const ds = s1 - s0;
    const du = u1 - u0;
    const l = Math.hypot(ds, du) || 1;
    const ns = du / l;
    const nu = -ds / l;
    const b = P.length / 3;
    for (let i = 0; i < n; i++) {
      const p = path[i];
      const [sx, sz, d] = S[i];
      for (const [s, u, w] of [
        [s0, u0, 0],
        [s1, u1, 1],
      ]) {
        P.push(p[0] + sx * s, p[1] + u, p[2] + sz * s);
        N.push(sx * ns, nu, sz * ns);
        Q.push(d, w);
      }
    }
    const c = closed ? n : n - 1;
    for (let i = 0; i < c; i++) {
      const a = b + i * 2;
      const q = b + ((i + 1) % n) * 2;
      I.push(a, a + 1, q, a + 1, q + 1, q);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  g.userData = { q: Q, len: L }; // make every face look the way its normal points
  {
    const p = g.attributes.position;
    const v = [V(), V(), V()];
    const t = V();
    const o = V();
    v.forEach((x, k) => x.fromBufferAttribute(p, I[k]));
    t.subVectors(v[1], v[0]).cross(o.subVectors(v[2], v[0]));
    if (t.dot(o.set(N[I[0] * 3], N[I[0] * 3 + 1], N[I[0] * 3 + 2])) < 0)
      for (let i = 0; i < I.length; i += 3) {
        const x = I[i + 1];
        I[i + 1] = I[i + 2];
        I[i + 2] = x;
      }
    g.setIndex(I);
  }
  return g;
}
const curve = (pts, n) =>
  new THREE.CatmullRomCurve3(
    pts.map((p) => V(...p)),
    false,
    'centripetal',
  )
    .getSpacedPoints(n)
    .map((p) => [p.x, p.y, p.z]);

/**
 * Channel letters: a bright face, darker returns, and a dark plate behind that stands out round every letter and keeps
 * the word readable in front of lit windows. c: linear rgb of the face.
 */
function channel(str, size, depth, c, { weight = 800, track = 0, pad = 0.05 } = {}) {
  const face = letters(str, size, depth, { weight, bevel: 0, track });
  const res = 150;
  const m = Math.ceil(res * 0.4);
  const w = Math.ceil((face.userData.width / size) * res) + m * 2;
  const by = res * 1.3;
  const back = join(
    shapes(
      trace(
        (g) => {
          g.font = `${weight} ${res / 0.72}px ${FONT}`;
          if ('letterSpacing' in g) g.letterSpacing = track + 'px';
          g.textBaseline = 'alphabetic';
          g.lineJoin = 'round';
          g.lineWidth = pad * 2 * res;
          g.fillStyle = g.strokeStyle;
          g.strokeText(str, m, by);
          g.fillText(str, m, by);
        },
        w,
        Math.ceil(res * 1.8),
      ),
      size / res,
      w / 2,
      by,
    ).map((s) => ext(s, depth * 0.5, 0)),
  );
  back.translate(0, 0, -depth * 0.45);
  const geo = join([face, back]);
  const n = geo.attributes.normal;
  const o = new Float32Array(n.count * 3);
  const nf = face.attributes.position.count;
  for (let i = 0; i < n.count; i++) {
    const k = i >= nf ? 0.012 : n.getZ(i) > 0.7 ? 1 : 0.22;
    for (let j = 0; j < 3; j++) o[i * 3 + j] = c[j] * k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(o, 3));
  geo.userData.width = face.userData.width;
  return geo;
}

// ---- the tower's plan: an ellipse cut in two by the seam; the left leaf is larger and taller
const H0 = 8;
const ST = 3.4;
const A = 6.9;
const C = 5.5;
const swell = (y) => {
  const t = clamp((y - H0) / 28);
  return 1 + 0.035 * Math.sin(t * Math.PI) - 0.15 * t * t;
};
const LEAF = [
  { s: -1, k: 1.05, n: 7, gap: 1.05 },
  { s: 1, k: 0.97, n: 6, gap: 1.05 },
];
const NF = 15;
/**
 * Corner i of leaf l (0 at the front of the seam, NF at the back), at height y. phi grows to the right seen from
 * outside.
 */
const corner = (l, i, y, inset = 0) => {
  const g = Math.asin(l.gap / (A * l.k));
  const th = lerp(g, Math.PI - g, i / NF);
  const q = l.k * swell(y);
  return [l.s * Math.sin(th) * (A * q - inset), y, Math.cos(th) * (C * q - inset)];
};

export function build(W, g) {
  const kit = W.kit;
  const G = new THREE.Group();
  G.position.set(TX, FL, TZ);
  G.rotation.y = YAW;
  g.add(G);
  G.updateMatrixWorld(true);
  const b = new Builder(kit);
  const R = rand(17);
  const cy = Math.cos(YAW);
  const sy = Math.sin(YAW);
  const toStop = (x, z) => [TX + x * cy + z * sy, TZ - x * sy + z * cy];
  const uGo = { value: 0.3 };
  const uUp = { value: 0.2 };
  const uOld = { value: 1 };
  const uCrown = { value: 0.35 };
  const uTick = { value: 0.35 };
  const warm = 'vec3( 1., .68, .38 )';
  const cutStone = (rough) =>
    litSurf(
      kit,
      'marble',
      0.35,
      /* glsl */ `
        float s = smoothstep( .3, .9, abs( n.z ) + abs( n.x ) );
        return ${warm} * s * ( .10 + .75 * exp( -max( p.y, 0. ) * .42 ) + .42 * smoothstep( 6.7, 7.0, p.y )           * smoothstep( 8.4, 7.2, p.y )                           // the name on the roof lights the edge it stands on
        + 2. * smoothstep( 7.3, 8.25, p.y ) * step( p.y, 8.6 ) * smoothstep( 4., 7.5, p.z )
            * smoothstep( 8.8, 6.4, abs( p.x ) ) );
      `,
      { id: 'cs', night: 0.42, day: 0, rough },
    );
  const cut = cutStone(0.75);
  const paving = cutStone(1.8); // the ground of it is dull: from the air the moon shone back from it as from snow
  const cast = litSurf(kit, 'flat', 1, `return ${warm} * ( .10 + .30 * smoothstep( .3, -.8, n.y ) );`, {
    id: 'csc',
    night: 0.75,
    day: 0,
    rough: 0.7,
    grain: 0.3,
  });
  const soffit = litSurf(
    kit,
    'planks',
    0.42,
    /* glsl */ `
      vec2 g = ( fract( p.xz / 2.2 ) - .5 ) * 2.2;
      return ${warm} * ( .5 + 1.2 * exp( -dot( g, g ) * 1.7 ) );
    `,
    { id: 'css', night: 1.1, day: 0.12, bump: 1.2 },
  );
  const crown = litSurf(
    kit,
    'flat',
    1,
    /* glsl */ `
      return mix( vec3( .25, .62, .78 ), vec3( .80, 1., .96 ), smoothstep( 30., 37., p.y ) ) * uCrown
          * ( .35 + 1.1 * smoothstep( 27., 34., p.y ) );
    `,
    { id: 'crown', night: 1.5, day: 0.1, rough: 0.35, pre: 'uniform float uCrown;', uniforms: { uCrown } },
  );
  const strip = kit.glow(1.6);
  const sign = kit.glow(1.6);
  const clear = clearGlass(0.1);
  const rooms = officeGlass([4.1, ST, 6.5], {
    pane: [1.37, ST],
    seed: 3,
    night: 0.72,
    day: 0.04,
    tint: [1, 0.88, 0.74],
    curved: true,
  });

  // ---- curved fronts: flat panes between slim fins, one ring of floor edge per storey
  const glassP = [];
  const glassN = [];
  const glassQ = [];
  const front = (at, i0, i1, y0, y1, flip, u0 = 0, yb = y0) => {
    let u = u0;
    for (let i = i0; i < i1; i++) {
      const a = at(i, y0);
      const c = at(i + 1, y0);
      const a1 = at(i, y1);
      const c1 = at(i + 1, y1);
      const w = Math.hypot(c[0] - a[0], c[2] - a[2]);
      const [p0, p1, p2, p3] = flip ? [c, a, a1, c1] : [a, c, c1, a1];
      const n = V(...p1)
        .sub(V(...p0))
        .cross(V(...p3).sub(V(...p0)))
        .normalize();
      const U0 = flip ? -u - w : u;
      const U1 = flip ? -u : u + w;
      for (const [q, uu, v] of [
        [p0, U0, y0],
        [p1, U1, y0],
        [p2, U1, y1],
        [p0, U0, y0],
        [p2, U1, y1],
        [p3, U0, y1],
      ]) {
        glassP.push(...q);
        glassN.push(n.x, n.y, n.z);
        glassQ.push(uu + 200 * 4.1, v - yb);
      }
      u += w;
    }
  };
  const yaw = (a, c) => Math.atan2(-(c[2] - a[2]), c[0] - a[0]);
  for (const [li, l] of LEAF.entries()) {
    const top = H0 + l.n * ST;
    const fl = l.s < 0;
    for (let k = 0; k < l.n; k++) {
      const y0 = H0 + k * ST;
      const y1 = y0 + ST;
      const sky = li === 0 && (k === 3 || k === 4);
      const at = (i, y) => corner(l, i, y, sky ? 1.7 : 0.1);
      front(at, 0, NF, y0, y1, fl, li * 37 + k * 0, sky ? H0 + 3 * ST : H0);
      const ring = Array.from({ length: NF + 1 }, (_, i) => corner(l, i, y0));
      if (!(sky && k === 4)) {
        b.add(
          'cast',
          sweep(
            ring,
            l.s < 0
              ? [
                  [0.06, -0.22],
                  [-0.1, -0.22],
                  [-0.1, 0.16],
                  [0.06, 0.16],
                ]
              : [
                  [0.1, -0.22],
                  [-0.06, -0.22],
                  [-0.06, 0.16],
                  [0.1, 0.16],
                ],
          ),
          [0, 0, 0],
          PALE,
        );
      }
      for (let i = 0; i <= NF; i++) {
        const c0 = corner(l, i, y0, sky ? 1.72 : 0.02);
        const c1 = corner(l, i, y1, sky ? 1.72 : 0.02);
        const a = Math.atan2(c0[0] / A, c0[2] / C);
        const h = ST;
        b.push((c0[0] + c1[0]) / 2, y0 + h / 2, (c0[2] + c1[2]) / 2, a);
        b.box('steel', 0.055, h, sky ? 0.1 : 0.26, [0, 0, 0], BRONZE, 0);
        b.pop();
      }
    }
    // sky lobby: floor and ceiling run out to the edge of the leaf, planting along it
    if (li === 0) {
      const plate = (y, h, mat, c, ins = 0) => {
        const s = [...Array.from({ length: NF + 1 }, (_, i) => corner(l, i, y, ins))];
        const o = ext(
          s.map((q) => [q[0], -q[2]]),
          h,
          0.02,
          { crease: 25 },
        );
        o.rotateX(-Math.PI / 2);
        b.add(mat, o, [0, y, 0], c);
      };
      plate(H0 + 3 * ST, 0.3, 'cast', PALE);
      plate(H0 + 5 * ST, 0.3, 'cast', PALE);
      plate(H0 + 5 * ST - 0.18, 0.05, 'soffit', OAK, 0.25);
    }
    {
      const s = Array.from({ length: NF + 1 }, (_, i) => corner(l, i, top));
      const o = ext(
        s.map((q) => [q[0], -q[2]]),
        0.4,
        0.03,
        { crease: 25 },
      );
      o.rotateX(-Math.PI / 2);
      b.add('cast', o, [0, top, 0], PALE);
    }
    // blades along the seam, front and back, and the closing wall behind them
    for (const i of [0, NF])
      for (let k = 0; k < l.n + 1; k++) {
        const y0 = H0 + k * ST;
        const y1 = Math.min(y0 + ST, top + 2.2);
        if (y1 <= y0) continue;
        const c0 = corner(l, i, y0);
        const c1 = corner(l, i, y1);
        const z = (c0[2] + c1[2]) / 2 + (i ? -0.25 : 0.25);
        b.push((c0[0] + c1[0]) / 2, (y0 + y1) / 2, z, 0, Math.atan2(c1[2] - c0[2], y1 - y0));
        b.box('cast', 0.16, y1 - y0 + 0.02, 1.1, [0, 0, 0], PALE, 0);
        b.pop();
      }
    b.box('cast', 0.12, top - H0, 9.4, [l.s * 1.2, (top + H0) / 2, 0], 0xb9b4ab, 0);
  }

  // ---- crown: slim blades rising towards the seam, lit from within
  const crest = (f) => 1.1 + 3.6 * Math.pow(1 - f, 2.4) + 1.6 * Math.pow(f, 5);
  for (const l of LEAF) {
    const top = H0 + l.n * ST;
    const rail = [];
    for (let i = 0; i <= NF * 2; i++) {
      const f = i / (NF * 2);
      const i0 = Math.min(NF - 1, i >> 1);
      const t = i / 2 - i0;
      const h = crest(f);
      const at = (y, ins) => {
        const a = corner(l, i0, y, ins);
        const c = corner(l, i0 + 1, y, ins);
        return [lerp(a[0], c[0], t), y, lerp(a[2], c[2], t)];
      };
      const p0 = at(top + 0.3, 0.12);
      const p1 = at(top + 0.3 + h, 0.3);
      const a = Math.atan2(p0[0] / A, p0[2] / C);
      const n = 4;
      for (let k = 0; k < n; k++) {
        const u = (k + 0.5) / n;
        b.push(lerp(p0[0], p1[0], u), lerp(p0[1], p1[1], u), lerp(p0[2], p1[2], u), a);
        b.box('crown', 0.06, h / n + 0.01, 0.36, [0, 0, 0], 0xdfe6e6, 0);
        b.pop();
      }
      rail.push(p1);
    }
    b.add(
      'steel',
      sweep(rail, [
        [-0.05, -0.03],
        [0.05, -0.03],
        [0.05, 0.04],
        [-0.05, 0.04],
      ]),
      [0, 0, 0],
      BRONZE,
    );
    b.add(
      'crown',
      sweep(
        Array.from({ length: NF + 1 }, (_, i) => corner(l, i, top + 0.25, 1.0)),
        [
          [-0.05, 0],
          [0.05, 0],
          [0.05, 0.7],
          [-0.05, 0.7],
        ],
      ),
      [0, 0, 0],
      0xffffff,
    );
  }
  // ---- base: stone piers round a glass hall, open in the middle where the river goes in
  const se = (rx, rz, n = 72, e = 2.7) => {
    const o = [];
    const m = 720;
    let L = 0;
    let last = null;
    const q = [];
    for (let i = 0; i <= m; i++) {
      const t = (i / m) * Math.PI * 2;
      const c = Math.cos(t);
      const z = Math.sin(t);
      const w = [Math.sign(z) * Math.abs(z) ** (2 / e) * rx, Math.sign(c) * Math.abs(c) ** (2 / e) * rz];
      if (last) L += Math.hypot(w[0] - last[0], w[1] - last[1]);
      q.push([...w, L]);
      last = w;
    }
    let k = 0;
    for (let i = 0; i < n; i++) {
      const d = (L * i) / n;
      while (k < m - 1 && q[k + 1][2] < d) k++;
      const t = (d - q[k][2]) / (q[k + 1][2] - q[k][2] || 1);
      o.push([lerp(q[k][0], q[k + 1][0], t), lerp(q[k][1], q[k + 1][1], t)]);
    }
    return o;
  };
  const disc = (mat, rx, rz, y0, y1, c, bv = 0.03) => {
    const o = ext(
      se(rx, rz, 64)
        .map(([x, z]) => [x, -z])
        .reverse(),
      y1 - y0,
      bv,
      { crease: 25 },
    );
    o.rotateX(-Math.PI / 2);
    b.add(mat, o, [0, (y0 + y1) / 2, 0], c);
  };
  for (let i = 0; i < 3; i++) disc('cut', 10.9 + i * 0.42, 9.7 + i * 0.42, -1.6, -i * 0.15, STONE);
  disc('soffit', 9.9, 8.7, 6.94, 6.99, OAK, 0.005);
  disc('cast', 9.9, 8.7, 7.0, 7.96, PALE);
  b.add(
    'cut',
    sweep(
      se(10.1, 8.9, 72).map(([x, z]) => [x, 0, z]),
      [
        [-0.55, 6.86],
        [0.5, 6.86],
        [0.5, 8.12],
        [0.3, 8.2],
        [-0.55, 8.2],
      ],
      { closed: true },
    ),
    [0, 0, 0],
    STONE,
  );
  b.add(
    'steel',
    sweep(
      se(10.1, 8.9, 72).map(([x, z]) => [x, 0, z]),
      [
        [-0.56, 6.8],
        [0.52, 6.8],
        [0.52, 6.88],
        [-0.56, 6.88],
      ],
      { closed: true },
    ),
    [0, 0, 0],
    BRONZE,
  );
  {
    const w = se(8.5, 7.3, 72);
    const at = (i, y) => [w[(i + 720) % 72][0], y, w[(i + 720) % 72][1]];
    for (let k = 0; k < 2; k++) {
      front(at, 3, 69, k * ST, (k + 1) * ST + (k ? 0.2 : 0), false, 90 * 4.1, 0);
      for (let i = 3; i <= 69; i++) {
        const a = at(i, 0);
        const c = at(i + 1, 0);
        b.box('steel', 0.06, ST, 0.14, [a[0], (k + 0.5) * ST, a[2], Math.atan2(a[0], a[2] * 1.2)], BRONZE, 0);
      }
    }
    b.add(
      'steel',
      sweep(
        Array.from({ length: 67 }, (_, i) => at(i + 3, 0)),
        [
          [-0.1, 3.18],
          [0.1, 3.18],
          [0.1, 3.5],
          [-0.1, 3.5],
        ],
      ),
      [0, 0, 0],
      BRONZE,
    );
    const pr = se(10.0, 8.8, 34);
    pr.forEach(([x, z], i) => {
      if (i < 2 || i > 32) return;
      const n = pr[(i + 1) % 34];
      const m = pr[i - 1];
      const a = Math.atan2(-(n[1] - m[1]), n[0] - m[0]);
      b.box('cut', 0.42, 6.9, 0.95, [x, 3.45, z, a], STONE, 0.03);
    });
  }
  for (const q of [-1, 1]) {
    b.box('cut', 0.55, 6.95, 6.6, [q * 2.55, 3.47, 6.3], STONE, 0.04);
    b.box('strip', 0.03, 5.6, 0.04, [q * 2.26, 3.4, 8.9], [1, 0.66, 0.34], 0);
    b.box('cut', 0.22, 0.42, 7.2, [q * 1.22, 0.2, 7.4], STONE, 0.03);
    b.box('steel', 1.9, 0.09, 1.3, [q * 4.0, 2.75, 8.1], BRONZE, 0.02);
    for (const d of [-0.46, 0.46]) {
      b.box('steel', 0.05, 2.6, 0.08, [q * 4.0 + d + q * 0.44, 1.3, 7.36], BRONZE, 0);
      b.add('metal', cyl(0.018, 0.018, 1.2, 8), [q * 4.0 + d * 0.25, 0.6, 7.5], BRASS);
    }
    b.box('rubber', 1.8, 0.015, 1.0, [q * 4.0, 0.008, 8.4], 0x161617, 0);
  }
  b.box('cast', 4.6, 6.9, 0.3, [0, 3.45, 2.9], 0x9fa6a8, 0.02);
  {
    // the name stands on the edge of the roof, on a rail with short stays, high enough to stay clear of the number
    const zf = (x) => 9.42 * (1 - (Math.abs(x) / 10.6) ** 2.7) ** (1 / 2.7);
    const word = channel('COINSWITCH', 1.5, 0.24, [1, 0.86, 0.62], { track: 22, pad: 0.055 });
    const wc = word.attributes.color;
    b.add(
      'sign',
      bend(word, (v) => {
        v.z += zf(v.x) - 0.12;
      }),
      [0, 8.62, 0],
      (x, y, z, i) => [wc.getX(i), wc.getY(i), wc.getZ(i)],
    );
    const rail = Array.from({ length: 25 }, (_, i) => lerp(-7.5, 7.5, i / 24)).map((x) => [x, 0, zf(x) - 0.12]);
    const sec = [
      [-0.05, 8.44],
      [0.05, 8.44],
      [0.05, 8.54],
      [-0.05, 8.54],
    ];
    b.add('steel', sweep(rail, sec), [0, 0, 0], BRONZE);
    for (let i = 0; i < 25; i += 4) b.box('steel', 0.07, 0.36, 0.07, [rail[i][0], 8.3, rail[i][2]], BRONZE, 0);
  }
  // seam: glass over the climbing light, a bronze bar at every floor, a plain wall at the back
  const seamZ = (y) => (y < H0 ? 5.2 : C * swell(y) * 0.955 - 0.75);
  for (let k = 0; k < 8; k++) {
    const y0 = H0 + k * ST - 0.2;
    const y1 = y0 + ST;
    const z = (seamZ(y0) + seamZ(y1)) / 2 + 0.62;
    if (k < 7)
      b.add('clear', new THREE.PlaneGeometry(2.2, ST), [0, (y0 + y1) / 2, z, 0, Math.atan2(seamZ(y1) - seamZ(y0), ST)]);
    b.box('steel', 2.3, 0.1, 0.3, [0, y0, seamZ(y0) + 0.6], BRONZE, 0);
  }
  b.box('cast', 2.3, 21, 0.2, [0, 18.4, -4.4], 0xb9b4ab, 0);
  b.box('strip', 0.12, 19, 0.03, [0, 18.4, -4.52], [1, 0.7, 0.4], 0);
  // planting on the terraces of the building
  const T1 = [];
  const C1 = [];
  const grass = (x, y, z, sc = 1) => {
    T1.push(mat4(x, y, z, R() * 6.3, 0, 0, sc * (0.8 + R() * 0.45)));
    const q = 0.75 + R() * 0.5;
    const e = R();
    C1.push(
      e < 0.65
        ? [0.32 * q, 0.46 * q, 0.15 * q]
        : e < 0.88
          ? [0.74 * q, 0.62 * q, 0.28 * q]
          : [0.5 * q, 0.3 * q, 0.42 * q],
    );
  };
  for (const [x, z] of se(9.2, 8.0, 46)) if (!(z > 3 && Math.abs(x) < 8.2)) grass(x, 8.0, z, 1.0);
  for (let i = 1; i < NF * 2; i++) {
    const c0 = corner(LEAF[0], i >> 1, H0 + 3 * ST, 0.75);
    const c1 = corner(LEAF[0], Math.min(NF, (i >> 1) + 1), H0 + 3 * ST, 0.75);
    const t = (i % 2) / 2;
    grass(lerp(c0[0], c1[0], t), H0 + 3 * ST + 0.14, lerp(c0[2], c1[2], t), 1.25);
  }

  // ================================================================ plaza (from here on in the stop's own frame)
  b.push(-(TX * cy - TZ * sy), -FL, -(TX * sy + TZ * cy), -YAW);
  const GR = (x, z) => W.ground(x, z);
  const PY = 0.14;
  {
    const o = [];
    for (let i = 0; i <= 24; i++) {
      const a = lerp(-0.93, 0.8, i / 24);
      o.push([Math.sin(a) * 19.2, -Math.cos(a) * 19.2]);
    }
    const e = spline(
      [
        [13.8, -13.4],
        [17.2, -15.6],
        [21.5, -22],
        [23.6, -31],
        [22.4, -44],
        [16, -54],
        [5, -57.5],
        [-7, -55],
        [-16.5, -47],
        [-22.2, -36],
        [-22.6, -26],
        [-19.4, -16.5],
        [-15.4, -11.5],
      ],
      5,
    ).slice(1, -1);
    const q = [...o, ...e];
    const m = ext(
      q.map(([x, z]) => [x, -z]),
      3,
      0.05,
      { crease: 25 },
    );
    m.rotateX(-Math.PI / 2);
    b.add('paving', m, [0, PY - 1.5, 0], STONE);
    for (const [ra, rb] of [[3.4, 3.65]])
      b.add(
        'steel',
        turn(
          [
            [rb, PY + 0.004],
            [ra, PY + 0.004],
          ],
          64,
        ),
        [PX, 0, PZ],
        0x4a4239,
      );
  }
  // ---- everything that flows is one mesh: q = metres along and 0…1 across, colour = (seed, kind, 0…1 along the way)
  const F = { p: [], n: [], q: [], c: [], i: [] };
  const S = { p: [], n: [], q: [], c: [], i: [] }; // the shine of the channels on the stones beside them
  const ribbon = (path, w, seed, kind, { t0 = 0, t1 = 1, side = null, to: F_ = F } = {}) => {
    const n = path.length;
    const base = F_.p.length / 3;
    let L = 0;
    for (let i = 0; i < n; i++) {
      const a = path[Math.max(0, i - 1)];
      const c = path[Math.min(n - 1, i + 1)];
      const d = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const l = Math.hypot(d[0], d[2]) || 1;
      const sd = side || [-d[2] / l, 0, d[0] / l];
      if (i) L += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1], path[i][2] - path[i - 1][2]);
      const nn = V(sd[0], sd[1], sd[2])
        .cross(V(...d))
        .normalize();
      for (const u of [-1, 1]) {
        F_.p.push(path[i][0] + (sd[0] * u * w) / 2, path[i][1] + (sd[1] * u * w) / 2, path[i][2] + (sd[2] * u * w) / 2);
        F_.n.push(nn.x, nn.y, nn.z);
        F_.q.push(L, (u + 1) / 2);
        F_.c.push(seed, kind, lerp(t0, t1, i / (n - 1)));
      }
      if (i) {
        const k = base + i * 2;
        F_.i.push(k - 2, k - 1, k, k - 1, k + 1, k);
      }
    }
  };
  // --- the old way: 35 little stone houses stand in a ring round the middle, each with its own groove to the basin.
  // The ring is open where the river leaves.
  const KN = 35;
  const HS = 0.9;
  const ring = (t, o = 0) => [PX + Math.sin(t) * (8 + o), PZ + Math.cos(t) * (5.6 + o)];
  const out1 = (t) => Math.atan2(Math.sin(t) / 8, Math.cos(t) / 5.6);
  const pods = [];
  {
    const t0 = 2.8;
    const t1 = -2.99;
    const n = 900;
    const L = [0];
    for (let i = 1; i <= n; i++) {
      const a = ring(lerp(t0, t1, (i - 1) / n));
      const c = ring(lerp(t0, t1, i / n));
      L.push(L[i - 1] + Math.hypot(c[0] - a[0], c[1] - a[1]));
    }
    for (let i = 0, k = 0; i < KN; i++) {
      while (k < n && L[k] < (L[n] * i) / (KN - 1)) k++;
      const t = lerp(t0, t1, k / n);
      const [x, z] = ring(t);
      pods.push({ x, y: PY, z, ry: out1(t), t });
    }
  }
  // --- the streams: seven channels of light under glass, let into the paving. Each runs from a stone at the edge of
  // the plaza to one of the houses; when the houses are gone it runs on along the same line to the middle.
  const SEATS = [
    [-1.86, -1.52],
    [1.0, 1.42],
  ];
  const STREAMS = [
    [-13.4, -16.0, -0.93, 0.8],
    [-19.6, -21.6, -1.33, 0.6],
    [-19.8, -33.4, -2.0, -0.8],
    [-15.6, -40.6, -2.42, -0.8],
    [13.2, -15.6, 0.72, -0.8],
    [20.8, -24.6, 1.62, 0.9],
    [20.4, -36.4, 2.16, 0.8],
  ];
  const lanes = []; // the way of each stream, for the names that travel along it
  const own = new Set(); // houses that stand on a stream
  STREAMS.forEach(([x, z, t, sw], i) => {
    const q = pods.reduce((a, c) => (Math.abs(c.t - t) < Math.abs(a.t - t) ? c : a));
    own.add(q);
    const l = Math.hypot(q.x - PX, q.z - PZ);
    const ux = (q.x - PX) / l;
    const uz = (q.z - PZ) / l;
    const y = PY + 0.03;
    const al = Math.atan2(PX - x, PZ - z);
    const off = (r, o = 0) => [q.x + ux * r - uz * o, y, q.z + uz * r + ux * o];
    const from = [x + Math.sin(al) * 0.4, y, z + Math.cos(al) * 0.4];
    const way = curve([from, off(5.2, sw), off(2, sw * 0.1), off(0)], 40);
    const inn = Array.from({ length: 9 }, (_, k) => off((-k / 8) * (l - 1.95)));
    const sd = i / 7 + 0.02;
    ribbon(way, 0.52, sd, 0, { t1: 0.7 });
    ribbon(inn, 0.52, sd, 0.1, { t0: 0.7, t1: 0.94 });
    ribbon(
      way.map((p) => [p[0], y - 0.018, p[2]]),
      3.2,
      sd,
      0,
      { t1: 0.7, to: S },
    );
    ribbon(
      inn.map((p) => [p[0], y - 0.018, p[2]]),
      3.2,
      sd,
      0.1,
      { t0: 0.7, t1: 0.94, to: S },
    );
    for (const u of [-0.285, 0.285])
      for (const p of [way, inn])
        b.add(
          'cast',
          sweep(
            p.map((v) => [v[0], PY, v[2]]),
            [
              [u - 0.028, 0.02],
              [u + 0.028, 0.02],
              [u + 0.02, 0.045],
              [u - 0.02, 0.045],
            ],
          ),
          [0, 0, 0],
          PALE,
        );
    lanes.push([...way, ...inn.slice(1)]);
    b.push(x, 0, z, al);
    b.box('cut', 1.0, 0.12, 0.96, [0, PY + 0.06, 0], STONE, 0.02);
    b.box('cut', 0.86, 0.5, 0.8, [0, PY + 0.36, 0], STONE, 0.03);
    b.box('metal', 0.9, 0.05, 0.84, [0, PY + 0.63, 0], 0xcdc6b6, 0.015);
    b.box('strip', 0.52, 0.3, 0.012, [0, PY + 0.27, 0.402], [0.4, 0.95, 1], 0);
    b.pop();
  });
  // the basin in the middle, then the river to the door and up the seam
  b.add(
    'cut',
    turn(
      [
        [1.62, 0.42],
        [1.66, 0.56],
        [1.98, 0.56],
        [2.02, 0.52],
        [2.02, 0],
      ],
      56,
    ),
    [PX, 0, PZ],
    STONE,
  );
  {
    // the water in the basin turns: metres along are counted round the middle
    const n = 40;
    const k0 = F.p.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      for (const [r, v] of [
        [0.12, 0.02],
        [1.66, 0.98],
      ]) {
        F.p.push(PX + Math.sin(a) * r, 0.47, PZ + Math.cos(a) * r);
        F.n.push(0, 1, 0);
        F.q.push(a * 1.35, v);
        F.c.push(0.5, 0.34, 0);
      }
      const k = k0 + i * 2;
      if (i) F.i.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  const door = toStop(0, 9.6);
  const inn = toStop(0, 5.3);
  const river = curve(
    [
      [PX, 0.44, PZ - 1.4],
      [PX + 0.1, 0.4, PZ - 3.2],
      [lerp(PX, door[0], 0.55), 0.42, lerp(PZ, door[1], 0.55)],
      [door[0], 0.74, door[1]],
      [inn[0], 0.74, inn[1]],
    ],
    30,
  );
  ribbon(river, 2.0, 0.5, 0.34, { t0: 0, t1: 0.28 });
  b.add(
    'cut',
    sweep(
      river.slice(1).map((q) => [q[0], q[1], q[2]]),
      [
        [-1.0, 0.02],
        [-1.0, 0.16],
        [-1.26, 0.16],
        [-1.28, 0.13],
        [-1.28, -0.9],
      ],
      { ring: false },
    ),
    [0, 0, 0],
    STONE,
  );
  b.add(
    'cut',
    sweep(
      river.slice(1),
      [
        [1.28, -0.9],
        [1.28, 0.13],
        [1.26, 0.16],
        [1.0, 0.16],
        [1.0, 0.02],
      ],
      { ring: false },
    ),
    [0, 0, 0],
    STONE,
  );
  {
    const up = [];
    const n = 40;
    for (let i = 0; i <= n; i++) {
      const y = lerp(0.2, 34.6, i / n);
      const z = seamZ(y);
      const q = toStop(0, z);
      up.push([q[0], y + FL, q[1]]);
    }
    const sx = [cy, 0, -sy];
    ribbon(up, 1.7, 0.5, 0.67, { t0: 0.28, t1: 1, side: sx });
    for (const u of [-1, 1])
      ribbon(
        up.map((q) => [q[0] + cy * u * 0.85 - sy * 0.5, q[1], q[2] - sy * u * 0.85 - cy * 0.5]),
        1.0,
        0.5,
        0.67,
        { t0: 0.28, t1: 1, side: [u * sy, 0, u * cy] },
      );
  }

  // plots and grooves of the 35. seed = the place in the queue: a groove goes dark with its house.
  pods.forEach((q, i) => {
    const dx = PX - q.x;
    const dz = PZ - q.z;
    const l = Math.hypot(dx, dz);
    const at = (r) => [q.x + (dx / l) * r, PY + 0.022, q.z + (dz / l) * r];
    ribbon([at(0.5), at((l - 1.4) / 2), at(l - 1.95)], own.has(q) ? 0.46 : 0.24, 1 - (i + 0.5) / KN, 1);
    b.beam(
      'steel',
      at(0.45).map((v, k) => (k === 1 ? PY - 0.005 : v)),
      at(l - 1.95).map((v, k) => (k === 1 ? PY - 0.005 : v)),
      0.32,
      0.03,
      0x8f7a58,
      0,
    );
    b.push(q.x, PY + 0.012, q.z, q.ry);
    for (const u of [-1, 1]) {
      b.box('metal', 1.08 * HS, 0.03, 0.05, [0, 0, u * 0.52 * HS], BRASS, 0);
      b.box('metal', 0.05, 0.03, 1.08 * HS, [u * 0.52 * HS, 0, 0], BRASS, 0);
    }
    b.box('cut', HS, 0.1, HS, [0, -0.045, 0], 0xb8aa98, 0);
    b.pop();
  });
  // benches round the middle, low lamps, a forgotten cup
  for (const [a0, a1] of SEATS) {
    const arc = Array.from({ length: 13 }, (_, i) => {
      const q = ring(lerp(a0, a1, i / 12), 1.9);
      return [q[0], PY, q[1]];
    });
    b.add(
      'cut',
      sweep(arc, [
        [-0.2, 0],
        [0.2, 0],
        [0.2, 0.36],
        [-0.2, 0.36],
      ]),
      [0, 0, 0],
      STONE,
    );
    b.add(
      'soffit',
      sweep(arc, [
        [-0.28, 0.36],
        [0.28, 0.36],
        [0.28, 0.44],
        [-0.28, 0.44],
      ]),
      [0, 0, 0],
      OAK,
    );
    for (const i of [0, 12]) {
      b.push(arc[i][0], PY, arc[i][2], out1(lerp(a0, a1, i / 12)));
      b.box('cut', 0.02, 0.36, 0.4, [0, 0.18, 0], STONE, 0);
      b.box('soffit', 0.02, 0.08, 0.56, [0, 0.4, 0], OAK, 0);
      b.pop();
    }
  }
  {
    const a = -1.68;
    const q = ring(a, 1.9);
    b.push(q[0], PY + 0.44, q[1], out1(a));
    b.add('metal', rbox(0.33, 0.016, 0.23, 0.005, 1), [0, 0.01, 0], 0xa9adb2);
    b.add('metal', rbox(0.33, 0.21, 0.01, 0.004, 1), [0, 0.115, -0.14, 0, -0.3], 0xa9adb2);
    b.add('strip', new THREE.PlaneGeometry(0.3, 0.18), [0, 0.117, -0.132, 0, -0.3], [0.08, 0.2, 0.22]);
    b.add('metal', cyl(0.034, 0.042, 0.1, 16, 0.004), [0.32, 0, 0.03], 0xe9e2d4);
    b.pop();
  }
  for (const [x, z] of [
    [-14.6, -14.6],
    [-21.2, -29],
    [-20, -41],
    [13.8, -15.0],
    [22.2, -27.8],
    [22.6, -35],
    [20.6, -46.5],
    [-10.2, -15.9],
    [12.5, -21.1],
  ]) {
    b.box('steel', 0.15, 0.85, 0.15, [x, PY + 0.42, z], BRONZE, 0.015);
    b.box('strip', 0.12, 0.1, 0.156, [x, PY + 0.72, z], [1, 0.7, 0.4], 0);
    W.lamp(x, PY + 0.8, z, 7, 1);
  }
  const bed = (x, z, L, a) => {
    b.push(x, 0, z, a);
    for (const q of [-1, 1]) {
      b.box('cut', L, 0.5, 0.1, [0, PY + 0.22, q * 0.6], STONE, 0.02);
      b.box('cut', 0.1, 0.5, 1.1, [q * (L / 2 - 0.05), PY + 0.22, 0], STONE, 0);
    }
    b.box('matte', L - 0.15, 0.05, 1.15, [0, PY + 0.38, 0], 0x2a2018, 0);
    b.pop();
    const n = Math.round(L * 5);
    for (let i = 0; i < n; i++) {
      const u = (R() - 0.5) * (L - 0.5);
      const v = (R() - 0.5) * 0.8;
      grass(
        ...((q) => [q[0], q[1], q[2]])(
          (() => {
            const X = x + Math.cos(a) * u + Math.sin(a) * v;
            const Z = z - Math.sin(a) * u + Math.cos(a) * v;
            const dx = X - TX;
            const dz = Z - TZ;
            return [dx * cy - dz * sy, PY + 0.4 - FL, dx * sy + dz * cy];
          })(),
        ),
        1.1,
      );
    }
  };
  bed(-10.5, -40.5, 5, 0.9);
  bed(-14.5, -28.6, 4.4, 1.45);
  bed(16.8, -29.4, 4.4, 1.7);
  b.pop();

  const out = b.build(G, { mats: { cut, paving, cast, soffit, crown, strip, sign, clear } });
  out.clear.renderOrder = 4;
  {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(glassP, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(glassN, 3));
    q.setAttribute('aQ', new THREE.Float32BufferAttribute(glassQ, 2));
    q.setAttribute('color', new THREE.BufferAttribute(new Float32Array(glassP.length).fill(1), 3));
    const m = new THREE.Mesh(q, rooms);
    m.layers.enable(REFLECT_LAYER);
    kit.shadows.add(m, { from: 0, to: 3 });
    G.add(m);
  }
  G.add(instances(kit, tuft(12, 0.3, 0.74), leafMat(), T1, C1, { to: 1 }));

  // ---- light that flows
  {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(F.p, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(F.n, 3));
    q.setAttribute('aQ', new THREE.Float32BufferAttribute(F.q, 2));
    q.setAttribute('color', new THREE.Float32BufferAttribute(F.c, 3));
    q.setIndex(F.i);
    const m = std(
      { color: 0x04090b, roughness: 0.32, side: THREE.DoubleSide, vertexColors: false },
      {
        key: 'flowCS',
        uniforms: { uGlow: U.uGlow, uGo, uUp, uOld },
        vert: [
          [
            '#include <common>',
            '#include <common>\nattribute vec2 aQ; attribute vec3 color; varying vec2 vQ; varying vec3 vC;',
          ],
          ['#include <begin_vertex>', '#include <begin_vertex>\nvQ = aQ; vC = color;'],
        ],
        frag: [
          [
            '#include <clipping_planes_pars_fragment>',
            /* glsl */ `
              #include <clipping_planes_pars_fragment>
              varying vec2 vQ;
              varying vec3 vC;
              uniform float uGlow, uGo, uUp, uOld;
              // after Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
              float h1( vec2 p ) {
                p = fract( p * vec2( .1031, .1137 ) );
                p += dot( p, p.yx + 19.19 );
                return fract( ( p.x + p.y ) * p.x * 7.13 );
              }
              // small packets of light in lanes: w lanes across, one possible packet per cell
              vec3 packets( vec2 q, float lanes, float len, float speed, float seed, float dens, vec3 a, vec3 b_ ) {
                vec3 c = vec3( 0. );
                float l = floor( q.y * lanes ), f = fract( q.y * lanes ) - .5,
                    v = speed * ( .8 + .5 * h1( vec2( l, seed * 77. ) ) ),
                    x = q.x / len - uTime * v / len + h1( vec2( l + 3., seed * 31. ) ) * 9., i = floor( x ),
                    g = fract( x ), r = h1( vec2( i, l + seed * 131. ) );
                if ( r < dens ) {
                  float s = smoothstep( .10, .55, g ) * smoothstep( .66, .58, g ) * smoothstep( .42, .12, abs( f ) );
                  c = mix( a, b_, step( .5, fract( r * 57. ) ) ) * s;
                }
                return c;
              }
            `,
          ],
          ['#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularF90 = .35;'],
          [
            '#include <emissivemap_fragment>',
            /* glsl */ `
              {
                float k = vC.g, sd = vC.r, t = vC.b, x = vQ.x, y = vQ.y,
                    edge = smoothstep( .0, .16, y ) * smoothstep( 1., .84, y );
                vec3 e;
                float n = texture2D( uNoise, vec2( x * .030 - uTime * .085, y * .55 + sd * 3. ) ).r,
                    n2 = texture2D( uNoise, vec2( x * .055 - uTime * .19, y * 1.7 + sd * 5. ) ).g,
                    fl = smoothstep( .35, .75, n * .55 + n2 * .45 );
                vec3 hue = mix( vec3( .05, .42, .58 ), vec3( .06, .58, .44 ), fract( sd * 3.7 ) ),
                    wht = vec3( .75, 1., .97 ), gold = vec3( 1., .72, .30 );
                if ( k < .2 ) {
                  // under glass in the paving. The stretch inside the ring of houses only opens at the end
                  float w = smoothstep( t - .06, t + .02, uGo * 1.2 - .1 );
                  if ( k > .05 && w < .02 ) discard;
                  float on = mix( .75, 1.15, w ), rim = smoothstep( .11, .03, min( y, 1. - y ) ),
                      run = texture2D( uNoise, vec2( x * .018 - uTime * .15, y * 1.3 + sd * 7. ) ).b;
                  e = hue * ( .42 + .7 * fl + .5 * smoothstep( .5, .8, run ) ) * on + mix( hue, wht, .45 ) * rim
                      * ( .5 + .5 * fl ) * on + packets( vec2( x, y ), 5., 1.5, 3.4, sd, mix( .34, .6, w ), wht, gold )
                      * ( 1.5 + 1.2 * w );
                  e *= k > .05 ? w : 1.;
                } else if ( k < .5 ) {
                  float w = smoothstep( .75, 1., uGo );
                  e = mix( vec3( .05, .40, .52 ), vec3( .20, .85, .90 ), w ) * ( .18 + .8 * fl ) * ( .45 + .75 * w )
                      + packets( vec2( x, y ), 9., 1.7, 4.2, .37, mix( .28, .7, w ), wht, gold ) * ( 1. + 1.4 * w );
                } else if ( k < .8 ) {
                  float lv = smoothstep( uUp + .015, uUp - .05, t ),
                      hd = exp( -pow( abs( t - uUp ) * 26., 2. ) ) * smoothstep( .31, .36, uUp )
                      * smoothstep( 1.02, .92, uUp );
                  float c = 1. - abs( y - .5 ) * 2.;
                  e = ( mix( vec3( .04, .34, .46 ), vec3( .30, .92, .95 ), c * c ) * ( .22 + .75 * fl )
                      + packets( vec2( x, y ), 6., 2.2, 6.5, .61, .62, wht, gold ) * 1.9 ) * lv + vec3( .02, .10, .14 )
                      * ( .3 + fl ) + wht * hd * 3.5;
                } else {
                  diffuseColor.rgb = vec3( .17, .13, .09 );
                  e = vec3( 1., .36, .06 ) * ( ( .5 + .9 * fl )
                      + packets( vec2( x, y ), 2., 1.3, 1.5, .83, .5, vec3( 1. ), vec3( 1., .8, .5 ) ).r * 1.6 )
                      * smoothstep( sd - .012, sd + .012, uOld );
                }
                totalEmissiveRadiance = e * uGlow * mix( .55, 1.05, uNight );
              }
            `,
          ],
        ],
      },
    );
    const ms = new THREE.Mesh(q, m);
    ms.layers.enable(REFLECT_LAYER);
    g.add(ms);
    // what the channels throw on the stones beside them
    const h = new THREE.BufferGeometry();
    h.setAttribute('position', new THREE.Float32BufferAttribute(S.p, 3));
    h.setAttribute('normal', new THREE.Float32BufferAttribute(S.n, 3));
    h.setAttribute('uv', new THREE.Float32BufferAttribute(S.q, 2));
    h.setAttribute('color', new THREE.Float32BufferAttribute(S.c, 3));
    h.setIndex(S.i);
    const am = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    patch(am, {
      key: 'spillCS',
      uniforms: { uGlow: U.uGlow, uGo },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec2 vQ;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvQ = uv;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uGo; varying vec2 vQ;',
        ],
        [
          '#include <opaque_fragment>',
          /* glsl */ `
            #include <opaque_fragment>
            {
              float c = 1. - abs( vQ.y - .5 ) * 2., t = vColor.b, w = smoothstep( t - .06, t + .02, uGo * 1.2 - .1 ),
                  n = texture2D( uNoise, vec2( vQ.x * .030 - uTime * .085, vColor.r * 3. ) ).r;
              gl_FragColor.rgb = mix( vec3( .05, .42, .58 ), vec3( .06, .58, .44 ), fract( vColor.r * 3.7 ) ) * c * c
                  * c * ( .4 + n ) * mix( vColor.g > .05 ? 0. : .7, 1.1, w ) * .85 * uGlow * uNight;
            }
          `,
        ],
      ],
    });
    const sp = new THREE.Mesh(h, am);
    sp.renderOrder = 1;
    g.add(sp);
  }

  // ---- 620 points of light on the facade, one for every market
  {
    const M = [];
    const S = [];
    const seen = new Set();
    while (M.length < 620) {
      const li = R() < 0.54 ? 0 : 1;
      const l = LEAF[li];
      const i = (R() * NF) | 0;
      const k = (R() * l.n) | 0;
      const v = (R() * 4) | 0;
      const id = li + ',' + i + ',' + k + ',' + v;
      if (seen.has(id) || (li === 0 && (k === 3 || k === 4))) continue;
      seen.add(id);
      const y = H0 + k * ST + 0.42 + v * 0.8;
      const a = corner(l, i, y, -0.17);
      const a0 = Math.atan2(a[0] / A, a[2] / C);
      M.push(mat4(a[0], y, a[2], a0));
      S.push(R(), y / 36);
    }
    const q = new THREE.PlaneGeometry(0.085, 0.26);
    q.setAttribute('aS', new THREE.InstancedBufferAttribute(new Float32Array(S), 2));
    const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    patch(m, {
      key: 'pts',
      uniforms: { uGlow: U.uGlow, uTick, uUp },
      vert: [
        ['#include <common>', '#include <common>\nattribute vec2 aS; varying vec2 vS;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvS = aS;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uTick, uUp; varying vec2 vS;',
        ],
        [
          '#include <opaque_fragment>',
          /* glsl */ `
            #include <opaque_fragment>
            {
              float r_ = vS.x, k_ = uTime * ( .5 + 1.3 * fract( r_ * 17. ) ) + r_ * 60., i_ = floor( k_ ),
                  h_ = fract( sin( i_ * 12.9898 + r_ * 431. ) * 43758.5453 ), h2_ = fract( h_ * 91.7 ),
                  d_ = exp( -fract( k_ ) * 3.2 ) * step( .38, h_ ),
                  w_ = exp( -pow( abs( vS.y - uUp ) * 9., 2. ) ) * step( .25, uUp ) * step( uUp, .99 );
              gl_FragColor.rgb = mix( vec3( .35, 1., .74 ),
                  mix( vec3( 1., .60, .24 ), vec3( .9, .97, 1. ), step( .8, h2_ ) ), step( .5, h2_ ) )
                  * ( .10 + 2.6 * d_ * uTick + 3. * w_ ) * uGlow;
            }
          `,
        ],
      ],
    });
    G.add(instances(kit, q, m, M, null, { shadow: false, reflect: true }));
  }

  // ---- the 35 houses: stone with a pitched cap, a lit opening towards the water
  const merged = (fn) => {
    const f = new Builder(kit);
    const t = new THREE.Group();
    fn(f);
    const o = f.build(t, { shadow: false });
    return Object.values(o)[0].geometry;
  };
  const on = new Float32Array(KN).fill(1);
  const aOn = new THREE.InstancedBufferAttribute(on, 1);
  const Mk = pods.map((q) => mat4(q.x, q.y, q.z, q.ry, 0, 0, HS));
  const shell = merged((f) => {
    const arch = [[-0.17, 0.62], [0.17, 0.62], ...circle(0.17, 8, 0, 0.98, 0, Math.PI)];
    f.box('m', 1.0, 0.16, 1.0, [0, 0.08, 0], 0xffffff, 0.02);
    f.add(
      'm',
      ext(
        [
          [-0.42, 0.16],
          [0.42, 0.16],
          [0.42, 1.34],
          [-0.42, 1.34],
        ],
        0.1,
        0.015,
        { holes: [arch.slice().reverse()] },
      ),
      [0, 0, 0.37],
    );
    for (const u of [-1, 1]) f.box('m', 0.1, 1.18, 0.66, [u * 0.37, 0.75, 0], 0xffffff, 0.012);
    f.add(
      'm',
      ext(
        [
          [-0.42, 0.16],
          [0.42, 0.16],
          [0.42, 1.34],
          [-0.42, 1.34],
        ],
        0.1,
        0.015,
        { holes: [arch.slice().reverse()] },
      ),
      [0, 0, -0.37],
    );
    f.box('m', 0.44, 0.05, 0.16, [0, 0.6, 0.46], 0xffffff, 0.01);
    f.add(
      'm',
      ext(
        [
          [-0.56, 1.32],
          [0.56, 1.32],
          [0.56, 1.38],
          [0.02, 1.74],
          [-0.02, 1.74],
          [-0.56, 1.38],
        ],
        1.12,
        0.02,
      ),
      [0, 0, 0],
    );
  });
  const houses = instances(
    kit,
    shell,
    kit.surf('marble', 0.35, { rough: 0.95 }),
    Mk,
    pods.map(() => {
      const q = 0.72 + R() * 0.3;
      return [q, q * (0.95 + R() * 0.05), q * 0.9];
    }),
    { to: 2, reflect: true },
  );
  g.add(houses);
  const lampG = new THREE.PlaneGeometry(0.6, 0.72);
  {
    const q = lampG.clone();
    lampG.translate(0, 0.9, 0.3);
    q.rotateY(Math.PI);
    q.translate(0, 0.9, -0.3);
    for (const k of ['position', 'normal', 'uv'])
      lampG.setAttribute(
        k,
        new THREE.BufferAttribute(
          new Float32Array([...lampG.attributes[k].array, ...q.attributes[k].array]),
          k === 'uv' ? 2 : 3,
        ),
      );
    lampG.setIndex([...lampG.index.array, ...[...q.index.array].map((v) => v + 4)]);
  }
  lampG.setAttribute('aOn', aOn);
  const lampM = new THREE.MeshBasicMaterial({ vertexColors: true });
  patch(lampM, {
    key: 'pod',
    uniforms: { uGlow: U.uGlow },
    vert: [
      ['#include <common>', '#include <common>\nattribute float aOn; varying float vOn; varying vec2 vU2;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvOn = aOn; vU2 = uv;'],
    ],
    frag: [
      [
        '#include <clipping_planes_pars_fragment>',
        '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying float vOn; varying vec2 vU2;',
      ],
      [
        '#include <opaque_fragment>',
        /* glsl */ `
          #include <opaque_fragment>
          gl_FragColor.rgb = vec3( 1., .47, .13 ) * uGlow
              * ( .02 + vOn * ( .95 + 2.3 * exp( -dot( vU2 - vec2( .5, .35 ), vU2 - vec2( .5, .35 ) ) * 14. ) )
              * mix( .5, 1., uNight ) );
        `,
      ],
    ],
  });
  const lampsI = instances(kit, lampG, lampM, Mk, null, { shadow: false, reflect: true });
  g.add(lampsI);

  // ---- the one service: a small round pavilion that rises where everything meets
  const PV = new THREE.Group();
  PV.position.set(PX, 0, PZ);
  g.add(PV);
  {
    const f = new Builder(kit);
    const r = 2.75;
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      f.box('cast', 0.05, 4.35, 0.2, [Math.sin(a) * r, 2.2, Math.cos(a) * r, a], 0x9da09b, 0.012);
      f.box(
        'strip',
        0.03,
        4.0,
        0.012,
        [Math.sin(a) * (r - 0.12), 2.2, Math.cos(a) * (r - 0.12), a],
        [0.55, 1, 0.92],
        0,
      );
    }
    f.add(
      'cast',
      turn(
        [
          [0.9, 4.42],
          [3.1, 4.34],
          [3.32, 4.4],
          [3.32, 4.48],
          [2.2, 4.78],
          [1.0, 4.98],
          [0.9, 4.96],
          [0.9, 4.42],
        ],
        64,
        { crease: 20 },
      ),
      [0, 0, 0],
      0xd9dbd7,
    );
    f.add(
      'metal',
      turn(
        [
          [3.32, 4.38],
          [3.36, 4.4],
          [3.36, 4.46],
          [3.32, 4.5],
        ],
        64,
      ),
      [0, 0, 0],
      BRASS,
    );
    f.add(
      'strip',
      turn(
        [
          [2.95, 4.325],
          [2.86, 4.327],
        ],
        64,
      ),
      [0, 0, 0],
      [0.6, 1, 0.94],
    );
    f.add(
      'strip',
      turn(
        [
          [0.88, 4.5],
          [0.88, 4.9],
        ].reverse(),
        40,
      ),
      [0, 0, 0],
      [0.6, 1, 0.94],
    );
    f.add(
      'metal',
      turn(
        [
          [2.98, 0.0],
          [2.98, 0.17],
          [2.52, 0.17],
          [2.52, 0.0],
        ],
        64,
      ),
      [0, 0, 0],
      BRASS,
    );
    f.build(PV, { mats: { cast: crown2(kit), strip }, to: 2 });
  }
  PV.scale.y = 0.8;
  const DOWN = -4.12;

  // ---- the number over the middle: it counts the houses down, turns round once and rides up on the roof as the 1
  const NB = new THREE.Group();
  NB.position.set(PX, 0, PZ);
  g.add(NB);
  const NYAW = -0.44;
  const digits = Array.from({ length: 10 }, (_, i) => {
    return channel(String(i), 2.5, 0.34, [1, 1, 1], { pad: 0.035 });
  });
  const lit = kit.glow(2.2);
  const words = ['NODE.JS PODS', 'GO DEPLOYMENT'].map((t) => {
    const m = new THREE.Mesh(letters(t, 0.4, 0.05, { weight: 700, bevel: 0, track: 10 }), lit);
    m.geometry.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(m.geometry.attributes.position.count * 3).fill(1), 3),
    );
    m.position.set(0, 0.19, 0.12);
    NB.add(m);
    return m;
  });
  const D1 = new THREE.Mesh(digits[3], lit);
  const D0 = new THREE.Mesh(digits[5], lit);
  for (const m of [D1, D0]) {
    m.position.y = 0.83;
    m.layers.enable(REFLECT_LAYER);
    NB.add(m);
  }
  {
    const f = new Builder(kit);
    f.box('steel', 5.4, 0.76, 0.16, [0, 0.38, 0], 0x2c2620, 0.02);
    f.box('steel', 5.46, 0.05, 0.22, [0, 0.78, 0], BRONZE, 0.01);
    for (const u of [-0.6, 0.6]) f.add('steel', cyl(0.06, 0.06, 4.6, 12), [u, -4.6, 0], BRONZE);
    f.build(NB, { to: 2 });
  }
  // the air round the number glows with it
  const haze = kit.glow(0.11, { add: true });
  haze.side = THREE.DoubleSide;
  {
    const q = new THREE.CircleGeometry(1, 32);
    q.scale(3, 2.5, 1);
    const c = new Float32Array(q.attributes.position.count * 3);
    c.fill(1, 0, 3); // bright in the middle, nothing at the rim
    q.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const m = new THREE.Mesh(q, haze);
    m.position.set(0, 1.7, -0.4);
    NB.add(m);
  }
  let shown = -1;
  const AMBER = new THREE.Color(1, 0.33, 0.035);
  const CYAN = new THREE.Color(0.1, 0.92, 0.86);
  const count = (c) => {
    if (c === shown) return;
    shown = c;
    const o = digits[c % 10];
    D0.geometry = o;
    D1.visible = c > 9;
    D0.position.x = 0;
    if (c > 9) {
      const t = (D1.geometry = digits[(c / 10) | 0]);
      const w = t.userData.width + o.userData.width;
      D1.position.x = (t.userData.width - w) / 2;
      D0.position.x = (w - o.userData.width) / 2;
    }
  };

  // ---- the names of a few markets travel with the streams, each on a small dark plate like the board over the middle
  const NAMES = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'DOGE', 'ADA'];
  const tags = NAMES.map((_, i) => {
    const p = lanes[i];
    const L = [0];
    for (let k = 1; k < p.length; k++) L.push(L[k - 1] + Math.hypot(p[k][0] - p[k - 1][0], p[k][2] - p[k - 1][2]));
    return { p, L, house: L[40], u: (0.3 + i * 0.37) % 1 };
  });
  const tagG = new THREE.PlaneGeometry(1.76, 0.66);
  tagG.translate(0, 0.33, 0);
  tagG.setAttribute('aT', new THREE.InstancedBufferAttribute(new Float32Array(NAMES.map((_, i) => i)), 1));
  const tagM = new THREE.MeshBasicMaterial({
    vertexColors: true,
    alphaTest: 0.5,
    map: canvasTex(256, 672, (c) => {
      c.textAlign = 'center';
      c.font = '800 62px ' + FONT;
      NAMES.forEach((t, i) => {
        const w = c.measureText(t).width + 44;
        c.fillStyle = '#0b1214';
        c.beginPath();
        c.roundRect(128 - w / 2, i * 96 + 6, w, 78, 12);
        c.fill();
        c.fillRect(124, i * 96 + 80, 8, 16);
        c.fillStyle = '#fff';
        c.fillText(t, 128, i * 96 + 49);
      });
    }),
  });
  patch(tagM, {
    key: 'tagCS',
    uniforms: { uGlow: U.uGlow },
    vert: [
      ['#include <common>', '#include <common>\nattribute float aT;'],
      ['#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2( uv.x, 1. - ( aT + 1. - uv.y ) / 7. );'],
    ],
    frag: [
      ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nuniform float uGlow;'],
      [
        '#include <opaque_fragment>',
        '#include <opaque_fragment>\ngl_FragColor.rgb *= vec3( .42, 1., .93 ) * 1.7 * uGlow;',
      ],
    ],
  });
  const names = instances(
    kit,
    tagG,
    tagM,
    NAMES.map(() => mat4(0, 0, 0)),
    null,
    { shadow: false, reflect: true },
  );
  g.add(names);
  const nq = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.12, NYAW, 0, 'YXZ'));
  const ns = V(1, 1, 1);
  const np = V();
  const nm = new THREE.Matrix4();
  const drift = (dt) => {
    tags.forEach((a, i) => {
      // up to the house while there is one, later on to the middle
      const end = lerp(a.house - 0.9, a.L[a.L.length - 1], uGo.value);
      a.u += (dt * 1.9) / end;
      if (a.u > 1) a.u -= 1;
      const d = a.u * end;
      let k = 1;
      while (k < a.L.length - 1 && a.L[k] < d) k++;
      const f = clamp((d - a.L[k - 1]) / (a.L[k] - a.L[k - 1]));
      np.set(lerp(a.p[k - 1][0], a.p[k][0], f), PY + 0.03, lerp(a.p[k - 1][2], a.p[k][2], f));
      // a plate rises out of the channel at the edge of the plaza and sinks back where its way ends
      ns.y = Math.max(0.001, smooth(0.3, 1.5, d) * smooth(0, 1.0, end - d));
      names.setMatrixAt(i, nm.compose(np, nq, ns));
    });
    names.instanceMatrix.needsUpdate = true;
  };
  drift(0);

  // ---- ground lights, trees, things to bump into
  for (const [x, z, r2, k2] of [
    [PX, PZ, 11, 0.7],
    [5, -34, 11, 0.8],
    [-6, -34, 10, 0.6],
    [15, -36, 10, 0.6],
    [-13, -25, 9, 0.5],
  ])
    W.lamp(x, 1.6, z, r2, k2, [0.75, 0.9, 1]);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * 6.283;
    const c = Math.cos(a);
    const z = Math.sin(a);
    const q = toStop(Math.sign(c) * Math.abs(c) ** 0.74 * 9.6, Math.sign(z) * Math.abs(z) ** 0.74 * 8.4);
    W.solid(q[0], q[1], 2.0);
  }
  W.solid(TX, TZ, 7);
  W.solid(PX, PZ, 2.4);
  for (const [x, z] of STREAMS) W.solid(x, z, 0.6);
  for (const q of pods) W.solid(q.x, q.z, 0.75);
  W.wall(river[2][0], river[2][2], door[0], door[1], 1.4);
  for (const [k, x, z, s2, t] of [
    ['leafy', -21.5, -14.5, 0.55, 0.5],
    ['bloom', -26.5, -30, 0.66, 0.4],
    ['leafy', -20.5, -48, 0.72, 0.6],
    ['firB', 27.5, -45, 0.62, 0.5],
    ['leafy', 28.5, -27, 0.6, 0.5],
    ['bloom', 30, -10, 0.62, 0.5],
    ['leafy', 28, 7, 0.55, 0.4],
    ['firA', 21, -58, 0.7, 0.5],
  ])
    W.tree(k, x, z, s2, x, t);

  // ---- the move: houses go dark and sink, the pavilion takes over, the river climbs to the crown
  const L1 = W.light(PX, 2.2, PZ, 14, [0.35, 0.9, 0.95], 0.5);
  const L2 = W.light(PX, 2.4, PZ, 13, [1, 0.55, 0.2], 0.6);
  const hd = toStop(0, 5.5);
  const halo = W.halo(hd[0], 34, hd[1], 2.6, [0.07, 0.2, 0.23], 0.0);
  const dn = new Float32Array(KN).fill(-1);
  const m1 = new THREE.Matrix4();
  const wp = pods.map((q) => W.world(q.x, q.y + 0.5, q.z));
  const wP = W.world(PX, 1, PZ);
  const wT = W.world(hd[0], 35, hd[1]);
  let T = -1;
  let fired = 0;
  // camera and card have settled about 1.2 s after the visit begins. The 35 stands long enough to be read, then counts
  // down for four seconds; UP: the pavilion rises
  const T0 = 2.7;
  const STEP = 0.115;
  const UP = T0 + KN * STEP - 0.1;
  const END = UP + 5.5;
  const apply = (t) => {
    let ch = false;
    for (let i = 0; i < KN; i++) {
      const u = t - T0 - i * STEP;
      const o = 1 - smooth(0, 0.22, u);
      const d = smooth(0.18, 1.25, u);
      if (o !== on[i]) {
        on[i] = o;
        aOn.needsUpdate = true;
      }
      if (d !== dn[i]) {
        dn[i] = d;
        const q = pods[i];
        m1.copy(Mk[i]).setPosition(q.x + (d > 0 && d < 1 ? Math.sin(t * 47 + i) * 0.006 : 0), q.y - d * 1.86, q.z);
        houses.setMatrixAt(i, m1);
        lampsI.setMatrixAt(i, m1);
        ch = true;
      }
    }
    if (ch) houses.instanceMatrix.needsUpdate = lampsI.instanceMatrix.needsUpdate = true;
    const e = smooth(UP, UP + 1.6, t);
    PV.position.y = DOWN * (1 - e);
    PV.visible = e > 0;
    count(clamp(KN - Math.floor((t - T0) / STEP), 1, KN));
    // the roof lifts the number through its open eye; half way round it is the new one
    const tn = smooth(UP + 0.1, UP + 1.5, t);
    NB.rotation.y = NYAW + tn * Math.PI * 2;
    NB.position.y = Math.max(1.35, PV.position.y + 3.98);
    lit.color.copy(tn > 0.5 ? CYAN : AMBER);
    haze.color.copy(lit.color);
    words[0].visible = tn <= 0.5;
    words[1].visible = tn > 0.5;
    uOld.value = 1 - clamp((t - T0) / (KN * STEP));
    uGo.value = smooth(UP + 0.7, UP + 2.4, t);
    uUp.value = lerp(0.3, 1.02, smooth(UP + 1.9, UP + 4, t));
    uCrown.value = lerp(0.3, 1.0, smooth(UP + 3.5, UP + 4.3, t)) + 1.2 * Math.exp(-(((t - UP - 4.25) * 2) ** 2));
    uTick.value = lerp(0.4, 1, smooth(UP + 2.4, UP + 4.3, t));
    L1.k = lerp(0.25, 1.3, smooth(UP, UP + 2, t));
    L2.k = 1.2 * (1 - smooth(T0, UP + 0.4, t));
  };
  apply(-9);
  // ================= people after work: two over a tablet, one on the way home with a backpack, two on a bench
  const onBench = ring(-1.79, 1.95);
  folk(W, g, [
    {
      x: -10.4,
      z: -21.6,
      y: PY,
      at: [-9.6, -21.3],
      skin: 0x86543a,
      top: 0x35597a,
      tuck: true,
      legs: 0x2b2c30,
      pose: 'hold',
      has: 'tablet',
      look: [0, 0.5],
    },
    {
      x: -9.45,
      z: -21.9,
      y: PY,
      at: [-10.1, -21.0],
      she: 1,
      skin: 0xa06d47,
      top: 0xc9604a,
      topDo: 'jacket',
      legs: 0x2b2c30,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'folded',
      nod: 0.25,
      tall: 1.66,
    },
    {
      x: -12.4,
      z: -27.3,
      y: PY,
      yaw: -0.5,
      skin: 0x7a4a2e,
      top: 0x5a6b58,
      topDo: 'hoodie',
      legs: 0x2a3242,
      hairDo: 'curly',
      pack: 0xb5552f,
      pose: 'wave',
      every: 14,
      leg: -1,
    },
    {
      x: onBench[0],
      z: onBench[1],
      y: PY,
      seat: 0.44,
      yaw: -1.45,
      she: 1,
      skin: 0x95603f,
      top: 0xd0a040,
      topDo: 'kurta',
      legs: 0x3a3550,
      legsDo: 'slim',
      hairDo: 'plait',
      pose: 'sit',
      look: [0.7, 0.1],
      solid: false,
    },
  ]);
  return {
    visit(W2, instant) {
      if (instant) {
        T = -1;
        apply(99);
        return;
      }
      if (T >= 0) return;
      T = 0;
      fired = 0;
      apply(0);
      W2.sound?.('page', L2.p.x, L2.p.y, L2.p.z, 0.4);
    },
    tick(dt) {
      const n = U.uNight.value;
      strip.userData.k.value = 0.9 + 0.8 * n;
      sign.userData.k.value = 1.1 + 1.3 * n;
      lit.userData.k.value = 1.2 + 1.2 * n;
      drift(dt);
      if (T < 0) return;
      T += dt;
      apply(T);
      const f = Math.min(KN, Math.floor((T - T0) / STEP));
      while (fired < f) {
        const q = wp[fired++];
        for (let j = 0; j < 2; j++)
          W.fx.emit({
            x: q.x + (Math.random() - 0.5),
            y: q.y - 0.4,
            z: q.z + (Math.random() - 0.5),
            vy: 0.3,
            size: 0.35,
            grow: 0.7,
            life: 1.3,
            color: [0.62, 0.55, 0.46],
            alpha: 0.16,
          });
        if (fired % 4 === 0) W.sound?.('clack', q.x, q.y, q.z, 0.3);
      }
      const was = T - dt;
      if (was < UP && T >= UP) W.sound?.('door', wP.x, wP.y, wP.z, 0.6);
      if (T > UP && T < UP + 1.5)
        for (let j = 0; j < 2; j++) {
          const a = Math.random() * 6.283;
          W.fx.emit({
            x: wP.x + Math.cos(a) * 3,
            y: wP.y - 0.7,
            z: wP.z + Math.sin(a) * 3,
            vx: Math.cos(a),
            vz: Math.sin(a),
            vy: 0.4,
            size: 0.4,
            grow: 0.9,
            life: 1.2,
            color: [0.66, 0.62, 0.56],
            alpha: 0.14,
          });
        }
      if (was < UP + 1.9 && T >= UP + 1.9) W.sound?.('whoosh', wP.x, wP.y, wP.z, 0.8);
      if (was < UP + 4.1 && T >= UP + 4.1) {
        W.sound?.('crystal', wT.x, wT.y, wT.z, 0.8);
        for (let j = 0; j < 90; j++) {
          const a = Math.random() * 6.283;
          const v = 1.5 + Math.random() * 3;
          W.fx.emit({
            x: wT.x + Math.cos(a) * 1.5,
            y: wT.y - 1 + Math.random() * 2,
            z: wT.z + Math.sin(a) * 1.5,
            vx: Math.cos(a) * v,
            vz: Math.sin(a) * v,
            vy: 1.5 + Math.random() * 4,
            size: 0.09,
            grow: -0.012,
            life: 2 + Math.random() * 2,
            color: Math.random() < 0.3 ? [1, 0.75, 0.35] : [0.5, 1, 0.95],
            alpha: 1,
            glow: 3.5,
            kind: 1,
            drag: 0.7,
            fall: 1.1,
            wind: 0.4,
          });
        }
      }
      if (T > END) {
        T = -1;
        apply(99);
      }
    },
  };
}
const crown2 = (kit) =>
  litSurf(
    kit,
    'flat',
    1,
    /* glsl */ `
      return vec3( .62, 1., .94 ) * ( .30 + .5 * smoothstep( .3, -.6, n.y ) + .25
          * smoothstep( 3.4, 2.2, length( p.xz ) ) );
    `,
    { id: 'pav', night: 0.24, day: 0.1, rough: 0.5 },
  );
