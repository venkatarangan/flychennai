/**
 * A white-throated kingfisher: chestnut head and belly, white bib, long red bill, teal-blue back,
 * wings and tail. One skinned mesh, so the jointed wings and fanning tail cost a single draw call.
 */
import * as THREE from "three";
import type { FlightState } from "../../core/types.ts";
import {
  GREEN, Parts, RED, aim, ball, glowSprite, haloPoints, loft, rod, smooth, type Look, type Section, type Vec3,
} from "./common.ts";

const CHESTNUT = 0x8a3514, DARK_CHESTNUT = 0x6e2a12, WHITE = 0xfbf6ea;
const TEAL = 0x0aa9bd, RUMP = 0x14b9cb, MANTLE = 0x087f9c, BLUE = 0x0b86c4, DEEP = 0x0a64a8, INK = 0x14171f;
const BILL = 0xe0301c, CULMEN = 0x9c1c14;

// Bone order.
const ROOT = 0, HEAD = 1, SHOULDER_L = 2, WRIST_L = 3, SHOULDER_R = 4, WRIST_R = 5, TAIL = 6, FEATHERS = 7;

const NECK: Vec3 = [0, 0.045, -0.11];
const SHOULDER: Vec3 = [0.085, 0.045, -0.05];
const WRIST: Vec3 = [0.29, 0.045, -0.075];
const TAIL_ROOT: Vec3 = [0, 0.02, 0.17];
const TIP: Vec3 = [0.56, 0.045, -0.04];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ramp = (a: number, b: number, v: number) => clamp01((v - a) / (b - a));

/** Attach each vertex to at most two bones. */
function skin(g: THREE.BufferGeometry, pick: (x: number, y: number, z: number) => [number, number, number]) {
  const p = g.getAttribute("position");
  const index = new Uint16Array(p.count * 4), weight = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    const [a, b, k] = pick(p.getX(i), p.getY(i), p.getZ(i));
    index[i * 4] = a;
    index[i * 4 + 1] = b;
    weight[i * 4] = 1 - k;
    weight[i * 4 + 1] = k;
  }
  g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
  g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
  return g;
}

const rigid = (g: THREE.BufferGeometry, bone: number) => skin(g, () => [bone, bone, 0]);

/** Piecewise-smooth curve through (x, value) points. */
function curve(points: [number, number][], x: number): number {
  let i = 0;
  while (i < points.length - 2 && x > points[i + 1][0]) i++;
  const [x0, y0] = points[i], [x1, y1] = points[i + 1];
  return y0 + (y1 - y0) * clamp01((x - x0) / (x1 - x0));
}

const LEAD: [number, number][] = [[0.07, -0.105], [0.14, -0.128], [0.22, -0.132], [0.29, -0.14], [0.36, -0.124], [0.44, -0.09], [0.49, -0.055]];
const TRAIL: [number, number][] = [[0.07, 0.092], [0.15, 0.125], [0.23, 0.13], [0.31, 0.11], [0.4, 0.078], [0.46, 0.04], [0.49, 0.0]];
const SPAN0 = 0.07, SPAN1 = 0.49;

/** Chestnut shoulder, black middle band, blue flight feathers, and the white patch that flashes in flight. */
function wingColour(x: number, v: number, top: boolean): number {
  const bar = Math.floor(x * 34) % 2 === 0;
  const patch = x > 0.33 && x < 0.425 && v > 0.42 - (x - 0.33) * 1.5 && v < 0.86;
  if (x > 0.445) return INK;
  if (patch) return top ? 0xd2f1f8 : WHITE;
  if (!top) {
    if (x < 0.31 && v < 0.5) return CHESTNUT;
    return v > 0.78 || x > 0.425 ? INK : bar ? 0x4f8fb0 : 0x5a9cbc;
  }
  if (x < 0.3) {
    if (v < 0.22) return CHESTNUT;
    if (v < 0.42) return INK;
    if (v < 0.6) return bar ? TEAL : 0x12b8c8;
  }
  if (x > 0.3 && v < 0.3) return INK;
  if (v > 0.86) return DEEP;
  return bar ? BLUE : DEEP;
}

