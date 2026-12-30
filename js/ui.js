// The page around the game: title, driving signs, stop cards, map, résumé, settings, touch controls.
// Plain DOM, no three.js. The game talks to it through the UI class; it answers only through the `on` callbacks.
import { NODES, EDGES, STOPS as LEAVES, TOUR, pathToRoot } from './graph.js';
import { STOPS, RESUME, PERSON } from './content.js';

const TOTAL = LEAVES.length; // every stop, contact( ) included
const START_M = 1200; // the loading sign counts down from here
const WORK = {
  sky: 'Painting the sky',
  terrain: 'Raising the hills',
  meadows: 'Sowing the meadows',
  forest: 'Planting the forest',
  start: 'Building the start arch',
  life: 'Waking the birds',
  planting: 'Scattering the flowers',
  roads: 'Laying the road',
  pictures: 'Unpacking the pictures',
  car: 'Starting the car',
  compiling: 'Warming up the graphics',
  patience: 'First visit: this takes a little longer',
  again: 'The graphics driver stopped: starting again',
  light: 'Switching on the lights',
  ready: 'Ready',
  graphics: 'Changing the graphics',
  slow: 'Slow connection',
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- small helpers

/** el('div.card#x', { onclick, 'aria-label': … }, child | text | [children]) */
function el(sel, props = {}, kids = []) {
  const [, tag, rest] = /^([a-z0-9]*)(.*)$/i.exec(sel);
  const n = document.createElement(tag || 'div');
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) m[1] === '.' ? n.classList.add(m[2]) : (n.id = m[2]);
  for (const k in props) {
    const v = props[k];
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (k === 'html') n.innerHTML = v;
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [kids].flat(3)) if (c !== null && c !== undefined && c !== false && c !== '') n.append(c);
  return n;
}
const svg = (vb, body, cls = '') =>
  `<svg viewBox="${vb}" class="${cls}" aria-hidden="true" focusable="false">${body}</svg>`;
const ICON = {
  resume: '<path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3"/>',
  map: '<path d="M12 21v-7m0 0L6 9m6 5 6-5"/><circle cx="6" cy="6.5" r="2.5"/><circle cx="18" cy="6.5" r="2.5"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 9.5l5 5m0-5-5 5"/>',
  settings: '<path d="M4 7h9m5 0h2M4 17h2m5 0h9"/><circle cx="15.5" cy="7" r="2.5"/><circle cx="8.5" cy="17" r="2.5"/>',
  help: '<path d="M8.5 9a3.5 3.5 0 1 1 5.2 3.1c-1.1.6-1.7 1.3-1.7 2.4"/><path d="M12 18.4v.1"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  out: '<path d="M8 6h10v10M18 6 7 17"/>',
  arrow: '<path d="M12 20V5M5.5 11.5 12 5l6.5 6.5"/>',
  chev: '<path d="M6 9l6 6 6-6"/>',
};
const icon = (k) => el('span.ic', { html: svg('0 0 24 24', ICON[k]) }).firstChild;
const who = () => el('p.who', {}, whole(`${PERSON.fullName}, ${PERSON.role[0].toLowerCase()}${PERSON.role.slice(1)}`));
const outLink = (l, cls = 'a.btn.line') =>
  el(cls, { href: l.href, target: '_blank', rel: 'noopener' }, [
    l.label,
    icon('out'),
    el('span.sr', {}, ' (opens in a new tab)'),
  ]);
const setText = (n, t) => {
  if (n.textContent !== t) n.textContent = t;
};
const metres = (m) => (m >= 995 ? (m / 1000).toFixed(1) + ' km' : Math.max(0, Math.round(m / 10) * 10) + ' m');
const clock = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const q = s % 60;
  return (h ? h + ' h ' : '') + (h || m ? m + ' min ' : '') + q + ' s';
};
const store = {
  get() {
    try {
      return JSON.parse(localStorage.getItem('uday-drive')) || {};
    } catch {
      return {};
    }
  },
  set(v) {
    try {
      localStorage.setItem('uday-drive', JSON.stringify(v));
    } catch {
      /* private window */
    }
  },
};
/** "SDE-1" must not break after its hyphen. */
const whole = (t) => t.split(/(SDE-1)/).map((s) => (s === 'SDE-1' ? el('span.nb', {}, s) : s));
const typing = (t) => t && t.closest && t.closest('input, select, textarea, button, a, [contenteditable], summary');

function copyButton(label = 'Copy email', cls = 'button.btn.line') {
  const word = el('span', {}, label);
  const b = el(cls, { type: 'button', 'aria-live': 'polite' }, word);
  let t;
  b.addEventListener('click', async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(PERSON.email);
      ok = true;
    } catch {
      const a = el('textarea', { style: 'position:fixed;opacity:0' });
      a.value = PERSON.email;
      (b.closest('dialog') || document.body).append(a);
      a.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        /* shown as text anyway */
      }
      a.remove();
      b.focus();
    }
    word.textContent = ok ? 'Copied' : PERSON.email;
    clearTimeout(t);
    t = setTimeout(() => (word.textContent = label), 2200);
  });
  return b;
}

// ---------------------------------------------------------------- the road tree as a drawing

const dPath = (pts, step) => {
  let d = '';
  for (let i = 0; i < pts.length; i += step)
    d += (i ? 'L' : 'M') + pts[i][0].toFixed(1) + ' ' + (-pts[i][1]).toFixed(1);
  const e = pts[pts.length - 1];
  return d + 'L' + e[0].toFixed(1) + ' ' + (-e[1]).toFixed(1);
};
const reachedBy = (seen) => {
  const r = new Set();
  for (const id of seen) for (const k of pathToRoot(id)) r.add(k);
  return r;
};
// where a label sits next to its node: [dx, dy, anchor]
const LABEL = {
  start: [0, 34, 'middle'],
  learn: [6, 40, 'middle'],
  iiit: [-22, 4, 'end'],
  chess: [2, -28, 'middle'],
  compete: [4, 44, 'middle'],
  leetcode: [-24, 0, 'end'],
  codeforces: [8, -28, 'end'],
  codechef: [-8, -28, 'start'],
  gfg: [-38, -28, 'start'],
  build: [26, 6, 'start'],
  metatradex: [4, 34, 'middle'],
  sponsor: [-22, 6, 'end'],
  work: [0, -30, 'middle'],
  upstox: [8, 34, 'middle'],
  coinswitch: [-6, 36, 'middle'],
  skills: [-28, 0, 'end'],
  contact: [30, 6, 'start'],
};
function mapSVG({ labels = true, box = '-490 -262 900 540', cls = 'treemap' } = {}) {
  const roads = EDGES.map((e) => `<path class="road" data-to="${e.b}" d="${dPath(e.pts, 6)}"/>`).join('');
  const nodes = Object.values(NODES)
    .map((n) => {
      const [dx, dy, a] = LABEL[n.id];
      const junction = n.kind === 'junction';
      const name = junction ? STOPS[n.id].fn : STOPS[n.id].sign;
      const text = labels ? `<text x="${dx}" y="${dy}" text-anchor="${a}">${name}</text>` : '';
      const dot = `<circle r="${junction ? 10 : 12}"/>`;
      return `<g class="node ${n.kind}" data-id="${n.id}" transform="translate(${n.x} ${-n.n})">${dot}${text}</g>`;
    })
    .join('');
  return svg(box, roads + `<path class="trace" pathLength="1" d="${dPath(TOUR.pts, 10)}"/>` + nodes, cls);
}

// ---------------------------------------------------------------- the interface

export class UI {
  static current = null;

