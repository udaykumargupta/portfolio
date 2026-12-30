// The world is a tree, and the road through it is that tree's depth-first traversal.
//
// Coordinates here are plan metres: x = east, n = north. The 3D world uses y up and z = -n.
// Traffic keeps left and roundabouts turn clockwise (it's India), so "always take the first exit
// you haven't taken" is exactly a left-to-right DFS.
//
// Pure maths, no DOM and no three.js, so a script that prepares the terrain can use it as well as the game.

export const LANE = 1.85; // lane centre offset from the road centreline
export const ROAD_HALF = 3.7; // half width of a two-lane road
export const RING_HALF = 3.5; // half width of a one-way roundabout

// children are listed in visiting order (clockwise from the way you came in)
export const NODES = {
  start: { x: -335, n: -212, y: 5.2, kind: 'start', fn: 'start', parent: null },
  learn: { x: -178, n: -214, y: 6.4, kind: 'junction', fn: 'learn', parent: 'start', R: 14 },
  iiit: { x: -222, n: -132, y: 5.4, kind: 'stop', fn: 'iiitKota', parent: 'learn', R: 13 },
  chess: { x: -128, n: -140, y: 5.6, kind: 'stop', fn: 'chess', parent: 'learn', R: 17.5 },
  compete: { x: 104, n: -218, y: 40, kind: 'junction', fn: 'compete', parent: 'learn', R: 17 },
  leetcode: { x: 22, n: -172, y: 34, kind: 'stop', fn: 'leetcode', parent: 'compete', R: 15 },
  codeforces: { x: 72, n: -130, y: 27, kind: 'stop', fn: 'codeforces', parent: 'compete', R: 13.5 },
  codechef: { x: 142, n: -132, y: 27.5, kind: 'stop', fn: 'codechef', parent: 'compete', R: 13.5 },
  gfg: { x: 194, n: -180, y: 36.5, kind: 'stop', fn: 'geeksforgeeks', parent: 'compete', R: 14 },
  build: { x: 268, n: 118, y: 8.6, kind: 'junction', fn: 'build', parent: 'compete', R: 15 },
  metatradex: { x: 206, n: 62, y: 2.9, kind: 'stop', fn: 'metaTradeX', parent: 'build', R: 13.5 },
  sponsor: { x: 158, n: 128, y: 2.7, kind: 'stop', fn: 'sponsorConnect', parent: 'build', R: 13 },
  work: { x: -150, n: 205, y: 9.0, kind: 'junction', fn: 'work', parent: 'build', R: 16 },
  upstox: { x: -118, n: 128, y: 5.0, kind: 'stop', fn: 'upstox', parent: 'work', R: 13.5 },
  coinswitch: { x: -222, n: 148, y: 6.0, kind: 'stop', fn: 'coinswitch', parent: 'work', R: 14 },
  skills: { x: -322, n: 112, y: 14.5, kind: 'stop', fn: 'skills', parent: 'work', R: 19 },
  contact: { x: -398, n: -34, y: 58, kind: 'end', fn: 'contact', parent: 'skills', R: 14 },
};
for (const id in NODES) {
  NODES[id].id = id;
  NODES[id].children = [];
}
for (const id in NODES) if (NODES[id].parent) NODES[NODES[id].parent].children.push(id);

// Control points of each road between its two node centres.
const VIA = {
  'start>learn': [[-262, -223]],
  'learn>iiit': [[-199, -178]],
  'learn>chess': [[-150, -182]],
  'learn>compete': [
    [-112, -237],
    [-34, -252],
    [40, -243],
  ],
  'compete>leetcode': [[64, -199]],
  'compete>codeforces': [[92, -178]],
  'compete>codechef': [[120, -178]],
  'compete>gfg': [[146, -206]],
  'compete>build': [
    [188, -249],
    [274, -226],
    [330, -152],
    [341, -72],
    [333, -8],
    [319, 58],
  ],
  'build>metatradex': [[238, 94]],
  'build>sponsor': [[214, 120]],
  'build>work': [
    [262, 183],
    [203, 226],
    [112, 233],
    [22, 217],
    [-60, 217],
  ],
  'work>upstox': [[-138, 168]],
  'work>coinswitch': [[-184, 172]],
  'work>skills': [
    [-214, 220],
    [-284, 196],
  ],
  'skills>contact': [
    [-372, 86],
    [-430, 62],
    [-458, 6],
    [-452, -62],
    [-412, -86],
  ],
};
// Stretches carried by a bridge instead of an embankment: fractions of the road's length.
const BRIDGES = { 'build>sponsor': [0.3, 0.8, 'timber'], 'compete>build': [0.565, 0.62, 'stone'] };

export const DFS = [];
(function dfs(id) {
  DFS.push(id);
  NODES[id].children.forEach(dfs);
})('start');
export const STOPS = DFS.filter((id) => NODES[id].kind === 'stop' || NODES[id].kind === 'end');
export const pathToRoot = (id) => {
  const p = [];
  for (let k = id; k; k = NODES[k].parent) p.unshift(k);
  return p;
};

