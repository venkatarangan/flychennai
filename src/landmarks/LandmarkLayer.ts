/** Landmark labels, discovery and models. */
import * as THREE from "three";
import { clamp, damp, latToZ, lonToX } from "../core/geo.ts";
import type { AreaName, FlightState, HeightQuery, LabelLanguage, Landmark } from "../core/types.ts";
import { buildModel, MODEL_SOLIDS, setModelNight } from "./models.ts";
import { CATEGORY_COLORS, CATEGORY_PATHS } from "../ui/icons.ts";

/** By rank 1, 2, 3: how far a label is seen, where it starts to fade, and how much its distance counts. */
const GONE = [0, 4000, 2600, 1500], FULL = [0, 1500, 1500, 900], WEIGHT = [0, 0.45, 0.7, 1];
const MODEL_RANGE = 6000;
/** Label pictures of places farther than this are freed. */
const KEEP = 6000;
/** New label pictures drawn per frame, so a crowded turn does not stall. */
const DRAWS = 4;
const DISCOVER_AGL = 400;
const TA_FONT = `700 34px "Baloo Thambi 2", "Mukta Malar", sans-serif`;
const EN_FONT = `700 28px "Mukta Malar", "Baloo Thambi 2", sans-serif`;
/** Canvas pixels per CSS pixel on screen. */
const SCALE = 2;
const NAVY = "#1F2A3A", MANGO = "#FFCE00", LEAF = "#A5C93D";

const paths = new Map<string, Path2D>();

interface Entry {
  data: Landmark;
  x: number; z: number; y: number;
  sprite: THREE.Sprite;
  /** Label size in CSS pixels. */
  w: number; h: number;
  opacity: number;
  shown: boolean;
  dist: number;
  drawn: string;
  model: THREE.Group | null;
}

export class LandmarkLayer {
  discovered = new Set<string>();
  onDiscover: (l: Landmark) => void = () => {};
  onNear: (l: Landmark | null) => void = () => {};

  private scene: THREE.Scene;
  private entries: Entry[];
  private solid: Entry[];
  private areas: AreaName[];
  private language: LabelLanguage = "both";
  private visible = true;
  private near: Entry | null = null;
  private time = 0;
  private fontsReady = false;
  private version = 0;
  private v = new THREE.Vector3();

