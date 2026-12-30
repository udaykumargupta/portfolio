// The skill tree: an old tree hung with paper and brass lanterns, one for every skill.
import * as THREE from 'three';
import { U, COMMON, std } from '../../gfx/shared.js';
import { Builder, V, rbox, ext, turn, cyl, ball, torus, tube, canvasTex, FONT } from '../kit.js';
import { rand, clamp, lerp, smooth, spline } from './lib.js';
import { folk } from '../people.js';

// a phone held upright: low and wide enough for the people on the bench above the card
const tall = () => innerWidth < innerHeight;
// a short phone, or one with browser bars: the card leaves only a strip, which needs a wider lens
const short = () => tall() && innerHeight < 700;
export const shot = {
  pos: [-3.4, 1.75, 21.0],
  hour: 20,
  get look() {
    return [0.1, short() ? 5.4 : tall() ? 5.6 : 6.3, 0];
  },
  get fov() {
    return short() ? 68 : tall() ? 60 : 48;
  },
};
export const plan = {
  clear: [[0, 0, 17, 5]],
  ground: [
    { x: 0, z: 0, r: 15, kind: 'lawn', soft: 2 },
    { x: 0, z: 0, r: 5.6, kind: 'cobble', soft: 1.4 },
  ],
};

// shape: 0 ribbed globe, 1 tapered, 2 drum, 3 square house, 4 bud. One shape per family of skills.
const FAMILY = [
  [0, [1.0, 0.72, 0.38], ['Java', 'Go', 'Python', 'C/C++', 'SQL', 'JavaScript']],
  [
    1,
    [1.0, 0.64, 0.32],
    ['Spring Boot', 'Spring Security', 'Spring Data JPA', 'Hibernate', 'REST APIs', 'Microservices'],
  ],
  [2, [1.0, 0.72, 0.42], ['PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Redis Streams', 'NATS', 'etcd']],
  [3, [1.0, 0.78, 0.48], ['AWS EC2', 'Docker', 'Grafana', 'Git', 'GitHub', 'Postman']],
  [4, [0.92, 0.5, 0.3], ['React.js', 'Redux', 'HTML', 'CSS', 'Tailwind CSS']],
  [0, [1.0, 0.76, 0.46], ['System design', 'OOP', 'DBMS', 'Data structures']],
];
// The daily tools: the largest, in front, and the last to light up, in this order.
const FIRST = ['NATS', 'Redis Streams', 'Redis', 'PostgreSQL', 'Microservices', 'Spring Boot', 'Python', 'Java', 'Go'];
// Where each one hangs: size, point of the scanned wood its rope is tied to, length of the rope. Chosen from the
// reading camera, so that no daily tool is behind leaves or another lantern, or under the card or the call stack. A new
// tree or camera needs new places.
const ROPES = {
  Java: [1.3, 8264, 3.97],
  Go: [1.3, 11170, 1.48],
  Python: [1.3, 6872, 3.05],
  'C/C++': [0.84, 9772, 2.61],
  SQL: [0.84, 9494, 5.95],
  JavaScript: [0.84, 9192, 1.67],
  'Spring Boot': [1.52, 1551, 5.0],
  'Spring Security': [1.0, 9880, 4.92],
  'Spring Data JPA': [1.0, 7577, 1.56],
  Hibernate: [0.98, 9887, 1.38],
  'REST APIs': [0.98, 2379, 6.73],
  Microservices: [1.6, 7514, 5.71],
  PostgreSQL: [1.52, 9985, 3.03],
  MySQL: [0.92, 10056, 1.61],
  MongoDB: [0.94, 10290, 1.72],
  Redis: [1.44, 1230, 7.42],
  'Redis Streams': [1.52, 8199, 2.0],
  NATS: [1.44, 8946, 4.43],
  etcd: [0.9, 8796, 2.4],
  'AWS EC2': [0.9, 11034, 2.15],
  Docker: [0.9, 9250, 4.37],
  Grafana: [0.9, 7530, 1.24],
  Git: [0.82, 2479, 2.07],
  GitHub: [0.86, 10102, 1.21],
  Postman: [0.86, 10595, 5.25],
  'React.js': [0.84, 9520, 1.67],
  Redux: [0.82, 8314, 1.32],
  HTML: [0.8, 9287, 1.75],
  CSS: [0.8, 2843, 4.4],
  'Tailwind CSS': [0.84, 7335, 2.15],
  'System design': [0.98, 9855, 5.85],
  OOP: [0.92, 9378, 4.93],
  DBMS: [0.92, 7333, 6.05],
  'Data structures': [0.98, 10098, 3.85],
};
// long words in two lines, twice as large
const LINES = { PostgreSQL: ['Postgre', 'SQL'], Microservices: ['Micro-', 'services'] };
const S = 4.1;
const SEED = 0.37;
const BRASS = 0xc08a3c;
const DARK = 0x3a2416;
const TAU = Math.PI * 2;
const RUN = 5.2;

