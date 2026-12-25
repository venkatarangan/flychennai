/** Paints a tile's ground colour texture and its R water / G road light / B ocean mask. Runs in the worker (or, as a fallback, on the main thread). */
import { Sections } from "./decode";

import { groundPlots, mottle, seeded, treeShade } from "./ground";
import { PLAIN, type AnyCanvas, type Ctx, type MakeCanvas, type SatPixels } from "./satellite";

export type { AnyCanvas, MakeCanvas } from "./satellite";

const ctx2d = (c: AnyCanvas, read = false) => c.getContext("2d", read ? { willReadFrequently: true } : undefined) as Ctx;

/**
 * Satellite crop, upsampled to 2.5 m and warmed a little: a cubic B-spline softens the 10 m pixels of sat-core,
 * a Mitchell filter keeps the edges of the 5 m chunks. Sampled by world position, so neighbouring tiles agree
 * exactly at their shared edge. The same colour treatment is repeated for far land in materials.ts.
 */
function satPatch(sat: SatPixels | null, ix: number, iz: number, every: number, make: MakeCanvas, photo: boolean): AnyCanvas {
  const OUT = 404, STEP = 2.5; // 400 px per tile + 2 px bleed
  const cv = make(OUT, OUT);
  const g = ctx2d(cv);
  if (!sat) {
    g.fillStyle = `rgb(${PLAIN.join(",")})`;
    g.fillRect(0, 0, OUT, OUT);
    return cv;
  }
  const { data: src, w: sw, mpp, fine } = sat;
  const out = g.createImageData(OUT, OUT);
  const od = out.data;

  const B = fine ? 1 / 3 : 1, C = fine ? 1 / 3 : 0;
  const kernel = (x: number) => (x < 1
    ? ((12 - 9 * B - 6 * C) * x * x * x + (-18 + 12 * B + 6 * C) * x * x + 6 - 2 * B) / 6
    : ((-B - 6 * C) * x * x * x + (6 * B + 30 * C) * x * x + (-12 * B - 48 * C) * x + 8 * B + 24 * C) / 6);
  const tap = new Int32Array(OUT), wts = new Float32Array(OUT * 4);
  const tapY = new Int32Array(OUT), wtsY = new Float32Array(OUT * 4);
  const fill = (off: number, t: Int32Array, wt: Float32Array) => {
    for (let o = 0; o < OUT; o++) {
      const s = off + ((o - 2 + 0.5) * STEP) / mpp - 0.5;
      const i = Math.floor(s), f = s - i;
      t[o] = i - 1;
      wt[o * 4] = kernel(1 + f);
      wt[o * 4 + 1] = kernel(f);
      wt[o * 4 + 2] = kernel(1 - f);
      wt[o * 4 + 3] = kernel(2 - f);
    }
  };
  fill((ix * 1000 - sat.x0) / mpp, tap, wts);
  fill((iz * 1000 - sat.z0) / mpp, tapY, wtsY);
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
  const lum = fine ? new Float32Array(OUT * OUT) : null;
  for (let y = 0; y < OUT; y++) {
    for (let x = 0; x < OUT; x++) {
      let r = 0, gg = 0, b = 0;
      for (let k = 0; k < 4; k++) {
        const wk = wtsY[y * 4 + k], q = ((tapY[y] + k) * OUT + x) * 3;
        r += mid[q] * wk; gg += mid[q + 1] * wk; b += mid[q + 2] * wk;
      }
      if (lum) lum[y * OUT + x] = 0.3 * r + 0.59 * gg + 0.11 * b;
      if (photo) {
        // the picture is dark and warm beside the painted roads: lift the shadows, and tone the colour down where nothing grows
        const l = 0.3 * r + 0.59 * gg + 0.11 * b, grow = Math.min(1, Math.max(0, (gg - Math.max(r, b)) / 14));
        const lift = 26 * (1 - l / 255) ** 2, keep = 0.72 + 0.28 * grow;
        r = l + (r - l) * keep + lift; gg = l + (gg - l) * keep + lift; b = l + (b - l) * keep + lift;
      }
      // lift and warm toward the pale sandy ground seen between Chennai buildings; keep green where green
      const green = Math.min(1, Math.max(0, (gg - Math.max(r, b)) / 14));
      const m = (photo ? 0.16 : 0.58) * (1 - 0.75 * green);
      const o = (y * OUT + x) * 4;
      od[o] = r + (PLAIN[0] - r) * m;
      od[o + 1] = gg + (PLAIN[1] - gg) * m + green * 6;
      od[o + 2] = b + (PLAIN[2] - b) * m;
      od[o + 3] = 255;
    }
  }
  if (lum) {
    // the blend above also flattens the fine detail that was just paid for: give its local contrast back
    const R = 2, row = new Float32Array(OUT * OUT);
    const box = (from: Float32Array, to: Float32Array, step: number, line: number) => {
      for (let j = 0; j < OUT; j++) {
        for (let i = 0; i < OUT; i++) {
          let sum = 0;
          for (let k = -R; k <= R; k++) sum += from[j * line + Math.min(OUT - 1, Math.max(0, i + k)) * step];
          to[j * line + i * step] = sum / (2 * R + 1);
        }
      }
    };
    const low = new Float32Array(OUT * OUT);
    box(lum, row, 1, OUT);
    box(row, low, OUT, 1);
    for (let i = 0; i < OUT * OUT; i++) {
      const d = (lum[i] - low[i]) * (photo ? 0.45 : 0.9);
      od[i * 4] += d; od[i * 4 + 1] += d; od[i * 4 + 2] += d;
    }
  }
  g.putImageData(out, 0, 0);
  if (photo) return cv;
  // open-ground drifts, worked out at 5 m (10 m for the small far textures) and laid over
  const HALF = Math.ceil((OUT - 1) / every) + 1;
  const layer = make(HALF, HALF);
  const lg = ctx2d(layer), li = lg.createImageData(HALF, HALF);
  mottle(li.data, HALF, od, OUT, every, ix * 1000 + (0.5 - 2) * STEP, iz * 1000 + (0.5 - 2) * STEP, STEP * every);
  lg.putImageData(li, 0, 0);
  g.drawImage(layer, 0.5 - every / 2, 0.5 - every / 2, HALF * every, HALF * every); // layer pixel i is centred on patch pixel i * every
  return cv;
}

