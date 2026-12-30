// The prepared drive: where the line is, how fast it can be taken, and what the traversal's state is at any point on
// it.
import { TOUR, NODES, STOPS, pathToRoot } from '../graph.js';

const P = TOUR.pts;
const N = P.length;
export const LENGTH = TOUR.len;
const STEP = LENGTH / (N - 1);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

// Heading (in the 3D world's convention: forward = (-sin yaw, -cos yaw)) and curvature, smoothed over a car length.
const YAW = new Float32Array(N);
const CURVE = new Float32Array(N);
{
  let prev = 0;
  for (let i = 0; i < N; i++) {
    const a = P[Math.max(0, i - 3)];
    const b = P[Math.min(N - 1, i + 3)];
    let y = Math.atan2(-(b[0] - a[0]), b[1] - a[1]);
    if (i) y = prev + Math.atan2(Math.sin(y - prev), Math.cos(y - prev));
    YAW[i] = prev = y;
  }
  for (let i = 0; i < N; i++) {
    const a = Math.max(0, i - 4);
    const b = Math.min(N - 1, i + 4);
    CURVE[i] = (YAW[b] - YAW[a]) / ((b - a) * STEP);
  }
}

/** Position, heading and curvature at distance s along the drive. z is the 3D world's z (south positive). */
export function pointAt(s, out = {}) {
  const f = clamp(s / STEP, 0, N - 1.001);
  const i = f | 0;
  const t = f - i;
  out.x = lerp(P[i][0], P[i + 1][0], t);
  out.z = -lerp(P[i][1], P[i + 1][1], t);
  out.yaw = lerp(YAW[i], YAW[i + 1], t);
  out.curve = lerp(CURVE[i], CURVE[i + 1], t);
  return out;
}

/**
 * Fastest comfortable speed at every point, for a car that can pull `grip`, `accel` and `brake` (m/s²) and tops out at
 * `top` (m/s).
 */
export function speedProfile({ top = 30, grip = 6.5, accel = 4.6, brake = 5.2 } = {}) {
  const v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = Math.min(top, Math.sqrt(grip / Math.max(1e-4, Math.abs(CURVE[i]))));
  for (let i = 1; i < N; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] ** 2 + 2 * accel * STEP));
  for (let i = N - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * brake * STEP));
  return (s) => {
    const f = clamp(s / STEP, 0, N - 1.001);
    const i = f | 0;
    return lerp(v[i], v[i + 1], f - i);
  };
}

/**
 * Nearest point of the drive to (x, z) for a car heading `yaw`. Prefers points that go the same way. Returns { s, off,
 * turn }.
 */
export function locate(x, z, yaw, { from = 0, to = LENGTH, near = null } = {}) {
  const i0 = Math.max(0, Math.floor(from / STEP));
  const i1 = Math.min(N - 1, Math.ceil(to / STEP));
  let best = Infinity;
  let at = i0;
  for (let i = i0; i <= i1; i += 2) {
    const d = Math.hypot(P[i][0] - x, -P[i][1] - z);
    if (d > best) continue;
    const c =
      d +
      (yaw === null ? 0 : 7 * (1 - Math.cos(YAW[i] - yaw))) +
      (near === null ? 0 : Math.min(6, Math.abs(i * STEP - near) * 0.01));
    if (c < best) {
      best = c;
      at = i;
    }
  }
  const off = Math.hypot(P[at][0] - x, -P[at][1] - z);
  return {
    s: at * STEP,
    off,
    turn: yaw === null ? 0 : Math.abs(Math.atan2(Math.sin(YAW[at] - yaw), Math.cos(YAW[at] - yaw))),
  };
}

// ---------------------------------------------------------------- the traversal

/** Where each call begins and returns. The car halts for a stop at the moment its call is pushed. */
export const PUSH = {};
export const POP = {};
for (const m of TOUR.marks) (m.type === 'push' ? PUSH : POP)[m.id] = m.s;
export const STOP_LIST = STOPS; // in visiting order

/**
 * What the traversal is doing at distance s: which call is on top, and whether we are going down, looping, or coming
 * back.
 */
export function stateAt(s) {
  let last = TOUR.marks[0];
  let next = null;
  for (const m of TOUR.marks) {
    if (m.s <= s) last = m;
    else {
      next = m;
      break;
    }
  }
  const top = last.type === 'pop' ? NODES[last.id].parent : last.id;
  const leaf = NODES[top].children.length === 0;
  return { top, stack: pathToRoot(top), returning: leaf && last.type === 'push' && s > last.s + 1, next };
}

// ---------------------------------------------------------------- the day

const HOURS = [
  ['start', 6.25],
  ['learn', 6.7],
  ['iiit', 7.3],
  ['chess', 8.4],
  ['compete', 9.4],
  ['leetcode', 10],
  ['codeforces', 11],
  ['codechef', 12.2],
  ['gfg', 13.6],
  ['build', 16.2],
  ['metatradex', 17],
  ['sponsor', 17.7],
  ['work', 18.3],
  ['upstox', 18.55],
  ['coinswitch', 18.9],
  ['skills', 20],
  ['contact', 21.5],
];
/** The clock runs with the drive: sunrise at the gate, late night at the summit. */
export function hourAt(s) {
  for (let i = 1; i < HOURS.length; i++) {
    const a = PUSH[HOURS[i - 1][0]];
    const b = PUSH[HOURS[i][0]];
    if (s <= b) return lerp(HOURS[i - 1][1], HOURS[i][1], clamp((s - a) / (b - a), 0, 1));
  }
  return HOURS[HOURS.length - 1][1];
}
export const hourOf = (id) => HOURS.find((h) => h[0] === id)[1];
