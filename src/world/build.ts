/** Worker-side geometry: buildings, roof furniture, trees, elevated decks, obstacle grid. */
import earcut from "earcut";
import { Sections, sampleTerrain } from "./decode";
import { GRID_CELL, GRID_MARGIN, GRID_N, type TileGeo, type TreeData } from "./protocol";
import { satAt, type SatPixels } from "./satellite";

export const hash = (a: number, b = 0) => {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

class Instances {
  m: number[] = [];
  c: number[] = [];
  /** Column-major matrix: scale (sx,sy,sz), rotation about Y, translation. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, rot: number, r: number, g: number, b: number) {
    const co = Math.cos(rot), si = Math.sin(rot);
    this.m.push(co * sx, 0, -si * sx, 0, 0, sy, 0, 0, si * sz, 0, co * sz, 0, x, y, z, 1);
    this.c.push(r, g, b);
  }
  done(): TreeData {
    return { matrices: new Float32Array(this.m), colors: new Float32Array(this.c), count: this.c.length / 3 };
  }
}

const HUES = [[0.45, 0.09, 0.06], [0.05, 0.18, 0.42], [0.72, 0.5, 0.06], [0.78, 0.76, 0.7], [0.05, 0.28, 0.18]];

/** Fishing boats drawn up near the water and clusters of stalls further back, on beach sand. */
function beachLife(s: Sections, seed: number, terrain: Float32Array) {
  const boats = new Instances(), stalls = new Instances();
  const type = s.get(30, Uint8Array), rings = s.get(31, Uint8Array), len = s.get(32, Uint16Array), pts = s.get(33, Int16Array);
  const sand: number[][][] = [], shore: [number, number, number, number][] = [];
  let r = 0, p = 0;
  for (let a = 0; a < type.length; a++) {
    const poly: number[][] = [];
    for (let q = 0; q < rings[a]; q++, r++) {
      const ring: number[] = [];
      for (let i = 0; i < len[r]; i++, p += 2) ring.push(pts[p] * 0.05, pts[p + 1] * 0.05);
      poly.push(ring);
    }
    if (type[a] === 5) sand.push(poly);
    if (type[a] !== 1) continue;
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ax = ring[j], az = ring[j + 1], bx = ring[i], bz = ring[i + 1];
        // edges along the clipping frame are not coastline
        if ([ax, bx].every((v) => v < -20 || v > 1020) || [az, bz].every((v) => v < -20 || v > 1020)) continue;
        shore.push([ax, az, bx, bz]);
      }
    }
  }
  if (!sand.length || !shore.length) return { boats, stalls };
  const onSand = (x: number, z: number) => sand.some((poly) => {
    let inside = false;
    for (const ring of poly) {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        if (ring[i + 1] > z !== ring[j + 1] > z && x < ((ring[j] - ring[i]) * (z - ring[i + 1])) / (ring[j + 1] - ring[i + 1]) + ring[i]) inside = !inside;
      }
    }
    return inside;
  });
  /** distance to the water and the direction of that stretch of shore */
  const water = (x: number, z: number) => {
    let d = Infinity, dir = 0;
    for (const [ax, az, bx, bz] of shore) {
      const vx = bx - ax, vz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      const q = Math.hypot(x - ax - vx * t, z - az - vz * t);
      if (q < d) { d = q; dir = Math.atan2(vx, vz); }
    }
    return { d, dir };
  };
  let n = 0;
  const rnd = () => hash(++n, seed + 911);
  const place = (cx: number, cz: number, sx: number, sz: number, count: number, boat: boolean) => {
    for (let i = 0; i < count; i++) {
      const x = cx + (rnd() - 0.5) * sx, z = cz + (rnd() - 0.5) * sz;
      if (x < 0 || x >= 1000 || z < 0 || z >= 1000 || !onSand(x, z)) continue;
      const w = water(x, z);
      if (boat ? w.d < 9 || w.d > 60 : w.d < 70) continue;
      const c = HUES[(rnd() * HUES.length) | 0], y = sampleTerrain(terrain, x, z);
      // boats lie bow to the sea
      if (boat) {
        const l = 7 + rnd() * 2.5;
        boats.add(x, Math.max(0, y), z, l, l, l, w.dir + Math.PI / 2 + (rnd() - 0.5) * 0.4, c[0], c[1], c[2]);
      } else {
        const k = 0.8 + rnd() * 0.5;
        stalls.add(x, y, z, k, k, k, w.dir + (rnd() - 0.5) * 0.3, c[0], c[1], c[2]);
      }
    }
  };
  // cluster centres are tried all over the tile; most miss the sand
  for (let i = 0; i < 700 && boats.c.length < 90; i++) {
    const x = rnd() * 1000, z = rnd() * 1000;
    if (onSand(x, z) && water(x, z).d < 55) place(x, z, 26, 40, 5, true);
  }
  for (let i = 0; i < 260 && stalls.c.length < 180; i++) {
    const x = rnd() * 1000, z = rnd() * 1000;
    if (onSand(x, z) && water(x, z).d > 90) place(x, z, 30, 50, 9, false);
  }
  return { boats, stalls };
}

