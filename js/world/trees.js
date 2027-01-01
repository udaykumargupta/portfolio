// Forest: scanned broadleaf trees and conifers grown in code, as wind-blown branch cards up close, lighter cards
// further out, and re-lit photographs of themselves beyond.
import * as THREE from 'three';
import { U, COMMON, Pass, TEX, json, sums } from '../gfx/shared.js';
import { shaders } from '../gfx/shaders.js';
import { Terrain } from './terrain.js';
import { REFLECT_LAYER } from './water.js';
import { SHADOW_LAYER } from '../gfx/csm.js';

const VIEWS = 8;
// How much sun reaches a tree on its slope: nothing where the hill itself stands in the way, and its top a little
// longer than its foot. The slope sits in the whole part of iB.z, the tint behind the point.
const SLOPE = /* glsl */ `
  varying float vSun;
  float slopeSun( float code, float h ) {
    float k = floor( code ), z = floor( k / 63. );
    vec2 g = vec2( k - z * 63., z ) / 31. - 1.;
    float e = min( .12, uSunDir.y );
    return smoothstep( e - .18, e, dot( uSunDir, vec3( g.x, sqrt( max( 0., 1. - dot( g, g ) ) ), g.y ) ) + .05 * h );
  }
`;
const VERT =
  COMMON +
  SLOPE +
  /* glsl */ `
    attribute vec4 wind, nrm;
    attribute vec4 iA, iB;
    uniform vec3 uLo, uSz;
    uniform float uH, uGirth;
    uniform vec4 uLod;
    varying vec3 vWPos, vN, vL;
    varying vec2 vUv;
    varying vec4 vK;
    varying float vF;
    #ifndef LEAF
    varying vec3 vNl;
    #endif
    void main() {
      vec3 L = uLo + position * uSz;
      vUv = uv;
      vL = L;
      float s = iA.w;
      vec3 base = iA.xyz;
      float seed = iB.w, t = uTime;
      float gust = textureLod( uNoise, base.xz * .0040 - uWind.xy * uWind.w * .0040, 0. ).r,
          str = uWind.z * ( .30 + 1.5 * smoothstep( .3, .75, gust ) ), h = wind.x;
      vec3 o_ = vec3( 0. );
      o_.xz += uWind.xy * h * h * str * ( .55 + .45 * sin( t * 1.05 + seed * 6.28 + base.x * .06 ) ) * uH * .020;
      o_.xz += vec2( -uWind.y, uWind.x ) * h * h * str * sin( t * .83 + seed * 11. ) * uH * .006;
      mat2 R = mat2( iB.x, iB.y, -iB.y, iB.x );
      vec3 P = L;
      P.xz = R * P.xz * ( 1. + uGirth * ( fract( seed * 7.3 ) - .3 ) ); // slim ones and stout ones
      vec3 N = nrm.xyz;
      N.xz = R * N.xz;
      #ifndef LEAF
      vNl = nrm.xyz;
      #else
      float ph = wind.y * 6.2832 + seed * 17.;
      o_ += N * sin( t * 1.9 + ph ) * .055 * wind.w * ( .4 + str );
      o_.y += sin( t * 1.35 + ph * 1.7 ) * .075 * wind.w * str;
      o_ += vec3( sin( t * 7.1 + ph * 3. + L.x * 4. ), cos( t * 6.3 + ph * 2. + L.z * 4. ), sin( t * 8.3 + ph * 5. ) )
          * .022 * wind.z * str;
      #endif
      vWPos = base + P * s + o_ * s;
      vN = N;
      vK = vec4( nrm.w, fract( iB.z ), seed, wind.z );
      vSun = slopeSun( iB.z, L.y / uH );
      vF = distance( uEye, base );
      gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
      #ifdef DEPTH
      gl_Position.z = max( gl_Position.z, -gl_Position.w );
      // light trickles through a crown in flecks: most of the (large) cards throw no shadow
      #ifdef LEAF
      if ( fract( wind.y * 255. * .618 ) < SPARE ) gl_Position = vec4( 0., 0., -9., 1. );
      #endif
      #endif
    }
  `;
