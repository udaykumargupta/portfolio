// What grows where: one density map feeds the forest, the grass, the forest-floor texture, boulders and ferns.
import * as THREE from 'three';
import { ROAD_HALF } from '../graph.js';
import { Env } from './roads.js';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sm = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const P = new Uint8Array(512);
{
  const r = rng(5);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [p[i], p[j]] = [p[j], p[i]];
  }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}
export const noise = (x, y) => {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const f = x - X;
  const g = y - Y;
  const u = f * f * (3 - 2 * f);
  const v = g * g * (3 - 2 * g);
  const h = (a, b) => P[(P[(X + a) & 255] + Y + b) & 255] / 255;
  return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v;
};
export const fbm = (x, y, o = 4) => {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < o; i++) {
    s += a * noise(x, y);
    n += a;
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 4.7;
    a *= 0.5;
  }
  return s / n;
};

/** Places kept clear for landmarks and views: [x, n, radius, softness]. */
export const CLEAR = [];
/** Extra ground treatments: { x, n, r, kind: 'cobble' | 'dirt' | 'lawn' }. */
export const GROUND = [];

export function clearing(x, n) {
  let c = 1;
  for (let i = 0; i < CLEAR.length; i++) {
    const [a, b, r, s] = CLEAR[i];
    const u = x - a;
    const v = n - b;
    const far = r + s;
    // most places are far away: no need for a root there
    if (u * u + v * v < far * far) c = Math.min(c, sm(r, far, Math.hypot(u, v)));
  }
  return c;
}
/** 0…1 forest cover at a point. */
export function forest(terrain, x, n) {
  const z = -n;
  const y = terrain.height(x, z);
  if (y < 1.4) return 0;
  const rd = terrain.road(x, z);
  let f = fbm(x / 95 + 3, n / 95 + 8, 4);
  // open meadows by the lake; woods on the hills, the south side, the east ridge and around the skill tree
  const hill = sm(-60, -170, n) * sm(-40, 60, x) * (1 - sm(230, 330, x)) * 0.35;
  const south = sm(-245, -300, n) * 0.55;
  const east = sm(285, 370, x) * 0.42;
  const north = sm(262, 330, n) * 0.55;
  const west = sm(-262, -330, x) * sm(-150, 40, n) * 0.42;
  const meadow = 0.16;
  f = sm(0.6, 0.4, f + 0.18 - Math.max(meadow, hill, south, east, north, west) * 0.75 - 0.0);
  f *= sm(3.2, 9, rd) * clearing(x, n);
  const s = terrain.normal(x, z, tmp, 2).y;
  return f * sm(0.7, 0.82, s) * (1 - sm(300, 380, y));
}
const tmp = new THREE.Vector3();

/**
 * The land beside and below the bridges, by map cell: [distance from the deck's edge, height of the deck above the
 * ground]. The road's own distance map leaves them out.
 */
function underDecks(terrain) {
  const m = new Map();
  const R = 8;
  for (const d of new Env(terrain).decks)
    for (const [x, n, y] of d.pts)
      for (let j = Math.floor(512 - n - R); j <= 512 - n + R; j++)
        for (let i = Math.floor(x + 512 - R); i <= x + 512 + R; i++) {
          const D = Math.hypot(i + 0.5 - 512 - x, 512 - j - 0.5 - n) - ROAD_HALF;
          const k = j * 1024 + i;
          const o = m.get(k);
          if (D < R - ROAD_HALF && !(o && o[0] <= D)) m.set(k, [D, y - terrain.height(i + 0.5 - 512, j + 0.5 - 512)]);
        }
  return m;
}

/**
 * Build the two maps the shaders read: ground mask (forest floor, cobbles, bare earth) and grass (density, height,
 * dryness).
 */
