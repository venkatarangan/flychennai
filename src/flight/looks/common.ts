/** Shared helpers for the drone looks: paint, lofts, textures, rotors, lamps and halos. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { FlightState } from "../../core/types.ts";

export interface Look {
  group: THREE.Group;
  /** Animate the look. The group sits at the drone's centre; position and tilt are set by the owner. Must not allocate. */
  update(dt: number, state: FlightState, night: number): void;
}

export type Vec3 = [number, number, number];
export type Colour = number | ((x: number, y: number, z: number) => number);

/** Drop uv and give every vertex a colour. Returns non-indexed geometry, ready to merge. */
export function paint(g: THREE.BufferGeometry, color: Colour): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute("uv");
  const p = out.getAttribute("position");
  const c = new THREE.Color();
  if (typeof color === "number") c.set(color);
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    if (typeof color !== "number") c.set(color(p.getX(i), p.getY(i), p.getZ(i)));
    c.toArray(a, i * 3);
  }
  out.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return out;
}

/** A list of painted parts that merges into one geometry. */
export class Parts {
  list: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: Colour): void { this.list.push(paint(g, color)); }
  merge(): THREE.BufferGeometry {
    const g = mergeGeometries(this.list);
    for (const p of this.list) p.dispose();
    this.list = [];
    return g;
  }
}

/** One cross-section of a loft: centre height y, half width w, half heights up (h) and down (hb). */
export interface Section { z: number; y?: number; x?: number; w: number; h: number; hb?: number; n?: number }

/**
 * A smooth skin over cross-sections listed by increasing z. Sections are superellipses
 * (n = 2 round, higher is boxier). Ends that are not points get flat caps.
 * `color` gets the position and the sine of the angle round the section (+1 top, -1 bottom).
 */
export function loft(
  sections: Section[], color: number | ((x: number, y: number, z: number, s: number) => number), seg = 24,
): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], index: number[] = [];
  const c = new THREE.Color();
  const ring = (q: Section) => {
    const e = 2 / (q.n ?? 2);
    const first = pos.length / 3;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const x = (q.x ?? 0) + Math.sign(ca) * Math.abs(ca) ** e * q.w;
      const y = (q.y ?? 0) + Math.sign(sa) * Math.abs(sa) ** e * (sa >= 0 ? q.h : q.hb ?? q.h);
      pos.push(x, y, q.z);
      c.set(typeof color === "number" ? color : color(x, y, q.z, sa));
      col.push(c.r, c.g, c.b);
    }
    return first;
  };
  const rings = sections.map(ring);
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let j = 0; j < seg; j++) {
      const a = rings[i] + j, b = rings[i] + ((j + 1) % seg);
      const d = rings[i + 1] + j, e = rings[i + 1] + ((j + 1) % seg);
      index.push(a, b, d, b, e, d);
    }
  }
  for (const [q, front] of [[sections[0], true], [sections[sections.length - 1], false]] as const) {
    if (q.w < 1e-4 || q.h < 1e-4) continue;
    const first = ring(q), centre = pos.length / 3;
    const x = q.x ?? 0, y = (q.y ?? 0) + (q.h - (q.hb ?? q.h)) / 2;
    pos.push(x, y, q.z);
    c.set(typeof color === "number" ? color : color(x, y, q.z, 0));
    col.push(c.r, c.g, c.b);
    for (let j = 0; j < seg; j++) {
      const a = first + j, b = first + ((j + 1) % seg);
      if (front) index.push(centre, b, a);
      else index.push(centre, a, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const out = g.toNonIndexed();
  g.dispose();
  return out;
}

/** Catmull-Rom resampling of sections, for smoother lofts. */
export function smooth(sections: Section[], steps: number): Section[] {
  const out: Section[] = [];
  const keys = ["z", "y", "w", "h"] as const;
  const at = (i: number) => sections[Math.max(0, Math.min(sections.length - 1, i))];
  for (let i = 0; i + 1 < sections.length; i++) {
    for (let k = 0; k < steps; k++) {
      const t = k / steps, q: Section = { z: 0, w: 0, h: 0, n: sections[i].n };
      for (const key of keys) {
        const a = at(i - 1)[key] ?? 0, b = at(i)[key] ?? 0, c = at(i + 1)[key] ?? 0, d = at(i + 2)[key] ?? 0;
        const v = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
        q[key] = key === "w" || key === "h" ? Math.max(0, v) : v;
      }
      out.push(q);
    }
  }
  out.push(sections[sections.length - 1]);
  return out;
}

const FORWARD = new THREE.Vector3(0, 0, 1);

/** Turn a part built along +z (from the origin) so that it runs from `a` towards `b`, keeping its top up. */
export function aim<T extends THREE.BufferGeometry>(g: T, a: Vec3, b: Vec3): T {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
  const yaw = Math.atan2(d.x, d.z), pitch = -Math.asin(d.y);
  if (d.lengthSq() < 0.5) d.copy(FORWARD);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ")));
  g.translate(a[0], a[1], a[2]);
  return g;
}

/** A round rod between two points. */
export function rod(a: Vec3, b: Vec3, r0: number, r1 = r0, seg = 8): THREE.BufferGeometry {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, len / 2);
  return aim(g, a, b);
}

export function ball(at: Vec3, r: number, w = 10, h = 8): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h).translate(...at);
}