/** Is (x,z) beside a motorway, primary, secondary or tertiary road? Such buildings get shopfronts. */
function mainRoadTest(s: Sections) {
  const cls = s.get(20, Uint8Array), wid = s.get(21, Uint8Array), flg = s.get(22, Uint8Array), cnt = s.get(23, Uint16Array), rp = s.get(24, Int16Array);
  const CELL = 50, cells = new Map<number, number[]>(), segs: number[] = [];
  let at = 0;
  for (let r = 0; r < cls.length; r++) {
    const from = at;
    at += cnt[r] * 2;
    if (cls[r] < 1 || cls[r] > 3 || flg[r] & 3) continue; // not motorways, bridges or tunnels
    const reach = (wid[r] * 0.25) / 2 + 11;
    for (let i = from; i + 2 < at; i += 2) {
      const ax = rp[i] * 0.05, az = rp[i + 1] * 0.05, bx = rp[i + 2] * 0.05, bz = rp[i + 3] * 0.05;
      const k = segs.length;
      segs.push(ax, az, bx, bz, reach);
      for (let cx = Math.floor((Math.min(ax, bx) - reach) / CELL); cx <= Math.floor((Math.max(ax, bx) + reach) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(az, bz) - reach) / CELL); cz <= Math.floor((Math.max(az, bz) + reach) / CELL); cz++) {
          const key = cx * 1000 + cz;
          let list = cells.get(key);
          if (!list) cells.set(key, (list = []));
          list.push(k);
        }
      }
    }
  }
  return (x: number, z: number) => {
    for (const k of cells.get(Math.floor(x / CELL) * 1000 + Math.floor(z / CELL)) ?? []) {
      const ax = segs[k], az = segs[k + 1], vx = segs[k + 2] - ax, vz = segs[k + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1)));
      if (Math.hypot(x - ax - vx * t, z - az - vz * t) < segs[k + 4]) return true;
    }
    return false;
  };
}

/**
 * Roof colour from the satellite picture, packed into 16 bits: red 5, green 5, blue 4, weight 2. 0 = none.
 * Large roofs are trusted more; a small one is mostly its surroundings. Colour and brightness are clamped so
 * nothing turns muddy, black or neon, and green (a tree over the roof) is mostly ignored.
 */
