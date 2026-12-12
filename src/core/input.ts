/** Keyboard / mouse / gamepad → abstract actions. Touch gets a virtual stick. */

export type Btn = 'fire' | 'melee' | 'dash' | 'reload' | 'swap' | 'focus' | 'pause' | 'mute' | 'pickup' | 'crouch';

const KEYMAP: Record<Btn, string[]> = {
  fire: ['Mouse0'],
  melee: ['Mouse2', 'KeyF'],
  dash: ['ShiftLeft', 'ShiftRight', 'Space'],
  reload: ['KeyR'],
  swap: ['KeyQ'],
  focus: ['KeyE'],
  pause: ['Escape', 'KeyP'],
  mute: ['KeyM'],
  pickup: ['KeyG'],
  crouch: ['KeyC', 'ControlLeft'],
};

const MOVE_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
]);

export class Input {
  private held = new Set<string>();
  private downEdge = new Set<string>();
  private upEdge = new Set<string>();
  /** Keys pressed since the last consume, for one-shot actions that must not
   *  drop when two presses land in the same frame. */
  private queuedDown = new Set<string>();

  /** Pointer position in CSS pixels relative to the canvas. */
  px = 0;
  py = 0;
  /** Set true once the pointer moves, so we know whether to use mouse aim. */
  hasPointer = false;
  usingTouch = false;

  /** Virtual stick output (-1..1) from touch. */
  stickX = 0;
  stickY = 0;
  stickActive = false;
  stickOrigin = { x: 0, y: 0 };
  /** Virtual aim/fire from the right half of the screen. */
  touchAimX = 0;
  touchAimY = 0;
  touchFiring = false;
  /** Right-half aim touch: active flag + its current position (CSS px). */
  aimActive = false;
  aimPX = 0;
  aimPY = 0;
  /** Any pointer/touch down this frame — touch has no Mouse0, menus use this. */
  tapped = false;

  private stickId: number | null = null;
  private aimId: number | null = null;
  private touchBtnIds = new Map<number, Btn>();
  private touchBtnEdge = new Set<Btn>();

  private el: HTMLElement;
  private detach: (() => void)[] = [];

