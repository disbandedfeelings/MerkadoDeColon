// Keyboard, mouse and virtual-joystick input. Browser only.
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouse = { x: 0, y: 0, inside: false };
  /** Taps / clicks that did not turn into a drag, delivered on release. */
  clicks: { x: number; y: number; button: number }[] = [];
  /** Drag distance (CSS px) since the last frame: the 3D view orbits with it. */
  drag = { x: 0, y: 0 };
  /** True while a pointer is held and has moved past the tap threshold. */
  dragging = false;
  private press: { id: number; x: number; y: number; button: number; moved: boolean } | null = null;
  wheel = 0;
  joy = { x: 0, y: 0 };
  touchE = false;
  touchEPressed = false;
  /** When false (e.g. a text field has focus) keys are ignored. */
  enabled = true;
  private detach: (() => void)[] = [];

  attach(target: HTMLElement): void {
    const kd = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return;
      const k = e.key.toLowerCase();
      if (k === 'tab' || k.startsWith('arrow') || k === ' ') e.preventDefault();
      if (!this.down.has(k)) this.pressed.add(k);
      this.down.add(k);
    };
    const ku = (e: KeyboardEvent) => this.down.delete(e.key.toLowerCase());
    const blur = () => {
      this.down.clear();
      this.press = null;
      this.dragging = false;
    };
    const local = (e: PointerEvent) => {
      const r = target.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const mm = (e: PointerEvent) => {
      const p = local(e);
      const pr = this.press;
      if (pr && pr.id === e.pointerId) {
        if (!pr.moved && Math.hypot(p.x - pr.x, p.y - pr.y) > 4) {
          pr.moved = true;
          this.dragging = true;
          // Count the distance travelled before the threshold too.
          this.drag.x += p.x - pr.x;
          this.drag.y += p.y - pr.y;
        } else if (pr.moved) {
          this.drag.x += p.x - this.mouse.x;
          this.drag.y += p.y - this.mouse.y;
        }
      }
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.inside = true;
    };
    const ml = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !this.press) this.mouse.inside = false;
    };
    const md = (e: PointerEvent) => {
      // A tap (touch) or a click without a prior move must still count as "inside".
      const p = local(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      this.mouse.inside = true;
      this.press = { id: e.pointerId, x: p.x, y: p.y, button: e.button, moved: false };
      try {
        target.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
    };
    const mu = (e: PointerEvent) => {
      const pr = this.press;
      if (!pr || pr.id !== e.pointerId) return;
      if (!pr.moved) this.clicks.push({ x: pr.x, y: pr.y, button: pr.button });
      this.press = null;
      this.dragging = false;
      if (e.pointerType !== 'mouse') this.mouse.inside = false;
    };
    const cancel = () => {
      this.press = null;
      this.dragging = false;
    };
    const wh = (e: WheelEvent) => {
      this.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    };
    const ctx = (e: MouseEvent) => e.preventDefault();
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    target.addEventListener('pointermove', mm);
    target.addEventListener('pointerleave', ml);
    target.addEventListener('pointerdown', md);
    target.addEventListener('pointerup', mu);
    target.addEventListener('pointercancel', cancel);
    target.addEventListener('wheel', wh, { passive: false });
    target.addEventListener('contextmenu', ctx);
    this.detach.push(() => {
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
      target.removeEventListener('pointermove', mm);
      target.removeEventListener('pointerleave', ml);
      target.removeEventListener('pointerdown', md);
      target.removeEventListener('pointerup', mu);
      target.removeEventListener('pointercancel', cancel);
      target.removeEventListener('wheel', wh);
      target.removeEventListener('contextmenu', ctx);
    });
  }

  dispose(): void {
    for (const d of this.detach) d();
    this.detach = [];
  }

  isDown(k: string): boolean {
    return this.enabled && this.down.has(k);
  }
  /** Any key pressed or click this frame (skips the day-start fly-through). */
  anyPressed(): boolean {
    return this.pressed.size > 0 || this.clicks.length > 0;
  }
  wasPressed(k: string): boolean {
    return this.enabled && this.pressed.has(k);
  }
  /** Movement vector from WASD / arrows / joystick, length <= 1. */
  moveVector(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('a') || this.isDown('arrowleft')) x -= 1;
    if (this.isDown('d') || this.isDown('arrowright')) x += 1;
    if (this.isDown('w') || this.isDown('arrowup')) y -= 1;
    if (this.isDown('s') || this.isDown('arrowdown')) y += 1;
    x += this.joy.x;
    y += this.joy.y;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }
  interactHeld(): boolean {
    return this.isDown('e') || this.touchE;
  }
  interactPressed(): boolean {
    return this.wasPressed('e') || this.touchEPressed;
  }
  /** Call at the end of each frame. */
  endFrame(): void {
    this.pressed.clear();
    this.clicks = [];
    this.drag.x = 0;
    this.drag.y = 0;
    this.wheel = 0;
    this.touchEPressed = false;
  }
}
