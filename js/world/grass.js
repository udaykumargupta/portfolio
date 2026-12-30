// Meadow: a carpet of individual blades around the camera, bent by travelling gusts and pushed aside by the car.
// Wildflowers too.
import * as THREE from 'three';
import { U, COMMON } from '../gfx/shared.js';

const T = 12; // tile size in metres
const HEAD =
  COMMON +
  /* glsl */ `
    attribute vec4 rnd;
    uniform vec2 uO;
    uniform sampler2D uHt, uTN, uMap;
    uniform vec4 uL;
    varying vec3 vWPos, vC;
    varying vec4 vS;
    vec4 groundAt( vec2 q ) {
      return vec4( textureLod( uHt, ( q + 512.5 ) / 1025., 0. ).r, textureLod( uTN, ( q + 512.5 ) / 1025., 0. ).xyz );
    }
    vec2 place() {
      int k = int( uL.x );
      return uO + ( rnd.xy + vec2( gl_InstanceID % k, ( gl_InstanceID / k ) % k ) ) * ${T}.;
    } // one draw can cover k × k tiles
    vec2 gustAt( vec2 q ) {
      float g = textureLod( uNoise, q * .0085 - uWind.xy * uWind.w * .0085, 0. ).r,
          f = textureLod( uNoise, q * .031 - uWind.xy * uWind.w * .022, 0. ).g;
      float a = smoothstep( .32, .72, g ) * .85 + ( f - .5 ) * .7;
      return uWind.xy * a * uWind.z;
    }
    float steepAt( vec2 q ) {
      vec2 g = abs( textureLod( uTN, ( q + 512.5 ) / 1025., 0. ).xy );
      return smoothstep( .45, .75, g.x + g.y );
    }
    vec4 mapAt( vec2 q ) {
      vec4 m = textureLod( uMap, ( q + 512. ) / 1024., 0. );
      m.r *= step( max( abs( q.x ), abs( q.y ) ), 510. );
      // the map thins it out by steepness, which on banks one looks straight at leaves the soil bare: thicker there
      if ( m.r > .01 && m.r < .95 && m.b < .01 ) m.r = mix( m.r, smoothstep( .0, .38, m.r ), steepAt( q ) );
      return m;
    }
    const float CELL = ${T}. / float( TUFTS );
    // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
    vec4 hash4( vec2 p ) {
      vec4 h = fract( p.xyxy * vec4( .1031, .1030, .0973, .1099 ) );
      h += dot( h, h.wzxy + 33.33 );
      return fract( ( h.xxyz + h.yzzw ) * h.zywx );
    }
    // where the meadow thins out it stands in tufts, one to a cell: 0 in the meadow, 1 at its edge. Under trees it is
    // thinner and lower all over (plant.js), that is no edge
    float edgeOf( vec4 m ) {
      float low = smoothstep( .29, .36, m.g ) * ( 1. - smoothstep( .5, .8, m.g ) ) * smoothstep( .8, .97, m.r );
      return max( max( 1. - smoothstep( .55, .92, m.r / ( 1. - .72 * min( 2. - 2. * m.g, 1. ) ) ),
          smoothstep( .0, .10, m.b ) ), .55 * low );
    }
    vec2 tuftAt( vec2 id, vec4 c ) { return ( id + .5 + ( c.xy - .5 ) * 1.5 ) * CELL; }
    bool tuftIn( vec4 m, vec4 c, float k ) { return mix( 1., m.r, k ) * 1.02 > c.z && m.r > .13; }
  `;
