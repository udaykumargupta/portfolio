// Everything after the scene is drawn: contact shading, light shafts, bloom, film-style tone mapping, sharpening.
import * as THREE from 'three';
import { U, Pass, rt } from './shared.js';
import { shaders } from './shaders.js';

const DEPTH = /* glsl */ `
  uniform sampler2D uD;
  uniform vec2 uNF;
  float lin( float d ) { return uNF.x * uNF.y / ( uNF.y - d * ( uNF.y - uNF.x ) ); }
`;
const OK = /* glsl */ `
  vec3 ok( vec3 c ) {
    return ( floatBitsToUint( c.r + c.g + c.b ) & 0x7f800000u ) == 0x7f800000u ? vec3( 0. ) : max( c, vec3( 0. ) );
  } // one broken pixel must not spread
`;
const AO =
  DEPTH +
  /* glsl */ `
    uniform vec4 uP;
    uniform vec2 uPx;
    vec3 vp( ivec2 t ) {
      float z = lin( texelFetch( uD, t, 0 ).r );
      return vec3( ( ( vec2( t ) + .5 ) * uPx * 2. - 1. ) * uP.xy * z, z );
    }
    void main() { // half resolution: always read whole texels of the full-size depth, never the borders between them
      ivec2 S = textureSize( uD, 0 ), c = min( ivec2( gl_FragCoord.xy ) * 2, S - 1 );
      float d0 = texelFetch( uD, c, 0 ).r;
      vec3 p = vp( c ), no = vec3( 0., 0., 1e4 );
      if ( d0 >= 1. || p.z > 260. ) {
        o = vec4( 1., p.z, 0., 1. );
        return;
      }
      vec3 l = c.x > 0 ? p - vp( c - ivec2( 1, 0 ) ) : no, r = c.x < S.x - 1 ? vp( c + ivec2( 1, 0 ) ) - p : no,
          b = c.y > 0 ? p - vp( c - ivec2( 0, 1 ) ) : no, t = c.y < S.y - 1 ? vp( c + ivec2( 0, 1 ) ) - p : no;
      vec3 n = normalize( cross( abs( l.z ) < abs( r.z ) ? l : r, abs( b.z ) < abs( t.z ) ? b : t ) );
      if ( n.z > 0. ) n = -n;
      vec2 uv0 = ( vec2( c ) + .5 ) * uPx;
      float R = clamp( 1.5 + p.z * .012, 1.5, 4. ), k = min( R / p.z * uP.z, .22 ), a = 0., w = 0., ph;
      {
        ivec2 q = ivec2( gl_FragCoord.xy ) & 3;
        q.x ^= q.y;
        ph = float( ( q.x & 1 ) << 3 | ( q.y & 1 ) << 2 | ( q.x & 2 ) | q.y >> 1 ) * .3926991;
      } // sixteen turns in 4 × 4 pixels, averaged away again by the blur
      for ( int i = 0; i < 14; i ++ ) {
        float q = ( float( i ) + .5 ) / 14., an = ph + float( i ) * 2.39996;
        vec2 uv = uv0 + vec2( cos( an ), sin( an ) * uP.w ) * sqrt( q ) * k;
        if ( uv.x < 0. || uv.y < 0. || uv.x >= 1. || uv.y >= 1. ) continue;
        vec3 v = vp( ivec2( uv * vec2( S ) ) ) - p;
        float vv = dot( v, v ), vn = dot( v, n ) - .003 * p.z - .015;
        a += max( 0., vn ) / ( vv + .08 ) * max( 0., 1. - vv / ( R * R ) );
        w += 1.;
      }
      o = vec4( clamp( 1. - a / max( w, 5. ) * R * 2.9, 0., 1. ), p.z, 0., 1. );
    }
  `;
