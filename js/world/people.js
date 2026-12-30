// People: lofted figures, posed while the world is built and moved in the vertex shader. Everybody at a stop is one
// mesh, and all stops share one material.
import * as THREE from 'three';
import { U, std } from '../gfx/shared.js';
import { plainDepth } from '../gfx/csm.js';
import { lin, REFLECT_LAYER } from './kit.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const UP = V(0, 1, 0);

// ---------------------------------------------------------------- what everybody shares

const ROWS = 96;
const WIDE = 16;
const table = new Float32Array(ROWS * WIDE * 4);
const uFolk = { value: new THREE.DataTexture(table, WIDE, ROWS, THREE.RGBAFormat, THREE.FloatType) };
// which stop cheers and since when, and the same for the one before: two of them are close to each other
const uGo = { value: new THREE.Vector4(-1, -99, -1, -99) };

// aJ: row in the table, limb (0 body, 1 left arm, 2 right arm), weight of the outer joint (head or elbow), of the inner
// one (spine or shoulder). aK: how much of the swaying a corner takes part in, how freely cloth hangs, glow.
const MOVE = /* glsl */ `
  attribute vec4 aJ;
  attribute vec3 aK;
  uniform highp sampler2D uFolk;
  uniform vec4 uGo;
  vec4 fk( int i ) { return texelFetch( uFolk, ivec2( i, int( aJ.x + .5 ) ), 0 ); }
  vec3 fq( vec4 q, vec3 v ) { return v + 2. * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
  // a share m of the turn q
  vec4 fpart( vec4 q, float m ) {
    float h = acos( clamp( q.w, -1., 1. ) ) * m, l = length( q.xyz );
    return l < 1e-4 ? vec4( 0., 0., 0., 1. ) : vec4( q.xyz * ( sin( h ) / l ), cos( h ) );
  }
  vec4 fvec( vec3 r ) { return normalize( vec4( r * .5, 1. ) ); }
  void fturn( vec4 q, vec3 c, inout vec3 p, inout vec3 n ) {
    p = c + fq( q, p - c );
    n = fq( q, n );
  }
  void folk( inout vec3 p, inout vec3 n ) {
    vec4 root = fk( 0 ), neck = fk( 1 ), spine = fk( 2 ), a3 = fk( 3 ), a4 = fk( 4 ), a5 = fk( 5 ), a6 = fk( 6 );
    vec4 b1 = fk( 11 ), b2 = fk( 12 ), b3 = fk( 13 ), b4 = fk( 14 ), eyes = fk( 15 );
    float ph = a4.w, t = uTime + ph * 40.;
    // now and then a gesture; everybody has an own period, and it wanders
    float c = fract( t / a3.w + .06 * sin( t * .17 + ph * 9. ) ), up = .9 / a3.w;
    float env = a6.w > 0. ? smoothstep( 0., up, c ) * ( 1. - smoothstep( a6.w, a6.w + up * 1.2, c ) ) : 0.;
    bool one = abs( uGo.x - neck.w ) < .5;
    if ( ( one || abs( uGo.z - neck.w ) < .5 ) && b3.w > 0. ) {
      float g = uTime - ( one ? uGo.y : uGo.w ) - fract( ph * 7.3 ) * .8;
      env = max( env, smoothstep( 0., .7, g ) * ( 1. - smoothstep( 5. + ph * 2., 6.3 + ph * 2., g ) ) );
    }
    float on = max( env, b1.w ), w = t * a5.w;
    if ( aJ.y > .5 ) {
      bool left = aJ.y < 1.5;
      vec4 S = left ? fk( 7 ) : fk( 9 ), E = left ? fk( 8 ) : fk( 10 );
      vec3 sp = left ? a3.xyz : a5.xyz, ep = left ? a4.xyz : a6.xyz, so = left ? b1.xyz : b3.xyz,
          eo = left ? b2.xyz : b4.xyz;
      float k = left ? 0. : .55;
      fturn( fpart( E, env * aJ.z ), ep, p, n );
      fturn( fvec( eo * sin( w + k ) * on * aJ.z ), ep, p, n );
      fturn( fpart( S, env * aJ.w ), sp, p, n );
      fturn( fvec( ( so * cos( w + k ) + vec3( .012 ) * sin( t * .9 + k * 4. ) ) * on * aJ.w ), sp, p, n );
    }
    // eyes: on the neighbour, on the work, and on the car when it comes near
    vec3 rw = ( modelMatrix * vec4( root.xyz, 1. ) ).xyz, to = vec3( uCar.x - rw.x, 0., uCar.y - rw.z );
    float d = length( to.xz ), near = smoothstep( 34., 20., d ) * b2.w;
    near *= smoothstep( -.55, -.1, sin( t * .37 + ph * 5. ) + ( b2.w > .95 ? 1. : 0. ) );
    to = to * mat3( modelMatrix );
    float yaw = atan( to.x, to.z + 1e-5 ) - root.w;
    yaw = atan( sin( yaw ), cos( yaw ) );
    near *= smoothstep( 2.5, 1.7, abs( yaw ) );
    yaw = clamp( yaw, -1.25, 1.25 );
    float turnTo = smoothstep( -.3, .3, sin( t * .43 + 2. * sin( t * .11 ) ) );
    float home = mix( eyes.x, eyes.y, turnTo ) + .05 * sin( t * .71 );
    yaw = mix( home, yaw, near );
    float nod = near * b4.w + eyes.z * sin( t * .53 ) + .02 * sin( t * 1.3 );
    vec3 side = vec3( cos( root.w ), 0., -sin( root.w ) );
    float body = aJ.y > .5 ? 1. : aJ.w;
    if ( aJ.y < .5 && aJ.z > 0. ) {
      fturn( fvec( side * nod * aJ.z ), neck.xyz, p, n );
      float h = yaw * .36 * aJ.z;
      fturn( vec4( 0., sin( h ), 0., cos( h ) ), neck.xyz, p, n );
    }
    float h = yaw * .14 * body;
    fturn( vec4( 0., sin( h ), 0., cos( h ) ), spine.xyz, p, n );
    // breath, and the weight going from one leg to the other
    vec3 fwd = vec3( sin( root.w ), 0., cos( root.w ) );
    float br = sin( t * ( 1.35 + .3 * ph ) );
    p += ( fwd * .0035 + vec3( 0., .004, 0. ) ) * br * body;
    float sw = sin( t * .31 + 1.4 * sin( t * .13 + ph * 6. ) );
    p += ( side * sw * spine.w + fwd * .3 * spine.w * sin( t * .23 + ph ) ) * aK.x;
    if ( aK.y > 0. ) p += ( side * sin( t * 1.9 + p.y * 5. ) + fwd * sin( t * 1.5 + p.y * 4. + 1. ) ) * .022 * aK.y;
  }
`;
const HEAD = `uniform float uTime;\nuniform vec4 uCar;\n${MOVE}`;
const own = { uFolk, uGo };
const shade = plainDepth.clone();
Object.assign(shade.uniforms, { uTime: U.uTime, uCar: U.uCar, ...own });
shade.vertexShader = /* glsl */ `
  ${HEAD}
  void main() {
    vec3 p = position, n = normal;
    folk( p, n );
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4( p, 1. );
    gl_Position.z = max( gl_Position.z, -gl_Position.w );
  }
`;
/** Forget the renderer that drew them: the table and the shadow shader outlive a world. */
export const freeFolk = () => {
  uFolk.value.dispose();
  shade.dispose();
};
const material = () =>
  std(
    { vertexColors: true, roughness: 0.86 },
    {
      key: 'folk',
      uniforms: own,
      vert: [
        ['#include <common>', `#include <common>\n${HEAD}\nvarying float vLit;\nvarying vec3 vRest;`],
        [
          '#include <beginnormal_vertex>',
          /* glsl */ `
            vec3 objectNormal = normal, fP = position;
            folk( fP, objectNormal );
            vLit = aK.z;
            vRest = position;
          `,
        ],
        ['#include <begin_vertex>', 'vec3 transformed = fP;'],
      ],
      frag: [
        ['#include <common>', '#include <common>\nvarying float vLit;\nvarying vec3 vRest;\nuniform float uGlow;'],
        // cloth falls in soft folds, mostly from top to bottom
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            #include <normal_fragment_maps>
            {
              vec2 q = vec2( vRest.x + vRest.z, vRest.y * .45 ) * 1.05;
              float a = textureLod( uNoise, q, 2. ).r, b = textureLod( uNoise, q + vec2( .014, 0. ), 2. ).r,
                  c = textureLod( uNoise, q + vec2( 0., .014 ), 2. ).r;
              normal = normalize( normal + vec3( a - b, a - c, 0. ) * 2. );
              diffuseColor.rgb *= .9 + .2 * a;
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor * vLit * uGlow;',
        ],
      ],
    },
  );

// ---------------------------------------------------------------- the body at rest, 1.72 m, looking along +z