const GV =
  HEAD +
  /* glsl */ `
    void main() {
      vec2 q = place();
      vec4 m = mapAt( q ), c4 = vec4( 0. );
      float d = distance( uEye.xz, q ), fade = 1. - smoothstep( uL.z * .80, uL.z, d ), k = edgeOf( m ), rim = 0.,
          low = 0., clump = textureLod( uNoise, q * .19, 0. ).b, n1 = textureLod( uNoise, q * .0113, 0. ).r,
          stones = smoothstep( .36, .60, m.b - ( n1 - .5 ) * .5 );
      vec2 side = vec2( 0. );
      bool here = m.r * 1.02 > rnd.z;
      if ( fract( rnd.w * 5.77 ) < mix( .30, .46, k ) * FINE * ( 1. - stones ) ) {
        // some stay where they are, as low turf between the tufts, but not among the stones
        low = k;
        k = 0.;
        here = mix( m.r, 1., low * .5 ) * 1.02 > rnd.z && m.r > .13;
      } else if ( k > 0. ) {
        // the blades of a cell stand or go together and draw in to the middle of their tuft
        vec2 id = floor( q / CELL );
        c4 = hash4( id );
        vec2 mid = tuftAt( id, c4 );
        vec4 mm = mapAt( mid );
        float km = edgeOf( mm );
        k = min( k, km );
        here = mix( m.r, 1., k ) * 1.02 > rnd.z && tuftIn( mm, c4, km );
        side = ( q - ( id + .5 ) * CELL ) / ( .5 * CELL );
        side *= max( abs( side.x ), abs( side.y ) ) / max( length( side ), 1e-3 );
        rim = length( side );
        side /= max( rim, 1e-3 );
        q = mix( q, mid + side * rim * mix( .045, .145, c4.w ), k );
        m = mix( m, mm, k );
      }
      if ( ! here || fade <= .01 ) {
        gl_Position = vec4( 0., 0., 2., 1. );
        vWPos = vec3( 0. );
        vC = vec3( 0. );
        vS = vec4( 0. );
        return;
      }
      vec4 g = groundAt( q );
      float t = position.y, r1 = fract( rnd.w * 7.31 ), r2 = fract( rnd.w * 13.7 ),
          h = ( .20 + .42 * r1 * r1 + .24 * clump ) * mix( .35, 1.15, m.g ) * fade * uL.w, w = uL.y * ( .7 + .6 * r2 ),
          a = rnd.w * 6.2832, kind = fract( c4.z * 37.7 ), leaf = step( .01, k ) * step( kind, .13 ),
          straw = step( .86, kind ) * step( .45, r1 ), thatch = step( r2, .16 ) * step( kind, .86 ) * ( 1. - leaf );
      float bank = smoothstep( .45, .75, abs( g.y ) + abs( g.z ) ), near = 1. - smoothstep( 8., 34., d );
      h *= 1. + .3 * bank;
      w *= 1. - .28 * bank * near;
      // tufts at the edge: low, thin and leaning outwards, some of them dry stalks, some a rosette of broad leaves,
      // with last year's blades lying around their feet
      h *= 1. - .52 * low;
      w *= 1. - .25 * low * near * FINE;
      h *= mix( 1., mix( .95, 1.7, c4.w ) * ( 1.2 - .6 * rim ) * ( 1. + .7 * straw ) * ( 1. - .45 * leaf ), k );
      w *= mix( 1., mix( .68 * ( 1. - .35 * straw ), 2.3, leaf ), k * near * FINE );
      vec2 face = vec2( cos( a ), sin( a ) );
      face = normalize( mix( face, side, k * .75 ) + 1e-4 );
      vec2 lean = face * mix( .10 + .34 * r2, .12 + .62 * rim + .8 * leaf + 1.1 * thatch, k ) + gustAt( q )
          * ( .95 + .5 * r1 ) * ( 1. - .7 * k * max( leaf, thatch ) );
      // on a bank it hangs downhill and so covers the soil
      lean += face * bank * ( .15 + .45 * r2 ) - g.yz * ( .15 + bank * .75 * r1 );
      lean += vec2( sin( uTime * 3.1 + rnd.w * 40. ), cos( uTime * 2.7 + rnd.w * 31. ) ) * .035 * uWind.z;
      vec2 cd = q - uCar.xy;
      float cl = length( cd );
      if ( cl < 2.6 ) {
        float p_ = 1. - smoothstep( .9, 2.6, cl );
        lean += cd / max( cl, .1 ) * p_ * 1.7;
        h *= 1. - p_ * .55;
      }
      float ll = length( lean ), bend = min( ll, 1.35 );
      vec2 ld = lean / max( ll, 1e-3 );
      vec3 N0 = normalize( vec3( -g.y, 1., -g.z ) );
      vec3 P = vec3( q.x, g.x - .02, q.y );
      P.xz += ld * h * bend * t * t * .85;
      P.y += h * t * ( 1. - .28 * bend * bend * t );
      vec2 sd = vec2( -face.y, face.x );
      vec3 V = normalize( cameraPosition - P );
      vec2 vs = normalize( vec2( V.z, -V.x ) );
      sd = normalize( mix( sd, vs * sign( dot( sd, vs ) + 1e-4 ), .55 ) );
      // a blade at the edge shows its foot: that is narrow, the leaf widens above it
      P.xz += sd * position.x * w * ( 1. - pow( t, 1.6 ) * .96 )
          * mix( 1., .22 + .78 * smoothstep( 0., .3, t ),
          max( max( k, bank ), 1. - smoothstep( .45, .9, m.g ) ) * ( 1. - smoothstep( 12., 26., d ) ) );
      vec3 up = normalize( vec3( ld.x * bend * t, 1., ld.y * bend * t ) ),
          n = normalize( cross( up, vec3( sd.x, 0., sd.y ) ) );
      n *= clamp( dot( n, V ) * 5., -1., 1. );
      vec3 N = normalize( N0 * .75 + n * .45 + vec3( sd.x, 0., sd.y ) * position.x * .35 );
      n1 = textureLod( uNoise, q * .0113, 0. ).r;
      float n2 = textureLod( uNoise, q * .0017 + .31, 0. ).r,
          dry = clamp( smoothstep( .50, .78, n1 * .5 + n2 * .5 + ( r2 - .5 ) * .34 ) + m.b * .5, 0., 1. );
      // the foot takes the colour the terrain has here (mean of its scans, tinted the same way), so a lone blade grows
      // out of the soil; only thick grass is dark inside
      float thick = smoothstep( .30, .85, m.r * m.g ) * ( 1. - .7 * bank );
      stones = smoothstep( .36, .60, m.b - ( n1 - .5 ) * .5 );
      vec3 soil = mix( mix( vec3( .107, .102, .010 ), vec3( .192, .184, .049 ),
          smoothstep( .40, .66, n1 * .55 + n2 * .45 ) ), vec3( .233, .175, .118 ), stones )
          * ( .74 + .52 * n2 + ( n1 - .5 ) * .5 );
      soil = mix( soil, ( .45 * soil + vec3( .036, .060, .013 ) )
          * mix( vec3( 1. ), vec3( 1.7, 1.25, 1.2 ), smoothstep( .50, .78, n1 * .5 + n2 * .5 ) * .7 ), m.r * .85 );
      dry = mix( dry, 1., k * max( straw, thatch ) );
      vec3 lo = soil * mix( mix( mix( .52, .80, stones ), .42, thick ), .46, k * .8 ) * ( 1. + .5 * low ),
          hi = mix( mix( vec3( .105, .165, .032 ), vec3( .150, .205, .045 ), r1 ), vec3( .285, .240, .090 ),
          dry * .75 );
      hi = mix( hi, vec3( .30, .235, .125 ), k * straw );
      hi = mix( hi, vec3( .125, .095, .048 ), k * thatch );
      hi = mix( hi, vec3( .075, .145, .034 ), k * leaf );
      vec3 alb = mix( lo, hi * ( .78 + .44 * n2 ), smoothstep( 0., .85, t ) );
      float sh = sunShadow( P + vec3( 0., .05, 0. ), N0 ), ndl = dot( N, uSunDir ),
          ao = mix( mix( .70, .34, thick ), 1., t ) * mix( 1., g.w, .7 );
      float back = pow( clamp( dot( V, -normalize( uSunDir + N * .25 ) ), 0., 1. ), 3. );
      vec3 c = uSunCol * sh * ( alb * mix( clamp( ( ndl + .28 ) / 1.28, 0., 1. ), max( dot( N0, uSunDir ), 0. ),
          ( 1. - thick ) * ( 1. - t ) ) * mix( mix( .95, .55, thick ), 1., t ) + alb * vec3( 1.4, 1.35, .45 )
          * ( back * 1.25 + .22 * clamp( -ndl, 0., 1. ) ) * t ) / PI;
      float sp = pow( max( dot( N, normalize( V + uSunDir ) ), 0. ), 28. );
      c += uSunCol * sh * sp * .030 * t * t;
      c += skyIrradiance( normalize( N + vec3( 0., .5, 0. ) ) ) * alb * ao / PI;
      if ( uNight > 0. ) c += alb * lampLight( P, N, .4 ) * mix( .4, 1., t );
      vWPos = P;
      vC = c;
      gl_Position = projectionMatrix * viewMatrix * vec4( P, 1. );
    }
  `;
