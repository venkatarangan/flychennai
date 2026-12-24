/** The original: a small mango in glasses on a quadcopter (version 1). */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GREEN, Machine, Parts, RED, ball, paint, type Look, type Vec3 } from "./common.ts";

const MANGO = 0xffce00, NAVY = 0x1f2a3a, LEAF = 0xa5c93d;
const ROTORS: [number, number][] = [[-0.37, -0.37], [0.37, -0.37], [-0.37, 0.37], [0.37, 0.37]];
const ROTOR_Y = 0.13;

/** Rounded mango: fat shoulder at the back, a soft beak at the front. */
function mangoBody(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 28, 20);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fat = 1 + 0.12 * z;
    p.setXYZ(i, x * 0.22 * fat, y * 0.165 * fat + 0.03 * z * z - (z < 0 ? 0.02 * z * z : 0), z * 0.27);
  }
  g.computeVertexNormals();
  return g;
}

function leaf(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 14, 8);
  g.scale(0.07, 0.014, 0.14);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getZ(i) / 0.14;
    p.setX(i, p.getX(i) * (1 - 0.6 * t * t));
    p.setY(i, p.getY(i) + 0.03 * t * t);
  }
  g.computeVertexNormals();
  g.translate(0, 0, 0.13);
  g.rotateX(-0.45);
  g.rotateY(0.6);
  g.translate(0.01, 0.2, 0.02);
  return g;
}

function airframe(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [paint(mangoBody(), MANGO), paint(leaf(), LEAF)];
  const add = (g: THREE.BufferGeometry, color: number) => parts.push(paint(g, color));
  const stem = new THREE.CylinderGeometry(0.012, 0.018, 0.08, 6);
  stem.rotateZ(-0.3);
  stem.translate(0.012, 0.19, 0.02);
  add(stem, 0x6b4a25);
  for (const [x, z] of ROTORS) {
    const len = Math.hypot(x, z);
    const arm = new THREE.CylinderGeometry(0.022, 0.032, len, 8);
    arm.rotateX(Math.PI / 2);
    arm.rotateY(Math.atan2(x, z));
    arm.translate(x / 2, 0.01, z / 2);
    add(arm, NAVY);
    const motor = new THREE.CylinderGeometry(0.045, 0.055, 0.11, 12);
    motor.translate(x, 0.05, z);
    add(motor, NAVY);
    const cap = new THREE.CylinderGeometry(0.02, 0.035, 0.03, 10);
    cap.translate(x, 0.12, z);
    add(cap, MANGO);
    // Guard ring round each prop.
    const ring = new THREE.TorusGeometry(0.19, 0.012, 6, 32);
    ring.rotateX(Math.PI / 2);
    ring.translate(x, ROTOR_Y - 0.035, z);
    add(ring, NAVY);
    const strut = new THREE.BoxGeometry(0.38, 0.008, 0.014);
    strut.rotateY(Math.atan2(x, z));
    strut.translate(x, ROTOR_Y - 0.04, z);
    add(strut, NAVY);
  }
  // Camera visor shaped like a pair of glasses.
  for (const side of [-1, 1]) {
    const rim = new THREE.TorusGeometry(0.058, 0.015, 8, 20);
    rim.translate(side * 0.07, 0.015, -0.262);
    add(rim, NAVY);
    const lens = new THREE.SphereGeometry(0.054, 14, 10);
    lens.scale(1, 1, 0.45);
    lens.translate(side * 0.07, 0.015, -0.255);
    add(lens, 0x35527a);
    const shine = new THREE.SphereGeometry(0.012, 6, 4);
    shine.translate(side * 0.07 - 0.018, 0.035, -0.282);
    add(shine, 0xffffff);
    const temple = new THREE.BoxGeometry(0.018, 0.022, 0.2);
    temple.rotateY(side * 0.33);
    temple.translate(side * 0.16, 0.02, -0.17);
    add(temple, NAVY);
    // Landing skids.
    const skid = new THREE.CapsuleGeometry(0.018, 0.32, 3, 8);
    skid.rotateX(Math.PI / 2);
    skid.translate(side * 0.16, -0.23, 0);
    add(skid, NAVY);
    for (const z of [-0.09, 0.09]) {
      const leg = new THREE.CylinderGeometry(0.012, 0.012, 0.13, 6);
      leg.rotateZ(side * 0.35);
      leg.translate(side * 0.135, -0.17, z);
      add(leg, NAVY);
    }
  }
  const bridge = new THREE.BoxGeometry(0.035, 0.016, 0.018);
  bridge.translate(0, 0.025, -0.268);
  add(bridge, NAVY);
  return mergeGeometries(parts);
}

export function mango(): Look {
  const lamps = new Parts();
  const lamp = (x: number, y: number, z: number, color: number, r = 0.032) => lamps.add(ball([x, y, z], r, 8, 6), color);
  // Red to port, green to starboard, white at the tail and a headlight.
  lamp(-0.37, -0.02, -0.37, RED);
  lamp(-0.37, -0.02, 0.37, RED);
  lamp(0.37, -0.02, -0.37, GREEN);
  lamp(0.37, -0.02, 0.37, GREEN);
  lamp(0, 0.02, 0.295, 0xffffff, 0.022);
  lamp(0, -0.11, -0.2, 0xfff0c0, 0.035);
  return new Machine({
    body: airframe(),
    rotors: ROTORS.map(([x, z]): Vec3 => [x, ROTOR_Y + 0.008, z]),
    discSize: 0.35,
    lamps,
    halos: [[[-0.37, -0.02, -0.37], RED], [[-0.37, -0.02, 0.37], RED], [[0.37, -0.02, -0.37], GREEN], [[0.37, -0.02, 0.37], GREEN]],
    glow: { at: [0, -0.1, -0.3], size: 0.9 },
  });
}