const FADE = /* glsl */ `
  uniform vec4 uLod;
  // How much of a detail level is there: in between x..y, out between z..w. The next level is complete before the old
  // one begins to go, so the sky never shows through a crown that changes.
  float lodFade( float d ) {
    float k = 1.;
    if ( uLod.w > 0. ) k -= clamp( ( d - uLod.z ) / ( uLod.w - uLod.z ), 0., 1. );
    if ( uLod.y > 0. ) k *= clamp( ( d - uLod.x ) / ( uLod.y - uLod.x ), 0., 1. );
    #ifdef HARD
    k = step( ign( gl_FragCoord.xy ) + .001, k );
    #endif
    if ( k < .02 ) discard;
    return k;
  }
`;
export const FOLIAGE = /* glsl */ `
  float gSun = 1.; // what the slope leaves of the sun
  vec3 gThr = vec3( 1.35, 1.42, .50 ); // the light that comes through: yellower than a leaf, but as violet as a petal
  float gThru = 0.; // the part of the sun that finds its way through other leaves
  float gAir = 0.; // petals pass light on among themselves: less dark inside
  float gPet = 0.; // a petal at night: without a lamp near by its violet goes grey and dark like everything else
  vec3 foliage( vec3 alb, vec3 N, vec3 P, float ao, float thin ) {
    ao = mix( ao, 1., gAir );
    vec3 V = normalize( cameraPosition - P ), L = uSunDir;
    float ndl = dot( N, L ), sh = gSun > .004 ? gSun * mix( gThru, 1., sunShadow( P, N * .6 ) ) : 0.;
    float diff = clamp( ( ndl + .32 ) / 1.32, 0., 1. ),
        back = pow( clamp( dot( V, -normalize( L + N * .30 ) ), 0., 1. ), 3.5 ) * 1.15 + .30 * clamp( -ndl, 0., 1. );
    vec3 thr = alb * gThr * thin;
    vec3 c = uSunCol * sh * mix( .45, 1., ao ) * ( alb * diff + thr * back ) / PI;
    float hv = pow( max( dot( N, normalize( V + L ) ), 0. ), 18. );
    c += uSunCol * sh * hv * .012 * ao;
    c += ( skyIrradiance( N ) * alb * ao + skyIrradiance( -N ) * thr * .22 * ao ) / PI;
    c = mix( c, dot( c, vec3( .3, .6, .1 ) ) * vec3( .8, .85, 1. ), .45 * gPet ) * ( 1. - .36 * gPet );
    if ( uNight > 0. ) c += alb * lampLight( P, N, .5 );
    return c;
  }
`;
// Every tree has its own tone. uTint.a: 1 a blossom tree, whose petals (more blue than green) stay violet; -1 a
// conifer, which stays cool and lets little light through its needles.
const TONE = /* glsl */ `
  vec3 tone( vec3 alb, float va ) {
    float petal = max( uTint.a, 0. ) * smoothstep( 0., .04, alb.b - alb.g );
    gPet = petal * smoothstep( .2, .8, uNight );
    gAir = .4 * petal * ( 1. - .5 * gPet );
    gThr = mix( gThr, vec3( .94, .92, 1.30 ), petal );
    if ( uTint.a < 0. ) {
      gThr = vec3( 1.08, 1.18, .60 );
      gAir = .22;
      return alb * mix( vec3( 1.10, 1.09, 1.04 ), vec3( 1.58, 1.38, 1.12 ), va );
    }
    return alb * mix( mix( vec3( .74, .88, .70 ), vec3( 1.22, 1.08, .78 ), va ),
        mix( vec3( .98, .98, 1.02 ), vec3( 1.14, 1.04, 1. ), va ), petal );
  }
`;
const LEAF =
  COMMON +
  FADE +
  FOLIAGE +
  /* glsl */ `
    // leaves right in front of the lens, or hanging between it and the car, make way
    float clearView( vec3 P ) {
      vec3 b = vec3( uCar.x, uCar.w + .9, uCar.y ) - cameraPosition, q = P - cameraPosition;
      float L = dot( b, b ), t = clamp( dot( q, b ) / L, 0., 1. ), n = smoothstep( .7, 2.8, length( q ) );
      return L < 324. && t < .97 ? min( n, mix( 1., smoothstep( .8, 2.1, length( q - b * t ) ),
          smoothstep( 324., 200., L ) ) ) : n;
    }
    varying vec3 vWPos, vN, vL;
    varying vec2 vUv;
    varying vec4 vK;
    varying float vF, vSun;
    uniform sampler2D uC, uA, uNm;
    uniform vec4 uTint;
    uniform float uTexel, uCurl, uSharp;
    ${TONE}
    void main() {
      #ifndef DEPTH
      float here = lodFade( vF );
      #endif
      vec2 dx = dFdx( vUv ) * uTexel, dy = dFdy( vUv ) * uTexel;
      float ml = max( 0., .5 * log2( max( dot( dx, dx ), dot( dy, dy ) ) ) ),
          a = texture2D( uA, vUv, uSharp ).r * ( 1. + max( 0., ml + uSharp ) * .26 );
      #ifdef DEPTH
      if ( a < .5 ) discard;
      gl_FragColor = vec4( 1. );
      #else
      vec3 q0 = dFdx( vWPos ), q1 = dFdy( vWPos );
      // a card seen from its edge would be a sliver: it draws back
      float face = smoothstep( .1, .42, abs( dot( normalize( cross( q0, q1 ) ),
          normalize( cameraPosition - vWPos ) ) ) );
      a = clamp( ( a - mix( 1., .42, face ) ) / max( fwidth( a ), .02 ) + .5, 0., 1. );
      #ifdef HARD
      // no multisampling: a leaf is there or it is not, and it makes way as a fine dot pattern
      if ( a < .5 || clearView( vWPos ) < ign( gl_FragCoord.yx + 7. ) ) discard;
      #else
      a *= clearView( vWPos ) * here;
      if ( a < .04 ) discard;
      #endif
      vec3 alb = tone( texture2D( uC, vUv, uSharp ).rgb, vK.y ) * uTint.rgb;
      vec2 s0 = dFdx( vUv ), s1 = dFdy( vUv );
      vec3 S = q0 * s1.y - q1 * s0.y, T = q1 * s0.x - q0 * s1.x;
      vec3 m = texture2D( uNm, vUv ).xyz * 2. - 1.;
      m.xy *= uCurl * sign( s0.x * s1.y - s1.x * s0.y ); // the same from both sides of the card
      vec3 N = normalize( normalize( vN ) + normalize( S + 1e-9 ) * m.x + normalize( T + 1e-9 ) * m.y );
      gSun = vSun;
      gThru = .2;
      vec3 c = foliage( alb, N, vWPos, clamp( vK.x, 0., 1. ), 1. );
      gl_FragColor = vec4( applyFog( c, vWPos ), a );
      #endif
    }
  `;
const WOOD =
  COMMON +
  FADE +
  /* glsl */ `
    varying vec3 vWPos, vN, vL;
    varying vec2 vUv;
    varying vec4 vK;
    varying float vF, vSun;
    varying vec3 vNl;
    uniform sampler2D uC, uNm;
    uniform float uOwn;
    uniform vec4 uTint;
    void main() {
      #ifdef DEPTH
      gl_FragColor = vec4( 1. );
      #else
      float here = lodFade( vF );
      // bark is laid on from three sides of the tree's own frame (before it is turned), a side only where the trunk
      // really faces it; roots and the tops of branches get theirs from above
      vec3 N = normalize( vN ), q0 = dFdx( vWPos ), q1 = dFdy( vWPos ), l0 = dFdx( vL ), l1 = dFdy( vL ),
          alb = vec3( 0. ), bump = vec3( 0. ), w = pow( abs( normalize( vNl ) ), vec3( 6. ) );
      vec2 u0 = dFdx( vUv ), u1 = dFdy( vUv );
      float k = uOwn > .5 ? 1.6 : .46;
      bool own = uOwn > .5 && vK.w > .5;
      w /= w.x + w.y + w.z;
      w = max( w - .12, 0. );
      w /= w.x + w.y + w.z;
      if ( own ) w = vec3( 1., 0., 0. );
      for ( int i = 0; i < 3; i ++ ) {
        if ( w[ i ] <= 0. ) continue;
        vec2 uv = own ? vUv : ( i == 0 ? vL.zy : i == 1 ? vL.xz : vL.xy ) * k,
            s0 = own ? u0 : ( i == 0 ? l0.zy : i == 1 ? l0.xz : l0.xy ) * k,
            s1 = own ? u1 : ( i == 0 ? l1.zy : i == 1 ? l1.xz : l1.xy ) * k;
        alb += textureGrad( uC, uv, s0, s1 ).rgb * w[ i ];
        vec3 m = textureGrad( uNm, uv, s0, s1 ).xyz * 2. - 1.;
        bump += ( normalize( q0 * s1.y - q1 * s0.y + 1e-9 ) * m.x + normalize( q1 * s0.x - q0 * s1.x + 1e-9 ) * m.y )
            * w[ i ];
      }
      alb *= uTint.rgb;
      N = normalize( N + bump * .9 );
      // sun, sky, and what the sunny ground throws back
      float ao = clamp( vK.x, 0., 1. ), sh = vSun > .004 ? vSun * sunShadow( vWPos, N ) : 0.;
      vec3 c = alb / PI * ( uSunCol * sh * max( dot( N, uSunDir ), 0. )
          + ( skyIrradiance( N ) * .9 + uSunCol * uSunDir.y * vec3( .09, .08, .05 ) * ( .5 - .5 * N.y ) * vSun ) * ao );
      if ( uNight > 0. ) c += alb * lampLight( vWPos, N, .15 );
      gl_FragColor = vec4( applyFog( c, vWPos ), here );
      #endif
    }
  `;
