// IIIT Kota: a brick and concrete campus building in the low morning sun, with a clock tower that tells the time of the
// game.
import * as THREE from 'three';
import { std } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  bend,
  ext,
  turn,
  cyl,
  ball,
  torus,
  tube,
  letters,
  trace,
  shapes,
  canvasTex,
  panel,
  mat4,
  instances,
  join,
  lin,
  FONT,
} from '../kit.js';
import { flag, spline, clamp, lerp, rand } from './lib.js';
import { folk } from '../people.js';

// a window held upright leaves only a low strip above the card: stand further back and aim higher, so stone, name and
// clock all stay in it. Both start a little far: within half a minute the camera drifts 3.5 m closer, and the car has
// to stay whole
const tall = () => innerHeight > innerWidth;
// a short phone, or one with browser bars: the card leaves only a strip, which needs a wider lens
const short = () => tall() && innerHeight < 700;
export const shot = {
  get pos() {
    return tall() ? [0.6, 3.0, 37.4] : [1.6, 2.9, 35.4];
  },
  get look() {
    return short() ? [-16.4, 8.8, -12] : tall() ? [-16.4, 9.6, -12] : [-15.2, 8.6, -12];
  },
  hour: 7.3,
  get fov() {
    return short() ? 84 : tall() ? 65 : 47;
  },
};
const C0 = [-28, -19.5];
const YAW = 0.42;
const cs = Math.cos(YAW);
const sn = Math.sin(YAW);
// building frame → stop frame. +z is the front
const out = (x, z) => [C0[0] + x * cs + z * sn, C0[1] - x * sn + z * cs];
const P = (x, z) => {
  const [a, b] = out(x, z);
  return { x: a, z: b };
};
// the paved court is laid out as small round patches, so it can follow the turned building
function court() {
  const o = [];
  for (let i = 0; i < 16; i++)
    for (let j = 0; j < 9; j++) {
      const q = P(-8.3 + i * 1.46, 2.2 + j * 1.45);
      if (Math.hypot(q.x, q.z) > 17.6) o.push({ ...q, r: 1.15, kind: 'cobble', soft: 0.5 });
    }
  return o;
}
export const plan = {
  clear: [
    [...out(0, -6), 15, 5],
    [...out(-14, -5), 14, 5],
    [...out(14, -5), 14, 5],
    [...out(2, 9), 15, 5],
    [...out(-14, 9), 12, 5],
    [-10, 17, 8, 4],
    [...out(-22, 8), 9, 4],
    [-19, 11, 7, 3],
    [-4, -24, 9, 6],
    [6, -28, 13, 6],
    [18, -34, 14, 6],
    [4, -44, 13, 5],
    [20, -46, 14, 6],
    [-1, -54, 11, 4],
    [5, -68, 13, 5],
    [-4, -76, 10, 4],
  ],
  ground: [
    ...court(),
    { x: -17.6, z: -5.6, r: 1.7, kind: 'cobble', soft: 0.6 },
    { x: -9.6, z: 17.6, r: 2.7, kind: 'cobble', soft: 0.6 },
    { ...P(-6, 14), r: 17, kind: 'lawn', soft: 4 },
    { ...P(-21, 8), r: 12, kind: 'lawn', soft: 4 },
    { ...P(20, 5), r: 9, kind: 'lawn', soft: 4 },
    { x: -10, z: 16, r: 8, kind: 'lawn', soft: 3 },
  ],
};

const CONC = [0.47, 0.425, 0.355];
const CONC2 = [0.33, 0.3, 0.255];
const STONE = [0.42, 0.36, 0.285];
const BRICK = 0xffffff;
const DARK = 0x23262a;
const WOOD = [1.5, 0.92, 0.55];
const BRASS = 0xc08a3a;
const BAY = 3.6;
const N = 10;
const L = BAY * N;
const FL = [0.75, 4.55, 8.25];
const TOP = 11.95;
const GAL = 2.7;
const DEP = 12.5;

/** Running-bond brickwork, two metres square: colours in one picture, edges and roughness in the other. */
function brickTex(kit) {
  if (kit.tx.iiitBrick) return;
  const S = 1024;
  const nx = 8;
  const ny = 24;
  const bw = S / nx;
  const bh = S / ny;
  const mk = (draw, srgb) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const m = 3.2;
  const each = (f, R) => {
    for (let j = 0; j < ny; j++)
      for (let i = -1; i < nx; i++) {
        const r = [0, 0, 0, 0].map(R);
        if (i === -1 && !(j % 2)) continue;
        f((i + (j % 2 ? 0.5 : 0)) * bw + m, j * bh + m, bw - 2 * m, bh - 2 * m, r, i, j);
      }
  };
  const grain = document.createElement('canvas');
  grain.width = grain.height = 256;
  {
    const g = grain.getContext('2d');
    const R = rand(3);
    for (let i = 0; i < 5200; i++) {
      const v = R() < 0.55 ? 0 : 255;
      g.fillStyle = `rgba(${v},${(v * 0.9) | 0},${(v * 0.8) | 0},${R() * 0.22})`;
      g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 2);
    }
  }
  const c = mk((g) => {
    g.fillStyle = '#a3927c';
    g.fillRect(0, 0, S, S);
    const R = rand(11);
    const tone = Array.from({ length: ny * (nx + 1) }, () => [R(), R()]);
    each((x, y, w, h, r, i, j) => {
      const [a, b] = tone[j * nx + ((i + nx) % nx)];
      const hue = 11 + b * 9;
      const l = 37 + a * 11 - (b > 0.88 ? 9 : 0);
      g.fillStyle = `hsl(${hue},${35 + b * 11}%,${l}%)`;
      g.fillRect(x, y, w, h);
      g.fillStyle = `hsla(${hue},34%,${l + 6}%,.5)`;
      g.fillRect(x + w * 0.1 * a, y + 3, w * (0.3 + 0.5 * b), h * 0.4);
    }, R);
    g.fillStyle = g.createPattern(grain, 'repeat');
    g.fillRect(0, 0, S, S);
  }, true);
  const n = mk((g) => {
    g.fillStyle = 'rgb(128,128,248)';
    g.fillRect(0, 0, S, S);
    each((x, y, w, h, r) => {
      const t = (r[0] - 0.5) * 12;
      const u = (r[1] - 0.5) * 12;
      const q = 5;
      g.fillStyle = `rgb(${(128 + t) | 0},${(128 + u) | 0},${(205 + r[2] * 26) | 0})`;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgb(38,128,230)';
      g.fillRect(x - 1, y, q, h);
      g.fillStyle = 'rgb(218,128,230)';
      g.fillRect(x + w - q + 1, y, q, h);
      g.fillStyle = 'rgb(128,218,230)';
      g.fillRect(x, y - 1, w, q);
      g.fillStyle = 'rgb(128,38,230)';
      g.fillRect(x, y + h - q + 1, w, q);
    }, rand(5));
  });
  kit.tx.iiitBrick = { c, n };
}
/** Daylight plastic that shines at night: lamps, clock faces, stair windows. */
const lit = (color, k, { em = null, rough = 0.35, metal = 0 } = {}) =>
  std(
    { vertexColors: true, color, roughness: rough, metalness: metal },
    {
      key: 'iiitLit' + (em ? 'e' : ''),
      uniforms: { uGlow: null, uLk: { value: k }, uEm: { value: new THREE.Vector3(...(em || [1, 1, 1])) } },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uLk; uniform vec3 uEm;',
        ],
        [
          '#include <emissivemap_fragment>',
          `totalEmissiveRadiance = ${em ? 'uEm' : 'diffuseColor.rgb'} * uGlow * uLk * uNight;`,
        ],
      ],
    },
  );

