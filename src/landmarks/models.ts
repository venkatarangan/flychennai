/**
 * Procedural landmark models. Metres, authored facing north (-Z), base 2 m below y = 0.
 * Each is one vertex-coloured mesh, plus at most two more for night lights or moving parts.
 * group.userData.update(time, night) animates; setModelNight(night) lights the windows.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type V3 = [number, number, number];
type Pt = [number, number];
type Kind = "solid" | "glow" | "flood";

const solidMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffd29a, emissiveIntensity: 0 });
const glowMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xffb556, emissiveIntensity: 0 });
// Floodlit surfaces glow in their own colour.
const floodMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xf4f8ff, emissiveIntensity: 0 });
const tintEmissive: THREE.Material["onBeforeCompile"] = (shader) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <emissivemap_fragment>",
    "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;",
  );
};
// Monuments get a soft warm uplight after dark.
solidMat.onBeforeCompile = tintEmissive;
floodMat.onBeforeCompile = tintEmissive;

export function setModelNight(night: number): void {
  glowMat.emissiveIntensity = night * 0.85;
  solidMat.emissiveIntensity = night * 0.2;
  floodMat.emissiveIntensity = night * 0.55;
}

const C = {
  white: 0xf3f0e8, cream: 0xf0dfb4, stone: 0xb9b3a6, granite: 0x8d8a85, dark: 0x3a3c42, glass: 0x33465a,
  red: 0xc0392b, brick: 0xa8402f, sandstone: 0x9e3b2a, gold: 0xf2b92e, bronze: 0x4a3526, pink: 0xb59a92,
  grass: 0x4f9a43, tile: 0x9c5a45,
};

const UP = new THREE.Vector3(0, 1, 0);

/** Collects coloured geometry and merges it into one mesh per material. */
class Kit {
  private parts: Record<Kind, THREE.BufferGeometry[]> = { solid: [], glow: [], flood: [] };

  add(geo: THREE.BufferGeometry, color: number, kind: Kind = "solid", gain = 1): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute("uv");
    const c = new THREE.Color(color).multiplyScalar(gain);
    const n = g.getAttribute("position").count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    this.parts[kind].push(g);
  }

  /** Box with its base at y. */
  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, ry = 0, kind: Kind = "solid") {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(0, h / 2, 0);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    this.add(g, color, kind);
  }

  /** Cylinder or cone with its base at y; few segments give flat facets. */
  cyl(rTop: number, rBot: number, h: number, seg: number, color: number, x = 0, y = 0, z = 0, ry = 0, kind: Kind = "solid") {
    let g: THREE.BufferGeometry = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (seg <= 8) {
      g = g.toNonIndexed();
      g.computeVertexNormals();
    }
    g.translate(0, h / 2, 0);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    this.add(g, color, kind);
  }

  /** Surface of revolution from [radius, height] pairs. */
  lathe(profile: Pt[], seg: number, color: number, x = 0, y = 0, z = 0, kind: Kind = "solid") {
    const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    g.translate(x, y, z);
    this.add(g, color, kind);
  }

  /** Extruded polygon footprint [x,z], optionally tapering toward the origin of the footprint. */
  prism(points: Pt[], y: number, h: number, color: number, topScale = 1, x = 0, z = 0, kind: Kind = "solid") {
    let area = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const p = area > 0 ? [...points].reverse() : points;
    const pos: number[] = [];
    const v = (i: number, top: boolean) => {
      const s = top ? topScale : 1;
      pos.push(x + p[i][0] * s, top ? y + h : y, z + p[i][1] * s);
    };
    for (let i = 0; i < p.length; i++) {
      const j = (i + 1) % p.length;
      v(i, false); v(j, false); v(j, true);
      v(i, false); v(j, true); v(i, true);
    }
    for (let [a, b, c] of THREE.ShapeUtils.triangulateShape(p.map(([px, pz]) => new THREE.Vector2(px, pz)), [])) {
      const up = (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]) - (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]);
      if (up < 0) [b, c] = [c, b];
      v(a, true); v(b, true); v(c, true);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    this.add(g, color, kind);
  }

  /** Round bar from a to b. */
  rod(a: V3, b: V3, r: number, color: number, seg = 6, r2 = r) {
    const va = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(va);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r2, r, len, seg);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize()));
    g.translate(va.x, va.y, va.z);
    this.add(g, color);
  }

  ball(r: number, color: number, x: number, y: number, z: number, seg = 10, sy = 1, kind: Kind = "solid") {
    const g = new THREE.SphereGeometry(r, seg, Math.max(5, seg - 3));
    g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.add(g, color, kind);
  }

  /** Gabled roof: ridge along Z (or X when alongX). */
  gable(w: number, rise: number, len: number, color: number, x: number, y: number, z: number, alongX = false) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, rise); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    if (alongX) g.rotateY(Math.PI / 2);
    g.translate(x, y, z);
    this.add(g, color);
  }

  /**
   * A tall pointed or round-topped window on a wall. (x,y,z) is the sill centre,
   * face is the outward direction as a heading: 0 north(-Z), 1 east, 2 south, 3 west.
   */
  window(x: number, y: number, z: number, w: number, h: number, face: number, pointed = false, color = C.glass) {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - w / 2);
    if (pointed) s.lineTo(0, h); else s.absarc(0, h - w / 2, w / 2, 0, Math.PI, false);
    s.lineTo(-w / 2, h - w / 2);
    const g = new THREE.ShapeGeometry(s, 6);
    g.rotateY(Math.PI - (face * Math.PI) / 2);
    g.translate(x, y, z);
    this.add(g, color, "glow");
  }

  /** Clock face with hands; face as for window(). */
  clock(x: number, y: number, z: number, r: number, face: number) {
    const turn = Math.PI - (face * Math.PI) / 2;
    const flat = (g: THREE.BufferGeometry, out: number, color: number, kind: Kind) => {
      g.translate(0, 0, out);
      g.rotateY(turn);
      g.translate(x, y, z);
      this.add(g, color, kind);
    };
    flat(new THREE.CircleGeometry(r * 1.18, 24), 0.05, C.dark, "solid");
    flat(new THREE.CircleGeometry(r, 24), 0.12, 0xfff6dc, "glow");
    const hand = (len: number, angle: number) => {
      const g = new THREE.PlaneGeometry(r * 0.1, len);
      g.translate(0, len / 2, 0);
      g.rotateZ(angle);
      flat(g, 0.18, C.dark, "solid");
    };
    hand(r * 0.55, 1.05);
    hand(r * 0.82, -1.05);
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [kind, mat] of [["solid", solidMat], ["glow", glowMat], ["flood", floodMat]] as const) {
      if (!this.parts[kind].length) continue;
      const mesh = new THREE.Mesh(mergeGeometries(this.parts[kind]), mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

/** Triangle with its corners cut, for the lighthouse. */
function triangle(r: number, cut = 0.2): Pt[] {
  const c = [0, 1, 2].map((i): Pt => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  return c.flatMap((p, i) => [mix(p, c[(i + 2) % 3], cut), mix(p, c[(i + 1) % 3], cut)]);
}

function lighthouse(): THREE.Group {
  const k = new Kit();
  k.cyl(11, 11.6, 3.4, 8, C.stone, 0, -2);
  const bands = 9, y0 = 1.4, h = 34.6 / bands;
  for (let i = 0; i < bands; i++) {
    const r = 7.4 - (i * 2.2) / bands;
    k.prism(triangle(r), y0 + i * h, h, i % 2 ? C.white : C.red, 1 - 2.2 / bands / r);
  }
  k.prism(triangle(7.6, 0.25), 36, 1, C.white);
  for (const [px, pz] of triangle(7.3, 0.25)) k.box(0.25, 1.4, 0.25, C.dark, px, 37, pz);
  const rail = triangle(7.3, 0.25);
  rail.forEach(([x, z], i) => {
    const [x2, z2] = rail[(i + 1) % rail.length];
    k.rod([x, 38.4, z], [x2, 38.4, z2], 0.14, C.dark, 4);
  });
  k.cyl(3.4, 3.6, 1.2, 12, C.white, 0, 37);
  k.cyl(2.9, 2.9, 3.6, 12, 0xbfe0ea, 0, 38.2, 0, 0, "glow");
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.box(0.18, 3.6, 0.18, C.dark, Math.cos(a) * 2.95, 38.2, Math.sin(a) * 2.95);
  }
  k.cyl(3.4, 3.4, 0.5, 12, C.white, 0, 41.8);
  k.lathe([[3.2, 0], [2.8, 0.9], [1.8, 1.7], [0.5, 2.2], [0, 2.3]], 16, C.red, 0, 42.3);
  k.cyl(0.12, 0.3, 1.6, 6, C.dark, 0, 44.4);
  const group = k.build();

  // Two soft beams sweeping round at night.
  const cone = (dir: number) => {
    const g = new THREE.CylinderGeometry(9, 0.6, 260, 16, 1, true);
    g.translate(0, 130, 0);
    g.rotateZ(-dir * Math.PI / 2);
    const p = g.getAttribute("position");
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) col.fill(Math.abs(p.getX(i)) > 100 ? 0 : 1, i * 3, i * 3 + 3);
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return g;
  };
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe9a8, vertexColors: true, transparent: true, opacity: 0, depthWrite: false,
    blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  });
  const beam = new THREE.Mesh(mergeGeometries([cone(1), cone(-1)]), beamMat);
  beam.position.y = 40;
  beam.visible = false;
  group.add(beam);
  group.userData.update = (t: number, night: number) => {
    beam.visible = night > 0.05;
    beamMat.opacity = night * 0.16;
    beam.rotation.y = -t * 0.7;
  };
  return group;
}

