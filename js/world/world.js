// Puts the whole world together and draws one frame of it.
import * as THREE from 'three';
import { U, TEX, picture } from '../gfx/shared.js';
import { Sky } from '../gfx/sky.js';
import { Shadows } from '../gfx/csm.js';
import { shaders, dressed } from '../gfx/shaders.js';
import { Post } from '../gfx/post.js';
import { Terrain, loadGround } from './terrain.js';
import { Forest, fetchTrees } from './trees.js';
import { Grass } from './grass.js';
import { buildMaps, plantForest, CLEAR, GROUND } from './plant.js';
import { Water, REFLECT_LAYER } from './water.js';
import { Kit, FONT, MONO } from './kit.js';
import { Far } from './far.js';
import { Particles } from './fx.js';
import { Env, Roads, Halos, STREAM } from './roads.js';
import { NODES, edgeOf } from '../graph.js';

export const STOP_FILES = [
  'start',
  'iiit',
  'chess',
  'leetcode',
  'codeforces',
  'codechef',
  'gfg',
  'metatradex',
  'sponsor',
  'upstox',
  'coinswitch',
  'skills',
  'contact',
];
const { smoothstep, lerp } = THREE.MathUtils;

/**
 * Local frame of a stop: origin at the roundabout's centre, +z towards the road you arrive on, +x to your right as you
 * arrive, y up.
 */
export function frameOf(id) {
  const v = NODES[id];
  let a = 0;
  if (id === 'start') {
    a = Math.atan2(-223 + 212, -262 + 335);
    return { x: v.x, n: v.n, yaw: a - Math.PI / 2 };
  }
  const e = edgeOf(v.parent, id);
  const q = e.pts[e.pts.length - 1];
  a = Math.atan2(q[1] - v.n, q[0] - v.x);
  return { x: v.x, n: v.n, yaw: a + Math.PI / 2 };
}
export const toWorld = (f, x, z) => {
  const c = Math.cos(f.yaw);
  const s = Math.sin(f.yaw);
  return [f.x + x * c + z * s, f.n - (-x * s + z * c)];
}; // local (x, z) → plan (x, n)

export class World {
  constructor(r, q) {
    this.r = r;
    this.q = q;
    this.U = U;
    this.THREE = THREE;
    this.scene = new THREE.Scene();
    this.scene.matrixWorldAutoUpdate = false;
    this.cam = new THREE.PerspectiveCamera(55, 1, 0.3, 9000);
    this.stops = {};
    this.lightList = [];
    this.time = 0;
    this.hour = 6.2;
    this.focus = new THREE.Vector3();
    this.ticks = [];
    this.rays = 1;
    this.expBias = 1;
    this.first = []; // the shaders no view can do without
    shaders.use(r, this.scene);
  }
  /**
   * Have the shaders made for everything below some objects and for the shadows it throws. rank 2: needed for the first
   * picture; from 9 on, one number for each stop in the order of the road.
   */
  want(roots, rank = 2) {
    const all = [];
    for (const root of roots)
      root.traverse((o) => {
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
        const c = this.shadows.of?.get(o);
        all.push(o);
        if (c) all.push(dressed(o, c.material));
      });
    const list = shaders.want(all, rank);
    if (rank < 9) this.first.push(list);
    return list;
  }