const BAKE = /* glsl */ `
  varying vec3 vWPos, vN, vL;
  varying vec2 vUv;
  varying vec4 vK;
  varying float vF;
  uniform sampler2D uC, uA;
  uniform float uPassN, uLeaf;
  uniform vec4 uTint;
  void main() {
    vec2 uv = vUv;
    if ( uLeaf > .5 ) { if ( texture2D( uA, vUv ).r < .38 ) discard; } else uv =
        vec2( abs( vN.x ) > abs( vN.z ) ? vL.z : vL.x, vL.y ) * .46;
    vec3 n = normalize( vN );
    gl_FragColor = uPassN > .5 ? vec4( n * .5 + .5, clamp( vK.x, 0., 1. ) )
        : vec4( sqrt( texture2D( uC, uv ).rgb * uTint.rgb ), 1. );
  }
`;
const IV =
  COMMON +
  SLOPE +
  /* glsl */ `
    attribute vec4 iA, iB;
    uniform vec4 uBox;
    uniform vec3 uBill;
    uniform float uRow, uRows, uGirth;
    varying vec3 vWPos;
    varying vec2 vUv, vUv2;
    varying vec4 vK;
    varying float vF, vMix;
    varying vec2 vRot;
    void main() {
      vec3 b = iA.xyz;
      float s = iA.w;
      vec3 d = uBill.y > 9. ? normalize( vec3( uEye.x - b.x, 0., uEye.z - b.z ) )
          : normalize( vec3( uBill.x, 0., uBill.z ) ), r = vec3( d.z, 0., -d.x );
      float gust = textureLod( uNoise, b.xz * .0040 - uWind.xy * uWind.w * .0040, 0. ).r, y = position.y;
      float wide = uBox.x * ( 1. + uGirth * ( fract( iB.w * 7.3 ) - .3 ) );
      vec3 P = b + ( r * position.x * wide + vec3( 0., uBox.z + y * uBox.y, 0. ) ) * s;
      P.xz += uWind.xy * y * y * uWind.z * ( .3 + 1.5 * smoothstep( .3, .75, gust ) ) * uBox.y * s * .012
          * ( .55 + .45 * sin( uTime * 1.05 + iB.w * 6.28 + b.x * .06 ) );
      float a = ( atan( d.z, d.x ) - atan( iB.y, iB.x ) ) / 6.2831853 * ${VIEWS}., k = floor( a ), f = a - k;
      vMix = f;
      vec2 q = vec2( position.x * .5 + .5, y );
      float R = 1. / uRows;
      vUv = vec2( ( mod( k, ${VIEWS}. ) + q.x ) / ${VIEWS}., ( uRow + q.y ) * R );
      vUv2 = vec2( ( mod( k + 1., ${VIEWS}. ) + q.x ) / ${VIEWS}., ( uRow + q.y ) * R );
      vWPos = P;
      vK = vec4( y, fract( iB.z ), iB.w, s );
      vSun = slopeSun( iB.z, y );
      vRot = iB.xy;
      vF = distance( uEye, b );
      gl_Position = projectionMatrix * viewMatrix * vec4( P, 1. );
      #ifdef DEPTH
      gl_Position.z = max( gl_Position.z, -gl_Position.w );
      #endif
    }
  `;
const IF =
  COMMON +
  FADE +
  FOLIAGE +
  /* glsl */ `
    varying vec3 vWPos;
    varying vec2 vUv, vUv2;
    varying vec4 vK;
    varying float vF, vMix, vSun;
    varying vec2 vRot;
    uniform sampler2D uC, uNm;
    uniform vec4 uTint;
    uniform float uRows;
    ${TONE}
    void main() {
      #ifndef DEPTH
      float here = lodFade( vF );
      #endif
      float vk = smoothstep( .2, .8, vMix );
      bool two = vk > .02 && vk < .98;
      vec2 uv = vk > .5 ? vUv2 : vUv, px = vec2( ${VIEWS}., uRows ) * CELL, gx = dFdx( vUv ) * px, gy = dFdy( vUv ) * px;
      float lod = clamp( .5 * log2( max( max( dot( gx, gx ), dot( gy, gy ) ), 1e-6 ) ) - .6, 0., 2.6 );
      vec4 c = two ? mix( textureLod( uC, vUv, lod ), textureLod( uC, vUv2, lod ), vk ) : textureLod( uC, uv, lod );
      #ifdef DEPTH
      if ( c.a < .34 || texture2D( uNoise, vUv * vec2( 16., 12. ) ).g < FAR ) discard;
      gl_FragColor = vec4( 1. );
      #else
      float a = clamp( ( c.a - .40 ) / max( fwidth( c.a ), .12 ) + .5, 0., 1. ) * here;
      if ( a < CUT ) discard;
      // colour, direction and occlusion fade to black at the rim together with c.a: without this division every crown
      // gets a dark outline
      float full = 1. / max( c.a, .25 );
      vec3 alb = c.rgb * full;
      alb *= alb;
      // its leaves throw no shadows on each other; no light falls between the needles of a flat fir
      alb = tone( alb, vK.y ) * uTint.rgb * ( uTint.a < 0. ? vec3( 1.22, 1.17, 1.05 ) : vec3( .93 ) );
      vec4 n = two ? mix( textureLod( uNm, vUv, lod ), textureLod( uNm, vUv2, lod ), vk ) : textureLod( uNm, uv, lod );
      n *= full;
      vec3 N = normalize( n.xyz * 2. - 1. );
      N.xz = mat2( vRot.x, vRot.y, -vRot.y, vRot.x ) * N.xz;
      gSun = vSun;
      gThru = .2;
      gl_FragColor = vec4( applyFog( foliage( alb, N, vWPos, min( 1., n.a ), .75 ), vWPos ), a );
      #endif
    }
  `;

/**
 * Scanned trees, thinned out and packed beforehand: position, direction (with occlusion), picture place and sway of
 * every corner.
 */
export async function fetchTrees(url) {
  const trees = await json(url);
  const mesh = (m) => {
    const p = sums(Uint16Array, m.pos, 3);
    const n = p.length / 3;
    const pos = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 4 + k] = p[i * 3 + k];
    const g = new THREE.BufferGeometry();
    const put = (name, a, size) => g.setAttribute(name, new THREE.BufferAttribute(a, size, true));
    put('position', pos, 4);
    put('nrm', sums(Int8Array, m.nrm, 4), 4);
    put('uv', sums(Uint16Array, m.uv, 2), 2);
    put('wind', sums(Uint8Array, m.wind, 4), 4);
    g.setIndex(new THREE.BufferAttribute(sums(n > 65535 ? Uint32Array : Uint16Array, m.index, 1), 1));
    g.userData = { lo: m.lo, s: m.s };
    return g;
  };
  // The cards of a light tree are nearly twice as large. Each shows the whole picture instead of a quarter of it,
  // turned a different way: so its leaves are as large as those of the near tree and the change goes unseen.
  const fine = (g) => {
    const a = g.attributes.uv.array;
    for (let i = 0; i < a.length; i += 10) {
      const x0 = a[i] > 32768 ? 32768 : 0;
      const y0 = a[i + 1] > 32768 ? 32768 : 0;
      const k = (x0 ? 1 : 0) + (y0 ? 2 : 0);
      for (let j = i; j < i + 10; j += 2) {
        const x = Math.min(65535, Math.max(0, (a[j] - x0) * 2));
        const y = Math.min(65535, Math.max(0, (a[j + 1] - y0) * 2));
        a[j] = [x, 65535 - y, y, 65535 - x][k];
        a[j + 1] = [y, x, 65535 - x, 65535 - y][k];
      }
    }
    return g;
  };
  // The scanned cards lie on the crown like tiles, and from the road most of them are seen from the edge. Two of three
  // are raised: one faces the road, one stands across it. The number of triangles stays.
  const raise = (g) => {
    const a = g.attributes.position.array;
    const { lo, s } = g.userData;
    const lo1 = lo.map((v) => v - 1);
    const s1 = s.map((v) => v + 2);
    const at = (i, v) => v.set(...[0, 1, 2].map((k) => (a[i * 4 + k] / 65535) * s[k] + lo[k]));
    const p = [0, 1, 2, 3, 4].map(() => new THREE.Vector3());
    const n = new THREE.Vector3();
    const m = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (let i = 0; i < a.length / 4; i += 5) {
      p.forEach((v, j) => at(i + j, v));
      const w = (i / 5) % 3;
      if (w) {
        n.subVectors(p[2], p[4]).cross(m.subVectors(p[1], p[3])).normalize();
        const turn = w > 1 ? (i % 2 ? 1.1 : -1.1) : 0;
        const flat = Math.hypot(n.x, n.z) || 1;
        const y = n.y * 0.35;
        const l = Math.sqrt(1 - y * y) / flat;
        m.set((n.x * Math.cos(turn) - n.z * Math.sin(turn)) * l, y, (n.x * Math.sin(turn) + n.z * Math.cos(turn)) * l);
        q.setFromUnitVectors(n, m);
        for (let j = 1; j < 5; j++) p[j].sub(p[0]).applyQuaternion(q).add(p[0]);
      }
      p.forEach((v, j) => {
        for (let k = 0; k < 3; k++) {
          const u = (v.getComponent(k) - lo1[k]) / s1[k];
          a[(i + j) * 4 + k] = Math.round(Math.min(1, Math.max(0, u)) * 65535);
        }
      });
    }
    g.userData = { lo: lo1, s: s1 };
    return g;
  };
  const out = growFirs();
  for (const k in trees) {
    if (out[k]) continue;
    const t = trees[k];
    out[k] = { ...t, name: k, wood: mesh(t.wood), wood1: mesh(t.wood1), leaf: t.leaf.map(mesh) };
    if (t.atlas === 'jaca') out[k].leaf.forEach((g, l) => raise(l ? fine(g) : g));
  }
  return out;
}

