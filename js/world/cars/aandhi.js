// AANDHI ("dust storm"): our own wide-body mountain racer. The bodywork is a signed distance field, turned into
// triangles beforehand; lattice, lamps, wing, wheels and cabin are assembled here.
import * as THREE from 'three';
import { phys, std, U, again, json, sums } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  turn,
  cyl,
  ball,
  torus,
  tube,
  ext,
  canvasTex,
  lin,
  letters,
  FONT,
  REFLECT_LAYER,
} from '../kit.js';
import { smear, blurs, trim, sheet, curve, Cockpit } from './cockpit.js';

const AX = 1.36;
const TR = 0.835;
const R = 0.34;
const NY = 0.525;
const INK = 0x0e1a18;
const MARI = 0xef9208;
const IVORY = 0xf3ead8;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
let DATA = null;
let GAPS = null;
let LUT = null;
export async function load(base = '') {
  if (DATA) return;
  const [d, t] = await Promise.all([
    json(base + 'assets/aandhi.json'),
    again(() => new THREE.TextureLoader().loadAsync(base + 'assets/aandhi.png')),
  ]);
  t.flipY = false;
  t.anisotropy = 8;
  t.colorSpace = THREE.NoColorSpace;
  t.format = THREE.RedFormat;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  GAPS = t;
  DATA = d;
}
/** Both pictures outlive a world: forget the renderer that drew them. */
export const free = () => {
  GAPS?.dispose();
  LUT?.dispose();
};

// ------------------------------------------------------------------ baked data

