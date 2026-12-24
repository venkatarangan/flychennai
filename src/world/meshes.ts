/** Shared low-poly shapes for instancing: unit height, base at y = 0. */
import * as THREE from "three";

function merge(parts: [THREE.BufferGeometry, string][]): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  for (const [g, hex] of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.getAttribute("position");
    const c = new THREE.Color(hex);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      col.push(c.r, c.g, c.b);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  // flat shading uses screen derivatives; this normal only feeds the shadow normal bias
  out.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return out;
}

export function broadleafGeometry() {
  const trunk = new THREE.CylinderGeometry(0.025, 0.04, 0.45, 5, 1, true).translate(0, 0.22, 0);
  const a = new THREE.IcosahedronGeometry(0.34, 0).scale(1.26, 0.85, 1.26).translate(0, 0.66, 0);
  const b = new THREE.IcosahedronGeometry(0.24, 0).scale(1.26, 0.85, 1.26).rotateY(0.6).translate(0.23, 0.53, 0.11);
  const c = new THREE.IcosahedronGeometry(0.22, 0).scale(1.26, 1, 1.26).rotateY(1.9).translate(-0.21, 0.57, -0.14);
  return merge([[trunk, "#6e5a44"], [a, "#54752f"], [b, "#44632a"], [c, "#657f34"]]);
}

export function palmGeometry() {
  const trunk = new THREE.CylinderGeometry(0.014, 0.028, 0.9, 5, 1, true).translate(0, 0.45, 0);
  const parts: [THREE.BufferGeometry, string][] = [[trunk, "#9a8467"]];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const at = (r: number, y: number, side: number) => [c * r - s * side, y, s * r + c * side];
    const root = at(0, 0.91, 0), tip = at(0.34, 0.83 + (i % 2) * 0.05, 0);
    const l = at(0.17, 0.96, -0.07), r = at(0.17, 0.96, 0.07);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...root, ...l, ...tip, ...root, ...tip, ...r], 3));
    parts.push([g, i % 2 ? "#4c7232" : "#5f8438"]);
  }
  parts.push([new THREE.OctahedronGeometry(0.04, 0).translate(0, 0.88, 0), "#8a7a3c"]);
  return merge(parts);
}

export const tankGeometry = () => merge([
  [new THREE.CylinderGeometry(1, 1, 0.86, 8, 1, false).translate(0, 0.43, 0), "#ffffff"],
  [new THREE.CylinderGeometry(0.45, 0.95, 0.14, 8, 1, false).translate(0, 0.93, 0), "#ffffff"],
]);

/** Fishing boat (fibre hull), 1 = its length. */
export function boatGeometry() {
  const hull = new THREE.CylinderGeometry(0.5, 0.3, 1, 4, 1, false).rotateY(Math.PI / 4);
  hull.scale(0.34, 0.14, 1).translate(0, 0.07, 0);
  const p = hull.getAttribute("position");
  // pinch the two ends into prow and stern
  for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i)) > 0.3) p.setX(i, p.getX(i) * 0.12);
  const inside = new THREE.BoxGeometry(0.13, 0.01, 0.6).translate(0, 0.142, 0);
  return merge([[hull, "#ffffff"], [inside, "#6a5a4a"]]);
}

/** Beach stall: counter under a parasol, about 1 m per unit. */
export const stallGeometry = () => merge([
  [new THREE.BoxGeometry(2.4, 1.1, 1.6).translate(0, 0.55, 0), "#cfc4ae"],
  [new THREE.CylinderGeometry(0.07, 0.07, 1.6, 4, 1, true).translate(0, 1.9, 0), "#777066"],
  [new THREE.ConeGeometry(1.9, 0.75, 8, 1, true).translate(0, 2.85, 0), "#ffffff"],
]);

export const roomGeometry = () => merge([
  [new THREE.BoxGeometry(1, 0.94, 1).translate(0, 0.47, 0), "#ffffff"],
  [new THREE.BoxGeometry(1.14, 0.08, 1.14).translate(0, 0.98, 0), "#d8d4cc"],
]);
