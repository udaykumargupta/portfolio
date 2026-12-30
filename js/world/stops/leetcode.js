// LeetCode: a knight's great helm of gilded steel above the lake. 1,300 enamel tiles wind around its plinth; on arrival
// they fly up and write the peak rating.
import * as THREE from 'three';
import { std, U } from '../../gfx/shared.js';
import { Builder, V, rbox, ext, turn, cyl, ball, torus, trace, shapes, instances, lin, FONT } from '../kit.js';
import { spline, lerp, clamp, smooth, rand, easeOut } from './lib.js';
import { folk } from '../people.js';

// a phone shows less: held upright it needs a wider lens, on its side the picture moves right, clear of the list in the
// corner
const tall = () => innerWidth < innerHeight;
const flat = () => innerHeight < 500;
// a short phone, or one with browser bars: the card leaves only a strip, which needs a wider lens
const short = () => tall() && innerHeight < 700;
export const shot = {
  pos: [-5.2, 1.7, 22],
  hour: 10,
  get look() {
    return short() ? [0.1, 9.5, -3] : tall() ? [0.1, 10.4, -3] : flat() ? [-4.7, 9.6, -3] : [-0.1, 9.6, -3];
  },
  get fov() {
    return short() ? 84 : tall() ? 74 : 48;
  },
};
export const plan = {
  clear: [
    [0, 0, 27, 6],
    [6, -26, 16, 8],
  ],
  ground: [{ x: 0, z: 0, r: 11.4, kind: 'cobble', soft: 0.5 }],
};

const TOP = 2.1;
const HY = TOP + 0.92; // top of the plinth, bottom rim of the helm
const LIME = [0.6, 0.545, 0.455];
const LIME2 = [0.47, 0.43, 0.365];
const PALE = [0.68, 0.625, 0.53];
const SLATE = [0.2, 0.21, 0.23];

// ------------------------- the helm's surface: angle a (0 = front, + = its left) and height y → point, pushed out by o
const PROF = spline(
  [
    [0.9, -0.6],
    [0.945, 0],
    [1.0, 1.1],
    [1.012, 2.2],
    [0.985, 3.2],
    [0.9, 4.0],
    [0.735, 4.75],
    [0.5, 5.32],
    [0.24, 5.66],
    [0.02, 5.78],
  ],
  8,
);
const wide = (y) => {
  if (y <= PROF[0][1]) return PROF[0][0];
  for (let i = 1; i < PROF.length; i++)
    if (y <= PROF[i][1]) {
      const p = PROF[i - 1];
      const q = PROF[i];
      return lerp(p[0], q[0], (y - p[1]) / (q[1] - p[1]));
    }
  return 0.02;
};
function skin(a, y, o = 0) {
  a -= Math.round(a / (Math.PI * 2)) * Math.PI * 2;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const n = 2.3;
  const r = (Math.abs(s / 1.72) ** n + Math.abs(c / 2.08) ** n) ** (-1 / n);
  const k = wide(y);
  const keel =
    0.3 * Math.exp(-((a / 0.3) ** 2)) * smooth(4.6, 1.8, y) +
    0.05 * Math.exp(-(((Math.abs(a) - Math.PI) / 0.3) ** 2)) * smooth(5, 3, y);
  const R = r * k + keel + o;
  return V(s * R, y, c * R);
}
// lower edge dips at the front
const chin = (a) => -0.5 * Math.exp(-((a / 0.62) ** 2)) - 0.1 * Math.exp(-(((Math.abs(a) - Math.PI) / 0.9) ** 2));

