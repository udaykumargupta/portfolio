// The whole traversal drawn as a line of light along the road. Shown from the air: on the title screen and at the very
// end.
import * as THREE from 'three';
import { U, COMMON } from '../gfx/shared.js';
import { TOUR } from '../graph.js';

export class Trace {
  constructor(env) {
    const pts = TOUR.pts;
    const step = 4;
    const pos = [];
    const side = [];
    const along = [];
    const index = [];
    let n = 0;
    for (let i = 0; i < pts.length; i += step) {
      const a = pts[Math.max(0, i - step)];
      const b = pts[Math.min(pts.length - 1, i + step)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const x = pts[i][0];
      const z = -pts[i][1];
      const y = env.height(x, z) + 1.1;
      for (const s of [-1, 1]) {
        pos.push(x, y, z);
        side.push(((b[1] - a[1]) / l) * s, ((b[0] - a[0]) / l) * s, s);
        along.push(TOUR.s[i]);
      }
      if (n) index.push(n * 2 - 2, n * 2 - 1, n * 2, n * 2, n * 2 - 1, n * 2 + 1);
      n++;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(along, 1));
    g.setIndex(index);
    this.u = { uHead: { value: 0 }, uTail: { value: 0.5 }, uAmp: { value: 0 }, uGlow: U.uGlow };
    // the line itself, hidden by whatever stands in front of it, and a breath of it that shimmers through, so that the
    // loop never looks broken: the same program twice
    const line = (show, depthTest) =>
      new THREE.ShaderMaterial({
        uniforms: { ...U, ...this.u, uShow: { value: show } },
        transparent: true,
        depthTest,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        premultipliedAlpha: true,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 aSide;
          attribute float aS;
          varying float vS, vX, vW;
          varying vec3 vP;
          void main() {
            vec4 v = viewMatrix * vec4( position, 1. );
            float w = max( 1.6, -v.z * .0046 );
            vS = aS;
            vX = aSide.z;
            vW = 1.5 / w;
            vec3 p = position + vec3( aSide.x, 0., aSide.y ) * w;
            vP = p;
            // towards the eye, so that neither a bump of the road nor the crowns along it cut into the line: only what
            // stands well in front of it hides it
            gl_Position = projectionMatrix * viewMatrix * vec4( p + normalize( cameraPosition - p )
                * clamp( -v.z * .035, 1.5, 11. ), 1. );
          }
        `,
        fragmentShader:
          COMMON +
          /* glsl */ `
            varying float vS, vX, vW;
            varying vec3 vP;
            uniform float uHead, uTail, uAmp, uGlow, uShow;
            void main() {
              float b = uHead - vS;
              if ( b < 0. || uAmp <= 0. ) discard;
              float x = 1. - abs( vX ), core = x * x * ( .35 + .65 * x ), pulse = exp( -b * .020 ),
                  flow = .75 + .25 * sin( vS * .10 - uTime * 5. );
              vec3 c = mix( vec3( 1., .50, .10 ), vec3( 1., .93, .72 ), pulse );
              vec3 z = applyFog( vec3( 0. ), vP ), o = applyFog( vec3( 1. ), vP ) - z;
              gl_FragColor = vec4( c * core * ( uTail * flow * 4. + pulse * 9. ) * uAmp * uShow * uGlow * max( o, .3 ),
                  0. );
            }
          `,
      });
    this.mesh = new THREE.Mesh(g, line(1, true));
    this.mesh.add(new THREE.Mesh(g, line(0.14, false)));
    this.mesh.traverse((m) => {
      m.frustumCulled = false;
      m.renderOrder = 58;
      m.userData.noReflect = true;
    });
    this.mesh.visible = false;
  }
  /** head: metres of the drive already drawn; amp: brightness; tail: how much stays lit behind the head. */
  set(head, amp, tail = 0.5) {
    this.u.uHead.value = head;
    this.u.uAmp.value = amp;
    this.u.uTail.value = tail;
    this.mesh.visible = amp > 0.001;
  }
}
