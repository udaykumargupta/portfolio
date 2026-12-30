// upstox: a calm office of pale stone, glass and timber above a server garden, at dusk. Fifteen racks turn from Java 11
// to Java 21.
import * as THREE from 'three';
import { U, std, patch } from '../../gfx/shared.js';
import {
  Builder,
  ext,
  turn,
  cyl,
  ball,
  tube,
  circle,
  letters,
  canvasTex,
  mat4,
  instances,
  FONT,
  REFLECT_LAYER,
} from '../kit.js';
import { rand, lerp, clamp, smooth, spline } from './lib.js';
import { folk } from '../people.js';
import { litSurf, officeGlass, clearGlass, tuft, leafMat } from './building.js';

// ---------------------------------------------------------------- the place

const YAW = 0.641;
const BX = -23.7;
const BZ = -23.4;
const FY = 2.1; // building frame: origin on the entrance floor at the middle of the front, +z towards the roundabout
const RX = 4.97;
const RZ = 32.93; // the roundabout's centre in that frame
const toStop = (x, z) => [BX + x * Math.cos(YAW) + z * Math.sin(YAW), BZ - x * Math.sin(YAW) + z * Math.cos(YAW)];
const tall = () => innerWidth < innerHeight;
// phones: upright step back until the name, the display and all fifteen racks fit between the buttons and the card
const low = () => !tall() && innerHeight < 500;
export const shot = {
  get pos() {
    return tall() ? [5, 6.5, 2] : low() ? [-2, 4.3, -6.5] : [-3, 4.3, -7.8];
  },
  get look() {
    return tall() ? [-15.4, 8.4, -22.2] : low() ? [-15.6, 4.2, -21.2] : [-15.8, 4.4, -21];
  },
  get fov() {
    return tall() ? 76 : low() ? 50 : 57;
  },
  hour: 18.55,
};
export const plan = {
  clear: [
    [0, 0, 19, 5],
    [-14, -13, 15, 5],
    [-27, -26, 19, 6],
    [-36, -14, 12, 6],
    [-14, -33, 12, 6],
  ],
  ground: [
    { x: toStop(-9.5, 17)[0], z: toStop(-9.5, 17)[1], r: 8, w: 3.0, h: 6.5, a: YAW, kind: 'cobble', soft: 0.8 },
    { x: -27, z: -25, r: 24, kind: 'lawn', soft: 5 },
  ],
};

const STONE = 0xb0b6b3;
const PALE = 0xd6d8da;
const BRONZE = 0x57493a;
const OAK = [1.5, 1.16, 0.84];
const TEAK = [0.95, 0.72, 0.52];
// a = 0 points from the roundabout to the building
const polar = (r, a) => [RX + Math.sin(a) * r, RZ - Math.cos(a) * r];
const A0 = (22 * Math.PI) / 180;
const ROWS = [
  { r0: 18.7, r1: 21.6, r: 20.25, y: -1.85 },
  { r0: 21.6, r1: 24.6, r: 23.2, y: -1.2 },
  { r0: 24.6, r1: 27.6, r: 26.2, y: -0.55 },
];
const EX = -9.5;