// height, half width, half depth, middle from front to back
const MAN = [
  [0.83, 0.1, 0.075, -0.005],
  [0.87, 0.158, 0.108, -0.008],
  [0.95, 0.168, 0.112, -0.008],
  [1.05, 0.158, 0.106, 0],
  [1.15, 0.163, 0.11, 0.004],
  [1.25, 0.178, 0.118, 0.004],
  [1.33, 0.188, 0.115, 0],
  [1.395, 0.186, 0.096, -0.006],
  [1.425, 0.158, 0.08, -0.01],
  [1.45, 0.098, 0.068, -0.01],
  [1.472, 0.062, 0.058, -0.01],
];
const WOMAN = [
  [0.83, 0.1, 0.08, -0.008],
  [0.87, 0.162, 0.115, -0.012],
  [0.94, 0.176, 0.12, -0.012],
  [1.05, 0.138, 0.098, 0],
  [1.12, 0.132, 0.098, 0.002],
  [1.24, 0.156, 0.122, 0.012],
  [1.32, 0.162, 0.108, 0.004],
  [1.385, 0.16, 0.086, -0.006],
  [1.418, 0.135, 0.072, -0.01],
  [1.445, 0.082, 0.062, -0.01],
  [1.47, 0.052, 0.052, -0.01],
];
const SKULL = [
  [1.488, 0.016, 0.018, 0.054],
  [1.5, 0.038, 0.042, 0.04],
  [1.525, 0.055, 0.066, 0.022],
  [1.555, 0.065, 0.086, 0.007],
  [1.585, 0.071, 0.096, 0.002],
  [1.612, 0.074, 0.1, -0.001],
  [1.64, 0.077, 0.104, -0.003],
  [1.67, 0.075, 0.1, -0.005],
  [1.698, 0.062, 0.084, -0.007],
  [1.717, 0.038, 0.052, -0.009],
  [1.726, 0.012, 0.016, -0.01],
];
const at = (T, y) => {
  let i = 1;
  while (i < T.length - 1 && T[i][0] < y) i++;
  const k = Math.min(1, Math.max(0, (y - T[i - 1][0]) / (T[i][0] - T[i - 1][0])));
  return [1, 2, 3].map((j) => lerp(T[i - 1][j], T[i][j], k));
};
/** A point on the body: angle from the front towards the left hand, height, distance off the skin. */
const skinAt = (T, a, y, off = 0, e = 0.86) => {
  const [w, d, z] = at(T, y);
  const s = Math.sin(a);
  const c = Math.cos(a);
  return V(Math.sign(s) * Math.abs(s) ** e * (w + off), y, Math.sign(c) * Math.abs(c) ** e * (d + off) + z);
};
const ring = (n, f) => Array.from({ length: n }, (_, i) => f((i / n) * Math.PI * 2, i));
const dim = (c, k) => [c[0] * k, c[1] * k, c[2] * k];

/** Elbow or knee between a and b, bent towards `pole`. */
function joint(a, b, l1, l2, pole) {
  const d = b.clone().sub(a);
  const far = Math.min(d.length(), (l1 + l2) * 0.998);
  d.normalize();
  b.copy(a).addScaledVector(d, far);
  const x = (l1 * l1 - l2 * l2 + far * far) / (2 * far);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  const p = V(...pole);
  p.addScaledVector(d, -p.dot(d)).normalize();
  return a.clone().addScaledVector(d, x).addScaledVector(p, h);
}
/** Turn that carries axes (u, near v) into (u2, near v2). */
const basis = (u, v) => {
  const x = u.clone().normalize();
  const y = v.clone().addScaledVector(x, -v.dot(x)).normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
};
const between = (A, B) => {
  const q = Q().setFromRotationMatrix(B.multiply(A.clone().transpose()));
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  return q;
};

// ---------------------------------------------------------------- poses: metres from the spot between the feet, x left

const rest = (s) => [s * 0.222, 0.85, 0.045];
export const POSE = {
  stand: () => ({ hands: [rest(1), rest(-1)] }),
  pockets: () => ({
    hands: [
      [0.185, 0.93, 0.075],
      [-0.185, 0.93, 0.075],
    ],
    poles: [
      [1, 0, -0.9],
      [-1, 0, -0.9],
    ],
  }),
  // one hand in the pocket, the other explains
  talk: () => ({
    hands: [
      [0.2, 0.93, 0.07],
      [-0.17, 1.04, 0.24],
    ],
    poles: [
      [1, 0, -0.9],
      [-0.5, -0.6, -1],
    ],
    palms: [null, [0.6, 0.7, -0.2]],
    to: [null, [-0.27, 1.2, 0.3]],
    palmsTo: [null, [0.3, 0.9, -0.2]],
    osc: { f: 3.1, se: [0.1, 0.05, 0], ee: [0.16, 0.1, 0] },
    every: 9,
    duty: 0.5,
  }),
  both: () => ({
    hands: [
      [0.12, 1.05, 0.24],
      [-0.12, 1.03, 0.25],
    ],
    poles: [
      [0.6, -0.6, -1],
      [-0.6, -0.6, -1],
    ],
    palms: [
      [-0.7, 0.6, 0],
      [0.7, 0.6, 0],
    ],
    to: [
      [0.24, 1.17, 0.31],
      [-0.25, 1.15, 0.31],
    ],
    palmsTo: [
      [-0.4, 0.9, 0],
      [0.4, 0.9, 0],
    ],
    osc: { f: 2.6, se: [0.08, 0.06, 0], ee: [0.12, 0.08, 0] },
    every: 7,
    duty: 0.45,
  }),
  folded: (T) => ({
    hands: [
      [-0.02, 1.15, 0.065 + T],
      [0.03, 1.2, 0.09 + T],
    ],
    poles: [
      [1, -0.9, 0.1],
      [-1, -0.9, 0.1],
    ],
    palms: [
      [0, -0.2, -1],
      [0, -0.2, -1],
    ],
  }),
  hips: () => ({
    hands: [
      [0.185, 1.0, 0.045],
      [-0.185, 1.0, 0.045],
    ],
    poles: [
      [1, 0, -0.45],
      [-1, 0, -0.45],
    ],
    palms: [
      [-1, 0, 0],
      [1, 0, 0],
    ],
  }),
  wave: () => ({
    hands: [rest(1), rest(-1)],
    to: [null, [-0.33, 1.72, 0.12]],
    polesTo: [null, [-1, -0.5, -0.1]],
    palmsTo: [null, [0, 0, 1]],
    osc: { f: 6.4, ee: [0, 0, 0.62], se: [0, 0, 0.08] },
    every: 11,
    duty: 0.42,
  }),
  cheer: () => ({
    hands: [rest(1), rest(-1)],
    to: [
      [0.31, 1.84, 0.1],
      [-0.31, 1.84, 0.1],
    ],
    polesTo: [
      [1, 0, -0.1],
      [-1, 0, -0.1],
    ],
    palmsTo: [
      [0, 0, 1],
      [0, 0, 1],
    ],
    osc: { f: 7.2, se: [0.13, 0, 0.1], ee: [0.18, 0, 0.12], both: true },
    react: 1,
  }),
  clap: () => ({
    hands: [
      [0.075, 1.17, 0.29],
      [-0.075, 1.16, 0.29],
    ],
    poles: [
      [0.8, -0.8, -0.4],
      [-0.8, -0.8, -0.4],
    ],
    palms: [
      [-1, 0, 0],
      [1, 0, 0],
    ],
    dirs: [
      [-0.14, 0.55, 0.8],
      [0.14, 0.55, 0.8],
    ],
    osc: { f: 12.5, se: [0, 0.1, 0], ee: [0, 0.12, 0], both: true },
    every: 13,
    duty: 0.45,
  }),
  // both hands around a phone before the eyes
  photo: () => ({
    hands: [
      [0.1, 1.4, 0.3],
      [-0.1, 1.4, 0.3],
    ],
    poles: [
      [0.8, -1, 0],
      [-0.8, -1, 0],
    ],
    palms: [
      [-0.6, 0, 0.8],
      [0.6, 0, 0.8],
    ],
    dirs: [
      [-0.35, 0.9, 0.1],
      [0.35, 0.9, 0.1],
    ],
  }),
  hold: () => ({
    hands: [
      [0.11, 1.07, 0.25],
      [-0.12, 1.06, 0.25],
    ],
    poles: [
      [0.7, -0.6, -1],
      [-0.7, -0.6, -1],
    ],
    palms: [
      [-0.5, 0.85, 0],
      [0.5, 0.85, 0],
    ],
    nod: 0.42,
  }),
  // hands on the thighs
  sit: (T, seat) => ({
    hands: [
      [0.15, seat + 0.165, 0.27],
      [-0.15, seat + 0.165, 0.25],
    ],
    poles: [
      [0.7, 0.2, -1],
      [-0.7, 0.2, -1],
    ],
    palms: [
      [0, -1, 0],
      [0, -1, 0],
    ],
    lean: [0.2, 0, 0],
  }),
  sitTalk: (T, seat) => ({
    ...POSE.sit(T, seat),
    to: [null, [-0.2, seat + 0.42, 0.34]],
    polesTo: [null, [-0.7, -0.6, -0.6]],
    palmsTo: [null, [0.4, 0.8, 0.2]],
    osc: { f: 2.9, se: [0.1, 0.06, 0], ee: [0.14, 0.1, 0] },
    every: 10,
    duty: 0.45,
  }),
  // on the ground, legs crossed
  ground: () => ({
    pel: [0, 0.115, -0.05],
    feet: [
      [-0.13, 0.005, 0.27, -1.25, 0.25, 0.9],
      [0.13, 0.005, 0.33, 1.25, 0.25, -0.9],
    ],
    knees: [
      [1, 0.42, 0.55],
      [-1, 0.42, 0.55],
    ],
    hands: [
      [0.24, 0.3, 0.2],
      [-0.24, 0.3, 0.2],
    ],
    poles: [
      [0.8, 0, -1],
      [-0.8, 0, -1],
    ],
    palms: [
      [0, -1, 0],
      [0, -1, 0],
    ],
    lean: [0.22, 0, 0],
  }),
  // a long spoon in the right hand goes round, the left hand rests at the hip
  stir: () => ({
    hands: [
      [0.185, 1.0, 0.045],
      [-0.08, 1.13, 0.36],
    ],
    poles: [
      [1, 0, -0.45],
      [-1, -0.4, -0.5],
    ],
    palms: [
      [-1, 0, 0],
      [0.3, -0.5, 0.6],
    ],
    dirs: [null, [0.35, -0.2, 0.8]],
    osc: { f: 2.1, right: true, always: true, se: [0.1, 0.17, 0], ee: [0.14, 0.05, 0] },
    nod: 0.28,
    lean: [0.12, 0, 0],
  }),
  // forearms on a railing 1.05 m high
  rail: () => ({
    pel: [0.03, 0.905, -0.1],
    lean: [0.36, 0, 0],
    hands: [
      [-0.02, 1.12, 0.43],
      [0.03, 1.13, 0.46],
    ],
    poles: [
      [1, -0.6, -0.2],
      [-1, -0.6, -0.2],
    ],
    palms: [
      [0, -1, 0],
      [0, -1, 0],
    ],
    nod: -0.2,
  }),
  // reaching up with a lantern
  hang: () => ({
    hands: [
      [0.2, 1.3, 0.3],
      [-0.12, 1.72, 0.3],
    ],
    poles: [
      [0.8, -1, -0.2],
      [-1, -0.6, 0],
    ],
    palms: [
      [0, 0, 1],
      [0.4, 0, 1],
    ],
    lean: [-0.05, 0, 0],
    nod: -0.35,
  }),
  // one hand at the straps of the bag
  strap: () => ({
    hands: [
      [0.13, 1.24, 0.15],
      [-0.235, 0.87, 0.05],
    ],
    poles: [
      [0.8, -1, -0.4],
      [-0.5, 0, -1],
    ],
    palms: [[0, 0, -1], null],
  }),
  point: () => ({
    hands: [rest(1), [-0.2, 0.93, 0.07]],
    poles: [null, [-1, 0, -0.9]],
    to: [[0.3, 1.56, 0.42], null],
    polesTo: [[0.6, -1, 0], null],
    palmsTo: [[0, -1, 0.2], null],
    every: 13,
    duty: 0.38,
    osc: { f: 1.7, ee: [0.05, 0.05, 0], se: [0.03, 0.03, 0] },
  }),
};

