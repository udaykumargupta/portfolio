// What both cars share: wheels that blur at speed, and the driver's seat with its dashboard, instruments and mirror.
import * as THREE from 'three';
import { std, patch, U } from '../../gfx/shared.js';
import { Builder, V, turn, canvasTex, lin, FONT, REFLECT_LAYER } from '../kit.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const step3 = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ------------------------------------------------------------------ wheels that blur

/**
 * What spinning parts look like once the eye cannot follow them: a turned skin over their mean height, as see-through
 * as the gaps between them. geo: the parts in wheel space, outer face towards -x, with vertex colours.
 */
export function smear(geo, r0, r1, n = 22) {
  const P = geo.attributes.position;
  const C = geo.attributes.color;
  const I = geo.index.array;
  const T = 240;
  const H = new Float32Array(n * T).fill(-9);
  const K = new Float32Array(n * T * 3);
  const at = (i) => [P.getX(i), P.getY(i), P.getZ(i)];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [at(I[t]), at(I[t + 1]), at(I[t + 2])];
    const u = [b[1] - a[1], b[2] - a[2]];
    const v = [c[1] - a[1], c[2] - a[2]];
    if (u[0] * v[1] - u[1] * v[0] >= 0) continue;
    const m = Math.ceil(Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(u[0] - v[0], u[1] - v[1])) / 0.0022);
    for (let i = 0; i <= m; i++)
      for (let j = 0; j <= m - i; j++) {
        const f = i / m;
        const g = j / m;
        const y = a[1] + u[0] * f + v[0] * g;
        const z = a[2] + u[1] * f + v[1] * g;
        const q = Math.floor(((Math.hypot(y, z) - r0) / (r1 - r0)) * n);
        if (q < 0 || q >= n) continue;
        const k = q * T + (Math.floor((Math.atan2(z, y) / 6.2831853 + 1) * T) % T);
        const h = -(a[0] + (b[0] - a[0]) * f + (c[0] - a[0]) * g);
        if (h > H[k]) {
          H[k] = h;
          for (let e = 0; e < 3; e++) K[k * 3 + e] = C.array[I[t] * 3 + e];
        }
      }
  }
  let R = [];
  for (let q = 0; q < n; q++) {
    let h = 0;
    let k = 0;
    const c = [0, 0, 0];
    for (let t = 0; t < T; t++) {
      const o = q * T + t;
      if (H[o] < -8) continue;
      k++;
      h += H[o];
      for (let e = 0; e < 3; e++) c[e] += K[o * 3 + e];
    }
    if (k) R.push([lerp(r0, r1, (q + 0.5) / n), h / k, ...c.map((x) => x / k), k / T]);
  }
  R = R.map((a, i) => {
    const b = R[Math.max(0, i - 1)];
    const c = R[Math.min(R.length - 1, i + 1)];
    return a.map((x, k) => (k ? (b[k] + 2 * x + c[k]) / 4 : x));
  }).reverse();
  const g = turn(
    R.map(([r, h]) => [r, h]),
    56,
    { crease: 80 },
  );
  const n4 = g.attributes.position.count;
  const col = new Float32Array(n4 * 4);
  const pg = g.attributes.position;
  for (let i = 0; i < n4; i++) {
    const r = Math.hypot(pg.getX(i), pg.getZ(i));
    let a = R[0];
    for (const b of R) if (Math.abs(b[0] - r) < Math.abs(a[0] - r)) a = b;
    col.set(a.slice(2), i * 4);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  g.deleteAttribute('uv');
  return g.rotateZ(Math.PI / 2);
}
/**
 * Cross-fades the wheels of a car. sharp: materials of the parts with a pattern (alpha hash), soft: what replaces them.
 * Returns the function to call every frame; its hang() puts the soft parts on the wheels.
 */
export function blurs(k, sharp, soft) {
  const hung = [];
  const spin = (car) => {
    const v = Math.abs(car.v);
    const a = 1 - step3(8, 12, v);
    const b = step3(5, 9.5, v);
    k.value = step3(5, 11, v);
    for (const m of sharp) m.opacity = a;
    for (const [, m] of soft) m.opacity = b;
    for (const q of hung) q.visible = q.material.opacity > 0.004;
  };
  spin.hang = (wheels) => {
    for (const w of wheels) {
      for (const [g, m] of soft) {
        const q = new THREE.Mesh(g, m);
        if (w.x > 0) q.rotation.y = Math.PI;
        q.layers.enable(REFLECT_LAYER);
        q.renderOrder = m.transparent ? 1 : 0;
        w.sp.add(q);
      }
      hung.push(...w.sp.children);
    }
  };
  return spin;
}