function labour(): THREE.Group {
  const k = new Kit();
  k.box(11, 2.6, 8, C.granite, 0, -2);
  k.box(8.6, 1.4, 6, C.pink, 0, 0.6);
  k.box(7.4, 1.0, 5, C.granite, 0, 2);
  const rock = new THREE.IcosahedronGeometry(1.5, 0);
  rock.scale(1.25, 1.1, 1);
  rock.rotateZ(0.4);
  rock.rotateX(0.3);
  rock.translate(-0.8, 4.3, 0);
  k.add(rock, C.stone);
  // Four men heaving at the rock: three push from the right, one levers from the left.
  const man = (x: number, z: number, dir: number, lean: number) => {
    const hip: V3 = [x, 4.2, z];
    const chest: V3 = [x + dir * lean, 5.3, z];
    k.rod([x - dir * 0.9, 3, z - 0.2], hip, 0.17, C.bronze, 6, 0.26);
    k.rod([x + dir * 0.35, 3, z + 0.3], [x + dir * 0.55, 3.8, z + 0.3], 0.17, C.bronze);
    k.rod([x + dir * 0.55, 3.8, z + 0.3], hip, 0.2, C.bronze, 6, 0.26);
    k.rod(hip, chest, 0.3, C.bronze, 8, 0.45);
    k.ball(0.34, C.bronze, x + dir * (lean + 0.35), 5.8, z, 8);
    for (const s of [-0.35, 0.35]) k.rod([chest[0], 5.25, z + s], [chest[0] + dir * 0.9, 4.6, z + s * 0.6], 0.14, C.bronze);
  };
  man(2.2, -1.4, -1, 0.8);
  man(2.7, 0, -1, 0.9);
  man(2.2, 1.4, -1, 0.8);
  man(-3.1, 0.2, 1, 0.6);
  k.rod([-3.2, 3, 1.2], [-0.8, 4.2, 0.4], 0.1, C.dark);
  return k.build();
}

const NAPIER_HEADING = 13.1;

function napier(): THREE.Group {
  const k = new Kit();
  const spans = 6, span = 25, rise = 7.5, half = (spans * span) / 2, side = 13.5;
  for (const x of [-side, side]) {
    for (let s = 0; s < spans; s++) {
      const z0 = -half + s * span;
      const at = (t: number): V3 => [x, 0.9 + rise * 4 * t * (1 - t), z0 + 0.5 + t * (span - 1)];
      for (let i = 0; i < 14; i++) k.rod(at(i / 14), at((i + 1) / 14), 0.55, C.white, 6);
      for (let i = 1; i < 7; i++) {
        const top = at(i / 7);
        k.box(0.4, top[1] - 0.6, 0.4, C.white, x, 0.6, top[2]);
      }
    }
    k.box(1.3, 0.9, spans * span, C.white, x, 0.2, 0);
    for (let s = 0; s <= spans; s++) {
      const z = -half + s * span;
      k.box(2.2, 3.6, 1.6, C.cream, x, -2, z);
      k.cyl(0.12, 0.16, 2.2, 6, C.dark, x, 1.6, z);
      k.ball(0.45, 0xfff1c4, x, 4, z, 8, 1, "glow");
    }
  }
  const group = new THREE.Group();
  const inner = k.build();
  inner.rotation.y = -THREE.MathUtils.degToRad(NAPIER_HEADING);
  group.add(inner);
  return group;
}

