// The line in front of the graphics driver's compiler. On Windows every shader goes through Microsoft's compiler, which
// takes up to two seconds for a large one, and whatever is drawn with an unfinished shader stops the browser's whole
// graphics process until it is finished. Browsers end a graphics process that stands still for some ten seconds, and
// then the page has lost its picture for good. So nothing here is drawn before its shaders are finished, and only a few
// are in the driver's hands at any time: what is needed next never waits behind a hundred others.
import * as THREE from 'three';

const { clamp } = THREE.MathUtils;
const STUCK = 40e3; // milliseconds without a finished shader: this driver does not tell when one is
const NONE = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** What three.js looks at, besides the material, when it picks the shader for a mesh. */
const kind = (o) => {
  const { attributes: a, morphAttributes } = o.geometry;
  return [
    !!o.isInstancedMesh,
    !!o.instanceColor,
    !!o.morphTexture,
    !!o.isSkinnedMesh,
    !!o.isPoints && !!a.uv,
    !!a.tangent,
    a.color?.itemSize,
    Object.keys(morphAttributes).length,
  ].join();
};
/** The same mesh in another material, without its children. */
export const dressed = (o, material) => Object.create(o, { material: { value: material }, children: { value: NONE } });

export const shaders = {
  r: null,
  lists: [], // what is still wanted, the most urgent first
  open: new Set(), // what the driver is working on
  aside: true, // can this browser compile beside its work?
  hush: false, // do nothing now, unless somebody waits for it (rank below 0)
  sure: new WeakSet(), // programs that stand() has waited for

  /** Begin with a new renderer. `scene` has the lights that every material is made for. */
  use(r, scene) {
    this.leave();
    this.r = r;
    this.scene = scene;
    this.cam = new THREE.Camera();
    // everything three.js builds is drawn into textures first: a shader for the screen itself would be another one
    this.target = new THREE.WebGLRenderTarget(1, 1);
    this.aside = r.extensions.has('KHR_parallel_shader_compile');
    this.cores = navigator.hardwareConcurrency || 4;
    this.still = 0;
    this.batch = 1;
    this.hush = false;
    this.calm(false);
  },
  /** While the car is moving (true) the compiler gets fewer shaders at a time, and the page prepares fewer of them. */
  calm(on) {
    this.gentle = on;
    this.room = on ? clamp(this.cores >> 1, 2, 6) : clamp(this.cores + 2, 6, 16);
  },
  /** The renderer is gone: nobody has to wait any longer. */
  leave() {
    const old = this.lists;
    this.lists = [];
    this.open.clear();
    this.r = null;
    for (const l of old) l.end();
  },
  /**
   * Have the shaders for some meshes made, lists with a lower `rank` first. `done` resolves when all of them can be
   * drawn at once, and `ok` is true from then on.
   */
  want(meshes, rank = 0, scene = this.scene) {
    const list = { rank, scene, jobs: [], programs: new Set(), ok: false };
    const seen = new Set();
    for (const o of meshes)
      for (const m of [o.material].flat()) {
        const k = m && m.uuid + kind(o);
        if (!m || seen.has(k)) continue;
        seen.add(k);
        list.jobs.push(dressed(o, m));
      }
    list.size = list.jobs.length;
    list.done = new Promise((r) => (list.end = r));
    this.lists.push(list);
    this.sort();
    return list;
  },
  /** Move a list to the front of the line. */
  first(list) {
    if (list.ok || list.rank < 0) return;
    list.rank = -1;
    this.sort();
  },
  sort() {
    this.lists.sort((a, b) => a.rank - b.rank);
    this.run();
  },
  /** How much of some lists is finished, 0 to 1. */
  share(lists) {
    let all = 0;
    let left = 0;
    for (const l of lists) {
      all += l.size;
      if (l.ok) continue;
      left += l.jobs.length;
      for (const p of l.programs) if (!this.ready(p)) left++;
    }
    return all ? clamp(1 - left / all, 0, 1) : 1;
  },
  ready(p) {
    return this.sure.has(p) || p.isReady();
  },
  run() {
    if (this.timer) return;
    const t = performance.now();
    this.timer = setTimeout(
      () => {
        this.timer = 0;
        if (!this.r) return;
        this.work(performance.now() - t);
        if (this.lists.length) this.run();
      },
      this.gentle ? 40 : 8,
    );
  },
  /** Take back what is finished, hand over what fits. */
  work(gap) {
    const { open } = this;
    this.still += Math.min(gap, 200); // a page in the background, or a computer asleep, is not a stuck driver
    for (const p of open)
      if (p.isReady()) {
        open.delete(p);
        this.still = 0;
      }
    if (!open.size) this.still = 0;
    if (this.still > STUCK) this.aside = false;
    if (this.hush && !(this.lists[0]?.rank < 0)) return;
    const t = performance.now();
    while (open.size < (this.aside ? this.room : this.batch)) {
      const list = this.lists.find((l) => l.jobs.length);
      if (!list) break;
      try {
        this.hand(list);
      } catch (e) {
        console.error('shader', e); // drawing it will show what is wrong: the others go on
      }
      if (performance.now() - t > (this.gentle ? 2 : 12)) break;
    }
    if (!this.aside) this.stand();
    const over = this.lists.filter((l) => !l.jobs.length && [...l.programs].every((p) => this.ready(p)));
    if (!over.length) return;
    this.lists = this.lists.filter((l) => !over.includes(l));
    for (const l of over) {
      l.ok = true;
      l.end();
    }
  },
  /** One mesh of a list: three.js builds its program and gives it to the driver. */
  hand(list) {
    const { r } = this;
    const o = list.jobs.shift();
    const P = r.info.programs;
    const n = P.length;
    const old = r.getRenderTarget();
    r.setRenderTarget(this.target);
    try {
      r.compile(o, this.cam, list.scene);
    } finally {
      r.setRenderTarget(old);
    }
    const m = o.material;
    const its = r.properties.get(m);
    // glass seen from both sides is drawn twice, by two programs
    const both = m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass;
    for (const p of both ? its.programs.values() : [its.currentProgram]) list.programs.add(p);
    for (const p of P.slice(n)) this.open.add(p);
  },
  /**
   * A browser that cannot compile beside its work waits here, for as many shaders as it makes in a third of a second.
   */
  stand() {
    const { open } = this;
    if (!open.size) return;
    const gl = this.r.getContext();
    const t = performance.now();
    for (const p of open) {
      gl.getProgramParameter(p.program, gl.LINK_STATUS);
      this.sure.add(p);
    }
    this.batch = clamp(Math.floor((330 * open.size) / Math.max(1, performance.now() - t)), 1, this.batch * 2);
    open.clear();
  },
  /** Resolves when the graphics chip has drawn everything it was given so far. */
  async rest() {
    const gl = this.r?.getContext();
    const s = gl?.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!s) return;
    gl.flush();
    const t = performance.now();
    do await sleep(0);
    while (
      this.r?.getContext() === gl &&
      !gl.isContextLost() &&
      gl.getSyncParameter(s, gl.SYNC_STATUS) !== gl.SIGNALED &&
      performance.now() - t < 20e3
    );
    gl.deleteSync(s);
  },
};
/** Draw something once, as soon as the shaders of its passes are finished. */
export async function once(passes, draw) {
  await shaders.want(passes.map((p) => p.mesh)).done;
  draw();
}
