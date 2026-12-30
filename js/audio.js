// Sound for the drive. Everything is synthesised here: no sound files, no borrowed tunes.
//
// const snd = new Sound();            // silent, no AudioContext yet
// await snd.start();                  // from a click / key press
// snd.car('aandhi' | 'musafir');      snd.frame(dt, state);      snd.play('bell', 1, pan, dist);
//
// Layout of this file:  1 helpers · 2 EngineCore (sample-level engine model, also runs inside an AudioWorklet)
// 3 one-shots, birds, water ... rendered to buffers · 4 Music · 5 Sound (graph, drivetrain, mixing)

const SR = 48000;
const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => (x > a ? (x < b ? x : b) : a); // NaN falls to a
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Small seeded random generator, so that a render can be repeated exactly. */
const rng = (s) => () => {
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ------------------------------------------------------------------------------------------------------------ 2 engine
/**
 * An engine as a chain of physical parts, one sample at a time:
 * every firing cylinder opens a valve -> pressure pulse + turbulent gas -> its own header pipe (a delay line that
 * reflects)
 * -> two collectors -> two exhaust pipes (again reflecting delay lines) -> silencer body -> open air.
 * Intake valves do the same towards the front. Self-contained on purpose: its source text is also sent to the
 * AudioWorklet.
 */
export class EngineCore {
  static spec(kind) {
    return kind === 'musafir'
      ? {
          // a slow, heavy four-cylinder diesel: soft knock, long pipe, big silencer
          fire: [0, 0.2513, 0.5, 0.7492],
          gain: [1, 0.88, 1.05, 0.93],
          side: [0.5, 0.5, 0.5, 0.5],
          head: [0.42, 0.36, 0.38, 0.46],
          idle: 760,
          red: 3600,
          open: 0.36,
          tau0: 0.0007,
          tauA: 12,
          hump: 0.55,
          gas: 0.035,
          refl: -0.42,
          pipe: [3.9, 4.15],
          pipeR: -0.5,
          pipeLP: 0.2,
          drive: 0.7,
          cut: [420, 1500],
          body: [
            [88, 1.1, 1.5],
            [196, 1.0, 7],
            [430, 1.1, 3],
          ],
          knock: 0.055,
          knockF: [980, 1730, 2620],
          intF: [150, 340],
          intake: 0.32,
          breath: 0.06,
          whine: [11.3, 0.006],
          turbo: 0.004,
          tick: 0.01,
          out: 1.25,
          tilt: 0.6,
          lope: 0.05,
        }
      : {
          // five cylinders in a row: a fifth-based, slightly uneven song, short side pipes
          fire: [0, 0.2025, 0.3985, 0.6015, 0.799],
          gain: [1, 0.86, 1.06, 0.8, 0.95],
          side: [0.68, 0.4, 0.62, 0.34, 0.5],
          head: [0.58, 0.73, 0.5, 0.82, 0.65],
          idle: 1050,
          red: 8300,
          open: 0.34,
          tau0: 0.00009,
          tauA: 8,
          hump: 0.3,
          gas: 0.05,
          refl: -0.5,
          pipe: [1.55, 1.72],
          pipeR: -0.6,
          pipeLP: 0.34,
          drive: 1.0,
          cut: [900, 4300],
          body: [
            [118, 1.1, 5],
            [390, 1.3, 4],
            [1150, 1.1, 2.5],
          ],
          knock: 0,
          knockF: [],
          intF: [265, 640],
          intake: 0.55,
          breath: 0.24,
          whine: [9.7, 0.01],
          turbo: 0,
          tick: 0.012,
          out: 0.95,
          tilt: 0.5,
          lope: 0.45,
        };
  }
  constructor(sr, kind, seed = 7) {
    const S = (this.S = EngineCore.spec(kind));
    this.sr = sr;
    this.n = S.fire.length;
    this.seed = seed | 0 || 1;
    this.ph = 0;
    this.rpm = this.rpmT = S.idle;
    this.load = this.loadT = 0;
    this.wob = 0;
    this.wobT = 0;
    this.popAt = 0;
    this.pops = [];
    const N = this.n;
    const C = 520;
    const dl = (m) => {
      const len = ((m * 2) / C) * sr;
      const size = 1 << Math.ceil(Math.log2(len + 4));
      return { b: new Float32Array(size), m: size - 1, len, i: 0, lp: 0 };
    };
    this.last = new Float64Array(N);
    this.amp = new Float64Array(N).fill(1);
    this.p1 = new Float64Array(N);
    this.p2 = new Float64Array(N);
    this.rest = new Float64Array(N);
    this.hd = S.head.map(dl);
    this.pp = S.pipe.map(dl);
    this.bq = [0, 1].map(() => S.body.map(([f, q, g]) => this.peak(f, q, g)));
    this.lp = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    this.dc = [
      [0, 0],
      [0, 0],
      [0, 0],
    ];
    this.gl = 0;
    this.gl2 = 0;
    this.ib = S.intF.map((f) => ({ f, a: 0, b: 0 }));
    this.nb = { a: 0, b: 0 };
    this.kn = S.knockF.map((f) => {
      const r = Math.exp(-1 / (sr * 0.0024));
      return { c: 2 * r * Math.cos((6.283185 * f) / sr), r2: r * r, y1: 0, y2: 0 };
    });
    this.kx = 0;
    this.w1 = 0;
    this.w2 = 0;
    this.tb = 0;
    this.tb2 = 0;
    this.hp = 0;
    this.pe = 0;
    this.pn = 0;
    this.xe = 0;
  }
  rnd() {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return x * 4.656612873e-10;
  } // -1 .. 1
  peak(f, q, g) {
    const A = Math.pow(10, g / 40);
    const w = (6.283185 * f) / this.sr;
    const a = Math.sin(w) / (2 * q);
    const c = -2 * Math.cos(w);
    const d = 1 + a / A;
    return { b0: (1 + a * A) / d, b1: c / d, b2: (1 - a * A) / d, a1: c / d, a2: (1 - a / A) / d, z1: 0, z2: 0 };
  }
  /** One crackle in the exhaust, strength 0-1. */
  pop(k) {
    this.pe += 0.9 * k;
    this.xe += (this.rnd() < 0 ? -1 : 1) * 1.6 * k;
  }
  /** Adds nothing: overwrites L, R (exhaust, two pipes) and F (front: intake, mechanical noise). */
  render(L, R, F, n) {
    const S = this.S;
    const sr = this.sr;
    const N = this.n;
    const idle = S.idle;
    const red = S.red;
    const ks = 1 - Math.exp(-1 / (sr * 0.018));
    const kl = 1 - Math.exp(-1 / (sr * 0.03));
    const pd = Math.exp(-1 / (sr * 0.0065));
    // block-rate quantities
    const r0 = this.rpm;
    const u = Math.min(1, Math.max(0, (r0 - idle) / (red - idle)));
    const ld = this.load;
    const slow = Math.max(0, 1 - (r0 - idle) / (idle * 0.7));
    const tau = Math.max(3, (S.tau0 + S.tauA / (6 * r0)) * sr);
    const kp = 1 - Math.exp(-1 / tau);
    const kg = 5.5 / 1; // two one-poles in a row: t * exp(-t / tau)
    const cut = S.cut[0] + (S.cut[1] - S.cut[0]) * Math.min(1, 0.72 * ld + 0.38 * u);
    const kc = 1 - Math.exp((-6.283185 * cut) / sr);
    const drive = S.drive * (0.75 + 0.9 * ld);
    const body = (0.36 + 0.64 * ld) * (1 - 0.3 * u);
    const gas = S.gas * (0.35 + 0.65 * ld);
    const ig = S.intake * ld * (0.45 + 0.55 * u);
    const br = S.breath * ld * (0.3 + 0.7 * u);
    const bf = 700 + 1500 * u;
    const g1 = 2 * Math.sin((Math.PI * bf) / sr);
    const wh = S.whine[1] * (0.25 + 0.75 * ld) * Math.min(1, u * 2.2);
    for (const b of this.ib) b.g = 2 * Math.sin((Math.PI * b.f * (1 + 0.18 * u)) / sr);
    for (let i = 0; i < n; i++) {
      this.rpm += (this.rpmT - this.rpm) * ks;
      this.load += (this.loadT - this.load) * kl;
      this.wob += (this.wobT - this.wob) * 0.0004;
      const inc = (this.rpm * (1 + this.wob)) / (120 * sr);
      const before = this.ph;
      let ph = before + inc;
      if (ph >= 1) ph -= 1;
      this.ph = ph;
      let cL = 0;
      let cR = 0;
      let front = 0;
      let flow = 0;
      const w = this.rnd();
      this.gl += (w - this.gl) * 0.35;
      const nz = this.gl;
      for (let c = 0; c < N; c++) {
        let p = ph - S.fire[c];
        if (p < 0) p += 1;
        if (p < this.last[c]) {
          // the valve opens: this cylinder has just fired
          const q = Math.max(0, 1 - p / inc);
          const j = this.rnd();
          const lope = slow * (1 - ld) * S.lope;
          this.amp[c] = S.gain[c] * (1 + (0.022 + 0.04 * slow) * j - (j > 0.25 ? lope * (0.4 + 0.6 * j) : 0));
          const A = this.amp[c] * tau * 0.42;
          this.p1[c] += A * q;
          this.rest[c] = A * (1 - q);
          this.wobT = this.rnd() * (0.002 + 0.02 * slow * (1 - ld));
          if (S.knock) this.kx += S.knock * (0.55 + 0.45 * ld) * (1 + 0.5 * this.rnd()) * (1 - 0.35 * u);
        } else if (this.rest[c]) {
          this.p1[c] += this.rest[c];
          this.rest[c] = 0;
        } // the pulse falls between two samples: split it, or its loudness would jitter
        this.last[c] = p;
        this.p2[c] += (this.p1[c] - this.p2[c]) * kp;
        this.p1[c] -= this.p1[c] * kp;
        let x = this.p2[c] * kp * kg;
        if (p < S.open) {
          const k = p / S.open;
          const h = 4 * k * (1 - k);
          x += this.amp[c] * (S.hump * h * h * 0.5 + gas * h * nz * 2.2);
        }
        x *= body;
        const d = this.hd[c];
        const rp = d.i - d.len;
        const ri = Math.floor(rp);
        const fr = rp - ri;
        const back = d.b[ri & d.m] * (1 - fr) + d.b[(ri + 1) & d.m] * fr;
        d.lp += (back - d.lp) * 0.42;
        x += S.refl * d.lp;
        d.b[d.i & d.m] = x;
        d.i++;
        cL += x * S.side[c];
        cR += x * (1 - S.side[c]);
        let q = p + 0.5;
        if (q >= 1) q -= 1;
        if (q < 0.3) {
          const k = q / 0.3;
          const h = 4 * k * (1 - k);
          flow += h * h * S.gain[N - 1 - c];
        } // intake stroke
      }
      // crackle: unburnt mixture going off inside the pipe
      this.pe *= pd;
      this.xe *= 0.93;
      const cr = this.pe > 1e-4 ? this.pe * nz * 2.4 + this.xe : 0;
      for (let s = 0; s < 2; s++) {
        const d = this.pp[s];
        const rp = d.i - d.len;
        const ri = Math.floor(rp);
        const fr = rp - ri;
        const back = d.b[ri & d.m] * (1 - fr) + d.b[(ri + 1) & d.m] * fr;
        d.lp += (back - d.lp) * S.pipeLP;
        let x = (s ? cR : cL) + cr * (s ? 0.8 : 1) + S.pipeR * d.lp;
        d.b[d.i & d.m] = x;
        d.i++;
        const dc = this.dc[s];
        dc[0] += (x - dc[0]) * 0.0035;
        x = (x - dc[0]) * drive;
        x = x / (1 + Math.abs(x) * 0.55); // soft gas-dynamic steepening
        for (const b of this.bq[s]) {
          const y = b.b0 * x + b.z1;
          b.z1 = b.b1 * x - b.a1 * y + b.z2;
          b.z2 = b.b2 * x - b.a2 * y;
          x = y;
        }
        const l = this.lp[s];
        l[0] += (x - l[0]) * kc;
        l[1] += (l[0] - l[1]) * kc;
        x = l[1] * 0.93 + (x - l[0]) * 0.05;
        l[2] += (x - l[2]) * 0.055;
        (s ? R : L)[i] = (x - S.tilt * l[2]) * S.out; // a small opening radiates highs better than lows
      }
      // front of the car
      const dc = this.dc[2];
      dc[0] += (flow - dc[0]) * 0.002;
      const fl = flow - dc[0];
      for (const b of this.ib) {
        b.a += b.g * b.b;
        const h = fl - b.a - 0.22 * b.b;
        b.b += b.g * h;
        front += b.b * ig * 0.5;
      }
      const nn = this.nb;
      nn.a += g1 * nn.b;
      const h = w - nn.a - 0.9 * nn.b;
      nn.b += g1 * h;
      front += nn.b * flow * br;
      if (S.knock) {
        const k = this.kx;
        this.kx *= 0.9;
        let y = 0;
        for (const m of this.kn) {
          const v = k * 0.12 + m.c * m.y1 - m.r2 * m.y2;
          m.y2 = m.y1;
          m.y1 = v;
          y += v;
        }
        front += y * 0.55;
      }
      this.w1 += inc * 2 * S.whine[0];
      if (this.w1 >= 1) this.w1 -= 1;
      const wv = Math.sin(this.w1 * 6.283185);
      front += wh * wv * (1 + 0.35 * wv);
      if (S.turbo) {
        this.tb += (ld * (0.3 + 0.7 * u) - this.tb) * 0.00002;
        this.tb2 += (1900 + 3600 * this.tb) / sr;
        if (this.tb2 >= 1) this.tb2 -= 1;
        front += S.turbo * this.tb * Math.sin(this.tb2 * 6.283185);
      }
      this.hp += (w - this.hp) * 0.4;
      front += (w - this.hp) * S.tick * (0.25 + u) * (flow > 0.6 ? flow - 0.6 : 0);
      F[i] = front;
    }
  }
}

/**
 * The valley's echo: eight delay lines feeding each other through a lossless mix, each losing its highs a little faster
 * than its lows.
 */
export class EchoCore {
  constructor(sr) {
    const ms = [31.7, 37.3, 43.9, 49.1, 57.7, 64.3, 73.1, 83.9];
    this.n = ms.map((m) => Math.round((m * sr) / 1000));
    this.b = this.n.map((n) => new Float32Array(n));
    this.i = new Int32Array(8);
    this.l = new Float64Array(8);
    this.g = ms.map((m) => Math.pow(10, (-3 * m) / 1000 / 1.9));
    this.k = 1 - Math.exp((-6.283185 * 5200) / sr);
    this.v = new Float64Array(8);
    this.pre = [new Float32Array(Math.round(0.019 * sr)), new Float32Array(Math.round(0.024 * sr))];
    this.p = [0, 0];
    this.h = [0, 0];
    this.c = 1 - Math.exp((-6.283185 * 170) / sr);
  }
  render(inL, inR, L, R, n) {
    const { b, i: at, l, g, k, v, pre, p, h, c } = this;
    for (let s = 0; s < n; s++) {
      const a = [inL ? inL[s] : 0, inR ? inR[s] : 0];
      let xl = a[0];
      let xr = a[1];
      h[0] += (xl - h[0]) * c;
      h[1] += (xr - h[1]) * c;
      xl -= h[0];
      xr -= h[1]; // no mud below 170 Hz
      let t = pre[0][p[0]];
      pre[0][p[0]] = xl;
      if (++p[0] === pre[0].length) p[0] = 0;
      xl = t;
      t = pre[1][p[1]];
      pre[1][p[1]] = xr;
      if (++p[1] === pre[1].length) p[1] = 0;
      xr = t;
      for (let j = 0; j < 8; j++) {
        l[j] += (b[j][at[j]] - l[j]) * k;
        v[j] = l[j] * g[j];
      }
      L[s] = 0.42 * (v[0] - v[2] + v[4] - v[6]) + 0.12 * xl;
      R[s] = 0.42 * (v[1] - v[3] + v[5] - v[7]) + 0.12 * xr;
      for (let w = 4; w; w >>= 1)
        for (let j = 0; j < 8; j++)
          if (!(j & w)) {
            const x = v[j];
            const y = v[j + w];
            v[j] = x + y;
            v[j + w] = x - y;
          }
      for (let j = 0; j < 8; j++) {
        b[j][at[j]] = v[j] * 0.35355339 + (j & 1 ? xr : xl) * (j & 2 ? -0.5 : 0.5) + 1e-20;
        if (++at[j] === b[j].length) at[j] = 0;
      }
    }
  }
}

// ----------------------------------------------------------------------------------------- 3 sounds made ahead of time
// Every maker returns [mono] or [left, right]; `r` is a seeded random generator.
const B = (sec) => new Float32Array(Math.ceil(sec * SR));
const wn = (r) => r() * 2 - 1;
/** Struck object: a sum of ringing modes [frequency, seconds to -60 dB, level]. Each starts at a zero crossing. */
const modes = (o, at, amp, list) => {
  const i0 = Math.max(0, (at * SR) | 0);
  for (const [f, t, a] of list) {
    if (f > SR * 0.45) continue;
    const w = (TAU * f) / SR;
    const d = Math.exp(-6.9 / (t * SR));
    const c = 2 * d * Math.cos(w);
    const d2 = d * d;
    const n = Math.min(o.length, i0 + ((t * 1.15 * SR) | 0));
    let y1 = 0;
    let y2 = (-Math.sin(w) / d) * a * amp;
    for (let i = i0; i < n; i++) {
      const y = c * y1 - d2 * y2;
      o[i] += y;
      y2 = y1;
      y1 = y;
    }
  }
  return o;
};
/** State-variable filter; f may be a number or a function of time. mode: 'b'and, 'l'ow, 'h'igh. */
const filt = (x, f, q, mode = 'b') => {
  let a = 0;
  let b = 0;
  let g = 0;
  const fn = typeof f === 'function' ? f : null;
  const k = 1 / q;
  if (!fn) g = Math.tan((Math.PI * Math.min(f, SR * 0.45)) / SR);
  for (let i = 0; i < x.length; i++) {
    if (fn && !(i & 15)) g = Math.tan((Math.PI * clamp(fn(i / SR), 20, SR * 0.45)) / SR);
    const v3 = x[i] - b;
    const v1 = (a + g * v3) / (1 + g * (g + k));
    const v2 = b + g * v1;
    a = 2 * v1 - a;
    b = 2 * v2 - b;
    x[i] = mode === 'b' ? v1 * k : mode === 'l' ? v2 : x[i] - k * v1 - v2;
  }
  return x;
};
const env = (x, f) => {
  for (let i = 0; i < x.length; i++) x[i] *= f(i / SR);
  return x;
};
const noise = (sec, r) => {
  const x = B(sec);
  for (let i = 0; i < x.length; i++) x[i] = wn(r);
  return x;
};
const add = (o, x, at = 0, g = 1) => {
  const k = (at * SR) | 0;
  const n = Math.min(x.length, o.length - k);
  for (let i = 0; i < n; i++) o[k + i] += x[i] * g;
  return o;
};
const addLoop = (o, x, at, g) => {
  let k = (at * SR) | 0;
  for (let i = 0; i < x.length; i++) {
    k %= o.length;
    o[k++] += x[i] * g;
  }
};
/** Attack and decay curve: rises in a seconds, falls 60 dB in d seconds. */
const ad = (a, d) => (t) => (t < a ? 0.5 - 0.5 * Math.cos((Math.PI * t) / a) : Math.exp((-6.9 * (t - a)) / d));
/** Sets the peak, removes the mean, rounds off both ends. */
const fin = (chs, pk = 0.7, tail = 0.03) => {
  let m = 1e-9;
  for (const x of chs) {
    let s = 0;
    for (const v of x) s += v;
    s /= x.length;
    const k = Math.min(x.length >> 1, (tail * SR) | 0);
    for (let i = 0; i < x.length; i++) x[i] -= s;
    for (let i = 0; i < 64; i++) x[i] *= i / 64;
    for (let i = 0; i < k; i++) x[x.length - 1 - i] *= i / k;
    for (const v of x) m = Math.max(m, Math.abs(v));
  }
  for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= pk / m;
  return chs;
};
/** Turns a recording that is xf seconds too long into a seamless loop. */
const loop = (chs, xf) => {
  const k = (xf * SR) | 0;
  return chs.map((x) => {
    const n = x.length - k;
    const o = x.slice(0, n);
    for (let i = 0; i < k; i++) {
      const a = ((Math.PI / 2) * i) / k;
      o[i] = x[i] * Math.sin(a) + x[n + i] * Math.cos(a);
    }
    return o;
  });
};
const rms = (chs, lvl) => {
  let s = 0;
  let n = 0;
  for (const x of chs) {
    for (const v of x) s += v * v;
    n += x.length;
  }
  s = lvl / Math.sqrt(s / n + 1e-12);
  for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= s;
  return chs;
};
/** A sung line: points [time, Hz, level]; smooth in between, a few soft overtones, optional flutter [Hz, depth]. */
const sing = (o, at, pts, { h = [1, 0.06, 0.02], fl = [0, 0], g = 1, breath = 0, r } = {}) => {
  let ph = 0;
  let k = 0;
  let nz = 0;
  const end = pts[pts.length - 1][0];
  const n = (end * SR) | 0;
  const i0 = (at * SR) | 0;
  for (let i = 0; i < n && i0 + i < o.length; i++) {
    const t = i / SR;
    while (k < pts.length - 2 && t >= pts[k + 1][0]) k++;
    const a = pts[k];
    const b = pts[k + 1];
    const u = smooth(a[0], b[0], t);
    const f = a[1] * Math.pow(b[1] / a[1], u) * (1 + fl[1] * Math.sin(TAU * fl[0] * t));
    ph += (TAU * f) / SR;
    let y = 0;
    for (let j = 0; j < h.length; j++) y += h[j] * Math.sin(ph * (j + 1));
    if (breath) {
      nz += (wn(r) - nz) * 0.3;
      y += nz * breath;
    }
    o[i0 + i] += y * g * lerp(a[2], b[2], u);
  }
  return o;
};
/** A bubble under water: a sine that rises a little as it dies. */
const bubble = (r, f0, d) => {
  const x = B(d * 1.2);
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / SR;
    ph += (TAU * f0 * (1 + ((1.6 * t) / d) * 0.35)) / SR;
    x[i] = Math.sin(ph) * Math.exp((-6 * t) / d) * Math.min(1, t * 900);
  }
  return x;
};
const pan2 = (L, R, x, at, g, p, wrap) => {
  const a = ((p + 1) * Math.PI) / 4;
  const f = wrap ? addLoop : add;
  f(L, x, at, g * Math.cos(a));
  f(R, x, at, g * Math.sin(a));
};
const D = (semi) => 146.832 * Math.pow(2, semi / 12); // everything pitched lives around D