const GF =
  COMMON +
  /* glsl */ `
    varying vec3 vWPos, vC;
    varying vec4 vS;
    void main() { gl_FragColor = vec4( applyFog( vC, vWPos ), 1. ); }
  `;
const FV =
  HEAD +
  /* glsl */ `
    varying vec2 vU;
    void main() {
      vec2 q = place();
      vec4 m = mapAt( q );
      float d = distance( uEye.xz, q ), fade = 1. - smoothstep( uL.z * .75, uL.z, d ),
          pt = textureLod( uNoise, q * .013 + .17, 0. ).r, pt2 = textureLod( uNoise, q * .0062 + .63, 0. ).r;
      if ( m.r * m.g * smoothstep( .47, .66, pt ) * 1.25 < rnd.z || fade <= .01 ) {
        gl_Position = vec4( 0., 0., 2., 1. );
        vWPos = vC = vec3( 0. );
        vS = vec4( 0. );
        vU = vec2( 0. );
        return;
      }
      vec4 g = groundAt( q );
      float r1 = fract( rnd.w * 7.31 ), r2 = fract( rnd.w * 13.7 ), h = ( .26 + .34 * r1 ) * fade;
      vec2 lean = gustAt( q ) * .55 + ( vec2( r1, r2 ) - .5 ) * .5;
      vec2 cd = q - uCar.xy;
      float cl = length( cd );
      if ( cl < 2.4 ) {
        lean += cd / max( cl, .1 ) * ( 1. - cl / 2.4 ) * 1.4;
        h *= .5 + .5 * cl / 2.4;
      }
      vec3 top = vec3( q.x + lean.x * h * .6, g.x + h, q.y + lean.y * h * .6 ), V = normalize( cameraPosition - top ),
          R = normalize( vec3( V.z, 0., -V.x ) ), Up = normalize( mix( cross( V, R ), vec3( 0., 1., 0. ), .1 ) );
      float k = floor( pt2 * 9. + r1 * .8 ), lens = smoothstep( .7, 1.6, distance( cameraPosition, top ) );
      vec3 P;
      vS = vec4( position.z, mod( k, 5. ), r2, 0. );
      vU = position.xy;
      if ( position.z > .5 ) {
        float s = ( .032 + .023 * r2 ) * ( 1. + d * .020 ) * lens, tw = ( r1 - .5 ) * .8;
        vec3 T2 = normalize( vec3( lean.x * .7, 1., lean.y * .7 ) );
        // the picture always faces the camera; how far one looks into the cup (1 from above, little from the side) is
        // worked out in the fragment shader
        P = top + ( ( R * cos( tw ) + Up * sin( tw ) ) * position.x + ( Up * cos( tw ) - R * sin( tw ) ) * position.y )
            * s;
        vS.w = clamp( .24 + .22 * r2 + .85 * dot( V, T2 ), .24, 1. );
      } else P = mix( vec3( q.x, g.x, q.y ), top, position.y ) + R * position.x * .0045 * ( 1. + d * .05 ) * lens;
      float sh = sunShadow( top, vec3( 0., 1., 0. ) );
      vC = uSunCol * sh * ( .55 * max( uSunDir.y, 0. ) + .30 + .35 * pow( clamp( dot( V, -uSunDir ), 0., 1. ), 2. ) )
          / PI + skyIrradiance( vec3( 0., 1., 0. ) ) / PI;
      if ( uNight > 0. ) vC += lampLight( top, vec3( 0., 1., 0. ), .6 );
      vWPos = P;
      gl_Position = projectionMatrix * viewMatrix * vec4( P, 1. );
    }
  `;
