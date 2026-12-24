/** A Chennai auto-rickshaw that flies: yellow body, black canvas top, open sides, three small wheels. */
import * as THREE from "three";
import { GREEN, Machine, Parts, RED, aim, ball, loft, rod, smooth, type Look, type Section, type Vec3 } from "./common.ts";

const YELLOW = 0xffc400, DEEP = 0xe5a800, CANVAS = 0x2c2e36, SEAM = 0x565964, DARK = 0x2b2f36;
const TYRE = 0x17181b, CHROME = 0xd5dbe2, SEAT = 0x8c2f24, STRIPE = 0x14864a, GLASS = 0x5c86a8;

const MOTORS: Vec3[] = [[-0.305, 0.03, -0.27], [0.305, 0.03, -0.27], [-0.305, 0.03, 0.285], [0.305, 0.03, 0.285]];

/** A thin rounded panel facing along z, centred on (x, y, z). */
function panel(x: number, y: number, z: number, w: number, h: number, depth: number, colour: number, n = 6) {
  return loft([
    { z: z - depth / 2, x, y, w: w / 2, h: h / 2, n },
    { z: z + depth / 2, x, y, w: w / 2, h: h / 2, n },
  ], colour, 32);
}

function wheel(p: Parts, x: number, y: number, z: number, r: number, width: number) {
  const tube = width * 0.42;
  p.add(new THREE.TorusGeometry(r - tube, tube, 10, 24).rotateY(Math.PI / 2).translate(x, y, z), TYRE);
  p.add(new THREE.CylinderGeometry(r - tube * 1.5, r - tube * 1.5, width * 0.55, 18).rotateZ(Math.PI / 2).translate(x, y, z), CHROME);
  p.add(new THREE.CylinderGeometry(r * 0.17, r * 0.17, width * 0.8, 10).rotateZ(Math.PI / 2).translate(x, y, z), DARK);
}

/** A curved mudguard over a wheel: an arch in the y-z plane with a flat, rounded section. */
function mudguard(p: Parts, x: number, y: number, z: number, r: number, width: number, colour: number) {
  const g = new THREE.TorusGeometry(r, 0.012, 8, 24, Math.PI * 0.84);
  g.rotateZ(Math.PI * 0.08);
  g.scale(1, 1, width / 0.024);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  g.translate(x, y, z);
  p.add(g, colour);
}

