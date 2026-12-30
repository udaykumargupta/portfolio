// CodeChef: an open-air kitchen. A great copper pot simmers over a wood fire; when you arrive it boils over and three
// golden stars rise out of it.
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
  circle,
  bend,
  canvasTex,
  panel,
  mat4,
  instances,
  lin,
  FONT,
} from '../kit.js';
import { spline, lerp, clamp, smooth, rand, easeOut, easeBack } from './lib.js';
import { folk } from '../people.js';

// a phone held upright: wider and higher, so that the stars clear the road sign
const tall = () => innerWidth < innerHeight;
// a short phone, or one with browser bars: the card leaves only a strip, which needs a wider lens
const short = () => tall() && innerHeight < 700;
export const shot = {
  pos: [-3.2, 5.2, 10.6],
  hour: 12.2,
  get look() {
    return [-0.25, short() ? 3.1 : tall() ? 3.8 : 2.65, -0.6];
  },
  get fov() {
    return short() ? 73 : tall() ? 56 : 46;
  },
};
export const plan = { clear: [[0, 0, 10, 2]], ground: [{ x: 0, z: 0, r: 8.6, kind: 'cobble', soft: 0.8 }] };

const BRICK = [
  [1.35, 0.42, 0.2],
  [1.1, 0.33, 0.17],
  [1.55, 0.56, 0.28],
  [0.95, 0.3, 0.18],
  [1.3, 0.5, 0.3],
];
const BRASS = 0xd6a044;
const IRON = 0x4a4744;
const WOOD = [1.7, 1.15, 0.78];
const MUD = [1.75, 1.18, 0.72];
const YP = 0.24;
const CH = 1.32;
const RO = 1.95;
const RI = 1.38; // paved floor, height and radii of the stove
const POT = [
  [0.0, 0.8],
  [0.45, 0.83],
  [0.88, 0.95],
  [1.22, 1.18],
  [1.47, 1.5],
  [1.6, 1.86],
  [1.6, 2.16],
  [1.5, 2.44],
  [1.35, 2.62],
  [1.27, 2.72],
  [1.28, 2.79],
  [1.4, 2.86],
  [1.52, 2.9],
]; // outside of the pot, bottom to lip (above the floor)
const SURF = 2.71;
const RS = 1.27; // simmering surface

// ---- materials made for this place
const HASH = /* glsl */ `
  // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
  vec3 h33( vec3 p ) {
    p = fract( p * vec3( .1031, .1030, .0973 ) );
    p += dot( p, p.yxz + 33.33 );
    return fract( ( p.xxy + p.yxx ) * p.zyx );
  }
`;
/** Beaten metal: every hammer blow leaves a shallow facet; brown bloom in the hollows, soot where the fire reaches. */
function beaten() {
  return std(
    { vertexColors: true, metalness: 1, roughness: 0.27, side: THREE.DoubleSide },
    {
      key: 'beaten',
      uniforms: { uFire: HEAT, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vO, vOn; varying mat3 vNm;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vOn = normal; vNm = normalMatrix;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vO, vOn;
            varying mat3 vNm;
            uniform float uFire, uGlow;
            vec3 dent;
            float dEdge, grime;
          ` + HASH,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              vec3 p = vO * 15., i0 = floor( p ), best = vec3( 0. );
              float d1 = 9., d2 = 9.;
              for ( int z = -1; z <= 1; z++ ) for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
                vec3 c = i0 + vec3( x, y, z ), q = c + .15 + .7 * h33( c ) - p;
                float d = dot( q, q );
                if ( d < d1 ) {
                  d2 = d1;
                  d1 = d;
                  best = q;
                } else if ( d < d2 ) d2 = d;
              }
              float fw = clamp( 1.6 - length( fwidth( p ) ) * 1.6, 0., 1. );
              dent = best * fw;
              dEdge = smoothstep( .0, .32, sqrt( d2 ) - sqrt( d1 ) );
              float n = textureLod( uNoise, vO.xy * .21 + vO.z * .17, 0. ).r,
                  n2 = textureLod( uNoise, vO.zy * .63 + vO.x * .31, 0. ).g, a = atan( vO.z, vO.x );
              grime = smoothstep( .50, .82, n * .62 + n2 * .38 );
              grime = max( grime * .75, ( 1. - dEdge ) * .10 * fw );
              diffuseColor.rgb *= mix( vec3( 1. ), vec3( .50, .32, .25 ), grime );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .16, .27, .22 ),
                  smoothstep( .70, .86, n2 + .18 * n ) * .30 );
            }
          `,
        ],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float roughnessFactor = roughness + grime * .30 + ( 1. - vColor.g / max( vColor.r, .01 ) ) * .0;
            float soot = clamp( 1. - max( vColor.r, max( vColor.g, vColor.b ) ) * 4., 0., 1. );
            roughnessFactor = mix( roughnessFactor, .85, soot );
          `,
        ],
        ['#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * ( 1. - soot );'],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              vec3 on = normalize( vOn ), g = dent - on * dot( dent, on );
              normal = normalize( normal + normalize( vNm * ( g + 1e-5 ) ) * length( g ) * .20 * faceDirection );
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float under = smoothstep( .35, -.65, normalize( vOn ).y ) * smoothstep( 2.5, 1.0, vO.y );
              totalEmissiveRadiance += vec3( 1., .30, .06 ) * under * uFire * uGlow * .07 * ( 1. - soot * .6 );
            }
          `,
        ],
      ],
    },
  );
}
/** Earth plaster under limewash: brush marks, a few worn patches, no two square metres the same. */
const wash = () =>
  std(
    { vertexColors: true, roughness: 0.96 },
    {
      key: 'wash',
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vO;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvO = position;'],
      ],
      frag: [
        ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vO;'],
        [
          '#include <map_fragment>',
          /* glsl */ `
            #include <map_fragment>
            {
              vec2 q = vec2( vO.x + vO.z, vO.y );
              float a = textureLod( uNoise, q * vec2( .10, .13 ), 0. ).r,
                  c = textureLod( uNoise, q * vec2( .9, .28 ), 0. ).g,
                  w = textureLod( uNoise, q * .42 + 3., 0. ).g * .6 + a * .5;
              diffuseColor.rgb *= .80 + .26 * a + .16 * ( c - .5 );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .30, .17, .09 ),
                  smoothstep( .66, .74, w + .10 * smoothstep( .9, .2, vO.y ) ) * .75 );
            }
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              vec2 q = vec2( vO.x + vO.z, vO.y ) * vec2( .5, .7 );
              float h0 = textureLod( uNoise, q, 0. ).g;
              normal = normalize( normal + .5 * ( vec3( textureLod( uNoise, q + vec2( .004, 0. ), 0. ).g,
                  textureLod( uNoise, q + vec2( 0., .004 ), 0. ).g, h0 ) - h0 ) );
            }
          `,
        ],
      ],
    },
  );
/** Coarse cloth: threads over and under, fading out with distance. */
const weave = () =>
  std(
    { vertexColors: true, roughness: 0.95, side: THREE.DoubleSide },
    {
      key: 'sack',
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vO, vOn;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vOn = normal;'],
      ],
      frag: [
        ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nvarying vec3 vO, vOn;'],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              vec2 t = vec2( abs( vOn.x ) > abs( vOn.z ) ? vO.z : vO.x, abs( vOn.y ) > .8 ? vO.z : vO.y ) * 46.;
              float w = length( fwidth( t ) ), k = clamp( 1.4 - w * 1.5, 0., 1. );
              vec2 i = floor( t ), f = fract( t ) - .5;
              float o = mod( i.x + i.y, 2. ), th = o > .5 ? 1. - 3.2 * f.x * f.x : 1. - 3.2 * f.y * f.y;
              float n = textureLod( uNoise, vO.xy * .7 + vO.z * .4, 0. ).r;
              diffuseColor.rgb *= mix( .74, .45 + .75 * th, k ) * ( .65 + .75 * n );
            }
          `,
        ],
      ],
    },
  );

const HEAT = { value: 1 };
const BOIL = { value: 0 };
const SPILL = { value: 0 };
const STIR = { value: new THREE.Vector4(0, 0, 0, 0) };
const LIT = { value: 0 };
const BUB = /* glsl */ `
  float h21( vec2 p ) {
    p = fract( p * vec2( 123.34, 456.21 ) );
    p += dot( p, p + 45.32 );
    return fract( p.x * p.y );
  }
  // bubbles swell, dome up and burst; returns height
  float bubbles( vec2 p, float s, float t, float dens ) {
    vec2 q = p * s, i = floor( q );
    float h = 0.;
    for ( int y = -1; y <= 1; y++ ) for ( int x = -1; x <= 1; x++ ) {
      vec2 c = i + vec2( x, y );
      float r = h21( c ), r2 = h21( c + 7.7 ), ph = fract( t * ( .35 + .5 * r ) + r2 ),
          id = floor( t * ( .35 + .5 * r ) + r2 );
      vec2 o = vec2( h21( c + id ), h21( c - id * 1.7 ) ) * .6 + .2;
      if ( h21( c + id * 3.1 ) > dens ) continue;
      float R = .44 * sqrt( ph ) * ( .55 + .45 * r2 ), d = length( q - c - o ) / R;
      if ( d < 1. ) h = max( h, sqrt( 1. - d * d ) * R * smoothstep( 1., .965, ph ) );
      else h += .10 * R * exp( -( d - 1. ) * 7. );
    }
    return h / s;
  }
  float broth( vec2 p ) {
    float t = uTime, r = length( p ), k = .35 + .65 * uBoil;
    float a = uStir.z * .22 + 1.5 * sin( uStir.z * .07 ) * ( 1. - r * .7 );
    vec2 q = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) ) * p;
    vec2 w = p - uStir.xy;
    float wake = exp( -dot( w, w ) * 5. );
    float h = .030 * ( textureLod( uNoise, q * .33 + t * .012, 0. ).r - .5 ) * ( 1. + 2.5 * uBoil );
    h += bubbles( p, 3.1, t * ( .55 + .5 * uBoil ), .30 + .55 * uBoil ) * .62;
    h += bubbles( p + 3.3, 6.5, t * ( .8 + .6 * uBoil ), .34 + .5 * uBoil ) * .7;
    h += bubbles( p + 9.1, 13., t * 1.1, .25 + .55 * smoothstep( .75, 1.25, r ) ) * .8;
    return h - wake * .02;
  }