  /**
   * files: stop modules to include. onStep(fraction, label) reports loading. onKit() may add more, like the car, before
   * the stops are built.
   */
  async load({ files = STOP_FILES, extra = [], onStep = () => {}, onKit, base = '' } = {}) {
    const { r, q, scene } = this;
    TEX.k = q.tex || 1;
    let done = 0;
    const total = 150;
    const step = (n = 1, l) => {
      done += n;
      onStep(Math.min(0.99, done / total), l);
    };
    const land = Terrain.fetch(base + 'assets/');
    const trees = fetchTrees(base + 'assets/trees.json');
    // the pictures are the largest part of the download: the world is built while they arrive
    const after = Promise.all([land, trees]).catch(() => {});
    const pics = [];
    this.later = (p) => {
      p.catch(() => {}); // reported at the end, where it is awaited
      pics.push(p);
    };
    const img = (n, srgb, opt) => {
      const colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      const t = picture(base + 'assets/tex/' + n, { ...opt, after, colorSpace });
      this.later(t.ready.then(() => step()));
      return t;
    };
    const tiled = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
    const raw = (n, s) => img(n, s, { flip: true, full: true, generateMipmaps: false, minFilter: THREE.LinearFilter });
    const leaf = (n, s) => img(n, s, { anisotropy: 4 });
    const rep = (n, s) => img(n, s, { ...tiled, flip: true, anisotropy: 8 });
    const coat = (n, s) => img(n, s, { ...tiled, anisotropy: 4 });
    const bark = (n) => ({ c: coat(n + '_c.webp', true), n: coat(n + '_n.jpg') });
    const atlas = (n) => ({ c: leaf(n + '_c.webp', true), a: leaf(n + '_a.webp'), n: leaf(n + '_n.jpg') });
    const mods = Promise.all([
      ...files.map((f) =>
        import(`./stops/${f}.js`).then(
          (m) => [f, m],
          (e) => {
            console.warn('no stop module', f, String(e).slice(0, 200));
            return null;
          },
        ),
      ),
      ...extra.map((f) =>
        import(`./${f}.js`).then(
          (m) => [f, m],
          (e) => {
            console.warn('no module', f, String(e).slice(0, 200));
            return null;
          },
        ),
      ),
    ]);
    const fonts = Promise.all(
      [
        [800, FONT, 'Uday 0123'],
        [600, FONT, 'Uday 0123'],
        [700, FONT, 'Uday 0123'],
        [600, MONO, 'dfs('],
      ].map(([w, f, t]) => document.fonts.load(`${w} 40px ${f}`, t).catch(() => {})),
    );
    const ground = loadGround(r, q.ground, raw);
    const coats = {
      atlas: { fir: atlas('fir'), jaca: atlas('jaca'), bloom: atlas('bloom'), hero: atlas('hero') },
      bark: { bark: bark('bark'), bark2: bark('bark2'), hero: bark('herobark') },
    };
    this.shadows = new Shadows(q.shadow);
    this.kit = new Kit(q, this.shadows, scene);
    this.far = this.kit.far = new Far(this.shadows, q.detail);
    this.kit.load(rep);
    this.later(ground.ready);
    for (const p of [land, trees]) p.catch(() => {});
    this.sky = new Sky(r, q);
    this.later(this.sky.ready);
    this.sky.mesh.layers.enable(REFLECT_LAYER);
    scene.add(this.sky.mesh);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.sun.layers.enableAll();
    scene.add(this.sun, this.sun.target); // the same lamp in every pass, or three.js builds each material twice
    step(4, 'sky');
    const T = (this.terrain = await land);
    T.build(r, q, ground);
    this.later(T.ready);
    scene.add(T.group);
    T.group.traverse((m) => m.layers.enable(REFLECT_LAYER));
    T.lods.forEach((l) => l.set.forEach((m) => this.shadows.add(m)));
    this.want([T.group, this.sky.mesh]);
    step(6, 'terrain');
    await tickle();
    // every stop says which ground it needs before anything is planted
    const list = (await mods).filter(Boolean);
    for (const [, m] of list) m.prepare?.(this, base);
    CLEAR.length = GROUND.length = 0;
    for (const id in NODES) {
      const v = NODES[id];
      if (v.R) CLEAR.push([v.x, v.n, v.R + (v.kind === 'junction' ? 8 : 12), 9]);
    }
    for (const [f, m] of list) {
      if (!m.plan) continue;
      const F = NODES[f] ? frameOf(f) : { x: 0, n: 0, yaw: 0 };
      for (const [x, z, rad, soft = 6] of m.plan.clear || []) {
        const [a, b] = toWorld(F, x, z);
        CLEAR.push([a, b, rad, soft]);
      }
      for (const g of m.plan.ground || []) {
        const [a, b] = toWorld(F, g.x || 0, g.z || 0);
        GROUND.push({ ...g, x: a, n: b, a: g.w ? (g.a || 0) + F.yaw : 0 });
      }
    }
    for (const [x, n] of STREAM) {
      CLEAR.push([x, n, 5.5, 4]);
      GROUND.push({ x, n, r: 3.1, soft: 1.3, kind: 'dirt' });
    } // nothing grows in the stream
    const maps = (this.maps = buildMaps(T));
    T.u.uMask.value = maps.mask;
    T.u.uGrass.value = maps.grass;
    T.matOuter.needsUpdate = true;
    step(4, 'meadows');
    await tickle();
    await fonts;
    this.env = new Env(T);
    this.halos = new Halos(1400);
    scene.add(this.halos.mesh);
    this.fx = new Particles(q.name === 'low' ? 300 : 800, T.tHeight);
    scene.add(this.fx.mesh);
    this.roads = new Roads(this.kit, T, this.env, this.halos);
    const kinds = {
      firA: { tree: 'firA' },
      firB: { tree: 'firB' },
      firC: { tree: 'firC' },
      firD: { tree: 'firD' },
      leafy: { tree: 'jaca', tint: [1, 0.9, 1.1, 0] },
      bloom: { tree: 'jaca', atlas: 'bloom', tint: [1, 1, 1, 1] },
      hero: { tree: 'hero', bark: 'hero', ownBark: true, always: true },
    };
    this.forest = new Forest(r, q, await trees, coats, kinds, this.shadows);
    this.want([this.forest.group, this.halos.mesh, this.fx.mesh]);
    step(6, 'forest');
    await tickle();
    await onKit?.();
    for (const [name, m] of list) {
      if (!m.build) continue;
      try {
        const F = NODES[name] ? frameOf(name) : null;
        const g = new THREE.Group();
        if (F) {
          g.position.set(F.x, T.height(F.x, -F.n), -F.n);
          g.rotation.y = F.yaw;
        }
        scene.add(g);
        g.updateMatrixWorld(true);
        this.at = { name, F, g };
        const s = (await m.build(this, g)) || {};
        s.group = g;
        s.frame = F;
        s.shot = m.shot || s.shot;
        s.pad = m.pad ?? s.pad;
        s.at = this.at;
        const v = s.visit;
        if (v)
          s.visit = (...q) => {
            const was = this.at;
            this.at = s.at;
            try {
              return v.apply(s, q);
            } catch (e) {
              console.error('visit', name, e.stack || e);
            } finally {
              this.at = was;
            }
          };
        this.stops[name] = s;
        s.made = this.want([g], name === 'start' ? 2 : F ? 10 + STOP_FILES.indexOf(name) : 9);
        this.far.add(g, F ? { room: 45 } : { cull: false });
      } catch (e) {
        console.error('stop failed', name, e.stack || e);
      }
      step(3, name);
      await tickle();
    }
    this.forest.sight = this.roads.sights();
    {
      const n0 = this.forest.kinds.reduce((s2, k) => s2 + k.list.length, 0);
      this.planted = plantForest(T, this.forest, q) + n0;
      for (const k of this.forest.kinds)
        if (k.n !== 'firD')
          for (let i = 0; i < k.data.length; i += 8)
            if (Math.abs(k.data[i]) < 512 && Math.abs(k.data[i + 2]) < 512)
              this.env.solid(k.data[i], k.data[i + 2], 0.35 + 0.15 * k.data[i + 3]);
    }
    scene.add(this.forest.group);
    this.shadows.before = (...a) => this.forest.cast(...a);
    step(4, 'planting');
    await tickle();
    {
      const views = {};
      for (const id in this.stops) {
        const s = this.stops[id];
        if (!s.frame || !s.shot) continue;
        const at = ([x, , z]) => toWorld(s.frame, x, z);
        views[id] = { c: at(s.shot.pos), l: at(s.shot.look) };
      }
      this.roads.build(views);
    }
    scene.add(this.roads.group);
    this.far.add(this.roads.group);
    this.grass = new Grass(q, T, maps.grass);
    scene.add(this.grass.group);
    this.water = new Water(r, q, T);
    this.later(this.water.ready);
    scene.add(this.water.mesh);
    this.post = new Post(r, q);
    this.post.sunDir = this.sky.sunDir;
    this.first.push(this.post.list, this.forest.easel);
    const own = new Set(Object.values(this.stops).map((s) => s.group));
    this.want([...scene.children.filter((o) => !own.has(o)), ...this.grass.kinds]);
    step(6, 'roads');
    scene.updateMatrixWorld(true);
    if (this.far.light) {
      while (this.far.work(24)) await tickle();
      this.far.made.clear();
    }
    step(0, 'pictures');
    await Promise.all(pics);
    this.painted = this.forest.bake();
    return this;
  }

