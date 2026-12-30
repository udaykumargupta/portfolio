// The camera crew. Every shot is an object with update(dt, out); the director decides which one runs, cuts or blends
// between them, keeps lenses out of hills and trees, and slides the picture aside when a card covers part of the
// screen.
import * as THREE from 'three';
import { U } from '../gfx/shared.js';
import { pointAt, speedProfile, LENGTH } from './tour.js';

const { clamp, lerp, smoothstep, degToRad: rad } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const damp = (a, b, k, dt) => b + (a - b) * Math.exp(-k * dt);
// how much of the car's turn the camera behind it catches up with in dt seconds, at speed v
const lag = (v, dt) => 1 - Math.exp(-dt * (3.2 + Math.abs(v) * 0.11));
const UP = V(0, 1, 0);
const STEPS = 64; // places looked at along a flight
const [POST, PLANT, SOLID] = [1, 2, 4];

export class Director {
  constructor(world, car, input, { calm = false } = {}) {
    this.W = world;
    this.cam = world.cam;
    this.car = car;
    this.input = input;
    this.calm = calm;
    this.out = { pos: V(), look: V(), fov: 55, roll: 0, focus: 0, blur: 0 };
    this.prev = { pos: V(), look: V(), fov: 55, roll: 0, focus: 0, blur: 0 };
    this.shot = null;
    this.old = null;
    this.t = 1;
    this.dur = 1;
    this.age = 0;
    this.shift = [0, 0];
    this.want = [0, 0];
    this.shake = 0;
    this.kind = '';
    this.solids = [];
    this.shown = { pos: V(), look: V(), fov: 45, roll: 0, focus: 10, blur: 0 }; // what the last picture was taken with
  }