// ---------------------------------------------------------------- building one person

class Body {
  constructor(out, id, o) {
    this.out = out;
    this.id = id;
    this.o = o;
  }
  /**
   * Rows of points become a closed skin. col and w: one entry per row, or a function (row, column); w = [limb, outer,
   * inner, sway, cloth, glow].
   */
  skin(rows, col, w, { a = false, b = false, open = false } = {}) {
    const O = this.out;
    const n = rows[0].length;
    const m = rows.length;
    const P = rows.flat();
    const C = (i, j) => (typeof col === 'function' ? col(i, j) : typeof col[0] === 'number' ? col : col[i]);
    const W = (i, j) => (typeof w === 'function' ? w(i, j) : typeof w[0] === 'number' ? w : w[i]);
    const c = [];
    const k = [];
    for (let i = 0; i < m; i++)
      for (let j = 0; j < n; j++) {
        c.push(C(i, j));
        k.push(W(i, j));
      }
    const I = [];
    const e = open ? n - 1 : n;
    for (let i = 0; i < m - 1; i++)
      for (let j = 0; j < e; j++) {
        const p = i * n + j;
        const q = i * n + ((j + 1) % n);
        I.push(p, q, p + n, q, q + n, p + n);
      }
    for (const [on, i, f] of [
      [a, 0, 1],
      [b, m - 1, 0],
    ]) {
      if (!on) continue;
      const mid = V();
      rows[i].forEach((p) => mid.add(p));
      P.push(mid.multiplyScalar(1 / n));
      c.push(C(i, 0));
      k.push(W(i, 0));
      const z = P.length - 1;
      for (let j = 0; j < n; j++) {
        const p = i * n + j;
        const q = i * n + ((j + 1) % n);
        if (f) I.push(q, p, z);
        else I.push(p, q, z);
      }
    }
    // normals: the sum of the faces around each corner; outwards is away from the middle of the row
    const N = P.map(() => V());
    let sign = 0;
    const u = V();
    const v = V();
    const mids = rows.map((r) => r.reduce((s, p) => s.add(p), V()).multiplyScalar(1 / n));
    for (let t = 0; t < I.length; t += 3) {
      const [x, y, z] = [I[t], I[t + 1], I[t + 2]];
      u.subVectors(P[y], P[x]);
      v.subVectors(P[z], P[x]);
      u.cross(v);
      N[x].add(u);
      N[y].add(u);
      N[z].add(u);
      const r = Math.floor(x / n);
      if (r < m) sign += u.dot(v.subVectors(P[x], mids[r]));
    }
    if (open) sign = open;
    const s = sign < 0 ? -1 : 1;
    const base = O.p.length / 3;
    const { M, rot } = this;
    P.forEach((p, i) => {
      const q = p.clone().applyMatrix4(M);
      const g = N[i].multiplyScalar(s);
      if (g.lengthSq() < 1e-20) g.set(0, 1, 0);
      g.normalize().applyQuaternion(rot);
      O.p.push(q.x, q.y, q.z);
      O.n.push(g.x, g.y, g.z);
      O.c.push(...c[i]);
      O.j.push(this.id, ...k[i].slice(0, 3));
      O.k.push(k[i][3], k[i][4] || 0, k[i][5] || 0);
    });
    for (let t = 0; t < I.length; t += 3)
      if (s > 0) O.i.push(base + I[t], base + I[t + 1], base + I[t + 2]);
      else O.i.push(base + I[t], base + I[t + 2], base + I[t + 1]);
  }
  /** A round limb along points; r: [[share of the way, half width, half depth], …] over the two bones. */
  limb(p, hinge, r, n, col, w, opt) {
    const [a, k, b] = p;
    const d1 = k.clone().sub(a);
    const d2 = b.clone().sub(k);
    const t1 = d1.clone().normalize();
    const t2 = d2.clone().normalize();
    const rows = r.map(([f, x, z = x, dx = 0, dz = 0]) => {
      const c = f < 1 ? a.clone().addScaledVector(d1, f) : k.clone().addScaledVector(d2, f - 1);
      const t = t1
        .clone()
        .lerp(t2, smooth(0.86, 1.14, f))
        .normalize();
      const X = hinge.clone().addScaledVector(t, -hinge.dot(t)).normalize();
      const Z = t.clone().cross(X);
      return ring(n, (q) =>
        c
          .clone()
          .addScaledVector(X, Math.cos(q) * x + dx)
          .addScaledVector(Z, Math.sin(q) * z + dz),
      );
    });
    this.skin(rows, col, w, opt);
  }
  /** An egg. */
  egg(c, r, col, w, n = 8, m = 5, map = (p) => p) {
    const rows = [];
    for (let i = 0; i <= m; i++) {
      const f = lerp(0.06, 0.94, i / m) * Math.PI;
      rows.push(
        ring(n, (q) =>
          map(
            V(
              c[0] + Math.sin(f) * Math.sin(q) * r[0],
              c[1] - Math.cos(f) * r[1],
              c[2] + Math.sin(f) * Math.cos(q) * r[2],
            ),
          ),
        ),
      );
    }
    this.skin(rows, col, w, { a: true, b: true });
  }
  /** A box with a size, a middle and a turn. */
  slab(size, c, q, col, w) {
    const [x, y, z] = size.map((s) => s / 2);
    // four sides with own corners, so that the edges stay sharp
    const f = (a) =>
      V(...a)
        .applyQuaternion(q)
        .add(V(...c));
    const face = (u, v, o, k) => {
      const g = [];
      for (const s of [-1, 1]) g.push([-1, 1].map((t) => f([0, 1, 2].map((i) => o[i] + u[i] * s + v[i] * t))));
      const n = V(...u).cross(V(...v));
      this.skin(g, k, w, { open: n.dot(V(...o)) > 0 ? -1 : 1 });
    };
    const K = typeof col[0] === 'number' ? [col, col] : col;
    for (const s of [-1, 1]) {
      face([x, 0, 0], [0, y, 0], [0, 0, z * s], s > 0 ? K[1] : K[0]);
      face([x, 0, 0], [0, 0, z], [0, y * s, 0], K[0]);
      face([0, y, 0], [0, 0, z], [x * s, 0, 0], K[0]);
    }
  }
}