/** The arm of one wing: a closed aerofoil, coloured face by face so the feather patches stay crisp. */
function wingSurface(side: 1 | -1, top: boolean): THREE.BufferGeometry {
  const NX = 38, NV = 15;
  const pos: number[] = [], index: number[] = [];
  const edge = (x: number) => [curve(LEAD, x), curve(TRAIL, x) + 0.009 * Math.abs(Math.sin(x * 55)) * ramp(0.1, 0.16, x)];
  for (let i = 0; i <= NX; i++) {
    const x = SPAN0 + ((SPAN1 - SPAN0) * i) / NX;
    const [z0, z1] = edge(x);
    const thick = curve([[0.07, 0.04], [0.29, 0.022], [0.49, 0.006]], x);
    for (let k = 0; k <= NV; k++) {
      const v = k / NV;
      const t = thick * Math.sin(Math.PI * v ** 0.65);
      const camber = 0.018 * Math.sin(Math.PI * v) * (1 - 0.6 * ramp(0.2, 0.49, x));
      pos.push(side * x, 0.045 + camber + (top ? t * 0.65 : -t * 0.35), z0 + (z1 - z0) * v);
    }
  }
  for (let i = 0; i < NX; i++) for (let k = 0; k < NV; k++) {
    const a = i * (NV + 1) + k, b = a + NV + 1;
    if (top === (side > 0)) index.push(a, a + 1, b, b, a + 1, b + 1);
    else index.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  indexed.setIndex(index);
  indexed.computeVertexNormals();
  const g = indexed.toNonIndexed();
  indexed.dispose();
  const p = g.getAttribute("position");
  const colour = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i += 3) {
    const x = Math.abs(p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const [z0, z1] = edge(x);
    c.set(wingColour(x, clamp01((z - z0) / (z1 - z0)), top));
    for (let k = 0; k < 3; k++) c.toArray(colour, (i + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  return g;
}

/** A flat, round-ended feather from `a` to `b`. */
function feather(a: Vec3, b: Vec3, width: number, colour: (t: number) => number): THREE.BufferGeometry {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const sections: Section[] = [];
  for (const [t, w] of [[0, 0.5], [0.15, 0.85], [0.35, 1], [0.55, 1], [0.66, 0.98], [0.78, 0.9], [0.88, 0.72], [0.96, 0.44], [1, 0.08]]) {
    sections.push({ z: t * len, w: (w * width) / 2, h: 0.0045 * (1 - 0.6 * t) });
  }
  return aim(loft(sections, (_x, _y, z) => colour(z / len), 10), a, b);
}

function wing(side: 1 | -1): THREE.BufferGeometry[] {
  const shoulder = side > 0 ? SHOULDER_R : SHOULDER_L, wrist = side > 0 ? WRIST_R : WRIST_L;
  const bind = (g: THREE.BufferGeometry) => skin(g, (x) => {
    const d = Math.abs(x);
    if (d < 0.2) return [ROOT, shoulder, ramp(0.075, 0.13, d)];
    return [shoulder, wrist, ramp(0.245, 0.335, d)];
  });
  const out = [bind(wingSurface(side, true)), bind(wingSurface(side, false))];
  // Fingered primaries at the tip, each a little lower than the one ahead so they never share a plane.
  const primaries: [Vec3, Vec3, number][] = [
    [[0.385, 0.05, -0.092], [0.565, 0.05, -0.066], 0.042],
    [[0.385, 0.047, -0.062], [0.578, 0.047, -0.016], 0.044],
    [[0.375, 0.044, -0.032], [0.555, 0.044, 0.034], 0.046],
    [[0.365, 0.041, -0.006], [0.515, 0.041, 0.073], 0.048],
    [[0.345, 0.038, 0.014], [0.462, 0.038, 0.103], 0.05],
  ];
  for (const [a, b, w] of primaries) {
    out.push(rigid(feather([side * a[0], a[1], a[2]], [side * b[0], b[1], b[2]], w, (t) => (t < 0.3 ? BLUE : INK)), wrist));
  }
  return out;
}

function body(): THREE.BufferGeometry {
  const shape = smooth([
    { z: -0.292, y: 0.074, w: 0.026, h: 0.028 },
    { z: -0.27, y: 0.079, w: 0.062, h: 0.062 },
    { z: -0.228, y: 0.084, w: 0.092, h: 0.09 },
    { z: -0.172, y: 0.078, w: 0.099, h: 0.094 },
    { z: -0.118, y: 0.052, w: 0.096, h: 0.09 },
    { z: -0.055, y: 0.028, w: 0.112, h: 0.098 },
    { z: 0.02, y: 0.014, w: 0.114, h: 0.098 },
    { z: 0.1, y: 0.014, w: 0.09, h: 0.074 },
    { z: 0.165, y: 0.018, w: 0.064, h: 0.046 },
    { z: 0.215, y: 0.022, w: 0.036, h: 0.022 },
    { z: 0.24, y: 0.022, w: 0, h: 0 },
  ], 5);
  const white = new THREE.Color(WHITE), back = new THREE.Color(), c = new THREE.Color();
  const g = loft(shape, (_x, _y, z, s) => {
    c.set(s > 0.75 ? DARK_CHESTNUT : CHESTNUT);
    // Teal from the shoulders to the rump, brightest at the rear.
    if (z > -0.075) c.lerp(back.set(z > 0.085 ? RUMP : z < 0 ? MANTLE : TEAL), ramp(-0.06, 0.06, s - 0.3 + 0.35 * ramp(0.05, 0.18, z)));
    // White chin, throat and breast: a deep bib that narrows towards the belly.
    const bib = z < -0.19 ? -0.08 - ramp(-0.25, -0.29, z) * 0.3 : -0.08 - 0.92 * ramp(-0.19, 0.045, z) ** 1.6;
    c.lerp(white, ramp(-0.07, 0.07, bib - s));
    return c.getHex();
  }, 48);
  return skin(g, (_x, _y, z) => [HEAD, ROOT, ramp(-0.14, -0.08, z)]);
}

function headParts(): THREE.BufferGeometry {
  const p = new Parts();
  // A heavy dagger of a bill, with a dark line along the gape.
  p.list.push(loft([
    { z: -0.485, y: 0.064, w: 0.002, h: 0.002 },
    { z: -0.45, y: 0.066, w: 0.012, h: 0.012, hb: 0.014 },
    { z: -0.39, y: 0.068, w: 0.022, h: 0.022, hb: 0.028 },
    { z: -0.32, y: 0.07, w: 0.031, h: 0.031, hb: 0.038 },
    { z: -0.27, y: 0.07, w: 0.037, h: 0.037, hb: 0.042 },
  ], (_x, _y, _z, s) => (s > 0.8 ? CULMEN : Math.abs(s) < 0.1 ? CULMEN : BILL), 20));
  for (const side of [-1, 1]) {
    p.add(ball([side * 0.08, 0.107, -0.222], 0.025, 16, 12), 0x120c0a);
    p.add(ball([side * 0.096, 0.119, -0.236], 0.0075, 8, 6), 0xffffff);
  }
  return rigid(p.merge(), HEAD);
}

function extras(): THREE.BufferGeometry {
  const p = new Parts();
  // Small red feet tucked back under the tail.
  for (const side of [-1, 1]) {
    p.add(rod([side * 0.035, -0.06, 0.06], [side * 0.038, -0.078, 0.125], 0.011, 0.009), BILL);
    for (const spread of [-0.014, 0.004, 0.022]) {
      p.add(rod([side * 0.038, -0.078, 0.122], [side * (0.038 + spread), -0.08, 0.165], 0.006, 0.003, 6), BILL);
    }
  }
  return rigid(p.merge(), ROOT);
}

/** Seven tail feathers, the middle one on top and longest, each on its own bone so the tail can fan. */
function tail(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 0; i < FEATHERS; i++) {
    const o = i - 3;
    const y = TAIL_ROOT[1] + 0.012 - Math.abs(o) * 0.0045 - (o > 0 ? 0.0015 : 0);
    const len = 0.255 - o * o * 0.007;
    out.push(rigid(feather([o * 0.011, y, TAIL_ROOT[2] - 0.01], [o * 0.015, y - 0.004, TAIL_ROOT[2] + len], 0.056,
      (t) => (t > 0.88 ? DEEP : Math.abs(o) % 2 ? BLUE : 0x0d97c6)), TAIL + i));
  }
  return out;
}

function lampMesh(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lamp = (at: Vec3, r: number, colour: number, bone: number) => {
    const p = new Parts();
    p.add(ball(at, r, 8, 6), colour);
    parts.push(rigid(p.merge(), bone));
  };
  lamp([-TIP[0], TIP[1], TIP[2]], 0.017, RED, WRIST_L);
  lamp([TIP[0], TIP[1], TIP[2]], 0.017, GREEN, WRIST_R);
  lamp([0, 0.089, 0.095], 0.007, 0xffb45a, ROOT);
  return merge(parts);
}

/** Parts keeps only the geometry; this merge also carries the skin attributes. */
function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const p = new Parts();
  p.list = list;
  return p.merge();
}

/** Lambert with self light and, at night, a warm edge so the bird stands out from the dark city. */
function plumage(rim: { value: number }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.08 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.rim = rim;
    shader.fragmentShader = "uniform float rim;\n" + shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;\n" +
      "totalEmissiveRadiance += rim * vec3( 1.0, 0.52, 0.18 ) * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), 2.5 );",
    );
  };
  return m;
}

