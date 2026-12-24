/** A small mango-shaped quadcopter, about 1.1 m across. Faces -Z. Four draw calls by day, five at night. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { FlightState } from "../core/types.ts";

const MANGO = 0xffce00, NAVY = 0x1f2a3a, LEAF = 0xa5c93d;
const ROTORS: [number, number][] = [[-0.37, -0.37], [0.37, -0.37], [-0.37, 0.37], [0.37, 0.37]];
const ROTOR_Y = 0.13;

function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute("uv");
  const c = new THREE.Color(color);
  const n = out.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  out.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return out;
}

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

/** Motion-blurred two-blade prop as an RGBA texture. */
function propTexture(): THREE.DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * 2 - 1, y = (j + 0.5) / n * 2 - 1;
    const r = Math.hypot(x, y);
    const a = Math.atan2(y, x);
    const blade = Math.pow(Math.abs(Math.cos(a)), 6) * (r < 0.95 ? 1 : 0);
    const rim = r > 0.86 && r < 0.97 ? 0.22 : 0;
    const alpha = r > 0.98 ? 0 : Math.min(1, 0.1 + blade * 0.45 * (1 - r * 0.4) + rim);
    data.set([215, 224, 236, Math.round(alpha * 255)], (j * n + i) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function glowTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const r = Math.hypot((i + 0.5) / n * 2 - 1, (j + 0.5) / n * 2 - 1);
    data.set([255, 240, 200, Math.round(255 * Math.max(0, 1 - r) ** 2)], (j * n + i) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export class DroneModel {
  object = new THREE.Group();
  private rotors: THREE.InstancedMesh;
  private lamps: THREE.MeshBasicMaterial;
  private body: THREE.MeshLambertMaterial;
  private halos: THREE.Points;
  private glow: THREE.Sprite;
  private spin = 0;
  private time = 0;
  private dummy = new THREE.Object3D();

  constructor() {
    this.object.rotation.order = "YXZ";
    // A touch of self light keeps the colours readable in shade and at night.
    this.body = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffffff, emissiveIntensity: 0.06 });
    this.body.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;",
      );
    };
    const body = new THREE.Mesh(airframe(), this.body);
    body.castShadow = true;
    this.object.add(body);

    const disc = new THREE.PlaneGeometry(0.35, 0.35);
    disc.rotateX(-Math.PI / 2);
    this.rotors = new THREE.InstancedMesh(
      disc,
      new THREE.MeshBasicMaterial({ map: propTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      4,
    );
    this.rotors.frustumCulled = false;
    this.object.add(this.rotors);

    const lamps: THREE.BufferGeometry[] = [];
    const lamp = (x: number, y: number, z: number, color: number, r = 0.032) => {
      const g = new THREE.SphereGeometry(r, 8, 6);
      g.translate(x, y, z);
      lamps.push(paint(g, color));
    };
    // Red to port, green to starboard, white at the tail and a headlight.
    lamp(-0.37, -0.02, -0.37, 0xff2a20);
    lamp(-0.37, -0.02, 0.37, 0xff2a20);
    lamp(0.37, -0.02, -0.37, 0x20ff60);
    lamp(0.37, -0.02, 0.37, 0x20ff60);
    lamp(0, 0.02, 0.295, 0xffffff, 0.022);
    lamp(0, -0.11, -0.2, 0xfff0c0, 0.035);
    this.lamps = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    this.object.add(new THREE.Mesh(mergeGeometries(lamps), this.lamps));

    const halo = new THREE.BufferGeometry();
    halo.setAttribute("position", new THREE.Float32BufferAttribute(
      [-0.37, -0.02, -0.37, -0.37, -0.02, 0.37, 0.37, -0.02, -0.37, 0.37, -0.02, 0.37], 3));
    halo.setAttribute("color", new THREE.Float32BufferAttribute([1, 0.05, 0.02, 1, 0.05, 0.02, 0.05, 1, 0.2, 0.05, 1, 0.2], 3));
    this.halos = new THREE.Points(halo, new THREE.PointsMaterial({
      map: glowTexture(), size: 0.42, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, opacity: 0,
    }));
    this.halos.visible = false;
    this.object.add(this.halos);

    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0,
    }));
    this.glow.position.set(0, -0.1, -0.3);
    this.glow.scale.setScalar(0.9);
    this.glow.visible = false;
    this.object.add(this.glow);
    this.spinRotors();
  }

  private spinRotors() {
    ROTORS.forEach(([x, z], i) => {
      this.dummy.position.set(x, ROTOR_Y + 0.008, z);
      this.dummy.rotation.y = this.spin * (i === 0 || i === 3 ? 1 : -1) + i * 1.3;
      this.dummy.updateMatrix();
      this.rotors.setMatrixAt(i, this.dummy.matrix);
    });
    this.rotors.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, state: FlightState, night: number): void {
    this.time += dt;
    // Deliberately slow enough that the blades read as turning rather than strobing.
    this.spin = (this.spin + dt * (17 + state.speed * 0.15 + Math.abs(state.climb))) % (Math.PI * 2);
    this.spinRotors();
    const bob = Math.sin(this.time * 2.1) * 0.025 * Math.max(0, 1 - state.speed / 8);
    this.object.position.set(state.x, state.y + bob, state.z);
    this.object.rotation.set(-state.pitch, -state.heading, -state.roll);
    this.lamps.color.setScalar(0.75 + 0.25 * night);
    this.body.emissiveIntensity = 0.06 + 0.22 * night;
    this.halos.visible = this.glow.visible = night > 0.05;
    (this.halos.material as THREE.PointsMaterial).opacity = night;
    this.glow.material.opacity = night * 0.85;
  }
}
