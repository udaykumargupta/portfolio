// Four shadow maps in one atlas, each covering a wider area around the camera than the last.
import * as THREE from 'three';
import { U } from './shared.js';

export const SHADOW_LAYER = 1;
const depthMat = (o = {}) =>
  new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2.2,
    polygonOffsetUnits: 3,
    vertexShader: /* glsl */ `
      void main(){
        vec4 p = vec4( position, 1. );
        #ifdef USE_INSTANCING
        p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
        gl_Position.z = max( gl_Position.z, -gl_Position.w );
      }
    `,
    fragmentShader: 'void main(){ gl_FragColor = vec4( 1. ); }',
    ...o,
  });
export const plainDepth = depthMat();

export class Shadows {
  constructor(size) {
    this.size = size;
    this.radii = [13, 46, 165, 620];
    this.casters = [];
    const d = new THREE.DepthTexture(size * 2, size * 2, THREE.UnsignedIntType);
    d.compareFunction = THREE.LessEqualCompare;
    d.minFilter = d.magFilter = THREE.LinearFilter;
    this.rt = new THREE.WebGLRenderTarget(size * 2, size * 2, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthTexture: d,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    this.cams = this.radii.map((r) => {
      const c = new THREE.OrthographicCamera(-r, r, r, -r, 1, 2400);
      c.layers.set(SHADOW_LAYER);
      return c;
    });
    U.uCsm.value = d;
    U.uCsmPx.value = 1 / (size * 2);
    this.frame = 0;
    this.right = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.c = new THREE.Vector3();
    this.f = new THREE.Vector3();
  }
  /** Register a mesh as a shadow caster. far: keep it in the widest cascades too. */
  add(mesh, { material = plainDepth, from = 0, to = 3 } = {}) {
    mesh.layers.enable(SHADOW_LAYER);
    const c = { mesh, material, from, to, lite: null };
    this.casters.push(c);
    (this.of ||= new Map()).set(mesh, c);
    return mesh;
  }
  render(r, scene, cam, focus) {
    const L = U.uSunDir.value;
    const s = this.size;
    const all = this.frame < 2 || this.force;
    this.force = false;
    this.frame++;
    this.f.set(0, 0, -1).applyQuaternion(cam.quaternion);
    this.f.y *= 0.4;
    this.f.normalize();
    const T = U.uCsmT.value;
    const keep = this.casters.map((c) => c.mesh.material);
    const geos = this.casters.map((c) => c.mesh.geometry);
    const old = r.getRenderTarget();
    const ac = r.autoClear;
    const bg = scene.background;
    scene.background = null;
    for (const c of this.casters) c.mesh.material = c.material;
    r.autoClear = false;
    this.rt.scissorTest = true;
    for (let i = 0; i < 4; i++) {
      // the wide ones change slowly
      if (!all && ((i === 2 && this.frame % 2) || (i === 3 && this.frame % 12))) continue;
      const R = this.radii[i];
      const C = this.cams[i];
      const tx = (2 * R) / s;
      [T.x, T.y, T.z, T.w] = [0, 1, 2, 3].map((k) => (2 * this.radii[k]) / s);
      this.c.copy(i === 0 ? focus : cam.position).addScaledVector(this.f, i === 0 ? 0 : R * 0.72);
      C.up.set(Math.abs(L.y) > 0.98 ? 1 : 0, Math.abs(L.y) > 0.98 ? 0 : 1, 0);
      C.position.copy(this.c).addScaledVector(L, 1200);
      C.lookAt(this.c);
      C.updateMatrixWorld();
      this.right.setFromMatrixColumn(C.matrixWorld, 0);
      this.up.setFromMatrixColumn(C.matrixWorld, 1);
      const a = this.c.dot(this.right);
      const b = this.c.dot(this.up);
      this.c
        .addScaledVector(this.right, Math.round(a / tx) * tx - a)
        .addScaledVector(this.up, Math.round(b / tx) * tx - b); // snap to texels: no shimmering
      C.position.copy(this.c).addScaledVector(L, 1200);
      C.updateMatrixWorld();
      C.updateProjectionMatrix();
      const ox = i % 2;
      const oy = i >> 1;
      this.rt.viewport.set(ox * s, oy * s, s, s);
      this.rt.scissor.set(ox * s, oy * s, s, s);
      r.setRenderTarget(this.rt);
      r.clear(true, true, false);
      for (const c of this.casters) {
        c.mesh.layers[i >= c.from && i <= c.to ? 'enable' : 'disable'](SHADOW_LAYER);
        if (c.lite && i >= c.liteFrom) c.mesh.geometry = c.lite;
      }
      this.before?.(i, this.c, this.right, this.up, L, R, cam.position, all);
      r.render(scene, C);
      U.uCsmM.value[i]
        .set(0.25, 0, 0, 0.25 + 0.5 * ox, 0, 0.25, 0, 0.25 + 0.5 * oy, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
        .multiply(C.projectionMatrix)
        .multiply(C.matrixWorldInverse);
    }
    this.casters.forEach((c, i) => {
      c.mesh.material = keep[i];
      c.mesh.geometry = geos[i];
    });
    r.setRenderTarget(old);
    r.autoClear = ac;
    scene.background = bg;
  }
}
