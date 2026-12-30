// contact( ): the last camp of the drive, on the summit. Fire, tent, a signpost with five ways to write, a stone that
// says return 0; and a beacon that starts the fireworks.
import * as THREE from 'three';
import { U, COMMON, std } from '../../gfx/shared.js';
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
  circle,
  letters,
  trace,
  shapes,
  FONT,
} from '../kit.js';
import { rand, clamp, lerp, smooth, spline } from './lib.js';
import { folk } from '../people.js';

const TAU = Math.PI * 2;
const BRASS = 0xc08a3c;
const IRON = 0x2b2a2c;
const FIRE = [-0.4, 1.6];
const TENT = [3.9, -4.6];
const SIGN = [-6.3, 2.2];
const STONE = [5.5, 3.3];
const BEACON = [-2.6, -26];
const SCOPE = [-3.6, -5.6];
const POLES = [
  [-7.5, -3.2],
  [7.5, -3.2],
];
// The shorter a phone, the narrower the strip above the card, so the lens gets wider.
const tall = () => innerWidth < innerHeight;
export const shot = {
  pos: [-1.9, 1.55, 15.6],
  hour: 21.5,
  look: [-0.3, 5.5, -6],
  get fov() {
    return tall() ? 54 + clamp(844 - innerHeight, 0, 160) * 0.18 : 54;
  },
};
export const plan = {
  clear: [
    [0, 0, 13, 5],
    [-1, -30, 17, 7],
    [-26, -34, 10, 8],
    [22, -34, 10, 8],
  ],
  ground: [
    { x: FIRE[0], z: FIRE[1], r: 3.6, kind: 'dirt', soft: 2.2 },
    { x: TENT[0], z: TENT[1], r: 2.6, kind: 'dirt', soft: 1.2 },
    { x: BEACON[0], z: BEACON[1], r: 4.6, kind: 'cobble', soft: 1.4 },
  ],
};

