/** Finds places, neighbourhoods and roads by name. Pure logic; the list is built when a search first opens. */
import { latToZ, lonToX, WORLD_RADIUS } from "../core/geo.ts";
import type { AreaName, Landmark } from "../core/types.ts";
import type { RoadFile } from "./RoadNames.ts";

export interface Target {
  kind: "place" | "area" | "road";
  en: string;
  ta: string;
  /** The neighbourhood it is in. */ area: string;
  x: number;
  z: number;
  place?: Landmark;
  /** Which way a road runs, radians clockwise from north. */ along?: number;
}
interface Entry extends Target { words: string[]; where: string[]; joined: string; weight: number; parts?: number[] }

/** Names people use that the map does not. */
const ALSO: Record<string, string> = {
  "Anna Salai": "Mount Road", "East Coast Road": "ECR", "Rajiv Gandhi Salai": "OMR Old Mahabalipuram Road IT Corridor", "Rajiv Gandhi IT Expressway": "OMR",
  "EVR Periyar Salai": "Poonamallee High Road", "Kamarajar Salai": "Beach Road", "Dr Radhakrishnan Salai": "RK Salai", "Jawaharlal Nehru Road": "100 Feet Road",
  "TTK Road": "Mowbrays Road", "Uttamar Gandhi Salai": "Nungambakkam High Road", "Thiyagaraja Road": "Pondy Bazaar", "Sir Thyagaraya Road": "Pondy Bazaar",
};
const SHORT: Record<string, string> = { rd: "road", ave: "avenue", str: "street", ngr: "nagar", stn: "station", hosp: "hospital" };