const AOBLUR = /* glsl */ `
  uniform sampler2D uA;
  uniform vec2 uDir; // four equal steps, following the slope of the surface, stopping at edges
  void main() {
    vec2 a = texture( uA, vUv - uDir * 2. ).rg, b = texture( uA, vUv - uDir ).rg, c = texture( uA, vUv ).rg,
        d = texture( uA, vUv + uDir ).rg;
    float g0 = c.g - b.g, g1 = d.g - c.g, g = abs( g0 ) < abs( g1 ) ? g0 : g1;
    vec3 k = max( vec3( 0. ), 1. - abs( vec3( a.g - c.g + 2. * g, b.g - c.g + g, d.g - c.g - g ) )
        / ( .02 * c.g + .06 ) );
    o = vec4( ( c.r + a.r * k.x + b.r * k.y + d.r * k.z ) / ( 1. + k.x + k.y + k.z ), c.g, 0., 1. );
  }
`;
const DOWN =
  OK +
  /* glsl */ `
    uniform sampler2D uT;
    uniform vec2 uPx;
    uniform float uFirst;
    vec3 s( float x, float y ) {
      return min( ok( textureLod( uT, vUv + vec2( x, y ) * uPx, 0. ).rgb ), vec3( 400. ) );
    }
    float k( vec3 c ) { return 1. / ( 1. + max( c.r, max( c.g, c.b ) ) * .25 ); }
    void main() {
      vec3 a = s( -2., 2. ), b = s( 0., 2. ), c = s( 2., 2. ), d = s( -2., 0. ), e = s( 0., 0. ), f = s( 2., 0. ),
          g = s( -2., -2. ), h = s( 0., -2. ), i = s( 2., -2. ), j = s( -1., 1. ), l = s( 1., 1. ), m = s( -1., -1. ),
          n = s( 1., -1. );
      vec3 A = ( a + b + d + e ) * .25, B = ( b + c + e + f ) * .25, C = ( d + e + g + h ) * .25,
          D = ( e + f + h + i ) * .25, E = ( j + l + m + n ) * .25;
      if ( uFirst > .5 ) {
        float wa = k( A ) * .125, wb = k( B ) * .125, wc = k( C ) * .125, wd = k( D ) * .125, we = k( E ) * .5;
        o = vec4( ( A * wa + B * wb + C * wc + D * wd + E * we ) / ( wa + wb + wc + wd + we ), 1. );
      } else o = vec4( ( A + B + C + D ) * .125 + E * .5, 1. );
    }
  `;
