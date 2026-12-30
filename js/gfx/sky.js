// Sky, sun, moon, clouds and the light they cast.
//   transmittance + multiple-scattering tables (after Hillaire 2020) → clear-sky map → ground irradiance map
//   ray-marched cumulus are painted into a sky dome a tile at a time, so their cost per frame is small and fixed
import * as THREE from 'three';
import { U, Pass, rt } from './shared.js';
import { shaders, once } from './shaders.js';

const SUN = 13; // solar irradiance above the atmosphere, arbitrary units
const ATMOS = /* glsl */ `
  const float RG = 6360., RT = 6460.;
  const vec3 bR = vec3( 5.802, 13.558, 33.1 ) * 1e-3, bO = vec3( .650, 1.881, .085 ) * 1e-3;
  const float PI = 3.14159265;
  uniform float uHaze;
  void medium( float h, out vec3 sR, out float sM, out vec3 ex ) {
    float m = exp( -h / 1.2 ) * uHaze;
    sR = bR * exp( -h / 8. );
    sM = 3.996e-3 * m;
    ex = sR + 4.44e-3 * m + bO * max( 0., 1. - abs( h - 25. ) / 15. );
  }
  float hitTop( float r, float mu ) {
    return -r * mu + sqrt( max( 0., r * r * ( mu * mu - 1. ) + RT * RT ) );
  }
  float hitGround( float r, float mu ) {
    float d = r * r * ( mu * mu - 1. ) + RG * RG;
    return mu < 0. && d > 0. ? -r * mu - sqrt( d ) : -1.;
  }
  vec2 trUV( float h, float mu ) {
    return vec2( .5 + .5 * sign( mu ) * sqrt( abs( mu ) ), sqrt( clamp( h / 100., 0., 1. ) ) );
  }
`;
const TRANS =
  ATMOS +
  /* glsl */ `
    void main() {
      float a = vUv.x * 2. - 1., mu = sign( a ) * a * a, h = vUv.y * vUv.y * 100., r = RG + h;
      if ( hitGround( r, mu ) > 0. ) {
        o = vec4( 0., 0., 0., 1. );
        return;
      }
      float L = hitTop( r, mu ), dt = L / 48.;
      vec3 t = vec3( 0. ), sR, ex;
      float sM;
      for ( int i = 0; i < 48; i ++ ) {
        float s = ( float( i ) + .5 ) * dt;
        medium( sqrt( r * r + s * s + 2. * r * mu * s ) - RG, sR, sM, ex );
        t += ex * dt;
      }
      o = vec4( exp( -t ), 1. );
    }
  `;
const SCATTER =
  ATMOS +
  /* glsl */ `
    uniform sampler2D uTr, uMs;
    vec3 trans( float h, float mu ) { return textureLod( uTr, trUV( h, mu ), 0. ).rgb; }
    vec3 multi( float h, float mu ) {
      return textureLod( uMs, vec2( .5 + .5 * mu, clamp( h / 100., 0., 1. ) ), 0. ).rgb;
    }
    // radiance along a ray for unit sunlight; ms = gather for the multiple-scattering table
    vec3 march( float h0, vec3 rd, vec3 sun, int N, bool ms, out vec3 fms, out vec3 T ) {
      vec3 ro = vec3( 0., RG + h0, 0. );
      float r0 = ro.y, tg = hitGround( r0, rd.y ), L = tg > 0. ? tg : hitTop( r0, rd.y ), c = dot( rd, sun ), pt = 0.;
      float pR = ms ? .0795775 : .0596831 * ( 1. + c * c ), g = .78,
          pM = ms ? .0795775 : .1193662 * ( 1. - g * g ) * ( 1. + c * c )
          / ( ( 2. + g * g ) * pow( 1. + g * g - 2. * g * c, 1.5 ) );
      vec3 S = vec3( 0. ), sR, ex;
      float sM;
      T = vec3( 1. );
      fms = vec3( 0. );
      for ( int i = 0; i < N; i ++ ) {
        float a = ( float( i ) + 1. ) / float( N ), t1 = L * a * a, dt = t1 - pt;
        vec3 p = ro + rd * ( pt + dt * .5 );
        pt = t1;
        float r = length( p ), h = r - RG, sm = dot( p, sun ) / r;
        medium( h, sR, sM, ex );
        vec3 st = exp( -ex * dt ), Ts = trans( h, sm ), k = T * ( 1. - st ) / ex;
        S += k * ( ( sR * pR + sM * pM ) * Ts + ( ms ? vec3( 0. ) : ( sR + sM ) * multi( h, sm ) ) );
        fms += k * ( sR + sM );
        T *= st;
      }
      if ( tg > 0. ) {
        vec3 p = ro + rd * tg;
        float sm = dot( normalize( p ), sun );
        S += T * trans( 0., sm ) * max( sm, 0. ) * .10 / PI;
      }
      return S;
    }
  `;
