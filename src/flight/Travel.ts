/** Flies from here to a place at a steady speed and stops there, looking at it. Pure logic: it only fills in the controls. */
import type { ControlInput, FlightState } from "../core/types.ts";

const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export interface Trip { name: string; x: number; z: number; /** Stops this far short, metres. */ short: number; /** Height to arrive at, above the ground there. */ height: number; /** Height of what to look at, above the ground there. */ mid: number; /** For a road, the way it runs. */ along?: number }

export class Travel {
  readonly to: Trip;
  /** Speed to hold on the way, m/s. The speed buttons change it. */
  cruise: number;
  done = false;
  /** Height of the ground there, set as it becomes known: it loads when the drone comes near. */
  ground = 0;
  private free = false;
  /** The player has set the height. */
  private ownHeight = false;

  constructor(to: Trip, cruise: number) { this.to = to; this.cruise = cruise; }

  left(s: FlightState): number { return Math.hypot(this.to.x - s.x, this.to.z - s.z); }

  steer(s: FlightState): { turn: number; climb: number; speed: number; look: { side: number; down: number } | null } {
    const t = this.to, dx = t.x - s.x, dz = t.z - s.z, d = Math.hypot(dx, dz), gap = d - t.short;
    const close = gap < 4 || (d < 12 && t.short === 0);
    let want = d > 3 ? Math.atan2(dx, -dz) : s.heading;
    // Over a road, line up with it, whichever way is the smaller turn.
    if (close && t.along !== undefined) want = Math.abs(signed(t.along - s.heading)) < Math.PI / 2 ? t.along : t.along + Math.PI;
    const off = signed(want - s.heading);
    // Slow to turn round first, and ease off on the way in.
    const speed = close ? 0 : Math.min(this.cruise, Math.max(3, this.cruise * clamp(1.4 - Math.abs(off) * 1.1, 0, 1)), Math.max(1.5, gap * 0.45));
    // A steady height on the way: never lower than needed to see over houses, and down to the place near the end.
    const low = t.height + this.ground - s.y, climb = this.ownHeight || (low < 0 && gap > 500) ? 0 : clamp(low * 0.06, -0.7, 0.7);
    if (close && Math.abs(off) < 0.05 && s.speed < 0.6 && (this.ownHeight || Math.abs(low) < 4)) this.done = true;
    const look = gap < 260 && !this.free ? { side: 0, down: clamp(Math.atan2(s.y - this.ground - t.mid, Math.max(d, t.short || 100)) - 0.1, 0.05, 0.9) } : null;
    return { turn: clamp(off * 1.6, -0.8, 0.8), climb, speed, look };
  }

  /** True when the player has taken over. Height, boost and looking around stay theirs without ending the trip. */
  taken(c: ControlInput): boolean {
    if (Math.abs(c.lookX) + Math.abs(c.lookY) > 0.002) this.free = true;
    if (Math.abs(c.climb) > 0.15) this.ownHeight = true;
    return Math.abs(c.turn) > 0.15 || Math.abs(c.throttle) > 0.15 || c.brake;
  }
}
