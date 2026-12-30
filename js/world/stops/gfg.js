// GeeksforGeeks: a reading garden. An arch, walls and steps of giant weathered books round one great open volume whose
// pages turn in the breeze.
import * as THREE from 'three';
import { std, U } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  ext,
  turn,
  cyl,
  ball,
  torus,
  tube,
  bend,
  letters,
  canvasTex,
  mat4,
  instances,
  lin,
  FONT,
  MONO,
} from '../kit.js';
import { spline, lerp, clamp, smooth, rand, easeOut, easeBack, flag } from './lib.js';
import { folk } from '../people.js';

// a phone held upright needs the whole book above the card
const tall = () => innerWidth < innerHeight;
// a short phone, or one with browser bars: the card leaves only a strip, which needs a wider lens
const short = () => tall() && innerHeight < 700;
export const shot = {
  pos: [-2.9, 4.5, 14.0],
  hour: 13.6,
  get look() {
    return [0, short() ? 2.75 : tall() ? 3 : 3.25, -0.6];
  },
  get fov() {
    return short() ? 58 : tall() ? 49 : 47;
  },
};
export const plan = {
  clear: [[0, 0, 10.5, 2]],
  ground: [
    { x: 0, z: 0, r: 9.6, kind: 'lawn', soft: 1 },
    { x: 0, z: 2.0, r: 3.9, kind: 'cobble', soft: 0.7 },
    { x: 0, z: -5, r: 0, w: 1.9, h: 4.4, kind: 'cobble', soft: 0.6 },
    { x: 0, z: 6.6, r: 0, w: 1.6, h: 3.4, kind: 'cobble', soft: 0.6 },
  ],
};

const PW = 2.42;
const PH = 3.35;
const TH = 0.33;
const TILT = 0.76;
const BY = 2.1;
const BZ = 2.3; // one page, thickness of half the book, slope of the stand, middle of the book
const hp = (u) => TH * (1 - Math.exp(-7.5 * u)) * (1 - 0.24 * u) + 0.012; // how the paper swells beside the gutter
const HP = `float hp( float u ) { return ${TH.toFixed(3)} * ( 1. - exp( -7.5 * u ) ) * ( 1. - .24 * u ) + .012; }`;
const GOLD = [1.0, 0.62, 0.2];
const PAPER = 0.9;

// ---- materials made for this place
const PVO = [
  ['#include <common>', '#include <common>\nvarying vec3 vO, vOn;'],
  ['#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vOn = normal;'],
];
const PF = '#include <clipping_planes_pars_fragment>';
const MOSS = /* glsl */ `
  {
    float hgt = vWPos.y - uY0, ms;
    vec2 mq = abs( vOn.y ) > .7 ? vWPos.xz : abs( vOn.x ) > abs( vOn.z ) ? vWPos.zy : vWPos.xy;
    ms = textureLod( uNoise, mq * .37, 0. ).g * .6 + textureLod( uNoise, mq * 1.3, 0. ).g * .4;
    float k = smoothstep( .54, .84, ms + .34 * smoothstep( .8, .0, hgt ) + .05 * smoothstep( .5, 1., vOn.y ) - .10 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .055, .085, .018 ) * ( .6 + ms ), k * .62 );
    mossy = k;
  }
`;
/** Book cloth: tight weave, rubbed pale where hands and rain have been. */
const clothMat = (Y0) =>
  std(
    { vertexColors: true, roughness: 0.9 },
    {
      key: 'bookcloth',
      uniforms: { uY0: Y0 },
      vert: PVO,
      frag: [
        [PF, PF + '\nvarying vec3 vO, vOn; uniform float uY0; float mossy;'],
        [
          '#include <color_fragment>',
          /* glsl */ `
            #include <color_fragment>
            {
              vec3 a = abs( vOn );
              vec2 q = a.y > max( a.x, a.z ) ? vO.xz : a.x > a.z ? vO.zy : vO.xy, t = q * 70.;
              float w = length( fwidth( t ) ), k = clamp( 1.3 - w * 1.6, 0., 1. );
              vec2 i = floor( t ), f = fract( t ) - .5;
              float th = mod( i.x + i.y, 2. ) > .5 ? 1. - 3. * f.x * f.x : 1. - 3. * f.y * f.y;
              float n = textureLod( uNoise, q * .31 + a.xy, 0. ).r,
                  m = textureLod( uNoise, q * vec2( 1.3, 1.1 ), 0. ).g;
              diffuseColor.rgb *= mix( .86, .55 + .55 * th, k ) * ( .62 + .72 * n );
              float l = dot( diffuseColor.rgb, vec3( .3, .6, .1 ) );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( l * 1.5 + .05 ) * vec3( 1.05, 1., .88 ),
                  smoothstep( .56, .78, m * .7 + n * .4 ) * .45 );
            }
          ` + MOSS,
        ],
      ],
    },
  );
