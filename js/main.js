// The game: boots the world, runs the traversal, hands control back and forth between driver and autopilot.
import * as THREE from 'three';
import { World } from './world/world.js';
import { Car } from './world/car.js';
import { PRESETS, chipName, guessQuality, trial, SLOW, FAST, SOFT } from './gfx/quality.js';
import { U, freePass } from './gfx/shared.js';
import { shaders } from './gfx/shaders.js';
import { plainDepth } from './gfx/csm.js';
import { freeFolk } from './world/people.js';
import { NODES } from './graph.js';
import { STOPS } from './content.js';
import { UI } from './ui.js';
import { Sound } from './audio.js';
import { Director } from './game/director.js';
import { Input } from './game/input.js';
import { Trace } from './game/trace.js';
import { pointAt, speedProfile, locate, stateAt, hourAt, hourOf, PUSH, STOP_LIST, LENGTH } from './game/tour.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (t) => t * t * (3 - 2 * t);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PATIENCE = 800; // milliseconds the title waits for the shaders of the later stops
const MORE = 4000; // the same for a browser that stands still while it makes them
const CARS = { aandhi: './world/cars/aandhi.js', musafir: './world/cars/musafir.js' };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Something to remember for this tab only. */
const memo = (key) => ({
  get() {
    try {
      return JSON.parse(sessionStorage.getItem('uday-drive.' + key));
    } catch {
      return null;
    }
  },
  set(v) {
    try {
      sessionStorage.setItem('uday-drive.' + key, JSON.stringify(v));
    } catch {
      /* private window */
    }
  },
});
const note = memo('trying'); // the level being loaded right now: it is still there if the browser gave up on the page
const place = memo('place'); // where the visitor was, for a page that is loaded again
const crash = memo('crash'); // when the graphics driver last gave up on this page
const worst = memo('worst'); // and at which level
const RECENT = 600e3; // a crash counts for ten minutes
const PAUSE = 130e3; // after two crashes Chrome and Edge refuse 3D to a page for two minutes

class Game {
  constructor() {
    this.state = 'loading';
    this.visited = new Set();
    this.s = 0;
    this.auto = true;
    this.railed = false;
    this.offset = null;
    this.current = 'start';
    this.hour = hourOf('start');
    this.fade = 1;
    this.fadeTo = 1;
    this.paused = false;
    this.clock = 0;
    this.view = 'film';
    this.scale = 1;
    this.wet = 0;
    this.waits = 0;
    this.sound = new Sound();
    this.carMods = {};
    this.frees = new Set([() => shaders.leave(), freePass, freeFolk, () => plainDepth.dispose()]);
    this.ui = UI.current || new UI(document.getElementById('ui') || document.body);
    const st = this.ui.state;
    this.quality = st.quality === 'auto' || PRESETS[st.quality] ? st.quality : 'auto';
    this.carName = CARS[st.car] ? st.car : 'aandhi';
    this.soundOn = st.sound !== false;
    this.musicOn = st.music !== false;
    const on = {
      start: (o) => this.start(o),
      resume: () => this.leave(),
      skip: () => this.skip(),
      jump: (id) => this.jump(id),
      quality: (q) => this.setQuality(q),
      car: (c) => this.setCar(c),
      sound: (b) => this.sound.setOn((this.soundOn = b)),
      music: (b) => this.sound.setMusic((this.musicOn = b)),
      auto: (b) => {
        this.auto = b;
        this.glide = !b && this.railed && this.state === 'drive' && this.v > 1;
        if (!b) this.railed = this.glide;
        else if (this.state === 'drive' && !this.board()) this.home(this.s, 'Autopilot');
        this.ui.set({ auto: b });
      },
      pause: (b) => this.pause(b),
      again: () => this.again(),
      roam: () => this.roam(),
      rescue: () => this.rescue(),
      camera: () => this.nextView(),
      open: () => this.act('next'),
      touch: (t) => this.input && Object.assign(this.input.touch, t),
    };
    for (const k in on)
      this.ui.on[k] = (...a) => {
        if (!this.rebuilding || /quality|car|sound|music|touch|pause/.test(k)) return on[k](...a);
        if (k === 'start') this.queued = { at: a[0]?.at || this.queued?.at };
        else if (k === 'jump') this.hop = a[0];
        else if (k === 'auto') this.ui.set({ auto: (this.auto = a[0]) });
        else if (/again|roam|skip/.test(k)) this.redo = k;
        else if (k === 'resume') this.redo = 'leave';
      }; // while the world is rebuilt choices are kept, and a start or a jump waits for the road
  }

