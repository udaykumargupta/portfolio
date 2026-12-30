// The lake: a mirrored view of the world, rippled by a wave spectrum, clearing to the pebbles at the shore.
import * as THREE from 'three';
import { U, COMMON, Pass, rt } from '../gfx/shared.js';
import { once } from '../gfx/shaders.js';

export const REFLECT_LAYER = 2;
const WAVES = /* glsl */ `
  float r1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
  void main() {
    vec2 g = vec2( 0. );
    float h = 0.;
    for ( int i = 0; i < 90; i ++ ) {
      float a = float( i ), m = 3. + floor( pow( r1( a + 1. ), 1.7 ) * 42. ), th = ( r1( a + 40. ) - .5 ) * 3.6 + .55;
      vec2 k = vec2( floor( m * cos( th ) + .5 ), floor( m * sin( th ) + .5 ) );
      float l = length( k );
      if ( l < 1. ) continue;
      float A = pow( l, -1.55 ), ph = dot( k, vUv ) * 6.2831853 + r1( a + 90. ) * 6.2832;
      g += k * A * cos( ph );
      h += A * sin( ph );
    }
    o = vec4( g * .085 * .5 + .5, h * .25 + .5, 1. );
  }
`;

export class Water {
  constructor(r, q, terrain) {
    this.r = r;
    this.q = q;
    this.nrm = rt(512, 512, {
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      anisotropy: 8,
    });
    const waves = new Pass(WAVES);
    this.ready = once([waves], () => waves.render(r, this.nrm));
    this.cam = new THREE.PerspectiveCamera();
    this.cam.layers.set(REFLECT_LAYER);
    this.tex = new THREE.Matrix4();
    this.on = q.reflect > 0;
    const u = (this.u = {
      ...U,
      uRefl: { value: null },
      uRM: { value: this.tex },
      uHt: { value: terrain.tHeight },
      uWN: { value: this.nrm.texture },
      uMirror: { value: this.on ? 1 : 0 },
      uCalm: { value: 1 },
    });
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    g.scale(590, 1, 350);
    g.translate(-28, 0, -32);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: u,
        transparent: true,
        depthWrite: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.SrcAlphaFactor,
        blendEquation: THREE.AddEquation,
        vertexShader: /* glsl */ `
          varying vec3 vWPos;
          varying vec4 vR;
          uniform mat4 uRM;
          void main() {
            vec4 w = modelMatrix * vec4( position, 1. );
            vWPos = w.xyz;
            vR = uRM * w;
            gl_Position = projectionMatrix * viewMatrix * w;
          }
        `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec3 vWPos;
            varying vec4 vR;
            uniform sampler2D uRefl, uHt, uWN;
            uniform float uMirror, uCalm;
            void main() {
              vec3 P = vWPos, V = cameraPosition - P;
              float d = length( V );
              V /= d;
              float h = textureLod( uHt, ( P.xz + 512.5 ) / 1025., 0. ).r, dep = max( -h, 0. );
              if ( h > .06 ) discard;
              float t = uTime;
              vec2 q = P.xz, qw = q + ( vec2( textureLod( uNoise, q * .0031, 0. ).r,
                  textureLod( uNoise, q * .0031 + .43, 0. ).r ) - .5 ) * 46.;
              // three turned and bent layers, so that no tile shows from the air
              const mat2 A1 = mat2( .956, .292, -.292, .956 ), A2 = mat2( .682, -.731, .731, .682 ),
                  A3 = mat2( .454, .891, -.891, .454 );
              vec2 g = ( texture2D( uWN, A1 * qw * .041 + vec2( t * .013, t * .008 ) ).xy - .5 ) * A1
                  + ( texture2D( uWN, A2 * qw * .0767 + vec2( t * .017, -t * .012 ) ).xy - .5 ) * A2
                  + ( texture2D( uWN, A3 * qw * .23 + vec2( -t * .03, t * .024 ) ).xy - .5 ) * A3 * .8;
              float gust = .45 + 1.1 * smoothstep( .35, .7,
                  textureLod( uNoise, q * .0036 + uWind.xy * t * .004, 0. ).r );
              g *= gust * uCalm * smoothstep( 0., .5, dep + .12 );
              float s = .30;
              vec3 N = normalize( vec3( -g.x * s, 1., -g.y * s ) );
              float nv = max( dot( N, V ), .02 ), F = .02 + .98 * pow( 1. - nv, 5. );
              F *= mix( 1., .86, smoothstep( 40., 400., d ) );
              vec3 R = reflect( -V, N );
              R.y = abs( R.y );
              vec3 refl = skyReflect( R, .03 );
              if ( uMirror < .5 ) {
                float el = R.y / max( length( R.xz ), .01 ), az = atan( R.z, R.x ),
                    top = .13 + .10 * texture2D( uNoise, vec2( az * .19, .31 ) ).r + .05
                    * texture2D( uNoise, vec2( az * .9, .73 ) ).g;
                vec3 hills = applyFog( ( skyIrradiance( vec3( 0., 1., 0. ) ) * .6 + uSunCol * max( uSunDir.y, 0. )
                    * .5 ) * vec3( .045, .062, .034 ), P + R * mix( 160., 1000., smoothstep( .01, .15, el ) ) );
                refl = mix( refl, hills, smoothstep( top + .035, top - .035, el ) );
              } // no mirror on small machines: a painted ridge
              if ( uMirror > .5 ) {
                vec2 uv = vR.xy / vR.w;
                uv += vec2( N.x, -N.z * 1.0 ) * .11 * clamp( 18. / d, .06, .9 ) * vec2( 1., 1.6 );
                vec4 m = textureLod( uRefl, clamp( uv, .002, .998 ), clamp( gust * 1.1, 0., 2. ) );
                refl = m.rgb;
              }
              float path = dep * ( 1. + .55 / max( V.y, .25 ) );
              vec3 T3 = exp( -path * vec3( .55, .17, .15 ) );
              float T = dot( T3, vec3( .25, .45, .30 ) );
              vec3 sky = skyIrradiance( vec3( 0., 1., 0. ) ),
                  Li = sky + uSunCol * max( uSunDir.y, 0. ) * cloudShadow( P );
              vec3 body = Li * mix( vec3( .012, .040, .036 ), vec3( .0025, .0125, .0165 ), smoothstep( .5, 7., dep ) )
                  * ( 1. - T3 );
              float sh = sunShadow( P, vec3( 0., 1., 0. ) );
              vec3 H = normalize( V + uSunDir );
              float nh = max( dot( N, H ), 0. ), a = mix( .055, .13, smoothstep( 20., 300., d ) );
              a *= a;
              float D = a * a / ( PI * pow( nh * nh * ( a * a - 1. ) + 1., 2. ) ), nl = max( dot( N, uSunDir ), 0. );
              float gl = D * .25 * ( .02 + .98 * pow( 1. - max( dot( V, H ), 0. ), 5. ) ) / max( nv * .5 + .1, .1 );
              // the moon only glitters, from afar in single sparks, and on open water: calm shallows would give one
              // white
              // sheet of it
              float moon = smoothstep( .3, .6, uNight ), sp = texture2D( uNoise, A2 * q * .043 + g * .06 + t * .004 ).b
                  * texture2D( uNoise, A3 * q * .071 - g * .06 - t * .003 ).b;
              gl = mix( min( gl, 60. ), gl / ( gl + 1.2 ) * smoothstep( .3, 3., dep )
                  * mix( 1., .12 + .9 * smoothstep( .1, .6, sp ), smoothstep( 60., 260., d ) ), moon );
              vec3 spec = uSunCol * gl * nl * sh;
              for ( int i = 0; i < 8; i ++ ) {
                if ( i >= uNL ) break;
                vec3 lv = uLP[ i ].xyz - P;
                float d2 = dot( lv, lv ), r = uLP[ i ].w * 2.4;
                if ( d2 > r * r ) continue;
                vec3 l = lv * inversesqrt( d2 );
                float x = max( dot( N, normalize( V + l ) ), 0. );
                spec += uLC[ i ] * pow( x, 220. ) * 5. * ( 1. - d2 / ( r * r ) ) / ( 1. + d2 * .01 );
              }
              // every stretch of shore has its own slow beat: a small wave runs in, wets the stones, draws back and
              // leaves a lace of foam that thins out
              vec3 n0 = textureLod( uNoise, q * .02, 0. ).rgb;
              float c0 = fract( t * .10 + n0.r * 4. ), lv = .026
                  * ( 1. - smoothstep( .32, .58, c0 ) * ( 1. - smoothstep( .64, 1., c0 ) ) ), dw = fwidth( dep ),
                  v = dep - max( .10 * ( 1. - c0 / .56 ), lv ) + ( n0.g - .5 ) * .03;
              vec2 qf = q + g * .22 + n0.gr * .6;
              float px = length( fwidth( q ) ), w1 = texture2D( uNoise, qf * .31 ).b,
                  w2 = texture2D( uNoise, qf.yx * .83 + w1 * .02 + t * .003 ).b, sf = .15 + min( px * 5., .5 );
              float run = smoothstep( .08, .50, c0 ) * smoothstep( 1., .58, c0 )
                  * smoothstep( .42, .62, n0.g + ( n0.r - .5 ) * .5 ), edge = v + ( w1 - .5 ) * .016,
                  full = run * smoothstep( -.003 - dw, .005 + dw, edge )
                  * ( .55 * exp( -max( edge, 0. ) / .009 ) + .75 * exp( -max( edge, 0. ) / .05 ) );
              float foam = full > .004 ? smoothstep( -sf, sf, max( w1, w2 * .92 ) - 1.05 + .62 * full )
                  * min( full * 2.2, 1. ) * ( .45 + .5 * w2 ) * smoothstep( 170., 50., d ) : 0.;
              vec3 fc = ( sky + uSunCol * max( uSunDir.y, 0. ) * sh ) * .22 * foam;
              // the edge itself moves
              float film = smoothstep( -.003 - dw, .004 + dw, dep - lv * smoothstep( 60., 25., d ) );
              vec3 c = ( body * ( 1. - F ) + refl * F + spec ) * film + fc;
              float al = mix( 1., T * ( 1. - F ), film ) * ( 1. - foam );
              // the wet bed shines in the moon as if it lay dry: from the air a band as white as snow along the shore
              al *= mix( 1., .22, moon * smoothstep( .06, -.04, h ) );
              vec3 f0 = applyFog( vec3( 0. ), P ), f1 = applyFog( vec3( 1. ), P ) - f0;
              gl_FragColor = vec4( c * f1 + f0 * ( 1. - al ), al );
            }
          `,
      }),
    );
    // In the mirror everything that is not lake gets a lid the colour of the wet shore: without it the open sky under
    // the land shone through as a bright line along the far shore. It is drawn first, so nothing behind it costs
    // anything.
    this.lid = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: u,
        side: THREE.DoubleSide,
        depthFunc: THREE.AlwaysDepth,
        vertexShader: /* glsl */ `
          varying vec3 vWPos;
          void main() {
            vec4 w = modelMatrix * vec4( position, 1. );
            vWPos = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
            gl_Position.z = -.99999 * gl_Position.w;
          }
        `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec3 vWPos;
            uniform sampler2D uHt;
            void main() {
              vec3 P = vWPos;
              if ( textureLod( uHt, ( P.xz + 512.5 ) / 1025., 0. ).r < -.13
                  * smoothstep( 40., 200., distance( P.xz, uEye.xz ) ) ) discard;
              vec3 n = vec3( 0., 1., 0. );
              gl_FragColor = vec4( applyFog( ( skyIrradiance( n ) + uSunCol * max( uSunDir.y, 0. )
                  * sunShadow( P, n ) ) * vec3( .052, .048, .040 ), P ), 1. );
            }
          `,
      }),
    );
    this.lid.layers.set(REFLECT_LAYER);
    this.lid.renderOrder = -99;
    this.lid.frustumCulled = false;
    this.lid.visible = this.on;
    this.mesh.add(this.lid);
    this.mesh.renderOrder = 20;
    this.mesh.frustumCulled = false;
    this.box = new THREE.Box3(new THREE.Vector3(-300, -0.2, -190), new THREE.Vector3(244, 0.2, 130));
    this.fr = new THREE.Frustum();
    this.pv = new THREE.Matrix4();
  }
  setSize(w, h) {
    if (!this.on) return;
    this.target?.dispose();
    const k = this.q.reflect;
    this.target = new THREE.WebGLRenderTarget(Math.max(64, (w * k) | 0), Math.max(64, (h * k) | 0), {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.u.uRefl.value = this.target.texture;
  }
  /** Draw the mirrored world, if any water is in view. */
  render(scene, cam) {
    this.fr.setFromProjectionMatrix(this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const seen = this.fr.intersectsBox(this.box);
    this.mesh.visible = seen;
    if (!seen || !this.on) return;
    const c = this.cam;
    const e = cam.matrixWorld.elements;
    const p = cam.position;
    const fwd = new THREE.Vector3(-e[8], -e[9], -e[10]);
    const up = new THREE.Vector3(e[4], e[5], e[6]);
    c.position.set(p.x, -p.y, p.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(p.x + fwd.x, -(p.y + fwd.y), p.z + fwd.z);
    c.near = cam.near;
    c.far = cam.far;
    c.aspect = cam.aspect;
    c.fov = cam.fov;
    c.updateMatrixWorld();
    c.projectionMatrix.copy(cam.projectionMatrix);
    this.tex
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(c.projectionMatrix)
      .multiply(c.matrixWorldInverse);
    // clip everything below the surface by bending the near plane onto it
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.06).applyMatrix4(c.matrixWorldInverse);
    const v = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant);
    const m = c.projectionMatrix.elements;
    const qv = new THREE.Vector4(
      (Math.sign(v.x) + m[8]) / m[0],
      (Math.sign(v.y) + m[9]) / m[5],
      -1,
      (1 + m[10]) / m[14],
    );
    v.multiplyScalar(2 / v.dot(qv));
    m[2] = v.x;
    m[6] = v.y;
    m[10] = v.z + 1;
    m[14] = v.w;
    c.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    const r = this.r;
    const old = r.getRenderTarget();
    r.setRenderTarget(this.target);
    r.clear();
    r.render(scene, c);
    r.setRenderTarget(old);
  }
}
