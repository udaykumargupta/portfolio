// Musafir 4x4: a boxy little off-roader, right-hand drive, packed for a road trip.
import * as THREE from 'three';
import { phys, std } from '../../gfx/shared.js';
import {
  Builder,
  rbox,
  turn,
  cyl,
  ball,
  torus,
  tube,
  ext,
  circle,
  canvasTex,
  panel,
  lin,
  letters,
  FONT,
} from '../kit.js';
import { smear, blurs, trim, sheet, curve, Cockpit } from './cockpit.js';

const PAINT = 0xe88f00;
const BLK = 0x111214;
const AX = 1.23;
const TR = 0.77;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const step3 = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ the car itself

function wheel(kit) {
  const b = new Builder(kit);
  const w = 0.27;
  b.push(0, 0, 0, 0, 0, Math.PI / 2); // turned about y, then laid on its side
  b.add(
    'rubber',
    turn(
      [
        [0.235, -w * 0.42],
        [0.25, -w * 0.5],
        [0.268, -w * 0.5],
        [0.272, -w * 0.53],
        [0.282, -w * 0.53],
        [0.287, -w * 0.505],
        [0.335, -w * 0.52],
        [0.378, -w * 0.44],
        [0.39, -w * 0.3],
        [0.392, 0],
        [0.39, w * 0.3],
        [0.378, w * 0.44],
        [0.335, w * 0.52],
        [0.287, w * 0.505],
        [0.282, w * 0.53],
        [0.272, w * 0.53],
        [0.268, w * 0.5],
        [0.25, w * 0.5],
        [0.235, w * 0.42],
      ],
      48,
      { crease: 50 },
    ),
    [0, 0, 0],
    (x, y, z) => lin(Math.hypot(x, z) > 0.36 ? 0x191918 : 0x232221),
  );
  // raised bars on the outer wall
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    if (i % 6 > 3) continue;
    b.box('rubber', 0.034, 0.006, 0.05, [Math.cos(a) * 0.318, w * 0.515, Math.sin(a) * 0.318, -a, 0, 0], 0x2f2e2c, 0);
  }
  // tread blocks; the middle ones do without the face that is buried in the tyre,
  // the outer ones run down its shoulder
  const lug = rbox(0.03, 0.082, 0.062, 0.006);
  {
    const x = (i) => lug.attributes.position.getX(i);
    const I = [...lug.index.array];
    lug.setIndex(I.filter((_, i) => [0, 1, 2].some((k) => x(I[i - (i % 3) + k]) > -0.0089)));
  }
  const sh = rbox(0.076, 0.055, 0.05, 0.008);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2;
    for (const s of [-1, 1]) {
      b.push(0, 0, 0, a + (s > 0 ? 0.105 : 0));
      b.add('lug', lug, [0.392, s * 0.048, 0, 0, s * 0.35], 0x2b2a28);
      b.add('lug', sh, [0.365, s * 0.118, 0.01, 0, 0, s * -0.35], 0x33312e);
      b.pop();
    }
  }
  b.add(
    'metal',
    turn(
      [
        [0.236, -w * 0.43],
        [0.246, -w * 0.4],
        [0.226, -w * 0.32],
        [0.212, 0],
        [0.226, w * 0.32],
        [0.246, w * 0.4],
        [0.236, w * 0.43],
        [0.222, w * 0.36],
        [0.205, 0.02],
        [0.222, -w * 0.36],
        [0.236, -w * 0.43],
      ],
      40,
    ),
    [0, 0, 0],
    0x9a9ea4,
  );
  const spoke = ext(
    [
      [0.035, -0.04],
      [0.1, -0.03],
      [0.218, -0.048],
      [0.218, 0.048],
      [0.1, 0.03],
      [0.035, 0.04],
    ],
    0.05,
    0.01,
    { seg: 2 },
  );
  for (let i = 0; i < 6; i++) b.add('spoke', spoke, [0, 0.055, 0, (i / 6) * Math.PI * 2, Math.PI / 2], 0x83878d);
  b.add('metal', cyl(0.062, 0.05, 0.05, 20, 0.008), [0, 0.06, 0], 0x54585e);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * 6.283;
    b.add('spoke', cyl(0.009, 0.009, 0.02, 6, 0.002), [Math.cos(a) * 0.082, 0.072, Math.sin(a) * 0.082], 0xdddddd);
  }
  b.add('metal', cyl(0.165, 0.165, 0.018, 32, 0.003), [0, -0.02, 0], 0x6d6f73);
  return b;
}

// ------------------------------------------------------------------ pressed panels

// The side of the car from sill to window: a slight belly, a crease under the handles, a step above the sill.
const side = (y) =>
  0.787 +
  0.026 * (1 - ((y - 0.8) / 0.3) ** 2) +
  0.011 * step3(0.79, 0.872, y) * (1 - step3(0.873, 0.886, y)) -
  0.011 * (1 - step3(0.632, 0.645, y));
const ROWS = [0.6, 0.632, 0.645, 0.71, 0.79, 0.845, 0.873, 0.88, 0.887, 0.95, 1.01];
const EDGE = [
  [0, 0.022],
  [0.0015, 0.009],
  [0.005, 0.0022],
  [0.011, 0],
];
/** Height of the opening over the rear wheel, just inside the edge of the flare. */
const over = (z, low) => {
  const d = Math.abs(z - AX) / 0.515;
  return d < 1 ? Math.max(low, 0.4 + 0.515 * (1 - d ** 2.7) ** (1 / 2.7)) : low;
};
/**
 * A pressed panel with its edges folded in, so that two of them leave a real gap. a, b: its ends; mid: columns in
 * between; low: height of its lower edge there; at(w, y, r): the point r below the surface.
 */
function pressed(a, b, mid, low, at) {
  const W = [
    ...EDGE.map(([d, r]) => [a + d, r]),
    ...mid.map((w) => [w, 0]),
    ...EDGE.map(([d, r]) => [b - d, r]).reverse(),
  ];
  const n = EDGE.length;
  const top = 1.066;
  const nv = ROWS.length + 2 * n - 1;
  const dark = [];
  const g = sheet(W.length - 1, nv, (u, v) => {
    const [w, r0] = W[Math.round(u * (W.length - 1))];
    const j = Math.round(v * nv);
    const y0 = low(w);
    let y;
    let r1 = 0;
    if (j < n) [y, r1] = [y0 + EDGE[j][0], EDGE[j][1]];
    else if (j > nv - n) [y, r1] = [top - EDGE[nv - j][0], EDGE[nv - j][1]];
    else y = Math.max(ROWS[j - n], y0 + EDGE[n - 1][0]);
    const r = Math.min(0.022, Math.hypot(r0, r1));
    dark.push(1 - 0.75 * step3(0.002, 0.012, r));
    return at(w, y, r);
  });
  return [g, dark];
}