// ---------------------------------------------------------------- curves

const lerp = (a, b, t) => a + (b - a) * t;
function catmull(P, step) {
  // centripetal Catmull-Rom, resampled evenly
  const pts = [P[0].map((v, k) => 2 * v - P[1][k]), ...P, P[P.length - 1].map((v, k) => 2 * v - P[P.length - 2][k])];
  const raw = [];
  for (let i = 1; i < pts.length - 2; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1], pts[i], pts[i + 1], pts[i + 2]];
    const d = (a, b) => Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1])) || 1e-3;
    const t0 = 0;
    const t1 = t0 + d(p0, p1);
    const t2 = t1 + d(p1, p2);
    const t3 = t2 + d(p2, p3);
    for (let j = 0; j < 48; j++) {
      const t = lerp(t1, t2, j / 48);
      const q = [0, 0];
      for (let k = 0; k < 2; k++) {
        const a1 = ((t1 - t) / (t1 - t0)) * p0[k] + ((t - t0) / (t1 - t0)) * p1[k];
        const a2 = ((t2 - t) / (t2 - t1)) * p1[k] + ((t - t1) / (t2 - t1)) * p2[k];
        const a3 = ((t3 - t) / (t3 - t2)) * p2[k] + ((t - t2) / (t3 - t2)) * p3[k];
        const b1 = ((t2 - t) / (t2 - t0)) * a1 + ((t - t0) / (t2 - t0)) * a2;
        const b2 = ((t3 - t) / (t3 - t1)) * a2 + ((t - t1) / (t3 - t1)) * a3;
        q[k] = ((t2 - t) / (t2 - t1)) * b1 + ((t - t1) / (t2 - t1)) * b2;
      }
      raw.push(q);
    }
  }
  raw.push(P[P.length - 1].slice());
  return resample(raw, step);
}
export function resample(raw, step) {
  const L = [0];
  for (let i = 1; i < raw.length; i++)
    L.push(L[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = L[L.length - 1];
  const n = Math.max(2, Math.round(total / step));
  const out = [];
  for (let i = 0, j = 0; i <= n; i++) {
    const s = (total * i) / n;
    while (j < L.length - 2 && L[j + 1] < s) j++;
    const t = (s - L[j]) / (L[j + 1] - L[j] || 1);
    out.push(raw[j].map((v, k) => lerp(v, raw[j + 1][k], t)));
  }
  return out;
}
const TAU = Math.PI * 2;
// angle in the (x, z) plane; clockwise from above is +
const ang = (node, p) => Math.atan2(-(p[1] - node.n), p[0] - node.x);
const onRing = (node, a, r = node.R) => [node.x + r * Math.cos(a), node.n - r * Math.sin(a)];
const left = (dx, dn) => {
  const l = Math.hypot(dx, dn) || 1;
  return [-dn / l, dx / l];
}; // left of travel, in (x, n)

// ---------------------------------------------------------------- roads

/** Centrelines, one per tree edge. Point = [x, n]. Heights are added by the terrain. */
export const EDGES = Object.keys(VIA).map((key) => {
  const [a, b] = key.split('>');
  const A = NODES[a];
  const B = NODES[b];
  const full = catmull([[A.x, A.n], ...VIA[key], [B.x, B.n]], 1);
  const ra = A.R || 0;
  const rb = B.R || 0;
  let i0 = 0;
  let i1 = full.length - 1;
  while (Math.hypot(full[i0][0] - A.x, full[i0][1] - A.n) < ra) i0++;
  while (Math.hypot(full[i1][0] - B.x, full[i1][1] - B.n) < rb) i1--;
  const pts = full.slice(i0, i1 + 1);
  const s = [0];
  for (let i = 1; i < pts.length; i++)
    s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = s[s.length - 1];
  const br = BRIDGES[key];
  return { key, a, b, pts, s, len, bridge: br ? { from: br[0] * len, to: br[1] * len, style: br[2] } : null };
});
export const edgeOf = (a, b) => EDGES.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));

function lanePts(edge, forward) {
  // left-hand lane, in travel order
  const src = forward ? edge.pts : edge.pts.slice().reverse();
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const p = src[Math.max(0, i - 1)];
    const q = src[Math.min(src.length - 1, i + 1)];
    const l = left(q[0] - p[0], q[1] - p[1]);
    out.push([src[i][0] + l[0] * LANE, src[i][1] + l[1] * LANE]);
  }
  return out;
}
const bezier = (p0, p1, p2, p3, n) => {
  const o = [];
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const u = 1 - t;
    o.push([0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]));
  }
  return o;
};