  // ---------------------------------------------------------------- loading
  async boot() {
    this.mountCanvas();
    const cv = document.createElement('canvas');
    let said = '';
    cv.addEventListener('webglcontextcreationerror', (e) => (said = e.statusMessage || ''));
    const gl = cv.getContext('webgl2');
    const ago = Date.now() - (crash.get() || 0);
    if (!gl && (ago < PAUSE || /blocked/i.test(said))) {
      this.ui.fail(
        'The graphics driver stopped the 3D view, so the browser has switched 3D off for two minutes. ' +
          'This page tries again by itself; the résumé works meanwhile.',
        { why: this.why(said), again: Math.max(15, (PAUSE - (ago < PAUSE ? ago : 0)) / 1000) },
      );
      return;
    }
    if (!gl && ago < 6 * RECENT) {
      this.ui.fail(
        'The graphics driver stopped the 3D view, and the browser has switched 3D off. ' +
          'Close all its windows and open it again. The résumé works without 3D.',
        { why: this.why(said) },
      );
      return;
    }
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) {
      this.ui.fail(
        'The drive needs WebGL 2, which this browser does not offer at the moment. Close all its windows and open it ' +
          'again, or turn on graphics acceleration in its settings. The résumé works without it.',
        { why: this.why(said) },
      );
      return;
    }
    const died = note.get() || (ago < RECENT && worst.get());
    this.chip = chipName(gl);
    if (SOFT.test(this.chip)) {
      this.ui.fail(
        'Graphics acceleration is off in this browser, and the drive is far too slow without it. Close all its windows ' +
          'and open it again, or turn on graphics acceleration in its settings. The résumé works without it.',
        { why: this.why() },
      );
      return;
    }
    let best = guessQuality(this.chip);
    // a name can promise too much: a far too slow chip would load the whole world twice
    if (best === 'medium' && trial(gl) > SLOW) best = 'low';
    if (best === 'high' && innerWidth * innerHeight * devicePixelRatio ** 2 > 6e6 && trial(gl, 240) < FAST)
      best = 'ultra';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    // a crash leaves the note behind, closing the page does not
    addEventListener('pagehide', () => this.dead || note.set(''));
    if (died === 'low' && !crash.get()) {
      note.set('');
      this.ui.fail('This device ran out of memory for the 3D view. The résumé works without it; reload to try again.', {
        why: this.why(),
      });
      return;
    }
    this.safe = died === 'low'; // the driver gave up on the lowest level: smaller pictures and the lowest resolution
    let cap = died ? lower(died) : 'ultra'; // the highest level allowed: a lower choice stays as it is
    for (;;) {
      const want = this.quality;
      this.level = lowerOf(cap, want === 'auto' ? best : want);
      note.set(this.level);
      await this.build();
      if (this.dead) return;
      if (this.quality !== want) cap = 'ultra';
      else if (want === 'auto' && this.level !== 'low' && (this.heavy || (this.level === 'ultra' && this.cost > 20)))
        cap = this.heavy > 56 ? 'low' : lower(this.level); // far too slow: not one level after the other
      else break;
      this.drop(); // chosen otherwise meanwhile, or too slow
    }
    this.best = this.quality === 'auto' ? this.level : lowerOf(cap, best);
    setTimeout(() => this.dead || note.set(''), 6000);
    const h = location.hash.slice(1);
    if (NODES[h] && STOP_LIST.includes(h)) this.deepLink = h;
    this.title();
    this.matchCar();
    this.reveal();
    requestAnimationFrame((t) => {
      this.last = t;
      this.loop(t);
    });
    addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      this.last = performance.now();
    });
    this.expose();
  }
  /** The curtain goes up on the first whole picture of a new world. */
  reveal() {
    this.update(1 / 60);
    for (let i = 0; i < 2; i++) this.W.frame(1 / 60);
    this.canvas.style.opacity = 1;
  }
  mountCanvas() {
    const old = document.getElementById('view');
    const cv = document.createElement('canvas');
    cv.id = 'view';
    cv.setAttribute('aria-hidden', 'true');
    cv.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;opacity:0';
    if (old) old.replaceWith(cv);
    else document.body.prepend(cv);
    this.canvas = cv;
    cv.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (cv === this.canvas && !this.dead) this.lost();
    });
    // the browser may offer a new start in this canvas, but this page has lost all its pictures: it is loaded again
    cv.addEventListener('webglcontextrestored', (e) => e.stopImmediatePropagation());
  }
  /** The graphics driver has given up on this page: it starts over by itself, once, with less to do. */
  lost() {
    this.dead = true;
    shaders.leave();
    this.sound.suspend('dead');
    const once = Date.now() - (crash.get() || 0) > RECENT;
    crash.set(Date.now());
    worst.set(this.level);
    note.set(this.level);
    if (once && crash.get()) {
      this.ui.progress(0.02, 'again');
      setTimeout(() => location.reload(), 1500);
      return;
    }
    this.ui.fail('The graphics driver stopped the 3D view. Reload to drive again; the résumé still works.', {
      why: this.why(),
    });
  }
  /** Has the driver stopped? An error can be the first sign of it, a moment before the browser says so. */
  async gone() {
    if (!this.dead) await sleep(200);
    return this.dead;
  }
  /** One line for whoever wants to find out why the road is closed. */
  why(said) {
    const t = Math.round(performance.now() / 1000);
    const at = this.state === 'loading' || this.rebuilding ? this.step : this.state;
    const no = shaders.refused.size;
    return [at, this.part, this.level, t + ' s', this.chip, no && no + ' refused', said].filter(Boolean).join(' · ');
  }
  /** How far the loading is. A page that has lost its driver stops building here: nobody would see it. */
  tell(f, label) {
    if (this.dead) throw new Error('the graphics driver stopped');
    this.step = label;
    (this.times ||= {})[label] = Math.round(performance.now());
    this.ui.progress(f, label);
  }
  /** Throw the current picture away, graphics memory included. */
  drop() {
    const old = this.r;
    this.mountCanvas();
    old.dispose();
    old.forceContextLoss();
    // what outlives a world would keep the old renderer and its canvas in memory
    for (const f of this.frees) f();
  }
  async build() {
    const step = (f, l) => this.tell(f, l);
    const q = { ...PRESETS[this.level] };
    if (matchMedia('(pointer: coarse)').matches || this.safe) q.tex = 0.5;
    if (this.safe) this.scale = 0.5;
    const r = (this.r = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    }));
    r.setPixelRatio(1);
    r.info.autoReset = false;
    r.shadowMap.enabled = false;
    const W = (this.W = new World(r, q));
    this.carModule(this.carName).catch(() => {});
    await W.load({
      extra: ['life'],
      onStep: (f, l) => step(f * 0.73, l),
      // its paint is the largest shader of all: the sooner the compiler gets it, the better
      onKit: async () => {
        const { W } = this; // its own name for the world: the input, made below, would keep the outer one for ever
        const mod = await this.carModule(this.carName);
        this.built = mod.name;
        this.car = W.car = new Car(W.kit, W.fx, mod.build);
        this.trace = new Trace(W.env);
        W.scene.add(this.car.root, this.trace.mesh);
        W.want([this.car.root, this.trace.mesh]);
      },
    });
    // built again in the middle of the drive: the stop the car stands at, or comes to next, belongs to the first view
    const near = !/loading|title/.test(this.state) && W.stops[this.state === 'stop' ? this.here : this.upcoming()?.id];
    if (near?.made) {
      shaders.first(near.made);
      W.first.push(near.made);
    }
    W.sound = (name, x, y, z, vol = 1) => this.play(name, x, y, z, vol);
    W.setSize(innerWidth, innerHeight, devicePixelRatio, this.scale);
    if (this.input) this.input.attach(this.canvas);
    else this.input = new Input(this.canvas, { act: (n) => this.act(n), blocked: () => this.ui.busy });
    this.dir = new Director(W, this.car, this.input, { calm });
    this.tune();
    this.placeOn(this.s || 0);
    W.setHour(this.hour, true);
    step(0.75, 'compiling');
    await shaders.rest();
    await this.warm(step);
  }
  /** Wait for the shaders, upload every texture and draw everything once, so nothing stutters later. */
  async warm(step) {
    const { W, r } = this;
    const shown = [];
    W.scene.traverse((o) => {
      if (!o.visible) {
        shown.push(o);
        o.visible = true;
      }
    });
    const p = pointAt(20);
    W.cam.position.set(p.x + 6, W.env.height(p.x, p.z) + 3, p.z);
    W.cam.lookAt(p.x - 20, 6, p.z);
    W.cam.updateMatrixWorld();
    const maps = new Set();
    W.scene.traverse((o) => {
      for (const m of [o.material].flat())
        if (m)
          for (const v of [...Object.values(m), ...Object.values(m.uniforms || {}).map((u) => u?.value)])
            if (v?.isTexture && !v.isRenderTargetTexture && (v.image?.width || v.image?.data)) maps.add(v);
    });
    let px = 0;
    for (const t of maps) {
      const more = t.image.width * t.image.height * (t.image.depth || 1) || 0;
      if (px && px + more > 16e6) {
        px = 0;
        await shaders.rest(); // small portions: a slow computer must not stand still over a mountain of pictures
      }
      r.initTexture(t);
      px += more;
    }
    // the first view needs the shaders of the world, the car and the start. The birds and the later stops may still be
    // in the making: they join when they are ready, see settle()
    const later = [W.stops.life, ...STOP_LIST.map((id) => W.stops[id])].filter(Boolean);
    const all = [...W.first, ...later.map((s) => s.made)];
    const t0 = performance.now();
    for (let since = 0; ; await sleep(40)) {
      const t = performance.now();
      const f = 0.12 * shaders.share(W.first) + 0.04 * shaders.share(all);
      step(0.75 + f, t - t0 > 5000 && !this.rebuilding ? 'patience' : 'compiling');
      if (!W.first.every((l) => l.ok)) continue;
      since ||= t;
      if (all.every((l) => l.ok) || t - since > (shaders.aside ? PATIENCE : MORE)) break;
    }
    await W.painted;
    this.debut = null;
    this.late = later.filter((s) => (s.wait = !s.made.ok));
    // draw every finished part of the world once into a tiny picture, shadows and reflections included: after that the
    // graphics chip has all it needs. One part at a time, because a Windows driver translates each shader just now
    const culled = [];
    W.scene.traverse((o) => {
      if (o.isMesh && o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
    });
    W.setSize(64, 36, 1, 1);
    for (const s of this.late) s.group.visible = false;
    const late = new Set(this.late.map((s) => s.group));
    const parts = W.scene.children.filter((o) => !o.isLight && !late.has(o));
    W.showAll = true;
    for (const [i, part] of parts.entries()) {
      for (const o of parts) o.visible = o === part;
      this.part = i + 1 + '/' + parts.length;
      W.force = W.snap = true;
      W.frame(0.001);
      step(0.92 + (0.07 * i) / parts.length, 'light');
      await shaders.rest();
    }
    W.showAll = false;
    this.part = '';
    culled.forEach((o) => (o.frustumCulled = true));
    parts.forEach((o) => (o.visible = true));
    shown.forEach((o) => (o.visible = false));
    W.setSize(innerWidth, innerHeight, devicePixelRatio, this.scale);
    W.shadows.force = true;
    for (let i = 0; i < 3; i++) {
      W.force = W.snap = W.shadows.force = true;
      W.frame(0.016);
      await shaders.rest();
    }
    shaders.calm(true);
    await this.measure();
    step(1, 'ready');
  }
  /**
   * Show the stops whose shaders were not finished when the title came up, one per picture. The one the car comes to
   * next has the right of way.
   */
  settle() {
    if (this.debut) {
      // seen once, wherever it is: now it comes into view without a jolt
      for (const o of this.debut.culled) o.frustumCulled = true;
      this.debut.s.debut = false;
      this.debut = null;
    }
    // a browser that stands still while it makes shaders does it while the visitor reads, not on the road
    shaders.hush = !shaders.aside && !this.paused && !/title|stop/.test(this.state);
    if (!this.late.length) return;
    const i = this.late.findIndex((s) => s.made.ok);
    if (i < 0) {
      const next = this.state === 'drive' && shaders.aside && this.W.stops[this.upcoming()?.id];
      if (next?.wait) shaders.first(next.made);
      return;
    }
    const [s] = this.late.splice(i, 1);
    const culled = [];
    s.group.traverse((o) => o.frustumCulled && culled.push(o));
    for (const o of culled) o.frustumCulled = false;
    s.wait = false;
    s.debut = true;
    this.debut = { s, culled };
  }
  /**
   * Wait for some shaders, with a sign that says so if it takes longer. False: it takes too long, the world is about to
   * be built again, or `off()` says that nobody wants it any more.
   */
  async wait(made, label, off = () => false) {
    this.waits++;
    this.sign = made; // of several waits the newest has the sign
    shaders.calm(false);
    shaders.first(made);
    const t = performance.now();
    while (!made.ok && !this.dead && !this.rebuilding && !off() && performance.now() - t < 20e3) {
      this.sign ||= made;
      if (this.sign === made && performance.now() - t > 300)
        this.ui.progress(Math.min(0.99, shaders.share([made])), label);
      await sleep(40);
    }
    if (this.sign === made) this.sign = null;
    if (!--this.waits) {
      shaders.calm(true);
      if (!this.dead && !this.rebuilding) this.ui.progress(1);
    }
    return made.ok;
  }
  /** Behind the dark screen: the car stands still until the stop it is taken to can be shown. */
  async open(id) {
    const s = this.W.stops[id];
    if (!s?.wait) return;
    this.parked = true;
    if (await this.wait(s.made, 'compiling', () => this.next || this.halt)) this.settle();
    this.parked = false;
  }
  /**
   * Time a few finished frames and start at a resolution this machine can keep up with. `heavy`: not even the lowest
   * one is enough, a frame takes this many milliseconds.
   */
  async measure() {
    this.cost = this.time();
    this.heavy = 0;
    if (this.cost <= 17) return;
    await sleep(250); // something else may have been busy just then
    this.cost = Math.min(this.cost, this.time());
    if (this.cost <= 17) return;
    this.scale = clamp(this.scale * Math.sqrt(15 / this.cost), this.least, 1);
    this.resize();
    if (this.scale > this.least) return;
    await sleep(0);
    const t = this.time();
    this.heavy = t > 28 ? t : 0;
  }
  /** Milliseconds for one finished frame, the best of a few. */
  time() {
    const { W, r } = this;
    const gl = r.getContext();
    const px = new Uint8Array(4);
    const done = () => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      r.resetState();
    };
    let best = 1e9;
    done();
    for (let i = 0, t0 = performance.now(); i < 6 && performance.now() - t0 < 500; i++) {
      const t = performance.now();
      W.frame(0.016);
      done();
      best = Math.min(best, performance.now() - t);
    }
    return best;
  }
  /** How far the resolution may drop, as a share of the full width. */
  get least() {
    return (this.level === 'low' ? 0.5 : 0.62) / (this.W.finer || 1);
  }
  /** A car and its data: { name, build }. Musafir is made of code alone and stands in if Aandhi does not arrive. */
  carModule(name) {
    return (this.carMods[name] ||= import(CARS[name])
      .then(async (m) => {
        await m.load?.('');
        if (m.free) this.frees.add(m.free);
        return { name, build: m.build };
      })
      .catch((e) => {
        console.warn('car', name, String(e).slice(0, 160));
        this.carMods[name] = null;
        if (name === 'musafir') throw e;
        return this.carModule('musafir');
      }));
  }
  /** The other car may have been chosen while the world was loading. */
  matchCar() {
    const want = this.carName;
    this.carName = this.built;
    if (want !== this.built) this.setCar(want);
  }
  tune() {
    const T = this.car.T;
    this.limit = speedProfile({
      top: Math.min(34, T.top * 0.82),
      grip: T.grip || (T.top > 40 ? 7.5 : 4.6),
      accel: Math.min(6, T.accel * 0.62),
      brake: T.top > 40 ? 6.2 : 4.6,
    });
    this.pull = Math.min(6, T.accel * 0.62);
    this.hold = T.top > 40 ? 6.6 : 5;
  }

  // ---------------------------------------------------------------- states
  title() {
    this.state = 'title';
    this.reel = -1;
    this.nextReel();
    this.ui.title();
    this.ui.set({
      quality: this.quality,
      car: this.carName,
      sound: this.soundOn,
      music: this.musicOn,
      auto: this.auto,
    });
    this.fade = 0;
    this.fadeTo = 1;
    this.mark();
  }
  /** Slow establishing shots behind the title. */
  nextReel(R = REEL[(this.reel = (this.reel + 1) % REEL.length)]) {
    if (calm && R.s) return this.nextReel();
    const { dir } = this;
    const over = this.built === 'musafir' ? 1.1 : 0;
    const still = (K) => (calm ? K.slice(0, 1) : K);
    this.now = R;
    this.reelT = 0;
    this.demo = !!R.s;
    this.placeOn(R.s || 0);
    this.hour = R.hour || hourAt(R.s || 0);
    this.W.setHour(this.hour, true);
    if (R.s) this.car.v = this.v = this.limit(R.s);
    dir.go(
      'reel',
      (R.shot && dir[R.shot](R.s, R.time, R.side)) ||
        (R.p
          ? dir.path({ ...R, p: still(R.p), l: still(R.l) })
          : dir.rig(R.a || [2.2, 1.5, 7], calm ? R.a : R.b || [1.4, 1.2, 8], {
              time: R.time,
              aim: [0, 0.62 + over / 2, 0],
            })),
      0,
    );
    dir.fit = R.fit ? [R.fit[0] + over, R.fit[1] + over] : null;
    this.titleCover(true);
  }
  /** Keeps the car in the free part of the window above the name; views of the valley stay where they are. */
  titleCover(cut) {
    const top = this.ui.nameTop?.() || 0.45;
    const bottom = this.now.fit ? clamp(1 - top, 0.3, 0.75) : 0.3;
    this.dir.aside(0, bottom);
    if (cut) this.dir.shift = [0, bottom / 2];
  }
  async start(o = {}) {
    if (this.state !== 'title') return;
    if (NODES[o.at]) this.deepLink = o.at;
    if (o.car && o.car !== this.carName) await this.setCar(o.car);
    if (this.rebuilding) this.queued = o; // another graphics level was chosen meanwhile: first the new world
    if (this.state !== 'title' || this.rebuilding) return;
    this.state = 'cue';
    this.started = performance.now();
    this.sound.setOn(this.soundOn);
    this.sound.setMusic(this.musicOn);
    this.sound.start().then(() => {
      this.sound.car(this.carName);
      this.sound.play('depart', 0.8);
    });
    this.ui.cinema();
    this.trace.set(0, 0);
    const b = this.back; // kept until the drive goes on: the page may be loaded again before that
    if (b && !this.deepLink) {
      await this.dark();
      this.demo = false;
      this.placeOn(b.s);
      this.hour = hourAt(b.s);
      this.W.setHour(this.hour, true);
      this.recall(b.visited);
      await this.open(this.upcoming()?.id);
      this.back = null;
      this.state = 'drive';
      this.ui.playing();
      this.lens();
      this.dir.hold = 9;
      this.fadeTo = 1;
      return;
    }
    if (this.deepLink) {
      const id = this.deepLink;
      this.deepLink = null;
      await this.dark();
      await this.open(id);
      this.demo = false;
      this.travelTo(id);
      if (b) this.recall(b.visited);
      this.back = null;
      this.state = 'drive';
      this.ui.playing();
      this.lens();
      this.dir.hold = 9;
      this.fadeTo = 1;
      return;
    }
    await this.dark();
    if (!shaders.aside) await this.open(this.upcoming()?.id);
    this.demo = false;
    this.placeOn(0);
    this.hour = hourOf('start');
    this.W.setHour(this.hour, true);
    this.dir.go('intro', this.dir.path(innerWidth < innerHeight ? INTRO_TALL : INTRO));
    this.car.lightsOn = 0; // the lamps come on while everybody watches: see flare()
    this.W.snap = true;
    this.fadeTo = 1;
    await sleep(calm ? 600 : 2700);
    if (this.state !== 'cue') return;
    this.lens();
    this.dir.hold = 4.5;
    this.ui.playing();
    await sleep(350);
    if (this.state === 'cue') this.state = 'drive';
  }
  /** The stops seen before the page was loaded again count on. */
  recall(ids) {
    this.visited = new Set(ids);
    for (const id of ids) this.W.stops[id]?.visit?.(this.W, true);
    this.W.roads.progress(this.visited, this.upcoming()?.id);
  }
  /** The way back is no longer wanted. */
  clearOffer() {
    if (this.offered) this.ui.toast('');
    this.offered = false;
  }
  /** Arrived somewhere worth stopping for. */
  async visit(id) {
    if (this.state !== 'drive') return;
    this.clearOffer();
    this.state = 'stop';
    this.here = id;
    this.brakeFor = null;
    this.input.look.x = this.input.look.y = 0;
    this.stack = chain(id);
    this.current = id;
    const first = !this.visited.has(id);
    const st = this.W.stops[id];
    if (st?.wait) shaders.first(st.made);
    this.visited.add(id);
    this.sound.play('arrive', 0.7);
    if (st) this.dir.go('reading', this.dir.reading(id), calm ? 0 : 1.9);
    this.W.roads.progress(this.visited, this.upcoming()?.id);
    await sleep(calm ? 0 : 750);
    if (this.here !== id) return;
    if (first) st?.visit?.(this.W, calm);
    await sleep(calm ? 0 : 650);
    if (this.here !== id || this.state !== 'stop') return;
    this.ui.arrive(id);
    this.card = true;
  }
  /** Leave the stop and carry on. */
  leave() {
    if (this.paused) {
      this.pause(false);
      return;
    }
    if (this.state !== 'stop') return;
    const id = this.here;
    this.here = null;
    this.card = false;
    this.ui.depart();
    this.input.look.x = this.input.look.y = 0;
    this.sound.play('depart', 0.6);
    if ((NODES[id].kind === 'end' && !this.free) || (this.visited.size >= STOP_LIST.length && !this.done)) {
      this.finale();
      return;
    }
    this.state = 'drive';
    this.soft = 1.3;
    if (!this.auto) this.railed = this.glide = false;
    else if (!this.board(true)) this.home(this.s);
    this.lens(calm ? 0 : 'swing');
    this.dir.hold = 3.6;
  }
  async finale() {
    this.state = 'finale';
    this.done = true;
    this.ui.cinema();
    const time = 13;
    const c = this.W.cam.position;
    const F = innerWidth < innerHeight ? FINALE_TALL : FINALE;
    const near = Math.hypot(c.x - F.p[0][0], c.z + F.p[0][2]) < 120;
    if (!near || calm) {
      await this.dark();
      if (this.state !== 'finale') return;
      this.hour = hourOf('contact');
      this.W.setHour(this.hour, true);
    } // the last stop may have been one of the morning: the show needs the night
    this.finT = 0;
    this.fadeTo = 1;
    this.dir.go(
      'finale',
      this.dir.path(calm ? { ...F, p: F.p.slice(3), l: F.l.slice(3), fov: F.fov[1] } : F),
      near && !calm ? 2.6 : 0,
    );
    if (!near || calm) this.W.snap = true;
    if (!calm) this.W.stops.contact?.finale?.(STOP_LIST.map((id) => [2.6 + PUSH[id] / 560, NODES[id].x, -NODES[id].n]));
    this.sound.play('page', 0.4);
    const id = (this.ending = {});
    await sleep(calm ? 2500 : time * 1000 - 2500);
    if (this.ending === id) this.wrap();
  }
  /** The end screen, once. */
  wrap() {
    if (this.state !== 'finale' || !this.ending) return;
    this.ending = null;
    this.card = false;
    this.ui.finish({ seconds: Math.round(this.clock), visited: this.visited });
  }
  async again() {
    this.halt = this.jumping; // a jump that still waits for its stop is off
    this.next = null;
    this.clearOffer();
    this.quit();
    await this.dark();
    this.quit(); // the car may have rolled into a stop meanwhile
    this.W.stops.contact?.rest?.();
    this.free = this.ui.roaming = false;
    this.goalId = null;
    this.visited.clear();
    this.clock = 0;
    this.done = false;
    this.auto = true;
    this.trace.set(0, 0);
    this.placeOn(0);
    this.hour = hourOf('start');
    this.W.setHour(this.hour, true);
    this.W.roads.progress(this.visited, 'iiit');
    this.state = 'drive';
    this.lens();
    this.dir.hold = 4.5;
    this.ui.playing();
    this.ui.set({ auto: true });
    this.fadeTo = 1;
  }
  /** The whole valley, no route and a clock that keeps running: a new morning at the summit. */
  async roam() {
    this.clearOffer();
    this.quit();
    await this.dark();
    this.quit(); // the car may have rolled into a stop meanwhile
    this.W.stops.contact?.rest?.();
    this.free = this.ui.roaming = true;
    this.goalId = null;
    this.hour = 6.5;
    this.W.setHour(6.5, true);
    this.railed = false;
    this.trace.set(0, 0);
    this.auto = false;
    this.ui.set({ auto: false });
    this.ui.playing();
    this.state = 'drive';
    this.lens();
    this.fadeTo = 1;
  }
  /** No longer at a stop: closes its card, and one that is about to open stays shut. */
  quit() {
    this.here = null;
    this.card = false;
    this.ui.depart();
  }
  async skip() {
    const n = this.upcoming();
    if (n) this.jump(n.id);
    else if (this.state === 'stop') this.leave();
  }
  /** Fast travel: a short blackout, then rolling towards the stop. */
  async jump(id) {
    if (!NODES[id] || this.state === 'title' || this.state === 'cue') return;
    if (this.jumping) {
      this.next = id; // on the way to another stop: the last choice counts
      this.halt = false;
      return;
    }
    this.jumping = true;
    this.clearOffer();
    this.sound.play('whoosh', 0.6);
    this.quit();
    this.ui.playing();
    await this.dark();
    do {
      id = this.next || id;
      this.next = null;
      await this.open(id);
    } while (this.next);
    if (this.halt) {
      this.halt = this.jumping = false; // again() has the wheel
      return;
    }
    this.quit();
    this.trace.set(0, 0);
    if (this.state === 'finale') {
      // from the end screen back to a stop that was missed: once all are seen, the show comes again
      this.W.stops.contact?.rest?.();
      this.ending = null;
      this.done = this.visited.size >= STOP_LIST.length;
    }
    this.travelTo(id);
    this.state = 'drive';
    this.lens();
    this.dir.hold = 30;
    this.fadeTo = 1;
    this.jumping = false;
  }
  travelTo(id) {
    const s = Math.max(0, (PUSH[id] ?? 0) - 62);
    this.placeOn(s);
    this.car.v = this.v = Math.min(14, this.limit(s));
    this.hour = hourAt(PUSH[id] ?? 0);
    this.W.setHour(this.hour, true);
    this.visited.delete(STOP_LIST.includes(id) && this.replay ? id : '');
    this.goalId = STOP_LIST.includes(id) ? id : null;
    if (this.goalId) this.railed = true; // the last metres drive themselves, also with the autopilot off
  }
  dark() {
    this.fadeTo = 0;
    return sleep(340);
  }

  // ---------------------------------------------------------------- driving
  placeOn(s) {
    const p = pointAt(s);
    this.s = s;
    this.v = 0;
    this.railed = this.auto;
    this.glide = false;
    this.offset = this.brakeFor = this.near = null;
    this.car.place(p.x, p.z, p.yaw, this.W.env);
    this.W.force = this.W.snap = true;
    this.mark();
  }
  /** The stop the drive is heading for: the next unvisited one ahead, otherwise the first one missed. */
  upcoming() {
    if (this.goalId && this.goalId !== this.here) return { id: this.goalId, s: PUSH[this.goalId] };
    const ahead = STOP_LIST.find((id) => !this.visited.has(id) && PUSH[id] >= this.s - 1);
    const id = ahead || STOP_LIST.find((k) => !this.visited.has(k));
    return id ? { id, s: PUSH[id] } : null;
  }
  /**
   * Where the car is on the route. Roads are used twice, so look only between the last stop and the next one, unless
   * the driver has gone on: 80 metres along a later stretch.
   */
  spot() {
    const c = this.car;
    const n = this.upcoming();
    if (!n) return locate(c.x, c.z, c.yaw, { near: this.s });
    const to = n.s;
    const from = Math.max(0, ...STOP_LIST.filter((k) => this.visited.has(k) && PUSH[k] < to).map((k) => PUSH[k]));
    const q = locate(c.x, c.z, c.yaw, { near: this.s, from, to });
    const r = q.off > 12 && locate(c.x, c.z, c.yaw, { near: this.ahead ?? this.s, from: to });
    if (!r || r.off > 25) this.ahead = null;
    else if (r.off < 9 && r.s > to + 20) {
      this.ahead ??= r.s;
      if (r.s > this.ahead + 80) {
        this.ahead = null;
        const missed = STOP_LIST.filter((id) => !this.visited.has(id) && PUSH[id] >= to && PUSH[id] < r.s);
        this.ui.missed(missed);
        return r;
      }
    }
    return q;
  }
  /** Note the progress made by hand. */
  follow() {
    const q = this.spot();
    this.off = q.off;
    if (q.off < 25) this.s = q.s;
    if (this.goalId && this.s > PUSH[this.goalId] + 20) this.goalId = null;
    return q;
  }
  /** Autopilot takes the wheel and glides back onto the line, if that is close and nothing stands in between. */
  board(quiet) {
    if (this.railed) return true;
    const c = this.car;
    const q = this.follow();
    const to = this.upcoming()?.s ?? LENGTH;
    if (q.off > 9 || q.turn > 1.2 || q.s > to + 2 || this.saving) return false;
    const s = Math.max(0, q.s + Math.max(0, c.v) * 0.25);
    const p = pointAt(s);
    const o = {
      x: c.x - p.x,
      z: c.z - p.z,
      yaw: wrap(c.yaw - p.yaw),
      t: 0,
      d: clamp(1.2 + q.off * 0.28 + q.turn, 1.2, 4),
    };
    for (let i = 0; i <= 8; i++) {
      const k = 1 - smooth(i / 8);
      const w = pointAt(Math.min(LENGTH, s + (i / 8) * o.d * (Math.max(0, c.v) + o.d)), _p);
      if (this.W.env.hit(w.x + o.x * k, w.z + o.z * k, i ? 1.05 : 1.3)) return false;
    }
    this.s = s;
    this.offset = o;
    this.v = Math.max(0, c.v);
    this.railed = true;
    this.brakeFor = null;
    if (!quiet) this.ui.toast('Autopilot');
    return true;
  }
  /** A short blackout, then the car stands on the road at s. */
  home(s, text) {
    if (this.saving || this.jumping) return;
    this.saving = true;
    this.offered = false;
    this.ui.toast(text, 2600);
    this.dark().then(() => {
      this.saving = false;
      this.fadeTo = 1;
      if (this.state !== 'drive') return; // it rolled into a stop meanwhile
      this.placeOn(s);
      this.wet = 0;
      this.lens();
    });
  }
  /** Back to the place where the car left the road. */
  rescue(text) {
    if (this.state === 'drive') this.home(this.s, text);
  }
  /**
   * Nobody has touched the controls for a while. On the road the autopilot takes over. Further out it offers the way
   * back, and after some more seconds it fetches the car, unless the visitor has stopped to look around.
   */
  idle() {
    const { input, car } = this;
    const { held, idle } = input.look;
    const rest = Math.min(input.since, held ? 0 : idle);
    const gazing = idle < 60 && Math.abs(car.v) < 1;
    if (rest < (gazing ? 9 : 4) || this.saving || this.board()) return;
    const next = this.upcoming();
    if (this.off < 9) this.home(this.s, 'Autopilot');
    else if (rest > 13 && !gazing) {
      if (this.ahead == null || !next) this.home(this.s, 'Back to the road');
      else this.home(Math.max(0, next.s - 60), 'Back for ' + STOPS[next.id].sign); // on a road further along
    } else if (!this.offered) {
      this.offered = true;
      this.ui.toast('Off the route', 0, { label: 'Take me back', key: 'T', go: () => this.rescue() });
    }
  }
  drive(dt) {
    const { car, W, input } = this;
    const env = W.env;
    const n = this.upcoming();
    const goal = n ? n.s : LENGTH - 2;
    if (input.active && this.railed) {
      this.railed = this.glide = false;
      this.offset = null;
      if (this.dir.kind !== 'chase' && this.dir.kind !== 'hood') this.lens();
    }
    if (this.railed) {
      if (n && goal < this.s - 2) {
        this.home(Math.max(0, goal - 60), 'Back for ' + STOPS[n.id].sign);
        return;
      } // what is left lies behind: travel there
      const left = Math.max(0, goal - this.s);
      const b = this.hold;
      const want = this.glide
        ? 0
        : Math.min(this.limit(this.s), Math.sqrt(2 * b * left * 0.92) + (left > 0.4 ? 0.35 : 0));
      const dv = clamp(want - this.v, -(this.glide ? 4 : b * 1.5) * dt, this.pull * dt * (this.soft > 0 ? 0.35 : 1));
      this.soft -= dt;
      this.v = Math.max(0, this.v + dv);
      this.s = Math.min(goal, this.s + this.v * dt);
      const p = pointAt(this.s, _p);
      let { x, z, yaw } = p;
      if (this.offset) {
        const o = this.offset;
        o.t += dt / o.d;
        if (o.t >= 1) this.offset = null;
        else {
          const k = 1 - o.t * o.t * (3 - 2 * o.t);
          x += o.x * k;
          z += o.z * k;
          yaw += o.yaw * k;
        }
      }
      car.rail(dt, x, z, yaw, this.v, p.curve, env);
      if (n && left < 0.6 && this.v < 0.8) {
        this.goalId = null;
        this.visit(n.id);
      } else if (!n && left < 1) this.home(0); // nothing left to visit: another lap, for the view
      // autopilot switched off on the move: roll to a halt on the road, then hand over
      if (this.glide && this.v < 0.3) this.railed = this.glide = false;
    } else {
      const inp = input.out;
      if (this.brakeFor) {
        // a stop is ahead: the car halts by itself, even with a foot on the accelerator
        inp.throttle = Math.abs(car.v) > 0.5 ? -0.6 * Math.sign(car.v) : 0;
        inp.hand = false;
      }
      const m = Math.max(1, Math.ceil(dt / 0.0084));
      for (let i = 0; i < m; i++) car.drive(dt / m, inp, env);
      if (car.bump > 2.5) {
        this.dir.shake = Math.min(1.4, car.bump * 0.12);
        this.sound.play('thud', clamp(car.bump / 12, 0.2, 1));
      }
      car.bump = 0;
      this.stuck = Math.abs(inp.throttle) > 0.5 && Math.abs(car.v) < 0.6 ? (this.stuck || 0) + dt : 0;
      if (this.stuck > 2.5) {
        this.stuck = -20;
        this.ui.toast('Stuck?', 6000, { label: 'Take me back', key: 'T', go: () => this.rescue() });
      }
      if (input.active) this.clearOffer();
      if (car.land > 2.2) this.dir.shake = Math.min(1, car.land * 0.16);
      car.land = 0;
      this.v = car.v;
      this.follow();
      this.wet = env.height(car.x, car.z) < -0.55 ? this.wet + dt : 0;
      if (this.wet > 1.1) {
        this.wet = -9;
        this.rescue('Too deep. Back to the road');
      }
      if (Math.max(Math.abs(car.x), Math.abs(car.z)) > 500 && !this.saving) {
        this.rescue('The valley ends here');
      }
      this.near = null;
      for (const id of STOP_LIST) {
        const v = NODES[id];
        const d = Math.hypot(car.x - v.x, -car.z - v.n);
        if (!this.visited.has(id)) {
          if (d < v.R + 11.5) this.brakeFor = id;
          else if (this.brakeFor === id && d > v.R + 16) this.brakeFor = null;
        } else if (d < v.R + 14 && Math.abs(car.v) < 5) this.near = id; // its card can be opened again
      }
      if (this.brakeFor) {
        const id = this.brakeFor;
        car.v *= Math.exp(-dt * 3.2);
        if (Math.abs(car.v) < 0.9) {
          this.brakeFor = null;
          this.railed = false;
          this.visit(id);
        }
      } else if (this.auto) this.idle();
    }
    this.clock += dt;
    const st = this.railed ? stateAt(this.s + 0.7) : this.where();
    this.stack = st.stack;
    if (st.top !== this.current) {
      this.sound.play(NODES[st.top].parent === this.current ? 'push' : 'pop', 0.35);
      this.current = st.top;
    }
    if (this.free) this.hour = (this.hour + dt * (this.hour > 20.5 || this.hour < 5 ? 0.07 : 0.018)) % 24;
    else this.hour += clamp(hourAt(this.s) - this.hour, -0.5 * dt, 0.5 * dt);
    this.returning = st.returning;
  }
  where() {
    let best = null;
    let bd = 1e9;
    const c = this.car;
    for (const id in NODES) {
      const v = NODES[id];
      const d = Math.hypot(c.x - v.x, -c.z - v.n) - (v.R || 6);
      if (d < bd) {
        bd = d;
        best = id;
      }
    }
    const q = stateAt(this.s);
    return bd < 12 ? { ...q, top: best, stack: chain(best) } : { ...q, top: this.current, stack: chain(this.current) };
  }
  /** Remember where we are for a rebuild or reload. */
  mark() {
    this.saved = { s: this.s, visited: [...this.visited] };
  }

  // ---------------------------------------------------------------- one-shot actions
  act(name) {
    if (this.rebuilding) return;
    if (name === 'next') {
      if (this.state === 'title') this.start();
      else if (this.state === 'stop') {
        if (this.card) this.leave();
      } else if (this.state === 'finale' && this.finT > 2.5)
        this.wrap(); // not with the key press that began it
      else if (this.state === 'drive' && !this.railed && this.near) {
        this.car.v = 0;
        this.visit(this.near);
      }
    } else if (name === 'camera') this.nextView();
    else if (name === 'car') this.setCar(this.carName === 'aandhi' ? 'musafir' : 'aandhi');
    else if (name === 'rescue') this.rescue();
  }
  nextView() {
    if (this.state !== 'drive') return;
    const L = ['film', 'chase', 'far', 'hood', 'seat'];
    this.view = L[(L.indexOf(this.view) + 1) % L.length];
    this.ui.toast(
      {
        film: 'Camera: film crew',
        chase: 'Camera: behind the car',
        hood: 'Camera: bonnet',
        seat: "Camera: driver's seat",
        far: 'Camera: high',
      }[this.view],
    );
    this.lens(0.5);
    this.dir.hold = 7;
  }
  /** Where on the route the car will be, t seconds after it leaves a stop. */
  soon(t) {
    if (!this.railed) return this.s;
    const a = 0.35 * this.pull; // it pulls away gently
    const u = Math.max(0, t - 1.3);
    t -= u;
    return this.s + (a * t * t) / 2 + a * t * u + (this.pull * u * u) / 2;
  }
  /**
   * Go to the camera the driver has chosen. blend: seconds, or 'swing' after a stop. Lenses fixed to the car are cut
   * to, not flown to.
   */
  lens(blend = 0) {
    const v = this.view;
    const on = v === 'hood' || v === 'seat';
    if (on) this.dir.go('hood', this.dir.hood(v === 'seat'));
    else {
      const shot = this.dir.chase({ near: v === 'far' ? 1.9 : 1 });
      blend === 'swing' ? this.dir.depart('chase', shot, (t) => this.soon(t)) : this.dir.go('chase', shot, blend);
    }
  }
  /** Take the other car; the last choice counts. Resolves when it stands there. */
  async setCar(name) {
    if (!this.swap) {
      if (this.state === 'loading' || this.rebuilding) this.carName = name;
      if (this.carName === name) return;
    }
    this.wish = name;
    await (this.swap ||= this.swapCar());
  }
  async swapCar() {
    while (this.wish !== this.carName && !this.dead && !this.rebuilding && (await this.change(this.wish)));
    this.swap = null;
    this.ui.set({ car: this.carName });
  }
  /** One change of the car. False: it did not come, and nothing else was chosen meanwhile. */
  async change(name) {
    const m = await this.carModule(name).catch(() => null);
    const c = this.car;
    // its shaders first: the picture must not stop for them
    const ok =
      m &&
      !this.rebuilding &&
      m.name !== this.carName &&
      (await this.wait(this.W.want([c.model(m.build).group]), 'car', () => this.wish !== name));
    if (ok) {
      const p = c.root.position;
      for (let i = 0; i < 26; i++)
        this.W.fx.emit({
          x: p.x + (Math.random() - 0.5) * 3,
          y: p.y + 0.4 + Math.random(),
          z: p.z + (Math.random() - 0.5) * 3,
          vx: (Math.random() - 0.5) * 3,
          vy: 1 + Math.random(),
          vz: (Math.random() - 0.5) * 3,
          size: 0.8,
          grow: 2.4,
          life: 0.9,
          color: [0.8, 0.76, 0.7],
          alpha: 0.35,
          drag: 2,
          rise: 0.4,
        });
      c.use(m.build);
      c.pose(0, this.W.env);
      this.carName = this.built = m.name;
      this.tune();
      this.sound.car(m.name);
      this.sound.play('whoosh', 0.5);
      if (this.state === 'title') {
        this.reel = -1;
        this.nextReel();
        this.fadeTo = 1;
      }
    }
    if (!ok && this.rebuilding) this.carName = this.wish;
    return ok || this.wish !== name;
  }
  async setQuality(q) {
    this.quality = q;
    this.ui.set({ quality: q });
    const pick = () => (this.quality === 'auto' ? this.best : this.quality);
    // a build that is running looks at the choice again when it is done
    if (this.state === 'loading' || this.rebuilding || pick() === this.level) return;
    this.rebuilding = true;
    this.sound.suspend('build');
    while (this.waits) await sleep(20); // a jump that waits for its stop is finished first
    const keep = { state: this.state, here: this.here, s: this.s, hour: this.hour };
    await this.dark();
    try {
      do {
        this.level = pick();
        this.scale = 1;
        this.ui.progress(0.05, 'graphics');
        await sleep(30);
        this.drop();
        this.hour = keep.hour;
        this.s = keep.s;
        await this.build();
      } while (pick() !== this.level);
    } catch (e) {
      if (!(await this.gone())) {
        console.error('rebuild', e);
        this.dead = true;
        this.ui.fail('The new graphics level could not be loaded. Reload to drive again; the résumé still works.', {
          why: this.why(String(e?.message || e).slice(0, 160)),
        });
      }
    }
    if (this.dead) {
      this.rebuilding = false;
      return;
    }
    this.ui.progress(1);
    this.rebuilding = false;
    this.sound.resume('build');
    this.W.roads.progress(this.visited, this.upcoming()?.id);
    for (const id of this.visited) this.W.stops[id]?.visit?.(this.W, true);
    this.fadeTo = 1;
    this.last = performance.now();
    if (keep.state === 'title') {
      this.title();
      const o = this.queued;
      this.queued = null;
      if (o) this.start({ at: o.at }); // without its car: another one may have been chosen since
    } else if (keep.state === 'stop' && keep.here) {
      this.state = 'stop';
      this.here = keep.here;
      this.dir.go('reading', this.dir.reading(keep.here));
      this.ui.playing();
      this.ui.arrive(keep.here);
      this.card = true;
    } else {
      this.state = 'drive';
      this.ui.playing();
      this.lens();
      this.dir.hold = 8;
    }
    const { hop, redo } = this;
    this.hop = this.redo = null;
    if (/leave|skip/.test(redo)) {
      if (!this.paused) this[redo]();
    } else if (redo) {
      this.ui.depart();
      this[redo]();
    } else if (hop) this.jump(hop);
    this.matchCar();
    if (this.paused) this.fade = 1; // behind an open dialog nothing moves
    this.reveal();
  }
  pause(b) {
    this.paused = b;
    if (b) {
      shaders.hush = false; // see settle(): the picture stands still, a good time for shaders
      this.sound.suspend('paused');
    } else {
      this.sound.resume('paused');
      this.last = performance.now();
    }
  }
  resize() {
    if (!this.W?.post || !innerWidth || !innerHeight) return;
    this.W.setSize(innerWidth, innerHeight, devicePixelRatio, this.scale);
    this.W.force = true; // no picture yet: the build looks at the window itself
    if (this.state === 'title') this.titleCover(true);
    this.ui.resized();
    // the phone was turned, or its bars came or went: the stops have a view for each case
    const at = this.state === 'stop' && this.dir.kind === 'reading' && this.here;
    if (at && this.dir.shot.view !== this.dir.view(at))
      this.dir.go('reading', this.dir.reading(at), this.paused ? 0 : Math.max(0.6, this.dir.left));
    // the new size has wiped the picture, and behind an open dialog nobody else would paint it again
    if (this.paused)
      this.once ||= requestAnimationFrame(() => {
        this.once = 0;
        if (!this.paused || this.dead || this.rebuilding) return;
        this.dir.update(0, innerWidth, innerHeight);
        this.W.snap = true;
        this.W.frame(0);
      });
  }

  // ---------------------------------------------------------------- sound
  play(name, x, y, z, vol) {
    const c = this.W.cam;
    const dx = x - c.position.x;
    const dy = y - c.position.y;
    const dz = z - c.position.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    if (d > 260) return;
    _v.set(1, 0, 0).applyQuaternion(c.quaternion);
    this.sound.play(name, vol, clamp((dx * _v.x + dy * _v.y + dz * _v.z) / d, -1, 1), d);
  }
  listen(dt) {
    const c = this.car;
    const W = this.W;
    const E = W.env;
    const cam = W.cam.position;
    const off = clamp((E.road(c.x, c.z) + 0.4) / 0.8, 0, 1);
    this.senseT = (this.senseT || 0) - dt;
    if (this.senseT < 0) {
      this.senseT = 0.25;
      let wet = 0;
      let trees = 0;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.283;
        for (const d of [12, 30, 60]) if (E.height(cam.x + Math.cos(a) * d, cam.z + Math.sin(a) * d) < 0) wet += 1 / d;
      }
      const L = E.cols.get(Math.floor(cam.x / 8) * 4096 + Math.floor(cam.z / 8));
      trees = L ? Math.min(1, L.length / 6) : 0;
      let fall = 1e9;
      for (const [x, n] of W.roads.streamPts || []) fall = Math.min(fall, Math.hypot(x - cam.x, -n - cam.z));
      this.sense = { water: clamp(wet * 2.2, 0, 1), stream: clamp(1 - fall / 55, 0, 1), forest: trees };
    }
    this.sound.frame(dt, {
      v: c.v,
      throttle: c.throttle,
      brake: c.brake,
      slip: c.slip,
      off,
      hour: this.hour,
      night: U.uNight.value,
      ...this.sense,
      fire: this.here === 'contact' || this.here === 'codechef' ? 1 : 0,
      height: cam.y,
      paused: this.paused,
      inCard: !!this.card,
      cockpit: this.dir.kind === 'hood',
    });
    if (this.sound.pop && c.m.exhausts) for (const e of c.m.exhausts) this.flame(e);
  }

  /**
   * A short tongue of flame that stays on the pipe while the car moves. e: where the pipe ends and which way it points.
   */
  flame(e) {
    const c = this.car;
    const f = c.fwd;
    const m = c.body.matrixWorld;
    _v.set(e[0], e[1], e[2]).applyMatrix4(m);
    _w.set(e[3], e[4] + 0.05, e[5]).transformDirection(m);
    for (let i = 0; i < 5; i++) {
      const q = i * 0.045;
      const v = 1.6 + i * 0.5;
      this.W.fx.emit({
        x: _v.x + _w.x * q,
        y: _v.y + _w.y * q,
        z: _v.z + _w.z * q,
        vx: f.x * c.v + _w.x * v,
        vy: _w.y * v,
        vz: f.z * c.v + _w.z * v,
        size: 0.085 - i * 0.01,
        grow: 0.3,
        life: 0.05 + Math.random() * 0.05 + i * 0.006,
        color: i ? [1, 0.46 - i * 0.05, 0.1] : [0.9, 0.85, 1],
        alpha: 0.85,
        drag: 0,
        wind: 0,
        kind: 1,
        glow: 1,
      });
    }
  }

  // ---------------------------------------------------------------- the frame
  /** The first metres are driven in the shade of the trees: seen from the front, the lamps shine for the lens. */
  flare() {
    const { W, car, dir } = this;
    const first = (this.state === 'cue' || this.state === 'drive') && this.s < 130;
    if (!first && !this.lit) return;
    const M = car.body.matrixWorld;
    const c = W.cam.position;
    const age = dir.kind === 'intro' && !calm ? dir.age - SPARK : 9;
    const k = first ? smoothstep(age, 0, 0.15) * (1 + 1.2 * Math.exp(-age * 3)) * (1 - smoothstep(this.s, 95, 130)) : 0;
    const m = car.m.head;
    m[0].value = lerp(m[1], m[2], Math.max(k, car.lightsOn));
    W.lamps ||= [W.halos.add(0, -99, 0, 0, LAMP, -1), W.halos.add(0, -99, 0, 0, LAMP, -1)];
    for (const [i, h] of car.m.beams.entries()) {
      _v.set(h[0], h[1], h[2] - 0.06).applyMatrix4(M);
      const d = Math.hypot(c.x - _v.x, c.z - _v.z) || 1;
      const front = ((c.x - _v.x) * -Math.sin(car.yaw) + (c.z - _v.z) * -Math.cos(car.yaw)) / d;
      W.halos.set(W.lamps[i], _v.x, _v.y, _v.z, (dir.kind === 'intro' ? 1 : 0.6) * k * smoothstep(front, 0.3, 0.95));
    }
    this.lit = first;
  }
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    if (this.dead || this.rebuilding || document.hidden || !innerWidth || !innerHeight) return;
    if (!this.due(now)) return;
    const gap = now - this.last;
    if (gap < 2) return;
    this.last = now;
    if (this.paused) {
      this.pace(0);
      return;
    }
    const dt = Math.min(0.05, gap / 1000);
    if (!this.parked) this.update(dt);
    this.settle();
    this.W.frame(dt);
    this.pace(gap);
  }
  /**
   * One picture per refresh up to 119 Hz, every second refresh from 120 Hz, every third from 180 Hz: always at least 60
   * a second.
   */
  due(now) {
    const R = this.rate || (this.rate = { t: now, d: [], k: 1, skip: 0 });
    const d = now - R.t;
    R.t = now;
    if (d > 3) R.d.push(d);
    if (R.d.length >= 40) {
      R.d.sort((a, b) => a - b);
      R.k = Math.max(1, Math.floor(1000 / R.d[12] / 60 + 0.06));
      R.beat = Math.min(R.beat || 1e3, R.d[2]);
      R.d.length = 0;
    }
    if (++R.skip < R.k) return false;
    R.skip = 0;
    return true;
  }
  update(dt) {
    const { W, car, dir, input } = this;
    input.update(dt);
    if (this.state === 'drive') this.drive(dt);
    else if (this.demo) {
      const v = (this.v = this.limit(this.s));
      const p = pointAt((this.s = Math.min(LENGTH, this.s + v * dt)), _p);
      car.rail(dt, p.x, p.z, p.yaw, v, p.curve, W.env);
    } else if (this.railed) {
      const v = (this.v = Math.max(0, this.v - 2.4 * dt));
      const p = v ? pointAt((this.s = Math.min(LENGTH, this.s + v * dt)), _p) : car;
      car.rail(dt, p.x, p.z, p.yaw, v, 0, W.env);
    } else {
      car.v *= Math.exp(-dt * 6);
      car.pose(dt, W.env);
      car.apply(dt);
    }
    if (this.state === 'title') {
      const R = this.now;
      if (this.reelT > R.time) {
        this.nextReel();
        this.fadeTo = 1;
      } else if (this.reelT > R.time - 0.4) this.fadeTo = 0;
      this.reelT += dt;
      this.trace.set(R.trace ? this.reelT * 460 : 0, R.trace || 0, 0.35);
    }
    if (this.state === 'finale') {
      this.finT += dt;
      this.trace.set(calm ? 9999 : Math.max(0, this.finT - 2.6) * 560, smoothstep(this.finT, 2, 3.4), 0.7);
    }
    if (this.state === 'drive' && this.railed && this.view === 'film') {
      const n = this.upcoming();
      let ring = false;
      for (const id in NODES) {
        const v = NODES[id];
        if (v.R && Math.hypot(car.x - v.x, -car.z - v.n) < v.R + 14) ring = true;
      }
      dir.edit(this.s, (n ? n.s : LENGTH) - this.s, !ring);
    }
    W.setHour(this.hour);
    const night = U.uNight.value;
    const on = clamp(night * 1.6 + (this.hour < 6.6 ? 0.4 : 0), 0, 1);
    // facing the lens of the opening, their beam would bleach the road
    car.lights(this.state === 'stop' || this.state === 'finale' || dir.kind === 'intro' ? 0 : on, dt);
    this.flare();
    car.dust(dt, W.env);
    this.fade += (this.fadeTo - this.fade) * Math.min(1, dt * 11);
    if (Math.abs(this.fade - this.fadeTo) < 0.004) this.fade = this.fadeTo;
    W.post.u.uFade.value = this.fade;
    W.focusOn = this.state === 'drive' || this.demo ? car.root.position : null;
    const cover =
      this.state === 'finale'
        ? this.ui.finCover()
        : this.card
          ? this.ui.cover?.() || {
              right: innerWidth > 820 ? Math.min(0.42, 470 / innerWidth) : 0,
              bottom: innerWidth > 820 ? 0 : 0.5,
            }
          : { right: 0, bottom: 0 };
    if (this.state !== 'title' && !this.demo) {
      dir.aside(cover.right, cover.bottom);
      dir.fit = null;
    }
    dir.update(dt, innerWidth, innerHeight);
    this.listen(dt);
    if (this.state === 'drive' || this.state === 'stop') {
      const n = this.state === 'stop' ? this.upcomingAfter() : this.upcoming();
      const H = this.hudState || (this.hudState = { car: {} });
      H.stack = this.stack || ['start'];
      H.visited = this.visited;
      H.current = this.current;
      H.next = n?.id || null;
      const far = n && (n.s < this.s - 1 || (!this.railed && this.off > 25));
      H.dist = n ? (far ? Math.hypot(car.x - NODES[n.id].x, -car.z - NODES[n.id].n) : n.s - this.s) : 0;
      H.open = this.state === 'drive' && !this.railed ? this.near : null;
      H.line =
        this.state === 'stop'
          ? 1
          : this.returning
            ? 5
            : NODES[this.current].children.length &&
                Math.hypot(car.x - NODES[this.current].x, -car.z - NODES[this.current].n) <
                  (NODES[this.current].R || 6) + 8
              ? 2
              : 3;
      H.speed = Math.abs(car.v) * 3.6;
      H.auto = this.railed && !this.glide && this.state === 'drive';
      H.car.x = car.x;
      H.car.n = -car.z;
      H.car.yaw = car.yaw;
      this.ui.hud(H);
    }
  }
  /** What the sign shows while a card is open. The last stop leads nowhere but to the end. */
  upcomingAfter() {
    if (NODES[this.here]?.kind === 'end') return null;
    const id =
      STOP_LIST.find((k) => !this.visited.has(k) && PUSH[k] > this.s) || STOP_LIST.find((k) => !this.visited.has(k));
    return id ? { id, s: PUSH[id] } : null;
  }
  /**
   * Keep the picture smooth: lower the resolution a notch when frames keep running long, raise it again when there is
   * room.
   */
  pace(gap) {
    const P = this.p || (this.p = { t: 0, n: 0, sum: 0, good: 0, bad: 0, tries: 0, wait: 2 });
    if (!gap || gap > 400) {
      P.t = P.n = P.sum = 0;
      return;
    }
    P.n++;
    P.sum += gap;
    P.t += gap;
    if (P.t < 1500) return;
    const avg = P.sum / P.n;
    P.t = P.n = P.sum = 0;
    this.ms = avg;
    if (P.wait-- > 0) return;
    if (this.rate?.beat > 28 && this.cost < 22) return; // a 30 Hz screen, not a slow machine
    if (avg > 21.5) {
      P.good = 0;
      if (this.scale <= this.least || (++P.bad < 3 && avg < 60)) return;
      this.scale = Math.max(this.least, this.scale * clamp(17 / avg, 0.72, 0.92));
      P.bad = 0;
      P.wait = 1;
      P.tries++;
      this.resize();
    } else {
      P.bad = 0;
      if (avg > 17.4 || this.scale >= 1 || P.tries > 5) {
        P.good = 0;
        return;
      }
      if (++P.good > 3) {
        this.scale = Math.min(1, this.scale * 1.1);
        P.good = 0;
        P.wait = 1;
        this.resize();
      }
    }
  }
  /** Run the game for some seconds without drawing (tests). */
  sim(sec, dt = 1 / 60) {
    for (let t = 0; t < sec; t += dt) {
      this.update(dt);
      this.W.frame(dt, { draw: false });
    }
    return `s ${this.s.toFixed(1)} v ${this.car.v.toFixed(1)} ${this.state} ${this.railed ? 'auto' : 'manual'} ${this.dir.kind} ${this.current} h ${this.hour.toFixed(2)}`;
  }
  /** A handle for tests, and the place on the route, noted in case the page is loaded again. */
  expose() {
    window.GAME = this;
    window.GAME_READY = true;
    // a stop named in the address comes first, but only once: loaded again, the page goes on from where the visitor was
    const d = place.get();
    if (!this.deepLink || d?.link === this.deepLink) this.carryOn(d);
    if (this.back) this.deepLink = null;
    const keep = () => place.set(this.place());
    addEventListener('pagehide', keep);
    document.addEventListener('visibilitychange', () => document.hidden && keep());
  }
  /** Where the visitor is on the route, for a page that is loaded again: { s, visited, link }, or null. */
  place() {
    if (this.back) return this.back;
    const on = /drive|stop/.test(this.state) && !this.free && !this.done && this.s > 30;
    return on ? { s: this.s, visited: [...this.visited], link: location.hash.slice(1) } : null;
  }
  /** Offer to go on from such a place. */
  carryOn(d) {
    if (!Array.isArray(d?.visited) || !(d.s > 5) || this.state !== 'title') return;
    const visited = d.visited.filter((id) => STOP_LIST.includes(id));
    if (visited.length >= STOP_LIST.length) return;
    this.back = { s: Math.min(d.s, LENGTH - 60), visited, link: d.link };
    this.ui.carryOn(visited);
  }
}

