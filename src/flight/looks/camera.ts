/** A slim white folding camera drone with a gimbal that stays level while the body tilts. */
import * as THREE from "three";
import type { FlightState } from "../../core/types.ts";
import { GREEN, Machine, Parts, RED, aim, ball, bodyMaterial, loft, rod, smooth, type Look, type Vec3 } from "./common.ts";

const WHITE = 0xf1f3f5, PALE = 0xc6ccd4, GREY = 0x8b939e, DARK = 0x343a43, BLACK = 0x15181d;
/** Motor tops: front pair sit a little higher than the rear, as on folding drones. */
const MOTORS: Vec3[] = [[-0.39, 0.07, -0.31], [0.39, 0.07, -0.31], [-0.39, 0.035, 0.34], [0.39, 0.035, 0.34]];
const GIMBAL: Vec3 = [0, -0.098, -0.232];

function airframe(): THREE.BufferGeometry {
  const p = new Parts();
  // Flat tapered body, white above and pale grey below.
  p.list.push(loft(smooth([
    { z: -0.275, y: -0.004, w: 0.062, h: 0.026, n: 3.2 },
    { z: -0.255, y: 0, w: 0.098, h: 0.046, n: 3.2 },
    { z: -0.16, y: 0.002, w: 0.122, h: 0.062, n: 3.2 },
    { z: 0.02, y: 0, w: 0.128, h: 0.062, n: 3.2 },
    { z: 0.16, y: 0.002, w: 0.112, h: 0.052, n: 3.2 },
    { z: 0.25, y: 0.006, w: 0.08, h: 0.033, n: 3.2 },
    { z: 0.272, y: 0.006, w: 0.045, h: 0.016, n: 3.2 },
  ], 5), (_x, _y, _z, s) => (s > -0.1 ? WHITE : PALE), 36));
  // Battery hatch on the back, with a dark seam round it.
  const hatch = (grow: number, lift: number, colour: number) => p.list.push(loft([
    { z: -0.045 - grow, y: 0.054 + lift, w: 0.045 + grow, h: 0.008, hb: 0.02, n: 3 },
    { z: -0.015, y: 0.059 + lift, w: 0.082 + grow, h: 0.016, hb: 0.02, n: 4 },
    { z: 0.16, y: 0.051 + lift, w: 0.074 + grow, h: 0.016, hb: 0.02, n: 4 },
    { z: 0.215 + grow, y: 0.036 + lift, w: 0.048 + grow, h: 0.01, hb: 0.02, n: 3 },
  ], colour, 28));
  hatch(0.007, -0.004, DARK);
  hatch(0, 0, 0xdde1e7);
  p.add(new THREE.CylinderGeometry(0.017, 0.017, 0.008, 14).translate(0, 0.076, 0.02), GREY);
  // Forward sensors and tail vents.
  for (const side of [-1, 1]) {
    p.add(new THREE.CylinderGeometry(0.019, 0.019, 0.012, 14).rotateX(Math.PI / 2).translate(side * 0.042, 0.004, -0.276), DARK);
    p.add(ball([side * 0.042, 0.004, -0.279], 0.012, 10, 8), 0x2c4668);
    p.add(new THREE.BoxGeometry(0.022, 0.008, 0.01).translate(side * 0.022, 0.008, 0.272), BLACK);
  }
  // Folding arms: flat, tapered, with a hinge at the body and a motor pod at the tip.
  MOTORS.forEach(([x, y, z], i) => {
    const front = z < 0, side = Math.sign(x);
    const root: Vec3 = front ? [side * 0.1, 0.022, -0.15] : [side * 0.09, -0.014, 0.13];
    const tip: Vec3 = [x, y - 0.045, z];
    const len = Math.hypot(tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]);
    p.list.push(aim(loft([
      { z: 0, w: 0.038, h: 0.022, n: 3.5 },
      { z: len * 0.6, w: 0.025, h: 0.016, n: 3.5 },
      { z: len, w: 0.023, h: 0.018, n: 3.5 },
    ], front ? WHITE : PALE, 16), root, tip));
    p.add(new THREE.CylinderGeometry(0.032, 0.032, 0.058, 14).translate(root[0], root[1], root[2]), i < 2 ? PALE : GREY);
    p.add(new THREE.CylinderGeometry(0.012, 0.012, 0.064, 10).translate(root[0], root[1], root[2]), DARK);
    // Pod, motor, cap.
    p.add(new THREE.CylinderGeometry(0.044, 0.032, 0.036, 18).translate(x, y - 0.05, z), WHITE);
    p.add(new THREE.CylinderGeometry(0.042, 0.044, 0.042, 18).translate(x, y - 0.012, z), DARK);
    p.add(new THREE.CylinderGeometry(0.03, 0.04, 0.012, 18).translate(x, y + 0.014, z), BLACK);
    p.add(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8).translate(x, y + 0.028, z), GREY);
    if (front) {
      p.add(rod([x, y - 0.06, z], [x, -0.14, z], 0.017, 0.01), PALE);
      p.add(ball([x, -0.14, z], 0.012, 8, 6), DARK);
    } else {
      p.add(rod([side * 0.07, -0.035, 0.17], [side * 0.085, -0.082, 0.19], 0.016, 0.01), PALE);
      p.add(ball([side * 0.085, -0.082, 0.19], 0.012, 8, 6), DARK);
    }
  });
  // Gimbal mount under the nose.
  p.add(new THREE.BoxGeometry(0.075, 0.014, 0.06).translate(0, -0.058, -0.19), DARK);
  p.add(rod([0, -0.055, -0.175], [0, -0.075, -0.175], 0.014), DARK);
  return p.merge();
}

