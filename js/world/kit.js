// Modelling kit. Buildings, signs and most parts of the vehicles are made here from bevelled solids, turned profiles,
// extrusions and lettering, dressed in scanned materials and merged per material.
import * as THREE from 'three';
import { U, patch, small, spent } from '../gfx/shared.js';
import { REFLECT_LAYER } from './water.js';

U.uGlow = { value: 1 }; // 1 / exposure: keeps lights equally bright by day and night
export const FONT = '"Overpass", "Helvetica Neue", Arial, sans-serif';
export const MONO = '"Overpass Mono", ui-monospace, Menlo, monospace';
export const lin = (hex, k = 1) => {
  const c = new THREE.Color(hex);
  return [c.r * k, c.g * k, c.b * k];
};
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ solids

const mkGeo = (p, n, i, uv) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(i);
  return g;
};

/**
 * Box with rounded edges of radius r. `warp(v)` may bend it: normals follow. div subdivides the flats along x, y, z.
 */
export function rbox(w, h, d, r = 0.02, seg = 1, warp = null, div = [1, 1, 1]) {
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const S = [w, h, d];
  const P = [];
  const N = [];
  const I = [];
  const half = S.map((s) => s / 2 - r);
  const line = (ax) => {
    const o = [];
    for (let i = 0; i <= seg; i++) o.push([-half[ax], Math.tan((-Math.PI / 4) * (1 - i / seg))]);
    for (let i = 1; i < div[ax]; i++) o.push([-half[ax] + (2 * half[ax] * i) / div[ax], 0]);
    for (let i = 0; i <= seg; i++) o.push([half[ax], Math.tan(((Math.PI / 4) * i) / seg)]);
    return o;
  };
  for (let f = 0; f < 6; f++) {
    const a = f >> 1;
    const s = f & 1 ? 1 : -1;
    const b = (a + 1) % 3;
    const c = (a + 2) % 3;
    const lb = line(b);
    const lc = line(c);
    const base = P.length / 3;
    for (const [cc, tc] of lc)
      for (const [cb, tb] of lb) {
        const n = [0, 0, 0];
        n[a] = s;
        n[b] = tb;
        n[c] = tc;
        const l = Math.hypot(...n);
        const p = [0, 0, 0];
        p[a] = s * half[a];
        p[b] = cb;
        p[c] = cc;
        for (let k = 0; k < 3; k++) {
          n[k] /= l;
          p[k] += n[k] * r;
        }
        P.push(...p);
        N.push(...n);
      }
    const nb = lb.length;
    for (let j = 0; j < lc.length - 1; j++)
      for (let i = 0; i < nb - 1; i++) {
        const q = base + j * nb + i;
        if (s > 0) I.push(q, q + 1, q + nb, q + 1, q + nb + 1, q + nb);
        else I.push(q, q + nb, q + 1, q + 1, q + nb, q + nb + 1);
      }
  }
  const g = mkGeo(P, N, I);
  return warp ? bend(g, warp) : g;
}
/** Deform a geometry and carry its normals along through the Jacobian. */
export function bend(g, fn) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const e = 1e-3;
  const a = V();
  const c = [V(), V(), V()];
  const o = V();
  const t = V();
  const q = V();
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i);
    o.copy(a);
    fn(o);
    for (let k = 0; k < 3; k++) {
      t.copy(a);
      t.setComponent(k, t.getComponent(k) + e);
      fn(t);
      c[k].copy(t).sub(o);
    }
    const nx = n.getX(i);
    const ny = n.getY(i);
    const nz = n.getZ(i);
    q.set(0, 0, 0);
    t.crossVectors(c[1], c[2]);
    q.addScaledVector(t, nx);
    t.crossVectors(c[2], c[0]);
    q.addScaledVector(t, ny);
    t.crossVectors(c[0], c[1]);
    q.addScaledVector(t, nz);
    q.normalize();
    p.setXYZ(i, o.x, o.y, o.z);
    n.setXYZ(i, q.x, q.y, q.z);
  }
  return g;
}
export const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
/** Turned shape. profile = [[radius, y], …] bottom to top; corners sharper than `crease` degrees stay sharp. */
export function turn(profile, seg = 24, { crease = 35, arc = Math.PI * 2, start = 0 } = {}) {
  const pr = profile;
  const m = pr.length;
  const nr = [];
  for (let i = 0; i < m - 1; i++) {
    const dx = pr[i + 1][0] - pr[i][0];
    const dy = pr[i + 1][1] - pr[i][1];
    const l = Math.hypot(dx, dy) || 1;
    nr.push([dy / l, -dx / l]);
  }
  const pts = [];
  const cs = Math.cos((crease * Math.PI) / 180);
  const av = (a, b) => {
    const x = a[0] + b[0];
    const y = a[1] + b[1];
    const l = Math.hypot(x, y) || 1;
    return [x / l, y / l];
  };
  for (let i = 0; i < m - 1; i++) {
    const a = nr[i];
    const b0 = nr[i - 1];
    const b1 = nr[i + 1];
    const n0 = b0 && a[0] * b0[0] + a[1] * b0[1] > cs ? av(a, b0) : a;
    const n1 = b1 && a[0] * b1[0] + a[1] * b1[1] > cs ? av(a, b1) : a;
    pts.push([pr[i], n0], [pr[i + 1], n1]);
  }
  const P = [];
  const N = [];
  const I = [];
  const uv = [];
  for (let j = 0; j <= seg; j++) {
    const t = start + (arc * j) / seg;
    const c = Math.cos(t);
    const s = Math.sin(t);
    for (const [[r, y], [nx, ny]] of pts) {
      P.push(r * c, y, r * s);
      N.push(nx * c, ny, nx * s);
      uv.push(j / seg, y);
    }
  }
  const k = pts.length;
  for (let j = 0; j < seg; j++)
    for (let i = 0; i < k; i += 2) {
      const a = j * k + i;
      const b = a + k;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  return mkGeo(P, N, I, uv);
}
/** Cylinder or cone with slightly rounded rims and closed ends. */
export const cyl = (r0, r1, h, seg = 16, b = 0.01) => {
  b = Math.min(b, h * 0.4, Math.max(r0, r1) * 0.5);
  return turn(
    [
      [0, 0],
      [Math.max(r0 - b, 0), 0],
      [r0, b],
      [r1, h - b],
      [Math.max(r1 - b, 0), h],
      [0, h],
    ],
    seg,
  );
};
export const ball = (r, w = 16, h = 12) => new THREE.SphereGeometry(r, w, h);
export const torus = (R, r, a = 32, b = 10, arc = Math.PI * 2) => new THREE.TorusGeometry(R, r, b, a, arc);
export const tube = (pts, r, n = 24, m = 8, closed = false) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      pts.map((p) => V(...p)),
      closed,
    ),
    n,
    r,
    m,
    closed,
  );
