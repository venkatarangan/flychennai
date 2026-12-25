import { test } from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/storage/save.ts";
import { TripRecorder } from "../src/storage/trip.ts";

const known = new Set(["marina", "fort", "lighthouse"]);
const flight = { x: 260, y: 48, z: 60, heading: 5, speed: 10, targetSpeed: 10, climb: 0, pitch: 0, roll: 0 };
const trip = (id, day = 1, extra = {}) => ({
  id, name: "T " + id, startedAt: `2026-01-${String(day).padStart(2, "0")}T10:00:00.000Z`,
  endedAt: `2026-01-${String(day).padStart(2, "0")}T10:05:00.000Z`, durationS: 300, distanceM: 1200,
  maxAltM: 80, maxSpeed: 20, path: [0, 0, 50, 100, 0, 50], landmarks: ["marina"], ...extra,
});
const sample = () => ({
  ...S.emptySave(),
  session: { savedAt: "2026-01-02T00:00:00.000Z", flight, time: "night", camera: "nose", trip: trip("live") },
  saves: [{ id: "s1", name: "Beach", savedAt: "2026-01-02T00:00:00.000Z", flight, time: "noon", camera: "chase", trip: null }],
  trips: [trip("a", 3), trip("b", 2)],
  discovered: { marina: "2026-01-01T00:00:00.000Z" },
});

class Mem {
  constructor(quota = Infinity) { this.map = new Map(); this.quota = quota; }
  getItem(k) { return this.map.has(k) ? this.map.get(k) : null; }
  setItem(k, v) {
    let used = v.length;
    for (const [key, val] of this.map) if (key !== k) used += val.length;
    if (used > this.quota) throw new Error("QuotaExceededError");
    this.map.set(k, v);
  }
  removeItem(k) { this.map.delete(k); }
}

test("round trip through storage and export", () => {
  const mem = new Mem(), store = new S.SaveStore(mem, known);
  assert.equal(store.load().source, "new");
  assert.ok(store.write(sample()).ok);
  const loaded = store.load().data;
  assert.deepEqual(loaded, sample());
  const out = S.parseImport(JSON.stringify(S.exportSave(loaded)), known);
  assert.ok(out.ok);
  assert.deepEqual({ ...out.data, exportedAt: "" }, sample());
});

test("corrupt data falls back to the backup and is preserved", () => {
  const mem = new Mem(), store = new S.SaveStore(mem, known);
  store.write(sample());
  store.write({ ...sample(), saves: [] });
  mem.map.set(S.STORAGE_KEY, "{broken");
  const r = store.load();
  assert.equal(r.source, "backup");
  assert.equal(r.data.saves.length, 1);
  assert.equal(mem.map.get(S.CORRUPT_KEY), "{broken");
  store.write(r.data);
  assert.ok(JSON.parse(mem.map.get(S.BACKUP_KEY)), "a corrupt value never becomes the backup");
});

test("missing or throwing storage is safe", () => {
  const none = new S.SaveStore(null, known);
  assert.equal(none.load().source, "new");
  assert.equal(none.write(sample()).ok, false);
  const bad = new S.SaveStore({ getItem() { throw new Error("x"); }, setItem() { throw new Error("x"); }, removeItem() { throw new Error("x"); } }, known);
  assert.equal(bad.load().source, "new");
  assert.equal(bad.write(sample()).ok, false);
});

test("quota failure keeps the good save", () => {
  const mem = new Mem(), store = new S.SaveStore(mem, known);
  store.write(sample());
  const before = mem.map.get(S.STORAGE_KEY);
  mem.quota = 10;
  const r = store.write({ ...sample(), saves: [] });
  assert.equal(r.ok, false);
  assert.ok(r.error);
  assert.equal(mem.map.get(S.STORAGE_KEY), before);
});

test("a nearly full store trims the oldest trip paths first", () => {
  const long = Array.from({ length: 900 }, (_, i) => [i * 20, (i % 2) * 40, 50]).flat();
  const data = { ...S.emptySave(), trips: Array.from({ length: 10 }, (_, i) => trip("t" + i, 20 - i, { path: long })) };
  const mem = new Mem(JSON.stringify(data).length * 0.6), store = new S.SaveStore(mem, known);
  const r = store.write(data);
  assert.ok(r.ok);
  assert.ok(r.trimmed > 0);
  assert.equal(r.data.trips.length, 10);
  assert.ok(r.data.trips[0].path.length > 0);
  assert.equal(r.data.trips[9].path.length, 0);
});