/** The camera and its yoke, centred on the tilt axis. */
function gimbal(): THREE.BufferGeometry {
  const p = new Parts();
  p.add(rod([0, 0.024, 0.057], [0.052, 0.012, 0.03], 0.009), GREY);
  p.add(rod([0.052, 0.012, 0.03], [0.052, 0, 0], 0.009), GREY);
  p.add(rod([0.04, 0, 0], [0.059, 0, 0], 0.017, 0.017, 12), DARK);
  p.list.push(loft([
    { z: -0.038, w: 0.038, h: 0.032, n: 3 },
    { z: -0.03, w: 0.043, h: 0.037, n: 4 },
    { z: 0.026, w: 0.043, h: 0.037, n: 4 },
    { z: 0.038, w: 0.03, h: 0.026, n: 3 },
  ], DARK, 24));
  p.add(new THREE.CylinderGeometry(0.027, 0.027, 0.022, 20).rotateX(Math.PI / 2).translate(0, 0, -0.047), BLACK);
  p.add(new THREE.TorusGeometry(0.022, 0.005, 8, 20).translate(0, 0, -0.058), GREY);
  p.add(ball([0, 0, -0.052], 0.016, 14, 10).scale(1, 1, 1), 0x2f5f9a);
  p.add(ball([-0.007, 0.008, -0.067], 0.004, 6, 4), 0xffffff);
  return p.merge();
}

export function camera(): Look {
  const lamps = new Parts();
  const halos: [Vec3, number][] = [];
  for (const [x, y, z] of MOTORS) {
    const side = Math.sign(x), colour = x < 0 ? RED : GREEN;
    // A status lamp on the outer corner of each motor pod, seen from above, behind and the side.
    const at: Vec3 = [x + side * 0.036, y - 0.047, z + (z < 0 ? -0.012 : 0.024)];
    lamps.add(ball(at, 0.021, 10, 8), colour);
    halos.push([at, colour]);
  }
  lamps.add(ball([0, 0.01, 0.27], 0.012, 8, 6), 0x30ff70);
  lamps.add(ball([0, 0.078, 0.02], 0.009, 8, 6), 0xbfe0ff);

  const machine = new Machine({
    body: airframe(),
    rotors: MOTORS.map(([x, y, z]): Vec3 => [x, y + 0.036, z]),
    discSize: 0.35,
    lamps,
    halos,
    glow: { at: [0, -0.1, -0.32], size: 0.6 },
  });
  const material = bodyMaterial();
  const cam = new THREE.Mesh(gimbal(), material);
  cam.position.set(...GIMBAL);
  // Undoes the body's tilt, which is Rx(-pitch) Rz(-roll): the camera keeps the horizon.
  cam.rotation.order = "ZXY";
  cam.castShadow = true;
  machine.group.add(cam);

  return {
    group: machine.group,
    update(dt: number, state: FlightState, night: number) {
      machine.update(dt, state, night);
      cam.rotation.set(state.pitch, 0, state.roll);
      material.emissiveIntensity = 0.06 + 0.22 * night;
    },
  };
}