// ------------------------------------------------------------------ the driver's seat

const KIND = { plain: 0, hide: 2, cloth: 4, metal: 6, carbon: 8, seam: 10, lacquer: 12 };
/**
 * Colour of a part in the cabin together with what it is made of: hide, cloth, metal, carbon, a stitched seam, lacquer
 * or plain plastic.
 */
export const trim = (kind, hex, k = 1) => {
  const c = lin(hex, k);
  c[0] += KIND[kind];
  return c;
};
/** A smooth sheet: f(u, v) gives the point. Seen from the side where u runs right and v runs up. */
export function sheet(nu, nv, f) {
  const p = [];
  const I = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) p.push(...f(i / nu, j / nv));
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i;
      const b = a + nu + 1;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** Smooth curve through points, as a function of 0…1. */
export const curve = (pts) => {
  const c = new THREE.CatmullRomCurve3(
    pts.map(([x, y]) => V(x, y, 0)),
    false,
    'centripetal',
  );
  const o = V();
  return (t) => {
    c.getPoint(t, o);
    return [o.x, o.y];
  };
};

const CV = [
  ['#include <common>', '#include <common>\nvarying vec3 vOP, vON;'],
  ['#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;'],
];
/** One material for everything in the cabin. It has soft daylight of its own and the instruments' glow at night. */
const cabinM = (kit, at) =>
  std(
    { vertexColors: true, roughness: 0.7 },
    {
      key: 'cabin',
      uniforms: { uGlow: U.uGlow, uAt: { value: V(...at) }, uFill: { value: 0.46 } },
      vert: CV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vOP, vON;
            uniform mat3 normalMatrix;
            uniform vec3 uAt;
            uniform float uGlow, uFill;
            float kd_, hi_ = .5, pw_;
            vec3 bn_;
            float nz_( vec2 p, float s ) {
              return textureLod( uNoise, p * s, log2( max( pw_ * s * 512., 1. ) ) ).b;
            }
            // height of the surface: pores of the leather, threads of the cloth
            float relief( vec2 p ) {
              if ( kd_ < 1.5 ) return nz_( p, 15. ) * .65 + nz_( p.yx, 34. ) * .35;
              vec2 u = p * ( kd_ < 2.5 ? 520. : 300. ), c = floor( u ), f = fract( u ) - .5;
              float o = step( 2., mod( c.x + c.y, 4. ) );
              return mix( mix( .25, 1., o ) * ( 1. - 2.6 * ( o > .5 ? f.x * f.x : f.y * f.y ) ), .5,
                  smoothstep( .25, .80, pw_ * ( kd_ < 2.5 ? 520. : 300. ) ) );
            }
          `,
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            {
              vec3 c_ = vColor;
              kd_ = floor( c_.r * .5 + .01 );
              c_.r -= kd_ * 2.;
              bn_ = normalize( vON );
              vec3 a_ = abs( bn_ ), dx_ = dFdx( vOP ), dy_ = dFdy( vOP );
              pw_ = max( length( dx_ ), length( dy_ ) );
              if ( ( kd_ > .5 && kd_ < 2.5 ) || abs( kd_ - 4. ) < .5 ) {
                bool Y_ = a_.y > max( a_.x, a_.z ), X_ = a_.x > a_.z;
                vec2 p_ = Y_ ? vOP.xz : X_ ? vOP.zy : vOP.xy;
                vec3 eu_ = Y_ || !X_ ? vec3( 1., 0., 0. ) : vec3( 0., 0., 1. ),
                    ev_ = Y_ ? vec3( 0., 0., 1. ) : vec3( 0., 1., 0. );
                float e_ = max( .0005, pw_ * .7 );
                hi_ = relief( p_ );
                vec3 g_ = ( relief( p_ + vec2( e_, 0. ) ) - hi_ ) * eu_ + ( relief( p_ + vec2( 0., e_ ) ) - hi_ ) * ev_;
                bn_ = normalize( bn_ - ( g_ - bn_ * dot( g_, bn_ ) ) * ( kd_ < 1.5 ? .0011 : .0005 ) / e_ );
                c_ *= kd_ < 1.5 ? .72 + .56 * hi_ : kd_ < 2.5 ? ( .80 + .40 * hi_ )
                    * ( .84 + .32 * textureLod( uNoise, p_ * 1.7, 1. ).g ) : .30 + 1.4 * hi_;
              } else if ( abs( kd_ - 5. ) < .5 ) {
                float s_ = abs( fract( ( vOP.x + vOP.z * .6 + vOP.y * .4 ) * 118. ) - .5 );
                c_ = mix( c_ * .10, c_, mix( smoothstep( .40, .30, s_ ), .7, smoothstep( .002, .006, pw_ ) ) );
              }
              diffuseColor.rgb = c_;
            }
          `,
        ],
        [
          '#include <roughnessmap_fragment>',
          /* glsl */ `
            float roughnessFactor = kd_ < .5 ? .62 : kd_ < 1.5 ? .60 - .14 * hi_ : kd_ < 2.5 ? .95 : kd_ < 3.5 ? .30
                : kd_ < 4.5 ? .32 : kd_ < 5.5 ? .8 : .16;
          `,
        ],
        ['#include <metalnessmap_fragment>', 'float metalnessFactor = abs( kd_ - 3. ) < .5 ? 1. : 0.;'],
        [
          '#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\nnormal = normalize( normalMatrix * bn_ );',
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 n_ = inverseTransformDirection( normal, viewMatrix ), l_ = uAt - vOP;
              float d_ = dot( l_, l_ );
              vec3 day_ = skyIrradiance( normalize( n_ + vec3( 0., .55, 0. ) ) ) * ( .52 + .30 * n_.y ) + uSunCol
                  * max( uSunDir.y, 0. ) * vec3( .050, .046, .038 );
              vec3 dim_ = vec3( 1., .72, .42 ) * ( .030 / ( .055 + d_ )
                  * ( .45 + .55 * max( dot( vON, l_ / sqrt( d_ + 1e-4 ) ), 0. ) ) + .022 ) * uGlow
                  * mix( .02, kd_ > 5.5 ? .30 : .50, uNight );
              totalEmissiveRadiance += ( diffuseColor.rgb + ( metalnessFactor > .5 ? .0 : .004 ) ) * ( day_ + dim_ )
                  * uFill;
            }
          `,
        ],
      ],
    },
  );

/**
 * The instrument: a printed sheet (red = ivory, green = marigold, blue = red paint; digits along the bottom) plus GLSL
 * that moves the hands. uV: km/h, gear, revs 0…1, km driven. uW: throttle, brake.
 */
const DIGITS = '0123456789NR';
const dialM = (kit, w, h, paint, glsl) => {
  const t = canvasTex(1024, 512, (c) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, 1024, 512);
    c.globalCompositeOperation = 'lighter';
    c.textAlign = 'center';
    c.fillStyle = '#f00';
    c.font = `800 122px ${FONT}`;
    [...DIGITS].forEach((d, i) => c.fillText(d, 42.67 + i * 85.33, 455));
    c.save();
    c.beginPath();
    c.rect(0, 0, 1024, 384);
    c.clip();
    c.translate(512, 192);
    const k = 1024 / w;
    paint(c, k);
    c.restore();
  });
  t.colorSpace = THREE.NoColorSpace;
  const u = {
    uFace: { value: t },
    uV: { value: new THREE.Vector4() },
    uW: { value: new THREE.Vector4() },
    uGlow: U.uGlow,
    uK: { value: 1 },
  };
  const m = patch(new THREE.MeshBasicMaterial(), {
    key: 'dial' + glsl.length,
    uniforms: u,
    vert: [
      ['#include <common>', '#include <common>\nvarying vec2 vP;'],
      [
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvP = ( uv - .5 ) * vec2( ${w.toFixed(4)}, ${h.toFixed(4)} );`,
      ],
    ],
    frag: [
      [
        '#include <clipping_planes_pars_fragment>',
        /* glsl */ `
          #include <clipping_planes_pars_fragment>
          varying vec2 vP;
          uniform sampler2D uFace;
          uniform vec4 uV, uW;
          uniform float uGlow, uK;
          vec2 gx_, gy_;
          const vec3 IV = vec3( .88, .80, .66 ), MA = vec3( .98, .42, .025 ), RE = vec3( .95, .045, .02 );
          float glyph( vec2 p, vec2 c, float h, float n ) {
            vec2 q = ( p - c ) / h;
            if ( abs( q.x ) > .32 || abs( q.y ) > .5 ) return 0.;
            vec2 s = vec2( .083333, .25 ) / h * vec2( 1.5, 1. );
            return textureGrad( uFace, vec2( ( n + .5 + q.x * 1.5 ) * .083333, .125 + q.y * .25 ), gx_ * s, gy_ * s ).r;
          }
          /** Whole number, its last digit centred at c. */ float number( vec2 p, vec2 c, float h, float v,
              int least ) {
            float a = 0.;
            v = floor( v + .001 );
            for ( int i = 0; i < 5; i ++ ) {
              if ( i >= least && v < 1. ) break;
              a += glyph( p, c - vec2( float( i ) * h * .60, 0. ), h, mod( v, 10. ) );
              v = floor( v * .1 );
            }
            return a;
          }
          float line( vec2 p, vec2 a, vec2 b, float r0, float r1 ) {
            vec2 d = b - a, q = p - a;
            float t = clamp( dot( q, d ) / dot( d, d ), 0., 1. ), r = mix( r0, r1, t ),
                e = length( gx_ ) + length( gy_ );
            return smoothstep( r + e * .5, r - e * .5, length( q - d * t ) );
          }
          float boxed( vec2 p, vec2 c, vec2 s, float r ) {
            vec2 q = abs( p - c ) - s + r;
            float e = length( gx_ ) * .7;
            return smoothstep( e, -e, length( max( q, 0. ) ) + min( max( q.x, q.y ), 0. ) - r );
          }
          vec3 face( vec2 p ) {
            gx_ = dFdx( p );
            gy_ = dFdy( p );
            vec3 k = texture2D( uFace, vec2( p.x / ${w.toFixed(4)} + .5, .625 + p.y / ${h.toFixed(4)} * .75 ) ).rgb,
                c = vec3( .010, .012, .012 );
            ${glsl} return c;
          }
        `,
      ],
      [
        '#include <color_fragment>',
        /* glsl */ `
          {
            vec3 n_ = normalize( cross( dFdx( vWPos ), dFdy( vWPos ) ) ),
                r_ = reflect( normalize( vWPos - cameraPosition ), n_ );
            diffuseColor.rgb = face( vP ) * uGlow * uK + skyReflect( r_, .25 ) * .030;
          }
        `,
      ],
    ],
  });
  return { m, u };
};