/** Lambert with vertex colours and a touch of self light, so colours read in shade and at night. */
export function bodyMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.06 });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;",
    );
  };
  return m;
}

function texture(n: number, pixel: (x: number, y: number) => number[]): THREE.DataTexture {
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    data.set(pixel((i + 0.5) / n * 2 - 1, (j + 0.5) / n * 2 - 1), (j * n + i) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

// The two textures are shared by every look and live as long as the page.
let propMap: THREE.DataTexture | undefined, glowMap: THREE.DataTexture | undefined;

/** Motion-blurred two-blade prop as an RGBA texture. */
export function propTexture(): THREE.DataTexture {
  return (propMap ??= texture(128, (x, y) => {
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const blade = Math.pow(Math.abs(Math.cos(a)), 6) * (r < 0.95 ? 1 : 0);
    const rim = r > 0.86 && r < 0.97 ? 0.22 : 0;
    const alpha = r > 0.98 ? 0 : Math.min(1, 0.1 + blade * 0.45 * (1 - r * 0.4) + rim);
    return [215, 224, 236, Math.round(alpha * 255)];
  }));
}

export function glowTexture(): THREE.DataTexture {
  return (glowMap ??= texture(64, (x, y) =>
    [255, 240, 200, Math.round(255 * Math.max(0, 1 - Math.hypot(x, y)) ** 2)]));
}

/** Blurred prop discs, all in one instanced draw call. */
export class Rotors {
  mesh: THREE.InstancedMesh;
  private angle = 0;
  private dummy = new THREE.Object3D();
  private at: Vec3[];

  constructor(at: Vec3[], size: number) {
    this.at = at;
    const disc = new THREE.PlaneGeometry(size, size);
    disc.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(
      disc,
      // Single pass: a flat disc needs no separate back and front draws.
      new THREE.MeshBasicMaterial({
        map: propTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      }),
      at.length,
    );
    this.mesh.frustumCulled = false;
    this.spin(0);
  }

  spin(step: number): void {
    this.angle = (this.angle + step) % (Math.PI * 2);
    for (let i = 0; i < this.at.length; i++) {
      const p = this.at[i];
      this.dummy.position.set(p[0], p[1], p[2]);
      this.dummy.rotation.y = this.angle * (i === 0 || i === 3 ? 1 : -1) + i * 1.3;
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export const RED = 0xff2a20, GREEN = 0x20ff60;

/** Soft additive dots round the navigation lamps. */
export function haloPoints(at: [Vec3, number][], size: number): THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> {
  const g = new THREE.BufferGeometry();
  const tint = (c: number) => (c === RED ? [1, 0.05, 0.02] : c === GREEN ? [0.05, 1, 0.2] : new THREE.Color(c).toArray());
  g.setAttribute("position", new THREE.Float32BufferAttribute(at.flatMap(([p]) => p), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(at.flatMap(([, c]) => tint(c)), 3));
  const points = new THREE.Points(g, new THREE.PointsMaterial({
    map: glowTexture(), size, vertexColors: true, transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0,
  }));
  points.visible = false;
  return points;
}

export function glowSprite(at: Vec3, size: number, color = 0xffffff): THREE.Sprite {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0,
  }));
  s.position.set(...at);
  s.scale.setScalar(size);
  s.visible = false;
  return s;
}

export interface MachineSpec {
  body: THREE.BufferGeometry;
  rotors: Vec3[];
  discSize: number;
  /** Lamp shapes, painted, merged into one unlit mesh. */
  lamps: Parts;
  halos: [Vec3, number][];
  /** Headlight glow. */
  glow: { at: Vec3; size: number };
}

/** The parts every rotor machine shares: a body, spinning discs, lamps, and halos and a headlight glow at night. */
export class Machine implements Look {
  group = new THREE.Group();
  private body = bodyMaterial();
  private rotors: Rotors;
  private lamps = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private halos: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private glow: THREE.Sprite;

  constructor(spec: MachineSpec) {
    const body = new THREE.Mesh(spec.body, this.body);
    body.castShadow = true;
    this.rotors = new Rotors(spec.rotors, spec.discSize);
    this.halos = haloPoints(spec.halos, 0.42);
    this.glow = glowSprite(spec.glow.at, spec.glow.size);
    this.group.add(body, this.rotors.mesh, new THREE.Mesh(spec.lamps.merge(), this.lamps), this.halos, this.glow);
  }

  update(dt: number, state: FlightState, night: number): void {
    // Deliberately slow enough that the blades read as turning rather than strobing.
    this.rotors.spin(dt * (17 + state.speed * 0.15 + Math.abs(state.climb)));
    this.lamps.color.setScalar(0.75 + 0.25 * night);
    this.body.emissiveIntensity = 0.06 + 0.22 * night;
    this.halos.visible = this.glow.visible = night > 0.05;
    this.halos.material.opacity = night;
    this.glow.material.opacity = night * 0.85;
  }
}