interface Road { cls: number; w: number; flags: number; start: number; n: number }
const ROAD_FILL = ["#6e6f75", "#737479", "#77787c", "#7c7c7f", "#858486", "#8e8c8b", "rgba(176,164,142,0.55)", "#8f857a", "#6c6e73", "#96979a"];
const ROAD_CASING = ["#d6d2c8", "#d6d2c8", "#d3cfc5", "#d0ccc2", "#c9c3b5", "#c6c0b2", null, null, "#b5b3ac", "#bcbab3"];
/** Lower first. */
const ROAD_ORDER = [6, 5, 4, 9, 8, 7, 3, 2, 1, 0];
/** Sodium street lamps: [spacing m, brightness, pool radius m]. */
const LAMPS: ([number, number, number] | null)[] = [
  [27, 240, 8], [28, 230, 7.5], [30, 205, 7], [31, 175, 6.5], [33, 110, 5], [35, 65, 4], null, null, [32, 120, 4], null,
];

export function paintTile(
  s: Sections, ix: number, iz: number, tex: number, maskSize: number,
  sat: SatPixels | null, make: MakeCanvas, photo = false,
): { ground: AnyCanvas; mask: AnyCanvas } {
  const ground = make(tex, tex), mask = make(maskSize, maskSize);
  const g = ctx2d(ground), m = ctx2d(mask);
  const k = tex / 1000, mk = maskSize / 1000;

  const patch = satPatch(sat, ix, iz, tex >= 1024 ? 2 : 4, make, photo);
  g.imageSmoothingEnabled = true;
  // the patch is already smooth: bilinear is enough, and several times cheaper to rasterise than "high"
  g.imageSmoothingQuality = "low";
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
    14: ["#bdc07c", 0.6], 13: ["#adba84", 0.7], 8: ["#c7c0b6", 0.35], 9: ["#b3a797", 0.55], 11: ["#d3cab8", 0.7], 10: ["#bebcb6", 0.95],
    3: ["#93b562", 0.82], 4: ["#769a54", 0.85], 6: ["#93a878", 0.8], 7: ["#adc473", 0.95], 5: ["#eedcb0", 0.97],
    2: ["#4f8f93", 1], 12: ["#58bdd0", 1], 1: ["#2f7f8e", 1],
  };
  for (const t of [14, 13, 8, 9, 11, 10, 3, 4, 6, 7, 5, 2, 12, 1]) {
    for (const poly of polys) {
      if (poly.type !== t) continue;
      // the satellite look keeps only a wash of colour on land; water stays as it is, for its waves
      const [col, full] = STYLE[t], alpha = photo && t !== 1 && t !== 2 && t !== 12 ? full * (t === 5 ? 0.6 : 0.3) : full;
      if (t === 1 || t === 2 || t === 6) {
        // soft bank: wet sand by the sea, mud and grass inland
        g.strokeStyle = t === 1 ? "rgba(168,146,108,0.9)" : "rgba(122,138,92,0.7)";
        g.lineWidth = t === 1 ? 34 : 7;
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
      // speckle of low canopy inside woods and parks (before the sand, which covers any overlap)
      if (!photo && (t === 3 || t === 4)) {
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
      if (t === 1) { m.fillStyle = "#f0f"; m.fill(poly.path, "evenodd"); }
      else if (t === 2 || t === 12) { m.fillStyle = "#f00"; m.fill(poly.path, "evenodd"); }
    }
  }
  // the worked sand: broad tone patches, tyre tracks along the shore and trails of footprints
  for (const poly of polys) {
    if (poly.type !== 5) continue;
    g.save();
    g.clip(poly.path, "evenodd");
    const rnd = seeded(ix, iz, 0x5bd1e995);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * 1000, z = rnd() * 1000, r = 14 + rnd() * 45;
      const tone = rnd() < 0.55 ? "150,122,82" : "255,246,218";
      const grad = g.createRadialGradient(x, z, 0, x, z, r);
      grad.addColorStop(0, `rgba(${tone},${0.1 + rnd() * 0.14})`);
      grad.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = grad;
      g.fillRect(x - r, z - r, r * 2, r * 2);
    }
    g.lineCap = "butt";
    for (let i = 0; i < 26; i++) {
      let x = rnd() * 1000, z = rnd() * 1000;
      const foot = i > 11;
      // the Marina runs a little east of north
      let a = foot ? rnd() * 6.3 : -1.33 + (rnd() - 0.5) * 0.25;
      const pts: [number, number, number][] = [];
      for (let k = 0; k < (foot ? 7 : 14); k++) {
        pts.push([x, z, a]);
        x += Math.cos(a) * 30;
        z += Math.sin(a) * 30;
        a += (rnd() - 0.5) * (foot ? 0.7 : 0.16);
      }
      g.strokeStyle = foot ? "rgba(130,102,66,0.45)" : "rgba(130,102,66,0.4)";
      g.lineWidth = Math.max(foot ? 1.4 : 1, 0.8 / k);
      g.setLineDash(foot ? [0.9, 1.3] : []);
      for (const side of foot ? [0] : [-1.1, 1.1]) {
        g.beginPath();
        for (const [px, pz, h] of pts) g.lineTo(px - Math.sin(h) * side, pz + Math.cos(h) * side);
        g.stroke();
      }
      g.setLineDash([]);
    }
    g.restore();
  }

  if (!photo) groundPlots(g, s, ix, iz, sat, tex);
  treeShade(g, s, make);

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
      g.lineWidth = rd.w + (c <= 3 ? 4.5 : c >= 8 ? 8 : c === 4 ? 2.6 : 1.8);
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
  if (tex >= 2048) {
    // patched and dusty asphalt
    for (let c = 0; c <= 4; c++) {
      for (const rd of byClass[c]) {
        trace(g, rd);
        g.setLineDash([6, 23, 2.5, 41, 11, 67]);
        g.lineDashOffset = (rd.start * 13) % 150;
        g.strokeStyle = rd.start % 4 < 2 ? "rgba(46,46,52,0.22)" : "rgba(188,178,160,0.2)";
        g.lineWidth = rd.w * 0.45;
        g.stroke();
      }
    }
    g.setLineDash([]);
    g.lineDashOffset = 0;
    parked(g, byClass[4], rp, ix, iz);
  }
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

  // ---------------- mask: roads cut water; lamps and traffic glow at night ----------------
  m.lineCap = "round";
  for (const c of ROAD_ORDER) {
    const lamp = LAMPS[c];
    // unlit ways only clear the water under them, leaving other channels alone
    m.globalCompositeOperation = lamp ? "source-over" : "multiply";
    m.strokeStyle = lamp ? `rgb(0,${c <= 3 ? 9 : 0},0)` : "rgb(0,255,255)";
    for (const rd of byClass[c]) {
      trace(m, rd);
      m.lineWidth = Math.max(1 / mk, rd.w + (lamp ? 3 : 0));
      m.stroke();
    }
  }
  m.globalCompositeOperation = "lighter";
  for (const c of ROAD_ORDER) {
    const lamp = LAMPS[c];
    if (!lamp) continue;
    const [spacing, peak, radius] = lamp;
    for (const rd of byClass[c]) {
      trace(m, rd);
      m.setLineDash([0.1, spacing]);
      // wide dim skirt under a brighter heart
      for (const [r, a] of [[1, 0.2], [0.72, 0.3], [0.4, 0.5]]) {
        m.strokeStyle = `rgb(0,${Math.round(peak * a)},0)`;
        m.lineWidth = Math.max(1.6 / mk, radius * 2 * r);
        m.stroke();
      }
    }
  }
  // head lamps (one way) and tail lamps (the other), in the low range of the ocean channel
  m.lineCap = "butt";
  for (let c = 0; c <= 3; c++) {
    for (const rd of byClass[c]) {
      for (const [side, level] of [[1, 62], [-1, 31]]) {
        const off = side * Math.min(3.5, rd.w / 4 + 0.6);
        m.beginPath();
        for (let i = 0; i + 1 < rd.n; i++) {
          const j = rd.start + i * 2;
          const ax = rp[j] * 0.05, az = rp[j + 1] * 0.05, bx = rp[j + 2] * 0.05, bz = rp[j + 3] * 0.05;
          const l = Math.hypot(bx - ax, bz - az) || 1, ox = (-(bz - az) / l) * off, oz = ((bx - ax) / l) * off;
          m.moveTo(ax + ox, az + oz);
          m.lineTo(bx + ox, bz + oz);
        }
        m.setLineDash(c <= 1 ? [3.5, 19, 3.5, 41] : [3.5, 52, 3.5, 90]);
        m.lineDashOffset = (rd.start * 7 + side * 13) % 100;
        m.strokeStyle = `rgb(0,0,${level})`;
        m.lineWidth = Math.max(1.2 / mk, 2);
        m.stroke();
      }
    }
  }
  m.lineDashOffset = 0;
  m.setLineDash([]);
  m.globalCompositeOperation = "source-over";
  return { ground, mask };
}