function decode(d) {
  const out = { at: d.anchors };
  if (!LUT) {
    LUT = new THREE.DataTexture(new Float32Array(d.lut), 201, 4, THREE.RGBAFormat, THREE.FloatType);
    LUT.needsUpdate = true;
  }
  for (const { p: place, q: way, a: dark, e: edge, i: faces, ...h } of d.parts) {
    const P = sums(Uint16Array, place, 3);
    const Q = sums(Int16Array, way, 2);
    const A = sums(Uint8Array, dark, 1);
    const I = sums(h.w === 4 ? Uint32Array : Uint16Array, faces, 1);
    const p = new Float32Array(h.n * 3);
    const n = new Float32Array(h.n * 3);
    const a = new Float32Array(h.n);
    for (let v = 0; v < h.n; v++) {
      for (let k = 0; k < 3; k++) p[v * 3 + k] = h.lo[k] + ((h.hi[k] - h.lo[k]) * P[v * 3 + k]) / 65535;
      let x = Q[v * 2] / 32767;
      let y = Q[v * 2 + 1] / 32767;
      let z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) {
        const q = x;
        x = (1 - Math.abs(y)) * (q >= 0 ? 1 : -1);
        y = (1 - Math.abs(q)) * (y >= 0 ? 1 : -1);
      }
      const l = Math.hypot(x, y, z);
      n[v * 3] = x / l;
      n[v * 3 + 1] = y / l;
      n[v * 3 + 2] = z / l;
      a[v] = A[v] / 255;
    }
    out[h.name] = { ...h, P: p, N: n, A: a, I, E: edge ? sums(Uint8Array, edge, 1) : null };
  }
  return out;
}
/** One tag of a baked part, mirrored to both sides if it was baked as a half. */
function piece(d, tag = 0) {
  const run = d.runs[tag];
  if (!run) return null;
  const map = new Int32Array(d.n).fill(-1);
  const P = [];
  const N = [];
  const A = [];
  const F = [];
  const I = [];
  for (let k = run[0]; k < run[0] + run[1]; k++) {
    const v = d.I[k];
    let r = map[v];
    if (r < 0) {
      r = map[v] = A.length;
      P.push(d.P[v * 3], d.P[v * 3 + 1], d.P[v * 3 + 2]);
      N.push(d.N[v * 3], d.N[v * 3 + 1], d.N[v * 3 + 2]);
      A.push(d.A[v]);
      F.push(d.E ? d.E[v] / 255 : 0);
    }
    I.push(r);
  }
  if (d.mirror) {
    const n = A.length;
    const m = I.length;
    for (let v = 0; v < n; v++) {
      P.push(-P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      N.push(-N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
      A.push(A[v]);
      F.push(F[v]);
    }
    for (let k = 0; k < m; k += 3) I.push(I[k] + n, I[k + 2] + n, I[k + 1] + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  g.userData.ao = A;
  g.userData.free = F;
  return g;
}

// The rear corners are open: behind each back wheel the bumper is cut away,
// so the tyre stands free next to the diffuser
// and the tail of the arch reaches over it. Negative inside the opening.
const XI = 0.695;
const openTop = (z) => 0.468 + 0.207 * st5(1.62, 2.2, z);
const opening = (x, y, z) => (z < 1.45 ? 1 : smx(XI - Math.abs(x), y - openTop(z), 0.07));
/**
 * Cuts the opening out of a baked piece, triangle by triangle, and gives its edge a rim 'deep' metres deep, square to
 * the skin.
 */
function carve(g, deep = 0) {
  const P = [...g.attributes.position.array];
  const N = [...g.attributes.normal.array];
  const { ao: A, free: F } = g.userData;
  const f = A.map((_, i) => opening(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
  const I = [];
  const R = { p: [], n: [], i: [] };
  const cuts = new Map();
  const cut = (a, b) => {
    const key = a < b ? a * 65536 + b : b * 65536 + a;
    if (cuts.has(key)) return cuts.get(key);
    let lo = 0;
    let hi = 1;
    const at = (t, k) => lerp(P[a * 3 + k], P[b * 3 + k], t);
    for (let i = 0; i < 14; i++) {
      const t = (lo + hi) / 2;
      if (opening(at(t, 0), at(t, 1), at(t, 2)) >= 0 === f[a] >= 0) lo = t;
      else hi = t;
    }
    for (let k = 0; k < 3; k++) {
      P.push(at(lo, k));
      N.push(lerp(N[a * 3 + k], N[b * 3 + k], lo));
    }
    A.push(lerp(A[a], A[b], lo));
    F.push(lerp(F[a], F[b], lo));
    cuts.set(key, A.length - 1);
    return A.length - 1;
  };
  const src = g.index.array;
  for (let t = 0; t < src.length; t += 3) {
    let q = [src[t], src[t + 1], src[t + 2]];
    const k = q.filter((v) => f[v] >= 0).length;
    if (!k) continue;
    if (k === 3) {
      I.push(...q);
      continue;
    }
    while (f[q[0]] >= 0 !== (k === 1) || (k === 1 ? false : f[q[1]] < 0)) q = [q[1], q[2], q[0]];
    const [a, b, c] = q;
    const u = cut(a, b);
    const v = cut(a, c);
    if (k === 1) I.push(a, u, v);
    else I.push(u, b, c, u, c, v);
    if (deep) {
      const [m, n] = k === 1 ? [u, v] : [v, u];
      const o = R.p.length / 3;
      for (const w of [m, n]) {
        const [x, y, z] = [P[w * 3], P[w * 3 + 1], P[w * 3 + 2]];
        const e = 0.002;
        const d = [
          opening(x - e, y, z) - opening(x + e, y, z),
          opening(x, y - e, z) - opening(x, y + e, z),
          opening(x, y, z - e) - opening(x, y, z + e),
        ];
        const l = Math.hypot(...d) || 1;
        const s = [N[w * 3], N[w * 3 + 1], N[w * 3 + 2]];
        const h = (d[0] * s[0] + d[1] * s[1] + d[2] * s[2]) / l;
        const r = s.map((q, i) => q - (h * d[i]) / l);
        const j = Math.hypot(...r) || 1;
        R.p.push(x, y, z, x - (r[0] / j) * deep, y - (r[1] / j) * deep, z - (r[2] / j) * deep);
        R.n.push(...d.map((q) => q / l), ...d.map((q) => q / l));
      }
      R.i.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
    }
  }
  const mk = (p, n, i) => {
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    q.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    q.setIndex(i);
    return q;
  };
  const out = mk(P, N, I);
  out.userData = { ao: A, free: F, rim: mk(R.p, R.n, R.i) };
  return out;
}

// ------------------------------------------------------------------ materials

const VV = [
  ['#include <common>', '#include <common>\nvarying vec3 vOP, vON;'],
  ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'],
];
// What bodywork mirrors: sky and road from the shared maps, plus a wooded skyline between them, all dimmed by the baked
// occlusion.
const ENV = /* glsl */ `
  varying vec3 vOP, vON;
  float ao_ = 1.;
  vec3 carEnv( vec3 r, float rough ) {
    vec3 s = skyReflect( r, rough ), up = skyIrradiance( vec3( 0., 1., 0. ) );
    float a = atan( r.z, r.x ) * .159154943, n = textureLod( uNoise, vec2( a * 2., .37 ), 1. ).r,
        m = textureLod( uNoise, vec2( a * 9., .11 + r.y ), 2.5 + rough * 4. ).g, th = -.02 + .30 * n * n + .05 * m,
        bl = .012 + rough * .45;
    vec3 tree = ( up * .045 + uSunCol * max( uSunDir.y, 0. ) * .022 )
        * mix( vec3( .55, .72, .34 ), vec3( .9, .95, .55 ), m ) * ( .62 + .45 * m );
    float t = smoothstep( th + bl, th - bl, r.y ) * smoothstep( -.075 - bl, -.025 + bl * .5, r.y );
    return mix( s, tree, t );
  }
  uniform float uTail, uPlate, uGlow, uHead;
  // the tail lamps light the panel, the bumper, the diffuser and the underside of the wing; the plate lamp lights what
  // is right below it
  vec3 tailGlow( vec3 p, vec3 n ) {
    if ( p.z < 1.3 ) return vec3( 0. );
    vec2 d = vec2( .858 - p.y, 2.205 - p.z );
    float l = length( d ) + .02, e = max( dot( n.yz, d / l ) * .8 + .2, 0. ) / ( .035 + l )
        * smoothstep( 1.05, .7, abs( p.x ) ) * smoothstep( 1.3, 1.8, p.z );
    vec3 c = vec3( 1., .030, .012 ) * uTail / ( 1. + .16 * uTail ) * e * .020;
    vec3 q = vec3( p.x * .55, .745 - p.y, 2.18 - p.z );
    float m = length( q ) + .02;
    return ( c + vec3( 1., .93, .80 ) * uPlate * .0035 * max( dot( n, q / m ) + .12, 0. ) / ( m * m + .012 )
        * step( p.y, .76 ) ) * uGlow;
  }
  // the light blade and the four lamps wash the bonnet edge, the slot, the lattice, the bumper and the splitter
  vec3 noseGlow( vec3 p, vec3 n ) {
    if ( p.z > -1.5 ) return vec3( 0. );
    float on = max( uHead - 1.3, 0. ) * .175, x = p.x / .95, x2 = x * x;
    vec2 d = vec2( .528 - p.y, -2.293 + .15 * x2 + .24 * x2 * x2 * x2 - p.z );
    float l = length( d ) + .012, e = max( dot( n.yz, d / l ) * .75 + .25, 0. ) / ( .030 + l )
        * smoothstep( .95, .70, abs( p.x ) ) * smoothstep( .75, .10, l );
    vec3 q = vec3( clamp( abs( p.x ), .53, .70 ) - abs( p.x ), .470 - p.y, -2.24 - p.z );
    float m = length( q ) + .02;
    e += .055 * max( ( sign( p.x ) * n.x * q.x + n.y * q.y + n.z * q.z ) / m + .25, 0. ) / ( m * m + .010 );
    return vec3( .92, .96, 1. ) * e * on * uGlow * .16;
  }
`;
const MAPS = /* glsl */ `
  iblIrradiance += skyIrradiance( inverseTransformDirection( geometryNormal, viewMatrix ) ) * ao_;
  {
    vec3 r_ = reflect( -geometryViewDir, geometryNormal );
    r_ = normalize( mix( r_, geometryNormal, material.roughness * material.roughness ) );
    float so_ = clamp( ao_ * 1.25, 0., 1. );
    radiance += carEnv( inverseTransformDirection( r_, viewMatrix ), material.roughness ) * so_;
    #ifdef USE_CLEARCOAT
    clearcoatRadiance += carEnv( inverseTransformDirection( reflect( -geometryViewDir, geometryClearcoatNormal ),
        viewMatrix ), material.clearcoatRoughness ) * so_;
    #endif
  }
`;
const rgb = (h) => /* glsl */ `
  vec3( ${lin(h)
    .map((v) => v.toFixed(5))
    .join(', ')} )
`;

// The outer skin once more, as the formula its triangles were made from, so that every pixel gets the true surface
// normal and position: reflections and stripes run smooth however few triangles there are. The long curves come from a
// small table.
const SKIN = /* glsl */ `
  uniform highp sampler2D uLut;
  vec4 cA, cA1, cB, cB1;
  float cz, rz, r0_, r1_;
  void curve( float z, int row, out vec4 v, out vec4 d ) {
    float t = clamp( ( z + 2.5 ) * 40., 0., 199.999 ), i = floor( t ), f = t - i, g = 1. - f;
    ivec2 q = ivec2( int( i ), row );
    vec4 a = texelFetch( uLut, q, 0 ), b = texelFetch( uLut, q + ivec2( 1, 0 ), 0 ),
        m = texelFetch( uLut, q + ivec2( 0, 1 ), 0 ), n = texelFetch( uLut, q + ivec2( 1, 1 ), 0 );
    v = a * ( 1. + 2. * f ) * g * g + b * f * f * ( 3. - 2. * f ) + m * f * g * g - n * f * f * g;
    d = ( ( b - a ) * 6. * f * g + m * g * ( 1. - 3. * f ) + n * f * ( 3. * f - 2. ) ) * 40.;
  }
  float sst( float a, float b, float x ) {
    float t = clamp( ( x - a ) / ( b - a ), 0., 1. );
    return t * t * t * ( t * ( t * 6. - 15. ) + 10. );
  }
  float bmp( float t ) {
    float u = max( 0., 1. - t * t );
    return u * u * u;
  }
  float smx( float a, float b, float k ) {
    float h = max( 0., k - abs( a - b ) ) / k;
    return max( a, b ) + h * h * h * k * .1666667;
  }
  float smn( float a, float b, float k ) { return -smx( -a, -b, k ); }
  float bendZ( float z ) { return mix( .42, -.10, sst( -.6, 1.2, z ) ); }
  void curvesAt( vec3 p ) {
    cz = p.z;
    curve( p.z, 0, cA, cA1 );
    curve( p.z, 2, cB, cB1 );
    rz = p.z - bendZ( p.z ) * p.x * p.x;
    vec4 a, b;
    curve( rz, 2, a, b );
    r0_ = a.y;
    r1_ = b.y;
  }
  float skinD( vec3 p ) {
    float x = p.x, y = p.y, z = p.z;
    vec4 A = cA + cA1 * ( z - cz ), B = cB + cB1 * ( z - cz );
    float t = A.y - y, b = A.z * sst( -.006, .052, t ) * ( 1. - .25 * sst( .18, .62, t ) ), y0 = y - .60,
        w = A.x - ( y0 > 0. ? .55 * y0 * y0 + .9 * y0 * y0 * y0 : .16 * y0 * y0 ) + b, x9 = x / .9;
    float d = smx( ( x - w ) * .96, ( y - ( A.w + B.x * bmp( ( x - .70 ) / .27 ) - .030 * x9 * x9 * x9 * x9 + .012
        * bmp( x / .42 ) * sst( -.4, -1.4, z ) ) ) * .98, .085 );
    if ( z < -.6 ) {
      float e = length( vec2( y - .346, z + 1.36 ) ) - .449, o = x - ( A.x + A.z + .013 );
      d = smn( d, smx( smx( e, o, .070 ), .66 - x + .35 * max( 0., .80 - y ), .10 ), .080 );
    }
    float q = x / .95, q2 = q * q, q6 = q2 * q2 * q2, dy = .525 - y;
    d = smx( d, ( -2.275 + .15 * q2 + .24 * q6 + ( dy > 0. ? .62 * dy * dy / ( .16 + dy ) : 1.6 * dy * dy ) - z ) * .95,
        .060 );
    d = smx( d, z - ( 2.165 - .05 * q2 - .10 * q6 + .10 * ( y - .75 ) ), .036 );
    d = smx( d, .105 + .150 * sst( 1.74, 2.06, z ) - y, .030 );
    if ( z > -.95 && y > .5 ) {
      float zz = z - bendZ( z ) * x * x, h = y - .86, x2 = x * x, rf = r0_ + r1_ * ( zz - rz ),
          c = smx( ( x - ( B.z - ( h > 0. ? .40 * h + .55 * h * h : -.9 * h ) ) ) * .92,
          ( y - rf + .10 * x2 + .10 * x2 * x2 ) * .88, .095 );
      c = smx( c, -.75 - z, .05 );
      c = max( c, max( .58 - y, z - 2.03 ) );
      if ( z > -.4 && x < .12 && y > .85 ) c -= B.w * sst( -.1, .25, z ) * bmp( x / .085 );
      if ( abs( z - .35 ) < .6 && x < .25 && y > 1. ) c =
          smn( c, smx( smx( x - .105 + .03 * sst( .1, .6, z ),
          y - B.y - .030 * bmp( ( z - .13 ) / .62 ) + .045 * sst( .45, .92, z ), .030 ), .085 - z, .012 ), .030 );
      d = smn( d, c, .045 );
    }
    return d;
  }
  /** p: point on the car, moved onto the true surface; returns the true normal. */ vec3 skinAt( inout vec3 p ) {
    float s = p.x < 0. ? -1. : 1.;
    vec3 q = vec3( abs( p.x ), p.yz );
    curvesAt( q );
    const float e = .0012;
    const vec3 a = vec3( 1., -1., -1. ), b = vec3( -1., -1., 1. ), c = vec3( -1., 1., -1. ), k = vec3( 1. );
    float u = skinD( q + a * e ), v = skinD( q + b * e ), w = skinD( q + c * e ), t = skinD( q + k * e );
    vec3 g = ( a * u + b * v + c * w + k * t ) / ( 4. * e );
    float l = max( dot( g, g ), .04 );
    q -= g * ( clamp( ( u + v + w + t ) * .25, -.004, .004 ) / l );
    p = vec3( q.x * s, q.yz );
    return normalize( vec3( g.x * s, g.yz ) );
  }
`;

// Livery: ink turning to marigold, the border combed into leheriya waves. A function of position, so it stays razor
// sharp at any distance. vertex colour: r = occlusion, g = finish (1 livery, 0 gloss black, .5 plain marigold), b = 1
// satin ink-green
const PAINT = /* glsl */ `
  uniform sampler2D uGap, uAtl;
  float gapSide( vec2 p ) {
    return textureLod( uGap, vec2( ( p.x + 2.35 ) / 4.6, min( ( p.y - .05 ) * .434783, .5252 ) ), 0. ).r * .030;
  }
  float gapTop( vec2 p ) {
    return textureLod( uGap, vec2( ( p.y + 2.35 ) / 4.6, .52734 + max( abs( p.x ) * .434783, .0005 ) ), 0. ).r * .030;
  }
  // The field the stripes follow. Width is flattened out over the flanks so the step of the bolt-on arches cannot bend
  // a stripe.
  float lehT( vec3 p ) {
    float ax = sqrt( p.x * p.x + .012 ), k = .80 - ax;
    ax = .80 - .5 * ( k + sqrt( k * k + .006 ) );
    float q = p.z * 5.6 + ax * 5.2 + p.y * 1.1, w = sin( q + .55 * sin( q ) ) * .036 + sin( q * .43 + 1.7 ) * .026
        + sin( q * 2.17 + ax * 3. ) * .006;
    return p.z * .300 + p.y * .740 + ax * .045 + w;
  }
  // clear ground kept around the race number and the tree: every stripe tapers to a point before it gets there
  float clearing( vec3 p ) {
    vec2 a = p.zy - vec2( .085, .655 ), b = p.zy - vec2( -.285, .655 );
    return abs( p.x ) < .6 || p.y > .93 ? 1. : smoothstep( .015, .17, min( length( a ) - .185, length( b ) - .125 ) );
  }
  // height for the stripes: they pass straight over spine, scoop and wing crowns instead of being thrown sideways by
  // every rise
  vec3 flowed( vec3 p ) {
    float x2 = p.x * p.x, zz = p.z - bendZ( p.z ) * x2;
    vec4 a, b;
    curve( zz, 2, a, b );
    vec4 c, d;
    curve( p.z, 0, c, d );
    float cap = smx( a.y - .10 * x2 - .10 * x2 * x2, c.w + .02, .16 ) - .05;
    return vec3( p.x, smn( p.y, cap, .07 ), p.z );
  }
  vec3 livery( vec3 p ) {
    float t = lehT( p ) - .600, f = max( fwidth( t ), 1e-5 ) * .75, tw = clearing( p ),
        e = sin( p.z * 3.1 + 1. ) * .005;
    vec3 ink = ${rgb(INK)}, mar = ${rgb(MARI)}, iv = ${rgb(IVORY)}, deep = ${rgb(0xb85c05)}, c = mix( ink, mar, smoothstep( -f, f, t ) );
    #define L_( a, w, k ) { float w_ = ( w ) * tw * ( .74 + .42 * sin( p.z * 2.3 + a * 41. ) ); c = mix( c, k, smoothstep( f, -f, abs( t - ( a ) ) - w_ ) * smoothstep( .02, .10, tw ) * min( 1., w_ / f + .15 ) ); }
    // over the tail the last waves follow the edge of the bumper
    L_( -.020 + e, .0036, iv );
    L_( -.062, .0190, mar );
    L_( -.104 + e, .0046, iv );
    L_( -.143 - e, .0110, mar );
    L_( -.182 + e, .0028, iv );
    L_( -.222, .0064, mar );
    L_( -.268 - e, .0042, iv );
    L_( -.315, .0030, mar );
    L_( -.385 + e, .0021, mar );
    L_( .048 - e, .0165, ink );
    L_( .092 + e, .0040, iv );
    L_( .133, .0082, ink );
    L_( .176 - e, .0030, iv );
    L_( .214, .0040, ink );
    L_( .262 + e, .0026, deep );
    L_( .330 - e, .0026, iv );
    L_( .452 + e, .0050, iv );
    L_( .474 + e, .0036, ink );
    L_( .560 - e, .0024, iv );
    {
      float d = p.y - .5 - .020 * cos( p.x * 7.6 ) + 1.5
          * pow( max( 0., 2.09 - .12 * pow( abs( p.x ), 6. ) - p.z ), 1.25 ), g = fwidth( d ) * .75 + 1e-5,
          k = smoothstep( 1.62, 1.95, p.z ) * step( p.y, .80 );
      if ( k > 0. ) {
        float o = .010 * sin( p.x * 5.2 + 1.1 );
        #define T_( a, w, h ) c = mix( c, h, smoothstep( g, -g, abs( d - ( a ) ) - ( w ) * k ) * min( 1., ( w ) * k / g ) );
        T_( .0165, .0045, iv ) T_( .046 + o * .5, .0110, ink ) T_( .078 + o, .0030, iv ) T_( .104 + o * 1.6, .0050,
            ink )
      }
    }
    return c;
  }
  vec3 decals( vec3 c, vec3 p ) {
    float s = sign( p.x );
    vec2 gx = vec2( -s * dFdx( p.z ), dFdx( p.y ) ), gy = vec2( -s * dFdy( p.z ), dFdy( p.y ) );
    vec3 ink = ${rgb(INK)}, iv = ${rgb(IVORY)}, mar = ${rgb(MARI)};
    vec2 q = vec2( -( p.z - .085 ) * s, p.y - .655 );
    float r = length( q ), f = fwidth( r );
    c = mix( c, ink, 1. - smoothstep( -f, f, r - .1725 ) );
    c = mix( c, iv, 1. - smoothstep( -f, f, r - .1665 ) );
    if ( r < .16 ) c = mix( c, ink, textureGrad( uAtl, vec2( .125, .75 ) + q / .32 * vec2( .25, .5 ),
        gx / .32 * vec2( .25, .5 ), gy / .32 * vec2( .25, .5 ) ).b );
    q = vec2( -( p.z + .285 ) * s, p.y - .655 );
    if ( max( abs( q.x ), abs( q.y ) ) < .125 ) {
      vec4 k = textureGrad( uAtl, vec2( .375, .75 ) + q / .25 * vec2( .25, .5 ), gx / .25 * vec2( .25, .5 ),
          gy / .25 * vec2( .25, .5 ) );
      c = mix( c, ink, k.b );
      c = mix( c, iv, k.r );
      c = mix( c, mar, k.g );
    }
    return c;
  }
`;
// sun that only grazes a panel fades out before the shadow map's own texels can show up as stripes
const SUN = [
  '#include <lights_fragment_begin>',
  THREE.ShaderChunk.lights_fragment_begin.replace(
    '? sunShadow(',
    '? smoothstep( .07, .42, dot( geometryNormal, directLight.direction ) ) * sunShadow(',
  ),
];
function materials(atl, uTail, uPlate, uHead, uSpin) {
  const G = { uTail, uPlate, uHead, uGlow: U.uGlow };
  const paint = phys(
    { vertexColors: true, roughness: 0.46, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.028 },
    {
      key: 'aandhiPaint',
      uniforms: { ...G, uGap: { value: GAPS }, uAtl: { value: atl }, uLut: { value: LUT } },
      vert: VV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform mat3 normalMatrix;\n' + ENV + SKIN + PAINT,
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            vec3 on_ = normalize( vON ), oP_ = vOP;
            float st_ = step( 1.5, vColor.b ), tr_ = smoothstep( .35, .95, vColor.b - 2. * st_ );
            if ( tr_ > 0. ) {
              vec3 q_ = vOP, n_ = skinAt( q_ );
              on_ = normalize( mix( on_, n_, tr_ ) );
              oP_ = mix( vOP, q_, tr_ );
            }
            ao_ = vColor.r;
            float liv_ = smoothstep( .75, .95, vColor.g ), pl_ = smoothstep( .25, .45, vColor.g ), film_ = 0., gp_ = 1.;
            vec3 roll_ = vec3( 0. );
            vec3 lv_ = livery( flowed( oP_ ) ), dl_ = decals( lv_, vOP );
            vec3 pc_ = liv_ > 0. ? ( vON.x * sign( vOP.x ) > .55 && vOP.y < .95 ? dl_ : lv_ ) : ${rgb(MARI)};
            diffuseColor.rgb = mix( vec3( .0045 ), pc_, pl_ );
            diffuseColor.rgb = mix( diffuseColor.rgb, ${rgb(0x1b3330)}, st_ );
            float ds_ = gapSide( oP_.zy ), dt_ = gapTop( oP_.xz ),
                up_ = step( .78, oP_.y ) * step( abs( oP_.z - .04 ), .80 ),
                ws_ = smoothstep( mix( .42, .06, up_ ), mix( .55, .12, up_ ), abs( on_.x ) ) * liv_,
                wt_ = smoothstep( .50, .62, on_.y ) * liv_ * step( vOP.z, 1.93 ),
                d_ = min( mix( .03, ds_, ws_ ), mix( .03, dt_, wt_ ) ),
                pw_ = fwidth( vOP.x ) + fwidth( vOP.y ) + fwidth( vOP.z );
            pw_ = clamp( pw_ * .5, 2e-4, .02 );
            gp_ = smoothstep( .0023 - pw_ * .6, .0023 + pw_ * .6, d_ );
            gp_ = mix( gp_, 1., smoothstep( .004, .02, pw_ ) * .55 );
            {
              float h_ = .0052;
              vec3 gs_ = vec3( 0., gapSide( oP_.zy + vec2( 0., h_ ) ) - gapSide( oP_.zy - vec2( 0., h_ ) ),
                  gapSide( oP_.zy + vec2( h_, 0. ) ) - gapSide( oP_.zy - vec2( h_, 0. ) ) ),
                  gt_ = vec3( gapTop( oP_.xz + vec2( h_, 0. ) ) - gapTop( oP_.xz - vec2( h_, 0. ) ), 0.,
                  gapTop( oP_.xz + vec2( 0., h_ ) ) - gapTop( oP_.xz - vec2( 0., h_ ) ) );
              roll_ = -( ds_ < dt_ || wt_ < .5 ? gs_ * ws_ : gt_ * wt_ ) / ( 2. * h_ ) * smoothstep( .0078, .0034, d_ )
                  * smoothstep( .0016, .0030, d_ ) * .55 * smoothstep( .0045, .0012, pw_ );
            }
            ao_ *= mix( .12, 1., gp_ ) * mix( .72, 1., smoothstep( .0, .012, d_ ) );
            diffuseColor.rgb *= mix( .06, 1., gp_ );
            {
              float n_ = textureLod( uNoise, vOP.zy * 1.7 + vOP.x, 0. ).g;
              film_ = smoothstep( .34, .10, vOP.y + ( n_ - .5 ) * .16 ) * .32 * step( .2, vColor.g );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .23, .17, .11 ), film_ * .42 );
            }
          `,
        ],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float roughnessFactor = mix( .20, roughness, pl_ );
            roughnessFactor = mix( mix( roughnessFactor, .42, st_ ), .85, film_ );
          `,
        ],
        [
          '#include <normal_fragment_begin>',
          /* glsl */ `
            #include <normal_fragment_begin>
            normal = normalize( normalMatrix * on_ );
            nonPerturbedNormal = normal;
          `,
        ],
        [
          '#include <clearcoat_normal_fragment_maps>',
          /* glsl */ `
            {
              vec3 rw_ = roll_;
              vec3 vx_ = dFdx( -vViewPosition ), vy_ = dFdy( -vViewPosition ), ox_ = dFdx( vOP ), oy_ = dFdy( vOP ),
                  vz_ = cross( vx_, vy_ ), oz_ = cross( ox_, oy_ );
              mat3 Mo_ = mat3( ox_, oy_, oz_ ), Mv_ = mat3( vx_, vy_, vz_ );
              if ( dot( rw_, rw_ ) > 1e-8 ) {
                vec3 q_ = Mv_ * ( inverse( Mo_ ) * rw_ );
                clearcoatNormal = normalize( clearcoatNormal + q_ );
                normal = normalize( normal + q_ );
              }
            }
            {
              // flakes sparkle in the sun only, and never where it turns away
              float k_ = smoothstep( .0016, .0003, pw_ ) * pl_
                  * smoothstep( .02, .50, dot( inverseTransformDirection( normal, viewMatrix ), uSunDir ) );
              if ( k_ > 0. ) {
                vec3 c_ = floor( vOP * 1500. ), h_ = fract( sin( vec3( dot( c_, vec3( 127.1, 311.7, 74.7 ) ),
                    dot( c_, vec3( 269.5, 183.3, 246.1 ) ), dot( c_, vec3( 113.5, 271.9, 124.6 ) ) ) ) * 43758.5453 )
                    - .5;
                normal = normalize( normal + h_ * .17 * k_ );
              }
            }
          `,
        ],
        ['#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>'],
        [
          '#include <lights_physical_fragment>',
          /* glsl */ `
            #include <lights_physical_fragment>
            material.clearcoat *= mix( .15, 1., gp_ ) * ( 1. - film_ * .75 ) * ( 1. - st_ * .82 ) * mix( 1., .80, pl_ );
            material.specularColor = mix( material.specularColor, diffuseColor.rgb * .28 + .018, pl_ );
            material.specularF90 = mix( 1., .06, pl_ );
            material.clearcoatF90 = mix( .8, .42, pl_ );
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 e_ = normalize( vON );
              totalEmissiveRadiance += diffuseColor.rgb * tailGlow( vOP, e_ ) + ( diffuseColor.rgb + .035 )
                  * noseGlow( vOP, e_ );
            }
          `,
        ],
        SUN,
        ['#include <lights_fragment_maps>', MAPS],
      ],
    },
  );
  const carbon = phys(
    { vertexColors: true, roughness: 0.42, metalness: 0, clearcoat: 0.55, clearcoatRoughness: 0.14 },
    {
      key: 'aandhiCarbon',
      uniforms: G,
      vert: VV,
      frag: [
        ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + ENV],
        [
          '#include <color_fragment>',
          /* glsl */ `
            ao_ = vColor.r;
            float wv_ = 0.;
            {
              float db_ = smoothstep( 1.62, 2.05, vOP.z ) * step( vOP.y, .46 );
              ao_ = max( ao_, db_ * ( .16 + .34 * smoothstep( 1.75, 2.2, vOP.z ) ) );
              vec3 a_ = abs( vON );
              vec2 u_ = ( a_.y > max( a_.x, a_.z ) ? vOP.xz : a_.x > a_.z ? vOP.zy : vOP.xy ) * 210.;
              float fw_ = max( fwidth( u_.x ), fwidth( u_.y ) );
              vec2 c_ = floor( u_ ), f_ = fract( u_ ) - .5;
              float o_ = step( 2., mod( c_.x + c_.y, 4. ) );
              float t_ = o_ > .5 ? 1. - 2.4 * f_.x * f_.x : 1. - 2.4 * f_.y * f_.y;
              wv_ = mix( mix( .30, 1., o_ ) * t_, .62, smoothstep( .35, 1.1, fw_ ) );
              diffuseColor.rgb = vec3( .0155, .0165, .0175 ) * ( .35 + 1.9 * wv_ )
                  * mix( 1., 4.6, smoothstep( 1.75, 2.1, vOP.z ) * step( vOP.y, .46 ) );
            }
          `,
        ],
        [
          '#include <lights_physical_fragment>',
          /* glsl */ `
            #include <lights_physical_fragment>
            material.specularColor = vec3( .02 + .11 * wv_ ) * mix( 1., .16, vColor.g );
            material.specularF90 = mix( 1., .10, vColor.g );
            material.clearcoat *= 1. - .94 * vColor.g;
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 e_ = normalize( vON );
              totalEmissiveRadiance += diffuseColor.rgb * tailGlow( vOP, e_ ) + ( diffuseColor.rgb + .035 )
                  * noseGlow( vOP, e_ );
            }
          `,
        ],
        SUN,
        ['#include <lights_fragment_maps>', MAPS],
      ],
    },
  );
  const dark = std({ vertexColors: true, roughness: 0.72, metalness: 0 }, { key: 'aandhiDark' });
  const glass = phys(
    { color: 0x05090a, roughness: 0.02, metalness: 0, ior: 1.62, transparent: true, opacity: 0.44, depthWrite: false },
    {
      key: 'aandhiGlass',
      uniforms: { ...G, uLut: { value: LUT } },
      vert: [
        ['#include <common>', '#include <common>\nattribute vec3 color; varying vec3 vOP, vON; varying float vFr;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal; vFr = color.b;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform mat3 normalMatrix; varying float vFr;\n' + ENV + SKIN,
        ],
        [
          '#include <normal_fragment_begin>',
          /* glsl */ `
            #include <normal_fragment_begin>
            if ( vFr > .5 ) {
              vec3 q_ = vOP;
              normal = normalize( normalMatrix * skinAt( q_ ) );
            }
          `,
        ],
        ['#include <lights_fragment_maps>', MAPS],
        ['#include <premultiplied_alpha_fragment>', ''],
      ],
    },
  );
  glass.premultipliedAlpha = true;
  const metals = (o) =>
    std(
      { vertexColors: true, metalness: 1, roughness: 0.3, ...o },
      {
        key: 'aandhiMetal',
        uniforms: G,
        vert: VV,
        frag: [
          ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\n' + ENV],
          [
            '#include <color_fragment>',
            '#include <color_fragment>\nao_ = clamp( max( vColor.r, max( vColor.g, vColor.b ) ) * 9., 0., 1. );',
          ],
          [
            '#include <roughnessmap_fragment>',
            /* glsl */ `
              float roughnessFactor = mix( mix( .46, .27, step( vOP.z, -1.95 ) ), .12,
                  smoothstep( .45, .72, vColor.b ) );
            `,
          ],
          [
            '#include <emissivemap_fragment>',
            'totalEmissiveRadiance += ( diffuseColor.rgb + .02 ) * noseGlow( vOP, normalize( vON ) ) * 2.2;',
          ],
          ['#include <lights_fragment_maps>', MAPS],
        ],
      },
    );
  const metal = metals();
  const rim = metals({ alphaHash: true });
  const haze = metals({ transparent: true, depthWrite: false });
  const decal = std(
    {
      transparent: true,
      depthWrite: false,
      roughness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexColors: true,
    },
    {
      key: 'aandhiDecal',
      uniforms: { ...G, uAtl: { value: atl } },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec2 vA;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvA = color.rg;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec2 vA;
            uniform sampler2D uAtl;
            uniform float uPlate, uGlow;
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          'if ( vA.y < .25 ) totalEmissiveRadiance += diffuseColor.rgb * uPlate * uGlow * .040;',
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            {
              vec4 k_ = texture2D( uAtl, vA );
              float s_ = max( k_.r + k_.g + k_.b, 1e-3 );
              diffuseColor = vec4( ( k_.r * ${rgb(IVORY)} + k_.g * ${rgb(MARI)} + k_.b * ${rgb(0x0a0b0b)} ) / s_, clamp( s_, 0., 1. ) );
            }
          `,
        ],
      ],
    },
  );
  // wheels
  const tyre = std(
    { vertexColors: true, roughness: 0.86 },
    {
      key: 'aandhiTyre',
      uniforms: { uAtl: { value: atl }, uSpin },
      vert: VV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vOP, vON;
            uniform sampler2D uAtl;
            uniform float uSpin;
          `,
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            {
              float r_ = length( vOP.yz ), a_ = atan( vOP.z, vOP.y ) * .3183099;
              diffuseColor.rgb = vec3( .0125, .0123, .012 );
              if ( vOP.x < 0. && r_ > .272 && r_ < .316 ) {
                float mean_ = smoothstep( .0165, .0120, abs( r_ - .294 ) ) * .115, sharp_ = 0.;
                float w_ = a_ * 2.1;
                w_ = w_ - 2. * floor( ( w_ + 1. ) * .5 );
                vec2 q_ = vec2( ( abs( a_ ) < .5 ? a_ : a_ - sign( a_ ) ) * PI * .294 / .36, ( r_ - .294 ) / .045 );
                if ( abs( q_.x ) < .5 && abs( q_.y ) < .5 ) sharp_ =
                    textureLod( uAtl, vec2( .75 + q_.x * .5, .9375 + q_.y * .125 ),
                    max( log2( fwidth( r_ ) / .045 * 128. ), 0. ) ).r * step( abs( q_.y ), .46 );
                diffuseColor.rgb = mix( diffuseColor.rgb, ${rgb(IVORY)} * .8, mix( sharp_, mean_, uSpin ) );
              }
              // the tread: grey with road dust, four grooves round it and slanted cuts in the shoulders
              float g_ = smoothstep( .322, .337, r_ ), x_ = abs( vOP.x ), px_ = fwidth( vOP.x ) + 1e-5;
              vec2 n_ = textureLod( uNoise, vec2( a_ * 3., vOP.x * 3. ), 0. ).rg;
              vec3 rub_ = mix( vec3( .098, .094, .088 ), vec3( .185, .165, .136 ),
                  clamp( smoothstep( .080, .150, x_ ) * .75 + n_.r * .5 - .1, 0., 1. ) ) * ( .82 + .36 * n_.g );
              float gr_ = min( abs( x_ - .026 ) - .0050, abs( x_ - .080 ) - .0060 ),
                  k_ = abs( fract( a_ * 30. + vOP.x * 9. * sign( vOP.x ) ) - .5 ) * .0356 - .0028,
                  ka_ = fwidth( a_ ) * 1.2;
              ka_ = ka_ > .3 ? 1e-4 : ka_ + 1e-4;
              float cut_ = 1. - smoothstep( -px_, px_, gr_ );
              float sl_ = ( 1. - smoothstep( -ka_, ka_, k_ ) ) * smoothstep( .092, .098, x_ );
              cut_ = max( cut_, mix( sl_, .16 * smoothstep( .092, .098, x_ ), uSpin ) );
              diffuseColor.rgb = mix( diffuseColor.rgb, rub_ * ( 1. - .86 * cut_ ), g_ );
            }
          `,
        ],
      ],
    },
  );
  const disc = std(
    { vertexColors: true, metalness: 1, roughness: 0.34 },
    {
      key: 'aandhiDisc',
      uniforms: { uSpin },
      vert: VV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nvarying vec3 vOP, vON; uniform float uSpin;',
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            diffuseColor.rgb *= vColor;
            {
              float r_ = length( vOP.yz ), a_ = atan( vOP.z, vOP.y ) / 6.2831853;
              if ( abs( vON.x ) > .7 && r_ > .118 ) {
                float n_ = 0.;
                for ( int i = 0; i < 4; i++ ) {
                  float R_ = .132 + float( i ) * .0185, k_ = fract( a_ * 30. + float( i ) * .37 ) - .5;
                  float d_ = length( vec2( k_ * 6.2831853 / 30. * R_, r_ - R_ ) ), w_ = fwidth( d_ );
                  n_ = max( n_, mix( 1. - smoothstep( .0036 - w_, .0036 + w_, d_ ),
                      .20 * smoothstep( .0042, .0010, abs( r_ - R_ ) ), uSpin ) );
                }
                diffuseColor.rgb *= mix( .9 + .16 * sin( r_ * 5200. ) * smoothstep( .0012, .0003, fwidth( r_ ) ), .03,
                    n_ );
              }
            }
          `,
        ],
      ],
    },
  );
  return { paint, carbon, dark, glass, metal, rim, haze, decal, tyre, disc };
}

