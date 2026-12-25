import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { Circle, surprise } from "../src/flight/Circle.ts";
import { Drone } from "../src/flight/Drone.ts";
import { gameLink, mapLink, sharedId, wikipediaLink } from "../src/landmarks/links.ts";

const places = JSON.parse(fs.readFileSync(new URL("../src/landmarks/landmarks.json", import.meta.url)));
const flat = { groundHeight: () => 0, obstacleHeight: () => 0 };
const none = { turn: 0, throttle: 0, climb: 0, boost: false, brake: false, lookX: 0, lookY: 0 };

for (const radius of [70, 110, 150]) for (const heading of [0, 0.4]) {
  test(`flies in and keeps a steady circle of ${radius} m (heading ${heading})`, () => {
    const c = new Circle("a", 0, 0, radius), d = new Drone({ x: 0, z: 350, y: 100, heading, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0 });
    let near = Infinity, far = 0, round = 0, last = 0;
    for (let i = 0; i < 30 * 200; i++) {
      const way = c.steer(d.state);
      d.setTargetSpeed(c.speed(d.state));
      d.update(1 / 30, { ...none, turn: way.turn }, flat);
      const a = Math.atan2(d.state.x, d.state.z), r = Math.hypot(d.state.x, d.state.z);
      if (i > 30 * 80) { near = Math.min(near, r); far = Math.max(far, r); round += Math.atan2(Math.sin(a - last), Math.cos(a - last)); }
      last = a;
    }
    assert.ok(near > radius * 0.7 && far < radius * 1.4, `${near.toFixed(0)} to ${far.toFixed(0)} m`);
    assert.ok(Math.abs(round) > Math.PI * 1.5, `went round ${round.toFixed(1)} rad`);
  });
}

test("steering takes over, looking around does not", () => {
  const c = new Circle("a", 0, 0, 100);
  assert.equal(c.taken({ ...none, lookX: 0.1 }), false); assert.equal(c.looking, false);
  assert.equal(c.taken({ ...none, turn: 0.5 }), true); assert.equal(c.taken({ ...none, brake: true }), true);
});

test("a surprise is a place not found yet, and not a recent one", () => {
  const list = [{ id: "a", rank: 1 }, { id: "b", rank: 2 }, { id: "c", rank: 3 }];
  for (let i = 0; i < 20; i++) assert.equal(surprise(list, { a: 1 }, ["b"], () => i / 20).id, "c");
  assert.ok(["a", "c"].includes(surprise(list, { a: 1, b: 1, c: 1 }, ["b"]).id));
  assert.ok(surprise(list, {}, ["a", "b", "c"], () => 0.9999).id);
});

test("every place has proper links, and its game link leads back to it", () => {
  const wiki = JSON.parse(fs.readFileSync(new URL("../src/landmarks/wiki.json", import.meta.url)));
  const ids = new Set(places.map((p) => p.id));
  for (const id of [...Object.keys(wiki.article), ...Object.keys(wiki.search)]) assert.ok(ids.has(id), id);
  for (const p of places) {
    assert.equal(new URL(wikipediaLink(p).url).hostname, "en.wikipedia.org");
    assert.equal(sharedId(new URL(gameLink(p)).hash), p.id);
    assert.ok(mapLink(p).endsWith(`${p.lat},${p.lon}`));
  }
  assert.equal(sharedId("#<b>"), ""); assert.equal(sharedId(""), "");
});