/** Extrude a 2D outline (array of [x,y] or a THREE.Shape) along z, centred, with bevelled edges and smooth curves. */
export function ext(s, depth, bevel = 0.02, { seg = 1, curve = 10, crease = 30, holes = [] } = {}) {
  const sh = s instanceof THREE.Shape ? s : new THREE.Shape(s.map((p) => new THREE.Vector2(...p)));
  for (const h of holes)
    sh.holes.push(h instanceof THREE.Path ? h : new THREE.Path(h.map((p) => new THREE.Vector2(...p))));
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: Math.max(1e-3, depth - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelSegments: seg,
    curveSegments: curve,
  });
  g.translate(0, 0, -depth / 2 + bevel);
  g.deleteAttribute('uv');
  return creased(g, crease);
}
/** For every corner the number of its place; corners less than half a millimetre apart share one. */
function places(p) {
  const n = p.length / 3;
  const at = new Int32Array(p.length);
  for (let i = 0; i < at.length; i++) at[i] = Math.round(p[i] * 2e3);
  const size = 2 << Math.ceil(Math.log2(n + 1));
  const table = new Int32Array(size).fill(-1);
  const id = new Int32Array(n);
  let count = 0;
  const first = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const x = at[i * 3];
    const y = at[i * 3 + 1];
    const z = at[i * 3 + 2];
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ (h >>> 15)) & (size - 1);
    for (; ; h = (h + 1) & (size - 1)) {
      const k = table[h];
      if (k < 0) {
        first[count] = i;
        table[h] = id[i] = count++;
        break;
      }
      const o = first[k] * 3;
      if (at[o] === x && at[o + 1] === y && at[o + 2] === z) {
        id[i] = k;
        break;
      }
    }
  }
  return { id, count };
}
/** Smooth normals across edges flatter than the crease angle. */
export function creased(g, deg = 30) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position.array;
  const n = p.length / 9;
  const fn = new Float32Array(n * 3);
  const len = new Float64Array(n);
  const cs = Math.cos((deg * Math.PI) / 180);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = p[o + 3] - p[o];
    const ay = p[o + 4] - p[o + 1];
    const az = p[o + 5] - p[o + 2];
    const bx = p[o + 6] - p[o];
    const by = p[o + 7] - p[o + 1];
    const bz = p[o + 8] - p[o + 2];
    fn[t * 3] = ay * bz - az * by;
    fn[t * 3 + 1] = az * bx - ax * bz;
    fn[t * 3 + 2] = ax * by - ay * bx;
    len[t] = Math.hypot(fn[t * 3], fn[t * 3 + 1], fn[t * 3 + 2]) || 1;
  }
  // the triangles that meet in each place, one list behind the other
  const { id, count } = places(p);
  const from = new Int32Array(count + 1);
  for (let i = 0; i < id.length; i++) from[id[i] + 1]++;
  for (let i = 0; i < count; i++) from[i + 1] += from[i];
  const next = from.slice(0, count);
  const meet = new Int32Array(id.length);
  for (let i = 0; i < id.length; i++) meet[next[id[i]]++] = (i / 3) | 0;
  const out = new Float32Array(p.length);
  for (let t = 0; t < n; t++) {
    const L = len[t];
    const a = fn[t * 3] / L;
    const b = fn[t * 3 + 1] / L;
    const c = fn[t * 3 + 2] / L;
    for (let k = 0; k < 3; k++) {
      let x = 0;
      let y = 0;
      let z = 0;
      const q = id[t * 3 + k];
      for (let e = from[q]; e < from[q + 1]; e++) {
        const s = meet[e];
        if ((fn[s * 3] * a + fn[s * 3 + 1] * b + fn[s * 3 + 2] * c) / len[s] > cs) {
          x += fn[s * 3];
          y += fn[s * 3 + 1];
          z += fn[s * 3 + 2];
        }
      }
      const l = Math.hypot(x, y, z) || 1;
      const o = t * 9 + k * 3;
      out[o] = x / l;
      out[o + 1] = y / l;
      out[o + 2] = z / l;
    }
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}
export const circle = (r, n = 24, cx = 0, cy = 0, a0 = 0, a1 = Math.PI * 2) =>
  Array.from({ length: n + (a1 - a0 < 6.28 ? 1 : 0) }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  });

