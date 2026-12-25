/** Tells a double tap and a long press on the view from a drag or a pinch. Pure logic: times are in ms and passed in. */
export type Gesture = "double" | "hold";

const TAP_MS = 300, GAP_MS = 330, NEAR_PX = 44, SLIP_PX = 10;
export const HOLD_MS = 600;

export class Taps {
  private down: { id: number; x: number; y: number; at: number } | null = null;
  private first: { x: number; y: number; at: number } | null = null;
  private fingers = new Set<number>();
  /** Where the last long press was. */
  spot = { x: 0, y: 0 };

  press(id: number, x: number, y: number, now: number): void {
    this.fingers.add(id);
    // A second finger is a pinch, never a tap.
    if (this.fingers.size > 1) this.down = this.first = null;
    else this.down = { id, x, y, at: now };
  }

  move(id: number, x: number, y: number): void {
    if (this.down?.id === id && Math.hypot(x - this.down.x, y - this.down.y) > SLIP_PX) this.down = this.first = null;
  }

  lift(id: number, now: number): Gesture | null {
    this.fingers.delete(id);
    const d = this.down;
    if (d?.id !== id) return null;
    this.down = null;
    const f = this.first;
    this.first = null;
    if (now - d.at > TAP_MS) return null;
    if (f && d.at - f.at < GAP_MS && Math.hypot(d.x - f.x, d.y - f.y) < NEAR_PX) return "double";
    this.first = { x: d.x, y: d.y, at: now };
    return null;
  }

  /** Called while a finger may be resting on the view. */
  tick(now: number): Gesture | null {
    if (!this.down || now - this.down.at < HOLD_MS) return null;
    this.spot = { x: this.down.x, y: this.down.y };
    this.down = this.first = null;
    return "hold";
  }

  clear(): void { this.fingers.clear(); this.down = this.first = null; }
}