/** A plate of sheet metal on that surface, cut into cells. kind(i, j) → 0 solid, 1 round hole, 2 cut away. */
function plate(u0, u1, nu, lo, hi, nv, { o = 0, th = 0.05, sub = 3, kind = () => 0, shape = skin, hole = 0.31 } = {}) {
  const P = [];
  const N = [];
  const I = [];
  const at = (s, t, d) => {
    const u = u0 + ((u1 - u0) * s) / nu;
    return shape(u, lerp(lo(u), hi(u), t / nv), o + d);
  };
  const e = 0.02;
  const put = (s, t, d, n) => {
    P.push(...at(s, t, d).toArray());
    N.push(n.x, n.y, n.z);
    return P.length / 3 - 1;
  };
  const nor = (s, t) => {
    const a = at(s + e, t, 0).sub(at(s - e, t, 0));
    const b = at(s, t + e, 0).sub(at(s, t - e, 0));
    const n = a.cross(b);
    return n.lengthSq() > 1e-16 ? n.normalize() : V(0, 1, 0);
  };
  const K = (i, j) => (i < 0 || j < 0 || i >= nu || j >= nv ? 2 : kind(i, j));
  const quad = (a, b, c, d) => I.push(a, b, c, a, c, d);
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const k = K(i, j);
      if (k === 2) continue;
      if (k === 0)
        for (const [d, m, f] of [
          [0, sub, 1],
          [-th, 1, -1],
        ]) {
          const base = P.length / 3;
          for (let y = 0; y <= m; y++)
            for (let x = 0; x <= m; x++) put(i + x / m, j + y / m, d, nor(i + x / m, j + y / m).multiplyScalar(f));
          for (let y = 0; y < m; y++)
            for (let x = 0; x < m; x++) {
              const q = base + y * (m + 1) + x;
              f > 0 ? quad(q, q + 1, q + m + 2, q + m + 1) : quad(q, q + m + 1, q + m + 2, q + 1);
            }
        }
      else {
        const n = sub * 4;
        const C = (q) => {
          const g = ((q % n) / n) * 4;
          const s = Math.floor(g);
          const f = g - s;
          return [
            [f, 0],
            [1, f],
            [1 - f, 1],
            [0, 1 - f],
          ][s];
        }; // a square with a round hole in it
        for (const [d, f] of [
          [0, 1],
          [-th, -1],
        ]) {
          const base = P.length / 3;
          for (let q = 0; q <= n; q++) {
            const [x, y] = C(q);
            const l = Math.hypot(x - 0.5, y - 0.5);
            const hx = 0.5 + ((x - 0.5) / l) * hole;
            const hy = 0.5 + ((y - 0.5) / l) * hole;
            put(i + x, j + y, d, nor(i + x, j + y).multiplyScalar(f));
            const dish = nor(i + hx, j + hy).multiplyScalar(f);
            if (f > 0)
              dish
                .addScaledVector(
                  at(i + 0.5, j + 0.5, 0)
                    .sub(at(i + hx, j + hy, 0))
                    .normalize(),
                  0.7,
                )
                .normalize();
            put(i + hx, j + hy, d - (f > 0 ? 0.012 : 0), dish);
          }
          for (let q = 0; q < n; q++) {
            const a = base + q * 2;
            f > 0 ? quad(a, a + 2, a + 3, a + 1) : quad(a, a + 1, a + 3, a + 2);
          }
        }
        const base = P.length / 3;
        for (let q = 0; q <= n; q++) {
          const [x, y] = C(q);
          const l = Math.hypot(x - 0.5, y - 0.5);
          const hx = 0.5 + ((x - 0.5) / l) * hole;
          const hy = 0.5 + ((y - 0.5) / l) * hole;
          const w = at(i + 0.5, j + 0.5, 0)
            .sub(at(i + hx, j + hy, 0))
            .normalize();
          put(i + hx, j + hy, -0.012, w);
          put(i + hx, j + hy, -th, w);
        }
        for (let q = 0; q < n; q++) {
          const a = base + q * 2;
          quad(a, a + 2, a + 3, a + 1);
        }
      }
      for (const [di, dj, x0, y0, x1, y1] of [
        [0, -1, 0, 0, 1, 0],
        [1, 0, 1, 0, 1, 1],
        [0, 1, 1, 1, 0, 1],
        [-1, 0, 0, 1, 0, 0],
      ])
        if (K(i + di, j + dj) === 2) {
          const base = P.length / 3;
          for (let m = 0; m <= sub; m++) {
            const s = i + lerp(x0, x1, m / sub);
            const t = j + lerp(y0, y1, m / sub);
            const w = at(i + 0.5 + di, j + 0.5 + dj, 0)
              .sub(at(i + 0.5, j + 0.5, 0))
              .normalize();
            put(s, t, 0, w);
            put(s, t, -th, w);
          }
          for (let m = 0; m < sub; m++) {
            const a = base + m * 2;
            quad(a, a + 1, a + 3, a + 2);
          }
        }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex(I);
  return g;
}
/** A strap with rounded edges laid along a path on the skin. path(t) → [a, y]; half width w, height h. */
function strap(path, n, w, h, { o = 0, shape = skin, taper = () => 1, ridge = 0 } = {}) {
  const sec = [
    [-1, -0.35],
    [-1, 0.45],
    [-0.86, 0.86],
    [-0.6, 1],
    [0, 1 + ridge],
    [0.6, 1],
    [0.86, 0.86],
    [1, 0.45],
    [1, -0.35],
  ];
  const P = [];
  const I = [];
  const m = sec.length;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [a, y] = path(t);
    const p = shape(a, y, o);
    const q = path(Math.min(1, t + 0.01));
    const r = path(Math.max(0, t - 0.01));
    const T = shape(q[0], q[1], o)
      .sub(shape(r[0], r[1], o))
      .normalize();
    const e = 0.01;
    const A = shape(a + e, y, o).sub(shape(a - e, y, o));
    const B = shape(a, y + e, o).sub(shape(a, y - e, o));
    const N = A.cross(B).normalize();
    const S = V().crossVectors(T, N).normalize();
    const k = taper(t);
    for (const [x, z] of sec) {
      const v = p
        .clone()
        .addScaledVector(S, x * w * k)
        .addScaledVector(N, z * h);
      if (Math.abs(x) > 0.5) {
        const aa = Math.atan2(v.x, v.z);
        const on = shape(aa, v.y, o);
        const d = Math.hypot(v.x, v.z) - Math.hypot(on.x, on.z);
        if (y < 4.4) {
          const f = z * h - d;
          v.x += Math.sin(aa) * f;
          v.z += Math.cos(aa) * f;
        }
      }
      P.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m - 1; j++) {
      const a = i * m + j;
      const b = a + m;
      I.push(a, b, a + 1, a + 1, b, b + 1);
    }
  for (const [k, f] of [
    [0, 1],
    [n, -1],
  ])
    for (let j = 1; j < m - 1; j++) {
      const a = k * m;
      f > 0 ? I.push(a, a + j, a + j + 1) : I.push(a, a + j + 1, a + j);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ materials
/** Gilded steel. Vertex colour = (occlusion, wear, kind): kind 0 gilt plate, 0.5 polished brass, 1 dark steel. */
function gilt() {
  return std(
    { vertexColors: true, metalness: 1, roughness: 0.3, side: THREE.DoubleSide },
    {
      key: 'gilt',
      uniforms: { uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vOP, vON;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'],
      ],
      frag: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec3 vOP, vON;
            float gW, gK;
            vec3 gD;
            // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
            vec3 h3( vec3 p ) {
              p = fract( p * vec3( .1031, .1030, .0973 ) );
              p += dot( p, p.yxz + 33.33 );
              return fract( ( p.xxy + p.yxx ) * p.zyx );
            }
            // hammer marks: every blow left a shallow dish, neighbouring dishes meet in a soft ridge
            vec3 dents( vec3 p, out float e ) {
              vec3 i = floor( p - .5 ), b = vec3( 0. );
              float d1 = 9., d2 = 9.;
              for ( int k = 0; k < 8; k++ ) {
                vec3 c = i + vec3( k & 1, ( k >> 1 ) & 1, k >> 2 );
                c += .5 + ( h3( c + 40. ) - .5 ) * .8;
                vec3 v = p - c;
                float d = dot( v, v );
                if ( d < d1 ) {
                  d2 = d1;
                  d1 = d;
                  b = v;
                } else d2 = min( d2, d );
              }
              e = d2 - d1;
              return b;
            }
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            float ao_ = vColor.r;
            gK = vColor.b;
            {
              vec3 w = abs( vON );
              vec2 q = w.y > max( w.x, w.z ) ? vOP.xz : w.x > w.z ? vOP.zy : vOP.xy;
              float n1 = texture2D( uNoise, q * .16 ).r, n2 = texture2D( uNoise, q * .73 + .3 ).g,
                  n3 = texture2D( uNoise, q * 2.9 ).g;
              gW = smoothstep( .66, .86, vColor.g * .62 + n2 * .40 + n3 * .22 - .10 + ( n1 - .5 ) * .25 );
              float e;
              gD = dents( vOP * 7.4, e );
              gD *= smoothstep( 0., .22, e );
              vec3 au = mix( vec3( 1.00, .70, .30 ), vec3( .92, .58, .20 ), n1 );
              au = mix( au, vec3( .98, .64, .24 ), step( .3, gK ) );
              vec3 st = vec3( .46, .41, .35 ) * ( .7 + .5 * n2 );
              vec3 dk = vec3( .20, .19, .18 );
              diffuseColor.rgb = mix( mix( au, st, gW * .85 ), dk, step( .75, gK ) ) * mix( .80 + .28 * n2, 1., .3 );
              float grime = smoothstep( .75, .2, ao_ + ( n3 - .5 ) * .5 );
              diffuseColor.rgb *= mix( vec3( 1. ), vec3( .30, .22, .15 ), grime );
              gD *= step( gK, .3 ) * ( .20 + .14 * n1 ) + step( .75, gK ) * .15;
            }
          `,
        ],
        ['#include <color_fragment>', ''],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float roughnessFactor = mix( mix( .235, .15, step( .3, gK ) ), .44, max( gW, step( .75, gK ) ) )
                + ( 1. - ao_ ) * .25;
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          'normal = normalize( normal + ( viewMatrix * vec4( mat3( modelMatrixF ) * gD, 0. ) ).xyz );',
        ],
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform mat4 modelMatrixF;',
        ],
        ['#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= ao_; reflectedLight.indirectDiffuse *= ao_;'],
      ],
    },
  );
}
/** Dressed limestone: pits, weathering, and (polar) the joints of blocks set in rings around the plinth. */
function limestone(polar) {
  return std(
    { vertexColors: true, roughness: 0.86 },
    {
      key: 'lime' + polar,
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vOP, vON;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'],
      ],
      frag: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            varying vec3 vOP, vON;
            float sH, sJ;
            float joint( float x, float w ) {
              float f = abs( fract( x ) - .5 ), e = min( fwidth( x ), .3 );
              return smoothstep( .5 - w - e, .5 - w * .35, f ) * min( 1., 1.6 * w / max( e, 1e-5 ) );
            }
          `,
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              vec3 w = abs( vON );
              bool top = w.y > .7;
              vec2 q = top ? vOP.xz : w.x > w.z ? vOP.zy : vOP.xy;
              float r = length( vOP.xz ), a = atan( vOP.z, vOP.x ) / 6.2831853, id = 0.;
              sJ = 0.;
              float n1 = texture2D( uNoise, q * .11 ).r, n2 = texture2D( uNoise, q * .47 ).g,
                  n3 = texture2D( uNoise, q * 2.3 ).g, n4 = texture2D( uNoise, q * 5.1 ).b;
              ${
                polar
                  ? /* glsl */ `
                    if ( top && r > 4.97 ) {
                      float ring = floor( ( r - 4.97 ) / .93 ), k = floor( 22. + ring * 5. ),
                          u = a * k + mod( ring, 2. ) * .5;
                      sJ = max( joint( ( r - 4.97 ) / .93, .012 ), joint( u, .0125 * k / r * .16 ) );
                      id = floor( u ) + ring * 37.;
                    } else {
                      float u = a * ( r > 3.8 ? 24. : 16. ) + ( vOP.y > .75 ? .25 : 0. );
                      if ( vOP.y > 1.08 && vOP.y < 1.72 && ! top ) {
                        sJ = joint( ( vOP.y - 1.08 ) / .32, .02 );
                        u += step( 1.40, vOP.y ) * .5;
                        id += step( 1.40, vOP.y ) * 9.;
                      }
                      sJ = max( sJ, joint( u, .006 ) );
                      id += floor( u ) + floor( vOP.y * 3. ) * 13.;
                    }
                  `
                  : ''
              }
              float tone = fract( sin( id * 12.9898 + 4. ) * 43758.5 );
              diffuseColor.rgb *= ( .84 + .30 * tone * ${polar ? '1.' : '0. + .10'} ) * ( .72 + .5 * n2 ) * ( .86 + .28 * n1 );
              diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( .62, .58, .50 ),
                  smoothstep( .52, .78, n1 * .6 + n3 * .4 + ( top ? .02 : .06 ) ) * .8 );
              float moss = smoothstep( .60, .74, n1 * .55 + n2 * .45 ) * smoothstep( 2.4, .1, vOP.y ) * .55;
              diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .20, .215, .10 ) * ( .6 + .7 * n3 ),
                  moss * ( .35 + .65 * n3 ) );
              diffuseColor.rgb *= 1. - .62 * sJ;
              sH = ( n3 * .006 + n4 * .002 ) - sJ * .014;
            }
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            normal = normalize( normal - ( dFdx( sH ) * cross( dFdy( -vViewPosition ), normal ) + dFdy( sH )
                * cross( normal, dFdx( -vViewPosition ) ) ) * ( 1.
                / max( abs( dot( dFdx( -vViewPosition ), cross( dFdy( -vViewPosition ), normal ) ) ), 1e-9 ) )
                * sign( dot( dFdx( -vViewPosition ), cross( dFdy( -vViewPosition ), normal ) ) )
                * smoothstep( 40., 8., length( vViewPosition ) ) );
          `,
        ],
      ],
    },
  );
}
/** Four-in-one chain mail, computed once: normal in rg, height in b. */
function mailTex() {
  const n = 128;
  const D = new Uint8Array(n * n * 4);
  const H = new Float32Array(n * n);
  const R = 0.6;
  const r = 0.145;
  const h = (x, y) => {
    let m = 0;
    for (let j = -1; j <= 3; j++)
      for (let i = -1; i <= 2; i++) {
        const cx = i + (j & 1 ? 0.5 : 0);
        const cy = j * 0.5;
        const dx = x - cx;
        const dy = (y - cy) * 1.0;
        const d = Math.hypot(dx, dy);
        const q = Math.abs(d - R * 0.72);
        if (q < r) m = Math.max(m, 0.35 + Math.sqrt(1 - (q / r) ** 2) * 0.45 + (j & 1 ? 1 : -1) * dy * 0.42);
      }
    return m;
  };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) H[y * n + x] = h(x / n, y / n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const g = (a, b) => H[((b + n) % n) * n + ((a + n) % n)];
      const dx = (g(x + 1, y) - g(x - 1, y)) * 9;
      const dy = (g(x, y + 1) - g(x, y - 1)) * 9;
      const l = Math.hypot(dx, dy, 1);
      const o = (y * n + x) * 4;
      D[o] = ((-dx / l) * 0.5 + 0.5) * 255;
      D[o + 1] = ((-dy / l) * 0.5 + 0.5) * 255;
      D[o + 2] = Math.min(1, H[y * n + x]) * 255;
      D[o + 3] = 255;
    }
  const t = new THREE.DataTexture(D, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
// --- tiles: they lie in the pavement at t = 0 and hang in the air at the end; everything in between happens on the
// graphics card
const FLY = /* glsl */ `
  attribute vec4 aG, aA, aR;
  uniform float uT, uSz;
  uniform vec3 uEye;
  uniform vec4 uF;
  vec4 qm( vec4 a, vec4 b ) {
    return vec4( a.w * b.xyz + b.w * a.xyz + cross( a.xyz, b.xyz ), a.w * b.w - dot( a.xyz, b.xyz ) );
  }
  vec4 qa( vec3 x, float a ) { return vec4( x * sin( a * .5 ), cos( a * .5 ) ); }
  vec3 qr( vec4 q, vec3 v ) { return v + 2. * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
  float tf() { return clamp( ( uT - aR.x ) / 3.5, 0., 1. ); }
  void fly( out vec3 P, out vec4 Q, out float S ) {
    float t = tf(), e = t * t * ( 3. - 2. * t ), r0 = length( aG.xy ), a0 = atan( aG.y, aG.x ),
        sw = 6.2831853 * ( 1.12 + .22 * aR.y );
    float r = mix( r0, 5.1 + 1.5 * aR.y, smoothstep( 0., .42, t ) ), a = a0 + sw * e,
        y = .135 + ( ( uF.y + aA.y * uF.w ) * .92 + .5 * sin( aR.y * 40. ) ) * pow( t, 1.25 ) + .8
        * sin( min( t * 6., 1. ) * 1.57 ) * step( .0001, t );
    // from across the lake one sees the number from behind: far enough away to turn it round unnoticed. Asked here, for
    // the stop itself goes to sleep long before one gets there
    vec3 ev = uEye - modelMatrix[ 3 ].xyz;
    float side = dot( ev, modelMatrix[ 2 ].xyz ) < -7.5 && dot( ev, ev ) > 22500. ? -1. : 1.;
    vec3 to = aA.xyz * vec3( side, 1., 1. ) * uF.w + uF.xyz, s = vec3( cos( a ) * r, y, sin( a ) * r );
    float b = smoothstep( .52, 1., t );
    float h = uTime * .8 + aA.x * .55 + aA.y * .3;
    vec3 w = vec3( sin( h * 1.3 + aA.y ) * .035, sin( h ) * .05,
        sin( h * .9 + aA.x * .8 ) * .16 + sin( uTime * 2.1 + aR.y * 6.28 ) * .02 );
    P = mix( s, to + w, b );
    vec4 g = qa( vec3( 0., 1., 0. ), aG.z ), f = qm( qa( vec3( 0., 1., 0. ), aA.w * side ),
        qa( vec3( 1., 0., 0. ), 1.5707963 ) );
    f = qm( qa( normalize( vec3( 1., .7, 0. ) ), ( sin( h * 1.7 + aR.y * 2. ) * .16 + sin( uTime * 2.6 + aR.y * 6.28 )
        * .07 ) * b ), f );
    vec4 q = normalize( mix( g, dot( g, f ) < 0. ? -f : f, smoothstep( .25, .95, t ) ) );
    float k = smoothstep( 0., .2, t ) * smoothstep( 1., .72, t );
    Q = normalize( qm( qa( normalize( vec3( aR.y - .5, .4, aR.z - .5 ) ), k * ( 4. * t + aR.z * 3. ) * 2.5 ), q ) );
    S = mix( aG.w, uSz * uF.w, smoothstep( .3, .9, t ) );
  }
`;
function tileMats(u) {
  const m = std(
    { vertexColors: true, roughness: 0.2 },
    {
      key: 'enamel',
      uniforms: { ...u, uGlow: U.uGlow },
      vert: [
        ['#include <common>', '#include <common>\nuniform float uTime; varying vec3 vT; varying float vF, vL;' + FLY],
        [
          '#include <beginnormal_vertex>',
          'vec3 fP; vec4 fQ; float fS; fly( fP, fQ, fS ); vec3 objectNormal = qr( fQ, normal );',
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            vec3 transformed = fP + qr( fQ, position * fS );
            vT = position;
            vF = tf();
            float l_ = ( uT - aR.x - 3.5 ) * 1.6;
            vL = exp( -l_ * l_ );
          `,
        ],
      ],
      frag: [
        [
          '#include <common>',
          '#include <common>\nvarying vec3 vT; varying float vF, vL; uniform float uGlow; float rim_;',
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            vec2 q_ = abs( vT.xz );
            rim_ = smoothstep( .425, .445, max( q_.x, q_.y ) );
            float cl_ = texture2D( uNoise, vT.xz * .21 + vColor.rg * 3. ).g;
            diffuseColor.rgb = mix( vColor * ( .72 + .5 * cl_ ), vec3( .85, .62, .30 ), rim_ );
          `,
        ],
        ['#include <roughnessmap_fragment>', 'float roughnessFactor = mix( .13, .32, rim_ );'],
        ['#include <metalnessmap_fragment>', 'float metalnessFactor = rim_;'],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            normal = normalize( normal + ( vec3( dFdx( vT.x ), dFdy( vT.x ), 0. )
                + vec3( dFdx( vT.z ), dFdy( vT.z ), 0. ) ) * 0. );
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            totalEmissiveRadiance = vColor * uGlow * ( 1. - rim_ )
                * ( smoothstep( .8, 1., vF ) * mix( .16, .62, uNight ) + vL * 1.3 + ( 1. - vF ) * .05 * uNight );
          `,
        ],
      ],
    },
  );
  const d = new THREE.ShaderMaterial({
    uniforms: { ...u, uTime: U.uTime, uEye: U.uEye },
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2.2,
    polygonOffsetUnits: 3,
    vertexShader:
      'uniform float uTime;' +
      FLY +
      /* glsl */ `
        void main(){
          vec3 P;
          vec4 Q;
          float S;
          fly( P, Q, S );
          // no shadow once a tile hangs in its place: high above the picture, it would only throw black squares
          S *= 1. - smoothstep( .8, 1., tf() );
          gl_Position = projectionMatrix * modelViewMatrix * vec4( P + qr( Q, position * S ), 1. );
          gl_Position.z = max( gl_Position.z, -gl_Position.w );
        }
      `,
    fragmentShader: 'void main(){ gl_FragColor = vec4( 1. ); }',
  });
  return [m, d];
}
function tileGeo() {
  const a = 0.5;
  const b = 0.43;
  const h = 0.1;
  const k = 0.045;
  const P = [];
  const N = [];
  const face = (p) => {
    const n = V(...p[1])
      .sub(V(...p[0]))
      .cross(V(...p[2]).sub(V(...p[0])))
      .normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) {
      P.push(...p[i]);
      N.push(n.x, n.y, n.z);
    }
  };
  const R = (s, y) => [
    [-s, y, s],
    [s, y, s],
    [s, y, -s],
    [-s, y, -s],
  ];
  const L = [R(b, h), R(a, k), R(a, -k), R(b, -h)];
  face(L[0]);
  face([...L[3]].reverse());
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 4; i++) {
      const n = (i + 1) % 4;
      face([L[j + 1][i], L[j + 1][n], L[j][n], L[j][i]]);
    }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}