/**
 * The drive: one continuous line that follows the DFS, keeping left, looping round every leaf and coming back.
 * Returns { pts:[[x,n]…] every 0.5 m, s, len, marks:[{ s, type:'push'|'visit'|'pop', id }] }.
 */
export const TOUR = (() => {
  const raw = [];
  const marks = [];
  const add = (p) => raw.push(p);
  const mark = (type, id) => marks.push({ i: raw.length, type, id });
  const TRIM = 9.5;
  const DELTA = 0.62;
  let ringFrom = null; // { node, a } where we are on the current ring
  const enter = (node, lane) => {
    // lane → ring
    let k = lane.length - 1;
    while (k > 1 && Math.hypot(lane[k][0] - node.x, lane[k][1] - node.n) < node.R + TRIM) k--;
    for (let i = 0; i <= k; i++) add(lane[i]);
    return lane[k];
  };
  const curveOn = (node, p, dir, a) => {
    // bezier from p (heading dir) onto ring at angle a
    const q = onRing(node, a);
    const t = [-Math.sin(a), -Math.cos(a)];
    bezier(p, [p[0] + dir[0] * 5, p[1] + dir[1] * 5], [q[0] - t[0] * 5, q[1] - t[1] * 5], q, 14).forEach(add);
    add(q);
  };
  const arc = (node, a0, a1) => {
    const n = Math.max(1, Math.round(((a1 - a0) * node.R) / 0.6));
    for (let i = 1; i <= n; i++) add(onRing(node, a0 + ((a1 - a0) * i) / n));
  };
  const travel = (from, to) => {
    // leave `from`'s ring (if any), drive the edge, arrive on `to`'s ring
    const e = edgeOf(from, to);
    const fwd = e.a === from;
    const A = NODES[from];
    const Bn = NODES[to];
    const lane = lanePts(e, fwd);
    let k = 0;
    if (A.R) {
      while (k < lane.length - 2 && Math.hypot(lane[k][0] - A.x, lane[k][1] - A.n) < A.R + TRIM) k++;
      const out = ang(A, fwd ? e.pts[0] : e.pts[e.pts.length - 1]);
      let gap = (((out - ringFrom.base) % TAU) + TAU) % TAU;
      if (gap < 0.02) gap = TAU;
      const d = Math.min(DELTA, gap * 0.42);
      const a0 = ringFrom.base + d;
      const a1 = ringFrom.base + gap - d;
      curveOn(A, ringFrom.p, ringFrom.dir, a0);
      arc(A, a0, a1);
      const t = [-Math.sin(a1), -Math.cos(a1)];
      const q = onRing(A, a1);
      const p = lane[k];
      const nx = lane[k + 1];
      const l = Math.hypot(nx[0] - p[0], nx[1] - p[1]) || 1;
      bezier(
        q,
        [q[0] + t[0] * 5, q[1] + t[1] * 5],
        [p[0] - ((nx[0] - p[0]) / l) * 5, p[1] - ((nx[1] - p[1]) / l) * 5],
        p,
        14,
      ).forEach(add);
    }
    const last = enter(Bn, lane.slice(k));
    const prev = raw[raw.length - 2];
    const l = Math.hypot(last[0] - prev[0], last[1] - prev[1]) || 1;
    ringFrom = {
      p: last,
      dir: [(last[0] - prev[0]) / l, (last[1] - prev[1]) / l],
      base: ang(Bn, fwd ? e.pts[e.pts.length - 1] : e.pts[0]),
    };
  };
  (function dfs(id) {
    mark('push', id);
    const node = NODES[id];
    for (const c of node.children) {
      travel(id, c);
      dfs(c);
      if (NODES[c].children.length === 0 && NODES[c].kind !== 'end') {
        travel(c, id);
        mark('pop', c);
      }
    }
    if (node.kind === 'end') {
      const a0 = ringFrom.base + DELTA;
      curveOn(node, ringFrom.p, ringFrom.dir, a0);
      arc(node, a0, a0 + 2.35);
    }
  })('start');
  // smooth out the joints, then resample every half metre
  let pts = resample(raw, 0.5);
  for (let pass = 0; pass < 3; pass++) {
    const W = 5;
    const src = pts;
    pts = src.map((_, i) => {
      let x = 0;
      let n = 0;
      let w = 0;
      for (let j = -W; j <= W; j++) {
        const q = src[Math.min(src.length - 1, Math.max(0, i + j))];
        const g = W + 1 - Math.abs(j);
        x += q[0] * g;
        n += q[1] * g;
        w += g;
      }
      return [x / w, n / w];
    });
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = cum[cum.length - 1];
  const rawCum = [0];
  for (let i = 1; i < raw.length; i++)
    rawCum.push(rawCum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const scale = len / rawCum[rawCum.length - 1];
  return {
    pts,
    s: cum,
    len,
    marks: marks.map((m) => ({ type: m.type, id: m.id, s: rawCum[Math.min(m.i, rawCum.length - 1)] * scale })),
  };
})();