function airframe(): THREE.BufferGeometry {
  const p = new Parts();

  // Tail: the engine box behind the seat, with a green band round its sides.
  const tail: Section[] = [
    { z: 0.115, y: -0.04, w: 0.19, h: 0.062, hb: 0.082, n: 7 },
    { z: 0.19, y: -0.04, w: 0.195, h: 0.1, hb: 0.082, n: 7 },
    { z: 0.28, y: -0.04, w: 0.195, h: 0.1, hb: 0.082, n: 7 },
    { z: 0.309, y: -0.04, w: 0.18, h: 0.09, hb: 0.072, n: 5 },
    { z: 0.322, y: -0.04, w: 0.15, h: 0.072, hb: 0.05, n: 4 },
  ];
  p.list.push(loft(tail, YELLOW, 40));
  p.list.push(loft(tail.map((s) => ({ ...s, y: -0.076, w: s.w + 0.005, h: 0.014, hb: 0.014, z: s.z + (s.z > 0.3 ? 0.006 : 0) })), STRIPE, 40));
  for (const side of [-1, 1]) {
    wheel(p, side * 0.19, -0.155, 0.2, 0.082, 0.052);
    mudguard(p, side * 0.19, -0.155, 0.2, 0.096, 0.066, DEEP);
    // Low sill along the open sides, and the step under it.
    p.list.push(panel(side * 0.178, -0.092, -0.022, 0.026, 0.052, 0.29, YELLOW));
    p.list.push(panel(side * 0.182, -0.092, -0.022, 0.024, 0.02, 0.28, STRIPE));
  }
  // Floor.
  p.list.push(panel(0, -0.112, -0.03, 0.34, 0.028, 0.3, DARK));

  // Nose: narrow and round at the front, opening out to the dashboard.
  p.list.push(loft(smooth([
    { z: -0.355, y: -0.028, w: 0.032, h: 0.034 },
    { z: -0.34, y: -0.022, w: 0.066, h: 0.056 },
    { z: -0.3, y: -0.015, w: 0.096, h: 0.066 },
    { z: -0.245, y: -0.015, w: 0.14, h: 0.066 },
    { z: -0.2, y: -0.02, w: 0.178, h: 0.066 },
    { z: -0.17, y: -0.028, w: 0.184, h: 0.058 },
  ].map((s) => ({ ...s, n: 2.7 })), 4), YELLOW, 32));
  // Front wheel, fork and mudguard.
  wheel(p, 0, -0.162, -0.285, 0.076, 0.046);
  mudguard(p, 0, -0.162, -0.285, 0.09, 0.066, YELLOW);
  p.add(rod([0, -0.162, -0.285], [0, -0.06, -0.27], 0.016), DARK);
  // The single headlamp: a chrome bezel on the nose (its lens is in the lamp mesh).
  p.add(rod([0, -0.012, -0.325], [0, -0.012, -0.362], 0.046, 0.046, 20), YELLOW);
  p.add(new THREE.TorusGeometry(0.038, 0.009, 8, 24).translate(0, -0.012, -0.363), CHROME);

  // Windscreen, raked back, in a dark frame, with a wiper and two glints.
  const screen: THREE.BufferGeometry[] = [
    panel(0, 0.108, 0, 0.35, 0.15, 0.016, CANVAS, 5),
    panel(0, 0.11, -0.006, 0.31, 0.116, 0.012, GLASS, 5),
  ];
  const glint = (x: number, w: number) => {
    const g = panel(0, 0, 0, w, 0.09, 0.003, 0xc4e2f4, 8);
    g.rotateZ(-0.6);
    g.translate(x, 0.11, -0.0135);
    screen.push(g);
  };
  glint(-0.068, 0.017);
  glint(-0.038, 0.007);
  screen.push(rod([0.03, 0.055, -0.016], [0.092, 0.112, -0.016], 0.0035));
  const wiper = new Parts();
  wiper.add(screen.pop()!, DARK);
  screen.push(wiper.merge());
  for (const g of screen) {
    g.translate(0, -0.035, 0);
    g.rotateX(0.14);
    g.translate(0, 0.035, -0.19);
    p.list.push(g);
  }

  // Posts holding the roof, leaving the sides open.
  for (const side of [-1, 1]) {
    p.add(rod([side * 0.17, 0.02, -0.188], [side * 0.176, 0.195, -0.163], 0.011), CANVAS);
    p.add(rod([side * 0.18, -0.03, 0.13], [side * 0.184, 0.195, 0.13], 0.011), CANVAS);
    // Canvas quarter panels behind the passenger.
    p.list.push(panel(side * 0.185, 0.103, 0.212, 0.016, 0.185, 0.14, CANVAS, 8));
    // Mirrors.
    p.add(rod([side * 0.172, 0.052, -0.2], [side * 0.228, 0.085, -0.235], 0.005), DARK);
    p.list.push(panel(side * 0.232, 0.092, -0.237, 0.036, 0.048, 0.014, DARK, 4));
  }
  // Back of the hood with a small rear window.
  p.list.push(panel(0, 0.125, 0.282, 0.384, 0.16, 0.02, CANVAS, 8));
  p.list.push(panel(0, 0.128, 0.292, 0.21, 0.084, 0.008, YELLOW, 5));
  p.list.push(panel(0, 0.128, 0.296, 0.178, 0.058, 0.008, 0x8fbbd8, 5));

  // Seats: the passenger bench, the driver's seat, and the handlebar.
  p.list.push(panel(0, -0.038, 0.075, 0.3, 0.044, 0.096, SEAT, 4));
  p.list.push(panel(0, 0.04, 0.128, 0.3, 0.115, 0.034, SEAT, 4));
  p.list.push(panel(0, -0.075, 0.08, 0.28, 0.05, 0.07, DARK));
  p.list.push(panel(0, -0.042, -0.075, 0.11, 0.032, 0.064, SEAT, 4));
  p.add(rod([0, -0.1, -0.075], [0, -0.05, -0.075], 0.016), DARK);
  p.add(rod([0, -0.02, -0.19], [0, 0.04, -0.14], 0.009), DARK);
  p.add(rod([-0.075, 0.035, -0.135], [0, 0.043, -0.143], 0.008), DARK);
  p.add(rod([0, 0.043, -0.143], [0.075, 0.035, -0.135], 0.008), DARK);

  // Black canvas top with a rounded front, a yellow piping edge and two seams.
  const roof: Section[] = [
    { z: -0.245, y: 0.19, w: 0.05, h: 0.01, hb: 0.004, n: 2.2 },
    { z: -0.236, y: 0.19, w: 0.098, h: 0.028, hb: 0.01, n: 2.4 },
    { z: -0.215, y: 0.19, w: 0.14, h: 0.047, hb: 0.012, n: 2.6 },
    { z: -0.185, y: 0.19, w: 0.172, h: 0.063, hb: 0.012, n: 2.8 },
    { z: -0.14, y: 0.19, w: 0.197, h: 0.077, hb: 0.012, n: 3 },
    { z: -0.07, y: 0.19, w: 0.207, h: 0.086, hb: 0.012, n: 3 },
    { z: 0.19, y: 0.19, w: 0.207, h: 0.084, hb: 0.012, n: 3 },
    { z: 0.262, y: 0.19, w: 0.204, h: 0.074, hb: 0.012, n: 3 },
    { z: 0.295, y: 0.19, w: 0.194, h: 0.052, hb: 0.012, n: 3 },
    { z: 0.308, y: 0.19, w: 0.176, h: 0.026, hb: 0.01, n: 3 },
  ];
  p.list.push(loft(roof, CANVAS, 40));
  p.list.push(loft(roof.map((s) => ({ ...s, y: 0.186, z: s.z + (s.z > 0 ? 0.007 : -0.007), w: s.w + 0.006, h: 0.007, hb: 0.014 })), YELLOW, 40));
  for (const z of [-0.055, 0.12]) {
    const h = z < 0 ? 0.086 : 0.0848;
    p.list.push(loft([-0.008, 0.008].map((d) => ({ z: z + d, y: 0.19, w: 0.2095, h: h + 0.0025, hb: 0, n: 3 })), SEAM, 40));
  }

  // Number plate (marks only, nothing to read) and lamp housings at the back.
  p.list.push(panel(0, -0.028, 0.326, 0.13, 0.05, 0.01, 0xf2f2ea));
  for (const [x, w] of [[-0.042, 0.018], [-0.017, 0.022], [0.012, 0.014], [0.039, 0.024]]) {
    p.add(new THREE.BoxGeometry(w, 0.02, 0.003).translate(x, -0.028, 0.332), DARK);
  }
  for (const side of [-1, 1]) p.list.push(panel(side * 0.122, -0.028, 0.321, 0.038, 0.056, 0.012, DARK, 4));

  // Short dark arms and small motors, so the auto itself is what you see.
  for (const [x, y, z] of MOTORS) {
    const side = Math.sign(x);
    const root: Vec3 = [side * 0.155, -0.065, z < 0 ? -0.2 : 0.225];
    const tip: Vec3 = [x, y - 0.054, z];
    const len = Math.hypot(tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]);
    p.list.push(aim(loft([
      { z: 0, w: 0.021, h: 0.017, n: 3 },
      { z: len, w: 0.015, h: 0.012, n: 3 },
    ], DARK, 16), root, tip));
    p.add(new THREE.CylinderGeometry(0.028, 0.02, 0.028, 16).translate(x, y - 0.051, z), DARK);
    p.add(new THREE.CylinderGeometry(0.025, 0.028, 0.036, 16).translate(x, y - 0.019, z), DARK);
    p.add(new THREE.CylinderGeometry(0.009, 0.02, 0.014, 12).translate(x, y + 0.005, z), YELLOW);
  }
  return p.merge();
}

