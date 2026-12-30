// Sponsor Connect: eight canvas pavilions around an islet, tied together by brass cables. Parcels of light set out from
// both ends, haggle in the middle and travel on together once they agree.
import * as THREE from 'three';
import { U, COMMON, std } from '../../gfx/shared.js';
import {
  Builder,
  V,
  rbox,
  ext,
  turn,
  cyl,
  ball,
  torus,
  tube,
  circle,
  letters,
  instances,
  lin,
  REFLECT_LAYER,
} from '../kit.js';
import { spline, rand, clamp, lerp, smooth } from './lib.js';
import { folk } from '../people.js';

// over the shoulder of the first pavilion: its name and the wall's are large, the names across the ring still legible
const tall = () => innerWidth < innerHeight;
export const shot = {
  get pos() {
    return tall() ? [-14.5, 4.8, 35] : [-12.2, 4.4, 37.2];
  },
  get look() {
    // on a tablet held upright the car would show as a slice at the edge
    return tall() ? [innerWidth > 700 ? -9.2 : -6.4, 3.4, 0] : [-4.1, 4.5, 0];
  },
  hour: 17.7,
  get fov() {
    return tall() ? 64 : 42.5;
  },
};
// x, z, radius, height, ribs, twist, colour of the hem, what is inside, the service it runs
const AMBER = [1, 0.46, 0.08];
const GREEN = [0.06, 0.92, 0.13];
const PV = [
  [-15.5, 18.5, 2.9, 4.6, 6, 0.5, 0xd98a2b, 'offers', 'offers'],
  [-23.4, 0.4, 3.2, 5.4, 8, -0.42, 0x2f7f74, 'follows', 'follows'],
  [-17.8, -14.8, 2.4, 4.0, 6, 0.55, 0xb9452f, 'bench', 'mentions'],
  [-5.8, -23.4, 3.4, 5.9, 8, 0.4, 0xd98a2b, 'table', 'hashtags'],
  [7.8, -22.4, 2.6, 4.4, 6, -0.5, 0x2f7f74, 'bench', 'sign-in'],
  [19.0, -14.2, 3.0, 5.0, 7, 0.45, 0xb9452f, 'table', 'moderation'],
  [24.0, -1.0, 2.4, 4.1, 6, -0.5, 0xd98a2b, 'bench', 'sessions'],
  [19.6, 12.6, 3.3, 5.5, 8, 0.42, 0x2f7f74, 'feed', 'feed'],
];
export const plan = {
  clear: [[0, 0, 31, 5]],
  ground: PV.map(([x, z, R]) => {
    const r = Math.hypot(x, z);
    const k = (17.2 + r - R) / 2 / r;
    return { x: x * k, z: z * k, w: 1.5, h: r - R - 16.4, a: Math.atan2(x, z), r: 0, kind: 'cobble', soft: 0.5 };
  }).concat(PV.map(([x, z, R]) => ({ x, z, r: R * 1.06, kind: 'cobble', soft: 0.3 }))),
};