function stadium(): THREE.Group {
  const k = new Kit();
  const RX = 82.5, RZ = 95, SEG = 56;
  const at = (i: number, inset: number, y: number): V3 => {
    const a = (i / SEG) * Math.PI * 2;
    return [Math.cos(a) * (RX - inset), y, Math.sin(a) * (RZ - inset)];
  };
  /** A band round the oval between two [inset, height] points; visible from the side facing the pitch or sky. */
  const band = (a: Pt, b: Pt, colors: (i: number) => number, kind: Kind = "solid", from = 0, to = SEG) => {
    for (let i = from; i < to; i++) {
      const p0 = at(i, a[0], a[1]), p1 = at(i + 1, a[0], a[1]), q0 = at(i, b[0], b[1]), q1 = at(i + 1, b[0], b[1]);
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([...p0, ...p1, ...q1, ...p0, ...q1, ...q0], 3));
      g.computeVertexNormals();
      k.add(g, colors(i), kind);
    }
  };
  const seats = [0xffce00, 0xffce00, 0x2e6fb5, 0x2e6fb5, 0xe8872b, 0xe8872b, 0xe9e6dd];
  const seat = (i: number) => seats[Math.floor(i / 2) % seats.length];
  band([32, -2], [32, 3], () => C.white);
  band([32, 3], [21, 8], seat, "flood");
  band([21, 8], [20, 9.5], () => C.white);
  band([20, 9.5], [4, 19], seat, "flood");
  band([4, 19], [0, 19], () => C.stone);
  band([0, 19], [0, -2], () => C.cream);
  for (const y of [4, 9, 14]) band([-0.1, y + 2.6], [-0.1, y], () => C.glass, "glow");
  for (let i = 0; i < SEG; i += 2) {
    const [x, , z] = at(i, -0.4, 0);
    k.box(1.2, 21, 1.2, C.white, x, -2, z);
  }
  // White tensile roofs: a ring of shallow cones on slim posts.
  const roofs = 20;
  for (let i = 0; i < roofs; i++) {
    const [x, , z] = at((i / roofs) * SEG, 9, 0);
    k.cyl(0.35, 0.35, 16, 6, C.stone, x, 12, z);
    k.lathe([[14, 0], [9, 1.6], [4.5, 4.4], [1.4, 8.4], [0, 10.5]], 8, 0xffffff, x, 26, z);
    k.lathe([[0, 6.2], [14, -0.2]], 8, 0xd8d5cc, x, 26, z);
    k.cyl(0.12, 0.12, 3, 4, C.dark, x, 36, z);
  }
  // Outfield with mown rings, and the pitch.
  const oval = (inset: number): Pt[] => Array.from({ length: SEG }, (_, i): Pt => {
    const p = at(i, inset, 0);
    return [p[0], p[2]];
  });
  k.prism(oval(31.8), -2, 2.3, C.grass, 1, 0, 0, "flood");
  [40, 46, 52, 58].forEach((inset, i) => k.prism(oval(inset), 0.3, 0.04 * (i + 1), i % 2 ? C.grass : 0x5fae4e, 1, 0, 0, "flood"));
  k.box(3.2, 0.3, 22, 0xd9bd82, 0, 0.3, 0, 0, "flood");
  // Floodlight masts.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 72, z = sz * 82;
    k.rod([x, -2, z], [x, 58, z], 1.3, 0xaeb6bd, 8, 0.6);
    const face = Math.atan2(-x, -z);
    k.box(11, 6.6, 1.2, C.dark, x, 56, z, face);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 5; c++) {
      const off = (c - 2) * 2;
      const lamp = new THREE.BoxGeometry(1.5, 1.5, 0.5);
      lamp.rotateY(face);
      lamp.translate(x + Math.cos(face) * off + Math.sin(face) * 0.75, 57.25 + r * 2.1,
        z - Math.sin(face) * off + Math.cos(face) * 0.75);
      k.add(lamp, 0xffffff, "flood", 5);
    }
  }
  return k.build();
}

function warMemorial(): THREE.Group {
  const k = new Kit();
  k.cyl(13, 13.5, 2.6, 32, C.granite, 0, -2);
  k.cyl(11.4, 11.8, 0.7, 32, C.stone, 0, 0.6);
  k.cyl(10.2, 10.6, 0.7, 32, C.white, 0, 1.3);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const x = Math.cos(a) * 8.6, z = Math.sin(a) * 8.6;
    k.box(1.4, 0.5, 1.4, C.cream, x, 2, z, -a);
    k.cyl(0.42, 0.55, 6.2, 10, C.white, x, 2.5, z);
    k.box(1.3, 0.45, 1.3, C.cream, x, 8.7, z, -a);
  }
  k.lathe([[7.7, 0], [9.6, 0], [9.6, 0.9], [10.1, 1.1], [10.1, 1.6], [7.7, 1.6], [7.7, 0]], 48, C.white, 0, 9.15);
  k.prism([[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]], 2, 11, C.white, 0.6);
  k.cyl(0, 1, 1.4, 4, C.gold, 0, 13, 0, Math.PI / 4);
  return k.build();
}

function flagTexture(): THREE.DataTexture {
  const w = 192, h = 128;
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    // Row 0 is the bottom of the flag.
    let c = j < h / 3 ? [19, 136, 8] : j < (2 * h) / 3 ? [255, 255, 255] : [255, 153, 51];
    const dx = i - w / 2, dy = j - h / 2, r = Math.hypot(dx, dy);
    const spoke = Math.abs(((Math.atan2(dy, dx) / (Math.PI * 2)) * 24 + 48.5) % 1 - 0.5) * r * (Math.PI / 12) < 0.8;
    if (r < 20 && (r > 16.5 || r < 4 || spoke)) c = [0, 0, 128];
    data.set([...c, 255], (j * w + i) * 4);
  }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Fort St George flag mast, 90 m ahead of the landmark point. */