export function auto(): Look {
  const lamps = new Parts();
  const halos: [Vec3, number][] = [];
  for (const [x, y, z] of MOTORS) {
    const colour = x < 0 ? RED : GREEN;
    const at: Vec3 = [x + Math.sign(x) * 0.018, y - 0.065, z + (z < 0 ? -0.014 : 0.014)];
    lamps.add(ball(at, 0.015, 10, 8), colour);
    halos.push([at, colour]);
  }
  lamps.add(ball([0, -0.012, -0.362], 0.034, 16, 10).scale(1, 1, 1), 0xfff3c8);
  for (const side of [-1, 1]) {
    lamps.add(panel(side * 0.122, -0.018, 0.329, 0.024, 0.022, 0.008, RED, 3), RED);
    lamps.add(panel(side * 0.122, -0.043, 0.329, 0.024, 0.018, 0.008, 0xff9a1e, 3), 0xff9a1e);
  }
  // Amber markers on the canvas top and a cabin light, so the black hood still shows at night.
  for (const side of [-1, 1]) {
    lamps.add(ball([side * 0.15, 0.235, 0.296], 0.013, 8, 6), 0xffa31a);
    lamps.add(ball([side * 0.135, 0.238, -0.19], 0.012, 8, 6), 0xffa31a);
  }
  lamps.add(ball([0, 0.182, 0.02], 0.018, 10, 8), 0xffe2a8);
  const look = new Machine({
    body: airframe(),
    rotors: MOTORS.map(([x, y, z]): Vec3 => [x, y + 0.016, z]),
    discSize: 0.225,
    lamps,
    halos,
    glow: { at: [0, -0.02, -0.41], size: 0.8 },
  });
  // Small rotors leave room for a bigger auto within the usual width of about 1.1 m.
  look.group.scale.setScalar(1.35);
  return look;
}
