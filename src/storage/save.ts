/**
 * Saving, loading, import and export. Pure logic: no DOM, so Node can test it.
 *
 * Trip paths are flat [x, z, y, ...] in whole metres (types.ts). A jump on the map must not be
 * drawn or counted, so a path break is stored as the marker triple [0, 0, -1]. A real point never
 * has y = -1 (the drone flies at least 3 m above the ground, and heights are clamped to >= 0).
 */
import { DEFAULT_SETTINGS, DRONES, SOUNDS } from "../core/types.ts";
import type { CameraMode, DroneId, SoundId, FlightState, LabelLanguage, QualityId, SaveFile, SavePoint, SessionState, Settings, TimeId, Trip } from "../core/types.ts";

export const STORAGE_KEY = "flychennai:v1";
export const BACKUP_KEY = "flychennai:v1:backup";
export const CORRUPT_KEY = "flychennai:v1:unreadable";

export const LIMITS = {
  saves: 20, trips: 100, pathPoints: 1200, name: 60, id: 48,
  /** Characters of JSON kept in browser storage before old trip paths are dropped. */
  storedChars: 3_000_000,
  importChars: 12_000_000,
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TIMES: TimeId[] = ["dawn", "morning", "noon", "golden", "dusk", "night"];
const QUALITIES: QualityId[] = ["auto", "low", "medium", "high"];
const CAMERAS: CameraMode[] = ["chase", "nose", "down"];
const LANGUAGES: LabelLanguage[] = ["both", "ta", "en"];
const DRONE_IDS: DroneId[] = DRONES.map((d) => d.id);
const SOUND_IDS: SoundId[] = SOUNDS.map((d) => d.id);
/** A small choice of this browser alone, not part of a save: the nearest-place pointer. */
export const POINTER_KEY = "flychennai:v1:pointer";
/** More choices of this browser alone, as they suit a screen and not a person: what shows in flight, and for how long. */
export const DISPLAY_KEY = "flychennai:v1:display";
export const HIDE_SECONDS = [0, 3, 5, 10] as const;
export const CARD_SECONDS = [0, 1.5, 2.5, 4, 6] as const;
export type RoadNamesChoice = "all" | "main" | "off";
const ROAD_CHOICES: RoadNamesChoice[] = ["all", "main", "off"];
export type GroundLook = "photo" | "drawn";
export interface Display {
  /** Seconds before the controls fade, 0 for never, null until chosen. */ hide: number | null;
  /** Whether they also fade while steering. */ steer: boolean;
  /** Seconds a place card stays, 0 for no cards. */ card: number;
  /** Names painted along the roads. */ roads: RoadNamesChoice;
  /** The small map keeps north up. */ north: boolean;
  /** Camera distance, as Input has it. */ zoom: number;
  /** The city's ground and roofs: near to the satellite picture, or the softer drawn look. */ ground: GroundLook;
  /** The maps show the satellite picture. */ satMap: boolean;
}

export const DEFAULTS: Settings = DEFAULT_SETTINGS;

export const emptySave = (): SaveFile => ({
  app: "flychennai", schema: 1, exportedAt: "", settings: { ...DEFAULTS },
  session: null, saves: [], trips: [], discovered: {},
});

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const oneOf = <T extends string>(v: unknown, list: T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);

export function cleanText(v: unknown, max = LIMITS.name): string {
  if (typeof v !== "string") return "";
  // Control and bidirectional override characters are removed; code points are not split.
  const s = v.slice(0, max * 4).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ").trim();
  return Array.from(s).slice(0, max).join("");
}
const cleanId = (v: unknown): string => (typeof v === "string" && v.length <= LIMITS.id && /^[A-Za-z0-9_-]+$/.test(v) ? v : "");
const cleanDate = (v: unknown): string => {
  if (typeof v !== "string" || v.length > 40) return "";
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
};

export function cleanSettings(v: unknown): Settings {
  const o = isObj(v) ? v : {};
  const d = DEFAULTS;
  return {
    time: oneOf(o.time, TIMES, d.time), quality: oneOf(o.quality, QUALITIES, d.quality),
    camera: oneOf(o.camera, CAMERAS, d.camera), labels: oneOf(o.labels, LANGUAGES, d.labels),
    showLabels: bool(o.showLabels, d.showLabels), muted: bool(o.muted, d.muted),
    volume: num(o.volume, 0, 1, d.volume), invertClimb: bool(o.invertClimb, d.invertClimb),
    drone: oneOf(o.drone, DRONE_IDS, d.drone), sound: oneOf(o.sound, SOUND_IDS, d.sound),
  };
}

function cleanFlight(v: unknown): FlightState | null {
  if (!isObj(v)) return null;
  for (const k of ["x", "y", "z", "heading"]) if (typeof v[k] !== "number" || !Number.isFinite(v[k])) return null;
  const x = v.x as number, z = v.z as number;
  if (Math.abs(x) > 16000 || Math.abs(z) > 16000) return null;
  const tau = Math.PI * 2;
  return {
    x, z, y: num(v.y, 0, 800, 50), heading: (((v.heading as number) % tau) + tau) % tau,
    speed: num(v.speed, 0, 100, 0), targetSpeed: num(v.targetSpeed, 0, 100, 0),
    climb: num(v.climb, -60, 60, 0), pitch: num(v.pitch, -1.6, 1.6, 0), roll: num(v.roll, -1.6, 1.6, 0),
  };
}

const isBreak = (p: number[], i: number) => p[i + 2] === -1;

function cleanPath(v: unknown): number[] {
  if (!Array.isArray(v)) return [];
  const out: number[] = [];
  const n = Math.min(v.length - (v.length % 3), LIMITS.pathPoints * 12);
  for (let i = 0; i < n; i += 3) {
    const x = v[i], z = v[i + 1], y = v[i + 2];
    if (![x, z, y].every((c) => typeof c === "number" && Number.isFinite(c))) continue;
    if (y === -1) { pushBreak(out); continue; }
    if (Math.abs(x) > 20000 || Math.abs(z) > 20000) continue;
    out.push(Math.round(x), Math.round(z), Math.round(Math.min(1000, Math.max(0, y))));
  }
  return capPath(out);
}

/** Adds a path break, never first or twice in a row. */
export function pushBreak(path: number[]): void {
  if (path.length >= 3 && !isBreak(path, path.length - 3)) path.push(0, 0, -1);
}

/** Splits a flat path at break markers. Each segment is a flat [x, z, y, ...] list. */
export function pathSegments(path: number[]): number[][] {
  const segs: number[][] = [];
  let cur: number[] = [];
  for (let i = 0; i + 2 < path.length; i += 3) {
    if (isBreak(path, i)) { if (cur.length) segs.push(cur); cur = []; }
    else cur.push(path[i], path[i + 1], path[i + 2]);
  }
  if (cur.length) segs.push(cur);
  return segs;
}

/** Ramer-Douglas-Peucker on one unbroken segment, in three dimensions. */
function rdp(seg: number[], eps: number): number[] {
  const n = seg.length / 3;
  if (n <= 2) return seg.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const ax = seg[a * 3], az = seg[a * 3 + 1], ay = seg[a * 3 + 2];
    const dx = seg[b * 3] - ax, dz = seg[b * 3 + 1] - az, dy = seg[b * 3 + 2] - ay;
    const len2 = dx * dx + dz * dz + dy * dy;
    let worst = -1, worstD = eps * eps;
    for (let i = a + 1; i < b; i++) {
      const px = seg[i * 3] - ax, pz = seg[i * 3 + 1] - az, py = seg[i * 3 + 2] - ay;
      const t = len2 ? Math.min(1, Math.max(0, (px * dx + pz * dz + py * dy) / len2)) : 0;
      const d = (px - t * dx) ** 2 + (pz - t * dz) ** 2 + (py - t * dy) ** 2;
      if (d > worstD) { worstD = d; worst = i; }
    }
    if (worst >= 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(seg[i * 3], seg[i * 3 + 1], seg[i * 3 + 2]);
  return out;
}

export function simplifyPath(path: number[], eps = 6): number[] {
  const out: number[] = [];
  for (const seg of pathSegments(path)) {
    pushBreak(out);
    for (const v of rdp(seg, eps)) out.push(v);
  }
  // A break recorded after the last point is kept, so that the next point does not join up.
  if (path.length >= 3 && isBreak(path, path.length - 3)) pushBreak(out);
  return out;
}

/** Simplifies harder until the path fits the point limit. */
export function capPath(path: number[], maxPoints = LIMITS.pathPoints): number[] {
  if (path.length <= maxPoints * 3) return path;
  let out = path;
  for (let eps = 6; out.length > maxPoints * 3 && eps <= 400; eps *= 1.7) out = simplifyPath(out, eps);
  return out.length > maxPoints * 3 ? out.slice(out.length - maxPoints * 3) : out;
}

export function cleanTrip(v: unknown, known: ReadonlySet<string>): Trip | null {
  if (!isObj(v)) return null;
  const id = cleanId(v.id), startedAt = cleanDate(v.startedAt);
  if (!id || !startedAt) return null;
  const marks = Array.isArray(v.landmarks) ? v.landmarks.slice(0, 500) : [];
  return {
    id, name: cleanText(v.name), startedAt, endedAt: cleanDate(v.endedAt) || startedAt,
    durationS: num(v.durationS, 0, 1e7, 0), distanceM: num(v.distanceM, 0, 1e8, 0),
    maxAltM: num(v.maxAltM, 0, 1000, 0), maxSpeed: num(v.maxSpeed, 0, 100, 0),
    path: cleanPath(v.path),
    landmarks: [...new Set(marks.filter((m): m is string => typeof m === "string" && known.has(m)))],
  };
}

export function cleanSession(v: unknown, known: ReadonlySet<string>): SessionState | null {
  if (!isObj(v)) return null;
  const flight = cleanFlight(v.flight), savedAt = cleanDate(v.savedAt);
  if (!flight || !savedAt) return null;
  return {
    savedAt, flight, time: oneOf(v.time, TIMES, DEFAULTS.time),
    camera: oneOf(v.camera, CAMERAS, DEFAULTS.camera), trip: cleanTrip(v.trip, known),
  };
}

const byId = <T extends { id: string }>(items: T[]): T[] => {
  const seen = new Set<string>();
  return items.filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
};
const newestTrips = (a: Trip, b: Trip) => b.startedAt.localeCompare(a.startedAt);
const newestSaves = (a: SavePoint, b: SavePoint) => b.savedAt.localeCompare(a.savedAt);

/** Validates anything into a SaveFile, or null if it is not a FlyChennai save at all. */
export function cleanSave(v: unknown, known: ReadonlySet<string>): SaveFile | null {
  if (!isObj(v) || v.app !== "flychennai" || v.schema !== 1) return null;
  const rawSaves = Array.isArray(v.saves) ? v.saves.slice(0, 1000) : [];
  const rawTrips = Array.isArray(v.trips) ? v.trips.slice(0, 1000) : [];
  const saves: SavePoint[] = [];
  for (const s of rawSaves) {
    const session = cleanSession(s, known), id = isObj(s) ? cleanId(s.id) : "";
    if (session && id) saves.push({ ...session, id, name: cleanText((s as Obj).name) || "Saved place" });
  }
  const trips: Trip[] = [];
  for (const t of rawTrips) { const c = cleanTrip(t, known); if (c) trips.push(c); }
  const discovered: Record<string, string> = {};
  if (isObj(v.discovered)) {
    for (const id of known) {
      if (!Object.hasOwn(v.discovered, id)) continue;
      const d = cleanDate(v.discovered[id]);
      if (d) discovered[id] = d;
    }
  }
  return {
    app: "flychennai", schema: 1, exportedAt: cleanDate(v.exportedAt),
    settings: cleanSettings(v.settings), session: cleanSession(v.session, known),
    saves: byId(saves).sort(newestSaves).slice(0, LIMITS.saves),
    trips: byId(trips).sort(newestTrips).slice(0, LIMITS.trips),
    discovered,
  };
}

export type ParseResult = { ok: true; data: SaveFile } | { ok: false; error: string };

/** Reads the text of an exported file. */
export function parseImport(text: string, known: ReadonlySet<string>): ParseResult {
  if (text.length > LIMITS.importChars) return { ok: false, error: "That file is too large to be a FlyChennai save." };
  if (!text.trim()) return { ok: false, error: "There is nothing to read." };
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { return { ok: false, error: "That text is not complete JSON. Copy the whole file and try again." }; }
  const data = cleanSave(raw, known);
  return data ? { ok: true, data } : { ok: false, error: "That is not a FlyChennai save file." };
}

export function mergeSaves(mine: SaveFile, theirs: SaveFile, mode: "merge" | "replace"): SaveFile {
  if (mode === "replace") return structuredClone(theirs);
  const trips = new Map<string, Trip>();
  for (const t of [...mine.trips, ...theirs.trips]) {
    const prev = trips.get(t.id);
    if (!prev || t.distanceM > prev.distanceM) trips.set(t.id, t);
  }
  const saves = byId([...mine.saves, ...theirs.saves]);
  const discovered = { ...mine.discovered };
  for (const [id, date] of Object.entries(theirs.discovered)) {
    if (!discovered[id] || date < discovered[id]) discovered[id] = date;
  }
  return structuredClone({
    app: "flychennai" as const, schema: 1 as const, exportedAt: "",
    settings: mine.settings, session: mine.session ?? theirs.session,
    saves: saves.sort(newestSaves).slice(0, LIMITS.saves),
    trips: [...trips.values()].sort(newestTrips).slice(0, LIMITS.trips),
    discovered,
  });
}

export const exportSave = (data: SaveFile, now = new Date()): SaveFile => ({ ...data, exportedAt: now.toISOString() });

/** Drops the paths of the oldest trips until the JSON fits; trips are newest first. */
export function fitToSize(data: SaveFile, maxChars = LIMITS.storedChars): { data: SaveFile; json: string; trimmed: number } {
  let json = JSON.stringify(data);
  if (json.length <= maxChars) return { data, json, trimmed: 0 };
  const trips = data.trips.slice(0, LIMITS.trips);
  let excess = json.length - maxChars, trimmed = 0;
  for (let i = trips.length - 1; i >= 0 && excess > 0; i--) {
    if (!trips[i].path.length) continue;
    excess -= JSON.stringify(trips[i].path).length - 2;
    trips[i] = { ...trips[i], path: [] };
    trimmed++;
  }
  while (excess > 0 && trips.length) { excess -= JSON.stringify(trips.pop()).length + 1; trimmed++; }
  const out = { ...data, trips };
  json = JSON.stringify(out);
  return { data: out, json, trimmed };
}

export interface LoadResult { data: SaveFile; source: "stored" | "backup" | "new"; problem: string }
export interface WriteResult { ok: boolean; data: SaveFile; trimmed: number; error: string }

export class SaveStore {
  private storage: StorageLike | null;
  private known: ReadonlySet<string>;
  constructor(storage: StorageLike | null, known: ReadonlySet<string>) {
    this.storage = storage;
    this.known = known;
  }

  /** On unless switched off. */
  get display(): Display {
    let v: unknown = null;
    try { v = JSON.parse(this.read(DISPLAY_KEY) ?? "null"); } catch { /* use the defaults */ }
    const o = isObj(v) ? v : {};
    const pick = <T>(x: unknown, list: readonly number[], other: T) => (list.includes(x as number) ? (x as number) : other);
    return { hide: pick(o.hide, HIDE_SECONDS, null), steer: bool(o.steer, true), card: pick(o.card, CARD_SECONDS, 2.5), roads: oneOf(o.roads, ROAD_CHOICES, "all"), north: bool(o.north, false), zoom: num(o.zoom, 0.6, 3, 1), ground: oneOf(o.ground, ["photo", "drawn"] as GroundLook[], "photo"), satMap: bool(o.satMap, false) };
  }
  setDisplay(d: Display): void { if (this.storage) this.put(DISPLAY_KEY, JSON.stringify(d)); }

  get pointer(): boolean { return this.read(POINTER_KEY) !== "off"; }
  setPointer(on: boolean): void {
    if (on) this.drop(POINTER_KEY); else if (this.storage) this.put(POINTER_KEY, "off");
  }

  private read(key: string): string | null {
    try { return this.storage?.getItem(key) ?? null; } catch { return null; }
  }
  private parse(raw: string | null): SaveFile | null {
    if (raw === null) return null;
    try { return cleanSave(JSON.parse(raw), this.known); } catch { return null; }
  }
  private put(key: string, value: string): boolean {
    try { this.storage!.setItem(key, value); return true; } catch { return false; }
  }
  private drop(key: string): void {
    try { this.storage?.removeItem(key); } catch { /* storage is blocked */ }
  }

  load(): LoadResult {
    if (!this.storage) return { data: emptySave(), source: "new", problem: "This browser is not letting the game save. Export your data before you leave." };
    const raw = this.read(STORAGE_KEY);
    const data = this.parse(raw);
    if (data) return { data, source: "stored", problem: "" };
    const backup = this.parse(this.read(BACKUP_KEY));
    // Keep whatever could not be read, so a later write does not destroy it.
    if (raw !== null) this.put(CORRUPT_KEY, raw);
    if (backup) return { data: backup, source: "backup", problem: "Your last save could not be read, so the one before it was restored." };
    return { data: emptySave(), source: "new", problem: raw === null ? "" : "Your saved data could not be read. A copy has been kept in this browser." };
  }

  /** setItem either stores the whole value or throws, leaving the old value in place. */
  write(data: SaveFile): WriteResult {
    if (!this.storage) return { ok: false, data, trimmed: 0, error: "Saving is not available in this browser." };
    const previous = this.read(STORAGE_KEY);
    const good = previous !== null && this.parse(previous) !== null;
    let limit = LIMITS.storedChars, freed = false;
    for (let attempt = 0; attempt < 6; attempt++) {
      const fit = fitToSize(data, limit);
      if (this.put(STORAGE_KEY, fit.json)) {
        if (good && previous !== fit.json && !this.put(BACKUP_KEY, previous!)) this.drop(BACKUP_KEY);
        return { ok: true, data: fit.data, trimmed: fit.trimmed, error: "" };
      }
      // Full: give up the spare copies first, then old trip paths.
      if (!freed) { freed = true; this.drop(CORRUPT_KEY); this.drop(BACKUP_KEY); }
      else limit = Math.floor(Math.min(limit, fit.json.length) * 0.7);
    }
    return { ok: false, data, trimmed: 0, error: "Browser storage is full, so the game could not save. Export your data to keep it." };
  }
}