const UP = /* glsl */ `
  uniform sampler2D uT, uS;
  uniform vec2 uPx;
  uniform float uW;
  void main() {
    vec3 c = vec3( 0. );
    for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) c += textureLod( uT, vUv + vec2( x, y ) * uPx,
        0. ).rgb * ( x == 0 ? 2. : 1. ) * ( y == 0 ? 2. : 1. );
    o = vec4( textureLod( uS, vUv, 0. ).rgb + c / 16. * uW, 1. );
  }
`;
// log brightness in two bytes: reading back anything else is up to the browser
const METER = /* glsl */ `
  uniform sampler2D uT;
  void main() {
    float l = max( dot( textureLod( uT, vUv, 0. ).rgb, vec3( .2126, .7152, .0722 ) ), 1e-5 ),
        v = clamp( ( log2( l ) + 17. ) / 34., 0., 1. ) * 255.;
    o = vec4( floor( v ) / 255., fract( v ), 0., 1. );
  }
`;
const RAYS = /* glsl */ `
  uniform sampler2D uT, uD;
  uniform vec2 uC;
  uniform float uLen;
  uniform float uFirst;
  void main() {
    vec2 st = ( uC - vUv ) * uLen / 10.;
    vec3 c = vec3( 0. );
    float w = 1., ws = 0.;
    vec2 p = vUv + st * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) );
    for ( int i = 0; i < 10; i ++ ) {
      vec3 s = textureLod( uT, p, 0. ).rgb;
      if ( uFirst > .5 ) {
        s = min( s, vec3( 14. ) ) * step( 1., textureLod( uD, p, 0. ).r ) * smoothstep( .75, .0, distance( p, uC ) );
      }
      c += s * w;
      ws += w;
      w *= .93;
      p += st;
    }
    o = vec4( c / ws, 1. );
  }
`;
const FINAL =
  DEPTH +
  OK +
  /* glsl */ `
    uniform sampler2D uT, uA, uB, uR;
    uniform vec2 uPx;
    uniform vec4 uGrade;
    uniform vec3 uLift, uGain, uRayC;
    uniform float uExp, uBloom, uTime, uSharp, uVig, uBn, uAoOn, uFade, uFocus, uDof;
    // filmic curve fitted to ACES by Stephen Hill, MIT (THIRD-PARTY.txt); its channel mixing keeps bright colours from
    // clipping to neon
    vec3 tone( vec3 x ) {
      const mat3 A = mat3( .59719, .07600, .02840, .35458, .90834, .13383, .04823, .01566, .83777 ),
          B = mat3( 1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602 );
      x = A * x;
      x = ( x * ( x + .0245786 ) - .000090537 ) / ( x * ( .983729 * x + .4329510 ) + .238081 );
      return clamp( B * x, 0., 1. );
    }
    void main() {
      vec2 uv = vUv;
      vec3 c = ok( textureLod( uT, uv, 0. ).rgb );
      if ( uDof > 0. ) {
        float z = lin( textureLod( uD, uv, 0. ).r ), co = clamp( ( z - uFocus ) / z, -1., 1. );
        co = max( 0., abs( co ) - .10 ) * uDof;
        if ( co > .02 ) {
          vec3 s = c;
          float w = 1.;
          for ( int i = 0; i < 28; i ++ ) {
            float q = sqrt( ( float( i ) + .5 ) / 28. ), a = float( i ) * 2.39996;
            vec2 p = uv + vec2( cos( a ) * uPx.x, sin( a ) * uPx.y ) * q * co * 13.;
            float zz = lin( textureLod( uD, p, 0. ).r );
            float k = zz < z - 1.5 ? .12 : 1.;
            vec3 t = min( ok( textureLod( uT, p, 0. ).rgb ), vec3( 30. ) );
            s += t * k;
            w += k;
          }
          c = s / w;
        }
      } else if ( uSharp > 0. ) {
        vec3 n = ok( textureLod( uT, uv + vec2( 0., uPx.y ), 0. ).rgb ),
            s = ok( textureLod( uT, uv - vec2( 0., uPx.y ), 0. ).rgb ),
            e = ok( textureLod( uT, uv + vec2( uPx.x, 0. ), 0. ).rgb ),
            w = ok( textureLod( uT, uv - vec2( uPx.x, 0. ), 0. ).rgb );
        vec3 lo = min( c, min( min( n, s ), min( e, w ) ) ), hi = max( c, max( max( n, s ), max( e, w ) ) );
        c = clamp( c + ( c * 4. - n - s - e - w ) * uSharp, lo, hi );
      }
      if ( uAoOn > .5 ) {
        vec2 a = texture( uA, uv ).rg;
        c *= mix( 1., mix( a.r, 1., .12 ), smoothstep( 220., 90., a.g ) );
      }
      c = mix( c, texture( uB, uv ).rgb * uBn, uBloom );
      c += texture( uR, uv ).rgb * uRayC;
      c *= uExp;
      vec2 q = ( uv - .5 ) * vec2( 1.05, 1. );
      c *= 1. - uVig * smoothstep( .18, .75, dot( q, q ) * 1.9 );
      c = tone( c );
      float l = dot( c, vec3( .2126, .7152, .0722 ) );
      c = max( vec3( 0. ), mix( vec3( l ), c, uGrade.x ) );
      c = c * uGain + uLift * ( 1. - c ) * ( 1. - c );
      c = pow( max( c, 0. ), vec3( uGrade.y ) );
      // beside a low sun the eye gets used to the shade: dark parts come up and keep their colour, lit ones stay
      if ( uGrade.w > 0. ) {
        float s = 1. + dot( c, vec3( .2126, .7152, .0722 ) ) * 30.;
        c *= 1. + uGrade.w * vec3( .96, 1., 1.06 ) / ( s * s );
      }
      c = mix( c * 12.92, 1.055 * pow( max( c, vec3( 1e-5 ) ), vec3( 1. / 2.4 ) ) - .055, step( .0031308, c ) );
      float g = fract( sin( dot( gl_FragCoord.xy + fract( uTime ) * 61., vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
      c += ( g - .5 ) * ( .011 + uGrade.z );
      o = vec4( c * uFade, 1. );
    }
  `;
// smooth edges, after FXAA by Timothy Lottes (NVIDIA)
const FXAA = /* glsl */ `
  uniform sampler2D uT;
  uniform vec2 uPx;
  float L( vec2 o ) { return dot( textureLod( uT, vUv + o * uPx, 0. ).rgb, vec3( .299, .587, .114 ) ); }
  void main() {
    float m = L( vec2( 0. ) ), a = L( vec2( -1., -1. ) ), b = L( vec2( 1., -1. ) ), c = L( vec2( -1., 1. ) ),
        d = L( vec2( 1., 1. ) ), lo = min( m, min( min( a, b ), min( c, d ) ) ),
        hi = max( m, max( max( a, b ), max( c, d ) ) );
    if ( hi - lo < max( .04, hi * .1 ) ) {
      o = textureLod( uT, vUv, 0. );
      return;
    }
    vec2 dir = vec2( -( ( a + b ) - ( c + d ) ), ( a + c ) - ( b + d ) );
    float r = max( ( a + b + c + d ) * .03, .0078 ), i = 1. / ( min( abs( dir.x ), abs( dir.y ) ) + r );
    dir = clamp( dir * i, -8., 8. ) * uPx;
    vec3 A = .5 * ( textureLod( uT, vUv + dir * ( 1. / 3. - .5 ), 0. ).rgb
        + textureLod( uT, vUv + dir * ( 2. / 3. - .5 ), 0. ).rgb ),
        B = A * .5 + .25 * ( textureLod( uT, vUv - dir * .5, 0. ).rgb + textureLod( uT, vUv + dir * .5, 0. ).rgb );
    float lb = dot( B, vec3( .299, .587, .114 ) );
    o = vec4( lb < lo || lb > hi ? A : B, 1. );
  }
`;