/**
 * Put somebody into the lists. o: x, z, y (ground), yaw, tall, she, skin, hair, hairDo, top, topDo, legs, legsDo,
 * sleeve,
 * shoes, pose, seat ...
 */
function person(out, id, stop, o) {
  const T = o.she ? WOMAN : MAN;
  const B = new Body(out, id, o);
  const S = (o.tall || (o.she ? 1.6 : 1.72)) / 1.72;
  B.rot = Q().setFromAxisAngle(UP, o.yaw);
  B.M = new THREE.Matrix4().compose(V(o.x, o.y, o.z), B.rot, V(S, S, S));
  const pose = { ...POSE[o.pose || 'stand'](at(T, 1.18)[1], (o.seat || 0) / S), ...o.set };
  const sit = o.seat !== undefined;
  const k = o.leg || 1; // the leg that carries
  const seat = sit ? o.seat / S : 0;
  const pel = V(...(pose.pel || (sit ? [0, seat + 0.1, 0] : [k * 0.03, 0.921, 0])));
  const low = pel.clone().sub(V(0, 0.92, 0));
  const lean = pose.lean || (sit ? [0.12, 0, 0] : [0.02, 0, -k * 0.025]);
  const waist = V(0, 1, 0);
  const D = (p) => {
    const w = smooth(0.92, 1.3, p.y);
    const e = new THREE.Euler(lean[0] * w, lean[1] * w, lean[2] * w, 'YXZ');
    return p.sub(waist).applyEuler(e).add(waist).add(low);
  };
  const neck0 = V(0, 1.47, -0.012);
  const nod = o.nod ?? pose.nod ?? 0;
  const ne = new THREE.Euler(nod, 0, o.tilt || 0, 'YXZ');
  const H = (p) => {
    const w = smooth(1.46, 1.54, p.y);
    if (w > 0)
      p.sub(neck0)
        .applyEuler(new THREE.Euler(ne.x * w, 0, ne.z * w, 'YXZ'))
        .add(neck0);
    return D(p);
  };
  const skin = dim(lin(o.skin), 1.35);
  const hair = lin(o.hair ?? 0x14100e);
  const top = lin(o.top);
  const legs = lin(o.legs ?? 0x2a2f3a);
  const shoe = lin(o.shoes ?? 0x2b2320);
  const trim = lin(o.trim ?? 0xd9b060);
  const topDo = o.topDo || 'shirt';
  const legsDo = o.legsDo || 'trousers';
  const loose = topDo === 'hoodie' || topDo === 'jacket' ? 0.014 : topDo === 'kurta' ? 0.007 : 0.004;
  const sway = sit ? 0 : 1;
  const bodyW = (y) => [0, 0, smooth(0.92, 1.3, y), sway];
  const headW = (y) => [0, smooth(1.46, 1.54, y), 1, sway];

  // ---- trunk
  const hem = topDo === 'blouse' ? 1.1 : 0.83;
  const belt = o.tuck || o.apron ? 0.99 : 0.93;
  {
    // nothing is built that the skirt of a kurta or a sari hides anyway
    const ys = T.map((r) => r[0]).filter((y) => y >= (topDo === 'kurta' ? 0.93 : hem));
    if (topDo === 'blouse') ys.unshift(0.95, 1.06, 1.079, 1.081, 1.099, 1.101);
    else if (o.tuck || o.apron) ys.push(belt - 0.001, belt + 0.001);
    const rows = [];
    const cols = [];
    const ws = [];
    for (const y of [...new Set(ys)].sort((a, b) => a - b)) {
      const off = loose * smooth(1.47, 1.4, y) + (o.tuck && y > belt && y < 1.1 ? 0.007 : 0);
      rows.push(ring(13, (q) => D(skinAt(T, q, y, off))));
      cols.push((j) => {
        const below = topDo === 'blouse' ? y < 1.08 : topDo !== 'kurta' && y < belt;
        const c = below ? legs : topDo === 'blouse' && y < 1.105 ? skin : top;
        const side = Math.abs(Math.sin((j / 13) * Math.PI * 2));
        return dim(c, 1 - 0.32 * side ** 4 * smooth(1.38, 1.3, y) * smooth(0.98, 1.12, y));
      });
      ws.push(bodyW(y));
    }
    B.skin(rows, (i, j) => cols[i](j), ws, { a: true });
    if (topDo !== 'blouse' && topDo !== 'kurta' && !o.tuck && !o.apron) {
      // the shirt hangs over the belt
      const L = [
        [1.05, -0.002],
        [0.97, 0.012],
        [0.88, 0.026],
        [0.84, 0.028],
        [0.86, 0],
      ];
      B.skin(
        L.map(([y, d]) =>
          ring(13, (q) => D(skinAt(T, q, Math.max(y, 0.9), loose + d).add(V(0, Math.min(0, y - 0.9), 0)))),
        ),
        [top, top, dim(top, 0.96), dim(top, 0.88), dim(top, 0.3)],
        bodyW(0.9),
      );
    }
  }
  // neck and head
  {
    const r = o.she ? 0.043 : 0.052;
    const rows = [
      [1.44, r + 0.01],
      [1.47, r + 0.002],
      [1.53, r],
      [1.57, r],
    ].map(([y, w]) => ring(7, (q) => H(V(Math.sin(q) * w, y, Math.cos(q) * w - 0.012 + (y - 1.45) * 0.08))));
    B.skin(
      rows,
      [0.8, 0.85, 0.66, 0.6].map((k) => dim(skin, k)),
      [1.44, 1.47, 1.53, 1.57].map(headW),
    );
  }
  {
    const n = 12;
    const L = SKULL.filter((_, i) => i !== 9);
    const rows = L.map(([y, w, d, z]) =>
      ring(n, (q) => {
        const s = Math.sin(q);
        const c = Math.cos(q);
        // sockets under the brow, cheeks a little flat
        const f = c > 0 ? smooth(0.45, 0.85, c) * smooth(0.97, 0.8, c) : 0;
        const e = f * (smooth(1.585, 1.61, y) * smooth(1.64, 1.615, y)) * 0.012;
        return H(V(s * w * (o.she ? 0.95 : 1), y, c * (d - e) + z));
      }),
    );
    B.skin(
      rows,
      (i, j) => {
        const c = Math.cos((j / n) * Math.PI * 2);
        const y = L[i][0];
        const eye = c > 0.5 && c < 0.97 ? smooth(1.58, 1.61, y) * smooth(1.645, 1.615, y) : 0;
        return dim(skin, 1 - 0.3 * eye - (y < 1.52 ? 0.12 : 0));
      },
      (i) => headW(L[i][0]),
      { a: true, b: true },
    );
    const nz = [
      [1.63, 0.007, 0.098],
      [1.6, 0.011, 0.111],
      [1.582, 0.017, 0.121],
      [1.572, 0.013, 0.108],
    ];
    B.skin(
      nz.map(([y, w, z]) => [H(V(w, y, z - 0.014)), H(V(0, y, z)), H(V(-w, y, z - 0.014)), H(V(0, y, 0.07))]),
      [skin, skin, skin, dim(skin, 0.7)],
      [0, 1, 1, sway],
      { b: true },
    );
    if (o.hairDo !== 'long')
      for (const s of [-1, 1])
        B.egg([s * 0.077, 1.598, -0.006], [0.009, 0.03, 0.019], dim(skin, 0.86), [0, 1, 1, sway], 5, 2, H);
  }
  // hair: a shell over the skull that dives under the skin where the hairline is
  const do_ = o.hairDo || 'short';
  {
    const thick = { short: 0.013, crop: 0.006, curly: 0.026, bun: 0.01, long: 0.015, plait: 0.011 };
    const vol = thick[do_] ?? 0.012;
    const n = 12;
    const ys = [1.51, 1.56, 1.605, 1.64, 1.668, 1.698, 1.722, 1.738 + vol * 0.6];
    const lineAt = (q) => {
      const a = Math.abs(Math.atan2(Math.sin(q), Math.cos(q)));
      if (a < 0.9) return 1.672 - 0.012 * (a / 0.9) ** 2 - (do_ === 'curly' ? 0.012 : 0);
      if (a < 1.5) return lerp(1.655, o.she ? 1.59 : 1.585, smooth(0.9, 1.45, a));
      return lerp(1.6, o.she ? 1.5 : 1.52, smooth(1.5, 2.2, a));
    };
    const rows = ys.map((y) =>
      ring(n, (q, j) => {
        const [w, d, z] = at(SKULL, Math.min(y, 1.715));
        const cut = y > 1.73 ? 0.45 : 1;
        const on = smooth(lineAt(q) - 0.012, lineAt(q) + 0.012, y);
        const lump = do_ === 'curly' ? 0.005 * Math.sin(j * 2.4 + y * 90) : 0.002 * Math.sin(j * 1.9 + y * 40);
        const off = lerp(-0.012, vol + lump + (Math.cos(q) > 0.3 && y > 1.68 ? vol * 0.35 : 0), on);
        return H(V(Math.sin(q) * (w * cut + off), y, Math.cos(q) * (d * cut + off) + z));
      }),
    );
    B.skin(rows, (i, j) => dim(hair, 0.85 + 0.3 * ((j * 7) % 3) * 0.5), ys.map(headW), { b: true });
    if (do_ === 'bun') B.egg([0, 1.615, -0.128], [0.04, 0.04, 0.034], hair, [0, 1, 1, sway], 8, 4, H);
    if (do_ === 'long' || do_ === 'plait') {
      const thin = do_ === 'plait';
      const L = thin
        ? [
            [1.6, 0.034, 0.03, -0.1],
            [1.54, 0.026, 0.024, -0.105],
            [1.46, 0.024, 0.021, -0.1],
            [1.36, 0.022, 0.019, -0.125],
            [1.24, 0.02, 0.017, -0.13],
            [1.12, 0.017, 0.015, -0.12],
            [1.05, 0.008, 0.008, -0.115],
          ]
        : [
            [1.64, 0.072, 0.03, -0.075],
            [1.56, 0.082, 0.04, -0.07],
            [1.48, 0.085, 0.036, -0.082],
            [1.4, 0.082, 0.026, -0.105],
            [1.3, 0.068, 0.018, -0.122],
            [1.22, 0.045, 0.01, -0.122],
          ];
      B.skin(
        L.map(([y, w, d, z]) =>
          ring(8, (q) => {
            const p = V(Math.sin(q) * w, y, Math.cos(q) * d + z);
            return y > 1.5 ? H(p) : D(p);
          }),
        ),
        L.map((_, i) => dim(hair, thin && i % 2 ? 0.8 : 1.1)),
        L.map(([y]) => [0, lerp(0.45, 1, smooth(1.36, 1.56, y)), 1, sway, smooth(1.42, 1.2, y) * 0.35]),
        { a: true, b: true },
      );
    }
  }
  if (o.beard) {
    // from the ears round the jaw; it leaves the mouth free, or it would look like a mask. Above it the moustache
    const col = lin(o.beardCol ?? o.hair ?? 0x14100e);
    const T = [0, 0.12, 0.32, 0.56, 0.8, 1];
    B.skin(
      T.map((t) =>
        ring(16, (q) => {
          const c = Math.cos(q);
          const a = Math.abs(Math.atan2(Math.sin(q), c));
          const y = lerp(1.482, 1.534 + 0.03 * smooth(0.22, 0.5, a) + 0.036 * smooth(0.5, 1.3, a), t);
          const [w, d, z] = at(SKULL, Math.max(y, 1.49));
          const off = lerp(-0.009, o.beard, smooth(-0.3, 0.05, c) * smooth(1, 0.7, t));
          return H(V(Math.sin(q) * (w + off), y, c * (d + off) + z));
        }),
      ),
      (i) => dim(col, 0.8 + 0.2 * T[i]),
      [0, 1, 1, sway],
      { a: true },
    );
    for (const s of [-1, 1])
      B.egg([s * 0.017, 1.561, 0.093], [0.021, 0.0062, 0.0085], dim(col, 1.08), [0, 1, 1, sway], 6, 3, H);
  }
  // on the head: cap or turban
  if (o.cap) {
    const c = lin(o.cap);
    const ys = [
      [1.655, 0.02],
      [1.69, 0.021],
      [1.722, 0.022],
      [1.748, 0.012],
    ];
    B.skin(
      ys.map(([y, off], i) =>
        ring(12, (q) => {
          const [w, d, z] = at(SKULL, Math.min(1.7, y - 0.02));
          const g = [1, 1, 0.86, 0.5][i];
          return H(V(Math.sin(q) * (w + off) * g, y, Math.cos(q) * (d + off) * g + z));
        }),
      ),
      c,
      [0, 1, 1, sway],
      { b: true },
    );
    const visor = [0.07, 0.115, 0.155, 0.17].map((z, i) =>
      ring(8, (q) =>
        H(
          V(
            Math.sin(q) * [0.085, 0.082, 0.062, 0.03][i],
            1.668 - i * 0.004 - 0.012 * Math.sin(q) ** 2 + Math.cos(q) * 0.005,
            z,
          ),
        ),
      ),
    );
    B.skin(visor, dim(c, 0.8), [0, 1, 1, sway], { b: true });
  }
  if (o.turban) {
    const c = lin(o.turban);
    const ys = [1.638, 1.655, 1.685, 1.715, 1.745, 1.77, 1.785];
    const off = [0.012, 0.038, 0.052, 0.052, 0.04, 0.0, -0.04];
    B.skin(
      ys.map((y, i) =>
        ring(14, (q) => {
          const wrap = 0.009 * Math.sin(q * 3 + i * 2.1) * (i ? 1 : 0.2);
          const r = off[i] + wrap;
          const lift = 0.012 * (Math.cos(q) + Math.sin(q));
          return H(V(Math.sin(q) * (0.078 + r), y + lift, Math.cos(q) * (0.1 + r)));
        }),
      ),
      (i, j) => dim(c, 0.72 + 0.34 * ((i * 3 + j * 2) % 5) * 0.25),
      [0, 1, 1, sway],
      { b: true },
    );
    // the free end hangs down the back
    B.skin(
      [
        [1.7, -0.13],
        [1.6, -0.15],
        [1.45, -0.145],
        [1.28, -0.15],
        [1.14, -0.145],
      ].map(([y, z], i) =>
        ring(6, (q) => {
          const p = V(Math.sin(q) * (0.035 + i * 0.008), y, z + Math.cos(q) * 0.007);
          return i < 2 ? H(p) : D(p);
        }),
      ),
      dim(c, 0.9),
      [0, 1, 2, 3, 4].map((i) => [0, [1, 1, 0.6, 0.3, 0.2][i], 1, sway, i * 0.2]),
      { b: true },
    );
  }

  // ---- legs
  const hips = [1, -1].map((s) => V(s * 0.09, 0.9, -0.004).add(low));
  const feet =
    pose.feet ||
    (sit
      ? [1, -1].map((s) => [s * 0.13, 0, 0.44 + s * k * 0.05, s * 0.18])
      : [1, -1].map((s) => (s === k ? [s * 0.07, 0, -0.01, s * 0.14] : [s * 0.135, 0, 0.055, s * 0.34])));
  const poles = pose.knees || (sit ? [1, -1].map((s) => [s * 0.12, 1, 0.6]) : [1, -1].map((s) => [s * 0.25, 0, 1]));
  const ank = feet.map(([x, y, z]) => V(x, y + 0.085, z));
  const knee = hips.map((h, i) => joint(h, ank[i], 0.42, 0.415, poles[i]));
  const legR =
    legsDo === 'salwar'
      ? [0.1, 0.105, 0.098, 0.09, 0.082, 0.074, 0.044]
      : legsDo === 'slim'
        ? [0.086, 0.08, 0.064, 0.056, 0.054, 0.044, 0.038]
        : [0.086, 0.086, 0.074, 0.069, 0.068, 0.064, 0.063];
  const skirted = legsDo === 'sari';
  const legW = (p) => [0, 0, 0, sit ? 0 : smooth(0.05, 0.92, p)];
  [0, 1].forEach((i) => {
    const s = i ? -1 : 1;
    if (!skirted) {
      const hinge = knee[i].clone().sub(hips[i]).cross(ank[i].clone().sub(knee[i]));
      if (hinge.lengthSq() < 1e-5) hinge.set(1, 0, 0);
      const f = [0.02, 0.4, 0.86, 1, 1.18, 1.6, 2.02];
      const shape = f.map((q, j) => [q, legR[j] * (o.she ? 0.95 : 1), legR[j] * 1.04]);
      const cloth = (j) => dim(legs, j === 6 ? 0.8 : j === 0 ? 0.7 : 1);
      B.limb([hips[i], knee[i], ank[i]], hinge.normalize(), shape, 7, cloth, (j) => {
        const q = f[j];
        return legW(q < 1 ? lerp(hips[i].y, knee[i].y, q) : lerp(knee[i].y, ank[i].y, q - 1));
      });
    }
    // shoe: slices from heel to toe, flat below
    const [x, y, z, yaw = 0, pitch = 0, roll = 0] = feet[i];
    const e = new THREE.Euler(pitch, yaw, roll, 'YXZ');
    const cut = [
      [-0.066, 0.024, 0.06],
      [-0.045, 0.036, 0.115],
      [0.02, 0.039, 0.115],
      [0.075, 0.044, 0.074],
      [0.135, 0.046, 0.054],
      [0.17, 0.034, 0.042],
    ];
    B.skin(
      cut.map(([l, w, h]) =>
        ring(6, (q) => {
          const p = V(
            Math.sign(Math.cos(q)) * Math.abs(Math.cos(q)) ** 0.7 * w - s * smooth(0.05, 0.18, l) * 0.008,
            h * 0.5 + Math.sign(Math.sin(q)) * Math.abs(Math.sin(q)) ** 0.6 * h * 0.5 - 0.085,
            l,
          );
          return p.applyEuler(e).add(V(x, y + 0.085, z));
        }),
      ),
      shoe,
      [0, 0, 0, 0],
      { a: true, b: true },
    );
  });
  // cloth around both legs: kurta to the knee, sari to the feet
  if (skirted || topDo === 'kurta') {
    const full = skirted;
    const mid = (a, b) => a.clone().add(b).multiplyScalar(0.5);
    const p0 = mid(...hips);
    const p1 = mid(...knee);
    const p2 = mid(...ank);
    const wk = Math.abs(knee[0].x - knee[1].x) / 2 + (full ? 0 : legR[2] - 0.078);
    const wa = Math.abs(ank[0].x - ank[1].x) / 2;
    const dk = (sit ? 0 : Math.abs(knee[0].z - knee[1].z) / 2) + (full ? 0.112 : legR[2] + 0.03);
    const end = full ? 1 : (o.hem ?? 0.92);
    const L = [
      [p0.clone().add(V(0, 0.1, 0)), (o.she ? 0.158 : 0.166) + 0.012, sit ? 0.105 : 0.12],
      [p0.clone().add(V(0, 0.02, 0)), 0.188, sit ? 0.112 : 0.132],
      [p0.clone().lerp(p1, 0.35), lerp(0.188, wk + 0.1, 0.4), lerp(sit ? 0.112 : 0.132, dk, 0.4)],
      [p0.clone().lerp(p1, 0.7), lerp(0.185, wk + 0.1, 0.8), lerp(0.132, dk, 0.8)],
      [p0.clone().lerp(p1, end), wk + 0.1, dk],
    ];
    if (full)
      L.push(
        [p1.clone().lerp(p2, 0.3), lerp(wk, wa, 0.3) + 0.1, 0.12],
        [p1.clone().lerp(p2, 0.8), wa + 0.105, 0.13],
        [p1.clone().lerp(p2, 0.82), wa + 0.105, 0.13],
        [p1.clone().lerp(p2, 1.1), wa + 0.115, 0.14],
      );
    const pts = L.map((q) => q[0]);
    const t = pts.map((p, i) =>
      pts[Math.min(i + 1, pts.length - 1)]
        .clone()
        .sub(pts[Math.max(0, i - 1)])
        .normalize(),
    );
    const n = 16;
    const rows = L.map(([c, w, d], i) => {
      const X = V(1, 0, 0).addScaledVector(t[i], -t[i].x).normalize();
      const Z = t[i].clone().cross(X);
      const ruffle = (full ? 0.011 : 0.006) * smooth(1, L.length - 1, i);
      return ring(n, (q, j) => {
        const g = ruffle * (j % 2 ? 1 : -1);
        const s = Math.sin(q);
        const cc = Math.cos(q);
        return c
          .clone()
          .addScaledVector(X, Math.sign(s) * Math.abs(s) ** 0.85 * (w + g))
          .addScaledVector(Z, Math.sign(cc) * Math.abs(cc) ** 0.85 * (d + g));
      });
    });
    const c = full ? legs : top;
    B.skin(
      rows,
      (i, j) => {
        const fold = j % 2 ? 1.04 : lerp(1, 0.78, smooth(1, L.length - 1, i));
        return dim(full && i > 6 ? trim : c, fold * (i ? 1 : 0.9));
      },
      (i) => [...legW(pts[i].y).slice(0, 4), sit ? 0 : smooth(2, L.length - 1, i) * 0.3],
    );
    // dark inside, seen from below and at the hem
    const edge = rows[rows.length - 1];
    const inner = edge.map((p) =>
      p
        .clone()
        .lerp(pts[pts.length - 1], 0.25)
        .add(V(0, 0.05, 0)),
    );
    B.skin([edge, inner], dim(c, 0.25), [...legW(pts[pts.length - 1].y).slice(0, 4), sit ? 0 : 0.3], { b: true });
  }

  // ---- arms, at rest and at the height of the gesture
  const sh = [1, -1].map((s) => D(V(s * (o.she ? 0.15 : 0.174), 1.372, -0.006)));
  const l1 = 0.285;
  const l2 = 0.25;
  const wide = o.she ? 0.87 : 1;
  const row = [];
  const arms = [0, 1].map((i) => {
    const s = i ? -1 : 1;
    const pole = (pose.poles && pose.poles[i]) || [s * 0.22, 0, -1];
    const make = (h, pl, palm) => {
      const w = V(...h);
      const e = joint(sh[i], w, l1, l2, pl);
      const u = e.clone().sub(sh[i]);
      const f = w.clone().sub(e);
      const p = palm ? V(...palm) : V(-s, 0, 0.25);
      if (Math.abs(p.clone().normalize().dot(f.clone().normalize())) > 0.97) p.add(V(0, 0.4, 0.4));
      // the crook of the elbow keeps the sleeve from twisting
      let c = u.clone().cross(f);
      if (c.lengthSq() < 1e-6) c = V(...pl).cross(f);
      return { w, e, u, f, U: basis(u, c), F: basis(f, p), hinge: c.normalize(), palm: p };
    };
    const A = make(pose.hands[i], pole, pose.palms && pose.palms[i]);
    const to = pose.to && pose.to[i];
    let qs = Q();
    let qe = Q();
    if (to) {
      const Z = make(to, pose.polesTo?.[i] || pole, pose.palmsTo?.[i] || pose.palms?.[i]);
      qs = between(A.U, Z.U);
      qe = qs.clone().invert().multiply(between(A.F, Z.F));
      if (qe.w < 0) qe.set(-qe.x, -qe.y, -qe.z, -qe.w);
    }
    const side = i + 1;
    const p = [sh[i], A.e, A.w];
    const el = (f) => smooth(0.8, 1.2, f);
    const W = (f) => [side, el(f), 1, sway];
    const sl = o.sleeve ?? 2;
    const R = (f) => {
      const T2 = [
        [-0.15, 0.016],
        [-0.09, 0.042],
        [0.06, 0.056],
        [0.3, 0.054],
        [0.8, 0.045],
        [1, 0.043],
        [1.2, 0.044],
        [1.6, 0.036],
        [1.98, 0.028],
      ];
      let q = 1;
      while (q < T2.length - 1 && T2[q][0] < f) q++;
      return lerp(T2[q - 1][1], T2[q][1], (f - T2[q - 1][0]) / (T2[q][0] - T2[q - 1][0])) * wide;
    };
    const all = [-0.15, -0.09, 0.06, 0.8, 1, 1.2, 1.6, 1.98];
    if (sl > 0) {
      const pad = topDo === 'hoodie' || topDo === 'jacket' ? 0.013 : topDo === 'kurta' ? 0.011 : 0.007;
      const f = all.filter((q) => q < sl - 0.05);
      f.push(Math.min(sl, 1.97));
      B.limb(
        p,
        A.hinge,
        f.map((q) => [q, R(q) + pad * smooth(-0.1, 0.4, q)]),
        7,
        (j) => dim(top, j === f.length - 1 ? 0.8 : 1),
        (j) => W(f[j]),
        { a: true, b: true },
      );
    }
    if (sl < 1.9) {
      const f = [sl - 0.1, ...all.filter((q) => q > sl)];
      B.limb(
        p,
        A.hinge,
        f.map((q) => [q, R(q)]),
        7,
        (j) => dim(skin, j ? 1 : 0.7),
        (j) => W(f[j]),
        { a: sl <= 0 },
      );
    }
    // mitten and thumb
    const f = A.f.clone().normalize();
    const pn = A.palm.clone().addScaledVector(f, -A.palm.dot(f)).normalize();
    // the hand gives way a little towards the palm
    const bend = pose.bend ?? 0.18;
    const dir = pose.dirs && pose.dirs[i];
    const hd = dir ? V(...dir).normalize() : f.clone().addScaledVector(pn, bend).normalize();
    const pn2 = A.palm.clone().addScaledVector(hd, -A.palm.dot(hd)).normalize();
    const X = hd.clone().cross(pn2);
    const g = 0.94 * (o.she ? 0.9 : 1);
    const slice = (l, w, d, curl) =>
      ring(7, (q) =>
        A.w
          .clone()
          .addScaledVector(hd, l * g)
          .addScaledVector(pn2, (curl + Math.sin(q) * d) * g)
          .addScaledVector(X, Math.cos(q) * w * g),
      );
    const hw = [side, 1, 1, sway];
    B.skin(
      [
        slice(-0.02, 0.026, 0.021, 0),
        slice(0.03, 0.035, 0.019, 0),
        slice(0.085, 0.043, 0.018, 0.004),
        slice(0.13, 0.039, 0.014, 0.016),
        slice(0.158, 0.027, 0.01, 0.028),
      ],
      [skin, skin, dim(skin, 1.03), dim(skin, 0.95), dim(skin, 0.95)],
      hw,
      { b: true },
    );
    // the thumb is on the side that points forward when the arm hangs
    const ts = X.dot(V(0, 0, 1)) + X.dot(V(0, 0.6, 0)) >= 0 ? 1 : -1;
    const th = (l, x, r, dn) =>
      ring(5, (q) =>
        A.w
          .clone()
          .addScaledVector(hd, (l + Math.cos(q) * r * 0.4) * g)
          .addScaledVector(X, ts * (x + Math.cos(q) * r) * g)
          .addScaledVector(pn2, (dn + Math.sin(q) * r) * g),
      );
    B.skin([th(0.03, 0.022, 0.014, 0.004), th(0.07, 0.046, 0.0125, 0.012), th(0.105, 0.055, 0.008, 0.018)], skin, hw, {
      b: true,
    });
    row.push({ s: sh[i], e: A.e, qs, qe });
    return { ...A, hd, pn: pn2, X, hw };
  });

  // ---- what is worn over it
  const patch = (a0, a1, na, y0, y1, off, c, w = bodyW) => {
    const ys = [y0, ...T.map((r) => r[0]).filter((y) => y > y0 + 0.01 && y < y1 - 0.01), y1];
    const rows = ys.map((y) =>
      Array.from({ length: na + 1 }, (_, j) => {
        const a = lerp(a0(y), a1(y), j / na);
        return D(skinAt(T, a, y, off));
      }),
    );
    B.skin(rows, c, (i) => w(ys[i]), { open: 1 });
  };
  /** A band of cloth along points of the body: [angle, height, distance, half width]. */
  const band = (L, thick, c, w) => {
    const P = L.map(([a, y, off]) => skinAt(T, a, y, off));
    const mid = P.map((p, i) =>
      P[Math.min(i + 1, P.length - 1)]
        .clone()
        .sub(P[Math.max(0, i - 1)])
        .normalize(),
    );
    B.skin(
      P.map((p, i) => {
        const [a, y] = L[i];
        const n = V(Math.sin(a), y > 1.42 ? 1.4 : 0, Math.cos(a)).normalize();
        const X = mid[i].clone().cross(n).normalize();
        return ring(6, (q) =>
          D(
            p
              .clone()
              .addScaledVector(X, Math.cos(q) * L[i][3])
              .addScaledVector(n, Math.sin(q) * thick),
          ),
        );
      }),
      c,
      w || ((i) => bodyW(L[i][1])),
      { a: true, b: true },
    );
  };
  if (topDo === 'shirt' || topDo === 'kurta' || topDo === 'jacket' || topDo === 'hoodie') {
    // collar
    const c = dim(top, topDo === 'jacket' ? 0.8 : 1.12);
    const r = (o.she ? 0.056 : 0.064) + (topDo === 'hoodie' ? 0.012 : 0);
    const rows = [
      [1.45, 0.014],
      [1.488, 0.003],
      [1.47, -0.01],
    ].map(([y, d]) =>
      ring(10, (q) => {
        const c = Math.cos(q);
        return D(V(Math.sin(q) * (r + d), y - 0.022 * Math.max(0, c), c * (r + d - 0.002) - 0.01));
      }),
    );
    B.skin(rows, [c, c, dim(c, 0.4)], [0, 0.12, 1, sway]);
  }
  if (topDo === 'hoodie') B.egg([0, 1.448, -0.088], [0.1, 0.05, 0.055], dim(top, 0.9), [0, 0.1, 1, sway], 10, 5, D);
  if (topDo === 'jacket' || o.placket) {
    // an open collar: a V, widest at the neck. Half its width in metres becomes an angle around the body.
    const half = (y) => {
      const x = lerp(0.004, o.she ? 0.06 : 0.072, (y - 1.13) / 0.32) / (at(T, y)[0] + loose + 0.012);
      return Math.asin(Math.min(1, x) ** (1 / 0.86));
    };
    patch((y) => -half(y), half, 4, 1.13, 1.45, loose + 0.012, lin(o.placket ?? 0xe6e2d8));
  }
  if (o.apron) {
    const c = lin(o.apron);
    patch(
      (y) => -lerp(1.3, 0.6, smooth(1.02, 1.3, y)),
      (y) => lerp(1.3, 0.6, smooth(1.02, 1.3, y)),
      6,
      0.88,
      1.33,
      loose + 0.012,
      c,
    );
    // its skirt hangs free of the thighs
    const y0 = low.y + 0.88;
    B.skin(
      [0.06, -0.12, -0.36].map((h, i) =>
        Array.from({ length: 7 }, (_, j) => {
          const a = lerp(-1.1, 1.1, j / 6);
          const z = Math.cos(a) * (0.146 + i * 0.016) + low.z + 0.004;
          return V(Math.sin(a) * (0.198 + i * 0.012) + low.x, y0 + h, z);
        }),
      ),
      [c, c, dim(c, 0.92)],
      (i) => [0, 0, 0, 0.9 - i * 0.2, i * 0.15],
      { open: 1 },
    );
    for (const s of [-1, 1])
      band(
        [
          [s * 0.5, 1.33, 0.012, 0.012],
          [s * 0.7, 1.42, 0.012, 0.012],
          [s * 2.2, 1.45, 0.012, 0.012],
        ],
        0.004,
        c,
      );
  }
  if (o.dupatta) {
    // over both shoulders, in a bow across the chest
    const c = lin(o.dupatta);
    const half = [
      [0, 1.265, 0.022, 0.06],
      [0.5, 1.29, 0.022, 0.06],
      [0.85, 1.36, 0.02, 0.055],
      [1.15, 1.415, 0.02, 0.055],
      [1.75, 1.438, 0.022, 0.06],
      [2.25, 1.405, 0.022, 0.065],
      [2.55, 1.28, 0.022, 0.075],
      [2.62, 1.12, 0.03, 0.08],
      [2.64, 0.94, 0.04, 0.085],
    ];
    const L = [
      ...half
        .slice(1)
        .reverse()
        .map(([a, ...q]) => [-a, ...q]),
      ...half,
    ];
    band(
      L,
      0.007,
      (i) => dim(i === 0 || i === 16 ? trim : c, i % 2 ? 0.86 : 1.05),
      (i) => {
        return [0, 0, bodyW(L[i][1])[2], sway, smooth(4, 8, Math.abs(i - 8)) * 0.8];
      },
    );
  }
  if (legsDo === 'sari') {
    const L = [
      [-1.2, 0.98, 0.016, 0.075],
      [-0.65, 1.08, 0.022, 0.085],
      [-0.2, 1.17, 0.026, 0.09],
      [0.2, 1.25, 0.026, 0.088],
      [0.6, 1.33, 0.024, 0.08],
      [1.05, 1.405, 0.022, 0.07],
      [1.75, 1.435, 0.024, 0.07],
      [2.4, 1.37, 0.022, 0.08],
      [2.65, 1.15, 0.03, 0.095],
      [2.7, 0.96, 0.04, 0.1],
      [2.7, 0.94, 0.04, 0.1],
      [2.72, 0.86, 0.045, 0.1],
    ];
    band(
      L,
      0.009,
      (i, j) => dim(i > 9 || j === 3 ? trim : legs, j % 2 ? 0.86 : 1.06),
      (i) => [0, 0, bodyW(L[i][1])[2], sway, smooth(6, 11, i) * 0.9],
    );
  }
  if (o.pack) {
    const c = lin(o.pack);
    const rows = [
      [0.98, 0.1, 0.045],
      [1.0, 0.135, 0.07],
      [1.12, 0.145, 0.082],
      [1.28, 0.14, 0.075],
      [1.4, 0.12, 0.058],
      [1.44, 0.07, 0.03],
    ].map(([y, w, d]) =>
      ring(12, (q) => {
        const s = Math.sin(q);
        const cc = Math.cos(q);
        return D(V(Math.sign(s) * Math.abs(s) ** 0.6 * w, y, Math.sign(cc) * Math.abs(cc) ** 0.6 * d - 0.185));
      }),
    );
    B.skin(rows, (i) => dim(c, [0.6, 0.85, 1, 1, 1.05, 0.9][i]), [0, 0, 1, sway], { a: true, b: true });
    for (const s of [-1, 1])
      band(
        [
          [s * 2.4, 1.4, 0.03, 0.018],
          [s * 1.6, 1.44, 0.022, 0.02],
          [s * 0.72, 1.39, 0.02, 0.02],
          [s * 0.62, 1.25, 0.02, 0.018],
          [s * 1.0, 1.1, 0.02, 0.014],
          [s * 1.7, 1.03, 0.02, 0.012],
          [s * 2.4, 1.02, 0.03, 0.012],
        ],
        0.007,
        dim(c, 0.7),
      );
  }

  // ---- things in the hand
  const hold = (i, f) => f(arms[i], arms[i].hw);
  const eul = (x, y = 0, z = 0) => Q().setFromEuler(new THREE.Euler(x, y, z, 'YXZ'));
  const has = o.has;
  const dark = [0.012, 0.013, 0.015];
  const lit = (w, g) => [...w.slice(0, 4), 0, g];
  if (has === 'phone') {
    // held flat across, screen towards the eyes
    const c = arms[0].w
      .clone()
      .add(arms[1].w)
      .multiplyScalar(0.5)
      .add(V(0, 0.1, 0.035));
    B.slab([0.155, 0.075, 0.009], c.toArray(), eul(0), dark, arms[0].hw);
    B.slab([0.142, 0.066, 0.002], c.add(V(0, 0, -0.0055)).toArray(), eul(0), [0.3, 0.4, 0.5], lit(arms[0].hw, 0.12));
  }
  if (has === 'tablet') {
    const c = arms[0].w
      .clone()
      .add(arms[1].w)
      .multiplyScalar(0.5)
      .add(V(0.005, 0.085, 0.07));
    B.slab([0.25, 0.012, 0.175], c.toArray(), eul(-0.5), dark, arms[0].hw);
    c.add(V(0, 0.007, -0.004));
    B.slab([0.23, 0.003, 0.155], c.toArray(), eul(-0.5), [0.1, 0.42, 0.3], lit(arms[0].hw, 0.22));
  }
  if (has === 'book') {
    const c = arms[0].w
      .clone()
      .add(arms[1].w)
      .multiplyScalar(0.5)
      .add(V(0.005, 0.068, 0.07));
    const cov = lin(o.cover ?? 0x7a2230);
    for (const s of [-1, 1]) {
      const q = eul(-0.55, 0, s * 0.2);
      const m = c.clone().add(V(s * 0.07, 0.008, 0));
      B.slab([0.145, 0.01, 0.205], m.toArray(), q, cov, arms[0].hw);
      B.slab([0.134, 0.014, 0.19], m.add(V(0, 0.007, -0.003)).toArray(), q, [0.72, 0.68, 0.58], arms[0].hw);
    }
  }
  if (has === 'cup')
    hold(1, (a, w) => {
      const c = a.w.clone().addScaledVector(a.hd, 0.085).addScaledVector(a.pn, 0.04);
      B.skin(
        [
          [-0.04, 0.026],
          [0.04, 0.034],
          [0.03, 0.028],
        ].map(([y, r]) => ring(8, (q) => c.clone().add(V(Math.sin(q) * r, y, Math.cos(q) * r)))),
        [lin(0xb5552f), lin(0xc7653a), [0.1, 0.05, 0.03]],
        w,
        { a: true, b: true },
      );
    });
  if (has === 'ladle')
    hold(1, (a, w) => {
      const c = a.w.clone().addScaledVector(a.hd, 0.085).addScaledVector(a.pn, 0.025);
      const d = V(...(o.ladle || [0.12, -1, 0.3])).normalize();
      const X = d
        .clone()
        .cross(V(0, 0, 1))
        .normalize();
      const Z = d.clone().cross(X);
      const L = o.reach || 0.55;
      B.skin(
        [-0.14, L].map((l) =>
          ring(6, (q) =>
            c
              .clone()
              .addScaledVector(d, l)
              .addScaledVector(X, Math.sin(q) * 0.011)
              .addScaledVector(Z, Math.cos(q) * 0.011),
          ),
        ),
        lin(0x8a5a30),
        w,
        { a: true, b: true },
      );
    });
  if (has === 'lantern')
    hold(1, (a, w) => {
      const c = a.w
        .clone()
        .addScaledVector(a.hd, 0.1)
        .add(V(0, -0.02, 0));
      const at2 = (y, r) => ring(8, (q) => c.clone().add(V(Math.sin(q) * r, y, Math.cos(q) * r)));
      const m = lin(0xb98636);
      B.skin([at2(0, 0.006), at2(-0.12, 0.006)], m, w);
      B.skin([at2(-0.1, 0.02), at2(-0.15, 0.075), at2(-0.16, 0.075)], m, w, { a: true, b: true });
      B.skin([at2(-0.16, 0.055), at2(-0.3, 0.06)], [1, 0.55, 0.2], lit(w, o.lamp ?? 0.9));
      B.skin([at2(-0.3, 0.075), at2(-0.33, 0.07)], m, w, { a: true, b: true });
    });

  // ---- the row in the table
  const P = (p) => p.clone().applyMatrix4(B.M).toArray();
  const R = (v) =>
    V(...(v || [0, 0, 0]))
      .applyQuaternion(B.rot)
      .toArray();
  const K = (q) => {
    const r = B.rot.clone().multiply(q).multiply(B.rot.clone().invert());
    if (r.w < 0) r.set(-r.x, -r.y, -r.z, -r.w);
    return r.toArray();
  };
  const osc = pose.osc || {};
  const mir = (v) => (v ? [v[0], -v[1], -v[2]] : null);
  const on = (i) => osc.both || (i ? osc.right : false) || (pose.to && pose.to[i]);
  const L = on(0) ? [osc.se, osc.ee] : [];
  const Rr = on(1) ? [mir(osc.se), mir(osc.ee)] : [];
  const ph = ((id * 0.61803) % 1) + 0.01;
  const look = o.look || [0, 0];
  const data = [
    [o.x, o.y, o.z, o.yaw],
    [...P(D(neck0.clone())), stop],
    [...P(D(waist.clone())), sit ? 0 : (o.sway ?? 0.016)],
    [...P(row[0].s), o.every || pose.every || 9],
    [...P(row[0].e), ph],
    [...P(row[1].s), osc.f || 0],
    [...P(row[1].e), o.duty ?? pose.duty ?? 0],
    K(row[0].qs),
    K(row[0].qe),
    K(row[1].qs),
    K(row[1].qe),
    [...R(L[0]), osc.always ? 1 : 0],
    [...R(L[1]), o.eyes ?? 0.8],
    [...R(Rr[0]), o.react ?? pose.react ?? 0],
    [...R(Rr[1]), -nod * 0.9],
    [look[0], look[1] ?? look[0], o.bob ?? 0.03, 0],
  ];
  data.forEach((v, i) => table.set(v, (id * WIDE + i) * 4));
}