const LEVELS = Object.keys(PRESETS); // from low to ultra
const lowerOf = (a, b) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))];
const lower = (l) => ({ ultra: 'high', high: 'medium' })[l] || 'low';
const _p = {};
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const chain = (id) => {
  const p = [];
  for (let k = id; k; k = NODES[k].parent) p.unshift(k);
  return p;
};

/**
 * Behind the title: the car at the arch (a to b: right, up, back of it), short drives from place s on the route, which
 * also sets the hour, and slow flights over the valley (p, l: [x, height, n]). fit: metres that must be in the picture,
 * so the car keeps its size in any window.
 */
const REEL = [
  { a: [5.0, 1.7, 6.3], b: [3.0, 1.35, 7.7], time: 7, fit: [5.8, 2.5] },
  { s: 1790, shot: 'beside', side: 1, time: 7, fit: [5.9, 2.7] },
  {
    p: [
      [334, 40, 6],
      [300, 38, 14],
      [258, 36, 24],
    ],
    l: [
      [-60, 0, 20],
      [-80, 0, 10],
    ],
    fov: [50, 47],
    time: 12,
    trace: 0.8,
    hour: 9.2,
  },
  { s: 2850, shot: 'beside', side: 1, time: 7, fit: [5.9, 2.7] },
  { s: 3440, shot: 'drone', side: 1, time: 8, fit: [9, 5.6] },
  { a: [-4.1, 0.95, -6.6], b: [-1.9, 0.8, -7.6], time: 8, fit: [5.4, 2.3] },
  {
    p: [
      [84, 13, 52],
      [40, 9, 34],
      [-8, 7, 16],
    ],
    l: [
      [-300, 34, -120],
      [-310, 34, -120],
    ],
    fov: 46,
    time: 10,
    hour: 17.6,
  },
  { s: 436, a: [3.4, 2.5, 9.5], b: [1.6, 2.0, 11], time: 8, fit: [8, 4.6] },
  {
    p: [
      [-446, 62, 52],
      [-428, 60, 22],
      [-414, 57, -8],
    ],
    l: [
      [60, 0, -40],
      [70, 0, -70],
    ],
    fov: [50, 46],
    time: 12,
    trace: 0.8,
  },
];
/** The car waiting behind the gate, just before setting off: first the whole gate, then in towards the lamps. */
const INTRO = {
  p: [
    [-286, 1.6, -221.2],
    [-296, 1.25, -218.4],
  ],
  l: [
    [-322, 6.2, -213.2],
    [-326, 6.4, -212.2], // the sign stays whole to the end
  ],
  fov: [40, 33.5],
  time: 3,
};
/** On a tall screen the gate stands lower and less of the empty road shows. */
const INTRO_TALL = {
  ...INTRO,
  l: [
    [-322, 11, -213.2],
    [-326, 8.5, -212.2],
  ],
  fov: [40, 32],
};
/** Seconds into the opening until the headlamps come on, and their colour. */
const SPARK = 0.7;
const LAMP = [1, 0.9, 0.72];
/**
 * The way out: from the campfire back over the valley's western end, until the lit roads lie round the lake in the
 * middle distance, with the ridge, the stars and the northern lights above them.
 */
const FINALE = {
  p: [
    [-414, 112, -60],
    [-476, 146, -44],
    [-566, 176, -18],
    [-656, 200, 4],
  ],
  l: [
    [-250, 24, 0],
    [-150, 26, 0],
    [-70, 48, 0],
    [-40, 62, 0],
  ],
  fov: [52, 50],
  time: 26,
  abs: true,
  out: 2.6,
};
/** The same on a tall screen: further back and with a wider lens, so that both sides of the valley fit. */
const FINALE_TALL = {
  ...FINALE,
  p: [
    [-414, 112, -60],
    [-486, 160, -44],
    [-612, 194, -18],
    [-740, 218, 4],
  ],
  l: [
    [-250, 24, 0],
    [-150, 26, 0],
    [-70, 72, 0],
    [-40, 106, 0],
  ],
  fov: [52, 76],
};

/** A first guess from the graphics chip and the size of the screen; frame timing corrects it from there. */
const game = new Game();
game.boot().catch(async (e) => {
  if (await game.gone()) return; // lost() has said so, or starts over
  console.error(e);
  game.ui.fail('The 3D view could not start here. The résumé works without it.', {
    why: game.why(String(e?.message || e).slice(0, 160)),
  });
});
