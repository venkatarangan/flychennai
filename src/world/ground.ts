/**
 * Painted ground detail between the roads: drifts of soil, straw and leaf, compound plots with paving and walls
 * around buildings, parked things, tree shade. Nothing sits on a grid, and tones follow the satellite picture.
 */
import { Sections } from "./decode";
import { satAt, type AnyCanvas, type Ctx, type MakeCanvas, type SatPixels } from "./satellite";

export const seeded = (ix: number, iz: number, salt: number) => {
  let n = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663) ^ salt;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
};

// ---------------- open ground ----------------
const NOISE = (() => {
  const t = new Float32Array(65536), rnd = seeded(3, 5, 0x6a09e667);
  for (let i = 0; i < t.length; i++) t[i] = rnd();
  return t;
})();
/** Smooth value noise, one cell per unit. It wraps every 256 cells, far enough apart not to be seen. */
const noise = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z);
  let u = x - i, v = z - j;
  u *= u * (3 - 2 * u);
  v *= v * (3 - 2 * v);
  const a = (j & 255) << 8, b = ((j + 1) & 255) << 8, c = i & 255, d = (i + 1) & 255;
  return (NOISE[a | c] * (1 - u) + NOISE[a | d] * u) * (1 - v) + (NOISE[b | c] * (1 - u) + NOISE[b | d] * u) * v;
};
const ramp = (x: number, lo: number, hi: number) => (x <= lo ? 0 : x >= hi ? 1 : (x - lo) / (hi - lo));

/**
 * Drifts of soil, straw, dust and leaf on the open ground: a see-through layer (RGBA, n x n) to draw over the
 * satellite patch. patch/width is the patch itself, for its greenness; pixel (i, j) of the layer lies over patch
 * pixel (every * i, every * j), and x0,z0 are the world metres of the first, step metres between neighbours. A function of
 * world position, so no seams; it goes on before areas, plots and roads, so those keep their own look.
 */
export function mottle(layer: Uint8ClampedArray, n: number, patch: Uint8ClampedArray, width: number, every: number, x0: number, z0: number, step: number) {
  for (let j = 0, o = 0; j < n; j++) {
    const z = z0 + j * step, row = Math.min(width - 1, j * every) * width;
    for (let i = 0; i < n; i++, o += 4) {
      const x = x0 + i * step;
      // two grids turned against each other and against the world, so no lattice shows
      const big = noise(x * 0.0361 + z * 0.0214, z * 0.0361 - x * 0.0214);
      const small = noise(x * 0.094 - z * 0.108 + 71, z * 0.094 + x * 0.108 + 19);
      const t = big * 0.55 + small * 0.45;
      const low = ramp(0.46 - t, 0, 0.24), high = ramp(t - 0.56, 0, 0.22), mid = ramp(small - big, 0.12, 0.45);
      if (low + high + mid === 0) continue;
      const p = (row + Math.min(width - 1, i * every)) * 4;
      const green = ramp(patch[p + 1] - Math.max(patch[p], patch[p + 2]), -3, 11);
      // bare: brown soil, pale dust, straw. Growing: dark leaf, bright grass, straw
      const soil = low * 0.4, pale = high * 0.34, straw = mid * 0.3;
      // the three laid over one another
      const ks = soil * (1 - pale) * (1 - straw), kp = pale * (1 - straw), alpha = ks + kp + straw;
      layer[o] = ((138 - 76 * green) * ks + (222 - 88 * green) * kp + 162 * straw) / alpha;
      layer[o + 1] = ((104 - 12 * green) * ks + (208 - 52 * green) * kp + 146 * straw) / alpha;
      layer[o + 2] = ((72 - 30 * green) * ks + (174 - 100 * green) * kp + 88 * straw) / alpha;
      layer[o + 3] = alpha * 255;
    }
  }
}

// ---------------- tree shade: ragged soft blobs, drawn once ----------------
let dapples: AnyCanvas[] | null = null;
function dappleSprites(make: MakeCanvas): AnyCanvas[] {
  if (dapples) return dapples;
  dapples = [];
  const rnd = seeded(11, 13, 77);
  for (let v = 0; v < 3; v++) {
    const c = make(32, 32), g = c.getContext("2d") as Ctx;
    for (let i = 0; i < 16; i++) {
      const a = rnd() * 6.283, d = rnd() * 10, r = 2.5 + rnd() * 4.5;
      const x = 16 + Math.cos(a) * d, y = 16 + Math.sin(a) * d;
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, "rgba(34,50,22,0.75)");
      grad.addColorStop(0.6, "rgba(34,50,22,0.45)");
      grad.addColorStop(1, "rgba(34,50,22,0)");
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    dapples.push(c);
  }
  return dapples;
}

const col = [0, 0, 0];
const greenAt = (sat: SatPixels | null, x: number, z: number, ox: number, oz: number) => {
  if (!sat) return 0;
  satAt(sat, ox + x, oz + z, col);
  return Math.min(1, Math.max(0, (col[1] - Math.max(col[0], col[2]) + 3) / 14));
};

/** paving seen between Chennai buildings: cement, pavers, red tile, bare earth, garden */
const PLOTS = ["rgba(214,207,192,0.62)", "rgba(128,122,114,0.45)", "rgba(172,112,86,0.40)", "rgba(150,118,84,0.48)", "rgba(92,116,58,0.45)"];
const PARKED = ["#e8e6e0", "#8a2e24", "#27466e", "#1d1f22", "#c9b23a", "#8e9296"];

