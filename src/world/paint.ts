/** Paints a tile's ground colour texture and its R water / G road light / B ocean mask. Runs in the worker (or, as a fallback, on the main thread). */
import { Sections } from "./decode";

export interface SatInfo { file: string; x0: number; z0: number; size: number }
export type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
export type Ctx = OffscreenCanvasRenderingContext2D;
export type MakeCanvas = (w: number, h: number) => AnyCanvas;

const ctx2d = (c: AnyCanvas, read = false) => c.getContext("2d", read ? { willReadFrequently: true } : undefined) as Ctx;

/** Land tone used where there is no satellite image. */
const PLAIN = [198, 188, 166];

/**
 * Satellite crop, upsampled 4x with a cubic B-spline (softens the 10 m pixels) and warmed a little.
 * Sampled by world position, so neighbouring tiles agree exactly at their shared edge.
 * The same colour treatment is repeated for far land in materials.ts.
 */
function satPatch(sat: CanvasImageSource | null, info: SatInfo | null, ix: number, iz: number, make: MakeCanvas): AnyCanvas {
  const OUT = 404, STEP = 2.5; // 400 px per tile + 2 px bleed
  const cv = make(OUT, OUT);
  const g = ctx2d(cv);
  if (!sat || !info) {
    g.fillStyle = `rgb(${PLAIN.join(",")})`;
    g.fillRect(0, 0, OUT, OUT);
    return cv;
  }
  const w = (sat as ImageBitmap).width;
  const mpp = info.size / w;
  const left = (ix * 1000 - info.x0) / mpp, topPx = (iz * 1000 - info.z0) / mpp;
  const sx = Math.floor(left) - 3, sy = Math.floor(topPx) - 3;
  const sw = Math.ceil(1000 / mpp) + 7;
  const tmp = make(sw, sw);
  const tg = ctx2d(tmp, true);
  tg.fillStyle = `rgb(${PLAIN.join(",")})`;
  tg.fillRect(0, 0, sw, sw);
  tg.drawImage(sat, -sx, -sy);
  const src = tg.getImageData(0, 0, sw, sw).data;
  const out = g.createImageData(OUT, OUT);
  const od = out.data;

  const tap = new Int32Array(OUT), wts = new Float32Array(OUT * 4);
  const tapY = new Int32Array(OUT), wtsY = new Float32Array(OUT * 4);
  const fill = (off: number, t: Int32Array, wt: Float32Array) => {
    for (let o = 0; o < OUT; o++) {
      const s = off + ((o - 2 + 0.5) * STEP) / mpp - 0.5;
      const i = Math.floor(s), f = s - i;
      t[o] = i - 1;
      wt[o * 4] = ((1 - f) * (1 - f) * (1 - f)) / 6;
      wt[o * 4 + 1] = (3 * f * f * f - 6 * f * f + 4) / 6;
      wt[o * 4 + 2] = (-3 * f * f * f + 3 * f * f + 3 * f + 1) / 6;
      wt[o * 4 + 3] = (f * f * f) / 6;
    }
  };
  fill(left - sx, tap, wts);
  fill(topPx - sy, tapY, wtsY);
  // horizontal pass, then vertical
  const mid = new Float32Array(sw * OUT * 3);
  for (let y = 0; y < sw; y++) {
    for (let x = 0; x < OUT; x++) {
      let r = 0, gg = 0, b = 0;
      for (let k = 0; k < 4; k++) {
        const wk = wts[x * 4 + k], p = (y * sw + tap[x] + k) * 4;
        r += src[p] * wk; gg += src[p + 1] * wk; b += src[p + 2] * wk;
      }
      const q = (y * OUT + x) * 3;
      mid[q] = r; mid[q + 1] = gg; mid[q + 2] = b;
    }
  }
  for (let y = 0; y < OUT; y++) {
    for (let x = 0; x < OUT; x++) {
      let r = 0, gg = 0, b = 0;
      for (let k = 0; k < 4; k++) {
        const wk = wtsY[y * 4 + k], q = ((tapY[y] + k) * OUT + x) * 3;
        r += mid[q] * wk; gg += mid[q + 1] * wk; b += mid[q + 2] * wk;
      }
      // lift and warm toward the pale sandy ground seen between Chennai buildings; keep green where green
      const green = Math.min(1, Math.max(0, (gg - Math.max(r, b)) / 14));
      const m = 0.42 * (1 - 0.7 * green);
      const o = (y * OUT + x) * 4;
      od[o] = r + (PLAIN[0] - r) * m;
      od[o + 1] = gg + (PLAIN[1] - gg) * m + green * 6;
      od[o + 2] = b + (PLAIN[2] - b) * m;
      od[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  return cv;
}

interface Road { cls: number; w: number; flags: number; start: number; n: number }
const ROAD_FILL = ["#77787e", "#7d7d82", "#848488", "#8d8c8e", "#d8cbac", "#dbcfb3", "#dcd0b4", "#8f857a", "#6c6e73", "#96979a"];
const ROAD_CASING = ["#d6d0c2", "#d6d0c2", "#d2ccbe", "#d0c9ba", "#b9ab8d", null, null, null, "#b5b3ac", "#bcbab3"];
/** Lower first. */
const ROAD_ORDER = [6, 5, 4, 9, 8, 7, 3, 2, 1, 0];
/** [base glow, lamp brightness, lamp spacing m] */
const LAMPS: ([number, number, number] | null)[] = [
  [120, 255, 28], [105, 250, 28], [88, 240, 30], [72, 225, 32], [26, 170, 36], [12, 110, 40], null, null, [30, 220, 50], [10, 110, 40],
];

export function paintTile(
  s: Sections, ix: number, iz: number, tex: number, maskSize: number,
  sat: CanvasImageSource | null, satInfo: SatInfo | null, make: MakeCanvas,
): { ground: AnyCanvas; mask: AnyCanvas } {
  const ground = make(tex, tex), mask = make(maskSize, maskSize);
  const g = ctx2d(ground), m = ctx2d(mask);
  const k = tex / 1000, mk = maskSize / 1000;

  const patch = satPatch(sat, satInfo, ix, iz, make);
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(patch, -5 * k, -5 * k, 1010 * k, 1010 * k);
  m.fillStyle = "#000";
  m.fillRect(0, 0, maskSize, maskSize);

  g.scale(k, k);
  m.scale(mk, mk);

  // ---------------- areas ----------------
  const aType = s.get(30, Uint8Array), aRings = s.get(31, Uint8Array), aLen = s.get(32, Uint16Array), aPts = s.get(33, Int16Array);
  const polys: { type: number; path: Path2D }[] = [];
  let r = 0, p = 0;
  for (let a = 0; a < aType.length; a++) {
    const path = new Path2D();
    for (let q = 0; q < aRings[a]; q++, r++) {
      for (let i = 0; i < aLen[r]; i++, p += 2) {
        if (i) path.lineTo(aPts[p] * 0.05, aPts[p + 1] * 0.05);
        else path.moveTo(aPts[p] * 0.05, aPts[p + 1] * 0.05);
      }
      path.closePath();
    }
    polys.push({ type: aType[a], path });
  }
  const STYLE: Record<number, [string, number]> = {
    14: ["#bdc07c", 0.6], 13: ["#adba84", 0.7], 8: ["#c7c0b6", 0.5], 9: ["#b3a797", 0.65], 11: ["#d3cab8", 0.7], 10: ["#bebcb6", 0.95],
    3: ["#93b562", 0.82], 4: ["#769a54", 0.85], 6: ["#93a878", 0.8], 7: ["#adc473", 0.95], 5: ["#f6e4b4", 0.97],
    2: ["#4f8f93", 1], 12: ["#58bdd0", 1], 1: ["#2f7f8e", 1],
  };
  for (const t of [14, 13, 8, 9, 11, 10, 3, 4, 6, 7, 5, 2, 12, 1]) {
    for (const poly of polys) {
      if (poly.type !== t) continue;
      const [col, alpha] = STYLE[t];
      if (t === 1 || t === 2 || t === 6) {
        // soft bank: wet sand by the sea, mud and grass inland
        g.strokeStyle = t === 1 ? "rgba(196,176,134,0.85)" : "rgba(122,138,92,0.7)";
        g.lineWidth = t === 1 ? 26 : 7;
        g.stroke(poly.path);
      }
      g.globalAlpha = alpha;
      g.fillStyle = col;
      g.fill(poly.path, "evenodd");
      g.globalAlpha = 1;
      if (t === 7) {
        g.strokeStyle = "rgba(255,255,255,0.7)";
        g.lineWidth = 0.6;
        g.stroke(poly.path);
      }
      if (t === 1) { m.fillStyle = "#f0f"; m.fill(poly.path, "evenodd"); }
      else if (t === 2 || t === 12) { m.fillStyle = "#f00"; m.fill(poly.path, "evenodd"); }
    }
  }
  // speckle of low canopy inside woods and parks
  for (const poly of polys) {
    if (poly.type !== 3 && poly.type !== 4) continue;
    g.save();
    g.clip(poly.path, "evenodd");
    const n = poly.type === 4 ? 2600 : 700;
    for (let i = 0; i < n; i++) {
      const x = ((Math.imul(i + 1, 0x9e3779b1) >>> 0) / 4294967296) * 1000;
      const z = ((Math.imul(i + 7, 0x85ebca6b) >>> 0) / 4294967296) * 1000;
      g.fillStyle = i & 1 ? "rgba(70,104,48,0.35)" : "rgba(160,186,100,0.3)";
      g.beginPath();
      g.arc(x, z, 1.6 + (i % 5) * 0.5, 0, 6.3);
      g.fill();
    }
    g.restore();
  }

  // the life of the beach: stalls, umbrellas and fishing boats scattered on open sand
  const hues = ["#c8503c", "#2f6fb0", "#f0c040", "#f4f1e6", "#3f8f6a", "#7a5a44"];
  for (const poly of polys) {
    if (poly.type !== 5) continue;
    g.save();
    g.clip(poly.path, "evenodd");
    let n = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ 0x5bd1e995;
    const rnd = () => ((n = (Math.imul(n, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
    for (let c = 0; c < 42; c++) {
      const cx = rnd() * 1000, cz = rnd() * 1000, count = 3 + rnd() * 14, boats = rnd() < 0.25;
      for (let i = 0; i < count; i++) {
        const x = cx + (rnd() - 0.5) * 34, z = cz + (rnd() - 0.5) * 60;
        g.save();
        g.translate(x, z);
        g.rotate(boats ? 0.25 + rnd() * 0.3 : rnd() * 0.4);
        g.fillStyle = "rgba(110,86,52,0.28)";
        g.fillRect(-1, -0.4, boats ? 9 : 3.6, boats ? 2.6 : 3);
        g.fillStyle = hues[(rnd() * hues.length) | 0];
        if (boats) {
          g.beginPath();
          g.ellipse(0, 0, 4.2, 1.2, 0, 0, 6.3);
          g.fill();
        } else g.fillRect(-1.4, -1.4, 2.8, 2.8);
        g.restore();
      }
    }
    g.restore();
  }

  // ---------------- roads ----------------
  const cls = s.get(20, Uint8Array), wid = s.get(21, Uint8Array), flg = s.get(22, Uint8Array), cnt = s.get(23, Uint16Array), rp = s.get(24, Int16Array);
  const byClass: Road[][] = Array.from({ length: 10 }, () => []);
  let start = 0;
  for (let i = 0; i < cls.length; i++) {
    const road = { cls: cls[i], w: wid[i] * 0.25 || 4, flags: flg[i], start, n: cnt[i] };
    start += cnt[i] * 2;
    if (!(road.flags & 2) && road.cls < 10) byClass[road.cls].push(road);
  }
  const trace = (c: Ctx, rd: Road) => {
    c.beginPath();
    for (let i = 0; i < rd.n; i++) {
      const x = rp[rd.start + i * 2] * 0.05, z = rp[rd.start + i * 2 + 1] * 0.05;
      if (i) c.lineTo(x, z);
      else c.moveTo(x, z);
    }
  };
  const minW = 1.1 / k;
  g.lineJoin = m.lineJoin = "round";
  g.lineCap = "round";
  // casings: pavements and verges
  for (const c of ROAD_ORDER) {
    const col = ROAD_CASING[c];
    if (!col) continue;
    g.strokeStyle = col;
    for (const rd of byClass[c]) {
      g.lineWidth = rd.w + (c <= 3 ? 4.5 : c >= 8 ? 8 : 2);
      trace(g, rd);
      g.stroke();
    }
  }
  for (const c of ROAD_ORDER) {
    g.strokeStyle = ROAD_FILL[c];
    for (const rd of byClass[c]) {
      g.lineWidth = Math.max(minW, c === 7 ? Math.max(rd.w, 4) : rd.w);
      g.lineCap = c === 7 ? "butt" : "round";
      trace(g, rd);
      g.stroke();
    }
  }
  g.lineCap = "butt";
  // lane marks and median
  if (tex >= 1024) {
    for (let c = 0; c <= 2; c++) {
      for (const rd of byClass[c]) {
        trace(g, rd);
        if (c === 0 && rd.w >= 9) {
          g.strokeStyle = "#e9c85a";
          g.lineWidth = Math.max(0.9, minW);
          g.stroke();
          g.strokeStyle = ROAD_FILL[c];
          g.lineWidth = 0.3;
          g.stroke();
        }
        g.strokeStyle = "rgba(244,241,230,0.85)";
        g.setLineDash([5, 7]);
        g.lineWidth = Math.max(0.3, 0.7 / k);
        if (c === 0 && rd.w >= 9) {
          // dashed lanes on both halves
          for (const off of [-rd.w / 4, rd.w / 4]) {
            g.beginPath();
            for (let i = 0; i + 1 < rd.n; i++) {
              const j = rd.start + i * 2;
              const ax = rp[j] * 0.05, az = rp[j + 1] * 0.05, bx = rp[j + 2] * 0.05, bz = rp[j + 3] * 0.05;
              const l = Math.hypot(bx - ax, bz - az) || 1, ox = (-(bz - az) / l) * off, oz = ((bx - ax) / l) * off;
              g.moveTo(ax + ox, az + oz);
              g.lineTo(bx + ox, bz + oz);
            }
            g.stroke();
          }
        } else g.stroke();
        g.setLineDash([]);
      }
    }
  }
  // rails and runway markings
  for (const rd of byClass[7]) {
    const w = Math.max(rd.w, 4);
    trace(g, rd);
    if (tex >= 1024) {
      g.strokeStyle = "#6e645a";
      g.lineWidth = w * 0.65;
      g.setLineDash([0.6, 1.4]);
      g.stroke();
      g.setLineDash([]);
    }
    g.strokeStyle = "#57504a";
    g.lineWidth = Math.max(minW, 2);
    g.stroke();
    g.strokeStyle = ROAD_FILL[7];
    g.lineWidth = tex >= 1024 ? 1.3 : 0;
    if (tex >= 1024) g.stroke();
  }
  for (const rd of byClass[8]) {
    trace(g, rd);
    g.strokeStyle = "#e8e6de";
    g.lineWidth = 1.2;
    g.setLineDash([30, 24]);
    g.stroke();
    g.setLineDash([]);
  }
  for (const rd of byClass[9]) {
    trace(g, rd);
    g.strokeStyle = "#d9b84a";
    g.lineWidth = 0.5;
    g.stroke();
  }

  // ---------------- mask: roads cut water, lamps glow at night ----------------
  m.lineCap = "round";
  for (const c of ROAD_ORDER) {
    const lamp = LAMPS[c];
    for (const rd of byClass[c]) {
      trace(m, rd);
      m.setLineDash([]);
      m.strokeStyle = `rgb(0,${lamp ? lamp[0] : 0},0)`;
      m.lineWidth = Math.max(1 / mk, rd.w + (lamp ? 3 : 0));
      m.stroke();
    }
  }
  m.globalCompositeOperation = "lighter";
  for (const c of ROAD_ORDER) {
    const lamp = LAMPS[c];
    if (!lamp) continue;
    m.strokeStyle = `rgb(0,${lamp[1]},0)`;
    for (const rd of byClass[c]) {
      trace(m, rd);
      m.setLineDash([0.1, lamp[2]]);
      m.lineWidth = Math.max(1.5 / mk, c <= 2 ? 6.5 : 4);
      m.stroke();
    }
  }
  m.setLineDash([]);
  // high-mast lights along the beach, on a world grid so neighbouring tiles agree
  for (const poly of polys) {
    if (poly.type !== 5) continue;
    m.save();
    m.clip(poly.path, "evenodd");
    for (let x = 45; x < 1000; x += 90) {
      for (let z = 45; z < 1000; z += 90) {
        const glow = m.createRadialGradient(x, z, 0, x, z, 40);
        glow.addColorStop(0, "rgb(0,48,0)");
        glow.addColorStop(1, "rgb(0,0,0)");
        m.fillStyle = glow;
        m.fillRect(x - 40, z - 40, 80, 80);
      }
    }
    m.restore();
  }
  m.globalCompositeOperation = "source-over";
  return { ground, mask };
}

/** Ocean = whatever is connected to the eastern edge of the wide satellite image with the same colour. */
export function oceanMask(img: CanvasImageSource, make: MakeCanvas, size = 1100): Uint8Array {
  const cv = make(size, size);
  const g = ctx2d(cv, true);
  g.drawImage(img, 0, 0, size, size);
  const d = g.getImageData(0, 0, size, size).data;
  const out = new Uint8Array(size * size);
  const x0 = size - 3, seedP = ((size >> 1) * size + x0) * 4;
  const ref = [d[seedP], d[seedP + 1], d[seedP + 2]];
  if (ref[2] <= ref[0]) return out; // eastern edge is not water
  const near = (i: number) => Math.abs(d[i * 4] - ref[0]) + Math.abs(d[i * 4 + 1] - ref[1]) + Math.abs(d[i * 4 + 2] - ref[2]) < 30;
  const stack: number[] = [];
  const push = (i: number) => { if (!out[i] && near(i)) { out[i] = 255; stack.push(i); } };
  for (let y = 0; y < size; y++) push(y * size + x0);
  while (stack.length) {
    const i = stack.pop()!, x = i % size;
    if (x > 0) push(i - 1);
    if (x < size - 1) push(i + 1);
    if (i >= size) push(i - size);
    if (i < size * (size - 1)) push(i + size);
  }
  return out;
}