class Kingfisher implements Look {
  group = new THREE.Group();
  private bird = new THREE.Group();
  private bones: THREE.Bone[] = [];
  private rim = { value: 0 };
  private material = plumage(this.rim);
  private lamps: THREE.SkinnedMesh;
  private halos = haloPoints([[[-TIP[0], TIP[1], TIP[2]], RED], [[TIP[0], TIP[1], TIP[2]], GREEN]], 0.24);
  private glow = glowSprite([0, -0.03, 0.02], 0.85, 0xffa050);
  private tip = new THREE.Vector3();
  private time = 0;
  private phase = 0.6;
  private lastSpeed = -1;
  private accel = 0;
  private glide = 0;
  private climbing = 0;
  private braking = 0;

  constructor() {
    const bone = (at: Vec3, parent?: THREE.Bone, from: Vec3 = [0, 0, 0]) => {
      const b = new THREE.Bone();
      b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      parent?.add(b);
      this.bones.push(b);
      return b;
    };
    const root = bone([0, 0, 0]);
    bone(NECK, root);
    for (const side of [-1, 1]) {
      const at: Vec3 = [side * SHOULDER[0], SHOULDER[1], SHOULDER[2]];
      const shoulder = bone(at, root);
      const wrist = bone([side * WRIST[0], WRIST[1], WRIST[2]], shoulder, at);
      shoulder.rotation.order = wrist.rotation.order = "ZYX";
    }
    for (let i = 0; i < FEATHERS; i++) bone(TAIL_ROOT, root).rotation.order = "YXZ";
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);