const FF =
  COMMON +
  /* glsl */ `
    varying vec3 vWPos, vC;
    varying vec4 vS;
    varying vec2 vU;
    void main() {
      vec3 c;
      float al = 1.;
      if ( vS.x > .5 ) {
        // a shallow cup: its opening is an ellipse, the flatter the more one looks from the side, and below the near
        // rim
        // one sees the petals from outside, down to the green where the stalk begins
        float o = vS.w, side = 1. - o;
        vec2 e2 = vec2( vU.x, ( vU.y - .30 * side ) / o );
        float r = length( e2 ), a = atan( e2.y, e2.x + 1e-5 ) + vS.z * 6.;
        float n = vS.y < 1.5 ? 8. : vS.y < 3.5 ? 5. : 6., e = .56 + .40 * pow( abs( cos( a * n * .5 ) ), .7 );
        float w = fwidth( r ) + .01, in_ = 1. - smoothstep( e - w, e + w, r ),
            up = ( vU.y + .52 * side ) / ( .82 * side + .02 ), hw = .90 * sqrt( clamp( up, 0., 1. ) ),
            wx = fwidth( vU.x ) + .02, rays = abs( cos( vU.x / max( hw, .05 ) * n * .55 + vS.z * 6. ) ),
            out_ = smoothstep( hw + wx, hw - wx, abs( vU.x ) ) * step( 0., up ) * step( vU.y, .30 * side )
            * smoothstep( .04, .25, side );
        al = max( in_, out_ );
        if ( al < .05 ) discard;
        vec3 p = vS.y < .5 ? vec3( .86, .85, .80 ) : vS.y < 1.5 ? vec3( .88, .62, .04 ) : vS.y < 2.5
            ? vec3( .44, .28, .80 ) : vS.y < 3.5 ? vec3( .80, .20, .26 ) : vec3( .85, .44, .62 );
        c = mix( vec3( .62, .38, .02 ), p * ( .62 + .38 * r ), smoothstep( .22, .30, r ) );
        c = mix( mix( vec3( .10, .17, .04 ), p * ( .50 + .22 * rays ), smoothstep( .12, .42, up ) ), c, in_ );
      } else c = vec3( .055, .095, .022 );
      gl_FragColor = vec4( applyFog( c * vC, vWPos ), al );
    }
  `;