  constructor(scene: THREE.Scene, landmarks: Landmark[], areas: AreaName[]) {
    this.areas = areas;
    this.entries = landmarks.map((data) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false, sizeAttenuation: false,
      }));
      sprite.center.set(0.5, 0);
      sprite.renderOrder = 20;
      sprite.visible = false;
      scene.add(sprite);
      return {
        data, x: lonToX(data.lon), z: latToZ(data.lat), y: data.h, sprite,
        w: 1, h: 1, opacity: 0, shown: false, dist: Infinity, drawn: "", model: null,
      };
    });
    this.scene = scene;
    this.solid = this.entries.filter((e) => e.data.model);
    void this.loadFonts();
  }

  private async loadFonts() {
    if (typeof document === "undefined" || !document.fonts) {
      this.fontsReady = true;
      return;
    }
    const load = () => Promise.all([
      document.fonts.load(TA_FONT, "தமிழ்"), document.fonts.load(EN_FONT, "Chennai"),
    ]).catch(() => []);
    // Draw as soon as possible, and again whenever more font files arrive.
    document.fonts.addEventListener?.("loadingdone", () => { this.version++; });
    await Promise.race([load().then(() => document.fonts.ready), new Promise((r) => setTimeout(r, 2500))]);
    this.fontsReady = true;
    void load().then(() => { this.version++; });
  }

  /** Where labels stand on the screen now: left, top, right, bottom in CSS pixels. */
  readonly boxes: [number, number, number, number][] = [];
  private owners: Landmark[] = [];

  /** The place whose board is at this point on the screen. */
  at(x: number, y: number): Landmark | null {
    const i = this.boxes.findIndex((b) => x >= b[0] - 6 && x <= b[2] + 6 && y >= b[1] - 6 && y <= b[3] + 14);
    return i < 0 ? null : this.owners[i];
  }

  setLanguage(l: LabelLanguage): void { this.language = l; }

  /** Shows or hides the labels; models stay. */
  setVisible(v: boolean): void {
    this.visible = v;
    if (!v) for (const e of this.entries) {
      e.sprite.visible = false;
      e.opacity = 0;
    }
  }

  /** Top of any landmark model at this point, or 0. Combine with the world's obstacleHeight. */
  obstacleHeight(x: number, z: number, world: HeightQuery): number {
    let top = 0;
    for (const e of this.solid) {
      const solids = e.data.model ? MODEL_SOLIDS[e.data.model] : undefined;
      if (!solids || Math.abs(x - e.x) > 140 || Math.abs(z - e.z) > 140) continue;
      const a = THREE.MathUtils.degToRad(e.data.heading ?? 0), c = Math.cos(a), s = Math.sin(a);
      const lx = (x - e.x) * c + (z - e.z) * s, lz = -(x - e.x) * s + (z - e.z) * c;
      for (const [sx, sz, hw, hd, h] of solids) {
        if (Math.abs(lx - sx) <= hw && Math.abs(lz - sz) <= hd) {
          top = Math.max(top, world.groundHeight(e.x, e.z) + h);
        }
      }
    }
    return top;
  }

  nearestArea(x: number, z: number): AreaName | null {
    let best: AreaName | null = null, bd = Infinity;
    for (const a of this.areas) {
      // Well-known areas win over small localities at a similar distance.
      const d = Math.hypot(a.x - x, a.z - z) * (1 + 0.35 * a.rank);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  private draw(e: Entry, found: boolean) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const lines: { text: string; font: string; h: number }[] = [];
    if (this.language !== "en") lines.push({ text: e.data.ta, font: TA_FONT, h: 42 });
    if (this.language !== "ta") lines.push({ text: e.data.en, font: EN_FONT, h: 34 });
    let text = 0, th = 0;
    for (const l of lines) {
      ctx.font = l.font;
      text = Math.max(text, ctx.measureText(l.text).width);
      th += l.h;
    }
    const padX = 24, padY = 8, stem = 30, pin = 19, m = 8;
    const pw = Math.ceil(text) + padX * 2, ph = th + padY * 2;
    canvas.width = pw + m * 2;
    canvas.height = m + ph + stem + pin * 2 + 4;
    canvas.width = Math.max(canvas.width, pin * 2 + 16);
    const cx = canvas.width / 2;

    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, m + ph);
    ctx.lineTo(cx, m + ph + stem);
    ctx.stroke();
    ctx.strokeStyle = NAVY;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.shadowColor = "rgba(20,28,40,0.35)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    ctx.roundRect(m, m, pw, ph, Math.min(26, ph / 2));
    ctx.fill();
    ctx.shadowColor = "transparent";

    ctx.fillStyle = NAVY;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let y = m + padY;
    for (const l of lines) {
      ctx.font = l.font;
      ctx.fillText(l.text, cx, y + l.h / 2 + 2);
      y += l.h;
    }

    // The pin carries the kind of place. Found: filled mango with a leaf. Not yet: white, ringed in the kind's colour.
    const py = m + ph + stem + pin - 1;
    const colour = CATEGORY_COLORS[e.data.cat] ?? NAVY;
    ctx.beginPath();
    ctx.arc(cx, py, pin - 2, 0, Math.PI * 2);
    ctx.fillStyle = found ? MANGO : "#fff";
    ctx.fill();
    ctx.lineWidth = found ? 3 : 4;
    ctx.strokeStyle = found ? NAVY : colour;
    ctx.stroke();
    const d = CATEGORY_PATHS[e.data.cat];
    if (d) {
      let path = paths.get(d);
      if (!path) paths.set(d, (path = new Path2D(d)));
      ctx.save();
      ctx.translate(cx - 12, py - 12);
      ctx.lineJoin = ctx.lineCap = "round";
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = found ? NAVY : colour;
      ctx.stroke(path);
      ctx.restore();
    }
    if (found) {
      ctx.beginPath();
      ctx.ellipse(cx + 15, py - pin + 3, 9, 4.5, -0.6, 0, Math.PI * 2);
      ctx.fillStyle = LEAF;
      ctx.fill();
    }

    const mat = e.sprite.material;
    mat.map?.dispose();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    mat.map = tex;
    mat.needsUpdate = true;
    e.w = canvas.width / SCALE;
    e.h = canvas.height / SCALE;
  }

  private models(camera: THREE.Camera, world: HeightQuery, night: number) {
    setModelNight(night);
    let built = false;
    for (const e of this.solid) {
      if (!e.data.model) continue;
      const d = Math.hypot(e.x - camera.position.x, e.z - camera.position.z);
      if (d > MODEL_RANGE) {
        if (e.model) e.model.visible = false;
        continue;
      }
      if (!e.model) {
        if (built && d > 800) continue; // spread the work over frames
        const model = buildModel(e.data.model);
        if (!model) continue;
        built = true;
        model.position.set(e.x, 0, e.z);
        model.rotation.y = -THREE.MathUtils.degToRad(e.data.heading ?? 0);
        this.scene.add(model);
        e.model = model;
      }
      e.model.visible = true;
      e.model.position.y = world.groundHeight(e.x, e.z);
      if (d < 3000 || e.data.model === "lighthouse") e.model.userData.update?.(this.time, night);
    }
  }

  private discover(state: FlightState, world: HeightQuery) {
    let nearest: Entry | null = null, nd = Infinity;
    const agl = state.y - world.groundHeight(state.x, state.z);
    for (const e of this.entries) {
      const d = Math.hypot(e.x - state.x, e.z - state.z);
      if (d >= e.data.r || agl >= DISCOVER_AGL) continue;
      if (d / e.data.r < nd) { nd = d / e.data.r; nearest = e; }
      if (!this.discovered.has(e.data.id)) {
        this.discovered.add(e.data.id);
        this.onDiscover(e.data);
      }
    }
    if (nearest !== this.near) {
      this.near = nearest;
      this.onNear(nearest?.data ?? null);
    }
  }

  update(dt: number, camera: THREE.Camera, state: FlightState, world: HeightQuery, night: number): void {
    this.time += dt;
    this.models(camera, world, night);
    this.discover(state, world);
    this.boxes.length = this.owners.length = 0;
    if (!this.visible || !this.fontsReady) return;

    const vw = window.innerWidth, vh = window.innerHeight;
    // Screen height of one unit for a sprite without size attenuation.
    const unit = (vh / 2) * camera.projectionMatrix.elements[5];
    const zoom = clamp(Math.min(vw, vh) / 800, 0.72, 1);
    camera.updateMatrixWorld();

    const small = Math.min(vw, vh) < 600;
    const most = small ? 7 : 12;
    let draws = 0;
    const candidates: { e: Entry; sx: number; sy: number; score: number; fade: number }[] = [];
    for (const e of this.entries) {
      e.dist = Math.hypot(e.x - camera.position.x, e.z - camera.position.z);
      const rank = e.data.rank in GONE ? e.data.rank : 1;
      const fade = e.dist < GONE[rank] ? clamp((GONE[rank] - e.dist) / (GONE[rank] - FULL[rank]), 0, 1) : 0;
      let ok = false;
      if (fade > 0.02) {
        e.y = world.groundHeight(e.x, e.z) + e.data.h;
        this.v.set(e.x, e.y, e.z).applyMatrix4(camera.matrixWorldInverse);
        if (this.v.z < -5) {
          this.v.applyMatrix4(camera.projectionMatrix);
          if (Math.abs(this.v.x) < 1.15 && this.v.y > -1.15 && this.v.y < 1.1) {
            ok = true;
            candidates.push({
              e, fade,
              sx: ((this.v.x + 1) / 2) * vw,
              sy: ((1 - this.v.y) / 2) * vh,
              // Distance weighted by rank; a label already on screen keeps its place.
              score: e.dist * WEIGHT[rank] * (e.shown ? 0.8 : 1) * (e === this.near ? 0.1 : 1),
            });
          }
        }
      }
      if (!ok) {
        e.shown = false;
        e.opacity = 0;
        e.sprite.visible = false;
        if (e.dist > KEEP && e.drawn) this.free(e);
      }
    }

    candidates.sort((a, b) => a.score - b.score);
    const taken = this.boxes;
    for (const { e, sx, sy, fade } of candidates) {
      const found = this.discovered.has(e.data.id);
      const key = `${this.language}|${found}|${this.version}`;
      // A place that cannot get a label is not worth a picture.
      if (e.drawn !== key && taken.length < most && draws < DRAWS) {
        draws++;
        e.drawn = key;
        this.draw(e, found);
      }
      if (!e.drawn) continue;
      const w = e.w * zoom, h = e.h * zoom;
      const box: [number, number, number, number] = [sx - w / 2, sy - h, sx + w / 2, sy - 12];
      const free = taken.length < most &&
        taken.every((t) => box[2] < t[0] || box[0] > t[2] || box[3] < t[1] || box[1] > t[3]);
      if (free) { taken.push(box); this.owners.push(e.data); }
      e.shown = free;
      const goal = free ? fade * (found ? 1 : 0.88) : 0;
      // One that has lost its place leaves quickly, before it can sit over the winner.
      e.opacity += (goal - e.opacity) * damp(free ? 10 : 24, dt);
      const s = e.sprite;
      s.visible = e.opacity > 0.02;
      s.material.opacity = e.opacity;
      s.position.set(e.x, e.y, e.z);
      s.scale.set(w / unit, h / unit, 1);
      s.renderOrder = 20 + 1 / (1 + e.dist);
    }
  }

  private free(e: Entry): void {
    const mat = e.sprite.material;
    mat.map?.dispose();
    mat.map = null;
    mat.needsUpdate = true;
    e.drawn = "";
  }
}