/**
 * Glass of a mirror: sky and trees behind the car, and the road it has just driven, traced per pixel in the car's own
 * space, so that hills do not tip it. uR: the car's right and the metres driven; the vertex colour turns the glass a
 * little further than its housing.
 */
const mirrorM = (eye) => {
  const u = { uR: { value: new THREE.Vector3() }, uAt: { value: V(...eye) }, uGlow: U.uGlow };
  return {
    u,
    m: patch(new THREE.MeshBasicMaterial({ vertexColors: true }), {
      key: 'mirror',
      uniforms: u,
      vert: CV,
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          /* glsl */ `
            #include <clipping_planes_pars_fragment>
            varying vec3 vOP, vON;
            uniform vec3 uR, uAt;
            uniform float uGlow;
            vec3 behind( vec3 p, vec3 r ) {
              vec3 up = skyIrradiance( vec3( 0., 1., 0. ) ), L = up * .30 + uSunCol * max( uSunDir.y, 0. ) * .28;
              float a = atan( r.z, r.x ) * .159154943, n = textureLod( uNoise, vec2( a * 2., .37 ), 1. ).r,
                  m = textureLod( uNoise, vec2( a * 14., r.y * 2. ), 1.5 ).g, th = .03 + .22 * n * n + .06 * m;
              vec3 c = skyReflect( vec3( r.x * uR.x - r.z * uR.y, r.y, r.x * uR.y + r.z * uR.x ), .02 );
              c = mix( c, L * mix( vec3( .035, .055, .018 ), vec3( .10, .12, .035 ), m ) * ( .5 + .9 * m ),
                  smoothstep( th + .008, th - .008, r.y ) );
              if ( r.y < -.004 ) {
                float t = p.y / -r.y, x = p.x + r.x * t - 1.85, y = uR.z - p.z - r.z * t, w = .02 + t * .0045;
                vec3 g = L * mix( vec3( .045, .065, .018 ), vec3( .11, .12, .04 ),
                    textureLod( uNoise, vec2( x, y ) * .13, 1. + t * .03 ).g );
                float road = smoothstep( 3.8 + w, 3.8 - w, abs( x ) ),
                    mark = max( smoothstep( .075 + w, .075 - w, abs( abs( x ) - 3.5 ) ),
                    smoothstep( .07 + w, .07 - w, abs( x ) ) * mix( step( fract( y / 9. ), .36 ), .36,
                    smoothstep( 30., 80., t ) ) ) / ( 1. + w * 3. );
                g = mix( g, L * mix( .085, .55, mark ), road );
                c = mix( c, g, smoothstep( -.004, -.012, r.y ) );
              }
              return c;
            }
          `,
        ],
        [
          '#include <color_fragment>',
          /* glsl */ `
            diffuseColor.rgb = behind( vOP, reflect( normalize( vOP - uAt ),
                normalize( normalize( vON ) + vec3( vColor.xy, 0. ) ) ) ) * vec3( .90, .97, 1. ) + .0015 * uGlow;
          `,
        ],
      ],
    }),
  };
};

