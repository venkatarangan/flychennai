/** Flies to a place and slowly round it, with the camera turned to the place. Pure logic: it only fills in the controls. */
import type { ControlInput, FlightState } from "../core/types.ts";

const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Circle {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  private radius: number;
  /** Height of the ground there, set as it becomes known. */
  ground = 0;
  /** Height of the middle of the place above the ground. */
  private mid: number;
  /** 1 clockwise seen from above, -1 the other way, chosen on arrival. */
  private side = 0;
  private free = false;

  constructor(id: string, x: number, z: number, radius: number, mid = 0) {
    this.id = id;
    this.x = x;
    this.z = z;
    this.radius = radius;
    this.mid = mid;
  }

  /** The speed to hold: brisk on the way there, calm round the place. */
  speed(s: FlightState): number {
    const d = Math.hypot(this.x - s.x, this.z - s.z);
    return clamp(8 + (d - this.radius * 1.3) * 0.12, 8, 20);
  }

  /** The turn to make, and how far the camera should look to the side of the heading and down. The place ends up just above the drone. */
  steer(s: FlightState): { turn: number; look: number; down: number } {
    const dx = this.x - s.x, dz = this.z - s.z, d = Math.hypot(dx, dz) || 1, to = Math.atan2(dx, -dz);
    const off = signed(to - s.heading);
    if (!this.side) this.side = off >= 0 ? 1 : -1;
    // Far away head for the place; near it keep it square to one side, a little inwards when too wide.
    const aim = clamp(1 - (d - this.radius) / this.radius, 0, 1.35) * (Math.PI / 2);
    const want = to - this.side * aim;
    return { turn: clamp(signed(want - s.heading) * 1.4, -0.7, 0.7), look: off, down: clamp(Math.atan2(s.y - this.ground - this.mid, d) - 0.1, 0.05, 1.05) };
  }

  /** True when the player has taken over. Looking around does not end it, but leaves the camera to the player. */
  taken(c: ControlInput): boolean {
    if (Math.abs(c.lookX) + Math.abs(c.lookY) > 0.002) this.free = true;
    return Math.abs(c.turn) > 0.15 || Math.abs(c.throttle) > 0.15 || Math.abs(c.climb) > 0.15 || c.boost || c.brake;
  }
  get looking(): boolean { return !this.free; }
}

/** A place picked by chance: one not found yet where there is any, not the last few, famous ones a little more often. */
export function surprise<T extends { id: string; rank: number }>(places: T[], found: Record<string, unknown>, recent: string[], random = Math.random): T {
  const fresh = places.filter((p) => !recent.includes(p.id));
  const unseen = fresh.filter((p) => !found[p.id]);
  const list = unseen.length ? unseen : fresh.length ? fresh : places;
  const weight = (p: T) => [0, 4, 2, 1][p.rank] ?? 1;
  let left = random() * list.reduce((n, p) => n + weight(p), 0);
  for (const p of list) if ((left -= weight(p)) < 0) return p;
  return list[list.length - 1];
}
