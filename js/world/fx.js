// Soft particles: dust, smoke, steam, mist, sparks and petals. One draw call, lit by the same sun and sky as everything
// else.
import * as THREE from 'three';
import { U, COMMON } from '../gfx/shared.js';

export class Particles {
  /** ht: the height map of the ground, into which big puffs fade instead of ending in a hard line. */
  constructor(n = 700, ht = null) {
    this.n = n;
    this.k = 0;
    this.p = Array.from({ length: n }, () => ({ life: 0 }));
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(n * 4);
    this.b = new Float32Array(n * 4);
    this.c = new Float32Array(n * 4);
    for (const [k, v] of [
      ['iP', this.a],
      ['iC', this.b],
      ['iQ', this.c],
    ]) {
      const at = new THREE.InstancedBufferAttribute(v, 4);
      at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, at);
    }
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: { ...U, uHt: { value: ht } },
        defines: ht ? { SOFT: 1 } : {},
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader:
          COMMON +
          /* glsl */ `
            attribute vec4 iP, iC, iQ;
            varying vec2 vU;
            varying vec4 vC, vQ;
            varying vec3 vWPos, vL, vP, vT;
            void main() {
              float a = iQ.x, c = cos( a ), s = sin( a );
              vec2 q = mat2( c, s, -s, c ) * position.xy * iP.w;
              vec4 v = viewMatrix * vec4( iP.xyz, 1. );
              vWPos = iP.xyz;
              vU = position.xy;
              vC = iC;
              vQ = iQ;
              vL = uSunCol * sunShadow( iP.xyz, vec3( 0., 1., 0. ) );
              v.xy += q;
              vP = iP.xyz + vec3( viewMatrix[ 0 ].x, viewMatrix[ 1 ].x, viewMatrix[ 2 ].x ) * q.x
                  + vec3( viewMatrix[ 0 ].y, viewMatrix[ 1 ].y, viewMatrix[ 2 ].y ) * q.y;
              vT = vec3( 0. );
              if ( iQ.w > 1.5 ) {
                // a leaf or petal lies free in space and tumbles about an axis of its own; vP is its normal, vT points
                // across it
                float z = iQ.y * 1.6 - .8, h = iQ.y * 97., w = sqrt( 1. - z * z );
                vec3 ax = vec3( w * cos( h ), z, w * sin( h ) ), Y = vec3( s, .35 * sin( a * .6 + h ), c );
                Y = normalize( Y );
                vT = normalize( cross( vec3( 0., 1., 0. ), Y ) );
                c = cos( a * 1.7 + h );
                s = sin( a * 1.7 + h );
                Y = Y * c + cross( ax, Y ) * s + ax * dot( ax, Y ) * ( 1. - c );
                vT = vT * c + cross( ax, vT ) * s + ax * dot( ax, vT ) * ( 1. - c );
                vP = cross( Y, vT );
                vec3 p = iP.xyz + ( vT * position.x + Y * position.y + vP * ( .5 - position.x * position.x ) * .2 )
                    * iP.w;
                vWPos = p;
                v = viewMatrix * vec4( p, 1. );
                // none of them right in front of the lens
                vC.a *= smoothstep( .9, 2.2, distance( cameraPosition, iP.xyz ) );
              }
              gl_Position = projectionMatrix * v;
            }
          `,
        // iQ: angle, seed, glow, kind (0 smoke, 1 spark, 2 leaf, 3 petal)
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec2 vU;
            varying vec4 vC, vQ;
            varying vec3 vWPos, vL, vP, vT;
            uniform float uGlow;
            uniform sampler2D uHt;
            void main() {
              float r = length( vU ), a, px = max( fwidth( vU.x ), .004 ), py = max( fwidth( vU.y ), .004 );
              vec3 c;
              if ( vQ.w > 1.5 ) {
                float x = abs( vU.x ), sd = vU.x < 0. ? -1. : 1., half_, fold = .45;
                vec3 V = normalize( cameraPosition - vWPos ), tint = vC.rgb;
                if ( vQ.w < 2.5 ) {
                  // leaf: pointed, on a stalk, folded a little along the midrib, veins running forward
                  float t = clamp( ( vU.y + .62 ) / 1.56, 0., 1. ), rib = smoothstep( .05 + px, .015, x );
                  half_ = max( 1.62 * sqrt( t ) * ( 1. - t ) * ( 1. - .25 * t ),
                      vU.y < 0. ? .035 * step( -.96, vU.y ) : 0. );
                  float vein = abs( fract( ( vU.y - x * .8 ) * 4.5 ) - .5 );
                  tint *= .80 + .34 * t + .16 * smoothstep( .10, .0, vein ) * smoothstep( .16, .03, py );
                  tint = mix( tint, tint * vec3( .62, .46, .40 ), smoothstep( .55, 1., x / max( half_, .02 ) ) * .6 );
                  tint = mix( tint, tint * 1.25 + .05, rib );
                } else {
                  // petal: narrow at the foot, broad and notched in front, paler where it grew
                  float t = clamp( ( vU.y + .9 ) / 1.75, 0., 1. );
                  half_ = .74 * sqrt( max( t * ( 1.55 - t ), 0. ) ) * sqrt( max( 1. - t * t * t * t, 0. ) );
                  half_ *= 1. - step( x, ( t - .80 ) * .9 );
                  tint = mix( tint + .08, tint * .92, t );
                  fold = -.35;
                }
                a = smoothstep( px, -px, x - half_ );
                vec3 N = normalize( vP + vT * fold * sd );
                N *= dot( N, V ) < 0. ? -1. : 1.;
                float nl = dot( N, uSunDir );
                // thin as they are, light from behind shines through, warmer than it came
                c = tint * ( vL * ( max( nl, 0. ) + max( -nl, 0. ) * vec3( .75, .62, .35 ) ) + skyIrradiance( N ) )
                    / PI;
                if ( uNight > 0. ) c += tint * lampLight( vWPos, N, .6 ) * .8;
              } else if ( vQ.w > .5 ) {
                a = pow( max( 0., 1. - r ), 2.2 );
                c = vC.rgb * uGlow * vQ.z;
                gl_FragColor = vec4( c * a * vC.a, 0. );
                return;
              } else {
                float n = texture2D( uNoise, vU * .11 + vQ.y ).r * .65 + texture2D( uNoise, vU * .27 + vQ.y * 3. ).g
                    * .35;
                a = smoothstep( 1., .15, r + ( n - .5 ) * .95 ) ;
                vec3 V = normalize( cameraPosition - vWPos );
                float th = .5 + .5 * dot( normalize( vec3( vU, .7 ) ),
                    normalize( ( viewMatrix * vec4( uSunDir, 0. ) ).xyz ) ),
                    fw = pow( max( dot( -V, uSunDir ), 0. ), 6. );
                c = vC.rgb * ( vL * ( .10 + .16 * th + .55 * fw ) + skyIrradiance( vec3( 0., 1., 0. ) ) * .26
                    + lampLight( vWPos, vec3( 0., 1., 0. ), .9 ) * .3 ) + vC.rgb * vQ.z * uGlow;
              }
              #ifdef SOFT
              if ( vQ.w < .5 ) {
                float up = vP.y - textureLod( uHt, ( vP.xz + 512.5 ) / 1025., 0. ).r;
                a *= up < -1. ? 1. : smoothstep( 0., .15 + length( vWPos - vP ) * .5, up );
              }
              #endif
              a *= vC.a;
              vec3 f0 = applyFog( vec3( 0. ), vWPos ), f1 = applyFog( vec3( 1. ), vWPos ) - f0;
              gl_FragColor = vec4( ( c * f1 + f0 ) * a, a );
            }
          `,
      }),
    );
    this.mesh.material.uniforms.uGlow = U.uGlow;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
  }
  /** o: x y z, vx vy vz, size, grow, life, color [r,g,b], alpha, drag, rise, glow, kind, spin, wind */
  emit(o) {
    const q = this.p[this.k];
    this.k = (this.k + 1) % this.n;
    Object.assign(
      q,
      {
        vx: 0,
        vy: 0,
        vz: 0,
        size: 0.5,
        grow: 0.6,
        alpha: 0.4,
        drag: 1.2,
        rise: 0,
        glow: 0,
        kind: 0,
        spin: (Math.random() - 0.5) * 0.8,
        wind: 0.5,
        fall: 0,
        fade: 0.25,
      },
      o,
    );
    q.max = q.life;
    q.born = true;
    q.ang = Math.random() * 6.28;
    q.seed = Math.random();
  }
  update(dt, cam) {
    const w = U.uWind.value;
    const cp = cam.position;
    const L = [];
    for (const q of this.p) {
      if (q.life <= 0) continue;
      q.life -= dt;
      const d = Math.exp(-q.drag * dt);
      q.vx = q.vx * d + w.x * q.wind * dt * 2;
      q.vz = q.vz * d + w.y * q.wind * dt * 2;
      q.vy = q.vy * d + (q.rise - q.fall) * dt;
      if (q.born)
        q.born = false; // it comes from where things are in this very picture
      else {
        q.x += q.vx * dt;
        q.y += q.vy * dt;
        q.z += q.vz * dt;
      }
      q.size += q.grow * dt;
      q.ang += q.spin * dt;
      if (q.kind > 1) {
        q.x += Math.sin(q.life * 2.3 + q.seed * 9) * dt * 0.5;
        q.z += Math.cos(q.life * 1.9 + q.seed * 7) * dt * 0.5;
      }
      if (q.life > 0) {
        q.d = (q.x - cp.x) ** 2 + (q.y - cp.y) ** 2 + (q.z - cp.z) ** 2;
        L.push(q);
      }
    }
    L.sort((a, b) => b.d - a.d);
    L.forEach((q, i) => {
      const t = q.life / q.max;
      const o = i * 4;
      const fa = Math.min(1, (1 - t) / q.fade) * Math.min(1, t / 0.55);
      this.a[o] = q.x;
      this.a[o + 1] = q.y;
      this.a[o + 2] = q.z;
      this.a[o + 3] = q.size;
      this.b[o] = q.color[0];
      this.b[o + 1] = q.color[1];
      this.b[o + 2] = q.color[2];
      this.b[o + 3] = q.alpha * fa;
      this.c[o] = q.ang;
      this.c[o + 1] = q.seed;
      this.c[o + 2] = q.glow;
      this.c[o + 3] = q.kind;
    });
    const g = this.mesh.geometry;
    g.instanceCount = L.length;
    this.mesh.visible = L.length > 0;
    for (const k of ['iP', 'iC', 'iQ']) {
      const a = g.attributes[k];
      a.clearUpdateRanges();
      a.addUpdateRange(0, L.length * 4);
      a.needsUpdate = true;
    }
  }
}