    const mesh = new THREE.SkinnedMesh(merge([body(), headParts(), extras(), ...wing(-1), ...wing(1), ...tail()]), this.material);
    mesh.add(root);
    mesh.bind(skeleton);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    this.lamps = new THREE.SkinnedMesh(lampMesh(), new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    this.lamps.bind(skeleton, mesh.bindMatrix);
    this.lamps.frustumCulled = false;
    this.lamps.visible = false;
    this.halos.frustumCulled = false;
    this.bird.add(mesh, this.lamps, this.halos, this.glow);
    this.group.add(this.bird);
    this.pose(0);
  }

  update(dt: number, state: FlightState, night: number): void {
    this.time += dt;
    if (this.lastSpeed < 0) this.lastSpeed = state.speed;
    if (dt > 0) {
      const k = 1 - Math.exp(-6 * dt);
      this.accel += ((state.speed - this.lastSpeed) / dt - this.accel) * k;
      const slow = 1 - Math.exp(-2.5 * dt);
      this.braking += (clamp01((-this.accel - 1.5) / 6) - this.braking) * k;
      this.climbing += (clamp01(state.climb / 6) - this.climbing) * slow;
      // Glide once fast, unless there is work to do: climbing, braking or speeding up hard.
      const glide = ramp(16, 30, state.speed) * (1 - this.climbing) * (1 - this.braking) * (1 - ramp(3, 9, this.accel));
      this.glide += (glide - this.glide) * slow;
    }
    this.lastSpeed = state.speed;
    const beats = 1.5 + 1.5 * this.climbing + 0.5 * this.braking + 0.5 * ramp(2, 14, state.speed) - 0.6 * this.glide;
    this.phase = (this.phase + dt * beats * Math.PI * 2) % (Math.PI * 2);
    this.pose(state.pitch);

    this.material.emissiveIntensity = 0.08 + 0.26 * night;
    this.rim.value = 0.55 * night;
    this.lamps.visible = this.halos.visible = this.glow.visible = night > 0.05;
    this.halos.material.opacity = night * 0.9;
    this.glow.material.opacity = night * 0.3;
    if (this.halos.visible) this.placeHalos();
  }

