/**
 * The satellite picture under one tile: sat-core (10 m), overlaid with the 5 m `sat.fine` chunk where there is one.
 * Used by the worker and, where the worker cannot paint, by the main thread.
 */
export interface SatInfo { file: string; x0: number; z0: number; size: number }
/** See docs/DESIGN-V2.md: chunks `dir/<cx>_<cz>.webp` with an 8 px border. */
export interface FineInfo { dir: string; res: number; chunk: number; x0: number; z0: number; n: number; have?: string[] }

export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Ctx = OffscreenCanvasRenderingContext2D;
export type MakeCanvas = (w: number, h: number) => AnyCanvas;

/** Land tone used where there is no satellite image. */
export const PLAIN = [188, 180, 164];
const BORDER = 8;
const KEEP = 10;
/** metres around the tile that are read: enough for the painter's filter and for buildings on the edge */
const MARGIN = 30;

export interface FineChunk { img: ImageBitmap; x0: number; z0: number } // world position of the image's corner
export interface SatPixels {
  data: Uint8ClampedArray; w: number;
  /** world position of the corner of pixel 0,0 */ x0: number; z0: number;
  mpp: number; fine: boolean;
}

/** At most KEEP decoded chunks, least recently used dropped first. */
export class FineCache {
  private map = new Map<string, Promise<ImageBitmap | null>>();
  private readonly base: string;
  private readonly info: FineInfo;
  constructor(base: string, info: FineInfo) {
    this.base = base;
    this.info = info;
  }

  /** The chunks that the area read for tile ix,iz touches. Missing ones are left out. */
  async forTile(ix: number, iz: number): Promise<FineChunk[]> {
    const f = this.info;
    // chunk borders cover the margin, so only chunks under the tile itself are needed
    const lo = (v: number, o: number) => Math.max(0, Math.floor((v - o) / f.chunk));
    const hi = (v: number, o: number) => Math.min(f.n - 1, Math.ceil((v - o) / f.chunk) - 1);
    const out: Promise<FineChunk | null>[] = [];
    for (let cx = lo(ix * 1000, f.x0); cx <= hi(ix * 1000 + 1000, f.x0); cx++) {
      for (let cz = lo(iz * 1000, f.z0); cz <= hi(iz * 1000 + 1000, f.z0); cz++) {
        const key = `${cx}_${cz}`;
        if (f.have && !f.have.includes(key)) continue;
        const x0 = f.x0 + cx * f.chunk - BORDER * f.res, z0 = f.z0 + cz * f.chunk - BORDER * f.res;
        out.push(this.get(key).then((img) => (img ? { img, x0, z0 } : null)));
      }
    }
    // a chunk dropped from the cache while we waited has been closed (width 0)
    return (await Promise.all(out)).filter((c): c is FineChunk => !!c && c.img.width > 0);
  }

  private get(key: string) {
    let p = this.map.get(key);
    if (p) this.map.delete(key);
    else {
      p = fetch(`${this.base}${this.info.dir}/${key}.webp`)
        .then(async (r) => {
          if (r.ok) return createImageBitmap(await r.blob());
          if (r.status !== 404) this.map.delete(key); // try again later
          return null;
        })
        .catch(() => { this.map.delete(key); return null; });
    }
    this.map.set(key, p);
    while (this.map.size > KEEP) {
      const [old, q] = this.map.entries().next().value!;
      this.map.delete(old);
      void q.then((b) => b?.close());
    }
    return p;
  }

  clear() {
    for (const p of this.map.values()) void p.then((b) => b?.close());
    this.map.clear();
  }
}

/** Pixels under tile ix,iz (plus a margin), at the finest resolution available. Null without any picture. */
export function readSat(
  core: CanvasImageSource | null, info: SatInfo | null, fine: FineChunk[], res: number,
  ix: number, iz: number, make: MakeCanvas,
): SatPixels | null {
  if (!core || !info) return null;
  const coreMpp = info.size / (core as ImageBitmap).width;
  const mpp = fine.length ? res : coreMpp;
  const sx = Math.floor((ix * 1000 - MARGIN - info.x0) / mpp), sz = Math.floor((iz * 1000 - MARGIN - info.z0) / mpp);
  const x0 = info.x0 + sx * mpp, z0 = info.z0 + sz * mpp;
  const w = Math.ceil((1000 + 2 * MARGIN) / mpp) + 1;
  const cv = make(w, w);
  const g = cv.getContext("2d", { willReadFrequently: true }) as Ctx;
  g.fillStyle = `rgb(${PLAIN.join(",")})`;
  g.fillRect(0, 0, w, w);
  // only the part under the tile: handing drawImage the whole 3200 px picture costs far more
  const k = mpp / coreMpp, cx = (x0 - info.x0) / coreMpp, cz = (z0 - info.z0) / coreMpp;
  g.drawImage(core, cx, cz, w * k, w * k, 0, 0, w, w);
  for (const c of fine) g.drawImage(c.img, Math.round((c.x0 - x0) / mpp), Math.round((c.z0 - z0) / mpp));
  return { data: g.getImageData(0, 0, w, w).data, w, x0, z0, mpp, fine: fine.length > 0 };
}

/** Bilinear colour (0..255) at a world position, into out. */
export function satAt(s: SatPixels, x: number, z: number, out: number[] | Float32Array) {
  const fx = Math.min(s.w - 1.001, Math.max(0, (x - s.x0) / s.mpp - 0.5)), fz = Math.min(s.w - 1.001, Math.max(0, (z - s.z0) / s.mpp - 0.5));
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, a = (j * s.w + i) * 4, b = a + s.w * 4;
  for (let c = 0; c < 3; c++) {
    out[c] = (s.data[a + c] * (1 - u) + s.data[a + 4 + c] * u) * (1 - v) + (s.data[b + c] * (1 - u) + s.data[b + 4 + c] * u) * v;
  }
}