  // ---- helpers for stop modules
  /** Ground height at a stop's local (x, z), relative to the stop's origin. */
  ground(x, z, F = this.at.F) {
    const [a, n] = toWorld(F, x, z);
    return this.terrain.height(a, -n) - this.terrain.height(F.x, -F.n);
  }
  /** Solid circle or wall in local coordinates. */
  solid(x, z, rad, F = this.at.F) {
    const [a, n] = toWorld(F, x, z);
    this.env.solid(a, -n, rad);
  }
  wall(x0, z0, x1, z1, rad = 0.4, F = this.at.F) {
    const a = toWorld(F, x0, z0);
    const b = toWorld(F, x1, z1);
    this.env.wall(a[0], -a[1], b[0], -b[1], rad);
  }
  /** World position of a local point. */
  world(x, y, z, g = this.at.g) {
    return new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
  }
  /**
   * Moving or changing light. Only the eight that matter most near the camera are active, so use these sparingly.
   * Returns the handle; change .k, .c, .p any time.
   */
  light(x, y, z, radius, color, k = 1, { day = 0 } = {}) {
    const l = { p: this.world(x, y, z), r: radius, c: color, k, day };
    this.lightList.push(l);
    return l;
  }
  /** Permanent night light, baked into the ground, grass and trees around it: free at run time. */
  lamp(x, y, z, radius, k = 0.6, color = [1, 0.64, 0.3]) {
    const p = this.world(x, y, z);
    this.roads.lamps.push({ x: p.x, y: p.y, z: p.z, r: radius, k, c: color });
  }
  /** Glow sprite visible from far away. */
  halo(x, y, z, size, color, day = 0) {
    const p = this.world(x, y, z);
    return this.halos.add(p.x, p.y, p.z, size, color, day);
  }
  /** A tree from the forest set, local coordinates. */
  tree(kind, x, z, s = 0.6, yaw = 0, tint = 0.5) {
    const [a, n] = toWorld(this.at.F, x, z);
    this.forest.add(kind, a, this.terrain.height(a, -n) - 0.15, -n, s, yaw + this.at.F.yaw, tint, Math.random());
  }