test("merge and replace", () => {
  const mine = S.cleanSave(sample(), known);
  const theirs = S.cleanSave({
    ...sample(), trips: [trip("a", 3), trip("c", 9)], saves: [],
    settings: { ...S.DEFAULTS, time: "dawn" },
    discovered: { marina: "2025-05-05T00:00:00.000Z", fort: "2026-02-02T00:00:00.000Z" },
  }, known);
  const m = S.mergeSaves(mine, theirs, "merge");
  assert.deepEqual(m.trips.map((t) => t.id), ["c", "a", "b"]);
  assert.equal(m.saves.length, 1);
  assert.equal(m.settings.time, S.DEFAULTS.time);
  assert.equal(m.discovered.marina, "2025-05-05T00:00:00.000Z");
  assert.ok(m.discovered.fort);
  const r = S.mergeSaves(mine, theirs, "replace");
  assert.deepEqual(r, theirs);
});

test("limits: 20 save points and 100 newest trips", () => {
  const data = S.cleanSave({
    ...sample(),
    saves: Array.from({ length: 50 }, (_, i) => ({ ...sample().saves[0], id: "s" + i })),
    trips: Array.from({ length: 150 }, (_, i) => trip("t" + i, 1, { startedAt: new Date(2026, 0, 1, 0, i).toISOString() })),
  }, known);
  assert.equal(data.saves.length, 20);
  assert.equal(data.trips.length, 100);
  assert.equal(data.trips[0].id, "t149");
});

test("malicious and huge input", () => {
  assert.equal(S.parseImport("x".repeat(S.LIMITS.importChars + 1), known).ok, false);
  assert.equal(S.parseImport("", known).ok, false);
  assert.equal(S.parseImport("[1,2]", known).ok, false);
  assert.equal(S.parseImport('{"app":"other","schema":1}', known).ok, false);
  assert.equal(S.parseImport("[".repeat(100000), known).ok, false);
  const evil = `{"app":"flychennai","schema":1,
    "__proto__":{"polluted":1},
    "settings":{"time":"midnight","quality":9,"camera":null,"volume":1e999,"muted":"yes"},
    "session":{"savedAt":"2026-01-01T00:00:00Z","flight":{"x":1e999,"y":0,"z":0,"heading":0}},
    "saves":[null,5,{"id":"../x","savedAt":"2026-01-01T00:00:00Z"}],
    "trips":[{"id":"ok","startedAt":"2026-01-01T00:00:00Z","name":"<img src=x onerror=alert(1)>${"n".repeat(500)}",
      "distanceM":"NaN","path":[1,2,"3",4,5,6,null,null,null,9e99,0,0],"landmarks":["marina","nope",7,"__proto__"]},
      {"id":"bad","startedAt":"never"}],
    "discovered":{"__proto__":"2026-01-01","nope":"2026-01-01","fort":"not a date","marina":"2026-01-01"}}`;
  const r = S.parseImport(evil, known);
  assert.ok(r.ok);
  assert.equal({}.polluted, undefined);
  assert.deepEqual(r.data.settings, S.DEFAULTS);
  assert.equal(r.data.session, null);
  assert.equal(r.data.saves.length, 0);
  assert.equal(r.data.trips.length, 1);
  assert.equal(r.data.trips[0].name.length, S.LIMITS.name);
  assert.deepEqual(r.data.trips[0].path, [4, 5, 6]);
  assert.deepEqual(r.data.trips[0].landmarks, ["marina"]);
  assert.deepEqual(Object.keys(r.data.discovered), ["marina"]);
  const huge = S.cleanTrip(trip("h", 1, { path: Array.from({ length: 3e5 }, (_, i) => i % 997) }), known);
  assert.ok(huge.path.length <= S.LIMITS.pathPoints * 3);
});

test("path simplification keeps corners and breaks", () => {
  const straight = Array.from({ length: 50 }, (_, i) => [i * 12, 0, 50]).flat();
  assert.deepEqual(S.simplifyPath(straight), [0, 0, 50, 588, 0, 50]);
  const corner = [0, 0, 50, 50, 1, 50, 100, 0, 50, 100, 100, 50];
  assert.deepEqual(S.simplifyPath(corner), [0, 0, 50, 100, 0, 50, 100, 100, 50]);
  const broken = [0, 0, 50, 50, 0, 50, 0, 0, -1, 900, 900, 60, 950, 900, 60];
  assert.deepEqual(S.simplifyPath(broken), broken);
  assert.equal(S.pathSegments(broken).length, 2);
});