  constructor(el: HTMLElement) {
    this.el = el;
    const on = (
      target: HTMLElement | Window,
      type: string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      fn: (e: any) => void,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.detach.push(() => target.removeEventListener(type, fn as EventListener));
    };

    on(window, 'keydown', (e) => {
      const ev = e as KeyboardEvent;
      if (ev.code === 'Tab' || MOVE_KEYS.has(ev.code) || ev.code === 'Space') ev.preventDefault();
      if (!this.held.has(ev.code)) this.downEdge.add(ev.code);
      this.held.add(ev.code);
    });
    on(window, 'keyup', (e) => {
      const ev = e as KeyboardEvent;
      this.held.delete(ev.code);
      this.upEdge.add(ev.code);
    });
    on(window, 'blur', () => {
      this.held.clear();
    });

    on(el, 'pointerdown', (e) => {
      const ev = e as PointerEvent;
      this.setPos(ev);
      this.tapped = true;
      if (ev.pointerType === 'touch') {
        this.usingTouch = true;
        const btn = this.touchButtonAt(this.px, this.py);
        if (btn) {
          this.touchBtnIds.set(ev.pointerId, btn);
          this.touchBtnEdge.add(btn);
          return;
        }
        const half = this.el.clientWidth / 2;
        if (ev.clientX - this.el.getBoundingClientRect().left < half && this.stickId === null) {
          this.stickId = ev.pointerId;
          this.stickOrigin = { x: this.px, y: this.py };
          this.stickActive = true;
        } else if (this.aimId === null) {
          this.aimId = ev.pointerId;
          this.touchFiring = true;
          this.aimActive = true;
          this.aimPX = this.px;
          this.aimPY = this.py;
        }
        return;
      }
      this.hasPointer = true;
      if (ev.button === 0) this.press('Mouse0');
      if (ev.button === 2) this.press('Mouse2');
    });
    on(el, 'pointermove', (e) => {
      const ev = e as PointerEvent;
      this.setPos(ev);
      if (ev.pointerType !== 'touch') this.hasPointer = true;
      if (ev.pointerId === this.stickId) {
        const dx = this.px - this.stickOrigin.x;
        const dy = this.py - this.stickOrigin.y;
        const d = Math.hypot(dx, dy) || 1;
        const m = Math.min(1, d / 56);
        this.stickX = (dx / d) * m;
        this.stickY = (dy / d) * m;
      }
      if (ev.pointerId === this.aimId) {
        this.aimPX = this.px;
        this.aimPY = this.py;
      }
    });
    const release = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        if (e.pointerId === this.stickId) {
          this.stickId = null;
          this.stickX = 0;
          this.stickY = 0;
          this.stickActive = false;
        }
        if (e.pointerId === this.aimId) {
          this.aimId = null;
          this.touchFiring = false;
          this.aimActive = false;
        }
        this.touchBtnIds.delete(e.pointerId);
        return;
      }
      if (e.button === 0) this.release('Mouse0');
      if (e.button === 2) this.release('Mouse2');
    };
    on(window, 'pointerup', release);
    on(window, 'pointercancel', release);
    on(el, 'contextmenu', (e) => (e as MouseEvent).preventDefault());
  }

  private setPos(ev: PointerEvent) {
    const r = this.el.getBoundingClientRect();
    this.px = ev.clientX - r.left;
    this.py = ev.clientY - r.top;
  }

  private press(code: string) {
    if (!this.held.has(code)) this.downEdge.add(code);
    this.held.add(code);
  }
  private release(code: string) {
    this.held.delete(code);
    this.upEdge.add(code);
  }

  dispose() {
    for (const fn of this.detach) fn();
    this.detach.length = 0;
  }

  // ---- queries -------------------------------------------------------------

  isDown(code: string): boolean {
    return this.held.has(code);
  }
  wasPressed(code: string): boolean {
    return this.downEdge.has(code);
  }

  /** True once per press: consumes the press, so two taps in one frame both
   *  register. Used for one-shot actions where a dropped tap is a dropped key.
   */
  consumePressed(code: string): boolean {
    if (!this.queuedDown.has(code)) return false;
    this.queuedDown.delete(code);
    return true;
  }

  /** Consume a touch-button press too, so one-shot buttons work by touch. */
  consumeBtn(b: Btn): boolean {
    if (this.touchBtnEdge.has(b)) {
      this.touchBtnEdge.delete(b);
      return true;
    }
    return false;
  }

  /** Movement axis, normalized. WASD/arrows, or the touch stick, or left stick. */
  moveAxis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('KeyA') || this.isDown('ArrowLeft')) x -= 1;
    if (this.isDown('KeyD') || this.isDown('ArrowRight')) x += 1;
    if (this.isDown('KeyW') || this.isDown('ArrowUp')) y -= 1;
    if (this.isDown('KeyS') || this.isDown('ArrowDown')) y += 1;

    if (this.usingTouch && (this.stickX || this.stickY)) {
      x = this.stickX;
      y = this.stickY;
    }

    const pad = this.pad();
    if (pad) {
      const dz = 0.22;
      if (Math.abs(pad.lx) > dz) x += pad.lx;
      if (Math.abs(pad.ly) > dz) y += pad.ly;
    }

    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    return { x, y };
  }

  /** Aim direction in *screen* space (from the player, computed by the game). */
  aimDirection(fallbackX = 1, fallbackY = 0): { x: number; y: number } {
    if (this.usingTouch && this.touchAimX !== 0) {
      const m = Math.hypot(this.touchAimX, this.touchAimY) || 1;
      return { x: this.touchAimX / m, y: this.touchAimY / m };
    }
    void fallbackX;
    void fallbackY;
    return { x: this.aimX, y: this.aimY };
  }

  aimX = 1;
  aimY = 0;

  btn(b: Btn): boolean {
    for (const heldBtn of this.touchBtnIds.values()) if (heldBtn === b) return true;
    const codes = KEYMAP[b];
    for (const c of codes) if (this.held.has(c)) return true;
    if (b === 'fire' && this.touchFiring) return true;
    const pad = this.pad();
    if (!pad) return false;
    switch (b) {
      case 'fire': return pad.rt > 0.4;
      case 'melee': return pad.lt > 0.4;
      case 'dash': return !!pad.a;
      case 'reload': return !!pad.x;
      case 'swap': return !!pad.y;
      case 'focus': return !!pad.b;
      case 'crouch': return !!pad.lb;
      default: return false;
    }
  }

  btnPressed(b: Btn): boolean {
    if (this.touchBtnEdge.has(b)) return true;
    const codes = KEYMAP[b];
    for (const c of codes) if (this.downEdge.has(c)) return true;
    const pad = this.pad();
    if (!pad) return false;
    switch (b) {
      case 'dash': return pad.aPressed;
      case 'reload': return pad.xPressed;
      case 'swap': return pad.yPressed;
      case 'pickup': return pad.rbPressed;
      case 'crouch': return pad.lbPressed;
      default: return false;
    }
  }

  /** Any key press / click — used to leave menus. */
  anyPressed(): boolean {
    return this.downEdge.size > 0;
  }

  /** Every code pressed this frame — for the 3D job, which reads keys itself. */
  codesPressed(): string[] {
    return [...this.downEdge];
  }

  private padState: {
    lx: number; ly: number; rt: number; lt: number;
    a: boolean; b: boolean; x: boolean; y: boolean; lb: boolean;
    aPressed: boolean; xPressed: boolean; yPressed: boolean; bPressed: boolean; rbPressed: boolean; lbPressed: boolean;
  } | null = null;
  private padPrev = { a: false, x: false, y: false, b: false, rb: false, lb: false };

  private pad() {
    const nav = navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
    if (!nav.getGamepads) return null;
    const pads = nav.getGamepads();
    const p = pads && pads.find((g) => g && g.connected);
    if (!p) {
      this.padState = null;
      return null;
    }
    const a = !!p.buttons[0]?.pressed;
    const x = !!p.buttons[2]?.pressed;
    const y = !!p.buttons[3]?.pressed;
    const b = !!p.buttons[1]?.pressed;
    const rb = !!p.buttons[5]?.pressed;
    const lb = !!p.buttons[4]?.pressed;
    this.padState = {
      lx: p.axes[0] ?? 0,
      ly: p.axes[1] ?? 0,
      rt: p.buttons[7]?.value ?? 0,
      lt: p.buttons[6]?.value ?? 0,
      a, b, x, y, lb,
      aPressed: a && !this.padPrev.a,
      xPressed: x && !this.padPrev.x,
      yPressed: y && !this.padPrev.y,
      bPressed: b && !this.padPrev.b,
      rbPressed: rb && !this.padPrev.rb,
      lbPressed: lb && !this.padPrev.lb,
    };
    this.padPrev = { a, x, y, b, rb, lb };
    return this.padState;
  }

  /** Is one of the on-screen touch buttons currently held? */
  isTouchBtn(b: Btn): boolean {
    for (const heldBtn of this.touchBtnIds.values()) if (heldBtn === b) return true;
    return false;
  }

  /**
   * Layout of the on-screen touch buttons (CSS px). The game draws them;
   * pointerdown hit-tests the same rects, so draw and input never disagree.
   */
  touchButtons(): { id: Btn; label: string; x: number; y: number; r: number }[] {
    const w = this.el.clientWidth;
    const h = this.el.clientHeight;
    const defs: [Btn, string][] = [
      ['focus', 'FOCUS'],
      ['dash', 'DASH'],
      ['reload', 'RLD'],
      ['swap', 'SWAP'],
      ['pickup', 'PICK'],
      ['mute', 'MUTE'],
      ['pause', 'II'],
    ];
    return defs.map(([id, label], i) => ({ id, label, x: w - 52 - i * 62, y: h - 150, r: 25 }));
  }

  private touchButtonAt(px: number, py: number): Btn | null {
    for (const b of this.touchButtons()) {
      if (Math.hypot(px - b.x, py - b.y) <= b.r + 6) return b.id;
    }
    return null;
  }

  /** Call at the end of each frame. */
  endFrame() {
    for (const c of this.downEdge) this.queuedDown.add(c);
    this.downEdge.clear();
    this.upEdge.clear();
    this.tapped = false;
    this.touchBtnEdge.clear();
  }
}