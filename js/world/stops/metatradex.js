// MetaTradeX: a market chart cast in glass, standing in the lake at golden hour, with a jetty of weathered boards to
// look at it from.
import * as THREE from 'three';
import { U, COMMON, std } from '../../gfx/shared.js';
import { Builder, V, rbox, turn, cyl, torus, tube, letters, mat4, instances, lin, REFLECT_LAYER } from '../kit.js';
import { spline, rand, lerp, smooth } from './lib.js';
import { folk } from '../people.js';

// a phone held upright looks along the row instead of across it, so that more of the chart fits above the card
const tall = () => innerWidth < innerHeight;
export const shot = {
  get pos() {
    return tall() ? [-16, 1.6, -17] : [-13.5, 0.9, -22.8];
  },
  get look() {
    return tall() ? [-3, 4, -44] : [-1.6, 0.35, -44];
  },
  hour: 17,
  fov: 50,
};
export const plan = {
  clear: [
    [0, 0, 19, 6],
    [-6, -24, 22, 6],
    [-26, -20, 15, 6],
    [14, -20, 12, 5],
  ],
  ground: [{ x: -3, z: -21.6, w: 3.4, h: 9, r: 0, kind: 'cobble', soft: 1.2 }],
};

// ---- the chart: a gentle arc open towards the visitor
const N = 27;
const STEP = 2.3;
const CX = -4;
const CZ = 11;
const CR = 63;
const HW = 0.8;
const HD = 0.56; // slots, spacing, centre and radius of the arc, half width and depth of a candle
const slot = (u, o) => {
  const a = ((u - (N - 1) / 2) * STEP) / CR;
  o.x = CX + Math.sin(a) * CR;
  o.z = CZ - Math.cos(a) * CR;
  o.a = -a;
  return o;
};

const GLASS_V =
  COMMON +
  /* glsl */ `
    attribute vec4 iA, iB, iC;
    varying vec3 vP, vNl, vCam, vWPos;
    varying vec4 vB, vC;
    varying vec2 vR;
    void main() {
      vec3 h = vec3( ${HW}, max( ( iB.y - iB.x ) * .5, .05 ), ${HD} );
      vec3 p = position - sign( position ) * ( 1. - h );
      float c = cos( iA.w ), s = sin( iA.w );
      mat3 R = mat3( c, 0., -s, 0., 1., 0., s, 0., c );
      vec3 o = vec3( iA.x, ( iB.x + iB.y ) * .5, iA.z );
      vP = p;
      vNl = normal;
      vB = vec4( h, iC.z );
      vC = iC;
      vec4 w = modelMatrix * vec4( R * p + o, 1. );
      vWPos = w.xyz;
      float g = atan( -modelMatrix[ 2 ].x, modelMatrix[ 0 ].x );
      vR = vec2( iA.w - g, o.y );
      vec3 cl = ( inverse( modelMatrix ) * vec4( cameraPosition, 1. ) ).xyz - o;
      vCam = cl * R;
      gl_Position = projectionMatrix * viewMatrix * w;
    }
  `;
// Thick cast glass, traced per pixel: refract in, follow the ray through the block (with two inner bounces), gather the
// lit core on the way, refract out, look up the sky.
const GLASS_F =
  COMMON +
  /* glsl */ `
    varying vec3 vP, vNl, vCam, vWPos;
    varying vec4 vB, vC;
    varying vec2 vR;
    uniform float uGlow;
    uniform mat3 uL2W;
    uniform float uCore;
    vec3 toW( vec3 d ) {
      float c = cos( vR.x ), s = sin( vR.x );
      return vec3( c * d.x + s * d.z, d.y, -s * d.x + c * d.z );
    }
    vec3 env( vec3 d, float r ) {
      vec3 u = d;
      float dn = 1.;
      if ( d.y < 0. ) {
        u.y = -u.y;
        dn = .16 + .55 * pow( 1. - u.y, 4. );
      }
      float hill = smoothstep( .17, .05, u.y );
      vec3 s = skyReflect( normalize( vec3( u.x, max( u.y, .02 ), u.z ) ), r );
      vec3 haze = skyClear( normalize( vec3( u.x, .05, u.z ) ) ) * .42;
      s = mix( s, haze, hill * .8 );
      return s * dn + ( d.y < 0. ? skyIrradiance( vec3( 0., 1., 0. ) ) * vec3( .004, .016, .018 ) : vec3( 0. ) );
    }
    void main() {
      vec3 n = normalize( vNl ), v = normalize( vP - vCam ), h = vB.xyz;
      float seed = vC.w;
      // cast surface: long shallow ripples and a few bubbles
      vec2 q = abs( n.x ) > abs( n.z ) ? vP.zy : vP.xy;
      q += seed * 7.3;
      vec2 rp = vec2( texture2D( uNoise, q * vec2( .16, .045 ) ).r,
          texture2D( uNoise, q * vec2( .16, .045 ) + .37 ).r ) - .5;
      vec2 fine = vec2( texture2D( uNoise, q * .55 ).g, texture2D( uNoise, q * .55 + .61 ).g ) - .5;
      vec3 tw = abs( n.x ) > abs( n.z ) ? vec3( 0., rp.y + fine.y * .3, rp.x + fine.x * .3 )
          : vec3( rp.x + fine.x * .3, rp.y + fine.y * .3, 0. );
      n = normalize( n + tw * .34 );
      float nv = max( -dot( v, n ), .03 ), F = .043 + .957 * pow( 1. - nv, 5. );
      vec3 Ls = uSunDir, nW = toW( n ), vW = toW( v );
      vec3 sig = mix( vec3( .20, 2.9, 2.35 ), vec3( 2.35, .13, .95 ), vC.x ),
          hue = mix( vec3( 1., .115, .055 ), vec3( .07, .92, .36 ), vC.x );
      vec3 T = vec3( 1. ), L = vec3( 0. ), o = clamp( vP, -h, h ), d = refract( v, n, 1. / 1.5 );
      float core = 0., path = 0.;
      for ( int i = 0; i < 3; i ++ ) {
        vec3 tt = ( sign( d ) * h - o ) / ( d + sign( d ) * 1e-5 + 1e-7 );
        float t = max( min( tt.x, min( tt.y, tt.z ) ), 0. );
        vec2 oz = o.xz, dz = d.xz;
        float ta = clamp( -dot( oz, dz ) / max( dot( dz, dz ), 1e-4 ), 0., t ), r2 = dot( oz + dz * ta, oz + dz * ta ),
            yy = o.y + d.y * ta, cap = smoothstep( h.y + .05, h.y - .55, abs( yy ) );
        float g = ( .0042 / ( r2 + .0030 ) + .020 / ( r2 + .10 ) ) * cap;
        L += T * exp( -sig * ta * .55 ) * g * ( .7 + .3 * float( i == 0 ) );
        vec3 m = o + d * ( t * .5 );
        float cloud = .5 + texture2D( uNoise, m.xy * .22 + m.z * .3 + seed ).r;
        vec3 a = 1. - exp( -sig * t * .55 );
        vec3 dW = toW( d );
        float ph = .25 + 2.6 * pow( max( dot( dW, Ls ), 0. ), 5. );
        L += 0. * a;
        core += t * cloud * ph;
        T *= exp( -sig * t * .62 );
        path += t;
        o += d * t;
        vec3 e = t >= tt.x - 1e-5 ? vec3( sign( d.x ), 0., 0. ) : t >= tt.y - 1e-5 ? vec3( 0., sign( d.y ), 0. )
            : vec3( 0., 0., sign( d.z ) );
        vec2 w2 = ( texture2D( uNoise, o.xy * vec2( .13, .05 ) + o.z * .2 + seed * 3. ).rg - .5 ) * .30;
        vec3 en = normalize( e + vec3( w2.x, w2.y, w2.x ) * ( 1. - abs( e ) ) );
        vec3 out_ = refract( d, -en, 1.5 );
        if ( dot( out_, out_ ) > .1 ) {
          float f2 = .04 + .96 * pow( 1. - max( dot( out_, en ), 0. ), 5. );
          vec3 wO = toW( out_ );
          vec3 S = env( wO, .10 ) + uSunCol * 2.4 * pow( max( dot( wO, Ls ), 0. ), 90. );
          L = L * uGlow * uCore * ( 1. + 3.4 * vC.y ) * hue + S * T * ( 1. - f2 );
          T *= f2;
          L += T * env( toW( reflect( d, en ) ), .3 ) * .5;
          T *= 0.;
          break;
        } else {
          d = reflect( d, en );
          if ( i == 2 ) {
            L = L * uGlow * uCore * ( 1. + 3.4 * vC.y ) * hue + T * env( toW( d ), .4 );
            T *= 0.;
          }
        }
      }
      // light scattered inside: the glass itself glows when the sun stands behind it
      vec3 inner = ( uSunCol * .034 * cloudShadow( vWPos ) * smoothstep( -.02, .08, uSunDir.y ) * core
          + skyIrradiance( nW ) * .030 * path ) * hue;
      vec3 c = L + inner;
      float spk = smoothstep( .80, .93, texture2D( uNoise, ( q + v.xy * .25 ) * 1.9 ).b
          * texture2D( uNoise, ( q + v.xy * .25 ) * .31 ).g * 1.75 );
      c += hue * spk * ( skyIrradiance( vec3( 0., 1., 0. ) ) * .06 + uSunCol * .02 );
      vec3 R = reflect( vW, nW );
      vec3 H = normalize( Ls - vW );
      float nh = max( dot( nW, H ), 0. ), D = .0009 / ( PI * pow( nh * nh * ( .0009 - 1. ) + 1., 2. ) );
      c = c * ( 1. - F ) + env( R, .05 ) * F + uSunCol
          * min( D * .25 * ( .04 + .96 * pow( 1. - max( dot( -vW, H ), 0. ), 5. ) ), 40. ) * max( dot( nW, Ls ), 0. );
      // rounded edges catch the light
      gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
    }
  `;

