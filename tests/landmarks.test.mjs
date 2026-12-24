import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const marks = JSON.parse(read("../src/landmarks/landmarks.json"));
const manifest = JSON.parse(read("../public/data/manifest.json"));

const CATS = ["monument", "temple", "church", "mosque", "station", "water", "park", "learning", "culture", "market", "civic", "bridge", "industry"];
const V1 = `marina labour lighthouse vivekanandar mgr anna napier university chepauk warmemorial fort highcourt central ripon
  egmore museum omandurar lic spencer parthasarathy kapaleeshwarar santhome valluvar semmozhi tnagar vadapalani cmbt annatower
  kathipara mount airport guindypark library iitm phoenix tidel elliots banyan marundeeswarar kasimedu port`.split(/\s+/);

/** World metres from the origin: x east, z south. */
const xz = (l) => [(l.lon - 80.2825) * 108446, -(l.lat - 13.05) * 110620];
const points = marks.map(xz);

test("ids are unique, short and lowercase, and every version 1 id is kept", () => {
  const ids = marks.map((l) => l.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[a-z][a-z0-9_]{1,23}$/, id);
  assert.equal(V1.length, 41);
  for (const id of V1) assert.ok(ids.includes(id), `missing ${id}`);
  assert.ok(marks.length >= 240, `${marks.length} landmarks`);
});

test("every entry has the required fields with valid values", () => {
  for (const l of marks) {
    for (const k of ["id", "en", "ta", "blurb", "cat"]) assert.ok(typeof l[k] === "string" && l[k].trim() === l[k] && l[k], `${l.id}.${k}`);
    for (const k of ["lon", "lat", "h", "r", "rank"]) assert.ok(Number.isFinite(l[k]), `${l.id}.${k}`);
    assert.ok(CATS.includes(l.cat), `${l.id} cat ${l.cat}`);
    assert.ok([1, 2, 3].includes(l.rank), `${l.id} rank ${l.rank}`);
    assert.ok(l.h > 0 && l.h <= 80, `${l.id} h ${l.h}`);
    assert.ok(l.r >= 100 && l.r <= 500, `${l.id} r ${l.r}`);
    assert.ok(l.en.length <= 30, `${l.id} name too long: ${l.en}`);
    assert.match(l.ta, /[\u0b85-\u0bb9]/, `${l.id} Tamil`);
    assert.doesNotMatch(l.ta, /[A-Za-z]/, `${l.id} Latin letters in Tamil`);
    assert.ok(l.blurb.length >= 20 && l.blurb.length <= 110, `${l.id} blurb ${l.blurb.length}`);
    assert.ok(!l.blurb.includes("\u2014"), `${l.id} em dash`);
    if (l.model !== undefined) assert.equal(typeof l.model, "string", l.id);
    if (l.heading !== undefined) assert.ok(l.heading >= 0 && l.heading < 360, l.id);
    for (const p of l.suppress ?? []) assert.ok(p.length === 2 && p.every(Number.isFinite), `${l.id} suppress`);
  }
  assert.equal(new Set(marks.map((l) => l.blurb)).size, marks.length, "repeated blurb");
});

test("all lie within 14.8 km and no two are closer than 120 m", () => {
  points.forEach(([x, z], i) => {
    assert.ok(Math.hypot(x, z) <= 14800, `${marks[i].id} is too far out`);
    for (let j = 0; j < i; j++) {
      const d = Math.hypot(x - points[j][0], z - points[j][1]);
      assert.ok(d >= 120, `${marks[i].id} and ${marks[j].id} are ${Math.round(d)} m apart`);
    }
  });
});

test("there is always a landmark near a built-up tile", () => {
  // Tiles under this size hold few or no buildings: sea, marsh, runway or fields.
  const BUILT_BYTES = 6000;
  const gaps = [];
  for (const key of manifest.tiles) {
    const [ix, iz] = key.split("_").map(Number);
    const x = ix * 1000 + 500, z = iz * 1000 + 500;
    if (Math.hypot(x, z) > 14000) continue;
    if (statSync(new URL(`../public/data/tiles/${key}.bin`, import.meta.url)).size < BUILT_BYTES) continue;
    gaps.push({ key, d: Math.min(...points.map(([px, pz]) => Math.hypot(x - px, z - pz))) });
  }
  assert.ok(gaps.length > 250, `${gaps.length} built-up tiles`);
  gaps.sort((a, b) => a.d - b.d);
  assert.ok(gaps[gaps.length >> 1].d < 900, `median ${Math.round(gaps[gaps.length >> 1].d)} m`);
  const far = gaps.filter((g) => g.d > 1500).map((g) => `${g.key} ${Math.round(g.d)}`);
  assert.deepEqual(far, []);
});