`;
function brothMat() {
  return std(
    { color: 0xffffff, roughness: 0.2 },
    {
      key: 'broth',
      uniforms: { uBoil: BOIL, uStir: STIR, uGlow: U.uGlow, uLit: LIT },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec2 vP; varying mat3 vNm;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvP = position.xz; vNm = normalMatrix;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec2 vP;
            varying mat3 vNm;
            uniform float uBoil, uGlow, uLit;
            uniform vec4 uStir;
            float bh;
            vec2 bg;
            float oil;
          ` + BUB,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              float e = .012;
              bh = broth( vP );
              bg = vec2( broth( vP + vec2( e, 0. ) ) - bh, broth( vP + vec2( 0., e ) ) - bh ) / e;
              float r = length( vP ), a = uStir.z * .22 + 1.5 * sin( uStir.z * .07 ) * ( 1. - r * .7 );
              vec2 q = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) ) * vP;
              float n = textureLod( uNoise, q * .9, 0. ).g, m = textureLod( uNoise, q * .35 + 4., 0. ).r,
                  sp = textureLod( uNoise, q * 3.1, 0. ).a;
              vec3 c = mix( vec3( .40, .085, .008 ), vec3( .74, .27, .025 ), smoothstep( .3, .7, m ) );
              oil = smoothstep( .54, .62, n );
              c = mix( c, vec3( .56, .10, .004 ), oil * .75 );
              vec2 g = q * 9.;
              vec2 gi = floor( g ), gf = fract( g ) - .5;
              float lr = h21( gi );
              vec2 lo = ( vec2( h21( gi + 3. ), h21( gi + 5. ) ) - .5 ) * .5;
              float la = lr * 40.;
              vec2 lp = mat2( cos( la ), sin( la ), -sin( la ), cos( la ) ) * ( gf - lo );
              float leaf = lr > .72 ? smoothstep( .02, -.02, length( lp * vec2( 1., 2.3 ) ) - .20 ) : 0.;
              c = mix( c, vec3( .05, .15, .016 ) * ( .7 + .9 * lr ), leaf );
              c = mix( c, vec3( .86, .50, .13 ), smoothstep( .98, 1.27, r + ( n - .5 ) * .25 ) * .55 );
              c += bh * vec3( 2.2, 1.1, .25 );
              diffuseColor.rgb = c;
            }
          `,
        ],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = mix( .22, .09, oil );'],
        ['#include <normal_fragment_maps>', 'normal = normalize( vNm * normalize( vec3( -bg.x, 1., -bg.y ) ) );'],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float r = length( vP );
              totalEmissiveRadiance += vec3( 1., .42, .07 ) * uGlow
                  * ( uLit * ( .05 + 4.5 * max( bh, 0. ) + .22 * smoothstep( 1.1, 0., r ) ) + .05 * uNight );
            }
          `,
        ],
      ],
    },
  );
}
/** What ran over the lip: a skin that follows the outside of the pot and creeps down in tongues. */
function spillMat() {
  return std(
    { color: 0xffffff, roughness: 0.34 },
    {
      key: 'spill',
      uniforms: { uSp: SPILL, uGlow: U.uGlow, uLit: LIT },
      vert: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec2 vS;
            varying vec3 vOn;
            varying mat3 vNm;
            varying float vL;
            attribute float along;
          `,
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            #include <begin_vertex>
            vS = vec2( atan( position.z, position.x ), position.y );
            vL = along;
            vOn = normal;
            vNm = normalMatrix;
          `,
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec2 vS;
            varying vec3 vOn;
            varying mat3 vNm;
            varying float vL;
            uniform float uSp, uGlow, uLit;
            float th;
            vec2 tg;
            float hs( float n ) { return fract( sin( n * 127.1 ) * 43758.5 ); }
            float film( float a, float l ) {
              float f = -1.;
              a = a / 6.28318 * 34.;
              float i = floor( a );
              for ( float k = -1.; k <= 1.; k++ ) {
                float j = mod( i + k + 34., 34. ), r = hs( j + 1. ), r2 = hs( j + 11. ),
                    len = uSp * ( .10 + 1.15 * r * r * r + .22 * r2 ),
                    wd = ( .30 + .42 * r2 ) * ( 1. - .45 * smoothstep( 0., len, l ) ),
                    x = a - i - k - .5 - ( r2 - .5 ) * .5 - sin( l * 7. + r * 20. ) * .07;
                float body = 1. - abs( x ) / wd;
                float tip = length( vec2( x / wd, ( l - len + .08 ) / .10 ) );
                float v = l < len - .08 ? body : 1. - tip;
                f = max( f, v );
              }
              f = max( f, ( min( uSp * 1.1, .50 + .03 * sin( a * 1.7 ) ) - l ) * 9. );
              return f;
            }
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            th = film( vS.x, vL );
            if ( th < 0. ) discard;
            {
              float e = .02;
              tg = vec2( film( vS.x + e, vL ) - th, film( vS.x, vL + e ) - th ) / e;
              float k = smoothstep( 0., .5, th );
              diffuseColor.rgb = mix( vec3( .52, .10, .006 ), vec3( .88, .33, .03 ), k );
            }
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              float k = 1. - smoothstep( .15, .75, th );
              vec3 on = normalize( vOn ), ta = normalize( vec3( -sin( vS.x ), 0., cos( vS.x ) ) ),
                  dn = normalize( cross( ta, on ) );
              if ( dn.y > 0. ) dn = -dn;
              normal = normalize( vNm * ( on - ( ta * tg.x * .10 + dn * tg.y * .05 ) * k ) );
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            totalEmissiveRadiance += vec3( 1., .36, .05 ) * uGlow * uLit * ( .05 + .20 * smoothstep( .2, .9, th ) );
          `,
        ],
      ],
    },
  );
}
/**
 * Flame sheets: each turns to the eye about its own upright axis; heat runs from white-yellow at the root to dark red
 * tips.
 */
function flames(list) {
  const g = new THREE.InstancedBufferGeometry();
  const P = [];
  const I = [];
  const nx = 4;
  const ny = 10;
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      P.push((i / nx) * 2 - 1, j / ny, 0);
      if (i && j) {
        const a = (j - 1) * (nx + 1) + i - 1;
        I.push(a, a + 1, a + nx + 1, a + 1, a + nx + 2, a + nx + 1);
      }
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.slice(0, 4))), 4));
  g.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((q) => q.slice(4, 8))), 4));
  g.instanceCount = list.length;
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      uniforms: { ...U, uHeat: HEAT },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        uniform float uTime, uHeat;
        attribute vec4 iA, iB;
        varying vec2 vU;
        varying float vS;
        varying vec3 vWPos;
        void main() {
          vec3 o = ( modelMatrix * vec4( iA.xyz, 1. ) ).xyz;
          vec2 d = normalize( cameraPosition.xz - o.xz );
          vec3 r = vec3( d.y, 0., -d.x );
          float y = position.y, H = iB.x * ( .75 + .25 * uHeat );
          vS = iB.y;
          vU = position.xy;
          vec2 lean = ( mat3( modelMatrix ) * vec3( iB.z, 0., iB.w ) ).xz;
          float sway = sin( uTime * 3.1 + vS * 40. - y * 3. ) * .10 * y;
          vec3 p = o + r * ( position.x * iA.w + sway * H ) + vec3( lean.x * y * y, y * H, lean.y * y * y );
          vWPos = p;
          gl_Position = projectionMatrix * viewMatrix * vec4( p, 1. );
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D uNoise;
        uniform float uTime, uGlow, uHeat, uNight;
        varying vec2 vU;
        varying float vS;
        varying vec3 vWPos;
        void main() {
          float y = vU.y, t = uTime * ( .85 + .3 * fract( vS * 7. ) ) + vS * 17.;
          vec2 q = vec2( vU.x * .16 + vS * 3.7, y * .20 );
          float w1 = texture2D( uNoise, q * 1.0 + vec2( 0., -t * .16 ) ).r,
              w2 = texture2D( uNoise, q * 2.6 + vec2( w1 * .10, -t * .34 ) ).g,
              w3 = texture2D( uNoise, q * 5.5 + vec2( w2 * .06, -t * .62 ) ).g;
          float x = vU.x + ( w1 - .5 ) * 1.5 * y + ( w2 - .5 ) * .55 * smoothstep( .05, .6, y );
          float wid = mix( .82, .06, pow( y, .8 ) ) * ( .72 + .55 * w1 );
          float f = 1. - abs( x ) / wid;
          f -= ( w2 * .75 + w3 * .5 - .42 ) * ( .35 + 1.55 * y );
          f *= smoothstep( 1., .72, y );
          f = clamp( f * 1.5, 0., 1. );
          float T = f * ( 1.12 - .62 * y );
          if ( T < .015 ) discard;
          vec3 c = mix( vec3( .75, .055, .004 ), vec3( 1., .26, .02 ), smoothstep( .03, .28, T ) );
          c = mix( c, vec3( 1., .62, .13 ), smoothstep( .25, .60, T ) );
          c = mix( c, vec3( 1., .88, .48 ), smoothstep( .58, 1., T ) );
          float a = smoothstep( .015, .22, T );
          c = mix( c, vec3( .10, .16, .9 ), smoothstep( .13, .0, y ) * .35 * ( 1. - T ) );
          gl_FragColor = vec4( c * a * uGlow * ( .75 + 1.5 * T * T ) * ( .55 + .45 * uHeat ), a * .55 );
        }
      `,
    }),
  );
  m.material.uniforms.uGlow = U.uGlow;
  m.frustumCulled = false;
  m.renderOrder = 40;
  return m;
}
/** Charcoal and split wood that glows from within. */
const emberMat = () =>
  std(
    { vertexColors: true, roughness: 0.95 },
    {
      key: 'ember',
      uniforms: { uHeat: HEAT, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vO;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvO = position;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying vec3 vO; uniform float uHeat, uGlow;',
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            #include <map_fragment>
            diffuseColor.rgb = vec3( .012, .010, .009 ) + vec3( .16 )
                * smoothstep( .55, .8, textureLod( uNoise, vO.xz * .9 + vO.y, 0. ).g );
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              float n = textureLod( uNoise, vO.xz * .55 + vO.y * .4 + uTime * .010, 0. ).r,
                  m = textureLod( uNoise, vO.zy * 1.7 + vO.x, 0. ).g,
                  k = smoothstep( .42, .80, n * .6 + m * .55 + .10 * sin( uTime * 1.7 + vO.x * 9. ) ) * vColor.r;
              totalEmissiveRadiance += mix( vec3( .9, .06, .003 ), vec3( 1., .48, .08 ), k ) * k * uGlow * 1.7 * uHeat;
            }
          `,
        ],
      ],
    },
  );

// ---- shapes
const starPts = (R, r, n = 5) =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = Math.PI / 2 + (i * Math.PI) / n;
    const q = i % 2 ? r : R;
    return [Math.cos(a) * q, Math.sin(a) * q];
  });
/** Cast star: ten facets a side rising to a soft point, thick rim, corners rounded by the mould. */
function castStar(R) {
  const P = [];
  const I = [];
  const rim = [];
  const N = 60;
  const o = starPts(R, R * 0.5);
  for (let i = 0; i < 10; i++) {
    const a = o[i];
    const b = o[(i + 1) % 10];
    const z = o[(i + 9) % 10];
    const k = i % 2 ? 0.1 : 0.16;
    const p0 = [lerp(a[0], z[0], k), lerp(a[1], z[1], k)];
    const p1 = [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
    for (let j = 0; j <= 5; j++) {
      const t = j / 5;
      const u = 1 - t;
      rim.push([u * u * p0[0] + 2 * u * t * a[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * a[1] + t * t * p1[1]]);
    }
  }
  const n = rim.length;
  const L = [
    [0.0, 0.34],
    [0.35, 0.265],
    [0.7, 0.165],
    [0.9, 0.105],
    [0.97, 0.072],
    [1.0, 0.03],
  ];
  for (const s of [1, -1])
    for (const [k, z] of s > 0 ? L : L.slice().reverse())
      for (let i = 0; i < n; i++) P.push(rim[i][0] * k, rim[i][1] * k, z * R * s);
  const rows = L.length * 2;
  for (let j = 0; j < rows - 1; j++)
    for (let i = 0; i < n; i++) {
      const a = j * n + i;
      const b = j * n + ((i + 1) % n);
      const c = a + n;
      const d = b + n;
      I.push(a, c, b, b, c, d);
    }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
const lathe = (p, seg = 28, n = 2) => turn(spline(p, n), Math.round(seg * 0.72), { crease: 50 });
/** A brick of which only the outer face shows: face, four worn edges, four sides. */
function face(w, h, d, r) {
  const X = w / 2;
  const Y = h / 2;
  const Z = d / 2;
  const P = [];
  const N = [];
  const I = [];
  const q = (a, n) => {
    const k = P.length / 3;
    a.forEach((v, i) => {
      P.push(...v);
      N.push(...(Array.isArray(n[0]) ? n[i] : n));
    });
    I.push(k, k + 1, k + 2, k, k + 2, k + 3);
  };
  const f = [
    [-X + r, -Y + r, Z],
    [X - r, -Y + r, Z],
    [X - r, Y - r, Z],
    [-X + r, Y - r, Z],
  ];
  const e = [
    [-X, -Y, Z - r],
    [X, -Y, Z - r],
    [X, Y, Z - r],
    [-X, Y, Z - r],
  ];
  const k = [
    [-X, -Y, -Z],
    [X, -Y, -Z],
    [X, Y, -Z],
    [-X, Y, -Z],
  ];
  const O = [
    [0, -1, 0],
    [1, 0, 0],
    [0, 1, 0],
    [-1, 0, 0],
  ];
  q(f, [0, 0, 1]);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    q([e[i], e[j], f[j], f[i]], [O[i], O[i], [0, 0, 1], [0, 0, 1]]);
    q([k[i], k[j], e[j], e[i]], O[i]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}

export function build(W, g) {
  const kit = W.kit;
  const R = rand(42);
  const b = new Builder(kit);
  const gy = W.ground(0, 0);
  const Q = (a, r, y = 0) => [Math.sin(a) * r, y, Math.cos(a) * r];
  // ---- floor: two shallow steps of laid stone
  b.push(0, gy, 0);
  b.add(
    'stone',
    turn(
      [
        [8.15, -0.5],
        [8.15, 0.07],
        [8.08, 0.12],
        [7.0, 0.12],
      ],
      72,
    ),
    [0, 0, 0],
    [1.15, 1.02, 0.86],
  );
  b.add(
    'stone',
    turn(
      [
        [7.35, 0.05],
        [7.35, 0.19],
        [7.28, YP],
        [0, YP],
      ],
      72,
    ),
    [0, 0, 0],
    [1.05, 0.96, 0.84],
  );
  b.pop();
  const G = new THREE.Group();
  G.position.y = gy + YP;
  g.add(G);
  b.push(0, gy + YP, 0);
  // ---- the stove: brick on edge, laid course by course, black where the smoke goes
  const bw = 0.3;
  const bh = 0.098;
  const mo = 0.014;
  const soot = (c, k) => c.map((v) => v * lerp(1, 0.1, clamp(k)));
  const pick = () => {
    const c = BRICK[Math.floor(R() * BRICK.length)];
    const v = 0.8 + R() * 0.4;
    return c.map((x) => x * v);
  };
  const fz = 2.22;
  const fw = 1.02;
  const aw = 0.56;
  const as = 0.38;
  const mouth = (x, y) => (y < as ? Math.abs(x) < aw : Math.hypot(x, y - as) < aw);
  const SM = (x, y) => clamp(1.25 - Math.hypot(x * 0.9, Math.max(0, y - as - aw)) * 1.5) * smooth(0.2, 1.0, y) * 0.85;
  b.add(
    'plaster',
    turn(
      [
        [RI + 0.02, -0.1],
        [RO - 0.05, -0.1],
        [RO - 0.05, CH - 0.04],
        [RI, CH - 0.02],
      ],
      56,
      { start: Math.PI / 2 + 0.36, arc: Math.PI * 2 - 0.72 },
    ),
    [0, 0, 0],
    [0.75, 0.62, 0.5],
  );
  b.add(
    'plaster',
    turn(
      [
        [RI + 0.03, CH],
        [RI, 0],
      ]
        .reverse()
        .map(([r, y]) => [r, y]),
      56,
      { start: Math.PI / 2 + 0.36, arc: Math.PI * 2 - 0.72 },
    ),
    [0, 0, 0, 0, 0, 0, [1, 1, 1]],
    [0.05, 0.04, 0.04],
  );
  b.add(
    'plaster',
    ext(
      [
        [-fw + 0.03, -0.1],
        [-aw, -0.1],
        ...circle(aw, 18, 0, as, Math.PI, 0),
        [aw, -0.1],
        [fw - 0.03, -0.1],
        [fw - 0.03, CH - 0.03],
        [-fw + 0.03, CH - 0.03],
      ],
      0.98,
      0,
    ),
    [0, 0, fz - 0.55],
    (x, y, z) => (z > 0.4 ? [0.75, 0.62, 0.5] : [0.05, 0.042, 0.04]),
  );
  const brick = face(bw, bh, 0.15, 0.013);
  const half = face(bw / 2 - 0.01, bh, 0.15, 0.013);
  const nc = 11;
  for (let k = 0; k < nc; k++) {
    const y = 0.06 + k * (bh + mo);
    const n = Math.round((Math.PI * 2 * RO) / (bw + mo));
    for (let i = 0; i < n; i++) {
      const a = ((i + (k % 2) * 0.5) / n) * Math.PI * 2;
      const x = Math.sin(a) * RO;
      const z = Math.cos(a) * RO;
      if (z > 0 && Math.abs(x) < fw - 0.02) continue;
      b.add(
        'plaster',
        brick,
        [
          Math.sin(a) * (RO - 0.045 + R() * 0.008),
          y,
          Math.cos(a) * (RO - 0.045),
          a,
          (R() - 0.5) * 0.02,
          (R() - 0.5) * 0.015,
        ],
        soot(pick(), smooth(0.9, 1.35, y) * 0.55 + R() * 0.12),
      );
    }
    const m = Math.round((fw * 2) / (bw + mo));
    for (let i = -1; i <= m; i++) {
      const x = -fw + (i + 0.5 + (k % 2) * 0.5) * (bw + mo);
      if (x - bw / 2 < -fw - 0.02 || x + bw / 2 > fw + 0.03) {
        const s = Math.sign(x);
        const hx = s * (fw - bw / 4);
        if (Math.abs(x) < fw + 0.02) b.add('plaster', half, [hx, y, fz - 0.1, 0, 0, 0], soot(pick(), SM(hx, y)));
        continue;
      }
      if (Math.hypot(x, Math.max(0, y - as)) < aw + 0.25 && (y > as || Math.abs(x) < aw + bw / 2 - 0.02)) {
        if (y <= as + 0.05 && Math.abs(x) >= aw)
          b.add('plaster', half, [Math.sign(x) * (aw + 0.3), y, fz - 0.1], soot(pick(), SM(x, y)));
        continue;
      }
      b.add('plaster', brick, [x, y, fz - 0.1, 0, 0, (R() - 0.5) * 0.015], soot(pick(), SM(x, y)));
    }
    for (const s of [-1, 1])
      for (let j = 0; j < 2; j++)
        b.add(
          'plaster',
          brick,
          [s * (fw - 0.075), y, fz - 0.3 - j * (bw + mo) + (k % 2) * 0.12, (s * Math.PI) / 2],
          soot(pick(), smooth(0.9, 1.35, y) * 0.3),
        );
  }
  {
    const n = 13;
    const v = ext(
      [
        [-0.052, 0],
        [0.052, 0],
        [0.068, 0.24],
        [-0.068, 0.24],
      ],
      0.17,
      0.012,
    );
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + ((i + 0.5) / n) * Math.PI;
      const x = Math.sin(a) * aw;
      const y = as + Math.cos(a) * aw;
      b.add('plaster', v, [x, y, fz - 0.09, 0, 0, -a], soot(pick(), 0.25 + 0.55 * Math.cos(a) + R() * 0.1));
    }
    for (const s of [-1, 1])
      for (let k = 0; k < 4; k++)
        b.add(
          'plaster',
          rbox(0.24, bh, 0.17, 0.014),
          [s * (aw + 0.12), 0.05 + k * (bh + mo), fz - 0.09],
          soot(pick(), 0.15),
        );
  }
  {
    const n = 44;
    for (let i = 0; i < n; i++) {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      if (Math.cos(a) * RO > 0 && Math.abs(Math.sin(a) * RO) < fw - 0.05) continue;
      b.add(
        'plaster',
        rbox(0.245, 0.11, 0.64, 0.02),
        [...Q(a, (RO + RI) / 2 + 0.03, CH + 0.02), a, 0, (R() - 0.5) * 0.02],
        (x, y, z) => soot(BRICK[i % 5], z < 0.1 ? 0.9 : 0.35),
      );
    }
    for (let i = 0; i < 7; i++)
      b.add(
        'plaster',
        rbox(0.285, 0.11, 1.02, 0.02),
        [(i - 3) * 0.298, CH + 0.02, fz - 0.44, 0, 0, (R() - 0.5) * 0.02],
        (x, y, z) => soot(BRICK[(i * 3) % 5], z < 0 ? 0.95 : 0.5),
      );
  }
  for (const a of [0.0, 2.1, 4.2])
    b.add('plaster', rbox(0.34, 0.2, 0.42, 0.04), [...Q(a + 0.9, RI + 0.1, CH + 0.14), a + 0.9], [0.1, 0.075, 0.06]);
  // ashes on the hearth stone
  b.box('stone', 1.9, 0.1, 0.95, [0, 0.0, fz + 0.42], [0.62, 0.55, 0.48], 0.04, 1);
  b.add(
    'plaster',
    bend(
      turn(
        [
          [0.62, 0],
          [0.42, 0.06],
          [0.15, 0.1],
          [0, 0.11],
        ]
          .reverse()
          .map(([r, y]) => [r, y])
          .reverse(),
        26,
      ),
      (v) => {
        const a = Math.atan2(v.z, v.x);
        const k = 1 + 0.18 * Math.sin(a * 3 + 1) + 0.09 * Math.sin(a * 7);
        v.x *= k;
        v.z *= k * 0.62;
        v.y += v.y * 0.35 * Math.sin(v.x * 23) * Math.cos(v.z * 19);
      },
    ),
    [0.08, 0.05, fz + 0.24],
    (x, y, z) => {
      const k = 0.35 + 0.65 * smooth(0.62, 0.2, Math.hypot(x, z * 1.5));
      return [0.95 * k, 0.9 * k, 0.86 * k];
    },
  );
  // ---- fire bed: glowing charcoal, split logs feeding in from the mouth
  const coal = bend(new THREE.IcosahedronGeometry(0.1, 1), (v) => {
    const k = 1 + 0.35 * Math.sin(v.x * 40 + v.y * 31) * Math.cos(v.z * 37);
    v.multiplyScalar(k);
  });
  for (let i = 0; i < 62; i++) {
    const a = R() * 6.28;
    const r = Math.sqrt(R()) * 1.2;
    b.add(
      'ember',
      coal,
      [Math.sin(a) * r, 0.05 + R() * 0.1, Math.cos(a) * r, R() * 6, R() * 6, 0, 0.6 + R() * 0.8],
      [1, 1, 1],
    );
  }
  for (let i = 0; i < 26; i++)
    b.add(
      'ember',
      coal,
      [(R() - 0.5) * 0.95, 0.04 + R() * 0.07, 1.2 + R() * 0.95, R() * 6, R() * 6, 0, 0.45 + R() * 0.6],
      [1 - R() * 0.6, 1, 1],
    );
  const split = (L, r, s) => {
    const q = rand(s);
    const pr = Array.from({ length: 9 }, (_, i) => {
      const a = (i / 9) * Math.PI * 2;
      const k = i > 5 ? 0.62 : 1;
      return [Math.cos(a) * r * k * (0.92 + q() * 0.16), Math.sin(a) * r * k * (0.92 + q() * 0.16)];
    });
    return bend(ext(pr, L, 0.012, { crease: 34 }), (v) => {
      v.x += Math.sin(v.z * 2.1 + s) * r * 0.22;
      v.y += Math.cos(v.z * 1.6 + s) * r * 0.16;
    });
  };
  for (const [x, ry, rx, L, s] of [
    [-0.24, 0.16, 0.12, 2.1, 1],
    [0.2, -0.2, 0.1, 1.9, 2],
    [0.02, 0.03, 0.17, 2.3, 3],
    [-0.05, 0.5, 0.05, 1.4, 4],
  ]) {
    const lg = split(L, 0.115, s);
    b.add('ember', lg, [x, 0.24, 1.12, ry, rx], (px, py, pz) => [clamp(1.15 - (pz + L * 0.1) * 1.6), 1, 1]);
    b.add(
      'grey',
      split(L * 0.42, 0.118, s),
      [x + Math.sin(ry) * L * 0.36, 0.24 - Math.sin(rx) * L * 0.36, 1.12 + Math.cos(ry) * L * 0.36, ry, rx],
      (px, py, pz) => {
        const k = clamp((pz + L * 0.21) / (L * 0.24));
        return [1.5 * k, 1.05 * k, 0.7 * k];
      },
    );
  }
  // ---- the pot
  const pr = spline(POT, 4);
  const dent = (v) => {
    const a = Math.atan2(v.z, v.x);
    const y = v.y;
    const r = Math.hypot(v.x, v.z);
    if (r < 0.3) return;
    let k = 0;
    for (const [da, dy, w, d] of [
      [1.05, 1.95, 0.24, 0.055],
      [2.2, 1.6, 0.3, 0.06],
      [0.45, 2.3, 0.16, 0.03],
      [-0.6, 1.8, 0.28, 0.05],
      [-2.0, 2.05, 0.26, 0.05],
      [3.0, 2.2, 0.2, 0.035],
    ]) {
      let q = a - da;
      q -= Math.round(q / 6.2832) * 6.2832;
      const e = (q * q * 2.4 + (y - dy) ** 2) / (w * w);
      k += d * Math.exp(-e);
    }
    k -= 0.012 * Math.sin(a * 3 + y * 4) + 0.007 * Math.sin(a * 7 + 1);
    v.x -= (v.x / r) * k;
    v.z -= (v.z / r) * k;
  };
  const cop = (x, y, z) => {
    const n = 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 5 + y * 3) * Math.sin(Math.atan2(z, x) * 11);
    const s = smooth(1.75 + n * 0.35, 1.05, y);
    return [1.05, 0.4, 0.2].map((v, i) => lerp(v, 0.012, s));
  };
  b.add('beaten', bend(turn(pr, 104), dent), [0, 0, 0], cop);
  b.add('beaten', torus(1.52, 0.036, 96, 8), [0, 2.895, 0, 0, Math.PI / 2], [1.05, 0.46, 0.25]);
  b.add(
    'beaten',
    turn(
      [
        [1.3, 2.4],
        [1.36, 2.55],
        [1.24, 2.72],
        [1.25, 2.79],
        [1.38, 2.845],
        [1.51, 2.885],
      ]
        .map((p) => p)
        .reverse(),
      96,
    ),
    [0, 0, 0],
    lin(0xd9d4cc),
  ); // tinned inside
  for (const a of [Math.PI / 2 + 0.25, -Math.PI / 2 + 0.25]) {
    b.push(...Q(a, 0, 0), a);
    const pl = ext(
      spline(
        [
          [-0.3, 0],
          [-0.16, 0.13],
          [0, 0.1],
          [0.16, 0.13],
          [0.3, 0],
          [0.16, -0.13],
          [0, -0.1],
          [-0.16, -0.13],
          [-0.3, 0],
        ],
        4,
      ).slice(0, -1),
      0.035,
      0.01,
    );
    b.add('beaten', pl, [0, 2.28, 1.585, 0, -0.22], [0.95, 0.38, 0.17]);
    for (const x of [-0.2, 0.2])
      for (const y of [0]) b.add('beaten', ball(0.036, 10, 8), [x, 2.28 + y, 1.605], lin(0xe9b070));
    b.add('beaten', torus(0.075, 0.028, 18, 8), [0, 2.29, 1.64, Math.PI / 2], [0.95, 0.38, 0.17]);
    b.add('beaten', torus(0.27, 0.03, 40, 10), [0, 2.035, 1.7, 0, -0.1], lin(0xd8a24a));
    b.pop();
  }
  // ---- lean-to behind the stove
  const L = 3.75;
  const zf = -3.55;
  const zb = -6.05;
  const hf = 3.02;
  const hb = 4.35;
  const post = (x, z, h) => {
    b.box('stone', 0.42, 0.34, 0.42, [x, 0.12, z], [0.95, 0.88, 0.78], 0.05);
    b.add(
      'planksV',
      bend(rbox(0.21, h, 0.21, 0.03, 1, null, [1, 5, 1]), (v) => {
        v.x += Math.sin(v.y * 1.3 + x) * 0.018;
        v.z += Math.cos(v.y * 1.1 + z) * 0.014;
      }),
      [x, h / 2 + 0.2, z],
      WOOD,
    );
  };
  for (const x of [-L, 0, L]) {
    if (x) post(x, zf, hf - 0.3);
    post(x, zb, hb - 0.3);
    b.beam('planks', [x, hf - 0.02, zf + 0.75], [x, hb + 0.16, zb - 0.35], 0.13, 0.17, WOOD, 0.02);
    if (x) {
      b.beam('planks', [x, hf - 0.85, zf], [x - Math.sign(x) * 0.62, hf - 0.1, zf], 0.1, 0.1, WOOD, 0.015);
      b.beam('planks', [x, hb - 1.0, zb], [x, hb - 0.42, zb + 0.72], 0.1, 0.1, WOOD, 0.015);
    }
  }
  b.box('planks', L * 2 + 1.1, 0.2, 0.17, [0, hf - 0.06, zf], WOOD, 0.025);
  b.box('planks', L * 2 + 1.1, 0.2, 0.17, [0, hb - 0.03, zb], WOOD, 0.025);
  const slope = Math.atan2(hb - hf, zf - zb);
  const up = (t) => [lerp(zf + 0.85, zb - 0.45, t), lerp(hf + 0.02, hb + 0.3, t)];
  for (let i = 0; i < 6; i++) {
    const [z, y] = up((i + 0.3) / 6);
    b.box('planks', L * 2 + 1.3, 0.05, 0.09, [0, y + 0.06, z, 0, slope], WOOD, 0.01);
  }
  {
    const Tm = [];
    const Tc = [];
    const n = 40;
    const rows = 9;
    const tl = 0.5;
    const tg = turn(
      [
        [0.108, 0],
        [0.128, 0.0],
        [0.108, tl],
      ],
      6,
      { arc: Math.PI, crease: 60 },
    );
    const tint = [
      [1.45, 0.5, 0.24],
      [1.2, 0.4, 0.2],
      [1.6, 0.66, 0.36],
      [0.95, 0.36, 0.22],
      [1.25, 0.55, 0.34],
    ];
    tg.rotateX(-Math.PI / 2);
    tg.deleteAttribute('uv');
    const q = new THREE.Quaternion();
    const s1 = V(1, 1, 1);
    for (let r = 0; r < rows; r++) {
      const [z, y] = up(r / rows + 0.02);
      for (let i = 0; i < n * 2 - 1; i++) {
        const under = i % 2;
        const x = (i / 2 - (n - 1) / 2) * 0.212;
        if (under) {
          Tm.push(mat4(x, y + 0.135, z + R() * 0.02, 0, slope - 0.05, Math.PI, 1));
        } else
          Tm.push(
            mat4(
              x + (R() - 0.5) * 0.012,
              y + 0.155 + R() * 0.006,
              z + (R() - 0.5) * 0.045,
              (R() - 0.5) * 0.05,
              slope - 0.04,
              (R() - 0.5) * 0.06,
              1,
            ),
          );
        const c = tint[Math.floor(R() * 5)];
        const v = (0.75 + R() * 0.45) * (under ? 0.6 : 1);
        Tc.push(c.map((e) => e * v));
      }
    }
    const tiles = instances(kit, tg, 'plaster', Tm, Tc, { from: 0, to: 2, shadow: false });
    G.add(tiles);
    b.box(
      'matte',
      L * 2 + 1.0,
      0.03,
      3.62,
      [0, (up(0)[1] + up(1)[1]) / 2 + 0.1, (up(0)[0] + up(1)[0]) / 2, 0, slope],
      [0.05, 0.035, 0.025],
      0,
    );
  }
  // back wall of rammed earth with niches, plank bench in front of it
  {
    const nch = (x) => [[x - 0.42, 1.55], [x + 0.42, 1.55], ...circle(0.42, 12, x, 2.1, 0, Math.PI)];
    b.add(
      'wash',
      ext(
        [
          [-L + 0.1, 0],
          [L - 0.1, 0],
          [L - 0.1, 3.15],
          [-L + 0.1, 3.15],
        ],
        0.3,
        0.04,
        { holes: [nch(-2.6), nch(-1.3), nch(1.3), nch(2.6)] },
      ),
      [0, 0, zb + 0.02],
      [0.82, 0.66, 0.44],
    );
    b.box('wash', L * 2 - 0.2, 3.1, 0.06, [0, 1.55, zb - 0.16], [0.88, 0.57, 0.3], 0);
    // its outside: ochre limewash over a red foot
    b.box('wash', L * 2 - 0.18, 0.66, 0.05, [0, 0.33, zb - 0.2], [0.55, 0.13, 0.06], 0.015);
    b.box('wash', L * 2 - 0.14, 0.62, 0.36, [0, 0.31, zb + 0.03], [0.42, 0.1, 0.05], 0.03);
    for (const x of [-2.6, -1.3, 1.3, 2.6]) b.box('planks', 0.98, 0.05, 0.42, [x, 1.55, zb + 0.1], WOOD, 0.01);
  }
  b.box('planks', 6.6, 0.09, 0.85, [0, 0.96, zb + 0.72], [2.1, 1.45, 0.95], 0.02, 1);
  for (const x of [-3.0, -1.0, 1.0, 3.0]) {
    b.box('planksV', 0.11, 0.92, 0.11, [x, 0.46, zb + 1.02], WOOD, 0.015);
    b.box('planksV', 0.11, 0.92, 0.11, [x, 0.46, zb + 0.42], WOOD, 0.015);
  }
  b.box('planks', 6.2, 0.05, 0.6, [0, 0.3, zb + 0.72], WOOD, 0.01);
  // ---- brassware
  const lota = lathe(
    [
      [0, 0],
      [0.09, 0.0],
      [0.1, 0.02],
      [0.17, 0.08],
      [0.2, 0.17],
      [0.16, 0.26],
      [0.09, 0.31],
      [0.085, 0.34],
      [0.13, 0.38],
    ],
    26,
  );
  const urn = lathe(
    [
      [0, 0],
      [0.16, 0],
      [0.17, 0.03],
      [0.14, 0.06],
      [0.24, 0.18],
      [0.29, 0.34],
      [0.25, 0.5],
      [0.15, 0.6],
      [0.13, 0.67],
      [0.2, 0.72],
    ],
    30,
  );
  const jar = lathe(
    [
      [0, 0],
      [0.13, 0],
      [0.145, 0.03],
      [0.145, 0.3],
      [0.12, 0.34],
      [0.135, 0.36],
      [0.135, 0.4],
      [0.05, 0.44],
      [0.035, 0.47],
      [0.03, 0.5],
      [0, 0.52],
    ],
    24,
  );
  const bowl = lathe(
    [
      [0, 0.02],
      [0.1, 0.0],
      [0.19, 0.07],
      [0.235, 0.16],
      [0.225, 0.165],
      [0.18, 0.08],
      [0.1, 0.03],
      [0, 0.03],
    ],
    26,
  );
  const plate = lathe(
    [
      [0, 0],
      [0.24, 0],
      [0.3, 0.035],
      [0.29, 0.04],
      [0.235, 0.012],
      [0, 0.012],
    ],
    32,
  );
  const BR = [0xd6a044, 0xc98f35, 0xe0b25c, 0xbf7a48];
  const y1 = 1.005;
  [
    [-2.95, urn],
    [-2.35, jar],
    [-1.98, jar],
    [-1.62, jar],
    [2.95, urn],
    [2.42, lota],
    [1.0, jar],
    [1.36, lota],
  ].forEach(([x, q], i) => b.add('metal', q, [x, y1, zb + 0.66 + (i % 2) * 0.1, i], BR[i % 4]));
  for (let i = 0; i < 5; i++) b.add('metal', plate, [0.45, y1 + i * 0.045, zb + 0.62, i], 0xcfcac0);
  for (let i = 0; i < 3; i++) b.add('metal', bowl, [-0.1, y1 + i * 0.075, zb + 0.7, i], BR[i]);
  for (const [x, q, s] of [
    [-2.78, lota, 0.95],
    [-2.42, jar, 0.8],
    [-1.3, urn, 0.72],
    [1.12, jar, 0.8],
    [1.45, jar, 0.95],
    [2.6, urn, 0.74],
  ])
    b.add('metal', q, [x, 1.575, zb + 0.08, x, 0, 0, s], BR[Math.abs(Math.round(x * 3)) % 4]);
  // spice box: a round tin with seven bowls
  b.push(-0.85, y1, zb + 0.8);
  b.add(
    'metal',
    lathe(
      [
        [0, 0],
        [0.3, 0],
        [0.31, 0.1],
        [0.3, 0.1],
        [0.29, 0.015],
        [0, 0.015],
      ],
      36,
    ),
    [0, 0, 0],
    0xd8d4cc,
  );
  [
    [0, 0, 0xd99a08],
    ...[0xa8260c, 0x6b3a18, 0xc8b070, 0x2c1c12, 0xd2550c, 0x78822c].map((c, i) => [
      Math.sin(i * 1.047) * 0.185,
      Math.cos(i * 1.047) * 0.185,
      c,
    ]),
  ].forEach(([x, z, c]) => {
    b.add(
      'metal',
      lathe(
        [
          [0, 0],
          [0.07, 0],
          [0.082, 0.08],
          [0.078, 0.08],
          [0.066, 0.01],
          [0, 0.01],
        ],
        16,
        2,
      ),
      [x, 0.015, z],
      0xd8d4cc,
    );
    b.add(
      'matte',
      turn(
        [
          [0.076, 0.055],
          [0.04, 0.085],
          [0, 0.1],
        ],
        14,
      ),
      [x, 0.015, z],
      c,
    );
  });
  b.pop();
  // ---- ladles and pans on the front rail
  {
    const y = hf - 0.42;
    const z = zf + 0.1;
    b.beam('metal', [-L + 0.1, y, z], [L - 0.1, y, z], 0.035, 0.035, IRON, 0.012);
    for (const x of [-L + 0.12, 0, L - 0.12]) b.add('metal', cyl(0.012, 0.012, 0.36, 6, 0.002), [x, y, z], IRON);
    const hook = (x) =>
      b.add(
        'metal',
        tube(
          [
            [x, y - 0.1, z],
            [x, y - 0.02, z + 0.03],
            [x, y + 0.035, z],
            [x, y - 0.02, z - 0.03],
          ],
          0.008,
          10,
          6,
        ),
        [0, 0, 0],
        IRON,
      );
    const ladle = (x, l, r, c) => {
      hook(x);
      b.push(x, y - 0.1, z, R() - 0.5, 0, (R() - 0.5) * 0.06);
      b.add('metal', rbox(0.026, l, 0.012, 0.005), [0, -l / 2, 0], c);
      b.add('metal', torus(0.022, 0.007, 12, 6), [0, 0.0, 0], c);
      b.add(
        'metal',
        lathe(
          [
            [0, 0],
            [r * 0.6, r * 0.12],
            [r, r * 0.62],
            [r * 0.96, r * 0.64],
            [r * 0.55, r * 0.17],
            [0, r * 0.06],
          ],
          20,
        ),
        [0, -l - r * 0.45, r * 0.75, 0, 0.1],
        c,
      );
      b.pop();
    };
    const pan = (x, r, c) => {
      hook(x);
      b.push(x, y - 0.1, z, (R() - 0.5) * 0.5);
      b.add('metal', rbox(0.04, 0.42, 0.014, 0.006), [0, -0.19, 0], IRON);
      b.add(
        'metal',
        lathe(
          [
            [0, 0],
            [r * 0.82, 0],
            [r, r * 0.26],
            [r * 0.97, r * 0.27],
            [r * 0.79, 0.014],
            [0, 0.014],
          ],
          30,
        ),
        [0, -0.38 - r, -0.02, 0, Math.PI / 2],
        c,
      );
      b.pop();
    };
    pan(-3.35, 0.25, 0xc77a4c);
    ladle(-2.95, 0.55, 0.1, 0xcfcac2);
    ladle(-2.7, 0.62, 0.085, BRASS);
    pan(-2.32, 0.21, 0xd18a58);
    ladle(-1.98, 0.48, 0.11, 0xb9b4ac);
    ladle(1.95, 0.52, 0.1, BRASS);
    pan(2.28, 0.22, 0xc77a4c);
    ladle(2.62, 0.6, 0.09, 0xcfcac2);
    ladle(2.85, 0.5, 0.11, BRASS);
    pan(3.25, 0.27, 0xb86a40);
  }
  // strings of dried chillies and garlic on the posts
  {
    const chi = bend(
      turn(
        [
          [0, 0],
          [0.016, 0.01],
          [0.02, 0.05],
          [0.012, 0.11],
          [0.002, 0.15],
        ],
        5,
      ),
      (v) => {
        v.x += v.y * v.y * 2.2;
      },
    );
    const M = [];
    const C = [];
    for (const [x, z, n] of [
      [-L - 0.02, zf + 0.16, 62],
      [L + 0.02, zf + 0.16, 62],
    ])
      for (let i = 0; i < n; i++) {
        const a = i * 2.4;
        const y = 2.25 - (i / n) * 1.05;
        M.push(
          mat4(x + Math.sin(a) * 0.035, y, z + Math.cos(a) * 0.035, a, Math.PI - 0.75 - R() * 0.5, 0, 0.9 + R() * 0.4),
        );
        const v = 0.6 + R() * 0.7;
        C.push([0.52 * v, 0.022 * v, 0.01 * v]);
      }
    // and a flat basket of them drying in the sun, between the pails and the hearth
    const TX = -1.62;
    const TZ = 3.62;
    for (let i = 0; i < 135; i++) {
      const a = R() * 6.28;
      const r = Math.sqrt(R()) * 0.6;
      M.push(
        mat4(
          TX + Math.sin(a) * r,
          0.17 + R() * 0.06,
          TZ + Math.cos(a) * r,
          R() * 6.28,
          1.45 + R() * 0.25,
          R() * 6,
          1.05 + R() * 0.5,
        ),
      );
      const v = 0.6 + R() * 0.8;
      C.push([0.55 * v, (0.03 + R() * 0.03) * v, 0.01 * v]);
    }
    chi.deleteAttribute('uv');
    G.add(instances(kit, chi, 'gloss', M, C, { from: 0, to: 0 }));
    b.add(
      'cloth',
      turn(
        [
          [0, 0.05],
          [0.6, 0.06],
          [0.7, 0.14],
          [0.73, 0.14],
          [0.66, 0.0],
          [0, 0.0],
        ].reverse(),
        40,
      ),
      [TX, 0.02, TZ],
      [0.62, 0.42, 0.2],
    );
    b.add('cloth', torus(0.715, 0.026, 44, 8), [TX, 0.16, TZ, 0, Math.PI / 2], [0.5, 0.3, 0.13]);
  }
  // ---- sacks of spice
  const sack = (x, z, s, c, ry) => {
    b.push(x, 0, z, ry, 0, 0, s);
    const q = (v) => {
      const a = Math.atan2(v.z, v.x);
      const k =
        1 +
        0.045 * Math.sin(a * 3 + x * 5) +
        0.02 * Math.sin(a * 9 + v.y * 9) +
        0.03 * Math.sin(v.y * 11 + a * 2) * (v.y < 0.7 ? 1 : 0.3);
      v.x *= k;
      v.z *= k * 0.94;
      v.y += 0.035 * Math.sin(a * 2 + x) * v.y;
    };
    b.add(
      'cloth',
      bend(
        turn(
          spline(
            [
              [0, 0.0],
              [0.34, 0.0],
              [0.43, 0.07],
              [0.47, 0.25],
              [0.45, 0.45],
              [0.39, 0.6],
              [0.38, 0.68],
              [0.44, 0.75],
              [0.47, 0.71],
              [0.455, 0.6],
            ],
            3,
          ),
          32,
        ),
        q,
      ),
      [0, 0, 0],
      [0.5, 0.35, 0.18],
    );
    b.add(
      'cloth',
      bend(
        turn(
          [
            [0.385, 0.66],
            [0.36, 0.6],
          ].reverse(),
          32,
        ),
        q,
      ),
      [0, 0, 0],
      [0.4, 0.28, 0.14],
    );
    b.add(
      'grain',
      bend(
        turn(
          spline(
            [
              [0.4, 0.63],
              [0.28, 0.72],
              [0.14, 0.81],
              [0, 0.85],
            ],
            4,
          ),
          30,
        ),
        (v) => {
          q(v);
          v.y += 0.02 * Math.sin(v.x * 17) * Math.cos(v.z * 13);
        },
      ),
      [0, 0, 0],
      c,
    );
    b.pop();
  };
  const SP = [
    [3.55, 1.95, 1.3, [3.3, 1.55, 0.03]],
    [4.62, 1.15, 1.22, [2.1, 0.1, 0.03]],
    [4.75, 2.45, 1.12, [1.5, 0.78, 0.26]],
    [3.5, 0.72, 1.05, [1.0, 1.15, 0.22]],
    [3.75, 3.15, 0.95, [2.9, 0.55, 0.04]],
  ];
  SP.forEach(([x, z, s, c], i) => {
    sack(x, z, s, c, i);
    W.solid(x, z, 0.5);
  });
  b.push(3.7, 1.07, 2.08, 0.7, 0.5);
  b.add(
    'planks',
    turn(
      spline(
        [
          [0, 0],
          [0.05, 0.01],
          [0.07, 0.06],
          [0.06, 0.1],
        ],
        3,
      ),
      14,
    ),
    [0, 0, 0],
    [2.4, 1.5, 0.9],
  );
  b.add('planks', cyl(0.016, 0.014, 0.34, 8, 0.004), [0, 0.06, 0.03, 0, 1.1], [2.4, 1.5, 0.9]);
  b.pop();
  // ---- firewood stacked between two stakes, chopping block, axe
  {
    const M = [];
    const C = [];
    const lg = [split(0.92, 0.095, 11), split(0.92, 0.085, 23), split(0.92, 0.1, 37)];
    for (let r = 0; r < 7; r++)
      for (let i = 0; i < 12 - (r > 5 ? 3 : 0); i++) {
        const c = 0.8 + R() * 0.5;
        const end = [1.9 * c, 1.25 * c, 0.72 * c];
        const bk = [0.62 * c, 0.5 * c, 0.4 * c];
        b.add(
          'grey',
          lg[(i + r * 2) % 3],
          [
            -5.15 + (R() - 0.5) * 0.06,
            0.13 + r * 0.165,
            -3.0 + (i + (r % 2) * 0.5) * 0.182,
            Math.PI / 2 + (R() - 0.5) * 0.08,
            0,
            R() * 6,
          ],
          (x, y, z) => (Math.abs(z) > 0.44 ? end : bk),
        );
      }
    for (const z of [-3.2, -0.72])
      for (const x of [-5.42, -4.88]) b.add('planksV', cyl(0.04, 0.035, 1.55, 8, 0.01), [x, 0, z], WOOD);
    W.wall(-5.15, -3, -5.15, -0.8, 0.6);
    b.add(
      'grey',
      bend(cyl(0.36, 0.32, 0.55, 22, 0.02), (v) => {
        const a = Math.atan2(v.z, v.x);
        const k = 1 + 0.05 * Math.sin(a * 4) + 0.03 * Math.sin(a * 9);
        v.x *= k;
        v.z *= k;
      }),
      [-5.0, 0, 0.35],
      (x, y, z) => (y > 0.53 ? [1.8, 1.2, 0.75] : [0.6, 0.47, 0.36]),
    );
    b.push(-4.95, 0.56, 0.35, 0.5, 0, -0.62);
    b.add(
      'planksV',
      bend(rbox(0.045, 0.85, 0.06, 0.018, 1, null, [1, 5, 1]), (v) => {
        v.z += 0.035 * Math.sin(v.y * 5);
      }),
      [0, 0.42, 0],
      [2.6, 1.7, 1.0],
    );
    b.add(
      'metal',
      ext(
        [
          [-0.04, -0.05],
          [0.04, -0.05],
          [0.05, 0.05],
          [-0.04, 0.05],
        ],
        0.05,
        0.005,
      ),
      [0, 0.02, 0, 0],
      IRON,
    );
    b.add(
      'metal',
      ext(
        [
          [0, -0.045],
          [0.1, -0.06],
          [0.19, -0.11],
          [0.2, 0.0],
          [0.18, 0.09],
          [0.1, 0.05],
          [0, 0.045],
        ],
        0.028,
        0.012,
      ),
      [0, 0.03, 0, (Math.PI / 2) * 0],
      0x8f8d8a,
    );
    b.pop();
  }
  // ---- chalk board on an easel
  {
    const t = canvasTex(1024, 1024, (k, s) => {
      k.fillStyle = '#20292a';
      k.fillRect(0, 0, s, s);
      const q = rand(3);
      for (let i = 0; i < 60; i++) {
        k.strokeStyle = `rgba(225,232,225,${0.012 + q() * 0.03})`;
        k.lineWidth = 20 + q() * 70;
        k.beginPath();
        const y = q() * s;
        k.moveTo(-50, y);
        k.quadraticCurveTo(s / 2, y + (q() - 0.5) * 260, s + 50, y + (q() - 0.5) * 200);
        k.stroke();
      }
      const txt = (str, y, px, w, c) => {
        k.font = `${w} ${px}px ${FONT}`;
        k.textAlign = 'center';
        k.fillStyle = c;
        k.fillText(str, s / 2, y);
      };
      txt('CodeChef', 175, 150, 700, '#f4efe2');
      txt('1735', 480, 372, 800, '#ffd98a');
      txt('RATING', 700, 74, 700, '#dfe6df');
      k.strokeStyle = '#efe9da';
      k.lineCap = 'round';
      for (const [y, a] of [
        [272, 250],
        [752, 330],
      ]) {
        k.lineWidth = 7;
        k.beginPath();
        k.moveTo(s / 2 - a, y + 4);
        k.quadraticCurveTo(s / 2, y - 7, s / 2 + a, y + 3);
        k.stroke();
      }
      for (let i = -1; i <= 1; i++) {
        k.save();
        k.translate(s / 2 + i * 190, 868);
        k.rotate(i * 0.07);
        k.beginPath();
        starPts(78, 34).forEach(([x, y], j) => (j ? k.lineTo(x, -y) : k.moveTo(x, -y)));
        k.closePath();
        k.lineWidth = 11;
        k.lineJoin = 'round';
        k.strokeStyle = '#ffd98a';
        k.stroke();
        k.globalAlpha = 0.5;
        k.clip();
        k.lineWidth = 8;
        for (let u = -90; u < 110; u += 17) {
          k.beginPath();
          k.moveTo(u - 60, 90);
          k.lineTo(u + 60, -90);
          k.stroke();
        }
        k.restore();
      }
      const im = k.getImageData(0, 0, s, s);
      const d = im.data;
      for (let i = 0; i < d.length; i += 4) {
        const l = d[i];
        const n = q();
        if (l > 90) {
          const m = n < 0.24 ? 0.42 + q() * 0.3 : 0.88 + q() * 0.16;
          d[i] = 32 + (l - 32) * m;
          d[i + 1] = 41 + (d[i + 1] - 41) * m;
          d[i + 2] = 42 + (d[i + 2] - 42) * m;
        } else {
          d[i] += n * 7;
          d[i + 1] += n * 7;
          d[i + 2] += n * 7;
        }
      }
      k.putImageData(im, 0, 0);
    });
    const bx = -4.35;
    const bz = 2.55;
    const a = -0.1;
    b.push(bx, 0, bz, a, -0.13);
    const w = 1.72;
    b.box('planks', w + 0.22, 0.12, 0.07, [0, 2.46, 0], [2.3, 1.5, 0.95], 0.015);
    b.box('planks', w + 0.22, 0.12, 0.07, [0, 0.62, 0], [2.3, 1.5, 0.95], 0.015);
    for (const s of [-1, 1])
      b.box('planksV', 0.12, 2.62, 0.075, [s * (w / 2 + 0.05), 1.28, 0], [2.3, 1.5, 0.95], 0.015);
    b.box('matte', w, 1.78, 0.03, [0, 1.54, -0.015], 0x1a2223, 0);
    b.box('planks', w + 0.1, 0.035, 0.13, [0, 0.7, 0.07], [2.3, 1.5, 0.95], 0.01);
    for (const [x, c] of [
      [0.3, 0xf2eee4],
      [0.42, 0xe8b95a],
      [-0.5, 0xf2eee4],
    ])
      b.add('matte', cyl(0.012, 0.012, 0.09, 8, 0.003), [x, 0.735, 0.08, 0.3, 0, Math.PI / 2], c);
    b.pop();
    for (const s of [-1, 1]) {
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const f = (x, y, z) => [bx + x * c + z * sn, y, bz - x * sn + z * c];
      b.beam('planks', f(s * 0.75, 2.2, -0.34), f(s * 0.75, 0, -1.02), 0.07, 0.05, [2.0, 1.3, 0.85], 0.012);
    }
    const p = panel(kit, w, 1.78, t, { rough: 0.95, retro: 0.22 });
    p.position.set(0, 1.54, 0.004);
    const pg = new THREE.Group();
    pg.position.set(bx, 0, bz);
    pg.rotation.set(-0.13, a, 0, 'YXZ');
    pg.add(p);
    G.add(pg);
    W.solid(bx, bz, 1.0);
  }
  // ---- water pails, stone mortar, a low stool, cut vegetables
  const pail = (x, z, s) => {
    b.push(x, 0, z, x, 0, 0, s);
    b.add(
      'metal',
      turn(
        [
          [0, 0.02],
          [0.17, 0.02],
          [0.18, 0.0],
          [0.25, 0.36],
          [0.262, 0.37],
          [0.24, 0.36],
          [0.17, 0.04],
          [0, 0.04],
        ],
        30,
      ),
      [0, 0, 0],
      0xb4b8ba,
    );
    for (const y of [0.1, 0.27])
      b.add('metal', torus(0.185 + y * 0.19, 0.006, 30, 6), [0, y, 0, 0, Math.PI / 2], 0xc4c8ca);
    b.add('metal', torus(0.25, 0.008, 24, 6, Math.PI), [0, 0.36, 0, 0.6, 1.1], 0x9a9ea0);
    b.add(
      'gloss',
      turn(
        [
          [0.232, 0.31],
          [0, 0.31],
        ],
        24,
      ),
      [0, 0, 0],
      [0.02, 0.05, 0.06],
    );
    b.pop();
  };
  pail(-2.35, 2.75, 1.05);
  pail(-2.75, 2.15, 0.95);
  b.push(2.95, 0, 4.15, 0.4);
  b.add(
    'conc',
    lathe(
      [
        [0, 0],
        [0.22, 0],
        [0.24, 0.05],
        [0.2, 0.1],
        [0.28, 0.24],
        [0.31, 0.42],
        [0.25, 0.42],
        [0.2, 0.24],
        [0, 0.16],
      ],
      28,
    ),
    [0, 0, 0],
    [0.9, 0.86, 0.8],
  );
  b.add(
    'planksV',
    lathe(
      [
        [0, 0],
        [0.055, 0.02],
        [0.06, 0.09],
        [0.034, 0.18],
        [0.032, 0.44],
        [0.045, 0.5],
        [0, 0.53],
      ],
      14,
    ),
    [0.03, 0.18, 0, 0, 0.2, -0.32],
    [2.5, 1.6, 1.0],
  );
  b.pop();
  {
    const tb = [-2.05, 4.0];
    b.push(1.95, 0, 4.25, -0.2);
    b.box('planks', 1.05, 0.06, 0.62, [0, 0.42, 0], [2.4, 1.6, 1.0], 0.02);
    for (const x of [-0.44, 0.44])
      for (const z of [-0.22, 0.22]) b.beam('planksV', [x, 0, z * 1.25], [x * 0.94, 0.4, z], 0.06, 0.06, WOOD, 0.012);
    const on = lathe(
      [
        [0, 0],
        [0.04, 0.005],
        [0.075, 0.05],
        [0.06, 0.1],
        [0.015, 0.13],
        [0.006, 0.17],
      ],
      16,
    );
    for (const [x, z, s] of [
      [-0.35, 0.05, 1],
      [-0.22, -0.12, 0.9],
      [-0.2, 0.1, 0.8],
    ])
      b.add('gloss', on, [x, 0.45, z, x * 9, 0.1, 0, s], [0.42, 0.1, 0.13]);
    const tm = lathe(
      [
        [0, 0],
        [0.05, 0.005],
        [0.075, 0.045],
        [0.06, 0.085],
        [0.02, 0.095],
        [0, 0.088],
      ],
      16,
    );
    for (const [x, z] of [
      [0.02, 0.08],
      [0.15, -0.05],
      [0.13, 0.13],
    ])
      b.add('gloss', tm, [x, 0.45, z], [0.62, 0.035, 0.012]);
    for (let i = 0; i < 5; i++)
      b.add(
        'gloss',
        turn(
          [
            [0.052, 0],
            [0.056, 0.006],
            [0.052, 0.012],
            [0, 0.012],
          ],
          14,
        ),
        [0.3 + i * 0.024, 0.455 + i * 0.006, 0.0, 0, 0, -0.35],
        [0.75, 0.6, 0.3],
      );
    b.add(
      'metal',
      ext(
        [
          [0, 0],
          [0.26, 0.012],
          [0.28, 0.03],
          [0.0, 0.062],
        ],
        0.006,
        0.002,
      ),
      [0.12, 0.458, 0.24, 0.1, -Math.PI / 2],
      0xc8ccd0,
    );
    b.add('planks', rbox(0.13, 0.026, 0.03, 0.008), [0.06, 0.462, 0.22, 0.1], [1.4, 0.8, 0.5]);
    b.pop();
  }
  // ---- behind the wall: clay water jars on a ring stand, a ladder to the roof, a broom
  {
    const mk = lathe(
      [
        [0, 0],
        [0.12, 0.01],
        [0.3, 0.16],
        [0.36, 0.34],
        [0.3, 0.52],
        [0.16, 0.62],
        [0.14, 0.68],
        [0.2, 0.73],
        [0.19, 0.74],
        [0.12, 0.69],
      ],
      30,
    );
    for (const [x, z, s, c] of [
      [1.7, zb - 0.62, 1.0, [1.5, 0.55, 0.28]],
      [2.55, zb - 0.66, 1.12, [1.3, 0.45, 0.24]],
      [2.12, zb - 1.05, 0.72, [1.7, 0.72, 0.4]],
    ]) {
      b.add('plaster', mk, [x, 0.07, z, x, 0, 0, s], c);
      b.add('cloth', torus(0.17 * s, 0.045, 24, 8), [x, 0.05, z, 0, Math.PI / 2], [0.5, 0.34, 0.15]);
    }
    for (const x of [-1.9, -1.35])
      b.beam('planksV', [x, 0, zb - 1.15], [x, 4.75, zb - 0.42], 0.07, 0.07, [2.0, 1.35, 0.85], 0.02);
    for (let i = 1; i < 11; i++) {
      const u = i / 11.4;
      b.beam(
        'planksV',
        [-1.95, 4.75 * u, zb - 1.15 + 0.73 * u],
        [-1.3, 4.75 * u, zb - 1.15 + 0.73 * u],
        0.045,
        0.045,
        [2.0, 1.35, 0.85],
        0.014,
      );
    }
    b.beam('planksV', [0.35, 0.42, zb - 0.55], [0.25, 1.75, zb - 0.24], 0.03, 0.03, [2.2, 1.5, 0.9], 0.01);
    b.add(
      'cloth',
      turn(
        spline(
          [
            [0.05, 0.44],
            [0.07, 0.36],
            [0.13, 0.0],
          ],
          4,
        ).reverse(),
        18,
      ),
      [0.36, 0.02, zb - 0.6, 0, 0.22],
      [0.62, 0.46, 0.2],
    );
    W.wall(-1.9, zb - 0.9, 2.6, zb - 0.9, 0.4);
  }
  // ---- two lamps under the roof
  for (const x of [-1.95, 1.95]) {
    const y = 2.42;
    const z = -4.5;
    b.add('metal', cyl(0.008, 0.008, 0.95, 6, 0.001), [x, y + 0.3, z], IRON);
    b.add(
      'metal',
      lathe(
        [
          [0.17, 0],
          [0.13, 0.1],
          [0.05, 0.17],
          [0.03, 0.24],
        ],
        20,
      ),
      [x, y + 0.1, z],
      0xb98636,
    );
    b.add('lamp', ball(0.07, 14, 10), [x, y + 0.08, z], [1, 0.62, 0.26]);
    W.halo(x, YP + y + 0.06, z, 0.8, [1, 0.6, 0.25], 0.0);
    W.lamp(x, YP + y, z, 9, 0.7);
  }
  // what the sunlit ground throws back at the shady side
  const sun = W.light(0, 1.2, zb - 3.2, 10, [1, 0.86, 0.62], 1.0, { day: 1 });
  W.lamp(0, 1.2, 3.4, 13, 0.75, [1, 0.48, 0.16]);
  W.lamp(0, 3.4, 0, 10, 0.4, [1, 0.5, 0.18]);
  b.pop();
  // ---- assemble
  const lampM = kit.glow(1.5);
  const grain = kit.surf('concrete', 1.9, { bump: 0.9, rough: 1, weather: 0.8 });
  const bm = beaten();
  const cloth = weave();
  const ember = emberMat();
  {
    const G2 = new THREE.Group();
    G2.position.y = 0;
    g.add(G2);
    b.build(G2, {
      from: 0,
      to: 2,
      reflect: false,
      mats: { beaten: bm, wash: wash(), cloth, ember, lamp: lampM, grain },
    });
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    W.solid(...(([x, , z]) => [x, z])(Q(a, 1.3)), 0.8);
  }
  W.wall(-3.7, zb, 3.7, zb, 0.5);
  W.wall(-3.75, zf, -3.75, zb, 0.3);
  W.wall(3.75, zf, 3.75, zb, 0.3);
  // ---- a painted border along the wall: leaves, dots and little pots, done by hand
  {
    const t = canvasTex(1024, 128, (k, w, h) => {
      const q = rand(8);
      k.clearRect(0, 0, w, h);
      k.lineCap = 'round';
      const red = '#8e2f1a';
      const wht = '#f6efdf';
      const grn = '#3d5a34';
      for (const y of [10, 118]) {
        k.strokeStyle = red;
        k.lineWidth = 7;
        k.beginPath();
        for (let x = -10; x <= w + 10; x += 16) k.lineTo(x, y + (q() - 0.5) * 2.4);
        k.stroke();
      }
      k.strokeStyle = grn;
      k.lineWidth = 5;
      k.beginPath();
      for (let x = -8; x <= w + 8; x += 8) k.lineTo(x, 64 + Math.sin((x / 1024) * Math.PI * 16) * 22);
      k.stroke();
      for (let i = 0; i < 32; i++) {
        const x = (i + 0.5) * 32;
        const s = Math.sin((x / 1024) * Math.PI * 16);
        const c = Math.cos((x / 1024) * Math.PI * 16);
        k.save();
        k.translate(x, 64 + s * 22);
        k.rotate(Math.atan(c * 1.08) + (i % 2 ? 1 : -1) * 1.0);
        k.fillStyle = i % 4 < 2 ? grn : red;
        k.beginPath();
        k.moveTo(0, 0);
        k.quadraticCurveTo(14, -13 - q() * 3, 34, 0);
        k.quadraticCurveTo(14, 11 + q() * 3, 0, 0);
        k.fill();
        k.restore();
      }
      for (let i = 0; i < 16; i++) {
        const x = (i + 0.5) * 64;
        const up = i % 2 ? 1 : -1;
        k.fillStyle = red;
        k.beginPath();
        k.arc(x, 64 + up * 14, 8 + q(), 0, 7);
        k.fill();
        k.fillStyle = wht;
        k.beginPath();
        k.arc(x, 64 + up * 14, 3, 0, 7);
        k.fill();
      }
    });
    const gg = new THREE.PlaneGeometry(L * 2 - 0.3, 0.42);
    {
      const uv = gg.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 2);
    }
    t.wrapS = THREE.RepeatWrapping;
    for (const y of [2.84]) {
      const m = new THREE.Mesh(gg, kit.print(t, { rough: 0.95, retro: 0.1, transparent: true }));
      m.position.set(0, y, zb + 0.176);
      G.add(m);
    }
  }
  // ---- living parts
  const surf = new THREE.Mesh(new THREE.CircleGeometry(RS, 64).rotateX(-Math.PI / 2), brothMat());
  surf.position.y = SURF;
  G.add(surf);
  const skin = [
    [1.2, 2.7],
    [1.27, 2.8],
    [1.38, 2.872],
    [1.47, 2.925],
    [1.535, 2.942],
    [1.565, 2.9],
    [1.555, 2.862],
    [1.49, 2.845],
    [1.39, 2.8],
    [1.315, 2.755],
    [1.325, 2.7],
    [1.395, 2.615],
    [1.53, 2.44],
    [1.628, 2.16],
    [1.628, 1.86],
    [1.5, 1.49],
  ].map((p) => p);
  const sk = turn(skin, 88, { crease: 180 });
  {
    bend(sk, dent);
    const p = sk.attributes.position;
    const al = new Float32Array(p.count);
    let acc = 0;
    const row = [];
    for (let i = 0; i < skin.length; i++) {
      if (i) acc += Math.hypot(skin[i][0] - skin[i - 1][0], skin[i][1] - skin[i - 1][1]);
      row.push(acc);
    }
    const per = (skin.length - 1) * 2;
    for (let i = 0; i < p.count; i++) {
      const k = i % per;
      al[i] = row[(k + 1) >> 1];
    }
    sk.setAttribute('along', new THREE.BufferAttribute(al, 1));
  }
  const spill = new THREE.Mesh(sk, spillMat());
  spill.visible = false;
  spill.material.side = THREE.DoubleSide;
  G.add(spill);
  // ladle: long ash handle, iron bowl; its foot walks round the pot
  const lad = new THREE.Group();
  {
    const q = new Builder(kit);
    q.add(
      'planksV',
      bend(
        turn(
          [
            [0, 0.55],
            [0.036, 0.56],
            [0.04, 1.5],
            [0.045, 3.2],
            [0.055, 3.5],
            [0.04, 3.62],
            [0, 3.64],
          ],
          12,
          { crease: 60 },
        ),
        (v) => {
          v.x += Math.sin(v.y * 1.1) * 0.02;
        },
      ),
      [0, 0, 0],
      [2.6, 1.75, 1.05],
    );
    q.add(
      'metal',
      turn(
        [
          [0.05, 0.5],
          [0.052, 0.86],
          [0.044, 0.9],
        ],
        12,
      ),
      [0, 0, 0],
      IRON,
    );
    q.add('metal', cyl(0.03, 0.036, 0.5, 10, 0.004), [0, 0.06, 0], IRON);
    q.add(
      'metal',
      lathe(
        [
          [0, 0],
          [0.16, 0.03],
          [0.24, 0.13],
          [0.23, 0.135],
          [0.15, 0.05],
          [0, 0.02],
        ],
        24,
      ),
      [0, -0.02, 0.16, 0, 0.5],
      IRON,
    );
    q.build(lad, { from: 0, to: 1, reflect: false });
  }
  G.add(lad);
  // fire: sheets on the bed, at the mouth and licking out round the pot
  const F = [];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 0.25 + 0.75 * Math.sqrt(i / 9);
    F.push([Math.sin(a) * r, 0.12, Math.cos(a) * r, 0.34 + R() * 0.14, 0.75 + R() * 0.3, R(), 0, 0]);
  }
  for (const [x, z, w, h] of [
    [-0.26, 1.72, 0.26, 0.74],
    [0.24, 1.66, 0.28, 0.82],
    [0.0, 1.88, 0.24, 0.6],
    [0.02, 1.52, 0.4, 0.88],
    [-0.36, 1.95, 0.15, 0.36],
    [0.36, 2.0, 0.14, 0.32],
  ])
    F.push([x, 0.13, z, w, h, R(), 0, 0.22]);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + R() * 0.2;
    const r = 1.44;
    F.push([
      Math.sin(a) * r,
      CH + 0.02,
      Math.cos(a) * r,
      0.17 + R() * 0.1,
      0.36 + R() * 0.34,
      R(),
      Math.sin(a) * 0.2,
      Math.cos(a) * 0.2,
    ]);
  }
  const fl = flames(F);
  G.add(fl);
  // stars: cast gold, each on its own slow orbit
  const gold = std(
    { color: 0xffb52e, metalness: 1, roughness: 0.2 },
    {
      key: 'goldstar',
      uniforms: { uGlow: U.uGlow, uLit: LIT },
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow, uLit;',
        ],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float gn = textureLod( uNoise, vWPos.xy * .8 + vWPos.z * .7, 0. ).g;
            float roughnessFactor = roughness + ( gn - .5 ) * .22;
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += vec3( 1., .50, .10 ) * uGlow * ( .05 + .34 * uNight + .30 * uLit );',
        ],
      ],
    },
  );
  const sg = castStar(0.68);
  const stars = [-1, 0, 1].map((i) => {
    const m = new THREE.Mesh(sg, gold);
    m.visible = false;
    W.shadows.add(m, { from: 0, to: 1 });
    G.add(m);
    m.userData = {
      i,
      x: i * 1.42,
      y: 4.92 + (i ? 0 : 0.4),
      z: -0.05 + Math.abs(i) * 0.16,
      t0: 1.15 + (i + 1) * 0.55,
      s: i ? 0.94 : 1.12,
      hit: false,
      drip: 0,
    };
    return m;
  });
  const li = W.light(0, YP + gy + 0.42, 2.95, 9, [1, 0.42, 0.12], 0.42, { day: 0.55 });
  const l2 = W.light(0, YP + gy + 3.5, 0.2, 9, [1, 0.55, 0.16], 0.3, { day: 0 });
  const O = W.world(0, gy + YP, 0);
  const cs = Math.cos(g.rotation.y);
  const sn = Math.sin(g.rotation.y);
  const wp = (x, y, z) => ({ x: O.x + x * cs + z * sn, y: O.y + y, z: O.z - x * sn + z * cs });
  const A = V();
  const B = V();
  const D = V();
  const UP = V(0, 1, 0);
  const emit = (x, y, z, o) => {
    const p = wp(x, y, z);
    o.x = p.x;
    o.y = p.y;
    o.z = p.z;
    W.fx.emit(o);
  };
  let t = 0;
  let tv = -1;
  let eS = 0;
  let eV = 0;
  let eK = 0;
  let done = false;
  let phase = 0;
  const STEAM = [0.92, 0.92, 0.94];
  const SMOKE = [0.34, 0.33, 0.33];
  function place(dt) {
    // stars along their path for the current moment
    for (const m of stars) {
      const q = m.userData;
      const u = done && tv > 30 ? 9 : tv - q.t0;
      if (u < 0) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      const e = easeOut(u / 1.7);
      const ov = Math.sin(clamp(u / 1.7) * Math.PI) * 0.55;
      const bob = smooth(1.6, 3.4, u) * Math.sin(t * 0.9 + q.i * 1.9) * 0.055;
      m.position.set(q.x * easeOut(u / 1.9), lerp(SURF - 0.55, q.y, e) + ov + bob, q.z);
      m.scale.setScalar(q.s * lerp(0.72, 1, easeBack(u / 1.2)));
      m.rotation.set(
        Math.sin(t * 0.7 + q.i) * 0.06,
        (1 - easeOut(u / 2.6)) * -11 + Math.sin(t * 0.45 + q.i * 1.3) * 0.34 * smooth(2.0, 4, u) - 0.12,
        Math.sin(t * 0.6 + q.i * 2.2) * 0.04 - q.i * 0.1,
      );
      if (tv < 30 && !q.hit && u > 0.12) {
        q.hit = true;
        W.sound?.(q.i ? 'chime' : 'bell', ...soundAt, 0.7);
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * 6.28;
          emit(Math.sin(a) * 0.35 + q.x * 0.1, SURF + 0.25, Math.cos(a) * 0.35, {
            vx: Math.sin(a) * 1.3,
            vy: 2.6 + Math.random() * 1.6,
            vz: Math.cos(a) * 1.3,
            size: 0.045,
            grow: -0.01,
            life: 0.9,
            color: [1, 0.46, 0.08],
            alpha: 1,
            glow: 1.6,
            kind: 1,
            fall: 7,
            drag: 0.2,
            wind: 0,
          });
        }
      }
      if (tv < 30 && u > 0.1 && u < 3.2) {
        q.drip -= dt;
        if (q.drip < 0) {
          q.drip = 0.05 + u * 0.05;
          emit(m.position.x + (Math.random() - 0.5) * 0.6, m.position.y - 0.5, m.position.z, {
            vy: -0.4,
            size: 0.035,
            grow: 0,
            life: 0.6,
            color: [1, 0.5, 0.1],
            alpha: 1,
            glow: 1.3,
            kind: 1,
            fall: 8.5,
            drag: 0.1,
            wind: 0,
          });
        }
      }
    }
  }
  const soundAt = (() => {
    const p = W.world(0, 3, 0);
    return [p.x, p.y, p.z];
  })();
  // ---- a scaffold beside the stove, from which the cook reaches into the pot, and two guests who wait with a cup
  const deck = new Builder(kit);
  const [kx, kz] = [2.5, -0.75];
  const ky = 1.95;
  deck.push(kx, gy + 0.12, kz, Math.atan2(-kx, -kz));
  for (const x of [-0.48, 0.48])
    for (const z of [-0.42, 0.42]) deck.box('planksV', 0.09, ky, 0.09, [x, ky / 2, z], WOOD, 0.012);
  for (let i = 0; i < 4; i++) deck.box('planks', 1.16, 0.05, 0.25, [0, ky + 0.0, -0.39 + i * 0.26], WOOD, 0.012);
  for (const s of [-1, 1]) {
    deck.box('planks', 1.05, 0.09, 0.05, [0, 0.62, s * 0.45], WOOD, 0.01);
    deck.beam('planks', [s * 0.5, 0.2, -0.42], [s * 0.5, ky - 0.1, 0.42], 0.04, 0.07, WOOD, 0.01);
    deck.beam('planksV', [s * 0.24, 0, -1.05], [s * 0.24, ky + 0.05, -0.5], 0.05, 0.08, WOOD, 0.01);
  }
  for (let i = 1; i < 7; i++) {
    const t = i / 7;
    deck.beam(
      'planksV',
      [-0.26, t * ky, lerp(-1.05, -0.5, t)],
      [0.26, t * ky, lerp(-1.05, -0.5, t)],
      0.036,
      0.036,
      WOOD,
      0.01,
    );
  }
  deck.pop();
  deck.build(g, { from: 0, to: 1, reflect: false });
  W.solid(kx, kz, 0.7);
  folk(W, g, [
    {
      x: kx,
      z: kz,
      y: gy + 0.12 + ky + 0.025,
      at: [0, 0],
      skin: 0x86543a,
      top: 0xe6e0d2,
      sleeve: 0.55,
      legs: 0x3a3a3e,
      apron: 0x9a2f22,
      cap: 0xe6e0d2,
      pose: 'both', // the ladle in the pot follows his hands
      every: 5.2,
      solid: false,
      eyes: 0.4,
    },
    {
      x: -2.1,
      z: -2.5,
      y: gy + 0.12,
      at: [-3, -1.7],
      skin: 0x7a4a2e,
      top: 0x6a7f52,
      legs: 0x4a3f34,
      beard: 0.012,
      pose: 'talk',
      has: 'cup',
      tall: 1.75,
      look: [0, -0.7],
    },
    {
      x: -2.95,
      z: -1.75,
      y: gy + 0.12,
      at: [-2.0, -2.4],
      she: 1,
      skin: 0xa06d47,
      top: 0xc24a5a,
      topDo: 'kurta',
      legs: 0x3a3550,
      legsDo: 'slim',
      hairDo: 'plait',
      dupatta: 0xe0c27a,
      pose: 'both',
      look: [0, 0.6],
      tall: 1.62,
    },
  ]);
  return {
    visit(W2, instant) {
      if (done) return;
      done = true;
      tv = instant ? 99 : 0;
      if (instant) {
        SPILL.value = 0.6;
        spill.visible = true;
        stars.forEach((m) => (m.userData.hit = true));
        place(0);
      } else {
        W.sound?.('sizzle', ...soundAt, 0.9);
        W.sound?.('steam', ...soundAt, 0.7);
      }
    },
    tick(dt) {
      t += dt;
      if (tv >= 0) tv += dt;
      const mom = tv < 0 || tv > 30 ? 0 : smooth(0, 1.1, tv) * (1 - smooth(3.4, 6.5, tv));
      const rest = done ? 0.16 : 0;
      BOIL.value = 0.12 + 0.88 * mom;
      LIT.value = Math.max(rest * 0.5, mom);
      HEAT.value = 1 + 0.6 * mom;
      if (done && tv < 30) {
        spill.visible = true;
        SPILL.value = 0.85 * easeOut((tv - 0.7) / 3.4) - 0.25 * smooth(6, 14, tv);
      }
      surf.position.y = SURF + 0.17 * mom + (done ? 0.03 : 0) + Math.sin(t * 1.3) * 0.004;
      phase += dt * (0.75 + mom * 0.9);
      const px = Math.sin(phase) * 0.66;
      const pz = Math.cos(phase) * 0.66;
      STIR.value.set(px, pz, phase, 0);
      A.set(px, SURF - 0.42, pz);
      B.set(1.25 + Math.sin(phase) * 0.42, 5.05, -0.95 + Math.cos(phase) * 0.36);
      D.copy(B).sub(A).normalize();
      lad.position.copy(A);
      lad.quaternion.setFromUnitVectors(UP, D);
      place(dt);
      const fk = 0.85 + 0.15 * Math.sin(t * 11.3) * Math.sin(t * 7.1 + 1) + 0.1 * Math.sin(t * 23);
      li.k = 0.42 * fk * (1 + mom * 0.7);
      l2.k = 0.22 * fk + 1.1 * mom;
      l2.day = mom * 0.8;
      sun.k = 1.0 * (1 - U.uNight.value);
      lampM.userData.k.value = 0.55 + 2.4 * U.uNight.value;
      eS -= dt;
      if (eS < 0) {
        eS = 0.15 / (1 + mom * 2.2);
        const a = Math.random() * 6.28;
        const r = Math.sqrt(Math.random()) * 1.0;
        emit(Math.sin(a) * r, SURF + 0.12, Math.cos(a) * r, {
          vy: 0.55 + Math.random() * 0.4,
          size: 0.22,
          grow: 0.42,
          life: 1.9 + Math.random() * 1.1,
          color: STEAM,
          alpha: 0.075 + 0.1 * mom,
          drag: 0.35,
          rise: 0.12,
          glow: mom * 0.05,
          wind: 0.28,
        });
      }
      eV -= dt;
      if (eV < 0) {
        eV = 0.24;
        const a = Math.random() * 6.28;
        emit(Math.sin(a) * 1.5, CH + 0.35, Math.cos(a) * 1.5, {
          vy: 0.8,
          size: 0.16,
          grow: 0.36,
          life: 2.6,
          color: SMOKE,
          alpha: 0.1,
          drag: 0.4,
          rise: 0.15,
          wind: 0.35,
        });
      }
      eK -= dt;
      if (eK < 0) {
        eK = 0.16 / (1 + mom * 3);
        const f = Math.random() < 0.6;
        const a = Math.random() * 6.28;
        emit(f ? (Math.random() - 0.5) * 0.7 : Math.sin(a) * 1.5, f ? 0.5 : CH + 0.3, f ? 2.1 : Math.cos(a) * 1.5, {
          vx: (Math.random() - 0.5) * 0.5,
          vy: 1.1 + Math.random() * 1.2,
          vz: f ? 0.5 : 0,
          size: 0.022,
          grow: -0.004,
          life: 1.0 + Math.random() * 1.2,
          color: [1, 0.42, 0.08],
          alpha: 1,
          glow: 2.2,
          kind: 1,
          drag: 0.6,
          rise: 0.4,
          wind: 0.6,
        });
      }
    },
  };
}