/**
 * 1,300 places that spell the number, by laying a grid over the lettering until exactly that many cells are covered.
 */
function places(str, N, H) {
  const c = document.createElement('canvas');
  const w = (c.width = 900);
  const h = (c.height = 300);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = `800 ${250 / 0.72}px ${FONT}`;
  g.letterSpacing = '26px';
  g.textBaseline = 'alphabetic';
  const tw = g.measureText(str).width - 26;
  const sx = Math.min(1, 880 / tw);
  g.setTransform(sx, 0, 0, 1, (w - tw * sx) / 2, 0);
  g.fillText(str, 0, 275);
  const d = g.getImageData(0, 0, w, h).data;
  const on = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[((y | 0) * w + (x | 0)) * 4 + 3] / 255);
  const scan = (s) => {
    const L = [];
    const nx = Math.floor(w / s);
    const ox = (w - nx * s) / 2;
    for (let y = 275 - s / 2; y > 20; y -= s)
      for (let i = 0; i < nx; i++) {
        const x = ox + (i + 0.5) * s;
        const k = 0.36 * s;
        const v = (on(x, y) * 2 + on(x - k, y) + on(x + k, y) + on(x, y - k) + on(x, y + k)) / 6;
        if (v > 0.55) L.push([x, y, v]);
      }
    return L;
  };
  let s = 12;
  let L = scan(s);
  while (L.length < N && s > 4) {
    s -= 0.05;
    L = scan(s);
  }
  L.sort((a, b) => b[2] - a[2]);
  L.length = Math.min(L.length, N);
  const k = H / 250;
  return { list: L.map(([x, y]) => [(x - w / 2) * k, (275 - y) * k]), step: s * k };
}

