/** Records the trip in progress. Pure logic, like save.ts. */
import type { FlightState, Trip } from "../core/types.ts";
import { capPath, pathSegments, pushBreak, simplifyPath, LIMITS } from "./save.ts";

export const MIN_TRIP_M = 100;
const SAMPLE_M = 12;
const TURN_RAD = 0.2;

export const newId = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export class TripRecorder {
  private trip: Trip | null = null;
  private last: { x: number; z: number; y: number; h: number } | null = null;
  private prev: { x: number; z: number } | null = null;

  get active(): boolean { return this.trip !== null; }
  get distanceM(): number { return this.trip?.distanceM ?? 0; }
  /** The live path (with breaks), for drawing the trail. */
  get path(): number[] { return this.trip?.path ?? []; }

  /** Call once per simulated frame. The trip starts when the drone first moves. */
  update(s: FlightState, dt: number, nowIso = new Date().toISOString()): void {
    const step = this.prev ? Math.hypot(s.x - this.prev.x, s.z - this.prev.z) : 0;
    const before = this.prev;
    this.prev = { x: s.x, z: s.z };
    if (!this.trip) {
      if (!before || s.speed < 0.5 || step <= 0) return;
      this.trip = {
        id: newId(), name: "", startedAt: nowIso, endedAt: nowIso, durationS: 0, distanceM: 0,
        maxAltM: 0, maxSpeed: 0, path: [], landmarks: [],
      };
      this.add(before.x, before.z, s.y, s.heading);
    }
    const t = this.trip;
    t.endedAt = nowIso;
    t.durationS += dt;
    // A step far beyond top speed is a jump, not flying.
    if (step < 200 * Math.max(dt, 0.02)) t.distanceM += step;
    t.maxAltM = Math.max(t.maxAltM, Math.round(s.y));
    t.maxSpeed = Math.max(t.maxSpeed, Math.round(s.speed * 10) / 10);
    const l = this.last;
    if (!l) { this.add(s.x, s.z, s.y, s.heading); return; }
    const moved = Math.hypot(s.x - l.x, s.z - l.z);
    let turn = Math.abs(s.heading - l.h) % (Math.PI * 2);
    if (turn > Math.PI) turn = Math.PI * 2 - turn;
    if (moved > SAMPLE_M || (turn > TURN_RAD && moved > 3) || Math.abs(s.y - l.y) > 15) this.add(s.x, s.z, s.y, s.heading);
  }

  private add(x: number, z: number, y: number, h: number): void {
    const t = this.trip!;
    t.path.push(Math.round(x), Math.round(z), Math.max(0, Math.round(y)));
    this.last = { x, z, y, h };
    if (t.path.length > LIMITS.pathPoints * 3) t.path = capPath(t.path, Math.floor(LIMITS.pathPoints * 0.75));
  }

  visit(landmarkId: string): void {
    if (this.trip && !this.trip.landmarks.includes(landmarkId)) this.trip.landmarks.push(landmarkId);
  }

  /** The drone is about to be moved without flying: keep the trip, break the line. */
  jump(from: FlightState): void {
    if (this.trip) {
      this.add(from.x, from.z, from.y, from.heading);
      pushBreak(this.trip.path);
    }
    this.last = null;
    this.prev = null;
  }

  /** A copy of the trip in progress, for autosave. */
  snapshot(): Trip | null { return this.trip ? structuredClone(this.trip) : null; }

  /** Carries on a trip from a saved session. */
  restore(trip: Trip | null): void {
    this.trip = trip ? structuredClone(trip) : null;
    this.prev = null;
    this.last = null;
  }

  /** Ends the trip. Returns null if there was none or it was too short to keep. */
  finish(): Trip | null {
    const t = this.trip;
    this.restore(null);
    if (!t || t.distanceM < MIN_TRIP_M) return null;
    // A lone point (arriving after a jump and not flying on) is not part of the route.
    const path: number[] = [];
    for (const seg of pathSegments(simplifyPath(t.path))) {
      if (seg.length < 6) continue;
      pushBreak(path);
      for (const v of seg) path.push(v);
    }
    return { ...t, path: capPath(path), distanceM: Math.round(t.distanceM), durationS: Math.round(t.durationS) };
  }
}