const DECK = 0.36;
const PVC = PV.map(([x, z, R]) => new THREE.Vector3(x, z, R));
/** Canopy: v = 0 at the crown, 1 at the eave; a = angle; k = 0 on a rib … 1 half way between two. */
function canopy(R, H, n, tw) {
  const y0 = DECK + H * 0.6;
  return (a, v, k, o) => {
    const w = v * (1 - 0.13 * k * k * v);
    const r = R * (0.1 + 1.22 * Math.pow(w, 0.92)) * (1 - 0.055 * k * v);
    const y =
      y0 +
      (H - y0 + DECK) * Math.pow(1 - w, 1.75) -
      R * 0.085 * k * (2 - k) * Math.sin(Math.min(1, v * 1.1) * 2.6) * 0.9 +
      R * 0.05 * w * w * w;
    const t = a + tw * Math.pow(1 - v, 1.4);
    o[0] = Math.cos(t) * r;
    o[1] = y;
    o[2] = Math.sin(t) * r;
    return o;
  };
}
function canvasGeo(R, H, n, tw) {
  const f = canopy(R, H, n, tw);
  const NU = n * 8;
  const NVV = 14;
  const P = [];
  const I = [];
  const o = [0, 0, 0];
  for (let j = 0; j <= NVV; j++)
    for (let i = 0; i <= NU; i++) {
      const q = (i % 8) / 8;
      const k = 1 - Math.abs(2 * q - 1);
      f((i / NU) * Math.PI * 2, 0.02 + (0.98 * j) / NVV, k, o);
      P.push(...o);
    }
  for (let j = 0; j < NVV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i;
      const b = a + NU + 1;
      I.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const nn = g.attributes.normal;
  for (let j = 0; j <= NVV; j++) {
    const a = j * (NU + 1);
    const b = a + NU;
    const x = nn.getX(a) + nn.getX(b);
    const y = nn.getY(a) + nn.getY(b);
    const z = nn.getZ(a) + nn.getZ(b);
    const l = Math.hypot(x, y, z);
    nn.setXYZ(a, x / l, y / l, z / l);
    nn.setXYZ(b, x / l, y / l, z / l);
  }
  g.userData = { row: NU + 1, rows: NVV };
  return g;
}
/** Canvas: rough cloth that lets the sun and the lantern inside shine through. */
const canvasMat = (uWk) =>
  std(
    { vertexColors: true, roughness: 0.92, side: THREE.DoubleSide },
    {
      key: 'sail',
      uniforms: { uGlow: U.uGlow, uPv: { value: PVC }, uWk },
      vert: [
        [
          '#include <common>',
          /* glsl */ `
            #include <common>
            uniform float uTime, uWk[8];
            uniform vec3 uPv[8];
            varying vec3 vSp;
            varying float vWk;
          `,
        ],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            #include <begin_vertex>
            vSp = position;
            vWk = 0.;
            for ( int i = 0; i < 8; i ++ ) {
              float d_ = distance( position.xz, uPv[ i ].xy ) / uPv[ i ].z;
              if ( d_ < 1.5 ) vWk = uWk[ i ] * ( 1.25 - .75 * d_ );
            }
            {
              float w_ = smoothstep( 2.6, 2.0, abs( position.y - 1.4 ) ) ;
              transformed.y += ( sin( uTime * 1.9 + position.x * 1.7 + position.z * 1.1 ) + .5
                  * sin( uTime * 3.3 + position.x * 2.9 - position.z * 2.2 ) ) * .018;
            }
          `,
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying vec3 vSp; varying float vWk;',
        ],
        [
          '#include <map_fragment>',
          /* glsl */ `
            {
              float w_ = texture2D( uNoise, vSp.xz * 1.9 + vSp.y * .7 ).g, s_ = texture2D( uNoise, vSp.xz * .13 ).r;
              diffuseColor.rgb *= ( .84 + .14 * w_ + .10 * s_ ) * ( 1. - vec3( .10, .42, .72 ) * min( vWk, 1. ) );
            }
          `,
        ],
        [
          '#include <emissivemap_fragment>',
          /* glsl */ `
            {
              vec3 nW_ = inverseTransformDirection( normal, viewMatrix );
              float b_ = clamp( dot( -nW_, uSunDir ) * .8 + .28, 0., 1. );
              totalEmissiveRadiance += diffuseColor.rgb * vec3( 1., .90, .72 )
                  * ( uSunCol * b_ * .21 * sunShadow( vWPos + uSunDir * 7., uSunDir ) + skyIrradiance( -nW_ ) * .055 )
                  + diffuseColor.rgb * vec3( 1., .55, .22 ) * uGlow * ( .02 + .30 * uNight ) + diffuseColor.rgb
                  * vec3( 1., .47, .13 ) * uGlow * 1.5 * vWk;
            }
          `,
        ],
      ],
    },
  );

/** Signs: painted letters that light up when their service wakes. */
const signMat = (uWk) =>
  std(
    { vertexColors: true, roughness: 0.6 },
    {
      key: 'sign',
      uniforms: { uGlow: U.uGlow, uPv: { value: PVC }, uWk },
      vert: [
        ['#include <common>', '#include <common>\nuniform float uWk[8]; uniform vec3 uPv[8]; varying float vWk;'],
        [
          '#include <begin_vertex>',
          /* glsl */ `
            #include <begin_vertex>
            vWk = 0.;
            for ( int i = 0; i < 8; i ++ ) if ( distance( position.xz, uPv[ i ].xy ) < uPv[ i ].z * 1.5 ) vWk =
                uWk[ i ];
          `,
        ],
      ],
      frag: [
        [
          '#include <clipping_planes_pars_fragment>',
          '#include <clipping_planes_pars_fragment>\nuniform float uGlow; varying float vWk;',
        ],
        [
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance += diffuseColor.rgb * uGlow * ( .30 + 1.15 * vWk );',
        ],
      ],
    },
  );

export function build(W, g) {
  const kit = W.kit;
  const wy = -g.position.y;
  const R0 = rand(717);
  const b = new Builder(kit);
  const tone = (k = 0.2, m = 1) => {
    const v = m * (1 - k / 2 + R0() * k);
    const w = R0() * 0.06;
    return [v * (1 + w), v * (0.93 + w * 0.4), v * 0.82];
  };
  const BR = 0xb98a3e;
  const BRd = 0x8d6a30;
  const o = [0, 0, 0];
  const node = [];
  const uWk = { value: new Float32Array(8) };
  // ================================================================ pavilions
  for (const [px, pz, R, H, n, tw, hem, kind, name] of PV) {
    const y0 = W.ground(px, pz);
    const yaw = Math.atan2(-px, -pz);
    const f = canopy(R, H, n, tw);
    b.push(px, y0, pz, yaw); // its own +z looks at the centre
    // deck: boards cut to a circle, a bent rim, stone feet, a step
    const Rd = R * 1.08;
    for (let i = 0, m = Math.floor((2 * Rd) / 0.34); i < m; i++) {
      const x = ((i + 0.5) / m) * 2 * Rd - Rd;
      const l = 2 * Math.sqrt(Rd * Rd - x * x) - 0.04;
      if (l > 0.3)
        b.add(
          'planks',
          rbox((2 * Rd) / m - 0.014, 0.05, l, 0.01, 1),
          [x, DECK - 0.027 + (R0() - 0.5) * 0.006, 0],
          tone(0.24, 1.35),
        );
    }
    b.add(
      'planks',
      turn(
        [
          [Rd - 0.07, DECK - 0.24],
          [Rd + 0.035, DECK - 0.24],
          [Rd + 0.045, DECK - 0.02],
          [Rd + 0.02, DECK + 0.004],
          [Rd - 0.05, DECK + 0.004],
        ],
        44,
        { crease: 40 },
      ),
      [0, 0, 0],
      tone(0.05, 1.25),
    );
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.2832;
      b.add(
        'stone',
        turn(
          [
            [0, -0.5],
            [0.24, -0.5],
            [0.22, 0.1],
            [0.18, DECK - 0.22],
            [0, DECK - 0.22],
          ],
          8,
        ),
        [Math.cos(a) * (Rd - 0.2), 0, Math.sin(a) * (Rd - 0.2)],
        0xd9d3c6,
      );
    }
    b.box('stone', 1.35, 0.5, 0.42, [0, -0.08, Rd + 0.22], [0.98, 0.95, 0.9], 0.035, 2);
    b.push(0, 0, 0, -(Math.PI / 2 + Math.PI / n)); // turned so that the way in lies between two posts
    // ribs: each post grows out of the deck and bends into the roof as one piece; a strut carries the eave
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const pt = [
        [ca * R * 0.98, DECK, sa * R * 0.98],
        [ca * R * 1.005, DECK + H * 0.22, sa * R * 1.005],
        [ca * R * 0.985, DECK + H * 0.45, sa * R * 0.985],
      ];
      for (const v of [0.66, 0.55, 0.44, 0.34, 0.25, 0.17, 0.1, 0.04]) {
        f(a, v, 0, o);
        pt.push([o[0], o[1] - 0.11, o[2]]);
      }
      b.add('planks', tube(pt, 0.046, 18, 5), [0, 0, 0], tone(0.1, 1.9));
      f(a, 0.965, 0, o);
      b.add(
        'planks',
        tube(
          [
            [ca * R * 1.003, DECK + H * 0.27, sa * R * 1.003],
            [ca * R * 1.07, DECK + H * 0.42, sa * R * 1.07],
            [o[0], o[1] - 0.05, o[2]],
          ],
          0.03,
          7,
          5,
        ),
        [0, 0, 0],
        tone(0.1, 1.9),
      );
      b.add(
        'metal',
        turn(
          [
            [0.085, 0],
            [0.085, 0.03],
            [0.062, 0.05],
            [0.046, 0.17],
          ],
          7,
        ),
        [ca * R * 0.98, DECK, sa * R * 0.98],
        BRd,
      );
      b.add('metal', ball(0.045, 6, 5), [o[0], o[1] - 0.01, o[2]], BR);
    }
    // canvas with a coloured hem
    const cg = canvasGeo(R, H, n, tw);
    const row = cg.userData.row;
    const rows = cg.userData.rows;
    const h0 = lin(hem);
    const iv = [0.92, 0.88, 0.8];
    b.add('sail', cg, [0, 0, 0], (x, y, z, i) => {
      const j = (i / row) | 0;
      return j >= rows - 1 ? h0 : iv;
    });
    {
      const pt = [];
      const m = n * 8;
      for (let i = 0; i <= m; i++) {
        const q = (i % 8) / 8;
        f((i / m) * 6.2832, 1, 1 - Math.abs(2 * q - 1), o);
        pt.push([o[0], o[1], o[2]]);
      }
      b.add(
        'matte',
        tube(pt, 0.019, m, 4),
        [0, 0, 0],
        h0.map((v) => v * 0.7),
      );
    }
    b.pop();
    // crown: brass ring, cap, mast with the glass node the cables are tied to, and a lamp hanging inside
    const yc = DECK + H;
    b.add(
      'metal',
      turn(
        [
          [R * 0.1, -0.12],
          [R * 0.15, -0.1],
          [R * 0.155, 0.0],
          [R * 0.11, 0.05],
          [0.06, 0.16],
          [0.03, 0.34],
        ],
        20,
      ),
      [0, yc, 0],
      BR,
    );
    b.add('metal', cyl(0.03, 0.02, 1.05, 10, 0.004), [0, yc + 0.2, 0], BR);
    b.add('metal', torus(0.17, 0.016, 16, 5), [0, yc + 1.38, 0], BR);
    b.add('metal', torus(0.17, 0.016, 16, 5), [0, yc + 1.38, 0, Math.PI / 2], BR);
    b.add('node', ball(0.115, 10, 8), [0, yc + 1.38, 0], [1, 0.62, 0.26]);
    b.add('metal', cyl(0.007, 0.007, H * 0.26, 5, 0.001), [0, yc - H * 0.26 - 0.05, 0], BRd);
    {
      const ly = yc - H * 0.26 - 0.45;
      b.add(
        'lan',
        turn(
          spline(
            [
              [0.05, 0],
              [0.17, 0.05],
              [0.21, 0.18],
              [0.16, 0.32],
              [0.05, 0.38],
            ],
            3,
          ),
          14,
        ),
        [0, ly, 0],
        [1, 0.62, 0.26],
      );
      for (const [r, y] of [
        [0.055, -0.02],
        [0.215, 0.16],
        [0.055, 0.38],
      ])
        b.add('metal', torus(r, 0.01, 13, 4).rotateX(Math.PI / 2), [0, ly + y, 0], BRd);
      const q = V(0, ly + 0.2, 0).applyAxisAngle(V(0, 1, 0), yaw);
      W.lamp(px, y0 + 2.4, pz, R * 2.7, 0.75);
      W.halo(px + q.x, y0 + q.y, pz + q.z, 1.5, [1, 0.6, 0.25], 0.06);
    }
    inside(b, kind, R, tone, BR, BRd, name, n, H);
    b.pop();
    node.push([px, y0 + DECK + H + 1.38, pz]);
    W.solid(px, pz, R * 1.15);
  }
  // ======================== the hub on the island: three brass strands wound around each other, carrying a caged light
  const HY = 8.2;
  b.add(
    'stone',
    turn(
      [
        [0, -0.3],
        [2.5, -0.3],
        [2.5, 0.14],
        [2.44, 0.18],
        [1.95, 0.18],
        [1.95, 0.36],
        [1.89, 0.4],
        [1.4, 0.4],
        [1.4, 0.6],
        [1.32, 0.66],
        [0, 0.66],
      ],
      56,
    ),
    [0, 0, 0],
    [1.0, 0.97, 0.92],
  );
  b.add(
    'metal',
    turn(
      spline(
        [
          [0.95, 0],
          [0.9, 0.1],
          [0.55, 0.22],
          [0.4, 0.42],
        ],
        4,
      ),
      36,
    ),
    [0, 0.66, 0],
    BRd,
  );
  for (let s = 0; s < 3; s++) {
    const pt = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const a = s * 2.0944 + t * 5.2;
      const r = lerp(0.42, 0.075, smooth(0, 0.55, t)) + 0.5 * Math.pow(smooth(0.62, 1, t), 1.6);
      pt.push([Math.cos(a) * r, 0.9 + t * (HY - 1.35), Math.sin(a) * r]);
    }
    b.add('metal', tube(pt, 0.062, 48, 8), [0, 0, 0], BR);
  }
  for (const y of [3.6, 5.0]) b.add('metal', torus(0.165, 0.035, 24, 7).rotateX(Math.PI / 2), [0, y, 0], BRd);
  for (let i = 0; i < 4; i++) b.add('metal', torus(0.62, 0.024, 36, 5), [0, HY, 0, (i * Math.PI) / 4], BR);
  b.add('metal', torus(0.625, 0.04, 44, 8).rotateX(Math.PI / 2), [0, HY, 0], BR);
  b.add('core', ball(0.3, 18, 12), [0, HY, 0], [1, 0.66, 0.3]);
  b.add(
    'metal',
    turn(
      spline(
        [
          [0.1, 0],
          [0.12, 0.08],
          [0.05, 0.2],
          [0.03, 0.5],
          [0.001, 0.8],
        ],
        4,
      ),
      14,
    ),
    [0, HY + 0.6, 0],
    BR,
  );
  W.solid(0, 0, 2.5);
  W.lamp(0, 5, 0, 16, 0.6);
  // name wall on the island, facing the road
  {
    b.push(0, 0, 6.6);
    const wall = (x, y, z, r, c, ww, h, d) => b.add('stone', rbox(ww, h, d, r, 2), [x, y, z], c);
    wall(0, 0.36, 0, 0.05, [1.0, 0.96, 0.9], 7.4, 1.32, 0.52);
    wall(0, 1.06, 0, 0.045, [1.22, 1.16, 1.06], 7.6, 0.13, 0.66);
    for (const s of [-1, 1]) {
      b.add('stone', rbox(0.72, 1.62, 0.72, 0.05, 2), [s * 3.95, 0.46, 0], [1.05, 1.0, 0.94]);
      b.add(
        'metal',
        turn(
          spline(
            [
              [0.2, 0],
              [0.24, 0.05],
              [0.13, 0.12],
              [0.2, 0.24],
            ],
            4,
          ),
          18,
        ),
        [s * 3.95, 1.27, 0],
        BRd,
      );
      b.add('lan', ball(0.19, 16, 12), [s * 3.95, 1.62, 0], [1, 0.62, 0.26]);
      W.halo(s * 3.95, 1.62, 6.6, 0.9, [1, 0.6, 0.25], 0.05);
    }
    b.add(
      'name',
      letters('Sponsor Connect', 0.6, 0.06, { weight: 800, bevel: 0.012, res: 100 }),
      [0, 0.3, 0.285],
      [1, 0.8, 0.48],
    );
    b.pop();
    W.wall(-3.9, 6.6, 3.9, 6.6, 0.5);
  }
  // posts on the verge that carry the ring of cables between neighbours
  const post = [];
  const order = PV.map((_, i) => i);
  for (let i = 0; i < 8; i++) {
    if (i === 7) continue;
    const p = PV[i];
    const q = PV[i + 1];
    const a0 = Math.atan2(p[1], p[0]);
    const a1 = Math.atan2(q[1], q[0]);
    let d = a1 - a0;
    if (d > Math.PI) d -= 6.2832;
    if (d < -Math.PI) d += 6.2832;
    const a = a0 + d / 2;
    const r = 21.5;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const y = W.ground(x, z);
    const h = 3.7;
    b.add(
      'stone',
      turn(
        [
          [0, -0.4],
          [0.27, -0.4],
          [0.27, 0.14],
          [0.23, 0.19],
          [0, 0.19],
        ],
        16,
      ),
      [x, y, z],
      0xd9d3c6,
    );
    b.add(
      'metal',
      turn(
        [
          [0.11, 0],
          [0.11, 0.05],
          [0.055, 0.16],
          [0.045, 1.2],
          [0.06, 1.23],
          [0.045, 1.27],
          [0.03, h - 0.16],
          [0.055, h - 0.12],
          [0.055, h - 0.06],
          [0.02, h],
        ],
        12,
      ),
      [x, y + 0.18, z],
      BR,
    );
    b.add('node', ball(0.085, 12, 8), [x, y + h + 0.24, z], [1, 0.62, 0.26]);
    post.push([x, y + h + 0.24, z]);
    W.solid(x, z, 0.3);
  }
  const M = {
    sail: canvasMat(uWk),
    sign: signMat(uWk),
    lan: kit.glow(1.6),
    node: kit.glow(1.2),
    core: kit.glow(2),
    name: kit.glow(0.85),
  };
  b.build(g, { from: 0, to: 2, mats: M });

  // ================================================================ cables
  const links = [];
  const hub = [0, HY, 0];
  const add = (a, c, sag) => links.push({ a, c, sag, L: Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) });
  node.forEach((q) => {
    const d = Math.hypot(q[0], q[2]);
    add([(q[0] / d) * 0.64, HY, (q[2] / d) * 0.64], q, 1.1);
  });
  for (let i = 0; i < 7; i++) {
    add(node[i], post[i], 0.45);
    add(post[i], node[i + 1], 0.45);
  }
  add(node[0], node[2], 1.3);
  add(node[2], node[4], 1.4);
  add(node[4], node[6], 1.4);
  add(node[1], node[3], 1.5);
  add(node[5], node[7], 1.4);
  add(node[0], node[7], 1.7); // the last one hangs across the way in
  const at = (l, t, q) => {
    q[0] = lerp(l.a[0], l.c[0], t);
    q[1] = lerp(l.a[1], l.c[1], t) - l.sag * 4 * t * (1 - t);
    q[2] = lerp(l.a[2], l.c[2], t);
    return q;
  };
  const uWave = { value: -10 };
  const uDeal = { value: -20 };
  {
    const P = [];
    const N = [];
    const T = [];
    const I = [];
    const S = 26;
    const q = [0, 0, 0];
    const q2 = [0, 0, 0];
    links.forEach((l, k) => {
      for (let i = 0; i <= S; i++) {
        at(l, i / S, q);
        at(l, i / S + 0.01, q2);
        const d = V(q2[0] - q[0], q2[1] - q[1], q2[2] - q[2]).normalize();
        const u = V(0, 1, 0).cross(d).normalize();
        const v = d.clone().cross(u);
        const o0 = P.length / 3;
        for (let j = 0; j < 5; j++) {
          const a = (j / 5) * 6.2832;
          P.push(...q);
          N.push(
            u.x * Math.cos(a) + v.x * Math.sin(a),
            u.y * Math.cos(a) + v.y * Math.sin(a),
            u.z * Math.cos(a) + v.z * Math.sin(a),
          );
          T.push((i / S) * l.L, k * 0.37, Math.hypot(q[0], q[2]));
          if (i < S)
            I.push(o0 + j, o0 + ((j + 1) % 5), o0 + j + 5, o0 + ((j + 1) % 5), o0 + ((j + 1) % 5) + 5, o0 + j + 5);
        }
      }
    });
    const q3 = new THREE.BufferGeometry();
    q3.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    q3.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    q3.setAttribute('aT', new THREE.Float32BufferAttribute(T, 3));
    q3.setIndex(I);
    const m = new THREE.Mesh(
      q3,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { ...U, uGlow: U.uGlow, uWave, uDeal },
        vertexShader:
          COMMON +
          /* glsl */ `
            attribute vec3 aT;
            varying vec3 vT, vN, vWPos;
            varying float vF;
            uniform float uWave, uDeal;
            void main() {
              vec4 w = modelMatrix * vec4( position, 1. );
              vec3 n = mat3( modelMatrix ) * normal;
              float d = length( w.xyz - cameraPosition ), r = max( .017, d * .00062 )
                  * ( 1. + 1.1 * exp( -abs( aT.z - uWave + 1.5 ) * .55 ) + 2.2 * exp( -abs( aT.z - uDeal ) * .45 ) );
              vF = .017 / r;
              w.xyz += n * r;
              vWPos = w.xyz;
              vN = n;
              vT = aT;
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `, // never thinner than a pixel, only fainter
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec3 vT, vN, vWPos;
            varying float vF;
            uniform float uGlow, uWave, uDeal;
            void main() {
              vec3 v = normalize( cameraPosition - vWPos ), n = normalize( vN );
              vec3 br = vec3( .72, .46, .17 ), c = br * ( skyReflect( reflect( -v, n ), .35 ) * .8 + uSunCol
                  * pow( max( dot( n, normalize( v + uSunDir ) ), 0. ), 24. ) * .5 );
              float on = smoothstep( uWave, uWave - 5., vT.z ), front = exp( -abs( vT.z - uWave + 1.5 ) * .55 ),
                  run = pow( .5 + .5 * sin( vT.x * .9 - uTime * 2.4 + vT.y * 17. ), 6. );
              c += vec3( 1., .52, .16 ) * uGlow * ( on * ( .30 + .55 * run + .25 * uNight ) + front * 2.2 )
                  + vec3( .10, 1., .30 ) * uGlow * 3.2 * exp( -abs( vT.z - uDeal ) * .45 );
              gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
            }
          `,
      }),
    );
    m.layers.enable(REFLECT_LAYER);
    m.frustumCulled = false;
    g.add(m);
  }

  // ========= parcels of light: two set out from the ends of a cable, meet, haggle, agree (amber turns green) and go on
  const NP = links.length * 2;
  const tmp = new THREE.Matrix4();
  const tq = new THREE.Quaternion();
  const tp = V();
  const ts = V(1, 1, 1);
  const q = [0, 0, 0];
  const col = new THREE.Color();
  const parcel = (() => {
    const B2 = new Builder(kit);
    const pg = rbox(0.36, 0.25, 0.25, 0.03, 1);
    pg.translate(0, -0.27, 0);
    return pg;
  })();
  const pM = kit.glow(1.5);
  const parcels = instances(
    kit,
    parcel,
    pM,
    Array.from({ length: NP }, () => new THREE.Matrix4()),
    Array.from({ length: NP }, () => AMBER),
    { shadow: false, reflect: true },
  );
  g.add(parcels);
  // brass hanger and ribbon around each parcel
  const hang = (() => {
    const j = [
      cyl(0.008, 0.008, 0.16, 5, 0.001).translate(0, -0.15, 0),
      torus(0.03, 0.012, 7, 4),
      new THREE.BoxGeometry(0.045, 0.262, 0.262).translate(0, -0.27, 0),
      new THREE.BoxGeometry(0.372, 0.262, 0.045).translate(0, -0.27, 0),
    ].map((e) => {
      const h = e.index ? e.toNonIndexed() : e;
      h.deleteAttribute('uv');
      return h;
    });
    const n = j.reduce((s, e) => s + e.attributes.position.count, 0);
    const P = new Float32Array(n * 3);
    const N = new Float32Array(n * 3);
    let k = 0;
    for (const e of j) {
      P.set(e.attributes.position.array, k);
      N.set(e.attributes.normal.array, k);
      k += e.attributes.position.array.length;
    }
    const h = new THREE.BufferGeometry();
    h.setAttribute('position', new THREE.BufferAttribute(P, 3));
    h.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    return h;
  })();
  const hangers = instances(
    kit,
    hang,
    'metal',
    Array.from({ length: NP }, () => new THREE.Matrix4()),
    Array.from({ length: NP }, () => lin(BR)),
    { shadow: false },
  );
  hangers.instanceMatrix = parcels.instanceMatrix;
  g.add(hangers);
  const NG = NP + 17;
  const gp = new THREE.InstancedBufferAttribute(new Float32Array(NG * 4), 4);
  const gc = new THREE.InstancedBufferAttribute(new Float32Array(NG * 4), 4);
  gp.setUsage(THREE.DynamicDrawUsage);
  gc.setUsage(THREE.DynamicDrawUsage);
  {
    const h = new THREE.InstancedBufferGeometry();
    h.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    h.setIndex([0, 1, 2, 0, 2, 3]);
    h.setAttribute('iP', gp);
    h.setAttribute('iC', gc);
    h.instanceCount = NG;
    const m = new THREE.Mesh(
      h,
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
            attribute vec4 iP, iC;
            varying vec2 vU;
            varying vec4 vC;
            varying vec3 vWPos;
            void main() {
              vU = position.xy;
              vC = iC;
              vec4 w = modelMatrix * vec4( iP.xyz, 1. );
              vWPos = w.xyz;
              vec4 v = viewMatrix * w;
              v.xy += position.xy * iP.w;
              v.z += .3;
              gl_Position = projectionMatrix * v;
            }
          `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec2 vU;
            varying vec4 vC;
            varying vec3 vWPos;
            uniform float uGlow;
            void main() {
              float r = length( vU ), a = pow( max( 0., 1. - r ), 2.6 ) * .55 + .5 * exp( -r * r * 26. );
              vec3 c = vC.rgb * uGlow * a * vC.a * smoothstep( 1., .8, r );
              vec3 f0 = applyFog( vec3( 0. ), vWPos );
              gl_FragColor = vec4( c * max( applyFog( vec3( 1. ), vWPos ) - f0, 0. ), 1. );
            }
          `,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 40;
    m.layers.enable(REFLECT_LAYER);
    g.add(m);
  }
  const SZ = 1.6;
  const st = links.map((l, i) => ({ t: -R0() * 9, dur: 4 + l.L * 0.13, early: i % 3 === 0 }));
  const wake = new Float32Array(8).fill(-1);
  const last = links.length - 1;
  let all = false;
  let deal = 0;
  let agreed = 0;
  // light around the masts, in the pavilions and on the hub: dark until a service wakes, green while the wave of an
  // agreed offer passes
  const flare = (j, x, y, z, r, g2, a) => {
    gp.array[j * 4] = x;
    gp.array[j * 4 + 1] = y;
    gp.array[j * 4 + 2] = z;
    gp.array[j * 4 + 3] = r;
    gc.array[j * 4] = lerp(AMBER[0], GREEN[0], g2);
    gc.array[j * 4 + 1] = lerp(AMBER[1], GREEN[1], g2);
    gc.array[j * 4 + 2] = lerp(AMBER[2], GREEN[2], g2);
    gc.array[j * 4 + 3] = a;
  };
  function glows() {
    for (let i = 0; i < 8; i++) {
      const p = node[i];
      const w = wake[i];
      const on = smooth(0, 0.5, w);
      const pop = w < 0 ? 0 : Math.exp(-w * 1.8) * on * 1.6;
      const near = Math.exp(-Math.abs(Math.hypot(p[0], p[2]) - uDeal.value) * 0.3);
      uWk.value[i] = on * 0.8 + pop + near * 0.8;
      flare(NP + i, p[0], p[1], p[2], 1.1 + pop * 2.0 + near * 1.8, near, on * 0.45 + pop * 1.2 + near);
      flare(NP + 8 + i, p[0], p[1] - 1.38 - PV[i][3] * 0.26 - 0.25, p[2], 1.3 + pop, 0, on * 0.4 + pop * 0.5);
    }
    flare(NP + 16, 0, HY, 0, 1.8 + deal * 5, agreed, (all ? 0.55 : 0.3) + deal * 1.3);
  }
  function trade(dt) {
    for (let i = 0; i < links.length; i++) {
      const l = links[i];
      const s = st[i];
      s.t += dt;
      if (s.t > s.dur * 1.7 + 1.5) {
        s.t = -1 - Math.random() * 4;
        s.dur = 4 + l.L * 0.13;
      }
      if (all && i < 8 && s.t > s.dur * 1.6 && s.t - dt <= s.dur * 1.6) {
        deal = Math.max(deal, 0.45);
      }
      const run = s.t > 0 && (all || s.early);
      const u = s.t / s.dur;
      const meet = 0.5 - 0.42 / l.L;
      for (let k = 0; k < 2; k++) {
        let p;
        let ok = 0;
        let fl = 0;
        if (u < 0.55) {
          p = smooth(0, 0.55, u) * (meet - 0.05);
        } else if (u < 1) {
          const h = (u - 0.55) / 0.45;
          p = meet - 0.05 * (0.5 + 0.5 * Math.cos(h * 18.85)) * (1 - h * 0.6);
        } else {
          const h = (u - 1) / 0.7;
          ok = 1;
          fl = Math.exp(-h * 7);
          p = meet + smooth(0.1, 1, h) * (1 - meet);
        }
        const t = clamp(k ? 1 - p : p);
        const vis = run ? smooth(0, 0.05, u) * smooth(1.7, 1.64, u) : 0;
        at(l, t, q);
        const sw = Math.sin(U.uTime.value * 2.1 + i + k * 2) * 0.1;
        tp.set(q[0], q[1], q[2]);
        tq.setFromAxisAngle((V.Y ||= new THREE.Vector3(0, 1, 0)), Math.atan2(-(l.c[2] - l.a[2]), l.c[0] - l.a[0]));
        _e.setFromAxisAngle(_x, sw);
        tq.multiply(_e);
        ts.setScalar(Math.max(0.0001, vis * SZ * (1 + fl * 0.35)));
        tmp.compose(tp, tq, ts);
        const j = i * 2 + k;
        parcels.setMatrixAt(j, tmp);
        col.setRGB(
          lerp(AMBER[0], GREEN[0], ok) + fl * 0.8,
          lerp(AMBER[1], GREEN[1], ok) + fl * 0.8,
          lerp(AMBER[2], GREEN[2], ok) + fl * 0.5,
        );
        parcels.setColorAt(j, col);
        gp.array[j * 4] = q[0];
        gp.array[j * 4 + 1] = q[1] - 0.27 * SZ;
        gp.array[j * 4 + 2] = q[2];
        gp.array[j * 4 + 3] = 1.35 + fl * 2.4;
        gc.array[j * 4] = col.r;
        gc.array[j * 4 + 1] = col.g;
        gc.array[j * 4 + 2] = col.b;
        gc.array[j * 4 + 3] = vis * (0.42 + 0.5 * U.uNight.value + fl);
      }
    }
    glows();
    parcels.instanceMatrix.needsUpdate = parcels.instanceColor.needsUpdate = gp.needsUpdate = gc.needsUpdate = true;
  }

  // ======================================= paper lanterns on the water; many of them rise when the network comes alive
  const uRise = { value: 0 };
  const LN = [];
  const place = rand(31);
  for (let i = 0; i < 900 && LN.length < 56; i++) {
    const a = place() * 6.2832;
    const r = 27 + Math.pow(place(), 1.3) * 21;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (
      W.ground(x, z) > wy - 0.35 ||
      (Math.abs(x + 2) < 6 && z > 14) ||
      Math.hypot(x + 31, z - 43) < 9 ||
      LN.some((p) => Math.hypot(p[0] - x, p[1] - z) < 2.3)
    )
      continue;
    LN.push([x, z, place(), place() < 0.62 ? 3.5 + place() * 15 : 0]);
  }
  {
    const pr = turn(
      [
        [0.001, 0.005],
        [0.22, 0],
        [0.31, 0.1],
        [0.355, 0.25],
        [0.36, 0.4],
        [0.325, 0.54],
        [0.24, 0.66],
        [0.13, 0.72],
        [0.001, 0.735],
      ],
      15,
      { crease: 70 },
    );
    const h = new THREE.InstancedBufferGeometry();
    h.index = pr.index;
    h.setAttribute('position', pr.attributes.position);
    h.setAttribute('normal', pr.attributes.normal);
    h.setAttribute('iL', new THREE.InstancedBufferAttribute(new Float32Array(LN.flat()), 4));
    h.instanceCount = LN.length;
    const m = new THREE.Mesh(
      h,
      new THREE.ShaderMaterial({
        uniforms: { ...U, uGlow: U.uGlow, uRise, uWy: { value: wy } },
        vertexShader:
          COMMON +
          /* glsl */ `
            attribute vec4 iL;
            varying vec3 vP, vN, vWPos;
            varying float vS;
            uniform float uRise, uWy;
            void main() {
              float s = iL.z, k = iL.w > 0. ? smoothstep( s * .45, s * .45 + .55, uRise ) : 0., t = uTime;
              vec3 p = position * ( 1.35 + .6 * fract( s * 7.3 ) );
              float ti = sin( t * .8 + s * 40. ) * .07;
              p.xy = mat2( cos( ti ), sin( ti ), -sin( ti ), cos( ti ) ) * p.xy;
              vec3 o = vec3( iL.x, uWy + .01 + sin( t * 1.1 + s * 30. ) * .025 * ( 1. - k ), iL.y );
              o.y += k * ( iL.w + sin( t * .33 + s * 50. ) * .7 );
              o.xz += k * vec2( sin( t * .11 + s * 20. ), cos( t * .09 + s * 33. ) ) * 1.6 - k * normalize( iL.xy )
                  * iL.w * .25;
              vP = position;
              vS = s;
              vec4 w = modelMatrix * vec4( p + o, 1. );
              vWPos = w.xyz;
              vN = mat3( modelMatrix ) * normal;
              gl_Position = projectionMatrix * viewMatrix * w;
            }
          `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying vec3 vP, vN, vWPos;
            varying float vS;
            uniform float uGlow;
            void main() {
              vec3 n = normalize( vN ), v = normalize( cameraPosition - vWPos );
              float a = atan( vP.z, vP.x ), rib = smoothstep( .10, .0, abs( fract( a * 7. / 6.2831853 ) - .5 ) ),
                  hoop = smoothstep( .014, .004, abs( vP.y - .22 ) ) + smoothstep( .014, .004, abs( vP.y - .46 ) ),
                  pap = .86 + .28 * texture2D( uNoise, vP.xy * .9 + vS * 5. ).g;
              float fl = .88 + .12 * sin( uTime * 9. + vS * 60. ) * sin( uTime * 5.3 + vS * 20. );
              float hot = exp( -pow( abs( vP.y - .20 ) * 3.0, 2. ) ) * pow( max( dot( n, v ), 0. ), .8 );
              vec3 base = mix( vec3( .95, .80, .58 ), vec3( .98, .62, .36 ), step( .55, fract( vS * 13. ) ) ) * pap;
              vec3 c = base * ( ( skyIrradiance( n ) + uSunCol
                  * ( max( dot( n, uSunDir ), 0. ) + .55 * max( dot( -n, uSunDir ), 0. ) ) * cloudShadow( vWPos ) )
                  * .26 );
              c += base * mix( vec3( 1., .42, .10 ), vec3( 1., .78, .42 ), hot ) * uGlow * fl * ( .22 + 1.05 * hot )
                  * ( .72 + .5 * uNight );
              c *= 1. - .42 * max( rib * .6, hoop );
              gl_FragColor = vec4( applyFog( c, vWPos ), 1. );
            }
          `,
      }),
    );
    m.layers.enable(REFLECT_LAYER);
    m.frustumCulled = false;
    g.add(m);
  }

  // ============================================================= silk ribbons from every mast, streaming with the wind
  {
    const w = U.uWind.value;
    const wa = Math.atan2(-w.y, w.x) - g.rotation.y;
    const h = new THREE.PlaneGeometry(1, 1, 22, 1).translate(0.5, 0, 0);
    const T = [];
    const C = [];
    const pal = [lin(0xe08a24), lin(0xf2e8d2), lin(0x2f8c7e), lin(0xc24a30)];
    const up = [[0, HY + 1.05, 0], ...node.map((p) => [p[0], p[1] - 0.45, p[2]])];
    up.forEach((p, i) => {
      for (let k = 0; k < 4; k++) {
        const L = (i ? 2.0 : 3.4) + R0() * 1.5;
        T.push(
          new THREE.Matrix4().compose(
            V(p[0], p[1] - k * 0.085, p[2]),
            new THREE.Quaternion().setFromEuler(
              new THREE.Euler(0, wa + (R0() - 0.5) * 0.5, -0.05 - R0() * 0.12, 'YXZ'),
            ),
            V(L, 0.085 + R0() * 0.05, L),
          ),
        );
        C.push(pal[(i + k) % 4]);
      }
    });
    const rm = std(
      { vertexColors: true, roughness: 0.55, side: THREE.DoubleSide },
      {
        key: 'silk',
        vert: [
          ['#include <common>', '#include <common>\nuniform float uTime;'],
          [
            '#include <begin_vertex>',
            /* glsl */ `
              #include <begin_vertex>
              {
                float s_ = instanceMatrix[3].x * .7 + instanceMatrix[3].y * 9., k_ = position.x,
                    p_ = k_ * 9. - uTime * 5.4 + s_;
                transformed.z += ( sin( p_ ) * .075 + sin( p_ * .43 + s_ ) * .10 ) * k_;
                transformed.y += ( sin( p_ * .8 + 1.3 ) * .10 * k_ - k_ * k_ * .10 ) * instanceMatrix[0][0] * 8. * .5;
              }
            `.replace('instanceMatrix[0][0] * 8. * .5', '9.'),
          ],
          [
            '#include <beginnormal_vertex>',
            /* glsl */ `
              #include <beginnormal_vertex>
              {
                float s_ = instanceMatrix[3].x * .7 + instanceMatrix[3].y * 9., p_ = position.x * 9. - uTime * 5.4 + s_;
                objectNormal = normalize( vec3( -cos( p_ ) * .7 * position.x, .2 * sin( p_ * .6 ), 1. ) );
              }
            `,
          ],
        ],
        frag: [
          [
            '#include <emissivemap_fragment>',
            /* glsl */ `
              {
                vec3 n_ = inverseTransformDirection( normal, viewMatrix );
                totalEmissiveRadiance += diffuseColor.rgb * uSunCol * max( dot( -n_, uSunDir ), 0. ) * .16;
              }
            `,
          ],
        ],
      },
    );
    const m = instances(kit, h, rm, T, C, { shadow: false, reflect: true });
    g.add(m);
  }

  // ================================================================ running
  const lamp = W.light(0, HY, 0, 17, [1, 0.62, 0.28], 0.8, { day: 0 });
  const hubW = V(0, HY, 0).applyMatrix4(g.matrixWorld);
  const snd = (n, v) => W.sound?.(n, hubW.x, hubW.y, hubW.z, v);
  let vt = -1;
  let steps = 0;
  trade(0);
  // a fir grows where the reading camera stands. The forest is planted after the stops, and clearing its spot in the
  // plan would reshuffle every tree of the valley, so it is replanted by the shore
  const replant = () => {
    const at = V(-11.9, 0, 33.1).applyMatrix4(g.matrixWorld);
    const to = V(-29, 0, 11).applyMatrix4(g.matrixWorld);
    for (const k of W.forest?.kinds || [])
      for (let i = 0, d = k.data; d && i < d.length; i += 8)
        if (Math.hypot(d[i] - at.x, d[i + 2] - at.z) < 1.5) {
          d[i] = to.x;
          d[i + 1] = W.terrain.height(to.x, to.z) - 0.1;
          d[i + 2] = to.z;
        }
  };
  let planted = false;
  // the order of events: the services wake one after another, starting with the one next to the lens; each sends an
  // offer to the hub; when the first is agreed the hub turns green
  const WAKE = 0.9;
  const STEP = 0.28;
  const DEAL = 5.3;
  const amber = new THREE.Color(1, 1, 1);
  const green = new THREE.Color(0.22, 1.55, 1.0);
  const lc = [...lamp.c];
  // ================= visitors between the pavilions; one films another with a phone on a tripod
  const [cx, cz] = [-9.95, 19.35];
  const cam = new Builder(kit);
  cam.push(cx, W.ground(cx, cz), cz, -2.38);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094;
    cam.beam('steel', [Math.sin(a) * 0.36, 0, Math.cos(a) * 0.36], [0, 1.22, 0], 0.022, 0.022, 0x202226, 0.004);
  }
  cam.box('steel', 0.03, 0.2, 0.03, [0, 1.3, 0], 0x202226, 0.004);
  cam.box('rubber', 0.08, 0.16, 0.012, [0, 1.46, 0], 0x111214, 0);
  cam.pop();
  cam.build(g, { from: 0, to: 1, reflect: false });
  folk(W, g, [
    {
      x: -11.8,
      z: 16.9,
      at: [cx, cz],
      she: 1,
      skin: 0x9a6844,
      top: 0xc23f4e,
      topDo: 'kurta',
      legs: 0xd8d2c4,
      legsDo: 'slim',
      hairDo: 'long',
      pose: 'both',
      every: 5.5,
      eyes: 0.3,
      tall: 1.65,
    },
    {
      x: -9.4,
      z: 20.1,
      at: [-11.8, 16.9],
      skin: 0x86543a,
      top: 0x33414f,
      sleeve: 0.55,
      legs: 0x4a4238,
      cap: 0x202226,
      pose: 'hips',
      nod: 0.12,
      eyes: 0.3,
    },
    {
      x: -15.0,
      z: 13.2,
      at: [-13.7, 13.3],
      skin: 0x7a4a2e,
      top: 0xd8d0bc,
      topDo: 'kurta',
      legs: 0x5a4a3a,
      beard: 0.013,
      pose: 'talk',
      tall: 1.76,
    },
    {
      x: -13.95,
      z: 13.75,
      at: [-15.0, 12.9],
      she: 1,
      skin: 0xa06d47,
      top: 0x35322e,
      topDo: 'blouse',
      sleeve: 0.5,
      legs: 0x7a3f6a,
      legsDo: 'sari',
      trim: 0xc9a04a,
      hairDo: 'bun',
      pose: 'both',
      tall: 1.61,
    },
    {
      x: -19.4,
      z: 3.1,
      at: [-19.2, 1.6],
      skin: 0x9a6844,
      top: 0x3a6a86,
      legs: 0x35322e,
      pose: 'folded',
      topDo: 'jacket',
    },
    {
      x: -19.0,
      z: 1.5,
      at: [-19.6, 3.1],
      skin: 0x86543a,
      top: 0xb5762e,
      sleeve: 0.55,
      legs: 0x2a3242,
      pose: 'talk',
      hairDo: 'curly',
      pack: 0x3a4a52,
    },
  ]);
  return {
    range: 260,
    visit(W2, instant) {
      all = true;
      if (instant) {
        vt = -1;
        uWave.value = 60;
        uDeal.value = 90;
        uRise.value = 1;
        agreed = 1;
        wake.fill(9);
        for (const s of st) if (s.t < 0) s.t = -s.t * 0.7;
      } else {
        vt = 0;
        steps = 0;
        uWave.value = 0;
        uDeal.value = -20;
        uRise.value = 0;
        agreed = 0;
        wake.fill(-1);
        st.forEach((s, i) => {
          s.dur = i < 8 ? 2.8 : i === last ? 3.6 : 4 + links[i].L * 0.13;
          s.t = -(i < 8 ? WAKE + 0.2 + i * STEP : i === last ? 3.4 : 2.4 + (i % 7) * 0.35);
        });
        snd('pulse', 0.8);
      }
    },
    tick(dt) {
      if (!planted) {
        planted = true;
        replant();
      }
      const n = U.uNight.value;
      const t = U.uTime.value;
      if (vt >= 0) {
        const v0 = vt;
        vt += dt;
        uWave.value = Math.min(60, Math.pow(vt / 3, 1.5) * 28);
        uRise.value = clamp((vt - 3) / 11);
        for (let i = 0; i < 8; i++) wake[i] = vt - WAKE - i * STEP;
        if (steps < 8 && vt > WAKE + steps * STEP) {
          snd('chime', 0.4 + steps * 0.05);
          steps++;
        }
        if (vt > DEAL) {
          if (v0 <= DEAL) {
            deal = 1;
            snd('pulse', 0.9);
          }
          agreed = smooth(0, 0.35, vt - DEAL);
          uDeal.value = (vt - DEAL) * 13;
        }
        if (vt > 15) {
          vt = -1;
          uWave.value = 60;
          uDeal.value = 90;
          uRise.value = 1;
          wake.fill(9);
        }
      }
      deal *= Math.exp(-dt * 1.3);
      trade(dt);
      const lit = uWave.value > 20 ? 1 : 0.45;
      const br = 0.9 + 0.1 * Math.sin(t * 1.6);
      const burst = vt >= 0 ? Math.exp(-vt * 1.4) * 5 : 0;
      M.lan.userData.k.value = 1.1 + 1.8 * n;
      M.node.userData.k.value = 0.8 + 1.4 * lit * br + n;
      M.core.userData.k.value = (1.4 + 1.6 * lit) * br + burst + n + deal * 5;
      M.core.color.lerpColors(amber, green, agreed);
      M.name.userData.k.value = 0.85 + 0.35 * n + deal * 0.8;
      pM.userData.k.value = 1.7;
      lamp.k = 0.7 + 0.2 * br + deal * 2.5;
      for (let i = 0; i < 3; i++) lamp.c[i] = lerp(lc[i], GREEN[i], agreed * 0.7);
    },
  };
}
const _x = new THREE.Vector3(1, 0, 0);
const _e = new THREE.Quaternion();

/** What each pavilion is used for. */
function inside(b, kind, R, tone, BR, BRd, name, n, H) {
  const y = DECK;
  const bench = (a0, a1, r) => {
    const pt = [...circle(r + 0.21, 14, 0, 0, a0, a1), ...circle(r - 0.21, 14, 0, 0, a0, a1).reverse()];
    const s = ext(pt, 0.055, 0.012, { crease: 40 });
    s.rotateX(Math.PI / 2);
    b.add('planks', s, [0, y + 0.44, 0], tone(0.1, 1.45));
    for (const t of [0.12, 0.5, 0.88]) {
      const a = lerp(a0, a1, t);
      b.box('planksV', 0.34, 0.41, 0.06, [Math.cos(a) * r, y + 0.205, Math.sin(a) * r, -a], tone(0.1, 1.3), 0.012);
    }
    for (const [t, c] of [
      [0.24, 0xd98a2b],
      [0.7, 0x2f7f74],
    ]) {
      const a = lerp(a0, a1, t);
      b.add(
        'matte',
        rbox(
          0.4,
          0.11,
          0.4,
          0.05,
          2,
          (v) => {
            const k = 1 - 0.5 * (Math.pow(Math.abs(v.x) / 0.2, 4) + Math.pow(Math.abs(v.z) / 0.2, 4)) * 0.5;
            v.y *= k;
          },
          [2, 1, 2],
        ),
        [Math.cos(a) * r, y + 0.52, Math.sin(a) * r, -a + 0.2],
        c,
      );
    }
  };
  const table = (r) => {
    b.add(
      'planks',
      turn(
        [
          [0, 0.7],
          [r - 0.02, 0.7],
          [r, 0.715],
          [r, 0.735],
          [r - 0.02, 0.75],
          [0, 0.75],
        ],
        32,
      ),
      [0, y, 0],
      tone(0.05, 1.5),
    );
    b.add(
      'metal',
      turn(
        spline(
          [
            [0.24, 0],
            [0.22, 0.03],
            [0.06, 0.09],
            [0.045, 0.4],
            [0.07, 0.62],
            [0.17, 0.7],
          ],
          4,
        ),
        16,
      ),
      [0, y, 0],
      BRd,
    );
    for (const s of [-1, 1]) {
      b.add(
        'planks',
        turn(
          [
            [0, 0.41],
            [0.18, 0.41],
            [0.195, 0.43],
            [0.18, 0.46],
            [0, 0.455],
          ],
          20,
        ),
        [s * (r + 0.42), y, 0.05],
        tone(0.1, 1.5),
      );
      for (let i = 0; i < 3; i++) {
        const a = i * 2.094 + 0.5;
        b.beam(
          'planksV',
          [s * (r + 0.42) + Math.cos(a) * 0.1, y + 0.42, 0.05 + Math.sin(a) * 0.1],
          [s * (r + 0.42) + Math.cos(a) * 0.18, y, 0.05 + Math.sin(a) * 0.18],
          0.032,
          0.032,
          tone(0.1, 1.3),
          0.01,
        );
      }
    }
  };
  // the board with the service's name: it hangs from the hem, a bays round from the way in, as large as the bay allows
  const word = (t, a = 0) => {
    const k = 0.78 * t.length + 1.1;
    const s = Math.min(0.46, (2.7 * R * Math.sin(Math.PI / n)) / k);
    const w = s * k;
    const h = s * 1.75;
    const z = R * 1.15;
    b.push(0, Math.max(y + 1.72, y + H * 0.6 - 0.06 - h), 0, (a / n) * Math.PI * 2);
    b.box('planks', w, h, 0.05, [0, h / 2, z], [0.4, 0.28, 0.18], 0.015, 2);
    for (const e of [0.03, h - 0.03]) b.add('metal', rbox(w + 0.04, 0.035, 0.07, 0.01, 1), [0, e, z], BRd);
    b.add(
      'sign',
      letters(t, s, 0.03, { weight: 700, bevel: 0.004, res: 60 }),
      [0, h / 2 - s * 0.36, z + 0.032],
      [1, 0.8, 0.48],
    );
    for (const q of [-1, 1]) b.add('metal', cyl(0.008, 0.008, 0.45, 5, 0.001), [q * w * 0.3, h, z], BRd);
    b.pop();
  };
  word(name, kind === 'offers' ? -2 : 0); // the first one shows its name to the road, the others to the hub
  const back = -Math.PI / 2;
  const env = (x, yy, z, ry, rx, c) => {
    b.push(x, yy, z, ry, rx);
    b.box('matte', 0.24, 0.006, 0.16, [0, 0, 0], 0xf3ead6, 0.002);
    b.poly(
      'matte',
      [
        [-0.12, 0.005, -0.08],
        [0, 0.009, 0.01],
        [0.12, 0.005, -0.08],
      ],
      0xe2d3b4,
    );
    b.add('gloss', cyl(0.02, 0.018, 0.006, 12, 0.002), [0, 0.008, 0.005], c);
    b.pop();
  };
  if (kind === 'bench') {
    bench(back - 0.75, back + 0.75, R * 0.72);
    b.add(
      'gloss',
      turn(
        spline(
          [
            [0.1, 0],
            [0.17, 0.1],
            [0.19, 0.26],
            [0.12, 0.42],
            [0.14, 0.5],
          ],
          4,
        ),
        18,
      ),
      [R * 0.62, y, R * 0.3],
      0x2f6f68,
    );
  }
  if (kind === 'table') {
    table(0.55);
    bench(back - 0.6, back + 0.6, R * 0.74);
    env(-0.14, y + 0.756, 0.06, 0.4, 0, 0xb9452f);
  }
  if (kind === 'offers') {
    table(0.72);
    bench(back - 0.55, back + 0.55, R * 0.76);
    env(-0.28, y + 0.756, 0.1, 0.5, 0, 0xc98a2a);
    env(0.26, y + 0.756, -0.05, -0.7, 0, 0x2f7f74);
    env(0.02, y + 0.756, 0.3, 0.1, 0, 0xb9452f);
    b.add(
      'gloss',
      turn(
        [
          [0, 0],
          [0.03, 0],
          [0.036, 0.075],
          [0.032, 0.078],
          [0.028, 0.012],
          [0, 0.01],
        ],
        14,
      ),
      [-0.05, y + 0.75, -0.26],
      0xf0e8d8,
    );
  }
  if (kind === 'feed') {
    b.push(0, y, -R * 0.42);
    for (const s of [-1, 1]) b.box('planksV', 0.09, 2.0, 0.09, [s * 1.12, 1.0, 0], tone(0.1, 1.4), 0.015);
    b.box('planks', 2.2, 1.15, 0.05, [0, 1.32, 0], [0.75, 0.56, 0.38], 0.012, 2);
    b.box('planks', 2.44, 0.07, 0.13, [0, 1.95, 0], tone(0.1, 1.5), 0.015);
    const r = rand(12);
    const P = [0xf3ead6, 0xf0d9a6, 0xcfe3da, 0xf0c9b4];
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 6; i++) {
        const w = 0.22 + r() * 0.07;
        const h = 0.2 + r() * 0.09;
        const x = -0.87 + i * 0.35 + (r() - 0.5) * 0.05;
        const yy = 1.68 - j * 0.35 + (r() - 0.5) * 0.05;
        b.push(x, yy, 0.032, (r() - 0.5) * 0.1, (r() - 0.5) * 0.06, (r() - 0.5) * 0.16);
        b.box('matte', w, h, 0.004, [0, 0, 0], P[(r() * 4) | 0], 0);
        for (let k = 0; k < 3; k++)
          b.box(
            'matte',
            w * (0.7 - 0.2 * (k === 2)),
            0.01,
            0.002,
            [-w * 0.05 * (k === 2 ? 2 : 0), h * 0.22 - k * h * 0.22, 0.0035],
            0x6b5b48,
            0,
          );
        b.add('metal', ball(0.01, 5, 4), [0, h * 0.4, 0.008], BR);
        b.pop();
      }
    b.pop();
  }
  // follow graph: brass nodes on a ring frame, joined by wires
  if (kind === 'follows') {
    b.push(0, y + 1.45, -R * 0.3);
    b.add('metal', torus(0.92, 0.03, 48, 8), [0, 0, 0], BRd);
    b.beam('planksV', [-0.55, -1.45, 0.1], [-0.62, -0.68, 0], 0.07, 0.07, tone(0.1, 1.4), 0.012);
    b.beam('planksV', [0.55, -1.45, 0.1], [0.62, -0.68, 0], 0.07, 0.07, tone(0.1, 1.4), 0.012);
    const N2 = [
      [0, 0.05, 0.085],
      [0.44, 0.38, 0.06],
      [-0.5, 0.3, 0.06],
      [0.52, -0.28, 0.05],
      [-0.36, -0.42, 0.065],
      [0.06, 0.62, 0.05],
      [0.08, -0.62, 0.05],
      [-0.72, -0.1, 0.045],
      [0.76, 0.08, 0.045],
    ];
    for (const [i, j] of [
      [0, 1],
      [0, 2],
      [0, 3],
      [0, 4],
      [1, 5],
      [2, 5],
      [4, 6],
      [3, 6],
      [2, 7],
      [4, 7],
      [1, 8],
      [3, 8],
      [0, 6],
    ])
      b.beam('metal', [N2[i][0], N2[i][1], 0], [N2[j][0], N2[j][1], 0], 0.012, 0.012, BR, 0);
    N2.forEach(([x, yy, r], i) =>
      b.add(i % 3 ? 'metal' : 'node', ball(r, 10, 7), [x, yy, 0], i % 3 ? BR : [1, 0.62, 0.26]),
    );
    b.pop();
  }
}