/** Quads of one colour, filled a few at a time: one huge path of overlapping quads rasterises many times slower. */
function quads(g: Ctx, styles: string[], alpha = 1) {
  const paths = styles.map(() => new Path2D()), count = styles.map(() => 0);
  const flush = (i: number) => {
    g.globalAlpha = alpha;
    g.fillStyle = styles[i];
    g.fill(paths[i]);
    g.globalAlpha = 1;
    paths[i] = new Path2D();
    count[i] = 0;
  };
  return {
    /** the rectangle u,v (w by h) in a frame turned so that u runs along ux,uz */
    add(i: number, ux: number, uz: number, u: number, v: number, w: number, h: number) {
      const p = paths[i], x = u * ux - v * uz, z = u * uz + v * ux;
      p.moveTo(x, z);
      p.lineTo(x + w * ux, z + w * uz);
      p.lineTo(x + w * ux - h * uz, z + w * uz + h * ux);
      p.lineTo(x - h * uz, z + h * ux);
      p.closePath();
      if (++count[i] === 24) flush(i);
    },
    end() { count.forEach((c, i) => c && flush(i)); },
  };
}

/** Compound plots around buildings. Drawn over the areas, under the roads. */
export function groundPlots(g: Ctx, s: Sections, ix: number, iz: number, sat: SatPixels | null, tex: number) {
  const ring = s.get(10, Uint8Array), pts = s.get(14, Int16Array);
  const rnd = seeded(ix, iz, 0x51f15e);
  const ox = ix * 1000, oz = iz * 1000;
  const near = tex >= 1024, finest = tex >= 2048;
  // real 5 m detail underneath shows through more of the invented paving
  const plots = quads(g, PLOTS, sat?.fine ? 0.65 : 1);
  // wall top, wall shade, foot of the building, then parked things
  const trim = quads(g, ["rgba(232,226,212,0.9)", "rgba(72,62,52,0.45)", "rgba(62,58,52,0.17)", ...PARKED]);
  let p = 0;
  for (let b = 0; b < ring.length; b++) {
    const n = ring[b], from = p;
    p += n * 2;
    let longest = 0, ux = 1, uz = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const dx = pts[from + i * 2] - pts[from + j * 2], dz = pts[from + i * 2 + 1] - pts[from + j * 2 + 1];
      const l = dx * dx + dz * dz;
      if (l > longest) { longest = l; const m = Math.sqrt(l); ux = dx / m; uz = dz / m; }
    }
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = pts[from + i * 2] * 0.05, z = pts[from + i * 2 + 1] * 0.05;
      const u = x * ux + z * uz, v = z * ux - x * uz;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const area = (u1 - u0) * (v1 - v0);
    // far away only the larger plots can be told apart
    if (area < (near ? 30 : 180) || area > 3500) continue;
    const r1 = rnd(), r2 = rnd(), r3 = rnd();
    const a0 = u0 - 0.8 - r1 * r1 * 4.5, a1 = u1 + 0.8 + r2 * r2 * 4.5, b0 = v0 - 0.8 - r3 * r3 * 4, b1 = v1 + 0.8 + ((r1 + r3) % 1) * 3;
    const cu = (a0 + a1) / 2, cv = (b0 + b1) / 2;
    const green = greenAt(sat, cu * ux - cv * uz, cu * uz + cv * ux, ox, oz);
    const pick = rnd();
    const type = pick < green * 0.7 ? 4 : pick < 0.45 ? 0 : pick < 0.65 ? 1 : pick < 0.76 ? 2 : pick < 0.93 ? 3 : 4;
    plots.add(type, ux, uz, a0, b0, a1 - a0, b1 - b0);
    if (!finest) continue;
    // the dark foot of the building, then compound walls on two sides, lit on top and shaded beside
    trim.add(2, ux, uz, u0 - 1.1, v0 - 1.1, u1 - u0 + 2.2, v1 - v0 + 2.2);
    trim.add(0, ux, uz, a0, b0, a1 - a0, 0.55);
    trim.add(0, ux, uz, a0, b0, 0.55, b1 - b0);
    trim.add(1, ux, uz, a0, b0 + 0.55, a1 - a0, 0.7);
    trim.add(1, ux, uz, a0 + 0.55, b0 + 0.55, 0.7, b1 - b0 - 0.55);
    // things standing in the yard: scooters, a car, drums, washing
    if (rnd() < 0.45) {
      const side = rnd() < 0.5 ? b0 + 1.1 : v1 + 0.5, colour = 3 + ((rnd() * PARKED.length) | 0);
      let u = a0 + 1.2 + rnd() * Math.max(0, a1 - a0 - 6);
      for (let i = 1 + ((rnd() * 3) | 0); i > 0; i--, u += 1.3) trim.add(colour, ux, uz, u, side, 0.7, 1.7);
    }
  }
  plots.end();
  trim.end();
}

/** Soft dappled shade under every mapped tree. */
export function treeShade(g: Ctx, s: Sections, make: MakeCanvas) {
  const pos = s.get(40, Uint16Array), info = s.get(41, Uint8Array);
  const dapple = dappleSprites(make);
  g.globalAlpha = 0.62;
  for (let i = 0; i < pos.length >> 1; i++) {
    const x = pos[i * 2] * 0.05, z = pos[i * 2 + 1] * 0.05, h = Math.max(3, info[i * 2] * 0.1);
    const d = info[i * 2 + 1] === 1 ? h * 0.75 : h * 1.5;
    g.drawImage(dapple[i % 3], x - d / 2, z - d / 2, d, d);
  }
  g.globalAlpha = 1;
}