function flagstaff(): THREE.Group {
  const k = new Kit();
  const Z = -90;
  k.cyl(4.6, 5, 3, 8, C.stone, 0, -2, Z);
  k.cyl(3, 3.4, 1.4, 8, C.white, 0, 1, Z);
  k.rod([0, 2, Z], [0, 45, Z], 0.6, C.white, 10, 0.25);
  k.ball(0.55, C.gold, 0, 45.4, Z);
  for (const [dx, dz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) k.rod([dx, -0.5, Z + dz], [0, 24, Z], 0.08, C.dark, 4);
  const group = k.build();

  const W = 12, H = 8;
  const geo = new THREE.PlaneGeometry(W, H, 24, 8);
  geo.translate(W / 2, 0, 0);
  const flag = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({
    map: flagTexture(), side: THREE.DoubleSide, emissive: 0x181818,
  }));
  flag.position.set(0.3, 45 - H / 2, Z);
  flag.castShadow = true;
  group.add(flag);
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const base = Float32Array.from(pos.array);
  group.userData.update = (t: number) => {
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], s = x / W;
      pos.setZ(i, Math.sin(x * 0.75 - t * 4) * 0.9 * s);
      pos.setY(i, base[i * 3 + 1] - s * s * 0.8 + Math.sin(x * 0.6 - t * 3) * 0.25 * s);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };
  (group.userData.update as (t: number) => void)(0);
  return group;
}

/** Onion dome with a neck and finial, base at y; total height about 1.75 r. */
function onion(k: Kit, x: number, y: number, z: number, r: number, color: number) {
  k.lathe([[0.86, 0], [1.02, 0.28], [1.04, 0.52], [0.94, 0.76], [0.7, 0.98], [0.4, 1.16], [0.16, 1.32], [0.08, 1.45], [0, 1.45]]
    .map(([a, b]): Pt => [a * r, b * r]), 18, color, x, y, z);
  k.cyl(r * 0.04, r * 0.07, r * 0.4, 6, C.gold, x, y + r * 1.4, z);
  k.ball(r * 0.09, C.gold, x, y + r * 1.6, z, 8);
}

/** Domes of the High Court, set on shafts that rise through the court building below. */
function courtDome(): THREE.Group {
  const k = new Kit();
  const tower = (x: number, z: number, half: number, top: number, r: number) => {
    k.box(half * 2, top + 2, half * 2, C.sandstone, x, -2, z);
    k.box(half * 2.3, 0.9, half * 2.3, C.cream, x, top, z);
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2, s = Math.sin(a), c = -Math.cos(a);
      for (const off of [-0.45, 0.45]) {
        k.window(x + s * (half + 0.06) - c * off * half, top - half * 1.5, z + c * (half + 0.06) + s * off * half,
          half * 0.5, half * 1.2, f, true);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const px = x + sx * half, pz = z + sz * half;
      k.cyl(half * 0.14, half * 0.14, half * 0.7, 8, C.cream, px, top, pz);
      onion(k, px, top + half * 0.7, pz, half * 0.22, C.sandstone);
    }
    k.cyl(r * 0.92, r, r * 0.95, 8, C.sandstone, x, top + 0.9, z);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.box(r * 0.14, r * 0.95, r * 0.14, C.cream, x + Math.sin(a) * r, top + 0.9, z - Math.cos(a) * r, -a);
    }
    k.cyl(r * 1.15, r * 1.05, 0.7, 16, C.cream, x, top + 0.9 + r * 0.95, z);
    onion(k, x, top + 1.6 + r * 0.95, z, r, 0xb0472f);
  };
  tower(0, 0, 8, 31, 7.2);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) tower(sx * 48, sz * 44, 4.6, 22, 4.2);
  tower(0, -58, 4.6, 24, 4.4);
  tower(-52, 0, 3.4, 20, 3);
  tower(52, 0, 3.4, 20, 3);
  return k.build();
}

const square = (h: number): Pt[] => [[-h, -h], [h, -h], [h, h], [-h, h]];

function clockTower(): THREE.Group {
  const k = new Kit();
  k.box(12, 9, 12, C.brick, 0, -2);
  k.box(12.8, 0.8, 12.8, C.cream, 0, 7);
  k.box(9, 19, 9, C.brick, 0, 7.8);
  for (const y of [13.5, 20, 26.5]) k.box(10, 0.6, 10, C.cream, 0, y);
  for (const x of [-4.5, 4.5]) for (const z of [-4.5, 4.5]) {
    k.box(1.3, 27, 1.3, C.brick, x, 0, z);
    k.box(1.5, 0.5, 1.5, C.cream, x, 27, z);
    k.cyl(0.85, 0.85, 7.5, 8, C.brick, x, 27.5, z);
    k.cyl(1.1, 1.1, 0.4, 8, C.cream, x, 34.8, z);
    k.cyl(0, 1.05, 3.4, 8, C.cream, x, 35.2, z);
  }
  k.box(8.6, 7.4, 8.6, C.brick, 0, 27.1);
  k.box(9.8, 0.8, 9.8, C.cream, 0, 34.5);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2, s = Math.sin(a), c = -Math.cos(a);
    k.clock(s * 4.32, 31, c * 4.32, 2.5, f);
    for (const off of [-1.7, 1.7]) {
      for (const [y, h] of [[1, 4.5], [8.8, 3.8], [15, 4], [21.3, 4.3]]) {
        const d = y < 7 ? 6.06 : 4.56;
        k.window(s * d - c * off, y, c * d + s * off, 1.8, h, f, true);
      }
    }
    k.gable(3.2, 2.2, 0.5, C.cream, s * 4.4, 35.3, c * 4.4, f % 2 === 1);
  }
  k.prism(square(4.2), 35.3, 5, C.tile, 0.08);
  k.cyl(0.1, 0.2, 2, 6, C.gold, 0, 40.2);
  return k.build();
}