// ------------------------------------------------------------------ the driver's seat
// The driver's seat: a painted steel dashboard with a leather roll, two round clocks, and marigolds on the mirror.
const CLOCKS = [
  /* w, h */ 0.272,
  0.102,
  (c, k) => {
    const T = (s, x, y, h, col, w = 700) => {
      c.font = `${w} ${h * k}px ${FONT}`;
      c.fillStyle = col;
      c.fillText(s, x * k, -y * k);
    };
    const at = (x, n) => ((Math.PI * 7) / 6 - ((Math.PI * 4) / 3) * n) * -1;
    const L = (x, a, r0, r1, w, col) => {
      c.strokeStyle = col;
      c.lineWidth = w * k;
      c.beginPath();
      c.moveTo((x + Math.cos(a) * r0) * k, Math.sin(a) * r0 * k);
      c.lineTo((x + Math.cos(a) * r1) * k, Math.sin(a) * r1 * k);
      c.stroke();
    };
    for (const [x, n, m, name, f] of [
      [-0.064, 14, 2, 'km/h', (i) => i * 10],
      [0.064, 16, 4, '× 1000', (i) => i / 4],
    ]) {
      c.strokeStyle = 'rgb(0,0,190)';
      if (n === 16) {
        c.lineWidth = 0.0034 * k;
        c.beginPath();
        c.arc(x * k, 0, 0.0425 * k, at(0, 0.9), at(0, 1));
        c.stroke();
      }
      for (let i = 0; i <= n; i++) {
        const a = at(x, i / n);
        const big = i % m === 0;
        L(x, a, big ? 0.0365 : 0.0395, 0.044, big ? 0.0014 : 0.0007, big ? 'rgb(255,0,0)' : 'rgb(150,0,0)');
        if (big) T(String(f(i)), x + Math.cos(a) * 0.029, -Math.sin(a) * 0.029, 0.0082, 'rgb(235,0,0)', 800);
      }
      T(name, x, 0.0125, 0.0066, 'rgb(150,0,0)');
    }
    T('trip km', -0.064, -0.0345, 0.005, 'rgb(150,0,0)');
    T('gear', 0.064, -0.0365, 0.005, 'rgb(150,0,0)');
  },
  /* glsl */ `
    c = mix( vec3( .012, .011, .010 ), vec3( .030, .024, .017 ),
        smoothstep( .045, .0, min( length( p + vec2( .064, 0. ) ), length( p - vec2( .064, 0. ) ) ) ) );
    c += k.r * IV + k.g * MA + k.b * RE;
    c = mix( c, MA, glyph( p, vec2( .064, -.0228 ), .0185, uV.y ) );
    c += IV * .9 * ( number( p, vec2( -.0670, -.0225 ), .0115, uV.w, 1 )
        + number( p, vec2( -.0585, -.0225 ), .0115, fract( uV.w ) * 10., 1 )
        + smoothstep( .0012, .0006, length( p - vec2( -.0628, -.0265 ) ) ) );
    for ( int i = 0; i < 2; i ++ ) {
      vec2 q = p - vec2( i == 0 ? -.066 : .064, 0. );
      float n = i == 0 ? clamp( uV.x / 140., 0., 1. ) : uV.z * .9, a = 3.6651914 - 4.1887902 * n;
      vec2 d = vec2( cos( a ), sin( a ) );
      c *= 1. - .65 * line( q - vec2( .0010, -.0014 ), -d * .010, d * .040, .0016, .0009 );
      c = mix( c, vec3( 1., .33, .02 ), line( q, -d * .011, d * .0405, .0015, .0007 ) );
      c = mix( c, vec3( .035, .032, .030 ) * ( 1. + 1.6 * smoothstep( -.006, .006, q.y ) ),
          smoothstep( .0062, .0056, length( q ) ) );
    }
  `,
];
function cockpit(kit, body, hide, cut) {
  const ROLL = trim('hide', 0x5d3a24);
  const DARK = trim('hide', 0x3a2a20);
  const SKY = trim('cloth', 0x8a7f69);
  const THREAD = trim('seam', 0xe8d6b0);
  const CHROME = trim('metal', 0xc4c0b6);
  const BLACK = trim('plain', 0x1a1b1c);
  const STEEL = trim('lacquer', PAINT, 0.92);
  const BRASS = trim('metal', 0xc98f3a);
  const SAND = trim('hide', 0xa9824f);
  const MID = 0.36;
  const EYE = [MID, 1.53, 0.12];
  const S2 = [-1, 1];
  return new Cockpit(kit, body, {
    eye: EYE,
    hide,
    cut,
    top: [7, 12.5, 19, 26, 34],
    wheel: { at: [MID, 1.272, -0.225], tilt: -0.45 },
    dial: {
      at: [MID, 1.33, -0.358],
      tilt: -0.34,
      k: 0.96,
      w: CLOCKS[0],
      h: CLOCKS[1],
      paint: CLOCKS[2],
      glsl: CLOCKS[3],
    },
    swing: {
      at: [0.085, 1.668, -0.262],
      make(b) {
        // a string of marigolds, tied to the mirror for the journey
        for (const [x, n] of [
          [-0.018, 5],
          [0.016, 7],
        ]) {
          b.beam('cab', [x * 0.2, 0.01, 0], [x, -0.012 - n * 0.0165, 0], 0.0012, 0.0012, THREAD, 0);
          for (let i = 0; i < n; i++) {
            const g = ball(0.0098 - (i === n - 1 ? 0.002 : 0), 12, 6);
            const p = g.attributes.position;
            for (let k = 0; k < p.count; k++) {
              const s = 1 + 0.16 * Math.sin(Math.atan2(p.getZ(k), p.getX(k)) * 6 + i) * Math.cos(p.getY(k) * 260);
              p.setXYZ(k, p.getX(k) * s, p.getY(k) * 0.82, p.getZ(k) * s);
            }
            g.computeVertexNormals();
            b.add(
              'cab',
              g,
              [x * (0.35 + (0.65 * i) / n), -0.012 - i * 0.0165, 0],
              trim('plain', i === n - 1 ? 0x3c6b2a : i % 2 ? 0xf2780c : 0xf8a814),
            );
          }
        }
      },
    },
    make(b, w) {
      const add = (g, c, at) => b.add('cab', g, at, c);
      const X = (u) => lerp(-0.86, 0.88, u);
      const strip = (f, n, c, x0 = -0.86, x1 = 0.88) =>
        add(
          sheet(24, Math.min(n, 11), (u, v) => {
            const x = lerp(x0, x1, u);
            const [z, y] = f(1 - v);
            const r = Math.max(0, Math.abs(x) - 0.7);
            return [x, y - r * r * 0.8, z - r * r * 1.6];
          }),
          c,
        );
      const run = (z, y, r, c) =>
        add(
          tube(
            Array.from({ length: 21 }, (_, i) => {
              const x = X(i / 20);
              const q = Math.max(0, Math.abs(x) - 0.7);
              return [x, y - q * q * 0.8, z - q * q * 1.6];
            }),
            r,
            36,
            r < 0.002 ? 3 : 5,
          ),
          c,
        );
      // ---- dashboard: leather roll, painted steel, open shelf
      strip(
        curve([
          [-0.74, 1.215],
          [-0.66, 1.278],
          [-0.54, 1.306],
          [-0.43, 1.312],
          [-0.385, 1.298],
          [-0.372, 1.274],
          [-0.384, 1.256],
        ]),
        16,
        ROLL,
      );
      run(-0.4015, 1.3065, 0.0013, THREAD);
      run(-0.3725, 1.265, 0.0013, THREAD);
      strip(
        curve([
          [-0.39, 1.258],
          [-0.386, 1.24],
          [-0.386, 1.15],
          [-0.38, 1.125],
          [-0.392, 1.11],
        ]),
        12,
        STEEL,
      );
      run(-0.3835, 1.13, 0.0035, CHROME);
      strip((t) => [-0.4 - t * 0.12, 1.112], 1, BLACK);
      strip((t) => [-0.52, 1.112 - t * 0.3], 1, DARK);
      {
        const g = letters('MUSAFIR', 0.0165, 0.004, { bevel: 0.0006, track: 8, res: 45 });
        add(g, CHROME, [0.046, 1.196, -0.3835]);
      }
      for (const x of [-0.7, -0.14, 0.72])
        for (const y of [1.236, 1.15]) {
          add(cyl(0.005, 0.0044, 0.003, 12, 0.0008), CHROME, [x, y, -0.386, 0, Math.PI / 2]);
        }
      for (const [x, c] of [
        [0.15, 0xf3ead8],
        [0.196, 0x1a1b1c],
      ]) {
        b.push(x, 1.206, -0.385, 0, Math.PI / 2);
        add(cyl(0.0145, 0.0135, 0.004, 24, 0.001), CHROME);
        add(cyl(0.0105, 0.009, 0.019, 20, 0.002), trim('lacquer', c));
        b.pop();
      }
      for (const x of [0.625, -0.42]) {
        b.push(x, 1.196, -0.383, 0, -0.06);
        add(torus(0.037, 0.005, 28, 7), CHROME, [0, 0, 0.003]);
        add(cyl(0.0355, 0.0355, 0.006, 28, 0.001), trim('plain', 0x0a0b0b), [0, 0, -0.003, 0, Math.PI / 2]);
        for (let i = -2; i < 3; i++)
          add(rbox(Math.sqrt(0.035 ** 2 - (i * 0.0115) ** 2) * 2, 0.0022, 0.012, 0.0008), BLACK, [
            0,
            i * 0.0115,
            0.005,
            0,
            0.35,
          ]);
        b.pop();
      }
      add(
        tube(
          [
            [-0.66, 1.15, -0.388],
            [-0.655, 1.168, -0.345],
            [-0.6, 1.17, -0.338],
            [-0.22, 1.17, -0.338],
            [-0.165, 1.168, -0.345],
            [-0.16, 1.15, -0.388],
          ],
          0.0095,
          30,
          7,
        ),
        BLACK,
      );
      // a brass compass on the roll
      b.push(0.045, 1.306, -0.47, 0.25);
      add(
        turn(
          [
            [0.034, 0],
            [0.034, 0.005],
            [0.027, 0.01],
            [0.025, 0.022],
            [0.03, 0.027],
            [0.03, 0.034],
            [0.0265, 0.034],
          ],
          32,
        ),
        BRASS,
      );
      add(cyl(0.0268, 0.0268, 0.003, 28, 0.0005), trim('lacquer', 0xf3ead8), [0, 0.029, 0]);
      add(
        ext(
          [
            [-0.0035, 0],
            [0, -0.02],
            [0.0035, 0],
          ],
          0.001,
          0,
        ),
        trim('lacquer', 0xc4231a),
        [0, 0.033, 0, 0.5, -Math.PI / 2],
      );
      add(
        ext(
          [
            [-0.0035, 0],
            [0.0035, 0],
            [0, 0.02],
          ],
          0.001,
          0,
        ),
        trim('lacquer', 0x20242a),
        [0, 0.033, 0, 0.5, -Math.PI / 2],
      );
      b.pop();
      // ---- the two clocks in their pod
      {
        b.push(MID, 1.33, -0.358, 0, -0.34, 0, 0.96);
        const rr = (w0, h, r) =>
          [
            [1, 1],
            [-1, 1],
            [-1, -1],
            [1, -1],
          ].flatMap(([a, c], q) =>
            Array.from({ length: 9 }, (_, i) => {
              const t = ((q + i / 8) * Math.PI) / 2;
              return [a * (w0 - r) + Math.cos(t) * r, c * (h - r) + Math.sin(t) * r];
            }),
          );
        add(
          ext(rr(0.1285, 0.0585, 0.055), 0.03, 0.006, {
            seg: 3,
            holes: [circle(0.047, 40, -0.064).reverse(), circle(0.047, 40, 0.064).reverse()],
          }),
          trim('hide', 0x46301f),
          [0, 0, 0.004],
        );
        for (const s of S2) add(torus(0.0482, 0.003, 36, 6), CHROME, [s * 0.064, 0, 0.0185]);
        [0x2f7d4f, 0xf2a516, 0xb3261a].forEach((c, i) =>
          add(ball(0.0034, 12, 8), trim('lacquer', c), [0, 0.03 - i * 0.012, 0.04]),
        );
        b.pop();
        add(
          sheet(24, 5, (u, v) => {
            const a = lerp(Math.PI * 1.02, -Math.PI * 0.02, u);
            const q = 2.7;
            const k = (Math.abs(Math.cos(a)) ** q + Math.abs(Math.sin(a)) ** q) ** (-1 / q);
            const n = 1 - 0.16 * v * v;
            return [
              MID + Math.cos(a) * k * 0.129 * n,
              1.318 + Math.sin(a) * k * 0.07 * (1 - 0.35 * v * v),
              lerp(-0.352, -0.56, v),
            ];
          }),
          ROLL,
        );
      }
      // ---- frame, ceiling, doors, floor, seats
      for (const s of S2) {
        const x0 = s * 0.875;
        const x1 = s * 0.8;
        add(
          sheet(8, 10, (u, v) => {
            const a = lerp(-0.5, Math.PI + 0.5, u);
            return [
              lerp(x0, x1, v) - Math.cos(a) * 0.024,
              lerp(1.22, 1.9, v),
              lerp(-0.545, -0.4, v) + Math.sin(a) * 0.034,
            ];
          }),
          trim('lacquer', PAINT, 0.6),
        );
        for (const e of S2)
          add(
            tube(
              [
                [x0 + e * 0.027, 1.22, -0.54],
                [x1 + e * 0.027, 1.9, -0.395],
              ],
              0.0062,
              6,
              7,
            ),
            BLACK,
          );
        b.beam('cab', [s * 0.86, 1.8, -0.3], [s * 0.86, 1.8, 1.6], 0.05, 0.05, SKY, 0.02);
        const P = [
          [0.0, 0.85],
          [0.0, 1.1],
          [0.05, 1.12],
          [0.055, 1.16],
          [0.015, 1.18],
          [0.01, 1.255],
          [0.02, 1.275],
          [0.05, 1.285],
          [0.1, 1.275],
          [0.1, 1.25],
        ];
        add(
          sheet(1, 9, (u, v) => {
            const i = Math.round(v * 9);
            const [q, y] = P[i];
            return [s * (0.86 + (i > 4 ? q - 0.015 : -q)), y, s > 0 ? lerp(-0.6, 1.6, u) : lerp(1.6, -0.6, u)];
          }),
          DARK,
        );
      }
      const roof = curve([
        [-0.375, 1.778],
        [-0.35, 1.756],
        [-0.312, 1.754],
        [-0.285, 1.78],
        [-0.274, 1.85],
        [-0.27, 2.05],
        [-0.27, 2.4],
      ]);
      add(
        sheet(14, 12, (u, v) => {
          const x = lerp(-1.1, 1.1, u);
          const [z, y] = roof(v);
          return [x, y - 0.02 * (x / 0.9) ** 2 * (1 - v), z];
        }),
        SKY,
      );
      add(
        sheet(1, 1, (u, v) => [lerp(-1.1, 1.1, u), 1.875, lerp(-0.272, 1.25, v)]),
        SKY,
      );
      add(
        sheet(1, 1, (u, v) => [lerp(-1, 1, u), 0.92, lerp(1.6, -0.6, v)]),
        trim('cloth', 0x2a241e),
      );
      add(
        sheet(1, 1, (u, v) => [lerp(1, -1, u), lerp(0.9, 2.0, v), 1.2]),
        DARK,
      );
      for (const x of [MID, -0.38]) {
        add(rbox(0.44, 0.13, 0.018, 0.0085, 2), SAND, [x, 1.85, -0.246, 0, 0.05]);
        add(rbox(0.5, 0.62, 0.13, 0.05, 2), ROLL, [x, 1.22, 0.62, 0, 0.14]);
        add(rbox(0.27, 0.16, 0.1, 0.04, 2), SAND, [x, 1.63, 0.68, 0, 0.12]);
      }
      // ---- mirrors
      b.push(0.085, 1.7, -0.262, 0.3, 0.2);
      add(rbox(0.156, 0.046, 0.022, 0.0105, 3), BLACK, [0, 0, -0.006]);
      b.add(
        'mirror',
        sheet(12, 4, (u, v) => {
          const a = lerp(-1, 1, u);
          const c = lerp(-1, 1, v);
          const k = (Math.abs(a) ** 6 + Math.abs(c) ** 6) ** (-1 / 6) * Math.max(Math.abs(a), Math.abs(c)) || 0;
          return [a * k * 0.0725, c * k * 0.018, 0.006 + 0.0012 * (1 - a * a)];
        }),
        [0, 0, 0],
        [0, 0, 0],
      );
      b.pop();
      b.beam('cab', [0.085, 1.715, -0.272], [0.092, 1.775, -0.305], 0.009, 0.009, BLACK, 0.003);
      b.push(0.95, 1.2, -0.4475, -0.16, -0.1);
      b.add(
        'mirror',
        sheet(4, 4, (u, v) => [lerp(-0.036, 0.036, u), lerp(-0.063, 0.063, v), 0.0015 * (1 - (2 * u - 1) ** 2)]),
        [0, 0, 0],
        [-0.2, 0.11, 0],
      );
      b.pop();
      // ---- steering wheel: thin rim, three drilled spokes, the little tree on the horn
      const T = (R, r, a0, a1, c, n = 24, z = 0) =>
        w.add(
          'cab',
          tube(
            Array.from({ length: n + 1 }, (_, i) => {
              const a = lerp(a0, a1, i / n);
              return [Math.cos(a) * R, Math.sin(a) * R, z];
            }),
            r,
            n,
            r < 0.002 ? 3 : 10,
          ),
          [0, 0, 0],
          c,
        );
      const H = Math.PI;
      const RW = 0.168;
      T(RW, 0.0112, H / 2 + 0.07, 2.5 * H - 0.07, SAND, 56);
      T(RW, 0.0118, H / 2 - 0.07, H / 2 + 0.07, trim('hide', PAINT), 5);
      T(RW - 0.0085, 0.001, 0, 2 * H, trim('seam', 0x3a2516), 60, 0.0072);
      {
        const arm = ext(
          [
            [0.036, -0.013],
            [0.1, -0.009],
            [0.162, -0.013],
            [0.162, 0.013],
            [0.1, 0.009],
            [0.036, 0.013],
          ],
          0.005,
          0.0015,
          {
            seg: 2,
            holes: [
              circle(0.0052, 14, 0.066).reverse(),
              circle(0.0045, 14, 0.092).reverse(),
              circle(0.0045, 14, 0.116).reverse(),
            ],
          },
        );
        for (const a of [0.12, H - 0.12, -H / 2]) w.add('cab', arm, [0, 0, 0, 0, 0, a], CHROME);
        w.add('cab', cyl(0.043, 0.039, 0.02, 40, 0.005), [0, 0, 0, 0, H / 2], DARK);
        w.add('cab', torus(0.0395, 0.0024, 48, 8), [0, 0, 0.0165], CHROME);
        const N = [
          [0, 0.022],
          [-0.012, 0.004],
          [0.012, 0.004],
          [-0.02, -0.015],
          [-0.005, -0.015],
          [0.013, -0.015],
        ];
        const z = 0.021;
        for (const [p, q] of [
          [0, 1],
          [0, 2],
          [1, 3],
          [1, 4],
          [2, 5],
        ])
          w.beam('cab', [...N[p], z], [...N[q], z], 0.0024, 0.0014, trim('lacquer', 0xf3ead8), 0);
        N.forEach((n, i) =>
          w.add(
            'cab',
            cyl(0.005, 0.0046, 0.003, 12, 0.0008),
            [...n, z - 0.001, 0, H / 2],
            trim('lacquer', i < 4 && i !== 2 ? 0xf2a516 : 0xf3ead8),
          ),
        );
        w.add('cab', cyl(0.026, 0.036, 0.12, 24, 0.004), [0, 0, -0.125, 0, H / 2], BLACK);
      }
    },
  });
}

