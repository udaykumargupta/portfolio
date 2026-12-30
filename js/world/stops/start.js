// start( ): a sandstone gateway across the road, hung with marigolds, at sunrise.
import * as THREE from 'three';
import { Builder, V, ext, turn, cyl, ball, circle, letters, canvasTex } from '../kit.js';
import { along } from '../roads.js';
import { EDGES } from '../../graph.js';
import {
  cusped,
  pointed,
  archWall,
  archBand,
  merlon,
  chhatri,
  bracket,
  flag,
  garland,
  decal,
  spline,
  lerp,
  rand,
} from './lib.js';
import { folk } from '../people.js';

const SAND = 0xffd8b4;
const PALE = [0.76, 0.49, 0.265];
const RED = [0.42, 0.105, 0.05];
const DEEP = [0.36, 0.085, 0.04];
const CUT = [0.65, 0.385, 0.195];
const DRESS = [0.69, 0.425, 0.22]; // rough wall, dressed stone, red bands, shadowed red, carved parts
export const shot = { pos: [-6.4, 1.7, 7.5], look: [0.8, 5.6, -17], hour: 6.35, fov: 52 };
export const plan = {
  clear: [
    [0, 0, 17, 6],
    [0, -18, 17, 8],
    [-19, -14, 11, 6],
    [19, -14, 11, 6],
  ],
  ground: [{ x: 0, z: -17.5, r: 0, w: 22, h: 9, kind: 'cobble', soft: 2.5 }],
};

/**
 * A peacock with its train up, standing on a lotus: a fan of eyed feathers behind a turned body. x, y, z is where the
 * lotus sits; f turns the head.
 */