  constructor(root, on = {}) {
    UI.current = this;
    this.root = root;
    this.on = on;
    this.tall = innerHeight > innerWidth;
    this.mode = 'loading';
    this.state = {
      quality: 'auto',
      car: 'aandhi',
      sound: true,
      music: true,
      auto: false,
      code: true,
      ...store.get(),
      auto: false,
    };
    this.visited = new Set();
    this.stack = [];
    this.now = null;
    this.card = null;
    this.paused = false;
    this.controls = [];
    this.h = {
      next: undefined,
      dist: undefined,
      speed: -1,
      line: undefined,
      auto: undefined,
      map: 0,
      tour: 0,
      turn: null,
    };
    root.dataset.state = 'loading';
    root.classList.toggle(
      'touch',
      matchMedia('(hover: none) and (pointer: coarse)').matches ||
        (navigator.maxTouchPoints > 0 && !matchMedia('(any-hover: hover)').matches),
    );
    addEventListener(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'touch') root.classList.add('touch');
      },
      { passive: true, capture: true },
    );
    this.live = el('p.sr', { role: 'status', 'aria-live': 'polite' });
    this.elWait = el('p.wait', { hidden: true }, el('span'));
    root.append(this.live, this.elWait);
    this.#title();
    this.#hud();
    this.#card();
    this.#dialogs();
    this.#touch();
    this.#finish();
    this.#keys();
    this.#reflect();
    const hash = () => {
      if (location.hash === '#resume') this.open('resume');
      else if (this.dlg?.id === 'resume') this.close();
    };
    addEventListener('hashchange', hash);
    hash();
  }

  /** True while a dialog (map, résumé, settings, help, pause, error, end screen) has the keyboard. */
  get busy() {
    return !!this.dlg || this.mode === 'finish' || this.mode === 'fail';
  }
  /** True while a stop card is open. The card does not take the driving keys away. */
  get cardOpen() {
    return !!this.card;
  }
  #call(name, ...a) {
    const f = this.on[name];
    if (f) return f(...a);
  }
  #say(t) {
    this.live.textContent = '';
    clearTimeout(this.sayT);
    this.sayT = setTimeout(() => (this.live.textContent = t), 60);
  }

  // -------------------------------------------------------------- 1, 2: loading and title

  #title() {
    const q = (s) => this.root.querySelector(s);
    this.elTitle = q('.title');
    this.elGo = q('.go');
    this.elDist = q('.dist');
    this.elM = q('.dist .m');
    q('.gantry').innerHTML = mapSVG({ labels: true });
    const h1 = q('h1');
    const fit = () => {
      this.free = Math.round(h1.offsetTop + parseFloat(getComputedStyle(h1).paddingTop));
      this.root.style.setProperty('--free', this.free + 'px');
      this.root.classList.toggle('tight', this.free < 150);
    };
    new ResizeObserver(fit).observe(h1);
    new ResizeObserver(fit).observe(q('.band'));
    fit();
    this.elTrace = q('.gantry .trace');
    this.elStep = el('span.step', {}, 'Laying the road');
    this.elDist.append(this.elStep);
    this.elStart = el(
      'button.btn.go-btn',
      { type: 'button', hidden: true, onclick: () => this.#start() },
      'Start driving',
    );
    this.elGo.append(this.elStart);
    const opts = el('div.opts', {}, [this.#choice('car'), this.#choice('sound'), this.#choice('quality')]);
    const key = (k, t) => el('li', {}, [k.map((x) => el('kbd', {}, x)), ' ', t]);
    q('.band').append(
      opts,
      el('ul.keys', { 'aria-label': 'Keyboard' }, [
        key(['W', 'A', 'S', 'D'], 'or arrows to drive'),
        key(['Space'], 'handbrake'),
        key(['Enter'], 'continue'),
        key(['C'], 'camera'),
        key(['V'], 'car'),
        key(['M'], 'map'),
        key(['R'], 'résumé'),
        key(['H'], 'help'),
      ]),
    );
  }
  /** Begin the drive, at a stop if one was chosen on the map. */
  #start(at) {
    if (this.mode !== 'title') return;
    const { quality, car, sound, music } = this.state;
    this.#call('start', { quality, car, sound, music, at });
  }

  /** Loading progress, 0 to 1. `label` names the part being built: a stop, or one of WORK. */
  progress(f, label) {
    if (this.mode === 'fail') return;
    label = WORK[label] || (STOPS[label] ? 'Building ' + STOPS[label].sign : '');
    f = Math.min(1, Math.max(0, f || 0));
    if (this.mode !== 'loading') {
      const on = this.dlg?.d || this.root;
      if (this.elWait.parentNode !== on) on.append(this.elWait); // an open dialog hides everything behind it
      this.elWait.hidden = f >= 1;
      if (label) setText(this.elWait.firstChild, label);
      this.elWait.style.setProperty('--f', f);
      return;
    }
    setText(this.elM, Math.round((START_M * (1 - f)) / 10) * 10 + ' m');
    if (label) setText(this.elStep, label);
    this.elDist.setAttribute('aria-valuenow', Math.round(f * 100));
    this.elTrace.style.strokeDashoffset = 1 - f;
  }
  /** Everything is loaded and the flyover is running: show the start button. */
  title() {
    if (this.mode === 'fail') return; // the road stays closed, whatever was on its way
    this.progress(1);
    this.#mode('title');
    this.elDist.hidden = true;
    this.elStart.hidden = false;
    if (!this.dlg && (document.activeElement === document.body || !document.activeElement))
      this.elStart.focus({ preventScroll: true, focusVisible: false });
    this.#say('Ready to drive.');
  }
  /** The drive has begun (or goes on after the end screen). */
  playing() {
    if (this.mode === 'fail') return;
    this.elFin.hidden = true;
    this.#mode('playing');
    if (!this.dlg) document.activeElement?.blur?.();
    else if (!this.paused) {
      this.paused = true;
      this.#call('pause', true);
    }
  } // a page opened during the opening shot holds the drive
  /** The page was loaded again: offer to go on, with the stops already seen. */
  carryOn(visited) {
    this.elStart.textContent = 'Carry on driving';
    this.visited = new Set(visited);
    this.h.fresh = true;
  }
  /** The camera has the screen to itself: the opening shot and the closing flight. */
  cinema() {
    if (this.mode === 'fail') return;
    this.elFin.hidden = true;
    this.#mode('cinema');
  }
  #mode(m) {
    this.mode = m;
    this.root.dataset.state = m;
    this.elTitle.inert = !(m === 'loading' || m === 'title');
    this.elHud.inert = !(m === 'playing');
    if (m !== 'playing') this.#release();
  }

  // -------------------------------------------------------------- settings shared by title and dialog

  #choice(kind, note) {
    const C = {
      car: [
        'Car',
        [
          ['aandhi', 'Aandhi', 'race coupe'],
          ['musafir', 'Musafir', '4x4'],
        ],
      ],
      quality: [
        'Graphics',
        [
          ['auto', 'Auto'],
          ['low', 'Low'],
          ['medium', 'Medium'],
          ['high', 'High'],
          ['ultra', 'Ultra 4K'],
        ],
      ],
      sound: [
        'Sound',
        [
          [true, 'On'],
          [false, 'Off'],
        ],
      ],
      music: [
        'Music',
        [
          [true, 'On'],
          [false, 'Off'],
        ],
      ],
      auto: [
        'Autopilot',
        [
          [true, 'On'],
          [false, 'Off'],
        ],
      ],
    }[kind];
    const name = kind + '-' + this.controls.length;
    const inputs = [];
    const f = el('fieldset.choice', { 'data-kind': kind }, [
      el('legend', {}, C[0]),
      el(
        'div.seg',
        {},
        C[1].map(([v, t, sub]) => {
          const i = el('input', {
            type: 'radio',
            name,
            value: String(v),
            onchange: () => {
              this.set({ [kind]: v });
              this.#call(kind, v);
            },
          });
          inputs.push([i, v]);
          return el('label', {}, [i, el('span', {}, [t, sub && el('small', {}, sub)])]);
        }),
      ),
      note && el('p.note', {}, note),
    ]);
    this.controls.push([kind, inputs]);
    return f;
  }
  /** Reflect state decided elsewhere. Never calls back. */
  set(s) {
    for (const k in s) if (s[k] !== undefined) this.state[k] = s[k];
    const { quality, car, sound, music, code } = this.state;
    store.set({ quality, car, sound, music, code });
    this.#reflect();
  }
  #reflect() {
    for (const [k, inputs] of this.controls) for (const [i, v] of inputs) i.checked = this.state[k] === v;
    if (this.bSound) {
      const s = this.state.sound;
      this.bSound.replaceChildren(icon(s ? 'sound' : 'mute'));
      this.bSound.setAttribute('aria-label', 'Sound');
      this.bSound.setAttribute('aria-pressed', String(!!s));
      this.bSound.title = s ? 'Sound is on' : 'Sound is off';
    }
    if (this.elCode) {
      this.elCode.classList.toggle('shut', !this.state.code);
      this.bCode.setAttribute('aria-expanded', String(!!this.state.code));
    }
  }

  // -------------------------------------------------------------- 3: driving HUD

  #hud() {
    const round = (k, label, fn, cls = '') =>
      el(
        'button.round' + cls,
        {
          type: 'button',
          'aria-label': label,
          title: label,
          onclick: (e) => {
            fn();
            if (e.detail) e.currentTarget.blur();
          },
        },
        icon(k),
      ); // after a click with the mouse, the keys drive again
    this.elStack = el('ol.stack', { 'aria-label': 'Call stack' });
    this.elNext = el('div.next', { hidden: true }, [
      el('span.turn', { html: svg('0 0 24 24', ICON.arrow) }),
      el('span.to'),
      el('span.far'),
    ]);
    this.elTo = this.elNext.children[1];
    this.elFar = this.elNext.children[2];
    this.elTurn = this.elNext.querySelector('svg');
    this.elAuto = el('p.auto', { hidden: true }, [
      el('b', {}, 'AUTO'),
      el('span.if-keys', {}, 'steer to take over'),
      el('span.if-touch', {}, 'touch a pedal to take over'),
    ]);
    this.elOpen = el('button.opener', { type: 'button', hidden: true, onclick: () => this.#call('open') }, [
      el('span'),
      el('kbd.if-keys', {}, 'Enter'),
    ]);
    this.elToast = el('p.toast', { role: 'status', hidden: true });
    this.bSound = round(
      'sound',
      'Sound',
      () => {
        const v = !this.state.sound;
        this.set({ sound: v });
        this.#call('sound', v);
      },
      '.opt',
    );
    const tools = el('nav.tools', { 'aria-label': 'Game menu' }, [
      round('resume', 'Résumé (R)', () => this.open('resume')),
      round('map', 'Map (M)', () => this.open('map')),
      this.bSound,
      round('settings', 'Settings', () => this.open('settings'), '.opt'),
      round('help', 'Help (H)', () => this.open('help'), '.opt'),
      round('pause', 'Pause (Esc)', () => this.open('pause')),
    ]);
    this.elSpeed = el('b', {}, '0');
    this.cv = el('canvas', { 'aria-hidden': 'true' });
    const dash = el('button.dash', { type: 'button', 'aria-label': 'Open the map', onclick: () => this.open('map') }, [
      this.cv,
      el('span.speed', {}, [this.elSpeed, el('small', {}, 'km/h')]),
    ]);
    const kw = (s) => `<i>${s}</i>`;
    const lines = [
      `${kw('func')} drive(n *Stop) {`,
      '\tvisit(n)',
      `\t${kw('for')} _, next := ${kw('range')} n.Children {`,
      '\t\tdrive(next)',
      '\t}',
      '}',
    ];
    this.elLines = lines.map((h) => el('li', { html: h }));
    this.bCode = el(
      'button.code-top',
      {
        type: 'button',
        'aria-expanded': 'true',
        'aria-controls': 'dfs',
        onclick: (e) => {
          this.set({ code: !this.state.code });
          if (e.detail) e.currentTarget.blur();
        },
      },
      ['Depth-first search', icon('chev')],
    );
    this.elCode = el('section.code', { 'aria-label': 'The search as Go code' }, [
      this.bCode,
      el('ol#dfs', {}, this.elLines),
    ]);
    this.elHud = el('div.hud', { inert: true }, [
      el('div.left', {}, [this.elStack]),
      el('div.mid', {}, [this.elNext, this.elAuto, this.elOpen, this.elToast]),
      tools,
      dash,
      this.elCode,
    ]);
    this.root.append(this.elHud);
    this.bg = el('canvas');
    this.fg = null;
  }

  /** Called every frame. Only touches the DOM when a value really changed. */
  hud(s) {
    const h = this.h;
    const t = performance.now();
    if (s.stack && (s.stack.length !== this.stack.length || s.stack.some((v, i) => v !== this.stack[i])))
      this.#setStack(s.stack);
    if (s.visited && (s.visited.size !== this.visited.size || h.fresh)) {
      this.visited = new Set(s.visited);
      h.fresh = false;
      this.roadsDirty = true;
    }
    if (s.current !== this.now) this.now = s.current;
    if (s.next !== h.next) {
      h.next = s.next;
      const c = STOPS[s.next];
      this.elNext.hidden = !c;
      if (c) {
        setText(this.elTo, NODES[s.next].kind === 'junction' ? c.fn : c.sign);
      }
    }
    if (h.next) {
      const d = metres(s.dist || 0);
      if (d !== h.dist) {
        h.dist = d;
        this.elFar.textContent = d;
      }
    }
    if (s.open !== h.open) {
      h.open = s.open;
      this.elOpen.hidden = !s.open;
      if (s.open) setText(this.elOpen.firstChild, 'Open ' + STOPS[s.open].sign);
    }
    const v = Math.round(Math.abs(s.speed || 0));
    if (v !== h.speed) {
      h.speed = v;
      this.elSpeed.textContent = v;
    }
    const line = typeof s.line === 'string' ? { push: 0, visit: 1, loop: 2, call: 3, pop: 5 }[s.line] : s.line;
    if (line !== h.line) {
      this.elLines[h.line]?.classList.remove('on');
      this.elLines[line]?.classList.add('on');
      h.line = line;
    }
    if (!!s.auto !== h.auto) {
      h.auto = !!s.auto;
      this.elAuto.hidden = !h.auto;
    }
    if (s.car && t - h.map > 66) {
      h.map = t;
      this.#turn(s.car, s.next);
      this.#minimap(s.car, t);
    }
  }

  #setStack(ids) {
    const old = this.stack;
    const rows = [...this.elStack.children].filter((n) => !n.classList.contains('gone'));
    let k = 0;
    while (k < old.length && k < ids.length && old[k] === ids[k]) k++;
    const still = reduced.matches;
    rows.slice(k).forEach((n) => {
      if (still) return n.remove();
      n.classList.add('gone');
      n.addEventListener('animationend', () => n.remove(), { once: true });
      setTimeout(() => n.remove(), 400);
    });
    ids.slice(k).forEach((id, i) => {
      const n = el('li', { 'data-id': id, style: `--i:${i}` }, STOPS[id].fn);
      this.elStack.append(n);
    });
    [...this.elStack.children]
      .filter((n) => !n.classList.contains('gone'))
      .forEach((n, i) => {
        n.classList.toggle('top', i === ids.length - 1);
        n.classList.toggle('old', i < ids.length - 3);
      });
    this.elStack.style.setProperty('--more', `"+${Math.max(0, ids.length - 3)}"`);
    this.elStack.classList.toggle('deep', ids.length > 3);
    const top = NODES[ids[ids.length - 1]];
    if (old.length && ids.length > k && top?.kind === 'junction')
      this.#say(
        `${STOPS[top.id].title}: ` +
          top.children
            .filter((id) => NODES[id].kind !== 'junction')
            .map((id) => STOPS[id].sign)
            .join(', '),
      );
    this.stack = ids.slice();
  }

  // Which way the road goes in the next 28 metres, as one of eight arrows.
  #turn(car, next) {
    const fx = -Math.sin(car.yaw || 0);
    const fn = Math.cos(car.yaw || 0);
    const P = TOUR.pts;
    const N = P.length;
    let best = 1e9;
    let at = 0;
    const scan = (a, b, st) => {
      for (let i = Math.max(1, a); i < Math.min(N - 1, b); i += st) {
        const dx = P[i][0] - car.x;
        const dn = P[i][1] - car.n;
        const tx = P[i + 1][0] - P[i - 1][0];
        const tn = P[i + 1][1] - P[i - 1][1];
        const l = Math.hypot(tx, tn) || 1;
        const c = dx * dx + dn * dn + (1 - (tx * fx + tn * fn) / l) * 40;
        if (c < best) {
          best = c;
          at = i;
        }
      }
    };
    scan(this.h.tour - 60, this.h.tour + 120, 2);
    if (best > 120) {
      best = 1e9;
      scan(1, N, 6);
    }
    this.h.tour = at;
    let gx;
    let gn;
    if (best < 400) {
      const q = P[Math.min(N - 1, at + 56)];
      gx = q[0] - car.x;
      gn = q[1] - car.n;
    } else if (NODES[next]) {
      gx = NODES[next].x - car.x;
      gn = NODES[next].n - car.n;
    } else return;
    const a = (Math.atan2(gx * fn - gn * fx, gx * fx + gn * fn) * 180) / Math.PI;
    const was = this.h.turn; // clockwise from straight ahead
    // a little hysteresis, so it does not flicker
    if (was !== null && Math.abs(((a - was + 540) % 360) - 180) < 30) return;
    const s = Math.round(a / 45) * 45;
    if (s !== was) {
      this.h.turn = s;
      this.elTurn.style.transform = `rotate(${s}deg)`;
    }
  }

  #minimap(car, t) {
    const c = this.cv;
    const r = Math.min(3, devicePixelRatio || 1);
    if (t - (this.h.meas || 0) > 1000 || !this.mw) {
      this.h.meas = t;
      const w = Math.round(c.clientWidth * r);
      const hh = Math.round(c.clientHeight * r);
      if (!w) return;
      if (w !== this.mw || hh !== this.mh) {
        this.mw = c.width = this.bg.width = w;
        this.mh = c.height = this.bg.height = hh;
        this.fg = c.getContext('2d');
        this.roadsDirty = true;
      }
    }
    const w = this.mw;
    const hh = this.mh;
    const k = Math.min(w / 860, hh / 530);
    const ox = w / 2 + 30 * k;
    const oy = hh / 2 - 8 * k;
    const X = (x) => ox + x * k;
    const Y = (n) => oy - n * k;
    if (this.roadsDirty) {
      this.roadsDirty = false;
      const g = this.bg.getContext('2d');
      g.clearRect(0, 0, w, hh);
      g.lineCap = g.lineJoin = 'round';
      const got = reachedBy([...this.visited, ...this.stack]);
      for (const on of [false, true]) {
        g.beginPath();
        for (const e of EDGES)
          if (got.has(e.b) === on)
            e.pts.forEach((p, i) =>
              i ? (i % 5 && i < e.pts.length - 1) || g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])),
            );
        g.strokeStyle = on ? '#f6b40e' : '#8b9196';
        g.lineWidth = (on ? 3 : 2) * r;
        g.stroke();
      }
      for (const id of LEAVES) {
        const n = NODES[id];
        const v = this.visited.has(id);
        g.beginPath();
        g.arc(X(n.x), Y(n.n), 3.6 * r, 0, 7);
        g.fillStyle = v ? '#f6b40e' : '#1b1d1f';
        g.fill();
        g.lineWidth = 1.6 * r;
        g.strokeStyle = v ? '#f6b40e' : '#fff';
        g.stroke();
      }
    }
    const g = this.fg;
    g.clearRect(0, 0, w, hh);
    g.drawImage(this.bg, 0, 0);
    const n = NODES[this.now];
    if (n) {
      const p = reduced.matches ? 0.4 : (t % 1500) / 1500;
      g.beginPath();
      g.arc(X(n.x), Y(n.n), (4 + p * 8) * r, 0, 7);
      g.strokeStyle = `rgba(255,255,255,${1 - p})`;
      g.lineWidth = 2 * r;
      g.stroke();
    }
    g.save();
    g.translate(X(car.x), Y(car.n));
    g.rotate(-(car.yaw || 0));
    g.scale(r, r);
    g.beginPath();
    g.moveTo(0, -8);
    g.lineTo(5.5, 6);
    g.lineTo(0, 3);
    g.lineTo(-5.5, 6);
    g.closePath();
    g.lineWidth = 3;
    g.strokeStyle = '#1b1d1f';
    g.lineJoin = 'round';
    g.stroke();
    g.fillStyle = '#fff';
    g.fill();
    g.restore();
  }

  /** A short message under the sign. ms = 0: until the next one. act: { label, key, go } puts a button beside it. */
  toast(text, ms = 3200, act) {
    clearTimeout(this.toastT);
    this.elToast.hidden = !text;
    if (!text) return;
    const go = () => {
      this.toast('');
      act.go();
    };
    this.elToast.replaceChildren(
      el('span', {}, text),
      act ? el('button', { type: 'button', onclick: go }, [act.label, act.key && el('kbd.if-keys', {}, act.key)]) : '',
    );
    if (ms) this.toastT = setTimeout(() => (this.elToast.hidden = true), ms);
  }
  /** The driver has gone past these stops. */
  missed(ids) {
    if (!ids.length) return;
    const names = ids.map((id) => STOPS[id].sign);
    const last = names.pop();
    const text = names.length > 2 ? ids.length + ' stops' : names.length ? names.join(', ') + ' and ' + last : last;
    this.toast('Passed ' + text, 9000, { label: 'Go back', go: () => this.#call('jump', ids[0]) });
  }

  // -------------------------------------------------------------- 4: stop card

  #card() {
    this.elCard = el('section.stop', { role: 'region', 'aria-labelledby': 'stop-title', hidden: true });
    this.root.append(this.elCard);
    this.elCard.addEventListener('animationend', () => {
      if (!this.card) this.elCard.hidden = true;
    });
  }
  #cardBody(id) {
    const s = STOPS[id];
    const n = this.visited.size;
    const seen = `Visited ${n} of ${TOTAL}`;
    const last = NODES[id].kind === 'end' && !this.roaming;
    const go = el('button.btn.primary', { type: 'button', onclick: () => this.enter() }, [
      last ? 'Finish' : 'Continue',
      el('kbd', {}, 'Enter'),
    ]);
    const body = el('div.stop-body', { tabindex: '-1' }, [
      el('h2#stop-title', { tabindex: '-1' }, s.title),
      el('p.sub', {}, whole(s.sub)),
      s.when && el('p.when', {}, s.when),
      s.stats.length
        ? el(
            'dl.stats',
            { 'data-n': s.stats.length },
            s.stats.map((x) =>
              el('div', {}, [
                el('dt', {}, x.label),
                el(
                  'dd',
                  {},
                  x.n.includes('→')
                    ? [
                        x.n.split('→')[0].trim(),
                        el('span', { html: svg('0 0 30 18', '<path d="M2 9h25M19 2l8 7-8 7"/>') }).firstChild,
                        el('span.sr', {}, ' to '),
                        x.n.split('→')[1].trim(),
                      ]
                    : x.n,
                ),
              ]),
            ),
          )
        : null,
      s.blocks.map((b) =>
        el('div.block', {}, [
          b.h && el('h3', {}, b.h),
          b.p && el('p', {}, b.p),
          b.facts?.length
            ? el(
                'ul.facts',
                {},
                b.facts.map((f) => el('li', {}, f)),
              )
            : null,
        ]),
      ),
      s.email && el('div.mail', {}, [el('a.addr', { href: 'mailto:' + PERSON.email }, PERSON.email), copyButton()]),
      s.links.length
        ? el(
            'div.links',
            {},
            s.links.map((l) => (l.href[0] === '#' ? el('a.btn.line', { href: l.href }, l.label) : outLink(l))),
          )
        : null,
      s.tags.length ? el('p.tags', {}, [el('span.sr', {}, 'Built with '), s.tags.join(', ')]) : null,
    ]);
    const cap = el('header.cap', {}, [
      el('button.grip', {
        type: 'button',
        'aria-label': 'Show more or less of this card',
        onclick: (e) => {
          if (e.detail === 0) this.#sheet(this.elCard.dataset.sheet === 'full' ? 'half' : 'full');
        },
      }),
      el('span.fn', {}, s.fn),
      el('span.seen', {}, [LEAVES.includes(id) && this.visited.has(id) ? icon('tick') : null, seen]),
    ]);
    this.#drag(cap);
    // the keyboard scrolls the card anyway, so this button is for the eye and the mouse only
    const cue = el(
      'button.cue',
      {
        type: 'button',
        tabindex: '-1',
        'aria-hidden': 'true',
        onclick: () => body.scrollBy({ top: 0.8 * body.clientHeight, behavior: reduced.matches ? 'auto' : 'smooth' }),
      },
      ['More', icon('chev')],
    );
    const more = () => {
      const m = body.scrollHeight - body.scrollTop - body.clientHeight > 10;
      body.classList.toggle('more', m);
      cue.hidden = !m;
    };
    body.addEventListener('scroll', more, { passive: true });
    this.bodySize?.disconnect();
    (this.bodySize = new ResizeObserver(more)).observe(body);
    this.elCard.replaceChildren(
      cap,
      body,
      el('footer', {}, [
        cue,
        go,
        LEAVES.some((k) => k !== id && !this.visited.has(k)) &&
          el(
            'button.btn.quiet',
            { type: 'button', onclick: () => this.#skip() },
            last ? 'Stops I missed' : 'Skip ahead',
          ),
      ]),
    );
    return body;
  }
  #sheet(v) {
    this.elCard.dataset.sheet = v;
  }
  /** Phones: the card follows the finger, up to read and down to see the place, and settles at one of three heights. */
  #drag(cap) {
    const card = this.elCard;
    const sizes = () => {
      const css = getComputedStyle(card);
      const part = (k) => (parseFloat(css.getPropertyValue(k)) / 100) * innerHeight;
      const tools = this.root.querySelector('.tools').getBoundingClientRect().bottom;
      return [this.#peek(), part('--half'), Math.min(part('--full'), innerHeight - tools - 8)];
    };
    const settle = (h) => {
      const S = sizes().map((s) => Math.abs(s - h));
      this.#sheet(['peek', 'half', 'full'][S.indexOf(Math.min(...S))]);
    };
    let d = null;
    cap.addEventListener('pointerdown', (e) => {
      if (getComputedStyle(cap).touchAction !== 'none') return; // in a wide window the card stands still
      d = { y: e.clientY, h: card.offsetHeight, way: [[e.timeStamp, e.clientY]] };
      try {
        cap.setPointerCapture(e.pointerId);
      } catch {
        /* gone */
      }
    });
    cap.addEventListener('pointermove', (e) => {
      if (!d || (!d.on && Math.abs(e.clientY - d.y) < 5)) return;
      const S = sizes();
      d.on = true;
      d.now = Math.max(S[0], Math.min(S[2], d.h + d.y - e.clientY));
      d.way = [...d.way.slice(-5), [e.timeStamp, e.clientY]];
      card.style.transition = 'none';
      card.style.maxHeight = d.now + 'px';
      settle(d.now);
    });
    const end = (e) => {
      const g = d;
      d = null;
      if (!g) return;
      card.style.transition = card.style.maxHeight = '';
      if (!g.on) {
        if (e.type === 'pointerup') this.#sheet(card.dataset.sheet === 'full' ? 'half' : 'full');
        return;
      }
      const [a, b] = [g.way[0], g.way[g.way.length - 1]];
      settle(g.now - ((b[1] - a[1]) / Math.max(16, b[0] - a[0])) * 220); // where the swipe would carry it
    };
    cap.addEventListener('pointerup', end);
    cap.addEventListener('pointercancel', end);
  }
  /** Height of the pushed-down card: its heading and the buttons. */
  #peek() {
    const h = this.elCard.firstElementChild.offsetHeight + this.elCard.lastElementChild.offsetHeight;
    this.elCard.style.setProperty('--peek', h + 'px');
    return h;
  }
  /** Open the card for a stop. */
  arrive(id) {
    if (!STOPS[id] || this.mode === 'fail') return;
    this.leaving = false;
    if (LEAVES.includes(id)) this.visited.add(id);
    this.h.fresh = true;
    this.roadsDirty = true;
    this.back = this.card ? this.back : document.activeElement;
    this.card = id;
    this.cardT = performance.now();
    const body = this.#cardBody(id);
    this.elCard.hidden = false;
    this.elCard.classList.remove('out');
    // the address and the links are what one comes for, but a very small window should still show the place
    this.#sheet(STOPS[id].email && innerHeight > 620 ? 'full' : 'half');
    this.#peek();
    this.root.classList.add('at-stop');
    this.#release();
    if (!this.dlg) body.querySelector('h2').focus({ preventScroll: true });
    this.#say(`Visited ${this.visited.size} of ${TOTAL}.`); // the heading has the focus and says where
  }
  /** Close it again. */
  depart() {
    if (!this.card) return;
    this.card = null;
    this.leaving = false;
    this.root.classList.remove('at-stop');
    const had = this.elCard.contains(document.activeElement);
    if (reduced.matches) this.elCard.hidden = true;
    else {
      this.elCard.classList.add('out');
      setTimeout(() => {
        if (!this.card) this.elCard.hidden = true;
      }, 320);
    }
    if (had) {
      document.activeElement.blur();
      if (this.back?.isConnected && this.back !== document.body) this.back.focus({ preventScroll: true });
    }
    this.back = null;
  }
  /** The window has a new size. When the phone is turned, an open map keeps the place of the car in sight. */
  resized() {
    const tall = innerHeight > innerWidth;
    if (tall !== this.tall && this.dlg?.id === 'map')
      this.dlg.d.querySelector('.here')?.scrollIntoView({ block: 'nearest' });
    this.tall = tall;
  }
  /** The part of the window above the name on the title, 0 to 1. */
  nameTop() {
    return this.free / innerHeight;
  }
  /**
   * How much of the window the open card hides, as fractions { right, bottom }, so the camera can frame the rest.
   * Layout read: do not call it more than needed.
   */
  cover() {
    const t = performance.now();
    if (this.cov && t - this.covT < 250 && this.covId === this.card) return this.cov;
    this.covT = t;
    this.covId = this.card;
    if (!this.card) return (this.cov = { right: 0, bottom: 0 });
    const w = this.elCard.offsetWidth;
    const h = this.elCard.offsetHeight;
    return (this.cov =
      w > innerWidth * 0.8
        ? { right: 0, bottom: h / innerHeight }
        : { right: (innerWidth - this.elCard.offsetLeft) / innerWidth, bottom: 0 });
  }
  /** The same for the end screen. On wide windows it stands on the left, which counts as negative. */
  finCover() {
    const f = this.elFin;
    if (f.hidden || !f.offsetWidth) return { right: 0, bottom: 0 };
    const b = (f.firstElementChild || f).getBoundingClientRect();
    return b.width > innerWidth * 0.8 || innerHeight > innerWidth
      ? { right: 0, bottom: 1 - b.top / innerHeight }
      : { right: -b.right / innerWidth, bottom: 0 };
  }
  /**
   * What the Enter key does right now: start on the title, continue on a stop card. Returns true if it did something.
   * Safe to call twice.
   */
  enter() {
    if (this.dlg) return false;
    if (this.mode === 'title') {
      this.#start();
      return true;
    }
    if (this.card) {
      if (!this.leaving) {
        this.leaving = true;
        this.#call('resume');
      }
      return true;
    }
    return false;
  }
  #skip() {
    if (this.leaving) return;
    this.leaving = true;
    this.#call('skip');
  }

  // -------------------------------------------------------------- 5, 6, 8: dialogs

  #dialog(id, title, kids, cls = '') {
    const d = el('dialog.sheet' + cls, { id: 'dlg-' + id, 'aria-labelledby': 'h-' + id }, [
      el('header', {}, [
        el('h2', { id: 'h-' + id, tabindex: '-1' }, title),
        id === 'map' && el('p.note.count'),
        el('button.round.x', { type: 'button', 'aria-label': 'Close', onclick: () => this.close() }, icon('close')),
      ]),
      el('div.in', {}, kids),
    ]);
    d.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (id !== 'fail') this.close();
    });
    d.addEventListener('click', (e) => {
      if (e.target === d && id !== 'fail') this.close();
    });
    this.#native(d);
    this.root.append(d);
    return d;
  }
  // the browser may close a dialog by itself (a second Escape, Android back): keep our state in step
  #native(d) {
    d.addEventListener('close', () => {
      if (this.dlg?.d === d && !d.open) this.close();
    });
  }
  #dialogs() {
    const D = (this.dialogs = {});
    // map
    const tree = (id) => {
      const n = NODES[id];
      const c = STOPS[id];
      const stop = n.kind !== 'junction';
      const b = el(
        'button.leaf',
        { type: 'button', 'data-id': id, 'data-kind': n.kind, onclick: () => this.#jump(id) },
        [el('span.mark', {}, icon('tick')), stop ? c.sign : c.fn, el('span.sr.st')],
      );
      const h = (v) => () => D.map.querySelector(`.node[data-id="${id}"]`)?.classList.toggle('hot', v);
      for (const [e, v] of [
        ['pointerenter', 1],
        ['pointerleave', 0],
        ['focus', 1],
        ['blur', 0],
      ])
        b.addEventListener(e, h(!!v));
      return el('li', {}, [b, n.children.length ? el('ul', {}, n.children.map(tree)) : null]);
    };
    D.map = this.#dialog(
      'map',
      'Map',
      [
        el('div.map-in', {}, [
          el('ul.tree', { 'aria-label': 'Every stop, in driving order' }, tree('start')),
          el('div.map-pic', { html: mapSVG(), 'aria-hidden': 'true' }),
        ]),
      ],
      '.wide',
    );
    D.map.querySelectorAll('.node').forEach((g) => {
      g.addEventListener('click', () => this.#jump(g.dataset.id));
    });
    // settings
    D.settings = this.#dialog('settings', 'Settings', [
      this.#choice('quality', 'Auto picks a level your graphics card can hold. Ultra 4K needs a fast one.'),
      this.#choice('car'),
      this.#choice('sound'),
      this.#choice('music'),
      this.#choice('auto', 'Drives the whole tree for you. Take the wheel at any time.'),
    ]);
    // help
    const row = (k, t) => [
      el(
        'dt',
        {},
        k.map((x) => el('kbd', {}, x)),
      ),
      el('dd', {}, t),
    ];
    D.help = this.#dialog('help', 'How to drive', [
      el(
        'p',
        {},
        'Every roundabout is a function call: its side roads are the stops, and its last exit calls the next chapter. Keep left and take the first exit you have not taken yet: that is a depth-first search of my career.',
      ),
      el(
        'dl.keylist.if-keys',
        {},
        [
          row(['W', '↑'], 'Accelerate'),
          row(['S', '↓'], 'Brake, then reverse'),
          row(['A', 'D', '←', '→'], 'Steer'),
          row(['Space'], 'Handbrake'),
          row(['Enter', 'W'], 'Continue from a stop'),
          row(['C'], 'Change camera'),
          row(['Drag'], 'Look around'),
          row(['V'], 'Change car'),
          row(['T'], 'Back onto the road'),
          row(['M'], 'Map, and jump to a stop'),
          row(['R'], 'Résumé'),
          row(['H'], 'This page'),
          row(['Esc'], 'Pause'),
        ].flat(),
      ),
      el(
        'dl.keylist.if-touch',
        {},
        [
          row(['Left thumb'], 'Drag sideways to steer'),
          row(['Go'], 'Accelerate'),
          row(['Brake'], 'Brake, then reverse'),
          row(['P'], 'Handbrake'),
          row(['Drag the picture'], 'Look around'),
        ].flat(),
      ),
      el(
        'p.note',
        {},
        'In a hurry? The autopilot knows the way, the map jumps to any stop, and the résumé is one plain page.',
      ),
      el(
        'div.row.if-touch',
        {},
        el(
          'button.btn.line',
          {
            type: 'button',
            onclick: () => {
              this.#call('camera');
              this.close();
            },
          },
          'Change camera',
        ),
      ),
    ]);
    // pause
    const item = (t, fn, cls = '') => el('button.btn' + cls, { type: 'button', onclick: fn }, t);
    this.elBack = item('Back onto the road', () => {
      this.close(true);
      this.#call('rescue');
    });
    D.pause = this.#dialog(
      'pause',
      'Paused',
      [
        el('div.menu', {}, [
          item('Keep driving', () => this.close(), '.primary'),
          this.elBack,
          item('Map', () => this.open('map', 'pause')),
          item('Résumé', () => this.open('resume', 'pause')),
          item('Settings', () => this.open('settings', 'pause')),
          item('Help', () => this.open('help', 'pause')),
          item('Drive again from the start', () => {
            this.close(true);
            this.#again();
          }),
        ]),
      ],
      '.slim',
    );
    // résumé
    D.resume = el(
      'dialog.resume',
      { id: 'dlg-resume', 'aria-labelledby': 'h-resume' },
      resumePage(() => this.close()),
    );
    D.resume.addEventListener('cancel', (e) => {
      e.preventDefault();
      this.close();
    });
    this.#native(D.resume);
    this.root.append(D.resume);
    addEventListener('click', (e) => {
      const a = e.target.closest?.('a[href="#resume"]');
      if (a) {
        e.preventDefault();
        this.open('resume');
      }
    });
  }
  #jump(id) {
    this.close(true);
    if (this.mode === 'title') this.#start(id);
    else this.#call('jump', id);
  }
  /** Open 'map', 'resume', 'settings', 'help' or 'pause'. */
  open(id, from) {
    const d = this.dialogs[id];
    if (!d || this.dlg?.id === id) return;
    if (this.dlg) {
      if (this.dlg.id === 'resume') this.#plainAddress();
      this.dlg.d.close();
    } else {
      // opened with the mouse, a button does not get the focus back: the next press of Space or Enter belongs to the
      // drive
      const a = document.activeElement;
      this.focusBack = /^(BUTTON|A)$/.test(a?.tagName) && !a.matches(':focus-visible') ? null : a;
    }
    if (id === 'map') this.#mapState();
    this.elBack.hidden = !!this.card; // at a stop the car is on the road
    this.dlg = { id, d, from };
    if (d.showModal) d.showModal();
    else d.setAttribute('open', '');
    d.scrollTop = 0;
    this.#release();
    d.querySelector({ resume: '.page', pause: '.primary' }[id] || 'h2').focus({ preventScroll: true });
    d.scrollTop = 0;
    if (id === 'map') d.querySelector('.here')?.scrollIntoView({ block: 'nearest' });
    if (id === 'resume' && location.hash !== '#resume')
      try {
        history.pushState({ resume: 1 }, '', '#resume');
      } catch {
        /* sandboxed */
      }
    if (this.mode === 'playing' && !this.paused) {
      this.paused = true;
      this.#call('pause', true);
    }
  }
  close(all = false) {
    if (!this.dlg) return;
    const { id, d, from } = this.dlg;
    if (id === 'resume' && location.hash === '#resume')
      try {
        if (history.state?.resume) history.back();
        else this.#plainAddress();
      } catch {
        /* sandboxed */
      }
    if (d.contains(this.elWait)) this.root.append(this.elWait);
    if (from && !all) return this.open(from);
    d.close?.();
    d.removeAttribute('open');
    this.dlg = null;
    if (this.mode === 'fail') return this.#showFail();
    const f = this.focusBack;
    this.focusBack = null;
    if (f?.isConnected && f !== document.body && !f.closest('[inert],[hidden]')) f.focus({ preventScroll: true });
    else if (this.mode === 'title') this.elStart.focus({ preventScroll: true, focusVisible: false });
    else document.activeElement?.blur?.();
    if (this.paused) {
      this.paused = false;
      this.#call('pause', false);
    }
  }
  /** Take #resume out of the address without a step in the history. */
  #plainAddress() {
    if (location.hash !== '#resume') return;
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch {
      /* sandboxed */
    }
  }
  #mapState() {
    const D = this.dialogs.map;
    const got = reachedBy([...this.visited, ...this.stack]);
    setText(D.querySelector('.count'), `Visited ${this.visited.size} of ${TOTAL}. Choose a stop to go there.`);
    D.querySelectorAll('.leaf').forEach((b) => {
      const id = b.dataset.id;
      const v = this.visited.has(id);
      const here = id === this.now;
      b.classList.toggle('done', v);
      b.classList.toggle('here', here);
      b.querySelector('.st').textContent = (v ? ', visited' : '') + (here ? ', you are here' : '');
      here ? b.setAttribute('aria-current', 'location') : b.removeAttribute('aria-current');
    });
    D.querySelectorAll('.road').forEach((p) => p.classList.toggle('on', got.has(p.dataset.to)));
    D.querySelectorAll('.node').forEach((g) => {
      g.classList.toggle('on', this.visited.has(g.dataset.id));
      g.classList.toggle('here', g.dataset.id === this.now);
    });
  }

  // -------------------------------------------------------------- 7: the end

  #finish() {
    this.elFin = el('section.fin', { 'aria-labelledby': 'fin-h', hidden: true });
    this.root.append(this.elFin);
  }
  /** The end screen: { seconds, visited } where visited is a number or a Set. */
  finish({ seconds = 0, visited = this.visited } = {}) {
    if (this.mode === 'fail') return;
    this.depart();
    const n = typeof visited === 'number' ? visited : (visited.size ?? visited.length);
    this.elFin.replaceChildren(
      el('div.fin-in', {}, [
        el('p.ret', {}, 'return 0;'),
        el('h2#fin-h', { tabindex: '-1' }, n >= TOTAL ? 'Traversal finished' : 'End of the road'),
        who(),
        el('dl', {}, [
          el('div', {}, [el('dt', {}, 'Stops visited'), el('dd', {}, `${n} of ${TOTAL}`)]),
          el('div', {}, [el('dt', {}, 'Time'), el('dd', {}, clock(seconds))]),
        ]),
        el('div.mail', {}, [el('a.btn.primary', { href: 'mailto:' + PERSON.email }, PERSON.email), copyButton()]),
        el('div.links', {}, [
          PERSON.links.slice(0, 2).map((l) => outLink(l, 'a')),
          el('a', { href: '#resume' }, 'Résumé'),
        ]),
        el('div.acts', {}, [
          n < TOTAL &&
            el(
              'button.btn.line',
              { type: 'button', onclick: () => this.#call('skip') },
              `Stops I missed (${TOTAL - n})`,
            ),
          el('button.btn.line', { type: 'button', onclick: () => this.#again() }, 'Drive again'),
          el(
            'button.btn.line',
            {
              type: 'button',
              onclick: () => {
                this.elFin.hidden = true;
                this.#call('roam');
              },
            },
            'Free roam',
          ),
        ]),
      ]),
    );
    this.elFin.hidden = false;
    this.#mode('finish');
    if (!this.dlg) this.elFin.querySelector('h2').focus({ preventScroll: true });
  }
  #again() {
    this.elFin.hidden = true;
    this.depart();
    this.visited = new Set();
    this.h.fresh = true;
    this.roadsDirty = true;
    this.#call('again');
  }

  // -------------------------------------------------------------- 8: touch

  #touch() {
    const T = (this.tv = { throttle: 0, steer: 0, hand: 0 });
    const send = () => this.#call('touch', { ...T });
    const knob = el('i');
    const stick = el('div.stick', { 'aria-hidden': 'true' }, knob);
    let sid = null;
    let cx = 0;
    let half = 1;
    const move = (e) => {
      const v = Math.max(-1, Math.min(1, (e.clientX - cx) / half));
      T.steer = Math.abs(v) < 0.06 ? 0 : Math.sign(v) * Math.pow(Math.abs(v), 1.3);
      knob.style.transform = `translateX(${v * half}px)`;
      send();
    };
    stick.addEventListener('pointerdown', (e) => {
      sid = e.pointerId;
      stick.setPointerCapture(sid);
      const r = stick.getBoundingClientRect();
      half = (r.width - knob.offsetWidth) / 2 || 1;
      cx = r.left + r.width / 2;
      stick.classList.add('on');
      move(e);
    });
    stick.addEventListener('pointermove', (e) => {
      if (e.pointerId === sid) move(e);
    });
    const up = (e) => {
      if (e && e.pointerId !== sid) return;
      sid = null;
      T.steer = 0;
      knob.style.transform = '';
      stick.classList.remove('on');
      send();
    };
    for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(k, up);
    const held = { go: 0, brake: 0 };
    const pedal = (cls, label, set) => {
      const b = el('div.pedal.' + cls, { 'aria-hidden': 'true' }, label);
      const f = (v) => (e) => {
        if (e.type === 'pointerdown') b.setPointerCapture(e.pointerId);
        b.classList.toggle('on', !!v);
        set(v);
        T.throttle = held.go - held.brake;
        send();
      };
      b.addEventListener('pointerdown', f(1));
      for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(k, f(0));
      return b;
    };
    this.elTouch = el('div.pads', {}, [
      stick,
      el('div.pedals', {}, [
        pedal('hand', 'P', (v) => (T.hand = v)),
        pedal('brake', el('span', {}, 'Brake'), (v) => (held.brake = v)),
        pedal('gas', el('span', {}, 'Go'), (v) => (held.go = v)),
      ]),
    ]);
    this.elTouch.addEventListener('contextmenu', (e) => e.preventDefault());
    this.elHud.append(this.elTouch);
    this.release = () => {
      if (!T.throttle && !T.steer && !T.hand) return;
      T.throttle = T.steer = T.hand = held.go = held.brake = 0;
      sid = null;
      knob.style.transform = '';
      this.elTouch.querySelectorAll('.on').forEach((n) => n.classList.remove('on'));
      send();
    };
  }
  #release() {
    this.release?.();
  }

  // -------------------------------------------------------------- keyboard

  #keys() {
    addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const want = { m: 'map', r: 'resume', h: 'help' }[k];
      if (this.mode === 'fail' && k !== 'r') return;
      if (want && !e.repeat && (want === 'resume' || this.mode !== 'loading')) {
        if (want === 'map' && !/title|playing|finish/.test(this.mode) && !this.dlg) return;
        e.preventDefault();
        if (this.dlg?.id === want) this.close();
        else this.open(want, this.dlg?.from);
        return;
      }
      if (k === 'escape' && !this.dlg && this.mode === 'playing') {
        e.preventDefault();
        this.open('pause');
        return;
      }
      if (this.dlg) return;
      if (k === 'enter' && !e.repeat && (!typing(e.target) || (this.mode === 'title' && e.target.type === 'radio'))) {
        if (this.enter()) e.preventDefault();
        return;
      }
      if (this.card && k === 'w' && !e.repeat && performance.now() - this.cardT > 600) {
        this.enter();
        return;
      } // stepping on it means: drive on
      const by = { pagedown: 0.8, pageup: -0.8, arrowdown: 0.25, arrowup: -0.25, ' ': 0.8 }[k];
      if (this.card && by && !(k === ' ' && /^(BUTTON|A)$/.test(e.target.tagName))) {
        const b = this.elCard.querySelector('.stop-body');
        b.scrollBy({ top: by * b.clientHeight, behavior: reduced.matches ? 'auto' : 'smooth' });
        e.preventDefault();
      }
    });
  }

  // -------------------------------------------------------------- 9: when 3D is not possible

  /**
   * No WebGL2, a lost context, or the 3D code did not arrive. `why`: a line for whoever looks into it, `again`: seconds
   * until the page tries again by itself.
   */
  fail(message, { why, again } = {}) {
    this.depart();
    const back = this.dialogs.resume?.querySelector('.back');
    if (back) back.textContent = 'Back'; // there is no drive to go back to
    this.elFin.hidden = this.elWait.hidden = true;
    this.#mode('fail');
    this.elFail?.remove();
    this.elFail = el(
      'section.fail',
      { 'aria-labelledby': 'fail-h' },
      el('div.fin-in', {}, [
        el('p.ret', {}, 'Road closed'),
        el('h2#fail-h', { tabindex: '-1' }, 'The drive cannot run here'),
        el(
          'p',
          {},
          /résumé/.test(message || '')
            ? message
            : (message ? message.replace(/\.?$/, '. ') : '') +
                'The drive needs WebGL 2 and a working graphics driver. Nothing is lost: everything on the road is also in the résumé.',
        ),
        el('div.acts', {}, [
          el('a.btn.primary', { href: '#resume' }, 'Read the résumé'),
          (this.elAgain = el('button.btn.line', { type: 'button', onclick: () => location.reload() }, 'Try again')),
        ]),
        why && el('p.why', {}, 'Details: ' + why),
        who(),
        el('div.links', {}, [
          el('a', { href: 'mailto:' + PERSON.email }, PERSON.email),
          PERSON.links.slice(0, 2).map((l) => outLink(l, 'a')),
        ]),
      ]),
    );
    this.root.append(this.elFail);
    if (!this.dlg) this.#showFail();
    this.#say('The drive cannot run here. The résumé is available.');
    if (!again) return;
    const end = performance.now() + again * 1000;
    const count = () => {
      const s = Math.max(0, Math.ceil((end - performance.now()) / 1000));
      if (!s && !this.dlg) return location.reload(); // but not while somebody reads the résumé
      setText(this.elAgain, `Trying again in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
      setTimeout(count, 500);
    };
    count();
  }
  #showFail() {
    this.focusBack = null;
    this.elFail?.querySelector('.primary').focus({ preventScroll: true });
  }
}

// ---------------------------------------------------------------- 6: the résumé, as a page

function resumePage(back) {
  const item = (i) =>
    el('article.item', {}, [
      el('p.when', {}, i.when),
      el('div.what', {}, [
        el('h3', {}, i.t),
        el('p.role', {}, i.role),
        i.note && el('p.rnote', {}, i.note),
        i.points?.length
          ? el(
              'ul',
              {},
              i.points.map(([b, t]) => el('li', {}, [b && el('b', {}, b), b && ' ', t])),
            )
          : null,
        i.tags && el('p.rtags', {}, i.tags),
        i.link &&
          el('a', { href: i.link.href, target: '_blank', rel: 'noopener' }, [
            i.link.label,
            el('span.sr', {}, ` (${i.t}, opens in a new tab)`),
          ]),
      ]),
    ]);
  const section = (s) =>
    el('section.sec', {}, [
      el('h2', {}, s.h),
      s.items?.map(item),
      s.ratings &&
        el(
          'ul.ratings',
          {},
          s.ratings.map((r) =>
            el('li', {}, [
              el('b', {}, r.n),
              el('a', { href: r.href, target: '_blank', rel: 'noopener' }, [
                r.t,
                el('span.sr', {}, ' (opens in a new tab)'),
              ]),
              el('span', {}, r.note),
            ]),
          ),
        ),
      s.rows &&
        el(
          'dl.skills',
          {},
          s.rows.map(([a, b]) => el('div', {}, [el('dt', {}, a), el('dd', {}, b)])),
        ),
    ]);
  return [
    el('div.bar', {}, [
      el('button.btn.back.line', { type: 'button', onclick: back }, 'Back to the drive'),
      PERSON.pdf
        ? el('a.btn.line.print', { href: PERSON.pdf, download: '' }, 'Download as PDF')
        : self === top &&
          el('button.btn.line.print', { type: 'button', onclick: () => print() }, 'Print or save as PDF'),
      copyButton('Copy email', 'button.btn.primary'),
    ]), // a page inside a frame may not print
    el('div.page', { tabindex: '-1' }, [
      el('header.top', {}, [
        el('h1#h-resume', {}, PERSON.fullName),
        el('p.summary', {}, whole(RESUME.summary)),
        el('p.reach', {}, [
          el('span', {}, PERSON.place),
          el('a', { href: 'mailto:' + PERSON.email }, PERSON.email),
          PERSON.links.map((l) =>
            el('a', { href: l.href, target: '_blank', rel: 'noopener' }, [
              l.label,
              el('span.sr', {}, ' (opens in a new tab)'),
            ]),
          ),
        ]),
      ]),
      RESUME.sections.map(section),
    ]),
  ];
}