/** Plucked string (delay line with a gentle loss filter), two slightly detuned strings over a small wooden body. */
const pluck = (midi, r, bright = 0.5, sec = 3.4) => {
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const o = B(sec);
  const t60 = clamp(5.2 - (midi - 38) * 0.07, 1.3, 5);
  for (const [cents, g] of [
    [-1.6, 0.6],
    [1.9, 0.5],
  ]) {
    const per = SR / (f * Math.pow(2, cents / 1200));
    const N = Math.floor(per - 0.5);
    const fr = per - 0.5 - N;
    const d = new Float32Array(N + 2);
    const pick = Math.max(2, (N * 0.17) | 0);
    let l = 0;
    let l2 = 0;
    const k0 = clamp((TAU * (900 + 5200 * bright + f * 1.5)) / SR, 0.02, 0.9);
    for (let k = 0; k < 3; k++)
      for (let i = 0; i < N; i++) {
        const s = (i < pick ? 1 - pick / N : -pick / N) + 0.1 * wn(r);
        l += (s - l) * k0;
        l2 += (l - l2) * k0;
        if (k === 2) d[i] = l2;
      }
    /* a string pulled aside at one sixth of its length and let go */ let mean = 0;
    let e2 = 0;
    for (let i = 0; i < N; i++) mean += d[i] / N;
    for (let i = 0; i < N; i++) {
      d[i] -= mean;
      e2 += d[i] * d[i];
    }
    e2 = Math.sqrt(e2 / N) + 1e-9;
    const loss = Math.exp(-6.9 / (t60 * f));
    const S = 0.5;
    let p = 0;
    let x1 = 0;
    let ap = 0;
    let ap1 = 0;
    const C = (1 - fr) / (1 + fr);
    for (let i = 0; i < o.length; i++) {
      const x = d[p];
      const y = loss * (S * x + (1 - S) * x1);
      x1 = x;
      const z = C * (y - ap) + ap1;
      ap1 = y;
      ap = z;
      d[p] = z;
      if (++p >= N) p = 0;
      o[i] += (x / e2) * g * 0.3;
    }
  }
  const dry = o.slice();
  for (const [bf, q, g] of [
    [178, 3, 0.35],
    [395, 4, 0.22],
    [860, 5, 0.1],
  ])
    add(o, filt(dry.slice(), bf, q), 0, g);
  env(o, (t) => smooth(0, 0.005, t) * (0.55 + 0.45 * Math.exp(-t * 2.2)));
  return fin([o], 0.7, 0.4);
};
/**
 * Warm endless chord-bed sample: every overtone is spread into a narrow band with random phases, then transformed back
 * (loops perfectly).
 */