/** Scooters, cars and carts left along the edges of residential streets. */
function parked(g: Ctx, roads: Road[], rp: Int16Array, ix: number, iz: number) {
  const rnd = seeded(ix, iz, 0x2b992ddf);
  const colours = ["#eceae4", "#8e3026", "#2a4a74", "#202226", "#caa62e", "#9aa0a6"];
  const paths = colours.map(() => new Path2D());
  for (const rd of roads) {
    for (let i = 0; i + 1 < rd.n; i++) {
      const j = rd.start + i * 2;
      const ax = rp[j] * 0.05, az = rp[j + 1] * 0.05, bx = rp[j + 2] * 0.05, bz = rp[j + 3] * 0.05;
      const l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l, uz = (bz - az) / l;
      for (let at = 5 + rnd() * 25; at < l - 4; at += 4 + rnd() * rnd() * 45) {
        const side = (rnd() < 0.5 ? -1 : 1) * (rd.w / 2 - 0.3);
        const x = ax + ux * at - uz * side, z = az + uz * at + ux * side;
        const car = rnd() < 0.35, hl = car ? 1.9 : 0.85, hw = car ? 0.8 : 0.35;
        const p = paths[(rnd() * colours.length) | 0];
        p.moveTo(x + ux * hl - uz * hw, z + uz * hl + ux * hw);
        p.lineTo(x + ux * hl + uz * hw, z + uz * hl - ux * hw);
        p.lineTo(x - ux * hl + uz * hw, z - uz * hl - ux * hw);
        p.lineTo(x - ux * hl - uz * hw, z - uz * hl + ux * hw);
        p.closePath();
      }
    }
  }
  paths.forEach((p, i) => { g.fillStyle = colours[i]; g.fill(p); });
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
  const near = (i: number) => Math.abs(d[i * 4] - ref[0]) + Math.abs(d[i * 4 + 1] - ref[1]) + Math.abs(d[i * 4 + 2] - ref[2]) < 30
    || d[i * 4 + 2] - d[i * 4] > 35; // paler, shallow water along the coast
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
