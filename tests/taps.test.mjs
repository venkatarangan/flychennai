import test from "node:test";
import assert from "node:assert/strict";
import { Taps } from "../src/flight/taps.ts";

const tap = (t, x, y, at, id = 1) => { t.press(id, x, y, at); return t.lift(id, at + 80); };

test("two quick taps close together are a double tap, and a third starts again", () => {
  const t = new Taps();
  assert.equal(tap(t, 100, 100, 0), null);
  assert.equal(tap(t, 110, 95, 250), "double");
  assert.equal(tap(t, 110, 95, 500), null);
});

test("slow, far apart or dragged taps are not", () => {
  const t = new Taps();
  tap(t, 100, 100, 0); assert.equal(tap(t, 100, 100, 600), null);
  t.clear(); tap(t, 100, 100, 0); assert.equal(tap(t, 200, 100, 250), null);
  t.clear(); tap(t, 100, 100, 0); t.press(1, 100, 100, 200); t.move(1, 130, 100); assert.equal(t.lift(1, 260), null);
});

test("a still finger is a long press, once, and lifting it is no tap", () => {
  const t = new Taps();
  t.press(1, 50, 50, 0); t.move(1, 54, 52);
  assert.equal(t.tick(500), null); assert.equal(t.tick(620), "hold"); assert.equal(t.tick(700), null);
  assert.equal(t.lift(1, 800), null); assert.equal(tap(t, 50, 50, 850), null);
});

test("looking around and pinching never stop the drone", () => {
  const t = new Taps();
  t.press(1, 50, 50, 0); t.move(1, 80, 50); assert.equal(t.tick(900), null); t.lift(1, 950);
  t.press(1, 50, 50, 1000); t.press(2, 90, 50, 1020); assert.equal(t.tick(2000), null);
  assert.equal(t.lift(1, 1100), null); assert.equal(t.lift(2, 1110), null);
});