/** Three names share one cell of the sheet, one per colour channel. Soft edges, sharpened again in the shader. */
function nameSheet(names) {
  const t = canvasTex(1024, 1024, (k, w) => {
    k.fillStyle = '#000';
    k.fillRect(0, 0, w, w);
    k.globalCompositeOperation = 'lighter';
    k.textAlign = 'center';
    k.filter = 'blur(1.6px)';
    const cw = 1024 / 3;
    const ch = 256;
    names.forEach((n, i) => {
      const c = Math.floor(i / 12);
      const x = ((i % 3) + 0.5) * cw;
      const y = (Math.floor((i % 12) / 3) + 0.5) * ch;
      const words = n.split(' ');
      const lines = LINES[n] || (words.length > 2 ? [words[0], words.slice(1).join(' ')] : words);
      let px = 150;
      const fit = () => {
        k.font = `800 ${px}px ${FONT}`;
        return Math.max(...lines.map((l) => k.measureText(l).width)) < cw * 0.9 && px * lines.length * 0.98 < ch * 0.9;
      };
      while (!fit()) px -= 3;
      k.fillStyle = ['#f00', '#0f0', '#00f'][c];
      lines.forEach((l, j) => k.fillText(l, x, y + (j - (lines.length - 1) / 2) * px * 0.96 + px * 0.06));
    });
  });
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// ----------- lantern bodies: paper with uv (u counts the faces that carry a name, v 0…1 over the paper), and the frame

const paperOf = {
  0: () => {
    const n = 9;
    const p = [];
    for (let i = 0; i <= n * 3; i++) {
      const t = i / (n * 3);
      const a = lerp(0.3, Math.PI - 0.3, t);
      const rib = Math.abs(Math.sin(t * n * Math.PI));
      p.push([Math.sin(a) * 0.6 * (0.965 + 0.035 * rib), -Math.cos(a) * 0.5]);
    }
    return {
      g: turn(p, 30, { crease: 60 }),
      y0: -0.48,
      y1: 0.48,
      rep: 3,
      rib: (y) => ((Math.acos(clamp(-y / 0.5, -1, 1)) - 0.3) / (Math.PI - 0.6)) * n,
    };
  },
  1: () => prism(4, 0.7, 0.52, 0.58, -0.44, 0.44, 4),
  2: () => {
    const n = 9;
    const p = [];
    for (let i = 0; i <= n * 2; i++) {
      const t = i / (n * 2);
      const rib = Math.abs(Math.sin(t * n * Math.PI));
      p.push([0.47 * (0.965 + 0.035 * rib) * (0.9 + 0.1 * Math.sin(t * Math.PI) ** 0.5), lerp(-0.56, 0.56, t)]);
    }
    return { g: turn(p, 28, { crease: 60 }), y0: -0.56, y1: 0.56, rep: 2.5, rib: (y) => ((y + 0.56) / 1.12) * n };
  },
  3: () => prism(4, 0.64, 0.64, 0.58, -0.46, 0.46, 4),
  4: () => {
    const p = spline(
      [
        [0.17, -0.56],
        [0.36, -0.46],
        [0.54, -0.2],
        [0.56, 0.06],
        [0.44, 0.32],
        [0.27, 0.5],
        [0.17, 0.6],
      ],
      3,
    );
    const g = turn(p, 48, { crease: 60 });
    const q = g.attributes.position;
    for (let i = 0; i < q.count; i++) {
      const a = Math.atan2(q.getZ(i), q.getX(i));
      const k = 1 - 0.055 * (1 - Math.abs(Math.sin(a * 6))) ** 3;
      q.setX(i, q.getX(i) * k);
      q.setZ(i, q.getZ(i) * k);
    }
    return { g, y0: -0.56, y1: 0.6, rep: 3 };
  },
};
/** Straight-sided paper box with n faces; rep of them carry the name. */
function prism(n, r0, r1, rm, y0, y1, rep) {
  const P = [];
  const N = [];
  const T = [];
  const I = [];
  const sub = 4;
  const R = (t) => lerp(r0, r1, t) * 1 + (rm - (r0 + r1) / 2) * Math.sin(t * Math.PI) * 0;
  for (let f = 0; f < n; f++) {
    const a0 = ((f - 0.5) / n) * TAU;
    const a1 = ((f + 0.5) / n) * TAU;
    const am = (a0 + a1) / 2;
    const base = P.length / 3;
    for (let j = 0; j <= sub; j++)
      for (let i = 0; i <= sub; i++) {
        const t = j / sub;
        const s = i / sub;
        const r = R(t);
        const dent = -0.022 * Math.sin(s * Math.PI) * Math.sin(t * Math.PI);
        P.push(
          lerp(Math.cos(a0), Math.cos(a1), s) * r + Math.cos(am) * dent,
          lerp(y0, y1, t),
          lerp(Math.sin(a0), Math.sin(a1), s) * r + Math.sin(am) * dent,
        );
        const slope = ((r0 - r1) / (y1 - y0)) * Math.cos(Math.PI / n);
        const nx = Math.cos(am) - Math.sin(am) * (s - 0.5) * -0.12;
        const nz = Math.sin(am) + Math.cos(am) * (s - 0.5) * -0.12;
        const l = Math.hypot(nx, slope, nz);
        N.push(nx / l, slope / l, nz / l);
        T.push(rep === n ? f + s : f % 2 ? -9 : f / 2 + s, t);
      }
    for (let j = 0; j < sub; j++)
      for (let i = 0; i < sub; i++) {
        const q = base + j * (sub + 1) + i;
        I.push(q, q + sub + 1, q + 1, q + 1, q + sub + 1, q + sub + 2);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
  g.setIndex(I);
  return { g, y0, y1, rep, flat: true };
}
const ring = (r0, r1, h) =>
  turn(
    [
      [r0, 0],
      [r1, 0],
      [r1 + 0.012, h * 0.3],
      [r1 + 0.012, h * 0.7],
      [r1, h],
      [r0, h],
      [r0, 0],
    ],
    28,
  );
const hook = () => torus(0.055, 0.012, 12, 5);
/** Frame, caps and tassel, body centred on y = 0. Returns the height of the hanging ring. */
function frame(b, kind, silk) {
  const tassel = (y) => {
    b.add('metal', ball(0.032, 8, 6), [0, y - 0.05, 0], BRASS);
    b.add('metal', cyl(0.01, 0.01, 0.08, 6, 0.001), [0, y - 0.06, 0], BRASS);
    b.add(
      'matte',
      turn(
        [
          [0.001, 0],
          [0.05, 0.005],
          [0.042, 0.16],
          [0.03, 0.24],
          [0.012, 0.27],
          [0.001, 0.275],
        ],
        9,
      ),
      [0, y - 0.345, 0],
      silk,
    );
    b.add('metal', torus(0.031, 0.008, 10, 4), [0, y - 0.115, 0, 0, Math.PI / 2], BRASS);
  };
  if (kind === 0) {
    b.add('metal', ring(0.12, 0.185, 0.05), [0, -0.52, 0], BRASS);
    b.add(
      'metal',
      turn(
        [
          [0.19, 0],
          [0.2, 0.02],
          [0.19, 0.05],
          [0.1, 0.09],
          [0.04, 0.12],
          [0.02, 0.16],
          [0, 0.165],
        ],
        24,
      ),
      [0, 0.47, 0],
      BRASS,
    );
    b.add('metal', hook(), [0, 0.68, 0], BRASS);
    tassel(-0.5);
    return 0.73;
  }
  if (kind === 2) {
    b.add('metal', ring(0.34, 0.445, 0.06), [0, -0.61, 0], BRASS);
    b.add(
      'metal',
      turn(
        [
          [0.4, 0],
          [0.455, 0.0],
          [0.465, 0.03],
          [0.45, 0.06],
          [0.24, 0.15],
          [0.07, 0.2],
          [0.03, 0.26],
          [0, 0.265],
        ],
        28,
      ),
      [0, 0.55, 0],
      BRASS,
    );
    b.add('metal', hook(), [0, 0.86, 0], BRASS);
    tassel(-0.59);
    return 0.91;
  }
  if (kind === 4) {
    b.add(
      'metal',
      turn(
        [
          [0.001, -0.1],
          [0.05, -0.085],
          [0.11, -0.03],
          [0.18, 0.0],
          [0.19, 0.03],
          [0.15, 0.04],
        ],
        20,
      ),
      [0, -0.575, 0],
      BRASS,
    );
    b.add(
      'metal',
      turn(
        [
          [0.18, 0],
          [0.19, 0.02],
          [0.17, 0.05],
          [0.07, 0.09],
          [0.035, 0.16],
          [0, 0.17],
        ],
        20,
      ),
      [0, 0.585, 0],
      BRASS,
    );
    b.add('metal', hook(), [0, 0.8, 0], BRASS);
    for (let i = 0; i < 6; i++) {
      b.push(0, 0, 0, (i / 6) * TAU);
      b.add(
        'metal',
        ext(
          spline(
            [
              [0, 0],
              [0.09, 0.1],
              [0.05, 0.22],
              [0, 0.3],
              [-0.05, 0.22],
              [-0.09, 0.1],
              [0, 0],
            ],
            3,
          ).slice(0, -1),
          0.012,
          0.003,
        ),
        [0, -0.59, 0.2, 0, 0.72],
        BRASS,
      );
      b.pop();
    }
    tassel(-0.66);
    return 0.85;
  }
  // the two box shapes: posts, rails and a little roof
  const n = 4;
  const r0 = kind === 1 ? 0.7 : 0.64;
  const r1 = kind === 1 ? 0.52 : 0.64;
  const h = kind === 1 ? 0.44 : 0.46;
  const m = kind === 1 ? 'metal' : 'planksV';
  const c = kind === 1 ? BRASS : [1.25, 0.72, 0.42];
  const w = kind === 1 ? 0.028 : 0.05;
  const at = (r, y, i) => {
    const a = ((i + 0.5) / n) * TAU;
    return [Math.cos(a) * r, y, Math.sin(a) * r];
  };
  for (let i = 0; i < n; i++) {
    b.beam(m, at(r0 + 0.012, -h - 0.05, i), at(r1 + 0.012, h + 0.03, i), w, w, c, 0.006);
    b.beam(m, at(r0 + 0.012, -h, i), at(r0 + 0.012, -h, i + 1), w * 1.2, w, c, 0.006);
    b.beam(m, at(r1 + 0.012, h, i), at(r1 + 0.012, h, i + 1), w * 1.2, w, c, 0.006);
    if (kind === 3) {
      const p = at(r0 + 0.004, 0, i);
      const q = at(r0 + 0.004, 0, i + 1);
      for (const y of [-0.34, 0.34]) b.beam(m, [p[0], y, p[2]], [q[0], y, q[2]], 0.018, 0.022, c, 0.003);
      for (const s of [0.12, 0.88])
        b.beam(
          m,
          [lerp(p[0], q[0], s), -h, lerp(p[2], q[2], s)],
          [lerp(p[0], q[0], s), h, lerp(p[2], q[2], s)],
          0.018,
          0.022,
          c,
          0.003,
        );
    }
  }
  {
    const R = r1 * 1.22;
    const pr = [
      [R, 0],
      [R * 1.02, 0.022],
      [R * 0.7, 0.1],
      [R * 0.36, 0.2],
      [R * 0.13, 0.3],
      [0.03, 0.36],
      [0, 0.365],
    ];
    b.add('metal', turn(pr, n, { crease: 40 }), [0, h + 0.03, 0, (-0.5 / n) * TAU], kind === 1 ? BRASS : 0x7d6a4c);
    b.add(
      'metal',
      turn(
        [
          [0, 0],
          [R * 0.98, 0.0],
          [R, 0.01],
        ],
        n,
      ),
      [0, h + 0.02, 0, (-0.5 / n) * TAU],
      BRASS,
    );
    b.add('metal', hook(), [0, h + 0.44, 0], BRASS);
  }
  b.add(
    m,
    turn(
      [
        [0.13, 0],
        [r0 * 0.99, 0],
        [r0 * 0.99, 0.02],
        [0.13, 0.02],
        [0.13, 0],
      ],
      4,
    ),
    [0, -h - 0.035, 0, -Math.PI / 4],
    c,
  );
  b.beam('metal', [-0.14, -h - 0.02, 0], [0.14, -h - 0.02, 0], 0.03, 0.012, BRASS, 0.004);
  tassel(-h - 0.02);
  if (kind === 1)
    for (let i = 0; i < 4; i++) {
      const p = at(r0 + 0.012, -h - 0.05, i);
      b.add('metal', ball(0.026, 8, 6), p, BRASS);
    }
  return h + 0.49;
}

// The branch a rope is tied to moves exactly like the tree does (same wind, see trees.js); below it the lantern swings
// and turns a little.
const HANG = /* glsl */ `
  attribute vec4 aA;
  attribute vec4 aB;
  uniform vec3 uBase;
  uniform float uTH, uLit;
  vec3 hang( vec3 p, out float tw ) {
    float t = uTime, h = aA.w, gust = textureLod( uNoise, uBase.xz * .0040 - uWind.xy * uWind.w * .0040, 0. ).r,
        str = uWind.z * ( .30 + 1.5 * smoothstep( .3, .75, gust ) ), len = max( aA.y - p.y, 0. );
    p.xz += ( uWind.xy * h * h * str * ( .55 + .45 * sin( t * 1.05 + ${(SEED * 6.28).toFixed(4)} + uBase.x * .06 ) ) * uTH * .020
        + vec2( -uWind.y, uWind.x ) * h * h * str * sin( t * .83 + ${(SEED * 11).toFixed(4)} ) * uTH * .006 ) * ${S.toFixed(2)};
    float w = 1.9 / sqrt( aB.w );
    vec2 sw = uWind.xy * ( .020 * str + .022 * str * sin( t * w + aB.x * 6.28 ) ) + vec2( -uWind.y, uWind.x ) * .020
        * str * sin( t * w * .87 + aB.x * 17. );
    float a = max( uLit - aB.z * ${(RUN / 1.1).toFixed(3)}, 0. ), k = exp( -a * .8 ) * sin( a * 3.2 );
    p.xz += ( sw + ( aB.x < .5 ? 1. : -1. ) * .045 * k * vec2( -uWind.y, uWind.x ) ) * len;
    tw = sin( t * .37 + aB.x * 40. ) * .07 + .34 * k * ( .6 - aB.x );
    return p;
  }
  vec2 rot2( vec2 v, float a ) {
    float c = cos( a ), s = sin( a );
    return vec2( c * v.x - s * v.y, s * v.x + c * v.y );
  }
`;

export function build(W, g) {
  const kit = W.kit;
  const R = rand(11);
  const F = W.at.F;
  const T = W.forest.kinds.find((k) => k.n === 'hero');
  const wood = T.T.wood;
  const base = g.position.clone();
  base.y = W.terrain.height(F.x, -F.n) - 0.15;
  // added directly, because the lanterns must know the seed of its sway
  W.forest.add('hero', base.x, base.y, base.z, S, 0, 0.42, SEED);
  // everything in the tree is built in the tree's own axes, which are the world's
  const G = new THREE.Group();
  G.rotation.y = -g.rotation.y;
  G.position.y = -0.15;
  g.add(G);
  G.updateMatrixWorld(true);
  const c0 = Math.cos(g.rotation.y);
  const s0 = Math.sin(g.rotation.y);
  const toG = (x, z) => [x * c0 + z * s0, -x * s0 + z * c0];
  const fromG = (x, z) => [x * c0 - z * s0, x * s0 + z * c0];
  // ---- every rope is tied to a point of the scanned wood
  const wp = wood.attributes.position;
  const ww = wood.attributes.wind;
  const { lo, s: sz } = wood.userData;
  const cam = toG(shot.pos[0], shot.pos[2]);
  const items = FAMILY.flatMap(([kind, tint, names]) => names.map((name) => ({ kind, tint, name })));
  const set = items.map((o, i) => {
    const [size, v, len] = ROPES[o.name];
    const first = FIRST.indexOf(o.name);
    const t = [
      (lo[0] + wp.getX(v) * sz[0]) * S,
      (lo[1] + wp.getY(v) * sz[1]) * S,
      (lo[2] + wp.getZ(v) * sz[2]) * S,
      ww.getX(v),
    ];
    return { ...o, i, size, first, t, len, p: [t[0], t[1] - len, t[2]] };
  });
  // ---- build them
  const b = new Builder(kit);
  const names = items.map((o) => o.name);
  const pp = { p: [], n: [], uv: [], a: [], b: [], c: [], f: [], i: [] };
  const span = [];
  const maxD = Math.max(...set.map((o) => Math.hypot(...o.p.filter((_, i) => i !== 1))));
  const geo = {};
  const silks = [0x9c2f1c, 0xb8641c, 0x7a1f2a, 0x2f5a4a];
  let vk = 0;
  for (const o of set) {
    const [x, y, z] = o.p;
    const s = o.size * (0.98 + 0.04 * R());
    const dir = Math.atan2(cam[1] - z, cam[0] - x);
    const P = (geo[o.kind] ||= paperOf[o.kind]());
    const ph = R();
    o.s = s;
    o.ph = ph;
    o.delay =
      o.first < 0
        ? clamp((Math.hypot(x, z) / maxD - 0.35) * 0.62 + ((y - 3) / 9) * 0.1 + R() * 0.05)
        : 0.56 + (0.4 * o.first) / (FIRST.length - 1);
    o.tint = o.tint.map((v, i) => v * (o.first < 0 ? [0.88, 0.8, 0.7][i] : 1.06));
    const yaw = P.flat ? -dir : -(dir - (0.5 / P.rep) * TAU);
    const before = new Map([...b.parts].map(([k, L]) => [k, L.k]));
    b.push(x, y, z, yaw, 0, 0, s);
    const top = frame(b, o.kind, silks[o.i % 4]);
    b.pop();
    // rope with a bound loop at the lantern and three turns round the branch
    b.add('matte', cyl(0.017, 0.017, o.len - top * s + 0.05, 7, 0.002), [x, y + top * s, z], 0x8d7349);
    for (let k = 0; k < 4; k++)
      b.add('matte', torus(0.034, 0.013, 8, 4), [x, y + top * s + 0.05 + k * 0.022, z, 0, Math.PI / 2], 0x9a8053);
    for (let k = 0; k < 3; k++)
      b.add('matte', torus(0.062, 0.017, 10, 4), [x, o.t[1] - 0.01, z + (k - 1) * 0.032, k * 0.16, 0.1 * k], 0x9a8053);
    for (const [k, L] of b.parts) span.push([k, before.get(k) || 0, L.k, o]);
    const A = P.g.attributes;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const n = A.position.count;
    for (let i = 0; i < n; i++) {
      const px = A.position.getX(i) * s;
      const py = A.position.getY(i) * s;
      const pz = A.position.getZ(i) * s;
      const nx = A.normal.getX(i);
      const nz = A.normal.getZ(i);
      pp.p.push(x + px * cs + pz * sn, y + py, z - px * sn + pz * cs);
      pp.n.push(nx * cs + nz * sn, A.normal.getY(i), -nx * sn + nz * cs);
      const u = P.flat ? A.uv.getX(i) : A.uv.getX(i) * P.rep;
      pp.uv.push(u, (A.position.getY(i) - P.y0) / (P.y1 - P.y0), P.rib ? P.rib(A.position.getY(i)) : 0.5);
      pp.a.push(o.t[0], o.t[1], o.t[2], o.t[3]);
      pp.b.push(ph, o.i, o.delay, o.len);
      pp.c.push(...o.tint);
      pp.f.push(x, y, z, s * (o.kind === 0 ? 0.6 : 0.52));
    }
    const ix = P.g.index.array;
    for (let i = 0; i < ix.length; i++) pp.i.push(ix[i] + vk);
    vk += n;
  }
  const uni = {
    uBase: { value: base },
    uTH: { value: T.T.H },
    uProg: { value: 0 },
    uIdle: { value: 0.07 },
    uGlow: U.uGlow,
    uNames: { value: nameSheet(names) },
    uAge: { value: 0 },
    uLit: { value: 0 },
    uPour: { value: 0 },
  };
  const hangVert = [
    [
      '#include <common>',
      '#include <common>\n#define OWN_HANG\n' +
        'uniform float uTime; uniform vec4 uWind; uniform sampler2D uNoise;\n' +
        HANG,
    ],
    [
      '#include <beginnormal_vertex>',
      /* glsl */ `
        #include <beginnormal_vertex>
        float tw_;
        vec3 hp_ = hang( position, tw_ );
        objectNormal.xz = rot2( objectNormal.xz, tw_ );
      `,
    ],
    [
      '#include <begin_vertex>',
      /* glsl */ `
        vec3 transformed = hp_;
        {
          vec2 c_ = hang( vec3( aA.x, position.y, aA.z ), tw_ ).xz, d_ = hp_.xz - c_;
          transformed.xz = c_ + rot2( d_, tw_ );
        }
      `,
    ],
  ];
  const attach = (geom, aA, aB) => {
    geom.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 4));
    geom.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 4));
  };
  // depth material for shadows that follows the same movement
  const depth = new THREE.ShaderMaterial({
    uniforms: { ...U, ...uni },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2.2,
    polygonOffsetUnits: 3,
    vertexShader:
      COMMON +
      HANG +
      /* glsl */ `
        void main() {
          float tw;
          vec3 p = hang( position, tw );
          gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( p, 1. );
          gl_Position.z = max( gl_Position.z, -gl_Position.w );
        }
      `,
    fragmentShader: 'void main() { gl_FragColor = vec4( 1. ); }',
  });
  // paper: lit from inside by one flame, thicker where the ribs run, the name painted on in ink
  const paper = std(
    { vertexColors: true, roughness: 0.86, side: THREE.DoubleSide },
    {
      key: 'lantern',
      uniforms: uni,
      vert: [
        ...hangVert.map(([a, c]) => [
          a,
          a === '#include <common>'
            ? c + '\nattribute vec4 aF; attribute vec3 aT; varying vec3 vT; varying vec4 vFl, vI;'
            : c,
        ]),
        [
          '#include <project_vertex>',
          /* glsl */ `
            vT = aT;
            vI = aB;
            {
              float q_;
              vec3 f_ = hang( aF.xyz, q_ );
              vFl = vec4( ( modelMatrix * vec4( f_ - vec3( 0., .16 * aF.w, 0. ), 1. ) ).xyz, aF.w );
            }
            #include <project_vertex>
          `,
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vT;
            varying vec4 vFl, vI;
            uniform sampler2D uNames;
            uniform float uProg, uIdle, uGlow;
            float ink_, fib_;
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              float id = vI.y, ch = floor( id / 12. ), k = id - ch * 12., cx = mod( k, 3. ), cy = floor( k / 3. );
              vec2 u = vec2( 1. - fract( vT.x ), vT.y ), q = vec2( ( u.x - .5 ) / .84 + .5, ( u.y - .5 ) / .66 + .5 );
              ink_ = 0.;
              vec2 dx = dFdx( vT.xy ) * vec2( .397, .379 ), dy = dFdy( vT.xy ) * vec2( .397, .379 );
              vec3 s = textureGrad( uNames, vec2( ( cx + clamp( q.x, 0., 1. ) ) / 3.,
                  1. - ( cy + 1. - clamp( q.y, 0., 1. ) ) * .25 ), dx, dy ).rgb;
              float a = ch < .5 ? s.r : ch < 1.5 ? s.g : s.b;
              float e = max( fwidth( a ) * .7, .05 );
              if ( vT.x > -1. && q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1. ) ink_ =
                  smoothstep( .46 - e, .46 + e, a ) * ( gl_FrontFacing ? 1. : .0 );
              fib_ = texture2D( uNoise, vT.xy * vec2( 1.3, .55 ) + vI.x * 7. ).g * .6
                  + texture2D( uNoise, vT.xy * vec2( .5, 4.1 ) + vI.x * 3. ).r * .4;
              {
                float w = max( fwidth( vT.z ), .02 ), q = abs( fract( vT.z + .5 ) - .5 );
                fib_ *= 1. - .42 * smoothstep( .035 + w, .035 - w * .5, q ) * smoothstep( .5, .1, w );
              }
              diffuseColor.rgb = mix( vec3( .74, .66, .53 ), diffuseColor.rgb, .45 ) * ( .80 + .34 * fib_ );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .035, .022, .018 ), ink_ * .96 ) * mix( 1., .16, uNight );
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float x = ( uProg * 1.10 - vI.z ) / .10, lit = mix( uIdle, 1., smoothstep( 0., 1., x ) ) + .9
                  * step( 0., x ) * exp( -x * 1.3 ) * smoothstep( 0., .25, x ),
                  fk = .93 + .07 * sin( uTime * ( 7. + vI.x * 5. ) + vI.x * 50. ) * sin( uTime * 3.1 + vI.x * 90. );
              vec3 rd = normalize( vWPos - cameraPosition ), to = vFl.xyz - vWPos;
              float r = vFl.w, d2 = dot( to, to ) / ( r * r ), c = length( cross( vFl.xyz - cameraPosition, rd ) ) / r;
              float even = 1. / ( .55 + .62 * d2 ), hot = exp( -c * c * 9. );
              vec3 hue = vColor.rgb * vColor.rgb;
              hue *= hue * .35 + .65;
              vec3 e = hue * ( .06 + .92 * even ) * ( .62 + .74 * fib_ ) + mix( hue, vec3( 1., .80, .46 ), .5 ) * hot
                  * 1.05;
              e *= 1. - .98 * ink_;
              totalEmissiveRadiance = e * .84 * lit * fk * uGlow * mix( .10, 1., uNight );
            }
          `,
        ],
      ],
    },
  );
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.Float32BufferAttribute(pp.p, 3));
  pg.setAttribute('normal', new THREE.Float32BufferAttribute(pp.n, 3));
  pg.setAttribute('color', new THREE.Float32BufferAttribute(pp.c, 3));
  pg.setAttribute('aF', new THREE.Float32BufferAttribute(pp.f, 4));
  pg.setAttribute('aT', new THREE.Float32BufferAttribute(pp.uv, 3));
  attach(pg, pp.a, pp.b);
  pg.setIndex(pp.i);
  const pm = new THREE.Mesh(pg, paper);
  pm.frustumCulled = false;
  G.add(pm);
  kit.shadows.add(pm, { from: 0, to: 1, material: depth });
  const sway = (k) => {
    const m = kit.M[k];
    const old = m.onBeforeCompile;
    const c = m.clone();
    c.onBeforeCompile = (sh, r) => {
      old(sh, r);
      Object.assign(sh.uniforms, uni);
      sh.vertexShader = sh.vertexShader
        .replace(
          'varying vec3 vOP, vON, vOC;',
          'varying vec3 vOP, vON, vOC;\nuniform float uTime; uniform vec4 uWind; uniform sampler2D uNoise;\n' + HANG,
        )
        .replace('#include <beginnormal_vertex>', hangVert[1][1])
        .replace('#include <begin_vertex>', hangVert[2][1]);
    };
    c.customProgramCacheKey = () => 'hang-' + k;
    return c;
  };
  const hung = b.build(G, {
    shadow: false,
    reflect: false,
    mats: Object.fromEntries([...b.parts.keys()].map((k) => [k, sway(k)])),
  });
  for (const k in hung) {
    const n = hung[k].geometry.attributes.position.count;
    const a = new Float32Array(n * 4);
    const c = new Float32Array(n * 4);
    for (const [m, i0, i1, o] of span)
      if (m === k)
        for (let i = i0; i < i1; i++) {
          a.set(o.t, i * 4);
          c.set([o.ph, o.i, o.delay, o.len], i * 4);
        }
    attach(hung[k].geometry, a, c);
    hung[k].frustumCulled = false;
    kit.shadows.add(hung[k], { from: 0, to: 1, material: depth });
  }

  // ---- soft glow round every lantern, fireflies, moths: one additive mesh. iK.x: 0 glow, 1 firefly
  const nf = 300;
  const N = set.length + nf;
  const iA = new Float32Array(N * 4);
  const iB = new Float32Array(N * 4);
  const iC = new Float32Array(N * 4);
  const iH = new Float32Array(N * 4);
  set.forEach((o, i) => {
    iA.set(o.t, i * 4);
    iB.set([o.ph, o.i, o.delay, o.len], i * 4);
    iC.set([...o.tint.map((v) => v * v), o.s * 1.9], i * 4);
    iH.set([...o.p, 0], i * 4);
  });
  for (let i = 0; i < nf; i++) {
    const k = (set.length + i) * 4;
    const a = R() * TAU;
    const near = i < 90;
    const r = near ? 3.5 + 11 * Math.sqrt(R()) : 4 + 16 * Math.sqrt(R());
    const q = near ? 0 : 1;
    iA.set([(R() - 0.5) * 9, 8 + R() * 6, (R() - 0.5) * 9, 0], k);
    iB.set([R(), R(), R(), 1 + R()], k);
    iC.set([0.62, 1.0, 0.22, 0.1 + 0.05 * R()], k);
    iH.set([Math.cos(a) * r, near ? 0.35 + 2.3 * R() ** 1.6 : 0.5 + 7 * R() ** 1.3, Math.sin(a) * r, 1 + q], k);
  }
  const qg = new THREE.InstancedBufferGeometry();
  qg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  qg.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, v] of [
    ['aA', iA],
    ['aB', iB],
    ['aC', iC],
    ['aH', iH],
  ])
    qg.setAttribute(k, new THREE.InstancedBufferAttribute(v, 4));
  qg.instanceCount = N;
  const glow = new THREE.Mesh(
    qg,
    new THREE.ShaderMaterial({
      uniforms: { ...U, ...uni },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      vertexShader:
        COMMON +
        HANG +
        /* glsl */ `
          attribute vec4 aC, aH;
          varying vec2 vU;
          varying vec3 vC;
          varying float vK;
          uniform float uProg, uIdle, uAge, uPour;
          void main() {
            vU = position.xy;
            vK = aH.w;
            float tw;
            vec3 p;
            float s = aC.w, k = 1.;
            if ( aH.w < .5 ) {
              p = hang( aH.xyz, tw );
              float x = ( uProg * 1.10 - aB.z ) / .10;
              k = mix( uIdle, 1., smoothstep( 0., 1., x ) ) + 1.2 * step( 0., x ) * exp( -x * 1.3 )
                  * smoothstep( 0., .25, x );
            } else {
              float t = uTime * ( .22 + .2 * aB.y ), h = aB.x * 60.;
              vec3 w = vec3( sin( t * 1.3 + h ) + .5 * sin( t * 2.9 + h * 2. ), .55 * sin( t * 1.7 + h * 3. ),
                  cos( t * 1.1 + h * 1.7 ) + .5 * cos( t * 2.3 + h ) ) * 1.15;
              p = aH.xyz + w;
              float bl = pow( .5 + .5 * sin( uTime * ( 1.1 + aB.z ) + h * 5. ), 3. );
              k = .10 + 1.5 * bl;
              if ( aH.w > 1.5 ) {
                float a = clamp( ( uAge - aB.z * 2.6 ) / ( 3.2 + 2. * aB.y ), 0., 1. ), e = a * a * ( 3. - 2. * a );
                vec3 c = aA.xyz;
                float an = ( 1. - e ) * ( 5. + 4. * aB.x ), cs = cos( an ), sn = sin( an );
                vec3 q = mix( c, p, e );
                q.xz = mat2( cs, sn, -sn, cs ) * q.xz * ( 1. + .35 * sin( e * 3.14 ) );
                q.y += sin( e * 3.14 ) * 1.2;
                p = q;
                k = mix( 1.7, k, smoothstep( .8, 1., a ) ) * smoothstep( 0., .06, a ) * uPour;
              }
            }
            vec4 wp = modelMatrix * vec4( p, 1. ), v = viewMatrix * wp;
            float d = -v.z;
            if ( aH.w > .5 ) {
              float m = max( min( s, d * .012 ), d * .0045 );
              k *= min( 1., s / m );
              s = m;
            }
            vec3 z = applyFog( vec3( 0. ), wp.xyz ), o = applyFog( vec3( 1. ), wp.xyz ) - z;
            vC = aC.rgb * k * uNight * max( o, 0. );
            v.xy += position.xy * s;
            v.z += aH.w < .5 ? .9 : 0.;
            gl_Position = projectionMatrix * v;
          }
        `,
      fragmentShader:
        COMMON +
        /* glsl */ `
          uniform float uGlow;
          varying vec2 vU;
          varying vec3 vC;
          varying float vK;
          void main() {
            float a = max( 0., 1. - length( vU ) );
            a = vK < .5 ? a * a * .17 : a * a * .35 + pow( a, 7. ) * 6.;
            gl_FragColor = vec4( vC * a * uGlow, 0. );
          }
        `,
    }),
  );
  glow.frustumCulled = false;
  glow.renderOrder = 59;
  G.add(glow);

  // ---- the ground under the tree: stone bench, roots, moss, things people left
  const H = (x, z) => W.ground(x, z);
  const d = new Builder(kit);
  const moss = (geo, bare, green, amt = 0.6) => {
    const n = geo.attributes.normal;
    const p = geo.attributes.position;
    return (x, y, z, i) => {
      const k =
        clamp((n.getY(i) - 0.35) * 1.6) *
        smooth(
          0.35,
          0.75,
          0.5 +
            0.5 * Math.sin(p.getX(i) * 4.1 + p.getZ(i) * 3.3) * Math.cos(p.getZ(i) * 5.7 - p.getX(i) * 2.1) +
            amt -
            0.5,
        );
      return bare.map((v, j) => lerp(v, green[j], k));
    };
  };
  const GREEN = [0.2, 0.34, 0.07];
  const STONE = [0.8, 0.76, 0.7];
  const nB = 15;
  for (let i = 0; i < nB; i++) {
    const a0 = (i / nB) * TAU + 0.006;
    const a1 = ((i + 1) / nB) * TAU - 0.006;
    const r0 = 3.45;
    const r1 = 4.22;
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const a = lerp(a0, a1, k / 6);
      pts.push([Math.cos(a) * r1, Math.sin(a) * r1]);
    }
    for (let k = 6; k >= 0; k--) {
      const a = lerp(a0, a1, k / 6);
      pts.push([Math.cos(a) * r0, Math.sin(a) * r0]);
    }
    const seat = ext(pts, 0.17, 0.028, { seg: 2, crease: 45 });
    seat.rotateX(-Math.PI / 2);
    const sh = 0.82 + R() * 0.24;
    d.add(
      'stone',
      seat,
      [0, 0.43 + (R() - 0.5) * 0.016, 0, 0, (R() - 0.5) * 0.004],
      moss(
        seat,
        STONE.map((v) => v * sh),
        GREEN,
        0.34,
      ),
    );
    d.push(0, 0, 0, -(a0 - 0.006));
    d.add(
      'stone',
      rbox(0.56, 0.62, 0.34, 0.05, 2),
      [3.84, 0.06, 0],
      STONE.map((v) => v * 0.72),
    );
    d.pop();
  }
  kit.tx.oldbark ||= { c: T.lists[0][1].material.uniforms.uC.value, n: T.lists[0][1].material.uniforms.uNm.value };
  const bark = kit.surf('oldbark', 0.42, { bump: 1.3 });
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * TAU + (R() - 0.5) * 0.3;
    const L = 2.6 + R() * 2.9;
    const r = 0.2 + R() * 0.14;
    const n = 9;
    const pts = [];
    let b1 = a;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      b1 += (R() - 0.5) * 0.2;
      const q = 1.35 + L * t;
      const x = Math.cos(b1) * q;
      const z = Math.sin(b1) * q;
      pts.push(
        V(
          x,
          H(x, z) + (1 - t) ** 3 * 0.75 + r * 0.25 * (1 - t) + 0.05 * Math.sin(k * 2.1 + i) * (1 - t) - t * t * 0.1,
          z,
        ),
      );
    }
    const gt = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 1, 9, false);
    const p = gt.attributes.position;
    const no = gt.attributes.normal;
    const cr = new THREE.CatmullRomCurve3(pts);
    const P0 = V();
    for (let j = 0; j <= 40; j++) {
      cr.getPointAt(j / 40, P0);
      const rr = r * (1 - j / 40) ** 0.8 + 0.018;
      for (let m = 0; m <= 9; m++) {
        const o = j * 10 + m;
        const k = rr * (1 + 0.14 * Math.sin((m / 9) * TAU * 3 + j * 0.3));
        p.setXYZ(o, P0.x + no.getX(o) * k, P0.y + no.getY(o) * k, P0.z + no.getZ(o) * k);
      }
    }
    d.add('bark', gt, [0, 0, 0], moss(gt, [0.95, 0.86, 0.76], [0.42, 0.62, 0.16], 0.45));
  }

  // ---- what people left: the lantern maker's ladder and crate, books and tea on the bench, candle jars
  {
    const at = (r, a) => [Math.cos(a) * r, Math.sin(a) * r];
    const WOOD = [2.3, 1.75, 1.2];
    const PALEW = [2.9, 2.3, 1.6];
    const DIM = [1.6, 1.2, 0.8];
    {
      const [fx, fz] = at(5.1, 0.62);
      const [tx, tz] = at(1.75, 0.8);
      const y0 = H(fx, fz) - 0.04;
      const y1 = 5.7;
      const nx = -(tz - fz);
      const nz = tx - fx;
      const nl = Math.hypot(nx, nz);
      const sx = nx / nl;
      const sz = nz / nl;
      for (const s of [-1, 1])
        d.beam(
          'planksV',
          [fx + sx * 0.29 * s, y0, fz + sz * 0.29 * s],
          [tx + sx * 0.2 * s, y1, tz + sz * 0.2 * s],
          0.055,
          0.085,
          WOOD,
          0.014,
        );
      for (let i = 1; i < 17; i++) {
        const t = i / 17;
        const w = lerp(0.31, 0.22, t);
        const x = lerp(fx, tx, t);
        const y = lerp(y0, y1, t);
        const z = lerp(fz, tz, t);
        d.beam('planksV', [x - sx * w, y, z - sz * w], [x + sx * w, y, z + sz * w], 0.036, 0.036, PALEW, 0.012);
      }
    }
    {
      const [x, z] = at(5.35, 1.12);
      d.push(x, H(x, z), z, 0.5);
      for (const s of [-1, 1])
        for (let k = 0; k < 3; k++) {
          d.box('planks', 0.86, 0.13, 0.022, [0, 0.09 + k * 0.155, s * 0.29], WOOD, 0.006);
          d.box('planks', 0.022, 0.13, 0.56, [s * 0.42, 0.09 + k * 0.155, 0], WOOD, 0.006);
        }
      d.box('planks', 0.84, 0.022, 0.56, [0, 0.03, 0], DIM, 0.005);
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) d.box('planksV', 0.045, 0.5, 0.045, [sx * 0.39, 0.25, sz * 0.26], DIM, 0.008);
      const pr = [];
      for (let i = 0; i <= 12; i++) pr.push([0.165 + (i % 2) * 0.012, i * 0.018]);
      for (const [px, py, pz, rz, c] of [
        [-0.18, 0.06, 0.0, 0.04, 0xf2dfba],
        [0.18, 0.07, 0.0, -0.05, 0xe08c66],
        [0.02, 0.3, 0.0, 0.14, 0xf4e6c8],
      ]) {
        d.add('matte', turn(pr, 20), [px, py, pz, 0.4, 0.15, rz], c);
        d.add(
          'matte',
          turn(
            [
              [0.166, 0.21],
              [0.15, 0.218],
              [0, 0.218],
            ],
            20,
          ),
          [px, py, pz, 0.4, 0.15, rz],
          c,
        );
        d.add('metal', ring(0.07, 0.11, 0.02), [px - Math.sin(rz) * 0.22, py + 0.215, pz + 0.03, 0.4, 0.15, rz], BRASS);
      }
      const rope = [];
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * TAU * 5;
        rope.push([
          Math.cos(a) * (0.17 + 0.012 * Math.sin(a * 0.7)),
          0.024 + (i / 90) * 0.13,
          Math.sin(a) * (0.17 + 0.01 * Math.cos(a * 1.3)),
        ]);
      }
      d.add('matte', tube(rope, 0.016, 150, 6), [0.78, 0, 0.16], 0xa58a5c);
      d.pop();
    }
    const top = 0.435 + 0.165;
    const on = (a, r = 3.84) => [Math.cos(a) * r, top, Math.sin(a) * r];
    {
      const [x, y, z] = on(1.82);
      d.push(x, y, z, -1.82 + 0.3);
      [
        [0.3, 0.042, 0.22, 0x7c3b2b, 0.1],
        [0.27, 0.034, 0.2, 0x2f4a56, -0.18],
        [0.24, 0.028, 0.17, 0xb08a3a, 0.35],
      ].reduce((h, [w, t, l, c, a]) => {
        d.push(0, h, 0, a);
        d.box('matte', w, 0.005, l, [0, 0.0025, 0], c, 0.002);
        d.box('matte', w, 0.005, l, [0, t - 0.0025, 0], c, 0.002);
        d.box('matte', 0.006, t, l, [-w / 2, t / 2, 0], c, 0.002);
        d.box('matte', w - 0.014, t - 0.01, l - 0.014, [0.002, t / 2, 0], 0xe9dfc8, 0.002);
        d.pop();
        return h + t;
      }, 0);
      d.pop();
    }
    for (const [a, r] of [
      [1.58, 3.8],
      [1.53, 3.98],
    ]) {
      const [x, y, z] = on(a, r);
      d.add(
        'steel',
        turn(
          [
            [0, 0.004],
            [0.033, 0.004],
            [0.034, 0],
            [0.036, 0.006],
            [0.044, 0.098],
            [0.0445, 0.1],
            [0.042, 0.098],
            [0.034, 0.012],
            [0, 0.012],
          ],
          20,
        ),
        [x, y, z],
        0xd8d4cc,
      );
      d.add(
        'gloss',
        turn(
          [
            [0.0405, 0.082],
            [0, 0.0821],
          ],
          16,
        ),
        [x, y, z],
        0x5a2e14,
      );
    }
    for (const a of [0.15, 1.35, 2.2, 2.95, 4.1, 5.2]) {
      const [x, y, z] = on(a, 3.98);
      d.add('metal', ring(0.03, 0.052, 0.016), [x, y + 0.1, z], BRASS);
      d.add(
        'metal',
        turn(
          [
            [0, 0],
            [0.05, 0],
            [0.054, 0.012],
            [0, 0.012],
          ],
          18,
        ),
        [x, y, z],
        BRASS,
      );
      d.add(
        'wax',
        turn(
          [
            [0.047, 0.012],
            [0.05, 0.05],
            [0.047, 0.1],
          ],
          18,
        ),
        [x, y, z],
        (px, py) => {
          const k = 1.5 * Math.exp(-(((py - 0.045) / 0.03) ** 2)) + 0.35;
          return [k, k * 0.46, k * 0.13];
        },
      );
      W.halo(x, y + 0.06, z, 0.42, [1, 0.52, 0.18], 0.05);
    }
  }
  const wax = kit.glow(0.9);
  d.build(g, { from: 0, to: 1, reflect: false, mats: { bark, wax } });
  W.solid(0, 0, 4.4);

  // ---- light
  // both sit in open air between lanterns, where no single one of them gets washed out
  const free = (x0, x1, y0, y1, z0, z1) => {
    let best = null;
    let bd = 0;
    for (let i = 0; i < 90; i++) {
      const p = [lerp(x0, x1, R()), lerp(y0, y1, R()), lerp(z0, z1, R())];
      const [a, c] = toG(p[0], p[2]);
      const d1 = Math.min(3, ...set.map((o) => Math.hypot(o.p[0] - a, o.p[1] - p[1], o.p[2] - c) - o.s * 0.6));
      if (d1 > bd) {
        bd = d1;
        best = p;
      }
    }
    return best;
  };
  const l1 = W.light(...free(-3, 1.5, 4.6, 6.4, 4, 6.5), 15, [1, 0.62, 0.3], 0.4);
  const l2 = W.light(...free(-2, 3, 9.5, 12, 3, 6.5), 18, [1, 0.58, 0.27], 0.4);
  W.lamp(0, 4, 0, 15, 1.0, [1, 0.62, 0.3]);
  const st = { on: false, t: 0, last: 0 };
  const apply = () => {
    const p = st.on ? clamp(st.t / RUN) : 0;
    uni.uProg.value = p;
    uni.uLit.value = st.on ? st.t : 0;
    uni.uAge.value = Math.max(0, st.t - 1.9);
    uni.uPour.value = st.on ? 1 : 0;
    l1.k = lerp(0.25, 3.0, p);
    l2.k = lerp(0.2, 7.5, p);
  };
  apply();
  // ---- two friends on the stone bench, the lantern maker at the foot of the ladder with the next lantern
  const onBench = (a, o) => ({
    x: Math.cos(a) * 4.0,
    z: Math.sin(a) * 4.0,
    seat: 0.6,
    yaw: Math.PI / 2 - a,
    solid: false,
    set: {
      feet: [
        [0.13, 0.0, 0.46, 0.15],
        [-0.12, 0.0, 0.4, -0.2],
      ],
    },
    ...o,
    y: H(Math.cos(a) * 4.45, Math.sin(a) * 4.45),
  });
  folk(W, g, [
    onBench(2.19, {
      she: 1,
      skin: 0xa06d47,
      top: 0x9a3a4a,
      topDo: 'kurta',
      legs: 0xd8d2c4,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'sitTalk',
      look: [0.85, 0.3],
      tall: 1.63,
    }),
    onBench(1.96, { skin: 0x86543a, top: 0x4c6a86, legs: 0x3c3a36, pose: 'sit', look: [-0.85, -0.2] }),
    {
      x: 3.35,
      z: 5.0,
      at: [2.2, 8.6],
      skin: 0x7a4a2e,
      top: 0xd8d0bc,
      topDo: 'kurta',
      legs: 0xd8d0bc,
      turban: 0x9a2f3a,
      beard: 0.014,
      beardCol: 0x6e645a,
      hair: 0x6e6860,
      shoes: 0x5a3218,
      pose: 'hang',
      has: 'lantern',
      nod: 0.05,
      tall: 1.68,
      sway: 0.008,
      set: {
        hands: [
          [0.222, 0.85, 0.045],
          [-0.2, 1.24, 0.36],
        ],
        poles: null,
        palms: [null, [0.6, -0.8, 0]],
      },
    },
  ]);
  return {
    visit(W2, instant) {
      if (st.on) {
        if (instant) st.t = 60;
        return apply();
      }
      st.on = true;
      st.t = instant ? 60 : 0;
      if (!instant) W2.sound?.('chime', base.x, base.y + 5, base.z, 0.8);
      apply();
    },
    tick(dt) {
      if (st.on && st.t < 60) {
        st.t += dt;
        apply();
      }
    },
  };
}