const padTone = (midi, r) => {
  const N = 1 << 17;
  const sr = 24000;
  const f = 440 * Math.pow(2, (midi - 69) / 12);
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  for (let h = 1; h * f < 6500; h++) {
    const c = h * f;
    const a = Math.pow(h, -1.55) * (h % 2 ? 1 : 0.72) * (1 + 0.8 * Math.exp(-Math.pow((c - 620) / 260, 2)));
    const bw = c * (Math.pow(2, 22 / 1200) - 1) * Math.pow(h, 0.15) + 0.4;
    const k0 = Math.max(1, (((c - 4 * bw) * N) / sr) | 0);
    const k1 = Math.min(N / 2 - 1, (((c + 4 * bw) * N) / sr) | 0);
    for (let k = k0; k <= k1; k++) {
      const z = ((k * sr) / N - c) / bw;
      const m = (a * Math.exp(-z * z)) / Math.sqrt(bw);
      const p = r() * TAU;
      re[k] += m * Math.cos(p);
      im[k] += m * Math.sin(p);
    }
    const kc = Math.round((c * N) / sr);
    const p = r() * TAU;
    const m = a * 2.1 * Math.sqrt(N / sr);
    re[kc] += m * Math.cos(p);
    im[kc] += m * Math.sin(p);
  } // the steady line in the middle keeps the tone from wobbling
  for (let i = 1, j = 0; i < N; i++) {
    let b = N >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let s = 2; s <= N; s <<= 1) {
    const w = TAU / s;
    const hs = s >> 1;
    const co = new Float32Array(hs);
    const si = new Float32Array(hs);
    for (let k = 0; k < hs; k++) {
      co[k] = Math.cos(w * k);
      si[k] = Math.sin(w * k);
    }
    for (let i = 0; i < N; i += s)
      for (let k = 0; k < hs; k++) {
        const a = i + k;
        const b = a + hs;
        const x = re[b] * co[k] - im[b] * si[k];
        const y = re[b] * si[k] + im[b] * co[k];
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
  }
  return rms([re], 0.12); // the real part; imaginary part is the same sound shifted by 90 degrees
};

const MAKE = {
  // ---- one-shots
  chime: (r) => {
    const L = B(3);
    const R = B(3);
    [
      [24, 0],
      [31, 0.11],
      [28, 0.2],
      [36, 0.34],
    ].forEach(([s, t], i) => {
      const f = D(s);
      const x = B(2.6);
      modes(x, 0, 1, [
        [f, 2.2, 1],
        [f * 1.0016, 2, 0.5],
        [f * 2.76, 0.9, 0.42],
        [f * 5.4, 0.35, 0.18],
        [f * 8.93, 0.12, 0.07],
      ]);
      pan2(L, R, x, t, 0.8 - 0.1 * i, [-0.5, 0.35, -0.1, 0.6][i]);
    });
    return fin([L, R], 0.6, 0.3);
  },
  bell: (r) => {
    const L = B(5.5);
    const R = B(5.5);
    const f = D(12);
    [L, R].forEach((x, c) => {
      const k = c ? 1.0007 : 0.9995;
      modes(x, 0, 1, [
        [f * 0.5, 5.2, 0.24],
        [f * k, 4, 0.7],
        [f * 1.0021 * k, 3.6, 0.4],
        [f * 1.189, 2.6, 0.42],
        [f * 1.504, 1.9, 0.25],
        [f * 2 * k, 2.1, 0.62],
        [f * 2.006, 1.8, 0.3],
        [f * 2.51, 1, 0.2],
        [f * 2.66, 0.9, 0.18],
        [f * 3.01, 0.8, 0.2],
        [f * 4.16, 0.5, 0.16],
        [f * 5.43, 0.3, 0.1],
        [f * 6.8, 0.16, 0.07],
      ]);
      add(x, env(filt(noise(0.05, r), 2200, 1), ad(0.001, 0.03)), 0, 0.5);
    });
    return fin([L, R], 0.65, 0.8);
  },
  whoosh: (r) =>
    [0, 1]
      .map((c) => {
        const u = (t) => Math.exp(-Math.pow((t - (0.44 + c * 0.05)) / 0.19, 2));
        const x = filt(noise(1.2, r), (t) => 260 + 1500 * u(t), 1.1);
        const y = filt(noise(1.2, r), (t) => 900 + 3000 * u(t), 0.7);
        env(x, (t) => u(t) * smooth(0, 0.15, t) * smooth(1.2, 0.8, t));
        env(y, (t) => u(t) ** 2 * 0.22);
        return add(x, y);
      })
      .reduce((a, x) => (a.push(x), a.length === 2 ? fin(a, 0.6) : a), []),
  clack: (r) => {
    const x = B(0.35);
    modes(x, 0, 1, [
      [640, 0.09, 0.8],
      [1180, 0.06, 0.7],
      [1890, 0.04, 0.45],
      [3050, 0.022, 0.25],
    ]);
    add(x, env(filt(noise(0.02, r), 2600, 0.8), ad(0.0006, 0.009)), 0, 0.9);
    modes(x, 0.052, 0.3, [
      [690, 0.07, 0.8],
      [1260, 0.05, 0.7],
      [2010, 0.03, 0.4],
    ]);
    return fin([x], 0.6);
  },
  thud: (r) => {
    const x = B(0.7);
    let p = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p += (TAU * (46 + 62 * Math.exp(-t * 34))) / SR;
      x[i] = Math.sin(p) * ad(0.002, 0.26)(t);
    }
    add(x, env(filt(noise(0.22, r), 340, 0.7, 'l'), ad(0.001, 0.07)), 0, 0.9);
    modes(x, 0.004, 0.24, [
      [172, 0.1, 1],
      [311, 0.06, 0.6],
      [742, 0.03, 0.35],
    ]);
    for (let i = 0; i < 9; i++) modes(x, 0.05 + 0.24 * r(), 0.05 * r(), [[1500 + 1800 * r(), 0.02, 1]]);
    return fin([x], 0.75, 0.08);
  },
  coin: (r) => {
    const L = B(1.5);
    const R = B(1.5);
    let t = 0;
    let gap = 0.21;
    let g = 1;
    for (let i = 0; t < 1.05; i++) {
      const x = B(0.6);
      const j = 1 + 0.004 * wn(r);
      modes(x, 0, 1, [
        [3140 * j, 0.42, 0.5],
        [3178 * j, 0.36, 0.3],
        [5230 * j, 0.22, 0.4],
        [7420 * j, 0.12, 0.3],
        [9800 * j, 0.06, 0.15],
        [1450, 0.02, 0.35],
      ]);
      pan2(L, R, x, t, g, 0.15 * wn(r));
      t += gap;
      gap *= 0.77 + 0.03 * r();
      if (gap < 0.018) gap = 0.018;
      g *= 0.74;
    }
    return fin([L, R], 0.42, 0.2);
  },
  flip: (r) => {
    const x = B(0.45);
    const s = env(
      filt(noise(0.2, r), (t) => 900 + 9000 * t, 0.8),
      (t) => Math.sin(Math.PI * clamp(t / 0.2)) ** 2 * (0.7 + 0.3 * Math.sin(TAU * 46 * t)),
    );
    add(x, s, 0, 0.8);
    modes(x, 0.19, 0.7, [
      [310, 0.09, 0.9],
      [720, 0.05, 0.5],
      [1530, 0.025, 0.3],
    ]);
    add(x, env(filt(noise(0.05, r), 1900, 0.7), ad(0.001, 0.03)), 0.19, 0.6);
    return fin([x], 0.5);
  },
  pulse: () => {
    const x = B(0.9);
    let p = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p += (TAU * (D(0) * (1 + 0.35 * Math.exp(-t * 26)))) / SR;
      x[i] =
        (Math.sin(p) + 0.28 * Math.sin(2 * p) * Math.exp(-t * 7) + 0.12 * Math.sin(3 * p) * Math.exp(-t * 11)) *
        ad(0.008, 0.75)(t);
    }
    return fin([x], 0.6, 0.1);
  },
  sizzle: (r) => {
    const mk = () => {
      const x = env(filt(noise(2.2, r), 5200, 0.6), (t) => 0.1 * smooth(0, 0.05, t) * Math.exp(-1.6 * t));
      for (let t = 0; t < 1.9; t += 0.0015 + 0.012 * r() * (1 + 2 * t)) {
        const g = Math.pow(r(), 2.2) * Math.exp(-1.3 * t);
        add(x, env(filt(noise(0.012, r), 2600 + 6000 * r(), 2.5), ad(0.0004, 0.003 + 0.007 * r())), t, g);
      }
      return x;
    };
    return fin([mk(), mk()], 0.4, 0.3);
  },
  steam: (r) =>
    fin(
      [0, 1].map(() => {
        const x = filt(noise(2, r), (t) => 2600 + 1700 * smooth(0, 0.25, t) - 700 * t, 0.7);
        add(x, filt(noise(2, r), 620, 1), 0, 0.35);
        return env(
          x,
          (t) =>
            smooth(0, 0.12, t) *
            Math.exp(-2.1 * Math.max(0, t - 0.4)) *
            (1 + 0.12 * Math.sin(TAU * 11 * t + 2 * Math.sin(3 * t))),
        );
      }),
      0.4,
      0.4,
    ),
  firework: (r) => {
    const L = B(4.2);
    const R = B(4.2);
    sing(
      L,
      0,
      [
        [0, 880, 0],
        [0.12, 1150, 0.05],
        [0.75, 1950, 0.035],
        [0.86, 2050, 0],
      ],
      { h: [1, 0.2], fl: [23, 0.012] },
    );
    add(R, L);
    const at = 0.92;
    const boom = env(
      filt(noise(1.8, r), (t) => 90 + 1500 * Math.exp(-t * 9), 0.7, 'l'),
      ad(0.002, 1.2),
    );
    add(L, boom, at, 2.6);
    add(R, boom, at + 0.0004, 2.6);
    for (const x of [L, R]) {
      let p = 0;
      for (let i = 0; i < SR; i++) {
        const t = i / SR;
        p += (TAU * (44 + 60 * Math.exp(-t * 18))) / SR;
        x[((at * SR) | 0) + i] += Math.sin(p) * ad(0.003, 0.8)(t) * 0.45;
      }
    }
    for (let i = 0; i < 260; i++) {
      const t = at + 0.28 + 2.3 * Math.pow(r(), 1.25);
      const g = 0.3 * Math.pow(r(), 1.7) * Math.exp(-0.9 * (t - at));
      pan2(L, R, env(filt(noise(0.03, r), 1500 + 4500 * r(), 1.4), ad(0.0005, 0.008 + 0.016 * r())), t, g, wn(r) * 0.9);
    }
    return fin([L, R], 0.75, 0.4);
  },
  crowd: (r) => {
    const T = 4.2;
    const L = B(T);
    const R = B(T);
    const sh = (t) => smooth(0, 0.35, t) * (1 - 0.35 * smooth(0.8, 2.2, t)) * smooth(T, 2.3, t);
    for (let v = 0; v < 26; v++) {
      const x = B(T - 0.4);
      const f = (v % 3 ? 128 : 215) * Math.pow(2, wn(r) * 0.42);
      const up = 1.12 + 0.35 * r();
      const d = 0.8 + 1.5 * r();
      const dn = 0.12 + 0.35 * r();
      let p = 0;
      let n = 0;
      let dr = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / SR;
        if (!(i & 255)) dr += (wn(r) * 0.16 - dr) * 0.1;
        p += (f * (1 + (up - 1) * smooth(0, 0.35, t) - dn * smooth(0.4, d + 0.5, t) + dr)) / SR;
        p -= p | 0;
        n += (wn(r) - n) * 0.5;
        x[i] = (p < 0.55 ? Math.sin((Math.PI * p) / 0.55) ** 2 - 0.45 : -0.45) + n * 0.12;
      }
      const a = B(T - 0.4);
      const op = 0.85 + 0.35 * r();
      add(a, filt(x.slice(), 720 * op, 5), 0, 1);
      add(a, filt(x.slice(), 1180 * op, 7), 0, 0.6);
      add(a, filt(x, 2650 * op, 8), 0, 0.3);
      env(a, (t) => smooth(0, 0.18, t) * smooth(d + 0.6, d * 0.35, t));
      pan2(L, R, a, r() * 0.3, 0.32 * (0.4 + 0.6 * r()), wn(r));
    }
    for (let c = 0; c < 34; c++) {
      let t = 0.35 + r() * 0.5;
      const per = 0.17 + 0.11 * r();
      const p = wn(r);
      const f = 900 + 1500 * r();
      const g0 = 0.1 + 0.4 * r() * r();
      while (t < T - 0.25) {
        pan2(
          L,
          R,
          env(filt(noise(0.03, r), f * (1 + 0.1 * wn(r)), 1.6), ad(0.0008, 0.018)),
          t,
          g0 * sh(t) * (0.6 + 0.4 * r()),
          p,
        );
        t += per * (1 + 0.12 * wn(r));
      }
    }
    return fin([L, R], 0.5, 0.6);
  },
  page: (r) => {
    const x = env(
      filt(noise(0.6, r), (t) => 700 + 2100 * smooth(0, 0.22, t) - 1500 * smooth(0.25, 0.5, t), 0.6),
      (t) => smooth(0, 0.1, t) * smooth(0.42, 0.18, t) * (0.6 + 0.4 * Math.sin(TAU * (30 * t + 40 * t * t))),
    );
    for (let i = 0; i < 26; i++)
      add(x, env(filt(noise(0.01, r), 1500 + 2500 * r(), 1.5), ad(0.0005, 0.006)), 0.05 + 0.38 * r(), 0.8 * r() * r());
    modes(x, 0.42, 0.22, [
      [210, 0.07, 1],
      [430, 0.05, 0.5],
    ]);
    return fin([x], 0.42);
  },
  crystal: (r) => {
    const L = B(3.4);
    const R = B(3.4);
    [36, 43, 47, 50, 55].forEach((s, i) => {
      const f = D(s);
      const x = B(2.8);
      modes(x, 0, 1, [
        [f, 2.6, 0.7],
        [f * 1.0024, 2.4, 0.45],
        [f * 2.32, 1.1, 0.16],
        [f * 4.25, 0.5, 0.05],
      ]);
      pan2(
        L,
        R,
        env(x, (t) => smooth(0, 0.006, t)),
        i * 0.075,
        0.6 - 0.07 * i,
        [-0.7, 0.5, -0.2, 0.75, 0][i],
      );
    });
    return fin([L, R], 0.42, 0.5);
  },
  door: (r) => {
    const x = B(1.9);
    add(x, env(filt(noise(0.03, r), 2100, 1.2), ad(0.0008, 0.016)), 0.02, 0.7);
    modes(x, 0.022, 0.4, [
      [540, 0.07, 1],
      [1320, 0.05, 0.6],
      [2480, 0.05, 0.35],
    ]);
    let t = 0.2;
    let k = 0;
    while (t < 1.12) {
      const u = (t - 0.2) / 0.92;
      const rate = 48 + 70 * Math.sin(Math.PI * u) + 16 * Math.sin(u * 23);
      modes(x, t, 0.1 * Math.sin(Math.PI * u) ** 0.8 * (0.75 + 0.5 * r()), [
        [412, 0.03, 1],
        [903, 0.024, 0.9],
        [1510, 0.016, 0.6],
        [2260, 0.01, 0.35],
      ]);
      t += (1 + 0.1 * wn(r)) / rate;
      k++;
    }
    modes(x, 1.24, 1, [
      [82, 0.3, 1],
      [138, 0.24, 0.7],
      [246, 0.15, 0.45],
      [420, 0.08, 0.3],
    ]);
    add(x, env(filt(noise(0.12, r), 420, 0.6, 'l'), ad(0.001, 0.09)), 1.24, 1.1);
    modes(x, 1.29, 0.25, [
      [1240, 0.05, 1],
      [2380, 0.04, 0.5],
    ]);
    return fin([x], 0.6, 0.15);
  },
  arrive: (r) => {
    const L = B(4);
    const R = B(4);
    [
      [50, 0],
      [57, 0.13],
      [62, 0.26],
      [64, 0.39],
      [69, 0.55],
    ].forEach(([m, t], i) => pan2(L, R, pluck(m, r, 0.5, 3.2)[0], t, 0.62 - 0.05 * i, -0.4 + 0.2 * i));
    return fin([L, R], 0.6, 0.6);
  },
  depart: (r) => {
    const L = B(2.8);
    const R = B(2.8);
    [
      [69, 0],
      [64, 0.12],
      [57, 0.25],
    ].forEach(([m, t], i) => pan2(L, R, pluck(m, r, 0.4, 2.4)[0], t, 0.55, 0.3 - 0.3 * i));
    return fin([L, R], 0.5, 0.5);
  },
  push: () => {
    const x = B(0.9);
    [
      [12, 0],
      [19, 0.085],
    ].forEach(([s, t], i) => {
      const f = D(s);
      modes(x, t, 0.8 + 0.2 * i, [
        [f, 0.42, 1],
        [f * 3.93, 0.09, 0.28],
        [f * 9.5, 0.025, 0.1],
      ]);
    });
    return fin([x], 0.5, 0.1);
  },
  pop: () => {
    const x = B(0.9);
    [
      [19, 0],
      [12, 0.085],
    ].forEach(([s, t], i) => {
      const f = D(s);
      modes(x, t, 1 - 0.15 * i, [
        [f, 0.36, 1],
        [f * 3.93, 0.08, 0.22],
        [f * 9.5, 0.02, 0.08],
      ]);
    });
    return fin([x], 0.46, 0.1);
  },
  ui: () => {
    const x = B(0.12);
    modes(x, 0, 1, [
      [D(24), 0.07, 1],
      [D(24) * 2.7, 0.02, 0.35],
    ]);
    return fin([x], 0.35, 0.02);
  },
  // ---- score
  dum: (r) => {
    const x = B(1.1);
    let p = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / SR;
      p += (TAU * 73.4 * (1 + 0.5 * Math.exp(-t * 45))) / SR;
      x[i] = Math.sin(p) * ad(0.003, 0.75)(t);
    }
    modes(x, 0, 0.3, [
      [73.4 * 1.59, 0.35, 1],
      [73.4 * 2.14, 0.25, 0.7],
      [73.4 * 2.92, 0.16, 0.4],
    ]);
    add(x, env(filt(noise(0.05, r), 480, 0.8), ad(0.002, 0.03)), 0, 0.4);
    return fin([x], 0.7, 0.1);
  },
  tek: (r) => {
    const x = B(0.3);
    modes(x, 0, 0.6, [
      [410, 0.09, 1],
      [655, 0.07, 0.8],
      [980, 0.05, 0.5],
    ]);
    add(x, env(filt(noise(0.05, r), 1900, 0.8), ad(0.0015, 0.035)), 0, 0.6);
    return fin([x], 0.5, 0.05);
  },
  shk: (r) => {
    const x = env(filt(noise(0.14, r), 6200, 0.9), (t) => Math.sin(Math.PI * clamp(t / 0.12)) ** 1.6);
    return fin([x], 0.3, 0.02);
  },
  // ---- animals (all invented phrases)
  bird0: (r) => {
    const x = B(2.4);
    let t = 0;
    for (let i = 0; i < 13; i++) {
      const f = 3600 + 130 * i + 90 * wn(r);
      const d = 0.075 - 0.0025 * i;
      sing(
        x,
        t,
        [
          [0, f * 1.24, 0],
          [d * 0.2, f * 1.12, 0.8],
          [d * 0.7, f * 0.9, 1],
          [d, f * 0.82, 0],
        ],
        { g: 0.5 + 0.035 * i },
      );
      t += d + 0.055 - 0.002 * i;
    }
    sing(x, t + 0.02, [
      [0, 4300, 0],
      [0.05, 5200, 0.8],
      [0.16, 3500, 0.7],
      [0.2, 3300, 0],
    ]);
    return fin([x], 0.5);
  },
  bird1: (r) => {
    const x = B(3);
    let t = 0;
    for (let k = 0; k < 3; k++) {
      const f = [2350, 2790, 2090][k] * (1 + 0.02 * wn(r));
      sing(
        x,
        t,
        [
          [0, f * 0.93, 0],
          [0.05, f, 0.8],
          [0.19, f * 1.01, 0.9],
          [0.27, f * 1.2, 0.6],
          [0.33, f * 1.12, 0],
        ],
        { fl: [28, k === 2 ? 0.02 : 0.004] },
      );
      t += 0.36;
      if (k === 1) {
        for (let j = 0; j < 4; j++) {
          sing(x, t, [
            [0, 3900, 0],
            [0.012, 3700, 0.4],
            [0.035, 3000, 0],
          ]);
          t += 0.05;
        }
        t += 0.08;
      }
    }
    return fin([x], 0.5);
  },
  bird2: (r) => {
    const x = B(3.4);
    let t = 0;
    for (let k = 0; k < 4; k++) {
      const f = 760 * Math.pow(1.075, k);
      sing(
        x,
        t,
        [
          [0, f, 0],
          [0.1, f * 1.04, 0.5],
          [0.26, f * 1.42, 1],
          [0.42, f * 1.5, 0.8],
          [0.5, f * 1.4, 0],
        ],
        { h: [1, 0.12, 0.05], g: 0.4 + 0.16 * k },
      );
      t += 0.66 - 0.03 * k;
    }
    return fin([x], 0.5);
  },
  bird3: (r) => {
    const x = B(2.2);
    let t = 0;
    while (t < 1.9) {
      const f = 4100 + 700 * r();
      sing(
        x,
        t,
        [
          [0, f * 1.25, 0],
          [0.012, f * 1.3, 1],
          [0.05, f * 0.78, 0.7],
          [0.075, f * 0.74, 0],
        ],
        { h: [1, 0.16, 0.05], g: 0.5 + 0.5 * r() },
      );
      t += 0.11 + 0.3 * r() * r();
    }
    return fin([x], 0.42);
  },
  bird4: (r) => {
    const x = B(2.4);
    for (const [t, d, f, g] of [
      [0, 0.22, 470, 0.7],
      [0.32, 0.5, 545, 1],
      [0.98, 0.26, 462, 0.75],
      [1.38, 0.3, 455, 0.6],
    ])
      sing(
        x,
        t,
        [
          [0, f * 0.95, 0],
          [d * 0.3, f, g],
          [d * 0.75, f * 0.99, g * 0.9],
          [d, f * 0.94, 0],
        ],
        { h: [1, 0.09, 0.03], fl: [17, 0.006], breath: 0.05, r },
      );
    return fin([x], 0.5);
  },
  owl: (r) => {
    const x = B(2.6);
    for (const [t, d, g] of [
      [0, 0.22, 0.6],
      [0.5, 0.2, 0.7],
      [0.86, 0.75, 1],
    ])
      sing(
        x,
        t,
        [
          [0, 348, 0],
          [d * 0.25, 372, g],
          [d * 0.7, 368, g * 0.85],
          [d, 340, 0],
        ],
        { h: [1, 0.07, 0.03], fl: [6, 0.006], breath: 0.06, r },
      );
    return fin([x], 0.5);
  },
  frog0: (r) => {
    const x = B(1.2);
    for (let k = 0; k < 2; k++) {
      const n = k ? 13 : 9;
      for (let i = 0; i < n; i++)
        modes(x, k * 0.5 + i * 0.021 * (1 + 0.05 * wn(r)), Math.sin((Math.PI * (i + 0.7)) / (n + 0.4)), [
          [430, 0.045, 0.6],
          [1120, 0.03, 1],
          [1980, 0.014, 0.3],
        ]);
    }
    return fin([x], 0.5);
  },
  frog1: (r) => {
    const x = B(1.6);
    for (let k = 0; k < 4; k++)
      sing(
        x,
        k * 0.36 + 0.02 * r(),
        [
          [0, 1950, 0],
          [0.012, 2100, 1],
          [0.06, 2230, 0.6],
          [0.1, 2240, 0],
        ],
        { h: [1, 0.25, 0.08], g: 0.6 + 0.4 * r() },
      );
    return fin([x], 0.42);
  },
  // ---- endless beds
  air: (r) => {
    const mk = () => {
      const x = B(13);
      const s = [0, 0, 0, 0, 0];
      for (let i = 0; i < x.length; i++) {
        const w = wn(r);
        s[0] = 0.997 * s[0] + w * 0.045;
        s[1] = 0.985 * s[1] + w * 0.058;
        s[2] = 0.95 * s[2] + w * 0.09;
        s[3] = 0.85 * s[3] + w * 0.13;
        s[4] = 0.55 * s[4] + w * 0.2;
        x[i] = s[0] + s[1] + s[2] + s[3] + s[4] + w * 0.12;
      }
      return filt(x, 22, 0.7, 'h');
    };
    return rms(loop([mk(), mk()], 1), 0.12);
  }, // pink noise: raw material for wind and tyres
  leaves: (r) => {
    const T = 14;
    const L = B(T);
    const R = B(T);
    const g = (t) => 0.62 + 0.2 * Math.sin(((TAU * t) / T) * 2 + 1) + 0.13 * Math.sin(((TAU * t) / T) * 5);
    const gr = Array.from({ length: 140 }, () => {
      const k = r();
      return filt(
        env(
          filt(noise(0.012 + 0.03 * k, r), 2200 + 5200 * r(), 1.2),
          (s) => Math.sin(Math.PI * clamp(s / (0.012 + 0.03 * k))) ** 2,
        ),
        5200,
        0.6,
        'l',
      );
    });
    for (let i = 0; i < 9000; i++) {
      const t = r() * T;
      if (r() > g(t)) continue;
      const x = gr[(r() * 140) | 0];
      pan2(L, R, x, t, 0.14 + 0.26 * Math.pow(r(), 3), wn(r) * 0.95, true);
    }
    const b = [0, 1].map(() => env(filt(noise(T + 1, r), 1500, 0.5), (t) => 0.05 + 0.1 * g(t % T)));
    loop(b, 1).forEach((x, c) => add(c ? R : L, x, 0, 0.7));
    return rms([L, R], 0.1);
  },
  lake: (r) => {
    const T = 16;
    const L = B(T);
    const R = B(T);
    for (let k = 0; k < 7; k++) {
      const t0 = ((k + 0.35 * r()) * T) / 7;
      const p = wn(r) * 0.7;
      const d = 1.3 + 0.8 * r();
      const g = 0.5 + 0.5 * r();
      const x = env(
        filt(noise(d + 0.8, r), (t) => 300 + 520 * Math.exp(-Math.pow((t - 0.6) / 0.3, 2)), 0.7),
        (t) => smooth(0, 0.55, t) * Math.exp(-2.6 * Math.max(0, t - 0.55)) * smooth(d + 0.8, d, t),
      );
      pan2(L, R, x, t0, 0.55 * g, p, true);
      for (let i = 0; i < 34; i++) {
        const s = Math.pow(r(), 0.7) * d;
        pan2(
          L,
          R,
          bubble(r, 300 + 900 * r() * r(), 0.03 + 0.06 * r()),
          t0 + 0.3 + s,
          0.34 * g * Math.pow(r(), 2) * Math.exp(-s),
          clamp(p + 0.5 * wn(r), -1, 1),
          true,
        );
      }
    }
    return rms([L, R], 0.08);
  },
  stream: (r) => {
    const T = 11;
    const L = B(T);
    const R = B(T);
    const bb = Array.from({ length: 420 }, () => {
      const f = 320 * Math.pow(2, 3.1 * Math.pow(r(), 1.25));
      return [f, bubble(r, f, (9 / f) * (0.8 + 1.4 * r()) + 0.004)];
    });
    for (let i = 0; i < 5200; i++) {
      const [f, x] = bb[(r() * 420) | 0];
      pan2(L, R, x, r() * T, 0.5 * Math.pow(r(), 3) * Math.pow(500 / f, 0.35), wn(r) * 0.85, true);
    }
    loop(
      [0, 1].map(() => filt(noise(T + 1, r), 1100, 0.45)),
      1,
    ).forEach((x, c) => add(c ? R : L, x, 0, 0.018));
    return rms([L, R], 0.1);
  },
  crickets: (r) => {
    const T = 12;
    const L = B(T);
    const R = B(T);
    for (const [f, rate, n, p, g, per] of [
      [4150, 29, 3, -0.7, 1, 0.62],
      [4420, 31, 4, 0.55, 0.7, 0.75],
      [3880, 27, 3, 0.15, 0.4, 0.5],
      [4650, 33, 2, 0.9, 0.35, 0.41],
    ]) {
      const cnt = Math.round(T / per);
      for (let k = 0; k < cnt; k++) {
        if (Math.sin(k * 0.21 + f) > 0.82) continue;
        const x = B(n / rate + 0.04);
        const f1 = f * (1 + 0.004 * wn(r));
        for (let i = 0; i < n; i++)
          sing(
            x,
            i / rate,
            [
              [0, f1 * 1.01, 0],
              [0.006, f1, 0.8],
              [0.017, f1 * 0.99, 1],
              [0.025, f1 * 0.975, 0],
            ],
            { h: [1, 0.05] },
          );
        pan2(L, R, x, (k * T) / cnt + 0.012 * r(), g * (0.8 + 0.2 * r()), p, true);
      }
    }
    loop(
      [0, 1].map(() => env(filt(noise(T + 1, r), 5600, 7), (t) => 0.8 + 0.2 * Math.sin(TAU * 47 * t))),
      1,
    ).forEach((x, c) => add(c ? R : L, x, 0, 0.1));
    return rms([L, R], 0.06);
  },
  fire: (r) => {
    const T = 10;
    const L = B(T);
    const R = B(T);
    loop(
      [0, 1].map(() => {
        const x = filt(noise(T + 1, r), 170, 0.6);
        return env(x, (t) => 0.7 + 0.3 * Math.sin(TAU * 3.3 * t + 2 * Math.sin(TAU * 0.7 * t)));
      }),
      1,
    ).forEach((x, c) => add(c ? R : L, x, 0, 0.17));
    for (let i = 0; i < 230; i++) {
      const t = r() * T;
      const big = r() < 0.1;
      const p = wn(r) * 0.6;
      const k = big ? 3 + ((r() * 4) | 0) : 1;
      for (let j = 0; j < k; j++) {
        const f = 900 + 3800 * r();
        const x = env(filt(noise(0.03, r), f, 1.8), ad(0.0004, 0.004 + 0.012 * r()));
        pan2(L, R, x, t + j * 0.016 * (0.5 + r()), (big ? 0.8 : 0.35) * Math.pow(r(), 1.4), p, true);
      }
    }
    return rms([L, R], 0.06);
  },
  gravel: (r) => {
    const T = 6;
    const L = B(T);
    const R = B(T);
    const st = Array.from({ length: 220 }, () => {
      const f = 500 * Math.pow(2, 3 * r());
      return [f, env(filt(noise(0.02, r), f, 2.2), ad(0.0006, 0.004 + 0.014 * r()))];
    });
    for (let i = 0; i < 5200; i++) {
      const [f, x] = st[(r() * 220) | 0];
      pan2(L, R, x, r() * T, Math.pow(r(), 2.6) * Math.pow(900 / f, 0.25), wn(r) * 0.8, true);
    }
    loop(
      [0, 1].map(() => filt(noise(T + 1, r), 240, 0.5)),
      1,
    ).forEach((x, c) => add(c ? R : L, x, 0, 0.16));
    return rms([L, R], 0.12);
  },
  skid: (r) => {
    const T = 5;
    const mk = (k) => {
      const x = B(T + 0.8);
      let p = 0;
      let d = 0;
      let a = 0.5;
      let a2 = 0.5;
      let j = 0;
      for (let i = 0; i < x.length; i++) {
        if (!(i & 63)) {
          d += wn(r) * 0.019 - d * 0.035;
          a += (r() - a) * 0.1;
        }
        j += (wn(r) - j) * 0.02;
        a2 += (a - a2) * 0.003;
        p += (505 * k * (1 + d + 0.32 * j)) / SR;
        p -= p | 0;
        /* rubber sticking and slipping: the note never holds still */ const s =
          Math.sin(TAU * p) +
          0.42 * Math.sin(2 * TAU * p + 0.6) +
          0.2 * Math.sin(3 * TAU * p) +
          0.07 * Math.sin(4 * TAU * p);
        x[i] = s * Math.max(0.1, 0.5 + 2.6 * (a2 - 0.5));
      }
      return x;
    };
    const c = [
      [1, 0.985],
      [1.007, 0.99],
    ].map(([a, b]) => {
      const x = mk(a);
      add(x, mk(b * 1.43), 0, 0.5);
      add(x, filt(noise(T + 0.8, r), 900, 0.6), 0, 2.4);
      return x;
    });
    return rms(loop(c, 0.8), 0.12);
  },
  hall: (r) =>
    [0, 1].map(() => {
      const x = B(1.9);
      const pre = 0.018;
      let l = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / SR - pre;
        if (t < 0) continue;
        const k = 0.62 * Math.exp(-t * 1.7) + 0.05;
        l += (wn(r) - l) * k;
        x[i] = (l / Math.sqrt(k)) * Math.exp((-6.9 * t) / 1.9) * Math.min(1, t * 60 + 0.25) * smooth(1.88, 1.5, t);
      }
      for (let i = 0; i < 9; i++) x[((pre + 0.004 + 0.07 * Math.pow(r(), 1.4)) * SR) | 0] += wn(r) * 1.6;
      return filt(x, 160, 0.7, 'h');
    }),
};
const PLUCK = [38, 43, 48, 52, 56, 60, 64, 68, 72, 76, 81, 86];
const PAD = [45, 52, 59, 66, 73];
const LOOPS = ['air', 'leaves', 'lake', 'stream', 'crickets', 'fire', 'gravel', 'skid'];
const SHOTS = [
  'chime',
  'bell',
  'whoosh',
  'clack',
  'thud',
  'coin',
  'flip',
  'pulse',
  'sizzle',
  'steam',
  'firework',
  'crowd',
  'page',
  'crystal',
  'door',
  'arrive',
  'depart',
  'push',
  'pop',
  'ui',
];
/** Raw samples by name; also 'pluck60' and 'pad59'. Used by Sound and by the offline tests. */
export const make = (name, seed = 11) => {
  let h = seed;
  for (const c of name) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const r = rng(h);
  if (name.startsWith('pluck')) return pluck(+name.slice(5), r, 0.45);
  if (name.startsWith('pad')) return padTone(+name.slice(3), r);
  return MAKE[name](r);
};
export const NAMES = {
  shots: SHOTS,
  loops: LOOPS,
  all: [
    'ui',
    'push',
    'pop',
    'air',
    ...LOOPS.slice(1),
    'hall',
    ...PAD.map((m) => 'pad' + m),
    ...PLUCK.map((m) => 'pluck' + m),
    'dum',
    'tek',
    'shk',
    'bird0',
    'bird1',
    'bird2',
    'bird3',
    'bird4',
    'owl',
    'frog0',
    'frog1',
    ...SHOTS.filter((n) => !['ui', 'push', 'pop'].includes(n)),
  ],
};

