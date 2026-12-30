// Codeforces: a rock outcrop split open by crystals. On arrival the ground hums, the crystals push up and light runs
// through them into the carved peak rating.
import * as THREE from 'three';
import { std, U, COMMON } from '../../gfx/shared.js';
import {
  Builder,
  V,
  turn,
  cyl,
  ext,
  trace,
  shapes,
  join,
  mat4,
  instances,
  canvasTex,
  FONT,
  REFLECT_LAYER,
} from '../kit.js';
import { smooth, rand } from './lib.js';
import { folk } from '../people.js';

// 0 to 1 the shorter an upright phone is: the card then leaves only a strip, which needs a wider lens
const short = () => (innerWidth < innerHeight ? Math.min(1, Math.max(0, (844 - innerHeight) / 180)) : 0);
export const shot = {
  pos: [-5.4, 1.8, 16.6],
  hour: 11,
  get look() {
    return [0.5, 3.75 + 0.45 * short(), 0];
  },
  get fov() {
    return 42 + 22 * short();
  },
};
export const plan = { clear: [[0, 0, 24, 6]], ground: [{ x: 0, z: 0, r: 8.6, kind: 'dirt', soft: 1.6 }] };

// -------------------------------------------- rock: a convex block broken along random cleavage planes, then weathered
const h3 = (x, y, z) => {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647 ^ 0x5bd1e995);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
function noise(x, y, z) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const f = x - i;
  const g = y - j;
  const h = z - k;
  const u = f * f * (3 - 2 * f);
  const v = g * g * (3 - 2 * g);
  const w = h * h * (3 - 2 * h);
  const a = (b, c) => {
    const p = h3(i, j + b, k + c);
    return p + (h3(i + 1, j + b, k + c) - p) * u;
  };
  const p = a(0, 0) + (a(1, 0) - a(0, 0)) * v;
  const q = a(0, 1) + (a(1, 1) - a(0, 1)) * v;
  return p + (q - p) * w;
}
function chips(x, y, z) {
  const i = Math.floor(x - 0.5);
  const j = Math.floor(y - 0.5);
  const k = Math.floor(z - 0.5);
  let d1 = 9;
  let d2 = 9;
  let v = 0;
  for (let c = 0; c < 8; c++) {
    const a = i + (c & 1);
    const b = j + ((c >> 1) & 1);
    const e = k + (c >> 2);
    const h = h3(a, b, e);
    const dx = a + 0.15 + 0.7 * h - x;
    const dy = b + 0.15 + 0.7 * ((h * 57.31) % 1) - y;
    const dz = e + 0.15 + 0.7 * ((h * 91.7) % 1) - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < d1) {
      d2 = d1;
      d1 = d;
      v = (h * 733.1) % 1;
    } else if (d < d2) d2 = d;
  }
  _c[0] = v;
  _c[1] = d2 - d1;
}
const _c = [0, 0];
const topo = new Map(); // a cube blown up to a sphere, vertices shared across its edges
function cubeSphere(n) {
  if (topo.has(n)) return topo.get(n);
  const D = [];
  const I = [];
  const key = new Map();
  const id = (x, y, z) => {
    const k = (x * 211 + y) * 211 + z;
    let i = key.get(k);
    if (i === undefined) {
      key.set(k, (i = D.length));
      const s = (q) => Math.tan((((q / n) * 2 - 1) * Math.PI) / 4);
      D.push(V(s(x), s(y), s(z)).normalize());
    }
    return i;
  };
  for (const [a, b, c, s] of [
    [0, 1, 2, 0],
    [0, 1, 2, 1],
    [1, 2, 0, 0],
    [1, 2, 0, 1],
    [2, 0, 1, 0],
    [2, 0, 1, 1],
  ])
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const q = (u, v) => {
          const p = [0, 0, 0];
          p[a] = s * n;
          p[b] = u;
          p[c] = v;
          return id(...p);
        };
        const A = q(i, j);
        const B = q(i + 1, j);
        const C = q(i + 1, j + 1);
        const E = q(i, j + 1);
        if (s) I.push(A, B, C, A, C, E);
        else I.push(A, C, B, A, E, C);
      }
  const o = { D, I };
  topo.set(n, o);
  return o;
}
/** size [x, y, z], n = resolution, face: optional flat face { n: Vector3, d } in the block's own frame. */
function boulder(size, n, seed, { face = null, planes = 15, rough = 1 } = {}) {
  const R = rand(seed);
  const S = V(...size);
  const { D, I } = cubeSphere(n);
  const pl = [];
  for (let i = 0; i < planes; i++) {
    const y = 1 - (2 * (i + 0.5)) / planes;
    const a = i * 2.39996 + R() * 0.9;
    const r = Math.sqrt(1 - y * y);
    pl.push([
      V(Math.cos(a) * r + (R() - 0.5) * 0.35, y + (R() - 0.5) * 0.35, Math.sin(a) * r + (R() - 0.5) * 0.35).normalize(),
      0.76 + R() * 0.24,
    ]);
  }
  for (let i = 0; i < 46; i++) {
    const y = 1 - (2 * (i + 0.5)) / 46;
    const a = i * 2.39996 + 1;
    const r = Math.sqrt(1 - y * y);
    pl.push([
      V(Math.cos(a) * r + (R() - 0.5) * 0.3, y + (R() - 0.5) * 0.3, Math.sin(a) * r + (R() - 0.5) * 0.3).normalize(),
      0.9 + R() * 0.16,
    ]);
  }
  const P = new Float32Array(D.length * 3);
  const F = new Float32Array(D.length);
  const o = R() * 90;
  const bed = V(0.22 + R() * 0.1, 0.96, -0.15).normalize();
  const p = V();
  D.forEach((d, i) => {
    let m1 = 9;
    let m2 = 9;
    for (const [q, e] of pl) {
      const c = q.dot(d);
      if (c > 0.05) {
        const t = e / c;
        if (t < m1) {
          m2 = m1;
          m1 = t;
        } else if (t < m2) m2 = t;
      }
    }
    const k = 0.03;
    const r = m1 - k * Math.max(0, 1 - (m2 - m1) / k) ** 2 * 0.4;
    p.copy(d).multiply(S).multiplyScalar(r);
    const x = p.x + o;
    const y = p.y;
    const z = p.z - o;
    const a = noise(x * 0.7, y * 0.7, z * 0.7) - 0.5;
    const b = noise(x * 1.9, y * 1.9, z * 1.9) - 0.5;
    const c = Math.abs(noise(x * 1.1 + 7, y * 1.1, z * 1.1) - 0.5);
    const t = p.dot(bed) * 1.75 + a * 1.1;
    const f = t - Math.floor(t);
    const ledge = smooth(0, 0.09, f) * (1 - 0.8 * smooth(0.2, 1, f));
    let w = rough * (a * 0.16 + b * 0.1 + ledge * 0.05 - 0.14 * smooth(0.03, 0, c));
    chips(x * 0.95 + y * 0.2, y * 0.62, z * 0.95);
    w += rough * ((_c[0] - 0.4) * 0.5 * smooth(0, 0.2, _c[1]) - 0.1 * smooth(0.1, 0, _c[1]));
    chips(x * 2.3, y * 1.7 + x * 0.3, z * 2.3);
    w += rough * (_c[0] - 0.4) * 0.15 * smooth(0, 0.25, _c[1]);
    const n0 = noise(x * 5, y * 5, z * 5) - 0.5;
    w += n0 * 0.035 * rough;
    p.addScaledVector(d, w);
    let flat = 0;
    if (face) {
      const e = p.dot(face.n) - face.d;
      if (e > -0.02) {
        p.addScaledVector(face.n, -e);
        flat = 1;
      }
    }
    P.set([p.x, p.y, p.z], i * 3);
    F[i] = flat;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  if (face) {
    const N = g.attributes.normal;
    for (let i = 0; i < F.length; i++) if (F[i]) N.setXYZ(i, face.n.x, face.n.y, face.n.z);
  }
  g.setAttribute('flat', new THREE.BufferAttribute(F, 1));
  return g;
}
function rockMat(kit, u) {
  return std(
    { roughness: 0.9 },
    {
      key: 'crag',
      uniforms: { ...u, uA: { value: kit.tx.concrete.c }, uB: { value: kit.tx.concrete.n }, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nattribute float flat_; varying vec3 vOP, vON; varying float vFl;'],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            #include <begin_vertex>
            vOP = position;
            vON = normal;
            vFl = flat_;
            #ifdef USE_INSTANCING
            vOP = ( instanceMatrix * vec4( position, 1. ) ).xyz;
            vON = mat3( instanceMatrix ) * normal;
            #endif
          `,
        ],
      ],
      frag: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec3 vOP, vON;
            varying float vFl;
            uniform sampler2D uA, uB, uMk;
            uniform mat4 uFace;
            uniform vec4 uFs;
            uniform vec3 uCore;
            uniform float uGlow, uLit, uT;
            uniform vec4 uCl[6];
            float rR, rV;
            vec3 rB;
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              vec3 f_ = ( uFace * vec4( vOP, 1. ) ).xyz;
              if ( vFl > .5 && abs( f_.x ) < uFs.x * .5 && abs( f_.y ) < uFs.y * .5
                  && texture2D( uMk, f_.xy / uFs.xy + .5 ).r > .5 ) discard;
              vec3 w = pow( abs( normalize( vON ) ), vec3( 5. ) );
              w /= w.x + w.y + w.z;
              vec3 q = vOP * .34, r = vOP * 1.35;
              vec3 c = texture2D( uA, q.zy ).rgb * w.x + texture2D( uA, q.xz ).rgb * w.y + texture2D( uA, q.xy ).rgb
                  * w.z, d = texture2D( uA, r.zy ).rgb * w.x + texture2D( uA, r.xz ).rgb * w.y
                  + texture2D( uA, r.xy ).rgb * w.z;
              vec3 bx = texture2D( uB, q.zy ).xyz * 2. - 1., by = texture2D( uB, q.xz ).xyz * 2. - 1.,
                  bz = texture2D( uB, q.xy ).xyz * 2. - 1., ex = texture2D( uB, r.zy ).xyz * 2. - 1.,
                  ey = texture2D( uB, r.xz ).xyz * 2. - 1., ez = texture2D( uB, r.xy ).xyz * 2. - 1.;
              bx += ex * .8;
              by += ey * .8;
              bz += ez * .8;
              rB = vec3( 0., bx.y, bx.x ) * w.x + vec3( by.x, 0., by.y ) * w.y + vec3( bz.xy, 0. ) * w.z;
              float n1 = texture2D( uNoise, vOP.xz * .07 + vOP.y * .05 ).r,
                  n2 = texture2D( uNoise, vOP.xy * .31 + vOP.z * .13 ).g,
                  n3 = texture2D( uNoise, vOP.zy * 1.3 + vOP.x ).g;
              float L = dot( c, vec3( .4 ) ) * 1.5 * ( .55 + dot( d, vec3( .4 ) ) * 1.4 );
              // dark slate with rusty beds: the crystals need something to shine against
              float bed_ = texture2D( uNoise, vec2( dot( vOP, vec3( .22, .96, -.15 ) ) * .23 + n1 * .12, .37 ) ).r;
              vec3 base = mix( vec3( .105, .112, .128 ), vec3( .23, .215, .20 ), smoothstep( .38, .66, n1 ) );
              base = mix( base, vec3( .27, .165, .10 ), smoothstep( .54, .66, bed_ * .7 + n2 * .3 ) * .6 );
              diffuseColor.rgb = base * ( .35 + L * 1.25 );
              {
                float k1 = abs( texture2D( uNoise, vOP.xy * vec2( .13, .21 ) + vOP.z * .11 ).r - .5 ),
                    k2 = abs( texture2D( uNoise, vOP.zy * vec2( .19, .34 ) + vOP.x * .17 + .3 ).g - .5 );
                diffuseColor.rgb *= 1. - ( 1. - vFl ) * ( .55 * smoothstep( .014, .002, k1 ) + .45
                    * smoothstep( .012, .002, k2 ) );
                rV = ( 1. - vFl ) * max( smoothstep( .009, .001, k1 ), .7 * smoothstep( .007, .001, k2 ) );
                diffuseColor.rgb *= .80 + .55 * smoothstep( .25, .8, n3 );
              }
              float cl_ = length( ( vOP - vec3( .1, 1.6, -.5 ) ) * vec3( 1., .55, 1. ) );
              diffuseColor.rgb *= mix( .45, 1., smoothstep( .9, 2.5, cl_ ) );
              float up = normalize( vON ).y;
              float moss = smoothstep( .52, .72, n1 * .5 + n3 * .35 + up * .22 ) * smoothstep( .15, .75, up );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .13, .15, .055 ) * ( .5 + 1.1 * n3 ),
                  moss * .8 * ( 1. - vFl ) );
              float lich = smoothstep( .60, .66, texture2D( uNoise, vOP.xy * .5 + vOP.z * .4 ).g * .6 + n2 * .4 );
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .50, .47, .34 ), lich * .14 * ( 1. - moss ) );
              float gr_ = texture2D( uNoise, vOP.xy * 1.7 ).a,
                  gq = texture2D( uNoise, vOP.xy * 1.9 + .3 ).g * .6 + texture2D( uNoise, vOP.xy * .12 + .7 ).r * .4;
              // the cut face is polished: near black, with grains of feldspar and a few flakes of mica
              diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( .019, .019, .018 ), vec3( .040, .039, .036 ),
                  smoothstep( .3, .75, gq ) ) + vec3( .07, .072, .066 ) * smoothstep( .84, .99, gr_ ), vFl );
              diffuseColor.rgb *= mix( .42, 1., smoothstep( -.15, .8, vOP.y ) );
              rR = mix( .92, .10, vFl );
              rB *= mix( 1., .012, vFl );
            }
          `,
        ],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = rR;'],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              vec3 gn = cross( dFdx( -vViewPosition ), dFdy( -vViewPosition ) );
              gn /= max( length( gn ), 1e-9 );
              normal = normalize( mix( normal, gn, .34 * ( 1. - vFl ) )
                  + ( viewMatrix * vec4( mat3( uRot ) * rB, 0. ) ).xyz * 1.15 );
            }
          `,
        ],
        ['#include <clipping_planes_pars_fragment>', '#include <clipping_planes_pars_fragment>\nuniform mat4 uRot;'],
        [
          '#include <lights_physical_fragment>',
          /* glsl */ `
            #include <lights_physical_fragment>
            if ( vFl > .5 ) {
              // polished: it mirrors the sky and, below a ridge line, the dark woods across the valley
              vec3 r_ = inverseTransformDirection( reflect( -normalize( vViewPosition ), normal ), viewMatrix );
              float a_ = atan( r_.z, r_.x ), n_ = textureLod( uNoise, vec2( a_ * .55, .21 ), 0. ).r * .16
                  + textureLod( uNoise, vec2( a_ * 3.1, .63 ), 0. ).g * .035;
              material.specularColor = vec3( mix( .035, .14, smoothstep( -.006, .012, r_.y - .405 - n_ ) ) );
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              // light from the cleft and from every cluster, falling off as it does from a glowing body
              vec3 v = uCore - vOP, N_ = normalize( vON );
              v.y = max( abs( v.y ) - 1.6, 0. ) * sign( v.y );
              float d2 = dot( v, v ), e = ( .25 + .75 * max( dot( N_, v * inversesqrt( d2 + .01 ) ), 0. ) ) * 9.
                  / ( 1. + d2 * .75 );
              for ( int i = 0; i < 6; i++ ) {
                vec3 c = uCl[ i ].xyz - vOP;
                float q = dot( c, c );
                e += uCl[ i ].w * ( .3 + .7 * max( dot( N_, c * inversesqrt( q + .01 ) ), 0. ) ) / ( .25 + q * 3. );
              }
              totalEmissiveRadiance = ( diffuseColor.rgb + .012 ) * vec3( .06, .82, .80 ) * uGlow * uLit * e * 2.2
                  * ( 1. - vFl * .8 );
              // veins of crystal in the cracks next to the cleft; the light runs outwards through them
              float dc = length( ( vOP - uCore ) * vec3( 1., .8, 1. ) ),
                  go = uT > 50. ? 1. : uT < 0. ? 0. : smoothstep( .0, .6, uT - .5 - dc * .35 ),
                  fr = uT > 50. || uT < 0. ? 0. : exp( -pow( abs( uT - .9 - dc * .35 ) * 2.2, 2. ) );
              totalEmissiveRadiance += vec3( .05, .85, .80 ) * uGlow * rV * smoothstep( 4.4, 1.8, dc )
                  * ( .10 + .55 * go + 1.8 * fr );
              if ( vFl > .5 ) {
                // light spilling out of the number over the polish, and the ground edge of the cut
                vec3 f_ = ( uFace * vec4( vOP, 1. ) ).xyz;
                vec2 q = f_.xy / uFs.xy + .5;
                float in_ = smoothstep( .5, .43, abs( q.x - .5 ) ) * smoothstep( .5, .36, abs( q.y - .5 ) );
                float a = textureLod( uMk, q, 5. ).r, b = textureLod( uMk, q, 6. ).r, c = textureLod( uMk, q, 1.6 ).r,
                    on = uT > 50. ? 1. : smoothstep( 2.7, 3.6, uT - ( f_.x + 1.8 ) * .22 );
                totalEmissiveRadiance += in_ * uGlow * mix( .12, 1., on )
                    * ( vec3( .02, .30, .30 ) * ( a * .8 + b * .5 ) + vec3( .35, 1., .95 ) * smoothstep( .02, .5, c )
                    * .55 );
              }
            }
          `,
        ],
      ],
    },
  );
}

// --- crystals: six-sided, with uneven terminations. The shader follows the view ray through the solid to its far
// faces.
function polytope(seed) {
  const R = rand(seed);
  const pl = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    pl.push([Math.cos(a), 0.018, Math.sin(a), 0.8 + R() * 0.24]);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const big = i % 2 ? 0.16 : 0;
    const s = 0.0165 + 0.007 * R();
    pl.push([Math.cos(a) * s, 0.105 + R() * 0.012, Math.sin(a) * s, 0.0]);
    const p = pl[pl.length - 1];
    p[3] = p[1] * (1.0 + (R() - 0.4) * 0.05 + big * 0.36);
  }
  pl.push([0, -1, 0, 0.0]);
  const N = pl.map((p) => {
    const l = Math.hypot(p[0], p[1], p[2]);
    return p.map((v) => v / l);
  });
  const P = [];
  const Q = [];
  for (let i = 0; i < N.length; i++) {
    const n = V(...N[i]);
    const u = (Math.abs(n.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0)).cross(n).normalize();
    const w = n.clone().cross(u);
    const c = n.clone().multiplyScalar(N[i][3]);
    let poly = [
      [-9, -9],
      [9, -9],
      [9, 9],
      [-9, 9],
    ].map(([a, b]) => c.clone().addScaledVector(u, a).addScaledVector(w, b));
    for (let j = 0; j < N.length && poly.length; j++)
      if (j !== i) {
        const m = V(...N[j]);
        const f = (p) => m.dot(p) - N[j][3];
        const o = [];
        for (let k = 0; k < poly.length; k++) {
          const a = poly[k];
          const b = poly[(k + 1) % poly.length];
          const fa = f(a);
          const fb = f(b);
          if (fa <= 0) o.push(a);
          if ((fa < 0 && fb > 0) || (fa > 0 && fb < 0)) o.push(a.clone().lerp(b, fa / (fa - fb)));
        }
        poly = o;
      }
    for (let k = 1; k < poly.length - 1; k++)
      for (const p of [poly[0], poly[k], poly[k + 1]]) {
        P.push(p.x, p.y, p.z);
        Q.push(n.x, n.y, n.z);
      }
  }
  return { P, Q, planes: N.slice(0, 12).map((p) => new THREE.Vector4(...p)) };
}
const GROW = /* glsl */ `
  attribute vec4 iP, iQ, iS;
  uniform float uT; // iP: base + delay · iQ: rotation · iS: radius, length, size before the moment, seed
  vec3 qr( vec4 q, vec3 v ) { return v + 2. * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
  float gr() {
    float t = clamp( ( uT - iP.w ) / 1.1, 0., 1. ) - 1.;
    float e = 1. + t * t * ( 2.4 * t + 1.4 );
    return mix( iS.z, 1., uT > 50. ? 1. : uT <= iP.w ? 0. : e );
  }
`;
function crystalMats(poly, u) {
  const m = std(
    { color: 0x000000, roughness: 0.07 },
    {
      key: 'crystal',
      uniforms: { ...u, uPl: { value: poly.planes }, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vL; varying vec4 vQ, vS; varying float vH;' + GROW],
        [
          '#include <beginnormal_vertex>',
          /* glsl */ `
            float g_ = gr();
            vec3 sc_ = vec3( iS.x * mix( .6, 1., g_ ), iS.y * g_, iS.x * mix( .6, 1., g_ ) );
            vec3 objectNormal = qr( iQ, normalize( normal / sc_ ) );
          `,
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            vec3 transformed = iP.xyz + qr( iQ, position * sc_ );
            vL = position;
            vQ = iQ;
            vS = vec4( sc_.xy, iP.w, iS.w );
            vH = transformed.y;
          `,
        ],
      ],
      frag: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec3 vL;
            varying vec4 vQ, vS;
            varying float vH;
            uniform vec4 uPl[12];
            uniform mat4 uRot;
            uniform float uGlow, uT;
            vec3 qr( vec4 q, vec3 v ) { return v + 2. * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
            float leave( vec3 o, vec3 d, out vec3 n ) {
              float t = 1e5;
              n = vec3( 0., 1., 0. );
              for ( int i = 0; i < 12; i++ ) {
                float k = dot( uPl[ i ].xyz, d );
                if ( k > 1e-5 ) {
                  float s = ( uPl[ i ].w - dot( uPl[ i ].xyz, o ) ) / k;
                  if ( s > 1e-4 && s < t ) {
                    t = s;
                    n = uPl[ i ].xyz;
                  }
                }
              }
              if ( d.y < 0. ) t = min( t, max( ( o.y + .02 ) / -d.y, 0. ) );
              return t;
            }
            vec3 cEm;
            vec3 cN;
            float h1( float n ) { return fract( sin( n * 91.17 ) * 4373.11 ); }
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              vec3 s3 = vS.xyx;
              vec4 qi = vec4( -vQ.xyz, vQ.w );
              mat3 G = mat3( uRot );
              vec3 Vw = normalize( vWPos - cameraPosition ), Vl = qr( qi, Vw * G );
              vec3 fn = vec3( 0. );
              float a1 = -9., a2 = -9.;
              for ( int i = 0; i < 12; i++ ) {
                float e = dot( uPl[ i ].xyz, vL ) - uPl[ i ].w;
                if ( e > a1 ) {
                  a2 = a1;
                  a1 = e;
                  fn = uPl[ i ].xyz;
                } else a2 = max( a2, e );
              }
              vec3 Nl = normalize( fn / s3 );
              float id = dot( fn, vec3( 3.1, 1.7, 5.3 ) ) + vS.w * 9., gy = vL.y * vS.y;
              // growth steps: faint, wide waves across a face, nothing that looks like water
              Nl = normalize( Nl + vec3( fn.z, .4, -fn.x ) * ( textureLod( uNoise, vL.xz * .21 + gy * .035 + vS.w,
                  1. ).r - .5 ) * .10 );
              cN = Nl;
              vec3 d = refract( Vl, Nl, .66 ), n1, n2, o = vL;
              if ( dot( d, d ) < .1 ) d = Vl;
              float t1 = leave( o, d / s3, n1 );
              vec3 p1 = o + d / s3 * t1;
              float i1 = h1( dot( n1, vec3( 5.3, 2.9, 3.7 ) ) + vS.w ); // every far facet is a mirror of its own
              n1 = normalize( n1 / s3 );
              vec3 out1 = refract( d, -n1, 1.5 ), d2 = reflect( d, n1 );
              bool tir = dot( out1, out1 ) < .1;
              float t2 = leave( p1 - n1 * .001, d2 / s3, n2 );
              float i2 = h1( dot( n2, vec3( 4.1, 3.3, 6.1 ) ) + vS.w );
              n2 = normalize( n2 / s3 );
              vec3 out2 = refract( d2, -n2, 1.5 );
              if ( dot( out2, out2 ) < .1 ) out2 = reflect( d2, n2 );
              vec3 sig = vec3( 1.7, .30, .33 ) * ( .7 + .6 * vS.w );
              vec3 w1 = G * qr( vQ, tir ? d2 : out1 ), w2 = G * qr( vQ, out2 );
              vec3 e1 = tir ? vec3( 0. ) : skyReflect( w1, .12 ), e2 = skyReflect( w2, .15 );
              // the sun seen through a facet: narrow, so it wanders from face to face with the camera
              e1 += uSunCol * ( tir ? 0. : pow( max( dot( w1, uSunDir ), 0. ), 9. ) * .5 );
              e2 += uSunCol * pow( max( dot( w2, uSunDir ), 0. ), 14. ) * .8;
              vec3 body = e1 * exp( -sig * t1 ) * ( .30 + 1.0 * i1 * i1 ) + e2 * exp( -sig * ( t1 + t2 ) )
                  * ( tir ? .95 : .25 ) * ( .25 + 1.3 * i2 * i2 );
              float sh = sunShadow( vWPos, vec3( 0., 1., 0. ) );
              vec3 lit = uSunCol * ( .10 + .28 * sh ) * .32 + skyIrradiance( vec3( 0., 1., 0. ) ) * .30
                  + lampLight( vWPos, G * qr( vQ, Nl ), .6 ) * .3;
              // the way through the stone, five steps: milk and light gather on the axis and at the foot
              float milk = 0., core = 0.;
              float y0 = .12 + .17 * smoothstep( 1.5, 3.5, vS.y ); // the big ones stand deep in the rock
              for ( int i = 0; i < 5; i++ ) {
                vec3 q = vL + ( p1 - vL ) * ( float( i ) + .5 ) * .2;
                float a = exp( -dot( q.xz, q.xz ) * 4.6 ), f = exp( -max( q.y - y0, 0. ) * 3.8 );
                vec3 m = q * s3;
                float c = textureLod( uNoise, m.xy * vec2( .33, .17 ) + m.z * .21 + vS.w, 1. ).r,
                    e = textureLod( uNoise, m.zy * vec2( 1.1, .43 ) + m.x * .5 + vS.w * 3., 3.5 ).g;
                float cl = smoothstep( .46, .70, c * .55 + e * .45 );
                milk += f * ( .22 + .8 * cl ) + cl * .10;
                core += a * f * ( .7 + 1.1 * cl ) + a * .035 * ( 1. + 3. * cl );
              }
              float thick = 1. - exp( -t1 * 1.7 / max( vS.x, .06 ) );
              milk *= .2 * thick;
              core *= .2 * thick;
              // healed cracks: planes across the stone that flash when they hand the light on to the eye
              vec3 fr = vec3( 0. );
              for ( int i = 0; i < 3; i++ ) {
                float k = float( i ) + vS.w * 17., a = h1( k ) * 6.28;
                vec3 n = normalize( vec3( cos( a ), .55 + h1( k + 3. ), sin( a ) ) );
                float t = ( ( .12 + .22 * float( i ) + .16 * h1( k + 5. ) ) * vS.y * n.y - dot( vL * s3, n ) )
                    / dot( d, n );
                if ( t < 0. || t > t1 ) continue;
                vec3 q = vL * s3 + d * t, u = normalize( cross( n, vec3( 0., 1., 0. ) ) );
                vec2 uv = vec2( dot( q, u ), dot( q, cross( n, u ) ) ) / vS.x;
                // a smooth tongue of a crack: soft towards one side, a bright lip on the other
                float m = textureLod( uNoise, uv * .085 + k, 0. ).r, g = textureLod( uNoise, uv * .05 + k + .5, 0. ).r;
                float lip = smoothstep( .46, .52, m ) * smoothstep( .66, .52, m );
                m = lip * ( .35 + .9 * smoothstep( .62, .52, m ) );
                float fl = pow( abs( dot( qr( qi, uSunDir * G ), reflect( d, n ) ) ), 5. );
                vec3 ir = .62 + .38 * cos( vec3( 0., 2.1, 4.2 ) + g * 16. + dot( d, n ) * 7. );
                fr += m * exp( -sig * t * .7 ) * mix( vec3( .8, 1., 1. ), ir, .55 ) * ( .16 + 1.5 * fl );
              }
              body *= .55 + .85 * h1( id );
              vec3 teal = mix( vec3( .05, .50, .56 ), vec3( .55, .97, .93 ), clamp( milk * 1.5, 0., 1. ) );
              body = mix( body, lit * teal * 1.1, clamp( milk * 1.25, 0., .85 ) ) + lit * fr * thick;
              // edges are ground a little round: a bright line, brighter on the side of the light
              float px_ = fwidth( a2 ), ed = smoothstep( -.011 - px_, -.002, a2 ), eg = smoothstep( -.20, 0., a2 );
              float sd = .35 + .65 * max( dot( G * qr( vQ, Nl ), uSunDir ), 0. );
              // on the little ones a line one pixel wide must not shout
              float en = smoothstep( .35, .68, textureLod( uNoise, vL.xy * vec2( .16, .23 ) + id * .37, 0. ).r ),
                  ew = min( 1., .02 / px_ );
              body += lit * vec3( .66, 1., .97 ) * ( ed * ew * ( .10 + en ) * sd * 1.6 + eg * eg * .09 );
              // what the ground sends up: a front that climbs from the soil to the tips and leaves the stone alight
              float up = uT > 50. ? 99. : uT < 1.2 ? -9. : ( uT - 1.55 ) * 3.9, fd = up - vH,
                  on = smoothstep( -.2, 1.6, fd ), fr1 = uT > 50. ? 0. : exp( -fd * fd * 1.6 ),
                  idle = .84 + .16 * sin( uTime * .9 - vS.z * 2.6 - vH * 1.1 );
              float lv = mix( .22, 1., on ) * idle * mix( 1., .85, uNight );
              vec3 gc = mix( vec3( .0, .30, .46 ), vec3( .06, .96, .82 ), clamp( core * 2., 0., 1. ) );
              gc = mix( gc, vec3( .80, 1., .94 ), smoothstep( .40, 1.0, core ) * .9 );
              cEm = body + uGlow * ( gc * core * ( 4.2 * lv + 4.5 * fr1 ) + vec3( .12, .85, .80 )
                  * ( ed * ew * ( .15 + .6 * en ) + eg * eg * .22 ) * exp( -vL.y * 1.8 ) * ( lv + 2.2 * fr1 )
                  + vec3( .10, .80, .74 ) * fr1 * thick * ( .45 + ed + .5 * eg ) );
              // sparks: small faces in the skin of the crystal, each awake for its own narrow range of views
              {
                vec2 u = vec2( dot( vL * s3, normalize( vec3( fn.z, 0., -fn.x ) + 1e-4 ) ), gy ) * 8. + id * 3.;
                vec2 ce = floor( u ), f = fract( u ) - .5;
                float r = h1( ce.x * 1.31 + ce.y * 7.77 + id ), w = max( fwidth( u.x ), fwidth( u.y ) );
                float ph = dot( Vw, vec3( 71., 113., 57. ) * ( r + .4 ) ) + r * 60. + uTime * .35;
                float sp = pow( .5 + .5 * sin( ph ), 40. ) * step( .945, r );
                cEm += ( lit * 6. + uGlow * .8 ) * sp * smoothstep( .08 + w, .0, length( f - ( r - .97 ) * 8. ) );
              }
              diffuseColor.rgb = vec3( 0. );
            }
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          'normal = normalize( ( viewMatrix * vec4( mat3( uRot ) * qr( vQ, cN ), 0. ) ).xyz );',
        ],
        ['#include <emissivemap_fragment>', 'totalEmissiveRadiance = cEm;'],
        [
          '#include <lights_physical_fragment>',
          /* glsl */ `
            #include <lights_physical_fragment>
            material.specularColor = vec3( .055 );
            material.specularF90 = 1.;
          `,
        ],
      ],
    },
  );
  const d = new THREE.ShaderMaterial({
    uniforms: u,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2.2,
    polygonOffsetUnits: 3,
    vertexShader:
      GROW +
      /* glsl */ `
        void main(){
          float g_ = gr();
          vec3 s = vec3( iS.x * mix( .6, 1., g_ ), iS.y * g_, iS.x * mix( .6, 1., g_ ) );
          gl_Position = projectionMatrix * modelViewMatrix * vec4( iP.xyz + qr( iQ, position * s ), 1. );
          gl_Position.z = max( gl_Position.z, -gl_Position.w );
        }
      `,
    fragmentShader: 'void main(){ gl_FragColor = vec4( 1. ); }',
  });
  return [m, d];
}