export function build(W, g) {
  const kit = W.kit;
  const G = new THREE.Group();
  G.position.set(BX, FY, BZ);
  G.rotation.y = YAW;
  g.add(G);
  G.updateMatrixWorld(true);
  const b = new Builder(kit);
  const R = rand(11);
  const H = (x, z) => W.ground(...toStop(x, z)) - FY;
  // --- light of the building on its own surfaces: soffit downlights, wall washers, the glow that falls out of the
  // rooms
  const warm = 'vec3( 1., .80, .60 )';
  const soffit = litSurf(
    kit,
    'planks',
    0.42,
    /* glsl */ `
      vec2 g = ( fract( p.xz / vec2( 3., 1.8 ) + vec2( 0., .28 ) ) - .5 ) * vec2( 3., 1.8 );
      return ${warm} * ( .55 + 1.1 * exp( -dot( g, g ) * 1.6 ) );
    `,
    { id: 'sof', night: 1.15, day: 0.12, bump: 1.2, rot: 1 },
  );
  const uGo = { value: new Float32Array(15) };
  const uNew = { value: 0 }; // 1 when the last rack has moved
  const brass = litSurf(kit, 'flat', 1, `return ${warm} * ( .25 + .35 * n.y );`, {
    id: 'brass',
    night: 0.35,
    day: 0,
    rough: 0.34,
    metal: 0.85,
  });
  const cut = litSurf(
    kit,
    'marble',
    0.35,
    /* glsl */ `
      float o = exp( -max( 0., 0. - p.z ) * 0. ) * smoothstep( 7., 0., p.z ) * smoothstep( -.2, .5, n.y )
          * step( -.1, p.y ) * step( p.y, .3 );
      float x = ( fract( p.x / 3. ) - .5 ) * 3., s = step( .1, p.y ) * smoothstep( .3, .9, abs( n.z ) + abs( n.x ) )
          * ( .25 + exp( -x * x * 1.1 ) * smoothstep( 4., .5, mod( p.y, 4. ) ) * .8 );
      vec3 c = ${warm} * ( o * .60 + s * .20 );
      vec2 v = vec2( p.x - ${RX}, ${RZ} - p.z );
      float r = length( v );
      if ( r < 27.7 && v.y > 0. ) {
        float k = r < 21.6 ? 0. : r < 24.6 ? 1. : 2., rr = k < .5 ? 20.25 : k < 1.5 ? 23.2 : 26.2,
            of = k < .5 ? -.35 : k < 1.5 ? 1.1 : .35, x2 = atan( v.x, v.y ) * rr - of,
            i = clamp( floor( x2 / 2.5 + 2.5 ), 0., 4. ), da = x2 - ( i - 2. ) * 2.5, dz = rr - r;
        c += mix( vec3( .55, .27, .07 ), vec3( .14, 1., .66 ), uGo[ int( k * 5. + i ) ] ) * exp( -da * da * 1.1 )
            * exp( -max( dz - .5, 0. ) * 1.5 ) * smoothstep( .3, .5, dz ) * ( .25 + .75 * max( n.y, 0. ) ) * .9;
      }
      return c;
    `,
    {
      id: 'cut',
      pre: 'uniform float uGo[ 15 ];',
      uniforms: { uGo },
      night: 0.42,
      day: 0.0,
      rough: 0.8,
      even: [0.441, 0.339, 0.194, 0.92], // the photograph is orange: evened out, the stone is pale
    },
  );
  const cast = litSurf(kit, 'flat', 1, `return ${warm} * ( .10 + .22 * smoothstep( .3, -.8, n.y ) );`, {
    id: 'cast',
    night: 0.5,
    day: 0,
    rough: 0.78,
    grain: 0.35,
  });
  const hall = litSurf(
    kit,
    'flat',
    1,
    `return vec3( 1., .74, .46 ) * ( .5 + .5 * smoothstep( 0., 3.6, p.y ) + .35 * n.y );`,
    { id: 'hall', night: 0.55, day: 0.16, rough: 0.6 },
  );
  const oak = litSurf(
    kit,
    'planks',
    0.42,
    /* glsl */ `
      return vec3( 1., .74, .46 ) * ( .6 + .7 * exp( -pow( abs( fract( p.x / 1.5 ) - .5 ), 2. ) * 14. )
          * smoothstep( .4, 3.4, p.y ) );
    `,
    { id: 'oak', night: 0.95, day: 0.2, rot: 1 },
  );
  const rooms = officeGlass([6, 4, 7], {
    off: [-13, 0, 0],
    pane: [1.5, 4],
    seed: 6,
    night: 0.62,
    day: 0.05,
    tint: [0.8, 0.93, 1.12],
  });
  const clear = clearGlass();
  const strip = kit.glow(1.6);
  const sign = kit.glow(1.5);

  // ---- podium: one stone body cut out for the garden and the steps
  {
    const arc = [];
    for (let i = 0; i <= 26; i++) arc.push(polar(27.6, lerp(A0, -A0, i / 26)));
    const s = [
      [-20, -14],
      [22, -14],
      [22, 7.4],
      ...arc,
      [-6.1, 6.9],
      [-6.1, 5.2],
      [-12.9, 5.2],
      [-12.9, 6.9],
      [-20, 6.9],
    ];
    const d = 9;
    const o = ext(
      s.map(([x, z]) => [x, -z]),
      d,
      0.05,
      { crease: 25 },
    );
    o.rotateX(-Math.PI / 2);
    b.add('cut', o, [0, -d / 2, 0], STONE);
  }
  for (const [i, q] of ROWS.entries()) {
    b.add(
      'cut',
      turn(
        [
          [q.r1 + 0.02, q.y],
          [q.r0 + 0.05, q.y],
          [q.r0, q.y - 0.05],
          [q.r0, q.y - 0.72 - (i ? 0 : 1.5)],
        ],
        48,
        { arc: A0 * 2, start: -Math.PI / 2 - A0 },
      ),
      [RX, 0, RZ],
      STONE,
    );
  }
  for (const s of [-1, 1])
    for (const [i, q] of ROWS.entries()) {
      const a = s * (A0 + 0.012);
      const [x0, z0] = polar(q.r0, a);
      const [x1, z1] = polar(q.r1, a);
      const h = 3.2;
      b.box('cut', 0.42, h, q.r1 - q.r0, [(x0 + x1) / 2, q.y + 0.72 - h / 2, (z0 + z1) / 2, -a], STONE, 0.03);
    }
  // ---- steps to the entrance, with cheek walls and light under every third tread
  for (let i = 0; i < 13; i++) {
    const y = -(i + 1) * 0.1615;
    const z = 5.2 + i * 0.38;
    b.box('cut', 6.8, 0.9, 0.42, [EX, y - 0.45, z + 0.19], STONE, 0.02);
    if (i % 3 === 1)
      b.add('strip', new THREE.BoxGeometry(6.2, 0.012, 0.012), [EX, y - 0.035, z + 0.405], [1, 0.6, 0.27]);
  }
  for (const s of [-1, 1]) {
    b.box('cut', 0.55, 3.4, 5.6, [EX + s * 3.62, -1.55, 7.8], STONE, 0.04);
    for (const z of [5.7, 7.8, 9.9])
      b.add('steel', cyl(0.022, 0.022, 1.0, 10), [EX + s * 3.05, -(z - 5.2) * 0.425 - 0.1, z], BRONZE);
    b.beam('metal', [EX + s * 3.05, 0.92, 5.3], [EX + s * 3.05, -1.15, 10.2], 0.05, 0.04, 0xb58a52, 0.018);
  }

  // ---- slabs, soffits, roof
  const slab = (x0, x1, z0, z1, y, h) => {
    b.box('cast', x1 - x0, h, z1 - z0, [(x0 + x1) / 2, y + h / 2, (z0 + z1) / 2], PALE, 0.05, 2);
    b.box('steel', x1 - x0 + 0.03, 0.07, z1 - z0 + 0.03, [(x0 + x1) / 2, y + 0.06, (z0 + z1) / 2], BRONZE, 0.012);
    b.box('soffit', x1 - x0 - 0.5, 0.05, z1 - z0 - 0.5, [(x0 + x1) / 2, y - 0.01, (z0 + z1) / 2], OAK, 0.01);
  };
  slab(-13, 20, -13, 0.9, 3.56, 0.44);
  slab(-18.6, 20, -13, 0.9, 7.56, 0.44);
  slab(-19.6, 8.4, -14, 2.0, 11.56, 0.34);
  // ---- stone core and end walls
  b.box('cut', 4.4, 13.6, 7, [-15.4, 6.8, -3.6], STONE, 0.05);
  b.box('cut', 1.2, 11.5, 12.6, [-18.1, 5.75, -6.6], STONE, 0.05);
  for (const [i, x] of [-14.5, -14.2, -13.9].entries())
    b.box('flow', 0.05, 9.2 - i * 1.2, 0.02, [x, 6.6 + i * 0.6, -0.09], 0xffffff, 0);
  b.box('cast', 27, 7.6, 0.3, [0.5, 3.8, -12.7], PALE, 0.02);
  b.box('cast', 18.2, 3.6, 0.3, [-4, 9.8, -12.7], PALE, 0.02);
  for (const [x, y, w, h] of [
    [-8, 5.9, 5, 1.5],
    [0, 5.9, 5, 1.5],
    [8, 5.9, 5, 1.5],
    [-7, 9.9, 6, 1.5],
    [1, 9.9, 5, 1.5],
    [6, 1.9, 7, 1.6],
  ]) {
    b.add('rooms', new THREE.PlaneGeometry(w, h), [x, y, -12.87, Math.PI]);
    b.box('steel', w + 0.16, 0.08, 0.14, [x, y - h / 2, -12.88], BRONZE, 0);
    b.box('steel', w + 0.16, 0.08, 0.14, [x, y + h / 2, -12.88], BRONZE, 0);
    for (let i = 0; i <= 4; i++) b.box('steel', 0.06, h, 0.1, [x - w / 2 + (w * i) / 4, y, -12.88], BRONZE, 0);
  }
  // ---- glass: offices on all floors, a real hall behind clear glass at the entrance
  const pane = (x0, x1, y, h, z) => b.add('rooms', new THREE.PlaneGeometry(x1 - x0, h), [(x0 + x1) / 2, y + h / 2, z]);
  const side = (z0, z1, y, h, x, s = 1) =>
    b.add('rooms', new THREE.PlaneGeometry(z1 - z0, h), [x, y + h / 2, (z0 + z1) / 2, (s * Math.PI) / 2]);
  pane(-1, 14, 0, 3.56, -2.6);
  side(-12.6, -2.6, 0, 3.56, 14);
  pane(-13, 19.4, 4, 3.56, -0.5);
  side(-12.6, -0.5, 4, 3.56, 19.4);
  b.add('rooms', new THREE.PlaneGeometry(5.6, 3.56), [16.7, 5.78, -12.62, Math.PI]);
  for (let i = 0; i < 5; i++) b.box('steel', 0.055, 3.56, 0.14, [14.2 + i * 1.3, 5.78, -12.64], BRONZE, 0);
  pane(-13, 5, 8, 3.56, -1.9);
  side(-12.6, -1.9, 8, 3.56, 5);
  const mull = (x, y, z, h, d = 0.14) => b.box('steel', 0.055, h, d, [x, y + h / 2, z], BRONZE, 0);
  const rail = (x0, x1, y, z) => b.box('steel', x1 - x0, 0.05, 0.09, [(x0 + x1) / 2, y, z], BRONZE, 0);
  for (let i = 0; i <= 10; i++) mull(-1 + i * 1.5, 0, -2.58, 3.56);
  for (const i of [0, 1, 4, 5, 6, 7]) mull(-13 + i * 1.5, 0, -2.58, 3.56);
  for (let i = 0; i <= 12; i++) mull(-13 + i * 1.5, 8, -1.88, 3.56);
  for (let i = 0; i <= 21; i++) {
    const x = -13 + i * 1.5 + (i === 21 ? 0.9 : 0);
    mull(x, 4, -0.46, 3.56, 0.08);
    b.box('soffitV', 0.075, 3.56, 0.42, [x, 5.78, -0.1], OAK, 0.012);
  }
  for (const [x0, x1, y, z] of [
    [-13, 14, 0.05, -2.58],
    [-13, 14, 2.55, -2.58],
    [-13, 19.4, 4.05, -0.46],
    [-13, 19.4, 6.7, -0.46],
    [-13, 5, 8.05, -1.88],
    [-13, 5, 10.7, -1.88],
  ])
    rail(x0, x1, y, z);
  for (let i = 0; i <= 8; i++) {
    const z = -0.5 - i * 1.5;
    for (const [x, y] of [
      [19.42, 4],
      [14.02, 0],
      [5.02, 8],
    ])
      if (z < (x < 6 ? -1.8 : x < 15 ? -2.5 : 0)) b.box('steel', 0.14, 3.56, 0.055, [x, y + 1.78, z], BRONZE, 0);
  }
  for (const x of [-1, 5, 11]) {
    b.box('cut', 0.34, 3.56, 1.1, [x, 1.78, -0.35], STONE, 0.03);
  }
  b.box('cut', 0.34, 3.56, 1.1, [14.6, 1.78, -0.35], STONE, 0.03);
  // ---- canopy
  {
    const x0 = EX - 4.2;
    const x1 = EX + 4.2;
    const z0 = -0.4;
    const z1 = 4.9;
    b.box('cast', x1 - x0, 0.26, z1 - z0, [EX, 3.24, (z0 + z1) / 2], PALE, 0.04, 2);
    b.box('steel', x1 - x0 + 0.03, 0.08, z1 - z0 + 0.03, [EX, 3.17, (z0 + z1) / 2], BRONZE, 0.015);
    b.box('soffit', x1 - x0 - 0.4, 0.05, z1 - z0 - 0.4, [EX, 3.1, (z0 + z1) / 2], OAK, 0.01);
    for (const s of [-1, 1]) b.add('steel', cyl(0.075, 0.075, 3.1, 20), [EX + s * 3.75, 0, 4.4], BRONZE);
  }
  b.add('clear', new THREE.PlaneGeometry(12, 3.5), [-7, 1.78, -2.6]);

  // ---- the hall: desk, timber wall, stairs, lamps, seats
  {
    const z0 = -9.6;
    b.box('oak', 12, 3.5, 0.12, [-7, 1.75, z0], OAK, 0.01);
    for (let i = 0; i < 44; i++) b.box('oak', 0.09, 3.4, 0.1, [-12.8 + i * 0.27, 1.75, z0 + 0.1], OAK, 0);
    b.box('hall', 0.14, 3.5, 7, [-1.05, 1.75, -6.1], 0xcfc4b4, 0.01);
    b.box('hall', 11.8, 0.03, 6.9, [-7, 0.012, -6.1], 0x8d8071, 0.005);
    b.box('hall', 12, 0.04, 7, [-7, 3.53, -6.1], 0xb7a996, 0.005);
    b.box('hall', 3.8, 1.06, 0.55, [-9.2, 0.55, -7.2], 0xcab79c, 0.05, 2);
    b.box('oak', 4.0, 0.07, 0.75, [-9.2, 1.11, -7.2], OAK, 0.02);
    b.box('strip', 3.6, 0.02, 0.02, [-9.2, 0.1, -6.91], [1, 0.62, 0.3], 0);
    b.box('paint', 0.5, 0.32, 0.03, [-8.5, 1.36, -7.2, 0.2, -0.12], 0x101214, 0.01);
    b.add(
      'hall',
      turn(
        spline(
          [
            [0.02, 0],
            [0.1, 0.02],
            [0.13, 0.12],
            [0.06, 0.24],
            [0.08, 0.3],
          ],
          3,
        ),
        18,
      ),
      [-10.6, 1.145, -7.2],
      0xd96b3b,
    );
    for (const [x, y] of [
      [-10.4, 2.35],
      [-9.2, 2.1],
      [-8.0, 2.35],
    ]) {
      b.add('strip', ball(0.15, 14, 10), [x, y, -7.1], [1, 0.72, 0.42]);
      b.add('steel', cyl(0.006, 0.006, 3.5 - y, 6, 0.001), [x, y, -7.1], BRONZE);
      b.add(
        'steel',
        turn(
          [
            [0.05, 0.1],
            [0.16, 0.02],
            [0.17, 0.03],
            [0.05, 0.16],
          ],
          20,
        ),
        [x, y + 0.03, -7.1],
        BRONZE,
      );
    }
    for (let i = 0; i < 20; i++) b.box('oak', 0.27, 0.06, 1.15, [-5.9 + i * 0.235, 0.18 + i * 0.178, -8.7], OAK, 0.012);
    b.beam('steel', [-6.0, 0.0, -8.1], [-1.3, 3.5, -8.1], 0.05, 0.24, BRONZE, 0.01);
    for (let i = 0; i < 9; i++)
      b.add('steel', cyl(0.012, 0.012, 1.0, 6, 0.002), [-5.8 + i * 0.5, 0.22 + i * 0.372, -8.1], BRONZE);
    b.beam('metal', [-5.8, 1.22, -8.1], [-1.8, 4.2, -8.1], 0.045, 0.045, 0xb58a52, 0.015);
    b.box('hall', 3.4, 0.03, 2.6, [-4.2, 0.035, -5.0], 0x7c3f2c, 0.01);
    const sofa = (x, z, a, w, c) => {
      b.push(x, 0.05, z, a);
      b.box('hall', w, 0.26, 0.85, [0, 0.3, 0], c, 0.07, 2);
      b.box('hall', w, 0.42, 0.2, [0, 0.58, -0.36, 0, -0.14], c, 0.08, 2);
      for (const s of [-1, 1]) b.box('hall', 0.17, 0.3, 0.85, [s * (w / 2 - 0.08), 0.5, 0], c, 0.06, 2);
      for (const s of [-1, 1])
        for (const q of [-1, 1]) b.add('steel', cyl(0.018, 0.012, 0.18, 8), [s * (w / 2 - 0.12), 0, q * 0.32], BRONZE);
      b.pop();
    };
    sofa(-4.3, -6.0, 0, 2.0, 0x4a6a6c);
    sofa(-2.6, -4.5, -1.9, 0.85, 0xb7753d);
    sofa(-6.0, -4.4, 1.8, 0.85, 0xb7753d);
    b.add('oak', cyl(0.42, 0.42, 0.05, 32), [-4.3, 0.42, -4.7], OAK);
    b.add('steel', cyl(0.03, 0.03, 0.42, 10), [-4.3, 0, -4.7], BRONZE);
    b.add('steel', cyl(0.24, 0.24, 0.02, 24), [-4.3, 0.04, -4.7], BRONZE);
    b.add(
      'hall',
      turn(
        [
          [0.02, 0],
          [0.036, 0],
          [0.042, 0.09],
          [0.038, 0.09],
          [0.032, 0.01],
        ],
        16,
      ),
      [-4.15, 0.47, -4.6],
      0xf4eee2,
    );
    b.box('hall', 0.22, 0.02, 0.3, [-4.45, 0.485, -4.75, 0.4], 0x355a70, 0.004);
  }
  // doors: two leaves in a bronze frame with long pulls
  for (const s of [-1, 1]) {
    mull(EX + s * 1.12, 0, -2.56, 3.56, 0.18);
    b.box('steel', 0.05, 2.5, 0.06, [EX + s * 0.03, 1.27, -2.54], BRONZE, 0.01);
    b.add('metal', cyl(0.016, 0.016, 1.3, 10), [EX + s * 0.13, 0.55, -2.46], 0xc79a5c);
    for (const y of [0.7, 1.7])
      b.beam('metal', [EX + s * 0.13, y, -2.46], [EX + s * 0.05, y, -2.54], 0.018, 0.018, 0xc79a5c, 0.004);
  }
  b.box('rubber', 2.0, 0.02, 1.2, [EX, 0.01, -1.6], 0x1a1a1b, 0.005);

  // ---- balustrades, planters, terraces, roof
  const fence = (p, q, y) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.round(L / 1.6));
    const a = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
    const at = (t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
    for (let i = 0; i < n; i++) {
      const [x, z] = at((i + 0.5) / n);
      b.add('clear', new THREE.PlaneGeometry(L / n - 0.03, 0.92), [x, y + 0.53, z, a]);
    }
    for (let i = 0; i <= n; i++) {
      const [x, z] = at(i / n);
      b.box('steel', 0.03, 1.0, 0.05, [x, y + 0.5, z, a], BRONZE, 0);
    }
    b.beam('metal', [p[0], y + 1.02, p[1]], [q[0], y + 1.02, q[1]], 0.055, 0.035, 0xb58a52, 0.014);
  };
  fence([21.7, -13.6], [21.7, 7.1], 0);
  fence([16.2, 7.1], [21.7, 7.1], 0);
  fence([-12.8, 0.62], [8.2, 0.62], 8);
  fence([8.2, 0.62], [19.7, 0.62], 8);
  fence([19.7, 0.62], [19.7, -12.6], 8);
  const T1 = [];
  const C1 = [];
  const grass = (x, y, z, s = 1, kind = R()) => {
    T1.push(mat4(x, y, z, R() * 6.3, 0, 0, s * (0.8 + R() * 0.45)));
    const k = 0.75 + R() * 0.5;
    C1.push(
      kind < 0.62
        ? [0.34 * k, 0.46 * k, 0.14 * k]
        : kind < 0.85
          ? [0.78 * k, 0.64 * k, 0.28 * k]
          : [0.55 * k, 0.3 * k, 0.42 * k],
    );
  };
  const trough = (x0, z0, x1, z1, y, w = 0.6, h = 0.45, s = 1) => {
    const L = Math.hypot(x1 - x0, z1 - z0);
    const a = Math.atan2(-(z1 - z0), x1 - x0);
    b.push((x0 + x1) / 2, y, (z0 + z1) / 2, a);
    for (const q of [-1, 1]) {
      b.box('cut', L, h, 0.07, [0, h / 2, q * (w / 2 - 0.035)], STONE, 0.012);
      b.box('cut', 0.07, h, w, [q * (L / 2 - 0.035), h / 2 - 0.002, 0], STONE, 0);
    }
    b.box('matte', L - 0.1, 0.05, w - 0.1, [0, h - 0.07, 0], 0x2a2018, 0);
    b.pop();
    const n = Math.round(L / 0.3);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      grass(lerp(x0, x1, t) + (R() - 0.5) * 0.1, y + h - 0.06, lerp(z0, z1, t) + (R() - 0.5) * w * 0.4, s);
    }
  };
  for (let i = 0; i < 14; i++) {
    const a0 = lerp(-A0 + 0.02, A0 - 0.02, i / 14);
    const a1 = lerp(-A0 + 0.02, A0 - 0.02, (i + 0.97) / 14);
    trough(...polar(28.0, a0), ...polar(28.0, a1), 0, 0.5, 0.34, 0.75);
  }
  trough(-19.7, 6.5, -13.4, 6.5, 0, 0.7, 0.5, 1.1);
  trough(7.8, -2.4, 13.4, -2.4, 8, 0.6, 0.5, 1.1);
  trough(-12.4, 0.2, -6, 0.2, 8, 0.4, 0.35, 0.8);
  b.box('grey', 13.8, 0.05, 12.2, [12.6, 8.03, -6.2], 0xd8c2a4, 0.005);
  // ---- the name stands on the edge of the roof terrace, against the evening sky, on a frame of thin posts
  {
    const size = 1.9;
    const o = letters('UPSTOX', size, 0.24, { weight: 800, bevel: 0.03, track: 16 });
    const L = o.userData.width;
    const x = 19.5 - L / 2;
    b.add('sign', o, [x, 8.42, 0.72], (_x, _y, z) => (z > 0.1 ? [2.5, 2.35, 2.1] : [0.34, 0.3, 0.27]));
    for (const y of [8.36, 8.42 + size * 0.62]) b.box('steel', L, 0.07, 0.07, [x, y, 0.5], BRONZE, 0);
    for (let i = 0; i <= 8; i++) {
      const u = x - L / 2 + 0.2 + ((L - 0.4) * i) / 8;
      b.box('steel', 0.06, size * 0.62 + 0.42, 0.06, [u, 8.2 + size * 0.31, 0.45], BRONZE, 0);
      b.beam('steel', [u, 8.42 + size * 0.6, 0.42], [u, 8.02, -0.7], 0.045, 0.045, BRONZE, 0);
    }
  }
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 9; i++) {
      b.push(-10.6 + i * 1.9, 12.12, -10.8 + j * 3.2, 0, 0.2);
      b.box('gloss', 1.75, 0.04, 1.1, [0, 0.12, 0], 0x0b1526, 0);
      b.box('steel', 1.78, 0.03, 1.13, [0, 0.1, 0], 0x8a8f94, 0);
      b.pop();
    }
  b.box('cast', 5.0, 1.0, 3.4, [4.4, 12.4, -8], PALE, 0.04);
  // lower floor looking out over the lake from the podium's side
  b.add('rooms', new THREE.PlaneGeometry(15, 2.7), [22.02, -2.75, -5.0, Math.PI / 2]);
  for (let i = 0; i <= 10; i++) b.box('steel', 0.12, 2.7, 0.07, [22.04, -2.75, -12.5 + i * 1.5], BRONZE, 0);
  for (const y of [-1.38, -4.12]) b.box('cast', 0.7, 0.14, 15.6, [22.2, y, -5], PALE, 0.03);

  // ---- path from the road: long stone slabs in the grass, low lamps
  for (let i = 0; i < 6; i++) {
    const z = 11.0 + i * 1.38;
    b.box('cut', 4.6, 0.5, 1.2, [EX, H(EX, z) - 0.17, z, (R() - 0.5) * 0.012], STONE, 0.03);
  }
  for (const s of [-1, 1])
    for (const z of [11.6, 14.8, 18.0]) {
      const x = EX + s * 2.9;
      const y = H(x, z);
      b.box('steel', 0.14, 0.8, 0.14, [x, y + 0.36, z], BRONZE, 0.02);
      b.box('strip', 0.11, 0.09, 0.145, [x, y + 0.66, z], [1, 0.66, 0.34], 0.004);
      W.lamp(...((q) => [q[0], y + FY + 0.7, q[1]])(toStop(x, z)), 5, 0.5);
    }
  // bench with a bag and a cup, somebody's jacket
  b.push(17.6, 0, 3.4, -0.7);
  b.box('oakx', 2.4, 0.07, 0.5, [0, 0.45, 0], TEAK, 0.02);
  for (const x of [-0.85, 0.85]) b.box('cut', 0.3, 0.42, 0.44, [x, 0.21, 0], STONE, 0.02);
  b.box('matte', 0.42, 0.3, 0.13, [0.5, 0.63, -0.05, 0.25, -0.12], 0x2c4258, 0.05, 3);
  b.add('rubber', new THREE.TorusGeometry(0.1, 0.011, 6, 18, Math.PI), [0.5, 0.77, -0.07, 0.25], 0x1c2a38);
  b.add('gloss', cyl(0.034, 0.042, 0.11, 18, 0.004), [-0.1, 0.485, 0.05], 0xe9e2d4);
  b.pop();

  // ---- racks: everything repeated fifteen times shares the wave of light that runs through them
  const N = 15;
  // no two neighbours alike: width, height, and the colour of the housing
  const SIZE = [
    [1.0, 1.0],
    [1.12, 0.84],
    [0.94, 1.1],
    [1.14, 0.78],
    [1.0, 1.04],
    [0.95, 1.12],
    [1.1, 0.9],
    [1.0, 1.05],
    [0.95, 0.88],
    [1.12, 1.1],
    [1.1, 1.06],
    [0.95, 0.92],
    [1.12, 1.12],
    [1.0, 0.96],
    [0.94, 1.08],
  ];
  const DARK = [1, 1, 1];
  const BLUE = [0.7, 1.15, 2.1];
  const PALEM = [7.4, 7.2, 6.6];
  const OPEN = 3;
  const HOUSING = [0, 2, 1, 0, 2, 1, 0, 2, 0, 1, 2, 1, 0, 1, 2].map((i) => [DARK, BLUE, PALEM][i]);
  const racks = [];
  const go = new Float32Array(N);
  const aGo = new THREE.InstancedBufferAttribute(go, 1);
  for (const [k, q] of ROWS.entries())
    for (let i = 0; i < 5; i++) {
      const a = ((i - 2) * 2.5) / q.r + (k === 1 ? 1.1 : k === 2 ? 0.35 : -0.35) / q.r;
      const [x, z] = polar(q.r, a);
      const [sx, sy] = SIZE[racks.length];
      racks.push({ x, z, y: q.y, a: -a, m: mat4(x, q.y, z, -a, 0, 0, [sx, sy, 1]) });
    }
  const goV = [
    ['#include <common>', '#include <common>\nattribute float aGo; varying float vGo; varying vec3 vOP;'],
    ['#include <begin_vertex>', '#include <begin_vertex>\nvGo = aGo; vOP = position;'],
  ];
  // a rack goes dark from the top down, then comes back from the foot up in the new colour
  const HUE = 'mix( vec3( 1., .40, .07 ), vec3( .05, 1., .52 ), step( .5, vGo ) )';
  const DIP = '( 1. - .97 * smoothstep( .0, .16, vGo ) * ( 1. - smoothstep( .0, .12, vGo - .52 - vOP.y * .15 ) ) )';
  const AMB = `${HUE} * ${DIP}`;
  const copies = (geo, mat, opt, colors = null, list = racks.map((q) => q.m)) => {
    geo.setAttribute('aGo', aGo);
    const m = instances(kit, geo, mat, list, colors, opt);
    G.add(m);
    return m;
  };
  const merged = (fn) => {
    const f = new Builder(kit);
    const t = new THREE.Group();
    fn(f);
    const o = f.build(t, { shadow: false });
    return Object.values(o)[0].geometry;
  };
  const w = 0.96;
  const h = 2.22;
  const d = 0.96;
  const zf = d / 2;
  const units = [];
  {
    let y = 0.17;
    const q = rand(21);
    const kinds = [
      'fan',
      'net',
      'disk',
      'one',
      'one',
      'disk',
      'net',
      'one',
      'one',
      'disk',
      'one',
      'one',
      'one',
      'disk',
      'one',
      'blank',
      'one',
      'net',
      'one',
      'disk',
      'one',
      'one',
      'net',
      'one',
      'one',
      'one',
    ];
    for (const k of kinds) {
      const u = k === 'disk' ? 0.135 : k.startsWith('fan') ? 0.24 : 0.068;
      if (y + u > h - 0.07) continue;
      units.push([k, y, u]);
      y += u + 0.006;
    }
  }
  const body = merged((f) => {
    const c = 0x3a3e46;
    const c2 = 0x4a4f58;
    f.box('metal', w, 0.09, d, [0, 0.085, 0], c, 0);
    f.box('metal', w + 0.02, 0.05, d + 0.02, [0, h, 0], c2, 0.02, 2);
    for (const s of [-1, 1]) {
      f.box('metal', 0.03, h - 0.06, d - 0.05, [s * (w / 2 - 0.018), h / 2, 0], c, 0);
      for (let i = 0; i < 9; i++)
        f.box('metal', 0.008, 0.016, d * 0.66, [s * (w / 2 - 0.001), 0.5 + i * 0.05, 0], 0x0c0d0f, 0);
      f.box('metal', 0.045, h - 0.06, 0.045, [s * (w / 2 - 0.022), h / 2, zf - 0.01], c2, 0.012);
    }
    f.box('metal', w, 0.045, 0.045, [0, h - 0.05, zf - 0.01], c2, 0.012);
    f.box('metal', w - 0.04, h - 0.1, 0.02, [0, h / 2, -d / 2 + 0.02], 0x0f1012, 0);
    for (let i = 0; i < 6; i++) f.box('metal', w * 0.8, 0.012, 0.012, [0, 0.6 + i * 0.18, -d / 2 + 0.006], 0x303338, 0);
    // flap display on a bent bracket
    f.box('metal', 0.88, 0.76, 0.17, [0, h + 0.46, 0.2], 0x17181b, 0.035, 2);
    f.box('metal', 0.3, 0.1, 0.12, [0, h + 0.05, 0.18], 0x17181b, 0);
    for (const s of [-1, 1])
      f.add('metal', cyl(0.035, 0.035, 0.02, 14, 0.004), [s * 0.44, h + 0.46, 0.2, 0, 0, (s * Math.PI) / 2], 0x3b3024);
  });
  copies(body, 'metal', { to: 2, reflect: true }, HOUSING);
  const face = merged((f) => {
    const q = rand(8);
    const W2 = 0.8;
    const flat = (w3, h3, [x, y, z], c) => f.add('m', new THREE.PlaneGeometry(w3, h3), [x, y, z], c);
    f.box('m', W2, h - 0.26, 0.48, [0, h / 2 + 0.03, zf - 0.355], [0.03, 0.031, 0.034], 0);
    for (const [k, y, u] of units) {
      const yc = y + u / 2;
      const c = k === 'net' ? [0.05, 0.075, 0.1] : k === 'disk' ? [0.075, 0.08, 0.085] : [0.1, 0.105, 0.115];
      flat(W2, u, [0, yc, zf - 0.11], c);
      const z = zf - 0.108;
      for (const s of [-1, 1]) flat(0.018, u * 0.7, [s * (W2 / 2 - 0.02), yc, z + 0.004], [0.35, 0.36, 0.38]);
      if (k === 'disk')
        for (let i = 0; i < 12; i++) {
          {
            flat(0.054, u - 0.022, [-0.33 + i * 0.06, yc, z + 0.007], [0.16, 0.165, 0.175]);
            flat(0.054, 0.006, [-0.33 + i * 0.06, y + u - 0.014, z + 0.0075], [0.3, 0.31, 0.33]);
          }
          flat(0.03, 0.008, [-0.33 + i * 0.06, y + 0.03, z + 0.0085], [0.45, 0.46, 0.48]);
        }
      else if (k === 'net')
        for (let i = 0; i < 16; i++) flat(0.03, u * 0.5, [-0.345 + i * 0.04, yc, zf - 0.1085], [0.012, 0.012, 0.014]);
      else if (k === 'one') {
        for (let i = 0; i < 12; i++) flat(0.022, u * 0.5, [-0.32 + i * 0.033, yc, zf - 0.1085], [0.015, 0.016, 0.018]);
        f.box('m', 0.17, u * 0.55, 0.01, [0.24, yc, z], [0.18, 0.185, 0.195], 0);
      } else if (k.startsWith('fan'))
        for (const x of [-0.26, 0, 0.26]) {
          f.box('m', 0.245, u - 0.01, 0.01, [x, yc, z - 0.002], [0.05, 0.05, 0.055], 0);
          f.add('m', new THREE.RingGeometry(0.099, 0.113, 22), [x, yc, z + 0.012], [0.3, 0.31, 0.33]);
          f.add('m', new THREE.CircleGeometry(0.026, 10), [x, yc, z + 0.03], [0.1, 0.1, 0.11]);
        }
    }
    const col = [
      [0.8, 0.5, 0.1],
      [0.08, 0.34, 0.62],
      [0.55, 0.55, 0.52],
    ];
    for (let i = 0; i < 6; i++) {
      const n = units.filter((x) => x[0] === 'net');
      const A = n[i % n.length];
      const B = units[3 + ((i * 5) % (units.length - 5))];
      const x = -0.3 + q() * 0.55;
      const x1 = i % 2 ? 0.375 : -0.375;
      const y0 = A[1] + 0.03;
      const y1 = B[1] + 0.03;
      f.add(
        'm',
        tube(
          [
            [x, y0, zf - 0.1],
            [x * 0.9, y0 - 0.02, zf - 0.055],
            [lerp(x, x1, 0.7), y0 - 0.03, zf - 0.05],
            [x1, lerp(y0, y1, 0.3), zf - 0.055],
            [x1, lerp(y0, y1, 0.8), zf - 0.055],
            [x1 * 0.93, y1, zf - 0.09],
          ],
          0.0055,
          11,
          4,
        ),
        [0, 0, 0],
        col[i % 3],
      );
    }
  });
  const unit = std(
    { vertexColors: true, roughness: 0.45, metalness: 0.35 },
    {
      key: 'unit',
      uniforms: { uGlow: U.uGlow },
      vert: goV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying float vGo; varying vec3 vOP;',
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float x_ = .44 - abs( vOP.x );
              totalEmissiveRadiance = diffuseColor.rgb * ${AMB} * uGlow * mix( .10, 1.7, uNight ) * ( 1. + .8 * vGo )
                  * ( .012 / ( .008 + x_ * x_ * .55 ) * .32 + .25 );
            }
          `,
        ],
      ],
    },
  );
  copies(face, unit, { to: 1 });
  const led = merged((f) => {
    const q = rand(5);
    for (const [k, y, u] of units) {
      const z = zf - 0.099;
      const yc = y + u / 2;
      const dot = (x, yy, s, on) => f.add('m', new THREE.PlaneGeometry(s, s * 0.8), [x, yy, z], [q(), 0.15 + q(), on]);
      if (k === 'disk') for (let i = 0; i < 12; i++) dot(-0.33 + i * 0.06, y + u - 0.022, 0.012, 1);
      else if (k === 'net') for (let i = 0; i < 16; i++) dot(-0.345 + i * 0.04, y + u - 0.01, 0.01, 1);
      else if (k === 'one') for (let i = 0; i < 4; i++) dot(0.18 + i * 0.03, yc, 0.013, 1);
    }
    for (const s of [-1, 1])
      f.add('m', new THREE.BoxGeometry(0.022, h - 0.2, 0.014), [s * (w / 2 - 0.055), h / 2, zf - 0.03], [0, 0, 3]);
  });
  const leds = new THREE.MeshBasicMaterial({ vertexColors: true });
  patch(leds, {
    key: 'led',
    uniforms: { uGlow: U.uGlow },
    vert: [
      ['#include <common>', '#include <common>\nattribute float aGo; varying float vGo, vId; varying vec3 vOP;'],
      ['#include <begin_vertex>', '#include <begin_vertex>\nvGo = aGo; vOP = position; vId = float( gl_InstanceID );'],
    ],
    frag: [
      [
        '#include <clipping_planes_pars_fragment>',
        /* glsl */ `
          #include <clipping_planes_pars_fragment>
          uniform float uGlow;
          varying float vGo, vId;
          varying vec3 vOP;
        `,
      ],
      [
        '#include <opaque_fragment>',
        /* glsl */ `
          #include <opaque_fragment>
          {
            float s_ = step( 2., vColor.b ), t_ = floor( uTime * ( 3. + 9. * vGo ) * vColor.g + vColor.r * 91. + vId
                * 13. ), on = step( .42, fract( sin( t_ * 12.9898 + vColor.r * 311. + vId ) * 43758.5453 ) );
            gl_FragColor.rgb = ${AMB} * uGlow * mix( .12 + 2.2 * on, 1.5 + 1.0 * vGo, s_ );
          }
        `,
      ],
    ],
  });
  copies(led, leds, { shadow: false, reflect: true });
  // fans
  const blade = merged((f) => {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const g2 = ext(
        [
          [0.022, -0.012],
          [0.06, -0.03],
          [0.099, -0.026],
          [0.099, 0.016],
          [0.06, 0.02],
          [0.022, 0.014],
        ],
        0.004,
        0,
      );
      f.push(0, 0, 0, 0, 0, a);
      f.add('m', g2, [0, 0, 0, 0, 0.45], [0.25, 0.255, 0.27]);
      f.pop();
    }
  });
  const fanAt = units
    .filter((x) => x[0].startsWith('fan'))
    .flatMap(([, y, u]) => [-0.26, 0, 0.26].map((x) => [x, y + u / 2]));
  const NF = fanAt.length;
  const spin = new Float32Array(N * NF);
  const aS = new THREE.InstancedBufferAttribute(spin, 1);
  const goF = new Float32Array(N * NF);
  const aF = new THREE.InstancedBufferAttribute(goF, 1);
  blade.setAttribute('aS', aS);
  blade.setAttribute('aGo', aF);
  const fanM = std(
    { vertexColors: true, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide },
    {
      key: 'fan',
      uniforms: { uGlow: U.uGlow },
      vert: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            attribute float aGo, aS;
            varying float vGo;
            varying vec3 vOP;
            vec2 rt( vec2 p, float a ) {
              float c = cos( a ), s = sin( a );
              return mat2( c, s, -s, c ) * p;
            }
          `,
        ],
        [
          '#include <beginnormal_vertex>',
          '#include <beginnormal_vertex>\nobjectNormal.xy = rt( objectNormal.xy, aS );',
        ],
        [
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvGo = aGo; vOP = vec3( .3 ); transformed.xy = rt( transformed.xy, aS );',
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying float vGo; varying vec3 vOP;',
        ],
        [
          '#include <emissivemap_fragment>',
          `totalEmissiveRadiance = diffuseColor.rgb * ${AMB} * uGlow * uNight * ( .5 + .9 * vGo );`,
        ],
      ],
    },
  );
  G.add(
    instances(
      kit,
      blade,
      fanM,
      racks.flatMap((q) => fanAt.map(([x, y]) => q.m.clone().multiply(mat4(x, y, zf - 0.098)))),
      null,
      { shadow: false },
    ),
  );
  // doors: glass in a thin frame; the one in the middle of the front row stands open
  {
    const W2 = w - 0.05;
    const y = h / 2 + 0.01;
    const door = merged((f) => f.add('m', new THREE.PlaneGeometry(W2 - 0.06, h - 0.2), [W2 / 2, y, 0]));
    const frame = merged((f) => {
      const c = 0x4a4f58;
      for (const x of [0.018, W2 - 0.018]) f.box('m', 0.036, h - 0.14, 0.022, [x, y, 0], c, 0);
      for (const s2 of [-1, 1]) f.box('m', W2, 0.036, 0.022, [W2 / 2, y + s2 * (h / 2 - 0.09), 0], c, 0);
      f.box('m', 0.022, 0.42, 0.035, [W2 - 0.07, 1.12, 0.03], 0x3b3024, 0.009);
    });
    const at = racks.map((q, i) => q.m.clone().multiply(mat4(-W2 / 2, 0, zf + 0.012, i === OPEN ? -2.0 : 0)));
    copies(door, clear, { shadow: false }, null, at);
    copies(frame, 'metal', { shadow: false }, HOUSING, at);
    // the open one is of slotted steel, with a wiring plan stuck inside
    b.M.copy(at[OPEN]);
    b.box('metal', W2 - 0.05, h - 0.2, 0.012, [W2 / 2, y, 0], 0x565c66, 0);
    for (let i = 0; i < 11; i++) b.box('metal', W2 - 0.3, 0.035, 0.02, [W2 / 2, 0.36 + i * 0.165, 0], 0x15171a, 0);
    b.box('paint', 0.3, 0.42, 0.004, [W2 / 2, 1.45, -0.014], 0xd9d4c6, 0);
    b.M.identity();
  }
  // somebody from the team watches the upgrade, tablet in hand, two more look up at the display, two come out of the
  // door
  {
    const who = (x, y, z, a, o) => {
      const [u, v] = toStop(x, z);
      return { x: u, z: v, y: FY + y, yaw: YAW + a, solid: false, ...o };
    };
    const [x, z] = polar(19.02, 0.137);
    const [x1, z1] = polar(28.75, 0.315);
    folk(W, g, [
      who(x, ROWS[0].y, z, 2.75, {
        skin: 0x86543a,
        top: 0x35597a,
        sleeve: 0.55,
        legs: 0x23262e,
        pose: 'hold',
        has: 'tablet',
        eyes: 0.5,
        look: [0, -0.35],
      }),
      who(x1, 0, z1, -2.0, {
        she: 1,
        skin: 0x7a4a2e,
        top: 0xc9b48a,
        topDo: 'jacket',
        legs: 0x2c3a4c,
        legsDo: 'slim',
        hairDo: 'long',
        pose: 'point',
        nod: -0.12,
        tall: 1.66,
      }),
      who(x1 + 0.95, 0, z1 - 0.1, -2.5, {
        skin: 0x9a6844,
        top: 0x8c3f36,
        legs: 0x30312f,
        tuck: true,
        pose: 'folded',
        nod: -0.12,
        leg: -1,
      }),
    ]);
  }
  // flap displays: two digits of two halves, plus the leaf that is falling
  const dig = canvasTex(680, 512, (k) => {
    k.fillStyle = '#000';
    k.fillRect(0, 0, 680, 512);
    k.fillStyle = '#fff';
    k.textAlign = 'center';
    k.textBaseline = 'alphabetic';
    k.font = `800 560px ${FONT}`;
    for (const [i, c] of ['1', '2'].entries()) k.fillText(c, 170 + i * 340, 456, 320);
  });
  const fw = 0.405;
  const fh = 0.66;
  const half = new THREE.PlaneGeometry(1, 1);
  half.translate(0, 0.5, 0);
  const NL = N * 6;
  const face2 = new Float32Array(NL * 3);
  const aD = new THREE.InstancedBufferAttribute(face2, 3);
  half.setAttribute('aD', aD); // aD: symbol, half (1 top, -1 bottom), old or new
  const flapM = std(
    { map: dig, roughness: 0.95 },
    {
      key: 'flap',
      uniforms: { uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nattribute vec3 aD; varying float vGo;'],
        [
          '#include <uv_vertex>',
          /* glsl */ `
            #include <uv_vertex>
            {
              vec2 q_ = uv;
              if ( aD.y > .5 ) q_.y = .5 + uv.y * .5;
              else q_ = vec2( 1. - uv.x, .5 - uv.y * .5 );
              vMapUv = vec2( ( aD.x + q_.x ) / 2., q_.y );
              vGo = aD.z;
            }
          `,
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying float vGo;',
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            float i_ = diffuseColor.r; // old: amber figures on black; new: dark figures on a lit plate
            diffuseColor.rgb = vec3( .02 );
            totalEmissiveRadiance = mix( vec3( .012 ) + i_ * vec3( .85, .40, .09 ),
                mix( vec3( .06, 1.35, .70 ), vec3( .0, .03, .025 ), i_ ), vGo ) * uGlow * mix( .25, 1., uNight );
          `,
        ],
      ],
    },
  );
  const flaps = instances(
    kit,
    half,
    flapM,
    Array.from({ length: NL }, () => new THREE.Matrix4()),
    null,
    { shadow: false, reflect: true },
  );
  G.add(flaps);
  const base = racks.map((q) => q.m.clone().multiply(mat4(0, h + 0.46, 0.2885)));
  const m1 = new THREE.Matrix4();
  const m2 = new THREE.Matrix4();
  const S = new THREE.Vector3();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const P0 = new THREE.Vector3();
  const put = (i, j, x, y, z, rx, bottom, sym, now) => {
    Q.setFromEuler(E.set(rx, 0, bottom ? Math.PI : 0, 'XYZ'));
    m1.compose(P0.set(x, y, z), Q, S.set(fw, fh / 2 - 0.003, 1));
    m2.multiplyMatrices(base[i], m1);
    flaps.setMatrixAt(i * 6 + j, m2);
    const o = (i * 6 + j) * 3;
    face2[o] = sym;
    face2[o + 1] = bottom ? -1 : 1;
    face2[o + 2] = now ? 1 : 0;
  };
  /** Draw rack i's display with its leaves t of the way down (0 = 11, 1 = 21). */
  const show = (i, t) => {
    const fall = (j, x, a, c, t2) => {
      const e = clamp(t2);
      const on = e > 0 && e < 1;
      put(i, j, x, 0.002, 0, 0, false, e > 0 ? c : a, e > 0);
      put(i, j + 1, x, -0.002, 0, 0, true, e >= 1 ? c : a, e >= 1);
      const k = e * e * (1.6 - 0.6 * e);
      if (!on) put(i, j + 2, x, 0.002, 0.001, 0, false, e > 0 ? c : a, e > 0);
      else if (k < 0.5) put(i, j + 2, x, 0.002, 0.004, k * Math.PI, false, a, false);
      else put(i, j + 2, x, -0.002, 0.004, (k - 1) * Math.PI, true, c, true);
    };
    fall(0, -0.206, 0, 1, t * 1.25);
    fall(3, 0.206, 0, 0, t * 1.25 - 0.25);
  };
  for (let i = 0; i < N; i++) show(i, 0);

  // ---- brass channels in the terraces with cables and a line of light, all running up into the house
  const flow = kit.glow(1.2);
  const uRun = { value: 0 }; // metres the light has run
  {
    const f0 = flow.onBeforeCompile;
    flow.onBeforeCompile = (sh) => {
      f0(sh);
      sh.uniforms.uRun = uRun;
      sh.uniforms.uGo = uGo;
      sh.uniforms.uNew = uNew;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vOP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('void main() {', 'varying vec3 vOP; uniform float uRun, uGo[ 15 ], uNew;\nvoid main() {')
        .replace(
          '#include <opaque_fragment>',
          /* glsl */ `
            #include <opaque_fragment>
            {
              float s_ = vOP.x - vOP.y * 1.5 - vOP.z * .4, p_ = pow( fract( ( s_ - uRun ) * .42 ), 5. );
              // along the racks the light takes the colour of the rack it passes
              vec2 v_ = vec2( vOP.x - ${RX}, ${RZ} - vOP.z );
              float r_ = length( v_ ), k_ = r_ < 21.6 ? 0. : r_ < 24.6 ? 1. : 2., n_ = uNew;
              if ( r_ < 27.7 ) {
                float x_ = atan( v_.x, v_.y ) * ( k_ < .5 ? 20.25 : k_ < 1.5 ? 23.2 : 26.2 )
                    - ( k_ < .5 ? -.35 : k_ < 1.5 ? 1.1 : .35 );
                n_ = uGo[ int( k_ * 5. + clamp( floor( x_ / 2.5 + 2.5 ), 0., 4. ) ) ];
              }
              gl_FragColor.rgb = mix( vec3( .9, .38, .08 ), vec3( .12, 1., .62 ), n_ ) * ( .22 + 3.2 * p_ );
            }
          `,
        );
    };
    flow.customProgramCacheKey = () => 'flowU';
  }
  const arcT = (r, y, rr, a1 = A0 - 0.02) =>
    turn(
      circle(rr, 5)
        .concat([[rr, 0]])
        .map(([x, z]) => [r + x, y + z]),
      26,
      { arc: a1 + A0 - 0.02, start: -Math.PI / 2 - A0 + 0.02, crease: 80 },
    );
  const aT = A0 - 0.055;
  for (const [k, q] of ROWS.entries()) {
    const r = q.r - 0.86;
    const y = q.y;
    b.push(RX, 0, RZ);
    b.add(
      'brass',
      turn(
        [
          [r + 0.17, y + 0.004],
          [r + 0.17, y + 0.035],
          [r + 0.145, y + 0.035],
          [r + 0.145, y + 0.008],
          [r - 0.145, y + 0.008],
          [r - 0.145, y + 0.035],
          [r - 0.17, y + 0.035],
          [r - 0.17, y + 0.004],
        ],
        48,
        { arc: A0 * 2 - 0.05, start: -Math.PI / 2 - A0 + 0.025 },
      ),
      [0, 0, 0],
      0xb58a52,
    );
    for (const [i, c] of [0x1d5560, 0xc06a1c, 0x2a2c30, 0x9a978f].entries())
      b.add('rubber', arcT(r - 0.1 + i * 0.052 + (i > 1 ? 0.04 : 0), y + 0.026, 0.017, aT), [0, 0, 0], c);
    b.add('flow', arcT(r + 0.012, y + 0.022, 0.048, aT), [0, 0, 0]);
    b.pop();
    const [x0, z0] = polar(r, aT);
    const [x1, z1] = polar(q.r1 + 0.03, aT);
    const [x2, z2] = polar(k < 2 ? ROWS[k + 1].r - 0.86 : 29.5, aT);
    const y2 = k < 2 ? ROWS[k + 1].y : 0;
    for (const [p, q2, ww] of [
      [[x0, y + 0.02, z0], [x1, y + 0.02, z1], 0.3],
      [[x1, y, z1], [x1, y2 + 0.03, z1], 0.3],
      [[x1, y2 + 0.02, z1], [x2, y2 + 0.02, z2], 0.3],
    ]) {
      b.beam('brass', p, q2, 0.34, 0.03, 0x87786a, 0.008);
      b.beam(
        'flow',
        [p[0], p[1] + 0.018, p[2] + 0.018],
        [q2[0], q2[1] + 0.018, q2[2] + 0.018],
        0.07,
        0.02,
        0xffffff,
        0,
      );
    }
  }
  {
    const [x, z] = polar(29.5, aT);
    b.beam('brass', [x, 0.02, z], [x, 0.02, -0.9], 0.34, 0.03, 0x87786a, 0.008);
    b.beam('flow', [x, 0.038, z], [x, 0.038, -0.9], 0.07, 0.02, 0xffffff, 0);
    b.beam('brass', [x, 0, -0.95], [x, 3.5, -0.95], 0.34, 0.05, 0x87786a, 0.008);
    b.beam('flow', [x, 0, -0.915], [x, 3.5, -0.915], 0.07, 0.02, 0xffffff, 0);
  }
  for (const q of racks) {
    b.push(q.x, q.y, q.z, q.a);
    for (const x of [-0.2, 0.2])
      b.add(
        'rubber',
        tube(
          [
            [x, 0.1, 0.44],
            [x, 0.1, 0.56],
            [x * 1.1, 0.04, 0.68],
            [x * 1.4, 0.03, 0.82],
          ],
          0.02,
          7,
          5,
        ),
        [0, 0, 0],
        x < 0 ? 0x1d5560 : 0x2a2c30,
      );
    b.pop();
  }
  // the trolley somebody left between the rows, laptop still open
  {
    const [x, z] = polar(21.05, 0.3);
    b.push(x, ROWS[0].y, z, -0.9);
    for (const s of [-1, 1])
      for (const q of [-1, 1]) {
        b.add('steel', cyl(0.014, 0.014, 0.86, 8), [s * 0.34, 0.08, q * 0.2], 0x9b9ea3);
        b.add('rubber', cyl(0.04, 0.04, 0.03, 12), [s * 0.34, 0.04, q * 0.2 - 0.015, 0, Math.PI / 2], 0x151515);
      }
    for (const y of [0.32, 0.92]) b.box('steel', 0.76, 0.03, 0.48, [0, y, 0], 0x8b8e93, 0.01);
    b.box('metal', 0.34, 0.015, 0.23, [-0.05, 0.945, 0.03], 0xa9adb2, 0.005);
    b.box('metal', 0.34, 0.22, 0.01, [-0.05, 1.055, -0.115, 0, -0.28], 0xa9adb2, 0.004);
    b.add('strip', new THREE.PlaneGeometry(0.31, 0.19), [-0.05, 1.057, -0.106, 0, -0.28], [0.1, 0.22, 0.2]);
    b.box('paint', 0.36, 0.17, 0.2, [0.08, 0.42, 0], 0xa33a1f, 0.02, 2);
    b.add('steel', new THREE.TorusGeometry(0.06, 0.008, 6, 14, Math.PI), [0.08, 0.505, 0], 0x222222);
    b.add('gloss', cyl(0.034, 0.042, 0.1, 16, 0.004), [0.25, 0.937, 0.08], 0xe9e2d4);
    b.pop();
  }

  // ---- the big display on the first floor: 11 and 21 with an arrow between them, and one lamp for every rack below
  const SX = 6.4;
  const SW = 13.2;
  const SH = 3.3;
  b.box('steel', SW + 0.3, SH + 0.24, 0.3, [SX, 5.78, 0.36], 0x24262a, 0.05, 2);
  {
    const t = canvasTex(2048, 512, (k) => {
      k.fillStyle = '#000';
      k.fillRect(0, 0, 2048, 512);
      k.textBaseline = 'alphabetic';
      k.globalCompositeOperation = 'lighter';
      const put = (str, px, x, c) => {
        k.font = `800 ${px}px ${FONT}`;
        k.fillStyle = c;
        k.fillText(str, x, 350);
        return x + k.measureText(str).width;
      };
      // red: what goes, blue: what comes, green: the arrow
      put('JAVA', 250, 90, '#ff00ff');
      put('11', 400, 770, '#ff0000');
      put('21', 400, 1520, '#0000ff');
      k.strokeStyle = '#00ff00';
      k.lineWidth = 46;
      k.beginPath();
      k.moveTo(1235, 210);
      k.lineTo(1440, 210);
      k.moveTo(1360, 125);
      k.lineTo(1445, 210);
      k.lineTo(1360, 295);
      k.stroke();
    });
    const m = new THREE.MeshBasicMaterial({ map: t });
    patch(m, {
      key: 'wall21',
      uniforms: { uGlow: U.uGlow, uGo, uNew },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uGo[ 15 ], uNew;',
        ],
        [
          '#include <opaque_fragment>',
          /* glsl */ `
            #include <opaque_fragment>
            {
              vec3 t_ = diffuseColor.rgb, a_ = vec3( 1., .52, .12 ), n_ = vec3( .05, 1., .52 );
              float both = min( t_.r, t_.b ), old = t_.r - both, neu = t_.b - both;
              vec3 c_ = both * mix( a_, vec3( .92, 1., .96 ), uNew ) + old * a_ * mix( 1., .17, uNew ) + neu * n_
                  * ( .04 + uNew + 7. * uNew * ( 1. - uNew ) );
              // the arrow runs while the work is going on and stays lit afterwards
              float go_ = 0., s_ = vMapUv.x * 17. - 1.;
              for ( int i = 0; i < 15; i ++ ) go_ += uGo[ i ] / 15.;
              float run = .5 + .5 * sin( vMapUv.x * 90. - uTime * 9. );
              c_ += t_.g * n_ * mix( .06, mix( .35 + .75 * run, 1., uNew ), smoothstep( 0., .05, go_ ) );
              if ( s_ > 0. && s_ < 15. ) {
                float on = uGo[ int( s_ ) ], u_ = abs( fract( s_ ) - .5 ),
                    b_ = smoothstep( .42, .39, u_ ) * smoothstep( .055, .065, vMapUv.y )
                    * smoothstep( .135, .125, vMapUv.y );
                c_ += b_ * mix( a_ * .5, n_ * 1.1, on );
              }
              // the lamps of the wall, seen only from near by
              vec2 l_ = vMapUv * vec2( 264., 66. ), w_ = fwidth( l_ );
              float d_ = smoothstep( .48, .30, length( fract( l_ ) - .5 ) );
              c_ *= mix( 1., d_ * 1.7, smoothstep( .5, .2, max( w_.x, w_.y ) ) );
              gl_FragColor.rgb = ( c_ * 1.5 + vec3( .010, .016, .022 ) ) * uGlow;
            }
          `,
        ],
      ],
    });
    const o = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), m);
    o.position.set(SX, 5.78, 0.52);
    o.layers.enable(REFLECT_LAYER);
    G.add(o);
  }

  const out = b.build(G, {
    mats: {
      soffit,
      soffitV: soffit,
      cut,
      cast,
      hall,
      oak,
      oakx: kit.M.deck,
      brass,
      rooms,
      clear,
      strip,
      sign,
      flow,
    },
  });
  if (out.clear) {
    out.clear.renderOrder = 4;
  }
  {
    const t = tuft(12, 0.3, 0.74);
    const m = instances(kit, t, leafMat(), T1, C1, { to: 1 });
    G.add(m);
  }

  // ---- night light on the ground, trees, things you can bump into
  const lampAt = (x, y, z, r, k, c) => {
    const [a, n] = toStop(x, z);
    W.lamp(a, y + FY, n, r, k, c);
  };
  lampAt(EX, 2.6, 2, 9, 0.7);
  lampAt(4, 2.8, 0, 9, 0.5);
  lampAt(13, 2.8, 0, 10, 0.5);
  lampAt(-16, 2.5, 7.5, 7, 0.4);
  const wall = (x0, z0, x1, z1, r = 0.5) => W.wall(...toStop(x0, z0), ...toStop(x1, z1), r);
  wall(-20, -14, -20, 6.9);
  wall(-20, 6.9, -12.9, 6.9);
  wall(-12.9, 6.9, -12.9, 10.4);
  wall(-6.1, 10.4, -6.1, 6.9);
  wall(-12.9, 10.9, -6.1, 10.9, 0.6);
  wall(22, 7.4, 22, -14);
  wall(-20, -14, 22, -14);
  {
    let p = polar(19, -A0);
    for (let i = 1; i <= 8; i++) {
      const q = polar(19, lerp(-A0, A0, i / 8));
      wall(...p, ...q, 0.4);
      p = q;
    }
    wall(...polar(19, -A0), -6.1, 6.9);
    wall(...polar(19, A0), 22, 7.4);
  }
  for (const [k, x, z, s, t] of [
    ['leafy', -24, 3, 0.62, 0.4],
    ['bloom', -27, -8, 0.7, 0.5],
    ['leafy', -21.5, 12.5, 0.42, 0.6],
    ['bloom', 19.5, 11.5, 0.4, 0.4],
  ])
    W.tree(k, ...toStop(x, z), s, x, t);

  // ---- the wave
  const L = W.light(...((q) => [q[0], 4.7, q[1]])(toStop(...polar(18.9, -A0))), 12, [1, 0.5, 0.14], 0.4);
  const LA = L.p.clone();
  const LB = W.world(...((q) => [q[0], 4.6, q[1]])(toStop(...polar(25, A0 * 0.8))));
  const T0 = 2.1;
  const order = racks.map((q, i) => T0 + (i % 5) * 0.32 + ((i / 5) | 0) * 1.65);
  const last = new Int8Array(N);
  const pos = racks.map((q) => W.world(...((v) => [v[0], q.y + FY + 2.75, v[1]])(toStop(q.x, q.z))));
  L.p.copy(LA).lerp(LB, 0.5);
  let T = -1;
  let done = false;
  const END = T0 + 1.28 + 3.3 + 1.4; // the wave waits until the card has settled, then takes about five seconds
  const apply = (t) => {
    for (let i = 0; i < N; i++) {
      const u = t - order[i];
      go[i] = uGo.value[i] = clamp(u / 0.95);
      show(i, clamp((u - 0.12) / 0.6));
    }
    aGo.needsUpdate = true;
    aD.needsUpdate = true;
    flaps.instanceMatrix.needsUpdate = true;
    uNew.value = smooth(END - 0.9, END - 0.2, t);
    const k = smooth(T0, END, t);
    L.c[0] = lerp(1, 0.2, k);
    L.c[1] = lerp(0.5, 1, k);
    L.c[2] = lerp(0.14, 0.78, k);
  };
  apply(-1);
  return {
    shot,
    visit(W2, instant) {
      if (instant) {
        T = -1;
        done = true;
        apply(99);
        L.p.copy(LA).lerp(LB, 0.5);
        L.k = 0.6;
        return;
      }
      if (T >= 0) return;
      T = 0;
      done = false;
      last.fill(0);
      apply(0);
    },
    tick(dt) {
      let sum = 0;
      for (let i = 0; i < N; i++) {
        sum += go[i] / N;
        const v = (1.2 + 15 * go[i]) * dt;
        for (let j = 0; j < NF; j++) {
          const o = i * NF + j;
          spin[o] = (spin[o] + v * (0.92 + 0.05 * j)) % 6.2832;
          goF[o] = go[i];
        }
      }
      uRun.value = (uRun.value + dt * (0.9 + 4.2 * sum)) % 1000;
      aS.needsUpdate = true;
      aF.needsUpdate = true;
      strip.userData.k.value = 0.9 + 0.9 * U.uNight.value;
      sign.userData.k.value = 0.8 + 0.9 * U.uNight.value;
      flow.userData.k.value = 0.7 + 0.8 * U.uNight.value;
      if (T >= 0) {
        const was = T;
        T += dt;
        apply(T);
        if (was < T0 && T >= T0) W.sound?.('whoosh', LA.x, LA.y, LA.z, 0.5);
        L.p.copy(LA).lerp(LB, smooth(T0, END - 0.6, T));
        L.k = 0.6 + 1.6 * smooth(T0, T0 + 0.8, T) * (1 - smooth(END - 1, END + 0.6, T));
        for (let i = 0; i < N; i++)
          if (!last[i] && T > order[i] + 0.45) {
            last[i] = 1;
            const p = pos[i];
            for (let j = 0; j < 7; j++)
              W.fx.emit({
                x: p.x + (Math.random() - 0.5) * 0.7,
                y: p.y + Math.random() * 0.4,
                z: p.z + (Math.random() - 0.5) * 0.7,
                vy: 0.8 + Math.random() * 1.4,
                vx: (Math.random() - 0.5) * 0.8,
                vz: (Math.random() - 0.5) * 0.8,
                size: 0.035,
                grow: -0.01,
                life: 1.1 + Math.random() * 0.8,
                color: [0.2, 1, 0.62],
                alpha: 1,
                glow: 3,
                kind: 1,
                wind: 0.2,
                drag: 1,
              });
            W.sound?.('clack', p.x, p.y, p.z, 0.5);
          }
        if (T > END + 1) {
          T = -1;
          done = true;
          apply(99);
          W.sound?.('chime', LB.x, LB.y, LB.z, 0.4);
        }
      }
    },
  };
}