/**
 * Conifers, grown here instead of loaded: a straight trunk, whorls of branches that droop at the foot and rise at the
 * top. Every branch wears cards from a picture of single sprays, drawn needle by needle: one laid over it like a roof
 * tile, sprays to both sides of it, and a fringe of twigs that hangs below. A card always shows the outer end of its
 * spray, so the needles are the same size on short and long branches.
 * H height, R reach of the lowest branches, y0 where they start, gap between whorls, n branches in one, pitch of a
 * branch at the foot and at the top, sag towards its tip, look: which cells of the picture it uses.
 */
const FIRS = {
  firA: { H: 18.5, R: 3.1, y0: 1.3, gap: 0.62, n: 6, low: -0.16, high: 0.75, sag: 0.42, look: 0, seed: 7 },
  firB: { H: 13.6, R: 3.3, y0: 1.1, gap: 0.86, n: 7, low: 0.1, high: 0.5, sag: 0.4, look: 1, seed: 19 },
  firC: { H: 8.6, R: 2.05, y0: 0.35, gap: 0.46, n: 6, low: 0.02, high: 0.85, sag: 0.4, look: 0, seed: 3 },
  firD: { H: 7.3, R: 1.7, y0: 0.3, gap: 0.5, n: 5, low: 0.05, high: 0.9, sag: 0.34, look: 1, seed: 31 },
};
const mixed = (list, t) => {
  const x = Math.min(0.9999, Math.max(0, t)) * (list.length - 1);
  return list[x | 0] + (list[(x | 0) + 1] - list[x | 0]) * (x % 1);
};
// what is painted in the cells, as parts of their height, from the trunk's side to the tip
const WIDE = [0.24, 0.42, 0.44, 0.43, 0.35, 0.3, 0.26, 0.2, 0.12]; // of a spray, to either side
const HANG = {
  4: { stem: [0.17, 0.25, 0.33, 0.39, 0.43], top: [0.1, 0.12, 0.2, 0.24, 0.33], foot: [0.5, 0.74, 0.8, 0.72, 0.52] },
  5: { stem: [0.17, 0.23, 0.29, 0.32, 0.34], top: [0.12, 0.13, 0.18, 0.21, 0.21], foot: [0.45, 0.64, 0.71, 0.64, 0.5] },
  6: { stem: [0.17, 0.2, 0.22, 0.23, 0.24], top: [0.07, 0.08, 0.12, 0.13, 0.12], foot: [0.42, 0.53, 0.54, 0.5, 0.36] },
};
export function growFirs() {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const sm = THREE.MathUtils.smoothstep;
  const UP = V(0, 1, 0);
  const out = {};
  for (const name in FIRS) {
    const { H, R, y0, gap, n, low, high, sag, look, seed } = FIRS[name];
    let state = seed;
    const r = () => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pm = (v) => (r() * 2 - 1) * v;
    const reach = (y) => {
      const u = Math.min(1, Math.max(0, (y - y0) / (H - y0)));
      return R * (1 - u) ** (look ? 0.72 : 0.78) * (0.86 + 0.14 * sm(u, 0, 0.12));
    };
    const lean = [pm(0.02), pm(0.02)];
    const trunk = (y) => V(lean[0] * y + 0.05 * Math.sin(y * 0.7 + seed), y, lean[1] * y + 0.05 * Math.cos(y * 0.6));
    // ---- the branches
    const branches = [];
    const branch = (y, yaw, len, k) => {
      const u = Math.max(0, (y - y0) / (H - y0));
      const p0 = low + (high - low) * u ** 1.3 + pm(0.09);
      const pts = [trunk(y)];
      const h = V(Math.cos(yaw), 0, Math.sin(yaw));
      for (let i = 0; i < 6; i++) {
        // it sinks under its own weight and lifts the tip to the light
        const p = p0 - sag * (1 - 0.6 * u) * Math.sin(((i + 0.5) / 6) * 2.5);
        pts.push(
          pts[i]
            .clone()
            .addScaledVector(h, (Math.cos(p) * len) / 6)
            .addScaledVector(UP, (Math.sin(p) * len) / 6),
        );
      }
      branches.push({ pts, len, yaw, k, y, rank: r() });
    };
    for (let y = y0, i = 0; y < H - 0.55; i++) {
      const u = (y - y0) / (H - y0);
      const m = Math.max(4, Math.round(n - 1.6 * u + pm(0.6)));
      const turn = i * 2.4 + pm(0.3);
      for (let j = 0; j < m; j++) {
        const yy = y + pm(0.05 + 0.09 * gap);
        branch(yy, turn + ((j + pm(0.22)) / m) * 6.283, Math.max(0.34, reach(yy) * (0.74 + 0.38 * r())), 1);
      }
      // weaker ones between two whorls
      const g = gap * (1 - 0.42 * u) * (0.9 + 0.2 * r());
      for (let j = 0; j < (look ? 2 : 3); j++)
        branch(y + g * (0.35 + 0.35 * r()), r() * 6.283, Math.max(0.25, reach(y + g / 2) * (0.42 + 0.25 * r())), 0);
      y += g;
    }
    // ---- cards
    const list = () => ({ p: [], n: [], a: [], uv: [], w: [], i: [] });
    const put = (m, p, nor, ao, u, v, w) => {
      m.p.push(p.x, p.y, p.z);
      nor.normalize();
      m.n.push(nor.x, nor.y, nor.z);
      m.a.push(ao);
      m.uv.push(u, v);
      m.w.push(...w);
      return m.p.length / 3 - 1;
    };
    const quads = (m, first, rows, cols) => {
      for (let i = 0; i < rows - 1; i++)
        for (let j = 0; j < cols - 1; j++) {
          const a = first + i * cols + j;
          m.i.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        }
    };
    const shade = (p) => {
      const c = trunk(p.y);
      const q = Math.hypot(p.x - c.x, p.z - c.z) / Math.max(0.35, reach(p.y));
      return (0.22 + 0.78 * sm(q, 0.1, 0.95)) * (0.74 + 0.26 * sm(p.y / H, 0.02, 0.7));
    };
    const away = (p) => {
      const c = trunk(p.y);
      return V(p.x - c.x, 0, p.z - c.z).normalize();
    };
    const sway = (p, ph, u, l) => [Math.min(1, Math.max(0, p.y / H)), ph, 0.15 + 0.85 * u, Math.min(1, (u * l) / 3)];
    const along = (pts, t) => {
      const x = Math.min(0.9999, Math.max(0, t)) * (pts.length - 1);
      return pts[x | 0].clone().lerp(pts[(x | 0) + 1], x % 1);
    };
    // a spray laid along the line `pts`, `len` long: its middle is the ridge of a roof, both sides sink
    const spray = (m, pts, len, k, rows, wide, fall, dark) => {
      const c = look * 2 + ((r() * 2) | 0);
      const part = Math.min(1, len / (2.2 * k));
      const from = 1 - (part * 2.2 * k) / len;
      const flip = r() < 0.5 ? -1 : 1;
      const ph = r();
      const first = m.p.length / 3;
      const roll = pm(0.22);
      for (let i = 0; i < rows; i++) {
        const t = i / (rows - 1);
        const x = 1 - part * (1 - t);
        const s = from + (1 - from) * t;
        const p = along(pts, s);
        const d = along(pts, s + 0.05)
          .sub(along(pts, s - 0.05))
          .normalize();
        const side = V(-d.z, 0, d.x).normalize().applyAxisAngle(d, roll);
        const up = side.clone().cross(d);
        if (up.y < 0) up.negate();
        const w = mixed(WIDE, x);
        for (const e of [-1, 0, 1]) {
          const q = p.clone().addScaledVector(side, e * w * 1.1 * k * wide);
          q.y -= Math.abs(e) * w * k * fall;
          const nor = away(q)
            .multiplyScalar(0.5)
            .addScaledVector(up, 0.85)
            .addScaledVector(side, e * 0.45);
          const u = ((c % 2) + x) / 2;
          put(m, q, nor, shade(q) * dark * (e ? 0.9 : 1), u, ((c >> 1) + 0.5 + e * flip * w) / 4, sway(q, ph, s, len));
        }
      }
      quads(m, first, rows, 3);
    };
    // the twigs that hang from it, seen from the side
    const fringe = (m, pts, len, k, rows, deep, dark) => {
      const c = look ? 6 : 4 + ((r() * 2) | 0);
      const h = HANG[c];
      const part = Math.min(1, len / (2.2 * k));
      const from = 1 - (part * 2.2 * k) / len;
      const ph = r();
      const first = m.p.length / 3;
      const tilt = pm(0.45);
      for (let i = 0; i < rows; i++) {
        const t = i / (rows - 1);
        const x = 1 - part * (1 - t);
        const s = from + (1 - from) * t;
        const p = along(pts, s);
        const o = away(p);
        const side = V(-o.z, 0, o.x);
        const st = mixed(h.stem, x);
        for (const [j, v] of [mixed(h.top, x), mixed(h.foot, x)].entries()) {
          const y = (st - v) * 1.1 * k * (j ? deep : 1);
          const q = p
            .clone()
            .addScaledVector(UP, y * Math.cos(tilt))
            .addScaledVector(side, y * Math.sin(tilt));
          const nor = o
            .clone()
            .multiplyScalar(0.75)
            .addScaledVector(UP, j ? 0 : 0.7)
            .addScaledVector(side, tilt);
          put(m, q, nor, shade(q) * dark * (j ? 0.72 : 1), ((c % 2) + x) / 2, ((c >> 1) + v) / 4, sway(q, ph, s, len));
        }
      }
      quads(m, first, rows, 2);
    };
    // a bunch of twigs: fills the dark heart of the crown (cell 7, right half), or the leader on top (left half)
    const bunch = (m, p, d, side, size, left, ao) => {
      const ph = r();
      const first = m.p.length / 3;
      for (const x of [0, 1])
        for (const e of [-1, 1]) {
          const q = p
            .clone()
            .addScaledVector(d, x * size)
            .addScaledVector(side, e * size * (left ? 0.36 : 0.46));
          const nor = away(q).addScaledVector(UP, 0.5);
          put(
            m,
            q,
            nor,
            ao ?? shade(q),
            0.5 + (left ? 0 : 0.265) + x * 0.235,
            (3.5 + e * 0.46) / 4,
            sway(q, ph, x, size),
          );
        }
      quads(m, first, 2, 2);
    };
    const near = list();
    const light = list();
    for (const b of branches) {
      const { pts, len, k: main } = b;
      const kn = look ? 1.12 : 1.05;
      if (main && len > 1.1) {
        spray(near, pts, len, kn, 4, 1, 0.36, 1);
        for (const e of [-1, 1]) {
          const s = 0.26 + 0.2 * r();
          const l = len * (0.58 - 0.25 * (s - 0.26)) * (0.85 + 0.3 * r());
          const p = along(pts, s);
          const d = along(pts, 1)
            .sub(p)
            .normalize()
            .applyAxisAngle(UP, e * (0.55 + 0.25 * r()));
          const line = [0, 1, 2, 3].map((i) => {
            const q = p.clone().addScaledVector(d, (l * i) / 3);
            q.y -= 0.05 * l * i * i * (look ? 0.4 : 0.7);
            return q;
          });
          spray(near, line, l, kn * 0.92, 3, 1, 0.4, 0.92);
          if (len > 1.6) fringe(near, line, l, kn * 0.9, 3, 1, 0.85);
        }
        fringe(near, pts, len, kn, 4, 1, 0.92);
      } else {
        spray(near, pts, len, main ? 0.95 : kn, 3, 1.05, 0.4, main ? 1 : 0.8);
        fringe(near, pts, len, 0.95, 3, 1, 0.9);
      }
      if (main) {
        const kl = kn * (len > 1.1 ? 1.35 : 1.1);
        spray(light, pts, len, kl, len > 1.1 ? 3 : 2, 1.12, 0.42, 1);
        if (len > 1 || b.rank < 0.6) fringe(light, pts, len, kl, 2, 1.1, 0.9);
      }
    }
    for (let y = y0 + 0.3; y < H - 1.2; y += gap * 0.55) {
      const a = r() * 6.283;
      const d = V(Math.cos(a), -0.3 - 0.3 * r(), Math.sin(a)).normalize();
      const l = Math.min(1.5, 0.3 + reach(y) * 0.55);
      const p = trunk(y);
      const side = V(-d.z, 0, d.x).applyAxisAngle(d, 0.7 + r() * 1.2);
      bunch(near, p, d, side, l, false);
      if (r() < 0.6) bunch(light, p, d, side, l * 1.2, false);
    }
    for (const m of [near, light])
      for (let i = 0; i < 3; i++) {
        const a = i * 1.05 + 0.3;
        bunch(m, trunk(H - 1.05), V(lean[0], 1, lean[1]), V(Math.cos(a), 0, Math.sin(a)), 1.2, true, 0.9);
      }
    // ---- wood
    const pipe = (m, pts, rad, sides, ao) => {
      const first = m.p.length / 3;
      pts.forEach((p, i) => {
        const d = pts[Math.min(pts.length - 1, i + 1)]
          .clone()
          .sub(pts[Math.max(0, i - 1)])
          .normalize();
        const a = V(d.z, 0.01, -d.x + 0.02)
          .cross(d)
          .normalize();
        const b = d.clone().cross(a);
        for (let j = 0; j <= sides; j++) {
          const f = (j / sides) * 6.2832;
          const o = a.clone().multiplyScalar(Math.cos(f)).addScaledVector(b, Math.sin(f));
          const q = p.clone().addScaledVector(o, rad(i / (pts.length - 1), j));
          put(m, q, o, ao(p), 0, 0, [Math.min(1, Math.max(0, p.y / H)), 0, 0, 0]);
        }
      });
      quads(m, first, pts.length, sides + 1);
    };
    const thick = H * 0.0115 + 0.03;
    const bole = (m, rings, sides) =>
      pipe(
        m,
        [...Array(rings + 1).keys()].map((i) => trunk(-0.3 + (i / rings) ** 1.35 * (H - 0.3))),
        (t, j) => {
          const y = t ** 1.35 * H;
          return (
            thick * ((1 - t ** 1.35) ** 0.85 + 0.05) * (1 + 0.55 * Math.exp(-y * 2.6) * (1 + 0.35 * Math.sin(j * 2.1)))
          );
        },
        sides,
        (p) => 0.95 - 0.6 * sm(p.y, y0 * 0.6, y0 + 1.6),
      );
    const wood = list();
    const wood1 = list();
    bole(wood, 16, 10);
    bole(wood1, 9, 6);
    for (const b of branches)
      if (b.len > 0.7)
        pipe(
          wood,
          [0, 0.35, 0.72].map((t) => along(b.pts, t)),
          (t) => (0.008 + 0.0125 * b.len) * (1 - 0.7 * t) * (b.k ? 1 : 0.7),
          3,
          (p) => 0.25 + 0.5 * shade(p),
        );
    // dead stubs below the crown
    for (let i = 0; i < 5; i++) {
      const y = 0.5 + r() * y0;
      const a = r() * 6.283;
      const p = trunk(y);
      const d = V(Math.cos(a), pm(0.3), Math.sin(a));
      const l = 0.25 + r() * 0.45;
      const stub = [
        p,
        p.clone().addScaledVector(d, l * 0.6),
        p
          .clone()
          .addScaledVector(d, l)
          .setY(p.y - 0.05),
      ];
      pipe(
        wood,
        stub,
        (t) => 0.016 * (1 - 0.7 * t),
        3,
        () => 0.8,
      );
    }
    // ---- packed like the scanned trees
    const mesh = (m) => {
      const lo = [0, 1, 2].map(() => 1e9);
      const hi = [0, 1, 2].map(() => -1e9);
      m.p.forEach((v, i) => {
        lo[i % 3] = Math.min(lo[i % 3], v);
        hi[i % 3] = Math.max(hi[i % 3], v);
      });
      const s = hi.map((v, i) => v - lo[i]);
      const c = m.a.length;
      const pos = new Uint16Array(c * 4);
      const nrm = new Int8Array(c * 4);
      for (let i = 0; i < c; i++) {
        for (let k = 0; k < 3; k++) {
          pos[i * 4 + k] = Math.round(((m.p[i * 3 + k] - lo[k]) / s[k]) * 65535);
          nrm[i * 4 + k] = Math.round(m.n[i * 3 + k] * 127);
        }
        nrm[i * 4 + 3] = Math.round(m.a[i] * 127);
      }
      const g = new THREE.BufferGeometry();
      const set = (n2, a, size) => g.setAttribute(n2, new THREE.BufferAttribute(a, size, true));
      set('position', pos, 4);
      set('nrm', nrm, 4);
      set('uv', new Uint16Array(m.uv.map((v) => Math.round(v * 65535))), 2);
      set('wind', new Uint8Array(m.w.map((v) => Math.round(v * 255))), 4);
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(m.i), 1));
      g.userData = { lo, s };
      return g;
    };
    const atlas = { H, R, atlas: 'fir', bark: 0, name, girth: 0.38 };
    out[name] = { ...atlas, wood: mesh(wood), wood1: mesh(wood1), leaf: [mesh(near), mesh(light)] };
  }
  return out;
}