test("trip recorder: starts on movement, ignores jumps, drops short trips", () => {
  const rec = new TripRecorder();
  const s = { ...flight, x: 0, z: 0, speed: 0 };
  rec.update(s, 0.1);
  rec.update(s, 0.1);
  assert.equal(rec.active, false);
  const fly = (n) => { for (let i = 0; i < n; i++) { s.speed = 20; s.x += 2; rec.update(s, 0.1); } };
  fly(100);
  assert.ok(rec.active);
  rec.jump(s);
  s.x = 5000;
  rec.update(s, 0.1);
  fly(100);
  const t = rec.finish();
  assert.ok(t && Math.abs(t.distanceM - 400) < 10, String(t && t.distanceM));
  assert.equal(S.pathSegments(t.path).length, 2);
  assert.ok(t.path.every(Number.isInteger));
  const hop = new TripRecorder();
  const h = { ...flight, x: 0, speed: 20 };
  for (let i = 0; i < 100; i++) { h.x += 2; hop.update(h, 0.1); }
  hop.jump(h);
  h.x = 9000; h.speed = 0;
  hop.update(h, 0.1);
  hop.update(h, 0.1);
  const hopped = hop.finish();
  assert.equal(S.pathSegments(hopped.path).length, 1);
  assert.ok(hopped.path.at(-3) < 300);
  const short = new TripRecorder();
  const q = { ...flight, x: 0, speed: 20 };
  for (let i = 0; i < 20; i++) { q.x += 2; short.update(q, 0.1); }
  assert.equal(short.finish(), null);
});

/** Exactly what version 1 wrote: no drone, no sound. */
const V1 = `{"app":"flychennai","schema":1,"exportedAt":"2026-12-01T10:00:00.000Z",
  "settings":{"time":"night","quality":"low","camera":"nose","labels":"ta","showLabels":false,"muted":true,"volume":0.3,"invertClimb":true},
  "session":{"savedAt":"2026-12-01T09:00:00.000Z","flight":{"x":150,"y":45,"z":500,"heading":3.9,"speed":0,"targetSpeed":0,"climb":0,"pitch":0,"roll":0},"time":"night","camera":"nose","trip":null},
  "saves":[{"id":"s1","name":"Beach","savedAt":"2026-12-01T09:00:00.000Z","flight":{"x":150,"y":45,"z":500,"heading":3.9},"time":"noon","camera":"chase","trip":null}],
  "trips":[],"discovered":{"marina":"2026-12-01T09:00:00.000Z"}}`;

test("a stored version 1 save loads, with the new settings from the defaults", () => {
  const mem = new Mem();
  mem.map.set(S.STORAGE_KEY, V1);
  const r = new S.SaveStore(mem, known).load();
  assert.equal(r.source, "stored");
  assert.equal(r.problem, "");
  assert.deepEqual(r.data.settings, { time: "night", quality: "low", camera: "nose", labels: "ta", showLabels: false, muted: true, volume: 0.3, invertClimb: true, drone: "auto", sound: "breeze" });
  assert.equal(r.data.saves.length, 1);
  assert.ok(r.data.session);
  assert.ok(r.data.discovered.marina);
  const imported = S.parseImport(V1, known);
  assert.ok(imported.ok);
  assert.equal(imported.data.settings.drone, "auto");
});

test("drone and sound are kept, and unknown values fall back", () => {
  const kept = S.cleanSettings({ drone: "kingfisher", sound: "raga" });
  assert.equal(kept.drone, "kingfisher");
  assert.equal(kept.sound, "raga");
  for (const bad of [{ drone: "rocket", sound: "techno" }, { drone: 3, sound: null }, { drone: "__proto__", sound: ["hum"] }]) {
    const s = S.cleanSettings(bad);
    assert.equal(s.drone, "auto");
    assert.equal(s.sound, "breeze");
  }
});

test("the nearest-place pointer choice stays in this browser and defaults to on", () => {
  const mem = new Mem(), store = new S.SaveStore(mem, known);
  assert.equal(store.pointer, true);
  store.setPointer(false);
  assert.equal(new S.SaveStore(mem, known).pointer, false);
  store.setPointer(true);
  assert.equal(store.pointer, true);
  assert.equal(new S.SaveStore(null, known).pointer, true);
});

test("display choices have defaults, are kept, and ignore odd values", () => {
  const mem = new Mem(), store = new S.SaveStore(mem, known);
  assert.deepEqual(store.display, { hide: null, steer: true, card: 2.5, roads: "all", north: false, zoom: 1, ground: "photo", satMap: false });
  store.setDisplay({ hide: 0, steer: false, card: 6, roads: "main", north: true, zoom: 1.5, ground: "drawn", satMap: true });
  assert.deepEqual(new S.SaveStore(mem, known).display, { hide: 0, steer: false, card: 6, roads: "main", north: true, zoom: 1.5, ground: "drawn", satMap: true });
  mem.setItem(S.DISPLAY_KEY, '{"hide":-4,"steer":"yes","card":1e9,"roads":"x","north":1,"zoom":"far"}');
  assert.deepEqual(store.display, { hide: null, steer: true, card: 2.5, roads: "all", north: false, zoom: 1, ground: "photo", satMap: false });
  mem.setItem(S.DISPLAY_KEY, "{broken");
  assert.equal(store.display.card, 2.5);
});