// The ground at the foot of a tuft: dark and rough, drawn out to the side that lies in its shadow
const DV =
  HEAD.replace('attribute vec4 rnd;', 'const vec4 rnd = vec4( 0. );') +
  /* glsl */ `
    varying vec2 vU;
    void main() {
      vec2 id = floor( uO / CELL + .5 ) + vec2( gl_InstanceID % TUFTS, gl_InstanceID / TUFTS );
      vec4 c = hash4( id );
      vec2 mid = tuftAt( id, c );
      vec4 m = mapAt( mid );
      float k = edgeOf( m ), fade = 1. - smoothstep( 14., 26., distance( uEye.xz, mid ) );
      vU = position.xy;
      vWPos = vC = vec3( 0. );
      vS = vec4( 0. );
      if ( k * fade < .02 || ! tuftIn( m, c, k ) ) {
        gl_Position = vec4( 0., 0., 2., 1. );
        return;
      }
      vec4 g = groundAt( mid );
      float sh = sunShadow( vec3( mid.x, g.x + .1, mid.y ), vec3( 0., 1., 0. ) ) * ( 1. - uNight ),
          r = CELL * mix( .45, .85, c.w );
      vec2 s = -uSunDir.xz, x = normalize( s + 1e-4 );
      float far = min( length( s ) / max( uSunDir.y, .2 ), 2. ) * .09 * sh;
      vec2 q = mid + x * ( position.x * ( r + far ) + far ) + vec2( -x.y, x.x ) * position.y * r;
      vWPos = vec3( q.x, groundAt( q ).x + .012, q.y );
      vS = vec4( k * k * fade * mix( .42, .58, sh ), c.xyz );
      gl_Position = projectionMatrix * viewMatrix * vec4( vWPos, 1. );
    }
  `;
const DF =
  COMMON +
  /* glsl */ `
    varying vec3 vWPos, vC;
    varying vec4 vS;
    varying vec2 vU;
    void main() {
      float n = texture2D( uNoise, vWPos.xz * .9 + vS.yz ).g, n2 = texture2D( uNoise, vWPos.xz * 2.7 ).g;
      float a = vS.x * smoothstep( 1., 0., length( vU ) + ( n - .5 ) * 1.2 + ( n2 - .5 ) * .6 )
          * smoothstep( 1., .8, max( abs( vU.x ), abs( vU.y ) ) );
      gl_FragColor = vec4( mix( vec3( 1. ), vec3( .40, .45, .34 ), a ), 1. );
    }
  `;