function ripon(): THREE.Group {
  const k = new Kit();
  const W = 85, D = 38;
  k.box(W + 2, 3, D + 2, C.stone, 0, -2);
  k.box(W - 3, 15, D - 3, C.white, 0, 1);
  for (const y of [6, 11, 16]) k.box(W, 0.7, D, C.white, 0, y);
  k.box(W - 1, 1.2, D - 1, C.white, 0, 16.7);
  k.box(W - 6, 0.4, D - 6, C.stone, 0, 17.9);
  // Arched verandahs on all four sides, with columns between.
  for (let floor = 0; floor < 3; floor++) {
    const y = 1.6 + floor * 5;
    for (let x = -38; x <= 38; x += 4) {
      if (Math.abs(x) < 7) continue;
      k.window(x, y, -(D / 2 - 1.44), 2.4, 3.8, 0);
      k.window(x, y, D / 2 - 1.44, 2.4, 3.8, 2);
    }
    for (let z = -14; z <= 14; z += 4) {
      k.window(W / 2 - 1.44, y, z, 2.4, 3.8, 1);
      k.window(-(W / 2 - 1.44), y, z, 2.4, 3.8, 3);
    }
  }
  for (let x = -40; x <= 40; x += 4) {
    if (Math.abs(x) < 7) continue;
    for (const z of [-D / 2 + 0.3, D / 2 - 0.3]) k.cyl(0.35, 0.42, 15, 8, C.white, x, 1, z);
  }
  // End pavilions.
  for (const x of [-36, 36]) for (const z of [-15, 15]) {
    k.box(11, 19, 11, C.white, x, 0, z);
    k.box(12, 0.8, 12, C.white, x, 19, z);
    k.lathe([[4, 0], [3.8, 1.4], [2.6, 2.8], [0.8, 3.6], [0, 3.7]], 8, C.white, x, 19.8, z);
    k.window(x, 14, z + Math.sign(z) * 5.56, 3, 3.8, z < 0 ? 0 : 2);
  }
  // Central clock tower.
  const Z = -D / 2 + 4;
  k.box(13, 24, 11, C.white, 0, 0, Z);
  k.box(14.4, 0.8, 12.4, C.cream, 0, 24, Z);
  k.window(0, 0.6, Z - 5.56, 5, 8, 0);
  for (const x of [-3.5, 0, 3.5]) k.window(x, 17.5, Z - 5.56, 2.2, 4.8, 0);
  k.box(9, 9, 9, C.white, 0, 24.8, Z);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    k.clock(Math.sin(a) * 4.52, 29.6, Z - Math.cos(a) * 4.52, 2.5, f);
  }
  k.box(10.2, 0.7, 10.2, C.cream, 0, 33.8, Z);
  k.cyl(3.4, 3.4, 4, 8, C.white, 0, 34.5, Z);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    k.window(Math.sin(a) * 3.22, 35, Z - Math.cos(a) * 3.22, 1.4, 2.8, f);
  }
  k.cyl(4, 4, 0.5, 8, C.cream, 0, 38.5, Z);
  k.lathe([[3.5, 0], [3.2, 1.3], [2.1, 2.5], [0.6, 3.2], [0, 3.3]], 16, C.white, 0, 39, Z);
  k.cyl(0.08, 0.2, 2, 6, C.gold, 0, 42, Z);
  return k.build();
}

function lic(): THREE.Group {
  const k = new Kit();
  const W = 50, D = 18, floors = 15, fh = 3.3;
  k.box(W + 6, 5, D + 8, C.stone, 0, -2);
  k.box(W - 0.8, floors * fh, D - 0.8, 0xe4ddcb, 0, 3);
  for (let i = 0; i < floors; i++) {
    const y = 3 + i * fh;
    k.box(W + 0.4, 0.55, D + 0.4, C.white, 0, y);
    for (let x = -22.5; x <= 22.5; x += 3) {
      k.box(2.2, 1.9, 0.2, C.glass, x, y + 0.9, -(D / 2 - 0.36), 0, "glow");
      k.box(2.2, 1.9, 0.2, C.glass, x, y + 0.9, D / 2 - 0.36, 0, "glow");
    }
    for (let z = -5.2; z <= 5.2; z += 3.5) {
      k.box(0.2, 1.9, 2.2, C.glass, W / 2 - 0.36, y + 0.9, z, 0, "glow");
      k.box(0.2, 1.9, 2.2, C.glass, -(W / 2 - 0.36), y + 0.9, z, 0, "glow");
    }
  }
  for (let x = -24; x <= 24; x += 6) for (const z of [-D / 2, D / 2]) k.box(0.45, floors * fh, 0.7, C.white, x, 3, z);
  const top = 3 + floors * fh;
  k.box(W + 1.2, 1.8, D + 1.2, C.white, 0, top);
  k.box(14, 2.4, 9, 0xd8d2c2, 6, top + 1.6);
  k.box(10, 2.2, 0.4, 0x1c4f9c, -12, top + 1.8, -D / 2 + 1);
  k.box(1.4, 1.4, 0.2, C.gold, -12, top + 2.2, -D / 2 + 0.75, 0, "glow");
  k.cyl(0.1, 0.15, 3, 6, C.dark, 6, top + 4);
  return k.build();
}