  // ---------------------------------------------------------------- choosing
  /** Switch to a shot. blend = seconds; 0 cuts. */
  go(kind, shot, blend = 0) {
    this.swing = this.bend = null;
    if (blend > 0 && this.shot) {
      this.turnIn = this.kind === 'reading' && kind !== 'reading' ? 1.9 : 1; // leaving a stop, turn first
      if (kind === 'reading') this.bend = this.detour(this.cam.position, shot);
      // still on the way to a stop: go on from where the lens is, not from where that move would have ended
      this.old = this.old && kind === 'reading' ? this.still() : this.shot;
      this.t = 0;
      this.dur = blend;
    } else {
      this.old = null;
      this.t = 1;
      this.W.force = true;
    }
    this.shot = shot;
    this.kind = kind;
    this.age = 0;
  }
  /** The last picture, standing still. */
  still() {
    const { pos, look, ...rest } = this.shown;
    const p = pos.clone();
    const l = look.clone();
    return {
      update: (dt, o) => {
        o.pos.copy(p);
        o.look.copy(l);
        Object.assign(o, rest);
      },
    };
  }
  /** Seconds until the move to this shot is over. */
  get left() {
    return this.old ? (1 - this.t) * this.dur : 0;
  }
  /**
   * From the view of a stop back to the car: swing round it, slowly enough to watch. If something stands in the way,
   * the turn would be too far or the car would be out of the picture for more than a second, cut. route(t) tells where
   * on the route the car will be in t seconds.
   */
  depart(kind, shot, route) {
    const c = this.car;
    const a = { pos: this.out.pos.clone(), look: this.out.look.clone() };
    const b = { pos: V(), look: V() };
    shot.update(0, b);
    const [pos, look] = [b.pos.clone(), b.look.clone()];
    const at = pointAt(route(0), {});
    const p = {};
    // half the picture, as tangents: see update()
    const asp = innerWidth / innerHeight;
    const high = Math.tan(rad(54) / 2) * clamp(1.45 / asp, 1, 1.7);
    const wide = high * asp;
    const car = V();
    for (const [time, out] of [
      [1.7, 0],
      [2.2, 0],
      [2.7, 0],
      [2.2, 2.5],
      [2.7, 2.5],
      [2.2, -2],
      [2.7, -2],
    ]) {
      const S = { out };
      const last = V();
      const dt = time / STEPS;
      const was = { ...at };
      let late = 0;
      let lost = 0;
      const ok = this.open((k, q) => {
        // the car moves off meanwhile, and the view behind it with it, turning a little later
        pointAt(route(time * k), p);
        const turn = p.yaw - at.yaw;
        if (k) late += (turn - late) * lag(Math.hypot(p.x - was.x, p.z - was.z) / dt, dt);
        Object.assign(was, p);
        for (const [v, w, t] of [
          [pos, b.pos, late],
          [look, b.look, turn],
        ]) {
          const x = v.x - c.x;
          const z = v.z - c.z;
          w.x = p.x + x * Math.cos(t) + z * Math.sin(t);
          w.z = p.z - x * Math.sin(t) + z * Math.cos(t);
        }
        this.swung(a, b, p, ease(k), S, q, _d);
        const rate = k ? (_d.angleTo(last) * 57.3) / (time / STEPS) : 0;
        last.copy(_d);
        car.set(p.x - q.x, this.ground(p.x, p.z) + 0.7 - q.y, p.z - q.z);
        const [x, z] = [_d.x, _d.z].map((v) => v / Math.hypot(_d.x, _d.z));
        const far = car.x * x + car.z * z;
        const up = (car.y - (far * _d.y) / Math.hypot(_d.x, _d.z)) / far;
        if (far < 0.5 || Math.abs(car.x * z - car.z * x) > far * wide || Math.abs(up) > high) lost += dt;
        return rate < 80 && lost < 1.1;
      }, 0.8);
      if (!ok) continue;
      this.go(kind, shot, time);
      this.swing = { out };
      return;
    }
    this.go(kind, shot);
  }
  /**
   * A lens on its way from view a to view b, both of the car at c: angle, distance and height change evenly, and the
   * car comes to the middle of the picture. S.out: metres to swerve outwards half way. S also remembers the turns, so
   * that they never jump by a full circle.
   */
  swung(a, b, c, k, S, pos, dir) {
    const near = (x, ref) => ref + wrap(x - ref);
    const from = Math.atan2(a.pos.x - c.x, a.pos.z - c.z);
    S.way = near(Math.atan2(b.pos.x - c.x, b.pos.z - c.z) - from, S.way ?? 0);
    const r =
      lerp(Math.hypot(a.pos.x - c.x, a.pos.z - c.z), Math.hypot(b.pos.x - c.x, b.pos.z - c.z), k) +
      S.out * Math.sin(Math.PI * k);
    const at = from + S.way * k;
    pos.set(c.x + Math.sin(at) * r, lerp(a.pos.y, b.pos.y, k), c.z + Math.cos(at) * r);
    const [ya, pa] = heading(a);
    const [yb, pb] = heading(b);
    S.yaw = near(yb - ya, S.yaw ?? S.way + wrap(from + Math.PI - ya));
    let yaw = ya + S.yaw * k;
    let pitch = lerp(pa, pb, k);
    const [x, z] = [c.x - pos.x, c.z - pos.z];
    const d = Math.hypot(x, z);
    // turn to the car a little sooner than to the view behind it, unless the lens passes right beside it
    const w = smoothstep(k, 0, 0.4) * (1 - smoothstep(k, 0.4, 1)) * smoothstep(d, 4, 11) * 0.8;
    const turn = Math.atan2(x, z) - yaw;
    yaw += wrap(turn) * w * Math.max(0, Math.cos(turn));
    pitch += (Math.atan2((c.y ?? this.ground(c.x, c.z)) + 1.2 - pos.y, d) - pitch) * w;
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  }
  /**
   * Is a flight clear of hills, posts and trunks? way(k, q) sets the place at k (0 to 1) and may return false itself.
   */
  open(way, room) {
    const q = V();
    for (let i = 0; i <= STEPS; i++) {
      const k = i / STEPS;
      if (way(k, q) === false) return false;
      const h = this.ground(q.x, q.z);
      if (k > 0.1 && k < 0.95 && (q.y < h + 0.35 || (q.y - h < 9 && this.blocked(q.x, q.z, room)))) return false;
    }
    return true;
  }
  /** How far a straight flight must swerve at half way to miss posts and trunks: [x, z], or null if it is free. */
  detour(a, shot) {
    const b = { pos: V(), look: V() };
    shot.update(0, b);
    const x = b.pos.z - a.z;
    const z = a.x - b.pos.x;
    const l = Math.hypot(x, z) || 1;
    for (const m of [0, 2.5, -2.5, 4.5, -4.5, 7, -7]) {
      const w = [(x / l) * m, (z / l) * m];
      const free = this.open((k, q) => {
        q.lerpVectors(a, b.pos, k);
        q.x += w[0] * Math.sin(Math.PI * k);
        q.z += w[1] * Math.sin(Math.PI * k);
      }, 1);
      if (free) return m ? w : null;
    }
    return null;
  }
  ground(x, z) {
    return Math.max(0, this.W.env.height(x, z));
  }
  /** Can a lens at p see point q? Checks hills and tree trunks (with some room for their crowns; null: hills only). */
  sees(p, q, room = 1.5) {
    const L = p.distanceTo(q);
    const n = clamp(Math.ceil(L / 2.5), 4, 40);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = lerp(p.x, q.x, t);
      const y = lerp(p.y, q.y, t);
      const z = lerp(p.z, q.z, t);
      const h = this.ground(x, z);
      if (y < h + (i === n ? -1 : 0.35)) return false;
      if (room !== null && i < n - 1 && y - h < 13 && this.blocked(x, z, room)) return false;
    }
    return true;
  }
  blocked(x, z, r) {
    const L = this.W.env.cols.get(Math.floor(x / 8) * 4096 + Math.floor(z / 8));
    if (L) for (const [a, b, q] of L) if ((a - x) ** 2 + (b - z) ** 2 < (q + r) ** 2) return true;
    return false;
  }
  /**
   * What can hide a car or a stop from a lens, on a grid of 8 m: { x, z, r at the foot, top: r at the top, y0, y1,
   * what: POST, PLANT or SOLID }.
   * Bushes, reeds and crowns are only looked at here: the car must not run into them.
   */
  get cover() {
    if (this.leaves) return this.leaves;
    const G = new Map();
    const W = this.W;
    const under = W.stops.life?.parts?.plants?.k;
    if (!under?.bush.data) return G; // nothing is planted before the first picture
    const add = (x, z, r, top, y0, y1, what = PLANT) => {
      const o = { x, z, r, top, y0, y1, what };
      const q = Math.max(r, top) + 1;
      for (let i = Math.floor((x - q) / 8); i <= Math.floor((x + q) / 8); i++)
        for (let j = Math.floor((z - q) / 8); j <= Math.floor((z + q) / 8); j++) {
          const k = i * 4096 + j;
          const L = G.get(k);
          L ? L.push(o) : G.set(k, [o]);
        }
    };
    // plant, smallest size that counts, radius, height
    for (const [k, min, r, h] of [
      ['bush', 0.6, 0.72, 0.95],
      ['fern', 0.95, 0.55, 0.45],
      ['reed', 0.9, 0.45, 1.1],
    ]) {
      const D = under[k].data;
      for (let i = 0; i < D.length; i += 8) {
        const s = D[i + 3];
        if (s > min) add(D[i], D[i + 2], r * s, r * s * 0.8, D[i + 1] - 0.2, D[i + 1] + h * s);
      }
    }
    // crowns: leafy ones are wide and start above a car, firs are cones that reach down to the grass
    for (const { n, T, data: D } of W.forest.kinds)
      for (let i = 0; D && i < D.length; i += 8) {
        const [x, y, z, s] = [D[i], D[i + 1], D[i + 2], D[i + 3]];
        const fir = n[0] === 'f';
        const foot = fir ? 0.05 : 0.2;
        add(x, z, T.R * s * (fir ? 1.1 : 0.72), T.R * s * (fir ? 0.1 : 0.5), y + T.H * s * foot, y + T.H * s * 0.98);
      }
    // posts, trunks, walls: each stands in several cells, take it from its own. The small signs hang on posts of 0.15,
    // as the lamps do, the big ones on two of 0.2: their boards are far wider than the posts
    const lamps = new Set(W.roads.spots.map(([x, n]) => x + ' ' + -n));
    for (const [k, L] of W.env.cols)
      for (const [x, z, r] of L)
        if (Math.floor(x / 8) * 4096 + Math.floor(z / 8) === k) {
          const y = this.ground(x, z);
          add(x, z, r, r, y - 1, y + 6.4, r > 0.3 ? SOLID : POST);
          if (r === 0.15 && !lamps.has(x + ' ' + z)) add(x, z, 0.9, 0.9, y + 1.8, y + 3.2, POST);
          else if (r === 0.2) add(x, z, 1.2, 1.2, y + 1.8, y + 6.2, POST);
        }
    return (this.leaves = G);
  }
  /** What stands between a and b? room: metres to keep clear of it. what: the kinds that count. */
  hidden(a, b, room = 0, what = PLANT | SOLID) {
    const G = this.cover;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l2 = dx * dx + dz * dz || 1e-6;
    const n = Math.ceil(Math.sqrt(l2) / 2) || 1;
    let was = NaN;
    for (let i = 0; i <= n; i++) {
      const c = Math.floor((a.x + (dx * i) / n) / 8) * 4096 + Math.floor((a.z + (dz * i) / n) / 8);
      if (c === was) continue;
      was = c;
      const L = G.get(c);
      if (L)
        for (const o of L) {
          if (!(o.what & what)) continue;
          const t = clamp(((o.x - a.x) * dx + (o.z - a.z) * dz) / l2, 0, 1);
          const y = lerp(a.y, b.y, t);
          if (y < o.y0 || y > o.y1) continue;
          const r = lerp(o.r, o.top, (y - o.y0) / (o.y1 - o.y0)) + room;
          if ((a.x + dx * t - o.x) ** 2 + (a.z + dz * t - o.z) ** 2 < r * r) return o;
        }
    }
    return null;
  }
  /**
   * Is there room for a camera that rides x metres beside the car (negative: left) for the next `time` seconds?
   * along: how far behind (or ahead, negative) of the car it is on the way; in a bend that is not the same place.
   */
  free(s0, x, time, r = 0.4, along = [0]) {
    const p = {};
    const v = Math.max(8, this.car.v);
    const end = Math.min(LENGTH, s0 + (v + clamp(34 - v, 0, 3 * time) * 0.6) * time + 4);
    /* the car may still be picking up speed */ for (let s = Math.max(0, s0 - 4); s < end; s += 0.8) {
      pointAt(s, p);
      const S = Math.sin(p.yaw);
      const C = Math.cos(p.yaw);
      for (const z of along) if (this.blocked(p.x + x * C + z * S, p.z - x * S + z * C, r)) return false;
    }
    return true;
  }

  /** Does the way lead over a bridge within `time` seconds? Beside the car a low lens would look at its wall. */
  bridge(s0, time) {
    const p = {};
    const end = Math.min(LENGTH, s0 + (Math.max(8, this.car.v) + 8) * time);
    for (let s = Math.max(0, s0 - 4); s < end; s += 2) {
      pointAt(s, p);
      if (this.W.env.deck(p.x, p.z) !== null) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- shots that follow the car
  chase({ near = 1 } = {}) {
    const c = this.car;
    const s = { yaw: c.yaw, y: c.y, pitch: 0, v: c.v, push: 0 };
    return {
      update: (dt, o) => {
        const m = c.m.chase || [6.4, 1.75, 0.95];
        const L = this.input.look;
        s.v = damp(s.v, c.v, 1.6, dt);
        const k = smoothstep(Math.abs(s.v), 2, 34);
        const push = (s.push = damp(s.push, clamp(c.v - s.v, -5, 5), 7, dt));
        s.yaw += wrap(c.yaw - s.yaw) * lag(c.v, dt);
        s.y = damp(s.y, c.y, 11, dt);
        s.pitch = damp(s.pitch, c.tp || 0, 3.5, dt);
        const yaw = s.yaw - L.x;
        const d = (m[0] + k * 1.1 + push * 0.1) * near;
        const lift = clamp(L.y, -0.25, 1);
        const h = m[1] - k * 0.18 + lift * d * 0.8;
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const back = d * Math.cos(clamp(lift, 0, 1) * 0.9);
        const away = Math.abs(wrap(L.x)) / Math.PI;
        o.pos.set(c.x - fx * back, s.y + h - Math.sin(s.pitch) * d * 0.85 * (1 - away * 1.6), c.z - fz * back);
        const g = this.ground(o.pos.x, o.pos.z) + 0.55;
        if (o.pos.y < g) o.pos.y = g;
        const lead = (2.2 + k * 3.4) * (1 - away);
        o.look.set(
          c.x - Math.sin(c.yaw) * lead,
          s.y + m[2] + Math.sin(s.pitch) * lead * 0.8,
          c.z - Math.cos(c.yaw) * lead,
        );
        o.fov = 50 + k * 17 + push * 0.5;
        o.roll = clamp(-(c.steer || 0) * k * 0.1, -0.03, 0.03);
        o.focus = d;
        o.blur = 0;
      },
    };
  }
  /** A lens fixed to the car: on the bonnet, or at the driver's eyes. */
  hood(seat = false) {
    const c = this.car;
    const a = V();
    const b = V();
    return {
      update: (dt, o) => {
        const h = (seat && c.m.seat) || c.m.hood || [0, 0.96, -1.2];
        const L = this.input.look;
        a.set(...h).applyMatrix4(c.body.matrixWorld);
        b.set(h[0] - Math.sin(-L.x) * 20, h[1] - 0.9 - L.y * 8, h[2] - Math.cos(L.x) * 20).applyMatrix4(
          c.body.matrixWorld,
        );
        o.pos.copy(a);
        o.look.copy(b);
        o.fov = 62 + smoothstep(Math.abs(c.v), 5, 34) * 10;
        o.roll = c.r * 0.6;
        o.focus = 20;
        o.blur = 0;
      },
    };
  }
  /** Rides along at a fixed place in the car's frame, sliding from a to b (right, up, back) over `time`. */
  rig(a, b, { fov = 46, time = 7, aim = [0, 0.7, 0], stiff = 9 } = {}) {
    const c = this.car;
    const s = { yaw: c.yaw, y: c.y, p: c.tp || 0 };
    let t = 0;
    const at = (q, o) => {
      const x = lerp(a[0], b[0], q);
      const h = lerp(a[1], b[1], q);
      const z = lerp(a[2], b[2], q);
      const S = Math.sin(s.yaw);
      const C = Math.cos(s.yaw);
      o.set(c.x + x * C + z * S, s.y + h - z * Math.tan(s.p), c.z - x * S + z * C);
      o.y = Math.max(o.y, this.ground(o.x, o.z) + 0.45);
    };
    return {
      time,
      get k() {
        return clamp(t / time, 0, 1);
      },
      update: (dt, o) => {
        t += dt;
        s.yaw += wrap(c.yaw - s.yaw) * (1 - Math.exp(-dt * stiff));
        s.y = damp(s.y, c.y, 14, dt);
        s.p = damp(s.p, c.tp || 0, 5, dt);
        at(ease(clamp(t / time, 0, 1)), o.pos);
        const S = Math.sin(s.yaw);
        const C = Math.cos(s.yaw);
        o.look.set(c.x + aim[0] * C + aim[2] * S, s.y + aim[1], c.z - aim[0] * S + aim[2] * C);
        o.fov = fov;
        o.roll = 0;
        o.focus = o.pos.distanceTo(o.look);
        o.blur = 0;
      },
    };
  }
  /** Waits beside the road and pans with the car as it goes by. Far enough away that the pan never becomes a whip. */
  trackside(s0) {
    const c = this.car;
    const v = Math.max(8, c.v);
    const p = {};
    const e = {};
    const side = Math.random() < 0.5 ? 1 : -1;
    const near = clamp(v / 2.9, 5.2, 9.5);
    const eye = V();
    // Where the car is now, and seconds before and after it passes the lens. A bush in the line of sight spoils the
    // shot, a thin post only when it is close to the lens or cuts through the car as it goes by.
    const pass = [-9, -1.8, -1.4, -1.1, -0.8, -0.6, -0.4, -0.2, 0, 0.15, 0.3, 0.5, 0.75, 1];
    // Setting off, the car comes all the way from the gate: as little as possible may cross it on that way either.
    const first = s0 < 120;
    if (first) pass.push(-6, -4.5, -3.4, -2.5);
    const spoilt = (pos, s) => {
      let bad = this.hidden(pos, pos, 2.6, POST) ? 4 : 0; // a post at arm's length is a black bar
      for (const t of pass) {
        const q = Math.max(s0, s + v * t);
        pointAt(q, e);
        eye.set(e.x, this.ground(e.x, e.z) + 0.75, e.z);
        if (!this.sees(pos, eye, null)) return 99;
        if (this.hidden(pos, eye, 0.2)) bad += Math.abs(t) < 1 ? 3 : 2;
        if (first && this.hidden(pos, eye, 1.5, POST)) bad += this.hidden(pos, eye, 0.6, POST) ? 0.6 : 0.25;
        // close to the lens a post is a broad black bar wherever it stands in the picture
        const post = this.hidden(pos, eye, 1.2, POST);
        if (post && Math.hypot(post.x - pos.x, post.z - pos.z) < 5.5) bad += 2;
        else if (post && this.hidden(pos, eye, Math.abs(t) < 1 ? 0.7 : 0.3, POST)) bad++;
      }
      // a post is thin enough to stand between two of these places: look again in small steps
      for (let t = -2.5; first && bad < least && t < 1; t += 0.05) {
        pointAt(Math.max(s0, s + v * t), e);
        if (this.hidden(pos, eye.set(e.x, this.ground(e.x, e.z) + 0.75, e.z), 0.25, POST)) return bad + 2;
      }
      return bad;
    };
    let best = null;
    let least = 4;
    // in the dark the grass in front of the lens is a black wall: look over it
    const lift = 0.7 + 0.7 * smoothstep(U.uNight.value, 0.1, 0.4);
    /** Tries the place `off` metres beside the road at s. True: nothing at all is in the way there. */
    const stand = (s, off) => {
      if (s > LENGTH - 5) return false;
      pointAt(s, p);
      const x = p.x + Math.cos(p.yaw) * off;
      const z = p.z - Math.sin(p.yaw) * off;
      const pos = V(x, this.ground(x, z) + lift + Math.random() * 0.8, z);
      eye.set(x, this.ground(x, z) + 0.7, z); // no bush right under the lens either
      if (this.W.env.road(x, z) < 0.6 || this.blocked(x, z, 1.1) || this.hidden(eye, eye, 1.5)) return false;
      const bad = spoilt(pos, s);
      if (bad >= least) return false;
      least = bad;
      best = pos;
      return !bad;
    };
    const look = (seconds) => {
      for (const more of [1.5, 0, 3.5, 5.5])
        for (const k of [side, -side])
          for (const ahead of seconds) if (stand(s0 + v * ahead + 8, k * (near + more))) return;
    };
    // The first shot of all has a place of its own: the car comes out of the gate and drives right past it.
    if (s0 < 72) stand(113.6, 8.7);
    if (least >= 2) look(first ? [2.6, 3.1, 2.1, 2.85, 3.5, 2.35, 3.8] : [2.6, 3.1, 2.1, 2.85, 3.5]);
    // something would pass right across the car: try the places in between
    if (first && least >= 2) look([2.7, 2.5, 2.8, 2.4, 2.9, 2.3, 3, 2.2, 3.2, 3.3, 3.4, 3.6, 3.7]);
    if (!best) return null;
    const pos = best;
    const L = V(c.x, c.y + 0.7, c.z);
    let passed = 0;
    return {
      time: 7,
      fixed: true,
      get done() {
        return passed > 0.95;
      },
      update: (dt, o) => {
        L.x = damp(L.x, c.x - Math.sin(c.yaw) * 0.7, 26, dt);
        L.y = damp(L.y, c.y + 0.62, 14, dt);
        L.z = damp(L.z, c.z - Math.cos(c.yaw) * 0.7, 26, dt);
        o.pos.copy(pos);
        o.look.copy(L);
        const d = pos.distanceTo(L);
        o.fov = clamp(2 * Math.atan(3.6 / d) * 57.3, 13, 50);
        o.roll = 0;
        o.focus = d;
        o.blur = 0.5;
        const gone = (c.x - pos.x) * -Math.sin(c.yaw) + (c.z - pos.z) * -Math.cos(c.yaw);
        if (gone > 0) passed += dt;
      },
    };
  }
  /** Where the autopilot will be from s on, every 0.2 s for `time` seconds; same pace as Game.tune(). */
  ahead(s, time) {
    const T = this.car.T;
    if (this.tuned !== T) {
      const fast = T.top > 40;
      const accel = Math.min(6, T.accel * 0.62);
      const brake = fast ? 6.2 : 4.6;
      const top = Math.min(34, T.top * 0.82);
      this.pace = speedProfile({ top, grip: T.grip || (fast ? 7.5 : 4.6), accel, brake });
      this.tuned = T;
    }
    const pull = Math.min(6, T.accel * 0.62) * 0.2;
    const out = [];
    const p = {};
    let v = this.car.v;
    for (let q = 0; q <= time + 0.01; q += 0.2) {
      pointAt(s, p);
      out.push(V(p.x, this.ground(p.x, p.z) + 0.9, p.z));
      v = clamp(this.pace(s), v - 1.8, v + pull);
      s = Math.min(LENGTH, s + v * 0.2);
    }
    return out;
  }
  /**
   * A drone circling slowly while it follows, the car in the lower third and the country above it; by night it looks
   * down on the lit road. Looks for an angle from which the car stays in view and no post or sign passes across it.
   */
  drone(s0, time = 7.5, side = 0) {
    const c = this.car;
    const s = { x: c.x, y: c.y, z: c.z };
    const P = this.ahead(s0, time);
    const first = side || (Math.random() < 0.5 ? 1 : -1);
    // the title asks for a side and frames the car itself: there it stays in the middle
    const up = side ? 0 : 0.35 * (1 - smoothstep(U.uNight.value, 0.1, 0.4));
    const sun = U.uSunDir.value;
    const low = this.W.hour > 16.5 && this.W.hour < 19 && up > 0;
    const l = V();
    let t = 0;
    let best = null;
    let most = 3.4; // seconds: anything shorter is no shot
    const all = [];
    for (const [r, h] of low
      ? [
          [13, 6],
          [15, 9.5],
        ]
      : [
          [13, 6],
          [15, 9.5],
          [17, 14],
        ])
      for (const a of [2.45, 0.7, 1.7, 2.9, 2.1, 1.2])
        for (const k of [first, -first]) all.push([r, h, c.yaw + a * k, 0.13 * k]);
    // towards the light of a low sun, and rather low than high
    const away = ([, h, a, w]) => Math.sin(a + w * 3) * sun.x + Math.cos(a + w * 3) * sun.z + (h > 6 ? 0.6 : 0);
    if (low) all.sort((a, b) => away(a) - away(b));
    const place = ([r, h, a, w], q, x, y, z, o) =>
      o.set(x + Math.sin(a + w * q) * r, y + h, z + Math.cos(a + w * q) * r);
    // the lens follows the hills a little late (see update): uphill it flies lower than the car alone would say
    const Y = [];
    for (let i = 0, y = c.y; i < P.length; i++) {
      Y.push(y);
      y = damp(y, P[i].y - 0.9, 2.5, 0.2);
    }
    const crossed = (D, i) => {
      // a post fits between two places of the car: look every metre of the way to this one
      const a = i ? i - 1 : 0;
      const n = Math.ceil(P[a].distanceTo(P[i])) || 1;
      for (let j = 1; j <= n; j++) {
        _c.lerpVectors(P[a], P[i], j / n);
        place(D, (a + ((i - a) * j) / n) * 0.2, _c.x, lerp(Y[a], Y[i], j / n), _c.z, l);
        if (this.hidden(l, _c, 0.7, POST)) return true;
      }
      return false;
    };
    for (const D of all) {
      let i = 0;
      for (; i < P.length; i++) {
        const w = P[i];
        if (crossed(D, i)) break;
        place(D, i * 0.2, w.x, Y[i], w.z, l);
        if (this.hidden(l, w)) break;
        if (i % 5) continue;
        const room = i % 2 ? 0.6 : 1.8;
        if (l.y < this.ground(l.x, l.z) + 3 || this.blocked(l.x, l.z, 2.6) || !this.sees(l, w, room)) break;
      }
      const clear = i < P.length ? i * 0.2 - 0.4 : time; // stop before anything gets in the way
      if (clear <= most) continue;
      most = clear;
      best = D;
      if (clear === time) break;
    }
    if (!best) return null;
    const [r, h] = best;
    let check = 0;
    let cut = false;
    return {
      time: most,
      /** The car did not keep the pace: a post or a trunk is about to pass across it. */
      get done() {
        return cut;
      },
      update: (dt, o) => {
        t += dt;
        // soft, but not left behind: at speed the car would slide out of its place in the picture
        s.x = damp(s.x, c.x - (Math.sin(c.yaw) * c.v) / 7, 7, dt);
        s.y = damp(s.y, c.y, 2.5, dt);
        s.z = damp(s.z, c.z - (Math.cos(c.yaw) * c.v) / 7, 7, dt);
        place(best, t, s.x, s.y, s.z, o.pos);
        o.pos.y = Math.max(o.pos.y, this.ground(o.pos.x, o.pos.z) + 3);
        o.look.set(s.x - Math.sin(c.yaw) * 2, s.y + 0.6 + Math.min(h, 8) * up, s.z - Math.cos(c.yaw) * 2);
        o.fov = up ? 45 : 42;
        o.roll = 0;
        o.focus = r;
        o.blur = 0;
        if ((check += dt) > 0.1 && t > 1.2 && !cut) {
          check = 0;
          // where both will be in 0.35 s
          const x = -Math.sin(c.yaw) * c.v * 0.35;
          const z = -Math.cos(c.yaw) * c.v * 0.35;
          l.set(o.pos.x + x, o.pos.y, o.pos.z + z);
          _c.set(c.x + x, c.y + 0.8, c.z + z);
          cut = !!(this.hidden(l, _c, 0.5, POST) || this.hidden(l, _c, 0, SOLID));
        }
      },
    };
  }
  /** Drives alongside at some distance, with trunks and flowers sliding past in front of the lens. */
  beside(s0, time = 6.5, side = 0) {
    const c = this.car;
    const first = side || (Math.random() < 0.5 ? 1 : -1);
    let t = 0;
    for (const x of [9.5 * first, -9.5 * first, 7 * first, -7 * first]) {
      let ok = this.free(s0, x, time, 1.4);
      for (let q = 0; q <= time && ok; q += 0.35) {
        const p = pointAt(Math.min(LENGTH, s0 + Math.max(8, c.v) * q), {});
        const C = Math.cos(p.yaw);
        const S = Math.sin(p.yaw);
        const lx = p.x + x * C + 1.5 * S;
        const lz = p.z - x * S + 1.5 * C;
        const g = this.ground(lx, lz);
        const y = this.ground(p.x, p.z);
        ok = Math.abs(g - y) < 2.6;
      }
      if (!ok) continue;
      const s = { yaw: c.yaw, y: c.y, h: 0 };
      return {
        time,
        update: (dt, o) => {
          t += dt;
          s.yaw += wrap(c.yaw - s.yaw) * (1 - Math.exp(-dt * 5));
          s.y = damp(s.y, c.y, 9, dt);
          const C = Math.cos(s.yaw);
          const S = Math.sin(s.yaw);
          const z = lerp(2.6, -1.4, ease(clamp(t / time, 0, 1)));
          const X = c.x + x * C + z * S;
          const Z = c.z - x * S + z * C;
          const g = this.ground(X, Z) - s.y;
          s.h = t < 0.05 ? g : damp(s.h, g, 4, dt);
          o.pos.set(X, Math.max(s.y + Math.max(0, s.h) + 1.25, this.ground(X, Z) + 0.5), Z);
          o.look.set(c.x - Math.sin(c.yaw) * 0.6, s.y + (c.m.chase?.[2] || 0.95) - 0.25, c.z - Math.cos(c.yaw) * 0.6);
          o.fov = 34;
          o.roll = 0;
          o.focus = Math.abs(x);
          o.blur = 0.6;
        },
      };
    }
    return null;
  }
  /**
   * Wide view from high behind, with the country ahead. Takes the first angle from which the car stays in sight all the
   * way.
   */
  aerial(s0, { time = 9, fov = 48 } = {}) {
    const c = this.car;
    const v = Math.max(8, c.v);
    const p = {};
    const e = V();
    const w = V();
    let back;
    let h;
    let off;
    const lens = (x, y, z, yaw, k, o) => {
      o.set(x + Math.sin(yaw) * back * k, y + h * k, z + Math.cos(yaw) * back * k);
      o.y = Math.max(o.y, this.ground(o.x, o.z) + 17);
      return o;
    };
    const clear = (a) => {
      // fly the whole shot in thought first; the lens trails the car by about 0.4 s
      [back, h, off] = a;
      let yaw = c.yaw + off;
      for (let q = 0; q < time && s0 + v * q < LENGTH - 4; q += 0.6) {
        pointAt(s0 + v * Math.max(0, q - 0.4), p);
        yaw += wrap(p.yaw + off - yaw) * (1 - Math.exp(-0.6 * 0.35));
        lens(p.x, this.ground(p.x, p.z), p.z, yaw, 1 + q * 0.03, e);
        pointAt(s0 + v * q, p);
        if (q > 1 && !this.sees(e, w.set(p.x, this.ground(p.x, p.z) + 1, p.z), 2)) return false;
      }
      return true;
    };
    if (
      ![
        [46, 30, 0],
        [46, 30, 0.35],
        [46, 30, -0.35],
        [40, 38, 0.5],
        [40, 38, -0.5],
        [34, 46, 0],
      ].some(clear)
    )
      return null;
    const s = { x: c.x, y: c.y, z: c.z, yaw: c.yaw + off };
    let t = 0;
    let look = 0;
    let lost = 0;
    return {
      time,
      get done() {
        return lost > 1;
      },
      update: (dt, o) => {
        t += dt;
        s.x = damp(s.x, c.x, 2.4, dt);
        s.y = damp(s.y, c.y, 1, dt);
        s.z = damp(s.z, c.z, 2.4, dt);
        s.yaw += wrap(c.yaw + off - s.yaw) * (1 - Math.exp(-dt * 0.35));
        lens(s.x, s.y, s.z, s.yaw, 1 + t * 0.03, o.pos);
        o.look.set(s.x - Math.sin(s.yaw) * 26, s.y + 1, s.z - Math.cos(s.yaw) * 26);
        o.fov = fov;
        o.roll = 0;
        o.focus = back;
        o.blur = 0;
        if ((look += dt) > 0.4) {
          look = 0;
          lost = t > 2.4 && !this.sees(o.pos, V(c.x, c.y + 1, c.z), 2) ? lost + 1 : 0;
        }
      },
    };
  }

  // ---------------------------------------------------------------- shots that belong to a place
  /**
   * How far the lens can go round a stop to either side before a tree, a post or a hill stands in its way or covers the
   * stop: [to the left, to the right] in radians. What covers the stop from the start is part of the picture.
   */
  walk(l0, arm, R, a0, fov) {
    const q = V();
    const w = V();
    const wide = Math.min(9, R * Math.tan(rad(fov) / 2) * 0.6);
    // five places on the stop, side by side as the lens sees them
    const covered = (a) => {
      q.set(l0.x + Math.sin(a) * R, l0.y + arm.y, l0.z + Math.cos(a) * R);
      q.y = Math.max(q.y, this.ground(q.x, q.z) + 0.5);
      let n = 0;
      for (const [k, up] of [
        [-1, 0],
        [-0.5, 0.3],
        [0, 0],
        [0.5, 0.3],
        [1, 0],
      ]) {
        w.set(l0.x + Math.cos(a) * wide * k, l0.y + wide * up, l0.z - Math.sin(a) * wide * k);
        w.lerpVectors(q, w, 0.8); // the last stretch belongs to the stop itself
        if (this.hidden(q, w, 0, PLANT)) n++;
      }
      return n;
    };
    const first = covered(a0);
    const stuck = this.hidden(q, q, 0.7, POST | PLANT | SOLID);
    return [-1, 1].map((side) => {
      for (let d = 0.06; d < 1.1; d += 0.06) {
        const n = covered(a0 + side * d);
        if (n > first || (!stuck && this.hidden(q, q, 0.7, POST | PLANT | SOLID))) return Math.max(0.05, d - 0.1);
      }
      return 1.1;
    });
  }
  /** Some views depend on the window: this text changes when another one is due. */
  view(id) {
    const f = this.W.stops[id].shot;
    return [f.pos, f.look, f.fov].join();
  }
  /** The reading position at a stop. Drifts a little; dragging walks around the subject. */
  reading(id) {
    const st = this.W.stops[id];
    const M = st.group.matrixWorld;
    const f = st.shot;
    const fov = f.fov || 45;
    const p0 = V(...f.pos).applyMatrix4(M);
    const l0 = V(...f.look).applyMatrix4(M);
    const arm = p0.clone().sub(l0);
    const R = Math.hypot(arm.x, arm.z);
    const a0 = Math.atan2(arm.x, arm.z);
    const [left, right] = this.walk(l0, arm, R, a0, fov);
    let t = 0;
    return {
      view: this.view(id),
      round: [left, right],
      update: (dt, o) => {
        t += dt;
        const L = this.input.look;
        const w = this.calm ? 0 : 1;
        const a = a0 - (L.x > 0 ? soft(L.x, left) : -soft(-L.x, right)) + Math.sin(t * 0.11) * 0.028 * w;
        const k = 1 - 0.035 * w * (1 - Math.cos(t * 0.09));
        const e = clamp(L.y, -0.35, 0.7);
        o.pos.set(l0.x + Math.sin(a) * R * k, l0.y + arm.y * k + e * R * 0.6, l0.z + Math.cos(a) * R * k);
        o.pos.y = Math.max(o.pos.y, this.ground(o.pos.x, o.pos.z) + 0.5);
        o.look.copy(l0);
        o.fov = fov;
        o.roll = 0;
        o.focus = p0.distanceTo(l0);
        o.blur = f.blur || 0;
      },
    };
  }
  /** A move along a path of [x, y above ground or absolute, n] keys: { p: [[...]], l: [[...]], fov, time, abs }. */
  path({ p, l, fov = 45, time = 10, abs = false, loop = false, out = 0 }) {
    const mk = (K) =>
      new THREE.CatmullRomCurve3(
        K.map(([x, y, n]) => V(x, abs ? y : this.ground(x, -n) + y, -n)),
        false,
        'centripetal',
      );
    const A = p.length > 1 ? mk(p) : null;
    const B = l.length > 1 ? mk(l) : null;
    const a = p.length > 1 ? null : V(p[0][0], (abs ? 0 : this.ground(p[0][0], -p[0][2])) + p[0][1], -p[0][2]);
    const b = l.length > 1 ? null : V(l[0][0], (abs ? 0 : this.ground(l[0][0], -l[0][2])) + l[0][1], -l[0][2]);
    let t = 0;
    return {
      time,
      get k() {
        return clamp(t / time, 0, 1);
      },
      update: (dt, o) => {
        t += dt;
        const u = clamp(t / time, 0, 1);
        const k = loop ? u : out ? 1 - (1 - u) ** out : u * u * (3 - 2 * u) * 0.35 + u * 0.65;
        A ? A.getPoint(k, o.pos) : o.pos.copy(a);
        B ? B.getPoint(k, o.look) : o.look.copy(b);
        o.pos.y = Math.max(o.pos.y, this.ground(o.pos.x, o.pos.z) + 0.6);
        o.fov = Array.isArray(fov) ? lerp(fov[0], fov[1], k) : fov;
        o.roll = 0;
        o.focus = o.pos.distanceTo(o.look);
        o.blur = 0;
      },
    };
  }

  // ---------------------------------------------------------------- the edit while the autopilot drives
  /**
   * Picks the next shot. s: place on the drive, left: metres to the next halt, straight: true away from roundabouts.
   */
  edit(s, left, straight) {
    const chase = this.kind === 'chase';
    const S = this.shot;
    const over = S?.done || (S?.time && this.age > S.time);
    const { held, idle } = this.input.look;
    if (held || idle < 2.5) {
      // the visitor looks around: that works from behind the car
      if (!chase) this.go('chase', this.chase(), 0);
      this.hold = this.age + 3;
      return;
    }
    if (left < 66) {
      if (!chase) this.go('chase', this.chase(), 0);
      return;
    }
    if (chase ? this.age < this.hold : !over && !(S?.fixed && !straight && this.age > 3)) return;
    if (!chase) {
      this.hold = 3.4 + Math.random() * 1.8;
      this.go('chase', this.chase(), 0);
      return;
    }
    if (left < 66 + Math.max(8, this.car.v) * 3 || this.calm || (!straight && left > 240 && this.age < 8)) {
      this.hold = this.age + 0.3;
      return;
    }
    const order = straight
      ? ['track', 'beside', 'aerial', 'track', 'low', 'drone', 'front', 'beside', 'track', 'wheel']
      : ['drone', 'aerial'];
    const turn = (this.turns ||= [-1, -1]);
    const w = straight ? 1 : 0;
    const n = turn[w] + 1;
    const steep = Math.abs(this.car.tp) > 0.1;
    const dark = U.uNight.value > 0.35;
    for (let i = 0; i < order.length; i++) {
      const k = order[(n + i) % order.length];
      let shot = null;
      if (k === this.last || (steep && /low|front|wheel/.test(k)) || (dark && /low|front|wheel/.test(k))) continue;
      if (k === 'track') shot = this.trackside(s);
      else if (k === 'drone') shot = this.drone(s);
      else if (k === 'beside') shot = this.beside(s, 4.6);
      else if (k === 'aerial') shot = left > 230 ? this.aerial(s) : null;
      else if (k === 'low') {
        if (this.bridge(s, 3.8)) continue;
        const m = [-3.8, 3.8].find((x) => this.free(s, x, 3.8, 0.4, [3.2, 0, -2.6]));
        if (!m) continue;
        const A = [m, 0.62, 3.2];
        const B = [m, 0.55, -2.6];
        shot = (this.flip = !this.flip)
          ? this.rig(A, B, { fov: 50, time: 3.8, aim: [0, 0.4, -0.4] })
          : this.rig(B, A, { fov: 50, time: 3.8, aim: [0, 0.4, -0.2] });
      } else if (k === 'front')
        shot = this.rig([1.7, 1.0, -8.6], [2.2, 0.75, -6.4], { fov: 40, time: 4.2, aim: [0, 0.62, 0] });
      else if (k === 'wheel')
        shot = this.rig([2.05, 0.72, 2.0], [2.15, 0.58, 1.7], { fov: 58, time: 3.4, aim: [0.55, 0.45, -3.2] });
      if (shot) {
        turn[w] = n + i;
        this.last = k;
        this.go(k, shot, k === 'aerial' ? 2.2 : 0);
        return;
      }
    }
    this.hold = this.age + 0.8;
  }

  // ---------------------------------------------------------------- running
  /** Fractions of the window hidden on the right (negative: on the left) and at the bottom. */
  aside(right, bottom) {
    // a window without any size gives 0/0, and the easing would never get rid of that again
    this.want = [clamp(right || 0, -0.9, 0.9) / 2, clamp(bottom || 0, 0, 0.9) / 2];
  }
  update(dt, w, h) {
    const o = this.out;
    const p = this.prev;
    const cam = this.cam;
    if (!this.shot) return;
    this.age += dt;
    this.shot.update(dt, o);
    let pos = o.pos;
    let look = o.look;
    let fov = o.fov;
    let roll = o.roll;
    let focus = o.focus;
    let blur = o.blur;
    if (this.old) {
      this.t += dt / this.dur;
      if (this.t >= 1) this.old = null;
      else {
        this.old.update(dt, p);
        const k = ease(this.t);
        if (this.swing) {
          this.swung(p, o, this.car, k, this.swing, _a, _d);
          _b.copy(_a).addScaledVector(_d, 10);
        } else {
          _a.lerpVectors(p.pos, o.pos, k);
          _b.lerpVectors(p.look, o.look, ease(Math.min(1, this.t * this.turnIn)));
        }
        if (this.bend) {
          _a.x += this.bend[0] * Math.sin(Math.PI * k);
          _a.z += this.bend[1] * Math.sin(Math.PI * k);
        }
        pos = _a;
        look = _b;
        fov = lerp(p.fov, o.fov, k);
        roll = lerp(p.roll, o.roll, k);
        focus = lerp(p.focus, o.focus, k);
        blur = lerp(p.blur, o.blur, k);
        const g = this.ground(pos.x, pos.z) + 0.4;
        if (pos.y < g) pos.y = g;
      }
    }
    const seen = this.shown;
    seen.pos.copy(pos);
    seen.look.copy(look);
    Object.assign(seen, { fov, roll, focus, blur });
    cam.position.copy(pos);
    if (this.shake > 0.001 && !this.calm) {
      const t = this.W.time * 38;
      const a = this.shake;
      cam.position.x += Math.sin(t * 1.1) * a * 0.05;
      cam.position.y += Math.sin(t * 1.7 + 1) * a * 0.05;
    }
    this.shake = damp(this.shake, 0, 5, dt);
    cam.up.copy(UP);
    cam.lookAt(look);
    if (roll) cam.rotateZ(roll);
    // tall windows need a wider lens to keep the composition
    const asp = (w * (1 - Math.abs(this.shift[0]) * 2)) / (h * (1 - this.shift[1] * 2));
    const wide = clamp(1.45 / asp, 1, 1.7);
    const f = Math.atan(Math.tan(rad(fov) / 2) * wide) * 2 * 57.29578;
    const k = dt ? 1 - Math.exp(-dt * 3.4) : 1;
    this.shift[0] += (this.want[0] - this.shift[0]) * k;
    this.shift[1] += (this.want[1] - this.shift[1]) * k;
    cam.fov = this.fit
      ? Math.atan(h / Math.min(w / this.fit[0], (h * (1 - this.shift[1] * 2)) / this.fit[1]) / 2 / focus) * 2 * 57.29578
      : f;
    if (Math.abs(this.shift[0]) + Math.abs(this.shift[1]) > 0.0008)
      cam.setViewOffset(w, h, this.shift[0] * w, this.shift[1] * h, w, h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const u = this.W.post.u;
    u.uFocus.value = focus;
    u.uDof.value = this.W.q.ao ? blur : 0;
  }
}
/** x up to nearly m: free at first, then with more and more resistance. */
const soft = (x, m) => (x < m * 0.6 ? x : m - m * 0.4 * Math.exp((m * 0.6 - x) / (m * 0.4)));
/** Which way a view looks: turn and tilt. */
const heading = ({ pos, look }) => {
  const x = look.x - pos.x;
  const z = look.z - pos.z;
  return [Math.atan2(x, z), Math.atan2(look.y - pos.y, Math.hypot(x, z))];
};
const _a = V();
const _b = V();
const _c = V();
const _d = V();