// ------------------------------------------------------------------------------------------------------------- 4 music
/**
 * A score that writes itself while you drive. Six beats to the bar, everything over D; the scale and chords drift with
 * the hour: bright raised fourth in the morning, plain major by day, flat seventh in the golden hour, a gentle minor at
 * dusk, a sparse darker one at night. A short motif is invented, repeated, answered and slowly changed, so it is a
 * melody and not a random walk. Semitones count from D3.
 */
const COLOURS = [
  {
    to: 9.5,
    beat: 0.35,
    light: 1,
    scale: [0, 2, 4, 6, 7, 9, 11],
    tune: [0, 2, 4, 7, 9],
    chords: [
      [0, 7, 14, 16, 23],
      [0, 9, 14, 18, 21],
      [-3, 7, 12, 16, 21],
      [-5, 9, 14, 16, 19],
    ],
    ways: [
      [0, 1, 0, 3],
      [0, 1, 2, 3],
      [0, 2, 1, 3],
    ],
  },
  {
    to: 16,
    beat: 0.34,
    light: 0.9,
    scale: [0, 2, 4, 5, 7, 9, 11],
    tune: [0, 2, 4, 7, 9],
    chords: [
      [0, 7, 14, 16, 21],
      [-7, 9, 12, 16, 19],
      [-3, 7, 12, 16, 19],
      [-5, 7, 12, 14, 19],
    ],
    ways: [
      [0, 1, 2, 3],
      [0, 2, 1, 3],
      [0, 1, 0, 3],
    ],
  },
  {
    to: 18.3,
    beat: 0.355,
    light: 0.7,
    scale: [0, 2, 4, 5, 7, 9, 10],
    tune: [0, 2, 4, 7, 9],
    chords: [
      [0, 7, 14, 16, 19],
      [-2, 9, 14, 17, 21],
      [-7, 9, 12, 16, 21],
      [-5, 7, 10, 14, 17],
    ],
    ways: [
      [0, 1, 2, 0],
      [0, 3, 1, 2],
      [0, 1, 0, 2],
    ],
  },
  {
    to: 20.2,
    beat: 0.375,
    light: 0.45,
    scale: [0, 2, 3, 5, 7, 9, 10],
    tune: [0, 3, 5, 7, 10],
    chords: [
      [0, 7, 10, 15, 21],
      [-7, 9, 12, 15, 21],
      [-2, 9, 12, 16, 19],
      [3, 10, 14, 17, 19],
    ],
    ways: [
      [0, 1, 0, 2],
      [0, 3, 2, 1],
      [0, 2, 1, 0],
    ],
  },
  {
    to: 29.2,
    beat: 0.41,
    light: 0.2,
    scale: [0, 2, 3, 5, 7, 8, 10],
    tune: [0, 3, 5, 7, 10],
    chords: [
      [0, 7, 14, 15, 19],
      [-4, 7, 12, 15, 19],
      [3, 10, 12, 17, 22],
      [-7, 8, 12, 15, 21],
    ],
    ways: [
      [0, 1, 0, 3],
      [0, 1, 2, 3],
      [0, 2, 1, 0],
    ],
  },
];
export class Music {
  constructor(ctx, out, send, bank, r) {
    this.ctx = ctx;
    this.bank = bank;
    this.r = r;
    this.next = 0;
    this.step = 0;
    this.phrase = 0;
    this.motif = null;
    this.on = true;
    this.drive = 0;
    this.keys = ctx.createGain();
    this.keys.connect(out);
    const s = ctx.createGain();
    s.gain.value = 0.55;
    this.keys.connect(s).connect(send);
    this.padLP = ctx.createBiquadFilter();
    this.padLP.type = 'lowpass';
    this.padLP.Q.value = 0.4;
    this.padLP.frequency.value = 1500;
    this.padLP.connect(out);
    const s2 = ctx.createGain();
    s2.gain.value = 0.35;
    this.padLP.connect(s2).connect(send);
  }
  colour(h) {
    h = h < 5.2 ? h + 24 : h;
    return COLOURS.find((c) => h < c.to) || COLOURS[4];
  }
  note(name, t, rate, g, pan = 0, { cut = 0, a = 0, hold = 0, rel = 0, off = 0, out = this.keys } = {}) {
    const c = this.ctx;
    const b = this.bank[name];
    if (!b) return;
    const s = c.createBufferSource();
    const v = c.createGain();
    s.buffer = b;
    s.playbackRate.value = rate;
    let n = s;
    if (cut) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 0.3;
      f.frequency.value = cut;
      n.connect(f);
      n = f;
    }
    if (a) {
      s.loop = true;
      v.gain.setValueAtTime(0, t);
      v.gain.setTargetAtTime(g, t, a / 3);
      v.gain.setTargetAtTime(0, t + hold, rel / 4);
    } else v.gain.value = g;
    n.connect(v);
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      v.connect(p).connect(out);
    } else v.connect(out);
    s.start(t, off);
    if (a) s.stop(t + hold + rel * 2);
  }
  pluck(semi, t, vel, pan) {
    const m = 50 + semi;
    let best = PLUCK[0];
    for (const p of PLUCK) if (Math.abs(p - m) < Math.abs(best - m)) best = p;
    this.note('pluck' + best, t + 0.006 * this.r(), Math.pow(2, (m - best) / 12), 1.05 * vel, pan, {
      cut: 900 + 5200 * vel * (0.55 + 0.45 * this.C.light),
    });
  }
  pad(semi, t, hold, g, pan) {
    const m = 50 + semi;
    let best = PAD[0];
    for (const p of PAD) if (Math.abs(p - m) < Math.abs(best - m)) best = p;
    this.note('pad' + best, t, Math.pow(2, (m - best) / 12), g, pan, {
      a: 1.9,
      hold,
      rel: 2.6,
      off: this.r() * 5,
      out: this.padLP,
    });
  }
  /** Invents two bars of melody: when (0-11) and how far to step in the scale. */
  invent() {
    const r = this.r;
    const beats = [
      [0, 3, 4, 6, 9],
      [0, 2, 3, 6, 8],
      [0, 3, 6, 7, 9],
      [0, 4, 6, 10],
      [1, 3, 6, 8, 9],
      [0, 3, 5, 6],
    ][(r() * 6) | 0];
    let lean = r() < 0.5 ? 1 : -1;
    return beats.map((b, i) => {
      if (r() < 0.35) lean = -lean;
      return [b, i ? lean * (r() < 0.75 ? 1 : 2) : 0];
    });
  }
  /** Pitch of a melody step: index into the five-note tune scale, over octaves. */
  deg(i) {
    const T = this.C.tune;
    const o = Math.floor(i / 5);
    return T[i - o * 5] + 12 * o;
  }
  newPhrase(hour) {
    const r = this.r;
    this.C = this.colour(hour);
    this.way = this.C.ways[(r() * this.C.ways.length) | 0];
    if (!this.motif || this.phrase % 4 === 0) {
      this.motif = this.invent();
      this.answer = this.invent();
    } else if (r() < 0.5) {
      const k = 1 + ((r() * (this.motif.length - 1)) | 0);
      this.motif[k] = [this.motif[k][0], -this.motif[k][1]];
    }
    const n = this.phrase++ % 5;
    this.sing = n !== 0 && n !== 3;
    this.airy = n === 3 || this.C.light < 0.3;
    this.base = 5 + ((r() * 3) | 0);
    this.arp = [
      [1, 2, 3, 2, 4, 3],
      [1, 3, 2, 4, 3, 2],
      [2, 1, 3, 1, 4, 2],
    ][(r() * 3) | 0];
    this.at = this.base;
  }
  /** Schedules everything that falls in the next moments. */
  update(hour, drive, quiet) {
    const now = this.ctx.currentTime;
    const r = this.r;
    this.drive += (drive - this.drive) * 0.02;
    if (this.next < now - 0.2) {
      this.next = now + 0.15;
      this.step = 0;
    } // first call, or back from a pause
    while (this.next < now + 0.45) {
      const st = this.step % 48;
      const bar = (st / 6) | 0;
      const b = st % 6;
      const t = this.next;
      if (st === 0) this.newPhrase(hour);
      const C = this.C;
      const L = C.light;
      const ch = C.chords[this.way[bar >> 1]];
      const two = st % 12;
      if (two === 0) {
        const hold = C.beat * 12 - 0.5;
        this.padLP.frequency.setTargetAtTime(750 + 1500 * L, t, 2);
        ch.slice(1).forEach((s, i) => {
          this.pad(s, t, hold, 0.27 - 0.03 * i, [-0.7, 0.7, -0.25, 0.4][i]);
        });
        this.pad(ch[0] < -4 ? ch[0] + 12 : ch[0], t, hold, 0.22, 0);
        this.pluck(ch[0] < -4 ? ch[0] : ch[0] - 12, t, 0.42, 0);
      }
      if (two === 7 && r() < 0.5 && !this.airy) this.pluck(ch[0] - 5 > -17 ? ch[0] - 12 + 7 : ch[0], t, 0.3, 0);
      // rippling accompaniment
      if (!quiet && r() < (this.airy ? 0.42 : 0.86) && !(b === 0 && !bar))
        this.pluck(
          ch[this.arp[b]],
          t,
          (0.2 + 0.07 * (b === 0) + 0.05 * r()) * (0.8 + 0.3 * L),
          0.55 * Math.sin(this.step * 0.7),
        );
      // melody: motif, motif, answer, rest
      if (this.sing && bar < 6) {
        const part = bar < 4 ? this.motif : this.answer;
        for (const [when, move] of part)
          if (when === two) {
            this.at += move;
            if (this.at > 11) this.at = 9;
            if (this.at < 3) this.at = 5;
            let s = this.deg(this.at);
            if (when % 6 === 0) {
              let k = s;
              let d = 99;
              for (let i = this.at - 1; i <= this.at + 1; i++) {
                const x = this.deg(i);
                const m =
                  Math.min(
                    ...ch.map((c) => {
                      const z = (((x - c) % 12) + 12) % 12;
                      return z ? (z === 1 || z === 11 ? 9 : 2) : 0;
                    }),
                  ) +
                  Math.abs(i - this.at) * 0.5;
                if (m < d) {
                  d = m;
                  k = x;
                }
              }
              s = k;
            }
            if (
              ch.some((c) => {
                const z = (((s - c) % 12) + 12) % 12;
                return z === 1 || z === 11;
              })
            )
              s = this.deg(this.at + (move > 0 ? 1 : -1));
            /* never a semitone against the chord */ const v = 0.5 + 0.12 * (when % 3 === 0) + 0.1 * r();
            this.pluck(s + 12, t, v, -0.18);
            if (L < 0.8 && r() < 0.2) this.pluck(s + 12, t + C.beat * 0.5, v * 0.45, -0.1);
          }
        if (two === 0 && bar === 4) this.at = this.base + 1;
        if (two === 0 && bar === 2) this.at = this.base;
      }
      if (bar === 7 && b === 0 && this.sing) this.pluck(ch[2] + 12, t, 0.4, 0.2);
      // hand drum and shaker come and go with the road
      const D0 = this.drive * (this.airy ? 0.45 : 1);
      if (D0 > 0.08) {
        if (b === 0 || (b === 4 && bar % 2 && r() < 0.6)) this.note('dum', t, 1, (b ? 0.2 : 0.34) * D0, 0);
        if (b === 3 || (b === 5 && bar % 4 === 3))
          this.note('tek', t, 0.97 + 0.06 * r(), (b === 3 ? 0.18 : 0.1) * D0, 0.25);
        this.note('shk', t + 0.004 * r(), 0.94 + 0.12 * r(), (b % 3 === 2 ? 0.13 : 0.055) * D0, -0.35);
      }
      this.step++;
      this.next += C.beat * (1 + (b % 2 ? -0.02 : 0.02)); // the slightest swing
    }
  }
}