function roofTint(sat: SatPixels, ox: number, oz: number, flat: number[], area: number): number {
  const c = flat.length >> 1;
  let cx = 0, cz = 0;
  for (let i = 0; i < c; i++) { cx += flat[i * 2]; cz += flat[i * 2 + 1]; }
  cx = (cx / c) * 0.05; cz = (cz / c) * 0.05;
  let r = 0, g = 0, b = 0, n = 0;
  const take = (x: number, z: number) => {
    satAt(sat, ox + x, oz + z, _rgb);
    r += _rgb[0]; g += _rgb[1]; b += _rgb[2]; n++;
  };
  take(cx, cz);
  if (area > 250) {
    const step = Math.max(1, c >> 2);
    for (let i = 0; i < c; i += step) take((cx + flat[i * 2] * 0.05) / 2, (cz + flat[i * 2 + 1] * 0.05) / 2);
  }
  r /= n * 255; g /= n * 255; b /= n * 255;
  let level = area < 90 ? 0 : area < 250 ? 1 : area < 900 ? 2 : 3;
  if (g - Math.max(r, b) > 0.012) { level = 0; g = Math.max(r, b); }
  const lum = 0.3 * r + 0.59 * g + 0.11 * b;
  // the graded picture is warm everywhere; take out what the whole city shares and keep what differs
  const cr = r - lum - CITY[0], cb = b - lum - CITY[2];
  // real roofs are grey, blue, ochre or red, never pink: green is not allowed to be the weakest
  const cg = Math.max(g - lum - CITY[1], Math.min(cr, cb));
  const chroma = Math.min(1.2, 0.15 / (Math.max(Math.abs(cr), Math.abs(cg), Math.abs(cb)) || 1));
  const light = Math.min(0.87, Math.max(0.53, 0.69 + (lum - 0.48) * 0.95));
  const q = (v: number, max: number) => Math.round(Math.min(1, Math.max(0, light + v * chroma)) * max);
  return (q(cr, 31) << 11) | (q(cg, 31) << 6) | (q(cb, 15) << 2) | level;
}
/** median colour of built land in sat-core, less its brightness */
const CITY = [0.07, -0.015, -0.11];
const _rgb = [0, 0, 0];