const OFF = new THREE.Vector4();
const dress = (K) => K.tree + ' ' + (K.atlas || '');
const LONG = 140; // no cross-fade; up-sun distance beyond which a shadow comes from the flat stand-in

export class Forest {
  /** kinds: { name: { tree, atlas: other pictures than the tree's own, tint:[r,g,b,blossoms], scale } } */
  constructor(r, q, data, tex, kinds, shadows) {
    this.r = r;
    this.q = q;
    this.group = new THREE.Group();
    this.kinds = [];
    const D = q.detail;
    this.d0 = 40 * D;
    this.d1 = 130 * D;
    this.dm = 60 * D;
    this.ds = q.treeShadow || 0;
    this.eye = new THREE.Vector3(1e9, 0, 0);
    this.dir = new THREE.Vector3();
    this.zoom = 0;
    this.fr = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.sph = new THREE.Sphere();
    this.mirror = q.reflect > 0;
    this.map = [0, 1, 2, 3].map(() => ({ c: new THREE.Vector3(1e9, 0, 0), age: 0 }));
    const names = Object.keys(kinds);
    // one row of flat stand-ins for each tree, and one more for each other dress it wears
    const rows = (this.rows = [...new Map(names.map((n) => [dress(kinds[n]), kinds[n]])).values()]);
    this.cell = TEX.k < 1 ? 128 : 256;
    const flat = () =>
      this.sheet({
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        anisotropy: 4,
      });
    this.ic = flat();
    this.in = flat();
    this.box = {};
    for (const { tree: k } of rows)
      this.box[k] = [data[k].R * 1.12 + 0.4, data[k].H * 1.05, -0.02 * (data[k].H * 1.05)];
    this.models = this.sitters(data, tex);
    this.copy = new Pass('uniform sampler2D t; void main() { o = texture( t, vUv ); }', { t: { value: null } });
    this.easel = shaders.want([...this.models.flatMap((m) => m.sc.children), this.copy.mesh], 2, this.models[0].sc);
    for (const n of names) {
      const K = kinds[n];
      const T = data[K.tree];
      const at = tex.atlas[K.atlas || T.atlas];
      const bark = K.bark ? tex.bark[K.bark] : tex.bark[T.bark ? 'bark2' : 'bark'];
      const tint = { value: new THREE.Vector4(...(K.tint || [1, 1, 1, T.atlas === 'fir' ? -1 : 0])) };
      const wt = {
        value: new THREE.Vector4(...(K.woodTint || (T.atlas === 'fir' ? [0.72, 0.76, 0.8, 1] : [1, 1, 1, 1]))),
      };
      const { d0, d1, dm } = this;
      const V = (...v) => new THREE.Vector4(...v);
      const row = rows.findIndex((k) => dress(k) === dress(K));
      const mk = (g, frag, lod, leaf, depth) => {
        const u = {
          ...U,
          uLo: { value: new THREE.Vector3(...g.userData.lo) },
          uSz: { value: new THREE.Vector3(...g.userData.s) },
          uH: { value: T.H },
          uGirth: { value: T.girth || 0 },
          uLod: { value: lod },
          uC: { value: leaf ? at.c : bark.c },
          uNm: { value: leaf ? at.n : bark.n },
          uA: { value: at.a },
          uTint: leaf ? tint : wt,
          uTexel: at.c.wide,
          uOwn: { value: K.ownBark ? 1 : 0 },
          // how far the pictured leaves turn away from the crown
          uCurl: { value: T.atlas === 'jaca' ? 0.85 : 0.55 },
          uSharp: { value: T.atlas === 'fir' ? -0.5 : 0 }, // needles need finer pictures, or they run into one another
        };
        const defines = {
          ...(leaf ? { LEAF: 1 } : {}),
          ...(depth ? { DEPTH: 1, SPARE: '.86' } : {}),
          ...(q.msaa ? {} : { HARD: 1 }),
        };
        const ig = new THREE.InstancedBufferGeometry();
        for (const a in g.attributes) ig.setAttribute(a, g.attributes[a]);
        ig.setIndex(g.index);
        return this.put(
          new THREE.Mesh(
            ig,
            new THREE.ShaderMaterial({
              vertexShader: VERT,
              fragmentShader: frag,
              uniforms: u,
              defines,
              side: leaf || depth ? THREE.DoubleSide : THREE.FrontSide,
              ...(depth
                ? { polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 }
                : { alphaToCoverage: q.msaa > 0 }),
            }),
          ),
        );
      };
      const tree = (l, lod, depth) => [
        mk(T.leaf[l], LEAF, lod, true, depth),
        mk(l ? T.wood1 : T.wood, WOOD, lod, false, depth),
      ];
      const card = (lod, depth) => [this.impostor(T, row, tint, lod, depth)];
      const on = (list, layer) => {
        list.forEach((m) => m.layers.set(layer));
        return list;
      };
      // what the camera sees: full trees, light trees, flat stand-ins; what the lake mirrors: light trees, stand-ins
      const lists = [tree(0, V(0, 0, d0, d0 + 1.2)), tree(1, V(d0 - 1.2, d0, d1, d1 + 3)), card(V(d1 - 3, d1, 0, 0))];
      if (this.mirror)
        lists.push(on(tree(1, V(0, 0, dm, dm + 3)), REFLECT_LAYER), on(card(V(dm - 3, dm, 0, 0)), REFLECT_LAYER));
      // what throws shadows into each of the four shadow maps: light trees, stand-ins
      const cast = [0, 1, 2, 3].map((i) =>
        [i < 2 || (i === 2 && this.ds) ? tree(1, OFF, true) : [], card(OFF, true)].map((l) => {
          l.forEach((m) => {
            shadows.add(m, { material: m.material, from: i, to: i });
            m.layers.set(SHADOW_LAYER);
          });
          return l;
        }),
      );
      this.kinds.push({ n, T, K, lists, cast, list: [], n8: 0 });
    }
  }
  put(m) {
    m.frustumCulled = false;
    m.matrixAutoUpdate = false;
    m.visible = false;
    this.group.add(m);
    return m;
  }
  /** A picture with every kind of tree seen from all sides, one row each. */
  sheet(o) {
    return new THREE.WebGLRenderTarget(VIEWS * this.cell, this.rows.length * this.cell, {
      type: THREE.UnsignedByteType,
      magFilter: THREE.LinearFilter,
      ...o,
    });
  }
  /** What the flat stand-ins for far trees are painted from: a scene for each row. */
  sitters(data, tex) {
    const one = new THREE.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4);
    const oneB = new THREE.InstancedBufferAttribute(new Float32Array([1, 0, 0.5, 0]), 4);
    return this.rows.map((K) => {
      const T = data[K.tree];
      const at = tex.atlas[K.atlas || T.atlas];
      const bark = K.bark ? tex.bark[K.bark] : tex.bark[T.bark ? 'bark2' : 'bark'];
      const sc = new THREE.Scene();
      for (const [g, leaf] of [
        [T.leaf[0], 1],
        [T.wood, 0],
      ]) {
        const ig = new THREE.InstancedBufferGeometry();
        for (const a in g.attributes) ig.setAttribute(a, g.attributes[a]);
        ig.setIndex(g.index);
        ig.setAttribute('iA', one);
        ig.setAttribute('iB', oneB);
        ig.instanceCount = 1;
        const m = new THREE.Mesh(
          ig,
          new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: BAKE,
            side: THREE.DoubleSide,
            uniforms: {
              ...U,
              uWind: { value: new THREE.Vector4(1, 0, 0, 0) },
              uNoise: U.uNoise,
              uLo: { value: new THREE.Vector3(...g.userData.lo) },
              uSz: { value: new THREE.Vector3(...g.userData.s) },
              uH: { value: T.H },
              uGirth: { value: 0 },
              uLod: { value: new THREE.Vector4() },
              uC: { value: leaf ? at.c : bark.c },
              uA: { value: at.a },
              uPassN: { value: 0 },
              uLeaf: { value: leaf },
              uTint: {
                value: new THREE.Vector4(...(T.atlas === 'fir' && !leaf ? [0.34, 0.38, 0.42, 0] : [1, 1, 1, 0])),
              },
            },
          }),
        );
        m.frustumCulled = false;
        sc.add(m);
      }
      return { sc, box: this.box[K.tree] };
    });
  }
  /** Paint the flat stand-ins for far trees, colours and normals, one kind of tree at a time. */
  async bake() {
    const { cell: CELL, r, models } = this;
    await this.easel.done;
    // smoothed originals, eight times as large as the plain copies that stay
    const fine = { samples: 4, resolveDepthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter };
    const colours = this.sheet(fine);
    const normals = this.sheet(fine);
    const cc = new THREE.Color();
    const paint = (draw) => {
      const old = r.getRenderTarget();
      const ac = r.autoClear;
      const ca = r.getClearAlpha();
      r.getClearColor(cc);
      r.autoClear = false;
      draw();
      r.setClearColor(cc, ca);
      r.setRenderTarget(old);
      r.autoClear = ac;
    };
    paint(() => {
      for (const [t, c] of [
        [colours, 0x4a5230],
        [normals, 0x80ff80],
      ]) {
        r.setRenderTarget(t);
        r.setClearColor(c, 0);
        t.scissorTest = false;
        r.clear();
      }
    });
    for (const [row, { sc, box }] of models.entries()) {
      const [R, H] = box;
      const cam = new THREE.OrthographicCamera(-R, R, H * 0.98, -0.02 * H, 1, 200);
      paint(() => {
        for (let v = 0; v < VIEWS; v++) {
          const a = (v / VIEWS) * Math.PI * 2;
          cam.position.set(Math.cos(a) * 80, 0, Math.sin(a) * 80);
          cam.lookAt(0, 0, 0);
          cam.updateMatrixWorld();
          for (const [t, pn] of [
            [colours, 0],
            [normals, 1],
          ]) {
            sc.children.forEach((m) => (m.material.uniforms.uPassN.value = pn));
            t.viewport.set(v * CELL, row * CELL, CELL, CELL);
            t.scissor.set(v * CELL, row * CELL, CELL, CELL);
            t.scissorTest = true;
            r.setRenderTarget(t);
            r.render(sc, cam);
          }
        }
      });
      await shaders.rest();
    }
    for (const { sc } of models) sc.children.forEach((m) => m.material.dispose());
    this.models = null;
    const copy = this.copy;
    for (const [from, to] of [
      [colours, this.ic],
      [normals, this.in],
    ]) {
      copy.u.t.value = from.texture;
      copy.render(r, to);
      from.dispose();
    }
  }
  impostor(T, row, tint, lod, depth) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const b = this.box[T.name];
    const uniforms = {
      ...U,
      uBox: { value: new THREE.Vector4(b[0], b[1], b[2], 0) },
      uRow: { value: row },
      uRows: { value: this.rows.length },
      uGirth: { value: T.girth || 0 },
      uC: { value: this.ic.texture },
      uNm: { value: this.in.texture },
      uTint: tint,
      uLod: { value: lod },
      uBill: depth ? U.uSunDir : { value: new THREE.Vector3(0, 99, 0) },
    };
    return this.put(
      new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          vertexShader: IV,
          fragmentShader: IF,
          uniforms,
          side: THREE.DoubleSide,
          defines: {
            CELL: this.cell + '.',
            CUT: this.q.msaa ? '.05' : '.5',
            ...(depth ? { DEPTH: 1, FAR: '.55' } : {}),
          },
          alphaToCoverage: !depth && this.q.msaa > 0,
        }),
      ),
    );
  }
  add(kind, x, y, z, s, yaw, tint, seed) {
    this.kinds.find((k) => k.n === kind).list.push([x, y, z, s, Math.cos(yaw), Math.sin(yaw), tint, seed]);
  }
  finish() {
    // nothing hides a road sign (taken out at the very end, so that every other tree stays where it was)
    const hides = ([x, , z, s], R) =>
      this.sight.some(([a, b, c, d]) => {
        const u = c - a;
        const v = d - b;
        const t = THREE.MathUtils.clamp(((x - a) * u + (-z - b) * v) / (u * u + v * v), 0, 1);
        return Math.hypot(x - a - u * t, -z - b - v * t) < R * s * 0.85 + 0.3 + 2.6 * t;
      });
    if (this.sight) for (const k of this.kinds) if (!k.K.always) k.list = k.list.filter((t) => !hides(t, k.T.R));
    // write the slope under each tree next to its tint. The flattest look counts: a tree on the edge of a cliff belongs
    // to the top, and over a crest close behind it the sun still finds the crown
    {
      const T = Terrain.now;
      const n = new THREE.Vector3();
      const a = new THREE.Vector3();
      const q = (v) => Math.round(v * 31) + 31;
      if (T)
        for (const k of this.kinds)
          for (const t of k.list) {
            const look = (d, e, w) => {
              const x = t[0] - ux * d;
              const z = t[2] - uz * d;
              T.normal(x, z, a, e);
              if (a.y > n.y) n.lerp(a, w).normalize();
            };
            let ux = 0;
            let uz = 0;
            T.normal(t[0], t[2], n, 8);
            const l = Math.hypot(n.x, n.z) || 1;
            ux = n.x / l;
            uz = n.z / l;
            look(0, 3, 1);
            look(12, 5, 1);
            look(24, 5, 0.7);
            look(38, 6, 0.6);
            t[6] = q(n.x) + 63 * q(n.z) + Math.min(0.98, Math.max(0, t[6]));
          }
    }
    this.total = 0;
    for (const k of this.kinds) {
      const n = k.list.length;
      const all = [...k.lists, ...k.cast.flat()];
      this.total += n;
      k.data = new Float32Array(k.list.flat());
      k.n8 = n;
      delete k.list;
      for (const l of all) {
        if (!l.length) continue;
        l.A = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        l.B = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
        for (const a of [l.A, l.B]) a.setUsage(THREE.DynamicDrawUsage);
        for (const m of l) {
          m.geometry.setAttribute('iA', l.A);
          m.geometry.setAttribute('iB', l.B);
          m.geometry.instanceCount = 0;
        }
        l.n = 0;
      }
    }
  }
  take(l, d, o) {
    const q = l.n++ * 4;
    const A = l.A.array;
    const B = l.B.array;
    A[q] = d[o];
    A[q + 1] = d[o + 1];
    A[q + 2] = d[o + 2];
    A[q + 3] = d[o + 3];
    B[q] = d[o + 4];
    B[q + 1] = d[o + 5];
    B[q + 2] = d[o + 6];
    B[q + 3] = d[o + 7];
  }
  send(l) {
    if (!l.length) return;
    if (l.n)
      for (const a of [l.A, l.B]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, l.n * 4);
        a.needsUpdate = true;
      }
    for (const m of l) {
      m.geometry.instanceCount = l.n;
      m.visible = l.n > 0;
    }
  }
  /** Sort the trees in view into detail levels. Runs again only once the camera has moved or turned a little. */
  update(cam, force) {
    const p = cam.position;
    const e = cam.matrixWorld.elements;
    const zoom = cam.projectionMatrix.elements[5];
    const turn = -(e[8] * this.dir.x + e[9] * this.dir.y + e[10] * this.dir.z);
    if (!force && p.distanceToSquared(this.eye) < 2.2 && turn > 0.9988 && Math.abs(zoom - this.zoom) < 0.015) return;
    this.eye.copy(p);
    this.dir.set(-e[8], -e[9], -e[10]);
    this.zoom = zoom;
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.fr.setFromProjectionMatrix(this.pv);
    const { sph, fr, d0, d1, dm } = this;
    for (const k of this.kinds) {
      const d = k.data;
      const L = k.lists;
      const H = k.T.H;
      const R = k.T.R;
      for (const l of L) l.n = 0;
      for (let i = 0, o = 0; i < k.n8; i++, o += 8) {
        const x = d[o];
        const y = d[o + 1];
        const z = d[o + 2];
        const s = d[o + 3];
        const dist = Math.hypot(x - p.x, y - p.y, z - p.z);
        const up = H * s * 0.5;
        sph.radius = (H * 0.55 + R) * s + 2.5 + dist * 0.055;
        sph.center.set(x, y + up, z);
        if (fr.intersectsSphere(sph)) {
          if (dist < d0 + 7) this.take(L[0], d, o);
          if (dist > d0 - 7 && dist < d1 + 14) this.take(L[1], d, o);
          if (dist > d1 - 14) this.take(L[2], d, o);
        }
        if (this.mirror) {
          sph.center.y = -y - up;
          if (fr.intersectsSphere(sph)) {
            if (dist < dm + 8) this.take(L[3], d, o);
            if (dist > dm - 8) this.take(L[4], d, o);
          }
        }
      }
      L.forEach((l) => this.send(l));
    }
  }
  /**
   * Pick the trees that can throw a shadow into shadow map i: a square of half-width R around c, seen along the
   * sunlight.
   */
  cast(i, c, right, up, L, R, eye, force) {
    const S = this.map[i];
    if (!force && S.c.distanceToSquared(c) < 4 && ++S.age < 40) return;
    S.c.copy(c);
    S.age = 0;
    const w = R + 2.5;
    const near = this.ds * this.ds;
    for (const k of this.kinds) {
      const d = k.data;
      const [G, F] = k.cast[i];
      const H = k.T.H;
      const Q = k.T.R;
      G.n = F.n = 0;
      for (let n = 0, o = 0; n < k.n8; n++, o += 8) {
        const s = d[o + 3];
        const x = d[o] - c.x;
        const y = d[o + 1] + H * s * 0.5 - c.y;
        const z = d[o + 2] - c.z;
        const rad = (H * 0.55 + Q) * s + w;
        const a = x * right.x + y * right.y + z * right.z;
        if (a > rad || a < -rad) continue;
        const b = x * up.x + y * up.y + z * up.z;
        if (b > rad || b < -rad) continue;
        const full =
          i < 2
            ? Math.abs(x * L.x + y * L.y + z * L.z) < LONG * this.q.detail
            : i === 2 && (d[o] - eye.x) ** 2 + (d[o + 2] - eye.z) ** 2 < near;
        this.take(full ? G : F, d, o);
      }
      this.send(G);
      this.send(F);
    }
  }
}