// ------------------------------------------------------------------------------------------------------------- 5 sound
const CARS = {
  aandhi: { top: [14.5, 21.5, 28.5, 36, 43.5, 52], cut: 0.12, crackle: 1, gain: 1, launch: 0.3, vmax: 46 },
  musafir: { top: [7, 12.5, 19, 26, 34], cut: 0.34, crackle: 0, gain: 1.25, launch: 0.22, vmax: 30 },
};
/** One-shot settings: level, share sent to the valley echo, pitch scatter. */
const FX = {
  chime: [0.5, 0.5, 0],
  bell: [0.6, 0.6, 0],
  whoosh: [0.5, 0.2, 0.08],
  clack: [0.5, 0.18, 0.06],
  thud: [0.7, 0.12, 0.1],
  coin: [0.5, 0.15, 0.04],
  flip: [0.5, 0.1, 0.08],
  pulse: [0.5, 0.2, 0],
  sizzle: [0.45, 0.08, 0.05],
  steam: [0.4, 0.15, 0.08],
  firework: [0.8, 0.7, 0.12],
  crowd: [0.55, 0.35, 0.03],
  page: [0.4, 0.06, 0.08],
  crystal: [0.45, 0.6, 0],
  door: [0.55, 0.25, 0.05],
  arrive: [0.55, 0.45, 0],
  depart: [0.45, 0.4, 0],
  push: [0.38, 0.22, 0],
  pop: [0.38, 0.22, 0],
  ui: [0.3, 0.02, 0.02],
};
const BIRDS = [
  [5, 9.5, 'bird0', 0.13],
  [5, 11, 'bird1', 0.15],
  [5.5, 18.5, 'bird2', 0.09],
  [6, 19, 'bird3', 0.1],
  [6, 18, 'bird4', 0.1],
];
const WORKLET = () => `const Core = ${EngineCore.toString()};
const Echo = ${EchoCore.toString()};
registerProcessor('drive-echo', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.e = new Echo(sampleRate);
  }
  process([i], [o]) {
    this.e.render(i[0], i[1] || i[0], o[0], o[1], o[0].length);
    return true;
  }
});
registerProcessor('drive-engine', class extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 900, minValue: 200, maxValue: 12000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'pop', defaultValue: 0, automationRate: 'k-rate' },
    ];
  }
  constructor(o) {
    super();
    this.e = new Core(sampleRate, o.processorOptions.kind, 7);
    this.live = true;
    this.port.onmessage = () => { this.live = false; };
    this.lastPop = 0;
  }
  process(_, out, p) {
    const e = this.e, a = out[0], n = a[0].length, k = p.pop[0];
    e.rpmT = p.rpm[0];
    e.loadT = p.load[0];
    if (k !== this.lastPop) {
      if (k > this.lastPop) e.pop(Math.min(1, k - this.lastPop));
      this.lastPop = k;
    }
    if (a.length > 2) e.render(a[0], a[1], a[2], n);
    return this.live;
  }
});`;