export function buildGeometry(s: Sections, ix: number, iz: number, sat: SatPixels | null = null): TileGeo {
  const onMain = mainRoadTest(s);
  const seed0 = Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663);

  const tRaw = s.get(1, Int16Array);
  const terrain = new Float32Array(33 * 33);
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < terrain.length; i++) {
    const h = (tRaw[i] ?? 0) * 0.1;
    terrain[i] = h;
    if (h < minY) minY = h;
    if (h > maxY) maxY = h;
  }

  const grid = new Int16Array(GRID_N * GRID_N).fill(-32768);
  const mark = (x: number, z: number, top: number) => {
    const i = Math.floor((x + GRID_MARGIN) / GRID_CELL), j = Math.floor((z + GRID_MARGIN) / GRID_CELL);
    if (i < 0 || j < 0 || i >= GRID_N || j >= GRID_N) return;
    const k = j * GRID_N + i;
    if (top > grid[k]) grid[k] = top;
  };

  // ---------------- buildings ----------------
  const ring = s.get(10, Uint8Array), hgt = s.get(11, Uint16Array), base = s.get(12, Int16Array);
  const kind = s.get(13, Uint8Array), pts = s.get(14, Int16Array);
  const n = ring.length;
  let corners = 0;
  for (let b = 0; b < n; b++) corners += ring[b];

  // per corner: wall base and top (shared with the roof), then 3 vertices for the near-only parapet
  const bVerts = new Int16Array(corners * 5 * 4);
  const bInfo = new Uint8Array(corners * 5 * 4);
  const bIndex = new Uint32Array(corners * 9);
  const pIndex = new Uint32Array(corners * 18);
  let v = 0, ii = 0, pi = 0, p = 0;
  const half = Math.ceil(n * 0.5), fifth = Math.ceil(n * 0.22);
  let lodHalf = 0, lodFifth = 0;
  const tanks = new Instances(), rooms = new Instances();
  const flat: number[] = [];

  for (let b = 0; b < n; b++) {
    const c = ring[b], H = hgt[b], k = kind[b] || 0;
    const baseQ = base[b] * 2, hq = Math.min(30000, H * 2);
    const parapet = k !== 6 && k !== 3 && H > 35;
    const sd = (hash(seed0, b) * 256) | 0;
    const top = base[b] + H;
    flat.length = 0;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < c; i++) {
      const x = pts[p + i * 2], z = pts[p + i * 2 + 1];
      flat.push(x, z);
      const mx = x * 0.05, mz = z * 0.05;
      mark(mx, mz, top);
      if (mx < minX) minX = mx;
      if (mx > maxX) maxX = mx;
      if (mz < minZ) minZ = mz;
      if (mz > maxZ) maxZ = mz;
    }
    p += c * 2;

    let area2 = 0;
    for (let i = 0, j = c - 1; i < c; j = i++) area2 += flat[j * 2] * flat[i * 2 + 1] - flat[i * 2] * flat[j * 2 + 1];
    let main = 0;
    for (let i = 0; i < c && !main; i++) if (onMain(flat[i * 2] * 0.05, flat[i * 2 + 1] * 0.05)) main = 32;
    const tint = sat ? roofTint(sat, ix * 1000, iz * 1000, flat, Math.abs(area2) / 800) : 0;
    const cw = area2 >= 0; // clockwise seen from above (x east, z south), as documented
    // large (over 1500 m2) or tall (over 15 m) blocks take sober colours
    const big = Math.abs(area2) / 800 > 1500 || H > 150 ? 64 : 0;
    const put = (x: number, h: number, z: number, roof: number) => {
      const o = v * 4;
      bVerts[o] = x; bVerts[o + 1] = baseQ + h; bVerts[o + 2] = z; bVerts[o + 3] = h;
      // the last two bytes: height for wall vertices, satellite tint for roof vertices. The shader reads them
      // from the provoking (last) vertex, so wall triangles must end on a vertex without the roof flag
      const word = roof ? tint : H;
      bInfo[o] = sd; bInfo[o + 1] = (k & 31) | main | big | roof; bInfo[o + 2] = word >> 8; bInfo[o + 3] = word & 255;
      v++;
    };
    const v0 = v;
    // roof triangles use only the second vertex; it carries the roof flag, walls read roofness from all three
    for (let i = 0; i < c; i++) {
      put(flat[i * 2], -40, flat[i * 2 + 1], 0);
      put(flat[i * 2], hq, flat[i * 2 + 1], 128);
    }
    // front faces point out of the building
    const quadI = (out: Uint32Array, at: number, a0: number, a1: number, d0: number, d1: number) => {
      // a0,a1 = lower, upper at one end; d0,d1 at the other end
      const t = cw ? [a0, a1, d0, d0, a1, d1] : [a0, d0, a1, d0, d1, a1];
      out.set(t, at);
    };
    // both triangles of a wall end on the lower corner at its start: the shader takes it (the provoking
    // vertex) as the origin for window columns, which stays exact where screen derivatives would jitter
    for (let i = 0; i < c; i++) {
      const a = v0 + i * 2, d = v0 + ((i + 1) % c) * 2;
      bIndex.set(cw ? [a + 1, d + 1, a, d + 1, d, a] : [d + 1, a + 1, a, d, d + 1, a], ii);
      ii += 6;
    }
    if (parapet) {
      const p0 = v;
      for (let i = 0; i < c; i++) {
        const x = flat[i * 2], z = flat[i * 2 + 1];
        const h = (i + c - 1) % c, j = (i + 1) % c;
        let ax = x - flat[h * 2], az = z - flat[h * 2 + 1], bx = flat[j * 2] - x, bz = flat[j * 2 + 1] - z;
        const al = Math.hypot(ax, az) || 1, bl = Math.hypot(bx, bz) || 1;
        ax /= al; az /= al; bx /= bl; bz /= bl;
        const s = cw ? 1 : -1;
        const n1x = -az * s, n1z = ax * s, n2x = -bz * s, n2z = bx * s;
        const m = 5 / Math.max(0.35, 1 + n1x * n2x + n1z * n2z); // 0.25 m mitred inset
        const ix2 = Math.round(x + (n1x + n2x) * m), iz2 = Math.round(z + (n1z + n2z) * m);
        put(x, hq + 15, z, 0);     // outer coping
        put(ix2, hq + 15, iz2, 0); // inner coping
        put(ix2, hq, iz2, 0);      // inner foot
      }
      for (let i = 0; i < c; i++) {
        const j = (i + 1) % c;
        const A = p0 + i * 3, D = p0 + j * 3;
        // outer face, upward from the wall top; each triangle ends on a parapet vertex
        const a0 = v0 + i * 2 + 1, d0 = v0 + j * 2 + 1;
        pIndex.set(cw ? [d0, a0, A, d0, A, D] : [a0, d0, A, d0, D, A], pi);
        quadI(pIndex, pi + 6, A, A + 1, D, D + 1);               // coping
        quadI(pIndex, pi + 12, D + 2, D + 1, A + 2, A + 1);      // inner face, seen from the terrace
        pi += 18;
      }
    }
    const tri = earcut(flat);
    let best = -1, bestArea = 0, area = 0;
    for (let t = 0; t < tri.length; t += 3) {
      const A = tri[t] * 2, B = tri[t + 1] * 2, C = tri[t + 2] * 2;
      const ar = Math.abs((flat[B] - flat[A]) * (flat[C + 1] - flat[A + 1]) - (flat[C] - flat[A]) * (flat[B + 1] - flat[A + 1])) / 800;
      area += ar;
      if (ar > bestArea) { bestArea = ar; best = t; }
      const up = (flat[B + 1] - flat[A + 1]) * (flat[C] - flat[A]) - (flat[B] - flat[A]) * (flat[C + 1] - flat[A + 1]) > 0;
      bIndex[ii++] = v0 + tri[t] * 2 + 1; bIndex[ii++] = v0 + tri[t + (up ? 1 : 2)] * 2 + 1; bIndex[ii++] = v0 + tri[t + (up ? 2 : 1)] * 2 + 1;
    }
    if (b === half - 1) lodHalf = ii;
    if (b === fifth - 1) lodFifth = ii;

    // obstacle raster
    for (let z = Math.floor(minZ / GRID_CELL) * GRID_CELL + 2; z <= maxZ; z += GRID_CELL) {
      for (let x = Math.floor(minX / GRID_CELL) * GRID_CELL + 2; x <= maxX; x += GRID_CELL) {
        let inside = false;
        for (let i = 0, j = c - 1; i < c; j = i++) {
          const zi = flat[i * 2 + 1] * 0.05, zj = flat[j * 2 + 1] * 0.05;
          if (zi > z !== zj > z && x < ((flat[j * 2] - flat[i * 2]) * 0.05 * (z - zi)) / (zj - zi) + flat[i * 2] * 0.05) inside = !inside;
        }
        if (inside) mark(x, z, top);
      }
    }

    // roof furniture on terraces: Sintex water tanks and stair headrooms
    if (best >= 0 && area > 55 && H >= 50 && H < 450 && k !== 3 && k !== 4 && k !== 6) {
      const A = tri[best] * 2, B = tri[best + 1] * 2, C = tri[best + 2] * 2;
      const la = Math.hypot(flat[B] - flat[C], flat[B + 1] - flat[C + 1]);
      const lb = Math.hypot(flat[A] - flat[C], flat[A + 1] - flat[C + 1]);
      const lc = Math.hypot(flat[A] - flat[B], flat[A + 1] - flat[B + 1]);
      const per = la + lb + lc || 1;
      const cx = ((la * flat[A] + lb * flat[B] + lc * flat[C]) / per) * 0.05;
      const cz = ((la * flat[A + 1] + lb * flat[B + 1] + lc * flat[C + 1]) / per) * 0.05;
      const inr = ((bestArea * 2) / (per * 0.05)) || 0;
      const roofY = (baseQ + hq) * 0.05;
      const rot = -Math.atan2(flat[B + 1] - flat[A + 1], flat[B] - flat[A]);
      const r1 = hash(sd, b), r2 = hash(b, sd + 7);
      if (inr > 2 && r1 < 0.55) {
        const s0 = Math.min(1.7, inr * 0.6);
        const wall = 0.72 + 0.2 * r2;
        rooms.add(cx, roofY, cz, s0 * 1.7, 2.5, s0 * 1.5, rot, wall, wall * 0.96, wall * 0.9);
        if (r2 < 0.6) tanks.add(cx, roofY + 2.5, cz, 0.62, 1.15, 0.62, 0, 0.04, 0.045, 0.055);
      } else if (inr > 1 && r2 < 0.75) {
        const white = r1 > 0.93;
        tanks.add(cx, roofY + 0.35, cz, 0.78, 1.35, 0.78, 0, white ? 0.7 : 0.04, white ? 0.7 : 0.045, white ? 0.68 : 0.055);
      }
    }
  }
  if (!n) lodHalf = lodFifth = 0;

  // ---------------- elevated decks ----------------
  const dKind = s.get(50, Uint8Array), dWidth = s.get(51, Uint8Array), dCount = s.get(52, Uint16Array), dPts = s.get(53, Int16Array);
  const dPos: number[] = [], dCol: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], col: number[]) => {
    for (const q of [a, b, c, a, c, d]) { dPos.push(q[0], q[1], q[2]); dCol.push(col[0], col[1], col[2]); }
  };
  const box = (x: number, z: number, ux: number, uz: number, hl: number, hw: number, y0: number, y1: number, col: number[]) => {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([l, w]) => [x + ux * l * hl - uz * w * hw, z + uz * l * hl + ux * w * hw]);
    for (let i = 0; i < 4; i++) {
      const a = c[i], b = c[(i + 1) % 4];
      quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], col);
    }
    quad([c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]], col);
  };
  let dp = 0;
  for (let d = 0; d < dCount.length; d++) {
    const count = dCount[d], hw = (dWidth[d] * 0.25) / 2 || 4, rail = dKind[d] === 1;
    const line: [number, number, number][] = [];
    for (let i = 0; i < count; i++) {
      const x = dPts[dp + i * 3] * 0.05, z = dPts[dp + i * 3 + 1] * 0.05, h = dPts[dp + i * 3 + 2] * 0.1;
      const prev = line[line.length - 1];
      const y = sampleTerrain(terrain, x, z) + h;
      if (prev) {
        const len = Math.hypot(x - prev[0], z - prev[2]);
        const steps = Math.ceil(len / 15);
        const [px, py, pz] = prev;
        for (let q = 1; q <= steps; q++) line.push([px + ((x - px) * q) / steps, py + ((y - py) * q) / steps, pz + ((z - pz) * q) / steps]);
      } else line.push([x, y, z]);
    }
    dp += count * 3;
    const off = line.map((q, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1;
      return [(-dz / l) * hw, (dx / l) * hw];
    });
    const top = rail ? [168, 160, 148] : [112, 112, 118];
    const side = rail ? [206, 198, 182] : [196, 188, 172];
    let run = 12;
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], oa = off[i], ob = off[i + 1];
      const L = (q: number[], o: number[], s2: number, dy: number) => [q[0] + o[0] * s2, q[1] + dy, q[2] + o[1] * s2];
      quad(L(a, oa, -1, 0), L(b, ob, -1, 0), L(b, ob, 1, 0), L(a, oa, 1, 0), top);
      quad(L(a, oa, -1, -1.6), L(b, ob, -1, -1.6), L(b, ob, 1, -1.6), L(a, oa, 1, -1.6), side);
      for (const s2 of [-1, 1]) quad(L(a, oa, s2, -1.6), L(b, ob, s2, -1.6), L(b, ob, s2, 0.9), L(a, oa, s2, 0.9), side);
      // centre line / rails
      for (const s2 of rail ? [-0.3, 0.3] : [0]) quad(L(a, oa, s2 - 0.035, 0.03), L(b, ob, s2 - 0.035, 0.03), L(b, ob, s2 + 0.035, 0.03), L(a, oa, s2 + 0.035, 0.03), rail ? [88, 84, 80] : [214, 208, 190]);
      const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz) || 1;
      const steps = Math.ceil(len / 3);
      for (let q = 0; q < steps; q++) {
        const t = (q + 0.5) / steps;
        const x = a[0] + dx * t, z = a[2] + dz * t, y = a[1] + (b[1] - a[1]) * t;
        for (const w of [-0.6, 0, 0.6]) mark(x + oa[0] * w, z + oa[1] * w, Math.round((y + 0.9) * 10));
        run += len / steps;
        if (run >= 30) {
          run = 0;
          const g = sampleTerrain(terrain, x, z);
          if (y - g > 2.6) box(x, z, dx / len, dz / len, 0.9, Math.min(1.6, hw * 0.4), g - 0.5, y - 1.6, [188, 180, 166]);
        }
      }
      if (b[1] + 2 > maxY) maxY = b[1] + 2;
    }
  }

  // ---------------- trees ----------------
  const tPos = s.get(40, Uint16Array), tInfo = s.get(41, Uint8Array);
  const nt = tPos.length >> 1;
  // shuffled order, so drawing a prefix thins the canopy evenly
  const order = new Uint32Array(nt);
  for (let i = 0; i < nt; i++) order[i] = i;
  for (let i = nt - 1; i > 0; i--) {
    const j = (hash(i, seed0) * (i + 1)) | 0;
    const t = order[i]; order[i] = order[j]; order[j] = t;
  }
  const broad = new Instances(), palm = new Instances();
  for (let q = 0; q < nt; q++) {
    const i = order[q];
    const x = tPos[i * 2] * 0.05, z = tPos[i * 2 + 1] * 0.05, h = Math.max(3, tInfo[i * 2] * 0.1);
    const y = sampleTerrain(terrain, x, z);
    const r1 = hash(i, seed0 + 1), r2 = hash(i, seed0 + 2), rot = r2 * 6.283;
    if (tInfo[i * 2 + 1] === 1) {
      palm.add(x, y, z, h * (0.85 + 0.25 * r1), h, h * (0.85 + 0.25 * r1), rot, 0.85 + 0.3 * r2, 0.9 + 0.2 * r1, 0.9);
    } else {
      // a few flowering gulmohar and laburnum among the greens
      let c = [0.82 + 0.32 * r1, 0.86 + 0.24 * r2, 0.82 + 0.22 * r1];
      if (r1 > 0.98) c = [3.0, 0.75, 0.4];
      else if (r1 > 0.968) c = [2.8, 2.0, 0.4];
      const w = h * (0.9 + 0.5 * r2);
      broad.add(x, y, z, w, h, w, rot, c[0], c[1], c[2]);
    }
  }
  const { boats, stalls } = beachLife(s, seed0, terrain);
  return {
    boats: boats.done(), stalls: stalls.done(),
    terrain, minY, maxY, bVerts: bVerts.slice(0, v * 4), bInfo: bInfo.slice(0, v * 4), bIndex: bIndex.slice(0, ii), pIndex: pIndex.slice(0, pi), bLod: [ii, lodHalf, lodFifth], bCount: n,
    dPos: dPos.length ? new Float32Array(dPos) : null, dCol: dCol.length ? new Uint8Array(dCol) : null,
    broad: broad.done(), palm: palm.done(), tanks: tanks.done(), rooms: rooms.done(), grid,
  };
}