const MULTI =
  SCATTER +
  /* glsl */ `
    void main() {
      float mu = vUv.x * 2. - 1., h = max( vUv.y * 100., .05 );
      vec3 sun = vec3( sqrt( 1. - mu * mu ), mu, 0. ), L = vec3( 0. ), F = vec3( 0. ), f, T;
      for ( int i = 0; i < 8; i ++ ) for ( int j = 0; j < 8; j ++ ) {
        float a = ( float( i ) + .5 ) / 8. * 2. * PI, c = 1. - 2. * ( float( j ) + .5 ) / 8., s = sqrt( 1. - c * c );
        L += march( h, vec3( cos( a ) * s, c, sin( a ) * s ), sun, 20, true, f, T );
        F += f;
      }
      L /= 64.;
      F /= 64.;
      o = vec4( L / ( 1. - F ), 1. );
    }
  `;
const CLEAR =
  SCATTER +
  /* glsl */ `
    uniform vec3 uSun, uMoon;
    uniform float uMoonI, uSunI, uFloor, uDusk;
    void main() {
      float az = ( vUv.x - .5 ) * 2. * PI, v = vUv.y * 2. - 1., e = sign( v ) * v * v * PI * .5;
      vec3 d = vec3( cos( az ) * cos( e ), sin( e ), sin( az ) * cos( e ) ), f, T;
      vec3 L = march( .25, d, uSun, 28, false, f, T ) * uSunI;
      // three wavelengths cannot hold what ozone does to twilight and come out purple; measured dusk is blue overhead
      // and gold at the horizon
      float w = smoothstep( .35, 1.4, L.b / max( L.r, 1e-6 ) ),
          g = pow( max( dot( normalize( d.xz ), normalize( uSun.xz ) ) * .5 + .5, 0. ), 5. )
          * exp( -max( d.y, 0. ) * 3.4 ) * uDusk;
      L = mix( L, vec3( L.r * mix( 1., .80, w ), max( L.g, L.r * mix( .50, 1.04, w ) ), L.b * mix( 1., 1.28, w ) ),
          uDusk );
      L *= mix( vec3( 1. ), vec3( 2.1, 1.12, .36 ), g );
      if ( uMoonI > 0. ) L += march( .25, d, uMoon, 16, false, f, T ) * uMoonI;
      L += vec3( .0011, .0017, .0034 ) * uFloor * ( 1.25 - .5 * d.y );
      o = vec4( L, 1. );
    }
  `;
const IRR = /* glsl */ `
  uniform sampler2D uSky;
  uniform vec3 uSunDir, uSunCol;
  uniform float uDusk;
  const float PI = 3.14159265;
  vec3 sky( vec3 d ) {
    float e = asin( clamp( d.y, -1., 1. ) ) / ( PI * .5 );
    return textureLod( uSky, vec2( atan( d.z, d.x ) / ( 2. * PI ) + .5, .5 + .5 * sign( e ) * sqrt( abs( e ) ) ),
        0. ).rgb;
  }
  void main() {
    float az = ( vUv.x - .5 ) * 2. * PI, el = ( vUv.y - .5 ) * PI;
    vec3 n = vec3( cos( az ) * cos( el ), sin( el ), sin( az ) * cos( el ) ), E = vec3( 0. ), up = vec3( 0. );
    float gw = 0.;
    for ( int j = 0; j < 10; j ++ ) for ( int i = 0; i < 20; i ++ ) {
      float y = ( float( j ) + .5 ) / 10., s = sqrt( 1. - y * y ), a = ( float( i ) + .5 ) / 20. * 2. * PI;
      vec3 d = vec3( cos( a ) * s, y, sin( a ) * s ), L = sky( d );
      float w = 2. * PI / 200.;
      E += L * max( dot( n, d ), 0. ) * w;
      up += L * y * w;
      d.y = -y;
      gw += max( dot( n, d ), 0. ) * w;
    }
    vec3 ground = ( up + uSunCol * max( uSunDir.y, 0. ) ) * vec3( .105, .115, .062 ) / PI;
    o = vec4( ( E + ground * gw ) * ( 1. + .55 * ( 1. - smoothstep( .06, .42, uSunDir.y ) ) * ( 1. - uDusk ) + 1.1
        * uDusk ), 1. );
  }
`; // light scattered many times counts for more when the sun is low

