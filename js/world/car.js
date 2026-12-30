// Driving: one body on four springs. The shape comes from a file in cars/, the feel from its `tune` numbers.
import * as THREE from 'three';
import { U, COMMON } from '../gfx/shared.js';
import { V, REFLECT_LAYER } from './kit.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;

const _r = new THREE.Vector3();

export class Car {
  constructor(kit, fx, build) {
    this.kit = kit;
    this.fx = fx;
    this.root = new THREE.Group();
    this.x = this.z = this.y = 0;
    this.yaw = 0;
    this.v = 0;
    this.vl = 0;
    this.vy = 0;
    this.steer = 0;
    this.p = 0;
    this.pv = 0;
    this.r = 0;
    this.rv = 0;
    this.hv = 0;
    this.hy = 0;
    this.spin = 0;
    this.dist = 0;
    this.lightsOn = 0;
    this.brake = 0;
    this.slip = 0;
    this.throttle = 0;
    this.tp = this.tr = this.gy = 0;
    this.glue = 1;
    this.air = false;
    const cone = new THREE.CylinderGeometry(1, 0.05, 1, 40, 1, true);
    cone.translate(0, 0.5, 0);
    cone.rotateX(-Math.PI / 2);
    this.cone = cone;
    this.beamM = new THREE.ShaderMaterial({
      uniforms: { ...U, uGlow: U.uGlow, uA: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec3 vP, vWPos, vN;
        void main() {
          vP = position;
          vec4 w = modelMatrix * vec4( position, 1. );
          vWPos = w.xyz;
          vN = normalize( mat3( modelMatrix ) * vec3( position.xy, .1 ) );
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader:
        COMMON +
        /* glsl */ `
          varying vec3 vP, vWPos, vN;
          uniform float uGlow, uA;
          void main() {
            float t = -vP.z;
            vec3 V = normalize( cameraPosition - vWPos );
            float f = pow( abs( dot( V, normalize( vN ) ) ) + 1e-4, 1.6 );
            float n = .6 + .8 * texture2D( uNoise, vWPos.xz * .06 + uTime * .02 ).r;
            float a = f * pow( clamp( 1. - t, 0., 1. ), 2.2 ) * smoothstep( 0., .04, t ) * uA * n;
            gl_FragColor = vec4( vec3( 1., .92, .78 ) * a * .22 * uGlow, 0. );
          }
        `,
    });
    this.models = new Map();
    if (build) this.use(build);
  }
  /** The model of a car, built once and kept. */
  model(build) {
    const old = this.models.get(build);
    if (old) return old;
    const m = build(this.kit);
    m.group = new THREE.Group();
    m.group.add(m.body);
    m.w = m.wheels.map(([x, z], i) => {
      const st = new THREE.Group();
      const sp = new THREE.Group();
      st.add(sp);
      (Array.isArray(m.wheel) ? m.wheel[i] : m.wheel).children.forEach((c0) => {
        const c = new THREE.Mesh(c0.geometry, c0.material);
        if (x > 0) c.rotation.y = Math.PI;
        this.kit.shadows.add(c, { from: 0, to: 1 });
        sp.add(c);
      });
      m.body.add(st);
      return { st, sp, x, z, s: 0, h: 0 };
    });
    m.hang?.(m.w);
    m.beamMesh = m.beams.map((p) => {
      const b = new THREE.Mesh(this.cone, this.beamM);
      b.scale.set(3, 2, 16);
      b.position.set(...p);
      b.rotation.x = -0.035;
      b.renderOrder = 61;
      b.userData.noReflect = true;
      m.body.add(b);
      return b;
    });
    // half the length of the body, for the shade under it and the light of the tail lamps
    m.half = Math.abs(m.beams[0][2]) + 0.1;
    m.group.traverse((o) => o.layers.enable(REFLECT_LAYER));
    this.kit.far?.shade(m.group);
    this.models.set(build, m);
    return m;
  }
  /** Swap in a car. */
  use(build) {
    const m = this.model(build);
    if (this.m) this.root.remove(this.m.group);
    this.m = m;
    this.root.add(m.group);
    this.body = m.body;
    this.wheels = m.w;
    this.R = m.R;
    this.AX = (Math.max(...m.wheels.map((w) => w[1])) - Math.min(...m.wheels.map((w) => w[1]))) / 2;
    this.TR = Math.max(...m.wheels.map((w) => w[0]));
    this.T = m.tune;
    return this;
  }
  place(x, z, yaw, env) {
    this.x = x;
    this.z = z;
    this.yaw = yaw;
    this.v = this.vl = this.vy = 0;
    this.tp = this.tr = this.gy = 0;
    this.pose(0, env, 0);
    this.pose(0, env, 0);
    this.p = this.tp;
    this.r = this.tr;
    this.pv = this.rv = this.hy = this.hv = 0;
    this.apply(0);
  }
  get fwd() {
    return V(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }
  /** Free driving. inp: { throttle −1…1, steer −1…1, hand }. */
  drive(dt, inp, env) {
    this.glue = 1;
    const T = this.T;
    const road = env.road(this.x, this.z);
    const on = road < 0.4;
    const wet = env.height(this.x, this.z) < -0.05;
    const MAX = on ? T.top : T.offTop;
    const v = this.v;
    let a = 0;
    this.throttle = Math.max(0, inp.throttle);
    if (inp.throttle > 0)
      a = v < -0.5 ? 16 : (on ? T.accel : T.offAccel) * inp.throttle * (1 - clamp(v / MAX, 0, 1.4) ** 2);
    else if (inp.throttle < 0)
      a = v > 0.5 ? (T.brake || 16) * inp.throttle : 5 * inp.throttle * (1 - clamp(-v / 8, 0, 1.2));
    else a = -Math.sign(v) * Math.min(Math.abs(v) / dt, 1.5 + Math.abs(v) * 0.09);
    if (inp.hand) a = -Math.sign(v) * Math.min(Math.abs(v) / dt, 11);
    if (!on && v > MAX) a -= (v - MAX) * 1.4;
    if (wet) a -= v * 2.4;
    a += -Math.sin(this.tp) * 3.5;
    this.brake = inp.throttle < 0 && v > 0.5 ? 1 : 0;
    this.v += a * dt;
    const lim = Math.min(T.turn, Math.atan((2 * this.AX * T.corner) / Math.max(1, v * v)));
    const st = -inp.steer * lim;
    this.steer += clamp(st - this.steer, -3 * dt, 3 * dt);
    const w = (this.v / (2 * this.AX)) * Math.tan(this.steer) * (inp.hand ? 1.55 : 1) * (1 + this.slip * 0.25);
    this.yaw += w * dt;
    const want = (inp.hand ? 0.62 : on ? T.slide : 0.13) * w * this.v;
    this.vl += (want - this.vl) * Math.min(1, dt * (inp.hand ? 6 : 3.2));
    this.slip = clamp((Math.abs(this.vl) - 1.1) / 4, 0, 1);
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    this.x += (-s * this.v + c * this.vl * 0.45) * dt;
    this.z += (-c * this.v - s * this.vl * 0.45) * dt;
    let px = 0;
    let pz = 0;
    for (const o of [0, 1, -1]) {
      const q = o * this.AX * 0.95;
      const h = env.hit?.(this.x + px - s * q, this.z + pz - c * q, 0.95);
      if (h) {
        px += h[0];
        pz += h[1];
        this.yaw -= clamp(((o * (h[0] * c - h[1] * s)) / this.AX) * 0.5, -0.05, 0.05);
      }
    } // three circles along the car: middle, nose, tail
    if (px || pz) {
      this.x += px;
      this.z += pz;
      const into = (px * s + pz * c) / Math.hypot(px, pz);
      const hard = Math.abs(into * this.v);
      this.bump = hard;
      this.v *= 1 - clamp(Math.abs(into), 0, 1) * 0.9;
      if (hard > 1.5) this.pv += Math.sign(into) * Math.min(1.2, hard * 0.08);
    }
    this.pose(dt, env, a, w);
    this.apply(dt);
  }
  /** Follow the prepared line exactly. */
  rail(dt, x, z, yaw, v, curv, env) {
    this.glue = 3;
    const a = dt ? (v - this.v) / dt : 0;
    const dy = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.brake = a < -1.2 ? 1 : 0;
    this.throttle = clamp(a / 5 + 0.25, 0, 1) * (v > 0.3 ? 1 : 0);
    this.v = v;
    this.x = x;
    this.z = z;
    this.yaw += dy;
    this.steer += (clamp(Math.atan(curv * 2 * this.AX), -0.6, 0.6) - this.steer) * Math.min(1, dt * 7);
    this.vl = 0;
    this.slip = 0;
    this.pose(dt, env, clamp(a, -9, 6), v * curv);
    this.apply(dt);
  }
  pose(dt, env, a = 0, w = 0) {
    const T = this.T;
    const W = this.wheels;
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const cp = Math.cos(this.tp);
    const cr = Math.cos(this.tr);
    let f = 0;
    let b = 0;
    let l = 0;
    let r = 0;
    for (const q of W) {
      const x = q.x * cr;
      const z = q.z * cp;
      const h = (q.h = env.under(this.x + x * c + z * s, this.z - x * s + z * c, this.x, this.z)) / 2;
      if (q.z < 0) f += h;
      else b += h;
      if (q.x < 0) l += h;
      else r += h;
    }
    this.tp = Math.atan2(f - b, 2 * this.AX * cp);
    this.tr = Math.atan2(r - l, 2 * this.TR * cr);
    const yt = (f + b) / 2;
    if (!dt) {
      this.y = this.gy = yt;
      return;
    }
    const up = clamp((yt - this.gy) / dt, -14, 14);
    const step = yt - this.gy - this.vy * dt;
    const vy = this.vy - 9.8 * this.glue * dt;
    const y = this.y + vy * dt;
    this.gy = yt; // up: how fast the road rises under the car
    if (y > yt + 0.006) {
      this.air = true;
      this.y = y;
      this.vy = vy;
    } else {
      if (this.air) {
        this.land = up - vy;
        this.hv -= Math.min(2.2, this.land * 0.35);
        this.air = false;
      } else if (step > 0.05) this.hy -= step;
      this.y = yt;
      this.vy += (up - this.vy) * Math.min(1, dt * 14);
    }
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const t = dt / n;
    const rough = env.road(this.x, this.z) < 0.2 ? 0.15 : 1;
    const vib = Math.min(1, Math.abs(this.v) / 14) * rough;
    for (let i = 0; i < n; i++) {
      this.pv += ((this.tp + clamp(a, -12, 9) * T.pitch - this.p) * T.stiff - this.pv * T.damp) * t;
      this.p += this.pv * t;
      this.rv += ((this.tr + clamp(w * this.v, -9, 9) * T.roll - this.r) * T.stiff * 0.87 - this.rv * T.damp * 0.9) * t;
      this.r += this.rv * t;
      this.hv += (-this.hy * T.stiff * 1.13 - this.hv * T.damp + (Math.random() - 0.5) * vib * 62) * t;
      this.hy = clamp(this.hy + this.hv * t, -(T.travel || 0.13), T.travel || 0.13);
    }
  }
  apply(dt) {
    const R = this.R;
    const tr = this.T.travel || 0.13;
    const sp = Math.sin(this.p);
    const cp = Math.cos(this.p);
    const sr = Math.sin(this.r);
    const cr = Math.cos(this.r);
    this.spin -= (this.v * dt) / R;
    this.dist += Math.abs(this.v) * dt;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    this.body.position.y = this.hy;
    this.body.rotation.set(this.p, 0, this.r, 'YXZ');
    for (const w of this.wheels) {
      const s = clamp((w.h - this.y - this.hy - w.x * sr * cp + w.z * sp) / (cp * cr), -tr - 0.03, tr);
      w.s += (s - w.s) * (dt ? Math.min(1, dt * 28) : 1);
      w.st.position.set(w.x, R + w.s, w.z);
      w.st.rotation.y = w.z < 0 ? this.steer : 0;
      w.sp.rotation.x = this.spin;
    }
    this.root.updateMatrixWorld();
  }
  /** Lamps, beams, tyre marks in the grass, and whatever the model animates itself. */
  lights(on, dt) {
    const m = this.m;
    this.lightsOn += (on - this.lightsOn) * Math.min(1, dt * 3);
    if (Math.abs(on - this.lightsOn) < 1e-3) this.lightsOn = on; // on its own it would only ever come closer
    const k = this.lightsOn;
    m.head[0].value = lerp(m.head[1], m.head[2], k);
    m.tail[0].value = lerp(m.tail[1], m.tail[2], k) + this.brake * m.tail[3];
    for (const [u, a, b] of m.extra || []) u.value = lerp(a, b, k);
    this.beamM.uniforms.uA.value = k * 0.075;
    m.beamMesh.forEach((b) => (b.visible = k > 0.02));
    const h = m.beams[0];
    const M = this.body.matrixWorld;
    U.uHeadP.value.set(0, h[1], h[2]).applyMatrix4(M);
    // higher lamps look down more steeply, so both cars light the same piece of road
    U.uHeadD.value.set(0, -h[1] / 11, -1).transformDirection(M);
    const r = _r.set(1, 0, 0).transformDirection(M);
    U.uHeadR.value.set(r.x, r.y, r.z, Math.abs(h[0]));
    U.uHeadI.value = k * 10 * U.uGlow.value;
    const t = _r.set(0, h[1] + 0.1, m.half).applyMatrix4(M);
    U.uTailP.value.set(t.x, t.y, t.z, k * (0.16 + this.brake * 0.3) * U.uGlow.value);
    U.uCar.value.set(this.x, this.z, this.v, this.y);
    U.uCarT.value.set(Math.sin(this.yaw), Math.cos(this.yaw), Math.tan(this.tp), Math.tan(this.tr));
    U.uCarB.value.set(this.TR + 0.13, m.half, this.TR, this.AX);
    U.uCarG.value.set(this.gy, Math.exp(-2.2 * Math.max(0, this.y - this.gy)));
    m.tick?.(dt, this);
  }
  /** Dust off the verge, haze off the tyres when braking or sliding. */
  dust(dt, env) {
    const v = Math.abs(this.v);
    if (v < 3) return;
    const d = env.road(this.x, this.z);
    const off = clamp((d + 0.4) / 0.8, 0, 1);
    const sl = this.slip * (1 - off);
    const want = off * v * 1.9 + (this.brake && v > 9 ? 12 : 0) + sl * 46;
    this.dq = (this.dq || 0) + want * dt;
    const rear = this.wheels.filter((w) => w.z > 0);
    const f = this.fwd;
    while (this.dq > 1) {
      this.dq--;
      const w = rear[(Math.random() * rear.length) | 0];
      const p = V(w.x, 0.1, w.z + 0.3).applyMatrix4(this.body.matrixWorld);
      this.fx.emit({
        x: p.x,
        y: p.y,
        z: p.z,
        vx: -f.x * v * 0.12 + (Math.random() - 0.5),
        vy: 0.7 + Math.random() * 0.8,
        vz: -f.z * v * 0.12 + (Math.random() - 0.5),
        size: 0.22 + Math.random() * 0.2,
        grow: 1.15 + sl,
        life: 1.1 + Math.random() * 0.8,
        color: off > 0.4 ? [0.62, 0.5, 0.36] : [0.75, 0.75, 0.76],
        alpha: 0.11 + 0.17 * off + 0.16 * sl,
        drag: 1.4,
        rise: 0.25,
      });
    }
  }
}
