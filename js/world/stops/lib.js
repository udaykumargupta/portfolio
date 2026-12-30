// Pieces several stops share: Rajasthani arches and pavilions, cloth, garlands, patterns painted on the ground.
import * as THREE from 'three';
import { std } from '../../gfx/shared.js';
import { ext, turn, bend, mat4, instances, lin, REFLECT_LAYER } from '../kit.js';

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const rand =
  (s = 1) =>
  () => {
    s = (s * 16807) % 2147483647;
    return (s & 0xfffffff) / 0x10000000;
  };
export const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
export const easeBack = (t) => {
  t = clamp(t) - 1;
  return 1 + t * t * (2.7 * t + 1.7);
};

/** Smooth curve through points [[x, y], …], n samples per span. */
export function spline(p, n = 6) {
  const o = [];
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[Math.max(0, i - 1)];
    const b = p[i];
    const c = p[i + 1];
    const d = p[Math.min(p.length - 1, i + 2)];
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const f = (j) =>
        0.5 *
        (2 * b[j] +
          (c[j] - a[j]) * t +
          (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
          (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      o.push([f(0), f(1)]);
    }
  }
  o.push(p[p.length - 1]);
  return o;
}

/** Pointed arch, left springing to right: half width a, springing height hs, c = how pointed (0 round). */
export function pointed(a, hs, c = 0.12, n = 24) {
  const k = c * a;
  const R = a + k;
  const t1 = Math.acos(k / R);
  const L = [];
  for (let i = 0; i <= n; i++) {
    const t = (t1 * i) / n;
    L.push([k - Math.cos(t) * R, hs + Math.sin(t) * R]);
  }
  L[n] = [0, hs + Math.sqrt(R * R - k * k)];
  return [
    ...L,
    ...L.slice(0, n)
      .reverse()
      .map(([x, y]) => [-x, y]),
  ];
}
/** The same arch cut into round lobes whose points hang into the opening. */
export function cusped(a, hs, c = 0.12, lobes = 9, bulge = 0.42, per = 7) {
  const e = pointed(a, hs, c, 60);
  const at = (t) => {
    const f = t * (e.length - 1);
    const i = Math.min(e.length - 2, f | 0);
    const u = f - i;
    return [lerp(e[i][0], e[i + 1][0], u), lerp(e[i][1], e[i + 1][1], u)];
  };
  const o = [];
  for (let i = 0; i < lobes; i++) {
    const A = at(i / lobes);
    const B = at((i + 1) / lobes);
    const mx = (A[0] + B[0]) / 2;
    const my = (A[1] + B[1]) / 2;
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const L = Math.hypot(dx, dy);
    const nx = -dy / L;
    const ny = dx / L;
    for (let k = 0; k < per; k++) {
      const s = (k / per) * 2 - 1;
      const h = Math.sqrt(1 - s * s) * bulge * L;
      o.push([mx + (dx * s) / 2 + nx * h, my + (dy * s) / 2 + ny * h]);
    }
  }
  o.push(at(1));
  return o;
}
/** Solid wall w × h with an arched opening that reaches the ground. */
export const archWall = (w, h, arch, y0 = 0) => [
  [-w / 2, y0],
  [arch[0][0], y0],
  ...arch,
  [arch[arch.length - 1][0], y0],
  [w / 2, y0],
  [w / 2, h],
  [-w / 2, h],
];
/** Band between two arches (outer first). */
export const archBand = (outer, inner, y0 = 0) => [
  [outer[0][0], y0],
  ...outer,
  [outer[outer.length - 1][0], y0],
  [inner[inner.length - 1][0], y0],
  ...inner.slice().reverse(),
  [inner[0][0], y0],
];

/** Leaf-shaped battlement, w wide, h tall. */
export const merlon = (w, h, d, bevel = 0.03) =>
  ext(
    [
      [-w / 2, 0],
      [w / 2, 0],
      [w / 2, h * 0.52],
      [w * 0.4, h * 0.7],
      [w * 0.2, h * 0.85],
      [0, h],
      [-w * 0.2, h * 0.85],
      [-w * 0.4, h * 0.7],
      [-w / 2, h * 0.52],
    ],
    d,
    bevel,
    { crease: 40 },
  );
/** Ribbed dome of radius R with a gilded finial, base at y = 0. */
export function dome(b, R, at = [0, 0, 0], { mat = 'sand', c = 0xffffff, ribs = 16, gold = 0xe0a63a } = {}) {
  b.push(...at);
  const pr = spline(
    [
      [R * 0.97, 0],
      [R * 1.05, R * 0.2],
      [R * 1.03, R * 0.4],
      [R * 0.9, R * 0.64],
      [R * 0.68, R * 0.86],
      [R * 0.42, R * 1.02],
      [R * 0.2, R * 1.12],
      [R * 0.09, R * 1.2],
    ],
    4,
  );
  b.add(
    mat,
    bend(turn(pr, ribs * (R > 1.3 ? 5 : R > 0.8 ? 4 : 3)), (v) => {
      const a = Math.atan2(v.z, v.x);
      const t = clamp(1 - v.y / (R * 1.15));
      const k = 1 + 0.045 * (Math.abs(Math.cos((a * ribs) / 2)) ** 0.7 - 0.5) * (0.35 + 0.65 * t);
      v.x *= k;
      v.z *= k;
    }),
    [0, 0, 0],
    c,
  );
  const pet = ext(
    spline(
      [
        [0, 0],
        [R * 0.13, R * 0.05],
        [R * 0.1, R * 0.2],
        [0, R * 0.3],
        [-R * 0.1, R * 0.2],
        [-R * 0.13, R * 0.05],
        [0, 0],
      ],
      3,
    ).slice(0, -1),
    R * 0.05,
    R * 0.015,
  );
  for (let i = 0; i < ribs; i++) {
    b.push(0, 0, 0, (i / ribs) * Math.PI * 2);
    b.add(mat, pet, [0, R * -0.01, R * 1.03, 0, 0.1], c);
    b.pop();
  }
  for (let i = 0; i < 12; i++) {
    b.push(0, 0, 0, (i / 12) * Math.PI * 2);
    b.add(mat, pet, [0, R * 1.05, R * 0.12, 0, 0.95, 0, 0.8], c);
    b.pop();
  }
  b.add(
    'metal',
    turn(
      spline(
        [
          [R * 0.1, 0],
          [R * 0.13, R * 0.05],
          [R * 0.05, R * 0.12],
          [R * 0.11, R * 0.22],
          [R * 0.045, R * 0.32],
          [R * 0.075, R * 0.39],
          [R * 0.025, R * 0.46],
          [R * 0.012, R * 0.62],
          [0.001, R * 0.72],
        ],
        4,
      ),
      20,
    ),
    [0, R * 1.18, 0],
    gold,
  );
  b.pop();
}
/** Domed pavilion on eight slim pillars: radius R, pillars h tall. Standing on y = 0. */
export function chhatri(b, R, h, at = [0, 0, 0], { mat = 'sand', c = 0xffffff, c2 = c, n = 8, gold } = {}) {
  b.push(...at);
  b.add(
    mat,
    turn(
      [
        [0, 0],
        [R * 1.22, 0],
        [R * 1.22, R * 0.09],
        [R * 1.14, R * 0.12],
        [R * 1.14, R * 0.18],
        [0, R * 0.18],
      ],
      48,
    ),
    [0, 0, 0],
    c2,
  );
  const y0 = R * 0.18;
  const rp = R * 0.94;
  const w = 2 * rp * Math.sin(Math.PI / n);
  const pr = R * 0.075;
  const col = turn(
    [
      [pr * 1.7, 0],
      [pr * 1.7, pr * 1.0],
      [pr * 1.25, pr * 1.4],
      [pr * 1.35, pr * 2.0],
      [pr, pr * 2.6],
      [pr * 0.86, h * 0.6],
      [pr * 1.05, h * 0.62],
      [pr * 0.9, h * 0.65],
      [pr * 1.2, h * 0.69],
      [pr * 1.7, h * 0.72],
    ],
    12,
  );
  const ar = cusped(w * 0.4, h * 0.64, 0.25, 5, 0.4, 5);
  const sp = ext(
    [
      [-w / 2, h * 0.7],
      [ar[0][0], h * 0.7],
      ...ar.filter((p) => p[1] > h * 0.7),
      [ar[ar.length - 1][0], h * 0.7],
      [w / 2, h * 0.7],
      [w / 2, h],
      [-w / 2, h],
    ],
    pr * 1.3,
    pr * 0.12,
    { crease: 40 },
  );
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    b.push(0, y0, 0, a);
    b.add(mat, col, [Math.sin(Math.PI / n) * rp, 0, Math.cos(Math.PI / n) * rp, Math.PI / 8], c);
    b.add(mat, sp, [0, 0, Math.cos(Math.PI / n) * rp], c);
    b.pop();
  }
  const y1 = y0 + h;
  b.add(
    mat,
    turn(
      [
        [0, 0],
        [R * 1.06, 0],
        [R * 1.06, R * 0.07],
        [R * 1.52, -R * 0.1],
        [R * 1.54, -R * 0.055],
        [R * 1.08, R * 0.16],
        [R * 1.08, R * 0.28],
        [R * 1.0, R * 0.32],
        [0, R * 0.32],
      ],
      56,
      { crease: 20 },
    ),
    [0, y1, 0],
    c2,
  );
  dome(b, R * 0.96, [0, y1 + R * 0.32, 0], { mat, c, gold });
  b.pop();
  return y1 + R * 0.32 + R * 1.85;
}
/** Bracket holding up an eave: d deep, h tall. */
export const bracket = (d, h, w = 0.14) => {
  const g = ext(
    spline(
      [
        [0, 0],
        [d * 0.16, h * 0.1],
        [d * 0.2, h * 0.34],
        [d * 0.5, h * 0.5],
        [d * 0.58, h * 0.74],
        [d, h * 0.9],
      ],
      4,
    ).concat([
      [d, h],
      [0, h],
    ]),
    w,
    0.015,
    { crease: 40 },
  );
  g.rotateY(-Math.PI / 2);
  return g;
};