/** Painted Dravidian gopuram 45 m ahead, with temple wall and vimana behind it. */
function gopuram(): THREE.Group {
  const k = new Kit();
  const Z = -45;
  const paints = [0xe0567a, 0x2f9e8f, 0xf2b92e, 0x3d7fc4, 0xf0e6d0, 0x6fae45, 0xd9532c, 0x8e5bb0];
  let seed = 7;
  const paint = () => paints[(seed = (seed * 73 + 31) % 101) % paints.length];
  k.box(21, 10, 13, C.granite, 0, -2, Z);
  k.box(22.4, 0.9, 14.4, C.cream, 0, 8, Z);
  for (const s of [-1, 1]) {
    k.window(0, 0, Z + s * 6.56, 4.4, 6.8, s < 0 ? 0 : 2, false, C.dark);
    for (const x of [-8.6, -5.4, 5.4, 8.6]) k.box(1, 8, 0.5, C.stone, x, 0, Z + s * 6.6);
  }
  let y = 8.9;
  const grounds = [0xd97b5f, 0x5fa8a0, 0xe0a64a, 0xc86a86, 0x6c97c2, 0xd9925a, 0x7fae6a];
  for (let i = 0; i < 7; i++) {
    const w = 19.5 - i * 1.55, d = 11.6 - i * 0.95, h = 3.5 - i * 0.15;
    k.box(w, h, d, grounds[i], 0, y, Z);
    k.box(w + 1.3, 0.45, d + 1.3, i % 2 ? C.cream : 0xf2c94c, 0, y + h - 0.45, Z);
    // Rows of figures and little shrines.
    const n = Math.floor(w / 1.25);
    for (let j = 0; j < n; j++) {
      const x = (j - (n - 1) / 2) * (w / n);
      const tall = h * (0.42 + ((j * 5 + i) % 3) * 0.08);
      for (const s of [-1, 1]) {
        const c = paint();
        k.box(0.62, tall, 0.55, c, x, y + 0.15, Z + s * (d / 2 + 0.2));
        k.box(0.36, 0.36, 0.4, C.cream, x, y + 0.15 + tall, Z + s * (d / 2 + 0.2));
      }
    }
    const m = Math.floor(d / 1.5);
    for (let j = 0; j < m; j++) {
      const z = Z + (j - (m - 1) / 2) * (d / m);
      for (const s of [-1, 1]) k.box(0.55, h * 0.55, 0.62, paint(), s * (w / 2 + 0.2), y + 0.15, z);
    }
    for (const s of [-1, 1]) {
      k.box(2, h * 0.85, 0.5, C.cream, 0, y, Z + s * (d / 2 + 0.45));
      k.box(1.1, h * 0.6, 0.2, C.dark, 0, y, Z + s * (d / 2 + 0.75));
    }
    y += h;
  }
  // Barrel-vaulted crown with golden kalasams.
  const vault = new THREE.CylinderGeometry(2.7, 2.7, 9.6, 16, 1, false, 0, Math.PI);
  vault.rotateZ(Math.PI / 2);
  vault.translate(0, y, Z);
  k.add(vault, 0x2f9e8f);
  for (const s of [-1, 1]) {
    const end = new THREE.TorusGeometry(2.55, 0.55, 8, 16, Math.PI);
    end.rotateY(Math.PI / 2);
    end.translate(s * 4.9, y, Z);
    k.add(end, 0xf2c94c);
    k.ball(0.9, 0xd9532c, s * 5, y + 1, Z, 8);
  }
  for (let i = -3; i <= 3; i++) {
    k.lathe([[0.2, 0], [0.55, 0.45], [0.25, 0.9], [0.4, 1.2], [0.08, 1.6], [0, 2.1]], 8, C.gold, i * 1.25, y + 2.5, Z);
  }
  // Striped compound wall.
  const wall = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 1.6), ry = Math.atan2(x1 - x0, z1 - z0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      k.box(1, 6, len / n, i % 2 ? C.white : 0xb5412f, x0 + (x1 - x0) * t, -2, z0 + (z1 - z0) * t, ry);
    }
    k.box(1.5, 0.5, len, C.cream, (x0 + x1) / 2, 4, (z0 + z1) / 2, ry);
  };
  wall(-10.5, Z, -21, Z); wall(10.5, Z, 21, Z);
  wall(-21, Z, -21, -3); wall(21, Z, 21, -3); wall(-21, -3, 21, -3);
  // Sanctum and vimana.
  const V = -18;
  k.box(13, 8, 15, C.stone, 0, -2, V);
  k.box(14, 0.6, 16, C.cream, 0, 6, V);
  for (let i = 0; i < 3; i++) {
    const w = 9 - i * 2;
    k.box(w, 1.9, w, grounds[i + 1], 0, 6.6 + i * 2.2, V);
    k.box(w + 0.8, 0.3, w + 0.8, C.cream, 0, 8.5 + i * 2.2, V);
    for (let j = -2; j <= 2; j++) for (const s of [-1, 1]) {
      k.box(0.5, 1.1, 0.4, paint(), (j * w) / 5.5, 6.7 + i * 2.2, V + s * (w / 2 + 0.15));
      k.box(0.4, 1.1, 0.5, paint(), s * (w / 2 + 0.15), 6.7 + i * 2.2, V + (j * w) / 5.5);
    }
  }
  k.lathe([[1.7, 0], [2.4, 0.9], [2, 2], [0.9, 2.8], [0.2, 3.1], [0, 3.1]], 8, C.gold, 0, 13.2, V);
  k.cyl(0, 0.3, 1.5, 8, C.gold, 0, 16.2, V);
  return k.build();
}

function santhome(): THREE.Group {
  const k = new Kit();
  const white = 0xf6f4ee, roof = 0xa9624c;
  k.box(19, 3, 56, C.stone, 0, -2, 3);
  // Nave, aisles, transept and apse.
  k.box(12, 14, 50, white, 0, 0, 5);
  k.gable(13.4, 6, 50.6, roof, 0, 14, 5);
  k.box(18, 8, 44, white, 0, 0, 3);
  k.box(18.6, 0.6, 44.6, white, 0, 8, 3);
  k.box(35, 13, 12, white, 0, 0, 14);
  k.gable(13, 5.6, 35.6, roof, 0, 13, 14, true);
  k.cyl(6, 6, 12, 12, white, 0, 0, 30);
  k.cyl(0, 6.6, 5, 12, roof, 0, 12, 30);
  const pinnacle = (x: number, y: number, z: number, r: number) => {
    k.box(r * 1.6, y + 2, r * 1.6, white, x, -2, z);
    k.cyl(0, r, r * 4, 4, white, x, y, z, Math.PI / 4);
  };
  for (let z = -15; z <= 25; z += 5) {
    for (const s of [-1, 1]) {
      if (z < 7 || z > 21) {
        pinnacle(s * 9.5, 10, z + 2.5, 0.55);
        k.window(s * 9.06, 1.5, z, 2, 5.5, s > 0 ? 1 : 3, true);
      }
      if (z < 6 || z > 22) k.window(s * 6.06, 9, z, 1.6, 4, s > 0 ? 1 : 3, true);
    }
  }
  for (const s of [-1, 1]) {
    for (const z of [11, 17]) k.window(s * 17.56, 2, z, 2.4, 7, s > 0 ? 1 : 3, true);
    for (const z of [8, 20]) pinnacle(s * 17.5, 14, z, 0.8);
  }
  // Front: gable, side turrets and the central spire.
  k.box(20, 14, 2, white, 0, 0, -20);
  for (const s of [-1, 1]) {
    pinnacle(s * 9.6, 18, -20, 1.3);
    pinnacle(s * 5.2, 17, -21.4, 0.7);
    k.window(s * 7.4, 1, -21.06, 2.4, 6, 0, true);
    k.window(s * 7.4, 8, -21.06, 2, 4.5, 0, true);
  }
  const Z = -22;
  k.box(8, 27, 8, white, 0, -2, Z);
  for (const y of [11, 18, 25]) k.box(9, 0.6, 9, white, 0, y, Z);
  k.window(0, 0, Z - 4.06, 3.6, 8, 0, true);
  k.window(0, 12.5, Z - 4.06, 3.4, 5, 0, true);
  for (let f = 0; f < 4; f++) {
    const a = (f * Math.PI) / 2;
    k.window(Math.sin(a) * 4.06, 19.2, Z - Math.cos(a) * 4.06, 2.4, 5, f, true);
    k.gable(6, 4, 0.6, white, Math.sin(a) * 3.8, 25.6, Z - Math.cos(a) * 3.8, f % 2 === 1);
  }
  for (const x of [-4, 4]) for (const z of [-4, 4]) k.cyl(0, 0.8, 7, 4, white, x, 25.6, Z + z, Math.PI / 4);
  k.cyl(0, 3.8, 19, 8, white, 0, 25.6, Z);
  k.cyl(0.14, 0.14, 3, 6, C.gold, 0, 44, Z);
  k.box(1.8, 0.3, 0.3, C.gold, 0, 45.8, Z);
  return k.build();
}