// ---------------------------------------------------------------- noise
const NOISE2 = /* glsl */ `
  // pcg2d, Jarzynski and Olano, MIT (THIRD-PARTY.txt)
  uvec2 h2( uvec2 v ) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * 1664525u;
    v.y += v.x * 1664525u;
    v ^= v >> 16u;
    v.x += v.y * 1664525u;
    v.y += v.x * 1664525u;
    return v ^ ( v >> 16u );
  }
  vec2 rn( vec2 p, float per ) { return vec2( h2( uvec2( mod( p, per ) + 7. ) ) & 65535u ) / 65535.; }
  float gr( vec2 p, float per ) {
    vec2 i = floor( p ), f = p - i, u = f * f * f * ( f * ( f * 6. - 15. ) + 10. );
    #define G( a, b ) dot( normalize( rn( i + vec2( a, b ), per ) - .5 + 1e-4 ), f - vec2( a, b ) )
    return mix( mix( G( 0., 0. ), G( 1., 0. ), u.x ), mix( G( 0., 1. ), G( 1., 1. ), u.x ), u.y );
  }
  float fb( vec2 p, float per, int n ) {
    float s = 0., a = .5;
    for ( int i = 0; i < n; i ++ ) {
      s += a * gr( p * per, per );
      per *= 2.;
      a *= .5;
    }
    return s;
  }
  float cell( vec2 p, float per ) {
    p *= per;
    vec2 i = floor( p ), f = p - i;
    float d = 9.;
    for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
      vec2 g = vec2( x, y ), q = g + rn( i + g, per ) - f;
      d = min( d, dot( q, q ) );
    }
    return sqrt( d );
  }
  void main() {
    o = vec4( .5 + 1.05 * fb( vUv, 4., 7 ), .5 + 1.1 * fb( vUv + .37, 16., 5 ), clamp( cell( vUv, 22. ), 0., 1. ),
        rn( gl_FragCoord.xy, 4096. ).x );
  }
`;
const NOISE3 = /* glsl */ `
  uniform float uZ;
  // pcg3d, Jarzynski and Olano, MIT (THIRD-PARTY.txt)
  uvec3 h3( uvec3 v ) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return v;
  }
  vec3 rn( vec3 p, float per ) { return vec3( h3( uvec3( mod( p, per ) + 3. ) ) & 65535u ) / 65535.; }
  float gr( vec3 p, float per ) {
    p *= per;
    vec3 i = floor( p ), f = p - i, u = f * f * f * ( f * ( f * 6. - 15. ) + 10. );
    #define G( a, b, c ) dot( normalize( rn( i + vec3( a, b, c ), per ) - .5 + 1e-4 ), f - vec3( a, b, c ) )
    return mix( mix( mix( G( 0., 0., 0. ), G( 1., 0., 0. ), u.x ), mix( G( 0., 1., 0. ), G( 1., 1., 0. ), u.x ), u.y ),
        mix( mix( G( 0., 0., 1. ), G( 1., 0., 1. ), u.x ), mix( G( 0., 1., 1. ), G( 1., 1., 1. ), u.x ), u.y ), u.z );
  }
  float wo( vec3 p, float per ) {
    p *= per;
    vec3 i = floor( p ), f = p - i;
    float d = 9.;
    for ( int z = -1; z <= 1; z ++ ) for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
      vec3 g = vec3( x, y, z ), q = g + rn( i + g, per ) - f;
      d = min( d, dot( q, q ) );
    }
    return 1. - clamp( sqrt( d ), 0., 1. );
  }
  void main() {
    vec3 p = vec3( vUv, uZ );
    float pf = .5 + .9 * ( gr( p, 4. ) + .5 * gr( p, 8. ) + .25 * gr( p, 16. ) ), a = wo( p, 4. ), b = wo( p, 8. ),
        c = wo( p, 16. ), d = wo( p, 32. );
    float wf = a * .625 + b * .25 + c * .125;
    o = vec4( clamp( ( pf - ( 1. - wf ) ) / wf * .5 + wf * .5, 0., 1. ), wf, b * .625 + c * .25 + d * .125,
        c * .7 + d * .3 );
  }
`;