  // ---- running
  setHour(h, repaint = false) {
    this.hour = h;
    this.sky.setTime(h);
    if (repaint) {
      this.sky.paint(U.uTime.value, true);
      this.shadows.force = true;
    }
  }
  setSize(w, h, dpr = devicePixelRatio, scale = 1) {
    const q = this.q;
    // a phone has few pixels, and its fine screen shows every coarse one
    const fine = w * h < 5e5 ? Math.max(q.dpr, q.dpr > 1 ? 2 : 1.6) : q.dpr;
    this.finer = Math.min(dpr, fine) / Math.min(dpr, q.dpr);
    const k = Math.min(dpr, fine, Math.sqrt(q.max / (w * h))) * scale;
    const W = Math.max(64, Math.round(w * k));
    const H = Math.max(64, Math.round(h * k));
    this.r.setSize(W, H, false);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.post.setSize(W, H);
    this.water.setSize(W, H);
    this.res = [W, H];
  }
  exposure(el) {
    const K = [
      [-20, 18],
      [-11, 17],
      [-8, 15],
      [-5.5, 12],
      [-3.5, 8.8],
      [-1.5, 5.5],
      [0.5, 3.5],
      [2.5, 2.55],
      [5, 1.95],
      [9, 1.5],
      [15, 1.25],
      [24, 1.1],
      [45, 0.98],
      [90, 0.92],
    ];
    for (let i = 1; i < K.length; i++)
      if (el <= K[i][0]) {
        const t = Math.max(0, (el - K[i - 1][0]) / (K[i][0] - K[i - 1][0]));
        return Math.exp(Math.log(K[i - 1][1]) * (1 - t) + Math.log(K[i][1]) * t);
      }
    return 0.92;
  }
  /** Advance and draw. */
  frame(dt, { target = null, draw = true } = {}) {
    const { r, scene, cam, sky, post } = this;
    const L = this.lightList;
    r.info.reset();
    this.time += dt;
    U.uTime.value += dt;
    U.uFrame.value = (U.uFrame.value + 1) % 64;
    U.uWind.value.w += dt * 3;
    U.uGlow.value = 1 / Math.max(0.05, post.u.uExp.value);
    sky.setTime(this.hour);
    const far = cam.position.y > 90 ? 1100 : 700; // from high up the whole valley lies open
    for (const k in this.stops) {
      const s = this.stops[k];
      if (s.frame && !this.showAll) {
        s.dist = Math.hypot(cam.position.x - s.group.position.x, cam.position.z - s.group.position.z);
        if (s.detail) s.detail.visible = s.dist < (s.detailRange || 150);
        s.group.visible = (s.dist < (s.far ?? far) && !s.wait) || !!s.debut;
        if (s.dist > (s.range || 230) && !s.always) continue;
      } else if (!this.showAll) s.group.visible = !s.wait;
      this.at = s.at;
      s.tick?.(dt, this);
    }
    for (const f of this.ticks) f(dt, this);
    this.fx.update(dt, cam);
    this.roads.lampGlow.userData.k.value = 0.12 + 5 * U.uNight.value;
    {
      const n = U.uNight.value;
      const gl = U.uGlow.value;
      const c = [];
      for (const l of L) {
        const k = l.k * Math.max(l.day, n);
        if (k <= 0.001) continue;
        const d = l.p.distanceTo(cam.position);
        if (d > l.r * 9 + 40) continue;
        c.push([d / (l.r * Math.sqrt(k)), l, k]);
      }
      c.sort((a, b) => a[0] - b[0]);
      const m = Math.min(8, c.length);
      U.uNL.value = m;
      for (let i = 0; i < m; i++) {
        const [, l, k] = c[i];
        const e = k * gl * l.r * 1.6;
        U.uLP.value[i].set(l.p.x, l.p.y, l.p.z, l.r);
        U.uLC.value[i].set(l.c[0] * e, l.c[1] * e, l.c[2] * e);
      }
    }
    if (!draw) return;
    sky.paint(U.uTime.value);
    this.sun.position.copy(U.uSunDir.value).multiplyScalar(100).add(cam.position);
    this.sun.target.position.copy(cam.position);
    const c = U.uSunCol.value;
    this.sun.color.setRGB(c.x, c.y, c.z);
    U.uEye.value.copy(cam.position);
    this.far.work();
    this.far.update(cam.position);
    this.terrain.update(cam, this.q.detail);
    this.forest.update(cam, this.force);
    this.grass.update(cam);
    this.force = false;
    scene.updateMatrixWorld();
    this.focus.copy(cam.position).addScaledVector(cam.getWorldDirection(_v), 9);
    if (this.focusOn) this.focus.lerp(this.focusOn, 0.7);
    this.shadows.render(r, scene, cam, this.focus);
    this.water.render(scene, cam);
    r.setRenderTarget(post.main);
    r.clear();
    r.render(scene, cam);
    if (this.snap) {
      post.forget();
      this.quick = 0.7;
    } else this.quick = Math.max(0, (this.quick || 0) - dt);
    post.rayStrength = this.rays * smoothstep(sky.el, -1, 4) * 0.055 * (1 - smoothstep(sky.el, 14, 34));
    const b = this.exposure(sky.el);
    const key = 0.215 * lerp(1, 0.52, sky.night);
    const a = post.meter ? key / post.meter : b;
    const want =
      (this.exp ?? Math.min(b * 1.9, Math.max(b * 0.36, Math.pow(b, 0.4) * Math.pow(a, 0.6)))) * this.expBias;
    const e = post.u.uExp;
    e.value = this.snap || !e.value ? want : e.value + (want - e.value) * Math.min(1, dt * (this.quick ? 14 : 2.2));
    this.snap = false;
    post.u.uGrade.value.w = 2.7 * smoothstep(sky.el, -4.5, 0.5) * (1 - smoothstep(sky.el, 9, 16));
    post.render(cam, target);
    r.setRenderTarget(null);
  }
}
const _v = new THREE.Vector3();
const tickle = () => new Promise((k) => setTimeout(k, 0));