/** Gold coin: plain rim, ring of beads and three rising bars, all as relief in the shader; reeded edge. */
function coinMaterial() {
  return std(
    { vertexColors: true, metalness: 1, roughness: 0.27 },
    {
      key: 'coin',
      vert: [
        ['#include <common>', '#include <common>\nvarying vec3 vCp; varying vec3 vCn;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\nvCp = position; vCn = normal;'],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vCp;
            varying vec3 vCn;
            float coinH( vec3 p, vec3 n ) {
              float r = length( p.xz ), a = atan( p.z, p.x );
              if ( abs( n.y ) < .55 ) return .0045 * sin( a * 84. );
              float h = .012 * smoothstep( .385, .372, r ) * -1.;
              vec2 b = vec2( fract( a * 40. / 6.2831853 ) - .5, 0. );
              float br = length( vec2( b.x * r * 6.2831853 / 40., r - .345 ) );
              h += .008 * smoothstep( .021, .010, br );
              h += .006 * ( smoothstep( .312, .306, r ) - smoothstep( .300, .294, r ) );
              vec2 q = p.xz;
              for ( int i = 0; i < 3; i ++ ) {
                float x = ( float( i ) - 1. ) * .125, t = .02 + float( i ) * .075;
                vec2 e = abs( q - vec2( x, ( t - .15 ) * .5 ) ) - vec2( .045, ( t + .15 ) * .5 );
                h += .011 * smoothstep( .010, -.012, max( e.x, e.y ) );
              }
              return h;
            }
          `,
        ],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float cw_ = textureLod( uNoise, vCp.xz * .9 + vWPos.xz * .3, 1. ).r;
            float roughnessFactor = roughness + ( cw_ - .5 ) * .22;
            {
              float bz = 0.;
              for ( int i = 0; i < 3; i ++ ) {
                float x = ( float( i ) - 1. ) * .125, t = .02 + float( i ) * .075;
                vec2 e = abs( vCp.xz - vec2( x, ( t - .15 ) * .5 ) ) - vec2( .045, ( t + .15 ) * .5 );
                bz = max( bz, smoothstep( .004, -.004, max( e.x, e.y ) ) );
              }
              float rr = length( vCp.xz ), fl = step( .55, abs( vCn.y ) ) * step( rr, .30 ) * ( 1. - bz );
              roughnessFactor = mix( roughnessFactor - .06 * bz, .50, fl );
              diffuseColor.rgb *= mix( 1., .74, fl );
            }
            diffuseColor.rgb *= mix( .82, 1.06, cw_ );
          `,
        ],
        [
          '#include <normal_fragment_maps>',
          /* glsl */ `
            {
              float fw = length( fwidth( vCp ) ), k_ = smoothstep( .030, .006, fw );
              if ( k_ > 0. ) {
                vec3 nn = normalize( vCn );
                float h0 = coinH( vCp, nn );
                vec2 dh = vec2( dFdx( h0 ), dFdy( h0 ) );
                vec3 q0 = dFdx( -vViewPosition ), q1 = dFdy( -vViewPosition ), r0 = cross( q1, normal ),
                    r1 = cross( normal, q0 );
                float dt = dot( q0, r0 );
                normal = normalize( abs( dt ) * normal - sign( dt ) * ( dh.x * r0 + dh.y * r1 ) * k_ * 1.5 );
              }
            }
          `,
        ],
      ],
    },
  );
}

