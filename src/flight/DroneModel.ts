/** The player's drone, about 1.1 m across, facing -Z, in one of four looks (see ./looks/). */
import * as THREE from "three";
import type { DroneId, FlightState } from "../core/types.ts";
import { auto } from "./looks/auto.ts";
import { camera } from "./looks/camera.ts";
import type { Look } from "./looks/common.ts";
import { kingfisher } from "./looks/kingfisher.ts";
import { mango } from "./looks/mango.ts";

const LOOKS: Record<DroneId, () => Look> = { mango, auto, kingfisher, camera };

export class DroneModel {
  object = new THREE.Group();
  /** Looks already built. Switching back re-uses them, so nothing is rebuilt or leaked. */
  private built = new Map<DroneId, Look>();
  private id: DroneId;
  private current: Look;
  private time = 0;

  constructor(look: DroneId = "mango") {
    this.object.rotation.order = "YXZ";
    this.id = look;
    this.current = this.build(look);
    this.object.add(this.current.group);
  }

  get look(): DroneId { return this.id; }

  setLook(id: DroneId): void {
    if (id === this.id) return;
    this.object.remove(this.current.group);
    this.id = id;
    this.current = this.build(id);
    this.object.add(this.current.group);
  }

  private build(id: DroneId): Look {
    let look = this.built.get(id);
    if (!look) this.built.set(id, (look = (LOOKS[id] ?? mango)()));
    return look;
  }

  update(dt: number, state: FlightState, night: number): void {
    this.time += dt;
    const bob = Math.sin(this.time * 2.1) * 0.025 * Math.max(0, 1 - state.speed / 8);
    this.object.position.set(state.x, state.y + bob, state.z);
    this.object.rotation.set(-state.pitch, -state.heading, -state.roll);
    this.current.update(dt, state, night);
  }
}
