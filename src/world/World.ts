/** The streamed city: tiles, sea, far land, sky and lights. See docs/DESIGN.md. */
import * as THREE from "three";
import { clamp, TILE, tileIndex, tileKey } from "../core/geo";
import type { HeightQuery, TimeId } from "../core/types";
import { sampleTerrain, Sections } from "./decode";
import { backdropMaterial, buildingMaterial, groundMaterial, makeUniforms, plainMaterial } from "./materials";
import { boatGeometry, broadleafGeometry, palmGeometry, roomGeometry, stallGeometry, tankGeometry } from "./meshes";
import { oceanMask, paintTile, type AnyCanvas } from "./paint";
import { FineCache, readSat, type FineChunk, type FineInfo, type SatInfo } from "./satellite";
import { GRID_CELL, GRID_MARGIN, GRID_N, type FromWorker, type TileGeo, type ToWorker, type TreeData } from "./protocol";
import { Sky } from "./sky";

type Quality = "low" | "medium" | "high";
interface Profile {
  pixelRatio: number; radius: number; shadows: boolean; shadowSize: number; fog: number;
  /** tile distance below which each ground texture size is used */
  tex: [number, number][];
  fullR: number; halfR: number; treeR: number; propR: number;
  /** tiles closer than this get parapets */ parapetR: number;
}
// Shadows cover a square around the drone. Fade them out at its edge, or from high up the city shows a dark patch.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  "return mix( 1.0, shadow, shadowIntensity );",
  "vec2 fcEdge = smoothstep( 0.0, 0.18, min( shadowCoord.xy, 1.0 - shadowCoord.xy ) );\n return mix( 1.0, shadow, shadowIntensity * fcEdge.x * fcEdge.y );",
);

const PROFILES: Record<Quality, Profile> = {
  low: { pixelRatio: 1, radius: 2200, shadows: false, shadowSize: 512, fog: 0.0004, tex: [[500, 512], [Infinity, 256]], fullR: 700, halfR: 1400, treeR: 700, propR: 0, parapetR: 0 },
  medium: { pixelRatio: 1.5, radius: 3500, shadows: true, shadowSize: 1024, fog: 0.00028, tex: [[600, 1024], [Infinity, 512]], fullR: 1300, halfR: 2300, treeR: 1200, propR: 450, parapetR: 350 },
  high: { pixelRatio: 2, radius: 5000, shadows: true, shadowSize: 2048, fog: 0.00021, tex: [[260, 2048], [1500, 1024], [Infinity, 512]], fullR: 1800, halfR: 3200, treeR: 1800, propR: 700, parapetR: 600 },
};
/** Height counts for less than distance, so trees and houses do not vanish below a climbing drone. */
const HEIGHT_WEIGHT = 0.5;
const NEAR_RADIUS = 1200;
const MAX_INFLIGHT = 2;

interface Manifest {
  tiles: string[];
  /** Set when tiles are bundled by tools/pack-tiles.mjs. */ pack?: number;
  sat?: { core?: SatInfo; wide?: SatInfo; fine?: FineInfo };
}

interface Tile {
  key: string; ix: number; iz: number;
  group: THREE.Group | null;
  ground: THREE.Mesh | null;
  material: THREE.MeshLambertMaterial | null;
  mask: { value: THREE.Texture } | null;
  buildings: THREE.Mesh | null;
  parapets: THREE.Mesh | null;
  trees: THREE.InstancedMesh[];
  props: THREE.InstancedMesh[];
  geo: TileGeo | null;
  tex: number;
  job: number;           // in-flight job id, 0 if none
  waiting: boolean;      // result queued for upload
  fails: number; retryAt: number;
}

interface Job { id: number; tile: Tile; tex: number; geo: boolean; fine: boolean; photo: boolean; chunks?: FineChunk[] }
type TileResult = Extract<FromWorker, { type: "tile" }>;