/** The man at the wheel. Nobody gets closer than the front window, so he has no finer detail than shows from there. */
function driver(b) {
  const SKIN = 0xcb9068;
  const SHIRT = 0xb3a78c;
  const COLLAR = 0xd6ccb4;
  const add = (g, at, c) => b.add('in', g, at, c);
  const X = 0.36;
  // trunk and shoulders in an open shirt
  add(
    turn(
      [
        [0.15, 1.08],
        [0.165, 1.2],
        [0.19, 1.34],
        [0.2, 1.42],
        [0.17, 1.475],
        [0.09, 1.51],
        [0.05, 1.52],
      ],
      18,
      { crease: 80 },
    ),
    [X, 0, 0.17, 0, 0.02, 0, [1.06, 1, 0.66]],
    SHIRT,
  );
  add(cyl(0.05, 0.046, 0.12, 12, 0.002), [X, 1.48, 0.15, 0, -0.1], SKIN);
  add(torus(0.058, 0.015, 14, 6), [X, 1.517, 0.146, 0, Math.PI / 2 - 0.25], COLLAR);
  // placket and buttons
  b.beam('in', [X, 1.465, 0.066], [X, 1.2, 0.055], 0.022, 0.012, COLLAR, 0);
  for (let i = 0; i < 3; i++) add(ball(0.005, 5, 4), [X, 1.42 - i * 0.06, 0.041 + i * 0.0055], 0x4a3d2c);
  for (const s of [-1, 1]) {
    add(
      ext(
        [
          [0, 0.018],
          [s * 0.052, 0.03],
          [s * 0.05, -0.034],
        ],
        0.008,
        0.002,
      ),
      [X + s * 0.006, 1.492, 0.072, s * -0.35, 0.62],
      COLLAR,
    );
    add(
      tube(
        [
          [X + s * 0.175, 1.45, 0.16],
          [X + s * 0.235, 1.34, 0.11],
          [X + s * 0.25, 1.235, 0.04],
        ],
        0.054,
        7,
        8,
      ),
      [0, 0, 0],
      SHIRT,
    );
    add(
      tube(
        [
          [X + s * 0.25, 1.24, 0.05],
          [X + s * 0.215, 1.215, -0.05],
          [X + s * 0.162, 1.232, -0.18],
        ],
        0.034,
        6,
        7,
      ),
      [0, 0, 0],
      SKIN,
    );
    add(ball(0.057, 10, 7), [X + s * 0.172, 1.444, 0.16], SHIRT);
    add(ball(0.036, 8, 6), [X + s * 0.25, 1.236, 0.046], SKIN);
    // fist round the rim: palm, four fingers in front of it, thumb over the top
    add(ball(0.04, 9, 7).scale(0.8, 1, 0.85), [X + s * 0.158, 1.236, -0.192], SKIN);
    for (let i = 0; i < 4; i++)
      add(rbox(0.05, 0.014, 0.022, 0.006), [X + s * 0.152, 1.212 + i * 0.0155, -0.228 + i * 0.004, s * 0.25], 0xb97f5a);
    add(ball(0.013, 6, 5).scale(1.9, 1, 1), [X + s * 0.132, 1.276, -0.2, 0, 0, s * -0.5], SKIN);
  }
  b.push(X, 1.648, 0.112, 0, 0.05);
  // head: narrow at the jaw, longer at the back
  {
    const g = ball(1, 18, 14);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const j = Math.max(0, -y);
      p.setXYZ(
        i,
        x * 0.077 * (1 - 0.34 * j * j),
        y * (y < 0 ? 0.118 : 0.108),
        z * (z > 0 ? 0.1 - 0.035 * j : 0.092) - 0.012 * step3(0.55, 0.95, j) * (z < 0 ? 1 : 0),
      );
    }
    g.computeVertexNormals();
    add(g, [0, 0, 0], (x, y, z) => {
      // a short beard along the jaw
      const c = lin(SKIN);
      const d =
        step3(-0.032, -0.05, y) * step3(0.06, 0.02, z) * (1 - 0.8 * step3(-0.07, -0.085, z) * step3(-0.075, -0.05, y));
      const h = lin(0x1c130e);
      return c.map((v, k) => lerp(v, h[k], d * 0.8));
    });
  }
  add(ball(1, 14, 9).scale(0.081, 0.092, 0.086), [0, 0.018, 0.026], 0x17100c);
  add(ball(1, 6, 6).scale(0.0125, 0.024, 0.019), [0, -0.012, -0.093, 0, 0.25], SKIN);
  add(rbox(0.04, 0.009, 0.012, 0.004), [0, -0.054, -0.0795], 0x7d4437);
  for (const s of [-1, 1]) {
    add(ball(1, 7, 6).scale(0.009, 0.027, 0.018), [s * 0.078, -0.004, 0.004], SKIN);
    add(rbox(0.056, 0.038, 0.01, 0.0048, 2), [s * 0.0335, 0.016, -0.0935, s * -0.28], 0x050607);
    b.beam('in', [s * 0.062, 0.024, -0.086], [s * 0.08, 0.018, 0.012], 0.004, 0.008, 0x050607, 0);
  }
  b.beam('in', [-0.012, 0.024, -0.099], [0.012, 0.024, -0.099], 0.006, 0.006, 0x050607, 0);
  // cap with a peak
  {
    const cap = new THREE.SphereGeometry(1, 16, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.087, 0.074, 0.104);
    add(cap, [0, 0.046, 0.008], (x, y, z) => lin(z < -0.03 && Math.abs(x) < 0.045 ? 0xe9dfc8 : 0x1c5a4c));
    add(torus(0.088, 0.005, 18, 5).scale(1, 1.19, 1), [0, 0.047, 0.008, 0, Math.PI / 2], 0x123c33);
    const peak = [];
    for (let i = 0; i <= 10; i++) {
      const a = Math.PI * (i / 10);
      peak.push([Math.cos(a) * 0.076, Math.sin(a) ** 0.8 * 0.082]);
    }
    add(ext(peak, 0.007, 0.002), [0, 0.046, -0.078, 0, -Math.PI / 2 - 0.16], 0x1c5a4c);
    add(ball(0.007, 6, 4), [0, 0.121, 0.008], 0x123c33);
  }
  b.pop();
}
export function build(kit) {
  const body0 = new THREE.Group();
  kit.M.paintC ||= phys(
    { vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.035 },
    {
      key: 'paint',
      frag: [
        [
          '#include <color_fragment>',
          /* glsl */ `
            #include <color_fragment>
            {
              float f_ = texture2D( uNoise, vWPos.xz * .8 + vWPos.y ).a;
              diffuseColor.rgb *= .94 + .12 * f_;
            }
          `,
        ],
      ],
    },
  );
  kit.M.cglass ||= phys(
    {
      color: 0x0a0f10,
      roughness: 0.03,
      metalness: 0,
      transparent: true,
      opacity: 0.4,
      side: THREE.DoubleSide,
      specularIntensity: 1,
      ior: 1.7,
      depthWrite: false,
    },
    { key: 'cglass' },
  );
  const b = new Builder(kit);
  const P = lin(PAINT);
  const dirt = lin(0x8a6a48);
  const body = (x, y, z) => {
    const t = clamp((0.72 - y) / 0.3, 0, 1) * 0.35;
    return [0, 1, 2].map((k) => lerp(P[k], dirt[k] * 0.6, t));
  };
  // ---- tub: a dark core that shows in the gaps, and the pressed panels hung round it
  const arch = circle(0.485, 18, 1.23, 0.4, Math.PI - 0.21, 0.21);
  const prof = [[-0.7, 0.51], ...arch, [1.84, 0.55], [1.87, 0.6], [1.87, 1.055], [-0.7, 1.055]];
  b.push(0, 0, 0, -Math.PI / 2);
  b.add('matte', ext(prof, 1.545, 0.01), [0, 0, 0], 0x0a0a0b);
  b.pop();
  b.add('paintC', rbox(1.575, 0.55, 0.06, 0.02, 2), [0, 0.79, -0.71], body);
  const hang = ([g, dark]) => b.add('paintC', g, [0, 0, 0], (x, y, z, i) => body(x, y, z).map((v) => v * dark[i]));
  for (const s of [-1, 1]) {
    // w runs along the side and, behind the last window, round the corner to the back
    const zc = 1.85;
    const rc = 0.05;
    const at = (w0, y, r) => {
      const w = w0 * -s;
      const X = side(y);
      const a = clamp((w - zc) / rc, 0, Math.PI / 2);
      const t = Math.max(0, (w - zc - (rc * Math.PI) / 2) / 0.08);
      return [s * (lerp(X - rc, 0.657, t) + (rc - r) * Math.cos(a)), y, Math.min(w, zc) + (rc - r) * Math.sin(a)];
    };
    const hung = (z0, z1, mid, low = () => 0.522) => {
      const q = (z) => z * -s;
      const m = mid.map(q);
      hang(s > 0 ? pressed(-z1, -z0, m.reverse(), (w) => low(-w), at) : pressed(z0, z1, m, low, at));
    };
    hung(-0.738, -0.634, []);
    hung(-0.626, 0.302, [-0.3, 0.0]);
    hung(0.311, 0.8, [0.55, 0.7, 0.717, 0.73, 0.75, 0.775], (z) => over(z, 0.522));
    hung(
      0.809,
      zc + (rc * Math.PI) / 2 + 0.08,
      [0.86, 0.94, 1.05, 1.2, 1.36, 1.48, 1.57, 1.64, 1.69, 1.725, 1.744].concat(
        [0, 0.33, 0.67, 1].map((t) => zc + (t * rc * Math.PI) / 2),
      ),
      (z) => over(z, 0.545),
    );
  }
  hang(
    pressed(
      -0.65,
      0.65,
      [-0.4, -0.13, 0.13, 0.4],
      () => 0.545,
      (x, y, r) => [x, y, 1.892 + 0.012 * (1 - (x / 0.65) ** 2) + (side(y) - 0.813) * 0.6 - r],
    ),
  );
  b.box('matte', 1.18, 0.34, 3.45, [0, 0.62, 0.0], 0x08090a);
  b.box('matte', 1.0, 0.16, 3.7, [0, 0.4, 0.0], 0x0b0c0d);
  // ---- bonnet and wings
  const nose = (v) => {
    const t = clamp((-v.z - 0.0) / 0.62, -1, 1) * 0.5 + 0.5;
    v.x *= lerp(1, 0.86, t);
    if (v.y > 0) v.y -= t * t * 0.055 - (1 - (v.x / 0.72) ** 2) * 0.022;
  };
  b.add('paintC', rbox(1.42, 0.44, 1.24, 0.05, 3, nose, [6, 1, 6]), [0, 0.86, -1.3], body);
  b.add('paintC', rbox(1.44, 0.045, 1.16, 0.02, 2, nose, [6, 1, 6]), [0, 1.088, -1.28], body);
  b.add(
    'paintC',
    rbox(
      0.6,
      0.06,
      0.92,
      0.028,
      2,
      (v) => {
        if (v.y > 0) v.y -= v.z < 0 ? v.z * v.z * 0.13 : 0;
        v.x *= 1 - clamp(-v.z, 0, 1) * 0.18;
      },
      [2, 1, 6],
    ),
    [0, 1.115, -1.24],
    body,
  );
  for (const s of [-1, 1]) {
    b.box('matte', 0.035, 0.05, 0.11, [s * 0.655, 1.055, -1.66], BLK, 0.012);
    b.box('matte', 0.17, 0.012, 0.3, [s * 0.5, 1.117, -0.92], 0x0c0d0e, 0.004);
  }
  // a vent in each wing
  for (const s of [-1, 1]) {
    b.push(s * 0.699, 0.975, -0.86, s * 0.08);
    b.box('matte', 0.008, 0.085, 0.2, [0, 0, 0], 0x070708, 0.003);
    for (let i = 0; i < 4; i++)
      b.box('rubber', 0.012, 0.012, 0.18, [s * 0.004, -0.03 + i * 0.02, 0, 0, 0, s * 0.5], 0x2b2d30, 0);
    b.pop();
  }
  // ---- face
  b.add('paintC', rbox(1.25, 0.46, 0.07, 0.03, 3), [0, 0.86, -1.935], body);
  for (let i = 0; i < 7; i++)
    b.add(
      'gloss',
      ext(
        [
          [-0.029, -0.14],
          [0.029, -0.14],
          [0.029, 0.14],
          [-0.029, 0.14],
        ],
        0.03,
        0.012,
        { seg: 2 },
      ),
      [(i - 3) * 0.088, 0.885, -1.968],
      0x050506,
    );
  b.box('matte', 1.08, 0.055, 0.05, [0, 0.685, -1.965], BLK, 0.015);
  for (const s of [-1, 1]) {
    b.add('chrome', torus(0.128, 0.017, 32, 8), [s * 0.455, 0.905, -1.975], 0xc8ccd0);
    b.add('gloss', cyl(0.125, 0.115, 0.03, 28, 0.01), [s * 0.455, 0.905, -1.955, 0, -Math.PI / 2], 0x15181b);
    // a mirrored bowl round the lamp
    b.add(
      'chrome',
      turn(
        [
          [0.098, 0.022],
          [0.084, 0.01],
          [0.066, 0.003],
          [0.05, 0.001],
        ],
        28,
        { crease: 80 },
      ),
      [s * 0.455, 0.905, -1.984, 0, -Math.PI / 2],
      0xc8ccd0,
    );
  }
  // bumper: a steel beam between two moulded ends, a winch on top, hooks and fog lamps in front
  const TRIM = 0x232528;
  const ends = (z, k, y, h) => {
    const o = [
      [0.612, 0.115],
      [0.7, 0.108],
      [0.8, 0.045],
      [0.862, -0.05],
      [0.862, -0.13],
      [0.8, -0.13],
      [0.612, -0.02],
    ];
    for (const s of [-1, 1])
      b.add(
        'rubber',
        ext(
          o.map(([x, d]) => [x * s, d]),
          h,
          0.018,
          { seg: 2, crease: 40 },
        ),
        [0, y, z, k ? Math.PI : 0, -Math.PI / 2],
        TRIM,
      );
  };
  ends(-2, 0, 0.565, 0.17);
  b.box('steel', 1.2, 0.15, 0.17, [0, 0.565, -2.03], 0x3a3d42, 0.02, 2);
  b.box('rubber', 1.16, 0.012, 0.09, [0, 0.642, -2.035], 0x101113, 0.004);
  b.box('matte', 1.2, 0.05, 0.13, [0, 0.47, -2.0], 0x0b0c0d, 0.012);
  {
    const o = [];
    for (let i = 0; i <= 20; i++) o.push([i % 2 ? 0.047 : 0.04, -0.14 + i * 0.014]);
    b.add('steel', turn(o, 10, { crease: 20 }), [0, 0.7, -2.03, 0, 0, Math.PI / 2], 0x8b8579);
    for (const s of [-1, 1]) b.box('rubber', 0.1, 0.13, 0.13, [s * 0.195, 0.705, -2.03], 0x1a1b1e, 0.025, 2);
    b.box('steel', 0.4, 0.022, 0.13, [0, 0.772, -2.03], 0x2a2c30, 0.008);
  }
  b.add(
    'steel',
    tube(
      [
        [-0.55, 0.62, -2.08],
        [-0.44, 0.86, -2.13],
        [0.44, 0.86, -2.13],
        [0.55, 0.62, -2.08],
      ],
      0.024,
      28,
      8,
    ),
    [0, 0, 0],
    0x2a2c30,
  );
  b.add(
    'paint',
    ext(
      [
        [-0.4, 0],
        [0.4, 0],
        [0.32, -0.2],
        [-0.32, -0.2],
      ],
      0.02,
      0.006,
      {
        holes: [-0.2, 0, 0.2].map((x) => [
          [x - 0.06, -0.1],
          [x - 0.06, -0.07],
          [x + 0.06, -0.07],
          [x + 0.06, -0.1],
        ]),
      },
    ),
    [0, 0.5, -1.99, 0, 0.55],
    0x3d4044,
  );
  b.box('rubber', 0.45, 0.115, 0.014, [0, 0.565, -2.12], 0x0c0d0e, 0.005);
  // a lug welded to the beam, its pin, and the shackle that hangs from it
  const hook = (x, y, z, f) => {
    b.box('steel', 0.075, 0.1, 0.014, [x, y + 0.01, z], 0x2a2c30, 0.004);
    b.box('steel', 0.022, 0.05, 0.05, [x, y - 0.005, z + f * 0.022], 0x2a2c30, 0.006);
    b.add('paint', torus(0.034, 0.0105, 14, 6), [x, y - 0.03, z + f * 0.05, 0, f * 0.35], 0xb01914);
    b.add('steel', cyl(0.009, 0.009, 0.075, 6, 0.002), [x - 0.0375, y, z + f * 0.036, 0, 0, -Math.PI / 2], 0x8d9196);
    for (const d of [-0.024, 0.024]) b.add('steel', ball(0.008, 6, 4), [x + d, y + 0.047, z + f * 0.007], 0x8d9196);
  };
  for (const s of [-1, 1]) {
    hook(s * 0.3, 0.56, -2.117, -1);
    b.box('rubber', 0.16, 0.108, 0.016, [s * 0.5, 0.567, -2.115], 0x0e0f10, 0.007);
    b.add('chrome', torus(0.04, 0.0065, 20, 6), [s * 0.5, 0.567, -2.124], 0xb4b9be);
    b.add('gloss', cyl(0.04, 0.03, 0.008, 18, 0.002), [s * 0.5, 0.567, -2.118, 0, -Math.PI / 2], 0x1d2023);
  }
  // ---- flared arches
  const flare = (R0, w) => {
    const o = [];
    const i = [];
    const N = 26;
    const sq = (a, r, n) =>
      r / Math.pow(Math.pow(Math.abs(Math.cos(a)), n) + Math.pow(Math.abs(Math.sin(a)), n), 1 / n);
    for (let k = 0; k <= N; k++) {
      const a = Math.PI * (0.055 + (0.89 * k) / N);
      o.push([Math.cos(a) * sq(a, R0 + 0.075, 2.9), Math.sin(a) * sq(a, R0 + 0.055, 2.9)]);
      i.unshift([Math.cos(a) * sq(a, R0, 2.6), Math.sin(a) * sq(a, R0, 2.6)]);
    }
    return ext([...o, ...i], w, 0.022, { seg: 2, crease: 40 });
  };
  const ff = flare(0.49, 0.36);
  const rf = flare(0.485, 0.2);
  for (const s of [-1, 1]) {
    b.add('rubber', ff, [s * 0.775, 0.4, -AX, -Math.PI / 2], TRIM);
    b.add('rubber', rf, [s * 0.855, 0.4, AX, -Math.PI / 2], TRIM);
    // a rolled lip along the outer edge, and the bolts that hold the flare
    for (const z of [-AX, AX]) {
      const on = (a, r) => {
        const k = (Math.abs(Math.cos(a)) ** 2.8 + Math.abs(Math.sin(a)) ** 2.8) ** (-1 / 2.8);
        return [s * 0.953, 0.4 + Math.sin(a) * r * k, z + Math.cos(a) * r * k];
      };
      const lip = Array.from({ length: 15 }, (_, i) => on(Math.PI * (0.065 + (0.87 * i) / 14), 0.508));
      b.add('rubber', tube(lip, 0.0085, 26, 5), [0, 0, 0], 0x34363a);
      for (let i = 0; i < 7; i++)
        b.add('steel', ball(0.0095, 6, 4), on(Math.PI * (0.12 + (0.76 * i) / 6), 0.541), 0x6a6d72);
    }
    b.box('paint', 0.1, 0.045, 0.02, [s * 0.86, 0.915, -1.795], 0xd46a00, 0.008);
  }
  // closes the view right through the car over the rear axle
  b.box('matte', 1.2, 0.2, 0.92, [0, 0.86, AX], 0x050505, 0);
  for (const s of [-1, 1]) {
    // dull on top: a smooth plate mirrors the sky between the pads
    b.box('rubber', 0.13, 0.05, 1.22, [s * 0.86, 0.445, -0.02], 0x141517, 0.018);
    b.box('steel', 0.014, 0.03, 1.18, [s * 0.922, 0.445, -0.02], 0x26282b, 0.005);
    for (let i = 0; i < 6; i++)
      b.box('rubber', 0.09, 0.012, 0.1, [s * 0.865, 0.474, -0.48 + i * 0.185], 0x232427, 0.004);
    b.box('rubber', 0.02, 0.24, 0.26, [s * 0.83, 0.33, 1.74, 0, -0.1], 0x0a0a0b, 0.006);
  }
  // ---- doors: hinges, and handles standing in their cups
  for (const s of [-1, 1]) {
    for (const [y, z] of [
      [0.7, -0.63],
      [0.96, -0.63],
      [0.7, 0.3065],
      [0.96, 0.3065],
    ]) {
      const x = side(y);
      b.box('paintC', 0.012, 0.05, 0.1, [s * (x + 0.004), y, z + 0.045], body(0, y), 0.005);
      b.add('paintC', cyl(0.0105, 0.0105, 0.07, 7, 0.003), [s * (x + 0.007), y - 0.035, z], body(0, y));
      for (const d of [0.03, 0.075]) b.add('steel', ball(0.006, 6, 3), [s * (x + 0.0095), y, z + d], 0x55585c);
    }
    for (const z of [0.18, 0.67]) {
      const y = 0.967;
      const x = side(y);
      b.box('matte', 0.01, 0.058, 0.176, [s * (x - 0.0005), y, z], 0x050505, 0.0048);
      b.box('rubber', 0.016, 0.024, 0.15, [s * (x + 0.03), y + 0.004, z], 0x2b2d30, 0.0075);
      for (const d of [-0.06, 0.06])
        b.box('rubber', 0.03, 0.017, 0.02, [s * (x + 0.013), y + 0.004, z + d], 0x26282b, 0);
      b.add(
        'chrome',
        cyl(0.0085, 0.0085, 0.005, 8, 0.0015),
        [s * (x + 0.002), y - 0.052, z + 0.045, 0, 0, (-s * Math.PI) / 2],
        0xb9bcc0,
      );
    }
  }
  // the filler flap on the left
  {
    const x = -side(0.97);
    b.add('matte', cyl(0.071, 0.071, 0.004, 22, 0.001), [x + 0.001, 0.97, 1.62, 0, 0, Math.PI / 2], 0x080808);
    b.add('paintC', cyl(0.066, 0.063, 0.008, 22, 0.004), [x + 0.001, 0.97, 1.62, 0, 0, Math.PI / 2], body(0, 0.97));
  }
  // ---- cabin
  const top = 1.775;
  const yb = 1.075;
  const A0 = [0.735, yb, -0.66];
  const A1 = [0.675, top, -0.33];
  const sx = (y) => lerp(0.765, 0.695, (y - yb) / (top - yb));
  const GLASS = [
    [-0.61, 0.27, -0.3],
    [0.35, 0.88, 0.35],
    [0.96, 1.8, 0.96],
  ];
  const gasket = (q) => q.forEach((a, i) => b.beam('rubber', a, q[(i + 1) % 4], 0.013, 0.018, 0x2a2c2f, 0));
  for (const s of [-1, 1]) {
    b.beam('paintC', [s * A0[0], yb - 0.02, A0[2]], [s * A1[0], top, A1[2]], 0.065, 0.075, body, 0.018);
    for (const [z, w] of [
      [0.31, 0.1],
      [0.92, 0.1],
      [1.84, 0.11],
    ])
      b.beam('matte', [s * 0.765, yb - 0.01, z], [s * 0.695, top, z - (z > 1.5 ? 0.05 : 0)], 0.05, w, BLK, 0.012);
    b.beam('matte', [s * 0.705, top - 0.015, -0.36], [s * 0.705, top - 0.015, 1.82], 0.05, 0.05, BLK, 0.012);
    b.beam('rubber', [s * 0.777, yb + 0.004, -0.66], [s * 0.777, yb + 0.004, 1.88], 0.03, 0.034, 0x141517, 0.009);
    for (const [z0, z1, t0] of GLASS)
      gasket([
        [s * (sx(yb) + 0.012), yb + 0.035, z0],
        [s * (sx(yb) + 0.012), yb + 0.035, z1],
        [s * (sx(top - 0.03) + 0.012), top - 0.045, z1],
        [s * (sx(top - 0.03) + 0.012), top - 0.045, t0],
      ]);
    for (const [z0, z1, t0] of GLASS)
      b.poly(
        'cglass',
        [
          [s * sx(yb), yb + 0.02, z0],
          [s * sx(yb), yb + 0.02, z1],
          [s * sx(top - 0.03), top - 0.03, Math.min(z1, z1)],
          [s * sx(top - 0.03), top - 0.03, t0],
        ],
        0xffffff,
        false,
      );
  }
  b.beam('paintC', [-0.74, yb, -0.665], [0.74, yb, -0.665], 0.06, 0.05, body, 0.015);
  b.beam('matte', [-0.7, top - 0.01, -0.335], [0.7, top - 0.01, -0.335], 0.07, 0.06, BLK, 0.015);
  b.poly(
    'cglass',
    [
      [-0.71, yb + 0.02, -0.655],
      [0.71, yb + 0.02, -0.655],
      [0.655, top - 0.03, -0.345],
      [-0.655, top - 0.03, -0.345],
    ],
    0xffffff,
    false,
  );
  b.beam('matte', [-0.76, yb, 1.865], [0.76, yb, 1.865], 0.05, 0.05, BLK, 0.012);
  b.poly(
    'cglass',
    [
      [-0.7, yb + 0.03, 1.885],
      [0.7, yb + 0.03, 1.885],
      [0.64, top - 0.05, 1.835],
      [-0.64, top - 0.05, 1.835],
    ],
    0xffffff,
    false,
  );
  for (const x of [-0.38, 0.3])
    b.beam('rubber', [x, yb + 0.03, -0.7], [x + 0.4, yb + 0.2, -0.625], 0.012, 0.016, 0x050505, 0);
  b.add(
    'matte',
    rbox(
      1.5,
      0.085,
      2.3,
      0.04,
      3,
      (v) => {
        if (v.y > 0) v.y += (1 - (v.x / 0.75) ** 2) * 0.022;
      },
      [6, 1, 1],
    ),
    [0, top + 0.035, 0.76],
    0x1a1c1f,
  );
  // the gutter round the roof
  for (const s of [-1, 1])
    b.beam('steel', [s * 0.757, top + 0.012, -0.36], [s * 0.757, top + 0.012, 1.88], 0.012, 0.02, 0x4a4d52, 0);
  for (const s of [-1, 1]) {
    b.beam('matte', [s * 0.76, 1.12, -0.5], [s * 0.9, 1.17, -0.5], 0.03, 0.04, BLK);
    b.box('matte', 0.1, 0.17, 0.09, [s * 0.95, 1.2, -0.5, s * 0.12], BLK, 0.03, 2);
    b.box('chrome', 0.075, 0.13, 0.006, [s * 0.95, 1.2, -0.452, s * 0.12], 0xaebac4, 0.002);
  }
  b.add(
    'rubber',
    tube(
      [
        [0.8, 0.98, -0.88],
        [0.86, 1.08, -0.82],
        [0.8, 1.3, -0.62],
        [0.755, 1.74, -0.38],
        [0.755, 1.9, -0.36],
      ],
      0.036,
      24,
      10,
    ),
    [0, 0, 0],
    BLK,
  );
  b.add('rubber', cyl(0.055, 0.045, 0.1, 14, 0.02), [0.755, 1.9, -0.37], BLK);
  // ---- inside, in one plain material: it is only ever seen through dark glass
  const inn = new Builder(kit);
  inn.box('in', 1.36, 0.2, 0.32, [0, 1.03, -0.46], 0x17181a, 0.06, 2);
  inn.box('in', 0.26, 0.13, 0.02, [0, 1.17, -0.33, 0, -0.25], 0x0a1a22, 0.01);
  inn.add('in', torus(0.165, 0.016, 28, 8), [0.36, 1.17, -0.19, 0, -0.42], 0x0c0c0d);
  inn.beam('in', [0.36, 1.05, -0.36], [0.36, 1.16, -0.2], 0.03, 0.03, 0x0c0c0d);
  inn.box('in', 1.5, 0.03, 2.52, [0, 1.084, 0.62], 0x0c0d0e, 0.004);
  for (const [x, z] of [
    [-0.36, 0.14],
    [0.36, 0.14],
    [-0.36, 0.92],
    [0.36, 0.92],
  ]) {
    inn.box('in', 0.5, 0.15, 0.5, [x, 1.05, z], 0x4d3524, 0.05, 2);
    inn.box('in', 0.48, 0.56, 0.13, [x, 1.3, z + 0.27, 0, 0.16], 0x5b3f2b, 0.05, 2);
    inn.box('in', 0.26, 0.14, 0.09, [x, 1.63, z + 0.33, 0, 0.12], 0x4d3524, 0.035, 2);
  }
  driver(inn);
  // ---- tail: spare wheel, lamps, step
  for (const s of [-1, 1]) {
    b.box('matte', 0.13, 0.29, 0.05, [s * 0.734, 0.9, 1.902], BLK, 0.018, 2);
  }
  // rear bumper: the same beam and ends, a ribbed step on top, a shackle;
  // the number plate sits on it, clear of the wheel
  ends(1.975, 1, 0.545, 0.16);
  b.box('steel', 1.2, 0.14, 0.17, [0, 0.545, 2.005], 0x3a3d42, 0.02, 2);
  b.box('rubber', 1.16, 0.012, 0.12, [0, 0.616, 2.0], 0x101113, 0.004);
  for (let i = 0; i < 5; i++) b.box('rubber', 1.1, 0.006, 0.01, [0, 0.625, 1.955 + i * 0.022], 0x2a2c2f, 0);
  b.box('matte', 1.2, 0.05, 0.13, [0, 0.455, 1.98], 0x0b0c0d, 0.012);
  hook(0.44, 0.54, 2.092, 1);
  b.box('rubber', 0.5, 0.132, 0.014, [-0.3, 0.546, 2.092], 0x0c0d0e, 0.005);
  b.add('steel', cyl(0.035, 0.03, 0.18, 12, 0.006), [-0.52, 0.4, 1.92, 0, Math.PI / 2], 0x8d9196);
  b.box('matte', 0.05, 0.05, 0.03, [-0.62, 0.99, 1.915], BLK, 0.01);
  b.add('steel', cyl(0.1, 0.1, 0.12, 16, 0.01), [0.18, 0.99, 1.88, 0, Math.PI / 2], 0x1a1b1e);
  // ---- roof rack and what's on it
  const ry = 1.965;
  for (const s of [-1, 1]) {
    b.beam('steel', [s * 0.64, ry, -0.24], [s * 0.64, ry, 1.72], 0.035, 0.035, 0x17181b, 0.012);
    b.beam('steel', [s * 0.64, ry + 0.13, -0.22], [s * 0.64, ry + 0.13, 1.72], 0.022, 0.022, 0x17181b, 0.008);
    for (const z of [-0.18, 0.44, 1.06, 1.68]) {
      b.beam('steel', [s * 0.64, 1.83, z], [s * 0.64, ry + 0.13, z], 0.026, 0.026, 0x17181b, 0.008);
    }
  }
  for (let i = 0; i < 9; i++)
    b.beam('steel', [-0.64, ry, -0.22 + i * 0.24], [0.64, ry, -0.22 + i * 0.24], 0.028, 0.018, 0x1d1e21, 0.006);
  for (const z of [-0.24, 1.72])
    b.beam('steel', [-0.64, ry + 0.13, z], [0.64, ry + 0.13, z], 0.022, 0.022, 0x17181b, 0.008);
  b.box('gloss', 1.06, 0.075, 0.07, [0, ry + 0.02, -0.33], 0x0a0a0b, 0.02);
  b.box('planks', 0.62, 0.3, 0.44, [-0.28, ry + 0.17, 0.12, 0.03], 0xe2b98a, 0.012);
  for (const x of [-0.24, 0.24]) b.box('grey', 0.05, 0.31, 0.46, [-0.28 + x, ry + 0.17, 0.12, 0.03], 0x9a7753, 0.008);
  b.box('paint', 0.52, 0.25, 0.62, [0.33, ry + 0.145, 0.24, -0.04], 0x0f5e59, 0.04, 2);
  for (const z of [0.05, 0.42]) b.box('matte', 0.53, 0.255, 0.035, [0.33, ry + 0.147, z, -0.04], 0x0a0a0a, 0.02);
  b.add(
    'matte',
    turn(
      [
        [0, -0.52],
        [0.12, -0.51],
        [0.165, -0.46],
        [0.172, 0],
        [0.165, 0.46],
        [0.12, 0.51],
        [0, 0.52],
      ],
      20,
    ),
    [0.0, ry + 0.19, 0.93, 0, 0, Math.PI / 2],
    0x7a2418,
  );
  for (const x of [-0.26, 0.26]) b.add('matte', torus(0.175, 0.01, 20, 6), [x, ry + 0.19, 0.93, Math.PI / 2], 0x111111);
  b.add(
    'matte',
    turn(
      [
        [0, -0.44],
        [0.115, -0.43],
        [0.13, -0.4],
        [0.13, 0.4],
        [0.115, 0.43],
        [0, 0.44],
      ],
      18,
    ),
    [0.02, ry + 0.15, 1.26, 0, 0, Math.PI / 2],
    0x3f6a86,
  );
  for (const x of [-0.25, 0.27])
    b.add('matte', torus(0.133, 0.012, 18, 6), [x, ry + 0.15, 1.26, Math.PI / 2], 0x23292e);
  for (const x of [-0.36, -0.12]) {
    b.box('paint', 0.17, 0.33, 0.13, [x, ry + 0.19, 1.54], 0x8f1512, 0.03, 2);
    b.box('matte', 0.05, 0.04, 0.05, [x + 0.03, ry + 0.37, 1.54], 0x111111, 0.01);
  }
  b.box('matte', 0.44, 0.22, 0.3, [0.32, ry + 0.13, 1.54, 0.05], 0x5a5b48, 0.06, 2);
  b.add('steel', cyl(0.007, 0.004, 1.15, 6, 0.001), [0.7, 1.8, 1.76], 0x222222);
  const shell = b.build(body0, { from: 0, to: 1 });
  const seat = cockpit(
    kit,
    body0,
    [inn.build(body0, { from: 0, to: 1, mats: { in: kit.M.matte } }).in, shell.cglass],
    [
      [shell.matte, (x, y, z) => y > 1.6 || (y > 1.085 && z > -0.42 && Math.abs(x) < 0.79)],
      [shell.paintC, (x, y, z) => (y > 1.105 && z > -0.72) || (y > 0.9 && z > -0.5 && z < 1.3 && Math.abs(x) < 0.84)],
      [shell.rubber, (x, y) => Math.abs(x) > 0.7 && y > 1.02],
    ],
  );
  // ---- lights and plates
  const g = new Builder(kit);
  const head = kit.glow(5.5);
  const tail = kit.glow(1);
  const bar = kit.glow(4);
  const turnM = kit.glow(0.2);
  for (const s of [-1, 1]) {
    g.add('head', cyl(0.052, 0.046, 0.014, 24, 0.005), [s * 0.455, 0.905, -1.984, 0, -Math.PI / 2], [1, 0.95, 0.86]);
    g.add('head', torus(0.104, 0.006, 36, 6), [s * 0.455, 0.905, -1.988], [0.9, 0.95, 1]);
    g.box('tail', 0.094, 0.1, 0.02, [s * 0.734, 0.955, 1.928], [1, 0.03, 0.012], 0.01);
    g.box('tail', 0.094, 0.045, 0.02, [s * 0.734, 0.845, 1.928], [1, 0.22, 0.01], 0.01);
  }
  for (const s of [-1, 1]) {
    g.add('head', cyl(0.031, 0.029, 0.005, 18, 0.001), [s * 0.5, 0.567, -2.124, 0, -Math.PI / 2], [0.62, 0.56, 0.42]);
    g.box('tail', 0.09, 0.03, 0.008, [s * 0.655, 0.56, 2.0925, s * 0.08], [0.45, 0.012, 0.006], 0);
  }
  g.box('tail', 0.4, 0.022, 0.012, [0, top + 0.03, 1.915], [1, 0.03, 0.012], 0.004);
  for (let i = 0; i < 8; i++)
    g.box('bar', 0.108, 0.048, 0.012, [(i - 3.5) * 0.125, ry + 0.02, -0.368], [1, 0.94, 0.84], 0.004);
  g.build(body0, { shadow: false, mats: { head, tail, bar } });
  const plate = (w, h) =>
    canvasTex(w, h, (c) => {
      c.fillStyle = '#f4f3ee';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#111';
      c.lineWidth = 5;
      c.strokeRect(7, 7, w - 14, h - 14);
      c.fillStyle = '#0a0a0a';
      c.textAlign = 'center';
      c.font = `800 ${h * 0.6}px ${FONT}`;
      c.fillText('RJ20 UG 2026', w / 2, h * 0.54, w - 56);
    });
  const pr = panel(kit, 0.47, 0.105, plate(560, 125), { retro: 0.5 });
  pr.position.set(-0.3, 0.546, 2.1005);
  body0.add(pr);
  const pf = panel(kit, 0.42, 0.092, plate(560, 122), { retro: 0.4 });
  pf.position.set(0, 0.565, -2.1285);
  pf.rotation.y = Math.PI;
  body0.add(pf);
  // spare wheel under a printed cover
  const sp = new Builder(kit);
  sp.add(
    'rubber',
    turn(
      [
        [0, -0.13],
        [0.33, -0.13],
        [0.385, -0.09],
        [0.395, 0],
        [0.385, 0.09],
        [0.35, 0.125],
        [0, 0.13],
      ],
      40,
      { crease: 45 },
    ),
    [0.18, 0.99, 2.05, 0, Math.PI / 2],
    0x131416,
  );
  sp.build(body0, { from: 0, to: 1 });
  const cover = canvasTex(768, 768, (c) => {
    c.clearRect(0, 0, 768, 768);
    c.fillStyle = '#17181b';
    c.beginPath();
    c.arc(384, 384, 378, 0, 7);
    c.fill();
    c.lineWidth = 14;
    c.strokeStyle = '#f2a516';
    c.beginPath();
    c.arc(384, 384, 352, 0, 7);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.arc(384, 384, 248, 0, 7);
    c.stroke();
    // the words follow the ring: feet on a circle, the lower ones read from left to right as well
    const word = (s, r, h, gap, up) => {
      c.font = `800 ${h}px ${FONT}`;
      c.textAlign = 'center';
      c.textBaseline = 'alphabetic';
      const w = [...s].map((q) => c.measureText(q).width + gap);
      let a = -w.reduce((x, y) => x + y, 0) / 2 / r;
      [...s].forEach((q, i) => {
        a += w[i] / 2 / r;
        c.save();
        c.translate(384, 384);
        c.rotate(up ? a : -a);
        c.fillText(q, 0, up ? -r + h * 0.36 : r + h * 0.36);
        c.restore();
        a += w[i] / 2 / r;
      });
    };
    c.fillStyle = '#fff';
    word('GO DEEP FIRST', 298, 74, 9, false);
    c.fillStyle = '#f2a516';
    word('MUSAFIR', 298, 56, 22, true);
    const N = [
      [384, 212],
      [292, 344],
      [476, 344],
      [234, 476],
      [350, 476],
      [476, 476],
    ];
    const E = [
      [0, 1],
      [0, 2],
      [1, 3],
      [1, 4],
      [2, 5],
    ];
    c.lineWidth = 15;
    c.strokeStyle = '#fff';
    for (const [a, d] of E) {
      c.beginPath();
      c.moveTo(...N[a]);
      c.lineTo(...N[d]);
      c.stroke();
    }
    N.forEach((n, i) => {
      c.fillStyle = i < 4 && i !== 2 ? '#f2a516' : '#17181b';
      c.beginPath();
      c.arc(...n, 34, 0, 7);
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 12;
      c.stroke();
    });
  });
  const cv = panel(kit, 0.7, 0.7, cover, { rough: 0.5, retro: 0.14, transparent: true });
  cv.position.set(0.18, 0.99, 2.182);
  body0.add(cv);
  // pennant on the aerial
  const fl = { value: 1 };
  const fg = new THREE.PlaneGeometry(0.42, 0.24, 14, 1);
  fg.translate(0.21, 0, 0);
  {
    const p = fg.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 - (p.getX(i) / 0.42) * 0.92));
  }
  const flag = new THREE.Mesh(
    fg,
    std(
      { color: 0xd8232a, roughness: 0.8, side: THREE.DoubleSide },
      {
        key: 'flag',
        uniforms: { uFl: fl },
        vert: [
          ['#include <common>', '#include <common>\nuniform float uTime, uFl;'],
          [
            '#include <begin_vertex>',
            /* glsl */ `
              #include <begin_vertex>
              float k_ = position.x / .42;
              transformed.z += sin( position.x * 17. - uTime * 15. ) * .045 * k_ * uFl;
              transformed.y -= k_ * k_ * .10 * ( 1.3 - uFl );
            `,
          ],
        ],
      },
    ),
  );
  flag.position.set(0.7, 2.82, 1.76);
  body0.add(flag);

  // spokes and tread blocks give way to their own blur between walking pace and 12 m/s
  const fade = (o, soft) =>
    Object.assign(kit.surf('flat', 1, o), soft ? { transparent: true, depthWrite: false } : { alphaHash: true });
  const wm = { spoke: fade({ rough: 0.34, metal: 1 }), lug: fade({ rough: 0.82 }) };
  const wg = new THREE.Group();
  const wp = wheel(kit).build(wg, { shadow: false, mats: wm });
  const tread = new Builder(kit);
  tread.push(0, 0, 0, 0, 0, Math.PI / 2);
  tread.add(
    'band',
    turn(
      [
        [0.33, -0.128],
        [0.35, -0.1415],
        [0.386, -0.1415],
        [0.399, -0.122],
        [0.4025, -0.092],
        [0.3985, -0.09],
        [0.3985, -0.088],
        [0.4045, -0.086],
        [0.4055, -0.01],
        [0.4, -0.006],
        [0.4, 0.006],
        [0.4055, 0.01],
        [0.4045, 0.086],
        [0.3985, 0.088],
        [0.3985, 0.09],
        [0.4025, 0.092],
        [0.399, 0.122],
        [0.386, 0.1415],
        [0.35, 0.1415],
        [0.33, 0.128],
      ],
      56,
      { crease: 50 },
    ),
    [0, 0, 0],
    (x, y, z) => lin(Math.hypot(x, z) < 0.401 && Math.abs(y) < 0.1 ? 0x121212 : 0x2a2927),
  );
  const band = tread.build(new THREE.Group(), { shadow: false, mats: { band: fade({ rough: 0.9 }) } }).band;
  const spin = blurs(
    { value: 0 },
    [wm.spoke, wm.lug],
    [
      [smear(wp.spoke.geometry, 0.03, 0.224), fade({ rough: 0.42, metal: 1 }, true)],
      [band.geometry, band.material],
    ],
  );
  return {
    name: 'Musafir 4x4',
    body: body0,
    wheel: wg,
    wheels: [
      [-TR, -AX],
      [TR, -AX],
      [-TR, AX],
      [TR, AX],
    ],
    R: 0.4,
    head: [head.userData.k, 0.55, 6],
    tail: [tail.userData.k, 0.12, 1.1, 3],
    extra: [[bar.userData.k, 0.12, 3.2]],
    beams: [
      [-0.455, 0.905, -1.98],
      [0.455, 0.905, -1.98],
    ],
    exhausts: [[-0.52, 0.4, 2.02, 0, 0, 1]],
    get seat() {
      return seat.seat();
    },
    hood: [0, 1.52, -0.95],
    chase: [6.9, 2.05, 1.1],
    tune: {
      top: 30,
      accel: 8.2,
      offTop: 19,
      offAccel: 6.6,
      turn: 0.6,
      corner: 12,
      roll: 0.0105,
      pitch: 0.0075,
      stiff: 150,
      damp: 11,
      slide: 0.05,
    },
    hang: spin.hang,
    tick(dt, car) {
      if (car.m?.body === body0) {
        spin(car);
        seat.tick(dt, car);
      }
      fl.value = clamp(0.35 + Math.abs(car.v) / 16, 0, 1.25);
      flag.rotation.y = -Math.PI / 2 - (Math.abs(car.v) > 1.5 ? 0 : 0.5);
    },
  };
}