/**
 * Printed things, as masks: red = ivory, green = marigold, blue = ink. Laid out on a 2048 x 1024 sheet, texture v
 * upwards.
 */
const WORDS = { gap: 0.2 };
const atlas = () =>
  canvasTex(2048, 1024, (c) => {
    const px = (r, g, b) => `rgb(${r * 255},${g * 255},${b * 255})`;
    c.fillStyle = '#000';
    c.fillRect(0, 0, 2048, 1024);
    c.globalCompositeOperation = 'lighter';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    const T = (s, x, y, size, col, w = 900, max) => {
      c.font = `${w} ${size}px ${FONT}`;
      c.fillStyle = col;
      c.fillText(s, x, y, max);
    };
    T('26', 256, 374, 340, px(0, 0, 1));
    {
      const N = [
        [256, 80],
        [130, 236],
        [382, 236],
        [60, 400],
        [200, 400],
        [382, 400],
      ];
      const E = [
        [0, 1],
        [0, 2],
        [1, 3],
        [1, 4],
        [2, 5],
      ];
      c.lineWidth = 26;
      c.strokeStyle = px(1, 0, 0);
      for (const [a, b] of E) {
        c.beginPath();
        c.moveTo(512 + N[a][0], N[a][1]);
        c.lineTo(512 + N[b][0], N[b][1]);
        c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
      N.forEach((n, i) => {
        c.fillStyle = px(1, 0, 0);
        c.beginPath();
        c.arc(512 + n[0], n[1], 62, 0, 7);
        c.fill();
        c.fillStyle = i < 4 && i !== 2 ? px(0, 1, 0) : px(0, 0, 1);
        c.beginPath();
        c.arc(512 + n[0], n[1], 40, 0, 7);
        c.fill();
      });
      c.globalCompositeOperation = 'lighter';
    }
    c.letterSpacing = '26px';
    T('AANDHI', 1549, 104, 116, px(1, 0, 0));
    c.letterSpacing = '60px';
    T('UDAY', 1566, 298, 190, px(1, 0, 0));
    c.letterSpacing = '14px';
    c.wordSpacing = '34px';
    c.letterSpacing = '9px';
    {
      c.wordSpacing = '0px';
      c.font = `900 236px ${FONT}`;
      const G = 104;
      const w = ['GO', 'DEEP', 'FIRST'].map((q) => c.measureText(q).width - 9);
      const icon = 150;
      const k = Math.min(1, 2030 / (w[1] + 2 * G + 2 * Math.max(w[2], w[0] + icon + 78)));
      WORDS.gap = (((w[1] + G) / 2) * k) / 2048;
      c.save();
      c.translate(1024, 0);
      c.scale(k, 1);
      c.textAlign = 'left';
      c.fillStyle = px(1, 0, 0);
      c.fillText('DEEP', -w[1] / 2, 722);
      c.fillText('FIRST', w[1] / 2 + G, 722);
      c.fillText('GO', -w[1] / 2 - G - w[0], 722);
      const x0 = -w[1] / 2 - G - w[0] - 78 - icon;
      const N = [
        [85, 0],
        [35, 74],
        [135, 74],
        [0, 150],
        [70, 150],
        [135, 150],
      ];
      const E = [
        [0, 1],
        [0, 2],
        [1, 3],
        [1, 4],
        [2, 5],
      ];
      const at = (n) => [x0 + n[0], 576 + n[1] * 0.8];
      c.lineWidth = 10;
      c.strokeStyle = px(1, 0, 0);
      for (const [a, b] of E) {
        c.beginPath();
        c.moveTo(...at(N[a]));
        c.lineTo(...at(N[b]));
        c.stroke();
      }
      c.globalCompositeOperation = 'source-over';
      N.forEach((n, i) => {
        const [x, y] = at(n);
        c.fillStyle = i < 4 && i !== 2 ? px(0, 1, 0) : px(1, 0, 0);
        c.beginPath();
        c.arc(x, y, 20, 0, 7);
        c.fill();
      });
      c.globalCompositeOperation = 'lighter';
      c.restore();
      c.textAlign = 'center';
    }
    c.letterSpacing = '4px';
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = px(0, 0, 1);
    c.beginPath();
    c.roundRect(4, 772, 1016, 216, 22);
    c.fill();
    c.fillStyle = px(1, 0, 0);
    c.beginPath();
    c.roundRect(14, 782, 996, 196, 16);
    c.fill();
    T('RJ20 UG 2026', 514, 934, 158, px(0, 0, 1), 800, 950);
  });
const AT = {
  uday: [1024, 128, 1024, 192],
  wing: [0, 512, 2048, 244],
  plate: [0, 768, 1024, 224],
  name: [1024, 0, 1024, 128],
};
/**
 * Curved printed patch: grid of [x, y, z, nx, ny, nz], rows top to bottom, columns left to right as read. Atlas uv
 * travels in the vertex colour.
 */
function print(b, nu, nv, P, [ax, ay, aw, ah]) {
  const g = new THREE.BufferGeometry();
  const p = [];
  const n = [];
  const c = [];
  const I = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const q = P(i / nu, j / nv);
      p.push(q[0], q[1], q[2]);
      n.push(q[3], q[4], q[5]);
      c.push([(ax + (aw * i) / nu) / 2048, 1 - (ay + (ah * j) / nv) / 1024, 0]);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const d = a + nu + 1;
      I.push(a, d, a + 1, a + 1, d, d + 1);
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setIndex(I);
  b.add('decal', g, [0, 0, 0], (x, y, z, i) => c[i]);
}
const quad = (b, x, y, z, w, h, ry, tilt, uv) => {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  print(
    b,
    1,
    1,
    (u, v) => {
      const lx = (u - 0.5) * w;
      const ly = (0.5 - v) * h;
      return [x + c * lx + s * ly * st, y + ly * ct, z - s * lx + c * ly * st * 1, s * ct, -st, c * ct];
    },
    uv,
  );
};

// ------------------------------------------------------------------ small shapes

const plan = (x) => {
  const q = x / 0.95;
  return -2.275 + 0.15 * q * q + 0.24 * q ** 6;
}; // the nose seen from above
const front = (x, y) => plan(x) + (y < NY ? (0.62 * (NY - y) ** 2) / (0.16 + NY - y) : 1.6 * (NY - y) ** 2);
/** A bar of rectangular section swept along x following z(x), y(x). */
function sweep(x0, x1, n, h, d, zf, yf) {
  const P = [];
  const N = [];
  const I = [];
  for (let i = 0; i <= n; i++) {
    const x = lerp(x0, x1, i / n);
    const z = zf(x);
    const y = yf(x);
    const e = 0.002;
    const s = (zf(x + e) - zf(x - e)) / (2 * e);
    const l = Math.hypot(1, s);
    const nx = s / l;
    const nz = -1 / l;
    for (const [dy, dd, a, k] of [
      [h / 2, 0, 0, 1],
      [-h / 2, 0, 0, 1],
      [h / 2, 0, 1, 0],
      [h / 2, d, 1, 0],
      [-h / 2, 0, -1, 0],
      [-h / 2, d, -1, 0],
    ]) {
      P.push(x - nx * dd, y + dy, z - nz * dd);
      N.push(nx * k, a, nz * k);
    }
  }
  for (let i = 0; i < n; i++) {
    const a = i * 6;
    const b = a + 6;
    I.push(
      a,
      b,
      a + 1,
      b,
      b + 1,
      a + 1,
      a + 3,
      b + 3,
      a + 2,
      b + 3,
      b + 2,
      a + 2,
      a + 4,
      b + 4,
      a + 5,
      b + 4,
      b + 5,
      a + 5,
    );
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
/** Outline of the mouth (negative inside), the same curve the bodywork is cut with. */
const smx = (a, b, k) => {
  const d = Math.abs(a - b);
  return Math.max(a, b) + (d < k ? (((k - d) / k) ** 3 * k) / 6 : 0);
};
const st5 = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const mTop = (x) => 0.416 - 0.055 * st5(0.45, 0.86, Math.abs(x));
const mBot = (x) => 0.165 + 0.02 * st5(0.4, 0.9, Math.abs(x));
const mouth = (x, y) => smx(smx(y - mTop(x), mBot(x) - y, 0.03), (Math.abs(x) - 0.8 + 0.3 * (y - 0.15)) * 0.95, 0.05);
/** Pointed arch, counter-clockwise from the lower left corner; w = half width, y0 foot, ys springing line, yt tip. */
const pointed = (w, y0, ys, yt, n = 4, foot = []) => {
  const o = [[-w, y0], ...foot.map((k) => [w * k, y0]), [w, y0], [w, ys]];
  const c = [];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    c.push([w * (1 - t ** 1.75), lerp(ys, yt, t)]);
  }
  return [
    ...o,
    ...c,
    ...c
      .slice(0, -1)
      .reverse()
      .map(([x, y]) => [-x, y]),
    [-w, ys],
  ];
};
/**
 * Jaali: three rows of pointed arches. Vertex colour tells face (1), bevel (1.25), side wall (.22) and sill (.05)
 * apart.
 */
function jaali() {
  const P = [];
  const N = [];
  const C = [];
  const I = [];
  const NC = 21;
  const NR = 3;
  const m = 0.017;
  const BACK = 0.022;
  const at = (u, v) => {
    let x = u * 0.76;
    let y = 0;
    for (let k = 0; k < 3; k++) {
      y = lerp(mBot(x) + m, mTop(x) - m, v);
      x = u * (0.8 - 0.3 * (y - 0.15) - m);
    }
    return [x, y];
  };
  const vert = (x, y, d, nr, c) => {
    const e = 0.003;
    const sx = (front(x + e, y) - front(x - e, y)) / (2 * e);
    const sy = (front(x, y + e) - front(x, y - e)) / (2 * e);
    const l = Math.hypot(sx, sy, 1);
    const f = [sx / l, sy / l, -1 / l];
    const q = [nr[0] + f[0] * nr[2], nr[1] + f[1] * nr[2], f[2] * nr[2]];
    const k = Math.hypot(...q) || 1;
    P.push(x - f[0] * d, y - f[1] * d, front(x, y) + BACK - f[2] * d);
    N.push(q[0] / k, q[1] / k, q[2] / k);
    C.push(c);
    return C.length - 1;
  };
  const A = pointed(0.372, -0.385, -0.06, 0.415, 4, [-0.46, 0, 0.46]);
  const n = A.length;
  const half = [
    [0.5, 0.18],
    [0.5, 0.5],
    [0.27, 0.5],
  ];
  const rim = [
    [-0.5, -0.5],
    [-0.23, -0.5],
    [0, -0.5],
    [0.23, -0.5],
    [0.5, -0.5],
    [0.5, -0.02],
    ...half,
    [0, 0.5],
    ...half
      .slice()
      .reverse()
      .map(([x, y]) => [-x, y]),
    [-0.5, -0.02],
  ];
  for (let r = 0; r < NR; r++)
    for (let c = -1; c < NC; c++) {
      const off = r % 2 ? 0.5 : 0;
      const uv = (q) => [clamp(((c + 0.5 + off + q[0]) / NC) * 2 - 1, -1, 1), (r + 0.5 + q[1]) / NR];
      if (c < 0 && !off) continue;
      const O = A.map((q) => at(...uv(q)));
      const whole = O.every(([x, y]) => mouth(x, y) < -0.0145) && c + off >= 0 && c + off <= NC - 1;
      const E = rim.map((q) => at(...uv(q)));
      const F = [0, 0, 1];
      const mid = at(...uv([0, 0]));
      if (!whole) {
        const o = vert(...mid, 0, F, 1);
        const ids = E.map((q) => vert(...q, 0, F, 1));
        for (let i = 0; i < n; i++) I.push(o, ids[(i + 1) % n], ids[i]);
        continue;
      }
      const cx = O.reduce((a, q) => a + q[0], 0) / n;
      const cy = O.reduce((a, q) => a + q[1], 0) / n;
      const D = O.map((q, i) => {
        const a = O[(i + 1) % n];
        const b = O[(i + n - 1) % n];
        const ex = a[0] - b[0];
        const ey = a[1] - b[1];
        const l = Math.hypot(ex, ey) || 1;
        return [-ey / l, ex / l];
      });
      const shr = (q, k) => [cx + (q[0] - cx) * k, cy + (q[1] - cy) * k];
      const a = E.map((q) => vert(...q, 0, F, 1));
      const b = O.map((q) => vert(...q, 0, F, 1));
      const b2 = O.map((q, i) => vert(...q, 0, [D[i][0] * 0.6, D[i][1] * 0.6, 0.8], 1.25));
      const d = O.map((q, i) => vert(...shr(q, 0.93), 0.0028, [D[i][0] * 0.75, D[i][1] * 0.75, 0.6], 1.1));
      const d2 = O.map((q, i) => vert(...shr(q, 0.93), 0.0028, [D[i][0], D[i][1], 0], i < 5 ? 0.05 : 0.22));
      const e = O.map((q, i) => vert(...shr(q, 0.9), 0.03, [D[i][0], D[i][1], 0], 0.02));
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        for (const [u, v] of [
          [a, b],
          [b2, d],
          [d2, e],
        ])
          I.push(u[i], v[j], u[j], u[i], v[i], v[j]);
      }
    }
  {
    const M = 132;
    const ring = [
      [-0.004, 0.006, -0.5, 0.8],
      [-0.0055, -0.0045, 0, 1],
      [-0.015, -0.0045, 0, 1],
      [-0.027, 0.006, 0.7, 0.6],
    ];
    const o = [];
    for (let i = 0; i < M; i++) {
      const a = (i / M) * 6.2831853;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (const [lv, d, s, z] of ring) {
        let lo = 0;
        let hi = 1;
        for (let k = 0; k < 24; k++) {
          const t = (lo + hi) / 2;
          if (mouth(ca * t, 0.285 + sa * t) < lv) lo = t;
          else hi = t;
        }
        o.push(vert(ca * lo, 0.285 + sa * lo, d, [-ca * s, -sa * s, z], 1.15));
      }
    }
    for (let i = 0; i < M; i++)
      for (let k = 0; k < 3; k++) {
        const a = i * 4 + k;
        const b = ((i + 1) % M) * 4 + k;
        I.push(o[a], o[a + 1], o[b], o[b], o[a + 1], o[b + 1]);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  g.userData.c = C;
  return g;
}
// inverted wing section, chord 1, leading edge at 0
const FOIL = (() => {
  const o = [];
  const th = (t) => 0.6 * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
  const cam = (t) => -0.075 * 4 * t * (1 - t) * (1 - 0.35 * t);
  return { top: (t) => cam(t) + th(t), bot: (t) => cam(t) - th(t) };
})();

function wheel(kit, M) {
  const g = new THREE.Group();
  const w = 0.3;
  const t = new Builder(kit);
  const m = new Builder(kit);
  const d = new Builder(kit);
  // turned about y, then laid on its side: +y becomes -x, the outer face
  for (const b of [t, m, d]) b.push(0, 0, 0, 0, 0, Math.PI / 2);
  t.add(
    'tyre',
    turn(
      [
        [0.25, -0.128],
        [0.262, -0.147],
        [0.29, -0.153],
        [0.316, -0.149],
        [0.331, -0.137],
        [0.3385, -0.118],
        [0.34, -0.06],
        [0.34, 0.06],
        [0.3385, 0.118],
        [0.331, 0.137],
        [0.316, 0.149],
        [0.29, 0.153],
        [0.262, 0.147],
        [0.2505, 0.128],
      ],
      64,
      { crease: 60 },
    ),
  );
  // barrel, polished lip, five split petals round a centre lock
  const br = 0xc0925a;
  const dk = 0x3c2c1c;
  m.add(
    'metal',
    turn(
      [
        [0.247, -0.13],
        [0.236, -0.12],
        [0.224, -0.05],
        [0.222, 0.05],
        [0.226, 0.088],
      ].reverse(),
      48,
    ),
    [0, 0, 0],
    dk,
  );
  m.add(
    'metal',
    turn(
      [
        [0.222, 0.08],
        [0.2255, 0.092],
        [0.233, 0.112],
        [0.238, 0.13],
        [0.2425, 0.1395],
        [0.249, 0.1425],
        [0.2535, 0.138],
        [0.2545, 0.13],
      ].reverse(),
      80,
      { crease: 50 },
    ),
    [0, 0, 0],
    0xf0eeea,
  );
  const G = petals();
  m.add('rim', G, [0, 0, 0], (x, y, z) => {
    const r = Math.hypot(x, z);
    return r > 0.2135 ? lin(0xb58a56) : lin(y < 0.05 ? dk : br);
  });
  m.add(
    'metal',
    turn(
      [
        [0.046, 0.07],
        [0.046, 0.098],
        [0.04, 0.103],
        [0.033, 0.103],
        [0.031, 0.11],
        [0.018, 0.112],
        [0.0, 0.112],
      ],
      24,
    ),
    [0, 0, 0],
    0xd87c0a,
  );
  for (let i = 0; i < 6; i++)
    m.add(
      'rim',
      rbox(0.013, 0.03, 0.016, 0.003),
      [Math.cos(i * 1.0472) * 0.044, 0.09, Math.sin(i * 1.0472) * 0.044, -i * 1.0472],
      0xd87c0a,
    );
  d.add(
    'disc',
    turn(
      [
        [0.085, 0.004],
        [0.112, 0.004],
        [0.112, 0.012],
        [0.197, 0.012],
        [0.199, 0.01],
        [0.199, -0.02],
        [0.1, -0.02],
      ].reverse(),
      64,
      { crease: 20 },
    ),
    [0, 0, 0],
    0x9a9da0,
  );
  d.add(
    'disc',
    turn(
      [
        [0.0, 0.052],
        [0.06, 0.05],
        [0.082, 0.03],
        [0.088, 0.006],
      ].reverse(),
      32,
      { crease: 20 },
    ),
    [0, 0, 0],
    0x1c1d1f,
  );
  d.add(
    'disc',
    turn(
      [
        [0.228, -0.075],
        [0.0, -0.075],
      ],
      32,
    ),
    [0, 0, 0],
    0x060606,
  );
  t.build(g, { shadow: false, mats: M });
  m.build(g, { shadow: false, mats: M });
  d.build(g, { shadow: false, mats: M });
  return g;
}
let PETAL = null;
const petals = () => PETAL;

// ------------------------------------------------------------------ the driver's seat
// The driver's seat: green and saddle leather, carbon and a race display. Only there while somebody sits in it.
const DISPLAY = [
  /* w, h */ 0.272,
  0.102,
  (c, k) => {
    const T = (s, x, y, h, col, w = 700, al = 'left') => {
      c.font = `${w} ${h * k}px ${FONT}`;
      c.textAlign = al;
      c.fillStyle = col;
      c.fillText(s, x * k, -y * k);
    };
    T('km/h', -0.0095, -0.029, 0.0095, 'rgb(170,0,0)');
    T('TRIP', 0.076, 0.0135, 0.0088, 'rgb(150,0,0)');
    T('km', 0.11, -0.003, 0.0098, 'rgb(150,0,0)');
    T('THR', 0.076, -0.0235, 0.008, 'rgb(150,0,0)');
    T('BRK', 0.076, -0.0355, 0.008, 'rgb(150,0,0)');
    c.strokeStyle = 'rgb(46,0,0)';
    c.lineWidth = 2;
    for (const x of [0.0175, 0.0665]) {
      c.beginPath();
      c.moveTo(x * k, -0.02 * k);
      c.lineTo(x * k, 0.042 * k);
      c.stroke();
    }
  },
  /* glsl */ `
    c += k.r * IV + k.g * MA;
    // red-line bar along the top: 30 blocks, ivory, then marigold, then red
    {
      float x = ( p.x + .126 ) / .252, i = floor( x * 30. ), f = abs( fract( x * 30. ) - .5 ),
          on = step( i + .5, uV.z * 30. ), s = i / 30.;
      vec3 q = s < .58 ? IV : s < .84 ? MA : RE;
      float flash = uV.z > .93 ? .45 + .55 * step( .5, fract( uTime * 9. ) ) : 1.;
      if ( x > 0. && x < 1. ) c += q * mix( .055, 1.1 * flash, on ) * smoothstep( .44, .36, f )
          * boxed( p, vec2( 0., .0385 ), vec2( .126, .0060 + .0022 * s ), .0008 );
    }
    c += IV * number( p, vec2( -.0230, -.0125 ), .054, uV.x, 1 );
    {
      float b = boxed( p, vec2( .0420, -.0110 ), vec2( .0190, .0270 ), .005 );
      c = mix( c, MA * .95, b );
      c = mix( c, vec3( .015, .012, .008 ), glyph( p, vec2( .0420, -.0125 ), .049, uV.y ) );
    }
    c += IV * ( number( p, vec2( .0850, -.0030 ), .0205, uV.w, 1 )
        + number( p, vec2( .1010, -.0030 ), .0205, fract( uV.w ) * 10., 1 )
        + smoothstep( .0019, .0011, length( p - vec2( .0930, -.0098 ) ) ) );
    c += mix( vec3( .05 ), vec3( .20, .72, .30 ), step( p.x, .092 + .036 * uW.x ) )
        * boxed( p, vec2( .110, -.0235 ), vec2( .018, .0030 ), .001 )
        + mix( vec3( .05 ), RE, step( p.x, .092 + .036 * uW.y ) )
        * boxed( p, vec2( .110, -.0355 ), vec2( .018, .0030 ), .001 );
  `,
];
function cockpit(kit, body, dark, paint, A) {
  const GREEN = trim('hide', 0x4c6257);
  const DARK = trim('hide', 0x2f403c);
  const SADDLE = trim('hide', 0xa5622a);
  const SKY = trim('cloth', 0x62645b);
  const THREAD = trim('seam', 0xf0a52c);
  const ALU = trim('metal', 0xb9b4a8);
  const BLACK = trim('plain', 0x17191a);
  const CARBON = trim('carbon', 0x34383a);
  const GOLD = trim('metal', 0xd98a2a);
  const MID = 0.36;
  const EYE = [MID, 1.025, 0.47];
  return new Cockpit(kit, body, {
    eye: EYE,
    hide: [dark],
    cut: [[paint, (x, y, z) => (y > 0.9 && z > -0.42) || (Math.abs(x) > 0.64 && y > 0.868 && z > -0.47)]],
    top: [14.5, 21.5, 28.5, 36, 43.5, 52],
    wheel: { at: [MID, 0.772, 0.085], tilt: -0.38 },
    dial: {
      at: [MID, 0.826, -0.04],
      tilt: -0.34,
      k: 0.94,
      w: DISPLAY[0],
      h: DISPLAY[1],
      paint: DISPLAY[2],
      glsl: DISPLAY[3],
    },
    make(b, w) {
      const add = (g, c, at) => b.add('cab', g, at, c);
      const bow = (x) => 1 - (x / 0.9) ** 2;
      const X = (u) => lerp(-0.9, 0.94, u);
      // ---- dashboard: green leather on top, saddle leather in front, a carbon shelf, dark leather below
      const line = curve([
        [-0.66, 0.8],
        [-0.55, 0.846],
        [-0.4, 0.868],
        [-0.25, 0.874],
        [-0.15, 0.868],
        [-0.116, 0.846],
      ]);
      const face = curve([
        [-0.11, 0.838],
        [-0.1, 0.812],
        [-0.104, 0.78],
        [-0.118, 0.748],
      ]);
      const low = curve([
        [-0.1, 0.728],
        [-0.09, 0.7],
        [-0.115, 0.62],
        [-0.16, 0.52],
        [-0.18, 0.42],
      ]);
      const dash = (f, n, c) =>
        add(
          sheet(28, Math.min(n, 9), (u, v) => {
            const x = X(u);
            const [z, y] = f(1 - v);
            return [x, y + 0.012 * bow(x) - 0.008, z - 0.1 * (1 - bow(x))];
          }),
          c,
        );
      const at = (x, z, y) => [x, y + 0.012 * bow(x) - 0.008, z - 0.1 * (1 - bow(x))];
      dash(line, 12, GREEN);
      dash(face, 8, SADDLE);
      dash(low, 8, DARK);
      const run = (z, y, r, c) =>
        add(
          tube(
            Array.from({ length: 13 }, (_, i) => at(X(i / 12), z, y)),
            r,
            36,
            r < 0.002 ? 3 : 5,
          ),
          c,
        );
      run(-0.1135, 0.8425, 0.0042, DARK);
      run(-0.128, 0.8585, 0.0012, THREAD);
      run(-0.1045, 0.8285, 0.0012, THREAD);
      run(-0.1105, 0.76, 0.0012, THREAD);
      dash((t) => [lerp(-0.118, -0.098, t), lerp(0.746, 0.726, t)], 1, CARBON);
      run(-0.114, 0.7475, 0.0022, ALU);
      run(-0.095, 0.7265, 0.0022, ALU);
      // ---- display under its brow
      {
        const [x, y, z] = [MID, 0.826, -0.04];
        const rr = (w, h, r) =>
          [
            [1, 1],
            [-1, 1],
            [-1, -1],
            [1, -1],
          ].flatMap(([a, c], q) =>
            Array.from({ length: 6 }, (_, i) => {
              const t = ((q + i / 5) * Math.PI) / 2;
              return [a * (w - r) + Math.cos(t) * r, c * (h - r) + Math.sin(t) * r];
            }),
          );
        b.push(x, y, z, 0, -0.34);
        add(
          ext(rr(0.156, 0.069, 0.022), 0.04, 0.007, { seg: 3, holes: [rr(0.1345, 0.0495, 0.007).reverse()] }),
          trim('plain', 0x26292a),
          [0, 0.001, 0.006],
        );
        add(
          ext(rr(0.137, 0.052, 0.008), 0.004, 0.001, { holes: [rr(0.1335, 0.0485, 0.006).reverse()] }),
          GOLD,
          [0, 0, 0.0268],
        );
        b.pop();
        add(
          sheet(18, 8, (u, v) => {
            const a = lerp(Math.PI * 1.04, -Math.PI * 0.04, u);
            const q = 4.2;
            const k = (Math.abs(Math.cos(a)) ** q + Math.abs(Math.sin(a)) ** q) ** (-1 / q);
            const zz = lerp(-0.012, -0.34, v);
            const n = 1 - 0.18 * v * v;
            return [
              x + Math.cos(a) * k * 0.17 * n,
              0.812 + Math.sin(a) * k * 0.092 * (1 - 0.35 * v * v),
              zz + (v < 0.01 ? -0.004 : 0),
            ];
          }),
          GREEN,
        );
        add(
          tube(
            Array.from({ length: 15 }, (_, i) => {
              const a = lerp(Math.PI * 1.0, 0, i / 14);
              const q = 4.2;
              const k = (Math.abs(Math.cos(a)) ** q + Math.abs(Math.sin(a)) ** q) ** (-1 / q);
              return [x + Math.cos(a) * k * 0.171, 0.812 + Math.sin(a) * k * 0.0925, -0.03];
            }),
            0.0012,
            42,
            3,
          ),
          THREAD,
        );
      }
      // ---- air vents, switches, name plate
      for (const x of [0.085, 0.655, -0.62]) {
        const [X0, Y0, Z0] = at(x, -0.098, 0.796);
        b.push(X0, Y0, Z0, 0, -0.1);
        add(torus(0.0345, 0.0052, 28, 7), ALU, [0, 0, 0.004]);
        add(cyl(0.0335, 0.0335, 0.006, 28, 0.001), trim('plain', 0x0a0b0b), [0, 0, -0.002, 0, Math.PI / 2]);
        for (let i = -1; i < 2; i++)
          add(rbox(Math.sqrt(0.0325 ** 2 - (i * 0.014) ** 2) * 2, 0.0022, 0.012, 0.0008), BLACK, [
            0,
            i * 0.014,
            0.006,
            0,
            0.35,
          ]);
        add(ball(0.0055, 12, 8), GOLD, [0, 0, 0.014]);
        b.pop();
      }
      {
        const g = letters('AANDHI', 0.0165, 0.003, { bevel: 0.0005, track: 7, res: 45 });
        const [X0, Y0, Z0] = at(-0.135, -0.0975, 0.786);
        add(g, trim('lacquer', IVORY, 0.8), [X0, Y0, Z0 + 0.0015, 0, -0.05]);
      }
      for (let i = 0; i < 4; i++) {
        const [X0, Y0, Z0] = at(-0.005 + i * 0.034, -0.092, 0.7385);
        b.push(X0, Y0, Z0, 0, -0.75);
        add(cyl(0.0075, 0.0068, 0.004, 14, 0.001), ALU, [0, 0, 0, 0, Math.PI / 2]);
        add(cyl(0.0024, 0.0034, 0.017, 10, 0.001), i === 3 ? GOLD : ALU, [
          0,
          0,
          0.002,
          0,
          Math.PI / 2 - (i & 1 ? 0.4 : -0.35),
        ]);
        b.pop();
      }
      // ---- frame of the windscreen, wiper, ceiling, doors, floor, seats
      const rail = (pts, w, c) =>
        add(
          sheet(8, 16, (u, v) => {
            const n = pts.length - 1;
            const s = Math.min(n - 1e-4, v * n);
            const i = s | 0;
            const f = s - i;
            const p = pts[i].map((q, k) => lerp(q, pts[i + 1][k], f));
            const a = lerp(-0.4, Math.PI + 0.4, u);
            return [p[0] + Math.cos(a) * w * -1, p[1] + 0.0, p[2] + Math.sin(a) * w * 0.7];
          }),
          c,
        );
      for (const s of S2_) {
        const x0 = s > 0 ? 0.9 : -0.9;
        const x1 = s > 0 ? 0.8 : -0.7;
        rail(
          [
            [x0 + s * 0.015, 0.8, -0.4],
            [lerp(x0, x1, 0.4), 0.965, -0.247],
            [lerp(x0, x1, 0.75), 1.105, -0.118],
            [x1, 1.27, 0.035],
          ],
          0.026,
          SKY,
        );
        b.beam('cab', [s * 0.97, 1.27, 0.02], [s * 0.97, 1.3, 1.2], 0.05, 0.05, SKY, 0.02);
        const xd = s > 0 ? 0.885 : -0.875;
        add(
          sheet(1, 10, (u, v) => {
            const [q, y] = [
              [0.0, 0.4],
              [0.012, 0.56],
              [0.04, 0.6],
              [0.046, 0.66],
              [0.012, 0.7],
              [0.004, 0.8],
              [0.02, 0.832],
              [0.045, 0.846],
              [0.075, 0.842],
              [0.12, 0.82],
              [0.12, 0.8],
            ][Math.round(v * 10)];
            return [
              xd - s * 0.05 + s * (q - 0.04) * (v > 0.75 ? 1 : -1),
              y,
              s > 0 ? lerp(-0.42, 1.2, u) : lerp(1.2, -0.42, u),
            ];
          }),
          DARK,
        );
        b.beam('cab', [xd - s * 0.035, 0.838, -0.4], [xd - s * 0.035, 0.838, 1.2], 0.003, 0.003, THREAD, 0);
      }
      add(
        sheet(16, 12, (u, v) => {
          const x = lerp(-1.0, 1.0, u);
          const [z, y] = roof(v);
          return [x, y - 0.045 * (x / 0.9) ** 2 * (1 - v), z];
        }),
        SKY,
      );
      add(
        tube(
          Array.from({ length: 11 }, (_, i) => {
            const x = lerp(-1.02, 1.06, i / 10);
            return [x, 1.24 - 0.045 * (x / 0.9) ** 2, 0.056];
          }),
          0.005,
          40,
          7,
        ),
        DARK,
      );
      add(
        sheet(1, 1, (u, v) => [lerp(-1, 1, u), 1.42, lerp(0.1, 1.2, v)]),
        SKY,
        [0, 0, 0],
      );
      add(
        sheet(1, 1, (u, v) => [lerp(-1, 1, u), 0.42, lerp(1.2, -0.7, v)]),
        trim('cloth', 0x1c2422),
      );
      add(
        sheet(1, 1, (u, v) => [lerp(1, -1, u), lerp(0.4, 1.45, v), 1.2]),
        DARK,
      );
      for (const x of [MID, -0.4]) {
        add(rbox(0.5, 0.62, 0.12, 0.05, 2), DARK, [x, 0.74, 0.93, 0, 0.14]);
        add(rbox(0.27, 0.17, 0.09, 0.04, 2), SADDLE, [x, 1.1, 0.97, 0, 0.12]);
      }
      add(rbox(0.5, 0.14, 0.52, 0.05, 2), DARK, [-0.4, 0.56, 0.62]);
      add(rbox(0.22, 0.2, 1.3, 0.04, 2), DARK, [0.02, 0.5, 0.3]);
      b.beam('cab', [0.115, 0.55, 0.06], [0.125, 0.7, 0.03], 0.011, 0.011, ALU, 0.004);
      add(ball(0.0235, 18, 14), trim('lacquer', MARI), [0.126, 0.712, 0.028]);
      add(cyl(0.045, 0.012, 0.09, 20, 0.004), DARK, [0.114, 0.595, 0.05]);
      add(tube(A.wiper, 0.005, 20, 6), BLACK);
      b.beam('cab', A.arm[0].slice(0, 3), A.arm[1], 0.012, 0.01, BLACK, 0.004);
      // ---- right mirror: low on the shoulder of the car, clear of the road
      b.push(1.03, 0.905, -0.235, -0.29, -0.058);
      add(
        rbox(0.19, 0.098, 0.08, 0.036, 3, (v) => {
          if (v.z < 0) {
            v.x *= 0.8;
            v.y *= 0.7;
          }
        }),
        trim('lacquer', INK, 1.5),
        [0, 0, -0.026],
      );
      b.add(
        'mirror',
        sheet(10, 6, (u, v) => {
          const a = lerp(-1, 1, u);
          const c = lerp(-1, 1, v);
          const k = (Math.abs(a) ** 5 + Math.abs(c) ** 5) ** (-1 / 5) * Math.max(Math.abs(a), Math.abs(c)) || 0;
          return [a * k * 0.082, c * k * 0.037, 0.0165 + 0.0035 * (1 - (a * a + c * c) / 2)];
        }),
        [0, 0, 0],
        [0, 0, 0],
      );
      b.pop();
      b.beam('cab', [0.945, 0.85, -0.255], [0.985, 0.868, -0.262], 0.03, 0.012, trim('lacquer', INK, 1.5), 0.005);
      // ---- steering wheel
      const T = (R, r, a0, a1, c, n = 16, sy = 1, z = 0) =>
        w.add(
          'cab',
          tube(
            Array.from({ length: n + 1 }, (_, i) => {
              const a = lerp(a0, a1, i / n);
              return [Math.cos(a) * R, Math.sin(a) * R * sy, z];
            }),
            r,
            n,
            r < 0.002 ? 3 : 10,
          ),
          [0, 0, 0],
          c,
        );
      const H = Math.PI;
      T(0.158, 0.0138, 0.42, H / 2 - 0.1, GREEN);
      T(0.158, 0.0138, H / 2 + 0.1, H - 0.42, GREEN);
      T(0.158, 0.0142, H / 2 - 0.1, H / 2 + 0.1, trim('hide', 0xe8900c), 6);
      T(0.158, 0.0152, -0.5, 0.42, SADDLE);
      T(0.158, 0.0152, H - 0.42, H + 0.5, SADDLE);
      T(0.158, 0.0138, H + 0.5, 2 * H - 0.5, GREEN);
      for (const a of [0.42, H - 0.42, -0.5, H + 0.5, H / 2 - 0.1, H / 2 + 0.1])
        w.add(
          'cab',
          torus(0.0148, 0.0016, 14, 4),
          [Math.cos(a) * 0.158, Math.sin(a) * 0.158, 0, 0, Math.PI / 2, 0],
          a > 1.4 && a < 1.7 ? ALU : THREAD,
        );
      T(0.1475, 0.0011, 0.44, H - 0.44, THREAD, 36, 1, 0.0098);
      {
        const arm = ext(
          [
            [0.03, -0.017],
            [0.075, -0.011],
            [0.149, -0.018],
            [0.149, 0.018],
            [0.075, 0.013],
            [0.03, 0.019],
          ],
          0.007,
          0.002,
          { seg: 2 },
        );
        w.add('cab', arm, [0, 0, 0], CARBON);
        w.add('cab', arm, [0, 0, 0, 0, 0, Math.PI], CARBON);
        w.add(
          'cab',
          ext(
            [
              [-0.018, -0.03],
              [-0.01, -0.09],
              [-0.022, -0.15],
              [0.022, -0.15],
              [0.01, -0.09],
              [0.018, -0.03],
            ].reverse(),
            0.007,
            0.002,
            { seg: 2 },
          ),
          [0, 0, 0],
          CARBON,
        );
        w.add('cab', cyl(0.043, 0.04, 0.016, 40, 0.004), [0, 0, 0.001, 0, Math.PI / 2], DARK);
        w.add('cab', torus(0.0405, 0.0026, 36, 6), [0, 0, 0.0145], GOLD);
        const N = [
          [0, 0.023],
          [-0.013, 0.004],
          [0.013, 0.004],
          [-0.021, -0.016],
          [-0.005, -0.016],
          [0.014, -0.016],
        ];
        const z = 0.0175;
        for (const [p, q] of [
          [0, 1],
          [0, 2],
          [1, 3],
          [1, 4],
          [2, 5],
        ])
          w.beam('cab', [...N[p], z], [...N[q], z], 0.0026, 0.0014, trim('lacquer', IVORY), 0);
        N.forEach((n, i) =>
          w.add(
            'cab',
            cyl(0.0052, 0.0048, 0.003, 12, 0.0008),
            [...n, z - 0.001, 0, Math.PI / 2],
            trim('lacquer', i < 4 && i !== 2 ? MARI : IVORY),
          ),
        );
        for (const s of S2_) {
          for (const [x, y, c] of [
            [0.066, 0.004, s > 0 ? 0xb3261a : 0x2f7d4f],
            [0.09, 0.004, s > 0 ? MARI : IVORY],
          ])
            w.add('cab', cyl(0.0068, 0.006, 0.007, 14, 0.0016), [s * x, y, 0.003, 0, Math.PI / 2], trim('lacquer', c));
          w.add(
            'cab',
            ext(
              [
                [0.052, -0.014],
                [0.112, -0.022],
                [0.122, 0.01],
                [0.112, 0.034],
                [0.07, 0.02],
              ],
              0.003,
              0.001,
            ),
            [0, 0, -0.026, s > 0 ? 0 : Math.PI],
            BLACK,
          );
        }
        w.add('cab', cyl(0.03, 0.045, 0.13, 24, 0.004), [0, 0, -0.135, 0, Math.PI / 2], BLACK);
      }
    },
  });
}
const S2_ = [-1, 1];
const roof = curve([
  [0.04, 1.25],
  [0.054, 1.238],
  [0.078, 1.246],
  [0.094, 1.285],
  [0.1, 1.42],
  [0.1, 1.62],
]);

// ------------------------------------------------------------------ all of it together
export function build(kit) {
  const t0 = performance.now();
  const uSpin = { value: 0 };
  const body = new THREE.Group();
  const D = decode(DATA);
  const A = D.at;
  const atl = atlas();
  atl.colorSpace = THREE.NoColorSpace;
  PETAL = piece(D.petal);
  const head = kit.glow(5);
  const tail = kit.glow(1);
  const lamp = kit.glow(1);
  const M = materials(atl, tail.userData.k, lamp.userData.k, head.userData.k, uSpin);
  Object.assign(M, { head, tail, lamp });
  const b = new Builder(kit);
  const g = new Builder(kit);
  const l = new Builder(kit);
  const sk = D.skin;
  const P =
    (o, s = 1) =>
    (x, y, z, i) => [o ? o[i] : 1, s, 0];
  const put = (m, d, tag, c, deep) => {
    let q = piece(d, tag);
    if (deep !== undefined) q = carve(q, deep);
    b.add(m, q, [0, 0, 0], c(q.userData.ao, q.userData.free));
    if (deep) b.add('paint', q.userData.rim, [0, 0, 0], [0.75, 0, 0]);
  };
  const dim = (hex) => (ao) => {
    const c = lin(hex);
    return (x, y, z, i) => c.map((v) => v * ao[i]);
  };
  const S2 = [-1, 1];
  // ---- baked shells
  const PF = (g, s) => (a, f) => (x, y, z, i) => [a[i], g, s + f[i]];
  put('paint', sk, 0, PF(1, 0), 0.03);
  put('paint', sk, 2, PF(0, 0), 0);
  put('dark', sk, 1, dim(0x131415), 0);
  put('carbon', sk, 4, (a) => P(a), 0);
  put('paint', sk, 5, PF(0, 2), 0.03);
  put('carbon', D.aero, 0, (a) => P(a), 0);
  put('paint', D.mirror, 0, (a) => P(a, 0));
  // what closes the opened corners: a wall beside the diffuser
  // that rolls over into a ceiling under the tail of the arch
  for (const s of S2) {
    const q = sheet(14, 7, (u, v) => {
      const a = lerp(3.3, 1.45, s > 0 ? u : 1 - u);
      const c = Math.cos(a);
      const h = Math.sin(a);
      let z = lerp(1.6, 2.17, v);
      let x = 0;
      let y = 0;
      for (let k = 0; k < 2; k++) {
        let lo = 0;
        let hi = 0.7;
        for (let i = 0; i < 14; i++) {
          const t = (lo + hi) / 2;
          if (opening(0.92 + c * t, 0.2 + h * t, z) < 0.012) lo = t;
          else hi = t;
        }
        x = Math.min(0.92 + c * lo, 0.965 - 0.25 * Math.max(0, z - 1.75));
        y = 0.2 + h * lo;
        z = Math.min(z, 2.14 - 0.05 * (x / 0.95) ** 2 - 0.1 * (x / 0.95) ** 6 + 0.1 * (y - 0.75));
      }
      return [s * x, y, z];
    });
    b.add('dark', q, [0, 0, 0], 0x17191a);
    // the end plate of the diffuser
    const y0 = (z) => 0.088 + 0.8 * Math.max(0, z - 1.96) ** 1.15;
    const pl = [];
    for (let i = 0; i <= 8; i++) pl.push([lerp(1.74, 2.18, i / 8), y0(lerp(1.74, 2.18, i / 8))]);
    pl.push([2.17, 0.435], [2.0, 0.435], [1.74, 0.3]);
    b.add('carbon', ext(pl, 0.009, 0.002), [s * (XI + 0.001), 0, 0, -Math.PI / 2], [0.9, 0, 0]);
  }
  g.add('glass', piece(sk, 3), [0, 0, 0], [1, 1, 1]);
  put('dark', D.liner, 0, () => () => [0.012, 0.012, 0.013]);
  // ---- face
  {
    const J = jaali();
    const c = lin(0x85704f);
    b.add('metal', J, [0, 0, 0], (x, y, z, i) => c.map((v) => v * J.userData.c[i]));
  }
  b.box('dark', 1.16, 0.28, 0.02, [0, 0.31, -1.985], 0x050505, 0);
  const zb = (x) => plan(x) + 0.01;
  l.add(
    'head',
    sweep(-0.765, 0.765, 48, 0.0095, 0.012, zb, () => NY + 0.0085),
    [0, 0, 0],
    [0.95, 0.97, 1],
  );
  b.add(
    'paint',
    sweep(
      -0.775,
      0.775,
      40,
      0.004,
      0.05,
      (x) => zb(x) - 0.004,
      () => NY + 0.0005,
    ),
    [0, 0, 0],
    [0.7, 0, 0],
  );
  for (const s of S2) {
    for (const x of [0.555, 0.68]) {
      const z = plan(x) + 0.062;
      const y = NY - 0.034;
      const a = -Math.atan((plan(x + 0.01) - plan(x - 0.01)) / 0.02) * s * 0.6;
      b.push(s * x, y, z, a);
      b.add(
        'dark',
        ext(
          [
            [-0.04, -0.031],
            [0.04, -0.031],
            [0.04, 0.031],
            [-0.04, 0.031],
          ],
          0.05,
          0.003,
          {
            holes: [
              [
                [-0.03, -0.0225],
                [-0.03, 0.0225],
                [0.03, 0.0225],
                [0.03, -0.0225],
              ],
            ],
          },
        ),
        [0, 0, 0.018],
        0x141617,
      );
      b.add(
        'metal',
        ext(
          [
            [-0.03, -0.0225],
            [0.03, -0.0225],
            [0.03, 0.0225],
            [-0.03, 0.0225],
          ],
          0.006,
          0.0012,
          {
            holes: [
              [
                [-0.0275, -0.02],
                [-0.0275, 0.02],
                [0.0275, 0.02],
                [0.0275, -0.02],
              ],
            ],
          },
        ),
        [0, 0, -0.004],
        0x9aa0a8,
      );
      b.add('metal', ball(0.0185, 20, 12).scale(1, 1, 0.45), [0, 0, 0.02], 0x59616c);
      b.pop();
      l.push(s * x, y, z, a);
      l.box('lamp', 0.06, 0.045, 0.004, [0, 0, 0.034], [0.035, 0.037, 0.042], 0.001);
      l.add('lamp', torus(0.02, 0.0011, 28, 5), [0, 0, 0.012], [0.9, 0.92, 0.95]);
      l.add('lamp', cyl(0.015, 0.015, 0.004, 24, 0.0015), [0, 0, 0.0125, 0, -Math.PI / 2], [2.6, 2.55, 2.4]);
      l.pop();
    }
    const g0 = new THREE.BufferGeometry();
    const gp = [];
    const gn = [];
    const gi = [];
    const nu = 12;
    for (let i = 0; i <= nu; i++) {
      const x = lerp(0.475, 0.768, i / nu);
      const e = 0.004;
      const sl = (plan(x + e) - plan(x - e)) / (2 * e);
      const k = Math.hypot(1, sl);
      for (const [y, dz, ny] of [
        [NY + 0.002, 0.018, 0.25],
        [NY - 0.03, 0.013, 0],
        [NY - 0.068, 0.024, -0.35],
      ]) {
        gp.push(s * x, y, plan(x) + dz);
        gn.push((s * sl) / k, ny, -1 / k);
      }
    }
    for (let i = 0; i < nu; i++)
      for (let j = 0; j < 2; j++) {
        const a = i * 3 + j;
        const c = a + 3;
        gi.push(...(s > 0 ? [a, c, a + 1, c, c + 1, a + 1] : [a, a + 1, c, c, a + 1, c + 1]));
      }
    g0.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    g0.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    g0.setIndex(gi);
    g.add('glass', g0, [0, 0, 0], [1, 1, 0]);
  }
  // ---- bonnet louvres, pins, wiper, tow eyes
  for (const s of S2)
    for (const [a, c] of A.slats) {
      const w = c[0] - a[0];
      const tilt = Math.atan2(c[1] - a[1], w);
      b.add(
        'paint',
        rbox(w * 1.0, 0.0045, 0.05, 0.002, 1),
        [(s * (a[0] + c[0])) / 2, (a[1] + c[1]) / 2 - 0.012, a[2] + 0.006, 0, 0.42, s * tilt],
        [0.75, 0, 0],
      );
    }
  const on = (q, s = 1) => {
    const n = V(q[3] * s, q[4], q[5]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), n), 'YXZ');
    return [q[0] * s, q[1], q[2], e.y, e.x, e.z];
  };
  for (const s of S2) {
    for (const p of A.pins) {
      b.add('metal', cyl(0.017, 0.015, 0.004, 20, 0.0015), on(p, s), 0x8f9294);
      b.push(...on(p, s));
      b.add('metal', cyl(0.005, 0.005, 0.014, 10, 0.002), [0, 0, 0], 0xb9bcc0);
      b.add('metal', torus(0.01, 0.0014, 14, 5), [0.006, 0.007, 0, 0, Math.PI / 2], 0xb9bcc0);
      b.pop();
    }
    for (const p of A.bolts) {
      b.push(...on(p, s));
      b.add('metal', cyl(0.0095, 0.0085, 0.0025, 14, 0.001), [0, 0, 0], 0x35383b);
      b.add('metal', cyl(0.0055, 0.005, 0.0055, 6, 0.001), [0, 0, 0], 0x6d7074);
      b.pop();
    }
  }
  // ---- fuel cap, handles, exhausts
  b.push(...on(A.fuel, 1));
  b.add(
    'metal',
    turn(
      [
        [0.052, 0],
        [0.052, 0.004],
        [0.047, 0.007],
        [0.04, 0.005],
        [0.036, 0.005],
        [0.034, 0.009],
        [0, 0.01],
      ],
      32,
    ),
    [0, 0, 0],
    0x55595d,
  );
  b.box('metal', 0.052, 0.008, 0.012, [0, 0.012, 0], 0xc3c6c9, 0.003);
  b.pop();
  for (const s of S2) {
    b.push(...on(A.handle, s));
    b.box('paint', 0.03, 0.004, 0.15, [0, 0.0005, 0], [0.5, 0, 0], 0.0018);
    b.box('paint', 0.018, 0.012, 0.128, [0, 0.005, 0], [0.9, 0, 0], 0.005);
    b.pop();
  }
  // steel, straw, bronze, a narrow blue band just behind the lip; soot inside
  const heat = (y) => {
    const t = clamp((y - 0.05) / 0.12, 0, 1);
    const c = [
      [0, 0.4, 0.37, 0.32],
      [0.3, 0.46, 0.37, 0.24],
      [0.52, 0.5, 0.3, 0.1],
      [0.7, 0.36, 0.15, 0.045],
      [0.8, 0.2, 0.07, 0.09],
      [0.88, 0.075, 0.085, 0.17],
      [0.95, 0.15, 0.15, 0.16],
      [1, 0.2, 0.2, 0.2],
    ];
    let i = 0;
    while (i < c.length - 2 && t > c[i + 1][0]) i++;
    const k = (t - c[i][0]) / (c[i + 1][0] - c[i][0]);
    return [1, 2, 3].map((q) => lerp(c[i][q], c[i + 1][q], k));
  };
  for (const s of S2)
    for (const [y, dx] of [
      [0.202, 0.02],
      [0.288, 0],
    ]) {
      const tp = turn(
        [
          [0.034, 0],
          [0.0355, 0.06],
          [0.0364, 0.098],
          [0.037, 0.118],
          [0.0376, 0.137],
          [0.0381, 0.155],
          [0.0385, 0.166],
          [0.0398, 0.17],
          [0.0392, 0.1735],
          [0.0352, 0.172],
          [0.0347, 0.164],
          [0.0325, 0.1],
          [0.0315, 0.02],
        ],
        26,
        { crease: 60 },
      );
      const q = tp.attributes.position;
      const hc = Array.from({ length: q.count }, (_, i) =>
        (Math.hypot(q.getX(i), q.getZ(i)) < 0.0356 && q.getY(i) > 0.095 && q.getY(i) < 0.1715) ||
        Math.hypot(q.getX(i), q.getZ(i)) < 0.0333
          ? [0.009, 0.008, 0.007]
          : heat(q.getY(i)),
      );
      for (let i = 0; i < q.count; i++)
        if (q.getY(i) > 0.055) q.setY(i, q.getY(i) - s * -0.2 * q.getZ(i) * s * clamp((q.getY(i) - 0.055) / 0.1, 0, 1));
      b.push(s * (0.822 + dx), y, 0.795, 0, 0, -s * (Math.PI / 2 - 0.06));
      b.add('metal', tp, [0, 0, 0], (x, y, z, i) => hc[i]);
      b.add('dark', cyl(0.033, 0.033, 0.004, 20), [0, 0.03, 0], 0x030303);
      b.pop();
    }
  // ---- tail: light line, end blocks, name, plate, wing
  const zt = (x) => 2.165 - 0.05 * (x / 0.95) ** 2 - 0.1 * (x / 0.95) ** 6 + 0.1 * 0.095 - 0.014;
  const ly = (x) => 0.866 - 0.026 * (x / 0.8) ** 2;
  const flip = (gm) => gm.rotateY(Math.PI);
  l.add('tail', flip(sweep(-0.786, 0.786, 72, 0.0085, 0.01, (x) => -zt(x), ly)), [0, 0, 0], (x) => {
    const k = 1.15 + 1.5 * st5(0.42, 0.62, Math.abs(x));
    return [k, k * 0.024, k * 0.011];
  });
  l.add(
    'tail',
    flip(sweep(-0.789, 0.789, 48, 0.02, 0.006, (x) => -zt(x) + 0.004, ly)),
    [0, 0, 0],
    [0.13, 0.003, 0.002],
  );
  // end blocks: a row of little pointed arches, the jaali again, each a bright outline round a dim red core
  {
    const o = pointed(0.017, -0.0235, -0.004, 0.0235, 5);
    const n = pointed(0.0132, -0.02, -0.0045, 0.0172, 5);
    const hoop = ext(o, 0.006, 0.001, { holes: [n] });
    const core = ext(n, 0.003, 0);
    for (const s of S2)
      for (let i = 0; i < 6; i++) {
        const x = 0.764 - i * 0.0405;
        const k = 1 - i * 0.045;
        const y = ly(x) - 0.011 - 0.0235 * k;
        const a = -s * Math.atan((zt(x - 0.01) - zt(x + 0.01)) / 0.02);
        l.add('tail', hoop, [s * x, y, zt(x) + 0.003, -a, 0, 0, k], [2.0, 0.06, 0.026]);
        l.add('tail', core, [s * x, y, zt(x) - 0.001, -a, 0, 0, k], [0.34, 0.007, 0.004]);
      }
  }
  quad(g, -0.52, 0.466, 2.15, 0.23, 0.0288, 0.045, -0.095, AT.name);
  quad(g, 0, 0.655, 2.112, 0.5, 0.11, 0, 0, AT.plate);
  l.box('lamp', 0.34, 0.006, 0.02, [0, 0.728, 2.128], [0.5, 0.5, 0.46], 0.002);
  {
    const y = 0.1385;
    const w = 0.262;
    const h = 0.057;
    const z = front(0, 0.165) - 0.034;
    b.box('dark', w + 0.012, h + 0.01, 0.01, [0, y, z + 0.006], 0x0a0b0b, 0.003);
    quad(g, 0, y, z - 0.0002, w, h, Math.PI, 0, AT.plate);
    for (const s of S2) {
      b.box('dark', 0.022, 0.026, 0.06, [s * 0.085, 0.122, z + 0.038], 0x17191a, 0.003);
      b.box('metal', 0.007, 0.007, 0.004, [s * 0.119, y, z - 0.0016], 0x9a9da0, 0.0015);
    }
  }
  // rain light in the middle of the diffuser, light edges on the fins
  {
    const o = pointed(0.036, -0.036, -0.002, 0.04, 5);
    const n = pointed(0.029, -0.03, -0.003, 0.03, 5);
    b.add('dark', ext(o, 0.03, 0.002, { holes: [n] }), [0, 0.3, 2.17], 0x101112);
    l.add('tail', ext(n, 0.012, 0.002), [0, 0.3, 2.168], [0.62, 0.014, 0.007]);
    const fl = (z) => 0.1 + 0.3 * st5(1.66, 2.3, z) + 0.12 * Math.max(0, z - 1.95);
    const zl = (x) => 2.215 - 0.05 * x * x - 0.1 * (x / 0.95) ** 6 - 0.003;
    for (const s of S2)
      for (const xf of [0.13, 0.385, 0.64]) {
        const z = zl(xf);
        const x = xf + 0.03 * (z - 1.9);
        const y0 = 0.09 + 1.1 * Math.max(0, z - 2.02) ** 1.25;
        const y1 = fl(z) - 0.012;
        b.box('metal', 0.0095, y1 - y0, 0.003, [s * x, (y0 + y1) / 2, z], [0.5, 0.505, 0.49], 0.0008);
      }
  }
  {
    const WW = 1.62;
    const C = 0.33;
    const sp = 0.905;
    const al = -0.11;
    const top = [];
    const bot = [];
    for (let i = 0; i <= 14; i++) {
      const t = (i / 14) ** 1.6;
      top.push([t * C, FOIL.top(t) * C]);
      if (i) bot.push([t * C, FOIL.bot(t) * C]);
    }
    const wy = 1.152;
    const wz = 2.045;
    const f = b;
    const rot = (z, y) => [z * Math.cos(al) - y * Math.sin(al), z * Math.sin(al) + y * Math.cos(al)];
    const sec = [...bot, ...top.slice().reverse()].map(([z, y]) => rot(z, y));
    const foil = ext(sec, sp * 2, 0.0015, { crease: 28 });
    f.add('carbon', foil, [0, wy, wz, -Math.PI / 2], [1, 1, 0]);
    {
      const [z, y] = rot(C, 0.004);
      f.box('carbon', sp * 2, 0.018, 0.0035, [0, wy + y + 0.005, wz + z], [1, 0, 0], 0.001);
      f.box('metal', sp * 2, 0.0022, 0.0045, [0, wy + y + 0.0148, wz + z], [0.42, 0.43, 0.42], 0.0006);
    }
    print(
      g,
      1,
      14,
      (u, v) => {
        const tt = lerp(0.115, 0.9, v);
        const [z, y] = rot(tt * C, FOIL.top(tt) * C);
        const e = 0.01;
        const [z1, y1] = rot((tt + e) * C, FOIL.top(tt + e) * C);
        const L = Math.hypot(z1 - z, y1 - y);
        const n = [0, (z1 - z) / L, -(y1 - y) / L];
        return [(u - 0.5) * WW, wy + y + n[1] * 0.0012, wz + z + n[2] * 0.0012, ...n];
      },
      AT.wing,
    );
    const ep = [
      [-0.03, -0.03],
      [0.06, -0.078],
      [0.19, -0.118],
      [0.33, -0.128],
      [0.362, -0.112],
      [0.376, -0.04],
      [0.37, -0.01],
      [0.35, 0.004],
      [0.2, 0.016],
      [0.06, 0.034],
      [-0.01, 0.03],
      [-0.034, 0.004],
    ];
    const ec = new THREE.CatmullRomCurve3(
      ep.map(([z, y]) => V(z, y, 0)),
      true,
      'catmullrom',
      0.3,
    )
      .getPoints(44)
      .map((q) => [q.x, q.y]);
    for (const s of S2)
      f.add(
        'paint',
        ext(ec, 0.009, 0.0025, { crease: 40, seg: 2 }),
        [s * (sp + 0.004), wy, wz, -Math.PI / 2],
        [1, 0, 2],
      );
    const A0 = [WORDS.gap * WW, A.swan[1]];
    const neck = [
      [1.745, A0[1] - 0.02],
      [1.905, A0[1] - 0.02],
      [1.895, 1.04],
      [1.925, 1.135],
      [1.975, 1.19],
      [2.022, 1.197],
      [2.056, 1.176],
      [2.076, 1.146],
      [2.112, 1.137],
      [2.118, 1.152],
      [2.094, 1.19],
      [2.04, 1.228],
      [1.96, 1.222],
      [1.876, 1.16],
      [1.815, 1.05],
    ];
    const cv = new THREE.CatmullRomCurve3(
      neck.map(([z, y]) => V(z, y, 0)),
      true,
      'catmullrom',
      0.35,
    )
      .getPoints(52)
      .map((p) => [p.x, p.y]);
    for (const s of S2) {
      f.add('carbon', ext(cv, 0.014, 0.003, { crease: 50, seg: 2 }), [s * A0[0], 0, 0, -Math.PI / 2], [1, 0, 0]);
      f.box('carbon', 0.045, 0.01, 0.19, [s * A0[0], A0[1] + 0.003, 1.822, 0, -0.1], [0.8, 0, 0], 0.003);
    }
  }
  // ---- windscreen strip, wiper
  {
    const q = A.strip;
    const nu = q.nu + 1;
    print(
      g,
      q.nu,
      q.nv,
      (u, v) => {
        const i = Math.round((1 - u) * q.nu);
        const j = Math.round(v * q.nv);
        const o = (j * nu + i) * 6;
        return q.P.slice(o, o + 6);
      },
      AT.uday,
    );
  }
  b.add('dark', tube(A.wiper, 0.006, 20, 6), [0, 0, 0], 0x0b0b0c);
  b.beam('dark', A.arm[0].slice(0, 3), A.arm[1], 0.012, 0.01, 0x121314, 0.004);
  b.add('dark', cyl(0.018, 0.014, 0.022, 16, 0.004), on(A.arm[0]), 0x121314);
  b.add('metal', torus(0.03, 0.0065, 24, 8), [-0.56, 0.148, front(0.56, 0.17) - 0.02, 0, 0.3], 0xd87c0a);
  b.beam(
    'metal',
    [-0.56, 0.1, front(0.56, 0.17) - 0.02],
    [-0.56, 0.12, front(0.56, 0.17) - 0.02],
    0.022,
    0.016,
    0x34373a,
    0.003,
  );
  b.add('metal', torus(0.03, 0.0065, 24, 8), [0.5, 0.44, 2.168, Math.PI / 2, 0, 0], 0xd87c0a);
  b.beam('metal', [0.5, 0.44, 2.09], [0.5, 0.44, 2.142], 0.018, 0.018, 0x34373a, 0.003);
  // ---- cabin
  b.box('dark', 1.5, 0.02, 2.4, [0, 0.2, 0.55], 0x0c0c0d, 0);
  for (const s of S2) {
    b.box('dark', 0.02, 0.58, 1.6, [s * 0.735, 0.49, 0.25], 0x111213, 0);
    b.box('dark', 0.03, 0.2, 0.62, [s * 0.715, 0.62, 0.1], 0x3c3e40, 0.012);
  }
  b.box('dark', 1.45, 0.56, 0.02, [0, 0.48, -0.5], 0x080808, 0);
  b.box('dark', 1.55, 0.62, 0.02, [0, 0.52, 0.98], 0x0b0b0c, 0);
  b.box('dark', 1.24, 0.02, 0.92, [0, 0.835, 1.42], 0x0c0d0e, 0);
  b.add(
    'dark',
    rbox(
      1.3,
      0.14,
      0.34,
      0.05,
      3,
      (v) => {
        v.y += 0.03 * (1 - (v.x / 0.65) ** 2) - 0.05 * (v.x / 0.65) ** 4 - (v.z > 0 ? 0.02 : 0);
      },
      [10, 1, 1],
    ),
    [0, 0.785, -0.25],
    0x1a1b1c,
  );
  b.box('dark', 0.34, 0.13, 0.2, [0.36, 0.87, -0.17], 0x151617, 0.04, 3);
  l.box('lamp', 0.17, 0.06, 0.004, [0.36, 0.87, -0.068, 0, -0.2], [0.1, 0.07, 0.03], 0.002);
  b.push(0.36, 0.775, 0.045, 0, -0.38);
  b.add('dark', torus(0.15, 0.0145, 36, 10).scale(1, 0.86, 1), [0, 0, 0], 0x3a3836);
  b.box('dark', 0.27, 0.022, 0.006, [0, 0, 0], 0x2c2e30, 0.002);
  b.add('dark', cyl(0.035, 0.035, 0.02, 18), [0, 0, -0.012, 0, Math.PI / 2], 0x2c2e30);
  b.pop();
  b.beam('dark', [0.36, 0.77, 0.03], [0.36, 0.83, -0.25], 0.045, 0.045, 0x0d0d0e);
  b.box('dark', 0.24, 0.2, 0.6, [0, 0.36, 0.12], 0x121314, 0.03, 2);
  b.beam('dark', [0.1, 0.45, 0.02], [0.1, 0.7, -0.02], 0.012, 0.012, 0x9a9da0, 0.004);
  b.add('dark', ball(0.022, 12, 10), [0.1, 0.71, -0.02], MARI);
  for (const s of S2) {
    const q = piece(D.seat);
    b.add('dark', q, [s * 0.36, 0.42, 0.56], (x, y, z, i) => {
      const c = Math.abs(x) < 0.12 ? lin(0x6a5a40) : lin(0x2c2d30);
      return c.map((v) => v * (0.35 + 0.65 * q.userData.ao[i]));
    });
  }
  put('dark', D.driver, 0, (ao) => (x, y, z, i) => {
    const o = 0.4 + 0.6 * ao[i];
    const a = Math.abs(x - 0.36);
    const c =
      z < 0.175 && y > 0.68
        ? 0x141414
        : Math.abs(a - 0.085) < 0.024 && y > 0.52 && z < 0.6
          ? 0xe8d8b0
          : a > 0.15
            ? 0x35544d
            : 0x466a61;
    return lin(c).map((v) => v * o);
  });
  put('dark', D.helmet, 0, () => () => lin(IVORY).map((v) => v * 1.05));
  put('dark', D.helmet, 2, () => () => lin(MARI));
  put('paint', D.helmet, 1, () => () => [0.9, 0, 0]);
  const cage = (pts, r = 0.018, n = 16) => b.add('dark', tube(pts, r, n, 7), [0, 0, 0], 0x3a3c40);
  const mx = (P, s) => P.map(([x, y, z]) => [x * s, y, z]);
  for (const s of S2) {
    for (const c of A.cage) cage(mx(c.length > 4 ? [c[0], c[2], c[4], c[6]] : c, s));
    b.beam('dark', [s * 0.72, 0.36, -0.4], [s * 0.7, 0.7, 0.72], 0.034, 0.034, 0x3a3c40, 0.014);
    b.beam('dark', [s * 0.72, 0.7, -0.4], [s * 0.7, 0.36, 0.72], 0.034, 0.034, 0x3a3c40, 0.014);
  }
  {
    const h = [A.hoop[0], A.hoop[1], A.hoop[3]];
    cage([...h, ...mx(h.slice().reverse(), -1)], 0.018, 26);
    cage([A.cross[0], [0, A.cross[0][1] + 0.022, A.cross[0][2]], mx([A.cross[0]], -1)[0]], 0.018, 10);
  }
  {
    const h = A.cage[1];
    b.beam('dark', mx([h[0]], -1)[0], [0.66, 0.42, 0.75], 0.032, 0.032, 0x3a3c40, 0.014);
    for (const s of S2) b.beam('dark', mx([h[1]], s)[0], mx([h[2]], -s)[0], 0.028, 0.028, 0x3a3c40, 0.012);
  }
  b.box('dark', 1.5, 0.03, 1.84, [0, 0.115, 0], 0x0a0a0b, 0);
  b.box('dark', 0.98, 0.03, 3.42, [0, 0.116, 0], 0x0a0a0b, 0);
  const shell = b.build(body, { from: 0, to: 1, mats: M });
  g.build(body, { shadow: false, mats: M });
  l.build(body, { shadow: false, mats: M, reflect: true });
  body.children.forEach((m) => {
    if (m.material === M.decal) m.renderOrder = 2;
    if (m.material === M.glass) m.renderOrder = 1;
  });

  const wg = wheel(kit, M);
  const cal = new Builder(kit);
  const cg = new THREE.Group();
  {
    const o = [];
    const a0 = -0.62;
    const a1 = 0.62;
    for (let i = 0; i <= 10; i++) {
      const a = lerp(a0, a1, i / 10);
      o.push([Math.cos(a) * 0.217, Math.sin(a) * 0.217]);
    }
    for (let i = 10; i >= 0; i--) {
      const a = lerp(a0, a1, i / 10);
      o.push([Math.cos(a) * 0.14, Math.sin(a) * 0.14]);
    }
    cal.add('paint', ext(o, 0.085, 0.01, { seg: 2, crease: 40 }), [0, 0, 0, Math.PI / 2], [0.8, 0.5, 0]);
  }
  cal.build(cg, { shadow: false, mats: M });
  const spin = blurs(
    uSpin,
    [M.rim],
    [[smear(wg.children.find((c) => c.material === M.rim).geometry, 0.03, 0.2275), M.haze]],
  );
  const seat = cockpit(kit, body, shell.dark, shell.paint, A);
  const caliper = (w) => {
    const c = cg.children[0];
    const m = new THREE.Mesh(c.geometry, c.material);
    m.position.x = w.x < 0 ? -0.018 : 0.018;
    m.rotation.x = w.z < 0 ? 0 : Math.PI;
    m.layers.enable(REFLECT_LAYER);
    w.st.add(m);
  };
  build.ms = performance.now() - t0;
  return {
    name: 'Aandhi',
    body,
    wheel: wg,
    wheels: [
      [-TR, -AX],
      [TR, -AX],
      [-TR, AX],
      [TR, AX],
    ],
    R,
    head: [head.userData.k, 1.3, 7],
    tail: [tail.userData.k, 0.55, 2.2, 5],
    extra: [[lamp.userData.k, 0.35, 9]],
    beams: [
      [-0.61, 0.5, -2.17],
      [0.61, 0.5, -2.17],
    ],
    exhausts: [
      [-0.97, 0.245, 0.8, -1, 0, 0.35],
      [0.97, 0.245, 0.8, 1, 0, 0.35],
    ],
    get seat() {
      return seat.seat();
    },
    tune: {
      top: 46,
      accel: 13,
      offTop: 24,
      offAccel: 8,
      brake: 21,
      turn: 0.55,
      corner: 17,
      roll: 0.006,
      pitch: 0.0045,
      stiff: 230,
      damp: 15,
      slide: 0.1,
      travel: 0.07,
    },
    /** What has to wait for the wheels: `w` as car.js has put them on. */
    hang(w) {
      w.forEach(caliper);
      spin.hang(w);
    },
    tick(dt, car) {
      if (car.m?.body === body && car.wheels?.length === 4) {
        spin(car);
        seat.tick(dt, car);
      }
    },
  };
}