export class World implements HeightQuery {
  readonly group = new THREE.Group();
  private readonly uniforms = makeUniforms();
  private readonly sky: Sky;
  private quality: Quality = "high";
  /** ground and roofs near to the satellite picture */
  private photo = false;
  private profile = PROFILES.high;
  private worker: Worker;
  private tiles = new Map<string, Tile>();
  private manifest = new Set<string>();
  private satCore: SatInfo | null = null;
  private satFine: FineInfo | null = null;
  /** only when this thread has to paint; otherwise the worker keeps the chunks */
  private fineCache: FineCache | null = null;
  private jobs = new Map<number, Job>();
  private results: { job: Job; res: TileResult }[] = [];
  private nextJob = 1;
  private queue: { tile: Tile; tex: number; geo: boolean; pri: number }[] = [];
  private planned = { x: Infinity, z: Infinity, y: 0, hx: 0, hz: 0, at: 0 };
  private focus = new THREE.Vector3();
  private heading = new THREE.Vector2(-1, 0);
  private clock = 0;
  private disposed = false;
  private canPaint = true;
  private satImage: ImageBitmap | null = null;
  private workerMs: number[] = [];

  private readonly buildingMat = buildingMaterial(this.uniforms);
  private readonly plain = plainMaterial();
  private readonly foliage = plainMaterial(THREE.DoubleSide);
  private readonly shapes = { broad: broadleafGeometry(), palm: palmGeometry(), tank: tankGeometry(), room: roomGeometry(), boat: boatGeometry(), stall: stallGeometry() };
  private readonly groundIndex: THREE.BufferAttribute;
  private readonly groundUv: THREE.BufferAttribute;
  private readonly groundNormal: THREE.BufferAttribute;
  private readonly wideTex = { value: null as unknown as THREE.Texture };
  private readonly oceanTex = { value: null as unknown as THREE.Texture };
  private readonly wideInfo = { value: new THREE.Vector3(-22000, -22000, 44000) };
  private readonly backdrop: THREE.Mesh;