export class Post {
  constructor(r, q) {
    this.r = r;
    this.q = q;
    const T = (v = null) => ({ value: v });
    const V2 = () => ({ value: new THREE.Vector2() });
    const nf = V2();
    this.nf = nf;
    this.ao = new Pass(AO, { uD: T(), uNF: nf, uP: { value: new THREE.Vector4() }, uPx: V2() });
    this.aob = new Pass(AOBLUR, { uA: T(), uDir: V2() });
    this.down = new Pass(DOWN, { uT: T(), uPx: V2(), uFirst: T(0) });
    this.lumi = new Pass(METER, { uT: T() });
    this.up = new Pass(UP, { uT: T(), uS: T(), uPx: V2(), uW: T(1) });
    this.rays = new Pass(RAYS, { uT: T(), uD: T(), uC: V2(), uLen: T(0.5), uFirst: T(1) });
    this.fx = new Pass(FXAA, { uT: T(), uPx: V2() });
    this.fin = new Pass(FINAL, {
      uT: T(),
      uA: T(),
      uB: T(),
      uR: T(),
      uD: T(),
      uNF: nf,
      uPx: V2(),
      uGrade: { value: new THREE.Vector4(1.06, 1, 0, 0) },
      uLift: { value: new THREE.Vector3() },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uRayC: { value: new THREE.Vector3() },
      uExp: T(1),
      uBloom: T(0.045),
      uTime: U.uTime,
      uSharp: T(0.1),
      uVig: T(0.34),
      uBn: T(0.2),
      uAoOn: T(1),
      uFade: T(1),
      uFocus: T(10),
      uDof: T(0),
    });
    this.sun = new THREE.Vector3();
    const P = [this.down, this.lumi, this.up, this.rays, this.fin];
    if (q.ao) P.push(this.ao, this.aob);
    if (!q.msaa) P.push(this.fx);
    this.list = shaders.want(
      P.map((p) => p.mesh),
      2,
    );
  }
  get u() {
    return this.fin.u;
  }
  setSize(w, h, outW = w, outH = h) {
    this.w = w;
    this.h = h;
    [this.main, this.a1, this.a2, this.r1, this.r2, this.lum, this.ldr, ...(this.mips || [])].forEach(
      (t) => t && t.dispose(),
    );
    const d = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      samples: this.q.msaa,
      depthTexture: d,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
    });
    const hw = w >> 1;
    const hh = h >> 1;
    if (this.q.ao) {
      this.a1 = rt(hw, hh, { format: THREE.RGFormat });
      this.a2 = rt(hw, hh, { format: THREE.RGFormat });
    }
    this.r1 = rt(w >> 2, h >> 2);
    this.r2 = rt(w >> 2, h >> 2);
    this.mips = [];
    let a = hw;
    let b = hh;
    for (let i = 0; i < 6 && Math.min(a, b) > 6; i++) {
      this.mips.push(rt(a, b), rt(a, b));
      a >>= 1;
      b >>= 1;
    }
    {
      const m = this.mips.at(-2);
      this.lum = rt(m.width, m.height, { type: THREE.UnsignedByteType });
    }
    this.ldr = this.q.msaa ? null : rt(outW, outH, { type: THREE.UnsignedByteType });
  }
  /** The picture is about to change completely: what the exposure meter saw no longer counts. */
  forget() {
    this.meter = 0;
    this.cut = (this.cut || 0) + 1;
  }
  render(cam, target = null) {
    const { r, w, h, main, nf } = this;
    const D = main.depthTexture;
    nf.value.set(cam.near, cam.far);
    const th = Math.tan((cam.fov * Math.PI) / 360);
    const F = this.fin.u;
    if (this.q.ao) {
      const u = this.ao.u;
      u.uD.value = D;
      u.uP.value.set(th * cam.aspect, th, 0.5 / (th * cam.aspect), cam.aspect);
      u.uPx.value.set(1 / w, 1 / h);
      this.ao.render(r, this.a1);
      this.aob.u.uA.value = this.a1.texture;
      this.aob.u.uDir.value.set(2 / w, 0);
      this.aob.render(r, this.a2);
      this.aob.u.uA.value = this.a2.texture;
      this.aob.u.uDir.value.set(0, 2 / h);
      this.aob.render(r, this.a1);
      F.uA.value = this.a1.texture;
    }
    F.uAoOn.value = this.q.ao ? 1 : 0;
    const M = this.mips;
    const n = M.length / 2;
    let src = main;
    for (let i = 0; i < n; i++) {
      this.down.u.uT.value = src.texture;
      this.down.u.uPx.value.set(1 / src.width, 1 / src.height);
      this.down.u.uFirst.value = i ? 0 : 1;
      this.down.render(r, M[i * 2]);
      src = M[i * 2];
    }
    let acc = M[(n - 1) * 2];
    for (let i = n - 2; i >= 0; i--) {
      this.up.u.uT.value = acc.texture;
      this.up.u.uS.value = M[i * 2].texture;
      this.up.u.uPx.value.set(1 / acc.width, 1 / acc.height);
      this.up.u.uW.value = 0.9;
      this.up.render(r, M[i * 2 + 1]);
      acc = M[i * 2 + 1];
    }
    F.uB.value = acc.texture;
    {
      let k = 0;
      for (let i = 0; i < n; i++) k += Math.pow(0.9, i);
      F.uBn.value = 1 / k;
    }
    if (!this.metering && (this.tick = (this.tick || 0) + 1) % 6 === 1) {
      const m = this.lum;
      const { width: mw, height: mh } = m;
      const buf = new Uint8Array(mw * mh * 4);
      this.lumi.u.uT.value = M[(n - 1) * 2].texture;
      this.lumi.render(r, m);
      this.metering = true;
      const cut = this.cut;
      r.readRenderTargetPixelsAsync(m, 0, 0, mw, mh, buf)
        .then(
          () => {
            if (cut !== this.cut) return;
            let a = 0;
            let W = 0;
            for (let y = 0, k = 0; y < mh; y++)
              for (let x = 0; x < mw; x++, k += 4) {
                const q = 1 - 0.6 * Math.abs(x / mw - 0.5) * 2 - 0.25 * (y / mh);
                a += (((buf[k] + buf[k + 1] / 255) * 34) / 255 - 17) * q;
                W += q;
              }
            this.meter = 2 ** (a / W);
          },
          () => {},
        )
        .finally(() => {
          this.metering = false;
        });
    }
    // light shafts, when the sun is somewhere in front of us
    this.sun.copy(this.sunDir).multiplyScalar(5000).add(cam.position).project(cam);
    const front = this.sunDir.dot(cam.getWorldDirection(new THREE.Vector3()));
    const vis = this.rayStrength * THREE.MathUtils.smoothstep(front, 0.25, 0.7);
    if (vis > 0.002) {
      const u = this.rays.u;
      u.uC.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5);
      u.uD.value = D;
      u.uT.value = M[0].texture;
      u.uLen.value = 0.45;
      u.uFirst.value = 1;
      this.rays.render(r, this.r1);
      u.uFirst.value = 0;
      u.uT.value = this.r1.texture;
      u.uLen.value = 0.09;
      this.rays.render(r, this.r2);
      F.uR.value = this.r2.texture;
      F.uRayC.value.set(1, 0.92, 0.82).multiplyScalar(vis);
    } else {
      F.uR.value = this.r2.texture;
      F.uRayC.value.set(0, 0, 0);
    }
    F.uT.value = main.texture;
    F.uD.value = D;
    F.uPx.value.set(1 / w, 1 / h);
    if (this.ldr) {
      this.fin.render(r, this.ldr);
      this.fx.u.uT.value = this.ldr.texture;
      this.fx.u.uPx.value.set(1 / this.ldr.width, 1 / this.ldr.height);
      this.fx.render(r, target);
    } else this.fin.render(r, target);
  }
}
Post.prototype.sunDir = new THREE.Vector3(0, 1, 0);
Post.prototype.rayStrength = 0;