// ------------------------------------------------------------------ lettering and relief, traced from canvas drawings

function field(draw, w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  draw(g, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const f = new Float32Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = d[i * 4 + 3] / 255;
  return f;
}
/** Outline polygons of a canvas drawing (marching squares, simplified). */
export function trace(draw, w, h, eps = 0.35) {
  const f = field(draw, w, h);
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : f[y * w + x]);
  // inside or outside, with an empty border all around
  const S = w + 2;
  const full = new Uint8Array(S * (h + 2));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (f[y * w + x] > 0.5) full[(y + 1) * S + x + 1] = 1;
  const next = new Map();
  // every grid edge has its own number, so contours always close
  const E = (x, y, v) => ((y + 1) * (w + 3) + x + 1) * 2 + v;
  for (let y = -1; y < h; y++)
    for (let x = -1; x < w; x++) {
      const i = (y + 1) * S + x + 1;
      const k = full[i] | (full[i + 1] << 1) | (full[i + S + 1] << 2) | (full[i + S] << 3);
      if (!k || k === 15) continue;
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      const m = (p, q) => (0.5 - p) / (q - p);
      const T = [E(x, y, 0), [x + m(a, b), y]];
      const R = [E(x + 1, y, 1), [x + 1, y + m(b, c)]];
      const B = [E(x, y + 1, 0), [x + m(d, c), y + 1]];
      const L = [E(x, y, 1), [x, y + m(a, d)]];
      const pairs = {
        1: [[L, T]],
        2: [[T, R]],
        3: [[L, R]],
        4: [[R, B]],
        5: [
          [L, T],
          [R, B],
        ],
        6: [[T, B]],
        7: [[L, B]],
        8: [[B, L]],
        9: [[B, T]],
        10: [
          [T, R],
          [B, L],
        ],
        11: [[B, R]],
        12: [[R, L]],
        13: [[R, T]],
        14: [[T, L]],
      }[k];
      for (const [p, q] of pairs) next.set(p[0], q);
    }
  const polys = [];
  while (next.size) {
    let k = next.keys().next().value;
    const poly = [];
    while (next.has(k)) {
      const q = next.get(k);
      next.delete(k);
      poly.push(q[1]);
      k = q[0];
    }
    if (poly.length > 5) polys.push(rdp(poly, eps));
  }
  return polys.filter((p) => p.length > 2);
}
function rdp(pts, eps) {
  const n = pts.length;
  let far = 0;
  let fd = 0;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const run = (a, b) => {
    let m = 0;
    let k = -1;
    const A = pts[a];
    const B = pts[b % n];
    const dx = B[0] - A[0];
    const dy = B[1] - A[1];
    const l = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / l;
      if (d > m) {
        m = d;
        k = i;
      }
    }
    return m > eps ? [...run(a, k), ...run(k, b)] : [A];
  };
  return [...run(0, far), ...run(far, n)];
}
const area = (p) =>
  p.reduce((s, a, i) => {
    const b = p[(i + 1) % p.length];
    return s + a[0] * b[1] - b[0] * a[1];
  }, 0) / 2;
const inside = (p, [x, y]) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if (p[i][1] > y !== p[j][1] > y && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0])
      c = !c;
  return c;
};
/** Polygons → THREE.Shapes with holes, in metres, y up. */
export function shapes(polys, s, ox, oy) {
  const L = polys.map((p) => ({ p: p.map(([x, y]) => [(x - ox) * s, (oy - y) * s]), a: 0 }));
  L.forEach((o) => (o.a = Math.abs(area(o.p))));
  L.sort((a, b) => b.a - a.a);
  const out = [];
  for (const o of L) {
    const host = out.find((q) => inside(q.p, o.p[0]) && !q.h.some((h) => inside(h, o.p[0])));
    if (host) host.h.push(o.p);
    else out.push({ p: o.p, h: [] });
  }
  return out.map(({ p, h }) => {
    const sh = new THREE.Shape(p.map((q) => new THREE.Vector2(...q)));
    sh.holes = h.map((q) => new THREE.Path(q.map((z) => new THREE.Vector2(...z))));
    return sh;
  });
}
/** Solid 3D lettering, centred on x, baseline at y = 0, cap height `size` metres. */
export function letters(
  str,
  size,
  depth,
  { weight = 800, bevel = size * 0.025, font = FONT, res = 150, track = 0 } = {},
) {
  const c = document.createElement('canvas').getContext('2d');
  const fs = res / 0.72;
  c.font = `${weight} ${fs}px ${font}`;
  if ('letterSpacing' in c) c.letterSpacing = track + 'px';
  const w = Math.ceil(c.measureText(str).width) + 20;
  const h = Math.ceil(res * 1.6);
  const by = res * 1.2;
  const sh = shapes(
    trace(
      (g) => {
        g.font = `${weight} ${fs}px ${font}`;
        if ('letterSpacing' in g) g.letterSpacing = track + 'px';
        g.textBaseline = 'alphabetic';
        g.fillText(str, 10, by);
      },
      w,
      h,
    ),
    size / res,
    w / 2,
    by,
  );
  const parts = sh.map((s) => ext(s, depth, bevel));
  const g = join(parts);
  g.userData.width = ((w - 20) * size) / res;
  return g;
}
export function join(list) {
  let n = 0;
  list = list.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of list) n += g.attributes.position.count;
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    P.set(g.attributes.position.array, o);
    N.set(g.attributes.normal.array, o);
    o += g.attributes.position.array.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return g;
}
/**
 * Sculpted relief: a silhouette that swells towards its middle, mirrored front and back. detail(x, y) in 0…1 adds or
 * carves depth.
 */
