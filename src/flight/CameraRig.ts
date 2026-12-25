import * as THREE from "three";
import { clamp, damp } from "../core/geo.ts";
import type { CameraMode, ControlInput, FlightState, HeightQuery } from "../core/types.ts";

const DEG = Math.PI / 180;
/** How far the camera tips down when high up, radians, and the heights where that starts and ends. */
const TILT = 0.24, TILT_FROM = 40, TILT_TO = 260;
const signed = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class CameraRig {
  mode: CameraMode = "chase";
  private camera: THREE.PerspectiveCamera;
  private lookX = 0;
  private lookY = 0;
  private idle = 9;
  private yaw = 0;
  private height = 0;
  private lift = 0;
  private back = 7;
  private tilt = 0;
  private fresh = true;
  private lastMode: CameraMode = "chase";
  private reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  private target = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera) { this.camera = camera; }

  /** Turns the camera gently towards an angle to the side of the heading and one below level, radians. */
  lookAside(angle: number, down: number, dt: number): void {
    this.idle = 0;
    this.lookX = signed(this.lookX + signed(angle - this.lookX) * damp(1.6, dt));
    this.lookY += (this.tilt - down - this.lookY) * damp(1.6, dt);
  }

  /** False when the camera sits at the drone, so its model should be hidden. */
  get showDrone(): boolean { return this.mode === "chase"; }

  snap(state: FlightState): void {
    this.lookX = this.lookY = 0;
    this.yaw = state.heading;
    this.height = state.y;
    this.lift = 0;
    this.fresh = true;
    const world: HeightQuery = { groundHeight: () => 0, obstacleHeight: () => -1e4 };
    this.update(0, state, { lookX: 0, lookY: 0 }, world, 1);
    this.fresh = true;
  }

  update(dt: number, state: FlightState, look: Pick<ControlInput, "lookX" | "lookY">, world: HeightQuery, zoom: number): void {
    if (this.mode !== this.lastMode) {
      this.lastMode = this.mode;
      this.lookX = this.lookY = 0;
      this.fresh = true;
    }
    if (look.lookX || look.lookY) {
      this.idle = 0;
      this.lookX = signed(this.lookX + look.lookX);
      this.lookY = clamp(this.lookY + look.lookY, -1.1, 0.8);
    } else this.idle += dt;
    if (this.idle > 1.2 && state.speed > 1) {
      const k = 1 - damp(1.1, dt);
      this.lookX *= k;
      this.lookY *= k;
    }

    // Higher up, look further down: otherwise the view fills with the far distance and hardly changes with height.
    const high = clamp((state.y - Math.max(0, world.groundHeight(state.x, state.z)) - TILT_FROM) / (TILT_TO - TILT_FROM), 0, 1);
    const tilt = TILT * high * (2 - high);
    this.tilt = this.fresh ? tilt : this.tilt + (tilt - this.tilt) * damp(3, dt);
    const lookY = this.lookY - this.tilt;

    if (this.fresh) {
      this.yaw = state.heading;
      this.height = state.y;
      this.back = 7 * zoom;
    } else {
      this.yaw += signed(state.heading - this.yaw) * damp(5, dt);
      this.height += (state.y - this.height) * damp(6, dt);
      this.height = clamp(this.height, state.y - 2.5, state.y + 2.5);
      this.back += (7 * zoom - this.back) * damp(8, dt);
    }

    const cam = this.camera;
    const fx = Math.sin(state.heading), fz = -Math.cos(state.heading);
    cam.up.set(0, 1, 0);

    if (this.mode === "chase") {
      const yaw = this.yaw + this.lookX;
      const cx = Math.sin(yaw), cz = -Math.cos(yaw);
      // Orbit the drone: looking up lowers the camera, looking down raises it.
      const dist = Math.hypot(this.back, this.back * (2.6 / 7));
      const elev = clamp(Math.atan2(2.6, 7) - lookY, -0.15, 1.35);
      let back = Math.cos(elev) * dist;
      const rise = Math.sin(elev) * dist;
      // Pull in if a wall sits between the drone and the camera.
      for (let i = 1; i <= 6; i++) {
        const d = (back * i) / 6;
        const top = world.obstacleHeight(state.x - cx * d, state.z - cz * d);
        if (top > this.height + (rise * i) / 6) {
          back = Math.max(1.6, d - back / 6);
          break;
        }
      }
      const x = state.x - cx * back, z = state.z - cz * back;
      let y = this.height + rise;
      const floor = Math.max(world.groundHeight(x, z), world.obstacleHeight(x, z), 0) + 1.2;
      const need = Math.max(0, floor - y);
      this.lift = this.fresh || need > this.lift ? need : this.lift + (need - this.lift) * damp(3, dt);
      y += this.lift;
      cam.position.set(x, y, z);
      const ahead = 6 * Math.cos(lookY);
      this.target.set(
        state.x + cx * ahead,
        this.height - 0.8 + Math.sin(lookY) * 9,
        state.z + cz * ahead,
      );
      cam.lookAt(this.target);
    } else if (this.mode === "nose") {
      const yaw = state.heading + this.lookX;
      const pitch = clamp(-12 * DEG + lookY, -1.45, 1.2);
      cam.position.set(state.x + fx * 0.6, state.y + 0.1, state.z + fz * 0.6);
      this.target.set(
        cam.position.x + Math.sin(yaw) * Math.cos(pitch),
        cam.position.y + Math.sin(pitch),
        cam.position.z - Math.cos(yaw) * Math.cos(pitch),
      );
      cam.lookAt(this.target);
    } else {
      const yaw = state.heading + this.lookX;
      const tilt = clamp(this.lookY, 0, 0.8);
      cam.position.set(state.x, state.y, state.z);
      cam.up.set(Math.sin(yaw), 0, -Math.cos(yaw));
      this.target.set(state.x + Math.sin(yaw) * Math.tan(tilt), state.y - 1, state.z - Math.cos(yaw) * Math.tan(tilt));
      cam.lookAt(this.target);
    }

    // Wider on portrait screens, and a little wider with speed.
    const base = cam.aspect < 1 ? 74 : 62;
    const kick = this.reduced || this.mode === "down" ? 0 : 12 * clamp(state.speed / 90, 0, 1);
    const fov = this.fresh ? base + kick : cam.fov + (base + kick - cam.fov) * damp(3, dt);
    if (Math.abs(fov - cam.fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
    this.fresh = false;
  }
}