export function build(W, g) {
  const kit = W.kit;
  const R = rand(1442);
  const root = new THREE.Group();
  g.add(root);
  // ---- blocks. The front one is cut flat for the number.
  const fn = V(-0.1, 0.27, 1).normalize();
  const F = { x: 0.35, y: 0.55, z: 3.35, d: 1.42 };
  const u = {
    uT: { value: -1 },
    uLit: { value: 0.4 },
    uRot: { value: g.matrixWorld },
    uCore: { value: V(0.1, 2.4, -0.2) },
    // clusters that light the stone around them: place, strength
    uCl: {
      value: [
        [-5.2, 1.6, 2.7, 0.8],
        [5.4, 1.4, 3.0, 0.7],
        [-2.9, 0.6, 4.6, 0.7],
        [4.6, 0.6, 4.7, 0.6],
        [-7, 0.6, 0.1, 0.8],
        [6.9, 0.6, -0.6, 0.8],
      ].map((v) => new THREE.Vector4(...v)),
    },
    uMk: { value: null },
    uFace: { value: new THREE.Matrix4() },
    uFs: { value: new THREE.Vector4(4.4, 1.9, 0, 0) },
  };
  const B = [
    [[-3.7, 1.0, -0.9], [2.7, 4.3, 3.1], 46, 11, 0.4, 0.16],
    [[3.75, 0.8, -1.1], [2.7, 3.5, 3.0], 38, 23, 1.7, -0.17],
    [[0.2, 0.3, -4.5], [3.9, 3.1, 2.2], 32, 37, 0.2, 0],
    [[F.x, F.y, F.z], [3.0, 2.15, 2.0], 40, 41, 0, 0, true],
    [[-5.6, 0.1, 2.5], [1.6, 1.25, 1.5], 26, 53, 2, 0],
    [[5.7, 0.0, 2.3], [1.45, 1.05, 1.6], 24, 61, 1, 0],
    [[-6.4, 0, -3.4], [1.3, 1.2, 1.5], 16, 71, 0.6, 0],
    [[6.3, 0.1, -3.7], [1.4, 1.5, 1.2], 16, 83, 2.6, 0],
  ];
  const parts = [];
  const P = [];
  const N = [];
  const Fl = [];
  const I = [];
  const solids = [];
  for (const [at, size, n, seed, ry, rz, cut] of B) {
    const G = boulder(size, n, seed, cut ? { face: { n: fn, d: F.d }, rough: 0.8 } : {});
    const m = mat4(...at, ry, 0, rz);
    G.applyMatrix4(m);
    parts.push(G);
    const o = P.length / 3;
    for (const v of G.attributes.position.array) P.push(v);
    for (const v of G.attributes.normal.array) N.push(v);
    for (const v of G.attributes.flat.array) Fl.push(v);
    for (const i of G.index.array) I.push(i + o);
    solids.push([at[0], at[2], Math.max(size[0], size[2]) * 0.8]);
  }
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  rg.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  rg.setAttribute('flat_', new THREE.Float32BufferAttribute(Fl, 1));
  rg.setIndex(I);
  const rm = rockMat(kit, u);
  const rock = new THREE.Mesh(rg, rm);
  kit.shadows.add(rock);
  rock.layers.enable(REFLECT_LAYER);
  root.add(rock);
  // ---- the number: glyph shapes cut out of the face by the shader, with real walls behind and crystal set into them
  const fx = V(0, 1, 0).cross(fn).normalize();
  const fy = fn.clone().cross(fx);
  const fc = V(F.x, F.y, F.z).addScaledVector(fn, F.d).addScaledVector(fy, 0.52).addScaledVector(fx, -0.05);
  const fm = new THREE.Matrix4().makeBasis(fx, fy, fn).setPosition(fc);
  u.uFace.value.copy(fm).invert();
  const cw = 1024;
  const ch = 442;
  const cap = 1.12;
  const px = cw / 4.4;
  const fs = (cap * px) / 0.72;
  const draw = (c) => {
    c.font = `800 ${fs}px ${FONT}`;
    c.letterSpacing = '20px';
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.fillText('1442', cw / 2 + 10, ch / 2 + (cap * px) / 2);
  };
  const mk = canvasTex(cw, ch, (c, w, h) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff';
    draw(c);
  });
  u.uMk.value = mk;
  const sh = shapes(
    trace(
      (c) => {
        c.scale(0.5, 0.5);
        draw(c);
      },
      cw / 2,
      ch / 2,
      0.3,
    ),
    2 / px,
    cw / 4,
    ch / 4,
  );
  const wall = join(sh.map((s) => ext(s, 0.44, 0)));
  const fill = join(sh.map((s) => ext(s, 0.14, 0.03, { seg: 1 })));
  const num = new THREE.Group();
  num.matrixAutoUpdate = false;
  num.matrix.copy(fm);
  root.add(num);
  const wm = std(
    { color: 0x14181b, roughness: 0.35, side: THREE.BackSide },
    {
      key: 'cutwall',
      uniforms: { ...u, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vOP;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;'],
      ],
      frag: [
        ['#include <common>', '#include <common>\nvarying vec3 vOP; uniform float uGlow, uT;'],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              // the floor of the cut glows, so its walls are bright below and dark at the lip
              float h = clamp( ( .22 - vOP.z ) / .24, 0., 1. ),
                  on = uT > 50. ? 1. : smoothstep( 2.7, 3.6, uT - ( vOP.x + 1.8 ) * .22 ),
                  n = texture2D( uNoise, vOP.xy * vec2( .7, .5 ) + vOP.z ).g;
              totalEmissiveRadiance = mix( vec3( .0, .10, .12 ), vec3( .05, .85, .80 ), h * h ) * uGlow
                  * mix( .10, 1., on ) * ( .10 + .9 * h ) * ( .55 + .6 * n );
            }
          `,
        ],
      ],
    },
  );
  const wl = new THREE.Mesh(wall, wm);
  wl.position.z = -0.22;
  num.add(wl);
  const nm = std(
    { color: 0x0b3d42, roughness: 0.12 },
    {
      key: 'inlay',
      uniforms: { ...u, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vOP;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position;'],
      ],
      frag: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec3 vOP;
            uniform float uGlow, uT;
            uniform sampler2D uMk;
            uniform vec4 uFs;
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 V_ = normalize( vViewPosition );
              // two layers below the surface slide against each other: depth, clouds and bright threads
              vec2 q = vOP.xy - V_.xy * .30, r = vOP.xy - V_.xy * .12;
              float a = texture2D( uNoise, q * vec2( .16, .30 ) ).r,
                  b = texture2D( uNoise, q * vec2( .30, .11 ) + .4 ).g, c = texture2D( uNoise, r * vec2( .5, .2 ) ).g,
                  th = smoothstep( .030, .004, abs( texture2D( uNoise, r * vec2( .55, .8 ) + .2 ).r - .5 ) );
              float on = uT > 50. ? 1. : smoothstep( 2.7, 3.6, uT - ( vOP.x + 1.8 ) * .22 ),
                  fl = uT > 50. ? 0. : exp( -pow( abs( uT - 3.2 - ( vOP.x + 1.8 ) * .22 ) * 2.4, 2. ) );
              float k = smoothstep( .32, .68, a * .6 + b * .5 );
              // brightest along the middle of each stroke, deeper in colour towards the walls
              float mid = smoothstep( .30, .95, textureLod( uMk, vOP.xy / uFs.xy + .5, 4.3 ).r );
              vec3 cc = mix( vec3( .0, .56, .60 ), vec3( .34, 1., .92 ), clamp( k * .35 + mid * 1.2 - .30, 0., 1. ) );
              totalEmissiveRadiance = cc * uGlow * ( mix( .10, 1.7, on ) * ( .5 + .4 * c + .6 * mid + .4 * th ) + fl
                  * 2.2 );
            }
          `,
        ],
      ],
    },
  );
  const fl = new THREE.Mesh(fill, nm);
  fl.position.z = -0.34;
  num.add(fl);
  // ---- crystals
  const poly = [polytope(5), polytope(19)];
  const L = [[], []];
  const up = V(0, 1, 0);
  const add = (p, dir, r, len, pre, delay, k = R() < 0.5 ? 0 : 1) => {
    const q = new THREE.Quaternion()
      .setFromUnitVectors(up, dir.clone().normalize())
      .multiply(new THREE.Quaternion().setFromAxisAngle(up, R() * 6.28));
    L[k].push([p.x, p.y, p.z, delay, q.x, q.y, q.z, q.w, r, len, pre, R()]);
  };
  for (const [x, z, tx, tz, r, len, d] of [
    [0.1, -0.7, 0.07, 0.02, 0.98, 8.9, 0.9],
    [-0.95, -0.3, -0.36, 0.08, 0.76, 7.0, 1.05],
    [1.15, -0.5, 0.42, 0.1, 0.7, 6.7, 1.15],
    [0.55, 0.45, 0.16, 0.24, 0.5, 4.7, 1.3],
    [-0.55, 0.65, -0.16, 0.3, 0.44, 4.2, 1.35],
    [-1.5, -1.3, -0.48, -0.18, 0.55, 5.0, 1.25],
    [1.7, -1.5, 0.52, -0.2, 0.5, 5.0, 1.3],
    [0.2, -1.9, 0.02, -0.38, 0.62, 5.6, 1.2],
    [-1.45, 0.6, -0.66, 0.34, 0.36, 3.7, 1.5],
    [1.6, 0.6, 0.72, 0.36, 0.38, 3.8, 1.5],
    [0.95, 1.05, 0.4, 0.62, 0.27, 2.9, 1.65],
    [-0.2, 1.25, -0.02, 0.62, 0.25, 2.6, 1.7],
    [-1.0, 1.25, -0.46, 0.66, 0.24, 2.5, 1.75],
    [-0.75, -2.6, -0.2, -0.75, 0.4, 3.9, 1.5],
    [1.1, -2.6, 0.32, -0.7, 0.36, 3.6, 1.55],
    [0.75, -0.05, 0.12, 0.1, 0.34, 6.1, 1.45],
    [-0.35, 0.05, -0.1, 0.13, 0.3, 5.5, 1.5],
  ])
    add(V(x, -0.3, z), V(tx, 1, tz), r, len + 0.3, 0.6 + R() * 0.08, d);
  // a crust of small ones on the rock faces that look into the cleft
  const px0 = rg.attributes.position;
  const nx0 = rg.attributes.normal;
  const p = V();
  const q = V();
  const c0 = V(0.1, 1.4, -0.4);
  let guard = 0;
  const crust = (n, test, rr, pre, dly) => {
    let k = 0;
    while (k < n && guard++ < 60000) {
      const i = Math.floor(R() * px0.count);
      if (Fl[i]) continue;
      p.fromBufferAttribute(px0, i);
      q.fromBufferAttribute(nx0, i);
      if (p.y < 0.05 || !test(p, q)) continue;
      const s = rr * (0.45 + R() * R() * 1.3);
      const dir = q
        .clone()
        .addScaledVector(up, 0.35)
        .add(V(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(0.75));
      add(
        p.clone().addScaledVector(q, -s * 0.8),
        dir,
        s,
        s * (3.0 + R() * 4),
        pre,
        dly + R() * 0.5 + p.distanceTo(c0) * 0.18,
      );
      k++;
    }
  };
  crust(
    170,
    (a, n) =>
      Math.hypot(a.x - 0.1, a.z + 0.4) < 2.7 && n.dot(V(0.1 - a.x, 0.4, -0.4 - a.z).normalize()) > 0.35 && a.y < 3.6,
    0.13,
    0.72,
    1.4,
  );
  crust(26, (a, n) => a.x < -4.2 && a.z > 1.6 && n.y > 0.2 && Math.hypot(a.x + 5.2, a.z - 2.6) < 0.8, 0.12, 0.65, 1.8);
  crust(22, (a, n) => a.x > 4.6 && a.z > 1.4 && n.y > 0.1 && Math.hypot(a.x - 5.4, a.z - 2.9) < 0.9, 0.11, 0.65, 1.9);
  // clusters breaking out of the soil
  const spots = []; // x, z, reach, the moment they light up
  for (const [x, z, n, s] of [
    [-2.9, 4.6, 9, 0.21],
    [4.6, 4.7, 8, 0.19],
    [-7.0, 0.1, 8, 0.24],
    [6.9, -0.6, 8, 0.25],
    [-3.6, -6.4, 7, 0.24],
    [3.9, -6.7, 7, 0.22],
    [-5.0, 5.4, 5, 0.12],
    [2.7, 6.5, 5, 0.1],
  ]) {
    spots.push(new THREE.Vector4(x, z, 0.35 + s * 3.2, 1.6 + Math.hypot(x, z) * 0.06));
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28;
      const r = Math.sqrt(R()) * s * 2.6;
      const X = x + Math.cos(a) * r;
      const Z = z + Math.sin(a) * r;
      const k = s * (0.5 + 0.8 * R()) * (1.25 - (r / (s * 2.6)) * 0.6);
      add(
        V(X, W.ground(X, Z) - 0.12, Z),
        V(((Math.cos(a) * r) / s) * 0.26 + (R() - 0.5) * 0.3, 1, ((Math.sin(a) * r) / s) * 0.26 + (R() - 0.5) * 0.3),
        k,
        k * (4 + R() * 3.5),
        0.42,
        1.8 + Math.hypot(x, z) * 0.12 + R() * 0.3,
      );
    }
  }
  let lan;
  // ---- somebody was collecting samples: crate, hammer, loupe on a notebook, lantern
  {
    const b = new Builder(kit);
    const X = 4.2;
    const Z = 5.9;
    const Y = W.ground(X, Z);
    const wood = [0.42, 0.28, 0.15];
    b.push(X, Y, Z, -0.42);
    for (const y of [0.09, 0.24, 0.39]) {
      for (const f of [-1, 1]) {
        b.box(
          'matte',
          0.92,
          0.12,
          0.022,
          [0, y, f * 0.3],
          wood.map((v) => v * (0.85 + R() * 0.3)),
          0.006,
        );
        b.box(
          'matte',
          0.022,
          0.12,
          0.58,
          [f * 0.45, y, 0],
          wood.map((v) => v * (0.85 + R() * 0.3)),
          0.006,
        );
      }
    }
    for (const x of [-1, 1])
      for (const z of [-1, 1]) b.box('matte', 0.045, 0.45, 0.045, [x * 0.425, 0.225, z * 0.275], wood, 0.006);
    b.box('matte', 0.9, 0.02, 0.58, [0, 0.05, 0], wood, 0.004);
    b.box('matte', 0.86, 0.26, 0.54, [0, 0.17, 0], [0.34, 0.27, 0.15], 0.06, 2);
    b.beam('matte', [0.62, 0.02, 0.42], [0.5, 0.62, 0.26], 0.032, 0.042, [0.5, 0.33, 0.17], 0.014);
    b.add(
      'steel',
      ext(
        [
          [-0.17, 0.012],
          [-0.06, 0.03],
          [0.1, 0.03],
          [0.1, -0.028],
          [-0.06, -0.026],
        ],
        0.045,
        0.006,
      ),
      [0.495, 0.64, 0.253, 0.5, 0, 0.05],
      0x8b8d8e,
    );
    b.pop();
    b.push(X - 1.0, W.ground(X - 1, Z + 0.25), Z + 0.25, 0.5);
    b.add(
      'steel',
      turn(
        [
          [0, 0],
          [0.11, 0],
          [0.115, 0.02],
          [0.1, 0.06],
          [0.07, 0.07],
          [0.07, 0.08],
          [0, 0.08],
        ],
        20,
      ),
      [0, 0, 0],
      0x7c5a2a,
    );
    b.add(
      'lan',
      turn(
        [
          [0.055, 0],
          [0.068, 0.06],
          [0.062, 0.13],
          [0.045, 0.16],
        ],
        18,
      ),
      [0, 0.08, 0],
      [1, 0.62, 0.26],
    );
    b.add(
      'steel',
      turn(
        [
          [0.05, 0],
          [0.085, 0.01],
          [0.06, 0.05],
          [0.03, 0.09],
          [0, 0.09],
        ],
        20,
      ),
      [0, 0.24, 0],
      0x7c5a2a,
    );
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * 6.283 + 0.4;
      b.add('steel', cyl(0.005, 0.005, 0.18, 6, 0.001), [Math.cos(a) * 0.082, 0.07, Math.sin(a) * 0.082], 0x6a4c22);
    }
    b.pop();
    lan = kit.glow(1.2);
    b.build(root, { from: 0, to: 1, mats: { lan } });
    for (let i = 0; i < 5; i++)
      add(
        _p.set(X + (i - 2) * 0.13, Y + 0.24, Z + (R() - 0.5) * 0.25).clone(),
        V((R() - 0.5) * 1.2, 1, (R() - 0.5) * 1.2),
        0.05 + R() * 0.03,
        0.24 + R() * 0.14,
        1,
        2.6,
      );
    W.lamp(X - 1, 0.6, Z + 0.25, 4, 0.5);
    W.solid(X, Z, 0.6);
  }
  L.forEach((l, k) => {
    const G = new THREE.InstancedBufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(poly[k].P, 3));
    G.setAttribute('normal', new THREE.Float32BufferAttribute(poly[k].Q, 3));
    const A = new Float32Array(l.length * 4);
    const Q2 = A.slice();
    const S = A.slice();
    l.forEach((o, i) => {
      A.set(o.slice(0, 4), i * 4);
      Q2.set(o.slice(4, 8), i * 4);
      S.set(o.slice(8, 12), i * 4);
    });
    for (const [n, d] of [
      ['iP', A],
      ['iQ', Q2],
      ['iS', S],
    ])
      G.setAttribute(n, new THREE.InstancedBufferAttribute(d, 4));
    G.instanceCount = l.length;
    const [m, d] = crystalMats(poly[k], u);
    const M = new THREE.Mesh(G, m);
    M.frustumCulled = false;
    M.layers.enable(REFLECT_LAYER);
    kit.shadows.add(M, { material: d, from: 0, to: 2 });
    root.add(M);
  });
  // ---- rubble that fell when the rock split
  {
    const G = boulder([1, 0.72, 0.9], 5, 97, { planes: 11, rough: 0.5 });
    G.deleteAttribute('flat');
    G.setAttribute('flat_', new THREE.Float32BufferAttribute(new Float32Array(G.attributes.position.count), 1));
    const M = [];
    let k = 0;
    while (M.length < 80 && k++ < 900) {
      const a = R() * 6.28;
      const r = 4.2 + R() * 4.6;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const s = 0.05 + 0.34 * R() ** 4;
      if (B.some(([o, sz]) => Math.hypot((x - o[0]) / sz[0], (z - o[2]) / sz[2]) < 0.82)) continue;
      M.push(mat4(x, W.ground(x, z) + s * 0.15, z, R() * 6, R() * 0.6, R() * 0.6, s));
    }
    root.add(instances(kit, G, rm, M, null, { from: 0, to: 1 }));
  }

  // glints: small stars on tips and edges that open and close as the eye moves past them
  {
    const n = 34;
    const A = new Float32Array(n * 4);
    const Z = new Float32Array(n * 2);
    const all = [...L[0], ...L[1]].filter((o) => o[9] > 0.9).sort((a, b) => b[9] - a[9]);
    const e = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const o = all[i < 22 ? i : Math.floor(R() * 9)];
      const a = Math.round(R() * 6) * 1.0472 + 0.5236;
      const tip = i < 22;
      const r = tip ? 0 : 1.05 * o[8];
      p.set(Math.cos(a) * r, (tip ? 0.99 : 0.45 + R() * 0.38) * o[9], Math.sin(a) * r);
      p.applyQuaternion(e.set(o[4], o[5], o[6], o[7]));
      A.set([p.x + o[0], p.y + o[1], p.z + o[2], 1.55 + (p.y + o[1]) / 3.9], i * 4);
      Z.set([0.16 + 0.26 * Math.min(1, o[8]) * (0.6 + R() * 0.8), R()], i * 2);
    }
    const G = new THREE.InstancedBufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    G.setIndex([0, 1, 2, 0, 2, 3]);
    G.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4));
    G.setAttribute('iZ', new THREE.InstancedBufferAttribute(Z, 2));
    G.instanceCount = n;
    const m = new THREE.Mesh(
      G,
      new THREE.ShaderMaterial({
        uniforms: { ...U, ...u },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          attribute vec4 iA;
          attribute vec2 iZ;
          uniform float uT, uTime;
          varying vec2 vC;
          varying float vK;
          void main() {
            vec4 w = modelMatrix * vec4( iA.xyz, 1. );
            vec3 v = normalize( cameraPosition - w.xyz );
            float ph = dot( v, vec3( 61., 97., 43. ) * ( .5 + iZ.y ) ) + iZ.y * 70. + uTime * ( .35 + .4 * iZ.y );
            float burst = uT > 50. || uT < 0. ? 0. : exp( -pow( abs( uT - iA.w - .15 ) * 3., 2. ) );
            vK = max( pow( .5 + .5 * sin( ph ), 8. ) * ( uT > 50. ? 1. : smoothstep( 0., .4, uT - iA.w ) ), burst );
            vC = position.xy;
            vec4 q = viewMatrix * vec4( w.xyz + v * .25, 1. );
            q.xy += position.xy * iZ.x * ( .5 + .8 * vK ) * ( vK > .02 ? 1. : 0. );
            gl_Position = projectionMatrix * q;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uGlow;
          varying vec2 vC;
          varying float vK;
          void main() {
            vec2 a = abs( vC );
            float r = dot( vC, vC ), k = max( 0., 1. - r );
            float s = .012 / ( a.x + .012 ) * exp( -a.y * 4. ) + .012 / ( a.y + .012 ) * exp( -a.x * 4. )
                + exp( -r * 60. );
            gl_FragColor = vec4( vec3( .78, 1., .97 ) * uGlow * s * k * k * vK * 1.5, 1. );
          }
        `,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 24;
    root.add(m);
  }
  // the light they throw on the soil: one sheet over the clearing, brightest at the foot of each cluster
  {
    const G = new THREE.PlaneGeometry(18, 18, 30, 30).rotateX(-Math.PI / 2);
    const p = G.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, W.ground(p.getX(i), p.getZ(i)) + 0.035);
    const m = new THREE.Mesh(
      G,
      new THREE.ShaderMaterial({
        uniforms: { ...U, ...u, uSp: { value: spots } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: /* glsl */ `
          varying vec3 vP;
          void main() {
            vP = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. );
          }
        `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            uniform float uGlow, uT;
            uniform vec4 uSp[8];
            varying vec3 vP;
            void main() {
              float e = 0.;
              for ( int i = 0; i < 8; i++ ) {
                vec2 q = ( vP.xz - uSp[ i ].xy ) / uSp[ i ].z;
                float d = dot( q, q ), w = uT > 50. ? 1. : smoothstep( 0., .7, uT - uSp[ i ].w );
                e += ( .22 + .78 * w ) / ( 1. + d * d * 1.6 + d * 2.2 );
              }
              // measured from the middle of the plate, so that it ends before its own border
              e *= smoothstep( 9., 6.5, length( vP.xz ) );
              float n = texture2D( uNoise, vP.xz * .9 ).g, k = texture2D( uNoise, vP.xz * .17 ).r;
              e *= ( .4 + 1.76 * n * n ) * ( .7 + .6 * k );
              gl_FragColor = vec4( vec3( .03, .62, .58 ) * uGlow * e, 1. );
            }
          `,
      }),
    );
    root.add(m);
  }
  const lamp = W.light(0.2, 3.9, 2.6, 17, [0.1, 0.9, 0.86], 0.3, { day: 1 });
  const glowN = W.halo(0, 3.2, 0, 7, [0.05, 0.5, 0.46], 0);
  W.lamp(0, 3, 3, 13, 0.35, [0.25, 0.95, 0.85]);
  for (const [x, z, r] of solids) W.solid(x, z, r);
  W.solid(0, 0, 3);
  let T = -1;
  let puff = 0;
  let s1 = 0;
  // one takes a picture, one has a lamp in his hand to look into the cracks
  folk(W, g, [
    {
      x: 5.6,
      z: 5.5,
      at: [0.5, 2.5],
      she: 1,
      skin: 0x95603f,
      top: 0xc25a2c,
      topDo: 'jacket',
      legs: 0x3c3a36,
      legsDo: 'slim',
      hairDo: 'long',
      cap: 0xd8d0bc,
      pose: 'photo',
      has: 'phone',
      nod: -0.1,
    },
    {
      x: -6.5,
      z: 4.5,
      at: [-3.6, 0.6],
      skin: 0x86543a,
      top: 0x8a7a4a,
      legs: 0x3a4030,
      cap: 0xc9962c,
      pack: 0x3a4a52,
      pose: 'hang',
      has: 'lantern',
      leg: -1,
      nod: -0.1,
      sway: 0.008,
      set: {
        hands: [
          [0.185, 0.93, 0.075],
          [-0.24, 1.2, 0.4],
        ],
        palms: [null, [0.6, -0.8, 0]],
      },
    },
  ]);
  return {
    visit(w, instant) {
      if (T >= 0 && !instant) return;
      T = instant ? 99 : 0;
      u.uT.value = T;
      root.position.set(0, 0, 0);
      if (!instant) w.sound?.('pulse', 0, 1, 0, 1);
    },
    tick(dt) {
      const t = U.uTime.value;
      if (T >= 0 && T < 60) {
        const a = T;
        T += dt;
        if (T > 9) T = 99;
        u.uT.value = T;
        const hum = smooth(0, 0.5, T) * (1 - smooth(1.6, 3.0, T));
        root.position.set(Math.sin(t * 71) * 0.01 * hum, Math.sin(t * 93) * 0.008 * hum, Math.sin(t * 83) * 0.01 * hum);
        if (a < 1 && T >= 1) W.sound?.('crystal', 0, 3, 0, 1);
        if (a < 3.2 && T >= 3.2) W.sound?.('chime', 0, 2, 4, 0.9);
        if (T < 3.4 && (puff += dt) > 0.06) {
          puff = 0;
          s1 = (s1 + 1) % solids.length;
          if (s1 === 3) s1 = 4; // not from inside the number's stone: its flat face would slice the dust
          const [x, z, r] = solids[s1];
          const an = Math.random() * 6.28;
          _p.set(
            x * 0.9 + Math.cos(an) * r * 0.7,
            0.4 + Math.random() * 2.2,
            z * 0.9 + Math.sin(an) * r * 0.7,
          ).applyMatrix4(g.matrixWorld);
          W.fx.emit({
            x: _p.x,
            y: _p.y,
            z: _p.z,
            vy: 0.2,
            size: 0.35,
            grow: 0.7,
            life: 2.2,
            color: [0.5, 0.45, 0.38],
            alpha: 0.22,
            fall: 0.5,
          });
          if (T > 0.9) {
            const c = Math.random() * 6.28;
            _p.set(Math.cos(c) * 1.6, 1.5 + Math.random() * 3, Math.sin(c) * 1.6).applyMatrix4(g.matrixWorld);
            W.fx.emit({
              x: _p.x,
              y: _p.y,
              z: _p.z,
              vx: Math.cos(c) * 1.5,
              vy: 2.2,
              vz: Math.sin(c) * 1.5,
              size: 0.05,
              grow: 0,
              life: 1.5,
              color: [0.3, 1, 0.9],
              alpha: 1,
              glow: 2.6,
              kind: 1,
              fall: 2.4,
            });
          }
        }
      }
      const on = T < 0 ? 0 : smooth(0.8, 3, T);
      u.uLit.value = 0.16 + 0.36 * on;
      lan.userData.k.value = 0.5 + 1.6 * U.uNight.value;
      lamp.k = (0.26 + 0.34 * on) * (1 + 1.6 * (1 - U.uNight.value)) * (0.92 + 0.08 * Math.sin(t * 1.1));
    },
  };
}
const _p = new THREE.Vector3();