export class Grass {
  constructor(q, terrain, map) {
    this.group = new THREE.Group();
    this.q = q;
    const dens = q.grass;
    const common = { ...U, uHt: { value: terrain.tHeight }, uTN: { value: terrain.tNormal }, uMap: { value: map } };
    let s = 1234567;
    const rnd = () => ((s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
    const Nmax = Math.round(11500 * Math.max(1, dens));
    const rn = new Float32Array(Nmax * 4);
    for (let i = 0; i < rn.length; i++) rn[i] = rnd();
    const inst = [1, 2, 4].map((k) => {
      const a = new THREE.InstancedBufferAttribute(rn, 4);
      a.meshPerAttribute = k * k;
      return a;
    });
    const blade = (seg) => {
      const p = [];
      const ix = [];
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        if (i === seg) p.push(0, 1, 0);
        else p.push(-1, t, 0, 1, t, 0);
      }
      for (let i = 0; i < seg; i++) {
        const a = i * 2;
        if (i === seg - 1) ix.push(a, a + 1, a + 2);
        else ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      g.setIndex(ix);
      return g;
    };
    const tiles = (g, n) =>
      [1, 2, 4].map((k, i) => {
        const o = new THREE.InstancedBufferGeometry();
        o.setAttribute('position', g.attributes.position);
        o.setIndex(g.index);
        o.setAttribute('rnd', inst[i]);
        o.instanceCount = Math.round(n) * k * k;
        return o;
      });
    // near → far: blade segments, blades per tile, half width, reach, height gain
    this.L = [
      [4, 11500, 0.0095],
      [3, 6800, 0.0135],
      [2, 2700, 0.024],
      [1, 950, 0.046],
    ].map(([seg, n, w]) => ({ g: tiles(blade(seg), n * dens), w }));
    this.reach = dens < 0.5 ? 96 : 128;
    const fg = new THREE.InstancedBufferGeometry();
    fg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 0, 1, 0, -1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1], 3),
    );
    fg.setIndex([0, 1, 2, 3, 4, 5, 3, 5, 6]);
    this.F = tiles(fg, 420 * Math.min(1.2, dens + 0.2));
    // cells for tufts along one side of a tile: the fewer blades there are, the wider apart, so each gets its share
    const few = dens < 0.5;
    const tufts = few ? 18 : dens < 0.8 ? 23 : 28;
    const defines = { TUFTS: tufts, FINE: few ? '.4' : '1.' };
    const dg = new THREE.InstancedBufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    dg.setIndex([0, 1, 2, 0, 2, 3]);
    dg.instanceCount = tufts * tufts;
    this.D = few ? null : dg;
    // multiplies what is on the screen already
    this.dm = new THREE.ShaderMaterial({
      defines,
      vertexShader: DV,
      fragmentShader: DF,
      uniforms: { ...common, uO: { value: new THREE.Vector2() }, uL: { value: new THREE.Vector4() } },
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      blending: THREE.CustomBlending,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.gm = new THREE.ShaderMaterial({
      defines,
      vertexShader: GV,
      fragmentShader: GF,
      uniforms: { ...common, uO: { value: new THREE.Vector2() }, uL: { value: new THREE.Vector4() } },
      side: THREE.DoubleSide,
    });
    this.fm = new THREE.ShaderMaterial({
      defines,
      vertexShader: FV,
      fragmentShader: FF,
      uniforms: { ...common, uO: { value: new THREE.Vector2() }, uL: { value: new THREE.Vector4(1, 0, 60, 1) } },
      side: THREE.DoubleSide,
      alphaToCoverage: q.msaa > 0,
    });
    const setup = (m, mat) => {
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.visible = false;
      m.onBeforeRender = () => {
        mat.uniforms.uO.value.copy(m.userData.o);
        if (m.userData.l) mat.uniforms.uL.value.copy(m.userData.l);
        mat.uniformsNeedUpdate = true;
      };
      this.group.add(m);
      return m;
    };
    /** One mesh of each kind, for the compiler: the tiles themselves are made when they are first seen. */
    this.kinds = [this.gm, this.fm, ...(this.D ? [this.dm] : [])].map((m) => new THREE.Mesh(this.L[0].g[0], m));
    this.tiles = [];
    this.flowers = [];
    this.feet = [];
    this.make = (list, g, mat, order) => {
      const m = setup(new THREE.Mesh(g, mat), mat);
      m.userData = { o: new THREE.Vector2(), l: new THREE.Vector4() };
      m.renderOrder = order;
      list.push(m);
      return m;
    };
    this.fr = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
    this.box = new THREE.Box3();
    this.terrain = terrain;
    this.map = map;
    this.edges = new Map();
  }
  /** Square of k × k tiles: drawn in one go when it is all far enough away, split up when it is near. */
  cell(x, z, k) {
    const p = this.p;
    const S = T * k;
    const dx = Math.max(x - p.x, 0, p.x - x - S);
    const dz = Math.max(z - p.z, 0, p.z - z - S);
    const h = this.terrain.height(x + S / 2, z + S / 2);
    const d = Math.hypot(dx, dz, Math.max(0, p.y - h - 6 - (k > 1 ? S * 0.3 : 0)));
    if (d > this.reach || x + S < -505 || x > 505 || z + S < -505 || z > 505) return;
    const lift = 9 + (k - 1) * 7;
    this.box.min.set(x - 1, h - lift, z - 1);
    this.box.max.set(x + S + 1, h + lift + 1, z + S + 1);
    if (!this.fr.intersectsBox(this.box)) return;
    if (k === 4 ? d < 62 : k === 2 ? d < 27 : false) {
      const q = k / 2;
      const s = T * q;
      for (let i = 0; i < 4; i++) this.cell(x + (i % 2) * s, z + (i >> 1) * s, q);
      return;
    }
    const l = d < 9 ? 0 : d < 27 ? 1 : d < 62 ? 2 : 3;
    const L = this.L[l];
    const v = k >> 1;
    const m = this.tiles[this.nt++] || this.make(this.tiles, L.g[v], this.gm, l);
    m.geometry = L.g[v];
    m.userData.o.set(x, z);
    m.userData.l.set(k, L.w, this.reach, l === 3 ? 1.12 : 1);
    m.renderOrder = l;
    m.visible = true;
    if (d < 58) {
      const f = this.flowers[this.nf++] || this.make(this.flowers, this.F[v], this.fm, 5);
      f.geometry = this.F[v];
      f.userData.o.set(x, z);
      f.userData.l.set(k, 0, 60, 1);
      f.visible = true;
    }
    if (d < 26 && this.D && this.edge(x, z)) {
      // after the ground (11), before the water (20)
      const f = this.feet[this.nd++] || this.make(this.feet, this.D, this.dm, 12);
      f.userData.o.set(x, z);
      f.visible = true;
    }
  }
  /** Is there any edge of the meadow in the tile at x, z? */
  edge(x, z) {
    const key = x * 4096 + z;
    let e = this.edges.get(key);
    if (e === undefined) {
      const { data, width: W } = this.map.image;
      e = false;
      for (let j = Math.max(0, z + 511); j <= z + 512 + T && j < W && !e; j++)
        for (let i = Math.max(0, x + 511); i <= x + 512 + T && i < W; i++) {
          const o = (j * W + i) * 4;
          if (data[o] > 5 && (data[o] < 243 || data[o + 2] > 5)) {
            e = true;
            break;
          }
        }
      this.edges.set(key, e);
    }
    return e;
  }
  update(cam) {
    this.fr.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const p = (this.p = cam.position);
    const S = T * 4;
    const n = Math.ceil(this.reach / S);
    const cx = Math.floor(p.x / S);
    const cz = Math.floor(p.z / S);
    this.nt = this.nf = this.nd = 0;
    for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) this.cell((cx + i) * S, (cz + j) * S, 4);
    for (let i = this.nt; i < this.tiles.length; i++) this.tiles[i].visible = false;
    for (let i = this.nf; i < this.flowers.length; i++) this.flowers[i].visible = false;
    for (let i = this.nd; i < this.feet.length; i++) this.feet[i].visible = false;
  }
}