// ---------------------------------------------------------------- clouds
const CLOUD = /* glsl */ `
  uniform sampler2D uNoise;
  uniform sampler3D uN3;
  uniform vec2 uDrift;
  uniform float uCover, uDense;
  const float BOT = 1150., TOP = 2450., PR = 900000.;
  float remap( float v, float a, float b ) { return clamp( ( v - a ) / ( b - a ), 0., 1. ); }
  // how high a cloud may tower above this spot, 0 = clear air; smoothed, so that size comes from the weather and shape
  // from the volume noise
  float cover( vec2 p ) {
    vec2 q = p + uDrift, n = textureLod( uNoise, q / 5000. + .37, 2. ).rg;
    float w = textureLod( uNoise, q / 15000., 2. ).r * .60 + n.x * .40 + ( n.y - .5 ) * .07;
    return remap( w, .710 - uCover * .30, .918 - uCover * .24 );
  }
  float alt( vec3 p ) { return length( p + vec3( 0., PR, 0. ) ) - PR; }
  // what the last look found before the fine structure was taken off, and whether it met a knob or a crease
  float body = 0., knob = .47;
  // flat base, billowing dome above; fine = 0 .. 1 bites the small structure out of the skin: round billows where the
  // cloud is dense, torn threads where it is thin
  float dens( vec3 p, float h, float c, float fine ) {
    body = 0.;
    if ( h <= 0. || c <= 0. ) return 0.;
    float f = c * ( 1.92 - .96 * c ) - h * mix( 2.2, 1.02, c );
    if ( f < -.55 ) return 0.;
    vec2 q = p.xz + uDrift;
    vec4 n = textureLod( uN3, vec3( q.x, p.y * 1.3, q.y ) / 2500., 0. );
    f = ( f + ( ( n.r - .36 ) * .46 + ( n.b - .47 ) * .60 ) * smoothstep( 0., .22, c ) )
        * smoothstep( 0., .08, h + ( n.b - .47 ) * .06 ) - .02;
    f = min( f, .10 + c * 1.1 );
    body = f;
    if ( f <= 0. ) return 0.;
    if ( fine > 0. ) {
      vec4 m = textureLod( uN3, ( vec3( q.x, p.y, q.y ) + ( n.agb - .5 ) * 150. ) / 500., 0. );
      knob = m.b * .55 + n.b * .45;
      f -= ( mix( m.b, 1. - m.b, smoothstep( .04, .22, f ) * clamp( h * 6., 0., 1. ) ) * .46 - .13 ) * fine
          * mix( 1.35, 1., c ) * ( 1.6 - .6 * clamp( h * 6., 0., 1. ) ) * ( 1. - .5 * smoothstep( .2, .7, f ) );
      if ( f <= 0. ) return 0.;
    }
    return smoothstep( 0., mix( .36, .24, h ), f );
  }
`;
const DOME =
  CLOUD +
  /* glsl */ `
    uniform sampler2D uSky, uIrr;
    uniform vec3 uSun, uSunC, uMoonD, uMoonC;
    uniform int uSteps;
    const float PI = 3.14159265;
    vec3 sky( vec3 d ) {
      float e = asin( clamp( d.y, -1., 1. ) ) / ( PI * .5 );
      return textureLod( uSky, vec2( atan( d.z, d.x ) / ( 2. * PI ) + .5, .5 + .5 * sign( e ) * sqrt( abs( e ) ) ),
          0. ).rgb;
    }
    float hgp( float c, float g ) {
      return ( 1. - g * g ) / ( 12.566 * pow( max( 1. + g * g - 2. * g * c, 1e-3 ), 1.5 ) );
    }
    float shell( vec3 rd, float h ) {
      float R = PR + h, b = PR * rd.y;
      return -b + sqrt( b * b + R * R - PR * PR );
    }
    // cloud between here and the light; the first steps are short and see the small billows, which is what models them
    float lightTau( vec3 p, vec3 l, float c, float fine ) {
      float t = 0., s = 26.;
      vec3 q = p;
      for ( int i = 0; i < 6; i ++ ) {
        q += l * s;
        float h = ( alt( q ) - BOT ) / ( TOP - BOT );
        if ( h > 1. || h < 0. ) break;
        if ( i > 1 ) c = cover( q.xz );
        t += dens( q, h, c, i < 2 ? fine : 0. ) * s;
        s *= 1.9;
      }
      return t * uDense;
    }
    void main() {
      float az = ( vUv.x - .5 ) * 2. * PI, e = vUv.y * vUv.y * PI * .5;
      vec3 rd = vec3( cos( az ) * cos( e ), sin( e ), sin( az ) * cos( e ) ), bg = sky( rd );
      // thin cirrus, combed out by high wind
      vec2 cq = rd.xz / ( rd.y + .16 ) * 7000. + uDrift * 1.6;
      float ci = textureLod( uNoise, vec2( cq.x * .36 + cq.y * .22, cq.y - cq.x * .6 ) / 30000., 0. ).r * .7
          + textureLod( uNoise, cq * vec2( .3, 1. ) / 8000., 0. ).g * .3;
      float cir = smoothstep( .53, .86, ci ) * smoothstep( .02, .25, rd.y ) * .42;
      vec3 L = uSun.y > -.12 ? uSun : uMoonD, C = uSun.y > -.12 ? uSunC : uMoonC;
      float mu = dot( rd, L );
      vec3 amb = textureLod( uIrr, vec2( .5, .98 ), 0. ).rgb / PI;
      bg = mix( bg, amb * 1.1 + C * ( .06 + .55 * hgp( mu, .72 ) ), cir );
      if ( uSun.y <= -.12 ) C *= .7;
      float t0 = shell( rd, BOT ), t1 = min( shell( rd, TOP ), 60000. ), dt = ( t1 - t0 ) / float( uSteps ), T = 1.,
          wsum = 0., dsum = 0.;
      vec3 S = vec3( 0. );
      if ( t0 < 58000. ) {
        // light scattered once, a few times and many times: each kind is weaker, reaches deeper and has forgotten more
        // of its direction
        float p1 = mix( hgp( mu, .80 ), hgp( mu, -.20 ), .45 ), p2 = mix( hgp( mu, .45 ), hgp( mu, -.12 ), .5 ),
            p3 = .0796;
        float jit = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ),
            big = dt * 1.45, t = t0 + big * jit;
        int miss = 9;
        // long strides through clear air, short ones inside a cloud that grow again as it gets opaque
        for ( int i = 0; i < 160; i ++ ) {
          if ( t > t1 || T < .015 ) break;
          vec3 p = rd * t;
          float h = ( alt( p ) - BOT ) / ( TOP - BOT ), c = cover( p.xz ), fine = 1. - smoothstep( 11000., 26000., t );
          if ( miss > 3 ) {
            if ( dens( p, h, c, 0. ) > 0. ) {
              miss = 0;
              t -= big * .75;
            } else t += big;
            continue;
          }
          float d = dens( p, h, c, fine ), st = dt * ( d > .002 ? mix( 1.05, .30, T ) : .55 );
          if ( body > 0. ) miss = 0;
          else miss ++;
          if ( d > .002 ) {
            float s = d * uDense, kn = mix( 1., .42 + knob * 1.25, fine ), tau = lightTau( p, L, c, fine ),
                y = clamp( h / ( c * .95 + .10 ), 0., 1. ), pw = 1. - .8 * exp( -s * 55. - tau * 2. );
            vec3 li = C * PI * ( exp( -tau ) * p1 * pw * 1.3 + exp( -tau * .26 ) * p2 * .62 * kn * mix( pw, 1., .4 )
                + exp( -tau * .05 ) * p3 * .22 ) + amb * kn * mix( .42, 1.05, y * sqrt( y ) )
                * ( .62 + .38 * exp( -d * 3. ) );
            float a = 1. - exp( -s * st );
            S += T * a * li;
            wsum += T * a * t;
            dsum += T * a;
            T *= 1. - a;
          }
          t += st;
        }
      }
      float dist = dsum > 0. ? wsum / dsum : 0.;
      float air = exp( -dist / 21000. );
      vec3 far = sky( normalize( vec3( rd.x, max( rd.y, .02 ), rd.z ) ) );
      o = vec4( bg * T + mix( far * ( 1. - T ), S, air ), mix( 1. , T, air ) * ( 1. - cir * .8 ) );
    }
  `;