export function buildMaps(terrain) {
  const W = 1024;
  const mask = new Uint8Array(W * W * 4);
  const grass = new Uint8Array(W * W * 4);
  const F = new Float32Array(257 * 257);
  for (let j = 0; j < 257; j++)
    for (let i = 0; i < 257; i++) F[j * 257 + i] = forest(terrain, i * 4 - 512, 512 - j * 4);
  const fAt = (i, j) => {
    const u = i / 4;
    const v = j / 4;
    const a = u | 0;
    const b = v | 0;
    const f = u - a;
    const g = v - b;
    const k = b * 257 + a;
    return (F[k] * (1 - f) + F[k + 1] * f) * (1 - g) + (F[k + 257] * (1 - f) + F[k + 258] * f) * g;
  };
  const deck = (terrain.under = underDecks(terrain));
  const cob = new Float32Array(W * W);
  const dirt = new Float32Array(W * W);
  const lawn = new Float32Array(W * W);
  for (const g of GROUND) {
    const A = g.kind === 'cobble' ? cob : g.kind === 'dirt' ? dirt : lawn;
    const s = g.soft ?? 1.5;
    const R = g.r + s + 1 + (g.w ? Math.hypot(g.w, g.h) : 0);
    const ca = Math.cos(g.a || 0);
    const sa = Math.sin(g.a || 0);
    for (let j = Math.max(0, Math.floor(512 - g.n - R)); j <= Math.min(W - 1, 512 - g.n + R); j++)
      for (let i = Math.max(0, Math.floor(g.x + 512 - R)); i <= Math.min(W - 1, g.x + 512 + R); i++) {
        const u = i + 0.5 - 512 - g.x;
        const v = 512 - j - 0.5 - g.n;
        const d = g.w
          ? Math.max(Math.abs(u * ca + v * sa) - g.w, Math.abs(v * ca - u * sa) - g.h) + g.r
          : Math.hypot(u, v);
        A[j * W + i] = Math.max(A[j * W + i], sm(g.r + s, g.r - s * 0.3, d));
      }
  }
  for (let j = 0, k = 0; j < W; j++)
    for (let i = 0; i < W; i++, k++) {
      const x = i + 0.5 - 512;
      const z = j + 0.5 - 512;
      const y = terrain.H[j * 1025 + i];
      const rd = terrain.roadD[k];
      const f = fAt(i, j);
      const o = k * 4;
      const sl = Math.abs(terrain.H[j * 1025 + i + 1] - y) + Math.abs(terrain.H[(j + 1) * 1025 + i] - y);
      mask[o] = f * 255;
      mask[o + 1] = cob[k] * 255;
      mask[o + 2] = dirt[k] * 255;
      mask[o + 3] = 255;
      let d =
        sm(0.1, 1.3, rd) *
        sm(0.75, 1.7, y) *
        (1 - sm(0.95, 1.5, sl)) *
        (1 - 0.72 * f) *
        (1 - cob[k]) *
        (1 - sm(0, 0.75, dirt[k]));
      let h = sm(0.3, 5.5, rd) * (1 - 0.5 * f);
      if (lawn[k] > 0) {
        h *= 1 - 0.72 * lawn[k];
      }
      const br = deck.get(k);
      // no blade may reach through a low deck; under a high one the meadow goes on
      if (br) d *= 1 - sm(1.15, 0.35, br[0]) * sm(1.75, 1.2, br[1]);
      grass[o] = d * 255;
      grass[o + 1] = h * 255;
      grass[o + 2] = (1 - sm(0.2, 2.6, rd)) * 160 * (1 - lawn[k]);
      grass[o + 3] = 255;
    }
  const tex = (d) => {
    const t = new THREE.DataTexture(d, W, W);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  return { mask: tex(mask), grass: tex(grass) };
}

/** Plant the trees. */
export function plantForest(terrain, F, q) {
  const r = rng(42);
  const H = (x, n) => terrain.height(x, -n);
  const now = terrain.H;
  let c = 0;
  // the dice are rolled on the ground as it was baked, so every tree keeps its place; it stands on the ground of today,
  // unless that is a cliff or a bridge deck now
  const add = (kind, x, y, n, ...a) => {
    const y0 = H(x, n);
    terrain.H = now;
    const dy = H(x, n) - y0;
    const u = terrain.under?.get(Math.floor(512 - n) * 1024 + Math.floor(x + 512));
    if (!(u && u[0] < 1.4) && !(Math.abs(dy) > 0.05 && terrain.normal(x, -n, tmp, 1).y < 0.62))
      F.add(kind, x, y + dy, -n, ...a);
    terrain.H = terrain.was;
  };
  terrain.H = terrain.was;
  const conifer = (x, n, y) =>
    sm(12, 30, y + 10 * (fbm(x / 60, n / 60, 2) - 0.5)) * 0.8 +
    sm(120, 300, x) * 0.5 +
    sm(-250, -330, n) * 0.6 +
    sm(230, 300, n) * 0.7 +
    sm(-330, -420, x) * 0.4;
  for (let gz = -508; gz < 508; gz += 6.4)
    for (let gx = -508; gx < 508; gx += 6.4) {
      const x = gx + r() * 6.4;
      const n = gz + r() * 6.4;
      const f = forest(terrain, x, n);
      const p = r();
      if (f * 0.8 < p) continue;
      const y = H(x, n);
      const rd = terrain.road(x, -n);
      const big = r();
      if (conifer(x, n, y) > r()) {
        const t = big < 0.32 ? 'firA' : big < 0.62 ? 'firB' : big < 0.84 ? 'firC' : 'firD';
        // their branches reach far down: close to the road only smaller ones, or they would hang over it
        const room = (rd - 0.3) / (big < 0.32 ? 3.3 : big < 0.62 ? 3.5 : 2.2);
        add(t, x, y - 0.1, n, Math.min(0.82 + r() * 0.5, Math.max(0.5, room)), r() * 6.28, r(), r());
        c++;
      } else if (rd > 6.5 && r() < 0.42) {
        add(r() < 0.13 ? 'bloom' : 'leafy', x, y - 0.15, n, 0.42 + r() * 0.4, r() * 6.28, r(), r());
        c++;
      } else if (r() < 0.5) {
        add('firD', x, y - 0.1, n, 0.5 + r() * 0.6, r() * 6.28, r(), r());
        c++;
      }
    }
  // lone trees in the meadows
  for (let i = 0; i < 260; i++) {
    const x = -440 + r() * 820;
    const n = -300 + r() * 560;
    const rd = terrain.road(x, -n);
    const y = H(x, n);
    if (
      rd < 8 ||
      y < 2 ||
      y > 40 ||
      clearing(x, n) < 0.95 ||
      forest(terrain, x, n) > 0.1 ||
      terrain.normal(x, -n, tmp, 2).y < 0.9 ||
      r() < 0.45
    )
      continue;
    add(r() < 0.35 ? 'bloom' : 'leafy', x, y - 0.15, n, 0.45 + r() * 0.35, r() * 6.28, r(), r());
    c++;
  }
  // slopes beyond the playable valley: only ever seen from afar
  const far = q.name === 'low' ? 0.5 : 1;
  for (let i = 0; i < 9000 * far; i++) {
    const a = r() * 6.283;
    const d = 512 + Math.pow(r(), 1.5) * 620;
    const x = Math.cos(a) * d * 1.05;
    const n = Math.sin(a) * d * 1.05;
    if (Math.max(Math.abs(x), Math.abs(n)) < 511) continue;
    const y = H(x, n);
    if (y > 290 || y < 2) continue;
    if (terrain.normal(x, -n, tmp, 8).y < 0.76 || fbm(x / 170, n / 170, 3) < 0.47) continue;
    add(r() < 0.5 ? 'firA' : 'firB', x, y - 0.4, n, 0.95 + r() * 0.6, r() * 6.28, r(), r());
    c++;
  }
  terrain.H = now;
  terrain.was = null;
  F.finish();
  return c;
}