function chariot(): THREE.Group {
  const k = new Kit();
  const rose = 0xb8968c, grey = 0x9d948e, pale = 0xcdb9ac;
  k.box(24, 4, 24, grey, 0, -2);
  k.box(20, 1.2, 20, pale, 0, 2);
  k.box(15, 8, 15, rose, 0, 3.2);
  for (let i = -3; i <= 3; i++) for (const s of [-1, 1]) {
    k.box(0.9, 7, 0.7, pale, i * 2.2, 3.4, s * 7.6);
    k.box(0.7, 7, 0.9, pale, s * 7.6, 3.4, i * 2.2);
  }
  k.box(19, 1.2, 19, grey, 0, 11.2);
  k.box(17, 0.8, 17, pale, 0, 12.4);
  // Four great wheels.
  for (const side of [-1, 1]) for (const z of [-5.2, 5.2]) {
    const x = side * 9.4;
    const rim = new THREE.TorusGeometry(4.1, 0.6, 8, 28);
    rim.rotateY(Math.PI / 2);
    rim.translate(x, 4.6, z);
    k.add(rim, grey);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI;
      k.rod([x, 4.6 - Math.sin(a) * 3.9, z - Math.cos(a) * 3.9], [x, 4.6 + Math.sin(a) * 3.9, z + Math.cos(a) * 3.9], 0.28, pale);
    }
    k.rod([side * 7.4, 4.6, z], [side * 10.4, 4.6, z], 1.1, rose, 12);
  }
  // Tiers of the tower.
  const tiers: [number, number, number][] = [[13, 4.2, 13.2], [10.4, 3.8, 18], [8.2, 3.4, 22.4]];
  for (const [w, h, y] of tiers) {
    k.box(w, h, w, rose, 0, y);
    k.box(w + 2, 0.6, w + 2, pale, 0, y + h);
    for (let i = -2; i <= 2; i++) for (const s of [-1, 1]) {
      k.box(w * 0.08, h * 0.75, 0.6, pale, i * w * 0.2, y, s * w / 2);
      k.box(0.6, h * 0.75, w * 0.08, pale, s * w / 2, y, i * w * 0.2);
    }
    for (const x of [-1, 1]) for (const z of [-1, 1]) onion(k, (x * w) / 2, y + h + 0.6, (z * w) / 2, 0.9, grey);
  }
  k.cyl(3.4, 3.8, 2.6, 8, rose, 0, 26.4);
  k.cyl(4.6, 4.6, 0.6, 8, pale, 0, 29);
  k.lathe([[3.6, 0], [4.3, 1.2], [3.9, 2.7], [2.6, 3.9], [1, 4.6], [0, 4.7]], 8, grey, 0, 29.6);
  k.lathe([[0.5, 0], [1, 0.6], [0.4, 1.3], [0.7, 1.8], [0.1, 2.6], [0, 3.6]], 10, C.gold, 0, 34.2);
  // Steps and guardian elephants at the front.
  for (let i = 0; i < 4; i++) k.box(6, 0.8, 1.4, pale, 0, i * 0.8 - 0.8, -17 + i * 1.4);
  for (const s of [-1, 1]) {
    const x = s * 5.5;
    k.ball(1.7, grey, x, 3.9, -12.4, 10);
    k.ball(1.1, grey, x, 4.6, -14, 8);
    k.rod([x, 4.6, -14.8], [x, 2.2, -15.6], 0.45, grey, 8, 0.25);
    for (const dx of [-0.9, 0.9]) for (const dz of [-1, 1]) k.cyl(0.45, 0.5, 2, 8, grey, x + dx, 2, -12.4 + dz);
  }
  return k.build();
}