export function build(W, g) {
  const kit = W.kit;
  const wy = -g.position.y;
  const G = new THREE.Group();
  g.add(G);
  const R = rand(4021);
  const o = { x: 0, z: 0, a: 0 };
  // ================================================================ chart data
  // Every slot has a target [open, close, low, high] in metres above the water and springs towards it.
  const cur = new Float32Array(N * 4);
  const vel = new Float32Array(N * 4);
  const tar = new Float32Array(N * 4);
  const mix = new Float32Array(N);
  const flash = new Float32Array(N);
  const seed = new Float32Array(N);
  const phase = new Float32Array(N);
  let price = 3.2;
  let trend = 0.35;
  let rallyT = -1;
  let scroll = 0;
  const candle = (bias) => {
    const op = price;
    const m = bias * 3.4 + (R() - 0.5) * 3.2;
    let cl = op + Math.sign(m || 1) * (1.45 + Math.abs(m) * 0.75);
    if (cl < 1.5) cl = op + 1.5 + R() * 1.6;
    if (cl > 8.4) cl = op - 1.6 - R() * 2;
    price = cl;
    return [op, cl, Math.max(0.85, Math.min(op, cl) - 0.25 - R() * 0.9), Math.max(op, cl) + 0.3 + R() * 1.1];
  };
  const put = (i, c, snap) => {
    for (let k = 0; k < 4; k++) {
      tar[i * 4 + k] = c[k];
      if (snap) {
        cur[i * 4 + k] = c[k];
        vel[i * 4 + k] = 0;
      }
    }
    if (snap) mix[i] = c[1] >= c[0] ? 1 : 0;
  };
  for (let i = 0; i < N; i++) {
    seed[i] = R();
    phase[i] = R() * 6.28;
    if (i % 5 === 0) trend = [0.6, -0.65, 0.75, -0.7, 0.55, -0.4][(i / 5) | 0];
    put(i, candle(trend), true);
  }
  const rise = (k) => {
    const t = k / (N - 1);
    const base = 1.1 + 7.8 * Math.pow(t, 1.25) + Math.sin(k * 1.35) * 0.4;
    const dn = k % 6 === 4;
    const b = dn ? -1.5 : 2.1 + 2.0 * t + (k % 3) * 0.4;
    return [
      base,
      base + b,
      Math.max(0.85, Math.min(base, base + b) - 0.35 - 0.4 * seed[k]),
      Math.max(base, base + b) + 0.45 + 0.8 * seed[k],
    ];
  };

  // ================================================================ glass, brass, floats, rings on the water
  const inst = (geo, attrs, mat) => {
    const q = new THREE.InstancedBufferGeometry();
    q.index = geo.index;
    q.setAttribute('position', geo.attributes.position);
    q.setAttribute('normal', geo.attributes.normal);
    for (const k in attrs) q.setAttribute(k, attrs[k]);
    q.instanceCount = N;
    const m = new THREE.Mesh(q, mat);
    m.frustumCulled = false;
    m.layers.enable(REFLECT_LAYER);
    G.add(m);
    return m;
  };
  const dyn = () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  const iA = dyn();
  const iB = dyn();
  const iC = dyn();
  const A = { iA, iB, iC };
  const uCore = { value: 1 };
  G.position.y = wy;
  inst(
    rbox(2, 2, 2, 0.085, 2),
    A,
    new THREE.ShaderMaterial({ uniforms: { ...U, uCore }, vertexShader: GLASS_V, fragmentShader: GLASS_F }),
  );
  // brass: part 0 = wick (low to high), 1 = slim stem down to the float, 2 = float, 3 = collar and finial; the part
  // number rides in the colour's alpha
  const brass = [];
  {
    const one = (geo, part, c) => {
      const n = geo.attributes.position.count;
      const q = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) q.set([...c, part], i * 4);
      geo = geo.index ? geo.toNonIndexed() : geo;
      const m2 = geo.attributes.position.count;
      const col = new Float32Array(m2 * 4);
      for (let i = 0; i < m2; i++) col.set([...c, part], i * 4);
      brass.push({ p: geo.attributes.position.array, n: geo.attributes.normal.array, c: col });
    };
    const B = lin(0xd9a441);
    const Bd = lin(0x9d7230);
    const wood = lin(0x57402c);
    one(cyl(0.075, 0.075, 1, 9, 0.0001), 0, B);
    one(cyl(0.048, 0.048, 1, 8, 0.0001), 1, Bd);
    one(
      turn(
        [
          [0, -0.35],
          [0.3, -0.35],
          [0.5, -0.12],
          [0.54, 0.04],
          [0.52, 0.1],
          [0.47, 0.13],
          [0.2, 0.15],
          [0.16, 0.2],
          [0.1, 0.27],
          [0.07, 0.3],
          [0, 0.3],
        ],
        16,
        { crease: 50 },
      ).scale(1.35, 1.1, 1.35),
      2,
      Bd,
    );
    one(
      torus(0.72, 0.045, 20, 4)
        .rotateX(Math.PI / 2)
        .translate(0, 0.05, 0),
      2,
      B,
    );
    one(
      turn(
        spline(
          [
            [0, 0],
            [0.1, 0.03],
            [0.115, 0.1],
            [0.06, 0.18],
            [0.02, 0.27],
            [0.001, 0.34],
          ],
          3,
        ),
        10,
      ).scale(1.4, 1.3, 1.4),
      3,
      B,
    );
    one(
      turn(
        [
          [0.052, -0.1],
          [0.115, -0.08],
          [0.115, -0.02],
          [0.15, 0.0],
          [0.15, 0.03],
          [0.052, 0.05],
        ],
        12,
      ).scale(1.45, 1.3, 1.45),
      4,
      B,
    );
    one(
      turn(
        [
          [0.052, -0.05],
          [0.15, -0.03],
          [0.15, 0.0],
          [0.115, 0.02],
          [0.115, 0.08],
          [0.052, 0.1],
        ],
        12,
      ).scale(1.45, 1.3, 1.45),
      5,
      B,
    );
  }
  const cat = (k) => {
    let n = 0;
    for (const b of brass) n += b[k].length;
    const f = new Float32Array(n);
    n = 0;
    for (const b of brass) {
      f.set(b[k], n);
      n += b[k].length;
    }
    return f;
  };
  const bg = new THREE.BufferGeometry();
  bg.setAttribute('position', new THREE.BufferAttribute(cat('p'), 3));
  bg.setAttribute('normal', new THREE.BufferAttribute(cat('n'), 3));
  const bm = inst(
    bg,
    { ...A, aC: new THREE.BufferAttribute(cat('c'), 4) },
    std(
      { metalness: 1, roughness: 0.26 },
      {
        key: 'wick',
        vert: [
          ['#include <common>', '#include <common>\nattribute vec4 iA, iB, iC, aC; varying vec3 vBc;'],
          [
            '#include <begin_vertex>',
            /* glsl */ `
              vec3 transformed = position;
              {
                float k_ = aC.w;
                float t0 = min( iB.x, iB.y ), t1 = max( iB.x, iB.y );
                if ( k_ < .5 ) transformed.y = mix( iB.z, iB.w, position.y );
                else if ( k_ < 1.5 ) transformed.y = mix( iA.y + .2, iB.z + .02, position.y );
                else if ( k_ < 2.5 ) transformed.y += iA.y;
                else if ( k_ < 3.5 ) transformed.y += iB.w - .02;
                else if ( k_ < 4.5 ) transformed.y += t0 - .03;
                else transformed.y += t1 + .03;
                float c_ = cos( iA.w ), s_ = sin( iA.w );
                transformed.xz = vec2( c_ * transformed.x + s_ * transformed.z,
                    -s_ * transformed.x + c_ * transformed.z ) + iA.xz;
                vBc = aC.rgb;
              }
            `,
          ],
        ],
        frag: [
          ['#include <common>', '#include <common>\nvarying vec3 vBc;'],
          ['#include <map_fragment>', 'diffuseColor.rgb *= vBc;'],
        ],
      },
    ),
  );
  // rings where the floats sit in the water, and the colour of the glass lying on it
  {
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const m = inst(
      pg,
      A,
      new THREE.ShaderMaterial({
        uniforms: { ...U, uGlow: U.uGlow },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        vertexShader:
          COMMON +
          /* glsl */ `
            attribute vec4 iA, iB, iC;
            varying vec2 vU;
            varying vec4 vC;
            varying vec3 vWPos;
            varying float vH;
            void main() {
              vU = position.xz * 2.;
              vC = iC;
              vH = min( iB.x, iB.y );
              vec4 w = modelMatrix * vec4( position.x * 6.4 + iA.x, .035, position.z * 6.4 + iA.z, 1. );
              vWPos = w.xyz;
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec2 vU;
            varying vec4 vC;
            varying vec3 vWPos;
            varying float vH;
            uniform float uGlow;
            void main() {
              float r = length( vU ) * 3.2;
              vec3 hue = mix( vec3( 1., .15, .07 ), vec3( .10, .9, .40 ), vC.x );
              float rip = 0.;
              for ( int i = 0; i < 3; i ++ ) {
                float k = fract( uTime * .22 + vC.w + float( i ) / 3. ), R0 = .74 + k * 2.2;
                rip += smoothstep( .07, 0., abs( r - R0 ) ) * ( 1. - k ) * smoothstep( 0., .15, k );
              }
              float brk = .45 + textureLod( uNoise, vWPos.xz * .5 + uTime * .03, 0. ).g;
              float pool = exp( -r * r * 1.1 ) / ( 1. + vH * .35 );
              vec3 c = skyIrradiance( vec3( 0., 1., 0. ) ) * .055 * rip * brk + hue * uGlow * pool * brk
                  * ( .035 + .10 * uNight + .5 * vC.y );
              c *= smoothstep( 3.2, 2.5, r );
              vec3 f0 = applyFog( vec3( 0. ), vWPos );
              gl_FragColor = vec4( c * max( applyFog( vec3( 1. ), vWPos ) - f0, 0. ), 1. );
            }
          `,
      }),
    );
    m.renderOrder = 24;
    m.layers.disable(REFLECT_LAYER);
  }
  // average line: a thread of light through the chart
  const SUB = 4;
  const LN = (N - 1) * SUB + 1;
  const RS = 8;
  const lp = new Float32Array(LN * RS * 3);
  const ln = new Float32Array(LN * RS * 3);
  const li = [];
  const avg = new Float32Array(N);
  const pts = new Float32Array(LN * 3);
  for (let i = 0; i < LN - 1; i++)
    for (let k = 0; k < RS; k++) {
      const a = i * RS + k;
      const b = i * RS + ((k + 1) % RS);
      li.push(a, a + RS, b, b, a + RS, b + RS);
    }
  const lg = new THREE.BufferGeometry();
  const lpa = new THREE.BufferAttribute(lp, 3).setUsage(THREE.DynamicDrawUsage);
  lg.setAttribute('position', lpa);
  lg.setAttribute('normal', new THREE.BufferAttribute(ln, 3));
  lg.setIndex(li);
  const lnA = lg.attributes.normal;
  const lineK = { value: 2 };
  const lineM = new THREE.ShaderMaterial({
    uniforms: { ...U, uK: lineK, uGlow: U.uGlow },
    vertexShader: /* glsl */ `
      varying vec3 vWPos, vNw;
      void main() {
        vec4 w = modelMatrix * vec4( position, 1. );
        vWPos = w.xyz;
        vNw = mat3( modelMatrix ) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader:
      COMMON +
      /* glsl */ `
        varying vec3 vWPos, vNw;
        uniform float uK, uGlow;
        void main() {
          vec3 v = normalize( cameraPosition - vWPos ), n = normalize( vNw );
          float f = max( dot( n, v ), 0. );
          vec3 c = mix( vec3( .75, .13, .01 ), vec3( 1., .66, .26 ), smoothstep( .45, 1., f ) ) * uK * uGlow
              + skyReflect( reflect( -v, n ), .1 ) * ( .04 + .6 * pow( 1. - f, 4. ) );
          gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
        }
      `,
  });
  const line = new THREE.Mesh(lg, lineM);
  line.frustumCulled = false;
  line.layers.enable(REFLECT_LAYER);
  G.add(line);
  const RC = Array.from({ length: RS }, (_, k) => [
    Math.cos((k / RS) * 6.2832) * 0.05,
    Math.sin((k / RS) * 6.2832) * 0.05,
  ]);
  const o2 = { x: 0, z: 0, a: 0 };

  function chart(dt, t) {
    scroll += dt / 7;
    if (scroll >= 1) {
      scroll -= 1;
      cur.copyWithin(0, 4);
      vel.copyWithin(0, 4);
      tar.copyWithin(0, 4);
      mix.copyWithin(0, 1);
      flash.copyWithin(0, 1);
      seed.copyWithin(0, 1);
      phase.copyWithin(0, 1);
      const i = N - 1;
      seed[i] = Math.random();
      phase[i] = Math.random() * 6.28;
      if (Math.random() < 0.25) trend = (Math.random() - 0.52) * 1.5;
      if (price > 7.4) trend = -0.5;
      put(i, candle(trend), false);
      for (let k = 0; k < 4; k++) {
        cur[i * 4 + k] = tar[i * 4];
        vel[i * 4 + k] = 0;
      }
      mix[i] = tar[i * 4 + 1] >= tar[i * 4] ? 1 : 0;
    }
    const e = Math.min(dt, 0.05);
    for (let i = 0; i < N; i++) {
      const j = i * 4;
      const live = i >= N - 3 ? 1 : 0.35;
      const wob = Math.sin(t * 0.9 + phase[i]) * 0.1 + Math.sin(t * 0.37 + phase[i] * 2.1) * 0.16;
      for (let k = 0; k < 4; k++) {
        const goal = tar[j + k] + (k === 1 ? wob * live * 1.6 : k > 1 ? wob * 0.4 : 0);
        const stiff = 34;
        vel[j + k] += ((goal - cur[j + k]) * stiff - vel[j + k] * 6.4) * e;
        cur[j + k] += vel[j + k] * e;
      }
      const up = cur[j + 1] >= cur[j] ? 1 : 0;
      mix[i] += (up - mix[i]) * Math.min(1, e * 5);
      flash[i] *= Math.exp(-e * 1.5);
      const u = i - scroll;
      const sink = smooth(0.6, -0.9, u);
      const p = slot(u, o);
      const bob = Math.sin(t * 1.1 + phase[i]) * 0.035;
      const grow = smooth(N - 1, N - 1.9, u);
      const dn = sink * 16;
      iA.array.set([p.x, bob - dn - (1 - grow) * 0.6, p.z, p.a], j);
      let a = Math.min(cur[j], cur[j + 1]);
      let b = Math.max(cur[j], cur[j + 1]);
      let l = Math.min(cur[j + 2], a - 0.12);
      let h = Math.max(cur[j + 3], b + 0.12);
      const mid = a;
      a = lerp(mid, a, grow);
      b = lerp(mid + 0.12, b, grow);
      h = lerp(mid + 0.3, h, grow);
      if (b - a < 0.12) b = a + 0.12;
      iB.array.set([a + bob - dn, b + bob - dn, l + bob - dn, h + bob - dn], j);
      iC.array.set([mix[i], flash[i], 0, seed[i]], j);
      avg[i] = (a + b) / 2;
    }
    iA.needsUpdate = iB.needsUpdate = iC.needsUpdate = true;
    // smooth the average over five candles, then run a curve through it
    for (let q = 0; q < LN; q++) {
      const at = 0.7 + (q / (LN - 1)) * (N - 2.9);
      const u = Math.min(N - 1.001, at + scroll);
      const i = u | 0;
      const f = u - i;
      const m = (c) => {
        let s = 0;
        let w = 0;
        for (let k = -3; k <= 3; k++) {
          const z = c + k;
          if (z < 0 || z >= N) continue;
          const ww = 4 - Math.abs(k);
          s += avg[z] * ww;
          w += ww;
        }
        return s / w;
      };
      const y0 = m(Math.max(0, i - 1));
      const y1 = m(i);
      const y2 = m(Math.min(N - 1, i + 1));
      const y3 = m(Math.min(N - 1, i + 2));
      const y =
        0.5 *
        (2 * y1 + (y2 - y0) * f + (2 * y0 - 5 * y1 + 4 * y2 - y3) * f * f + (3 * y1 - y0 - 3 * y2 + y3) * f * f * f);
      const p = slot(at, o2);
      pts[q * 3] = p.x + Math.sin(p.a) * 0.92;
      pts[q * 3 + 1] = y;
      pts[q * 3 + 2] = p.z + Math.cos(p.a) * 0.92;
    }
    for (let q = 0; q < LN; q++) {
      const a = Math.max(0, q - 1) * 3;
      const b = Math.min(LN - 1, q + 1) * 3;
      let dx = pts[b] - pts[a];
      let dy = pts[b + 1] - pts[a + 1];
      let dz = pts[b + 2] - pts[a + 2];
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
      const hl = Math.hypot(dx, dz) || 1;
      const sx = -dz / hl;
      const sz = dx / hl;
      const ux = (-dy * dx) / hl;
      const uy = hl;
      const uz = (-dy * dz) / hl;
      for (let k = 0; k < RS; k++) {
        const c = RC[k];
        const w = (q * RS + k) * 3;
        lp[w] = pts[q * 3] + sx * c[0] + ux * c[1];
        lp[w + 1] = pts[q * 3 + 1] + uy * c[1];
        lp[w + 2] = pts[q * 3 + 2] + sz * c[0] + uz * c[1];
        ln[w] = (sx * c[0] + ux * c[1]) * 20;
        ln[w + 1] = uy * c[1] * 20;
        ln[w + 2] = (sz * c[0] + uz * c[1]) * 20;
      }
    }
    lpa.needsUpdate = lnA.needsUpdate = true;
  }
  chart(0, 0);

  // ================================================================ jetty (own frame: deck top at y = 0)
  const JX = -3;
  const D0 = -25.2;
  const DY = wy + 1.05;
  const JW = 2.6;
  const HX0 = -5.2;
  const HX1 = 6.4;
  const HZ0 = -34.6;
  const HZ1 = -40.4;
  const J = new THREE.Group();
  J.position.set(0, DY, 0);
  g.add(J);
  const H = (x, z) => W.ground(x, z) - DY;
  const b = new Builder(kit);
  const r2 = rand(99);
  const tone = (k = 0.2) => {
    const v = 1 - k / 2 + r2() * k;
    const w = r2() * 0.1;
    return [v * 2.0 * (1.02 + w * 0.5), v * 1.78 * (0.96 + w * 0.2), v * 1.5 * (0.9 - w * 0.2)];
  };
  const board = (x, z, w, d, along) => {
    const t = 0.055 + r2() * 0.012;
    const y = -t / 2 + (r2() - 0.5) * 0.012;
    b.add(
      'greyV',
      rbox(w, t, d, 0.012, 1),
      [x + (r2() - 0.5) * 0.05, y, z, (r2() - 0.5) * 0.012, 0, (r2() - 0.5) * 0.006],
      tone(0.42),
    );
    for (const s of [-1, 1])
      for (const q of [-0.05, 0.05]) b.add('steel', NAIL, [x + s * (w / 2 - 0.22), 0.004, z + q], 0x5a4a3c);
  };
  for (let z = D0 - 0.1; z > HZ0; z -= 0.262) board(JX, z, JW, 0.24);
  for (let z = HZ0 - 0.13; z > HZ1; z -= 0.262) {
    const sp = lerp(HX0 + 3, HX1 - 3, r2());
    const c0 = HX0;
    const c1 = HX1;
    board((c0 + sp) / 2, z, sp - c0 - 0.015, 0.24);
    board((c1 + sp) / 2, z, c1 - sp - 0.015, 0.24);
  }
  // stringers, cross beams, piles with bracing and a tide line
  for (const x of [JX - 1.1, JX, JX + 1.1])
    b.box('grey', 0.14, 0.24, D0 - HZ0 + 0.3, [x, -0.19, (D0 + HZ0) / 2], [1.1, 0.96, 0.8], 0.012);
  for (let z = HZ0 - 0.4; z > HZ1; z -= 1.25)
    b.box('greyV', HX1 - HX0 - 0.1, 0.24, 0.14, [(HX0 + HX1) / 2, -0.19, z], [1.1, 0.96, 0.8], 0.012);
  const pile = (x, z, top, r = 0.15) => {
    const y0 = H(x, z) - 0.6;
    const h = top - y0;
    b.add(
      'grey',
      turn(
        [
          [r * 1.04, 0],
          [r * 1.02, h * 0.5],
          [r * 0.96, h - 0.05],
          [r * 0.84, h],
          [0, h + 0.012],
        ],
        14,
      ),
      [x, y0, z, r2() * 6, (r2() - 0.5) * 0.02, (r2() - 0.5) * 0.02],
      (px, py) => {
        const q = y0 + py;
        const wet = smooth(-0.62, -0.86, q);
        const gr = Math.max(0, 1 - Math.abs(q + 0.98) / 0.22);
        return [lerp(1.75, 0.42, wet) + gr * 0.02, lerp(1.52, 0.38, wet) + gr * 0.22, lerp(1.24, 0.3, wet)];
      },
    );
    if (top > 0.2)
      b.add(
        'steel',
        turn(
          [
            [r * 1.07, 0],
            [r * 1.07, 0.05],
            [r * 0.9, 0.07],
            [0, 0.1],
          ],
          14,
        ),
        [x, top - 0.03, z],
        0x4c4a46,
      );
    return [x, z, top];
  };
  const P = [];
  for (const z of [-25.6, -28.6, -31.6])
    for (const s of [-1, 1]) P.push(pile(JX + s * 1.42, z, s < 0 && z === -28.6 ? 1.05 : 0.62));
  for (const x of [HX0 - 0.1, -1.4, 2.4, HX1 + 0.1])
    for (const z of [HZ0 + 0.05, HZ1 - 0.05])
      if (!(z > -35 && x < -1 && x > -4.4))
        P.push(pile(x, z, x === 2.4 && z < -40 ? 1.1 : x < -5 || x > 6 ? 2.3 : 0.7));
  for (const z of [-28.6, -31.6])
    b.beam('grey', [JX - 1.42, -0.35, z], [JX + 1.42, -0.95, z], 0.05, 0.14, [1.1, 0.96, 0.8], 0.01);
  for (const [x0, x1] of [
    [HX0, -1.4],
    [2.4, HX1],
  ])
    for (const s of [0, 1])
      b.beam(
        'grey',
        [s ? x1 : x0, -0.32, HZ1 - 0.02],
        [s ? x0 : x1, -0.98, HZ1 - 0.02],
        0.05,
        0.13,
        [1.1, 0.96, 0.8],
        0.01,
      );
  // steps from the lawn: heavy timber treads on stone cheeks
  const Z0 = -20.0;
  const top0 = H(JX, Z0) + 0.05;
  const n = Math.max(4, Math.round(top0 / 0.17));
  for (let i = 0; i < n; i++) {
    const y = top0 * (1 - (i + 1) / (n + 1));
    const z = lerp(Z0, D0, (i + 0.5) / n);
    const d = (Z0 - D0) / n + 0.05;
    b.box('stone', 2.7, 0.5, d, [JX, y - 0.31, z], [0.92, 0.9, 0.86], 0.03, 2);
    b.box('greyV', 2.62, 0.075, d - 0.04, [JX, y - 0.03, z + 0.01], tone(0.3), 0.014);
  }
  for (const s of [-1, 1])
    for (let i = 0; i < 9; i++) {
      const z = lerp(Z0 + 0.5, D0 + 0.2, i / 8);
      const x = JX + s * 1.72;
      const y = Math.max(H(x, z), top0 * (1 - (i + 0.5) / 9)) - 0.08;
      const q = 0.3 + r2() * 0.13;
      b.add(
        'conc',
        ROCK(i % 3),
        [x + s * r2() * 0.12, y, z, r2() * 6, r2() * 0.3, 0, [q * 1.25, q * 0.95, q * 1.1]],
        [1, 0.95, 0.85],
      );
    }
  // rope rail on the shore side of the walk
  const rope = (a, c, sag, r = 0.022) => {
    const pt = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pt.push([lerp(a[0], c[0], t), lerp(a[1], c[1], t) - sag * 4 * t * (1 - t), lerp(a[2], c[2], t)]);
    }
    b.add('matte', tube(pt, r, 20, 7), [0, 0, 0], 0xb59a6c);
  };
  rope([JX + 1.42, 0.52, -25.6], [JX + 1.42, 0.52, -28.6], 0.16);
  rope([JX + 1.42, 0.52, -28.6], [JX + 1.42, 0.52, -31.6], 0.16);
  for (const z of [-25.6, -28.6, -31.6])
    for (const y of [0.48, 0.53])
      b.add('matte', torus(0.155, 0.022, 16, 6).rotateX(Math.PI / 2), [JX + 1.42, y, z], 0xb59a6c);
  // name over the way down
  {
    const y0 = H(JX, -19.4);
    const hh = 3.5;
    b.push(JX, y0, -19.4, 0, 0, 0, 1.25);
    for (const s of [-1, 1]) {
      b.box('grey', 0.24, hh + 0.9, 0.24, [s * 2.55, hh / 2 - 0.45, 0], [1.7, 1.45, 1.15], 0.025, 2);
      b.add(
        'metal',
        turn(
          [
            [0.19, 0],
            [0.19, 0.04],
            [0.05, 0.14],
            [0, 0.15],
          ],
          4,
          { crease: 20 },
        ),
        [s * 2.55, hh, 0, Math.PI / 4],
        0x8d6a30,
      );
      b.beam('grey', [s * 2.52, hh - 1.35, 0], [s * 1.75, hh - 0.62, 0], 0.09, 0.12, [1.6, 1.36, 1.08], 0.012);
      b.add('stone', rbox(0.62, 0.4, 0.62, 0.05, 2), [s * 2.55, 0.06, 0], 0xd8d2c6);
    }
    b.box('greyV', 5.9, 0.16, 0.26, [0, hh - 0.52, 0], [1.6, 1.36, 1.08], 0.02, 2);
    for (let k = 0; k < 4; k++)
      b.box(
        'greyV',
        4.55,
        0.262,
        0.07,
        [(r2() - 0.5) * 0.03, hh - 0.9 - k * 0.268, 0],
        [0.62 + r2() * 0.12, 0.47 + r2() * 0.07, 0.34],
        0.012,
      );
    for (const x of [-2.13, 2.13]) {
      b.box('metal', 0.07, 1.22, 0.1, [x, hh - 1.22, 0], 0x9a7432, 0.01);
      for (const s of [-1, 1]) b.add('metal', torus(0.05, 0.014, 14, 6), [x, hh - 0.62, s * 0.0], 0x9a7432);
    }
    for (const f of [0, Math.PI]) {
      b.push(0, 0, 0, f);
      b.add(
        'name',
        letters('MetaTradeX', 0.5, 0.05, { weight: 800, bevel: 0.01 }),
        [0, hh - 1.33, 0.058],
        [1, 0.8, 0.46],
      );
      if (!f)
        b.add(
          'name',
          letters('live graphs for 100+ coins', 0.155, 0.02, { weight: 700, bevel: 0.003, res: 46 }),
          [0, hh - 1.7, 0.046],
          [1, 0.86, 0.62],
        );
      b.pop();
    }
    b.pop();
    W.solid(JX - 3.2, -19.4, 0.3);
    W.solid(JX + 3.2, -19.4, 0.3);
  }
  // lanterns on the tall corner piles
  const lamps = [
    [HX0 - 0.1, HZ0 + 0.05],
    [HX0 - 0.1, HZ1 - 0.05],
    [HX1 + 0.1, HZ0 + 0.05],
    [HX1 + 0.1, HZ1 - 0.05],
  ];
  for (const [x, z] of lamps) {
    const y = 2.36;
    b.push(x, y, z);
    b.add(
      'metal',
      turn(
        [
          [0, 0],
          [0.15, 0],
          [0.17, 0.03],
          [0.17, 0.06],
          [0.13, 0.07],
          [0, 0.07],
        ],
        18,
      ),
      [0, 0, 0],
      0x8d6a30,
    );
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.2832;
      b.add('metal', cyl(0.01, 0.01, 0.3, 6, 0.001), [Math.cos(a) * 0.135, 0.06, Math.sin(a) * 0.135], 0x8d6a30);
    }
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.17, 0.35],
            [0.19, 0.37],
            [0.12, 0.44],
            [0.05, 0.49],
            [0.045, 0.53],
            [0.001, 0.55],
          ],
          3,
        ),
        18,
      ),
      [0, 0, 0],
      0x9a7432,
    );
    b.add('metal', torus(0.05, 0.01, 16, 6), [0, 0.6, 0], 0x8d6a30);
    b.add(
      'lan',
      turn(
        spline(
          [
            [0.03, 0.07],
            [0.095, 0.1],
            [0.1, 0.24],
            [0.06, 0.33],
            [0.02, 0.35],
          ],
          3,
        ),
        14,
      ),
      [0, 0, 0],
      [1, 0.6, 0.22],
    );
    b.pop();
    W.halo(x, DY + y + 0.2, z, 1.0, [1, 0.62, 0.26], 0.05);
  }
  W.lamp(JX, H(JX, -19) + DY + 2.4, -19, 11, 0.6);
  // demo data: a small enamel sign on the corner
  {
    b.push(JX - 1.12, 0, HZ0 + 1.35, -0.72);
    b.box('grey', 0.08, 1.42, 0.08, [0, 0.71, 0], [0.8, 0.72, 0.62], 0.012);
    b.box('gloss', 0.98, 0.36, 0.035, [0, 1.36, 0.06], 0x14343a, 0.012, 2);
    b.box('metal', 1.04, 0.42, 0.02, [0, 1.36, 0.045], 0xa57c38, 0.01);
    b.add(
      'name',
      letters('demo data', 0.145, 0.012, { weight: 700, bevel: 0.003, res: 80 }),
      [0, 1.312, 0.082],
      [1, 0.9, 0.74],
    );
    b.pop();
  }

  // ================================================================ gold
  const RC0 = 0.43;
  const TH = 0.088;
  const coinM = coinMaterial();
  const coinG = turn(
    [
      [0, 0],
      [0.414, 0],
      [RC0, 0.014],
      [RC0, TH - 0.014],
      [0.414, TH],
      [0, TH],
    ].map(([a, y]) => [a, y - TH / 2]),
    24,
    { crease: 28 },
  );
  const gold = [1.0, 0.6, 0.17];
  const gc = () => {
    const v = 0.88 + r2() * 0.18;
    return [gold[0] * v, gold[1] * v * (0.97 + r2() * 0.05), gold[2] * v];
  };
  const still = [];
  const sc = [];
  const stack = (x, z, k) => {
    let dx = 0;
    let dz = 0;
    for (let i = 0; i < k; i++) {
      dx += (r2() - 0.5) * 0.045;
      dz += (r2() - 0.5) * 0.045;
      still.push(mat4(x + dx, TH / 2 + i * TH, z + dz, r2() * 6.28));
      sc.push(gc());
    }
    return [x + dx, k * TH, z + dz];
  };
  const tall = [stack(0.6, -36.0, 13), stack(1.65, -36.5, 15), stack(1.1, -37.5, 10)];
  for (const [x, z, k] of [
    [2.75, -35.9, 7],
    [-4.4, -38.9, 5],
    [-3.5, -39.4, 9],
    [5.4, -39.3, 12],
    [4.5, -39.7, 6],
    [5.5, -38.3, 3],
    [-4.55, -36.6, 2],
  ])
    stack(x, z, k);
  for (const [x, z, a] of [
    [2.12, -37.35, 0.35],
    [0.05, -36.75, -0.3],
  ]) {
    still.push(mat4(x, 0.1, z, a, 0.12));
    sc.push(gc());
  }
  // coins that will fall: they start as the upper part of the tall stacks and in the crate, and end up over the boards
  // and in the lake
  const CR0 = [3.95, 0.62, -36.9];
  const NF = 74;
  const fall = [];
  const done = [];
  for (let i = 0; i < NF; i++) {
    const s = i < 42 ? i % 3 : 3;
    const h = s === 3 ? 0 : (i / 3) | 0;
    const st =
      s === 3
        ? [CR0[0] + (r2() - 0.5) * 0.55, CR0[1] + (i - 42) * 0.013, CR0[2] + (r2() - 0.5) * 0.45]
        : [tall[s][0] + (r2() - 0.5) * 0.05, tall[s][1] + TH / 2 + h * TH, tall[s][2] + (r2() - 0.5) * 0.05];
    let en = null;
    const lake = i % 5 === 3;
    for (let k = 0; k < 60 && !en; k++) {
      const x = lake ? 7.4 + r2() * 2.2 : lerp(HX0 + 0.6, HX1 - 0.5, r2());
      const z = lake ? lerp(HZ1, HZ0, r2()) : lerp(HZ1 + 0.45, HZ0 - 0.5, r2());
      if (!lake && done.some((q) => Math.hypot(q[0] - x, q[2] - z) < (k < 40 ? 0.88 : 0.62))) continue;
      if (!lake && still.some((m) => Math.hypot(m.elements[12] - x, m.elements[14] - z) < 0.95)) continue;
      if (!lake && Math.hypot(x - CR0[0], z - CR0[2]) < 1.1) continue;
      en = [x, lake ? -2.4 : TH / 2 + 0.004, z];
    }
    if (!en) {
      const q = done[(r2() * done.length) | 0] || [0, 0, -37];
      en = [q[0] + 0.33 * Math.cos(i), TH * 1.5 + 0.03, q[2] + 0.33 * Math.sin(i)];
    }
    if (!lake) done.push(en);
    const q0 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(s === 3 ? (r2() - 0.5) * 1.2 : 0, r2() * 6, s === 3 ? (r2() - 0.5) * 1.2 : 0),
    );
    const q1 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(en[1] > TH ? 0.13 * Math.sin(i) : 0, r2() * 6, en[1] > TH ? 0.13 * Math.cos(i) : 0),
    );
    const up = 0.5 + r2() * 1.5;
    const t0 = (s === 3 ? 0.1 + (i - 42) * 0.035 : 0.4 + s * 0.35 + (13 - h) * 0.05) + r2() * 0.12;
    const T = Math.sqrt((2 * up) / 7) + Math.sqrt((2 * (up + st[1] - en[1])) / 7);
    fall.push({
      st,
      en,
      q0,
      q1,
      up,
      t0,
      T,
      ax: V(r2() - 0.5, 0, r2() - 0.5).normalize(),
      sp: (1 + ((r2() * 3) | 0)) * 6.2832,
      lake,
      wet: false,
    });
    sc.push(gc());
  }
  const coins = instances(kit, coinG, coinM, [...still, ...fall.map(() => new THREE.Matrix4())], sc, {
    from: 0,
    to: 1,
    reflect: true,
  });
  coins.frustumCulled = false;
  J.add(coins);
  const NS = still.length;
  const tm = new THREE.Matrix4();
  const tp = V();
  const tq = new THREE.Quaternion();
  const ts = V(1, 1, 1);
  const tr = new THREE.Quaternion();
  function poseCoins(t) {
    for (let i = 0; i < NF; i++) {
      const f = fall[i];
      const k = t - f.t0;
      if (k <= 0) {
        tp.set(...f.st);
        tq.copy(f.q0);
      } else if (k < f.T) {
        const u = k / f.T;
        const v = Math.sqrt(14 * f.up);
        tp.set(lerp(f.st[0], f.en[0], u), f.st[1] + v * k - 3.5 * k * k, lerp(f.st[2], f.en[2], u));
        tq.slerpQuaternions(f.q0, f.q1, u);
        tr.setFromAxisAngle(f.ax, f.sp * u);
        tq.premultiply(tr);
      } else {
        const u = Math.min(1, (k - f.T) / 0.75);
        const w = f.lake ? 0 : Math.abs(Math.sin(u * 9.42)) * (1 - u) * (1 - u) * 0.24;
        tp.set(f.en[0], f.en[1] + w, f.en[2]);
        tq.copy(f.q1);
        tr.setFromAxisAngle(f.ax, Math.sin(u * 14) * (1 - u) * 0.45);
        tq.premultiply(tr);
      }
      tm.compose(tp, tq, ts);
      coins.setMatrixAt(NS + i, tm);
    }
    coins.instanceMatrix.needsUpdate = true;
  }
  poseCoins(-1);
  // the crate they came in
  {
    b.push(CR0[0], 0, CR0[2], 0.35);
    for (let k = 0; k < 3; k++) {
      for (const s of [-1, 1]) {
        b.box('planks', 1.22, 0.19, 0.035, [0, 0.13 + k * 0.205, s * 0.46], tone(0.25), 0.008);
        b.box('planks', 0.035, 0.19, 0.89, [s * 0.6, 0.13 + k * 0.205, 0], tone(0.25), 0.008);
      }
    }
    b.box('planks', 1.2, 0.04, 0.9, [0, 0.045, 0], [0.7, 0.62, 0.55], 0.006);
    for (const x of [-1, 1])
      for (const z of [-1, 1]) b.box('planksV', 0.07, 0.66, 0.07, [x * 0.555, 0.34, z * 0.41], [0.8, 0.7, 0.6], 0.01);
    for (const s of [-1, 1]) {
      b.box('steel', 1.27, 0.045, 0.012, [0, 0.335, s * 0.482], 0x3f3a34, 0.003);
      b.add('matte', torus(0.13, 0.017, 16, 7, Math.PI).rotateZ(Math.PI), [s * 0.63, 0.44, 0, Math.PI / 2], 0xb59a6c);
    }
    b.pop();
  }

  // =========================================== traces of people: a stool, a mug, a coil of rope, a lifebuoy, a cushion
  {
    b.push(-1.2, 0, -39.2, 0.4);
    b.add(
      'planks',
      turn(
        [
          [0, 0],
          [0.19, 0],
          [0.205, 0.015],
          [0.205, 0.035],
          [0.19, 0.05],
          [0, 0.045],
        ],
        24,
      ),
      [0, 0.43, 0],
      [0.95, 0.78, 0.62],
    );
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094;
      b.beam(
        'planksV',
        [Math.cos(a) * 0.11, 0.44, Math.sin(a) * 0.11],
        [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2],
        0.038,
        0.038,
        [0.85, 0.7, 0.55],
        0.012,
      );
    }
    b.add(
      'gloss',
      turn(
        [
          [0, 0],
          [0.036, 0],
          [0.041, 0.01],
          [0.042, 0.092],
          [0.039, 0.095],
          [0.037, 0.09],
          [0.036, 0.02],
          [0, 0.018],
        ],
        20,
      ),
      [0.05, 0.48, 0.03],
      0xe9e2d2,
    );
    b.add('gloss', torus(0.026, 0.006, 14, 6), [0.103, 0.527, 0.03], 0xe9e2d2);
    b.pop();
    for (let k = 0; k < 5; k++)
      for (let j = 0; j < 2; j++)
        b.add(
          'matte',
          torus(0.16 + k * 0.045 - j * 0.02, 0.023, 24, 5).rotateX(Math.PI / 2),
          [-2.55, 0.023 + j * 0.042, -39.7, k],
          0xbba172,
        );
    b.push(JX - 1.42 + 0.02, 0.62, -28.6, Math.PI / 2 + Math.PI, 0.06);
    b.add('paint', torus(0.27, 0.068, 36, 12), [0, 0, 0.2], (x, y) => {
      const a = (Math.atan2(y, x) / 6.2832) * 8;
      return Math.floor(a + 8.5) % 2 ? lin(0xe8622c) : lin(0xf0eadc);
    });
    b.pop();
  }

  // ================================================================ a rowing boat, lofted from ribs
  const boat = new THREE.Group();
  {
    const L = 3.7;
    const q = new Builder(kit);
    const NU = 22;
    const NV = 20;
    const hull = (off, inn) => {
      const P2 = [];
      const I2 = [];
      for (let i = 0; i <= NU; i++) {
        const t = (i / NU) * 2 - 1;
        const bw =
          t > 0
            ? Math.pow(Math.max(0, 1 - Math.pow(t, 2.4)), 0.72)
            : Math.pow(Math.max(0, 1 - Math.pow(-t, 3.4) * 0.46), 0.9);
        const W3 = 0.66 * bw - off;
        const sheer = 0.42 + 0.2 * Math.pow(Math.abs(t), 2.2) + (t > 0 ? 0.08 * t * t : 0);
        const keel = -0.12 + 0.18 * Math.pow(Math.max(0, t), 5) + off;
        for (let j = 0; j <= NV; j++) {
          const s = (j / NV) * 2 - 1;
          const a = Math.abs(s);
          const y = keel + (sheer - keel) * Math.pow(a, 1.75);
          const x = Math.sign(s) * W3 * Math.pow(a, 0.62);
          const lap = inn ? 0 : 0.01 * ((a * 5) % 1);
          P2.push(Math.max(0.001, 1) * x * (1 + lap), y, (t * L) / 2 - (t > 0.98 ? off : 0));
        }
      }
      for (let i = 0; i < NU; i++)
        for (let j = 0; j < NV; j++) {
          const a = i * (NV + 1) + j;
          const c = a + NV + 1;
          inn ? I2.push(a, c, a + 1, a + 1, c, c + 1) : I2.push(a, a + 1, c, a + 1, c + 1, c);
        }
      const m = new THREE.BufferGeometry();
      m.setAttribute('position', new THREE.Float32BufferAttribute(P2, 3));
      m.setIndex(I2);
      m.computeVertexNormals();
      return m;
    };
    q.add('paint', hull(0, false), [0, 0, 0], (x, y, z, i) => {
      const a = Math.abs(((i % (NV + 1)) / NV) * 2 - 1);
      return a > 0.98 ? lin(0xc8963c) : a > 0.7 ? lin(0xe7dcc4) : a > 0.42 ? lin(0x1d5a63) : lin(0x7c3a24);
    });
    q.add('planks', hull(0.035, true), [0, 0, 0], [0.85, 0.68, 0.52]);
    {
      const rim = (s) => {
        const p2 = [];
        for (let i = 0; i <= 20; i++) {
          const t = (i / 20) * 2 - 1;
          const bw =
            t > 0
              ? Math.pow(Math.max(0, 1 - Math.pow(t, 2.4)), 0.72)
              : Math.pow(Math.max(0, 1 - Math.pow(-t, 3.4) * 0.46), 0.9);
          p2.push([
            s * (0.655 * bw),
            0.425 + 0.2 * Math.pow(Math.abs(t), 2.2) + (t > 0 ? 0.08 * t * t : 0),
            (t * L) / 2,
          ]);
        }
        return tube(p2, 0.032, 40, 7);
      };
      for (const s of [-1, 1]) q.add('planks', rim(s), [0, 0, 0], [1.0, 0.78, 0.58]);
    }
    q.box('planks', 0.94, 0.5, 0.05, [0, 0.33, -L / 2 + 0.03], [0.9, 0.7, 0.5], 0.02, 2);
    for (const [z, w] of [
      [-1.15, 1.1],
      [-0.05, 1.24],
      [0.95, 0.94],
    ])
      q.box('planks', w, 0.035, 0.26, [0, 0.31, z], tone(0.2), 0.01);
    for (let i = 0; i < 4; i++) q.box('planks', 0.15, 0.02, 2.4, [(i - 1.5) * 0.17, 0.02, -0.1], tone(0.3), 0.005);
    for (const s of [-1, 1]) {
      q.push(s * 0.22, 0.4, -0.1, s * 0.05, 0.02);
      q.add('planks', cyl(0.024, 0.02, 2.1, 10, 0.004).rotateX(Math.PI / 2), [0, 0, -1.2], [1, 0.8, 0.6]);
      q.box('planks', 0.14, 0.02, 0.55, [0, 0, 1.12], [1, 0.8, 0.6], 0.008, 2);
      q.pop();
      q.add('metal', torus(0.035, 0.008, 12, 6), [s * 0.64, 0.5, -0.05, Math.PI / 2], 0x9a7432);
    }
    q.build(boat, { from: 0, to: 1 });
  }
  boat.position.set(HX0 - 1.15, wy + 0.02, -37.2);
  boat.rotation.y = 0.1;
  g.add(boat);
  rope([HX0 - 0.12, 0.42, HZ0 + 0.05], [HX0 - 1.02, wy - DY + 0.66, -35.42], 0.1, 0.016);
  for (const y of [0.39, 0.43])
    b.add('matte', torus(0.157, 0.018, 16, 6).rotateX(Math.PI / 2), [HX0 - 0.1, y, HZ0 + 0.05], 0xb59a6c);
  // boulders where the lawn meets the lake. Not of 'rock': that picture is cut up for the big scanned rocks, with
  // black gaps between, and a boulder that met one shone like glass
  for (const [x, z, s] of [
    [-7.6, -24.8, 0.75],
    [-8.9, -25.6, 0.5],
    [1.6, -26.2, 0.8],
    [2.8, -27.1, 0.45],
    [0.7, -27.4, 0.36],
    [-24, -27.5, 0.7],
    [-25.2, -28.6, 0.42],
    [6.8, -31.0, 0.9],
    [7.9, -30.0, 0.5],
  ])
    b.add(
      'conc',
      ROCK(Math.round(x * 7) & 3),
      [x, H(x, z) + s * 0.1, z, x * 3, 0.1, 0, [s * 1.3, s * 0.85, s]],
      [0.9, 0.85, 0.75],
    );
  const lan = kit.glow(2.2);
  const name = kit.glow(0.85);
  // a railing between the two lamp posts on the side of the boat
  for (const [y, h] of [
    [1.03, 0.07],
    [0.55, 0.05],
  ])
    b.beam('grey', [HX0 - 0.05, y, HZ0], [HX0 - 0.05, y, HZ1], 0.09, h, [1.6, 1.36, 1.08], 0.012);
  for (const z of [-36.5, -38.45]) b.box('greyV', 0.08, 1.06, 0.08, [HX0 - 0.05, 0.5, z], [1.6, 1.36, 1.08], 0.012);
  b.build(J, { from: 0, to: 2, mats: { lan, name } });
  const lamp = W.light(0.5, DY + 2.2, -37.4, 12, [1, 0.62, 0.3], 0.9);

  // ================================================================ the rally
  const spray = V();
  const splash = (x, z, k) => {
    spray.set(x, wy + 0.1, z).applyMatrix4(g.matrixWorld);
    for (let i = 0; i < k; i++)
      W.fx.emit({
        x: spray.x + (Math.random() - 0.5) * 0.7,
        y: spray.y,
        z: spray.z + (Math.random() - 0.5) * 0.7,
        vx: (Math.random() - 0.5) * 1.6,
        vy: 1.6 + Math.random() * 2.6,
        vz: (Math.random() - 0.5) * 1.6,
        size: 0.1 + Math.random() * 0.16,
        grow: 0.5,
        life: 0.7 + Math.random() * 0.4,
        color: [0.85, 0.93, 1],
        alpha: 0.35,
        drag: 0.6,
        fall: 6,
        wind: 0.1,
        fade: 0.1,
      });
  };
  const dW = V(0, DY, -37).applyMatrix4(g.matrixWorld);
  const snd = (nm, v) => W.sound?.(nm, dW.x, dW.y, dW.z, v);
  let coinT = -1;
  // people on the jetty: one at the railing over the water, two who count the coins, one takes the candles home
  folk(
    W,
    g,
    [
      {
        x: -4.78,
        z: -37.1,
        y: DY,
        yaw: -Math.PI / 2 - 0.12,
        she: 1,
        skin: 0x95603f,
        top: 0xc9604a,
        topDo: 'jacket',
        legs: 0x2a3242,
        legsDo: 'slim',
        hairDo: 'long',
        pose: 'rail',
        look: [-0.3, 0.5],
        solid: false,
        tall: 1.68,
      },
      {
        x: -3.0,
        z: -36.3,
        y: DY,
        at: [-1.6, -37.8],
        skin: 0x7a4a2e,
        top: 0xded6c4,
        sleeve: 0.55,
        legs: 0x3c4c62,
        pose: 'pockets',
        solid: false,
        tall: 1.76,
        look: [0.1, -0.7],
      },
      {
        x: -3.35,
        z: -31.2,
        y: DY,
        yaw: 0.35,
        skin: 0x86543a,
        top: 0x2f5d54,
        topDo: 'hoodie',
        legs: 0x35322e,
        hairDo: 'short',
        pack: 0xb5762e,
        pose: 'strap',
        solid: false,
      },
    ],
    { reflect: true },
  );
  return {
    visit(W2, instant) {
      for (const f of fall) f.wet = false;
      if (instant) {
        rallyT = 99;
        coinT = 99;
        for (let i = 0; i < N; i++) {
          put(i, rise(i), true);
          flash[i] = 0;
        }
        price = 9;
        scroll = 0;
        chart(0, 0);
        poseCoins(99);
      } else {
        rallyT = 0;
        coinT = -1.9;
        snd('whoosh', 0.7);
      }
    },
    tick(dt) {
      const t = U.uTime.value;
      if (rallyT >= 0 && rallyT < 90) {
        const a = rallyT;
        rallyT += dt;
        for (let i = 0; i < N; i++)
          if (i * 0.13 >= a && i * 0.13 < rallyT) {
            put(i, rise(i), false);
            vel[i * 4 + 1] += 11;
            flash[i] = 1;
            const p = slot(i - scroll, o);
            splash(p.x, p.z, 5);
            if (i % 4 === 0) snd('chime', 0.35 + i * 0.015);
          }
        if (rallyT > N * 0.13 + 1) {
          rallyT = 99;
          price = 9;
        }
      }
      chart(dt, t);
      if (coinT > -5 && coinT !== -1 && coinT < 90) {
        coinT += dt;
        poseCoins(coinT);
        for (const f of fall)
          if (coinT > f.t0 + f.T && !f.wet) {
            f.wet = true;
            if (f.lake) splash(f.en[0], f.en[2], 5);
            else if (Math.random() < 0.3) snd('coin', 0.4);
          }
        if (coinT > 6) coinT = 99;
      }
      boat.position.y = wy - 0.07 + Math.sin(t * 0.9) * 0.03;
      boat.rotation.z = Math.sin(t * 0.7) * 0.035;
      boat.rotation.x = Math.sin(t * 0.53 + 1) * 0.015;
      uCore.value = 1.7 - 0.6 * U.uNight.value;
      lineK.value = 3.2;
      lan.userData.k.value = 1.3 + 2.6 * U.uNight.value + Math.sin(t * 7) * 0.05;
      lamp.k = 0.9 + Math.sin(t * 7) * 0.03;
    },
  };
}
const NAIL = turn(
  [
    [0.011, 0],
    [0.009, 0.01],
    [0, 0.012],
  ],
  5,
);
const _rk = [];
function ROCK(k) {
  k = k % 3;
  if (_rk[k]) return _rk[k];
  const q = new THREE.IcosahedronGeometry(1, 4 - 2);
  const p = q.attributes.position;
  const s = k * 11.3 + 2;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    let f = 1;
    for (let j = 0; j < 7; j++) {
      const a = Math.sin(s + j * 2.4) * 6;
      const c = Math.cos(s * 1.7 + j * 1.9);
      const nx = Math.cos(a) * Math.sqrt(1 - c * c);
      const nz = Math.sin(a) * Math.sqrt(1 - c * c);
      const d = x * nx + y * c + z * nz;
      if (d > 0.62) f = Math.min(f, 0.62 / d + 0.05);
    }
    f *= 1 + 0.05 * Math.sin(x * 5 + s) * Math.sin(y * 6 + s) + 0.03 * Math.sin(z * 11 + x * 9);
    p.setXYZ(i, x * f, y * f, z * f);
  }
  q.deleteAttribute('uv');
  const w = q.index ? q : q;
  w.computeVertexNormals();
  {
    const n = new Map();
    const a = w.attributes.normal;
    const key = (i) =>
      Math.round(p.getX(i) * 500) + ',' + Math.round(p.getY(i) * 500) + ',' + Math.round(p.getZ(i) * 500);
    for (let i = 0; i < p.count; i++) {
      const e = n.get(key(i)) || [0, 0, 0];
      e[0] += a.getX(i);
      e[1] += a.getY(i);
      e[2] += a.getZ(i);
      n.set(key(i), e);
    }
    for (let i = 0; i < p.count; i++) {
      const e = n.get(key(i));
      const l = Math.hypot(...e) || 1;
      a.setXYZ(i, e[0] / l, e[1] / l, e[2] / l);
    }
  }
  return (_rk[k] = w);
}
