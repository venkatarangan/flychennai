/** Arcade quadcopter physics. Pure logic: no three.js or DOM, deterministic. */
import { clamp, damp, lerp, WORLD_RADIUS } from "../core/geo.ts";
import type { ControlInput, FlightState, HeightQuery } from "../core/types.ts";

export const CRUISE_MAX = 40;
export const BOOST_MAX = 90;
export const MAX_ALT = 600;
/** Least height kept above whatever is below, metres. */
export const CLEARANCE = 3;
const EDGE_WARN = WORLD_RADIUS - 500;
const THROTTLE_RATE = 14;
/** Climb and descent speed near the ground, and high up, where the same speed would hardly show. */
const CLIMB_LOW = 14, CLIMB_HIGH = 36;
/** Fastest climb used to get over something ahead. */
const AVOID_CLIMB = 24;
const STEP = 1 / 90;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
/** Half width of the drone's safety envelope. */
const BODY = 1.6;

const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
const signed = (a: number) => wrap(a + Math.PI) - Math.PI;

export class Drone {
  state: FlightState;
  private turnRate = 0;
  private ground = 0;
  private edge = false;
  private rising = false;
  /** Result of the look-ahead for this frame: speed limit and climb rate wanted. */
  private speedCap = Infinity;
  private wantClimb = 0;

  constructor(initial: FlightState) {
    this.state = { ...initial, heading: wrap(initial.heading) };
    this.edge = Math.hypot(initial.x, initial.z) > EDGE_WARN;
  }

  /** Height above the ground (not above roofs), metres. */
  get agl(): number { return this.state.y - this.ground; }
  get nearEdge(): boolean { return this.edge; }
  get avoiding(): boolean { return this.rising; }

  set(state: FlightState): void {
    this.state = { ...state, heading: wrap(state.heading) };
    this.turnRate = 0;
    this.speedCap = Infinity;
    this.wantClimb = 0;
    this.rising = false;
    this.edge = Math.hypot(state.x, state.z) > EDGE_WARN;
  }

  /** Sets the speed to hold, m/s. */
  setTargetSpeed(v: number): void {
    if (Number.isFinite(v)) this.state.targetSpeed = clamp(v, 0, CRUISE_MAX);
  }

  update(dt: number, input: ControlInput, world: HeightQuery): void {
    if (!(dt > 0)) return;
    let left = Math.min(dt, 0.25);
    this.lookAhead(world);
    while (left > 1e-6) {
      const h = Math.min(STEP, left);
      this.step(h, input, world);
      left -= h;
    }
    this.ground = Math.max(0, world.groundHeight(this.state.x, this.state.z));
  }

  private top(world: HeightQuery, x: number, z: number): number {
    return Math.max(0, world.groundHeight(x, z), world.obstacleHeight(x, z));
  }

  /** Lowest allowed altitude at a point, sampling the drone's width. */
  private floorAt(world: HeightQuery, x: number, z: number): number {
    const t = Math.max(
      this.top(world, x, z),
      this.top(world, x + BODY, z), this.top(world, x - BODY, z),
      this.top(world, x, z + BODY), this.top(world, x, z - BODY),
    );
    return Math.min(MAX_ALT, t + CLEARANCE);
  }

  /** Follow the curved path ahead and work out how fast to climb, and how fast it is safe to go. */
  private lookAhead(world: HeightQuery): void {
    const s = this.state;
    this.speedCap = Infinity;
    this.wantClimb = 0;
    const v = Math.max(s.speed, Math.min(s.targetSpeed, 12));
    if (v < 0.5) return;
    const reach = Math.max(30, v * 3.6);
    const ds = 3;
    let x = s.x, z = s.z, hd = s.heading;
    for (let d = ds; d <= reach; d += ds) {
      // Assume the turn carries on for about a second, then straightens.
      if (d < v) hd += (this.turnRate * ds) / v;
      const fx = Math.sin(hd), fz = -Math.cos(hd);
      x += fx * ds;
      z += fz * ds;
      const t = Math.max(
        this.top(world, x, z),
        this.top(world, x - fz * BODY, z + fx * BODY),
        this.top(world, x + fz * BODY, z - fx * BODY),
      );
      const rise = Math.min(MAX_ALT, t + CLEARANCE + 0.5) - s.y;
      if (rise <= 0) continue;
      const room = Math.max(0, d - ds - BODY - 1);
      const cap = room / (rise / AVOID_CLIMB + 0.3);
      this.speedCap = Math.min(this.speedCap, cap);
      const time = room / Math.max(1, Math.min(v, cap));
      this.wantClimb = Math.max(this.wantClimb, Math.min(AVOID_CLIMB, rise / Math.max(0.12, time - 0.25)));
    }
  }