/** Folds the many ways of spelling a Tamil name in English into one. */
export const fold = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/['\u2019.]/g, "")
  .replace(/zh/g, "l").replace(/[sc]h/g, "s").replace(/([tdbkgp])h/g, "$1").replace(/ph/g, "p")
  .replace(/ee|ea|ie/g, "i").replace(/oo|ou/g, "u").replace(/w/g, "v").replace(/y\b/g, "i").replace(/(.)\1+/g, (m, c: string) => (/\d/.test(c) ? m : c));
const split = (s: string): string[] => fold(s).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

export class Finder {
  private entries: Entry[] = [];

  constructor(places: Landmark[], areas: AreaName[], roads: RoadFile | null, areaAt: (x: number, z: number) => string) {
    const add = (t: Target, weight: number, also = "", parts?: number[]) => {
      const words = split(`${t.en} ${t.ta} ${also}`);
      this.entries.push({ ...t, words, where: split(t.area), joined: split(t.en).join(""), weight, parts });
    };
    for (const l of places) {
      const x = lonToX(l.lon), z = latToZ(l.lat);
      add({ kind: "place", en: l.en, ta: l.ta, area: areaAt(x, z), x, z, place: l }, 1.3 - l.rank * 0.1);
    }
    // A neighbourhood named after a place is that place.
    const had = new Set(places.map((l) => l.en));
    for (const a of areas) {
      if (had.has(a.en) || Math.hypot(a.x, a.z) > WORLD_RADIUS - 700) continue;
      had.add(a.en);
      add({ kind: "area", en: a.en, ta: a.ta, area: "", x: a.x, z: a.z }, 1.1);
    }
    if (roads) this.addRoads(roads, areaAt, add);
  }

  /** One entry for each road, and one for each of the many streets that share a name. */
  private addRoads(file: RoadFile, areaAt: (x: number, z: number) => string, add: (t: Target, w: number, also?: string, parts?: number[]) => void): void {
    const by = new Map<number, number[]>();
    for (let i = 0; i < file.at.length; i += 7) {
      const list = by.get(file.at[i]);
      if (list) list.push(i); else by.set(file.at[i], [i]);
    }
    const mid = (i: number): [number, number] => [(file.at[i + 1] + file.at[i + 3]) / 2, (file.at[i + 2] + file.at[i + 4]) / 2];
    const long = (i: number) => Math.hypot(file.at[i + 3] - file.at[i + 1], file.at[i + 4] - file.at[i + 2]);
    for (const [name, list] of by) {
      const left = new Set(list);
      for (const first of list) {
        if (!left.delete(first)) continue;
        const group = [first];
        for (let k = 0; k < group.length; k++) {
          const [ax, az] = mid(group[k]), la = long(group[k]) / 2;
          for (const j of left) {
            const [bx, bz] = mid(j);
            if (Math.hypot(ax - bx, az - bz) < 450 + la + long(j) / 2) { group.push(j); left.delete(j); }
          }
        }
        const parts = group.flatMap((i) => file.at.slice(i + 1, i + 5)).filter((_, k, all) => Math.hypot(all[k - (k % 4)], all[k - (k % 4) + 1]) < WORLD_RADIUS - 700);
        if (!parts.length) continue;
        const total = group.reduce((n, i) => n + long(i), 0);
        const cx = group.reduce((n, i) => n + mid(i)[0] * long(i), 0) / total, cz = group.reduce((n, i) => n + mid(i)[1] * long(i), 0) / total;
        const [en, ta] = file.names[name], rank = Math.min(...group.map((i) => file.at[i + 6]));
        const at = nearest(parts, cx, cz);
        add({ kind: "road", en: en || ta || "", ta: ta ?? "", area: areaAt(at.x, at.z), ...at }, 1 - rank * 0.12 + Math.min(total, 4000) / 40000, ALSO[en], parts);
      }
    }
  }

  /** The best matches, those near the drone first among equals. Nothing typed gives the nearest places. */
  search(query: string, from: { x: number; z: number }, most = 30): Target[] {
    const words = split(query).map((w) => SHORT[w] ?? w), joined = words.join("");
    const far = (e: Entry) => Math.hypot(e.x - from.x, e.z - from.z);
    const hits: { e: Entry; score: number }[] = [];
    for (const e of this.entries) {
      if (!words.length) { if (e.kind === "place") hits.push({ e, score: -far(e) }); continue; }
      let score = 0, own = 0;
      for (const w of words) {
        if (e.words.includes(w)) { score += 1; own++; }
        else if (e.where.includes(w)) score += 0.75;
        // A single letter, as in T. Nagar, must be the whole word unless it is all there is.
        else if (w.length === 1 && words.length > 1 && w !== words[words.length - 1]) { score = -1; break; }
        else if (e.words.some((x) => x.startsWith(w))) { score += 0.8; own++; }
        else if (e.where.some((x) => x.startsWith(w))) score += 0.5;
        else if (w.length > 3 && e.words.some((x) => x.includes(w))) { score += 0.4; own++; }
        else { score = -1; break; }
      }
      // "tnagar" for "T. Nagar", and "annasalai" for "Anna Salai".
      if ((score < 0 || !own) && joined.length > 3 && e.joined.startsWith(joined)) { score = words.length * 0.8; own = 1; }
      if (score < 0 || !own) continue;
      score /= words.length;
      if (e.joined === joined) score += 0.6; else if (e.joined.startsWith(joined)) score += 0.25;
      hits.push({ e, score: score * e.weight - Math.min(far(e), 20000) / 60000 });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, most).map(({ e }) => {
      // A long road is joined where it comes closest, not at its middle.
      const p = e.parts && spread(e.parts) > 2500 ? nearest(e.parts, from.x, from.z) : e;
      return { kind: e.kind, en: e.en, ta: e.ta, area: e.area, x: p.x, z: p.z, place: e.place, along: p.along };
    });
  }
}

function spread(p: number[]): number {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); c = Math.min(c, p[i + 1]); d = Math.max(d, p[i + 1]); }
  return Math.hypot(b - a, d - c);
}

/** The point on these straight pieces closest to x, z. */
function nearest(p: number[], x: number, z: number): { x: number; z: number; along: number } {
  let best = { x: p[0], z: p[1], along: 0 }, bd = Infinity;
  for (let i = 0; i + 3 < p.length; i += 4) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], n = dx * dx + dz * dz || 1;
    const t = Math.min(0.9, Math.max(0.1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / n)), qx = p[i] + dx * t, qz = p[i + 1] + dz * t, d = Math.hypot(qx - x, qz - z);
    if (d < bd) { bd = d; best = { x: qx, z: qz, along: Math.atan2(dx, -dz) }; }
  }
  return best;
}