/** Box with chamfered, softly shaded edges: 44 triangles instead of 108. */
export function chamfer(w, h, d, r = 0.02) {
  const S = [w / 2, h / 2, d / 2];
  const P = [];
  const N = [];
  const I = [];
  const id = (x, y, z, a) => (x + (y << 1) + (z << 2)) * 3 + a;
  r = Math.min(r, S[0] * 0.9, S[1] * 0.9, S[2] * 0.9);
  for (let c = 0; c < 8; c++) {
    const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    for (let a = 0; a < 3; a++)
      for (let k = 0; k < 3; k++) {
        P.push(s[k] * (S[k] - (k === a ? 0 : r)));
        N.push(k === a ? s[k] : 0);
      }
  }
  const v = (i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
  const tri = (a, b, c) => {
    const A = v(a);
    const B = v(b);
    const C = v(c);
    const e = B.map((q, i) => q - A[i]);
    const f = C.map((q, i) => q - A[i]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    const m = A[0] + B[0] + C[0];
    const o = A[1] + B[1] + C[1];
    const q = A[2] + B[2] + C[2];
    (n[0] * m) / S[0] ** 2 + (n[1] * o) / S[1] ** 2 + (n[2] * q) / S[2] ** 2 > 0 ? I.push(a, b, c) : I.push(a, c, b);
  };
  const quad = (a, b, c, e) => {
    tri(a, b, c);
    tri(a, c, e);
  };
  const at = (a, s, b, t, c, u, f) => {
    const q = [0, 0, 0];
    q[a] = s;
    q[b] = t;
    q[c] = u;
    return id(q[0], q[1], q[2], f);
  };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3;
    const c = (a + 2) % 3;
    for (const s of [0, 1])
      quad(at(a, s, b, 0, c, 0, a), at(a, s, b, 1, c, 0, a), at(a, s, b, 1, c, 1, a), at(a, s, b, 0, c, 1, a));
    for (const t of [0, 1])
      for (const u of [0, 1])
        quad(at(a, 0, b, t, c, u, b), at(a, 1, b, t, c, u, b), at(a, 1, b, t, c, u, c), at(a, 0, b, t, c, u, c));
  }
  for (let c = 0; c < 8; c++) tri(c * 3, c * 3 + 1, c * 3 + 2);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
/** A Builder whose plain boxes are chamfered this cheaper way. */
export function thrifty(b) {
  b.box = (mat, w, h, d, at, c, r = 0.03) =>
    b.add(mat, r > 0 && Math.min(w, h, d) > 0.09 ? chamfer(w, h, d, r) : new THREE.BoxGeometry(w, h, d), at, c);
  return b;
}
/** Lettering 1 m tall with tidy outlines: near-double corner points are dropped before extruding. */
export function sign(str, depth, { weight = 800, bevel = 0, res = 150 } = {}) {
  const c = document.createElement('canvas').getContext('2d');
  const fs = res / 0.72;
  const font = `${weight} ${fs}px ${FONT}`;
  c.font = font;
  const w = Math.ceil(c.measureText(str).width) + 20;
  const h = Math.ceil(res * 1.6);
  const by = res * 1.2;
  const polys = trace(
    (k) => {
      k.font = font;
      k.textBaseline = 'alphabetic';
      k.fillText(str, 10, by);
    },
    w,
    h,
    0.45,
  )
    .map((p) => {
      let q = p;
      for (let pass = 0; pass < 3; pass++)
        q = q.filter((a, i) => {
          const b = q[(i + q.length - 1) % q.length];
          const d = q[(i + 1) % q.length];
          const l = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (l < 1.3 && i % 2 === pass % 2) return false;
          const cr = Math.abs((a[0] - b[0]) * (d[1] - a[1]) - (a[1] - b[1]) * (d[0] - a[0]));
          return cr > 0.02 * l * Math.hypot(d[0] - a[0], d[1] - a[1]);
        });
      return q;
    })
    .filter((p) => p.length > 2);
  return join(shapes(polys, 1 / res, w / 2, by).map((s) => ext(s, depth, bevel)));
}
/** Rain marks running down the walls. */
function streaks(m, k, U = null) {
  const f = m.onBeforeCompile;
  m.onBeforeCompile = (s) => {
    f(s);
    s.fragmentShader = s.fragmentShader.replace(
      '#include <alphamap_fragment>',
      /* glsl */ `
        {
          vec3 a_ = abs( vON );
          float u_ = a_.x > a_.z ? vOP.z : vOP.x, t_ = textureLod( uNoise, vec2( u_ * .43, vOP.y * .021 + u_ * .013 ),
              0. ).g * .6 + textureLod( uNoise, vec2( u_ * 1.7, vOP.y * .05 ), 0. ).r * .4;
          diffuseColor.rgb *= mix( 1., .45 + 1.1 * t_, ${k.toFixed(2)} * ( 1. - a_.y ) )
              * ( 1. - ${(k * 0.25).toFixed(3)} * textureLod( uNoise, vOP.xz * .9 + vOP.y, 0. ).g );
        }
        #include <alphamap_fragment>
      `,
    );
    if (!U) return;
    s.uniforms.uGlow = U.uGlow;
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <clipping_planes_pars_fragment>',
        '#include <clipping_planes_pars_fragment>\nuniform float uGlow;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
          if ( uNight > 0. && abs( vOP.x ) < 18.1 && vOP.y > .7 && vOP.y < 11.75 && vOP.z > -2.95 && vOP.z < .5 ) {
            float f_ = fract( ( vOP.y - .75 ) / 3.75 ), z_ = vOP.z + 1.35;
            totalEmissiveRadiance = diffuseColor.rgb * vec3( 1., .66, .36 ) * uNight * uGlow * ( .22 + 1.7 * f_ * f_ )
                * ( .72 + .28 * cos( ( vOP.x - 1.8 ) * 1.7453 ) ) / ( .8 + z_ * z_ ) * ( .5 + .5 * abs( vON.z ) );
          }
        `,
      );
  };
  m.customProgramCacheKey = () => 'iiitStreak' + k + !!U;
}
/** Mortarboard, 1 unit = 1 m wide board. Origin at the rim of the cap. */
function capGeo(top = [0.018, 0.018, 0.022], tas = 0xe2a21c) {
  const col = (g, c) => {
    const n = g.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(c, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g.index ? g.toNonIndexed() : g;
  };
  const K = [0.018, 0.018, 0.022];
  const G = lin(tas);
  const parts = [];
  const cap = col(
    bend(
      turn(
        [
          [0.24, 0.1],
          [0.33, 0.0],
          [0.345, 0.0],
          [0.345, 0.03],
          [0.315, 0.2],
          [0.27, 0.29],
          [0, 0.3],
        ],
        14,
        { crease: 60 },
      ),
      (v) => {
        v.z *= 1.14;
        v.y -= Math.max(0, -v.z) * 0.1 * (v.y < 0.2 ? 1 : 0);
      },
    ),
    K,
  );
  parts.push(cap);
  const bd = col(
    bend(new THREE.BoxGeometry(1, 0.026, 1, 3, 1, 3), (v) => {
      v.y -= (v.x * v.x + v.z * v.z) * 0.05;
    }),
    top,
  );
  bd.rotateY(Math.PI / 4);
  bd.translate(0, 0.315, 0);
  parts.push(bd);
  const bt = col(
    turn(
      [
        [0.036, 0],
        [0.026, 0.024],
        [0, 0.026],
      ],
      7,
    ),
    G,
  );
  bt.translate(0, 0.325, 0);
  parts.push(bt);
  parts.push(
    col(
      tube(
        [
          [0, 0.345, 0],
          [0.16, 0.335, 0.1],
          [0.32, 0.325, 0.2],
          [0.46, 0.285, 0.3],
          [0.5, 0.2, 0.325],
        ],
        0.017,
        8,
        3,
      ),
      G,
    ),
  );
  const ts = col(
    turn(
      [
        [0.018, 0],
        [0.036, -0.02],
        [0.03, -0.045],
        [0.045, -0.07],
        [0.066, -0.26],
        [0, -0.26],
      ].reverse(),
      6,
    ),
    G,
  );
  ts.translate(0.5, 0.21, 0.325);
  parts.push(ts);
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const a = new Float32Array(n * 3);
    let o = 0;
    for (const p of parts) {
      a.set(p.attributes[k].array, o);
      o += p.attributes[k].array.length;
    }
    g.setAttribute(k, new THREE.BufferAttribute(a, 3));
  }
  return g;
}

export function build(W, g) {
  const kit = W.kit;
  brickTex(kit);
  const G = new THREE.Group();
  G.position.set(C0[0], 0, C0[1]);
  G.rotation.y = YAW;
  g.add(G);
  G.updateMatrixWorld(true);
  const H = (x, z) => W.ground(...out(x, z));
  const b = thrifty(new Builder(kit));
  const d = thrifty(new Builder(kit));
  const D = new THREE.Group();
  const R = rand(41);
  const brick = kit.surf('iiitBrick', 0.5, { bump: 0.9 });
  const cast =
    ((kit.tx.iiitCast = { c: kit.tx.flat.c, n: kit.tx.concrete.n }),
    kit.surf('iiitCast', 0.35, { bump: 0.45, weather: 1 }));
  streaks(cast, 0.42, W.U);
  streaks(brick, 0.22, W.U);
  const X0 = -L / 2;
  const X1 = L / 2;
  const lampM = lit(0xffffff, 1.5);
  lampM.onBeforeCompile = ((f) => (s) => {
    f(s);
    s.uniforms.uGlow = W.U.uGlow;
  })(lampM.onBeforeCompile);

  // ================= the building
  // foundation, floors and roof: each floor is a slab with a recessed shadow joint and a proud edge beam
  b.box('cast', L + 0.9, 1.9, DEP + 0.7, [0, FL[0] - 0.95 - 0.02, -DEP / 2 + 0.25], CONC2, 0.03);
  for (const y of [FL[1], FL[2], TOP]) {
    b.box('cast', L + 0.5, 0.2, DEP + 0.3, [0, y - 0.32, -DEP / 2 + 0.05], CONC2, 0.02);
    b.box('cast', L + 0.8, 0.3, DEP + 0.75, [0, y - 0.1, -DEP / 2 + 0.22], CONC, 0.025, 2);
  }
  b.box('cast', L + 0.55, 0.75, 0.22, [0, TOP + 0.4, 0.38], CONC, 0.03, 2);
  b.box('cast', L + 0.75, 0.1, 0.42, [0, TOP + 0.82, 0.36], CONC, 0.025, 2);
  b.box('cast', L + 0.55, 0.75, 0.22, [0, TOP + 0.4, -DEP - 0.02], CONC, 0.03);
  for (const s of [-1, 1])
    b.box('cast', 0.22, 0.75, DEP + 0.4, [s * (L / 2 + 0.17), TOP + 0.4, -DEP / 2 + 0.18], CONC, 0.03);
  // back wall of the galleries, bay by bay: brick piers, classroom windows, timber doors
  const wall = (x, w, y0, y1, z = -GAL, t = 0.24) => b.box('brick', w, y1 - y0, t, [x, (y0 + y1) / 2, z], BRICK, 0);
  for (let f = 0; f < 3; f++) {
    const y0 = FL[f];
    const y1 = (f < 2 ? FL[f + 1] : TOP) - 0.42;
    const hh = y1 - y0;
    for (let i = 0; i < N; i++) {
      const x = X0 + BAY * (i + 0.5);
      const ent = f === 0 && i >= 5 && i <= 7;
      const door = !ent && (i + f) % 2 === 0;
      if (ent) {
        b.box('glassS', BAY, hh, 0.06, [x, y0 + hh / 2, -GAL], 0xffffff, 0);
        for (const q of [-1.8, -0.9, 0, 0.9])
          b.box('steel', 0.07, hh, 0.14, [x + q, y0 + hh / 2, -GAL + 0.04], DARK, 0.01);
        b.box('steel', BAY, 0.09, 0.15, [x, y0 + 2.35, -GAL + 0.04], DARK, 0.01);
        if (i === 6)
          for (const q of [-0.1, 0.1])
            b.add('metal', cyl(0.018, 0.018, 1.1, 8, 0.004), [x + q, y0 + 0.6, -GAL + 0.18], BRASS);
        continue;
      }
      const wx = door ? 0.55 : 0;
      const ww = door ? 1.75 : 2.7;
      const sill = 0.85;
      const hd = 2.55;
      wall(x, BAY, y0 + hd, y1);
      wall(x + wx, ww, y0, y0 + sill);
      wall(x - BAY / 2 + (BAY / 2 + wx - ww / 2) / 2, BAY / 2 + wx - ww / 2, y0, y0 + hd);
      wall(x + (BAY / 2 + wx + ww / 2) / 2, BAY / 2 - wx - ww / 2, y0, y0 + hd);
      b.box('glassS', ww, hd - sill, 0.04, [x + wx, y0 + (hd + sill) / 2, -GAL - 0.03], 0xffffff, 0);
      b.box('cast', ww + 0.16, 0.08, 0.4, [x + wx, y0 + sill, -GAL + 0.05], CONC, 0.015);
      b.box('cast', ww + 0.3, 0.14, 0.32, [x + wx, y0 + hd + 0.07, -GAL + 0.03], CONC, 0.015);
      const nm = door ? 2 : 3;
      for (let q = 0; q <= nm; q++)
        b.box(
          'steel',
          0.055,
          hd - sill,
          0.1,
          [x + wx - ww / 2 + 0.03 + (q * (ww - 0.06)) / nm, y0 + (hd + sill) / 2, -GAL + 0.02],
          DARK,
          0.008,
        );
      b.box('steel', ww, 0.05, 0.1, [x + wx, y0 + 2.0, -GAL + 0.02], DARK, 0.008);
      if (door) {
        const dx = x - 1.05;
        b.box('planksV', 0.92, 2.15, 0.07, [dx, y0 + 1.08, -GAL + 0.145], WOOD, 0.012);
        for (const q of [-1, 1]) b.box('steel', 0.07, 2.28, 0.12, [dx + q * 0.5, y0 + 1.14, -GAL + 0.14], DARK, 0.01);
        b.box('steel', 1.07, 0.07, 0.12, [dx, y0 + 2.26, -GAL + 0.14], DARK, 0.01);
        b.add('metal', cyl(0.014, 0.014, 0.3, 8, 0.003), [dx + 0.34, y0 + 0.95, -GAL + 0.22], BRASS);
      }
    }
  }
  // ceilings: timber slats and strip lights in the galleries
  for (let f = 0; f < 3; f++) {
    const y = (f < 2 ? FL[f + 1] : TOP) - 0.45;
    b.box('planks', L, 0.05, GAL - 0.25, [0, y, -GAL / 2 - 0.05], WOOD, 0);
    for (let i = 0; i < N; i++)
      b.box('lamp', 1.5, 0.05, 0.12, [X0 + BAY * (i + 0.5), y - 0.045, -GAL / 2], [1, 0.72, 0.42], 0.01);
  }
  // front: round columns below, fins, brick screens and open bays above
  const col = turn(
    [
      [0.36, 0],
      [0.36, 0.1],
      [0.27, 0.16],
      [0.25, 1.2],
      [0.25, FL[1] - FL[0] - 0.6],
      [0.31, FL[1] - FL[0] - 0.42],
    ],
    24,
    { crease: 30 },
  );
  for (let i = 0; i <= N; i++)
    if (i !== 6 && i !== 7) b.add('cast', col, [X0 + 0.3 + ((L - 0.6) * i) / N, FL[0], -0.05], CONC);
  const jali = (x0, w, y0, h, z) => {
    const bw = 0.245;
    const bh = 0.115;
    const nx = Math.round(w / (bw * 1.36));
    const ny = Math.round(h / bh);
    const sx = w / nx;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx + (j % 2 ? 1 : 0); i++) {
        const x = clamp(x0 + (i + (j % 2 ? 0 : 0.5)) * sx, x0 + bw / 2, x0 + w - bw / 2);
        const k = 0.78 + R() * 0.4;
        b.box('matte', bw, bh * 0.9, 0.13, [x, y0 + ((j + 0.5) * h) / ny, z], [0.3 * k, 0.118 * k, 0.066 * k], 0);
      }
  };
  const kind = ['jfffoooofj', 'offjfffoff'];
  for (let f = 1; f < 3; f++) {
    const y0 = FL[f] + 0.05;
    const y1 = (f < 2 ? FL[f + 1] : TOP) - 0.42;
    const h = y1 - y0;
    for (let i = 0; i < N; i++) {
      const x = X0 + BAY * i;
      const t = kind[f - 1][i];
      if (t === 'j') {
        jali(x + 0.14, BAY - 0.28, y0, h, 0.1);
        for (const q of [0.05, BAY - 0.05]) b.box('cast', 0.12, h, 0.34, [x + q, y0 + h / 2, 0.12], CONC, 0.02);
        continue;
      }
      if (t === 'f')
        for (let k = 0; k < 4; k++)
          b.add(
            'cast',
            chamfer(0.1, h, 0.62, 0.02),
            [x + ((k + 0.5) * BAY) / 4, y0 + h / 2, 0.1, 0.42 + 0.1 * Math.sin(i * 1.7 + f)],
            CONC,
          );
      b.box('brick', BAY - 0.02, 0.62, 0.16, [x + BAY / 2, y0 + 0.31, -0.32], BRICK, 0);
      b.box('cast', BAY, 0.07, 0.26, [x + BAY / 2, y0 + 0.65, -0.32], CONC, 0.015);
      b.add('steel', cyl(0.028, 0.028, BAY, 6, 0.004), [x, y0 + 1.02, -0.32, 0, 0, -Math.PI / 2], DARK);
      for (let k = 0; k < 4; k++)
        b.box('steel', 0.03, 0.36, 0.03, [x + ((k + 0.5) * BAY) / 4, y0 + 0.84, -0.32], DARK, 0);
    }
  }
  // solid ends, back and the stair block on the left with its perforated wall
  for (const s of [-1, 1])
    b.box(
      'brick',
      0.3,
      TOP - FL[0] - 0.4,
      DEP - GAL,
      [s * (L / 2 - 0.0), (TOP + FL[0] - 0.4) / 2, -GAL - (DEP - GAL) / 2],
      BRICK,
      0,
    );
  b.box('brick', L, TOP - FL[0] - 0.4, 0.3, [0, (TOP + FL[0] - 0.4) / 2, -DEP + 0.15], BRICK, 0);
  for (let f = 0; f < 3; f++)
    for (let i = 0; i < N; i++) {
      const x = X0 + BAY * (i + 0.5);
      const y = FL[f] + 1.75;
      b.box('glassS', 2.1, 1.5, 0.08, [x, y, -DEP - 0.0], 0xffffff, 0);
      for (const q of [-1.07, 0, 1.07]) b.box('cast', 0.09, 1.66, 0.5, [x + q, y, -DEP - 0.18], CONC, 0);
      for (const q of [-0.8, 0.8]) b.box('cast', 2.24, 0.09, 0.5, [x, y + q, -DEP - 0.18], CONC, 0);
    }
  {
    const w = 5.4;
    const x = X0 - w / 2 - 0.25;
    const h = 14.4;
    const z = -3.6;
    const dp = 8.6;
    const zf = z + dp / 2;
    b.box('brick', w, h + 1.2, dp, [x, h / 2 - 0.6, z], BRICK, 0);
    b.box('cast', w + 0.24, 0.26, dp + 0.24, [x, h + 0.12, z], CONC, 0.03, 2);
    b.box('cast', w + 0.12, 0.8, dp + 0.12, [x, 0.1, z], CONC2, 0.03);
    b.box('spine', 1.5, 9.4, 0.06, [x + 1.0, 7.4, zf + 0.0], [1, 0.62, 0.3], 0);
    jali(x + 0.25, 1.5, 2.7, 9.4, zf + 0.05);
    for (const q of [0.12, 1.88]) b.box('cast', 0.16, 9.8, 0.36, [x + q, 7.4, zf + 0.04], CONC, 0.02);
    for (const q of [2.55, 12.25]) b.box('cast', 1.92, 0.16, 0.36, [x + 1.0, q, zf + 0.04], CONC, 0.02);
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 3; j++)
        b.box('brick', 0.52, 0.09, 0.07, [x - 2.0 + j * 0.72, 3 + i * 1.02, zf + 0.03], BRICK, 0);
    W.wall(...out(x - 2.0, zf - 0.8), ...out(x + 2.0, zf - 0.8), 1.0);
  }
  // roof: gravel, solar panels, a few vents
  b.box('cast', L + 0.2, 0.06, DEP, [0, TOP + 0.08, -DEP / 2 + 0.2], [0.62, 0.58, 0.52], 0);
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 12; i++) {
      const x = X0 + 3 + i * 2.1;
      const z = -3.2 - r * 2.7;
      b.push(x, TOP + 0.72, z, 0, 0.36);
      b.box('gloss', 2.0, 0.05, 1.7, [0, 0, 0], [0.006, 0.012, 0.035], 0.008);
      for (const q of [-0.5, 0, 0.5]) b.box('steel', 0.02, 0.056, 1.68, [q, 0, 0], 0x5b6670, 0);
      b.box('steel', 1.98, 0.056, 0.02, [0, 0, 0], 0x5b6670, 0);
      b.pop();
      b.box('steel', 0.05, 0.9, 0.05, [x, TOP + 0.5, z - 0.6], 0x8a8f94, 0);
    }
  for (const x of [12, 14.2, 16.2]) b.box('steel', 1.3, 1.0, 1.1, [x, TOP + 0.6, -7], 0xb6b9ba, 0.05, 2);

  // ================= entrance: canopy on slim steel, letters on its edge
  const EX = X0 + BAY * 6.5;
  const cw = 12.4;
  const cy = 4.35;
  const cz0 = 1.75;
  b.box('cast', cw, 0.16, cz0 + 0.3, [EX, cy, cz0 / 2 + 0.2], CONC, 0.03, 2);
  b.box('cast', cw + 0.0, 0.4, 0.16, [EX, cy + 0.02, cz0 + 0.38], CONC, 0.025, 2);
  for (const s of [-1, 1])
    b.box('cast', 0.16, 0.4, cz0 + 0.3, [EX + s * (cw / 2 - 0.08), cy + 0.02, cz0 / 2 + 0.24], CONC, 0.025, 2);
  b.box('planks', cw - 0.4, 0.05, cz0, [EX, cy - 0.1, cz0 / 2 + 0.2], WOOD, 0);
  for (let i = 0; i < 6; i++)
    b.add('lamp', cyl(0.11, 0.11, 0.03, 16, 0.006), [EX + (i - 2.5) * 1.9, cy - 0.15, 1.1], [1, 0.76, 0.48]);
  for (const s of [-1, 1])
    for (const q of [-0.18, 0.18]) {
      const x = EX + s * 4.9;
      b.add('steel', cyl(0.06, 0.06, cy - 0.12 - FL[0], 14, 0.01), [x + q, FL[0], 1.55], DARK);
    }
  b.add(
    'face',
    letters('IIIT KOTA', 1.55, 0.26, { weight: 800, bevel: 0.03, track: 6 }),
    [EX, cy + 0.42, cz0 + 0.24],
    [1, 0.965, 0.9],
  );
  for (let i = 0; i < 9; i++) b.box('steel', 0.05, 0.3, 0.05, [EX + (i - 4) * 1.12, cy + 0.28, cz0 + 0.24], DARK, 0);
  b.box('steel', 10.2, 0.06, 0.1, [EX, cy + 0.4, cz0 + 0.24], DARK, 0.01);
  // ---- wide steps with brick cheeks that double as planters
  const SX0 = -8.4;
  const SX1 = 13.8;
  const NS = 5;
  const TR = 0.46;
  const RS = 0.15;
  const sw = SX1 - SX0;
  const sx = (SX0 + SX1) / 2;
  const Z0 = 2.0;
  const stepY = (x, z) =>
    x > SX0 && x < SX1 && z < Z0 + NS * TR ? RS * Math.min(NS, NS - Math.floor((z - Z0) / TR)) : H(x, z);
  b.box('cast', sw, 1.6, Z0 + 0.1, [sx, FL[0] - 0.8, Z0 / 2], CONC2, 0.015);
  for (let i = 1; i <= NS; i++) {
    const y = RS * (NS - i + 1);
    for (let k = 0; k < 6; k++) {
      const v = 0.9 + R() * 0.2;
      b.box(
        'cast',
        sw / 6 - 0.012,
        y + 0.5,
        TR + 0.12,
        [SX0 + ((k + 0.5) * sw) / 6, (y - 0.5) / 2 - 0.001, Z0 + (i - 0.5) * TR - 0.03],
        STONE.map((q) => q * v),
        0.018,
        2,
      );
    }
  }
  for (const [x, w] of [
    [SX0 - 0.5, 1.0],
    [SX1 + 0.5, 1.0],
  ]) {
    b.box('brick', w, 1.75, 4.7, [x, 0.38, 2.3], BRICK, 0);
    b.box('cast', w + 0.12, 0.1, 4.82, [x, 1.29, 2.3], CONC, 0.02, 2);
    b.box('matte', w - 0.3, 0.06, 4.3, [x, 1.33, 2.3], [0.03, 0.018, 0.01], 0);
    W.wall(...out(x, 0.6), ...out(x, 4.2), 0.6);
  }
  W.wall(...out(X0, -0.4), ...out(SX0, -0.4), 0.9);
  W.wall(...out(SX0, 2.2), ...out(SX1, 2.2), 0.5);
  W.wall(...out(SX1, -0.4), ...out(X1, -0.4), 0.9);

  // ================= clock tower: two brick blades holding a lit glass spine, clock box and open belfry above
  const TX = 21.6;
  const TZ = 0.4;
  const tw = 3.5;
  const th = 18.2;
  b.push(TX, 0, TZ);
  b.box('cast', tw + 1.0, 1.2, tw + 1.0, [0, 0.0, 0], CONC2, 0.05, 2);
  for (const s of [-1, 1]) b.box('brick', 1.18, th, tw, [s * (tw / 2 - 0.59), th / 2, 0], BRICK, 0);
  b.box('spine', tw - 2.36, th - 1.4, tw - 0.7, [0, th / 2 + 0.6, 0], [1, 0.7, 0.4], 0);
  for (const f of [-1, 1]) {
    for (let i = 0; i < 13; i++)
      b.box('cast', tw - 2.3, 0.1, 0.36, [0, 2.6 + i * 1.18, f * (tw / 2 - 0.32)], CONC, 0.015);
    b.box('steel', 0.06, th - 1.6, 0.1, [0, th / 2 + 0.6, f * (tw / 2 - 0.3)], DARK, 0);
  }
  b.box('planksV', 1.06, 2.2, 0.1, [0, 1.65, tw / 2 - 0.25], WOOD, 0.01);
  for (const y of [6.2, 12.2])
    for (const s of [-1, 1]) b.box('cast', 1.24, 0.14, tw + 0.06, [s * (tw / 2 - 0.59), y, 0], CONC, 0.015);
  const cy0 = th + 0.15;
  const cb = 3.9;
  b.box('cast', cb + 0.35, 0.3, cb + 0.35, [0, cy0, 0], CONC, 0.04, 2);
  b.box('brick', cb - 0.3, cb - 0.3, cb - 0.3, [0, cy0 + cb / 2, 0], BRICK, 0);
  for (const a of [-1, 1])
    for (const c of [-1, 1])
      b.box('cast', 0.34, cb, 0.34, [a * (cb / 2 - 0.15), cy0 + cb / 2, c * (cb / 2 - 0.15)], CONC, 0.03, 2);
  b.box('cast', cb + 0.45, 0.32, cb + 0.45, [0, cy0 + cb + 0.1, 0], CONC, 0.04, 2);
  const CY = cy0 + cb / 2;
  const fr = 1.42;
  const FZ = cb / 2 - 0.14;
  for (let f = 0; f < 4; f++) {
    b.push(0, CY, 0, (f * Math.PI) / 2);
    b.add(
      'cast',
      turn(
        [
          [fr, 0],
          [fr + 0.24, 0],
          [fr + 0.24, 0.14],
          [fr + 0.16, 0.2],
          [fr + 0.02, 0.16],
          [fr, 0.02],
        ],
        44,
        { crease: 30 },
      ),
      [0, 0, FZ - 0.06, 0, Math.PI / 2],
      CONC,
    );
    b.add(
      'face',
      turn(
        [
          [fr + 0.02, 0],
          [0, 0.0],
        ],
        48,
      ),
      [0, 0, FZ + 0.02, 0, Math.PI / 2],
      [0.93, 0.9, 0.82],
    );
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const h = i % 15 === 0;
      const q = i % 5 === 0;
      const l = h ? 0.3 : q ? 0.2 : 0.07;
      const wd = h ? 0.095 : q ? 0.055 : 0.02;
      b.add(
        'steel',
        q ? new THREE.BoxGeometry(wd, l, 0.03) : new THREE.PlaneGeometry(wd, l).translate(0, 0, 0.015),
        [Math.sin(a) * (fr - 0.1 - l / 2), Math.cos(a) * (fr - 0.1 - l / 2), FZ + 0.02, 0, 0, -a],
        0x15171a,
      );
    }
    b.pop();
  }
  {
    const y = cy0 + cb + 0.26;
    for (const a of [-1, 1])
      for (const c of [-1, 1]) b.box('cast', 0.24, 2.5, 0.24, [a * 1.45, y + 1.25, c * 1.45], CONC, 0.03, 2);
    b.box('cast', 3.7, 0.18, 3.7, [0, y + 2.56, 0], CONC, 0.03, 2);
    b.box('metal', 3.86, 0.05, 3.86, [0, y + 2.68, 0], BRASS, 0.01);
    for (let i = 0; i < 4; i++) {
      b.push(0, y + 2.45, 0, (i * Math.PI) / 2);
      for (let k = 0; k < 7; k++) b.box('planksV', 0.05, 0.55, 0.16, [(k - 3) * 0.38, -0.2, 1.45], WOOD, 0.008);
      b.pop();
    }
    b.beam('steel', [-1.4, y + 2.1, 0], [1.4, y + 2.1, 0], 0.14, 0.14, DARK);
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.62, 0],
            [0.56, 0.1],
            [0.44, 0.3],
            [0.38, 0.62],
            [0.3, 0.82],
            [0.1, 0.9],
            [0.05, 1.02],
            [0, 1.02],
          ],
          4,
        ),
        32,
      ),
      [0, y + 1.05, 0],
      BRASS,
    );
    b.add('metal', ball(0.1, 12, 8), [0, y + 1.0, 0], BRASS);
    b.add('metal', cyl(0.035, 0.008, 2.6, 10, 0.003), [0, y + 2.65, 0], BRASS);
    W.halo(...tow(0, CY, 2.4), 3.2, [1, 0.78, 0.5], 0);
  }
  b.pop();
  W.light(...tow(EX - TX, 3.4, 4.2), 15, [1, 0.7, 0.4], 0.55);
  W.solid(...out(TX, TZ), 2.7);
  function tow(x, y, z) {
    const [a, c] = out(TX + x, TZ + z);
    return [a, y, c];
  }
  // link between building and tower
  b.box('brick', 2.2, 3.2, 0.3, [X1 + 1.0, 1.9, -1.2], BRICK, 0);
  b.box('cast', 2.4, 0.14, 0.5, [X1 + 1.0, 3.55, -1.2], CONC, 0.02);

  // ================= forecourt: stone bands in the cobbles, kerbs, benches, lamps, flags, bicycles, a notice board
  const band = (x0, z0, x1, z1, w, h, c = STONE) => {
    const l = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(l / 1.8));
    const a = Math.atan2(x1 - x0, z1 - z0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const x = lerp(x0, x1, t);
      const z = lerp(z0, z1, t);
      const k = 0.86 + R() * 0.24;
      if (Math.hypot(...out(x, z)) < 18.2) continue;
      b.add(
        'cast',
        chamfer(w, 0.3, l / n - 0.012, 0.012),
        [x, H(x, z) + h - 0.15, z, a],
        c.map((v) => v * k),
      );
    }
  };
  for (const x of [-5.4, -1.8, 1.8, 5.4, 9.0, 12.6]) band(x, 4.45, x, 14.4, 0.42, 0.045);
  for (const z of [7.6, 11.2]) band(-8.8, z, 14.2, z, 0.3, 0.04);
  band(-9.0, 4.5, -9.0, 14.8, 0.18, 0.13);
  band(14.4, 4.5, 14.4, 14.8, 0.18, 0.13);
  band(-9.0, 14.8, 5.4, 14.8, 0.18, 0.13);
  const bench = (x, z, a) => {
    b.push(x, H(x, z), z, a);
    for (const s of [-0.85, 0.85]) {
      b.box('cast', 0.14, 0.44, 0.52, [s, 0.21, 0], CONC, 0.02, 2);
      b.beam('steel', [s, 0.42, -0.24], [s, 0.86, -0.36], 0.05, 0.03, DARK, 0.006);
    }
    for (let i = 0; i < 5; i++) b.box('planks', 2.3, 0.04, 0.085, [0, 0.455, -0.2 + i * 0.105], WOOD, 0.012);
    for (let i = 0; i < 3; i++)
      b.box('planks', 2.3, 0.085, 0.032, [0, 0.6 + i * 0.12, -0.268 - i * 0.032, 0, -0.26], WOOD, 0.01);
    b.pop();
    W.solid(...out(x, z), 0.9);
  };
  bench(-10.6, 7.2, Math.PI / 2);
  bench(-10.6, 11.0, Math.PI / 2);
  bench(16.4, 4.9, 0);
  const post = (x, z) => {
    const y = H(x, z);
    b.add(
      'steel',
      turn(
        [
          [0.11, 0],
          [0.11, 0.05],
          [0.055, 0.09],
          [0.045, 3.5],
          [0, 3.5],
        ],
        14,
      ),
      [x, y, z],
      DARK,
    );
    b.add(
      'steel',
      turn(
        [
          [0.04, 0],
          [0.3, 0.05],
          [0.3, 0.09],
          [0.05, 0.16],
          [0, 0.16],
        ],
        24,
      ),
      [x, y + 3.62, z],
      DARK,
    );
    b.add('lamp', cyl(0.1, 0.1, 0.14, 16, 0.01), [x, y + 3.49, z], [1, 0.74, 0.44]);
    b.add('lamp', cyl(0.26, 0.26, 0.012, 24, 0.003), [x, y + 3.64, z], [1, 0.74, 0.44]);
    const [a, c] = out(x, z);
    W.lamp(a, y + 3.4, c, 10, 0.75);
    W.halo(a, y + 3.5, c, 0.9, [1, 0.72, 0.4], 0);
    W.solid(a, c, 0.35);
  };
  post(-9.9, 5.2);
  post(-9.9, 14.6);
  post(15.2, 4.2);
  post(-0.6, 15.6);
  {
    const [a, c] = out(EX, 5.4);
    W.lamp(a, 3.6, c, 15, 0.9);
    const [a2, c2] = out(-12, 1.5);
    W.lamp(a2, 3, c2, 10, 0.45);
    const [a3, c3] = out(TX - 1, 5);
    W.lamp(a3, 3, c3, 9, 0.5);
  }
  const flags = [
    [-7.6, 16.4, 13.4, 0xe08a1e],
    [-9.9, 17.0, 12.2, 0x14606a],
  ].map(([x, z, h, c]) => {
    const y = H(x, z);
    b.add(
      'cast',
      turn(
        [
          [0, -0.3],
          [0.62, -0.3],
          [0.62, 0.16],
          [0.56, 0.2],
          [0.3, 0.2],
          [0.3, 0.42],
          [0.25, 0.46],
          [0, 0.46],
        ],
        32,
      ),
      [x, y, z],
      CONC,
    );
    b.add('steel', cyl(0.085, 0.04, h, 14, 0.004), [x, y + 0.4, z], 0xd6d9da);
    b.add('metal', ball(0.085, 16, 12), [x, y + h + 0.45, z], BRASS);
    b.beam('steel', [x + 0.075, y + 1.3, z], [x + 0.05, y + h + 0.3, z], 0.008, 0.008, 0xb9b4a8, 0);
    b.box('metal', 0.03, 0.16, 0.03, [x + 0.08, y + 1.3, z], BRASS, 0.005);
    const f = flag(2.5, 1.6, c);
    f.position.set(x + 0.05, y + h - 0.4, z);
    f.rotation.y = -YAW + 0.25;
    G.add(f);
    W.solid(...out(x, z), 0.7);
    return f;
  });
  // notice board under a little roof
  {
    const x = 16.4;
    const z = 8.4;
    const ra = 0.3;
    const u = 1.28;
    b.push(x, H(x, z), z, ra);
    for (const s of [-1.45, 1.45]) b.box('planksV', 0.14, 2.62 * u, 0.14, [s * u, 1.16 * u, 0], WOOD, 0.012);
    b.box('planks', 2.95 * u, 1.62 * u, 0.07, [0, 1.52 * u, 0], WOOD, 0.01);
    for (const y of [0.72, 2.32]) b.box('planksV', 2.95 * u, 0.12, 0.13, [0, y * u, 0], WOOD, 0.012);
    for (const s of [-1, 1]) b.box('planks', 3.5 * u, 0.05, 0.72, [0, 2.64 * u, s * 0.31, 0, s * 0.38], WOOD, 0.008);
    b.box('metal', 3.5 * u, 0.03, 0.1, [0, 2.64 * u + 0.14, 0], 0x6a6f72, 0.01);
    b.pop();
    W.wall(...out(x - 1.8, z), ...out(x + 1.8, z), 0.3);
    const tex = canvasTex(1024, 544, (k, w, h) => {
      const Q = rand(8);
      k.fillStyle = '#7d5a35';
      k.fillRect(0, 0, w, h);
      for (let i = 0; i < 5000; i++) {
        k.fillStyle = `rgba(${Q() < 0.5 ? '40,22,8' : '210,165,110'},.25)`;
        k.fillRect(Q() * w, Q() * h, 3, 2);
      }
      const sheet = (x, y, sw, sh, c, t, a, lines = 7) => {
        k.save();
        k.translate(x + sw / 2, y + sh / 2);
        k.rotate(a);
        k.shadowColor = 'rgba(0,0,0,.45)';
        k.shadowBlur = 8;
        k.shadowOffsetY = 4;
        k.fillStyle = c;
        k.fillRect(-sw / 2, -sh / 2, sw, sh);
        k.shadowColor = 'transparent';
        k.fillStyle = '#1b1d22';
        k.font = `800 ${Math.min(34, (sw / t.length) * 1.45)}px ${FONT}`;
        k.textAlign = 'center';
        k.fillText(t, 0, -sh / 2 + 30);
        k.fillStyle = 'rgba(30,34,44,.55)';
        for (let i = 0; i < lines; i++)
          k.fillRect(-sw / 2 + 16, -sh / 2 + 58 + (i * (sh - 76)) / lines, (sw - 32) * (0.55 + Q() * 0.45), 5);
        k.fillStyle = ['#b3261e', '#1f5fa8', '#e0a11b'][(Q() * 3) | 0];
        k.beginPath();
        k.arc(0, -sh / 2 + 9, 7, 0, 7);
        k.fill();
        k.restore();
      };
      sheet(24, 232, 176, 286, '#f3efe4', 'TIME TABLE', -0.02, 9);
      sheet(216, 228, 158, 138, '#f6d873', 'LIBRARY', 0.03, 3);
      sheet(222, 390, 156, 126, '#f1c9b0', 'HOSTEL', -0.03, 3);
      sheet(394, 236, 172, 272, '#f3efe4', 'CHESS', 0.02, 0);
      k.save();
      k.translate(480, 384);
      k.rotate(0.02);
      for (let i = 0; i < 36; i++) {
        k.fillStyle = ((i % 6) + ((i / 6) | 0)) % 2 ? '#2a2c33' : '#d9d2c0';
        k.fillRect(-69 + (i % 6) * 23, -69 + ((i / 6) | 0) * 23, 23, 23);
      }
      k.restore();
      // the club has the big banner, made to be read from the passing car: name, what it does, and a search tree
      const line = (t, wt, x, y, wd) => {
        k.font = `${wt} 100px ${FONT}`;
        k.font = `${wt} ${(100 * wd) / k.measureText(t).width}px ${FONT}`;
        k.fillText(t, x, y);
      };
      k.shadowColor = 'rgba(0,0,0,.5)';
      k.shadowBlur = 10;
      k.shadowOffsetY = 5;
      k.fillStyle = '#0f4a52';
      k.fillRect(14, 14, 996, 190);
      k.fillRect(588, 190, 422, 338);
      k.shadowColor = 'transparent';
      k.fillRect(588, 180, 422, 30);
      k.fillStyle = '#f4a81c';
      k.fillRect(14, 14, 996, 12);
      k.fillRect(588, 516, 422, 12);
      k.textAlign = 'center';
      k.fillStyle = '#fff6e2';
      line('ALGORITHMUS', 800, 512, 118, 950);
      k.fillStyle = '#f4a81c';
      line('COMPETITIVE PROGRAMMING', 700, 799, 234, 388);
      {
        const N = [
          [799, 292],
          [700, 380],
          [898, 380],
          [648, 470],
          [752, 470],
          [846, 470],
          [950, 470],
        ];
        k.lineWidth = 11;
        for (let i = 1; i < 7; i++) {
          k.strokeStyle = i === 1 || i === 4 ? '#f4a81c' : 'rgba(255,246,226,.45)';
          k.beginPath();
          k.moveTo(...N[(i - 1) >> 1]);
          k.lineTo(...N[i]);
          k.stroke();
        }
        N.forEach((q, i) => {
          k.fillStyle = i === 0 || i === 1 || i === 4 ? '#f4a81c' : '#dfe6df';
          k.beginPath();
          k.arc(...q, 25, 0, 7);
          k.fill();
        });
      }
    });
    const m = panel(kit, 2.7 * u, 1.44 * u, tex, { rough: 0.8, retro: 0.25 });
    m.position.set(x + Math.sin(ra) * 0.045, H(x, z) + 1.52 * u, z + Math.cos(ra) * 0.045);
    m.rotation.y = ra;
    G.add(m);
  }
  // bicycles leaning in a rack
  const wheel = join([torus(0.335, 0.019, 22, 4)]);
  const rim = join([
    torus(0.312, 0.011, 24, 3),
    ...Array.from({ length: 12 }, (_, i) => {
      const q = new THREE.CylinderGeometry(0.0022, 0.0022, 0.31, 3, 1, true).translate(0, 0.155, 0).toNonIndexed();
      q.translate(0, 0, 0);
      q.rotateX(0.05 * (i % 2 ? 1 : -1));
      q.rotateZ((i / 12) * Math.PI * 2);
      return q;
    }),
    (() => {
      const q = cyl(0.022, 0.022, 0.09, 10, 0.004);
      q.rotateX(Math.PI / 2);
      q.translate(0, 0, -0.045);
      return q;
    })(),
  ]);
  const bike = (x, z, a, c, basket) => {
    const y = H(x, z);
    d.push(x, y + 0.352, z, a, 0, 0.0);
    d.push(0, -0.352, 0, 0, 0.09);
    d.push(0, 0.352, 0);
    const A = [-0.52, 0, 0];
    const B = [0.52, 0, 0];
    const bb = [-0.08, -0.06, 0];
    const seat = [-0.24, 0.52, 0];
    const hd = [0.36, 0.5, 0];
    const hl = [0.4, 0.36, 0];
    const t = (p, q, r, col = c, m = 'gloss') =>
      d.add(m, tube([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2], q], r, 2, 6), [0, 0, 0], col);
    for (const p of [A, B]) {
      d.add('matte', wheel, p, 0x141414);
      d.add('steel', rim, p, 0xb9bcc0);
      d.add('steel', torus(0.375, 0.012, 10, 3, 2.4), [p[0], p[1], p[2], 0, 0, p === A ? 0.7 : 0.35], 0x33363a);
    }
    t(bb, seat, 0.016);
    t(bb, hl, 0.019);
    t([-0.225, 0.47, 0], hd, 0.017);
    for (const s of [-0.045, 0.045]) {
      t([A[0], 0, s], [bb[0], bb[1], s * 0.6], 0.009);
      t([A[0], 0, s], [seat[0] + 0.02, 0.44, s * 0.3], 0.008);
      t([B[0], 0, s], [0.41, 0.33, s * 0.8], 0.01);
    }
    t([0.345, 0.56, 0], hl, 0.021);
    t([0.345, 0.56, 0], [0.33, 0.66, 0], 0.012, 0xc8cbce, 'metal');
    d.add(
      'metal',
      tube(
        [
          [0.2, 0.66, 0.27],
          [0.32, 0.68, 0.2],
          [0.35, 0.665, 0],
          [0.32, 0.68, -0.2],
          [0.2, 0.66, -0.27],
        ],
        0.011,
        16,
        7,
      ),
      [0, 0, 0],
      0xc8cbce,
    );
    for (const s of [-1, 1])
      d.add('matte', cyl(0.016, 0.016, 0.11, 8, 0.004), [0.255, 0.671, s * 0.235, 0.52 * -s, Math.PI / 2, 0], 0x1a1a1a);
    t(seat, [-0.262, 0.6, 0], 0.012, 0xc8cbce, 'metal');
    d.add(
      'matte',
      rbox(
        0.27,
        0.055,
        0.15,
        0.024,
        2,
        (v) => {
          v.z *= v.x > 0 ? 1 - v.x * 5.2 : 1.05;
          v.y += v.x * v.x * 0.5;
        },
        [4, 1, 2],
      ),
      [-0.26, 0.625, 0],
      0x2b1a10,
    );
    d.add('steel', torus(0.088, 0.008, 14, 3), [bb[0], bb[1], 0.05], 0x55595e);
    d.beam('steel', [bb[0], bb[1], 0.065], [bb[0] + 0.12, bb[1] - 0.11, 0.075], 0.018, 0.012, 0x9a9ea3, 0.003);
    d.beam('steel', [bb[0], bb[1], -0.065], [bb[0] - 0.12, bb[1] + 0.11, -0.075], 0.018, 0.012, 0x9a9ea3, 0.003);
    for (const [s, q] of [
      [1, 1],
      [-1, -1],
    ])
      d.box('matte', 0.09, 0.018, 0.07, [bb[0] + 0.12 * q, bb[1] - 0.11 * q, s * 0.115], 0x1a1a1a, 0.005);
    d.beam('steel', [A[0], 0.028, 0.05], [bb[0], bb[1] + 0.082, 0.05], 0.007, 0.007, 0x44474b, 0);
    d.beam('steel', [A[0], -0.028, 0.05], [bb[0], bb[1] - 0.082, 0.05], 0.007, 0.007, 0x44474b, 0);
    d.box('steel', 0.36, 0.012, 0.11, [-0.55, 0.4, 0], 0x33363a, 0.004);
    for (const s of [-0.05, 0.05]) d.beam('steel', [A[0], 0, s], [-0.66, 0.4, s], 0.008, 0.008, 0x33363a, 0);
    if (basket) {
      for (let i = 0; i < 4; i++) {
        const yy = 0.44 + i * 0.065;
        const q = 0.1 + i * 0.01;
        d.add(
          'steel',
          tube(
            [
              [0.5 - q, yy, -q * 1.3],
              [0.5 + q, yy, -q * 1.3],
              [0.5 + q, yy, q * 1.3],
              [0.5 - q, yy, q * 1.3],
            ],
            0.004,
            14,
            3,
            true,
          ),
          [0.04, 0, 0],
          0xb9bcc0,
        );
      }
      for (let i = 0; i < 12; i++) {
        const an = (i / 12) * 6.283;
        d.beam(
          'steel',
          [0.54 + Math.cos(an) * 0.09, 0.44, Math.sin(an) * 0.12],
          [0.54 + Math.cos(an) * 0.125, 0.636, Math.sin(an) * 0.165],
          0.004,
          0.004,
          0xb9bcc0,
          0,
        );
      }
    }
    d.pop();
    d.pop();
    d.pop();
  };
  {
    const bx = -13.8;
    const bz = 3.6;
    for (let i = 0; i < 6; i++) {
      const x = bx + i * 0.72;
      const y = H(x, bz);
      d.add(
        'steel',
        tube(
          [
            [x, y - 0.05, bz - 0.1],
            [x, y + 0.62, bz - 0.1],
            [x, y + 0.75, bz + 0.08],
            [x, y + 0.62, bz + 0.26],
            [x, y - 0.05, bz + 0.26],
          ],
          0.022,
          14,
          6,
        ),
        [0, 0, 0],
        0x8d9296,
      );
    }
    b.box('cast', 5.4, 0.1, 2.1, [bx + 1.8, H(bx + 1.8, bz) + 0.0, bz], STONE, 0.02);
    const cc = [0x0d3b4f, 0x7a1512, 0xd4c9a8, 0x17301c, 0xc77412];
    [0, 1, 2, 4, 5].forEach((i, k) =>
      bike(bx + i * 0.72 + 0.12, bz + 0.05 + (R() - 0.5) * 0.12, Math.PI / 2 + (R() - 0.5) * 0.08, cc[k], k % 2 === 0),
    );
    W.wall(...out(bx - 0.2, bz), ...out(bx + 4, bz), 0.9);
  }
  // bags, books, a bottle and glasses of tea left on the steps and the benches
  const bag = (x, y, z, a, c, c2, lean = -0.16) => {
    const cl = lin(c);
    const sh = (v) => (px, py) => {
      const f = 0.8 + 0.2 * Math.sin(py * 31 + px * 17) * Math.sin(px * 23 - py * 9);
      return cl.map((q) => q * v * f);
    };
    d.push(x, y, z, a, lean);
    d.add(
      'matte',
      rbox(
        0.31,
        0.45,
        0.17,
        0.045,
        1,
        (v) => {
          const t = v.y / 0.45 + 0.5;
          v.x *= 1.04 - 0.13 * t ** 3;
          v.z =
            (v.z + 0.085) * (1.1 - 0.34 * t * t) - 0.085 + 0.006 * Math.sin(v.y * 34 + v.x * 15) * Math.sin(v.x * 21);
        },
        [5, 6, 2],
      ),
      [0, 0.225, 0],
      sh(1),
    );
    d.add(
      'matte',
      rbox(
        0.235,
        0.2,
        0.06,
        0.018,
        1,
        (v) => {
          v.z += 0.012 * Math.cos(v.x * 12) * Math.cos(v.y * 14);
        },
        [3, 3, 1],
      ),
      [0, 0.135, 0.105, 0, -0.03],
      sh(0.72),
    );
    d.add(
      'steel',
      tube(
        [
          [-0.105, 0.215, 0.137],
          [0, 0.222, 0.139],
          [0.105, 0.215, 0.137],
        ],
        0.0035,
        10,
        5,
      ),
      [0, 0, 0],
      0x9a9da1,
    );
    d.box('steel', 0.006, 0.035, 0.004, [0.098, 0.197, 0.142], 0xc8cbce, 0.001);
    d.add(
      'matte',
      tube(
        [
          [-0.155, 0.05, 0.045],
          [-0.153, 0.3, 0.03],
          [-0.128, 0.41, 0.012],
          [-0.06, 0.447, 0.0],
          [0.06, 0.447, 0.0],
          [0.128, 0.41, 0.012],
          [0.153, 0.3, 0.03],
          [0.155, 0.05, 0.045],
        ],
        0.0055,
        20,
        3,
      ),
      [0, 0, 0],
      c2,
    );
    d.add(
      'matte',
      tube(
        [
          [-0.045, 0.44, -0.04],
          [-0.035, 0.5, -0.045],
          [0.035, 0.5, -0.045],
          [0.045, 0.44, -0.04],
        ],
        0.009,
        8,
        4,
      ),
      [0, 0, 0],
      c2,
    );
    for (const s of [-1, 1]) {
      d.add(
        'matte',
        tube(
          [
            [s * 0.06, 0.42, -0.08],
            [s * 0.1, 0.36, -0.15],
            [s * 0.125, 0.18, -0.145],
            [s * 0.13, 0.04, -0.08],
          ],
          0.016,
          8,
          5,
        ),
        [0, 0, 0],
        c2,
      );
      d.box('matte', 0.03, 0.14, 0.1, [s * 0.162, 0.1, -0.01], c2, 0.012);
    }
    d.pop();
  };
  const books = (x, y, z, a, list) => {
    let h = y;
    for (const [w, t, dp, c] of list) {
      d.push(x + (R() - 0.5) * 0.03, h, z, a + (R() - 0.5) * 0.5);
      d.box('matte', w, 0.006, dp, [0, 0.003, 0], c, 0.002);
      d.box('matte', w, 0.006, dp, [0, t - 0.003, 0], c, 0.002);
      d.box('matte', 0.008, t, dp, [-w / 2 + 0.002, t / 2, 0], c, 0.003);
      d.box('matte', w - 0.018, t - 0.012, dp - 0.016, [0.002, t / 2, 0], 0xe9e2cf, 0);
      d.pop();
      h += t;
    }
    return h;
  };
  const st = (r) => Z0 + (r + 0.5) * TR;
  const top = Z0 - 0.35;
  bag(-5.2, FL[0], top, 0.3, 0x1f3f66, 0x14263d);
  bag(1.4, FL[0], top - 0.1, -0.35, 0x74301f, 0x2e1510);
  bag(1.95, FL[0], top - 0.02, 0.2, 0x55602f, 0x2b3118);
  bag(10.6, FL[0], top, 0.1, 0x2c2e33, 0xc77412);
  bag(-10.75, H(-10.6, 7.9) + 0.475, 7.9, Math.PI / 2 + 0.2, 0x8a7440, 0x3a2c16, -0.2);
  bag(12.9, 0.0 + stepY(12.9, 4.8), 4.85, 0.6, 0x24584f, 0x122e2a);
  books(-4.5, FL[0], top + 0.05, 0.3, [
    [0.26, 0.045, 0.19, 0x7c1f1a],
    [0.25, 0.035, 0.18, 0x1e4a68],
    [0.22, 0.03, 0.16, 0xd8a631],
  ]);
  books(9.8, FL[0], top + 0.05, -0.4, [
    [0.27, 0.05, 0.2, 0x24533c],
    [0.24, 0.028, 0.17, 0xe4ddcc],
    [0.23, 0.04, 0.16, 0x7c1f1a],
    [0.2, 0.02, 0.15, 0x1e4a68],
  ]);
  books(-10.55, H(-10.6, 6.6) + 0.475, 6.6, 1.2, [
    [0.25, 0.04, 0.18, 0x3b2a5a],
    [0.24, 0.03, 0.17, 0xc65a1e],
  ]);
  {
    d.push(-4.05, FL[0], top + 0.02, 0.5);
    for (const s of [-1, 1])
      d.add(
        'matte',
        rbox(
          0.2,
          0.014,
          0.27,
          0.004,
          1,
          (v) => {
            v.y += Math.sin(((v.x * s + 0.1) / 0.2) * Math.PI) * 0.018 + 0.01;
          },
          [8, 1, 1],
        ),
        [s * 0.1, 0.006, 0],
        0xf1ecdd,
      );
    d.box('matte', 0.42, 0.006, 0.285, [0, 0.003, 0], 0x1e4a68, 0.002);
    d.pop();
    d.add(
      'gloss',
      turn(
        spline(
          [
            [0.034, 0],
            [0.036, 0.02],
            [0.036, 0.15],
            [0.034, 0.17],
            [0.018, 0.195],
            [0.018, 0.225],
            [0, 0.225],
          ],
          2,
        ),
        18,
      ),
      [2.35, FL[0], top],
      0x1f6f8a,
    );
    d.add('matte', cyl(0.021, 0.021, 0.028, 14, 0.004), [2.35, FL[0] + 0.215, top], 0x18191c);
    for (const [x, z] of [
      [-3.7, top - 0.1],
      [-3.55, top + 0.02],
      [10.15, top - 0.15],
    ]) {
      d.add(
        'gloss',
        turn(
          [
            [0.024, 0],
            [0.033, 0.075],
            [0, 0.075],
          ],
          14,
        ),
        [x, FL[0], z],
        [0.34, 0.13, 0.035],
      );
      d.add('metal', torus(0.033, 0.002, 18, 5), [x, FL[0] + 0.076, z, 0, Math.PI / 2], 0xffffff);
    }
  }
  // planting on the cheek walls: sheaves of narrow leaves
  {
    const leaf = [];
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4;
      const l = 0.45 + ((i * 37) % 10) * 0.032;
      const o = 0.1 + (i % 5) * 0.085;
      const g1 = new THREE.PlaneGeometry(0.034, l, 1, 3);
      g1.translate(0, l / 2, 0);
      bend(g1, (v) => {
        const t = v.y / l;
        v.x *= (1 - t * t) * (0.6 + t);
        v.z = o * t * t * 1.9;
        v.y = l * (t - 0.32 * o * 3 * t * t * t);
      });
      g1.deleteAttribute('uv');
      g1.rotateY(a);
      leaf.push(g1);
    }
    const gl = join(leaf);
    const M = [];
    const C = [];
    for (const x of [SX0 - 0.5, SX1 + 0.5])
      for (let i = 0; i < 46; i++) {
        M.push(mat4(x + (R() - 0.5) * 0.5, 1.33, 0.25 + R() * 4.1, R() * 6, 0, 0, 0.75 + R() * 0.6));
        const k = 0.6 + R() * 0.7;
        C.push([0.1 * k, 0.19 * k, 0.045 * k]);
      }
    for (let i = 0; i < 70; i++) {
      const x = X0 + 1.2 + R() * 7.4;
      const z = 0.75 + R() * 0.55;
      M.push(mat4(x, H(x, z) - 0.03, z, R() * 6, 0, 0, 0.8 + R() * 0.7));
      const k = 0.6 + R() * 0.7;
      C.push([0.1 * k, 0.19 * k, 0.045 * k]);
    }
    const m = instances(kit, gl, kit.surf('flat', 1, { rough: 0.7, side: THREE.DoubleSide }), M, C, { from: 0, to: 1 });
    D.add(m);
  }
  // bougainvillea climbing the stair block and hanging over the parapet
  {
    const lf = join(
      [[-1], [1]].map(([q]) => {
        const t = new THREE.BufferGeometry();
        t.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(
            [0, 0, 0, 0, 0.11, 0.012, q * 0.045, 0.05, 0.022, 0, 0.11, 0.012, 0, 0, 0, q * 0.045, 0.05, 0.022].slice(
              q > 0 ? 9 : 0,
              q > 0 ? 18 : 9,
            ),
            3,
          ),
        );
        t.computeVertexNormals();
        return t;
      }),
    );
    const M = [];
    const C = [];
    const sx0 = X0 - 5.65;
    const zf = 0.7;
    const put = (x, y, z, f, ny = 0) => {
      M.push(mat4(x, y, z, (R() - 0.5) * 2.2, -0.5 + R() * 1.6 + ny, R() * 6.28, 1.2 + R() * 1.3));
      const k = 0.55 + R() * 0.75;
      C.push(f ? [0.62 * k, 0.035 * k, 0.21 * k] : [0.085 * k, 0.17 * k, 0.035 * k]);
    };
    const runs = [];
    for (let v = 0; v < 11; v++) {
      let x = sx0 + 0.15 + R() * 1.9;
      let y = 0;
      let a = Math.PI / 2 + (R() - 0.5) * 0.5;
      const n = (70 + R() * 90) | 0;
      const pts = [];
      for (let i = 0; i < n; i++) {
        a += (R() - 0.5) * 0.55 + (Math.PI / 2 - a) * 0.1;
        x = clamp(x + Math.cos(a) * 0.085, sx0 + 0.05, sx0 + 3.1);
        y += Math.sin(a) * 0.085;
        pts.push([x, y, zf + 0.035]);
        const m = 2 + ((R() * 3) | 0);
        const w = 0.1 + 0.3 * Math.min(1, i / 40);
        for (let q = 0; q < m; q++)
          put(
            x + (R() - 0.5) * w * 1.6,
            y + (R() - 0.5) * w,
            zf + 0.03 + R() * 0.16 * (0.4 + w),
            R() < 0.12 + 0.55 * (i / n),
          );
      }
      runs.push(pts);
    }
    for (const pts of runs)
      b.add(
        'matte',
        tube(
          pts.filter((_, i) => i % 6 === 0),
          0.014,
          30,
          5,
        ),
        [0, 0, 0],
        0x3a2a1c,
      );
    for (let v = 0; v < 46; v++) {
      const x = X0 + 0.1 + (v < 32 ? R() * R() * 11 : 26 + R() * 4);
      const l = 0.4 + R() * R() * 2.4;
      for (let i = 0; i < 24; i++) {
        const t = i / 24;
        put(
          x + (R() - 0.5) * 0.45,
          TOP + 0.92 - t * l + (R() - 0.5) * 0.1,
          0.52 + Math.sin(t * 3) * 0.12 + R() * 0.12,
          R() < 0.35 + 0.35 * t,
          0.8,
        );
      }
    }
    D.add(instances(kit, lf, kit.surf('flat', 1, { rough: 0.75, side: THREE.DoubleSide }), M, C, { from: 0, to: 1 }));
  }
  // ---- the stone by the road
  {
    const x = -9.6;
    const z = 17.6;
    const y = W.ground(x, z);
    const q = b;
    const dx = x - C0[0];
    const dz = z - C0[1];
    b.push(dx * cs - dz * sn, y, dx * sn + dz * cs, 0.78 - YAW);
    q.box('cast', 3.7, 0.34, 1.5, [0, 0.05, 0], STONE, 0.03, 2);
    q.box('cast', 3.4, 0.16, 1.2, [0, 0.29, 0], CONC, 0.025, 2);
    q.add(
      'stone',
      rbox(
        3.1,
        1.5,
        0.62,
        0.035,
        1,
        (v) => {
          const t = v.y / 1.5 + 0.5;
          v.z *= 1 - 0.32 * t;
          v.x *= 1 - 0.035 * t;
        },
        [1, 2, 1],
      ),
      [0, 1.1, 0],
      [1.15, 1.02, 0.88],
    );
    q.box('cast', 3.22, 0.13, 0.62, [0, 1.9, 0], CONC, 0.025, 2);
    const til = 0.066;
    q.push(0, 1.08, 0.263, 0, -til);
    q.box('mpol', 2.76, 1.14, 0.035, [0, 0, 0], [0.045, 0.05, 0.06], 0.012, 2);
    for (const s of [-1, 1]) {
      q.box('gold', 2.62, 0.012, 0.012, [0, s * 0.5, 0.018], BRASS, 0.003);
      q.box('gold', 0.012, 1.01, 0.012, [s * 1.31, 0, 0.018], BRASS, 0.003);
    }
    const G1 = 0xe0ad58;
    q.add(
      'gold',
      sign('B.TECH COMPUTER SCIENCE', 0.164, { weight: 800, bevel: 0 }),
      [0, 0.235, 0.024, 0, 0, 0, 0.134],
      G1,
    );
    q.add('gold', sign('2022 - 2026', 0.119, { weight: 700, bevel: 0 }), [0, -0.085, 0.024, 0, 0, 0, 0.185], G1);
    q.add('gold', sign('CGPA 8.62', 0.119, { weight: 800, bevel: 0 }), [0, -0.385, 0.024, 0, 0, 0, 0.185], G1);
    q.pop();
    b.pop();
    W.solid(x, z, 1.7);
    W.lamp(x + 1.4, y + 1.8, z + 1.4, 6, 0.7);
  }
  for (const [x, z, s, k] of [
    [-23.5, 14, 0.5, 'bloom'],
    [-27.5, 2, 0.75, 'leafy'],
  ])
    W.tree(k, ...out(x, z), s, x, 0.5);

  const spine = lit(0x141c20, 0.85, { em: [1, 0.6, 0.28], rough: 0.06 });
  spine.onBeforeCompile = ((f) => (s) => {
    f(s);
    s.uniforms.uGlow = W.U.uGlow;
  })(spine.onBeforeCompile);
  const gold = lit(0xffffff, 0.55, { rough: 0.3, metal: 1 });
  gold.onBeforeCompile = ((f) => (s) => {
    f(s);
    s.uniforms.uGlow = W.U.uGlow;
  })(gold.onBeforeCompile);
  const face = lit(0xffffff, 1.1);
  face.onBeforeCompile = ((f) => (s) => {
    f(s);
    s.uniforms.uGlow = W.U.uGlow;
  })(face.onBeforeCompile);
  G.add(D);
  b.build(G, { mats: { brick, cast, spine, lamp: lampM, face, gold } });
  d.build(D, { to: 1, reflect: false });

  // ================= clock hands
  const hand = (l, w) =>
    ext(
      [
        [-w * 0.5, -l * 0.18],
        [w * 0.5, -l * 0.18],
        [w * 0.42, l * 0.72],
        [0, l],
        [-w * 0.42, l * 0.72],
      ],
      0.035,
      0.008,
    );
  const hands = [
    [hand(0.86, 0.13), FZ + 0.06],
    [hand(1.24, 0.085), FZ + 0.11],
  ].map(([q, z]) => {
    const m = instances(
      kit,
      q,
      'paint',
      Array.from({ length: 4 }, () => mat4(0, 0, 0)),
      Array.from({ length: 4 }, () => [0.02, 0.022, 0.028]),
      { from: 0, to: 1 },
    );
    m.userData.z = z;
    G.add(m);
    return m;
  });
  let shown = -1;
  const mA = new THREE.Matrix4();
  const mB = new THREE.Matrix4();
  const setClock = (h) => {
    shown = h;
    const an = [(-(h % 12) / 12) * Math.PI * 2, -(h % 1) * Math.PI * 2];
    hands.forEach((m, k) => {
      for (let f = 0; f < 4; f++) {
        mA.makeRotationY((f * Math.PI) / 2).setPosition(TX, CY, TZ);
        mB.makeRotationZ(an[k]).setPosition(0, 0, m.userData.z);
        m.setMatrixAt(f, mA.multiply(mB));
      }
      m.instanceMatrix.needsUpdate = true;
    });
  };
  setClock(W.hour);

  // ================= caps and paper
  // two thirds wait on the steps, the others on the lawn nearer to the road. None starts or flies in front of the name.
  const GR = 9;
  const CS = 0.54;
  const ey = shot.pos;
  const EY = V((ey[0] - C0[0]) * cs - (ey[2] - C0[1]) * sn, ey[1], (ey[0] - C0[0]) * sn + (ey[2] - C0[1]) * cs);
  const inB = (a, e) => [(a - C0[0]) * cs - (e - C0[1]) * sn, (a - C0[0]) * sn + (e - C0[1]) * cs];
  const q0 = new THREE.Quaternion();
  const qa = new THREE.Quaternion();
  const S1 = V();
  const vp = V();
  const vq = V();
  const M0 = new THREE.Matrix4();
  const caps = [];
  const put = (x, y, z, T, near) =>
    caps.push({
      p0: V(x, y, z),
      p1: V(),
      q0: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (R() - 0.5) * 0.5, 0)),
      q1: new THREE.Quaternion(),
      ax: V(),
      T0: T,
      T,
      t0: 0,
      sp: 2,
      near,
    });
  for (let i = 0; i < 48; i++) {
    const r = i % 4;
    const k = (i / 4) | 0;
    const x = k < 10 ? SX0 + 0.7 + k * 0.76 : SX1 - 1.4 + (k - 10) * 0.8;
    const z = Z0 + (r + 0.55) * TR;
    put(x + (R() - 0.5) * 0.12, stepY(x, z) + 0.005, z + (R() - 0.5) * 0.05, 3.85, false);
  }
  for (let i = 0; i < 24; i++) {
    const a = 0.56 - (i % 8) * 0.095 + R() * 0.04;
    const r = 19.4 + ((i / 8) | 0) * 1.5 + R() * 0.3;
    const [x, z] = inB(-Math.cos(a) * r, Math.sin(a) * r);
    put(x, H(x, z) + 0.12, z, 3.75, true);
  }
  const CN = caps.length;
  const BLACK = [0.018, 0.018, 0.022];
  const kinds = [
    [BLACK, 0xe2a21c],
    [lin(0xf0a010), 0x14181c],
    [BLACK, 0xf4efe2],
    [lin(0x14808a), 0xe2a21c],
  ].map(([a, t], k) => {
    const n = caps.filter((_, i) => i % 4 === k).length;
    const m = instances(
      kit,
      capGeo(a, t),
      'paint',
      Array.from({ length: n }, () => mat4(0, 0, 0)),
      null,
      { from: 0, to: 1 },
    );
    G.add(m);
    return m;
  });
  // would a cap hide the name from the reader? Looks along the line from the reading camera to the plane of the letters
  const flight = (c, u, o) => {
    o.lerpVectors(c.p0, c.p1, u);
    o.y = lerp(c.p0.y, c.p1.y, u) + (GR / 2) * c.T * c.T * u * (1 - u);
    return o;
  };
  const hides = (c) => {
    for (let i = 1; i < 20; i++) {
      flight(c, i / 20, vq);
      const k = (cz0 + 0.3 - EY.z) / (vq.z - EY.z);
      const x = EY.x + (vq.x - EY.x) * k;
      const y = EY.y + (vq.y - EY.y) * k;
      if (Math.abs(x - EX) < 5.9 && y > cy - 0.1 && y < cy + 2.6) return true;
    }
    return false;
  };
  // above an upright phone's card the sky is hidden by the direction sign: throw lower there
  const aim = () => {
    const low = tall();
    for (const c of caps) {
      let x;
      let z;
      let a;
      let e;
      let n = 0;
      do {
        x = c.near ? c.p0.x + (Math.random() - (low ? 0.1 : 0.4)) * 9 : lerp(-12, 13, Math.random());
        z = c.near ? c.p0.z + (Math.random() - 0.5) * 6 : lerp(4.7, 13, Math.random());
        [a, e] = out(x, z);
        c.p1.set(x, H(x, z), z);
        c.T = (c.T0 + (Math.random() - 0.5) * 0.9) * (low ? (c.near ? 0.74 : 0.8) : 1);
      } while (
        ++n < 150 &&
        (Math.hypot(a, e) < 18.6 ||
          Math.hypot(a + 9.6, e - 17.6) < 2.6 ||
          (x < SX0 + 0.3 && x > SX0 - 1.4 && z < 5.2) ||
          (x > SX1 - 0.3 && x < SX1 + 1.4 && z < 5.2) ||
          Math.abs(x + 10.6) < 1.3 ||
          hides(c))
      );
      const up = Math.random() < 0.62;
      c.p1.y += up ? 0.02 : 0.25;
      c.q1.setFromEuler(
        new THREE.Euler(
          up ? (Math.random() - 0.5) * 0.1 : Math.PI + (Math.random() - 0.5) * 0.12,
          Math.random() * 6.28,
          (Math.random() - 0.5) * 0.1,
          'YXZ',
        ),
      );
      c.t0 = 0.55 + Math.random() * 0.45;
      c.sp = (1 + Math.floor(Math.random() * 2)) * (Math.random() < 0.5 ? -1 : 1);
      c.ax.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.7, Math.random() - 0.5).normalize();
    }
  };
  // paper: shot up with the caps, slowed by the air, then it flutters down and is gone. kv is its drag, vt how fast it
  // sinks
  const PN = 260;
  const tint = [0xf0a010, 0x14808a, 0xf4efe2, 0xe2583e].map((c) => lin(c));
  const paper = instances(
    kit,
    new THREE.PlaneGeometry(1, 0.6),
    kit.surf('flat', 1, { rough: 0.8, side: THREE.DoubleSide }),
    Array.from({ length: PN }, () => mat4(0, -50, 0)),
    Array.from({ length: PN }, (_, i) => tint[i % 4]),
    { shadow: false },
  );
  const bits = Array.from({ length: PN }, () => ({
    p: V(),
    v: V(),
    ax: V(),
    sp: 0,
    t0: 0,
    vt: 1,
    s: 0.2,
    y: 0,
    ph: 0,
  }));
  const kv = 1.25;
  paper.visible = false;
  G.add(paper);
  const load = () => {
    bits.forEach((b, i) => {
      const c = caps[48 + (i % 24)];
      const far = i % 5 === 4 ? caps[i % 40] : c;
      b.p.copy(far.p0);
      b.p.y += 0.4;
      const a = Math.random() * 6.28;
      const w = 1.2 + Math.random() * 3.2;
      b.v.set(Math.cos(a) * w, 13 + Math.random() * 8, Math.sin(a) * w);
      b.ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      b.sp = 3 + Math.random() * 6;
      b.t0 = 0.6 + Math.random() * 0.5;
      b.vt = 1.1 + Math.random() * 0.9;
      b.s = 0.17 + Math.random() * 0.13;
      b.y = H(b.p.x, b.p.z) + 0.05;
      b.ph = Math.random() * 6.28;
    });
  };
  const pose = (t) => {
    let busy = false;
    for (let i = 0; i < CN; i++) {
      const c = caps[i];
      const u = (t - c.t0) / c.T;
      let s = seen ? 0.58 : CS;
      if (u < 0) {
        busy = true;
        vp.copy(c.p0);
        qa.copy(c.q0);
      } else if (u < 1) {
        busy = true;
        flight(c, u, vp);
        s = lerp(lerp(s, 0.92, clamp(u * 6)), 0.58, clamp(u * 5 - 4));
        q0.setFromAxisAngle(c.ax, u * c.sp * Math.PI * 2);
        qa.slerpQuaternions(c.q0, c.q1, u).multiply(q0);
      } else {
        s = 0.58;
        vp.copy(c.p1);
        qa.copy(c.q1);
        const v = (t - c.t0 - c.T) / 0.32;
        if (v < 1) {
          busy = true;
          vp.y += 0.16 * 4 * v * (1 - v);
          q0.setFromAxisAngle(c.ax, Math.sin(v * Math.PI) * 0.35);
          qa.multiply(q0);
        }
      }
      kinds[i % 4].setMatrixAt(i >> 2, M0.compose(vp, qa, S1.setScalar(s)));
    }
    for (const m of kinds) m.instanceMatrix.needsUpdate = true;
    paper.visible = t > 0.6 && t < 14;
    if (paper.visible) {
      for (let i = 0; i < PN; i++) {
        const b = bits[i];
        const a = t - b.t0;
        if (a < 0) {
          M0.makeScale(0, 0, 0);
          paper.setMatrixAt(i, M0);
          continue;
        }
        const e = (1 - Math.exp(-kv * a)) / kv;
        vp.copy(b.v).multiplyScalar(e).add(b.p);
        vp.y -= b.vt * (a - e);
        vp.x += (Math.sin(a * 2.1 + b.ph) * 0.35 * a) / (1 + a);
        vp.z += (Math.cos(a * 1.7 + b.ph) * 0.35 * a) / (1 + a);
        const lie = vp.y < b.y;
        if (lie) vp.y = b.y;
        q0.setFromAxisAngle(b.ax, lie ? b.ph : a * b.sp + b.ph);
        paper.setMatrixAt(i, M0.compose(vp, q0, S1.setScalar(b.s * clamp(14 - t))));
      }
      paper.instanceMatrix.needsUpdate = true;
      busy = true;
    }
    return busy;
  };
  let T = -1;
  let seen = false;
  aim();
  pose(-1);

  // ================= students: two on the steps, two on the forecourt, three on the lawn by the road
  const who = (x, z, a, o) => {
    const [u, v] = out(x, z);
    return { x: u, z: v, y: stepY(x, z) + (z > 4.4 ? 0.02 : 0), yaw: YAW + a, react: 1, eyes: 0.8, ...o };
  };
  // seat on the second step, feet two steps further down
  const onStep = (x, a, o) => ({
    ...who(x, Z0 + 2 * TR - 0.16, a, o),
    y: RS * (NS - 3),
    seat: RS * 2,
    solid: false,
    set: { feet: [1, -1].map((s) => [s * 0.13, 0, 0.7 + s * 0.02, s * 0.12]) },
  });
  const crowd = folk(W, g, [
    onStep(0.35, 0.22, { skin: 0x9a6844, top: 0x4c6a86, legs: 0x3c3a36, pose: 'sitTalk', look: [0.9, 0.2], react: 0 }),
    onStep(1.3, -0.1, {
      she: 1,
      skin: 0xa8744c,
      top: 0xb5533c,
      topDo: 'kurta',
      hem: 0.75,
      legs: 0xd8d2c4,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'sit',
      look: [-0.9, 0.1],
      react: 0,
      tall: 1.63,
    }),
    {
      x: -18.4,
      z: 10.6,
      at: [-4, 26],
      skin: 0x86543a,
      top: 0xd8d4ca,
      sleeve: 0.55,
      legs: 0x2c3a4c,
      pose: 'cheer',
      tall: 1.77,
      every: 13,
      duty: 0.28,
    },
    {
      x: -19.6,
      z: 10.9,
      at: [-6, 27],
      skin: 0x7a4a2e,
      top: 0x5a6b58,
      topDo: 'hoodie',
      legs: 0x2a3242,
      hairDo: 'curly',
      pose: 'cheer',
      pack: 0x8a3a2a,
      leg: -1,
      every: 17,
      duty: 0.2,
    },
    {
      x: -20.7,
      z: 9.9,
      at: [-8, 24],
      she: 1,
      skin: 0x9a6844,
      top: 0xd1a03c,
      topDo: 'kurta',
      legs: 0x3a2f4a,
      legsDo: 'slim',
      hairDo: 'plait',
      pose: 'cheer',
      tall: 1.61,
      every: 15,
      duty: 0.24,
    },
    who(0.2, 7.6, -0.9, {
      she: 1,
      skin: 0x8d5a3a,
      top: 0x7a4a5e,
      topDo: 'jacket',
      legs: 0x2a3242,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'talk',
      tall: 1.66,
      react: 0,
    }),
    who(-0.9, 8.2, 1.9, {
      skin: 0x9a6844,
      top: 0x33556b,
      sleeve: 0.55,
      legs: 0x6a5c48,
      pose: 'strap',
      pack: 0x2c3a2c,
      react: 0,
      tall: 1.74,
    }),
  ]);
  return {
    detail: D,
    detailRange: 120,
    visit(W, instant) {
      if (instant) {
        if (!seen) aim();
        T = -1;
        seen = true;
        pose(99);
        return;
      }
      crowd.cheer();
      if (T >= 0) return;
      if (seen)
        for (const c of caps) {
          c.p0.copy(c.p1);
          c.q0.copy(c.q1);
        }
      aim();
      load();
      T = 0;
      W.sound?.('crowd', ...tow(-14, 2, 4), 0.8);
    },
    tick(dt, W) {
      if (Math.abs(W.hour - shown) > 0.004) setClock(W.hour);
      if (T >= 0) {
        const o = T;
        T += dt;
        if (o < 0.6 && T >= 0.6) W.sound?.('whoosh', ...tow(-14, 2, 4), 0.6);
        if (!pose(T)) {
          T = -1;
          seen = true;
        }
      }
    },
  };
}