const CLOUDSH =
  CLOUD +
  /* glsl */ `
    uniform float uTile;
    void main() {
      vec2 q = vUv * uTile - uDrift;
      float c = 0., k = cover( q );
      for ( int i = 0; i < 4; i ++ ) {
        float h = .10 + .17 * float( i );
        c += dens( vec3( q.x, BOT + h * ( TOP - BOT ), q.y ), h, k, 0. );
      }
      o = vec4( exp( -c * 1. ) );
    }
  `;

// ---------------------------------------------------------------- what you see behind everything
const SKYV = /* glsl */ `
  varying vec3 vD;
  uniform mat4 uPI, uCW;
  void main(){
    vec4 p = uPI * vec4( position.xy, 1., 1. );
    vD = ( uCW * vec4( p.xyz / p.w, 0. ) ).xyz;
    gl_Position = vec4( position.xy, 1., 1. );
  }
`;
const SKYF = /* glsl */ `
  varying vec3 vD;
  uniform sampler2D uA, uB, uSky, uNoise;
  uniform float uMix, uAgeA, uAgeB, uTime, uStars, uAurora, uFlash;
  uniform vec2 uCloudWind;
  uniform vec3 uSun, uMoonD, uDisc, uMoonDisc;
  #define PI 3.14159265
  vec2 domeUV( vec3 d ) {
    float e = asin( clamp( d.y, 0., 1. ) ) * .636619772;
    return vec2( atan( d.z, d.x ) * .159154943 + .5, sqrt( e ) );
  }
  vec4 dome( sampler2D t, vec3 d, float age ) {
    vec3 p = d * ( 1700. / max( d.y, .03 ) );
    p.xz += uCloudWind * age * smoothstep( .02, .2, d.y );
    p = normalize( p );
    vec2 uv = domeUV( p );
    // a dome pixel covers about two on the screen: threads finer than that come from bending the look-up a little; they
    // sit on the clouds of this picture and move with them
    vec4 n = textureLod( uNoise, uv * vec2( 24., 6. ), .5 );
    uv += vec2( n.g - .5, ( n.b - .42 ) * .45 ) * vec2( .0018, .0045 ) * smoothstep( .10, .35, uv.y );
    return textureLod( t, uv, 0. );
  }
  // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
  float h1( vec3 p ) {
    p = fract( p * vec3( .1031, .1030, .0973 ) );
    p += dot( p, p.yxz + 33.33 );
    return fract( ( p.x + p.y ) * p.z );
  }
  vec3 stars( vec3 d ) {
    vec3 c = vec3( 0. );
    for ( int k = 0; k < 2; k ++ ) {
      float sc = k == 0 ? 95. : 210.;
      vec3 p = d * sc, i = floor( p ), f = p - i - .5;
      float h = h1( i + float( k ) * 17. );
      if ( h > ( k == 0 ? .90 : .80 ) ) {
        vec3 r = ( vec3( h1( i + 3.1 ), h1( i + 7.7 ), h1( i + 11.3 ) ) - .5 ) * .55;
        float q = length( f - r ), w = k == 0 ? .085 : .12, b = pow( h1( i + 5. ), 5. ) * ( k == 0 ? 3.2 : .55 ) + .08;
        b *= .72 + .28 * sin( uTime * ( 2. + 5. * h1( i + 1. ) ) + h * 40. );
        c += mix( vec3( .72, .82, 1.15 ), vec3( 1.15, .92, .72 ), h1( i + 9. ) ) * b * smoothstep( w, 0., q );
      }
    }
    vec3 ax = normalize( vec3( .42, .38, -.82 ) );
    float m = dot( d, ax ), band = exp( -m * m * 26. );
    vec2 q = vec2( atan( d.z, d.x ) * 1.3, d.y * 1.6 + m );
    float n = textureLod( uNoise, q * .34, 0. ).r, n2 = textureLod( uNoise, q * 1.1 + .3, 0. ).g;
    c += band * vec3( .55, .62, .88 ) * .085 * smoothstep( .28, .85, n * .7 + n2 * .45 ) * ( .5 + n2 );
    return c;
  }
  vec3 aurora( vec3 d ) { // thin hanging sheets: the same meandering line at every height, green below, violet above
    if ( d.y < .03 ) return vec3( 0. );
    vec3 c = vec3( 0. );
    float j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * .8;
    for ( int i = 0; i < 24; i ++ ) {
      float a = ( float( i ) + j ) / 24.;
      vec2 p = d.xz / ( d.y + .12 ) * ( 1. + a * .85 );
      float w = textureLod( uNoise, p * .030 + vec2( uTime * .0014, .31 ), 0. ).r,
          n = textureLod( uNoise, p.yx * vec2( .020, .052 ) + w * .42 + vec2( .17, uTime * .0011 ), 0. ).r;
      float sheet = smoothstep( .030, .0, abs( n - .50 ) ) + .10 * smoothstep( .11, .0, abs( n - .50 ) ),
          ray = .35 + 1.1 * textureLod( uNoise, p * .33 + vec2( uTime * .009, w * 2. ), 0. ).g;
      c += sheet * ray * mix( vec3( .10, 1., .46 ), vec3( .46, .20, 1. ), smoothstep( .30, 1., a ) ) * exp( -a * 2.7 )
          * smoothstep( 0., .10, a );
    }
    return c / 24. * smoothstep( .03, .20, d.y ) * .11;
  }
  void main() {
    vec3 d = normalize( vD ), hz = normalize( vec3( d.x, max( d.y, .0015 ), d.z ) );
    vec4 c = mix( dome( uA, hz, uAgeA ), dome( uB, hz, uAgeB ), uMix );
    vec3 col = c.rgb;
    float vis = c.a * c.a;
    float mu = dot( d, uSun );
    if ( mu > .9 ) {
      float r = acos( clamp( mu, -1., 1. ) );
      col += uDisc * ( smoothstep( .0098, .0078, r ) * 90. + .55 * exp( -r * 55. ) + .055 * exp( -r * 12. ) ) * vis;
    }
    if ( uStars > 0. && d.y > 0. ) {
      col += stars( d ) * uStars * vis * smoothstep( 0., .22, d.y );
      if ( uAurora > 0. ) col += aurora( d ) * uAurora * ( .35 + .65 * vis );
    }
    float mm = dot( d, uMoonD );
    if ( mm > .97 ) {
      float r = acos( clamp( mm, -1., 1. ) );
      vec3 a = normalize( cross( uMoonD, vec3( 0., 1., 0. ) ) ), b = cross( a, uMoonD );
      vec2 q = vec2( dot( d, a ), dot( d, b ) ) / .021;
      float z = sqrt( max( 0., 1. - dot( q, q ) ) );
      float mare = smoothstep( .36, .66, textureLod( uNoise, q * .11 + .31, 0. ).r ),
          cr = textureLod( uNoise, q * .5, 0. ).g;
      col += uMoonDisc * ( smoothstep( .0212, .0203, r ) * ( .62 + .38 * z ) * ( .60 + .40 * mare )
          * ( .84 + .32 * cr ) * 5. + .22 * exp( -r * 42. ) + .045 * exp( -r * 10. ) ) * vis;
    }
    gl_FragColor = vec4( col + uFlash * vec3( .4, .5, .8 ), 1. );
  }
`;