/**
 * Contact shading in the picture reaches a metre and a half: it turns a cabin black and blotchy. This pane, drawn last
 * and into the depth only, moves everything nearer than 1.6 m onto one plane, where there is nothing to shade.
 */
const paneM = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    colorWrite: false,
    depthFunc: THREE.GreaterDepth,
    vertexShader: /* glsl */ `
      void main() {
        vec4 p = projectionMatrix * vec4( 0., 0., -1.6, 1. );
        gl_Position = vec4( position.xy * 2., p.z / p.w, 1. );
      }
    `,
    fragmentShader: 'void main() { gl_FragColor = vec4( 0. ); }',
  });

/**
 * The same surface without the triangles that drop(x, y, z) names. Shadows use a copy of their own and do not notice.
 */
const without = (g, drop) => {
  const P = g.attributes.position;
  const I = g.index.array;
  const o = [];
  const q = (i, k) => P.array[i * 3 + k];
  for (let t = 0; t < I.length; t += 3) {
    const [a, b, c] = [I[t], I[t + 1], I[t + 2]];
    const m = (k) => (q(a, k) + q(b, k) + q(c, k)) / 3;
    if (!drop(m(0), m(1), m(2))) o.push(a, b, c);
  }
  const n = new THREE.BufferGeometry();
  for (const k in g.attributes) n.setAttribute(k, g.attributes[k]);
  n.setIndex(o);
  n.boundingSphere = g.boundingSphere;
  return n;
};