/** Cloth on a pole: waves with the wind. pennant tapers to a point. */
export function flag(w, h, color, { pennant = false, map = null } = {}) {
  const g = new THREE.PlaneGeometry(w, h, 18, 4);
  g.translate(w / 2, 0, 0);
  if (pennant) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 - (p.getX(i) / w) * 0.94));
  }
  const m = new THREE.Mesh(
    g,
    std(
      { color, map, roughness: 0.82, side: THREE.DoubleSide },
      {
        key: 'cloth',
        uniforms: { uCw: { value: w } },
        vert: [
          ['#include <common>', '#include <common>\nuniform float uTime, uCw;'],
          [
            '#include <begin_vertex>',
            /* glsl */ `
              #include <begin_vertex>
              float k_ = position.x / uCw, p_ = position.x * 5.2 / uCw - uTime * 6. + position.y * .8
                  + modelMatrix[3].x;
              transformed.z += sin( p_ ) * .10 * uCw * k_;
              transformed.y -= k_ * k_ * .07 * uCw - sin( p_ * 1.3 ) * .02 * uCw * k_;
            `,
          ],
          [
            '#include <beginnormal_vertex>',
            /* glsl */ `
              #include <beginnormal_vertex>
              {
                float k_ = position.x / uCw, p_ = position.x * 5.2 / uCw - uTime * 6. + position.y * .8
                    + modelMatrix[3].x;
                objectNormal = normalize( vec3( -cos( p_ ) * .52 * k_, 0., 1. ) );
              }
            `,
          ],
        ],
      },
    ),
  );
  m.layers.enable(REFLECT_LAYER);
  return m;
}
/** Flower strings along sagging lines. lines: [[a, b, sag], …] → instanced marigolds. */
export function garland(kit, lines, { r = 0.06, colors = [0xf28a00, 0xf6b400, 0xe25a00], step = 1.5 } = {}) {
  const M = [];
  const C = [];
  const R = rand(77);
  const cl = colors.map((c) => lin(c));
  for (const [a, b, sag = 0] of lines) {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + sag * 1.4;
    const n = Math.max(2, Math.round(L / (r * step)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const s = 0.85 + R() * 0.3;
      M.push(
        mat4(
          lerp(a[0], b[0], t) + (R() - 0.5) * r * 0.5,
          lerp(a[1], b[1], t) - sag * 4 * t * (1 - t),
          lerp(a[2], b[2], t) + (R() - 0.5) * r * 0.5,
          R() * 6,
          R() * 3,
          0,
          s,
        ),
      );
      C.push(cl[Math.floor(i / 6) % cl.length].map((v) => v * (0.8 + R() * 0.4)));
    }
  }
  const g = new THREE.IcosahedronGeometry(r, 1);
  g.deleteAttribute('uv');
  {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 + 0.16 * Math.sin(p.getX(i) * 190 + p.getY(i) * 230 + p.getZ(i) * 170);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.86, p.getZ(i) * k);
    }
    g.computeVertexNormals();
  }
  return instances(kit, g, 'matte', M, C, { from: 0, to: 1 });
}
/** A picture lying on the ground, following every bump. Local coordinates; W.at must be the stop being built. */
export function decal(
  W,
  x,
  z,
  r,
  tex,
  { y = 0.03, seg = 56, rings = 8, rough = 0.92, retro = 0, ry = 0, square = null } = {},
) {
  const P = [];
  const uv = [];
  const I = [];
  const put = (dx, dz) => {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const px = x + dx * c + dz * s;
    const pz = z - dx * s + dz * c;
    P.push(px, W.ground(px, pz) + y, pz);
  };
  if (square) {
    const [w, h] = square;
    const nx = Math.ceil(w);
    const nz = Math.ceil(h);
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        put((i / nx - 0.5) * w, (j / nz - 0.5) * h);
        uv.push(i / nx, 1 - j / nz);
        if (i && j) {
          const a = (j - 1) * (nx + 1) + i - 1;
          const b = a + 1;
          const c = a + nx + 1;
          I.push(a, c, b, b, c, c + 1);
        }
      }
  } else {
    put(0, 0);
    uv.push(0.5, 0.5);
    for (let k = 1; k <= rings; k++)
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        const q = (k / rings) * r;
        put(Math.cos(a) * q, Math.sin(a) * q);
        uv.push(0.5 + ((Math.cos(a) * k) / rings) * 0.5, 0.5 - ((Math.sin(a) * k) / rings) * 0.5);
        const o = 1 + (k - 1) * seg;
        const n = (i + 1) % seg;
        if (k === 1) I.push(0, 1 + n, 1 + i);
        else {
          const p0 = o - seg;
          I.push(p0 + i, p0 + n, o + i, p0 + n, o + n, o + i);
        }
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, W.kit.print(tex, { rough, retro, transparent: true }));
  m.material.polygonOffset = true;
  m.material.polygonOffsetFactor = -2;
  m.material.polygonOffsetUnits = -2;
  return m;
}