export class Sky {
  constructor(r, q) {
    this.r = r;
    this.q = q;
    const H = { uHaze: { value: 2.4 } };
    const LIN = { type: THREE.HalfFloatType };
    this.tTr = rt(256, 64, LIN);
    this.tMs = rt(32, 32, LIN);
    this.tSky = rt(256, 256, { ...LIN, wrapS: THREE.RepeatWrapping });
    this.tIrr = rt(64, 32, { ...LIN, wrapS: THREE.RepeatWrapping });
    this.noise = rt(512, 512, {
      type: THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.n3 = new THREE.WebGL3DRenderTarget(96, 96, 96, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
    });
    Object.assign(this.n3.texture, {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      wrapR: THREE.RepeatWrapping,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    U.uNoise.value = this.noise.texture;
    U.uSky.value = this.tSky.texture;
    U.uIrr.value = this.tIrr.texture;
    const lut = { ...H, uTr: { value: this.tTr.texture }, uMs: { value: this.tMs.texture } };
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.sunCol = new THREE.Vector3();
    this.moonCol = new THREE.Vector3();
    this.pClear = new Pass(CLEAR, {
      ...lut,
      uSun: { value: this.sunDir },
      uMoon: { value: this.moonDir },
      uMoonI: { value: 0 },
      uSunI: { value: SUN },
      uFloor: { value: 1 },
      uDusk: U.uDusk,
    });
    this.pIrr = new Pass(IRR, { uSky: U.uSky, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uDusk: U.uDusk });
    const cl = {
      uNoise: U.uNoise,
      uN3: { value: this.n3.texture },
      uDrift: { value: new THREE.Vector2(2600, 900) },
      uCover: { value: 0.5 },
      uDense: { value: 0.022 },
    };
    this.cl = cl;
    const [W, Ht] = q.dome;
    const dm = () =>
      rt(W, Ht, { wrapS: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.domes = [dm(), dm(), dm()];
    this.di = 0;
    this.tile = 0;
    this.born = [0, 0, 0];
    this.fade = 1;
    this.sunAloft = new THREE.Vector3();
    this.pDome = new Pass(DOME, {
      ...cl,
      uSky: U.uSky,
      uIrr: U.uIrr,
      uSun: { value: this.sunDir },
      uSunC: { value: this.sunAloft },
      uMoonD: { value: this.moonDir },
      uMoonC: { value: this.moonCol },
      uSteps: { value: q.cloudSteps },
    });
    this.tCloudSh = rt(512, 512, {
      type: THREE.UnsignedByteType,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.pCloudSh = new Pass(CLOUDSH, { ...cl, uTile: { value: 15000 } });
    {
      const flat = new Pass(NOISE2);
      const deep = new Pass(NOISE3, { uZ: { value: 0 } });
      const trans = new Pass(TRANS, H);
      const multi = new Pass(MULTI, { ...lut, uMs: { value: this.tTr.texture } });
      const daily = [this.pClear, this.pIrr, this.pDome, this.pCloudSh];
      /** Resolves when the tables are there and the sky can be painted. */
      this.ready = Promise.all([
        once([flat], () => flat.render(r, this.noise)),
        once([deep], () => {
          for (let i = 0; i < 96; i++) {
            deep.u.uZ.value = (i + 0.5) / 96;
            deep.render(r, this.n3, i);
          }
        }),
        once([trans, multi], () => {
          trans.render(r, this.tTr);
          multi.render(r, this.tMs);
        }),
        shaders.want(daily.map((p) => p.mesh)).done,
      ]);
    }
    U.uCloudSh.value = this.tCloudSh.texture;
    U.uCloudP.value.z = 1 / 15000;
    const u = (this.u = {
      uA: { value: null },
      uB: { value: null },
      uMix: { value: 1 },
      uAgeA: { value: 0 },
      uAgeB: { value: 0 },
      uTime: U.uTime,
      uSky: U.uSky,
      uNoise: U.uNoise,
      uStars: { value: 0 },
      uAurora: { value: 0 },
      uFlash: { value: 0 },
      uCloudWind: { value: new THREE.Vector2(11, 5) },
      uSun: { value: this.sunDir },
      uMoonD: { value: this.moonDir },
      uDisc: { value: new THREE.Vector3() },
      uMoonDisc: { value: new THREE.Vector3() },
      uPI: { value: new THREE.Matrix4() },
      uCW: { value: new THREE.Matrix4() },
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({ vertexShader: SKYV, fragmentShader: SKYF, uniforms: u, depthWrite: false }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 50;
    this.mesh.onBeforeRender = (_, __, cam) => {
      u.uPI.value.copy(cam.projectionMatrixInverse);
      u.uCW.value.copy(cam.matrixWorld);
      this.mesh.material.uniformsNeedUpdate = true;
    };
    this.last = new THREE.Vector3(9, 9, 9);
  }
  /** Sunlight colour after the atmosphere, for a direction with vertical component sy, seen from height h km. */
  transmit(sy, h = 0.05, out = new THREE.Vector3()) {
    const RG = 6360;
    const RT = 6460;
    const r = RG + h;
    const haze = 2.4;
    const disc = r * r * (sy * sy - 1) + RG * RG;
    if (sy < 0 && disc > 0) return out.set(0, 0, 0);
    const L = -r * sy + Math.sqrt(Math.max(0, r * r * (sy * sy - 1) + RT * RT));
    const n = 40;
    let a = 0;
    let b = 0;
    let c = 0;
    let pt = 0;
    for (let i = 0; i < n; i++) {
      const q = (i + 1) / n;
      const t1 = L * q * q;
      const dt = t1 - pt;
      const s = pt + dt / 2;
      pt = t1;
      const y = Math.sqrt(r * r + s * s + 2 * r * sy * s) - RG;
      const R = Math.exp(-y / 8);
      const M = Math.exp(-y / 1.2) * haze * 4.44e-3;
      const O = Math.max(0, 1 - Math.abs(y - 25) / 15);
      a += (5.802e-3 * R + M + 0.65e-3 * O) * dt;
      b += (13.558e-3 * R + M + 1.881e-3 * O) * dt;
      c += (33.1e-3 * R + M + 0.085e-3 * O) * dt;
    }
    return out.set(Math.exp(-a), Math.exp(-b), Math.exp(-c));
  }
  /** Place the sun by clock time (24 h) and light the world for it. */
  setTime(hour) {
    const lat = (25.2 * Math.PI) / 180;
    const dec = (9 * Math.PI) / 180;
    const H = ((hour - 12) * Math.PI) / 12;
    const sy = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H);
    const e = -Math.cos(dec) * Math.sin(H);
    const n = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H);
    const tw = 0.46 * (1 - THREE.MathUtils.smoothstep(hour, 7.2, 9.2)) * (hour > 3 ? 1 : 0);
    const ct = Math.cos(tw);
    const st = Math.sin(tw);
    // the winter sun comes up to the right of the first road
    this.sunDir.set(e * ct + n * st, sy, -(n * ct - e * st)).normalize();
    const nh = hour < 12 ? hour + 24 : hour;
    const mh = ((nh - 24) / 12) * Math.PI * 0.62 - 0.62;
    const me = 0.56 - 0.05 * Math.cos(mh);
    this.moonDir
      .set(Math.cos(me) * Math.cos(mh * 0.5 + 0.12), Math.sin(me), Math.cos(me) * Math.sin(mh * 0.5 + 0.12))
      .normalize(); // rises in the east
    const el = (Math.asin(this.sunDir.y) * 180) / Math.PI;
    const T = this.transmit(this.sunDir.y, 0.05, this.sunCol);
    const up = THREE.MathUtils.smoothstep(el, -0.9, 0.7);
    T.multiplyScalar(SUN * up);
    this.transmit(Math.max(this.sunDir.y, -0.021), 1.9, this.sunAloft).multiplyScalar(
      SUN * THREE.MathUtils.smoothstep(el, -7, -1),
    );
    U.uDusk.value = THREE.MathUtils.smoothstep(-el, -4.5, 0.5);
    {
      const a = this.sunAloft;
      const k = THREE.MathUtils.smoothstep(-el, -5, 0);
      a.y += k * Math.max(0, a.x * 0.42 - a.y);
      a.z += k * Math.max(0, a.x * 0.27 - a.z);
    } // clouds go salmon, not red
    const nt = THREE.MathUtils.smoothstep(-el, 2, 8);
    this.transmit(this.moonDir.y, 0.05, this.moonCol).multiplyScalar(0.115 * nt);
    this.moonCol.x *= 0.72;
    this.moonCol.y *= 0.88;
    this.moonCol.z *= 1.18;
    const day = T.length() > this.moonCol.length();
    U.uSunDir.value.copy(day ? this.sunDir : this.moonDir);
    U.uSunCol.value.copy(day ? T : this.moonCol);
    if (U.uSunDir.value.y < 0.02) {
      U.uSunDir.value.y = 0.02;
      U.uSunDir.value.normalize();
    }
    this.el = el;
    this.night = THREE.MathUtils.smoothstep(-el, -2.5, 7);
    U.uNight.value = this.night;
    this.u.uAurora.value =
      this.aurora ?? THREE.MathUtils.smoothstep(nh, 20.4, 21.4) * (1 - THREE.MathUtils.smoothstep(nh, 27.5, 28.8));
    this.pClear.u.uMoonI.value = 0.06 * nt;
    {
      const b = el < 0 ? Math.exp(Math.min(9, -el) * 0.4) * THREE.MathUtils.smoothstep(el, -15, -10) : 1;
      this.pClear.u.uSunI.value = SUN * 1.5 * b;
      this.sunAloft.multiplyScalar(el < 0 ? Math.exp(Math.min(5, -el) * 0.3) : 1);
    }
    this.u.uStars.value = THREE.MathUtils.smoothstep(-el, 5, 13) * 0.085;
    this.transmit(Math.max(this.sunDir.y, -0.012), 0.3, this.u.uDisc.value).multiplyScalar(
      THREE.MathUtils.smoothstep(el, -1.4, 0.2) * 2.2,
    );
    this.u.uMoonDisc.value.set(0.92, 0.95, 1).multiplyScalar(0.16 * nt);
    if (this.last.distanceToSquared(this.sunDir) > 1e-7) {
      this.last.copy(this.sunDir);
      this.pClear.render(this.r, this.tSky);
      this.pIrr.render(this.r, this.tIrr);
    }
  }
  /** Paint clouds: all = whole dome now (loading, fast travel), otherwise a tile per frame. */
  paint(time, all = false) {
    const [W, Ht] = this.q.dome;
    const [nx, ny] = this.q.domeTiles;
    const wind = this.u.uCloudWind.value;
    const total = nx * ny;
    const next = (this.di + 1) % 3;
    const tgt = this.domes[next];
    if (this.tile === 0 || all) {
      this.start = time;
      this.cl.uDrift.value.set(2600 + wind.x * time, 900 + wind.y * time);
      this.tile = 0;
    }
    const n = all ? total : this.q.domePerFrame || 1;
    for (let k = 0; k < n && this.tile < total; k++, this.tile++) {
      const i = this.tile % nx;
      const j = (this.tile / nx) | 0;
      const w = W / nx;
      const h = Ht / ny;
      tgt.viewport.set(0, 0, W, Ht);
      tgt.scissorTest = true;
      tgt.scissor.set(i * w, j * h, w, h);
      tgt.texture.generateMipmaps = this.tile === total - 1;
      const ac = this.r.autoClear;
      this.r.autoClear = false;
      this.pDome.render(this.r, tgt);
      this.r.autoClear = ac;
    }
    if (this.tile >= total) {
      this.tile = 0;
      this.di = next;
      this.born[next] = this.start;
      this.fade = all ? 1 : 0;
      U.uDome.value = tgt.texture;
      if (!this.shDone) {
        this.shDone = true;
        const d = this.cl.uDrift.value.clone();
        this.cl.uDrift.value.set(0, 0);
        this.pCloudSh.render(this.r, this.tCloudSh);
        this.cl.uDrift.value.copy(d);
      }
    }
    const cur = this.di;
    const prev = (this.di + 2) % 3;
    this.fade = Math.min(1, this.fade + ((this.q.domePerFrame || 1) / total) * 1.02);
    this.u.uA.value = this.domes[prev].texture;
    this.u.uB.value = this.domes[cur].texture;
    this.u.uMix.value = all ? 1 : this.fade;
    this.u.uAgeA.value = time - this.born[prev];
    this.u.uAgeB.value = time - this.born[cur];
    U.uCloudP.value.x = 2600 + wind.x * time;
    U.uCloudP.value.y = 900 + wind.y * time;
  }
}