/**
 * A cockpit that exists only while somebody looks out of it: the plain interior that shows through the glass makes way
 * for it, and the car seen from outside stays as it is. swing: something that dangles; eye: the seat; hide: meshes to
 * put away; cut: [mesh, drop(x, y, z)] for those that lose only a part; paint, glsl: the instrument; top: road speed at
 * the red line per gear; make(b, w): the still parts and those that turn with the steering wheel (built round its own
 * axis).
 */
export class Cockpit {
  constructor(kit, body, { eye, dial, wheel, top, make, swing, hide = [], cut = [] }) {
    this.eye = eye;
    this.body = body;
    this.hide = hide;
    this.cut = cut.map((c) => [...c, null]);
    this.top = top;
    this.gear = 0;
    this.rev = 0;
    this.since = 9;
    this.asked = this.was = false;
    this.last = V(0, -99, 0);
    this.g = new THREE.Group();
    this.g.visible = false;
    body.add(this.g);
    const cab = cabinM(kit, dial.at);
    const gl = mirrorM(eye);
    const D = dialM(kit, dial.w, dial.h, dial.paint, dial.glsl);
    const b = new Builder(kit);
    const w = new Builder(kit);
    const mats = { cab, mirror: gl.m };
    this.dial = D.u;
    this.mir = gl.u;
    make(b, w);
    b.build(this.g, { shadow: false, mats });
    this.wheel = new THREE.Group();
    const hub = new THREE.Group();
    hub.position.set(...wheel.at);
    hub.rotation.x = wheel.tilt;
    hub.add(this.wheel);
    this.g.add(hub);
    w.build(this.wheel, { shadow: false, mats });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(dial.w, dial.h), D.m);
    q.position.set(...dial.at);
    q.rotation.x = dial.tilt;
    q.scale.setScalar(dial.k || 1);
    this.g.add(q);
    if (kit.q.ao) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), paneM());
      p.frustumCulled = false;
      p.renderOrder = 1e4;
      this.g.add(p);
    }
    if (swing) {
      const c = new Builder(kit);
      this.sw = new THREE.Group();
      this.sw.position.set(...swing.at);
      this.sw.rotation.order = 'ZXY';
      swing.make(c);
      c.build(this.sw, { shadow: false, mats });
      this.g.add(this.sw);
      this.p = [0, 0, 0, 0];
    }
  }
  /** The director asks for the seat in every frame that looks through it. */
  seat() {
    const fresh = !this.was || this.last.distanceToSquared(U.uEye.value) < 0.03;
    this.asked = true;
    if (fresh) this.show(true);
    this.last.set(...this.eye).applyMatrix4(this.body.matrixWorld);
    return this.eye;
  }
  show(b) {
    if (this.g.visible === b) return;
    this.g.visible = b;
    for (const m of this.hide) m.visible = !b;
    for (const c of this.cut) {
      const [m, drop] = c;
      if (b && !c[2]) c[2] = [m.geometry, without(m.geometry, drop)];
      m.geometry = c[2][b ? 1 : 0];
    }
    if (b && !this.dry) {
      this.dry = true;
      this.g.traverse((o) => o.layers.set(0));
    }
  } // dry: no water ever mirrors it
  tick(dt, car) {
    this.was = this.asked;
    this.asked = false;
    this.show(false);
    if (!this.was) return;
    const v = Math.abs(car.v);
    const T = this.top;
    const n = T.length;
    const at = (k) => v / T[k];
    this.since += dt;
    let k = this.gear;
    if (v < 0.8) k = 0;
    else if (this.since > 0.7) {
      const up = lerp(0.5, 0.92, clamp(car.throttle, 0, 1));
      if (k < n - 1 && at(k) > up) k++;
      else if (k > 0 && at(k) < up * 0.5 && at(k - 1) < 0.86) k--;
    }
    if (at(k) > 1 && k < n - 1) k++;
    if (k !== this.gear) {
      this.gear = k;
      this.since = 0;
    }
    this.rev += (Math.max(0.11 + 0.05 * car.throttle, at(k)) - this.rev) * Math.min(1, dt * 11);
    this.dial.uV.value.set(v * 3.6 + 0.5, v < 0.4 ? 10 : car.v < 0 ? 11 : k + 1, this.rev, car.dist / 1000);
    const W = this.dial.uW.value;
    W.x += (car.throttle - W.x) * Math.min(1, dt * 12);
    W.y += (car.brake - W.y) * Math.min(1, dt * 12);
    this.wheel.rotation.z = car.steer * 3.2;
    if (this.sw && dt) {
      const p = this.p;
      const t = Math.min(dt, 0.04);
      const ax = (v * v * Math.tan(car.steer)) / (2 * car.AX) / 9.8;
      const az = (car.v - (this.v0 ?? car.v)) / dt / 9.8;
      this.v0 = car.v;
      p[1] += ((clamp(ax, -0.5, 0.5) - car.r - p[0]) * 60 - p[1] * 2.2) * t;
      p[0] += p[1] * t;
      p[3] += ((clamp(-az, -0.5, 0.5) - car.p - p[2]) * 60 - p[3] * 2.2) * t;
      p[2] += p[3] * t;
      this.sw.rotation.set(p[2], 0, p[0]);
    }
    this.mir.uR.value.set(Math.cos(car.yaw), -Math.sin(car.yaw), car.dist % 9000);
  }
}