  private step(h: number, input: ControlInput, world: HeightQuery): void {
    const s = this.state;
    const v0 = s.speed;

    // Speed
    s.targetSpeed = clamp(s.targetSpeed + clamp(input.throttle, -1, 1) * THROTTLE_RATE * h, 0, CRUISE_MAX);
    let want = s.targetSpeed;
    if (input.boost) want = Math.max(45, s.targetSpeed * (BOOST_MAX / CRUISE_MAX));
    if (input.brake) {
      s.targetSpeed = Math.max(0, s.targetSpeed - 60 * h);
      want = 0;
    }
    s.speed += (want - s.speed) * damp(input.brake ? 2.6 : 1.3, h);
    if (input.brake) s.speed = Math.max(0, s.speed - 6 * h);
    if (s.speed > this.speedCap) s.speed = Math.max(this.speedCap, s.speed - 90 * h);
    if (want === 0 && s.speed < 0.05) s.speed = 0;
    s.speed = clamp(s.speed, 0, BOOST_MAX);

    // Turning
    const fast = clamp(s.speed / CRUISE_MAX, 0, 1);
    let turn = clamp(input.turn, -1, 1) * lerp(75, 35, fast) * DEG;
    const dist = Math.hypot(s.x, s.z);
    this.edge = dist > EDGE_WARN;
    if (this.edge) {
      const home = Math.atan2(-s.x, s.z);
      const off = signed(home - s.heading);
      // Only take over while still pointing away from the centre.
      if (Math.abs(off) > 55 * DEG) {
        const urgency = clamp((dist - EDGE_WARN) / 200, 0.25, 1);
        turn = Math.sign(off || 1) * 50 * DEG * urgency;
      }
    }
    this.turnRate += (turn - this.turnRate) * damp(6, h);
    s.heading = wrap(s.heading + this.turnRate * h);

    // Vertical
    let climb = clamp(input.climb, -1, 1) * lerp(CLIMB_LOW, CLIMB_HIGH, clamp((s.y - this.ground - 60) / 300, 0, 1));
    this.rising = this.wantClimb > 0.3;
    if (this.rising) climb = Math.max(climb, this.wantClimb);
    s.climb += (climb - s.climb) * damp(this.rising ? 9 : 4, h);

    // Move
    const dx = Math.sin(s.heading) * s.speed * h;
    const dz = -Math.cos(s.heading) * s.speed * h;
    let nx = s.x + dx, nz = s.z + dz;
    const nd = Math.hypot(nx, nz);
    if (nd > WORLD_RADIUS) {
      nx *= WORLD_RADIUS / nd;
      nz *= WORLD_RADIUS / nd;
    }
    let ny = s.y + s.climb * h;
    let floor = this.floorAt(world, nx, nz);
    if (floor > ny + 1.2) {
      // A wall the climb has not cleared yet: stay put and go up. Never pass through it.
      this.rising = true;
      nx = s.x;
      nz = s.z;
      s.speed = Math.max(0, s.speed - 120 * h);
      s.climb = Math.max(s.climb, AVOID_CLIMB * 0.6);
      ny = s.y + s.climb * h;
      floor = this.floorAt(world, nx, nz);
      // Something appeared around us (a tile arriving late): rise out of it.
      if (floor > ny) ny = Math.min(floor, s.y + AVOID_CLIMB * 1.5 * h);
    } else {
      // Ease into the floor on the way down, then hold it.
      if (s.climb < 0) s.climb = Math.max(s.climb, -Math.max(0, ny - floor) * 2.5 - 0.6);
      if (ny <= floor) {
        ny = floor;
        if (s.climb < 0) s.climb = 0;
      }
    }
    if (ny >= MAX_ALT) {
      ny = MAX_ALT;
      if (s.climb > 0) s.climb = 0;
    }
    s.x = nx;
    s.y = ny;
    s.z = nz;

    // Visual tilt: pitch > 0 is nose down, roll > 0 is right side down.
    const accel = (s.speed - v0) / h;
    const pitch = clamp(s.speed * 0.0028 + accel * 0.012, -0.28, 0.38);
    s.pitch += (pitch - s.pitch) * damp(5, h);
    const roll = clamp((this.turnRate / (75 * DEG)) * (0.3 + 0.55 * fast), -0.55, 0.55);
    s.roll += (roll - s.roll) * damp(5, h);
  }
}