  private readonly onRestored = () => {
    // texture bitmaps are released after upload, so repaint them
    for (const t of this.tiles.values()) t.tex = t.geo ? 1 : 0;
    this.planned.x = Infinity;
  };

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer, private dataBase: string) {
    this.dataBase = new URL(dataBase.endsWith("/") ? dataBase : dataBase + "/", document.baseURI).href;
    this.sky = new Sky(this.uniforms, renderer);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    scene.fog = this.sky.fog;

    const index: number[] = [], uv: number[] = [], normal: number[] = [];
    for (let z = 0; z < 33; z++) {
      for (let x = 0; x < 33; x++) {
        uv.push(x / 32, z / 32);
        normal.push(0, 1, 0);
        if (x < 32 && z < 32) {
          const a = z * 33 + x;
          index.push(a, a + 33, a + 1, a + 1, a + 33, a + 34);
        }
      }
    }
    this.groundIndex = new THREE.BufferAttribute(new Uint16Array(index), 1);
    this.groundUv = new THREE.BufferAttribute(new Float32Array(uv), 2);
    this.groundNormal = new THREE.BufferAttribute(new Float32Array(normal), 3);

    // until the images arrive: plain land to the west, sea to the east
    this.wideTex.value = dataTexture(new Uint8Array([188, 176, 152, 255]), 1, 1, THREE.RGBAFormat);
    this.oceanTex.value = dataTexture(new Uint8Array([0, 255]), 2, 1, THREE.RedFormat);
    this.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(90000, 90000).rotateX(-Math.PI / 2), backdropMaterial(this.uniforms, this.wideTex, this.oceanTex, this.wideInfo));
    this.backdrop.renderOrder = -2;
    this.backdrop.frustumCulled = false;

    this.group.name = "world";
    this.group.add(this.sky.dome, this.backdrop, this.sky.hemi, this.sky.sun, this.sky.sun.target);
    scene.add(this.group);
    renderer.domElement.addEventListener("webglcontextrestored", this.onRestored);

    this.worker = new Worker(new URL("./tile.worker.ts", import.meta.url), { type: "module" });
    this.setQuality("high");
  }

  // ---------------------------------------------------------------- public

  async init(onProgress: (fraction: number, label: string) => void, focus: { x: number; z: number }): Promise<void> {
    onProgress(0.02, "Reading the map");
    const res = await fetch(this.dataBase + "manifest.json");
    if (!res.ok) throw new Error(`manifest.json: ${res.status}`);
    const man = (await res.json()) as Manifest;
    this.manifest = new Set(man.tiles);
    this.satCore = man.sat?.core ?? null;
    this.satFine = man.sat?.fine ?? null;
    const wide = man.sat?.wide ?? null;
    if (wide) this.wideInfo.value.set(wide.x0, wide.z0, wide.size);

    onProgress(0.08, "Fetching satellite view");
    await new Promise<void>((resolve, reject) => {
      this.worker.onerror = (e) => reject(new Error(`tile worker: ${e.message}`));
      this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
        if (e.data.type !== "ready") return;
        this.onReady(e.data, wide).then(resolve, reject);
      };
      this.send({ type: "init", dataBase: this.dataBase, satCore: this.satCore, satWide: wide, satFine: this.satFine, pack: man.pack ?? 0 });
    });
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.onMessage(e.data);

    this.focus.set(focus.x, 0, focus.z);
    this.planned.x = Infinity;
    const started = performance.now();
    let total = 0;
    for (;;) {
      if (this.disposed) return;
      this.plan();
      this.dispatch();
      while (this.results.length) this.upload();
      const left = this.pendingNear;
      total ||= left || 1;
      onProgress(0.2 + 0.8 * clamp(1 - left / total, 0, 1), "Building the streets");
      if (!left || performance.now() - started > 45000) break;
      this.clock += 0.03;
      await new Promise((r) => setTimeout(r, 30));
    }
    if (![...this.tiles.values()].some((t) => t.geo)) throw new Error("no map tiles could be loaded");
    onProgress(1, "Ready");
  }

  update(dt: number, camera: THREE.PerspectiveCamera, focus: { x: number; y: number; z: number }): void {
    this.clock += dt;
    this.uniforms.uTime.value = this.clock % 3600;
    this.sky.update(dt);
    const jumped = Math.hypot(focus.x - this.focus.x, focus.z - this.focus.z) > 1500;
    // altitude only tunes level of detail, so fall back to the camera's if the caller leaves it out
    this.focus.set(focus.x, focus.y ?? camera.position.y, focus.z);
    const e = camera.matrixWorld.elements;
    let hx = -e[8], hz = -e[10];
    if (Math.hypot(hx, hz) < 0.25) { hx = e[4]; hz = e[6]; } // looking straight down: screen-up
    this.heading.set(hx, hz).normalize();

    const p = this.planned;
    if (jumped || this.clock - p.at > 0.4 || Math.hypot(focus.x - p.x, focus.z - p.z) > 120) this.plan();
    this.dispatch();
    this.upload();

    this.sky.dome.position.copy(camera.position);
    this.backdrop.position.set(camera.position.x, 0, camera.position.z);
    this.followShadow();
  }

  setTime(id: TimeId, instant = false) { this.sky.set(id, instant); }
  get nightFactor() { return this.sky.night; }
  get sunDirection() { return this.sky.sunDirection; }

  setQuality(q: Quality) {
    const p = (this.profile = PROFILES[q]);
    this.quality = q;
    const sun = this.sky.sun;
    sun.castShadow = p.shadows;
    if (sun.shadow.mapSize.x !== p.shadowSize) {
      sun.shadow.mapSize.set(p.shadowSize, p.shadowSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    this.sky.fogBase = p.fog;
    this.sky.update(0);
    if (q === "low") {
      // phones: give the 5 m chunks back
      this.fineCache?.clear();
      this.send({ type: "drop-fine" });
    }
    this.planned.x = Infinity;
  }

  /** The satellite look, or the softer drawn one. Tiles already there are painted again, nearest first. */
  setPhoto(on: boolean) {
    this.uniforms.uPhoto.value = on ? 1 : 0;
    if (on === this.photo) return;
    this.photo = on;
    this.onRestored();
  }

  get qualityProfile() {
    const { pixelRatio, radius, shadows } = this.profile;
    return { pixelRatio, radius, shadows };
  }

  groundHeight(x: number, z: number): number {
    const t = this.tiles.get(tileKey(tileIndex(x), tileIndex(z)));
    // terrain dips below sea level under water; the surface there is the sea
    return t?.geo ? Math.max(0, sampleTerrain(t.geo.terrain, x - t.ix * TILE, z - t.iz * TILE)) : 0;
  }

  obstacleHeight(x: number, z: number): number {
    let h = this.groundHeight(x, z);
    // buildings may overhang their tile, so look at neighbours near an edge
    for (let ix = tileIndex(x - GRID_MARGIN); ix <= tileIndex(x + GRID_MARGIN); ix++) {
      for (let iz = tileIndex(z - GRID_MARGIN); iz <= tileIndex(z + GRID_MARGIN); iz++) {
        const g = this.tiles.get(tileKey(ix, iz))?.geo?.grid;
        if (!g) continue;
        const i = Math.floor((x - ix * TILE + GRID_MARGIN) / GRID_CELL), j = Math.floor((z - iz * TILE + GRID_MARGIN) / GRID_CELL);
        const v = g[j * GRID_N + i] * 0.1;
        if (v > h) h = v;
      }
    }
    return h;
  }

  get pendingNear() {
    let n = 0;
    const r = Math.min(NEAR_RADIUS, this.profile.radius);
    this.around(r, (ix, iz) => {
      const t = this.tiles.get(tileKey(ix, iz));
      if (!t || (!t.geo && t.fails < 3)) n++;
    });
    return n;
  }

  get stats() {
    let tiles = 0, drawnBuildings = 0;
    for (const t of this.tiles.values()) {
      if (!t.geo) continue;
      tiles++;
      const lod = t.buildings ? t.geo.bLod.indexOf(t.buildings.geometry.drawRange.count) : -1;
      if (lod >= 0) drawnBuildings += Math.ceil(t.geo.bCount * [1, 0.5, 0.22][lod]);
    }
    const ms = this.workerMs;
    return { tiles, drawnBuildings, workerMs: ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0, inFlight: this.jobs.size, queued: this.queue.length };
  }

  dispose() {
    this.disposed = true;
    this.worker.terminate();
    for (const t of [...this.tiles.values()]) this.free(t);
    for (const r of this.results) closeBitmaps(r.res);
    this.results.length = 0;
    this.fineCache?.clear();
    this.renderer.domElement.removeEventListener("webglcontextrestored", this.onRestored);
    this.scene.remove(this.group);
    if (this.scene.fog === this.sky.fog) this.scene.fog = null;
    for (const g of Object.values(this.shapes)) g.dispose();
    for (const m of [this.buildingMat, this.plain, this.foliage]) m.dispose();
    for (const m of [this.backdrop, this.sky.dome]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
    this.wideTex.value.dispose();
    this.oceanTex.value.dispose();
    this.sky.sun.shadow.map?.dispose();
  }

  // ---------------------------------------------------------------- streaming

  private send(m: ToWorker) { this.worker.postMessage(m); }

  private async onReady(m: Extract<FromWorker, { type: "ready" }>, wide: SatInfo | null) {
    this.canPaint = m.canPaint;
    let ocean = m.ocean;
    if (!m.canPaint) {
      if (this.satFine) this.fineCache = new FineCache(this.dataBase, this.satFine);
      if (this.satCore) this.satImage = await createImageBitmap(await (await fetch(this.dataBase + this.satCore.file)).blob()).catch(() => null);
      if (m.wide && wide) ocean = oceanMask(m.wide, domCanvas, m.oceanSize);
    }
    if (m.wide) {
      const t = new THREE.Texture(m.wide);
      t.flipY = false;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 8;
      t.needsUpdate = true;
      this.wideTex.value.dispose();
      this.wideTex.value = t; // read as sRGB values; the shader converts after its colour treatment
      this.renderer.initTexture(t);
    }
    if (ocean) {
      this.oceanTex.value.dispose();
      this.oceanTex.value = dataTexture(ocean, m.oceanSize, m.oceanSize, THREE.RedFormat);
    }
  }

  /** Visit manifest tiles whose square comes within r of the focus. */
  private around(r: number, f: (ix: number, iz: number, dist: number) => void) {
    const { x, z } = this.focus;
    for (let ix = tileIndex(x - r); ix <= tileIndex(x + r); ix++) {
      for (let iz = tileIndex(z - r); iz <= tileIndex(z + r); iz++) {
        const d = rectDist(ix, iz, x, z);
        if (d <= r && this.manifest.has(tileKey(ix, iz))) f(ix, iz, d);
      }
    }
  }

  private texFor(dist3: number, current: number) {
    for (const [limit, size] of this.profile.tex) {
      // hysteresis: keep a sharper texture until well past its range
      if (dist3 < (current >= size ? limit * 1.35 : limit)) return size;
    }
    return 256;
  }

  private plan() {
    const p = this.profile, { x, y, z } = this.focus;
    this.planned = { x, y, z, hx: this.heading.x, hz: this.heading.y, at: this.clock };
    this.queue.length = 0;
    const alt = Math.max(0, y);
    this.around(p.radius, (ix, iz, d) => {
      const key = tileKey(ix, iz);
      let t = this.tiles.get(key);
      if (!t) {
        t = { key, ix, iz, group: null, ground: null, material: null, mask: null, buildings: null, parapets: null, trees: [], props: [], geo: null, tex: 0, job: 0, waiting: false, fails: 0, retryAt: 0 };
        this.tiles.set(key, t);
      }
      if (t.job || t.waiting || t.retryAt > this.clock) return;
      const tex = this.texFor(Math.hypot(d, alt * HEIGHT_WEIGHT), t.tex);
      if (t.geo && tex === t.tex) return;
      const cx = (ix + 0.5) * TILE - x, cz = (iz + 0.5) * TILE - z;
      const l = Math.hypot(cx, cz) || 1;
      const ahead = d > 100 ? Math.max(0, (cx * this.heading.x + cz * this.heading.y) / l) : 0;
      let pri = d - 700 * ahead;
      if (t.geo) pri += tex > t.tex ? 500 : 4000; // sharpening waits for missing tiles; blurring can wait longest
      this.queue.push({ tile: t, tex, geo: !t.geo, pri });
    });
    this.queue.sort((a, b) => a.pri - b.pri);

    // drop far tiles and stale requests
    for (const t of this.tiles.values()) {
      const d = rectDist(t.ix, t.iz, x, z);
      if (t.job && d > p.radius + 300) this.send({ type: "cancel", id: t.job });
      if (d > p.radius + 700) this.free(t);
      else this.lod(t, d);
    }
    // after a jump, don't let requests for the old place block nearer ones
    const first = this.queue[0];
    if (first && first.geo && this.jobs.size >= MAX_INFLIGHT) {
      for (const j of this.jobs.values()) {
        if (rectDist(j.tile.ix, j.tile.iz, x, z) > first.pri + 2500) this.send({ type: "cancel", id: j.id });
      }
    }
  }

  private dispatch() {
    while (this.jobs.size < MAX_INFLIGHT && this.results.length < 3 && this.queue.length) {
      const q = this.queue.shift()!;
      const t = q.tile;
      if (t.job || t.waiting || this.tiles.get(t.key) !== t) continue;
      // 5 m chunks only for the sharp nearby textures and for the roofs: they are where it shows, and it keeps few in memory
      const fine = !!this.satFine && this.quality !== "low" && (q.tex >= 1024 || q.geo);
      const job: Job = { id: this.nextJob++, tile: t, tex: q.tex, geo: q.geo, fine, photo: this.photo };
      t.job = job.id;
      this.jobs.set(job.id, job);
      const mask = q.tex >= 1024 ? 512 : q.tex / 2;
      this.send({ type: "tile", id: job.id, ix: t.ix, iz: t.iz, tex: q.tex, mask, geo: q.geo, fine, photo: this.photo });
    }
  }

  private onMessage(m: FromWorker) {
    if (m.type === "ready") return;
    const job = this.jobs.get(m.id);
    if (!job) return;
    this.jobs.delete(m.id);
    const t = job.tile;
    t.job = 0;
    if (this.tiles.get(t.key) !== t) {
      if (m.type === "tile") closeBitmaps(m);
      return;
    }
    if (m.type === "fail") {
      if (!m.cancelled) {
        t.fails++;
        t.retryAt = this.clock + Math.min(30, 4 * t.fails); // keep trying: the connection may come back
        console.warn("[world]", m.error);
      }
      return;
    }
    this.workerMs.push(m.ms);
    if (this.workerMs.length > 40) this.workerMs.shift();
    t.waiting = true;
    if (m.raw && job.fine && this.fineCache) {
      void this.fineCache.forTile(t.ix, t.iz).then((chunks) => {
        job.chunks = chunks;
        if (!this.disposed) this.results.push({ job, res: m });
      });
    } else this.results.push({ job, res: m });
  }

  /** Move at most one finished tile to the GPU. */
  private upload() {
    if (!this.results.length) return;
    let best = 0;
    const score = (j: Job) => rectDist(j.tile.ix, j.tile.iz, this.focus.x, this.focus.z) + (j.geo ? 0 : 500);
    for (let i = 1; i < this.results.length; i++) if (score(this.results[i].job) < score(this.results[best].job)) best = i;
    const { job, res } = this.results.splice(best, 1)[0];
    const t = job.tile;
    t.waiting = false;
    if (this.tiles.get(t.key) !== t) return closeBitmaps(res);
    t.fails = 0;
    if (res.geo) this.addGeometry(t, res.geo);

    let ground: ImageBitmap | AnyCanvas | null = res.ground, mask: ImageBitmap | AnyCanvas | null = res.mask;
    if (res.raw) {
      const size = job.tex >= 1024 ? 512 : job.tex / 2;
      const sat = readSat(this.satImage, this.satCore, job.chunks?.filter((c) => c.img.width > 0) ?? [], this.satFine?.res ?? 0, t.ix, t.iz, domCanvas);
      ({ ground, mask } = paintTile(new Sections(res.raw), t.ix, t.iz, job.tex, size, sat, domCanvas, job.photo));
    }
    if (ground && mask) this.addGround(t, job.tex, ground, mask);
    if (job.photo !== this.photo) t.tex = 1; // the look was changed meanwhile: paint it again
    this.lod(t, rectDist(t.ix, t.iz, this.focus.x, this.focus.z));
  }

  private addGround(t: Tile, size: number, ground: ImageBitmap | AnyCanvas, mask: ImageBitmap | AnyCanvas) {
    const make = (img: ImageBitmap | AnyCanvas, srgb: boolean) => {
      const tx = new THREE.Texture(img);
      tx.flipY = false;
      tx.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      if (srgb) tx.colorSpace = THREE.SRGBColorSpace;
      tx.needsUpdate = true;
      this.renderer.initTexture(tx);
      if (typeof ImageBitmap !== "undefined" && img instanceof ImageBitmap) img.close();
      return tx;
    };
    const map = make(ground, true), mk = make(mask, false);
    if (t.material) {
      t.material.map!.dispose();
      t.mask!.value.dispose();
      t.material.map = map;
      t.mask!.value = mk;
    } else {
      t.mask = { value: mk };
      t.material = groundMaterial(this.uniforms, map, t.mask);
      t.ground!.material = t.material;
      t.ground!.visible = true;
    }
    t.tex = size;
  }

  private addGeometry(t: Tile, geo: TileGeo) {
    t.geo = geo;
    const group = (t.group = new THREE.Group());
    group.position.set(t.ix * TILE, 0, t.iz * TILE);

    const pos = new Float32Array(33 * 33 * 3);
    for (let z = 0, i = 0; z < 33; z++) {
      for (let x = 0; x < 33; x++, i++) pos.set([x * 31.25, geo.terrain[i], z * 31.25], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setIndex(this.groundIndex);
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", this.groundUv);
    g.setAttribute("normal", this.groundNormal);
    const midY = (geo.minY + geo.maxY) / 2;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(500, midY, 500), 710 + (geo.maxY - geo.minY));
    t.ground = new THREE.Mesh(g);
    t.ground.visible = false;
    t.ground.receiveShadow = true;
    group.add(t.ground);

    if (geo.bCount) {
      const b = new THREE.BufferGeometry();
      const v = new THREE.InterleavedBuffer(geo.bVerts, 4);
      b.setAttribute("position", new THREE.InterleavedBufferAttribute(v, 3, 0));
      b.setAttribute("aH", new THREE.InterleavedBufferAttribute(v, 1, 3));
      b.setAttribute("aInfo", new THREE.BufferAttribute(geo.bInfo, 4));
      b.setIndex(new THREE.BufferAttribute(geo.bIndex, 1));
      // q units (0.05 m); buildings may overhang the tile
      b.boundingSphere = new THREE.Sphere(new THREE.Vector3(10000, midY * 20, 10000), 16000 + (geo.maxY - geo.minY) * 20);
      t.buildings = new THREE.Mesh(b, this.buildingMat);
      t.buildings.scale.setScalar(0.05);
      t.buildings.castShadow = t.buildings.receiveShadow = true;
      group.add(t.buildings);

      if (geo.pIndex.length) {
        const pg = new THREE.BufferGeometry();
        for (const name of ["position", "aH", "aInfo"]) pg.setAttribute(name, b.getAttribute(name));
        pg.setIndex(new THREE.BufferAttribute(geo.pIndex, 1));
        pg.boundingSphere = b.boundingSphere;
        t.parapets = new THREE.Mesh(pg, this.buildingMat);
        t.parapets.scale.setScalar(0.05);
        t.parapets.castShadow = t.parapets.receiveShadow = true;
        t.parapets.visible = false;
        group.add(t.parapets);
      }
    }
    if (geo.dPos && geo.dCol) {
      const d = new THREE.BufferGeometry();
      const col = new Float32Array(geo.dCol.length);
      for (let i = 0; i < col.length; i++) col[i] = Math.pow(geo.dCol[i] / 255, 2.2);
      const normal = new Float32Array(geo.dPos.length);
      for (let i = 1; i < normal.length; i += 3) normal[i] = 1;
      d.setAttribute("position", new THREE.BufferAttribute(geo.dPos, 3));
      d.setAttribute("color", new THREE.BufferAttribute(col, 3));
      d.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
      d.computeBoundingSphere();
      const mesh = new THREE.Mesh(d, this.foliage);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    group.updateMatrixWorld(true);
    group.matrixWorldAutoUpdate = false;
    this.group.add(group);
  }

  private instanced(t: Tile, data: TreeData, shape: THREE.BufferGeometry, mat: THREE.Material) {
    const m = new THREE.InstancedMesh(shape, mat, data.count);
    m.instanceMatrix = new THREE.InstancedBufferAttribute(data.matrices, 16);
    m.instanceColor = new THREE.InstancedBufferAttribute(data.colors, 3);
    m.userData.total = data.count;
    const geo = t.geo!;
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(500, (geo.minY + geo.maxY) / 2 + 10, 500), 760 + (geo.maxY - geo.minY));
    m.castShadow = m.receiveShadow = true;
    t.group!.add(m);
    m.updateMatrixWorld(true);
    return m;
  }

  /** Distance-dependent detail: building draw range, trees, roof furniture. */
  private lod(t: Tile, d: number) {
    const geo = t.geo;
    if (!geo || !t.group) return;
    const p = this.profile;
    const dist = Math.hypot(d, Math.max(0, this.focus.y) * HEIGHT_WEIGHT);
    if (t.buildings) t.buildings.geometry.setDrawRange(0, geo.bLod[dist < p.fullR ? 0 : dist < p.halfR ? 1 : 2]);

    if (t.parapets) t.parapets.visible = dist < p.parapetR;

    const wantTrees = dist < p.treeR + (t.trees.length ? 300 : 0);
    if (wantTrees && !t.trees.length) {
      if (geo.broad.count) t.trees.push(this.instanced(t, geo.broad, this.shapes.broad, this.plain));
      if (geo.palm.count) t.trees.push(this.instanced(t, geo.palm, this.shapes.palm, this.foliage));
    } else if (!wantTrees && t.trees.length) drop(t.trees);
    for (const m of t.trees) m.count = Math.ceil(m.userData.total * (dist < p.treeR * 0.5 ? 1 : 0.5));

    const wantProps = dist < p.propR + (t.props.length ? 250 : 0);
    if (wantProps && !t.props.length) {
      if (geo.tanks.count) t.props.push(this.instanced(t, geo.tanks, this.shapes.tank, this.plain));
      if (geo.rooms.count) t.props.push(this.instanced(t, geo.rooms, this.shapes.room, this.plain));
      if (geo.boats.count) t.props.push(this.instanced(t, geo.boats, this.shapes.boat, this.plain));
      if (geo.stalls.count) t.props.push(this.instanced(t, geo.stalls, this.shapes.stall, this.foliage));
    } else if (!wantProps && t.props.length) drop(t.props);
  }

  private free(t: Tile) {
    if (t.job) this.send({ type: "cancel", id: t.job });
    drop(t.trees);
    drop(t.props);
    if (t.group) {
      this.group.remove(t.group);
      // the ground's index, uv and normal are shared by all tiles: detach them so dispose() leaves their GPU buffers
      const g = t.ground!.geometry;
      g.setIndex(null);
      g.deleteAttribute("uv");
      g.deleteAttribute("normal");
      for (const o of t.group.children) (o as THREE.Mesh).geometry.dispose();
    }
    t.material?.map?.dispose();
    t.material?.dispose();
    t.mask?.value.dispose();
    this.tiles.delete(t.key);
  }

  private followShadow() {
    const p = this.profile, sun = this.sky.sun;
    const dir = _dir.copy(this.sky.sunDirection);
    // very low sun makes endless, noisy shadows: keep the shadow light a little higher
    if (dir.y < 0.16) { dir.y = 0.16; dir.normalize(); }
    const ground = this.groundHeight(this.focus.x, this.focus.z);
    const alt = Math.max(0, this.focus.y - ground);
    const half = 300 + Math.ceil(Math.min(alt, 600) / 75) * 60; // wide enough for what is in view from this height
    // centre a little ahead of the viewer
    _centre.set(this.focus.x + this.heading.x * half * 0.45, ground, this.focus.z + this.heading.y * half * 0.45);
    if (p.shadows) {
      _right.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
      _up.crossVectors(dir, _right);
      const texel = (2 * half) / p.shadowSize;
      const a = Math.round(_centre.dot(_right) / texel) * texel;
      const b = Math.round(_centre.dot(_up) / texel) * texel;
      const c = _centre.dot(dir);
      _centre.set(0, 0, 0).addScaledVector(_right, a).addScaledVector(_up, b).addScaledVector(dir, c);
      const cam = sun.shadow.camera;
      if (cam.right !== half) {
        cam.left = cam.bottom = -half;
        cam.right = cam.top = half;
        cam.near = 100;
        cam.far = 4000;
        cam.updateProjectionMatrix();
      }
    }
    sun.target.position.copy(_centre);
    sun.position.copy(_centre).addScaledVector(dir, 2000);
    sun.target.updateMatrixWorld();
  }
}

const _dir = new THREE.Vector3(), _centre = new THREE.Vector3(), _right = new THREE.Vector3(), _up = new THREE.Vector3();

const rectDist = (ix: number, iz: number, x: number, z: number) =>
  Math.hypot(Math.max(ix * TILE - x, 0, x - (ix + 1) * TILE), Math.max(iz * TILE - z, 0, z - (iz + 1) * TILE));

const domCanvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
};

function dataTexture(data: Uint8Array, w: number, h: number, format: THREE.PixelFormat) {
  const t = new THREE.DataTexture(data, w, h, format);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

function drop(list: THREE.InstancedMesh[]) {
  for (const m of list) {
    m.parent?.remove(m);
    m.dispose(); // frees the instance buffers; the shared shape stays
  }
  list.length = 0;
}

function closeBitmaps(r: TileResult) {
  r.ground?.close();
  r.mask?.close();
}
