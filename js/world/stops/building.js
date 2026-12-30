// What the two office buildings share: surfaces lit by the building itself, glass with rooms behind it, ornamental
// grass.
import * as THREE from 'three';
import { U, std, patch } from '../../gfx/shared.js';
import { V } from '../kit.js';
import { rand } from './lib.js';

/**
 * A kit surface that is also lit by its building: `light` is GLSL giving the lamp light (rgb) that arrives at object
 * position p with normal n.
 */
export function litSurf(
  kit,
  tex,
  scale,
  light,
  { day = 0.05, night = 0.62, pre = '', id = '', uniforms = {}, grain = 0, ...o } = {},
) {
  const m = kit.surf(tex, scale, o);
  const f = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    f(sh);
    sh.uniforms.uGlow = U.uGlow;
    Object.assign(sh.uniforms, uniforms);
    sh.fragmentShader = sh.fragmentShader
      .replace(
        'void main() {',
        `uniform float uGlow; ${pre} vec3 ownLight( vec3 p, vec3 n ) { ${light} }\nvoid main() {`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
          ${
            grain
              ? /* glsl */ `
                {
                  float g_ = textureLod( uNoise, vOP.xz * .21 + vOP.y * .17, 0. ).g * .6
                      + texture2D( uNoise, vOP.xy * .9 + vOP.z * .7 ).g * .4;
                  diffuseColor.rgb *= 1. + ( g_ - .5 ) * ${grain.toFixed(3)};
                }
              `
              : ''
          } totalEmissiveRadiance += diffuseColor.rgb * ownLight( vOP, vON ) * uGlow * mix( ${day.toFixed(3)}, ${night.toFixed(3)}, uNight );
        `,
      );
  };
  const k = m.customProgramCacheKey;
  m.customProgramCacheKey = () => k() + 'lit' + id + tex;
  return m;
}

const ROOMS = /* glsl */ `
  // Hash without Sine, David Hoskins, MIT (THIRD-PARTY.txt)
  float h31( vec3 p ) {
    p = fract( p * vec3( .1031, .11369, .13787 ) );
    p += dot( p, p.yzx + 19.19 );
    return fract( ( p.x + p.y ) * p.z );
  }
  float bnd( float x, float a, float b, float w ) {
    return smoothstep( a - w, a + w, x ) - smoothstep( b - w, b + w, x );
  }
  float rct( vec2 q, vec2 c, vec2 h, float w ) {
    return bnd( q.x, c.x - h.x, c.x + h.x, w ) * bnd( q.y, c.y - h.y, c.y + h.y, w );
  }
  // an office behind the glass, traced per pixel: back wall, ceiling lights, floor, then desks, screens, chairs and
  // plants as layers at their own depth
  vec3 officeQ( vec2 q, vec3 d, float k3, vec3 cell, out float lit ) {
    vec2 id = floor( q / cell.xy ), f = q - id * cell.xy;
    vec3 k = vec3( id + 40., k3 );
    float r1 = h31( k ), r2 = h31( k + 5.3 ), r3 = h31( k + 11.7 ), H = cell.y - .52, w0 = length( fwidth( q ) ) * .7;
    lit = step( r1, .90 );
    if ( f.y > H ) return vec3( .05 ) * lit;
    float tx = ( d.x > 0. ? cell.x - f.x : f.x ) / max( abs( d.x ), 1e-4 ),
        ty = ( d.y > 0. ? H - f.y : f.y ) / max( abs( d.y ), 1e-4 ), tz = cell.z / d.z, t = min( tx, min( ty, tz ) );
    vec3 h = vec3( f, 0. ) + d * t;
    float w = w0 * ( 1. + t * .35 ) + .004;
    vec3 wood = vec3( .46, .27, .14 ), pale = vec3( .74, .68, .60 ), c;
    float back = step( tz, min( tx, ty ) );
    if ( ty < tz && ty < tx ) {
      if ( d.y > 0. ) {
        float s = bnd( abs( fract( h.x / 2. + .5 ) - .5 ), -1., .035, w * .5 ) * bnd( h.z, .7, cell.z - .7, w );
        c = pale * .50 + s * 5.5;
      } else {
        c = mix( vec3( .20, .17, .15 ), wood * .5, step( .5, r3 ) )
            * ( .8 + .25 * smoothstep( 1.4, 0., abs( fract( h.x / 2. ) - .5 ) * 2. ) );
      }
    } else {
      float u = back > .5 ? h.x : h.z, y = h.y;
      c = pale;
      float sl = smoothstep( .3, .5, abs( fract( u * 7. ) - .5 ) );
      sl = mix( sl, .5, smoothstep( .02, .10, w ) );
      if ( back > .5 ) {
        if ( r2 < .34 ) c = wood * ( .55 + .6 * sl );
        else if ( r2 < .62 ) {
          c = mix( c, vec3( .30, .24, .19 ), bnd( y, .1, 2.6, w ) );
          float sy = fract( y / .5 ), b = floor( u * 13. );
          vec3 bk = mix( vec3( .55, .20, .13 ), mix( vec3( .16, .30, .36 ), vec3( .70, .62, .46 ),
              h31( vec3( b, floor( y / .5 ), 2. ) ) ), h31( vec3( b, floor( y / .5 ), 5. ) ) );
          c = mix( c, bk * .8, step( y, 2.5 ) * bnd( sy, .06, .55 + .25 * h31( vec3( b, 1., floor( y / .5 ) ) ), w )
              * step( .22, h31( vec3( floor( u * 1.1 ), floor( y / .5 ), 8. ) ) ) );
        } else {
          c = mix( c, vec3( .93, .94, .95 ), rct( vec2( u, y ), vec2( cell.x * .5, 1.65 ), vec2( cell.x * .28, .60 ),
              w ) );
          float ink = step( .6, h31( vec3( floor( u * 9. ), floor( y * 8. ), r1 ) ) )
              * rct( vec2( u, y ), vec2( cell.x * .5, 1.65 ), vec2( cell.x * .24, .48 ), w )
              * bnd( fract( y * 8. ), .35, .55, w * 8. );
          c = mix( c, vec3( .12, .22, .42 ), ink * .7 );
        }
      }
      c *= ( .42 + .75 * smoothstep( 0., H, y ) ) * ( .85 + .3 * smoothstep( .5, .0, abs( fract( u / 2. ) - .5 ) ) );
    }
    c *= 1.15 - .055 * h.z;
    // layers, far to near
    for ( int i = 1; i >= 0; i -- ) {
      float z = i == 0 ? 1.5 : 4.4, tl = z / d.z;
      if ( tl > t ) continue;
      vec2 g = f + d.xy * tl;
      float wl = w0 * ( 1. + tl * .35 ) + .004, s = g.x / 1.62 + r3, b = floor( s ), v = ( s - b - .5 ) * 1.62,
          r = h31( vec3( b, id.y + float( i ) * 7., k.x ) ), a;
      float in_ = bnd( g.x, .45, cell.x - .45, wl );
      if ( r < .80 ) {
        a = rct( vec2( v, g.y ), vec2( 0., .73 ), vec2( .82, .022 ), wl ) * in_;
        c = mix( c, wood * .95, a );
        a = rct( vec2( abs( v ), g.y ), vec2( .74, .36 ), vec2( .02, .36 ), wl ) * in_;
        c = mix( c, vec3( .03 ), a );
        float two = step( .45, r );
        vec2 m = vec2( two > .5 ? abs( v ) - .29 : v, g.y - 1.12 );
        a = rct( m, vec2( 0. ), vec2( .27, .17 ), wl ) * in_;
        vec3 sc = i == 0 ? vec3( .035 ) : mix( vec3( .06, .10, .16 ), vec3( .75, .85, .95 ), step( .62, r ) ) * .8
            + step( .5, h31( vec3( floor( m * vec2( 26., 40. ) ), r ) ) ) * bnd( fract( m.y * 20. ), .3, .7, wl * 20. )
            * vec3( .35, .55, .45 );
        c = mix( c, sc, a );
        a = rct( vec2( v, g.y ), vec2( 0., .84 ), vec2( .03, .1 ), wl ) * in_;
        c = mix( c, vec3( .04 ), a );
        vec2 e = vec2( v + .2, g.y - .78 ) / vec2( .25, .30 );
        a = ( 1. - smoothstep( .9, 1.05, dot( e * e, e * e ) ) ) * in_ * step( .25, fract( r * 7. ) ) * float( i == 0 );
        c = mix( c, mix( vec3( .10, .11, .12 ), vec3( .36, .22, .13 ), step( .6, fract( r * 13. ) ) ), a );
      } else {
        float a2 = rct( vec2( v, g.y ), vec2( 0., .22 ), vec2( .2, .22 ), wl ) * in_;
        c = mix( c, vec3( .62, .58, .52 ), a2 );
        vec2 e = vec2( v, g.y - 1.15 );
        float an = atan( e.x, e.y ), rr = length( e * vec2( 1.15, .85 ) ),
            lf = .42 + .22 * abs( sin( an * 5.5 + r * 9. ) ) * ( .6 + .4 * sin( an * 2. + r * 30. ) );
        a = ( 1. - smoothstep( lf - .03, lf + .03, rr ) ) * in_;
        c = mix( c, vec3( .07, .15, .055 ) * ( .6 + 1.1 * smoothstep( .3, 1.6, g.y ) ), a );
      }
    }
    float bl = bnd( f.y, H * ( 1. - .55 * step( .72, r3 ) * r2 ), H + .1, .02 );
    c = mix( c, vec3( .50, .46, .40 ) * ( .55 + .25 * smoothstep( .2, .5, abs( fract( f.y * 12. ) - .5 ) ) ), bl );
    vec3 lamp = mix( vec3( 1., .70, .40 ), vec3( 1., .82, .60 ), r2 );
    return c * lamp * ( .8 + .4 * r3 );
  }
  vec3 office( vec3 p, vec3 rd, vec3 n, vec3 cell, float seed, out float lit ) {
    bool X = abs( n.x ) > abs( n.z );
    vec2 q = X ? vec2( p.z * -sign( n.x ), p.y ) : vec2( p.x * sign( n.z ), p.y );
    vec3 d = X ? vec3( rd.z * -sign( n.x ), rd.y, abs( rd.x ) ) : vec3( rd.x * sign( n.z ), rd.y, abs( rd.z ) );
    d.z = max( d.z, .03 );
    return officeQ( q, d, seed + ( X ? 9. : 3. ) * sign( n.x + n.z ), cell, lit );
  }
  // the same rooms behind a faceted curved front: uv = metres along the front and up
  vec3 officeC( vec2 q, vec3 rd, vec3 n, vec3 cell, float seed, out float lit ) {
    vec3 h = normalize( vec3( n.x, 0., n.z ) );
    return officeQ( q, vec3( dot( rd, vec3( h.z, 0., -h.x ) ), rd.y, max( -dot( rd, h ), .03 ) ), seed, cell, lit );
  }
`;
/**
 * Office glass: rooms of the given cell size (metres, the group's own axes) behind panes that each reflect the sky a
 * little differently.
 */
export function officeGlass(
  cell,
  {
    off = [0, 0, 0],
    pane = [1.5, 4],
    seed = 1,
    night = 0.42,
    day = 0.03,
    tint = [0.92, 0.97, 1],
    pre = '',
    post = '',
    uniforms = {},
    id = '',
    curved = false,
  } = {},
) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x05070a, roughness: 0.035, metalness: 0 });
  return patch(m, {
    key: 'office' + id + (curved ? 'C' : ''),
    uniforms: {
      uCell: { value: V(...cell) },
      uOff: { value: V(...off) },
      uPane: { value: new THREE.Vector2(...pane) },
      uSeed: { value: seed },
      uTint: { value: V(...tint) },
      uKn: { value: new THREE.Vector2(day, night) },
      uGlow: U.uGlow,
      ...uniforms,
    },
    vert: [
      [
        '#include <common>',
        '#include <common>\nvarying vec3 vOP, vON, vOC;' + (curved ? ' attribute vec2 aQ; varying vec2 vQ;' : ''),
      ],
      [
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvOP = position; vON = normal; ' +
          (curved ? 'vQ = aQ; ' : '') +
          'vOC = ( inverse( modelMatrix ) * vec4( cameraPosition, 1. ) ).xyz;',
      ],
    ],
    frag: [
      [
        '#include <clipping_planes_pars_fragment>',
        /* glsl */ `
          #include <clipping_planes_pars_fragment>
          varying vec3 vOP, vON, vOC;
          uniform vec3 uCell, uTint, uOff;
          uniform vec2 uPane, uKn;
          uniform float uGlow, uSeed;
        ` +
          (curved ? ' varying vec2 vQ;' : '') +
          ROOMS +
          pre,
      ],
      [
        '#include <normal_fragment_maps>',
        '{ vec2 a_ = ' +
          (curved ? 'vQ' : 'abs( vON.x ) > abs( vON.z ) ? vOP.zy : vOP.xy') +
          /* glsl */ `
            ;
            vec2 i_ = floor( ( a_ - uOff.xy ) / uPane ), q_ = fract( ( a_ - uOff.xy ) / uPane ) - .5;
            float r_ = h31( vec3( i_ + 30., 2. ) ), s_ = h31( vec3( i_ + 30., 6. ) );
            normal = normalize( normal + vec3( ( r_ - .5 ) * .016 + q_.x * .010, ( s_ - .5 ) * .014 + q_.y * .008,
                0. ) );
            }
          `,
      ],
      [
        '#include <emissivemap_fragment>',
        '{ float lit; vec3 rc = ' +
          (curved
            ? 'officeC( vQ, normalize( vOP - vOC ), vON, uCell, uSeed, lit )'
            : 'office( vOP - uOff, normalize( vOP - vOC ), vON, uCell, uSeed, lit )') +
          /* glsl */ `
            ;
            totalEmissiveRadiance = rc * ( skyIrradiance( vec3( 0., 1., 0. ) ) * .07 + lit * uGlow
                * mix( uKn.x, uKn.y, uNight ) ) * uTint * vColor;
          ` +
          post +
          ' }',
      ],
      [
        '#include <lights_physical_fragment>',
        /* glsl */ `
          #include <lights_physical_fragment>
          material.specularColor = vec3( .085 );
          material.specularF90 = 1.;
        `,
      ],
    ],
  });
}
/** Clear glass: real things behind it stay visible, only the reflection is added on top. */
export function clearGlass(tint = 0.1) {
  const m = new THREE.MeshStandardMaterial({
    vertexColors: true,
    color: 0x04070a,
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    opacity: tint,
    depthWrite: false,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
  });
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  return patch(m, {
    key: 'clear',
    frag: [
      ['#include <premultiplied_alpha_fragment>', ''],
      [
        '#include <fog_fragment>',
        /* glsl */ `
          gl_FragColor.rgb = applyFog( gl_FragColor.rgb, vWPos ) - applyFog( vec3( 0. ), vWPos )
              * ( 1. - gl_FragColor.a );
        `,
      ],
      [
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.specularColor = vec3( .07 ); material.specularF90 = 1.;',
      ],
    ],
  });
}

/** A clump of ornamental grass, r wide and h tall, that leans with the wind. */
export function tuft(n = 26, r = 0.28, h = 0.7, seed = 3) {
  const R = rand(seed);
  const P = [];
  const N = [];
  const C = [];
  const I = [];
  for (let i = 0; i < n; i++) {
    const a = R() * 6.283;
    const l = h * (0.6 + 0.5 * R());
    const o = r * 0.35 * Math.sqrt(R());
    const lean = r * (0.4 + 1.1 * R());
    const w = 0.009 + 0.008 * R();
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const k0 = P.length / 3;
    const m = 3;
    const g = 0.7 + 0.5 * R();
    for (let j = 0; j <= m; j++) {
      const t = j / m;
      const d = o + lean * t * t;
      const y = l * (t - 0.18 * t * t * t);
      const ww = w * (1 - t * 0.92);
      for (const s of [-1, 1]) {
        P.push(ca * d - sa * ww * s, y, sa * d + ca * ww * s);
        N.push(ca * 0.35 - sa * 0.3 * s, 0.85, sa * 0.35 + ca * 0.3 * s);
        const q = 0.35 + 0.9 * t;
        C.push(q * g, q * g, q * g * (1 - 0.25 * t));
      }
      if (j) {
        const b = k0 + j * 2;
        I.push(b - 2, b - 1, b, b - 1, b + 1, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I);
  return g;
}
export const leafMat = () =>
  std(
    { vertexColors: true, roughness: 0.75, side: THREE.DoubleSide },
    {
      key: 'tuft',
      vert: [
        ['#include <common>', '#include <common>\nuniform float uTime;'],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            #include <begin_vertex>
            {
              vec4 b_ = vec4( 0., 0., 0., 1. );
              #ifdef USE_INSTANCING
              b_ = instanceMatrix * b_;
              #endif
              float y_ = position.y * position.y, s_ = sin( uTime * 1.7 + b_.x * .9 + b_.z * .7 ) * .5
                  + sin( uTime * 3.3 + b_.x * 2.1 ) * .22;
              transformed.x += s_ * y_ * .16;
              transformed.z += s_ * y_ * .09;
            }
          `,
        ],
      ],
    },
  );
