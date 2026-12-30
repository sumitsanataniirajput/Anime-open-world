export type Action = "jump" | "dodge" | "attack" | "heavy" | "block" | "skill" | "ult" | "lock" | "interact" | "element" | "heal" | "switch1" | "switch2" | "switch3" | "switch4" | "menu";

export class Input {
  private keys = new Set<string>();
  private held = new Set<Action>();
  private pressed = new Set<Action>();
  private released = new Set<Action>();
  stick = { x: 0, y: 0 };
  lookX = 0;
  lookY = 0;
  zoom = 0;
  sprintToggle = false;
  setSprint(v: boolean) { this.sprintToggle = v; }
  setStick(x: number, y: number) { this.stick.x = x; this.stick.y = y; }
  addLook(x: number, y: number) { this.lookX += x; this.lookY += y; }
  enabled = true;
  private cleanup: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement, private bindings: () => Record<string, string>) {
    const on = <K extends keyof WindowEventMap>(t: Window | HTMLElement, type: K, fn: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, o);
      this.cleanup.push(() => t.removeEventListener(type, fn as EventListener, o));
    };
    const actionFor = (code: string): Action | null => {
      if (/^Digit[1-4]$/.test(code)) return `switch${code.slice(5)}` as Action;
      if (code === "Escape") return "menu";
      for (const [a, c] of Object.entries(this.bindings())) if (c === code && !["forward", "back", "left", "right"].includes(a)) return a as Action;
      return null;
    };
    on(window, "keydown", (e) => {
      if (!this.enabled && e.code !== "Escape") return;
      if (e.code === "Tab" || e.code === "Space") e.preventDefault();
      this.keys.add(e.code);
      const a = actionFor(e.code);
      if (a && !e.repeat) this.press(a);
    });
    on(window, "keyup", (e) => {
      this.keys.delete(e.code);
      const a = actionFor(e.code);
      if (a) this.release(a);
    });
    on(window, "blur", () => this.reset());
    let dragging = false;
    on(canvas, "mousedown", (e) => {
      if (!this.enabled) return;
      dragging = true;
      if (document.pointerLockElement !== canvas) {
        try { void (canvas.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); } catch { /* unsupported */ }
      }
      if (e.button === 0) this.press("attack");
      else if (e.button === 2) this.press("block");
      else if (e.button === 1) { e.preventDefault(); this.press("lock"); }
    });
    on(window, "mouseup", (e) => {
      dragging = false;
      if (e.button === 0) this.release("attack");
      else if (e.button === 2) this.release("block");
    });
    on(window, "mousemove", (e) => {
      if (this.enabled && (document.pointerLockElement === canvas || dragging)) { this.lookX += e.movementX; this.lookY += e.movementY; }
    });
    // Esc releases pointer lock without a keydown in most browsers: treat it as "open menu".
    let locked = false;
    const lockChange = () => {
      const now = document.pointerLockElement === canvas;
      if (locked && !now && this.enabled) this.press("menu");
      locked = now;
    };
    document.addEventListener("pointerlockchange", lockChange);
    this.cleanup.push(() => document.removeEventListener("pointerlockchange", lockChange));
    on(canvas, "contextmenu", (e) => e.preventDefault());
    on(canvas, "wheel", (e) => { this.zoom += Math.sign((e as WheelEvent).deltaY); }, { passive: true });
  }

  press(a: Action) { this.pressed.add(a); this.held.add(a); }
  release(a: Action) { if (this.held.delete(a)) this.released.add(a); }
  isHeld(a: Action) { return this.held.has(a); }
  was(a: Action) { return this.pressed.has(a); }
  up(a: Action) { return this.released.has(a); }

  move() {
    const b = this.bindings();
    let x = (this.keys.has(b.right) || this.keys.has("ArrowRight") ? 1 : 0) - (this.keys.has(b.left) || this.keys.has("ArrowLeft") ? 1 : 0);
    let y = (this.keys.has(b.forward) || this.keys.has("ArrowUp") ? 1 : 0) - (this.keys.has(b.back) || this.keys.has("ArrowDown") ? 1 : 0);
    x += this.stick.x;
    y += this.stick.y;
    const len = Math.hypot(x, y);
    return len > 1 ? { x: x / len, y: y / len, len: 1 } : { x, y, len };
  }

  endFrame() { this.pressed.clear(); this.released.clear(); this.lookX = this.lookY = this.zoom = 0; }
  reset() { this.keys.clear(); this.held.clear(); this.pressed.clear(); this.released.clear(); this.stick.x = this.stick.y = 0; }
  dispose() { this.cleanup.forEach((f) => f()); }
}
