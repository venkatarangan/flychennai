/** The satellite picture for the maps: far, city and, where there is one, the sharp ISRO detail. Loaded when first shown. */
import type { FineInfo, SatInfo } from "../world/satellite.ts";
import type { View } from "./mapdraw.ts";

/** Border in pixels around each sharp square. */
const EDGE = 8;
/** Pixels per metre from which the sharp squares are worth loading. */
const SHARP = 0.07;
const KEEP = 20;

export interface PhotoInfo { wide?: SatInfo; core?: SatInfo; fine?: FineInfo }

export class Photo {
  private images = new Map<string, HTMLImageElement>();
  private readonly base: string;
  private readonly info: PhotoInfo;
  /** Called when another picture has arrived. */
  changed: (() => void) | null = null;

  constructor(base: string, info: PhotoInfo) {
    this.base = base;
    this.info = info;
  }

  private get(file: string): HTMLImageElement | null {
    let img = this.images.get(file);
    if (img) this.images.delete(file);
    else {
      img = new Image();
      img.addEventListener("load", () => this.changed?.());
      // try again the next time it is wanted, but not at once
      img.addEventListener("error", () => setTimeout(() => this.images.delete(file), 10000));
      img.src = this.base + file;
    }
    this.images.set(file, img);
    return img.complete && img.naturalWidth ? img : null;
  }

  draw(g: CanvasRenderingContext2D, v: View): void {
    const left = v.cx - v.w / 2 / v.scale, top = v.cz - v.h / 2 / v.scale;
    const right = left + v.w / v.scale, bottom = top + v.h / v.scale;
    const X = (x: number) => (x - left) * v.scale, Y = (z: number) => (z - top) * v.scale;
    for (const s of [this.info.wide, this.info.core]) {
      const img = s && this.get(s.file);
      if (img) g.drawImage(img, X(s.x0), Y(s.z0), s.size * v.scale, s.size * v.scale);
    }
    const f = this.info.fine;
    if (f && v.scale >= SHARP) {
      const cell = (n: number, from: number) => Math.min(f.n - 1, Math.max(0, Math.floor((n - from) / f.chunk)));
      const side = f.chunk / f.res;
      for (let cx = cell(left, f.x0); cx <= cell(right, f.x0); cx++) {
        for (let cz = cell(top, f.z0); cz <= cell(bottom, f.z0); cz++) {
          if (f.have && !f.have.includes(`${cx}_${cz}`)) continue;
          const img = this.get(`${f.dir}/${cx}_${cz}.webp`);
          // one more pixel each way than the square itself, so no line shows between two
          const pad = f.res * v.scale;
          if (img) g.drawImage(img, EDGE - 1, EDGE - 1, side + 2, side + 2, X(f.x0 + cx * f.chunk) - pad, Y(f.z0 + cz * f.chunk) - pad, f.chunk * v.scale + 2 * pad, f.chunk * v.scale + 2 * pad);
        }
      }
    }
    while (this.images.size > KEEP) {
      const old = [...this.images.keys()].find((k) => k !== this.info.wide?.file && k !== this.info.core?.file);
      if (!old) break;
      this.images.delete(old);
    }
  }
}