export function relief(draw, W, H, { size = 1, depth = 0.3, round = 0.32, detail = null } = {}) {
  const f = field(draw, W, H);
  const INF = 1e9;
  const d = new Float32Array(W * H);
  for (let i = 0; i < d.length; i++) d[i] = f[i] > 0.5 ? INF : 0;
  const S2 = Math.SQRT2;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x) v = Math.min(v, d[i - 1] + 1);
      if (y) {
        v = Math.min(v, d[i - W] + 1);
        if (x) v = Math.min(v, d[i - W - 1] + S2);
        if (x < W - 1) v = Math.min(v, d[i - W + 1] + S2);
      }
      d[i] = v;
    }
  for (let y = H - 1; y >= 0; y--)
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      let v = d[i];
      if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < H - 1) {
        v = Math.min(v, d[i + W] + 1);
        if (x < W - 1) v = Math.min(v, d[i + W + 1] + S2);
        if (x) v = Math.min(v, d[i + W - 1] + S2);
      }
      d[i] = v;
    }
  const R = H * round * 0.5;
  let z = new Float32Array(W * H);
  for (let i = 0; i < z.length; i++) {
    const t = Math.min(1, d[i] / R);
    z[i] = d[i] > 0 ? Math.sqrt(t * (2 - t)) : 0;
  }
  for (let k = 0; k < 5; k++) {
    const o = z.slice();
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (d[i] > 1.5)
          o[i] =
            (z[i] * 4 +
              (z[i - 1] + z[i + 1] + z[i - W] + z[i + W]) * 2 +
              z[i - W - 1] +
              z[i - W + 1] +
              z[i + W - 1] +
              z[i + W + 1]) /
            16;
      }
    z = o;
  }
  if (detail)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (d[i] > 0) z[i] = Math.max(0.02, z[i] + detail(x / W, y / H) * Math.min(1, d[i] / 4));
      }
  const id = new Int32Array(W * H).fill(-1);
  const P = [];
  const s = size / H;
  for (let i = 0; i < z.length; i++)
    if (d[i] > 0) {
      id[i] = P.length / 3;
      P.push(((i % W) - W / 2) * s, (H - ((i / W) | 0)) * s, z[i] * depth * 0.5);
    }
  const nF = P.length / 3;
  for (let i = 0; i < nF; i++) P.push(P[i * 3], P[i * 3 + 1], -P[i * 3 + 2]);
  const I = [];
  for (let y = 0; y < H - 1; y++)
    for (let x = 0; x < W - 1; x++) {
      const a = id[y * W + x];
      const b = id[y * W + x + 1];
      const c = id[(y + 1) * W + x];
      const e = id[(y + 1) * W + x + 1];
      const T = (p, q, r) => {
        if (p >= 0 && q >= 0 && r >= 0) {
          I.push(p, q, r);
          I.push(p + nF, r + nF, q + nF);
        }
      };
      if (a >= 0 && e >= 0) {
        T(a, c, e);
        T(a, e, b);
      } else {
        T(a, c, b);
        T(b, c, e);
      }
    }
  const edge = new Map();
  for (let t = 0; t < I.length; t += 6)
    for (let k = 0; k < 3; k++) {
      const a = I[t + k];
      const b = I[t + ((k + 1) % 3)];
      const q = b * 1e6 + a;
      if (edge.has(q)) edge.delete(q);
      else edge.set(a * 1e6 + b, [a, b]);
    }
  for (const [a, b] of edge.values()) I.push(b, a, a + nF, b, a + nF, b + nF);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/** A picture drawn on a canvas, as a texture. */
export function canvasTex(w, h, draw, { mip = true } = {}) {
  const paint = (fn) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.textBaseline = 'middle';
    fn(g, w, h);
    const s = small(c);
    if (s !== c) c.width = c.height = 0;
    return s;
  };
  const t = spent(new THREE.CanvasTexture(paint(draw)));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = mip;
  if (!mip) t.minFilter = THREE.LinearFilter;
  t.userData = {
    redraw(fn) {
      t.image = paint(fn || draw);
      t.needsUpdate = true;
    },
  };
  return t;
}