  private pose(pitch: number): void {
    const b = this.bones, p = this.phase, t = this.time;
    const glide = this.glide, brake = this.braking, flap = 1 - glide;
    const reach = (0.6 + 0.18 * this.climbing + 0.08 * brake) * flap;
    // Small corrections while gliding: slow, unrelated wobbles, a little different on each side.
    const trim = 0.05 * Math.sin(t * 1.7) + 0.03 * Math.sin(t * 4.3 + 1);
    const lean = 0.035 * Math.sin(t * 1.13 + 2) + 0.02 * Math.sin(t * 3.1);
    for (let side = -1; side <= 1; side += 2) {
      const shoulder = b[side > 0 ? SHOULDER_R : SHOULDER_L], wrist = b[side > 0 ? WRIST_R : WRIST_L];
      const lift = 0.09 + 0.1 * brake + reach * Math.sin(p) + glide * (trim + side * lean);
      const bend = 0.5 * flap * Math.sin(p - 1.1) - 0.09 * glide + glide * trim * 0.6;
      // The wingtips fold back on the way up, and sweep back in a glide.
      const fold = Math.max(0, Math.cos(p)) * flap;
      shoulder.rotation.set(0.14 * flap * Math.cos(p), -side * (0.05 * glide + 0.08 * fold), side * lift);
      wrist.rotation.set(0.2 * flap * Math.cos(p - 1.1), -side * (0.34 * glide + 0.38 * fold), side * bend);
    }
    const fan = 0.075 + 0.03 * (1 - glide) - 0.035 * glide + 0.2 * brake;
    for (let i = 0; i < FEATHERS; i++) {
      const feather = b[TAIL + i];
      feather.rotation.set(0.45 * brake + 0.07 * flap * Math.sin(p - 2) - 0.04, (i - 3) * fan + glide * lean, 0);
    }
    // The head holds still while the body tips and heaves, as a kingfisher's does.
    const heave = -0.022 * flap * Math.sin(p);
    this.bird.position.y = heave;
    b[HEAD].position.set(NECK[0], NECK[1] - heave * 0.6, NECK[2]);
    b[HEAD].rotation.x = pitch * 0.75;
  }

  /** Keep the night halos on the moving wingtips. */
  private placeHalos(): void {
    const at = this.halos.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const shoulder = this.bones[side > 0 ? SHOULDER_R : SHOULDER_L], wrist = this.bones[side > 0 ? WRIST_R : WRIST_L];
      this.tip.set(side * (TIP[0] - WRIST[0]), TIP[1] - WRIST[1], TIP[2] - WRIST[2])
        .applyQuaternion(wrist.quaternion).add(wrist.position)
        .applyQuaternion(shoulder.quaternion).add(shoulder.position);
      at.setXYZ(i, this.tip.x, this.tip.y, this.tip.z);
    }
    at.needsUpdate = true;
  }
}

export function kingfisher(): Look {
  return new Kingfisher();
}