export class Sound {
  /** opts are for tests only: { ctx, seed, bank: 'loops' } */
  constructor(opts = {}) {
    this.o = opts;
    this.ctx = null;
    this.rpm = 0;
    this.pop = false;
    this.on = true;
    this.musicOn = true;
    this.ready = false;
    this.kind = 'musafir';
    this.bank = {};
    this.hold = new Set();
    this.r = rng(opts.seed ?? (Date.now() & 0xffffff) | 1);
    this.voices = 0;
    this.beds = {};
    this.last = new Map();
    this.g = {
      gear: 0,
      rpm: 760,
      load: 0,
      shift: 0,
      since: 9,
      ease: 0,
      v: 0,
      thr: 0,
      hot: 0,
      popIn: 0,
      popN: 0,
      tired: 0,
      up: 1,
    };
    this.wx = { gust: 0.5, gustT: 0.5, tG: 0, bird: 1.5, night: 3, fam: 0 };
  }

  /**
   * Call from a click, tap or key press. Safe to call again. Resolves when the engine and the first sounds are ready;
   * the rest follows in the background.
   */
  async start() {
    if (this.starting) {
      this._wake();
      return this.starting;
    }
    const AC = this.o.ctx || (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext));
    if (!AC) return;
    try {
      this.ctx = this.o.ctx || new AC({ latencyHint: 'interactive' });
      this.live = !this.o.ctx;
      this._graph();
      this._wake();
    } catch (e) {
      this.ctx = null;
      return;
    } // no audio device: stay silent
    if (this.live) {
      this.onVis = () => (document.hidden ? this.suspend('hidden') : this.resume('hidden'));
      document.addEventListener('visibilitychange', this.onVis);
      if (document.hidden) this.suspend('hidden');
      else if (this.hold.size) this.ctx.suspend().catch(() => {});
    }
    return (this.starting = (async () => {
      try {
        await this._bank(NAMES.all.slice(0, 4));
        await this._engineInit();
        this._makeCar(this.kind);
        this.ready = true;
        const rest = NAMES.all.slice(4).filter((n) => n !== 'hall' || !this.wk);
        if (this.o.ctx) await this._bank(rest);
        else this._bank(rest).catch(() => {});
      } catch (e) {
        this.err = e;
      }
    })());
  }
  setOn(on) {
    this.on = !!on;
    on ? this.resume('off') : this.suspend('off');
  }
  setMusic(on) {
    this.musicOn = !!on;
    if (this.ctx) this._to(this.mus.gain, on ? (this.musG ?? 0.42) : 0, on ? 0.8 : 0.25);
  }
  /** Fades out within a quarter of a second, then stops all processing. Several reasons can hold it at once. */
  suspend(why = 'app') {
    this.hold.add(why);
    if (!this.ctx || !this.live) return;
    this._fade(0, 0.05);
    clearTimeout(this.sleepT);
    this.sleepT = setTimeout(() => {
      if (this.hold.size) this.ctx.suspend().catch(() => {});
    }, 260);
  }
  resume(why = 'app') {
    this.hold.delete(why);
    this._wake();
  }
  _wake() {
    if (!this.ctx || !this.live || this.hold.size) return;
    clearTimeout(this.sleepT);
    const p = this.ctx.resume?.();
    p?.catch?.(() => {});
    this._fade(1, 0.12);
  }
  _fade(v, tc) {
    const g = this.out.gain;
    const t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(v, t, tc);
  }
  /** Moves a parameter smoothly; does nothing if it is already heading there. */
  _to(p, v, tc = 0.06) {
    if (!(v === v)) return;
    const l = this.last.get(p);
    if (l !== undefined && Math.abs(l - v) <= Math.abs(l) * 0.004 + 1e-5) return;
    this.last.set(p, v);
    p.setTargetAtTime(v, this.ctx.currentTime, tc);
  }

  _graph() {
    const c = this.ctx;
    const G = (v, to) => {
      const g = c.createGain();
      g.gain.value = v;
      if (to) g.connect(to);
      return g;
    };
    const F = (type, f, q, to) => {
      const n = c.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      if (to) n.connect(to);
      return n;
    };
    const K = (thr, knee, ratio, a, rel, to) => {
      const n = c.createDynamicsCompressor();
      n.threshold.value = thr;
      n.knee.value = knee;
      n.ratio.value = ratio;
      n.attack.value = a;
      n.release.value = rel;
      n.connect(to);
      return n;
    };
    // mix -> rumble filter -> gentle glue -> limiter -> soft ceiling at -1.2 dB -> fade -> speakers
    this.out = G(this.live ? 0 : 1, c.destination);
    const clip = c.createWaveShaper();
    const cv = new Float32Array(2049);
    for (let i = 0; i <= 2048; i++) {
      const x = i / 1024 - 1;
      const a = Math.abs(x) * 1.25;
      const y = a < 0.62 ? a : 0.62 + 0.25 * Math.tanh((a - 0.62) / 0.25);
      cv[i] = Math.sign(x) * y;
    }
    clip.curve = cv;
    clip.connect(this.out);
    const trim = G(0.8 * 0.72, clip);
    const lim = K(-9, 4, 14, 0.002, 0.14, trim);
    const glue = K(-20, 14, 1.8, 0.02, 0.3, lim);
    this.mix = F('highpass', 26, 0.6, glue);
    this.eng = G(0, this.mix);
    this.fx = G(1, this.mix);
    this.mus = G(0, this.mix);
    this.world = F('highpass', 85, 0.5);
    this.wLP = F('lowpass', 20000, 0.4);
    this.worldG = G(1, this.mix);
    this.world.connect(this.wLP);
    this.wLP.connect(this.worldG);
    this.air = G(0.62, this.world);
    this.road = G(1, this.world);
    this.send = G(1);
    this.wet = G(0.6, this.mix);
    this.exLP = F('lowpass', 18000, 0.3, this.eng);
    this.exG = G(1, this.exLP);
    this.frG = G(0.6, this.eng);
    this.engSend = G(0.06, this.send);
    this.exLP.connect(this.engSend);
    this.G = G;
    this.F = F;
  }
  _keep(n, chs) {
    if (this.bank[n]) return;
    let sr = n.startsWith('pad') ? 24000 : SR;
    const own = this.ctx.sampleRate;
    if (n === 'hall' && own !== SR) {
      chs = chs.map((x) => {
        const k = SR / own;
        const o = new Float32Array((x.length / k) | 0);
        for (let i = 0; i < o.length; i++) {
          const p = i * k;
          const j = p | 0;
          o[i] = x[j] + ((x[j + 1] || 0) - x[j]) * (p - j);
        }
        return o;
      });
      sr = own;
    }
    /* a convolver only takes its own rate */ const b = this.ctx.createBuffer(chs.length, chs[0].length, sr);
    chs.forEach((x, i) => b.copyToChannel(x, i));
    this.bank[n] = b;
    this._arrived(n);
  }
  /** Computes samples: the long list in a worker, or, where workers are not allowed, here in small slices. */
  async _bank(names) {
    if (this.live && names.length > 9 && typeof Worker !== 'undefined' && this.o.bank !== 'loops') {
      try {
        const w = new Worker(import.meta.url, { type: 'module', name: 'drive-bank' });
        await new Promise((ok, no) => {
          let left = names.length;
          let T = setTimeout(no, 8000);
          w.onerror = (e) => {
            e.preventDefault?.();
            no(e);
          };
          w.onmessage = ({ data: [n, chs] }) => {
            clearTimeout(T);
            T = setTimeout(no, 8000);
            this._keep(n, chs);
            if (!--left) {
              clearTimeout(T);
              ok();
            }
          };
          w.postMessage(names);
        }).finally(() => w.terminate());
        this.worker = true;
        return;
      } catch {
        /* fall through: make the rest here */
      }
    }
    let t = performance.now();
    for (const n of names) {
      if (this.bank[n]) continue;
      this._keep(n, make(n));
      if (this.live && performance.now() - t > 6) {
        await new Promise((k) => setTimeout(k, 24));
        t = performance.now();
      }
    }
  }
  /** A looping bed: heads for level v, and is unplugged after two silent seconds so that it costs nothing. */
  _bed(n, v, tc) {
    const g = this[n + 'G'];
    if (!g) return;
    const b = (this.beds[n] ||= { on: false, quiet: 0 });
    if (v > 0.0008) {
      b.quiet = 0;
      if (!b.on) {
        b.on = true;
        g.connect(n === 'gravel' || n === 'skid' ? this.road : this.air);
      }
    } else {
      v = 0;
      if (b.on && ++b.quiet > 75 + 90 * tc) {
        b.on = false;
        g.disconnect();
      }
    }
    this._to(g.gain, v, tc);
  }
  _arrived(n) {
    const c = this.ctx;
    const G = this.G;
    const F = this.F;
    const src = (name, to, rate = 1, off = 0) => {
      const s = c.createBufferSource();
      s.buffer = this.bank[name];
      s.loop = true;
      s.playbackRate.value = rate;
      s.connect(to);
      s.start(0, off);
      return s;
    };
    if (n === 'hall') {
      const v = c.createConvolver();
      v.normalize = true;
      v.buffer = this.bank.hall;
      this.send.connect(v);
      v.connect(this.wet);
    }
    if (n === 'air') {
      this.windG = G(0, this.road);
      this.windF = F('bandpass', 420, 0.45, this.windG);
      src('air', this.windF, 1, 0);
      this.hissG = G(0, this.road);
      this.hissF = F('highpass', 1800, 0.4, this.hissG);
      src('air', this.hissF, 1, 5);
      this.roarG = G(0, this.road);
      this.roarF = F('lowpass', 300, 0.7, this.roarG);
      src('air', this.roarF, 0.8, 8);
      this.breezeG = G(0, this.air);
      this.breezeF = F('lowpass', 420, 0.4, this.breezeG);
      src('air', this.breezeF, 0.9, 3);
    }
    if (n === 'gravel') {
      this.gravelG = G(0);
      this.grav = src(n, this.gravelG);
    }
    if (n === 'skid') {
      this.skidG = G(0);
      this.skidF = F('lowpass', 2600, 0.5, this.skidG);
      this.skid = src(n, this.skidF);
    }
    if (['leaves', 'lake', 'stream', 'crickets', 'fire'].includes(n)) {
      this[n + 'G'] = G(0);
      src(n, this[n + 'G']);
    }
    if (n === 'shk') this.music = new Music(c, this.mus, this.send, this.bank, this.r);
  }
  // The engine runs in an AudioWorklet. If the page may not create one, loops rendered from the same model take over.
  async _engineInit() {
    if (this.o.bank !== 'loops' && this.ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      const u = URL.createObjectURL(new Blob([WORKLET()], { type: 'text/javascript' }));
      try {
        await Promise.race([this.ctx.audioWorklet.addModule(u), new Promise((_, no) => setTimeout(no, 4000))]);
        this.wk = true;
        const e = new AudioWorkletNode(this.ctx, 'drive-echo', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        this.send.connect(e);
        e.connect(this.wet);
      } catch {
        this.wk = false;
      }
      URL.revokeObjectURL(u);
    }
    if (!this.wk) this.loops = {};
  }
  async _loopBank(kind) {
    if (this.loops[kind]) return this.loops[kind];
    const S = EngineCore.spec(kind);
    const sr = 32000;
    const P = [];
    const K = 8;
    for (let i = 0; i < K; i++)
      for (const ld of [0.12, 1]) {
        const rpm = S.idle * Math.pow(S.red / S.idle, i / (K - 1));
        const e = new EngineCore(sr, kind, 3 + i);
        e.rpm = e.rpmT = rpm;
        e.load = e.loadT = ld;
        const pre = (0.3 * sr) | 0;
        const xf = (0.15 * sr) | 0;
        const cyc = (120 / rpm) * sr;
        const n = Math.round(Math.max(3, Math.round((1.3 * sr) / cyc)) * cyc);
        const mk = (m) => [new Float32Array(m), new Float32Array(m), new Float32Array(m)];
        e.render(...mk(pre), pre);
        const x = mk(n + xf);
        e.render(...x, n + xf);
        const b = this.ctx.createBuffer(3, n, sr);
        x.forEach((y, c) => {
          for (let j = 0; j < xf; j++) {
            const u = j / xf;
            y[j] = y[j] * u + y[n + j] * (1 - u);
          }
          b.copyToChannel(y.subarray(0, n), c);
        });
        P.push({ rpm, ld, b });
        if (this.live) await new Promise((k) => setTimeout(k, 12));
      }
    return (this.loops[kind] = P);
  }
  _makeCar(kind) {
    const c = this.ctx;
    const C = CARS[kind];
    const S = EngineCore.spec(kind);
    this.spec = S;
    this.C = C;
    this.g.gear = 0;
    this.g.rpm = S.idle;
    const old = this.node;
    if (old) {
      old.gain.gain.setTargetAtTime(0, c.currentTime, 0.06);
      if (this.live) setTimeout(() => old.kill(), 700);
    }
    const sp = c.createChannelSplitter(3);
    const me = c.createChannelMerger(2);
    const gain = this.G(0);
    const fg = this.G(0);
    gain.connect(this.exG);
    fg.connect(this.frG);
    me.connect(gain);
    sp.connect(me, 0, 0);
    sp.connect(me, 1, 1);
    sp.connect(fg, 2);
    gain.gain.setTargetAtTime(C.gain, c.currentTime + 0.05, 0.12);
    fg.gain.setTargetAtTime(C.gain, c.currentTime + 0.05, 0.12);
    this.popSum = 0;
    if (this.wk) {
      const n = new AudioWorkletNode(c, 'drive-engine', {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [3],
        processorOptions: { kind },
      });
      n.connect(sp);
      const p = (k) => n.parameters.get(k);
      p('rpm').value = S.idle;
      this.node = {
        gain,
        set: (r, l) => {
          p('rpm').setValueAtTime(r, c.currentTime);
          p('load').setValueAtTime(l, c.currentTime);
        },
        pop: (k) => {
          this.popSum += k;
          p('pop').setValueAtTime(this.popSum, c.currentTime);
        },
        kill: () => {
          fg.disconnect();
          gain.disconnect();
          n.port.postMessage('stop');
          n.disconnect();
        },
      };
      return;
    }
    const V = [];
    let dead = false;
    const popB =
      this.bank.crk ||
      (this.bank.crk = (() => {
        const x = fin([env(filt(noise(0.14, rng(5)), 420, 0.8), ad(0.0008, 0.09))], 0.9)[0];
        const b = c.createBuffer(1, x.length, SR);
        b.copyToChannel(x, 0);
        return b;
      })());
    this.node = {
      gain,
      set: (r, l) => {
        for (const v of V) {
          const x = Math.log(r / v.rpm) / v.w;
          const near = Math.max(0, 1 - Math.abs(x));
          const a = Math.sin((near * Math.PI) / 2) * Math.sqrt(v.ld > 0.5 ? l : 1 - l);
          this._to(v.g.gain, a < 0.01 ? 0 : a, 0.03);
          this._to(v.s.playbackRate, clamp(r / v.rpm, 0.4, 2.5), 0.02);
        }
      },
      pop: (k) => {
        const s = c.createBufferSource();
        const g = this.G(0.35 * k, this.exG);
        s.buffer = popB;
        s.playbackRate.value = 0.8 + 0.5 * this.r();
        s.connect(g);
        s.start();
      },
      kill: () => {
        dead = true;
        for (const v of V) {
          v.s.stop();
          v.s.disconnect();
        }
        gain.disconnect();
        fg.disconnect();
      },
    };
    const fill = this._loopBank(kind).then((P) => {
      if (dead) return;
      const w = Math.log(S.red / S.idle) / 7;
      for (const { rpm, ld, b } of P) {
        const s = c.createBufferSource();
        const g = this.G(0, sp);
        s.buffer = b;
        s.loop = true;
        s.connect(g);
        s.start();
        V.push({ s, g, rpm, ld, w });
      }
    });
    this.filled = fill;
  }
  /** Choose the engine: 'aandhi' or 'musafir'. May be called before start(). */
  car(kind) {
    if (!CARS[kind]) kind = 'musafir';
    if (kind === this.kind && (this.node || !this.ready)) return;
    this.kind = kind;
    if (this.ready) this._makeCar(kind);
  }

  /** Speed and pedals -> gear, revs, load. */
  _drivetrain(dt, s) {
    const g = this.g;
    const C = this.C;
    const S = this.spec;
    const red = S.red;
    const idle = S.idle;
    const race = !!C.crackle;
    const v = s.v;
    const acc = (v - g.v) / Math.max(dt, 0.004);
    g.v = v;
    g.acc = lerp(g.acc || 0, acc, 1 - Math.exp(-dt * 5));
    const steady = clamp(1 - Math.abs(g.acc) / (race ? 2.2 : 1.3));
    g.ease += (steady - g.ease) * (1 - Math.exp(-dt * (steady > g.ease ? 0.7 : 4)));
    g.thr += (s.throttle - g.thr) * (1 - Math.exp(-dt * 7));
    g.since += dt;
    g.coast = s.throttle < 0.08 && !s.brake ? (g.coast || 0) + dt : 0;
    g.tired += ((v > 3 ? g.ease : 0) - g.tired) * (1 - Math.exp(-dt / 7));
    const want = g.thr * (1 - 0.8 * g.ease);
    const up = lerp(race ? 0.4 : 0.52, race ? 0.93 : 0.88, Math.pow(want, 1.2));
    const top = C.top;
    const at = (k) => v / top[k];
    let k = g.gear; // share of redline in gear k
    if (g.shift <= 0) {
      if (v < 0.8) g.gear = 0;
      else if (
        k < top.length - 1 &&
        g.since > (race ? 0.55 : 1) &&
        ((at(k) > up && s.throttle > 0.08) ||
          at(k) > 0.99 ||
          (at(k) > 0.36 && at(k + 1) > 0.26 && g.coast > 2.2 && g.since > 1.6))
      ) {
        g.gear = k + 1;
        g.shift = C.cut;
        g.since = 0;
        g.up = 1;
      } else if (
        k > 0 &&
        g.since > (s.brake ? 0.2 : 0.5) &&
        at(k) < (s.brake ? 0.42 : up * 0.54) &&
        at(k - 1) < (s.brake ? 0.8 : up * 0.93)
      ) {
        g.gear = k - 1;
        g.shift = C.cut * 1.25;
        g.since = 0;
        g.up = 0;
      }
    }
    k = g.gear;
    const road = at(k) * red;
    const slip = k === 0 ? idle + (red - idle) * C.launch * g.thr * smooth(top[0] * 0.55, 0, v) : 0;
    let rT = Math.max(idle, road, slip);
    let load = v < 0.4 && g.thr < 0.05 ? 0 : clamp(g.thr * lerp(1, 0.42, g.ease) + (g.thr > 0.02 && v > 1 ? 0.05 : 0));
    let tc = 0.045;
    if (g.shift > 0) {
      g.shift -= dt;
      tc = race ? 0.055 : 0.13;
      if (g.up) load *= 0.08;
      else {
        load = race ? 0.5 : 0.25;
        rT = Math.min(red, rT * 1.05);
      }
      if (g.shift <= 0 && g.up && race && want > 0.72) this._crack(0.5);
    }
    rT = Math.min(rT, red * 1.01);
    g.rpm += (rT - g.rpm) * (1 - Math.exp(-dt / tc));
    const wasOn = g.load;
    g.load += (load - g.load) * (1 - Math.exp(-dt / (load > g.load ? 0.09 : 0.05)));
    // lift-off crackle: a short, irregular handful, rarer when it has just happened
    const x = g.rpm / red;
    g.on = Math.max((g.on || 0) - dt * 1.6, wasOn > 0.45 && x > 0.42 ? 1 : 0);
    g.hot = Math.max(0, g.hot - dt);
    if (race && g.on > 0 && s.throttle < 0.12 && g.shift <= 0 && g.hot <= 0 && v > 4) {
      g.popN = 2 + ((this.r() * 5 * x) | 0);
      g.popIn = 0.05 + 0.08 * this.r();
      g.hot = 3.2 + 3 * this.r();
      g.on = 0;
    }
    if (g.popN > 0) {
      if (s.throttle > 0.3) g.popN = 0;
      else if ((g.popIn -= dt) <= 0) {
        this._crack((0.45 + 0.5 * this.r()) * (0.55 + 0.45 * x));
        g.popN--;
        g.popIn = 0.045 + 0.24 * this.r() * this.r();
      }
    }
    this.rpm = clamp((g.rpm - idle * 0.8) / (red - idle * 0.8));
    return x;
  }
  _crack(k) {
    this.pop = true;
    this.node?.pop(k);
  }

  /** Every animation frame, with the state of the car and of the place. */
  frame(dt, st = {}) {
    this.pop = false;
    if (!this.ready || !this.ctx) return;
    const N = (k, d = 0, m = 1) => {
      const v = +st[k];
      return v === v ? clamp(v, 0, m) : d;
    };
    if (st.paused) {
      if (!this.hold.has('paused')) this.suspend('paused');
      return;
    }
    if (this.hold.has('paused')) this.resume('paused');
    if (this.hold.size) return;
    if (this.live && this.ctx.state !== 'running' && performance.now() - (this.nudge || 0) > 1500) {
      this.nudge = performance.now();
      this._wake();
    } // a phone call or a new output device stopped it
    dt = clamp(+dt || 0.016, 0.001, 0.1);
    const s = {
      v: Math.min(90, Math.abs(+st.v) || 0),
      throttle: N('throttle'),
      brake: N('brake'),
      slip: N('slip'),
      off: N('off'),
    };
    const night = N('night');
    const water = N('water');
    const stream = N('stream');
    const fire = N('fire');
    const high = clamp((+st.height || 0) / 120);
    const forest = N('forest');
    const hour = +st.hour === +st.hour ? ((+st.hour % 24) + 24) % 24 : 10;
    const card = !!st.inCard;
    const cock = !!st.cockpit;
    const t = this.ctx.currentTime;
    const x = this._drivetrain(dt, s);
    const g = this.g;
    const v = s.v;
    const moving = smooth(0.5, 4, v);
    this.node.set(g.rpm, g.load);
    this.acc = (this.acc || 0) + dt;
    if (this.acc < 0.03) return;
    const d2 = this.acc;
    this.acc = 0; // the rest changes slowly: 30 times a second is plenty
    const to = (p, val, tc) => p && this._to(p, val, tc);
    const w = this.wx;
    to(this.worldG.gain, 1, 0.15);
    to(this.eng.gain, (card ? 0.32 : 0.68) * (1 - 0.36 * g.tired) * (0.8 + 0.2 * moving), 0.15);
    to(this.exLP.frequency, cock ? 950 : 18000, 0.1);
    to(this.exG.gain, cock ? 0.55 : 1, 0.1);
    to(this.frG.gain, cock ? 0.62 : 0.5, 0.1);
    to(this.wLP.frequency, cock ? 1500 : 20000, 0.1);
    to(this.engSend.gain, 0.05 + 0.05 * forest, 0.4);
    // wind breathes: a slow wandering gust
    if (t > w.tG) {
      w.gustT = this.r();
      w.tG = t + 1.5 + 3.5 * this.r();
    }
    w.gust += (w.gustT - w.gust) * (1 - Math.exp(-d2 * 0.7));
    const q = Math.min(1.25, v / 40);
    const duck = card ? 0.75 : 1;
    if (this.windG) {
      to(this.windG.gain, 0.95 * Math.pow(q, 1.9) * (0.85 + 0.3 * w.gust));
      to(this.windF.frequency, 300 + 420 * q, 0.1);
      to(this.hissG.gain, 0.2 * q * q);
      const on = 1 - 0.7 * s.off;
      to(this.roarG.gain, 0.72 * Math.pow(q, 1.15) * on * moving);
      to(this.roarF.frequency, 170 + 330 * q, 0.1);
      to(this.breezeG.gain, (0.1 + 0.16 * high + 0.07 * w.gust) * (0.5 + 0.8 * w.gust) * duck, 0.4);
      to(this.breezeF.frequency, 260 + 380 * w.gust, 0.5);
    }
    if (this.gravelG) {
      const r = clamp(v / 14);
      this._bed('gravel', 0.95 * s.off * Math.pow(r, 0.8) * (v > 0.3), 0.06);
      to(this.grav.playbackRate, 0.55 + 0.6 * Math.min(1.4, v / 16));
    }
    if (this.skidG) {
      const k = smooth(0.18, 0.75, s.slip) * smooth(3, 9, v);
      this._bed('skid', 0.62 * k * (1 - 0.8 * s.off), k > 0 ? 0.05 : 0.09);
      to(this.skid.playbackRate, 0.82 + 0.26 * s.slip + 0.05 * q);
    }
    const hush = duck * (1 - 0.45 * smooth(6, 30, v));
    const day = 1 - night;
    const dusk = smooth(18, 19.6, hour) + smooth(6, 4.8, hour);
    this._bed('leaves', forest * (0.12 + 0.62 * w.gust * w.gust) * hush, 0.5);
    this._bed('lake', 0.95 * water * water * hush, 0.4);
    this._bed('stream', 0.6 * Math.pow(stream, 1.5) * hush, 0.3);
    this._bed('fire', 0.95 * Math.pow(fire, 1.5) * duck, 0.25);
    this._bed('crickets', 0.34 * clamp(Math.max(night, dusk * 0.8)) * (0.5 + 0.5 * forest) * hush, 1.2);
    // animals: single calls, far apart, always from somewhere else
    if ((w.bird -= d2) < 0) {
      const h = hour;
      const morn = smooth(5, 6, h) * (1 - 0.6 * smooth(9, 11.5, h)) * smooth(19.2, 18, h) * day;
      const pick = BIRDS.filter((b) => h > b[0] && h < b[1]);
      w.bird = (1.6 + 5 * this.r() * this.r()) / Math.max(0.25, morn) / (0.55 + 0.45 * forest);
      if (morn > 0.05 && pick.length && this.bank.bird4) {
        if (this.r() > 0.35 || !pick.includes(w.fam)) w.fam = pick[(this.r() * pick.length) | 0];
        this._voice(
          w.fam[2],
          w.fam[3] * (0.35 + 0.65 * this.r()) * hush,
          this.r() * 1.8 - 0.9,
          40 + 120 * this.r(),
          this.air,
          0.8,
          0.94 + 0.13 * this.r(),
          true,
        );
      }
    }
    if ((w.night -= d2) < 0) {
      w.night = 3 + 7 * this.r();
      if (night > 0.5 && this.bank.frog1) {
        const near = Math.max(water, stream);
        const f = this.r();
        if (f < 0.15 + 0.85 * near)
          this._voice(
            this.r() < 0.6 ? 'frog0' : 'frog1',
            (0.07 + 0.13 * near) * hush,
            this.r() * 1.8 - 0.9,
            50,
            this.air,
            0.5,
            0.88 + 0.22 * this.r(),
            true,
          );
        else if (f < 0.42 + 0.3 * forest)
          this._voice('owl', 0.09 * hush, this.r() * 1.6 - 0.8, 130, this.air, 1, 0.95 + 0.06 * this.r(), true);
      }
    }
    this.musG = 0.42 * (card ? 0.5 : 1) * (1 - 0.12 * smooth(20, 40, v));
    if (this.musicOn) to(this.mus.gain, this.musG, card ? 0.5 : 1.1);
    if (this.music && this.musicOn) this.music.update(hour, card ? 0 : smooth(5, 16, v) * (0.35 + 0.65 * day), false);
  }
  /** Plays one named sound. vol 0-1, pan -1..1, dist metres from the listener. */
  play(name, vol = 1, pan = 0, dist = 0) {
    if (!this.ready || !this.on || !FX[name] || !this.bank[name]) return false;
    const [lv, wet, sc] = FX[name];
    vol = clamp(+vol, 0, 2);
    if (!vol) return false;
    if (this.live && this.hold.size) {
      if (this.hold.size > 1 || !this.hold.has('paused')) return false;
      this.ctx.resume().catch(() => {});
      this._fade(1, 0.02);
      for (const b of [this.eng, this.worldG, this.mus]) this._to(b.gain, 0, 0.004);
      clearTimeout(this.sleepT);
      this.sleepT = setTimeout(() => {
        if (this.hold.size) {
          this._fade(0, 0.05);
          this.sleepT = setTimeout(() => this.hold.size && this.ctx.suspend().catch(() => {}), 260);
        }
      }, 700);
    } // a click in the pause menu
    return this._voice(name, lv * vol, pan, dist, this.fx, wet, 1 + sc * (this.r() * 2 - 1));
  }
  _voice(name, vol, pan, dist, bus, wet, rate, far) {
    const b = this.bank[name];
    const c = this.ctx;
    if (!b || this.voices > 26) return false;
    dist = Math.max(0, +dist || 0);
    const s = c.createBufferSource();
    const g = this.G(far ? vol : (vol * 14) / (14 + dist));
    const t = c.currentTime + 0.004;
    s.buffer = b;
    s.playbackRate.value = rate;
    let n = s;
    if (dist > 6) {
      const f = this.F('lowpass', clamp(26000 / (1 + dist / 24), 900, 20000), 0.3);
      n.connect(f);
      n = f;
    }
    n.connect(g);
    let o = g;
    if (c.createStereoPanner) {
      o = c.createStereoPanner();
      o.pan.value = clamp(+pan || 0, -1, 1) * 0.9;
      g.connect(o);
    }
    o.connect(bus);
    const w = this.G(wet * (0.5 + Math.min(1.2, dist / 70)), this.send);
    o.connect(w);
    this.voices++;
    s.onended = () => {
      this.voices--;
      w.disconnect();
      o.disconnect();
    };
    s.start(t);
    return true;
  }
}
// This same file is also the sample-making worker.
if (
  typeof WorkerGlobalScope !== 'undefined' &&
  globalThis instanceof WorkerGlobalScope &&
  globalThis.name === 'drive-bank'
)
  globalThis.onmessage = ({ data }) => {
    for (const n of data) {
      const c = make(n);
      globalThis.postMessage(
        [n, c],
        c.map((x) => x.buffer),
      );
    }
  };