// ------------------------------------------------------------------ materials

const PV = [
  ['#include <common>', '#include <common>\nvarying vec3 vOP, vON, vOC;'],
  [
    '#include <begin_vertex>',
    /* glsl */ `
      #include <begin_vertex>
      vOP = position;
      vON = normal;
      vOC = vec3( 0. );
      #ifdef USE_INSTANCING
      vOP = ( instanceMatrix * vec4( position, 1. ) ).xyz;
      vON = mat3( instanceMatrix ) * normal;
      #endif
      #ifdef INTERIOR
      vOC = ( inverse( modelMatrix ) * vec4( cameraPosition, 1. ) ).xyz;
      #endif
    `,
  ],
];
const BOXUV = /* glsl */ `
  varying vec3 vOP, vON, vOC;
  uniform sampler2D uSC, uSN;
  uniform vec4 uSS, uSE;
  vec2 bUV, bDx, bDy;
  vec4 bNr;
  void boxUV() {
    vec3 a = abs( vON ), dx = dFdx( vOP ), dy = dFdy( vOP );
    if ( a.y > max( a.x, a.z ) ) {
      bUV = vOP.xz;
      bDx = dx.xz;
      bDy = dy.xz;
    } else if ( a.x > a.z ) {
      bUV = vOP.zy;
      bDx = dx.zy;
      bDy = dy.zy;
    } else {
      bUV = vOP.xy;
      bDx = dx.xy;
      bDy = dy.xy;
    }
    if ( uSS.w > .5 ) {
      bUV = bUV.yx;
      bDx = bDx.yx;
      bDy = bDy.yx;
    }
    bUV *= uSS.x;
    bDx *= uSS.x;
    bDy *= uSS.x;
  }
  vec3 bumpN( vec3 N, vec3 m, float k ) {
    vec3 q0 = dFdx( -vViewPosition ), q1 = dFdy( -vViewPosition );
    vec3 S = q0 * bDy.y - q1 * bDx.y, T = q1 * bDx.x - q0 * bDy.x;
    float sg = sign( bDx.x * bDy.y - bDx.y * bDy.x );
    return normalize( N + ( normalize( S + 1e-12 ) * m.x + normalize( T + 1e-12 ) * m.y ) * k * sg );
  }
`;
const INTERIOR = /* glsl */ `
  float hh( vec3 p ) { return fract( sin( dot( p, vec3( 12.989, 78.233, 37.719 ) ) ) * 43758.545 ); }
  // rooms behind the glass, traced per pixel: four walls, a ceiling light, furniture-height clutter, blinds
  vec3 room( vec3 p, vec3 rd, vec3 n, vec3 cell, out float lit ) {
    bool X = abs( n.x ) > abs( n.z );
    vec3 q = X ? vec3( p.z, p.y, 0. ) : vec3( p.x, p.y, 0. ),
        d = X ? vec3( rd.z, rd.y, abs( rd.x ) ) : vec3( rd.x, rd.y, abs( rd.z ) );
    d.z = max( d.z, .02 );
    vec2 id = floor( q.xy / cell.xy ), f = q.xy - id * cell.xy;
    float wall = X ? floor( p.x ) : floor( p.z ) + 50.;
    vec3 h3 = vec3( id, wall );
    float r1 = hh( h3 ), r2 = hh( h3 + 7. ), r3 = hh( h3 + 13. );
    float tx = ( d.x > 0. ? cell.x - f.x : f.x ) / max( abs( d.x ), 1e-4 ),
        ty = ( d.y > 0. ? cell.y - f.y : f.y ) / max( abs( d.y ), 1e-4 ), tz = cell.z / d.z,
        t = min( tx, min( ty, tz ) );
    vec3 h = vec3( f, 0. ) + d * t;
    vec3 wc = mix( vec3( .55, .52, .47 ), mix( vec3( .32, .42, .52 ), vec3( .58, .40, .28 ), r2 ), r3 * .7 ), c;
    lit = step( r1, .74 );
    float fall = 1. / ( 1. + .10 * dot( h - cell * vec3( .5, 1., .5 ), h - cell * vec3( .5, 1., .5 ) ) );
    vec3 lamp = mix( vec3( 1., .72, .42 ), vec3( .86, .94, 1. ), step( .55, r2 ) );
    if ( t == ty ) {
      if ( d.y > 0. ) {
        vec2 g = abs( fract( h.xz / vec2( cell.x * .5, cell.z * .34 ) ) - .5 );
        float pn = step( g.x, .30 ) * step( g.y, .16 );
        c = wc * .8 + pn * 7. * lit;
      } else c = vec3( .20, .16, .13 ) * ( .6 + .4 * hh( floor( h.xzx * 2. ) ) );
    } else {
      c = t == tz ? wc : wc * .72;
      float y = h.y / cell.y, u = t == tz ? h.x : h.z;
      float desk = step( y, .30 + .10 * hh( vec3( floor( u * .9 ), id ) ) );
      c = mix( c, vec3( .10, .09, .09 ) * ( .5 + hh( vec3( floor( u * 2. ), floor( h.y * 3. ), r1 ) ) ), desk );
      float pic = step( abs( fract( u * .35 + r1 ) - .5 ), .22 ) * step( abs( y - .58 ), .13 );
      c = mix( c, .5 * vec3( hh( h3 + floor( u * .35 + r1 ) ), hh( h3 + 3. ), hh( h3 + 5. ) ), pic );
    }
    float bl = step( 1. - r3 * r3 * .8, f.y / cell.y );
    c *= fall * 1.4;
    c = mix( c, vec3( .5, .48, .44 ) * ( .35 + .25 * step( .5, fract( f.y * 9. ) ) ), bl );
    return c * lamp;
  }
`;