function peacock(b, x, y, z, f) {
  const IV = [0.82, 0.68, 0.5];
  const IV2 = [0.68, 0.52, 0.36];
  const GO = [0.62, 0.34, 0.08];
  b.push(x, y, z);
  const lp = ext(
    spline(
      [
        [0, 0],
        [0.13, 0.1],
        [0.115, 0.24],
        [0, 0.36],
        [-0.115, 0.24],
        [-0.13, 0.1],
      ],
      4,
    ),
    0.07,
    0.025,
    { seg: 2, crease: 50 },
  );
  for (let i = 0; i < 7; i++) {
    const q = (i - 3) * 0.42;
    b.add('dressed', lp, [Math.sin(q) * 0.36, 0, Math.cos(q) * 0.22 - 0.12, q, 0.32], IV2);
  }
  b.add(
    'dressed',
    turn(
      [
        [0, 0],
        [0.4, 0],
        [0.44, 0.05],
        [0.34, 0.3],
        [0.4, 0.36],
        [0.4, 0.42],
        [0, 0.42],
      ],
      30,
    ),
    [0, 0, -0.06, 0, 0, 0, [1, 1, 0.55]],
    IV,
  );
  const cy = 1.02;
  const feather = (R, w) =>
    ext(
      spline(
        [
          [0, 0.1],
          [w * 0.42, R * 0.62],
          [w, R * 0.88],
          [w * 0.62, R * 0.985],
          [0, R * 1.04],
          [-w * 0.62, R * 0.985],
          [-w, R * 0.88],
          [-w * 0.42, R * 0.62],
        ],
        3,
      ),
      0.035,
      0.014,
      { crease: 45 },
    );
  const F1 = feather(0.86, 0.105);
  const F2 = feather(0.62, 0.095);
  const eye = turn(
    [
      [0.055, 0],
      [0.06, 0.014],
      [0.036, 0.022],
      [0.026, 0.034],
      [0, 0.038],
    ],
    12,
  );
  eye.rotateX(Math.PI / 2);
  for (let i = 0; i < 15; i++) {
    const q = (i - 7) * 0.236;
    b.add('dressed', F1, [0, cy, -0.1 + (i % 2) * 0.014, 0, 0, q], i % 2 ? IV : IV2);
    b.add('metal', eye, [-Math.sin(q) * 0.77, cy + Math.cos(q) * 0.77, -0.075 + (i % 2) * 0.014], GO);
  }
  for (let i = 0; i < 12; i++) {
    const q = (i - 5.5) * 0.27;
    b.add('dressed', F2, [0, cy, -0.055 + (i % 2) * 0.014, 0, 0, q], i % 2 ? IV2 : IV);
    b.add('metal', eye, [-Math.sin(q) * 0.54, cy + Math.cos(q) * 0.54, -0.03 + (i % 2) * 0.014], GO);
  }
  const body = turn(
    spline(
      [
        [0.02, 0],
        [0.13, 0.05],
        [0.205, 0.22],
        [0.19, 0.4],
        [0.105, 0.56],
        [0.066, 0.7],
        [0.055, 0.84],
        [0.06, 0.93],
        [0.02, 0.985],
      ],
      5,
    ),
    24,
  );
  b.add('mpol', body, [0, cy - 0.44, 0.06, 0, 0.05, 0, [1, 1, 0.82]], IV);
  b.add('mpol', ball(0.078, 18, 12), [0, cy + 0.55, 0.115], IV);
  b.add('metal', cyl(0.03, 0.002, 0.12, 10, 0.001), [f * 0.05, cy + 0.545, 0.165, 0, 1.45, -f * 0.7], GO);
  for (const s of [-1, 1]) {
    b.add(
      'mpol',
      ext(
        spline(
          [
            [0, 0.3],
            [0.11, 0.2],
            [0.1, 0],
            [0, -0.2],
            [-0.06, 0.02],
            [-0.07, 0.2],
          ],
          4,
        ),
        0.05,
        0.022,
        { seg: 2, crease: 45 },
      ),
      [s * 0.155, cy - 0.14, 0.13, s * 0.75, 0, s * 0.1],
      IV2,
    );
    b.beam('metal', [s * 0.07, 0.4, 0.05], [s * 0.075, cy - 0.38, 0.05], 0.026, 0.026, GO, 0.01);
  }
  for (const q of [-0.42, -0.2, 0, 0.2, 0.42]) {
    b.beam('metal', [q * 0.05, cy + 0.61, 0.1], [q * 0.42, cy + 0.76 - Math.abs(q) * 0.1, 0.09], 0.009, 0.009, GO, 0);
    b.add('metal', ball(0.019, 8, 6), [q * 0.44, cy + 0.775 - Math.abs(q) * 0.1, 0.09], GO);
  }
  b.pop();
}
const rosette = (b, R, at, c, c2) => {
  b.push(...at);
  const p = ext(
    spline(
      [
        [0, 0.12],
        [0.2, 0.34],
        [0.16, 0.74],
        [0, 1],
        [-0.16, 0.74],
        [-0.2, 0.34],
        [0, 0.12],
      ],
      4,
    )
      .slice(0, -1)
      .map(([x, y]) => [x * R, y * R]),
    R * 0.16,
    R * 0.05,
    { seg: 2, crease: 50 },
  );
  for (let i = 0; i < 12; i++) b.add('dressed', p, [0, 0, 0, 0, 0, (i / 12) * Math.PI * 2], i % 2 ? c : c2);
  b.add('dressed', ball(R * 0.22, 18, 12), [0, 0, 0.02], c2);
  b.pop();
};

