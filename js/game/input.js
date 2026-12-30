// Everything the driver can touch: keyboard, on-screen pedals, gamepad. Produces one { throttle, steer, hand } and
// named actions.
const AXES = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'hand',
};
const ACTIONS = {
  Enter: 'next',
  NumpadEnter: 'next',
  KeyC: 'camera',
  KeyV: 'car',
  KeyT: 'rescue',
  Backspace: 'rescue',
};

export class Input {
  /** act(name) receives one-shot actions; blocked() says whether a dialog owns the keyboard. */
  constructor(target, { act, blocked }) {
    this.down = new Set();
    this.touch = { throttle: 0, steer: 0, hand: false };
    this.steer = 0;
    this.since = 1e9;
    this.look = { x: 0, y: 0, held: false, idle: 1e9 };
    this.pad = { throttle: 0, steer: 0, hand: false };
    this.buttons = [];
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '');
    addEventListener('keydown', (e) => {
      // a key the interface has used is not ours
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      const axis = AXES[e.code];
      const action = ACTIONS[e.code];
      // Space presses the focused button
      if (blocked() || (e.code === 'Space' && /^(BUTTON|A|SUMMARY)$/.test(e.target?.tagName || ''))) return;
      if (axis) {
        this.down.add(axis);
        e.preventDefault();
      }
      if (action && !e.repeat) {
        // let a focused button do its own thing
        if (action === 'next' && /^(BUTTON|A)$/.test(e.target?.tagName || '')) return;
        act(action);
        e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => {
      const axis = AXES[e.code];
      if (axis) this.down.delete(axis);
    });
    addEventListener('blur', () => this.down.clear());
    this.act = act;
    this.blocked = blocked;
    this.attach(target);
  }
  /** Dragging on the picture looks around. Called again when the canvas is replaced. */
  attach(target) {
    const { look } = this;
    let p = null; // the finger or mouse that drags
    look.held = false;
    target.addEventListener('pointerdown', (e) => {
      if (p || e.button) return;
      p = { id: e.pointerId, x: e.clientX, y: e.clientY };
      target.setPointerCapture?.(e.pointerId);
    });
    target.addEventListener('pointermove', (e) => {
      if (e.pointerId !== p?.id) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      if (!look.held && Math.hypot(dx, dy) < 4) return; // a tap is not a look
      look.held = true;
      look.x += dx * 0.0042;
      look.y += dy * 0.0032;
      look.idle = 0;
      p.x = e.clientX;
      p.y = e.clientY;
    });
    const end = (e) => {
      if (e.pointerId !== p?.id) return;
      p = null;
      look.held = false;
    };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }
  readPad() {
    const g = navigator.getGamepads
      ? [...navigator.getGamepads()].find((q) => q && q.connected && q.mapping === 'standard')
      : null;
    const p = this.pad;
    if (!g) {
      p.throttle = p.steer = 0;
      p.hand = false;
      return;
    }
    const dead = (v) => (Math.abs(v) < 0.12 ? 0 : v);
    const b = (i) => g.buttons[i]?.value || 0;
    p.steer = dead(g.axes[0] || 0);
    p.throttle = b(7) - b(6);
    p.hand = b(1) > 0.5 || b(5) > 0.5;
    [
      [0, 'next'],
      [3, 'camera'],
      [2, 'car'],
      [8, 'rescue'],
    ].forEach(([i, name]) => {
      const on = b(i) > 0.5;
      if (on && !this.buttons[i] && !this.blocked()) this.act(name);
      this.buttons[i] = on;
    });
    if (Math.abs(g.axes[2] || 0) > 0.15 || Math.abs(g.axes[3] || 0) > 0.15) {
      this.look.x -= dead(g.axes[2]) * 0.03;
      this.look.y -= dead(g.axes[3]) * 0.02;
      this.look.idle = 0;
    }
  }
  /** Call once per frame. Steering from keys eases in and out so the car does not twitch. */
  update(dt) {
    this.readPad();
    const d = this.down;
    const t = this.touch;
    const p = this.pad;
    const key = (d.has('right') ? 1 : 0) - (d.has('left') ? 1 : 0);
    const rate = key ? (Math.sign(key) === -Math.sign(this.steer) ? 9 : 3.6) : 5.5;
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, key - this.steer));
    const clamp = (x) => Math.max(-1, Math.min(1, x));
    const out = this.out || (this.out = {});
    out.throttle = clamp((d.has('up') ? 1 : 0) - (d.has('down') ? 1 : 0) + t.throttle + p.throttle);
    out.steer = clamp(this.steer + t.steer + p.steer);
    out.hand = d.has('hand') || t.hand || p.hand;
    const busy =
      d.size > 0 ||
      Math.abs(t.throttle) > 0.05 ||
      Math.abs(t.steer) > 0.05 ||
      t.hand ||
      Math.abs(p.throttle) > 0.05 ||
      p.steer !== 0 ||
      p.hand;
    this.since = busy ? 0 : this.since + dt;
    const l = this.look;
    l.idle += dt;
    l.y = Math.max(-0.5, Math.min(0.9, l.y));
    if (!l.held && l.idle > 1.6) {
      const k = Math.min(1, dt * 2.2);
      l.x += (Math.round(l.x / (Math.PI * 2)) * Math.PI * 2 - l.x) * k;
      l.y -= l.y * k;
    }
    return out;
  }
  /** True while the person is actually driving. */
  get active() {
    return this.since < 0.05;
  }
}
