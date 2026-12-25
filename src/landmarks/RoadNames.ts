/** Names lying flat along the roads, for the few nearest roads in view. They fade out as the drone climbs. */
import * as THREE from "three";
import { clamp, damp } from "../core/geo.ts";
import type { HeightQuery, LabelLanguage } from "../core/types.ts";
import type { RoadNamesChoice } from "../storage/save.ts";

/** roads.json: names as [English, Tamil], and straight pieces of road as flat runs of seven whole numbers:
 *  name, x and z of one end, x and z of the other, letter size in decimetres, rank (0 main to 2 small). */
export interface RoadFile { names: string[][]; at: number[] }
const RUN = 7, CELL = 500;
/** Height above the ground where each rank starts to fade, and is gone. */
const FADE: [number, number][] = [[220, 280], [130, 180], [75, 100]];
const FONT = "700 48px 'Mukta Malar', sans-serif", EM = 48, TALL = 72;
/** Letters fill this much of the size the road allows. */
const SIZE = 0.85;
/** Seconds a new name stays even if a building comes in front, so names do not blink. */
const SETTLE = 1.6;
const PARTS = 8, SLOTS = 14, CACHE = 48;
type Box = [number, number, number, number];

/** Roads are named in English, or in Tamil when only Tamil place names are wanted. Either stands in for the other. */
export const roadText = (name: string[], language: LabelLanguage): string =>
  (language === "ta" ? name[1] || name[0] : name[0] || name[1]) ?? "";

/** How strongly a rank shows at this height, 0 to 1. */
export function roadFade(rank: number, agl: number, choice: RoadNamesChoice): number {
  if (choice === "off" || (choice === "main" && rank > 1)) return 0;
  const [from, to] = FADE[rank] ?? FADE[2];
  return clamp((to - agl) / (to - from), 0, 1);
}

/** Flat text seen from low down is too thin to read, so names lean up to meet the eye at about this angle, within a limit. */
const MEET = 0.75, LEAN = 0.7;

interface Slot { age: number; /** Ground heights it was laid on, added up. */ ground: number; x: number; z: number; lean: number; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; at: number; text: string; turned: boolean; scale: number; opacity: number; wanted: boolean; goal: number }
interface View { camera: THREE.PerspectiveCamera; world: HeightQuery; focal: number; ux: number; uz: number }
interface Road { i: number; slot: Slot | null; stay: Pick | null; text: string; scale: number; half: number; fade: number; x1: number; z1: number; dx: number; dz: number; room: number; best: number; view: View; score: number }
/** Places to try along a road, in half lengths of the name from the best one. */
const SPOTS = [0, 0.8, -0.8, 1.6, -1.6, 2.6, -2.6, 3.8, -3.8];
interface Pick { x: number; z: number; lean: number; at: number; fade: number; text: string; scale: number; turned: boolean; box: Box; slot: Slot | null }

export class RoadNames {
  private scene: THREE.Scene;
  private file: RoadFile = { names: [], at: [] };
  private cells = new Map<string, number[]>();
  private slots: Slot[] = [];
  private pictures = new Map<string, { tex: THREE.CanvasTexture; ems: number }>();
  private widths = new Map<string, number>();
  private language: LabelLanguage = "both";
  private choice: RoadNamesChoice = "all";
  private wait = 0;
  private ready = false;
  private v = new THREE.Vector3();
  /** The part of the screen the drone covers. */
  private hidden: Box | null = null;
  private pen: CanvasRenderingContext2D | null = null;

  constructor(scene: THREE.Scene) { this.scene = scene; }

