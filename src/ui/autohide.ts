/** Decides when the controls fade away in flight. Pure logic: times are in ms and passed in. */
/** fly: a stick or hold button. view: the city. control: anything else that can be pressed. */
export type PressKind = "fly" | "view" | "control";

/** Starting to steer leaves the controls up at least this long. */
const MIN_MS = 1500;
/** Presses on the sticks closer together than this are one stretch of steering. */
const DAB_MS = 1500;
const HOLD_MS = 600, GUARD_MS = 350, SLIP_PX = 8;

interface Press { kind: PressKind; x: number; y: number; at: number; moved: boolean; wakes: boolean; woke: boolean }

export class AutoHide {
  hidden = false;
  /** Wait before fading, and the shorter wait while steering. 0 means never. */
  idleMs = 5000;
  steerMs = 3000;
  private last = 0;
  private guard = 0;
  private steered = -Infinity;
  private presses = new Map<number, Press>();

  /** True while buttons must not react: hidden, or just shown by a tap that should not also press one. */
  asleep(now: number): boolean {
    return this.hidden || now < this.guard || [...this.presses.values()].some((p) => p.woke);
  }

  show(now: number): void { this.hidden = false; this.last = now; }
  /** Forgets fingers that may have been lost, for when the page loses focus. */
  clear(): void { this.presses.clear(); }

  press(id: number, kind: PressKind, x: number, y: number, now: number): void {
    this.presses.set(id, { kind, x, y, at: now, moved: false, wakes: this.hidden && kind !== "fly", woke: false });
    if (this.hidden) return;
    if (kind !== "fly" || !this.steerMs) this.last = now;
    else {
      if (now - this.steered > DAB_MS) this.last = Math.max(this.last, now - this.steerMs + MIN_MS);
      this.steered = now;
    }
  }

  move(id: number, x: number, y: number): void {
    const p = this.presses.get(id);
    if (p && Math.hypot(x - p.x, y - p.y) > SLIP_PX) p.moved = true;
  }

  lift(id: number, now: number): void {
    const p = this.presses.get(id);
    if (!p) return;
    this.presses.delete(id);
    if (p.kind === "fly") this.steered = now;
    if (p.woke) this.guard = now + GUARD_MS;
    else if (p.wakes && !p.moved && this.hidden) { this.show(now); this.guard = now + GUARD_MS; }
    else if (!this.hidden && (p.kind !== "fly" || !this.steerMs)) this.last = now;
  }

  /** busy: a menu, list or tip is open, so nothing should fade. */
  tick(now: number, busy: boolean): void {
    const held = [...this.presses.values()];
    if (!this.idleMs || busy || held.some((p) => (p.kind === "control" || (p.kind === "fly" && !this.steerMs && !this.hidden)) && !p.wakes)) { this.show(now); return; }
    if (this.hidden) {
      const p = held.find((q) => q.wakes && !q.woke && !q.moved && now - q.at > HOLD_MS);
      if (p) { p.woke = true; this.show(now); }
    } else if (now - this.last > (this.steerMs && (held.length || now - this.steered < DAB_MS) ? this.steerMs : this.idleMs)) this.hidden = true;
  }
}