export class Kit {
  constructor(q, shadows, scene) {
    this.q = q;
    this.shadows = shadows;
    this.scene = scene;
    this.tx = {};
    this.M = {};
    this.lamps = [];
  }
  /** tex(name, srgb): a repeating mip-mapped texture, its picture may still be on the way. */
  load(tex) {
    for (const n of [
      'sandstone',
      'redstone',
      'stone',
      'planks',
      'greywood',
      'marble',
      'concrete',
      'tiles',
      'deck',
      'rockA',
      'rockB',
    ])
      this.tx[n] = { c: tex(n + '_c.webp', true), n: tex(n + '_n.jpg') };
    const flat = (r, g, b) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
      t.needsUpdate = true;
      return t;
    };
    this.tx.flat = { c: flat(255, 255, 255), n: flat(128, 128, 255) };
    const s = (n, t, scale, o) => (this.M[n] = this.surf(t, scale, o));
    s('sand', 'sandstone', 0.42);
    s('red', 'redstone', 0.42);
    s('stone', 'stone', 0.36);
    s('planks', 'planks', 0.42, { bump: 1.2 });
    s('planksV', 'planks', 0.42, { rot: 1, bump: 1.2 });
    s('grey', 'greywood', 0.5, { bump: 1.2 });
    s('greyV', 'greywood', 0.5, { rot: 1, bump: 1.2 });
    s('marble', 'marble', 0.35, { rough: 0.55 });
    s('conc', 'concrete', 0.3);
    s('tiles', 'tiles', 0.42);
    s('deck', 'deck', 0.4, { bump: 1.3 });
    s('plaster', 'concrete', 0.14, { bump: 0.35, rough: 1 });
    s('dressed', 'concrete', 0.16, { bump: 0.45, rough: 1, even: [0.194, 0.164, 0.11, 0.34] });
    s('rock', 'rockA', 0.3);
    s('paint', 'flat', 1, { rough: 0.55 });
    s('matte', 'flat', 1, { rough: 0.9 });
    s('gloss', 'flat', 1, { rough: 0.16 });
    s('metal', 'flat', 1, { rough: 0.34, metal: 1 });
    s('steel', 'flat', 1, { rough: 0.5, metal: 0.9 });
    s('chrome', 'flat', 1, { rough: 0.06, metal: 1 });
    s('rubber', 'flat', 1, { rough: 0.82 });
    s('mpol', 'marble', 0.35, { rough: 0.28, bump: 0.3 });
    this.M.glass = this.window([3.2, 3.4, 4.6]);
    this.M.glassS = this.window([2.2, 2.7, 3.4]);
    this.M.glow = this.glow();
    return this;
  }
  /** even: [mean r, g, b, contrast] evens a photograph out, so the vertex colour is the real colour of the stone. */
  surf(
    t,
    scale,
    { bump = 1, rough = 1, metal = 0, rot = 0, side = THREE.FrontSide, weather = 1, even = [1, 1, 1, 0] } = {},
  ) {
    const T = this.tx[t];
    return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal, side }), {
      key: 'surf',
      uniforms: {
        uSC: { value: T.c },
        uSN: { value: T.n },
        uSS: { value: new THREE.Vector4(scale, bump, t === 'flat' ? 0 : weather, rot) },
        uSE: { value: new THREE.Vector4(...even) },
      },
      vert: PV,
      frag: [
        ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + BOXUV],
        [
          '#include <map_fragment>',
          /* glsl */ `
            boxUV();
            bNr = textureGrad( uSN, bUV, bDx, bDy );
            {
              vec3 a_ = textureGrad( uSC, bUV, bDx, bDy ).rgb;
              if ( uSE.w > 0. ) a_ = mix( vec3( 1. ), a_ / uSE.rgb, uSE.w );
              float w_ = textureLod( uNoise, vWPos.xz * .031 + vWPos.y * .027, 0. ).r * .6
                  + textureLod( uNoise, vWPos.xy * .11 + vWPos.z * .09, 0. ).g * .4;
              diffuseColor.rgb *= a_ * mix( 1., .70 + .58 * w_, uSS.z );
            }
          `,
        ],
        [
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = clamp( roughness * mix( 1., bNr.b * 1.15, uSS.z ), .045, 1. );',
        ],
        ['#include <normal_fragment_maps>', 'if ( uSS.z > 0. ) normal = bumpN( normal, bNr.xyz * 2. - 1., uSS.y );'],
      ],
    });
  }
  /** Reflective glass with rooms behind it. */
  window(cell, { tint = [0.75, 0.9, 1], f0 = 0.09 } = {}) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x05080a, roughness: 0.05, metalness: 0 });
    m.defines = { INTERIOR: 1 };
    return patch(m, {
      key: 'room',
      uniforms: { uCell: { value: V(...cell) }, uTint: { value: V(...tint) }, uGlow: U.uGlow },
      vert: PV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vOP, vON, vOC;
            uniform vec3 uCell, uTint;
            uniform float uGlow;
          ` + INTERIOR,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float lit;
              vec3 rc = room( vOP, normalize( vOP - vOC ), vON, uCell, lit );
              vec3 up = skyIrradiance( vec3( 0., 1., 0. ) ) * .10;
              totalEmissiveRadiance = rc * ( up + lit * uGlow * mix( .02, .34, uNight ) ) * uTint;
            }
          `,
        ],
        [
          '#include <lights_physical_fragment>',
          /* glsl */ `
            #include <lights_physical_fragment>
            material.specularColor = vec3( ${f0.toFixed(3)} );
            material.specularF90 = 1.;
          `,
        ],
      ],
    });
  }
  /** Self-lit colour; vertex colours carry the hue. k scales brightness on screen, independent of exposure. */
  glow(k = 1, { side = THREE.FrontSide, transparent = false, add = false, night = 0 } = {}) {
    const m = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side,
      transparent: transparent || add,
      depthWrite: !(transparent || add),
      blending: add ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const K = { value: k };
    const Nn = { value: night };
    patch(m, {
      key: 'glow' + (add ? 'a' : ''),
      uniforms: { uGlow: U.uGlow, uK: K, uNn: Nn },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uK, uNn;',
        ],
        [
          '#include <opaque_fragment>',
          '#include <opaque_fragment>\ngl_FragColor.rgb *= uK * uGlow * mix( 1., uNight, uNn );',
        ],
        ...(add
          ? [
              [
                '#include <fog_fragment>',
                /* glsl */ `
                  {
                    vec3 z_ = applyFog( vec3( 0. ), vWPos );
                    gl_FragColor.rgb *= max( vec3( 0. ), applyFog( vec3( 1. ), vWPos ) - z_ );
                  }
                `,
              ],
            ]
          : []),
      ],
    });
    m.userData.k = K;
    return m;
  }
  /** Printed panel: readable by day, reflective in headlights at night. */
  print(map, { rough = 0.55, retro = 0.3, side = THREE.FrontSide, transparent = false } = {}) {
    const m = new THREE.MeshStandardMaterial({
      map,
      roughness: rough,
      side,
      transparent,
      alphaTest: transparent ? 0.5 : 0,
    });
    const R = { value: retro };
    return patch(m, {
      key: 'print',
      uniforms: { uGlow: U.uGlow, uRt: R },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uRt;',
        ],
        ['#include <emissivemap_fragment>', 'totalEmissiveRadiance = diffuseColor.rgb * uGlow * uRt * uNight;'],
      ],
    });
  }
}