function annaTower(): THREE.Group {
  const k = new Kit();
  const white = 0xf4f2ea;
  k.cyl(11, 11.5, 2.6, 24, C.stone, 0, -2);
  k.cyl(3.6, 4, 36, 20, white, 0, 0);
  for (let y = 4; y < 34; y += 4.5) {
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2 + y;
      k.box(0.8, 1.8, 0.25, C.glass, Math.sin(a) * 3.85, y, Math.cos(a) * 3.85, a, "glow");
    }
  }
  // Spiral ramp with its parapet.
  const turns = 5, steps = 200, top = 35.5, inner = 3.6, outer = 7.2;
  const ramp = (r0: number, r1: number, dy0: number, dy1: number, color: number) => {
    const pos: number[] = [];
    const p = (i: number, r: number, dy: number): V3 => {
      const a = (i / steps) * turns * Math.PI * 2;
      return [Math.sin(a) * r, 0.2 + (i / steps) * top + dy, -Math.cos(a) * r];
    };
    for (let i = 0; i < steps; i++) {
      const a = p(i, r0, dy0), b = p(i, r1, dy1), c = p(i + 1, r1, dy1), d = p(i + 1, r0, dy0);
      pos.push(...a, ...b, ...c, ...a, ...c, ...d, ...a, ...c, ...b, ...a, ...d, ...c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    k.add(g, color);
  };
  ramp(inner, outer, 0, 0, 0xd9d6cc);
  ramp(inner, outer, -0.55, -0.55, 0xc9c5ba);
  ramp(outer, outer, -0.55, 1.25, white);
  // Wide observation deck.
  k.cyl(9.6, 4.6, 2, 24, white, 0, 34.6);
  k.cyl(9.8, 9.8, 0.5, 24, white, 0, 36.6);
  k.lathe([[9.5, 0], [9.8, 0], [9.8, 1.2], [9.5, 1.2], [9.5, 0]], 32, white, 0, 37.1);
  k.cyl(3, 3, 2.2, 16, C.glass, 0, 37.1, 0, 0, "glow");
  k.cyl(4.2, 4.2, 0.4, 20, white, 0, 39.3);
  k.cyl(0.3, 0.8, 0.8, 8, C.red, 0, 39.7);
  return k.build();
}

function schmidt(): THREE.Group {
  const k = new Kit();
  const white = 0xfaf8f2;
  k.box(9, 2.5, 5, C.stone, 0, -2);
  k.box(7.6, 0.4, 3.8, white, 0, 0.5);
  for (const x of [-2.6, 2.6]) {
    k.box(1.3, 3.4, 1.6, white, x, 0.9);
    k.box(1.7, 0.35, 2, white, x, 4.3);
    k.cyl(0, 0.55, 1.1, 4, white, x, 4.65, 0, Math.PI / 4);
  }
  const arch = new THREE.TorusGeometry(2.3, 0.45, 8, 24, Math.PI);
  arch.translate(0, 3.5, 0);
  k.add(arch, white);
  k.box(1, 0.6, 1.2, white, 0, 5.9);
  k.ball(0.28, white, 0, 6.6, 0);
  return k.build();
}

function banyan(): THREE.Group {
  const k = new Kit();
  const bark = 0x7a6450;
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, r = i ? 1 + rand() * 2.6 : 0;
    k.rod([Math.cos(a) * r, -2, Math.sin(a) * r], [Math.cos(a) * r * 0.5, 8, Math.sin(a) * r * 0.5], 1.1, bark, 7, 0.7);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand() * 0.3, r = 17 + rand() * 9;
    k.rod([0, 6, 0], [Math.cos(a) * r, 8 + rand() * 2, Math.sin(a) * r], 0.8, bark, 6, 0.3);
  }
  // Aerial roots, many of them now trunks of their own.
  for (let i = 0; i < 90; i++) {
    const a = rand() * Math.PI * 2, r = 5 + Math.sqrt(rand()) * 22, thick = i < 14 ? 0.55 : 0.1 + rand() * 0.12;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    k.rod([x + rand() - 0.5, -2, z + rand() - 0.5], [x, 8.5, z], thick, bark, 5);
  }
  const greens = [0x3f7d3a, 0x4c8f3e, 0x5da046, 0x35702f];
  const leaf = (r: number, x: number, y: number, z: number) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1, 0.52, 1);
    g.rotateY(rand() * 6);
    g.translate(x, y, z);
    k.add(g, greens[Math.floor(rand() * greens.length)]);
  };
  for (let i = 0; i < 95; i++) {
    const a = i * 2.39996, r = Math.sqrt(i / 95) * 26;
    leaf(4 + rand() * 2.2, Math.cos(a) * r, 13 - (r / 26) ** 2 * 4 + rand() * 1.5, Math.sin(a) * r);
  }
  return k.build();
}

const BUILDERS: Record<string, () => THREE.Group> = {
  lighthouse, labour, napier, stadium, warmemorial: warMemorial, flagstaff, courtdome: courtDome,
  clocktower: clockTower, ripon, lic, "gopuram-colour": gopuram, santhome, chariot,
  annatower: annaTower, schmidt, banyan,
};

export function buildModel(id: string): THREE.Group | null {
  return BUILDERS[id]?.() ?? null;
}

/** Solid parts of a model for collision: [x, z, half width, half depth, top], in model space. */
export type Solid = [number, number, number, number, number];
export const MODEL_SOLIDS: Record<string, Solid[]> = {
  lighthouse: [[0, 0, 8, 8, 46]],
  labour: [[0, 0, 5, 4, 6]],
  // Arch ribs on both sides, following the 13.1 degree slant in short pieces.
  napier: [-13.5, 13.5].flatMap((x) => Array.from({ length: 19 }, (_, i): Solid => {
    const z = -72 + i * 8, a = (NAPIER_HEADING * Math.PI) / 180;
    return [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a), 2, 4, 9];
  })),
  stadium: [
    ...Array.from({ length: 24 }, (_, i): Solid => {
      const a = (i / 24) * Math.PI * 2;
      return [Math.cos(a) * 70, Math.sin(a) * 82, 14, 14, 35];
    }),
    [-72, -82, 6, 6, 63], [72, -82, 6, 6, 63], [-72, 82, 6, 6, 63], [72, 82, 6, 6, 63],
  ],
  warmemorial: [[0, 0, 10, 10, 11], [0, 0, 1.5, 1.5, 15]],
  flagstaff: [[0, -90, 2, 2, 46], [6, -90, 7, 2, 46]],
  courtdome: [
    [0, 0, 9, 9, 53], [-48, -44, 5, 5, 32], [48, -44, 5, 5, 32], [-48, 44, 5, 5, 32], [48, 44, 5, 5, 32],
    [0, -58, 5, 5, 34], [-52, 0, 4, 4, 28], [52, 0, 4, 4, 28],
  ],
  clocktower: [[0, 0, 6, 6, 42]],
  ripon: [[0, 0, 43, 20, 24], [0, -15, 7, 6, 44]],
  lic: [[0, 0, 26, 10, 57]],
  "gopuram-colour": [[0, -45, 11, 7, 37], [0, -18, 7, 8, 18]],
  santhome: [[0, 5, 10, 26, 20], [0, 14, 18, 7, 19], [0, -22, 5, 5, 47]],
  chariot: [[0, 0, 12, 12, 38]],
  annatower: [[0, 0, 10, 10, 41]],
  schmidt: [[0, 0, 4, 2, 7]],
  banyan: [[0, 0, 24, 24, 17]],
};