const circle0 = (a, b) => {
  const g = new THREE.CircleGeometry(1, 40);
  g.rotateX(-Math.PI / 2);
  g.scale(a, 1, b);
  return g;
};

export function build(W, g) {
  const kit = W.kit;
  const R = rand(1982);
  const b = new Builder(kit);
  const au = gilt();
  const out = {};
  au.onBeforeCompile = ((f) => (sh) => {
    f(sh);
    sh.uniforms.modelMatrixF = { value: g.matrixWorld };
  })(au.onBeforeCompile);

  // ---- pavement and stepped plinth
  b.add(
    'ring',
    turn(
      [
        [0, -0.3],
        [11.05, -0.3],
        [11.05, 0.05],
        [11.0, 0.09],
        [10.62, 0.09],
        [10.6, 0.07],
        [10.56, 0.07],
        [10.54, 0.1],
        [0, 0.1],
      ],
      128,
      { crease: 20 },
    ),
    [0, 0, 0],
    LIME2,
  );
  const drum = [
    [4.95, 0.05],
    [4.95, 0.36],
    [4.91, 0.4],
    [4.3, 0.42],
    [4.3, 0.72],
    [4.26, 0.76],
    [3.74, 0.78],
    [3.74, 0.9],
    [3.7, 0.96],
    [3.6, 1.0],
    [3.5, 1.02],
    [3.44, 1.08],
    [3.44, 1.72],
    [3.48, 1.78],
    [3.62, 1.84],
    [3.7, 1.9],
    [3.74, 1.98],
    [3.74, 2.06],
    [3.7, TOP],
    [0, TOP],
  ];
  b.add('ring', turn(drum, 96, { crease: 28 }), [0, 0, 0], LIME);
  // the number, cut through a slab that stands proud of the drum
  const S = 0.72;
  const fs = 150 / 0.72;
  const tw = 560;
  const th = 240;
  const ps = trace(
    (c) => {
      c.font = `800 ${fs}px ${FONT}`;
      c.letterSpacing = '14px';
      c.textBaseline = 'alphabetic';
      c.textAlign = 'center';
      c.fillText('1982', tw / 2 + 7, 190);
    },
    tw,
    th,
    0.5,
  );
  const sh = shapes(ps, S / 150, tw / 2, 115);
  const slab = new THREE.Shape(
    [
      [-1.62, -0.56],
      [1.62, -0.56],
      [1.62, 0.56],
      [-1.62, 0.56],
    ].map((p) => new THREE.Vector2(...p)),
  );
  sh.forEach((s) => slab.holes.push(new THREE.Path(s.getPoints())));
  b.push(0, 1.36, 3.5);
  b.add('lime', ext(slab, 0.34, 0.018), [0, 0, 0.12], PALE);
  for (const s of sh)
    for (const h of s.holes) b.add('lime', ext(new THREE.Shape(h.getPoints()), 0.34, 0.018), [0, 0, 0.12], PALE);
  b.add('letter', rbox(3.1, 1.0, 0.04, 0.005), [0, 0, 0.16], [0.95, 0.35, 0.5]);
  b.box('lime', 3.42, 0.1, 0.44, [0, 0.6, 0.12], LIME, 0.03, 2);
  b.box('lime', 3.42, 0.12, 0.46, [0, -0.61, 0.12], LIME, 0.03, 2);
  b.pop();

  // ---- the spiral bed for the tiles
  const TW = 0.262;
  const ribbon = 4;
  const n = 1300;
  const cols = n / ribbon;
  const r1 = 5.72;
  const turns = 1.93;
  const rA = (q) => lerp(r1, 9.75, q);
  const len = [0];
  {
    for (let i = 1; i <= 2000; i++) len.push(len[i - 1] + (rA(i / 2000) * turns * Math.PI * 2) / 2000);
  }
  const Lg = len[2000];
  const qAt = (s) => {
    let a = 0;
    let z = 2000;
    while (a < z) {
      const m = (a + z) >> 1;
      if (len[m] < s) a = m + 1;
      else z = m;
    }
    return a / 2000;
  };
  const a0 = 1.9;
  const strip = (r0, w, y, c, mat, k = 420) => {
    const P = [];
    const N = [];
    const I = [];
    for (let i = 0; i <= k; i++) {
      const q = i / k;
      const a = a0 + q * turns * Math.PI * 2;
      for (const s of [-1, 1]) {
        const r = rA(q) + r0 + (s * w) / 2;
        P.push(Math.cos(a) * r, y, Math.sin(a) * r);
        N.push(0, 1, 0);
      }
      if (i) {
        const o = i * 2;
        I.push(o - 2, o - 1, o, o - 1, o + 1, o);
      }
    }
    for (let i = 0; i < I.length; i += 3) {
      const t = I[i + 1];
      I[i + 1] = I[i + 2];
      I[i + 2] = t;
    }
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    G.setIndex(I);
    b.add(mat, G, [0, 0, 0], c);
  };
  strip(0, ribbon * TW + 0.05, 0.106, SLATE, 'plaster');
  for (const s of [-1, 1]) strip(s * ((ribbon * TW) / 2 + 0.055), 0.045, 0.112, 0xb98636, 'metal');
  const { list, step } = places('1982', n, 7.3);
  const uT = { value: 0 };
  const u = {
    uT,
    uSz: { value: step * 0.95 },
    uF: {
      value: new THREE.Vector4(1.5, 14, -7.5, 0.92),
    } /* place and size of the number: above the plume, whole in every window */,
  };
  const tg = tileGeo();
  const aG = new Float32Array(n * 4);
  const aA = new Float32Array(n * 4);
  const aR = new Float32Array(n * 4);
  const aC = new Float32Array(n * 3);
  const HUE = [
    [0x0f8f5c, 0x16a06b, 0x0b7d58],
    [0xf0a31a, 0xe8920f, 0xf6b534],
    [0xc92f2a, 0xb8241f, 0xd8443a],
  ].map((l) => l.map((c) => lin(c)));
  // where each colour ends up: green at the foot, amber through the middle, red at the crown, with a ragged border
  const order = list
    .map((p, i) => [p[1] + (R() - 0.5) * 1.5, i])
    .sort((p, q) => p[0] - q[0])
    .map((p) => p[1]);
  const kinds = Array.from({ length: n }, (_, i) => (i < 455 ? 0 : i < 1130 ? 1 : 2));
  const kind = new Uint8Array(n);
  order.forEach((id, i) => (kind[id] = kinds[i]));
  const go = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(R() * (i + 1));
    [go[i], go[j]] = [go[j], go[i]];
  }
  for (let i = 0; i < n; i++) {
    const c = Math.floor(i / ribbon);
    const w = i % ribbon;
    const q = qAt(((c + 0.5) / cols) * Lg);
    const a = a0 + q * turns * Math.PI * 2;
    const r = rA(q) + (w - 1.5) * TW;
    const o = i * 4;
    const p = list[go[i]];
    const arc = p[0] / 30;
    aG[o] = Math.cos(a) * r;
    aG[o + 1] = Math.sin(a) * r;
    aG[o + 2] = Math.PI / 2 - a + (R() - 0.5) * 0.05;
    aG[o + 3] = 0.243 + R() * 0.008;
    aA[o] = Math.sin(arc) * 30;
    aA[o + 1] = p[1];
    aA[o + 2] = (1 - Math.cos(arc)) * 30;
    aA[o + 3] = -arc;
    aR[o] = 0.15 + q * 1.5 + R() * 0.45;
    aR[o + 1] = R();
    aR[o + 2] = R();
    const h = HUE[kind[go[i]]][Math.floor(R() * 3)];
    const v = 0.85 + R() * 0.3;
    for (let k = 0; k < 3; k++) aC[i * 3 + k] = h[k] * v;
  }
  for (const [k, d, s] of [
    ['aG', aG, 4],
    ['aA', aA, 4],
    ['aR', aR, 4],
    ['color', aC, 3],
  ])
    tg.setAttribute(k, new THREE.InstancedBufferAttribute(d, s));
  tg.instanceCount = n;
  const [tm, td] = tileMats(u);
  const tiles = new THREE.Mesh(tg, tm);
  tiles.frustumCulled = false;
  kit.shadows.add(tiles, { material: td, from: 0, to: 2 });
  g.add(tiles);

  // ---- helm
  const helm = new THREE.Group();
  helm.position.y = HY;
  g.add(helm);
  const h = new Builder(kit);
  const low = (a, y) => clamp(0.55 + 0.45 * smooth(-0.6, 1.4, y));
  const skinC =
    (wear = 0.35, kind = 0) =>
    (x, y, z) => [low(0, y), wear + 0.25 * smooth(0.5, -0.4, y), kind];
  const O = 0.99;
  const seam = 3.12;
  h.add(
    'au',
    plate(
      O,
      Math.PI * 2 - O,
      40,
      (a) => chin(a > Math.PI ? a - Math.PI * 2 : a),
      () => seam,
      14,
      { sub: 1, th: 0.07 },
    ),
    [0, 0, 0],
    skinC(0.35),
  );
  h.add(
    'au',
    plate(
      -Math.PI,
      Math.PI,
      48,
      () => seam - 0.05,
      () => 5.775,
      18,
      { sub: 1, th: 0.06, o: 0.025 },
    ),
    [0, 0, 0],
    skinC(0.3),
  );
  h.add(
    'au',
    strap((t) => [lerp(-Math.PI, Math.PI, t), 3.2], 120, 0.2, 0.075, { o: 0.03, ridge: 0.15 }),
    [0, 0, 0],
    [1, 0.42, 0.5],
  );
  h.add(
    'au',
    strap(
      (t) => {
        const q = t * 2;
        const y = q < 1 ? lerp(3.35, 5.765, easeOut(q)) : lerp(5.765, 3.35, 1 - easeOut(2 - q));
        return [q < 1 ? 0 : Math.PI, y];
      },
      64,
      0.15,
      0.09,
      { o: 0.02, ridge: 0.5 },
    ),
    [0, 0, 0],
    [1, 0.45, 0.5],
  );
  h.add(
    'au',
    strap(
      (t) => {
        const a = lerp(O, Math.PI * 2 - O, t);
        return [a, chin(a > Math.PI ? a - Math.PI * 2 : a) + 0.1];
      },
      80,
      0.11,
      0.06,
      { o: 0, ridge: 0.2 },
    ),
    [0, 0, 0],
    [0.8, 0.5, 0.5],
  );
  h.add(
    'au',
    turn(
      spline(
        [
          [0.34, -0.1],
          [0.3, 0.02],
          [0.13, 0.08],
          [0.11, 0.18],
          [0.2, 0.28],
          [0.22, 0.38],
          [0.13, 0.5],
          [0.06, 0.62],
          [0.045, 0.95],
          [0.001, 1.05],
        ],
        4,
      ),
      24,
    ),
    [0, 5.78, 0],
    [1, 0.4, 0.5],
  );
  h.add(
    'au',
    strap((t) => [lerp(-Math.PI, Math.PI, t), 0.16], 96, 0.09, 0.07, { o: -0.2 }),
    [0, 0, 0],
    [0.8, 0.5, 1],
  );
  // visor
  const PV = V(0, 3.22, 0.12);
  const visor = new THREE.Group();
  visor.position.copy(PV);
  helm.add(visor);
  const vb = new Builder(kit);
  const VO = 1.18;
  const nu = 24;
  const nv = 18;
  const vlo = (a) => chin(a) - 0.05;
  const vhi = () => 3.02;
  const vo = 0.1;
  const cut = (i, j) => {
    const k = i < nu / 2 ? nu / 2 - 1 - i : i - nu / 2;
    if (j === 14 && k >= 1 && k <= 8) return 2;
    if (j >= 4 && j <= 10 && k >= 2 && k <= 8 - Math.abs(j - 7) && (k + j) % 2 === 0) return 1;
    return 0;
  };
  vb.push(-PV.x, -PV.y, -PV.z);
  vb.add('au', plate(-VO, VO, nu, vlo, vhi, nv, { o: vo, th: 0.07, sub: 4, kind: cut }), [0, 0, 0], skinC(0.38));
  const inV = (a, t) => lerp(vlo(a), vhi(a), t);
  vb.add(
    'au',
    strap((t) => [0, inV(0, lerp(0.985, 0.03, t))], 40, 0.2, 0.07, {
      o: vo,
      ridge: 0.7,
      taper: (t) => 1 + 0.55 * smooth(0.72, 1, t),
    }),
    [0, 0, 0],
    [1, 0.42, 0.5],
  );
  for (const s of [-1, 1]) {
    vb.add(
      'au',
      strap(
        (t) => {
          const a = s * lerp(0.02, 1.0, t);
          return [a, inV(a, 15 / 18) + 0.13];
        },
        30,
        0.125,
        0.065,
        { o: vo, ridge: 0.3, taper: (t) => 1 + 0.5 * smooth(0.7, 1, t) },
      ),
      [0, 0, 0],
      [1, 0.42, 0.5],
    );
    vb.add(
      'au',
      strap(
        (t) => {
          const a = s * lerp(0.1, 0.93, t);
          return [a, inV(a, 14 / 18) - 0.05];
        },
        26,
        0.055,
        0.05,
        { o: vo },
      ),
      [0, 0, 0],
      [1, 0.5, 0.5],
    );
  }
  vb.add(
    'au',
    strap(
      (t) => {
        const a = lerp(-VO, VO, t);
        return [a, vlo(a) + 0.07];
      },
      60,
      0.085,
      0.055,
      { o: vo, ridge: 0.2 },
    ),
    [0, 0, 0],
    [0.9, 0.55, 0.5],
  );
  for (const s of [-1, 1])
    vb.add(
      'au',
      strap((t) => [s * (VO - 0.045), inV(VO, lerp(0.02, 0.98, t))], 24, 0.07, 0.05, { o: vo }),
      [0, 0, 0],
      [0.95, 0.5, 0.5],
    );
  const put2 = (s) => {
    const p = skin(s * 0.98, 2.78, vo + 0.12);
    vb.add('au', ball(0.07, 12, 8), [p.x, p.y, p.z], [1, 0.45, 0.5]);
  };
  // hinge arms and rosettes at the temples
  for (const s of [-1, 1]) {
    vb.push(s * 1.74, PV.y, PV.z, (s * Math.PI) / 2);
    vb.add(
      'au',
      turn(
        spline(
          [
            [0.42, 0],
            [0.42, 0.06],
            [0.34, 0.1],
            [0.24, 0.1],
            [0.2, 0.17],
            [0.1, 0.22],
            [0.001, 0.23],
          ],
          3,
        ),
        32,
      ),
      [0, 0, 0, 0, Math.PI / 2],
      [1, 0.45, 0.5],
    );
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      vb.add('au', ball(0.045, 10, 6), [Math.cos(a) * 0.31, Math.sin(a) * 0.31, 0.1], [1, 0.45, 0.5]);
    }
    vb.pop();
    vb.add(
      'au',
      strap((t) => [s * lerp(1.52, 0.92, t), lerp(3.2, 2.74, t)], 16, 0.15, 0.06, {
        o: vo + 0.06,
        taper: (t) => 1 - 0.25 * t + 0.35 * smooth(0.75, 1, t),
      }),
      [0, 0, 0],
      [0.98, 0.42, 0.5],
    );
    put2(s);
  }
  vb.pop();
  // rivets
  const riv = (() => {
    const q = turn(
      spline(
        [
          [0.052, 0],
          [0.05, 0.02],
          [0.036, 0.042],
          [0.001, 0.052],
        ],
        2,
      ),
      10,
    );
    return q;
  })();
  const rv = [[], []];
  const put = (k, a, y, o) => {
    const p = skin(a, y, o);
    const e = 0.01;
    const N = skin(a + e, y, o)
      .sub(skin(a - e, y, o))
      .cross(skin(a, y + e, o).sub(skin(a, y - e, o)))
      .normalize();
    if (k) p.sub(PV);
    rv[k].push(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), N), V(1, 1, 1)));
  };
  for (let i = 0; i < 44; i++) put(0, ((i + 0.5) / 44) * Math.PI * 2, 3.2, 0.1);
  for (let i = 0; i < 9; i++)
    for (const s of [-1, 1])
      for (const f of [0, Math.PI])
        put(0, f + s * Math.asin(clamp(0.24 / (2.1 * wide(3.6 + i * 0.22)))), 3.6 + i * 0.22, 0.02);
  for (let i = 0; i < 30; i++) {
    const a = lerp(O + 0.1, Math.PI * 2 - O - 0.1, i / 29);
    put(0, a, chin(a > Math.PI ? a - Math.PI * 2 : a) + 0.32, 0);
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++)
      put(1, s * lerp(0.2, 0.92, i / 8), inV(s * lerp(0.2, 0.92, i / 8), 15 / 18) + 0.13, vo + 0.06);
    for (let i = 0; i < 12; i++) put(1, s * 0.115, inV(0, lerp(0.1, 0.72, i / 11)), vo + 0.03);
    for (let i = 0; i < 9; i++) put(1, s * (VO - 0.045), inV(VO, lerp(0.08, 0.92, i / 8)), vo + 0.045);
  }
  const rc = new Float32Array(riv.attributes.position.count * 3);
  for (let i = 0; i < rc.length; i += 3) {
    rc[i] = 1;
    rc[i + 1] = 0.45;
    rc[i + 2] = 0.5;
  }
  riv.setAttribute('color', new THREE.BufferAttribute(rc, 3));
  rv.forEach((l, k) => {
    const m = instances(kit, riv, au, l, null, { shadow: false });
    (k ? visor : helm).add(m);
  });
  // light inside: a dark lining and a core that burns behind the breaths
  h.add(
    'lining',
    plate(
      -Math.PI,
      Math.PI,
      40,
      () => 0.12,
      () => 5.6,
      16,
      { sub: 3, th: 0.02, o: -0.16, kind: (i, j) => (i >= 13 && i < 27 && j < 8 ? 2 : 0) },
    ),
    [0, 0, 0],
    (x, y, z) => {
      const rib = 0.62 + 0.38 * Math.abs(Math.sin(Math.atan2(x, z) * 10)) ** 0.6;
      const f = Math.exp(-(((y - 1.7) / 1.3) ** 2)) * (0.22 + 0.78 * smooth(1.2, -1.5, z)) * rib;
      return [0.05 + 1.0 * f, 0.012 + 0.42 * f * f, 0.004 + 0.12 * f ** 3];
    },
  );
  h.add('lining', circle0(1.62, 1.95), [0, 0.2, 0], (x, y, z) => {
    const f = Math.exp(-(x * x + z * z) / 1.6);
    return [0.35 + 0.7 * f, 0.09 + 0.34 * f, 0.02 + 0.1 * f];
  });
  const lining = kit.glow(1);
  h.build(helm, { from: 0, to: 3, mats: { au, lining } });
  lining.side = THREE.DoubleSide;
  vb.build(visor, { from: 0, to: 3, mats: { au } });
  const uC = { value: 0 };
  const core = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { uTime: U.uTime, uGlow: U.uGlow, uC },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vU;
        void main(){
          vU = position.xy;
          vec4 v = modelViewMatrix * vec4( 0., 0., 0., 1. );
          v.xy += position.xy * vec2( 1.5, 1.9 );
          gl_Position = projectionMatrix * v;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vU;
        uniform float uTime, uGlow, uC;
        void main(){
          float r = length( vU ), n = sin( vU.x * 5. + uTime * 1.3 ) * sin( vU.y * 4. - uTime * 2.1 ) * .06,
              f = pow( max( 0., 1. - r - n * r ), 2. );
          f += 1.6 * exp( -r * r * 26. );
          gl_FragColor = vec4( mix( vec3( 1., .36, .07 ), vec3( 1., .74, .38 ), f ) * f * uC * uGlow, 1. );
        }
      `,
    }),
  );
  core.position.set(0, 1.8, 0);
  core.renderOrder = 5;
  helm.add(core);

  // ---- mail collar over the stand
  {
    const nu2 = 144;
    const nv2 = 22;
    const P = [];
    const N = [];
    const UVs = [];
    const I = [];
    const C = [];
    const at = (i, t) => {
      const a = (i / nu2) * Math.PI * 2;
      const f = Math.sin(a * 13 + Math.sin(a * 3) * 1.4) * 0.6 + Math.sin(a * 22 + 1.3) * 0.4;
      const k = smooth(0.0, 0.62, t);
      const y =
        t < 0.68
          ? lerp(HY + 0.16, TOP + 0.1, (Math.max(t, 0) / 0.68) ** 0.92)
          : lerp(TOP + 0.1, TOP + 0.035, (t - 0.68) / 0.32);
      const base = skin(a, 0, 0);
      const r0 = Math.hypot(base.x, base.z) * 0.9;
      const r =
        r0 +
        0.1 * k +
        (0.13 * k + 0.05) * f * (t < 0.68 ? 1 : 1.15) +
        (t > 0.55 ? 0.95 * ((t - 0.55) / 0.45) ** 1.5 : 0) +
        (t > 0.9 ? 0.06 * Math.cos(a * 24) * (t - 0.9) * 10 : 0);
      return V(Math.sin(a) * r, y + (t > 0.68 ? 0.045 * (1 + f) * (1 - (t - 0.68) / 0.4) : 0), Math.cos(a) * r);
    };
    for (let j = 0; j <= nv2; j++)
      for (let i = 0; i <= nu2; i++) {
        const t = j / nv2;
        const p = at(i, t);
        const n1 = at(i + 0.1, t)
          .sub(at(i - 0.1, t))
          .cross(at(i, t - 0.005).sub(at(i, t + 0.005)))
          .normalize();
        P.push(p.x, p.y, p.z);
        N.push(n1.x, n1.y, n1.z);
        UVs.push((i / nu2) * 110, t * 23);
        const f = Math.sin((i / nu2) * Math.PI * 2 * 13 + Math.sin((i / nu2) * Math.PI * 6) * 1.4) * 0.5 + 0.5;
        const ao = lerp(0.35, 1, f * 0.6 + 0.4) * lerp(0.35, 1, smooth(0.12, 0.55, t));
        C.push(ao, ao, ao);
        if (i && j) {
          const q = j * (nu2 + 1) + i;
          const o = q - nu2 - 1;
          I.push(o - 1, q - 1, q, o - 1, q, o);
        }
      }
    const G = new THREE.BufferGeometry();
    for (const [k, d, s] of [
      ['position', P, 3],
      ['normal', N, 3],
      ['uv', UVs, 2],
      ['color', C, 3],
    ])
      G.setAttribute(k, new THREE.Float32BufferAttribute(d, s));
    G.setIndex(I);
    const tx = mailTex();
    const m = std(
      { vertexColors: true, color: 0xc9bfae, metalness: 1, roughness: 0.42, side: THREE.DoubleSide, map: tx },
      {
        key: 'mail',
        uniforms: { uMl: { value: tx } },
        frag: [
          [
            '#include <map_fragment>',
            /* glsl */ `
              vec3 ml_ = texture2D( map, vMapUv ).rgb;
              float hi_ = smoothstep( .25, .75, ml_.b );
              diffuseColor.rgb *= mix( .10, 1.1, hi_ );
            `,
          ],
          [
            '#include <normal_fragment_maps>',
            /* glsl */ `
              {
                vec3 q0 = dFdx( -vViewPosition ), q1 = dFdy( -vViewPosition );
                vec2 a = dFdx( vMapUv ), c = dFdy( vMapUv );
                vec3 S_ = normalize( q0 * c.y - q1 * a.y + 1e-9 ), T_ = normalize( q1 * a.x - q0 * c.x + 1e-9 );
                float sg = sign( a.x * c.y - a.y * c.x );
                vec2 m_ = ml_.rg * 2. - 1.;
                normal = normalize( normal + ( S_ * m_.x + T_ * m_.y ) * sg * 1.1 );
              }
            `,
          ],
          [
            '#include <aomap_fragment>',
            'float mo_ = vColor.r * mix( .12, 1., hi_ ); reflectedLight.indirectSpecular *= mo_;',
          ],
        ],
      },
    );
    const M = new THREE.Mesh(G, m);
    kit.shadows.add(M, { from: 0, to: 2 });
    g.add(M);
  }

  // ---- silk ribbons at the crest, always moving
  const wl = V(U.uWind.value.x, 0, U.uWind.value.y)
    .applyAxisAngle(V(0, 1, 0), -g.rotation.y)
    .normalize();
  {
    const P = [];
    const UV = [];
    const C = [];
    const I = [];
    const cols2 = [0x123f63, 0xe9dcc0, 0x123f63];
    [
      [4.6, 0.5, 0, 0.62],
      [3.7, 0.42, 2.1, 0.5],
      [3.0, 0.36, 4.2, 0.72],
    ].forEach(([L, w, ph, y0], k) => {
      const nx = 48;
      const ny = 4;
      const base = P.length / 3;
      const c = lin(cols2[k]);
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= ny; j++) {
          const t = i / nx;
          const v = j / ny - 0.5;
          const tail = t > 0.86 ? (((1 - Math.abs(v) * 2) * (t - 0.86)) / 0.14) * 0.42 : 0;
          P.push(t * L - tail, v * w * (0.35 + 0.65 * smooth(0, 0.18, t)) + y0 - 0.6, 0);
          UV.push(t, ph);
          const s = Math.abs(v) > 0.4 ? 1.25 : 1;
          C.push(c[0] * s, c[1] * s, c[2] * s);
          if (i && j) {
            const q = base + i * (ny + 1) + j;
            const o = q - ny - 1;
            I.push(o - 1, q - 1, q, o - 1, q, o);
          }
        }
    });
    const G = new THREE.BufferGeometry();
    G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    G.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    G.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    G.setIndex(I);
    G.computeVertexNormals();
    const wave = /* glsl */ `
      float t_ = uv.x, h_ = uv.y;
      float p1 = position.x * 2.1 - uTime * 4.2 + h_, p2 = position.x * 3.7 - uTime * 6.1 + h_ * 2.3;
      float am = smoothstep( 0., .5, t_ );
    `;
    const m = std(
      { vertexColors: true, roughness: 0.55, side: THREE.DoubleSide },
      {
        key: 'silk',
        vert: [
          ['#include <common>', '#include <common>\nuniform float uTime;'],
          [
            '#include <beginnormal_vertex>',
            wave +
              /* glsl */ `
                vec3 objectNormal = normalize( vec3( -( cos( p1 ) * .30 * 2.1 + cos( p2 + position.y * 1.5 ) * .10
                    * 3.7 ) * am, -.25 * cos( p2 ) * am, 1. ) );
              `,
          ],
          [
            '#include <begin_vertex>',
            /* glsl */ `
              #include <begin_vertex>
              transformed.z += ( sin( p1 ) * .30 + sin( p2 + position.y * 1.5 ) * .10 ) * am + ( h_ - 2. ) * .16 * t_;
              transformed.y += -t_ * t_ * .9 + sin( p1 * .7 + 1. ) * .22 * am + ( h_ - 2. ) * .12 * t_;
            `,
          ],
        ],
        frag: [
          [
            '#include <emissivemap_fragment>',
            /* glsl */ `
              totalEmissiveRadiance = diffuseColor.rgb * uSunCol
                  * pow( max( dot( normalize( vWPos - cameraPosition ), uSunDir ), 0. ), 3. ) * .12;
            `,
          ],
        ],
      },
    );
    const M = new THREE.Mesh(G, m);
    M.position.set(0, HY + 6.55, 0);
    M.rotation.y = Math.atan2(-wl.z, wl.x);
    M.frustumCulled = false;
    kit.shadows.add(M, { from: 0, to: 1 });
    g.add(M);
  }

  // ---- somebody keeps it shining: folding ladder, bucket, cloth and a tin of polish
  {
    const wood = [0.46, 0.29, 0.15];
    const y = 0.1;
    const Hh = 2.55;
    const at = (t, f, q) => [q * lerp(0.4, 0.23, t), y + t * Hh, f * lerp(0.74, 0.05, t)];
    b.push(5.35, 0, 2.6, -1.15);
    for (const f of [1, -1])
      for (const q of [-1, 1]) b.beam('matte', at(0, f, q), at(1, f, q), 0.05, f > 0 ? 0.1 : 0.07, wood, 0.012);
    for (let i = 1; i < 8; i++) {
      const t = i / 8;
      const p = at(t, 1, 1);
      b.box('matte', p[0] * 2 - 0.04, 0.032, 0.115, [0, p[1], p[2]], wood, 0.01);
    }
    for (const t of [0.2, 0.62]) {
      const p = at(t, -1, 1);
      b.box('matte', p[0] * 2 + 0.05, 0.07, 0.03, [0, p[1], p[2]], wood, 0.01);
    }
    b.box('matte', 0.62, 0.045, 0.34, [0, y + Hh + 0.02, 0], wood, 0.015);
    for (const q of [-1, 1]) b.beam('steel', at(0.42, 1, q), at(0.42, -1, q), 0.012, 0.03, 0x4a4a48, 0.004);
    b.add(
      'steel',
      turn(
        [
          [0.05, 0],
          [0.075, 0.004],
          [0.08, 0.1],
          [0.074, 0.105],
          [0.07, 0.09],
          [0, 0.09],
        ],
        20,
      ),
      [-0.16, y + Hh + 0.045, 0.02],
      0x8a2f22,
    );
    b.pop();
    b.push(4.05, 0.42, 2.35);
    b.add(
      'steel',
      turn(
        [
          [0, 0],
          [0.15, 0],
          [0.155, 0.01],
          [0.205, 0.33],
          [0.215, 0.335],
          [0.212, 0.345],
          [0.197, 0.34],
          [0.15, 0.03],
          [0, 0.03],
        ],
        32,
      ),
      [0, 0, 0],
      0xa9adb0,
    );
    b.add('steel', torus(0.2, 0.006, 28, 6, Math.PI), [0, 0.335, 0, 0.4, 1.15], 0x55585a);
    b.add('gloss', cyl(0.186, 0.186, 0.004, 24, 0.001), [0, 0.25, 0], 0x5a6f78);
    b.pop();
    {
      const G = new THREE.PlaneGeometry(0.62, 1, 14, 24);
      const p = G.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const t = p.getY(i) + 0.5;
        const f = Math.sin(x * 19 + t * 2);
        const d = Math.max(0, t - 0.52);
        const c = Math.min(1, d / 0.05);
        p.setXYZ(
          i,
          x * (1 - d * 0.25),
          0.036 + 0.012 * f * (1 - c) - Math.max(0, d - 0.015),
          -0.42 + Math.min(t, 0.53) + c * (0.11 + (0.018 + d * 0.05) * f),
        );
      }
      G.computeVertexNormals();
      const q = G.clone();
      q.scale(1, 1, 1);
      const ix = q.index.array;
      for (let i = 0; i < ix.length; i += 3) {
        const v = ix[i];
        ix[i] = ix[i + 1];
        ix[i + 1] = v;
      }
      q.computeVertexNormals();
      for (const k of [G, q]) b.add('matte', k, [2.62, TOP, 2.46, 0.82], 0xa83c28);
    }
    W.solid(5.35, 2.6, 0.9);
  }
  b.build(g, { from: 0, to: 3, mats: { letter: au, ring: limestone(1), lime: limestone(0) } });
  const lamp = W.light(0, HY + 2.5, 3.1, 15, [1, 0.56, 0.22], 0.2, { day: 0.25 });
  const up = W.light(-3.6, 1.0, 6.4, 13, [1, 0.74, 0.46], 0.5);
  for (const [x, z] of [
    [-6, 6],
    [6, 6],
    [6, -6],
    [-6, -6],
  ])
    W.lamp(x, 3.2, z, 9, 0.4);
  W.solid(0, 0, 5.6);
  // the knight raises his visor, light pours out underneath, and he lowers it again: from then on it burns behind the
  // slit and the breaths
  let T = -1;
  let vis = 0;
  let shut = 0;
  const pose = () => {
    vis = clamp((T - 2.6) / 1.7);
    const o = vis < 1 ? 1 + 2.2 * (vis - 1) ** 3 + 1.2 * (vis - 1) ** 2 : 1;
    shut = smooth(5.9, 7.1, T);
    visor.rotation.x = -0.64 * (vis <= 0 ? 0 : o) * (1 - shut) - 0.05 * shut;
  };
  let burst = 0;
  // two visitors look up at the number, a third has just come down from the ladder
  folk(W, g, [
    {
      x: -7.4,
      z: 3.4,
      y: 0.1,
      at: [-1, -1],
      she: 1,
      skin: 0xa06d47,
      top: 0x2f7f74,
      topDo: 'kurta',
      legs: 0xd8d2c4,
      legsDo: 'salwar',
      dupatta: 0xd9b45a,
      hairDo: 'plait',
      pose: 'point',
      nod: -0.3,
    },
    {
      x: -8.3,
      z: 2.4,
      y: 0.1,
      at: [-1, -2],
      skin: 0x86543a,
      top: 0xc9c2b2,
      legs: 0x35425a,
      pose: 'hips',
      nod: -0.32,
      pack: 0x5a6b3c,
      tall: 1.77,
    },
    {
      x: 4.1,
      z: 4.3,
      y: 0.1,
      at: [4.6, 2],
      skin: 0x7a4a2e,
      top: 0x5f7488,
      sleeve: 0.55,
      legs: 0x4a4238,
      apron: 0x6e2f22,
      hairDo: 'crop',
      hair: 0x6e6860,
      beard: 0.01,
      pose: 'hips',
      nod: -0.15,
    },
  ]);
  return {
    visit(w, instant) {
      if (T >= 0 && !instant) return;
      T = instant ? 99 : 0;
      uT.value = T;
      pose();
      if (!instant) {
        w.sound?.('whoosh', 0, 2, 0, 1);
      }
    },
    tick(dt) {
      if (tall()) u.uF.value.set(0.9, 13.9, -7.5, 0.64);
      else u.uF.value.set(1.5, 14, -7.5, flat() ? 0.82 : 0.92);
      const nt = U.uNight.value;
      const tm2 = U.uTime.value;
      if (T >= 0 && T < 12) {
        const t0 = T;
        T += dt;
        uT.value = T;
        pose();
        if (t0 < 2.6 && T >= 2.6) W.sound?.('clack', 0, 6, 0, 0.8);
        if (t0 < 6.9 && T >= 6.9) W.sound?.('clack', 0, 6, 0, 0.5);
        if (t0 < 3.4 && T >= 3.4) W.sound?.('bell', 0, 6, 0, 0.9);
        if (t0 < 5.1 && T >= 5.1) W.sound?.('chime', 0, 12, -7, 1);
        if (T < 4.2 && (burst += dt) > 0.05) {
          burst = 0;
          const a = Math.random() * 6.28;
          const p = _p.set(Math.cos(a) * 6.5, 0.4 + T * 1.8, Math.sin(a) * 6.5).applyMatrix4(g.matrixWorld);
          W.fx.emit({
            x: p.x,
            y: p.y,
            z: p.z,
            vy: 1.4,
            size: 0.05,
            grow: 0,
            life: 1.6,
            color: [1, 0.75, 0.35],
            alpha: 1,
            glow: 2.4,
            kind: 1,
            wind: 0.3,
          });
        }
      }
      const fl = 0.92 + 0.08 * Math.sin(tm2 * 3.1) * Math.sin(tm2 * 1.9);
      uC.value = (0.5 + 1.1 * vis + 1.4 * shut) * (1 - 0.4 * nt) * fl;
      lining.userData.k.value = (0.7 + 0.1 * vis + 4 * shut) * (1 - 0.35 * nt) * fl;
      lamp.k = (0.25 + 0.9 * vis * (1 - 0.6 * shut)) * (1 - 0.72 * nt) * fl;
    },
  };
}
const _p = new THREE.Vector3();