/** Leather: pebbled grain, darker in the hollows, dull shine. */
const leatherMat = (Y0) =>
  std(
    { vertexColors: true, roughness: 0.55 },
    {
      key: 'leather',
      uniforms: { uY0: Y0 },
      vert: PVO,
      frag: [
        [PF, PF + '\nvarying vec3 vO, vOn; uniform float uY0; float mossy; float lg; vec2 lq;'],
        [
          '#include <color_fragment>',
          /* glsl */ `
            #include <color_fragment>
            {
              vec3 a = abs( vOn );
              lq = a.y > max( a.x, a.z ) ? vO.xz : a.x > a.z ? vO.zy : vO.xy;
              lg = textureLod( uNoise, lq * 2.1, 0. ).b;
              float n = textureLod( uNoise, lq * .27 + 2., 0. ).r, m = textureLod( uNoise, lq * 1.1 + 5., 0. ).g;
              diffuseColor.rgb *= ( .62 + .75 * n ) * ( .8 + .3 * lg );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .32, .19, .10 ), smoothstep( .60, .78, m ) * .45 );
            }
          ` + MOSS,
        ],
        [
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = mix( roughness + ( .5 - lg ) * .25, .95, mossy );',
        ],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              float k = clamp( 1.3 - length( fwidth( lq ) ) * 50., 0., 1. ), e = .003;
              vec2 g = vec2( textureLod( uNoise, ( lq + vec2( e, 0. ) ) * 2.1, 0. ).b,
                  textureLod( uNoise, ( lq + vec2( 0., e ) ) * 2.1, 0. ).b ) - lg;
              normal = normalize( normal + vec3( g, 0. ) * k * .9 );
            }
          `,
        ],
      ],
    },
  );
/**
 * Edge of a page block. The colour attribute carries: r brightness, g metres across the leaves, b metres along them.
 */
const leavesMat = () =>
  std(
    { vertexColors: true, roughness: 0.88 },
    {
      key: 'leaves',
      frag: [
        [
          '#include <color_fragment>',
          /* glsl */ `
            {
              float y = vColor.g, x = vColor.b, w = fwidth( y );
              float wob = ( textureLod( uNoise, vec2( x * .06, y * .5 ), 0. ).r - .5 ) * .014;
              float a = textureLod( uNoise, vec2( x * .010 + .3, ( y + wob ) * 3.1 ), 0. ).a,
                  l1 = textureLod( uNoise, vec2( x * .05, ( y + wob ) * 5.3 ), 0. ).g;
              float f1 = abs( fract( ( y + wob ) * 46. ) - .5 ) * 2.,
                  f2 = abs( fract( ( y + wob * .6 ) * 150. ) - .5 ) * 2.;
              float k1 = clamp( 1.5 - w * 46. * 2.6, 0., 1. ), k2 = clamp( 1.4 - w * 150. * 2.2, 0., 1. );
              vec3 c = mix( vec3( .60, .47, .29 ), vec3( .80, .70, .52 ), l1 );
              c *= 1. - .42 * smoothstep( .62, 1., f1 ) * k1 * ( .5 + a );
              c *= 1. - .30 * smoothstep( .45, 1., f2 ) * k2;
              float st = textureLod( uNoise, vec2( x * .23, y * .4 + 3. ), 0. ).r;
              c = mix( c, vec3( .36, .24, .12 ), smoothstep( .56, .80, st ) * .5 );
              diffuseColor.rgb = c * vColor.r;
            }
          `,
        ],
      ],
    },
  );
const oakMat = () =>
  std(
    { vertexColors: true, roughness: 0.5 },
    {
      key: 'oak',
      vert: PVO,
      frag: [
        [PF, PF + '\nvarying vec3 vO, vOn;'],
        [
          '#include <color_fragment>',
          /* glsl */ `
            #include <color_fragment>
            {
              vec2 q = vec2( vO.x + vO.z * .8, vO.y );
              float n = textureLod( uNoise, q * vec2( .9, .07 ), 0. ).g,
                  m = textureLod( uNoise, q * vec2( 3.1, .16 ), 0. ).g, d = textureLod( uNoise, q * .2, 0. ).r;
              diffuseColor.rgb *= .45 + .75 * n + .35 * ( m - .5 ) + .35 * ( d - .5 );
            }
          `,
        ],
      ],
    },
  );
/** Paper with the light coming through it. */
const THIN = /* glsl */ `
  totalEmissiveRadiance += diffuseColor.rgb * ( uSunCol * .10
      * max( 0., -dot( inverseTransformDirection( normal, viewMatrix ), uSunDir ) )
      * sunShadow( vWPos, vec3( 0., 1., 0. ) ) + uGlow * uNight * .13 );
`;

/** Leaves turning over: instances share one bent sheet; iT = progress 0…1 from right to left, iS = seed. */
function turningPages(n, right, left) {
  const g = new THREE.InstancedBufferGeometry();
  const P = [];
  const I = [];
  const nx = 18;
  const nz = 6;
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      P.push(i / nx, 0, j / nz);
      if (i && j) {
        const a = (j - 1) * (nx + 1) + i - 1;
        const b = a + 1;
        const c = a + nx + 1;
        I.push(a, c, b, b, c, c + 1);
      }
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      P.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(I);
  const it = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
  it.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iT', it);
  g.instanceCount = n;
  const pre = /* glsl */ `
    #include <common>
    attribute vec2 iT;
    varying vec2 vPg;
    ${HP}
    vec3 pgN;
    vec3 leaf( vec3 p ) {
      float u = p.x, v = p.z, pr = clamp( iT.x, 0., 1. ), a = sin( pr * 3.14159 );
      pr = clamp( pr + ( v - .45 ) * .10 * a, 0., 1. );
      float k = -( 1.5 + .7 * iT.y ) * a * ( 1. - .35 * v ) + .22 * a * sin( uTime * 9. + iT.y * 20. + v * 3. ) + .001,
          f0 = 3.14159 * pr - k * .42, f = f0 + k * u;
      vec2 A = ${PW} * vec2( ( sin( f ) - sin( f0 ) ) / k, ( cos( f0 ) - cos( f ) ) / k );
      float s = pr < .5 ? 1. : -1.;
      vec2 B = vec2( s * u * ${PW}, hp( u ) );
      float w = smoothstep( 0., .13, pr ) * smoothstep( 1., .87, pr );
      vec2 q = mix( B, A + vec2( 0., .015 ), w );
      q.y = max( q.y, hp( min( 1., abs( q.x ) / ${PW} ) ) + .006 + .004 * iT.y );
      float dh = ( hp( min( 1., u + .02 ) ) - hp( u ) ) / ( .02 * ${PW} );
      vec2 nb = normalize( vec2( -dh * s, 1. ) ) * ( s ), na = vec2( -sin( f ), cos( f ) );
      pgN = normalize( vec3( mix( nb, na, w ), 0. ) );
      return vec3( q, ( v - .5 ) * ${PH} );
    }
  `;
  const m = new THREE.Mesh(
    g,
    std(
      { roughness: 0.86, side: THREE.DoubleSide },
      {
        key: 'turning',
        uniforms: { uR: { value: right }, uL: { value: left }, uGlow: U.uGlow },
        vert: [
          ['#include <common>', 'uniform float uTime;\n' + pre],
          [
            '#include <beginnormal_vertex>',
            /* glsl */ `
              vec3 lp = leaf( position );
              vec3 objectNormal = pgN;
              vPg = position.xz;
              if ( iT.x <= .0005 || iT.x >= .9995 ) lp = vec3( 0. );
            `,
          ],
          ['#include <begin_vertex>', 'vec3 transformed = lp;'],
        ],
        frag: [
          [PF, PF + '\nvarying vec2 vPg; uniform sampler2D uR, uL; uniform float uGlow;'],
          [
            '#include <map_fragment>',
            /* glsl */ `
              diffuseColor.rgb = gl_FrontFacing ? texture2D( uR, vec2( vPg.x, 1. - vPg.y ) ).rgb
                  : texture2D( uL, vec2( 1. - vPg.x, 1. - vPg.y ) ).rgb;
            `,
          ],
          ['#include <emissivemap_fragment>', THIN],
        ],
      },
    ),
  );
  m.frustumCulled = false;
  m.userData.t = it.array;
  m.userData.at = it;
  return m;
}

// ---- books
let kitB = null;
const worn = (g, c, k = 1.9) => {
  const N = g.attributes.normal;
  const r = typeof c === 'number' ? lin(c) : c;
  const e = r.map((v) => Math.min(0.75, v * k + 0.07));
  return (x, y, z, i) => {
    const a = Math.max(Math.abs(N.getX(i)), Math.abs(N.getY(i)), Math.abs(N.getZ(i)));
    return a < 0.9 ? e : r;
  };
};
const arcBand = (T, bulge, out, y0 = 0, th = 0.05) => {
  const o = [];
  const n = 9;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    o.push([-(Math.sqrt(1 - t * t * 0.92) * bulge + out), T / 2 + t * (T / 2 - y0)]);
  }
  for (let i = n; i >= 0; i--) {
    const t = (i / n) * 2 - 1;
    o.push([-(Math.sqrt(1 - t * t * 0.92) * bulge + out - th), T / 2 + t * (T / 2 - y0 - 0.01)]);
  }
  return o;
};
/** A closed book lying on its back cover: x along the spine, y up through the leaves, the spine faces +z. */
function book(
  b,
  at,
  { L = 2.4, D = 1.7, T = 0.5, mat = 'cloth', c = 0x274c43, title = '', label = null, bands = 4, size = 0 },
) {
  b.push(...at);
  const tb = 0.035 + T * 0.05;
  const bu = 0.05 + T * 0.13;
  const bd = rbox(L, tb, D, 0.016, 1);
  for (const y of [tb / 2, T - tb / 2]) b.add(mat, bd, [0, y, 0], worn(bd, c));
  const ov = 0.055;
  const pl = L - ov * 2;
  const pd = D - ov - 0.03;
  const pg = rbox(pl, T - tb * 2 + 0.006, pd, 0.012, 1);
  const k = (at[0] * 7.3 + at[1] * 3.1 + 40) % 5;
  b.add('leaves', pg, [0, T / 2, ov / 2 + 0.01], (x, y, z) => [
    1,
    y + T / 2 + k,
    (Math.abs(x) > pl / 2 - 0.02 ? z : x) + k,
  ]);
  const sp = ext(arcBand(T, bu, 0.0), L, 0.012, { crease: 50 });
  const rgb = typeof c === 'number' ? lin(c) : c;
  b.add(mat, sp, [0, 0, D / 2 - 0.012, Math.PI / 2], (x, y, z) =>
    Math.abs(z) > L / 2 - 0.02 || y < 0.03 || y > T - 0.03 ? rgb.map((v) => Math.min(0.7, v * 1.8 + 0.06)) : rgb,
  );
  const rib = ext(arcBand(T, bu, 0.022, 0.012), 0.055, 0.014, { crease: 50 });
  const xs = [];
  for (let i = 0; i < bands; i++) {
    const x = (i < bands / 2 ? -1 : 1) * (L * 0.44 - (i < bands / 2 ? i : bands - 1 - i) * L * 0.075);
    xs.push(x);
    b.add(
      mat,
      rib,
      [x, 0, D / 2 - 0.012, Math.PI / 2],
      rgb.map((v) => v * 0.8),
    );
    const ln = goldLine(T, bu, 0.016);
    for (const d of [-0.055, 0.055]) b.add('metal', ln, [x + d, 0, D / 2 - 0.01], GOLD);
  }
  if (title) {
    const wd = L * 0.5;
    const s0 = size || T * 0.42;
    let g = letters(title, s0, 0.022, { weight: 700, bevel: 0.004, track: 6, res: 70 });
    const f = Math.min(1, wd / g.userData.width);
    if (label)
      b.add(
        'leather',
        ext(arcBand(T, bu, 0.005, T * 0.1), Math.min(wd, g.userData.width * f) + 0.2, 0.004, { crease: 50 }),
        [0, 0, D / 2 - 0.011, Math.PI / 2],
        lin(label),
      );
    b.add('metal', g, [0, T / 2 - (s0 * f) / 2, D / 2 + bu - 0.012, 0, 0, 0, [f, f, 1]], GOLD);
  }
  b.pop();
}
/** Gold line across a spine: a thin strip lying on the curve. */
const goldLine = (T, bulge, w) => {
  const P = [];
  const N = [];
  const I = [];
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * 2 - 1;
    const q = Math.sqrt(1 - t * t * 0.92);
    const z = q * bulge + 0.004;
    const y = T / 2 + t * (T / 2 - 0.012);
    const dy = T / 2;
    const dz = (-0.92 * t * bulge) / q;
    const l = Math.hypot(dy, dz);
    for (const x of [-w / 2, w / 2]) {
      P.push(x, y, z);
      N.push(0, -dz / l, dy / l);
    }
    if (i) {
      const a = i * 2 - 2;
      I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
};
const COL = [0x23463f, 0x6d2420, 0x2b3a5c, 0x7a5a26, 0x4a2a3f, 0x35502c, 0x8a4526, 0x2f2a28, 0x5a6a68, 0x8c7a55];

export function build(W, g) {
  const kit = W.kit;
  const R = rand(11);
  const gy = W.ground(0, 0);
  const G = new THREE.Group();
  const b = new Builder(kit);
  const Y0 = { value: W.world(0, gy, 0).y };
  G.position.y = gy;
  g.add(G);
  b.push(0, gy, 0);
  kitB = kit;
  const H = (x, z) => W.ground(x, z) - gy - 0.03;
  // ---- the arch: two piers of stacked volumes, corbelled inwards, one great volume across, one opened like a roof
  const AZ = -5.1;
  const NB = 10;
  const tops = {};
  for (const s of [-1, 1]) {
    let y = Math.min(H(s * 3.8, AZ - 0.8), H(s * 3.8, AZ + 0.8)) - 0.02;
    const T =
      s < 0
        ? ['', 'GRAPHS', '', '', 'HEAPS', '', 'STRINGS', '', '', '']
        : ['', '', '', '', 'GREEDY', '', 'DYNAMIC PROGRAMMING', '', 'TREES', ''];
    for (let i = 0; i < NB; i++) {
      const t = (T[i] ? 0.66 : 0.56) - i * 0.008 + (R() - 0.5) * 0.12;
      const L = 2.85 - i * 0.015 + (R() - 0.5) * 0.24;
      const D = 2.0 - i * 0.015 + (R() - 0.5) * 0.18;
      const inn = smooth(NB - 4, NB - 0.6, i) * 0.62;
      book(b, [s * (3.88 - inn) + (R() - 0.5) * 0.1, y, AZ + (R() - 0.5) * 0.1, (R() - 0.5) * 0.15], {
        L,
        D,
        T: t,
        mat: i % 3 === 1 ? 'leather' : 'cloth',
        c: COL[(i * 3 + (s > 0 ? 5 : 0)) % 10],
        title: T[i],
        label: i % 2 ? null : 0x1c1512,
        bands: i % 3 ? 4 : 2,
        size: t * 0.46,
      });
      y += t + 0.004;
    }
    tops[s] = y;
    W.wall(s * 2.9, AZ, s * 5.0, AZ, 1.0);
  }
  const yl = Math.max(tops[-1], tops[1]);
  const dr = Math.atan2(tops[1] - tops[-1], 6.6);
  book(b, [0, (tops[-1] + tops[1]) / 2, AZ, 0.015, 0, dr], {
    L: 8.1,
    D: 2.25,
    T: 0.86,
    mat: 'leather',
    c: 0x4a1f17,
    title: 'SEGMENT TREES',
    bands: 6,
    size: 0.5,
  });
  {
    const y = yl + 0.86;
    const a = 0.6;
    const w = 1.75;
    const L = 3.5;
    b.push(0.35, y + Math.sin(a) * w + 0.02, AZ, -0.05);
    for (const s of [-1, 1]) {
      b.push(0, 0, 0, s > 0 ? 0 : Math.PI, a);
      const bd = rbox(L, 0.06, w, 0.016, 1);
      b.add('cloth', bd, [0, 0, w / 2], worn(bd, 0x2b3a5c));
      const pg = rbox(L - 0.14, 0.17, w - 0.1, 0.012, 1);
      b.add('leaves', pg, [0, -0.115, w / 2 - 0.02], (x, yy, z) => [1, yy + 1, Math.abs(x) > L / 2 - 0.1 ? z : x]);
      b.pop();
    }
    b.add(
      'cloth',
      turn(
        [
          [0.1, -L / 2],
          [0.1, L / 2],
        ],
        12,
        { arc: Math.PI, start: 0 },
      ),
      [0, -0.035, 0, 0, 0, Math.PI / 2],
      0x2b3a5c,
    );
    b.pop();
  }
  {
    const y = yl + 0.86;
    for (const [x, t, L, c, ln] of [
      [-3.45, 0.3, 1.35, 6, 0],
      [-3.12, 0.34, 1.55, 0, 0.02],
      [-2.7, 0.26, 1.25, 9, -0.2],
    ]) {
      b.push(x, y, AZ + 0.1, 0.03, 0, ln);
      book(b, [-t / 2, L / 2, 0, 0, 0, -Math.PI / 2], {
        L,
        D: 1.0,
        T: t,
        mat: c ? 'cloth' : 'leather',
        c: COL[c],
        bands: 4,
      });
      b.pop();
    }
  }
  // ---- standing volumes: two curved walls, spines towards the reader
  for (const s of [-1, 1]) {
    let a = 2.16;
    const r = 7.75;
    for (let i = 0; i < 11; i++) {
      const small = i > 7 ? 0.74 : 1;
      const t = 0.42 + R() * 0.38;
      const L = (2.6 + R() * 1.0) * small;
      const D = 1.35 + R() * 0.35;
      const da = (t + 0.03) / r;
      const th = s * (a - da / 2);
      a -= da;
      const x = Math.sin(th) * r;
      const z = Math.cos(th) * r;
      const y = Math.min(H(x - 0.5, z), H(x + 0.5, z), H(x, z + 0.5), H(x, z - 0.5)) - 0.02;
      b.push(x, y, z, th + Math.PI, 0, (R() - 0.5) * 0.03);
      book(b, [-t / 2, L / 2, 0, 0, 0, -Math.PI / 2], {
        L,
        D,
        T: t,
        mat: R() < 0.4 ? 'leather' : 'cloth',
        c: COL[Math.floor(R() * 10)],
        bands: R() < 0.6 ? 4 : 6,
      });
      b.pop();
      W.solid(x, z, 0.75);
    }
  }
  // ---- steps on the left, a table of books on the right
  const pile = (x, z, n, ry, L0 = 1.9, D0 = 1.35, cs = 0) => {
    let y = H(x, z) - 0.02;
    for (let i = 0; i < n; i++) {
      const t = 0.3 + R() * 0.12;
      book(b, [x + (R() - 0.5) * 0.08, y, z + (R() - 0.5) * 0.08, ry + (R() - 0.5) * 0.22], {
        L: L0 * (1 - i * 0.03),
        D: D0 * (1 - i * 0.02),
        T: t,
        mat: (i + cs) % 3 === 1 ? 'leather' : 'cloth',
        c: COL[(i * 3 + cs) % 10],
        bands: 4,
      });
      y += t;
    }
    W.solid(x, z, 0.95);
    return y;
  };
  const s1 = pile(-4.75, 4.55, 1, 0.75, 1.9, 1.35, 8);
  const s2 = pile(-5.55, 3.2, 2, 0.98, 1.95, 1.4, 6);
  const s3 = pile(-6.0, 1.75, 4, 1.2, 2.0, 1.4, 1);
  const sR = pile(4.65, 3.35, 3, -0.62, 2.15, 1.65, 4);
  void s2;
  void s3;
  // small human things: spectacles and a mug on the first step, a pencil, a satchel
  {
    b.push(-4.55, s1, 4.65, 0.6);
    for (const x of [-0.17, 0.17]) {
      b.add('metal', torus(0.135, 0.013, 30, 8), [x, 0.14, 0, 0, -0.12], GOLD);
      b.add(
        'metal',
        tube(
          [
            [x * 2.05 * 0.9, 0.16, 0],
            [x * 1.9, 0.15, -0.3],
            [x * 1.85, 0.04, -0.56],
          ],
          0.01,
          12,
          6,
        ),
        [0, 0, 0],
        GOLD,
      );
    }
    b.add(
      'metal',
      tube(
        [
          [-0.045, 0.17, 0],
          [0, 0.2, 0.01],
          [0.045, 0.17, 0],
        ],
        0.012,
        8,
        6,
      ),
      [0, 0, 0],
      GOLD,
    );
    b.pop();
    b.push(-5.25, s1, 4.15, 0.3);
    b.add(
      'gloss',
      turn(
        spline(
          [
            [0, 0],
            [0.13, 0],
            [0.155, 0.03],
            [0.16, 0.3],
            [0.168, 0.33],
            [0.15, 0.325],
            [0.145, 0.06],
            [0, 0.04],
          ],
          2,
        ),
        26,
      ),
      [0, 0, 0],
      [0.62, 0.56, 0.44],
    );
    b.add('gloss', torus(0.085, 0.022, 20, 8), [0.2, 0.17, 0], [0.62, 0.56, 0.44]);
    b.add(
      'gloss',
      turn(
        [
          [0.148, 0.27],
          [0, 0.27],
        ],
        20,
      ),
      [0, 0, 0],
      [0.16, 0.07, 0.02],
    );
    b.pop();
    b.push(3.4, H(3.4, 5.6) + 0.1, 5.6, 0.5, 0, Math.PI / 2);
    b.add('gloss', cyl(0.085, 0.085, 1.9, 6, 0.004), [0, 0, 0], [0.62, 0.3, 0.03]);
    b.add(
      'oak',
      turn(
        [
          [0.085, 0],
          [0.022, 0.26],
        ],
        12,
      ),
      [0, 1.9, 0],
      [1.1, 0.75, 0.42],
    );
    b.add(
      'matte',
      turn(
        [
          [0.022, 0.26],
          [0.002, 0.34],
        ],
        8,
      ),
      [0, 1.9, 0],
      0x1c1c1e,
    );
    b.add('metal', cyl(0.09, 0.09, 0.16, 16, 0.01), [0, -0.14, 0], GOLD);
    b.add('matte', cyl(0.084, 0.08, 0.15, 14, 0.03), [0, -0.28, 0], 0xb4574e);
    b.pop();
    b.push(-3.15, H(-3.15, 5.3), 5.3, 0.4, -0.16);
    const bag = bend(rbox(0.95, 0.72, 0.3, 0.09, 3, null, [4, 3, 2]), (v) => {
      v.z *= 1 + 0.5 * smooth(0.36, -0.36, v.y);
      v.x *= 1 - 0.1 * smooth(-0.3, 0.36, v.y);
    });
    b.add('leather', bag, [0, 0.36, 0], [0.42, 0.19, 0.08]);
    b.add(
      'leather',
      bend(rbox(0.9, 0.46, 0.05, 0.02, 1, null, [3, 4, 1]), (v) => {
        v.z += 0.05 * Math.cos(v.y * 5);
      }),
      [0, 0.5, 0.19, 0, -0.12],
      [0.36, 0.15, 0.06],
    );
    for (const x of [-0.24, 0.24]) {
      b.box('leather', 0.06, 0.34, 0.02, [x, 0.38, 0.25, 0, -0.14], [0.22, 0.09, 0.04], 0.006);
      b.box('metal', 0.09, 0.07, 0.02, [x, 0.3, 0.268], GOLD, 0.006);
    }
    b.add(
      'leather',
      tube(
        [
          [-0.42, 0.62, 0],
          [-0.55, 0.95, -0.05],
          [-0.1, 1.02, -0.12],
          [0.35, 0.9, -0.1],
          [0.42, 0.62, 0],
        ],
        0.022,
        26,
        6,
      ),
      [0, 0, 0],
      [0.22, 0.09, 0.04],
    );
    b.pop();
  }
  // ---- the stand: stepped octagon, fluted and carved shaft, a sloping desk on brackets
  const OAK = [0.62, 0.33, 0.15];
  const OAKD = [0.42, 0.21, 0.09];
  const KY = (BY - 0.46) / 2.06;
  for (const [r, y, h] of [
    [1.55, -0.08, 0.26],
    [1.3, 0.17, 0.16],
    [1.05, 0.32, 0.12],
  ])
    b.add(
      'oak',
      turn(
        [
          [0, y],
          [r, y],
          [r, y + h - 0.04],
          [r - 0.05, y + h],
          [0, y + h],
        ],
        8,
        { crease: 20 },
      ),
      [0, 0, BZ - 0.15, Math.PI / 8],
      OAK,
    );
  b.push(0, 0.42 * (1 - KY), 0, 0, 0, 0, [1, KY, 1]);
  b.add(
    'oak',
    bend(
      turn(
        spline(
          [
            [0.78, 0.42],
            [0.72, 0.52],
            [0.46, 0.66],
            [0.4, 0.82],
            [0.5, 1.02],
            [0.56, 1.22],
            [0.46, 1.48],
            [0.34, 1.66],
            [0.36, 1.76],
            [0.62, 1.92],
            [0.78, 2.02],
          ],
          5,
        ),
        96,
      ),
      (v) => {
        const a = Math.atan2(v.z, v.x);
        const k =
          1 + 0.055 * (Math.abs(Math.cos(a * 8)) ** 0.7 - 0.6) * smooth(0.6, 0.85, v.y) * smooth(1.72, 1.5, v.y);
        v.x *= k;
        v.z *= k;
      },
    ),
    [0, 0, BZ - 0.15],
    OAK,
  );
  {
    const lf = ext(
      spline(
        [
          [0, 0],
          [0.13, 0.1],
          [0.15, 0.27],
          [0.07, 0.42],
          [0, 0.52],
          [-0.07, 0.42],
          [-0.15, 0.27],
          [-0.13, 0.1],
          [0, 0],
        ],
        3,
      ).slice(0, -1),
      0.05,
      0.018,
      { crease: 50 },
    );
    const rib = ext(
      [
        [-0.012, 0.04],
        [0.012, 0.04],
        [0.004, 0.46],
        [-0.004, 0.46],
      ],
      0.03,
      0.006,
    );
    for (let i = 0; i < 10; i++) {
      b.push(0, 0, BZ - 0.15, (i / 10) * Math.PI * 2);
      b.add('oak', lf, [0, 0.56, 0.6, 0, -0.62], OAKD);
      b.add('oak', rib, [0, 0.565, 0.625, 0, -0.62], OAK);
      b.add('oak', lf, [0, 1.62, 0.36, 0, 0.62, 0, 0.85], OAKD);
      b.pop();
    }
    b.add('metal', torus(0.4, 0.035, 48, 8), [0, 1.7, BZ - 0.15, 0, Math.PI / 2], GOLD);
  }
  b.pop();
  // desk + open book share one sloping frame
  const D = new THREE.Group();
  D.position.set(0, BY, BZ);
  D.rotation.x = TILT;
  G.add(D);
  b.push(0, BY, BZ, 0, TILT);
  {
    const pn = rbox(PW * 2 + 0.75, 0.12, PH + 0.62, 0.03, 2);
    b.add('oak', pn, [0, -0.26, 0.02], OAK);
    for (const z of [-1, 1]) b.box('oak', PW * 2 + 0.95, 0.2, 0.13, [0, -0.25, z * (PH / 2 + 0.33)], OAKD, 0.035, 2);
    for (const x of [-1, 1]) {
      b.box('oak', 0.13, 0.2, PH + 0.62, [x * (PW + 0.4), -0.25, 0.02], OAKD, 0.035, 2);
    }
    b.box('oak', PW * 2 + 0.5, 0.4, 0.12, [0, -0.02, PH / 2 + 0.24], OAK, 0.035, 2);
    for (let i = 0; i < 21; i++)
      b.add('oak', ball(0.055, 10, 7), [(i - 10) * 0.27, -0.02, PH / 2 + 0.3, 0, 0, 0, [1, 1.7, 0.6]], OAKD);
    for (const x of [-1.5, 1.5])
      for (const z of [-0.55, 0.75]) b.box('oak', 0.13, 0.26, 1.0, [x, -0.42, z], OAKD, 0.02);
    // boards, brass corners, page blocks
    for (const s of [-1, 1]) {
      const bd = rbox(PW + 0.18, 0.075, PH + 0.24, 0.022, 1);
      b.add('leather', bd, [s * (PW / 2 + 0.1), -0.045, 0], worn(bd, 0x5a2015, 1.6));
      for (const z of [-1, 1]) {
        const cn = ext(
          [
            [0, 0],
            [0.42, 0],
            [0.36, 0.08],
            [0.2, 0.16],
            [0.16, 0.2],
            [0.08, 0.36],
            [0, 0.42],
          ],
          0.1,
          0.012,
          { crease: 40 },
        );
        b.push(s * (PW + 0.2), -0.045, z * (PH / 2 + 0.13), 0, Math.PI / 2, 0, [-s, -z, 1]);
        b.add('metal', cn, [0, 0, 0], GOLD);
        b.pop();
      }
    }
    b.add(
      'leather',
      turn(
        [
          [0.15, -PH / 2 - 0.12],
          [0.15, PH / 2 + 0.12],
        ],
        12,
        { arc: Math.PI },
      ),
      [0, -0.06, 0, 0, -Math.PI / 2, 0],
      lin(0x3c150e),
    );
    b.pop();
  }
  for (const s of [-1, 1])
    b.beam('oak', [s * 0.4, 1.3, BZ - 0.25], [s * 1.3, BY - 0.06, BZ - 0.5], 0.13, 0.17, OAKD, 0.03);
  W.solid(0, BZ, 1.9);
  // ---- the paper itself
  const ink = '#3a2a1c';
  const page = (k, w, h, q) => {
    k.fillStyle = '#efe3c6';
    k.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const x = q() * w;
      const y = q() * h;
      const r = 40 + q() * 190;
      const gr = k.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(176,132,66,${0.03 + q() * 0.06})`);
      gr.addColorStop(1, 'rgba(176,132,66,0)');
      k.fillStyle = gr;
      k.fillRect(0, 0, w, h);
    }
    k.strokeStyle = 'rgba(120,76,36,.45)';
    k.lineWidth = 3;
    k.strokeRect(46, 46, w - 92, h - 92);
    k.lineWidth = 1.5;
    k.strokeRect(56, 56, w - 112, h - 112);
  };
  const hand = (k, q, pts, lw, c = ink) => {
    k.strokeStyle = c;
    k.lineCap = k.lineJoin = 'round';
    for (let p = 0; p < 2; p++) {
      k.lineWidth = lw * (p ? 0.55 : 1);
      k.beginPath();
      pts.forEach(([x, y], i) => {
        const X = x + (q() - 0.5) * lw * 0.9;
        const Y = y + (q() - 0.5) * lw * 0.9;
        i ? k.lineTo(X, Y) : k.moveTo(X, Y);
      });
      k.stroke();
    }
  };
  const left = canvasTex(768, 1024, (k, w, h) => {
    const q = rand(21);
    page(k, w, h, q);
    k.textAlign = 'center';
    k.fillStyle = ink;
    k.font = `800 84px ${FONT}`;
    k.fillText('GeeksforGeeks', w / 2, 142, w - 150);
    hand(
      k,
      q,
      [
        [150, 200],
        [300, 204],
        [450, 199],
        [618, 203],
      ],
      5,
      '#8a3a22',
    );
    const N = [
      [384, 300],
      [234, 440],
      [534, 440],
      [150, 590],
      [312, 590],
      [458, 590],
      [616, 590],
      [100, 730],
      [204, 730],
      [560, 730],
      [670, 730],
    ];
    const E = [
      [0, 1],
      [0, 2],
      [1, 3],
      [1, 4],
      [2, 5],
      [2, 6],
      [3, 7],
      [3, 8],
      [6, 9],
      [6, 10],
    ];
    for (const [a, c] of E) {
      const A = N[a];
      const B = N[c];
      const pts = [];
      for (let i = 0; i <= 6; i++) pts.push([lerp(A[0], B[0], i / 6) + Math.sin(i) * 3, lerp(A[1], B[1], i / 6)]);
      hand(k, q, pts, 7);
    }
    N.forEach(([x, y], i) => {
      const r = i ? 39 : 47;
      const pt = [];
      for (let j = 0; j <= 22; j++) {
        const a = (j / 21) * Math.PI * 2 - 1;
        pt.push([x + Math.cos(a) * r * (1 + j * 0.002), y + Math.sin(a) * r]);
      }
      k.fillStyle = ['#c9d6a4', '#e8c27a', '#dfa184'][i % 3];
      k.beginPath();
      k.arc(x, y, r, 0, 7);
      k.fill();
      hand(k, q, pt, 6);
    });
    k.fillStyle = ink;
    k.font = `800 96px ${FONT}`;
    k.fillText('350+', w / 2, 860);
    k.font = `600 42px ${FONT}`;
    k.fillText('problems solved', w / 2, 930);
  });
  const stampAt = [0.5, 0.3];
  let inked = false;
  const right = canvasTex(768, 1024, (k, w, h) => {
    const q = rand(22);
    page(k, w, h, q);
    k.textAlign = 'center';
    k.fillStyle = ink;
    k.font = `700 56px ${FONT}`;
    k.fillText('PEAK RATING', w / 2, 132);
    k.setLineDash([14, 12]);
    k.strokeStyle = 'rgba(120,76,36,.55)';
    k.lineWidth = 4;
    k.strokeRect(w * 0.5 - 250, h * 0.3 - 104, 500, 208);
    k.setLineDash([]);
    k.textAlign = 'left';
    k.font = `600 32px ${MONO}`;
    const cd = ['walk(node):', '  if node is none: return', '  walk(node.left)', '  visit(node)', '  walk(node.right)'];
    cd.forEach((s, i) => {
      k.fillStyle = i ? ink : '#8a3a22';
      k.fillText(s, 112, 506 + i * 58);
    });
    hand(
      k,
      q,
      [
        [88, 484],
        [84, 560],
        [87, 640],
        [85, 756],
      ],
      4,
      '#8a3a22',
    );
    k.textAlign = 'center';
    k.fillStyle = ink;
    k.font = `800 78px ${FONT}`;
    k.fillText('RANK 58', w / 2, 862);
    k.font = `600 40px ${FONT}`;
    k.fillText('at IIIT Kota', w / 2, 928);
    if (inked) {
      k.save();
      k.translate(w * stampAt[0], h * stampAt[1]);
      k.rotate(-0.07);
      const c2 = document.createElement('canvas');
      c2.width = 520;
      c2.height = 250;
      const t = c2.getContext('2d');
      t.strokeStyle = t.fillStyle = '#a5231a';
      t.lineWidth = 13;
      t.beginPath();
      t.roundRect(14, 14, 492, 222, 26);
      t.stroke();
      t.lineWidth = 4;
      t.beginPath();
      t.roundRect(33, 33, 454, 184, 16);
      t.stroke();
      t.textAlign = 'center';
      t.textBaseline = 'middle';
      t.font = `800 188px ${FONT}`;
      t.fillText('1833', 260, 136);
      t.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 1500; i++) {
        t.globalAlpha = q() * 0.7;
        t.beginPath();
        t.arc(q() * 520, q() * 250, q() ** 4 * 5 + 0.6, 0, 7);
        t.fill();
      }
      k.globalAlpha = 0.92;
      k.globalCompositeOperation = 'multiply';
      k.drawImage(c2, -260, -125);
      k.restore();
    }
  });
  const paper = (map) =>
    std(
      { map, roughness: 0.86 },
      {
        key: 'paper',
        uniforms: { uGlow: U.uGlow },
        frag: [
          [PF, PF + '\nuniform float uGlow;'],
          ['#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uGlow * uNight * .13;'],
        ],
      },
    );
  const top = (s, map) => {
    const P = [];
    const uv = [];
    const I = [];
    const nx = 26;
    for (let i = 0; i <= nx; i++) {
      const u = (i / nx) ** 1.5;
      for (const v of [0, 1]) {
        P.push(s * u * PW, hp(u), (v - 0.5) * PH);
        uv.push(s > 0 ? u : 1 - u, 1 - v);
      }
      if (i) {
        const a = (i - 1) * 2;
        s > 0 ? I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) : I.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    q.setIndex(I);
    q.computeVertexNormals();
    const m = new THREE.Mesh(q, paper(map));
    D.add(m);
    W.shadows.add(m, { from: 0, to: 1 });
    return m;
  };
  top(-1, left);
  top(1, right);
  {
    const P = [];
    const C = [];
    const N = [];
    const I = [];
    const quad = (p, c, n) => {
      const k = P.length / 3;
      p.forEach((q, i) => {
        P.push(...q);
        C.push(...c[i]);
        N.push(...n);
      });
      I.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    for (const s of [-1, 1]) {
      for (const e of [-1, 1]) {
        const n = 20;
        for (let i = 0; i < n; i++) {
          const u0 = (i / n) ** 1.5;
          const u1 = ((i + 1) / n) ** 1.5;
          const z = (e * PH) / 2;
          const A = [s * u0 * PW, 0, z];
          const B = [s * u1 * PW, 0, z];
          const C1 = [s * u1 * PW, hp(u1), z];
          const D1 = [s * u0 * PW, hp(u0), z];
          const f = s * e > 0;
          quad(
            f ? [A, B, C1, D1] : [B, A, D1, C1],
            f
              ? [
                  [1, 0, u0 * PW],
                  [1, 0, u1 * PW],
                  [1, TH, u1 * PW],
                  [1, TH, u0 * PW],
                ]
              : [
                  [1, 0, u1 * PW],
                  [1, 0, u0 * PW],
                  [1, TH, u0 * PW],
                  [1, TH, u1 * PW],
                ],
            [0, 0, e],
          );
        }
      }
      const x = s * PW;
      const h = hp(1);
      quad(
        s > 0
          ? [
              [x, 0, PH / 2],
              [x, 0, -PH / 2],
              [x, h, -PH / 2],
              [x, h, PH / 2],
            ]
          : [
              [x, 0, -PH / 2],
              [x, 0, PH / 2],
              [x, h, PH / 2],
              [x, h, -PH / 2],
            ],
        [
          [1, 0, 0],
          [1, 0, PH],
          [1, TH, PH],
          [1, TH, 0],
        ],
        [s, 0, 0],
      );
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    q.setIndex(I);
    b.push(0, BY, BZ, 0, TILT);
    b.add('leaves', q, [0, 0, 0], (x, y, z, i) => [C[i * 3], C[i * 3 + 1], C[i * 3 + 2]]);
    b.pop();
  }
  const NP = 18;
  const turning = turningPages(NP, right, left);
  for (let i = 0; i < NP; i++) turning.userData.t[i * 2 + 1] = R();
  D.add(turning);
  // ribbons
  const rib = (x, y, z, w, l, c, ry) => {
    const f = flag(l, w, c);
    const q = new THREE.Group();
    q.position.set(x, y, z);
    q.rotation.set(0, ry, 0);
    f.rotation.z = -Math.PI / 2;
    q.add(f);
    G.add(q);
  };
  rib(0.02, BY - (Math.sin(TILT) * PH) / 2 + 0.05, BZ + (Math.cos(TILT) * PH) / 2 + 0.42, 0.14, 1.05, 0xa82a20, 0);
  // ---- reading lamps: slim brass necks bending over the desk
  for (const s of [-1, 1]) {
    b.add(
      'metal',
      tube(
        [
          [s * 3.05, 0.0, BZ - 2.2],
          [s * 3.05, 2.2, BZ - 2.35],
          [s * 2.95, 3.75, BZ - 2.25],
          [s * 2.45, 4.25, BZ - 1.85],
          [s * 1.98, 4.02, BZ - 1.55],
        ],
        0.045,
        40,
        8,
      ),
      [0, 0, 0],
      GOLD,
    );
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.42, 0],
            [0.4, 0.03],
            [0.2, 0.1],
            [0.14, 0.16],
            [0, 0.18],
          ].reverse(),
          3,
        ).reverse(),
        26,
      ),
      [s * 3.05, -0.02, BZ - 2.2],
      GOLD,
    );
    b.push(s * 1.95, 3.98, BZ - 1.52, 0, -0.45, s * 0.3);
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.36, -0.26],
            [0.33, -0.1],
            [0.16, 0.06],
            [0.06, 0.12],
            [0.05, 0.2],
          ],
          4,
        ),
        28,
      ),
      [0, 0, 0],
      GOLD,
    );
    b.add(
      'matte',
      turn(
        spline(
          [
            [0.345, -0.26],
            [0.315, -0.1],
            [0.15, 0.045],
            [0, 0.05],
          ],
          4,
        ).reverse(),
        28,
      ),
      [0, 0, 0],
      [0.8, 0.74, 0.62],
    );
    b.add('lamp', ball(0.1, 14, 10), [0, -0.08, 0], [1, 0.74, 0.42]);
    b.pop();
    W.halo(s * 1.93, gy + 3.88, BZ - 1.45, 0.9, [1, 0.7, 0.36], 0);
    W.lamp(s * 2.4, gy + 4.2, BZ + 0.4, 10, 0.55, [1, 0.72, 0.4]);
    W.solid(s * 3.05, BZ - 2.2, 0.3);
  }
  for (const s of [-1, 1]) {
    W.lamp(s * 3.2, gy + 2.8, -2.4, 10, 1.0, [1, 0.66, 0.34]);
    W.lamp(s * 5.2, gy + 2.2, -0.4, 8, 0.8, [1, 0.66, 0.34]);
  }
  // ---- the rubber stamp waits on its pile
  const st = new THREE.Group();
  {
    const q = new Builder(kit);
    q.add(
      'oak',
      turn(
        spline(
          [
            [0.24, 0.3],
            [0.2, 0.36],
            [0.1, 0.46],
            [0.085, 0.58],
            [0.15, 0.72],
            [0.19, 0.86],
            [0.15, 0.99],
            [0, 1.04],
          ],
          5,
        ),
        30,
      ),
      [0, 0, 0],
      [0.5, 0.17, 0.08],
    );
    q.box('oak', 1.62, 0.22, 0.8, [0, 0.2, 0], [0.62, 0.33, 0.15], 0.03, 2);
    q.add('metal', torus(0.215, 0.026, 28, 8), [0, 0.32, 0, 0, Math.PI / 2], GOLD);
    q.box('metal', 1.66, 0.045, 0.84, [0, 0.105, 0], GOLD, 0.012);
    q.box('leather', 1.58, 0.085, 0.76, [0, 0.043, 0], [0.3, 0.035, 0.022], 0.015);
    q.build(st, { from: 0, to: 1, reflect: false, mats: { oak: oakMat(), leather: leatherMat(Y0) } });
  }
  G.add(st);
  b.pop();
  // ---- ivy over the left pier and the walls, daisies are the meadow's own
  {
    const M = [];
    const C = [];
    const sh = new THREE.Shape();
    [
      [0, 0],
      [0.3, 0.02],
      [0.46, 0.22],
      [0.28, 0.38],
      [0.3, 0.62],
      [0.12, 0.62],
      [0, 1.0],
      [-0.12, 0.62],
      [-0.3, 0.62],
      [-0.28, 0.38],
      [-0.46, 0.22],
      [-0.3, 0.02],
    ].forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    const lg = new THREE.ShapeGeometry(sh);
    lg.scale(0.17, 0.17, 0.17);
    {
      const p = lg.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, -Math.abs(p.getX(i)) * 0.35 - p.getY(i) ** 2 * 1.4);
    }
    lg.computeVertexNormals();
    lg.deleteAttribute('uv');
    const vine = (p, n, sp, yaw) => {
      const cv = new THREE.CatmullRomCurve3(p.map((q) => V(...q)));
      const o = V();
      for (let i = 0; i < n; i++) {
        const t = R() ** 0.8;
        cv.getPoint(t, o);
        const w = sp * (1.15 - t * 0.7);
        M.push(
          mat4(
            o.x + (R() - 0.5) * w * Math.cos(yaw),
            gy + o.y + (R() - 0.5) * w * 0.8,
            o.z + (R() - 0.5) * w * Math.sin(yaw) + R() * 0.07,
            yaw * 0 + (R() - 0.5) * 1.3,
            0.25 + R() * 0.55,
            Math.PI + (R() - 0.5) * 1.8,
            0.7 + R() * 0.9,
          ),
        );
        const v = 0.6 + R() * 0.8;
        const y = R();
        C.push([lerp(0.035, 0.11, y) * v, lerp(0.1, 0.18, y) * v, 0.022 * v]);
      }
    };
    const F = AZ + 1.16;
    vine(
      [
        [-5.3, 0, F],
        [-5.18, 1.3, F],
        [-5.12, 2.4, F],
        [-5.1, 3.7, F],
        [-4.9, 5.0, F],
        [-4.5, 5.75, F],
      ],
      380,
      0.42,
      0,
    );
    vine(
      [
        [-4.95, 5.0, F],
        [-4.3, 5.35, F],
        [-3.8, 5.4, F],
      ],
      70,
      0.3,
      0,
    );
    vine(
      [
        [5.2, 0, F],
        [5.05, 1.0, F],
        [5.0, 1.9, F],
        [5.05, 2.6, F],
      ],
      190,
      0.42,
      0,
    );
    {
      const T0 = yl + 0.8;
      vine(
        [
          [3.75, T0, F + 0.05],
          [3.55, T0 - 0.35, F + 0.12],
          [3.62, T0 - 1.0, F + 0.1],
          [3.45, T0 - 1.7, F],
        ],
        150,
        0.42,
        0,
      );
    }
    G.parent.add(
      instances(kit, lg, std({ vertexColors: true, roughness: 0.5, side: THREE.DoubleSide }, { key: 'ivy' }), M, C, {
        from: 0,
        to: 0,
      }),
    );
  }
  const lampM = kit.glow(1.4);
  const leaves = leavesMat();
  {
    const q = new THREE.Group();
    g.add(q);
    b.build(q, {
      from: 0,
      to: 2,
      reflect: false,
      mats: { cloth: clothMat(Y0), leather: leatherMat(Y0), leaves, oak: oakMat(), lamp: lampM },
    });
  }
  // ---- stars of folded brass: five petals each, hinged at the middle
  const NS = 4;
  const kite = (() => {
    const r = 0.6;
    const w = 0.228;
    const m = 0.242;
    const t = 0.1;
    const P = [];
    const tri = (a, b2, c) => P.push(...a, ...b2, ...c);
    const o = [0, 0, t];
    const tip = [0, r, 0.0];
    const l = [-w * 0.92, m + 0.055, 0.0];
    const rr = [w * 0.92, m + 0.055, 0.0];
    const bk = [0, 0.22, -0.035];
    tri(o, tip, l);
    tri(o, rr, tip);
    tri(bk, l, tip);
    tri(bk, tip, rr);
    tri(o, l, bk);
    tri(o, bk, rr);
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    q.computeVertexNormals();
    return q;
  })();
  const brass = std(
    { color: 0xf2b04a, metalness: 1, roughness: 0.24, side: THREE.DoubleSide },
    {
      key: 'foldstar',
      uniforms: { uGlow: U.uGlow },
      frag: [
        [PF, PF + '\nuniform float uGlow;'],
        [
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = roughness + ( textureLod( uNoise, vWPos.xy * .9, 0. ).g - .5 ) * .3;',
        ],
        [
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += vec3( 1., .54, .14 ) * uGlow * ( .05 + .30 * uNight );',
        ],
      ],
    },
  );
  const stars = new THREE.InstancedMesh(kite, brass, NS * 5);
  stars.frustumCulled = false;
  stars.visible = false;
  W.shadows.add(stars, { from: 0, to: 1 });
  G.add(stars);
  // ---- loose sheets: fly up from the book, sail round and settle on the grass
  const NL = 34;
  const sheetT = canvasTex(256, 352, (k, w, h) => {
    const q = rand(4);
    k.fillStyle = '#efe4ca';
    k.fillRect(0, 0, w, h);
    k.strokeStyle = 'rgba(58,42,28,.75)';
    k.lineCap = 'round';
    for (let y = 40; y < h - 30; y += 19) {
      if (y > 120 && y < 210) continue;
      let x = 28 + (q() < 0.3 ? 26 : 0);
      k.lineWidth = 3.4;
      while (x < w - 50 - q() * 60) {
        const l = 12 + q() * 34;
        k.beginPath();
        k.moveTo(x, y);
        k.lineTo(x + l, y + (q() - 0.5) * 2);
        k.stroke();
        x += l + 9;
      }
    }
    k.lineWidth = 3;
    for (const [x, y] of [
      [128, 132],
      [84, 184],
      [172, 184],
    ]) {
      if (y > 140) {
        k.beginPath();
        k.moveTo(128, 132);
        k.lineTo(x, y);
        k.stroke();
      }
      k.beginPath();
      k.arc(x, y, 13, 0, 7);
      k.fillStyle = '#e2b878';
      k.fill();
      k.stroke();
    }
  });
  const sg = new THREE.PlaneGeometry(0.52, 0.72, 6, 6).rotateX(-Math.PI / 2);
  bend(sg, (v) => {
    v.y += 0.05 * Math.sin(v.x * 5 + 0.6) + 0.035 * Math.sin(v.z * 6 + v.x * 3);
  });
  const sheets = new THREE.InstancedMesh(
    sg,
    std(
      { map: sheetT, roughness: 0.88, side: THREE.DoubleSide },
      {
        key: 'sheet',
        uniforms: { uGlow: U.uGlow },
        frag: [
          [PF, PF + '\nuniform float uGlow;'],
          ['#include <emissivemap_fragment>', THIN],
        ],
      },
    ),
    NL,
  );
  sheets.frustumCulled = false;
  sheets.visible = false;
  W.shadows.add(sheets, { from: 0, to: 0 });
  G.add(sheets);
  const S = Array.from({ length: NL }, (_, i) => {
    let x;
    let z;
    let a;
    let r;
    let n = 0;
    do {
      a = R() * 6.283;
      r = 3.0 + R() * 6.2;
      x = Math.sin(a) * r;
      z = Math.cos(a) * r;
    } while (n++ < 40 && (z < -3.4 || (Math.abs(x) > 4 && z < 4.2) || Math.hypot(x, z - BZ) < 2.9));
    return {
      x,
      y: W.ground(x, z) - gy + 0.07,
      z,
      ax: (R() - 0.5) * 9,
      ay: 5.2 + R() * 3.6,
      az: (R() - 0.5) * 6 + 0.5,
      t0: 0.25 + (i / NL) * 1.7,
      d: 3.2 + R() * 2.4,
      ry: R() * 6.28,
      sp: 4 + R() * 5,
      ph: R() * 6.28,
      sx: (R() - 0.5) * 2.4,
    };
  });
  for (const [k, x, z, s] of [
    ['bloom', -20.5, -9, 0.72],
    ['leafy', 22, -11, 0.6],
    ['bloom', 22.5, 7.5, 0.66],
    ['leafy', -21, 8.5, 0.7],
  ])
    W.tree(k, x, z, s, x, 0.5);
  // ---- living parts
  const light = W.light(0, gy + 4.0, BZ + 1.2, 8, [1, 0.74, 0.44], 0.5);
  const dq = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), TILT);
  const q0 = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -0.62);
  const P0 = V(4.62, sR, 3.35);
  const sl = V(stampAt[0] * PW, hp(0.5) + 0.0, (stampAt[1] - 0.5) * PH);
  const Pp = sl
    .clone()
    .applyQuaternion(dq)
    .add(V(0, BY, BZ));
  const Nn = V(0, 1, 0).applyQuaternion(dq);
  const dq2 = dq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), 0.07));
  const A = V();
  const Bv = V();
  const M4 = new THREE.Matrix4();
  const M5 = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const Eu = new THREE.Euler();
  const one = V(1, 1, 1);
  const sc = V();
  const so = W.world(0, 3, 0);
  const snd = (n, v) => W.sound?.(n, so.x, so.y, so.z, v);
  const world = (x, y, z, o) => {
    A.set(x, y, z).applyMatrix4(G.matrixWorld);
    o.x = A.x;
    o.y = A.y;
    o.z = A.z;
    W.fx.emit(o);
  };
  G.updateMatrixWorld(true);
  st.position.copy(P0);
  st.quaternion.copy(q0);
  let t = 0;
  let tv = -1;
  let done = false;
  let hit = false;
  let settled = false;
  let gust = 3;
  let one0 = -1;
  let nStar = 0;
  const T = turning.userData.t;
  const ink1 = () => {
    if (!inked) {
      inked = true;
      right.userData.redraw();
    }
  };
  function putStars() {
    for (let i = 0; i < NS; i++) {
      const u = tv - 1.5 - i * 0.32;
      const o = easeBack(clamp(u / 1.5));
      const up = easeOut(clamp(u / 1.3));
      const a = (i - 1.5) / 1.5;
      const x = a * 1.95;
      const y = 5.02 - a * a * 0.52 + Math.sin(t * 0.8 + i * 1.7) * 0.05 * up;
      const z = BZ - 2.6;
      sc.setScalar(u <= 0 ? 1e-4 : lerp(0.35, 1, up));
      Eu.set(-0.1 + Math.sin(t * 0.6 + i) * 0.05, Math.sin(t * 0.5 + i * 1.4) * 0.28 + (1 - up) * 5, -a * 0.12, 'YXZ');
      M4.compose(A.set(x * lerp(0.3, 1, up), lerp(3.2, y, up), z), Q.setFromEuler(Eu), sc);
      for (let k = 0; k < 5; k++) {
        M5.makeRotationZ(k * Math.PI * 0.4);
        const f = new_f(M5, lerp(1.42, 0.0, o));
        stars.setMatrixAt(i * 5 + k, f.premultiply(M4));
      }
      if (tv < 30 && u > 0 && nStar <= i) {
        nStar = i + 1;
        snd('chime', 0.6);
      }
    }
    stars.instanceMatrix.needsUpdate = true;
  }
  const M6 = new THREE.Matrix4();
  const new_f = (rz, a) => rz.multiply(M6.makeRotationX(a));
  function putSheets() {
    for (let i = 0; i < NL; i++) {
      const s = S[i];
      const u = clamp((tv - s.t0) / s.d);
      const v = 1 - u;
      const live = tv > s.t0;
      const wob = Math.sin(u * Math.PI) ** 0.8;
      const x = 2 * u * v * s.ax * 1.5 + u * u * s.x + Math.sin(tv * 2.1 + s.ph) * 0.35 * wob;
      const y = v * v * 2.9 + 2 * u * v * s.ay * 1.25 + u * u * s.y;
      const z = v * v * BZ + 2 * u * v * s.az + u * u * s.z + Math.cos(tv * 1.7 + s.ph) * 0.35 * wob;
      Eu.set(
        wob * Math.sin(tv * s.sp * 0.5 + s.ph) * 1.5,
        s.ry + wob * tv * 1.3,
        wob * Math.sin(tv * s.sp * 0.4 + 1) * 1.4 * Math.sign(s.sx),
      );
      sc.setScalar(live ? Math.min(1, 0.4 + u * 6) : 1e-4);
      sheets.setMatrixAt(i, M4.compose(A.set(x, y, z), Q.setFromEuler(Eu), sc));
    }
    sheets.instanceMatrix.needsUpdate = true;
  }
  function putStamp() {
    const u = tv - 2.5;
    if (u < 0 || u > 4.2) {
      st.position.copy(P0);
      st.quaternion.copy(q0);
      return;
    }
    const go = smooth(0, 0.95, u);
    const dn = smooth(0.98, 1.16, u) * (1 - smooth(1.42, 1.72, u));
    const bk = smooth(1.72, 3.3, u);
    const k = go * (1 - bk);
    A.copy(Pp).addScaledVector(Nn, 1.15 * (1 - dn) + 0.012);
    st.position.lerpVectors(P0, A, k);
    st.position.y += Math.sin(k * Math.PI) * 1.5;
    st.quaternion.slerpQuaternions(q0, dq2, smooth(0.15, 0.95, k));
    if (u > 1.15 && !hit) {
      hit = true;
      ink1();
      snd('clack', 1);
      snd('bell', 0.5);
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * 6.283;
        Bv.set(sl.x + Math.cos(a) * 0.85, sl.y + 0.05, sl.z + Math.sin(a) * 0.45).applyQuaternion(dq);
        world(Bv.x, Bv.y + BY, Bv.z + BZ, {
          vx: Math.cos(a) * 1.0,
          vy: 0.5,
          vz: Math.sin(a) * 0.6,
          size: 0.1,
          grow: 0.5,
          life: 0.9,
          color: [0.75, 0.68, 0.55],
          alpha: 0.2,
          drag: 2,
        });
      }
    }
  }
  // ---- a reader sits on the two books in front, a friend looks up a word
  folk(W, g, [
    {
      x: -5.45,
      z: 3.3,
      y: s2 + gy,
      at: [-3.2, 6.6],
      skin: 0x8d5a3a,
      top: 0x3f6f86,
      legs: 0x4a4034,
      pose: 'ground',
      has: 'book',
      solid: false,
      eyes: 0.5,
      nod: 0.42,
      set: {
        hands: [
          [0.115, 0.46, 0.27],
          [-0.115, 0.46, 0.27],
        ],
        poles: [
          [0.8, -0.6, -0.8],
          [-0.8, -0.6, -0.8],
        ],
        palms: [
          [-0.5, 0.85, 0],
          [0.5, 0.85, 0],
        ],
      },
    },
    {
      x: -3.9,
      z: 2.3,
      at: [-0.4, 1.8],
      she: 1,
      skin: 0x9a6844,
      top: 0xd9a441,
      topDo: 'kurta',
      legs: 0x35425a,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'hold',
      has: 'book',
      cover: 0x24584f,
      tall: 1.64,
    },
  ]);
  return {
    visit(W2, instant) {
      if (done) return;
      done = true;
      if (instant) {
        tv = 99;
        hit = true;
        nStar = 9;
        ink1();
        stars.visible = sheets.visible = true;
        putStars();
        putSheets();
        settled = true;
      } else {
        tv = 0;
        stars.visible = sheets.visible = true;
        putStars();
        putSheets();
        snd('page', 1);
        snd('whoosh', 0.5);
      }
    },
    tick(dt) {
      t += dt;
      lampM.userData.k.value = 0.5 + 2.6 * U.uNight.value;
      light.k = 0.5;
      if (tv >= 0) tv += dt;
      if (tv >= 0 && tv < 30) {
        for (let i = 0; i < NP; i++) T[i * 2] = clamp((tv - 0.05 - i * 0.1) / 0.62);
        if (tv > 0.3 && tv < 2) {
          if (Math.random() < dt * 14) snd('page', 0.35);
        }
      } else for (let i = 1; i < NP; i++) T[i * 2] = 0;
      if (tv < 0 || tv > 6) {
        gust -= dt;
        if (gust < 0 && one0 < 0) {
          one0 = 0;
          snd('page', 0.35);
        }
        if (one0 >= 0) {
          one0 += dt;
          const u = one0 / 2.7;
          if (u < 0.45)
            T[0] = 0.13 * Math.sin((u / 0.45) * Math.PI) ** 2 + 0.03 * Math.sin(t * 8) * Math.sin((u / 0.45) * Math.PI);
          else if (u < 1) {
            const k = (u - 0.45) / 0.55;
            T[0] = k * k * (3 - 2 * k);
          } else {
            T[0] = 0;
            one0 = -1;
            gust = 2.2 + Math.random() * 3;
          }
        } else T[0] = 0;
      }
      turning.userData.at.needsUpdate = true;
      if (tv >= 0) {
        putStars();
        if (!settled) {
          putSheets();
          if (tv > 9) settled = true;
        }
        putStamp();
      }
    },
  };
}
