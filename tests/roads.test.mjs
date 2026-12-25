import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { roadFade, roadText } from "../src/landmarks/RoadNames.ts";

const file = JSON.parse(readFileSync(new URL("../public/data/roads.json", import.meta.url), "utf8"));

test("roads.json holds well-formed names and places inside the map", () => {
  assert.equal(file.at.length % 7, 0);
  assert.ok(file.names.length > 4000 && file.at.length / 7 > 8000);
  for (const n of file.names) {
    assert.ok(n[0] || n[1], "a name in one language at least");
    assert.ok(!/[<>{}]|https?:/.test(n.join("")), n.join("|"));
    if (n[1]) assert.match(n[1], /[\u0b80-\u0bff]/);
  }
  for (let i = 0; i < file.at.length; i += 7) {
    const [name, x1, z1, x2, z2, size, rank] = file.at.slice(i, i + 7);
    const room = Math.hypot(x2 - x1, z2 - z1);
    assert.ok(file.names[name] && Math.hypot(x1, z1) < 17000 && room >= 5 && room < 6000 && size > 20 && size < 80 && rank >= 0 && rank <= 2, `piece ${i / 7}: ${file.at.slice(i, i + 7)}`);
  }
});

test("well-known roads are there, in both languages", () => {
  const has = (en) => file.names.find((n) => n[0] === en);
  for (const en of ["Anna Salai", "Uttamar Gandhi Salai", "Pantheon Road", "Taramani Link Road"]) assert.ok(has(en), en);
  assert.ok(has("Uttamar Gandhi Salai")[1]);
});

test("small streets go first as the drone climbs, and the choice is kept to", () => {
  assert.deepEqual([0, 1, 2].map((r) => roadFade(r, 40, "all")), [1, 1, 1]);
  assert.deepEqual([0, 1, 2].map((r) => roadFade(r, 110, "all")), [1, 1, 0]);
  assert.deepEqual([0, 1, 2].map((r) => roadFade(r, 300, "all")), [0, 0, 0]);
  assert.deepEqual([0, 1, 2].map((r) => roadFade(r, 40, "main")), [1, 1, 0]);
  assert.equal(roadFade(0, 40, "off"), 0);
});

test("roads are named in English, unless only Tamil is wanted or known", () => {
  const anna = ["Anna Salai", "அண்ணா சாலை"];
  assert.equal(roadText(anna, "both"), "Anna Salai");
  assert.equal(roadText(anna, "en"), "Anna Salai");
  assert.equal(roadText(anna, "ta"), "அண்ணா சாலை");
  assert.equal(roadText(["Smith Road"], "ta"), "Smith Road");
  assert.equal(roadText(["", "தேரடி தெரு"], "both"), "தேரடி தெரு");
});