export function build(W, g) {
  const kit = W.kit;
  const e = EDGES.find((q) => q.a === 'start');
  const p = along(e, 17.5);
  const G = new THREE.Group();
  const w = V(p.x, 0, -p.n);
  g.worldToLocal(w);
  const yaw = Math.atan2(-p.dx, p.dn) - g.rotation.y;
  G.position.set(w.x, W.ground(w.x, w.z), w.z);
  G.rotation.y = yaw;
  g.add(G);
  G.updateMatrixWorld(true);
  const out = (x, z) => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    return [w.x + x * c + z * s, w.z - x * s + z * c];
  };
  const H = (x, z) => W.ground(...out(x, z)) - G.position.y;
  const b = new Builder(kit);
  const a = 5.0;
  const hs = 2.45;
  const c = 0.12;
  const D = 3.4;
  const BW = 17.4;
  const BH = 11.35;
  const PY = BH - 1.08;
  const cz = D / 2;
  const open = cusped(a, hs, c, 11, 0.36, 8);
  const R = rand(5);
  // ---- body: core, then a proud layer with niches cut out on both faces
  b.add('sand', ext(archWall(BW, BH, open, -1.2), D, 0.05, { crease: 32 }), [0, 0, 0], SAND);
  const px = a + 1.95;
  const nw = 0.92;
  for (const f of [1, -1]) {
    b.push(0, 0, 0, f > 0 ? 0 : Math.PI);
    for (const s of [-1, 1]) {
      const lay = [
        [-1.62, 0.9],
        [1.62, 0.9],
        [1.62, BH - 0.35],
        [-1.62, BH - 0.35],
      ];
      const n1 = [[-nw, 1.7], [nw, 1.7], ...cusped(nw, 4.0, 0.2, 7, 0.4, 5).reverse()];
      const n2 = [[-nw, 6.3], [nw, 6.3], ...cusped(nw, 7.9, 0.2, 7, 0.4, 5).reverse()];
      b.add('dressed', ext(lay, 0.36, 0.035, { holes: [n1, n2], crease: 35 }), [s * px, 0, cz + 0.16], PALE);
      b.add(
        'red',
        ext(
          n1.map(([x, y]) => [x * 0.97, y]),
          0.03,
          0,
        ),
        [s * px, 0, cz + 0.02],
        0xc98a70,
      ); // carved stone screen with light behind it in the upper niche
      const holes = [];
      for (let j = 0; j < 7; j++)
        for (let i = 0; i < 4 + (j % 2 ? 0 : 1); i++) {
          const x = (i - (j % 2 ? 1.5 : 2)) * 0.4;
          const y = 6.52 + j * 0.345;
          if (Math.abs(x) < nw - 0.16 && (y < 7.9 || Math.hypot(x, y - 7.9) < nw * 0.92))
            holes.push(circle(0.145, 6, x, y, Math.PI / 6, Math.PI / 6 + Math.PI * 2).slice(0, 6));
        }
      b.add('dressed', ext(n2, 0.1, 0.012, { holes }), [s * px, 0, cz + 0.12], PALE);
      b.add('screen', ext(n2, 0.01, 0), [s * px, 0, cz + 0.03], [1, 0.52, 0.18]);
      for (const y of [1.45, 6.0]) {
        b.box('dressed', nw * 2 + 0.5, 0.16, 0.34, [s * px, y + 0.14, cz + 0.42], DRESS, 0.04, 2);
        for (const x of [-0.7, 0, 0.7])
          b.add('dressed', bracket(0.26, 0.3, 0.12), [s * px + x, y - 0.22, cz + 0.32, Math.PI], CUT);
      }
      peacock(b, s * px, 1.74, cz + 0.34, -s);
    }
    // arch: moulded bands stepping back into the opening
    b.add(
      'dressed',
      ext(archBand(pointed(a + 1.18, hs, c, 40), pointed(a + 0.94, hs, c, 40), 0.9), 0.3, 0.05, { seg: 2, crease: 50 }),
      [0, 0, cz + 0.1],
      PALE,
    );
    b.add(
      'dressed',
      ext(archBand(pointed(a + 0.94, hs, c, 40), pointed(a + 0.7, hs, c, 40), 0.9), 0.16, 0.02, { crease: 50 }),
      [0, 0, cz + 0.05],
      RED,
    );
    b.add(
      'dressed',
      ext(archBand(pointed(a + 0.7, hs, c, 40), open, 0.9), 0.24, 0.03, { crease: 34 }),
      [0, 0, cz + 0.08],
      PALE,
    );
    for (const s of [-1, 1]) rosette(b, 0.62, [s * 4.45, 7.85, cz + 0.07], SAND, PALE);
    // plinth and string courses
    for (const s of [-1, 1]) {
      const w0 = BW / 2 - a;
      const xm = s * (a + w0 / 2);
      for (const [y, h, d, ww] of [
        [-0.4, 1.0, 0.62, 0.36],
        [0.55, 0.22, 0.5, 0.26],
        [0.8, 0.14, 0.4, 0.16],
      ])
        b.box('dressed', w0 + ww, h, d, [xm + s * 0.02, y, cz + 0.14], DRESS, 0.05, 2);
      b.box('dressed', w0 + 0.12, 0.16, 0.5, [xm, 5.55, cz + 0.16], PALE, 0.05, 2);
    }
    // name tablet
    b.box('red', 7.3, 1.52, 0.22, [0, PY, cz + 0.05], 0xb9614c, 0.06, 2);
    for (const [y, h] of [
      [PY - 0.82, 0.13],
      [PY + 0.82, 0.13],
    ])
      b.box('dressed', 7.7, h, 0.36, [0, y, cz + 0.08], PALE, 0.04, 2);
    for (const s of [-1, 1]) b.box('dressed', 0.16, 1.6, 0.34, [s * 3.75, PY, cz + 0.08], PALE, 0.04, 2);
    b.add(
      'paint',
      letters('start( )', 0.98, 0.13, { weight: 800, bevel: 0.022 }),
      [0, PY - 0.49, cz + 0.2],
      [0.92, 0.84, 0.7],
    );
    // eave on brackets, petal frieze, battlements
    b.push(0, 0, 0, Math.PI / 2);
    b.add(
      'dressed',
      ext(
        [
          [-cz + 0.1, BH + 0.34],
          [-cz - 1.3, BH - 0.1],
          [-cz - 1.3, BH + 0.0],
          [-cz + 0.1, BH + 0.52],
        ],
        BW + 1.5,
        0.025,
      ),
      [0, 0, 0],
      PALE,
    );
    b.pop();
    for (let i = 0; i < 19; i++)
      b.add('dressed', bracket(0.98, 0.95, 0.17), [(i - 9) * 0.93, BH - 0.78, cz + 0.0, Math.PI], CUT);
    b.pop();
  }
  for (const s of [-1, 1]) {
    b.push(0, 0, 0, s > 0 ? 0 : Math.PI);
    b.add(
      'dressed',
      ext(
        [
          [BW / 2 - 0.1, BH + 0.34],
          [BW / 2 + 0.8, BH - 0.06],
          [BW / 2 + 0.8, BH + 0.04],
          [BW / 2 - 0.1, BH + 0.52],
        ],
        D + 2.2,
        0.025,
      ),
      [0, 0, 0],
      PALE,
    );
    for (const z of [-1.2, 0, 1.2])
      b.add('dressed', bracket(0.6, 0.8, 0.17), [BW / 2, BH - 0.66, z, -Math.PI / 2 + Math.PI], CUT);
    b.pop();
  }
  b.box('dressed', BW + 0.3, 0.62, D + 0.3, [0, BH + 0.62, 0], DRESS, 0.05, 2);
  b.box('dressed', BW + 0.55, 0.16, D + 0.55, [0, BH + 0.99, 0], PALE, 0.05, 2);
  const top = BH + 1.06;
  const me = merlon(0.62, 0.86, 0.24, 0.045);
  const pt = merlon(0.27, 0.36, 0.07, 0.02);
  for (const f of [-1, 1]) {
    for (let i = 0; i < 25; i++) b.add('dressed', me, [(i - 12) * 0.7, top, f * (cz + 0.02)], i % 2 ? SAND : PALE);
    for (let i = 0; i < 61; i++)
      b.add('dressed', pt, [(i - 30) * 0.286, BH + 0.86, f * (cz + 0.17), 0, 0, Math.PI], DEEP);
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 5; i++) b.add('dressed', me, [s * (BW / 2), top, (i - 2) * 0.66, Math.PI / 2], CUT);
  // ---- pavilions on the roof
  const tops = [];
  for (const [x, r, h] of [
    [-6.95, 1.18, 2.05],
    [6.95, 1.18, 2.05],
    [0, 1.62, 2.55],
  ]) {
    b.box('sand', r * 2.7, 0.5, Math.min(r * 2.7, D - 0.2), [x, top + 0.1, 0], SAND, 0.05, 2);
    tops.push([x, top + 0.32 + chhatri(b, r, h, [x, top + 0.32, 0], { mat: 'dressed', c: PALE, c2: CUT })]);
  }
  for (const x of [-3.5, 3.5]) {
    b.box('sand', 1.5, 0.4, 1.5, [x, top + 0.1, 0], SAND, 0.05, 2);
    tops.push([x, top + 0.3 + chhatri(b, 0.62, 1.15, [x, top + 0.3, 0], { mat: 'dressed', c: PALE, c2: CUT })]);
  }
  // ---- walls to both sides, following the ground
  for (const s of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = s * (BW / 2 + 1.2 + i * 2.3);
      const y = Math.min(H(x - 1.1, 0), H(x + 1.1, 0)) - 0.4;
      const h = 2.75 - i * 0.12;
      b.box('sand', 2.34, h + 0.4, 0.62, [x, y + (h + 0.4) / 2, 0], SAND, 0.03);
      b.box('dressed', 2.36, 0.12, 0.8, [x, y + h + 0.42, 0], PALE, 0.03, 2);
      for (const f of [-1, 1]) {
        b.add(
          'dressed',
          ext(
            archBand(
              cusped(0.72, 0.95, 0.2, 7, 0.4, 3).map(([q, v]) => [q * 1.16, v * 1.08]),
              cusped(0.72, 0.95, 0.2, 7, 0.4, 3),
              0.25,
            ),
            0.1,
            0.02,
            { crease: 40 },
          ),
          [x, y + 0.55, f * 0.33],
          PALE,
        );
      }
      for (let k = 0; k < 3; k++) b.add('dressed', me, [x + (k - 1) * 0.72, y + h + 0.46, 0], CUT);
      const [u, v] = out(x, 0);
      W.wall(...out(x - 1.1, 0), ...out(x + 1.1, 0), 0.6);
    }
    const x = s * (BW / 2 + 1.2 + 6 * 2.3 + 0.2);
    const y = H(x, 0) - 0.4;
    b.add(
      'sand',
      turn(
        [
          [1.32, 0],
          [1.32, 0.5],
          [1.18, 0.6],
          [1.06, 3.1],
          [1.22, 3.2],
          [1.22, 3.42],
          [1.05, 3.5],
          [0, 3.5],
        ],
        28,
      ),
      [x, y, 0],
      SAND,
    );
    tops.push([x, y + 3.5 + chhatri(b, 0.8, 1.45, [x, y + 3.5, 0], { mat: 'dressed', c: PALE, c2: CUT }), 1]);
    W.solid(...out(x, 0), 1.4);
  }
  W.wall(...out(-a - 0.4 - 1.7, 0), ...out(-BW / 2 + 1.0, 0), 1.8);
  W.wall(...out(a + 0.4 + 1.7, 0), ...out(BW / 2 - 1.0, 0), 1.8);
  W.wall(...out(-a - 1.0, 1.2), ...out(-a - 1.0, -1.2), 0.9);
  W.wall(...out(a + 1.0, 1.2), ...out(a + 1.0, -1.2), 0.9);
  // ---- hanging brass lanterns either side of the arch
  for (const f of [-1, 1])
    for (const s of [-1, 1]) {
      const x = s * (a + 0.1);
      const z = f * (cz + 0.95);
      const y = 4.6;
      b.beam('metal', [x, y + 0.95, f * (cz + 0.1)], [x, y + 1.02, z], 0.05, 0.05, 0x9a6a24, 0.012);
      b.add('metal', cyl(0.012, 0.012, 0.42, 6, 0.001), [x, y + 0.56, z], 0x9a6a24);
      b.add(
        'metal',
        turn(
          spline(
            [
              [0.02, 0.3],
              [0.05, 0.24],
              [0.19, 0.16],
              [0.2, 0.12],
            ],
            3,
          ).reverse(),
          16,
        ),
        [x, y + 0.3, z],
        0xb98636,
      );
      b.add(
        'metal',
        turn(
          [
            [0, 0],
            [0.12, 0],
            [0.19, 0.06],
            [0.19, 0.09],
            [0, 0.09],
          ],
          16,
        ),
        [x, y, z],
        0xb98636,
      );
      for (let i = 0; i < 6; i++) {
        const q = (i / 6) * Math.PI * 2;
        b.add(
          'metal',
          cyl(0.012, 0.012, 0.36, 6, 0.001),
          [x + Math.cos(q) * 0.17, y + 0.08, z + Math.sin(q) * 0.17],
          0x9a6a24,
        );
      }
      b.add(
        'lan',
        turn(
          spline(
            [
              [0.02, 0],
              [0.1, 0.03],
              [0.115, 0.16],
              [0.07, 0.27],
              [0.02, 0.3],
            ],
            3,
          ),
          14,
        ),
        [x, y + 0.1, z],
        [1, 0.58, 0.2],
      );
      const q = V(x, y + 0.25, z).applyMatrix4(G.matrixWorld);
      W.halos.add(q.x, q.y, q.z, 0.9, [1, 0.6, 0.24], 0.1);
      W.roads.lamps.push({ x: q.x, y: q.y, z: q.z, r: 13, k: 0.7 });
    }
  for (const f of [-1, 1]) {
    const q = V(0, 5.2, f * (cz + 5.2)).applyMatrix4(G.matrixWorld);
    g.worldToLocal(q);
    W.light(q.x, q.y, q.z, 15, [1, 0.62, 0.3], 0.55);
  }
  const gl = new Builder(kit);
  for (const f of [1, -1]) {
    gl.push(0, 0, 0, f > 0 ? 0 : Math.PI);
    gl.add(
      'name',
      letters('start( )', 0.98, 0.012, { weight: 800, bevel: 0 }),
      [0, PY - 0.49, cz + 0.36],
      [1, 0.93, 0.8],
    );
    gl.pop();
  }
  const lan = kit.glow(2.2);
  const scr = kit.glow(0.5);
  const name = kit.glow(0.3, { add: true });
  b.build(G, { from: 0, to: 3, mats: { lan, screen: scr } });
  gl.build(G, { shadow: false, reflect: false, mats: { name } });
  // ---- marigolds, flags, a pattern of coloured powder on the road
  const L = [];
  const y0 = hs + 3.25;
  const n = 5;
  const xs = Array.from({ length: n + 1 }, (_, i) => lerp(-3.9, 3.9, i / n));
  for (const f of [-1, 1]) {
    const z = f * (cz + 0.12);
    for (let i = 0; i < n; i++)
      L.push([
        [xs[i], y0 + 1.5 - Math.abs(xs[i]) * 0.1, z],
        [xs[i + 1], y0 + 1.5 - Math.abs(xs[i + 1]) * 0.1, z],
        0.55,
      ]);
    for (const x of xs)
      for (const d of [-0.07, 0.07])
        L.push([
          [x + d, y0 + 1.5 - Math.abs(x) * 0.1, z],
          [x + d, y0 + 0.75 - Math.abs(x) * 0.1 - (Math.abs(x) > 3 ? 1.2 : 0), z],
        ]);
    for (const s of [-1, 1])
      for (const d of [0, 0.16])
        L.push([
          [s * (a + 0.5 + d), 5.35, z + f * 0.4],
          [s * (a + 0.5 + d), 1.6 + d * 3, z + f * 0.4],
        ]);
  }
  G.add(garland(kit, L, { r: 0.075 }));
  tops.forEach(([x, y, small], i) => {
    const h = small ? 0.9 : 1.5;
    const P = new Builder(kit);
    P.add('metal', cyl(0.02, 0.012, h, 8, 0.003), [0, 0, 0], 0xb98636);
    const q = new THREE.Group();
    q.position.set(x, y - 0.3, 0);
    P.build(q, { from: 0, to: 1 });
    const f = flag(small ? 0.7 : 1.35, small ? 0.36 : 0.62, i % 2 ? 0xf39a0b : 0xd9331f, { pennant: true });
    f.position.y = h - (small ? 0.2 : 0.34);
    f.rotation.y = -0.6;
    q.add(f);
    G.add(q);
  });
  const pow = canvasTex(1024, 1024, (k, s) => {
    k.clearRect(0, 0, s, s);
    k.translate(s / 2, s / 2);
    const col = ['#f39a0b', '#e4431f', '#f7e9cf', '#1f7a4d', '#c21f5b', '#f6c21a'];
    const petal = (n, r0, r1, wd, c1, off = 0) => {
      k.fillStyle = c1;
      for (let i = 0; i < n; i++) {
        k.save();
        k.rotate(((i + off) / n) * Math.PI * 2);
        k.beginPath();
        k.moveTo(0, -r0);
        k.quadraticCurveTo(wd, -(r0 + r1) * 0.5, 0, -r1);
        k.quadraticCurveTo(-wd, -(r0 + r1) * 0.5, 0, -r0);
        k.fill();
        k.restore();
      }
    };
    const ring = (r, w2, c1) => {
      k.strokeStyle = c1;
      k.lineWidth = w2;
      k.beginPath();
      k.arc(0, 0, r, 0, 7);
      k.stroke();
    };
    const dots = (n, r, q, c1) => {
      k.fillStyle = c1;
      for (let i = 0; i < n; i++) {
        const t = (i / n) * 6.2832;
        k.beginPath();
        k.arc(Math.cos(t) * r, Math.sin(t) * r, q, 0, 7);
        k.fill();
      }
    };
    petal(24, 330, 500, 54, col[1]);
    petal(24, 345, 480, 30, col[0]);
    ring(330, 10, col[2]);
    dots(48, 306, 9, col[2]);
    petal(16, 170, 296, 62, col[3], 0.5);
    petal(16, 185, 280, 34, col[5], 0.5);
    ring(170, 9, col[2]);
    dots(24, 150, 8, col[4]);
    petal(8, 20, 140, 66, col[4]);
    petal(8, 32, 122, 34, col[0]);
    k.fillStyle = col[2];
    k.beginPath();
    k.arc(0, 0, 22, 0, 7);
    k.fill();
    const im = k.getImageData(0, 0, s, s);
    const d = im.data;
    const q = rand(9);
    for (let i = 3; i < d.length; i += 4)
      if (d[i]) {
        const v = q();
        d[i] = v < 0.1 ? 0 : d[i];
        const m = 0.86 + q() * 0.22;
        d[i - 1] *= m;
        d[i - 2] *= m;
        d[i - 3] *= m;
      }
    k.setTransform(1, 0, 0, 1, 0, 0);
    k.putImageData(im, 0, 0);
  });
  const [rx, rz] = out(0, 7.2);
  g.add(decal(W, rx, rz, 2.5, pow));
  for (const [x, z, s] of [
    [-20.5, 5.5, 0.66],
    [21.5, 6.5, 0.74],
    [-17.5, -10, 0.75],
    [18, -9, 0.62],
  ])
    W.tree(x < 0 ? 'bloom' : 'leafy', ...out(x, z), s, x, 0.5);
  // ---- people have come to see the first car of the day off. They stand on the cobbles, clear of road and carvings
  const see = { at: [-1.8, -3], eyes: 1 };
  const crowd = folk(W, g, [
    {
      x: -7.6,
      z: -11.4,
      skin: 0x7d4c30,
      top: 0xe8dfcb,
      topDo: 'kurta',
      legs: 0xe8dfcb,
      turban: 0xd9641a,
      beard: 0.014,
      beardCol: 0x6b6056,
      hair: 0x6b6056,
      shoes: 0x6a3b1e,
      tall: 1.74,
      pose: 'wave',
      react: 1,
      ...see,
    },
    {
      x: -8.75,
      z: -11.15,
      she: 1,
      skin: 0x95603f,
      top: 0xa12633,
      topDo: 'blouse',
      sleeve: 0.5,
      legs: 0xc77d17,
      legsDo: 'sari',
      trim: 0x8c1f2a,
      hairDo: 'bun',
      leg: -1,
      pose: 'clap',
      tall: 1.6,
      ...see,
    },
    {
      x: -9.5,
      z: -10.6,
      she: 1,
      skin: 0xa06d47,
      top: 0x276f74,
      topDo: 'kurta',
      legs: 0xd8d2c4,
      legsDo: 'salwar',
      dupatta: 0xd98a5a,
      hairDo: 'plait',
      pose: 'wave',
      every: 8.3,
      react: 1,
      tall: 1.63,
      ...see,
    },
    {
      x: 6.7,
      z: -10.6,
      skin: 0x86543a,
      top: 0x35597a,
      topDo: 'kurta',
      legs: 0xd9d2c2,
      hairDo: 'short',
      shoes: 0x4a2c1a,
      pose: 'cheer',
      leg: -1,
      tall: 1.78,
      every: 11,
      duty: 0.3,
      ...see,
    },
    {
      x: 7.75,
      z: -11.5,
      skin: 0x9a6844,
      top: 0xd8d4ca,
      sleeve: 0.55,
      legs: 0x3a4456,
      cap: 0x8c2f26,
      pose: 'photo',
      has: 'phone',
      tall: 1.72,
      ...see,
    },
    {
      x: 8.35,
      z: -10.7,
      she: 1,
      skin: 0x7d4c30,
      top: 0xd0a040,
      topDo: 'blouse',
      sleeve: 0.5,
      legs: 0x2d6b4a,
      legsDo: 'sari',
      trim: 0xd0a040,
      hairDo: 'bun',
      pose: 'wave',
      every: 9.7,
      react: 1,
      tall: 1.58,
      ...see,
    },
  ]);
  let off = false;
  return {
    tick() {
      // arms go up as the car moves off
      const c = W.U.uCar.value;
      if (!off && c.z > 0.6 && c.z < 9 && Math.hypot(c.x - g.position.x, c.y - g.position.z) < 45) crowd.cheer();
      off = c.z > (off ? 0.1 : 0.6);
      lan.userData.k.value = 1.6 + 2.6 * W.U.uNight.value;
      scr.userData.k.value = 0.35 + 0.55 * W.U.uNight.value;
      name.userData.k.value = 0.1 + 1.1 * W.U.uNight.value;
    },
  };
}
