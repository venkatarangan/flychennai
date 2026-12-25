import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Finder } from "../src/landmarks/find.ts";
import { Travel } from "../src/flight/Travel.ts";
import { Drone } from "../src/flight/Drone.ts";

const json = (p) => JSON.parse(fs.readFileSync(new URL(p, import.meta.url)));
const places = json("../src/landmarks/landmarks.json"), areas = json("../public/data/areas.json"), roads = json("../public/data/roads.json");
const areaAt = (x, z) => areas.reduce((b, a) => { const d = Math.hypot(a.x - x, a.z - z) * (1 + 0.35 * a.rank); return d < b.d ? { d, en: a.en } : b; }, { d: Infinity, en: "" }).en;
const t0 = performance.now(), finder = new Finder(places, areas, roads, areaAt), built = performance.now() - t0;
const here = { x: 150, z: 500 }, first = (q) => finder.search(q, here)[0];

test("finds places, areas and roads, by common spellings and other names", () => {
  for (const [q, en, kind] of [
    ["kapaleeswarar", "Kapaleeshwarar Temple", "place"], ["marina", "Marina Beach", "place"], ["mount road", "Anna Salai", "road"], ["annasalai", "Anna Salai", "road"],
    ["anna salai", "Anna Salai", "road"], ["ecr", "East Coast Road", "road"], ["tidel", "Tidel Park", "place"], ["மெரினா", "Marina Beach", "place"], ["ripon", "Ripon Building", "place"],
    ["ttk rd", "TTK Road", "road"], ["cathedral road", "Cathedral Road", "road"], ["valuvar kottam", "Valluvar Kottam", "place"], ["mylapore", "Mylapore", "area"], ["arcot road", "Arcot Road", "road"],
  ]) { const r = first(q); assert.ok(r, q); assert.equal(`${r.en}/${r.kind}`, `${en}/${kind}`, q); }
  assert.equal(finder.search("zzqqx", here).length, 0);
});

test("streets that share a name are told apart by area", () => {
  const r = finder.search("gandhi street", here);
  assert.ok(new Set(r.filter((x) => x.en === "Gandhi Street").map((x) => x.area)).size > 3);
  assert.equal(finder.search("2nd street t nagar", here)[0].area, "T. Nagar");
  assert.ok(r.every((x) => Math.hypot(x.x, x.z) < 14400));
});

test("nothing typed gives the nearest places, and a search is quick", () => {
  const near = finder.search("", here).map((r) => Math.hypot(r.x - here.x, r.z - here.z));
  assert.ok(near[0] < 700 && near.every((d, i) => !i || d >= near[i - 1]));
  const t = performance.now(); for (const q of ["a", "an", "anna", "street", "2nd street"]) finder.search(q, here);
  assert.ok((performance.now() - t) / 5 < 60); assert.ok(built < 3000, `${built} ms`); console.log(`index ${built.toFixed(0)} ms`);
});

const flat = { groundHeight: () => 0, obstacleHeight: () => 0 }, none = { turn: 0, throttle: 0, climb: 0, boost: false, brake: false, lookX: 0, lookY: 0 };
for (const [label, x, z, short, along, start] of [["ahead", 0, -3000, 80, undefined, 45], ["behind", 300, 1500, 80, undefined, 300], ["a road", -900, -200, 0, 0.3, 20], ["already there", 20, -30, 80, undefined, 60]]) {
  test(`flies to a place ${label} at cruise speed and stops`, () => {
    const d = new Drone({ x: 0, z: 0, y: start, heading: 0, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0 }), t = new Travel({ name: "p", x, z, short, height: 70, mid: 10, along }, 20);
    let top = 0, s = 0;
    for (; s < 300 && !t.done; s += 1 / 30) { const w = t.steer(d.state); d.setTargetSpeed(w.speed); d.update(1 / 30, { ...none, turn: w.turn, climb: w.climb }, flat); top = Math.max(top, d.state.speed); }
    assert.ok(t.done, "arrived"); assert.ok(top < 20.5);
    if (label !== "already there") { assert.ok(Math.abs(t.left(d.state) - short) < 15, `${t.left(d.state)} m`); assert.ok(top > 15); }
    assert.ok(Math.abs(d.state.y - 70) < 8, `${d.state.y} m up`);
    if (along) assert.ok(Math.abs(Math.sin(d.state.heading - along)) < 0.1);
  });
}