// ------------------------------------------------- fire: overlapping sheets that always face you, torn by rising noise
function flames(list, uK) {
  // list: [x, y, z, width, height, seed, group]
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l.slice(0, 4))), 4));
  g.setAttribute('iQ', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l.slice(4, 7))), 3));
  g.instanceCount = list.length;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...U, uGlow: U.uGlow, uK },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader:
        COMMON +
        /* glsl */ `
          attribute vec4 iP;
          attribute vec3 iQ;
          uniform vec2 uK;
          varying vec2 vU;
          varying float vS, vK, vG;
          varying vec3 vWPos;
          void main() {
            vG = iQ.z + 1.;
            vK = iQ.z < .5 ? uK.x : uK.y;
            vS = iQ.y;
            vec4 w = modelMatrix * vec4( iP.xyz, 1. );
            vec3 d = cameraPosition - w.xyz;
            d.y = 0.;
            d = normalize( d );
            vec3 r = vec3( d.z, 0., -d.x );
            float y = position.y, h = iQ.x * ( .82 + .24 * sin( uTime * 2.3 + iQ.y * 40. ) ) * min( 1., vK * 1.2 ),
                l = uWind.z * .10 * y * y;
            w.xyz += r * position.x * iP.w + vec3( uWind.x * l, y * h, uWind.y * l ) + d * iQ.y * .06;
            vU = vec2( position.x, y );
            vWPos = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
      fragmentShader:
        COMMON +
        /* glsl */ `
          uniform float uGlow;
          varying vec2 vU;
          varying float vS, vK, vG;
          varying vec3 vWPos;
          void main() {
            float t = uTime * ( .55 + .2 * vS ), y = clamp( vU.y, 0., 1. ), s = vS * 9.;
            float a = texture2D( uNoise, vec2( vU.x * .10 + s, y * .16 - t * .42 ) ).r,
                b = texture2D( uNoise, vec2( vU.x * .23 - s, y * .30 - t * .85 ) ).g,
                c = texture2D( uNoise, vec2( vU.x * .5 + s * 2., y * .55 - t * 1.5 ) ).r;
            float x = vU.x + ( a - .5 ) * 2.1 * y + ( b - .5 ) * .8 * y,
                w = .60 * pow( max( 1. - y, 0. ), .62 ) * smoothstep( -.10, .20, y );
            float f = w - abs( x ) - ( .10 + .75 * y ) * ( 1. - b ) * .55 - ( c - .45 ) * .30 * ( .3 + y );
            float h = smoothstep( 0., .34, f ), e = smoothstep( -.03, .07, f ) * smoothstep( 1., .80, y )
                * smoothstep( 1., .82, abs( vU.x ) );
            if ( e < .004 ) discard;
            float q = h * ( 1.08 - .72 * y );
            vec3 k = mix( vec3( .95, .13, .012 ), vec3( 1., .36, .05 ), smoothstep( .02, .35, q ) );
            k = mix( k, vec3( 1., .66, .20 ), smoothstep( .30, .72, q ) );
            k = mix( k, mix( vec3( 1., .60, .17 ), vec3( 1., .86, .52 ), step( 1.5, vG ) ), smoothstep( .72, 1., q ) );
            if ( vG < 1.5 ) {
              k = mix( vec3( .90, .07, .004 ), vec3( 1., .20, .018 ), smoothstep( .02, .35, q ) );
              k = mix( k, vec3( 1., .37, .05 ), smoothstep( .22, .60, q ) );
              k = mix( k, vec3( 1., .50, .11 ), smoothstep( .72, 1., q ) );
            }
            float bl = smoothstep( .12, .0, y );
            k *= ( .35 + 1.75 * q ) * ( 1. - .45 * bl );
            gl_FragColor = vec4( k * e * uGlow * min( vK, 1. ) * mix( .62, .80, step( 1.5, vG ) ),
                e * mix( .80, .55, step( 1.5, vG ) ) * min( vK, 1. ) );
          }
        `,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 57;
  return m;
}

// --------------------------------------- fireworks: every spark's path is worked out from its age on the graphics card
const SH = 18;
const SP = 170;
const FLASH = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.055;
// the same colours as in the shader below
const HUES = [
  [1, 0.5, 0.1],
  [0.06, 0.62, 1],
  [1, 0.1, 0.2],
  [0.16, 1, 0.3],
  [0.52, 0.2, 1],
];
function fireworks(uni) {
  const R = rand(41);
  const n = SH * SP;
  const A = new Float32Array(n * 4);
  const B = new Float32Array(n * 4);
  for (let s = 0; s < SH; s++)
    for (let i = 0; i < SP; i++) {
      const k = (s * SP + i) * 4;
      const y = 1 - (2 * (i + 0.5)) / SP;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.399963;
      A.set([Math.cos(a) * r, y, Math.sin(a) * r, s], k);
      B.set([R(), R(), R(), i], k);
    }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4));
  g.instanceCount = n;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...U, uGlow: U.uGlow, ...uni },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      // uS: burst point, age (rising while negative) · uT: kind, hue, size, tilt.  kinds: 0 chrysanthemum, 1 two rings,
      // 2 willow, 3 the tree that branches, 4 palm
      vertexShader:
        COMMON +
        /* glsl */ `
          attribute vec4 iA, iB;
          uniform vec4 uS[ ${SH} ], uT[ ${SH} ];
          varying vec2 vU;
          varying vec3 vC;
          varying float vB, vL;
          vec3 hue( float h ) {
            return h < .5 ? vec3( 1., .50, .10 ) : h < 1.5 ? vec3( .06, .62, 1. ) : h < 2.5 ? vec3( 1., .10, .20 )
                : h < 3.5 ? vec3( .16, 1., .30 ) : vec3( .52, .20, 1. );
          }
          vec3 dir( float a, float b ) { return vec3( cos( a ) * cos( b ), sin( b ), sin( a ) * cos( b ) ); }
          vec3 at( float t, vec4 T, vec3 d, vec4 r ) {
            float kd = T.x > 1.5 && T.x < 2.5 ? 1.15 : 1.7, e = ( 1. - exp( -kd * t ) ) / kd;
            vec3 p;
            float G = 2.6;
            if ( T.x < .5 ) p = d * 34. * ( .90 + .10 * r.x ) * e;
            else if ( T.x < 1.5 ) {
              float a = r.w * .07392, o = step( ${SP / 2}., r.w );
              vec3 q = o < .5 ? vec3( cos( a ), 0., sin( a ) ) * 32. : vec3( cos( a ), sin( a ), 0. ) * 21.;
              float c = cos( T.w ), s = sin( T.w );
              q.xy = mat2( c, s, -s, c ) * q.xy;
              q.yz = mat2( c, -s, s, c ) * q.yz;
              p = q * e;
            } else if ( T.x < 2.5 ) {
              p = d * 27. * ( .55 + .45 * r.x ) * e;
              p.y += 4. * e;
              G = 3.4;
            } else if ( T.x < 3.5 ) {
              float i = r.w, b1 = mod( i, 6. ), b2 = mod( floor( i / 6. ), 3. ), b3 = mod( floor( i / 18. ), 3. ),
                  y = b1 * 1.0472 + T.w;
              vec3 d1 = dir( y, .55 + .35 * sin( b1 * 2.4 ) ),
                  d2 = normalize( d1 + .62 * dir( y + ( b2 - 1. ) * 1.5, .5 - .5 * abs( b2 - 1. ) ) ),
                  d3 = normalize( d2 + .60 * dir( y + ( b2 - 1. ) * 1.1 + ( b3 - 1. ) * 1.9, ( b3 - 1. ) * .7 ) );
              p = d1 * 17. * min( t, .55 ) + d2 * 14. * clamp( t - .55, 0., .55 ) + d3 * 11.
                  * ( 1. - exp( -1.6 * max( t - 1.1, 0. ) ) ) / 1.6;
              G = 0.;
            } else {
              float b = mod( r.w, 11. ) * .5712 + T.w;
              vec3 q = dir( b, .75 + .35 * sin( b * 3. ) );
              p = q * 33. * ( .35 + .65 * r.x ) * e + ( r.yzx - .5 ) * 2.2 * e;
              G = 5.2;
            }
            p.y -= G * t * t * .5 / ( 1. + .28 * t );
            p.xz += uWind.xy * t * t * .35;
            return p * T.z;
          }
          void main() {
            int i = int( iA.w + .5 );
            vec4 S = uS[ i ], T = uT[ i ];
            float t = S.w, life = T.x > 1.5 && T.x < 2.5 ? 5.2 : T.x > 2.5 && T.x < 3.5 ? 4.4 : T.x > 3.5 ? 3.8 : 3.1;
            life *= .72 + .28 * iB.y;
            vec3 a, b, c;
            float k = 0., w = .13;
            vU = vec2( position.x, position.y );
            vL = 0.;
            if ( t < 0. && t > -1.5 ) {
              float u = t + iB.w * .012;
              vec3 p = S.xyz;
              float q = max( -u, 0. );
              if ( iB.w < 26. && u > -1.5 ) {
                a = p - vec3( sin( q * 9. ) * .25, 40. * q * ( .55 + .30 * q ), 0. );
                b = a - vec3( 0., 1.3, 0. );
                k = .5 * ( 1. - iB.w / 26. ) * smoothstep( 1.5, 1.2, q );
                a.xz += ( iB.xy - .5 ) * .3 * iB.w * .05;
                c = vec3( 1., .62, .28 );
              }
            } else if ( t >= 0. && t < life ) {
              float tr = T.x > 1.5 && T.x < 2.5 ? 1.05 : T.x > 3.5 ? .75 : .42;
              tr = min( tr, t );
              a = S.xyz + at( t, T, iA.xyz, iB );
              b = S.xyz + at( t - tr, T, iA.xyz, iB );
              bool tree = T.x > 2.5 && T.x < 3.5;
              float lv = floor( iB.w / 54. );
              if ( tree ) {
                vec4 q4 = vec4( iB.xyz, mod( iB.w, 54. ) );
                vec2 seg = lv < .5 ? vec2( 0., .55 ) : lv < 1.5 ? vec2( .55, 1.1 ) : vec2( 1.1, 9. );
                a = S.xyz + at( clamp( t, seg.x, seg.y ), T, iA.xyz, q4 );
                b = S.xyz + at( seg.x, T, iA.xyz, q4 );
                vec3 dr = vec3( uWind.x * t * .5, -.45 * t * t, uWind.y * t * .5 );
                a += dr;
                b += dr;
                vL = 1.;
              }
              float q = t / life;
              k = pow( 1. - q, 1.25 ) * 1.15 + 1.6 * exp( -t * 9. );
              if ( tree ) k = lv > 2.5 || t < ( lv < .5 ? 0. : lv < 1.5 ? .55 : 1.1 ) ? 0. : pow( 1. - q, .8 )
                  * ( lv < .5 ? .16 : lv < 1.5 ? .30 : .75 );
              if ( T.x < 1.5 ) k *= mix( 1., .35 + 1.3 * step( .5, fract( uTime * 11. + iB.z * 7. ) ),
                  smoothstep( .55, .8, q ) );
              vec3 h1 = hue( T.y ), h2 = hue( mod( T.y + 1., 5. ) );
              if ( T.x > 1.5 && T.x < 2.5 ) c = mix( vec3( 1., .74, .36 ), vec3( 1., .36, .08 ), q );
              else if ( T.x > 2.5 && T.x < 3.5 ) c = mix( vec3( 1., .55, .16 ), hue( 3. ), lv < 1.5 ? 0. : 1. );
              else if ( T.x > 3.5 ) c = mix( vec3( 1., .74, .36 ), h1, q );
              else c = mix( T.x > .5 && iB.w >= ${SP / 2}. ? h2 : h1, vec3( 1., .82, .56 ), .55 * exp( -t * 6. ) );
              w = T.x > 1.5 && T.x < 2.5 ? .11 : .15;
            }
            if ( k <= 0. ) {
              gl_Position = vec4( 0., 0., -2., 1. );
              vC = vec3( 0. );
              vB = 0.;
              return;
            }
            vec4 A = viewMatrix * vec4( a, 1. ), B = viewMatrix * vec4( b, 1. );
            vec2 d = A.xy / -A.z - B.xy / -B.z;
            float L = length( d );
            w *= 1.5 * max( 1., T.z * .8 );
            d = L > 1e-5 ? d / L : vec2( 0., 1. );
            float ww = max( w, -A.z * .0013 );
            vec4 v = mix( B, A, position.y );
            v.xy += vec2( -d.y, d.x ) * position.x * ww * mix( .35, 1., position.y ) + d * ( position.y * 2. - 1. )
                * ww;
            gl_Position = projectionMatrix * v;
            vC = c * k * 7.5 * w / ww * smoothstep( -.02, .02, T.z );
            vB = position.y;
          }
        `,
      fragmentShader:
        COMMON +
        /* glsl */ `
          uniform float uGlow;
          varying vec2 vU;
          varying vec3 vC;
          varying float vB, vL;
          void main() {
            float x = clamp( 1. - abs( vU.x ), 0., 1. ), y = clamp( vB, 0., 1. ),
                a = x * x * mix( pow( y, 1.6 ), .55 + .45 * y, vL ) * 1.2 + pow( x, 3. ) * smoothstep( .86, .97, y )
                * 1.1;
            gl_FragColor = vec4( vC * a * uGlow * mix( .4, 1., uNight ), 0. );
          }
        `,
    }),
  );
  m.frustumCulled = false;
  m.renderOrder = 61;
  return m;
}

export function build(W, g) {
  const kit = W.kit;
  const R = rand(23);
  const H = (x, z) => W.ground(x, z);
  const b = new Builder(kit);
  kit.tx.logbark ||= {
    c: W.forest.kinds[0].lists[0][1].material.uniforms.uC.value,
    n: W.forest.kinds[0].lists[0][1].material.uniforms.uNm.value,
  };
  const bark = kit.surf('logbark', 0.9, { bump: 1.4 });
  const OAK = [2.1, 1.55, 1.05];
  const PINE = [2.7, 2.1, 1.45];
  // ---- logs with cut ends showing their rings
  const log = (a, c, r0, r1, { char = 0, end = [0.72, 0.5, 0.3] } = {}) => {
    const A = V(...a);
    const C = V(...c);
    const L = A.distanceTo(C);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), C.clone().sub(A).normalize());
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    const pr = [];
    for (let i = 0; i <= 6; i++) pr.push([lerp(r0, r1, i / 6), (L * i) / 6]);
    const s = R() * 9;
    const body = bend(turn(pr, 22), (v) => {
      const t = Math.atan2(v.z, v.x);
      const k = 1 + 0.05 * Math.sin(t * 3 + s) + 0.03 * Math.sin(t * 7 + v.y * 2.1 + s);
      v.x = v.x * k + 0.03 * Math.sin(v.y * 1.7 + s);
      v.z *= k;
    });
    b.push(a[0], a[1], a[2], e.y, e.x, e.z);
    b.add('bark', body, [0, 0, 0], (x, y) => {
      const k = char * smooth(0.55, 0.95, y / L);
      return [lerp(1.0, 0.05, k), lerp(0.86, 0.045, k), lerp(0.74, 0.04, k)];
    });
    for (const [y, r, f] of [
      [0, r0, -1],
      [L, r1, 1],
    ]) {
      const P = [];
      const n = 7;
      for (let i = 0; i <= n; i++) P.push([r * 0.985 * (1 - i / n) + 0.0001, y + f * (0.006 + 0.002 * i)]);
      const o = f > 0 ? P : P.slice().reverse();
      b.add(
        'matte',
        bend(turn(o, 22, { crease: 60 }), (v) => {
          const t = Math.atan2(v.z, v.x);
          const k = 1 + 0.05 * Math.sin(t * 3 + s) + 0.03 * Math.sin(t * 7 + y * 2.1 + s);
          v.x = v.x * k + 0.03 * Math.sin(y * 1.7 + s);
          v.z *= k;
        }),
        [0, 0, 0],
        (x, yy, z) => {
          const q2 = Math.hypot(x, z) / r;
          const k = (0.78 + 0.22 * Math.sin(q2 * 40)) * (q2 > 0.9 ? 0.6 : 1) * (char && f > 0 ? 0.06 : 1);
          return end.map((v) => v * k);
        },
      );
    }
    b.pop();
  };
  // ---- the fire: ring of stones, burning logs, embers
  const [fx, fz] = FIRE;
  const fy = H(fx, fz);
  for (let i = 0; i < 13; i++) {
    const a = (i / 13) * TAU;
    const s = 0.17 + R() * 0.07;
    const x = fx + Math.cos(a) * 0.86;
    const z = fz + Math.sin(a) * 0.86;
    const k = R() * 9;
    b.add(
      'boulder',
      bend(ball(s, 14, 10), (v) => {
        const n = 1 + 0.16 * Math.sin(v.x * 17 + k) * Math.cos(v.z * 15 - k) + 0.1 * Math.sin(v.y * 23 + k);
        v.multiplyScalar(n);
        v.y *= 0.72;
      }),
      [x, H(x, z) + s * 0.34, z, k],
      (px, py, pz) => {
        const inn = clamp(0.5 - px * Math.cos(k - a) * 0, 0, 1) * 0.3 + 0.7;
        return [0.72 * inn, 0.66 * inn, 0.6 * inn];
      },
    );
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.25;
    log(
      [fx + Math.cos(a) * 0.72, fy + 0.07, fz + Math.sin(a) * 0.72],
      [fx + Math.cos(a) * 0.06, fy + 0.36 + (i % 2) * 0.05, fz + Math.sin(a) * 0.06],
      0.075,
      0.06,
      { char: 1 },
    );
  }
  {
    const co = [];
    for (let i = 0; i < 70; i++) {
      const a = R() * TAU;
      const r = 0.6 * Math.sqrt(R());
      const s = 0.05 + R() * 0.05;
      b.add(
        'coal',
        bend(rbox(s * 1.5, s, s * 1.1, s * 0.25, 1), (v) => v),
        [fx + Math.cos(a) * r, fy + 0.03 + (0.6 - r) * 0.16 * R(), fz + Math.sin(a) * r, R() * 6, R(), R()],
        [1, 1, 1],
      );
    }
    void co;
  }
  // iron tripod with chain and kettle
  {
    const top = [fx, fy + 2.55, fz];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      const x = fx + Math.cos(a) * 1.3;
      const z = fz + Math.sin(a) * 1.3;
      b.beam(
        'steel',
        [x, H(x, z) - 0.05, z],
        [top[0] - Math.cos(a) * 0.06, top[1] + 0.1, top[2] - Math.sin(a) * 0.06],
        0.026,
        0.026,
        IRON,
        0.008,
      );
    }
    b.add('steel', torus(0.05, 0.012, 14, 6), [fx, top[1], fz], IRON);
    for (let i = 0; i < 11; i++)
      b.add(
        'steel',
        torus(0.024, 0.006, 10, 5),
        [fx, top[1] - 0.07 - i * 0.04, fz, i % 2 ? Math.PI / 2 : 0, 0, 0, [0.75, 1.2, 1]],
        IRON,
      );
    const y = fy + 1.5;
    const C = 0xe08a58;
    b.push(fx, y, fz, 0.6);
    b.add(
      'steel',
      turn(
        spline(
          [
            [0.001, 0],
            [0.13, 0.004],
            [0.185, 0.05],
            [0.19, 0.11],
            [0.15, 0.19],
            [0.1, 0.225],
            [0.095, 0.235],
          ],
          4,
        ),
        28,
      ),
      [0, 0, 0],
      C,
    );
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.1, 0.232],
            [0.09, 0.25],
            [0.04, 0.272],
            [0.014, 0.28],
            [0.012, 0.295],
            [0.024, 0.31],
            [0.016, 0.33],
            [0.001, 0.332],
          ],
          3,
        ),
        20,
      ),
      [0, 0, 0],
      C,
    );
    const sp = tube(
      [
        [0.15, 0.07, 0],
        [0.24, 0.1, 0],
        [0.275, 0.17, 0],
        [0.33, 0.225, 0],
      ],
      0.026,
      16,
      10,
    );
    b.add('steel', sp, [0, 0, 0], C);
    b.add(
      'metal',
      tube(
        [
          [0.14, 0.2, 0],
          [0.15, 0.34, 0],
          [0, 0.43, 0],
          [-0.15, 0.34, 0],
          [-0.14, 0.2, 0],
        ],
        0.01,
        24,
        7,
      ),
      [0, 0, 0],
      BRASS,
    );
    b.pop();
    b.add('steel', torus(0.03, 0.007, 12, 5), [fx, y + 0.45, fz], IRON);
    b.beam('steel', [fx, y + 0.46, fz], [fx, top[1] - 0.48, fz], 0.01, 0.01, IRON, 0.003);
  }
  // seats
  for (const [a, r, L, rr] of [
    [2.75, 2.55, 2.3, 0.25],
    [0.3, 2.65, 1.9, 0.23],
    [4.55, 2.6, 2.2, 0.24],
  ]) {
    const x = fx + Math.cos(a) * r;
    const z = fz + Math.sin(a) * r;
    const dx = (-Math.sin(a) * L) / 2;
    const dz = (Math.cos(a) * L) / 2;
    log(
      [x - dx, H(x - dx, z - dz) + rr * 0.86, z - dz],
      [x + dx, H(x + dx, z + dz) + rr * 0.86, z + dz],
      rr,
      rr * 0.92,
    );
  }
  {
    const a = 2.75;
    const x = fx + Math.cos(a) * 2.55;
    const z = fz + Math.sin(a) * 2.55;
    const y = H(x, z) + 0.47;
    b.push(x - 0.1, y, z + 0.35, -a, 0, 0);
    const cl = [0x8e2f24, 0xe5d3ae, 0x2c4a4d];
    for (let i = 0; i < 7; i++) {
      const w = 0.1;
      const z0 = (i - 3) * w;
      b.add(
        'matte',
        bend(rbox(0.74, 0.02, w + 0.001, 0.004, 1, null, [18, 1, 1]), (v) => {
          const t = v.x / 0.37;
          v.y -= 0.02 + 0.3 * Math.max(0, Math.abs(t) - 0.42) ** 1.35 * 1.6;
          v.x *= 1 - 0.3 * Math.max(0, Math.abs(t) - 0.4);
        }),
        [0, 0.03, z0],
        cl[[0, 1, 0, 2, 0, 1, 0][i]],
      );
    }
    b.pop();
    const m = (mx, my, mz, c) => {
      b.add(
        'gloss',
        turn(
          [
            [0, 0.004],
            [0.036, 0],
            [0.04, 0.006],
            [0.04, 0.088],
            [0.042, 0.092],
            [0.038, 0.092],
            [0.036, 0.012],
            [0, 0.012],
          ],
          20,
        ),
        [mx, my, mz],
        c,
      );
      b.add('gloss', torus(0.024, 0.0055, 12, 6, Math.PI), [mx + 0.04, my + 0.048, mz, 0, 0, -Math.PI / 2], c);
      b.add(
        'gloss',
        turn(
          [
            [0.037, 0.072],
            [0, 0.0721],
          ],
          16,
        ),
        [mx, my, mz],
        0x3a1c0c,
      );
    };
    m(x - Math.sin(a) * 0.55, y + 0.005, z + Math.cos(a) * 0.55, 0xe9e2d2);
    const c = 0.3;
    const x2 = fx + Math.cos(c) * 2.65;
    const z2 = fz + Math.sin(c) * 2.65;
    m(x2 - Math.sin(c) * 0.31, H(x2, z2) + 0.43, z2 + Math.cos(c) * 0.31, 0x34586a);
  }
  // firewood pile
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 6 - j; i++) {
      const x = -4.7 + (i + j * 0.5) * 0.215;
      const z = -1.9;
      log(
        [x, H(x, z) + 0.1 + j * 0.185, z - 0.42 + R() * 0.06],
        [x, H(x, z) + 0.1 + j * 0.185, z + 0.42 + R() * 0.06],
        0.105,
        0.098,
      );
    }

  // ---- signpost
  {
    const [x, z] = SIGN;
    const y = H(x, z);
    b.push(x, y, z);
    b.add(
      'greyV',
      bend(cyl(0.105, 0.08, 4.75, 12, 0.02), (v) => {
        v.x += 0.02 * Math.sin(v.y * 1.3);
      }),
      [0, -0.35, 0],
      [1.5, 1.25, 1.0],
    );
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.1, 0],
            [0.105, 0.03],
            [0.05, 0.07],
            [0.055, 0.12],
            [0.001, 0.17],
          ],
          4,
        ),
        16,
      ),
      [0, 4.39, 0],
      BRASS,
    );
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU;
      b.add(
        'boulder',
        bend(ball(0.17, 12, 8), (v) => {
          v.multiplyScalar(1 + 0.18 * Math.sin(v.x * 21 + i) * Math.cos(v.z * 19 + i * 2));
          v.y *= 0.7;
        }),
        [Math.cos(a) * 0.25, 0.05, Math.sin(a) * 0.25, a],
        [0.75, 0.7, 0.63],
      );
    }
    const paintC = [
      [1.55, 0.42, 0.26],
      [0.5, 0.92, 0.95],
      [2.0, 1.25, 0.42],
      [0.62, 0.98, 0.56],
      [1.25, 0.7, 1.0],
    ];
    ['LinkedIn', 'GitHub', 'LeetCode', 'Email', 'Résumé'].forEach((t, i) => {
      const s = i % 2 ? -1 : 1;
      const txt = letters(t, 0.225, 0.022, { weight: 700, bevel: 0.004, res: 90 });
      const w = Math.max(1.35, txt.userData.width + 0.46);
      const h = 0.4;
      const yy = 3.95 - i * 0.5;
      const yaw = [0.22, 0.1, -0.16, 0.26, 0.06][i];
      const c = paintC[i].map((v) => v * 1.5);
      b.push(0, yy, 0, yaw, 0, (R() - 0.5) * 0.05);
      const o = [
        [-0.24, -h / 2],
        [w - 0.24, -h / 2 + 0.01],
        [w + 0.02, 0.0],
        [w - 0.24, h / 2],
        [-0.24, h / 2 - 0.012],
        [-0.2, 0.06],
        [-0.24, -0.02],
      ].map(([px, py]) => [px * s, py]);
      if (s < 0) o.reverse();
      b.add('planks', ext(o, 0.05, 0.008), [0, 0, 0.115], c);
      for (const f of [1, -1])
        b.add('sign', txt, [s * (w / 2 - 0.2), -0.113, 0.115 + f * 0.03, f > 0 ? 0 : Math.PI], [1, 0.9, 0.72]);
      for (const q of [-0.09, 0.09]) b.add('steel', ball(0.016, 8, 6), [0, q, 0.142], IRON);
      b.pop();
    });
    b.pop();
    W.solid(x, z, 0.4);
  }

  // ---- return 0; cut into a slab of rock: the face really has holes shaped like the letters
  const [sx, sz] = STONE;
  const sy = H(sx, sz);
  {
    const res = 110;
    const str = 'return 0;';
    const cs = 0.6;
    const c2 = document.createElement('canvas').getContext('2d');
    const font = `800 ${res / 0.72}px ${FONT}`;
    c2.font = font;
    const tw = Math.ceil(c2.measureText(str).width) + 20;
    const th = Math.ceil(res * 1.6);
    const L = shapes(
      trace(
        (k) => {
          k.font = font;
          k.textBaseline = 'alphabetic';
          k.fillText(str, 10, res * 1.2);
        },
        tw,
        th,
        0.5,
      ),
      cs / res,
      tw / 2,
      res * 1.2,
    );
    const base = 0.62;
    const ring = [
      [-1.98, -0.3],
      [2.02, -0.3],
      [2.1, 0.35],
      [1.98, 0.92],
      [2.02, 1.3],
      [1.72, 1.66],
      [1.16, 1.7],
      [0.52, 1.92],
      [-0.2, 1.86],
      [-0.86, 1.98],
      [-1.52, 1.72],
      [-1.8, 1.34],
      [-2.06, 0.86],
      [-1.92, 0.34],
    ];
    const rough = (p, k) => {
      const o = [];
      for (let i = 0; i < p.length; i++) {
        const a = p[i];
        const c = p[(i + 1) % p.length];
        for (let j = 0; j < 5; j++) {
          const t = j / 5;
          const n = 0.035 * Math.sin((a[0] * 3 + j * 2.3 + i * 5) * 2.1) * (j ? 1 : 0);
          o.push([lerp(a[0], c[0], t) * k + n, lerp(a[1], c[1], t) * (a[1] < 0 ? 1 : k) + n]);
        }
      }
      return o;
    };
    const holes = L.map((s) => s.getPoints(4).map((p) => [p.x, p.y + base]));
    const isl = L.flatMap((s) => s.holes.map((h) => h.getPoints(4).map((p) => [p.x, p.y + base])));
    const face = rough(ring, 1);
    const col = (x, y) => {
      const k = 0.82 + 0.2 * Math.sin(x * 2.3 + 1) * Math.cos(y * 3.1);
      return [1.02 * k, 0.94 * k, 0.84 * k];
    };
    b.push(sx, sy, sz, -0.62, -0.09, 0, 0.86);
    b.add('boulder', ext(face, 0.13, 0.0, { holes }), [0, 0, 0.3], col);
    for (const q of isl) b.add('boulder', ext(q, 0.13, 0), [0, 0, 0.3], col);
    b.add(
      'cut',
      ext(
        face.map(([x, y]) => [x * 0.96, y < 0 ? y : y * 0.96]),
        0.01,
        0,
      ),
      [0, 0, 0.243],
      [1, 0.52, 0.17],
    );
    const back = ext(rough(ring, 1.0), 0.62, 0.12, { seg: 3, crease: 50 });
    b.add(
      'boulder',
      bend(back, (v) => {
        const k = clamp((0.2 - v.z) / 0.5);
        v.x *= 1 - 0.12 * k;
        v.y *= 1 - 0.1 * k * (v.y > 0 ? 1 : 0);
        v.z += 0.1 * Math.sin(v.x * 2.7 + v.y * 1.9) * k;
      }),
      [0, 0, -0.075],
      col,
    );
    b.pop();
    for (const [dx, dz, s, q] of [
      [-1.75, -0.85, 0.3, 1],
      [1.2, 1.55, 0.27, 2],
      [-0.9, 0.35, 0.15, 3],
      [1.75, 0.75, 0.38, 4],
    ])
      b.add(
        'boulder',
        bend(ball(s, 18, 12), (v) => {
          v.multiplyScalar(1 + 0.14 * Math.sin(v.x * 9 + q) * Math.cos(v.z * 8 - q) + 0.07 * Math.sin(v.y * 15 + q));
          v.y *= 0.66;
        }),
        [sx + dx, H(sx + dx, sz + dz) + s * 0.2, sz + dz, q],
        [0.95, 0.88, 0.78],
      );
    W.wall(sx - 1.3, sz - 0.95, sx + 1.3, sz + 0.95, 0.5);
  }

  // ---- bell tent: canvas on one pole, held out by ropes, lit from inside
  const [tx, tz] = TENT;
  const ty = H(tx, tz);
  const TR = 2.35;
  const TH = 2.85;
  const TW = 0.72;
  const seg = 12;
  const door = 0.42;
  const canvas = { p: [], n: [], c: [], i: [] };
  {
    const prof = [];
    for (let i = 0; i <= 4; i++) prof.push([1, (TW * i) / 4, 0]);
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      prof.push([lerp(1, 0.035, t), TW + (TH - TW) * (t - 0.1 * Math.sin(t * Math.PI)), t]);
    }
    const N = seg * 8;
    const gap = 0.36;
    const P = [];
    for (let j = 0; j <= N; j++) {
      const u = j / N;
      const a = lerp(gap, TAU - gap, u) - Math.PI / 2 + door + Math.PI;
      for (const [r, y, t] of prof) {
        const sc = Math.abs(Math.cos(((a - door) * seg) / 2));
        const sag =
          1 -
          0.05 * (1 - sc ** 0.7) * (t > 0 ? Math.sin(Math.min(1, t * 1.2 + 0.15) * Math.PI) ** 0.6 : (0.45 * y) / TW);
        let rr = r * TR * sag * (y === 0 ? 1.01 : 1);
        let aa = a;
        const open = (Math.min(u, 1 - u) * N) / 4;
        if (open < 1) aa = a + (u < 0.5 ? 1 : -1) * (1 - open) * 0.03;
        P.push([Math.cos(aa) * rr, y, Math.sin(aa) * rr]);
      }
    }
    const m = prof.length;
    for (const v of P) canvas.p.push(...v);
    for (let j = 0; j < N; j++)
      for (let i = 0; i < m - 1; i++) {
        const q = j * m + i;
        canvas.i.push(q, q + 1, q + m, q + 1, q + m + 1, q + m);
      }
    // door flaps tied back
    for (const s of [-1, 1]) {
      const o = canvas.p.length / 3;
      const a0 = door + Math.PI / 2 + s * gap;
      for (let i = 0; i <= 10; i++)
        for (let k = 0; k <= 7; k++) {
          const t = i / 10;
          const q = k / 7;
          const y = t * 1.72;
          const r = TR * (y < TW ? 1 : lerp(1, 0.035, (y - TW) / (TH - TW)) * 0.985) + 0.03;
          const tie = 0.2 + 0.85 * Math.abs(t - 0.52) ** 1.1;
          const w = q * 0.6 * tie;
          const a = a0 + ((s * w) / r) * 0.75;
          const rr = r + 0.05 * Math.sin(q * 16) * (0.35 + tie) * q + 0.05 * q;
          canvas.p.push(Math.cos(a) * rr, y, Math.sin(a) * rr);
        }
      for (let i = 0; i < 10; i++)
        for (let k = 0; k < 7; k++) {
          const q = o + i * 8 + k;
          if (s > 0) canvas.i.push(q, q + 8, q + 1, q + 1, q + 8, q + 9);
          else canvas.i.push(q, q + 1, q + 8, q + 1, q + 9, q + 8);
        }
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.Float32BufferAttribute(canvas.p, 3));
  tg.setIndex(canvas.i);
  tg.computeVertexNormals();
  const lampW = W.world(tx, ty + 1.05, tz);
  const cloth = std(
    { color: 0xd9c7a4, roughness: 0.92, side: THREE.DoubleSide },
    {
      key: 'tent',
      uniforms: { uLp: { value: lampW }, uGlow: U.uGlow, uSeam: { value: door + g.rotation.y * -1 } },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform vec3 uLp; uniform float uGlow, uSeam; float wv_;',
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            wv_ = .86 + .20 * texture2D( uNoise, vec2( vWPos.x + vWPos.z, vWPos.y ) * vec2( .35, .9 ) ).g + .10
                * texture2D( uNoise, vec2( vWPos.x - vWPos.z, vWPos.y ) * 2.7 ).a;
            {
              vec2 q_ = vWPos.xz - uLp.xz;
              float a_ = ( atan( q_.y, q_.x ) - uSeam ) / 6.28318 * 12.,
                  w_ = abs( fract( a_ ) - .5 ) * length( q_ ) * .52;
              wv_ *= 1. - .30 * smoothstep( .035, .015, w_ );
            }
            diffuseColor.rgb *= wv_;
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 d = uLp - vWPos;
              float r2 = dot( d, d ), fc = max( dot( normalize( d ),
                  gl_FrontFacing ? -normalize( cross( dFdx( vWPos ), dFdy( vWPos ) ) )
                  : normalize( cross( dFdx( vWPos ), dFdy( vWPos ) ) ) ), 0. );
              float e = ( .35 + .65 * abs( fc ) ) / ( .30 + r2 * .62 );
              vec3 k = mix( vec3( 1., .30, .07 ), vec3( 1., .62, .27 ), smoothstep( .1, .9, e ) );
              totalEmissiveRadiance = k * e * 1.35 * wv_ * uGlow * uNight * ( .96 + .04 * sin( uTime * 5. ) );
            }
          `,
        ],
      ],
    },
  );
  const tent = new THREE.Mesh(tg, cloth);
  tent.position.set(tx, ty, tz);
  g.add(tent);
  kit.shadows.add(tent, { from: 0, to: 1 });
  b.push(tx, ty, tz);
  b.add('greyV', cyl(0.035, 0.03, TH + 0.14, 10, 0.01), [0, 0, 0], [1.6, 1.3, 1.0]);
  b.add('metal', ball(0.05, 12, 10), [0, TH + 0.16, 0], BRASS);
  for (let i = 0; i < seg; i++) {
    const a = door + ((i + 0.5) / seg) * TAU * 1;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const px = c * (TR + 1.05);
    const pz = s * (TR + 1.05);
    if (Math.abs(Math.atan2(Math.sin(a - door - Math.PI / 2), Math.cos(a - door - Math.PI / 2))) < 0.3) continue;
    const yy = H(tx + px, tz + pz) - ty;
    b.beam('matte', [c * TR * 0.99, TW, s * TR * 0.99], [px, yy + 0.1, pz], 0.012, 0.012, 0xcbb68c, 0);
    b.beam(
      'planksV',
      [px + c * 0.05, yy + 0.16, pz + s * 0.05],
      [px - c * 0.03, yy - 0.12, pz - s * 0.03],
      0.03,
      0.03,
      PINE,
      0.006,
    );
  }
  {
    const rug = [0x7d2a20, 0xdcc69a, 0x25474c];
    for (let i = 0; i < 9; i++)
      b.box(
        'matte',
        2.9 - Math.abs(i - 4) * 0.12,
        0.014,
        0.26,
        [0, 0.03, (i - 4) * 0.262],
        rug[[0, 1, 2, 1, 0, 1, 2, 1, 0][i]],
        0.004,
      );
    b.add('matte', cyl(0.17, 0.17, 0.72, 20, 0.05), [0.75, 0.21, 0.7, 0.5, Math.PI / 2], 0x3f5a3c);
    b.add(
      'tentlamp',
      turn(
        spline(
          [
            [0.02, 0],
            [0.09, 0.02],
            [0.1, 0.12],
            [0.05, 0.2],
            [0.02, 0.21],
          ],
          3,
        ),
        14,
      ),
      [0.1, 1.15, 0.1],
      [1, 0.62, 0.26],
    );
    b.add(
      'metal',
      turn(
        [
          [0.1, 0],
          [0.105, 0.02],
          [0.03, 0.07],
          [0, 0.075],
        ],
        14,
      ),
      [0.1, 1.355, 0.1],
      BRASS,
    );
    b.beam('matte', [0.1, 1.42, 0.1], [0, 2.4, 0], 0.01, 0.01, 0xcbb68c, 0);
  }
  b.pop();
  W.solid(tx, tz, 2.5);

  // ---- brass telescope on a wooden tripod
  {
    const [x, z] = SCOPE;
    const y = H(x, z);
    b.push(x, y, z, 0.35);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = [-s * 0.035, 0, c * 0.035];
      for (const f of [-1, 1])
        b.beam(
          'planksV',
          [c * 0.62 + n[0] * f * 0.4, 0.0, s * 0.62 + n[2] * f * 0.4],
          [c * 0.09 + n[0] * f, 1.28, s * 0.09 + n[2] * f],
          0.022,
          0.036,
          OAK,
          0.006,
        );
      b.beam('metal', [c * 0.62, 0.05, s * 0.62], [c * 0.655, -0.05, s * 0.655], 0.03, 0.03, BRASS, 0.01);
      b.beam('metal', [0, 0.55, 0], [c * 0.38, 0.6, s * 0.38], 0.014, 0.014, BRASS, 0.004);
    }
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.13, 0],
            [0.135, 0.04],
            [0.06, 0.07],
            [0.045, 0.14],
            [0.06, 0.18],
            [0.001, 0.19],
          ],
          4,
        ),
        22,
      ),
      [0, 1.27, 0],
      BRASS,
    );
    b.push(0, 1.56, 0, 0, 0.62);
    b.push(0, 0, 0, 0, -Math.PI / 2);
    b.add(
      'metal',
      turn(
        [
          [0.001, -0.62],
          [0.03, -0.62],
          [0.036, -0.6],
          [0.036, -0.55],
          [0.024, -0.54],
          [0.024, -0.44],
          [0.04, -0.43],
          [0.04, -0.24],
          [0.056, -0.22],
          [0.058, -0.2],
          [0.054, -0.18],
          [0.054, -0.02],
          [0.062, -0.01],
          [0.062, 0.05],
          [0.054, 0.06],
          [0.056, 0.62],
          [0.07, 0.64],
          [0.072, 0.82],
          [0.076, 0.83],
          [0.076, 0.86],
          [0.064, 0.86],
          [0.062, 0.76],
        ],
        30,
      ),
      [0, 0, 0],
      BRASS,
    );
    b.add(
      'gloss',
      turn(
        [
          [0.063, 0.78],
          [0.001, 0.8],
        ],
        24,
      ),
      [0, 0, 0],
      0x0a1420,
    );
    b.add(
      'metal',
      turn(
        [
          [0.001, -0.4],
          [0.014, -0.4],
          [0.016, -0.16],
          [0.02, -0.15],
          [0.02, -0.12],
          [0.001, -0.12],
        ],
        14,
      ),
      [0, 0, 0.088],
      BRASS,
    );
    b.pop();
    b.pop();
    b.add('metal', torus(0.052, 0.012, 22, 7), [0, 1.52, 0, Math.PI / 2], BRASS);
    b.pop();
    W.solid(x, z, 0.7);
  }

  // ---- string lights
  const bulbs = [];
  const poleTop = POLES.map(([x, z]) => {
    const y = H(x, z);
    b.add('greyV', cyl(0.07, 0.05, 4.7, 10, 0.02), [x, y - 0.3, z], [1.5, 1.25, 1.0]);
    b.add('metal', torus(0.06, 0.012, 14, 6), [x, y + 4.22, z, 0, Math.PI / 2], BRASS);
    for (const s of [-1, 1]) {
      const px = x + Math.sign(x) * 0.45;
      const pz = z + s * 0.6;
      b.beam('matte', [x, y + 4.2, z], [px, H(px, pz), pz], 0.012, 0.012, 0xcbb68c, 0);
    }
    W.solid(x, z, 0.3);
    return [x, y + 4.25, z];
  });
  const run = (p, q, sag, n) => {
    const at = (t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t) - 4 * sag * t * (1 - t), lerp(p[2], q[2], t)];
    const pts = [];
    for (let i = 0; i <= 24; i++) pts.push(at(i / 24));
    b.add('rubber', tube(pts, 0.009, 48, 4), [0, 0, 0], 0x15130f);
    for (let i = 1; i < n; i++) bulbs.push(at(i / n));
  };
  run(poleTop[0], poleTop[1], 0.85, 24);
  run(poleTop[1], [tx, ty + TH + 0.15, tz], 0.22, 6);
  run(poleTop[0], [SIGN[0], H(...SIGN) + 4.42, SIGN[1]], 0.3, 8);
  for (const [x, y, z] of bulbs) {
    b.add('rubber', cyl(0.017, 0.015, 0.05, 8, 0.004), [x, y - 0.055, z], 0x15130f);
    b.add(
      'bulb',
      turn(
        spline(
          [
            [0.001, -0.075],
            [0.04, -0.062],
            [0.05, -0.028],
            [0.026, 0.004],
            [0.013, 0.016],
          ],
          3,
        ),
        10,
      ),
      [x, y - 0.065, z],
      [1, 0.42, 0.11],
    );
    W.halo(x, y - 0.1, z, 0.55, [1.0, 0.5, 0.16], 0.08);
  }

  // ---- the beacon: rough stone tower across the ring, with a bronze fire bowl
  const [bx, bz] = BEACON;
  const by = H(bx, bz);
  const BH = 6.0;
  b.push(bx, by, bz);
  const oct = (r, y, h, m, c, bev = 0.05) => {
    const q = ext(circle(r, 8, 0, 0, Math.PI / 8, Math.PI / 8 + TAU).slice(0, 8), h, bev, { seg: 2 });
    q.rotateX(-Math.PI / 2);
    b.add(m, q, [0, y + h / 2, 0], c);
  };
  oct(3.1, -0.8, 1.05, 'stone', [0.92, 0.86, 0.78]);
  oct(2.55, 0.25, 0.28, 'stone', [1.0, 0.94, 0.85]);
  oct(2.05, 0.53, 0.28, 'stone', [0.92, 0.86, 0.78]);
  for (let i = 0; i < 13; i++) {
    const t = i / 13;
    const y = 0.81 + t * (BH - 1.7);
    const h = (BH - 1.7) / 13;
    const r = lerp(1.42, 0.92, Math.pow(t, 0.8));
    for (let k = 0; k < 8; k++) {
      const a = ((k + (i % 2) * 0.5) / 8) * TAU;
      const w = 2 * r * Math.tan(Math.PI / 8) * 0.985;
      const s = 0.8 + R() * 0.3;
      b.push(0, y + h / 2, 0, -a);
      b.add(
        'plaster',
        rbox(0.42, h * 0.985, w, 0.014, 1),
        [r - 0.19 + (R() - 0.5) * 0.035, 0, 0, 0, 0, 0.116],
        [1.45 * s, 1.16 * s, 0.86 * s],
      );
      b.pop();
    }
  }
  b.add('stone', cyl(1.18, 0.72, BH - 1.75, 16, 0.01), [0, 0.8, 0], [0.12, 0.11, 0.1]);
  oct(1.22, BH - 0.92, 0.2, 'stone', [1.05, 0.98, 0.88], 0.04);
  oct(1.42, BH - 0.72, 0.2, 'stone', [0.95, 0.89, 0.8], 0.04);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    b.push(0, 0, 0, a);
    b.add(
      'metal',
      tube(
        [
          [0, BH - 0.52, 1.12],
          [0, BH - 0.3, 1.22],
          [0, BH - 0.02, 1.0],
          [0, BH + 0.22, 1.1],
        ],
        0.045,
        16,
        7,
      ),
      [0, 0, 0],
      0x7a5a30,
    );
    b.pop();
  }
  b.add(
    'metal',
    turn(
      spline(
        [
          [0.2, BH - 0.5],
          [0.34, BH - 0.44],
          [0.62, BH - 0.24],
          [1.02, BH + 0.08],
          [1.24, BH + 0.4],
          [1.3, BH + 0.5],
        ],
        5,
      ).concat([
        [1.34, BH + 0.52],
        [1.34, BH + 0.58],
        [1.26, BH + 0.58],
        [1.16, BH + 0.38],
        [0.7, BH + 0.16],
        [0, BH + 0.12],
      ]),
      40,
    ),
    [0, 0, 0],
    0x9a7038,
  );
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    const c = Math.cos(a);
    const s = Math.sin(a);
    log([bx * 0 + c * 0.75, BH + 0.3, s * 0.75], [c * 0.05, BH + 0.95, s * 0.05], 0.085, 0.07, { char: 1 });
  }
  for (let i = 0; i < 46; i++) {
    const a = R() * TAU;
    const r = 0.95 * Math.sqrt(R());
    b.add('coalB', rbox(0.15, 0.11, 0.12, 0.03, 1), [
      Math.cos(a) * r,
      BH + 0.3 + R() * 0.1,
      Math.sin(a) * r,
      R() * 6,
      R(),
      R(),
    ]);
  }
  // a lantern niche low on the tower, so it reads before it is lit
  b.pop();
  W.solid(bx, bz, 3.2);

  const uK = { value: new THREE.Vector2(1, 0) };
  const uE = { value: 1 };
  const uE2 = { value: 0 };
  const coalM = (e) =>
    std(
      { vertexColors: true, color: 0x1a1512, roughness: 0.95 },
      {
        key: 'coal',
        uniforms: { uE: e, uGlow: U.uGlow },
        frag: [
          [
            '#include <clipping_planes_pars_fragment>',
            '#include <clipping_planes_pars_fragment>\nuniform float uE, uGlow;',
          ],
          [
            '#include <emissivemap_fragment>',
            /* glsl */ `
              {
                float n = texture2D( uNoise, vWPos.xz * .9 + vWPos.y * .7 + uTime * .010 ).r,
                    m = texture2D( uNoise, vWPos.zx * 2.7 - vWPos.y ).g,
                    q = smoothstep( .36, .72, n * .6 + m * .4 + .06 * sin( uTime * 1.7 + n * 20. ) );
                totalEmissiveRadiance = mix( vec3( .5, .03, .003 ), vec3( 1., .40, .07 ), q ) * ( .10 + 1.5 * q ) * uE
                    * uGlow;
              }
            `,
          ],
        ],
      },
    );
  const cut = kit.glow(0.25);
  const sign = kit.glow(0.55);
  const bulb = kit.glow(1.7);
  const tentlamp = kit.glow(3);
  b.build(g, {
    from: 0,
    to: 2,
    reflect: false,
    mats: {
      bark,
      boulder: kit.surf('concrete', 0.42, { bump: 1.9 }),
      cut,
      sign,
      bulb,
      tentlamp,
      coal: coalM(uE),
      coalB: coalM(uE2),
    },
  });

  const fl = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const r = i ? 0.17 : 0;
    fl.push([
      fx + Math.cos(a) * r,
      fy + 0.06,
      fz + Math.sin(a) * r,
      i ? 0.62 : 0.8,
      i ? 1.05 + 0.35 * R() : 1.75,
      R(),
      0,
    ]);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const r = i ? 0.45 : 0;
    fl.push([
      bx + Math.cos(a) * r,
      by + BH + 0.3,
      bz + Math.sin(a) * r,
      i ? 1.05 : 1.5,
      i ? 2.0 + 0.8 * R() : 3.4,
      R(),
      1,
    ]);
  }
  g.add(flames(fl, uK));
  const uS = { value: Array.from({ length: SH }, () => new THREE.Vector4(0, 0, 0, 99)) };
  const uT = { value: Array.from({ length: SH }, () => new THREE.Vector4()) };
  const fw = fireworks({ uS, uT });
  g.add(fw);
  fw.visible = false;
  fw.layers.enable(2); // seen in the lake as well

  // ---- light
  const l1 = W.light(fx, fy + 1.55, fz, 17, [1, 0.5, 0.17], 2.2);
  const l2 = W.light(bx + 0.6, by + BH + 1.1, bz + 3.0, 26, [1, 0.52, 0.18], 0);
  W.lamp(fx, fy + 1, fz, 9, 0.28, [1, 0.5, 0.18]);
  W.lamp(tx - 1.6, ty + 1.2, tz + 2.6, 5, 0.6, [1, 0.56, 0.22]);
  W.lamp(0, 3.5, -4, 13, 0.4, [1, 0.62, 0.3]);
  W.lamp(bx + 1, 2, bz + 4, 9, 1.1, [1, 0.6, 0.28]);
  W.lamp(SIGN[0], 3, SIGN[1] + 1.2, 6, 0.9, [1, 0.62, 0.3]);
  const hb = W.halo(bx, by + BH + 1.5, bz, 5.5, [0, 0, 0], 0.1);
  const hf = W.halo(fx, fy + 0.75, fz, 2.6, [0.95, 0.38, 0.09], 0.05);
  void hf;
  const F = W.world(fx, fy + 0.4, fz);
  const Bw = W.world(bx, by + BH + 0.8, bz);
  const K = W.world(fx, fy + 1.78, fz);
  const O = Array.from({ length: SH }, () => V());
  const spark = { color: [1, 0.45, 0.12], kind: 1 };
  const smoke = { color: [0.3, 0.28, 0.27], kind: 0 };
  const steam = { color: [0.8, 0.8, 0.8], kind: 0 };
  // time of burst after the visit, kind, hue, size, x, y, z in the stop's frame: over the drop beyond the camp
  const SHOW = [
    [3.0, 3, 3, 1.35, -6, 50, -104],
    [4.4, 0, 1, 1.05, 30, 44, -112],
    [5.0, 0, 2, 1.0, -38, 42, -112],
    [5.9, 1, 4, 1.15, 4, 58, -118],
    [6.8, 4, 0, 1.1, -26, 50, -104],
    [7.3, 4, 2, 1.0, 34, 50, -112],
    [8.3, 3, 3, 1.45, 8, 54, -108],
    [9.2, 0, 4, 0.95, -40, 50, -118],
    [9.8, 1, 1, 1.0, 38, 42, -108],
    [10.8, 2, 0, 1.45, -12, 62, -112],
    [11.2, 2, 0, 1.3, 24, 58, -116],
    [11.8, 2, 0, 1.2, -44, 54, -116],
    [12.6, 0, 0, 1.25, 6, 50, -110],
  ];
  const st = { on: false, t: 0, i: 0, next: 0, slot: 0, wait: 6, acc: 0 };
  const fire = (k, hue, size, x, y, z, abs) => {
    const i = st.slot;
    st.slot = (i + 1) % SH;
    O[i].set(x, y, z);
    if (!abs) O[i].applyMatrix4(g.matrixWorld);
    uS.value[i].set(O[i].x, O[i].y, O[i].z, -1.5);
    uT.value[i].set(k, hue, size, Math.random() * 6.28);
  };
  /** A burst lights up the land for a moment. It fades on the graphics card; what is left of the one before adds up. */
  const flash = (i, eye) => {
    const F = U.uFlash.value;
    const S = uS.value[i];
    const now = U.uTime.value;
    const left = Math.exp(Math.min(0, F.w - now) * 2.4);
    const d = Math.hypot(S.x - eye.x, S.y - eye.y, S.z - eye.z);
    const k = (FLASH * uT.value[i].z ** 2) / (1 + (d / 120) ** 2);
    const c = HUES[Math.round(uT.value[i].y)];
    F.set(F.x * left + c[0] * k, F.y * left + c[1] * k, F.z * left + c[2] * k, now);
    U.uFlashD.value.set(S.x - eye.x, S.y - eye.y, S.z - eye.z).normalize();
  };
  const live = (on) => {
    uK.value.y = on;
    uE2.value = on;
    l2.k = on * 5;
    W.halos.color(hb, [1.1 * on, 0.5 * on, 0.14 * on]);
    st.cut = 0.42 + 0.6 * on;
  };
  live(0);
  // ---- round the fire: two on the log behind it, one on the blanket, and one who waves to the car
  const onLog = (a, r, k, o) => {
    const x = fx + Math.cos(a) * r - Math.sin(a) * k;
    const z = fz + Math.sin(a) * r + Math.cos(a) * k;
    const y = H(x - Math.cos(a) * 0.45, z - Math.sin(a) * 0.45);
    return { x, z, y, seat: H(x, z) + 0.44 - y, yaw: Math.atan2(fx - x, fz - z), solid: false, ...o };
  };
  folk(W, g, [
    onLog(4.55, 2.6, -0.42, {
      she: 1,
      skin: 0xa06d47,
      top: 0xb5533c,
      topDo: 'hoodie',
      legs: 0x2a3242,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'sitTalk',
      look: [-0.8, 0.1],
      tall: 1.64,
    }),
    onLog(4.55, 2.6, 0.4, {
      skin: 0x86543a,
      top: 0x3f6f86,
      topDo: 'jacket',
      legs: 0x3c3a36,
      beard: 0.012,
      pose: 'sit',
      look: [0.8, 0],
    }),
    onLog(0.3, 2.65, -0.35, {
      skin: 0x7a4a2e,
      top: 0x6a7f52,
      legs: 0x35425a,
      hairDo: 'curly',
      pose: 'sit',
      look: [0, 0.4],
    }),
    {
      x: -3.2,
      z: 5.4,
      at: [-1.9, 20],
      skin: 0x9a6844,
      top: 0xc98a2c,
      topDo: 'jacket',
      legs: 0x2a3242,
      pose: 'wave',
      every: 7,
      duty: 0.55,
      eyes: 1,
      tall: 1.76,
    },
  ]);
  return {
    detailRange: 260,
    range: 420,
    visit(W2, instant) {
      if (st.on) {
        if (instant && st.t < 20) {
          st.t = 20;
          st.i = SHOW.length;
          live(1);
        }
        return;
      }
      st.on = true;
      st.t = instant ? 20 : 0;
      st.i = instant ? SHOW.length : 0;
      if (instant) live(1);
      else W2.sound?.('whoosh', Bw.x, Bw.y, Bw.z, 0.9);
    },
    tick(dt, W2) {
      cut.userData.k.value = st.cut * (0.1 + 0.9 * U.uNight.value);
      const t = U.uTime.value;
      const fk =
        0.8 + 0.12 * Math.sin(t * 9.1) * Math.sin(t * 5.3) + 0.1 * Math.sin(t * 13.7 + 1) + 0.06 * Math.sin(t * 23);
      l1.k = 1.7 * fk;
      l1.p.x = F.x + 0.05 * Math.sin(t * 7.3);
      l1.p.z = F.z + 0.05 * Math.cos(t * 6.1);
      if (Math.random() < dt * 9)
        W2.fx.emit(
          Object.assign(spark, {
            x: F.x + (Math.random() - 0.5) * 0.4,
            y: F.y + 0.2,
            z: F.z + (Math.random() - 0.5) * 0.4,
            vx: (Math.random() - 0.5) * 0.6,
            vy: 1.4 + Math.random() * 1.4,
            vz: (Math.random() - 0.5) * 0.6,
            size: 0.018 + Math.random() * 0.014,
            grow: 0,
            life: 1.2 + Math.random() * 1.6,
            alpha: 1,
            glow: 5,
            rise: 0.8,
            drag: 0.7,
            wind: 0.6,
          }),
        );
      if (Math.random() < dt * 2.2)
        W2.fx.emit(
          Object.assign(smoke, {
            x: F.x,
            y: F.y + 1.1,
            z: F.z,
            vx: 0,
            vy: 0.9,
            vz: 0,
            size: 0.22,
            grow: 0.34,
            life: 4.5,
            alpha: 0.1,
            rise: 0.25,
            drag: 0.5,
            wind: 0.6,
          }),
        );
      if (Math.random() < dt * 2.5)
        W2.fx.emit(
          Object.assign(steam, {
            x: K.x,
            y: K.y,
            z: K.z,
            vx: 0,
            vy: 0.5,
            vz: 0,
            size: 0.05,
            grow: 0.16,
            life: 1.5,
            alpha: 0.16,
            rise: 0.2,
            drag: 0.8,
            wind: 0.8,
          }),
        );
      if (!st.on) return;
      st.t += dt;
      const on = smooth(0.5, 1.9, st.t);
      if (st.t < 2.4) live(on * (1 + 0.6 * Math.exp(-(((st.t - 1.3) / 0.35) ** 2))));
      else l2.k = 5 * (0.85 + 0.15 * Math.sin(t * 7.7) * Math.sin(t * 4.1));
      if (Math.random() < dt * 14 * on)
        W2.fx.emit(
          Object.assign(spark, {
            x: Bw.x + (Math.random() - 0.5) * 1.4,
            y: Bw.y,
            z: Bw.z + (Math.random() - 0.5) * 1.4,
            vx: (Math.random() - 0.5) * 1.2,
            vy: 2.5 + Math.random() * 2.5,
            vz: (Math.random() - 0.5) * 1.2,
            size: 0.04 + Math.random() * 0.03,
            grow: 0,
            life: 1.6 + Math.random() * 1.8,
            alpha: 1,
            glow: 5,
            rise: 0.9,
            drag: 0.6,
            wind: 0.8,
          }),
        );
      while (st.i < SHOW.length && st.t >= SHOW[st.i][0] - 1.5) {
        const s = SHOW[st.i++];
        fire(s[1], s[2], s[3], s[4], s[5], s[6]);
        if (st.i === SHOW.length) st.wait = 9;
      }
      if (st.i >= SHOW.length && (st.wait -= dt) < 0) {
        st.wait = 6 + Math.random() * 9;
        const k = [0, 1, 2, 2, 3, 4][(Math.random() * 6) | 0];
        fire(
          k,
          (Math.random() * 5) | 0,
          0.8 + Math.random() * 0.35,
          (Math.random() - 0.5) * 80,
          40 + Math.random() * 22,
          -104 - Math.random() * 16,
        );
      }
      if (st.big) {
        st.bt += dt;
        while (st.big.length && st.bt >= st.big[0][0] - 1.5) fire(...st.big.shift().slice(1), true);
        if (!st.big.length && (st.bw = (st.bw || 1.2) - dt) < 0) {
          st.bw = 0.9 + Math.random() * 1.6;
          fire(
            [0, 0, 1, 2, 3, 4][(Math.random() * 6) | 0],
            (Math.random() * 5) | 0,
            2.6 + Math.random() * 1.4,
            -150 + Math.random() * 270,
            120 + Math.random() * 60,
            -70 + Math.random() * 90,
            true,
          );
        }
      }
      let any = false;
      const eye = W2.cam.position;
      for (let i = 0; i < SH; i++) {
        const s = uS.value[i];
        if (s.w > 6) continue;
        const o = s.w;
        s.w += dt;
        any = true;
        if (o < 0 && s.w >= 0) {
          flash(i, eye);
          const q = Math.min(1, 150 / Math.hypot(s.x - eye.x, s.y - eye.y, s.z - eye.z));
          W2.sound?.('firework', eye.x + (s.x - eye.x) * q, eye.y + (s.y - eye.y) * q, eye.z + (s.z - eye.z) * q, 0.8);
        }
      }
      fw.visible = any; // far bursts are still heard
    },
    /**
     * The end of the drive. calls: [seconds, x, z] of every stop as the light runs past it; each answers with a burst,
     * then the show moves out over the lake.
     */
    finale(calls) {
      if (!st.on) {
        st.on = true;
        st.t = 20;
        live(1);
      }
      st.i = SHOW.length;
      st.wait = 1e9;
      st.bt = 0;
      st.bw = 0;
      const last = calls.at(-1)[0];
      st.big = calls
        .map(([t, x, z], i) => [t, [0, 1, 4][i % 3], i % 5, 1.9, x, Math.max(0, W.env.height(x, z)) + 58, z])
        .concat([
          [last + 0.8, 3, 3, 4.4, -60, 150, -10],
          [last + 1.6, 0, 0, 3.4, 60, 165, -40],
          [last + 2.0, 0, 1, 3.2, -170, 150, 20],
          [last + 2.7, 1, 4, 3.4, -40, 178, -60],
          [last + 3.3, 2, 0, 4.2, 40, 185, 10],
          [last + 3.6, 2, 0, 4.0, -130, 180, -20],
        ]);
    },
    /** Quiet again: the drive starts over. */
    rest() {
      st.big = null;
      st.wait = 6;
    },
  };
}
const _q = V();