/**
 * People at a stop. list: what person() reads, in the stop's own metres; y is the height of the ground there unless it
 * is given. Standing people cannot be driven through. Returns the mesh; mesh.cheer() starts the reaction.
 */
export function folk(W, g, list, { reflect = false } = {}) {
  const out = { p: [], n: [], c: [], j: [], k: [], i: [] };
  // a new level of graphics builds the world again, and starts the table again
  const all = (W.folk ||= { n: 0, stops: 0, mat: material() });
  const stop = all.stops++;
  for (const o of list) {
    if (all.n >= ROWS) break;
    const q = { yaw: 0, ...o };
    q.y ??= W.ground(q.x, q.z);
    if (q.at) q.yaw = Math.atan2(q.at[0] - q.x, q.at[1] - q.z);
    person(out, all.n++, stop, q);
    if (o.solid !== false) W.solid(q.x, q.z, 0.32);
  }
  uFolk.value.needsUpdate = true;
  const geo = new THREE.BufferGeometry();
  for (const [name, key, n] of [
    ['position', 'p', 3],
    ['normal', 'n', 3],
    ['color', 'c', 3],
    ['aJ', 'j', 4],
    ['aK', 'k', 3],
  ])
    geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(out[key]), n));
  geo.setIndex(new THREE.BufferAttribute(new (out.p.length / 3 > 65535 ? Uint32Array : Uint16Array)(out.i), 1));
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 0.8; // arms go up
  const m = new THREE.Mesh(geo, all.mat);
  m.userData.whole = true; // the limbs would come apart in a thinned copy
  W.kit.shadows.add(m, { material: shade, from: 0, to: W.q.name === 'low' ? 1 : 2 });
  if (reflect) m.layers.enable(REFLECT_LAYER);
  const at0 = V();
  // too small to see from the other side of the valley
  W.ticks.push(() => {
    m.visible = at0.setFromMatrixPosition(g.matrixWorld).distanceTo(W.cam.position) < 260;
  });
  m.cheer = () => {
    const go = uGo.value;
    const now = U.uTime.value;
    const on = now - (go.x === stop ? go.y : go.z === stop ? go.w : -99);
    if (on >= 0 && on < 9.2) return; // still at it: the arms would snap down and start again
    if (go.x !== stop) go.set(stop, now, go.x, go.y);
    else go.y = now;
  };
  g.add(m);
  return m;
}