  load(file: RoadFile): void {
    this.file = file;
    this.cells.clear();
    for (let i = 0; i < file.at.length; i += RUN) {
      // A long piece is listed in every square it passes through.
      const [x1, z1, x2, z2] = file.at.slice(i + 1, i + 5), n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 200);
      const keys = new Set<string>();
      for (let k = 0; k <= n; k++) keys.add(`${Math.floor((x1 + ((x2 - x1) * k) / n) / CELL)},${Math.floor((z1 + ((z2 - z1) * k) / n) / CELL)}`);
      for (const key of keys) {
        const list = this.cells.get(key);
        if (list) list.push(i); else this.cells.set(key, [i]);
      }
    }
    // Text drawn before its font arrives would stay in the wrong letters.
    const fonts = typeof document === "undefined" ? undefined : document.fonts;
    const go = () => { this.ready = true; };
    if (fonts) void Promise.all([fonts.load(FONT, "Road"), fonts.load(FONT, "சாலை")]).then(go, go); else go();
  }

  setLanguage(l: LabelLanguage): void { this.language = l; this.wait = 0; }
  setChoice(c: RoadNamesChoice): void { this.choice = c; this.wait = 0; }
  /** The roads themselves, once loaded. */
  get data(): RoadFile | null { return this.file.at.length ? this.file : null; }
  /** Names on screen now, for tests. */
  get shown(): string[] { return this.slots.filter((s) => s.mesh.visible).map((s) => s.text); }

  update(dt: number, camera: THREE.PerspectiveCamera, agl: number, world: HeightQuery, night: number, boards: Box[], drone: THREE.Object3D | null = null): void {
    if (!this.ready) return;
    this.wait -= dt;
    if (this.wait <= 0) {
      this.wait = 0.3;
      this.keepClear(camera, drone);
      this.choose(camera, agl, world, boards);
    }
    for (const s of this.slots) {
      if (!s.mesh.visible && !s.wanted) continue;
      s.age += dt;
      s.opacity += ((s.wanted ? s.goal : 0) - s.opacity) * damp(s.wanted ? 5 : 9, dt);
      s.mesh.visible = s.opacity > 0.02;
      s.mesh.material.opacity = s.opacity;
      s.mesh.material.color.setScalar(1 - 0.3 * night);
      if (!s.mesh.visible && !s.wanted) s.at = -1;
    }
  }

  /** New names are not put behind the drone, which would hide them. */
  private keepClear(camera: THREE.PerspectiveCamera, drone: THREE.Object3D | null): void {
    this.hidden = null;
    if (!drone?.visible) return;
    const far = drone.position.distanceTo(camera.position), r = (0.7 / far) * (innerHeight / 2) * camera.projectionMatrix.elements[5];
    this.v.copy(drone.position).project(camera);
    const x = ((this.v.x + 1) / 2) * innerWidth, y = ((1 - this.v.y) / 2) * innerHeight;
    this.hidden = [x - r, y - r, x + r, y + r];
  }

  private width(text: string): number {
    let w = this.widths.get(text);
    if (w === undefined) {
      this.pen ??= document.createElement("canvas").getContext("2d")!;
      this.pen.font = FONT;
      this.widths.set(text, (w = this.pen.measureText(text).width / EM + 0.5));
    }
    return w;
  }

  private choose(camera: THREE.PerspectiveCamera, agl: number, world: HeightQuery, boards: Box[]): void {
    const { at, names } = this.file, cam = camera.position, vw = innerWidth, vh = innerHeight;
    const roads: Road[] = [];
    if (roadFade(0, agl, this.choice) > 0) {
      const reach = clamp(200 + agl * 2.2, 250, 750);
      // Pixels that one metre covers at one metre away.
      const focal = (vh / 2) * camera.projectionMatrix.elements[5];
      const e = camera.matrixWorld.elements;
      // Up the screen, laid on the ground: names are turned to read from this side.
      const down = Math.hypot(e[8], e[10]) < 0.4;
      let ux = down ? e[4] : -e[8], uz = down ? e[6] : -e[10];
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul; uz /= ul;
      // The ground a little below the middle of the picture is where names read best.
      const out = down ? 0 : clamp(agl * 1.5, 45, 330), gx = cam.x + ux * out, gz = cam.z + uz * out;
      const seen = new Set<number>();
      for (let cx = Math.floor((cam.x - reach) / CELL); cx <= Math.floor((cam.x + reach) / CELL); cx++) {
        for (let cz = Math.floor((cam.z - reach) / CELL); cz <= Math.floor((cam.z + reach) / CELL); cz++) {
          for (const i of this.cells.get(`${cx},${cz}`) ?? []) {
            const rank = at[i + 6], fade = roadFade(rank, agl, this.choice);
            if (!fade || seen.has(i)) continue;
            seen.add(i);
            const x1 = at[i + 1], z1 = at[i + 2], room = Math.hypot(at[i + 3] - x1, at[i + 4] - z1);
            const dx = (at[i + 3] - x1) / room, dz = (at[i + 4] - z1) / room;
            const size = (at[i + 5] / 10) * SIZE;
            const text = roadText(names[at[i]], this.language), ems = this.width(text);
            const slot = this.slots.find((s) => s.at === i) ?? null;
            const best = clamp((gx - x1) * dx + (gz - z1) * dz, 0, room);
            const near = Math.hypot(x1 + dx * best - cam.x, z1 + dz * best - cam.z);
            if (near > reach) continue;
            // Written larger from farther off, and main roads larger still from higher up.
            const grow = clamp(near / 80, 1, 1.35) * (rank < 2 ? 1 + clamp((agl - 50) / 180, 0, 1) : 1);
            const view: View = { camera, world, focal, ux, uz };
            const here = slot?.wanted && slot.text === text;
            let scale = Math.min(size * grow, room / ems);
            if (scale < size * 0.7) continue;
            if (here && scale > slot.scale * 0.85 && scale < slot.scale * 1.2) scale = slot.scale;
            const half = (ems * scale) / 2;
            const stay = here ? this.fit(view, i, slot.x, slot.z, dx, dz, half, scale, 0.6) : null;
            roads.push({ i, slot, stay, text, scale, half, fade, x1, z1, dx, dz, room, best, view, score: near * [0.5, 0.7, 1][rank] * (stay ? 0.5 : 1) });
          }
        }
      }
    }
    roads.sort((p, q) => p.score - q.score);
    const most = Math.min(vw, vh) < 600 ? 8 : 12, kept: Pick[] = [], taken: Box[] = [...boards];
    const open = (p: Pick) => taken.every((t) => p.box[2] < t[0] || p.box[0] > t[2] || p.box[3] < t[1] || p.box[1] > t[3]);
    let drawn = 0, looks = 0;
    for (const q of roads) {
      if (kept.length >= most || looks > 400) break;
      let pick: Pick | null = null;
      // How many of five points along the name are behind a building.
      const cover = (x: number, z: number) => [0, -0.85, 0.85, -0.45, 0.45].filter((o) => this.behind(cam, x + q.dx * q.half * o, z + q.dz * q.half * o, world)).length;
      // One already there stays while most of it can be seen.
      if (q.stay && open(q.stay) && (q.slot!.age < SETTLE || cover(q.stay.x, q.stay.z) < 3)) pick = q.stay;
      // Otherwise try the best spot, then further and further along the road to each side.
      const tried = new Set<number>();
      for (const step of pick || q.stay ? [] : SPOTS) {
        const t = clamp(q.best + step * q.half, q.half, q.room - q.half);
        if (tried.has(Math.round(t))) continue;
        tried.add(Math.round(t));
        const x = q.x1 + q.dx * t, z = q.z1 + q.dz * t;
        if (kept.some((k) => at[k.at] === at[q.i] && Math.hypot(k.x - x, k.z - z) < 330)) continue;
        const p = this.fit(q.view, q.i, x, z, q.dx, q.dz, q.half, q.scale, 1);
        if (!p || !open(p)) continue;
        looks += 5;
        if (cover(x, z)) continue;
        pick = p;
        break;
      }
      if (!pick) continue;
      // New pictures are spread out, so a busy crossing does not cause a jerk.
      if (!this.pictures.has(q.text) && drawn++ >= 3) { this.wait = 0.05; continue; }
      const facing = q.dz * q.view.ux - q.dx * q.view.uz;
      pick.turned = Math.abs(facing) < 0.12 && q.slot ? q.slot.turned : facing < 0;
      pick.fade = q.fade; pick.text = q.text; pick.slot = q.slot;
      kept.push(pick);
      taken.push(pick.box);
    }
    for (const s of this.slots) s.wanted = false;
    for (const p of kept) if (p.slot) this.put(p.slot, p, world);
    for (const p of kept) {
      if (p.slot) continue;
      const free = this.slots.find((s) => s.at < 0) ?? (this.slots.length < SLOTS ? this.addSlot() : null);
      if (free) this.put(free, p, world);
    }
  }

  /** A name centred at x, z: null when part of it is out of view, or it would be too small or too thin to read. */
  private fit({ camera, world, focal, ux, uz }: View, at: number, x: number, z: number, dx: number, dz: number, half: number, scale: number, strict: number): Pick | null {
    const cam = camera.position, y = world.groundHeight(x, z), flat = Math.hypot(x - cam.x, z - cam.z), far = Math.hypot(flat, cam.y - y);
    const dip = Math.asin(clamp((cam.y - y) / far, 0, 1));
    const across = Math.abs(dx * uz - dz * ux); // 1 when the road runs from side to side in the picture, 0 when it runs away
    const lean = clamp(MEET - dip, 0, LEAN) * across;
    const px = (scale * focal) / far, thin = Math.sin(dip);
    const tall = px * Math.hypot(Math.sqrt(1 - across * across), across * Math.sin(dip + lean));
    const wide = px * 0.53 * Math.hypot(across, Math.sqrt(1 - across * across) * thin);
    if (tall < 7.5 * strict || wide < 3.3 * strict) return null;
    const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
    const edge = strict < 1 ? 1.15 : 0.98;
    for (const s of [-1, 1]) {
      this.v.set(x + dx * half * s, y, z + dz * half * s).applyMatrix4(camera.matrixWorldInverse);
      if (this.v.z > -5) return null;
      this.v.applyMatrix4(camera.projectionMatrix);
      if (Math.abs(this.v.x) > edge || Math.abs(this.v.y) > edge) return null;
      const sx = ((this.v.x + 1) / 2) * innerWidth, sy = ((1 - this.v.y) / 2) * innerHeight;
      box[0] = Math.min(box[0], sx); box[2] = Math.max(box[2], sx);
      box[1] = Math.min(box[1], sy); box[3] = Math.max(box[3], sy);
    }
    const m = tall / 2 + 5, d = this.hidden;
    if (strict === 1 && d && box[2] > d[0] && box[0] < d[2] && box[3] > d[1] && box[1] < d[3]) return null;
    return { at, x, z, lean, scale, box: [box[0] - m, box[1] - m, box[2] + m, box[3] + m], fade: 0, text: "", turned: false, slot: null };
  }

  /** True when a building stands between the camera and this point on the road. */
  private behind(cam: THREE.Vector3, x: number, z: number, world: HeightQuery): boolean {
    const y = world.groundHeight(x, z) + 0.5, far = Math.hypot(cam.x - x, cam.z - z);
    if (far < 6) return false;
    const dx = (cam.x - x) / far, dz = (cam.z - z) / far, rise = (cam.y - y) / far;
    // Start clear of the road's own edge, look closely where houses matter, then in longer steps for towers.
    for (let d = 5; d < far && d * rise < 160; d += d * rise < 25 ? 4 : 10) {
      if (world.obstacleHeight(x + dx * d, z + dz * d) > y + rise * d + 0.5) return true;
    }
    return false;
  }

  private addSlot(): Slot {
    const g = new THREE.BufferGeometry(), n = (PARTS + 1) * 2;
    const uv = new Float32Array(n * 2), index: number[] = [];
    for (let i = 0; i <= PARTS; i++) {
      uv.set([i / PARTS, 0, i / PARTS, 1], i * 4);
      if (i < PARTS) index.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
    }
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(index);
    const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, toneMapped: false });
    const mesh = new THREE.Mesh(g, material);
    mesh.frustumCulled = false; // chosen from what is in view already
    mesh.visible = false;
    mesh.renderOrder = 5;
    this.scene.add(mesh);
    const slot: Slot = { age: 0, ground: 0, x: 0, z: 0, lean: 0, mesh, at: -1, text: "", turned: false, scale: 0, opacity: 0, wanted: false, goal: 0 };
    this.slots.push(slot);
    return slot;
  }

  private put(s: Slot, p: Pick, world: HeightQuery): void {
    s.wanted = true;
    s.goal = p.fade * 0.95;
    // The ground under a name can arrive after the name, which would leave it buried.
    const { at } = this.file, long = Math.hypot(at[p.at + 3] - at[p.at + 1], at[p.at + 4] - at[p.at + 2]), end = (this.width(p.text) * p.scale) / 2 / long;
    const ex = (at[p.at + 3] - at[p.at + 1]) * end, ez = (at[p.at + 4] - at[p.at + 2]) * end;
    const ground = world.groundHeight(p.x, p.z) + world.groundHeight(p.x + ex, p.z + ez) + world.groundHeight(p.x - ex, p.z - ez);
    if (Math.abs(s.ground - ground) < 0.1 && s.at === p.at && s.text === p.text && s.turned === p.turned && s.scale === p.scale && s.x === p.x && s.z === p.z && Math.abs(s.lean - p.lean) < 0.04) return;
    const pic = this.picture(p.text);
    if (s.at !== p.at || s.x !== p.x || s.z !== p.z) s.age = 0;
    s.at = p.at; s.text = p.text; s.turned = p.turned; s.scale = p.scale; s.x = p.x; s.z = p.z; s.lean = p.lean; s.ground = ground;
    if (!s.mesh.material.map) s.mesh.material.needsUpdate = true;
    s.mesh.material.map = pic.tex;
    const { x, z } = p;
    const a = Math.atan2(at[p.at + 4] - at[p.at + 2], at[p.at + 3] - at[p.at + 1]) + (p.turned ? Math.PI : 0), dx = Math.cos(a), dz = Math.sin(a);
    const flat = Math.cos(p.lean), rise = Math.sin(p.lean);
    const w = pic.ems * p.scale, h = (TALL / EM) * p.scale;
    const pos = s.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i <= PARTS; i++) {
      const u = (i / PARTS - 0.5) * w;
      for (const side of [0, 1]) {
        const v = (side - 0.5) * h * flat, px = x + dx * u + dz * v, pz = z + dz * u - dx * v;
        pos.setXYZ(i * 2 + side, px, world.groundHeight(px, pz) + 0.3 + side * h * rise, pz);
      }
    }
    pos.needsUpdate = true;
  }

  private picture(text: string): { tex: THREE.CanvasTexture; ems: number } {
    const old = this.pictures.get(text);
    if (old) {
      this.pictures.delete(text);
      this.pictures.set(text, old); // most recent last
      return old;
    }
    const c = document.createElement("canvas"), ems = this.width(text);
    c.width = Math.ceil(ems * EM);
    c.height = TALL;
    const g = c.getContext("2d")!;
    g.font = FONT;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineJoin = "round";
    g.lineWidth = 9;
    g.strokeStyle = "rgba(24,32,48,0.8)";
    g.strokeText(text, c.width / 2, TALL / 2 + 3);
    g.fillStyle = "#fff";
    g.fillText(text, c.width / 2, TALL / 2 + 3);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const pic = { tex, ems };
    this.pictures.set(text, pic);
    for (const [k, v] of this.pictures) {
      if (this.pictures.size <= CACHE) break;
      if (this.slots.some((s) => s.text === k && s.at >= 0) || k === text) continue;
      v.tex.dispose();
      this.pictures.delete(k);
    }
    return pic;
  }
}