// ------------------------------------------------------------------ assembling

export class Builder {
  constructor(kit) {
    this.kit = kit;
    this.parts = new Map();
    this.stack = [];
    this.M = new THREE.Matrix4();
  }
  push(x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, s = 1) {
    this.stack.push(this.M.clone());
    this.M.multiply(
      new THREE.Matrix4().compose(
        V(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
        typeof s === 'number' ? V(s, s, s) : V(...s),
      ),
    );
    return this;
  }
  pop() {
    this.M = this.stack.pop();
    return this;
  }
  /**
   * mat: kit material name; geo: geometry; at: [x, y, z, ry, rx, rz, scale]; c: colour hex or linear rgb, or fn(x, y,
   * z) → rgb.
   */
  add(mat, geo, at = [0, 0, 0], c = 0xffffff) {
    this.push(at[0], at[1], at[2], at[3] || 0, at[4] || 0, at[5] || 0, at[6] ?? 1);
    let L = this.parts.get(mat);
    if (!L) this.parts.set(mat, (L = { p: [], n: [], c: [], i: [], k: 0 }));
    const P = geo.attributes.position;
    const N = geo.attributes.normal;
    const n = P.count;
    const m = this.M.elements;
    const nm = new THREE.Matrix3().getNormalMatrix(this.M).elements;
    const p = new Float32Array(n * 3);
    const q = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const rgb = typeof c === 'function' ? null : typeof c === 'number' ? lin(c) : c;
    const flip = this.M.determinant() < 0;
    const pa = P.array;
    const na = N.array;
    for (let i = 0, o = 0; i < n; i++, o += 3) {
      const x = pa[o];
      const y = pa[o + 1];
      const z = pa[o + 2];
      p[o] = m[0] * x + m[4] * y + m[8] * z + m[12];
      p[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      p[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const a = na[o];
      const b = na[o + 1];
      const d = na[o + 2];
      const nx = nm[0] * a + nm[3] * b + nm[6] * d;
      const ny = nm[1] * a + nm[4] * b + nm[7] * d;
      const nz = nm[2] * a + nm[5] * b + nm[8] * d;
      const l = Math.hypot(nx, ny, nz) || 1;
      q[o] = nx / l;
      q[o + 1] = ny / l;
      q[o + 2] = nz / l;
      const e = rgb || c(x, y, z, i);
      col[o] = e[0];
      col[o + 1] = e[1];
      col[o + 2] = e[2];
    }
    const ix = geo.index ? geo.index.array : null;
    const cnt = ix ? ix.length : n;
    const I = new Uint32Array(cnt);
    for (let i = 0; i < cnt; i += 3) {
      const a = ix ? ix[i] : i;
      const b = ix ? ix[i + 1] : i + 1;
      const d = ix ? ix[i + 2] : i + 2;
      I[i] = a + L.k;
      I[i + 1] = (flip ? d : b) + L.k;
      I[i + 2] = (flip ? b : d) + L.k;
    }
    L.p.push(p);
    L.n.push(q);
    L.c.push(col);
    L.i.push(I);
    L.k += n;
    this.pop();
    return this;
  }
  /** A bar from point a to point b, w wide (sideways) and d deep. */
  beam(mat, a, b, w, d = w, c = 0xffffff, r = 0.01) {
    const A = V(...a);
    const B = V(...b);
    const D = B.clone().sub(A);
    const L = D.length();
    const g = r > 0 ? rbox(w, L, d, r, 1) : box(w, L, d);
    const q = new THREE.Quaternion();
    const y = D.normalize();
    const x = Math.abs(y.y) > 0.999 ? V(1, 0, 0) : V(0, 1, 0).cross(y).normalize();
    const z = x.clone().cross(y);
    q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), q, V(1, 1, 1)));
    return this.add(mat, g, [0, 0, 0], c);
  }
  /** Flat polygon through the given points, seen from both sides. */
  poly(mat, pts, c = 0xffffff, two = true) {
    const a = V(...pts[0]);
    const n = V(...pts[1])
      .sub(a)
      .cross(V(...pts[2]).sub(a))
      .normalize();
    const P = [];
    const N = [];
    const I = [];
    const k = pts.length;
    for (const s of two ? [1, -1] : [1])
      for (const p of pts) {
        P.push(...p);
        N.push(n.x * s, n.y * s, n.z * s);
      }
    for (let i = 1; i < k - 1; i++) {
      I.push(0, i, i + 1);
      if (two) I.push(k, k + i + 1, k + i);
    }
    return this.add(mat, mkGeo(P, N, I), [0, 0, 0], c);
  }
  box(mat, w, h, d, at, c, r = 0.03, seg = 1) {
    return this.add(mat, r > 0 ? rbox(w, h, d, r, seg) : box(w, h, d), at, c);
  }
  /** Merge into one mesh per material under `parent`. */
  build(parent, { shadow = true, from = 0, to = 3, reflect = true, mats = {} } = {}) {
    const cat = (A, T) => {
      let n = 0;
      for (const a of A) n += a.length;
      const o = new T(n);
      n = 0;
      for (const a of A) {
        o.set(a, n);
        n += a.length;
      }
      return o;
    };
    const out = {};
    for (const [k, L] of this.parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(cat(L.p, Float32Array), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(cat(L.n, Float32Array), 3));
      g.setAttribute('color', new THREE.BufferAttribute(cat(L.c, Float32Array), 3));
      g.setIndex(new THREE.BufferAttribute(cat(L.i, L.k > 65535 ? Uint32Array : Uint16Array), 1));
      const mat = mats[k] || this.kit.M[k] || k;
      const m = new THREE.Mesh(g, mat);
      g.computeBoundingSphere();
      if (shadow && k !== 'glow') this.kit.shadows.add(m, { from, to });
      if (reflect) m.layers.enable(REFLECT_LAYER);
      parent.add(m);
      out[k] = m;
    }
    this.parts.clear();
    return out;
  }
}
/** Many copies of one geometry. mats: array of Matrix4; colours: array of linear rgb. */
export function instances(kit, geo, mat, list, colors, { shadow = true, from = 0, to = 2, reflect = false } = {}) {
  if (!geo.attributes.color)
    geo.setAttribute(
      'color',
      new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3),
    );
  const m = new THREE.InstancedMesh(geo, typeof mat === 'string' ? kit.M[mat] : mat, list.length);
  list.forEach((x, i) => m.setMatrixAt(i, x));
  if (colors) {
    colors.forEach((c, i) => m.setColorAt(i, new THREE.Color(c[0], c[1], c[2])));
  }
  m.frustumCulled = false;
  if (shadow) kit.shadows.add(m, { from, to });
  if (reflect) m.layers.enable(REFLECT_LAYER);
  return m;
}
export const mat4 = (x, y, z, ry = 0, rx = 0, rz = 0, s = 1) =>
  new THREE.Matrix4().compose(
    V(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    typeof s === 'number' ? V(s, s, s) : V(...s),
  );
/** A flat printed panel. */
export function panel(kit, w, h, tex, opt = {}) {
  const g = new THREE.PlaneGeometry(w, h);
  const m = new THREE.Mesh(g, kit.print(tex, opt));
  if (opt.reflect !== false) m.layers.enable(REFLECT_LAYER);
  return m;
}
export { V, REFLECT_LAYER };
