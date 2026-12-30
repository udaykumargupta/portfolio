// Lighter copies of the landmarks for when they are far away, and view culling for groups of repeated parts.
import * as THREE from 'three';

/**
 * The same mesh with fewer triangles: corners that fall into one small cell and face the same way become one. Only the
 * index is new.
 */
export function thin(geo, cell) {
  const P = geo.attributes.position;
  const N = geo.attributes.normal;
  const n = P.count;
  const I = geo.index ? geo.index.array : null;
  const count = I ? I.length : n;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const b = geo.boundingBox;
  const ny = Math.ceil((b.max.y - b.min.y) / cell) + 2;
  const nz = Math.ceil((b.max.z - b.min.z) / cell) + 2;
  const first = new Map();
  const rep = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const x = Math.round((P.getX(i) - b.min.x) / cell);
    const y = Math.round((P.getY(i) - b.min.y) / cell);
    const z = Math.round((P.getZ(i) - b.min.z) / cell);
    const f = N
      ? (Math.round(N.getX(i) * 1.2) + 1) * 9 + (Math.round(N.getY(i) * 1.2) + 1) * 3 + Math.round(N.getZ(i) * 1.2) + 1
      : 0;
    const key = ((x * ny + y) * nz + z) * 27 + f;
    let r = first.get(key);
    if (r === undefined) first.set(key, (r = i));
    rep[i] = r;
  }
  const out = new (n > 65535 ? Uint32Array : Uint16Array)(count);
  let k = 0;
  for (let i = 0; i < count; i += 3) {
    const a = rep[I ? I[i] : i];
    const c = rep[I ? I[i + 1] : i + 1];
    const d = rep[I ? I[i + 2] : i + 2];
    if (a === c || c === d || a === d || flat(P, a, c, d)) continue;
    out[k++] = a;
    out[k++] = c;
    out[k++] = d;
  }
  const g = new THREE.BufferGeometry();
  for (const a in geo.attributes) g.setAttribute(a, geo.attributes[a]);
  g.setIndex(new THREE.BufferAttribute(out.slice(0, k), 1));
  g.boundingBox = b;
  g.boundingSphere = geo.boundingSphere;
  return g;
}
/** Drop the corners no triangle uses any more. */
export function compact(geo) {
  const I = geo.index.array;
  const n = geo.attributes.position.count;
  const to = new Int32Array(n).fill(-1);
  const from = [];
  for (let i = 0; i < I.length; i++)
    if (to[I[i]] < 0) {
      to[I[i]] = from.length;
      from.push(I[i]);
    }
  if (from.length > n * 0.9) return geo;
  const g = new THREE.BufferGeometry();
  const ix = new (from.length > 65535 ? Uint32Array : Uint16Array)(I.length);
  for (let i = 0; i < I.length; i++) ix[i] = to[I[i]];
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  for (const k in geo.attributes) {
    const a = geo.attributes[k];
    const s = a.itemSize;
    if (a.isInstancedBufferAttribute) {
      g.setAttribute(k, a);
      continue;
    }
    const A = new a.array.constructor(from.length * s);
    for (let i = 0; i < from.length; i++) for (let j = 0; j < s; j++) A[i * s + j] = a.array[from[i] * s + j];
    g.setAttribute(k, new THREE.BufferAttribute(A, s, a.normalized));
  }
  g.boundingBox = geo.boundingBox;
  g.boundingSphere = geo.boundingSphere;
  return g;
}
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const flat = (P, i, j, k) => {
  _a.fromBufferAttribute(P, i);
  _b.fromBufferAttribute(P, j).sub(_a);
  _c.fromBufferAttribute(P, k).sub(_a);
  return _b.cross(_c).lengthSq() < 1e-10;
}; // corners in different cells can still share one spot

const NEAR = 110;
const WIDE = 300;
const CELL = [0.11, 0.3];
const _s = new THREE.Sphere();

export class Far {
  constructor(shadows, k = 1) {
    this.shadows = shadows;
    this.k = k;
    this.light = k < 0.7;
    this.parts = [];
    this.todo = [];
    this.turn = 0;
    this.made = new Map();
  }
  /** Take over a finished group: everything in it that is plain, still geometry gets lighter copies later on. */
  add(root, { cull = true, room = 0 } = {}) {
    const mid = root.getWorldPosition(new THREE.Vector3());
    mid.y += 8;
    root.traverse((m) => {
      if (!m.isMesh || !m.geometry.attributes.position) return;
      const g = m.geometry;
      const tris = ((g.index ? g.index.count : g.attributes.position.count) / 3) * (m.isInstancedMesh ? m.count : 1);
      if (m.isInstancedMesh && cull && !m.frustumCulled) {
        m.computeBoundingSphere();
        const s = m.boundingSphere;
        if (room) {
          const c = m.worldToLocal(_a.copy(mid));
          s.radius = Math.max(room, s.radius > 0 ? c.distanceTo(s.center) + s.radius : 0);
          s.center.copy(c);
        }
        m.frustumCulled = true;
      } // parts that fly about stay within their landmark
      if (
        g.isInstancedBufferGeometry ||
        !g.attributes.normal ||
        !g.index ||
        g.drawRange.count !== Infinity ||
        tris < 1500 ||
        m.userData.whole
      )
        return;
      if (!g.boundingSphere) g.computeBoundingSphere();
      this.todo.push({ m, g: [g, null, null], r: g.boundingSphere.radius, lv: 0 });
    });
  }
  /** Make the lighter copies a few milliseconds at a time. */
  work(ms = 3) {
    const t = performance.now();
    while (this.todo.length && performance.now() - t < ms) {
      const p = this.todo.pop();
      const many = p.m.isInstancedMesh;
      if (this.light) {
        const k = p.g[0];
        let v = this.made.get(k);
        if (!v) this.made.set(k, (v = compact(thin(k, many ? Math.min(0.05, p.r * 0.5) : 0.03))));
        p.m.geometry = p.g[0] = v;
      }
      for (const i of [0, 1]) p.g[i + 1] = thin(p.g[0], many ? Math.min(CELL[i], p.r * (i ? 0.9 : 0.5)) : CELL[i]);
      const c = this.shadows.of?.get(p.m);
      if (c) {
        c.lite = p.g[1];
        c.liteFrom = this.light ? 0 : 2;
      }
      this.parts.push(p);
    }
    return this.todo.length;
  }
  /** Give the moving parts of a car simpler shadows. */
  shade(root, cell = 0.03) {
    root.traverse((m) => {
      const c = m.isMesh && this.shadows.of?.get(m);
      if (c && !m.isInstancedMesh && m.geometry.index && m.geometry.index.count > 1500) {
        c.lite = thin(m.geometry, cell);
        c.liteFrom = 0;
      }
    });
  }
  /** Swap copies in and out by distance; a third of them each frame. */
  update(eye) {
    const n = this.parts.length;
    this.turn = (this.turn + 1) % 3;
    for (let i = this.turn; i < n; i += 3) {
      const p = this.parts[i];
      const m = p.m;
      _s.copy(m.isInstancedMesh && m.boundingSphere ? m.boundingSphere : p.g[0].boundingSphere).applyMatrix4(
        m.matrixWorld,
      );
      const d = (_s.center.distanceTo(eye) - _s.radius) / this.k;
      const h = 6;
      const lv = d < NEAR - (p.lv > 0 ? h : 0) ? 0 : d < WIDE - (p.lv > 1 ? h * 2 : 0) ? 1 : 2;
      if (lv !== p.lv) {
        p.lv = lv;
        m.geometry = p.g[lv];
      }
    }
  }
}
