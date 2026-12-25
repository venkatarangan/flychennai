import test from "node:test";
import assert from "node:assert/strict";
import { AutoHide } from "../src/ui/autohide.ts";

/** Runs the clock in 50 ms frames from a to b. */
const run = (h, a, b, busy = false) => { for (let t = a; t <= b; t += 50) h.tick(t, busy); };
const hiddenOne = () => { const h = new AutoHide(); h.show(0); run(h, 0, 5100); assert.ok(h.hidden); return h; };

test("fades after five idle seconds, and never when off or busy", () => {
  const h = new AutoHide();
  h.show(0); run(h, 0, 4900); assert.equal(h.hidden, false);
  run(h, 4950, 5100); assert.equal(h.hidden, true);
  const off = new AutoHide(); off.idleMs = 0; run(off, 0, 20000); assert.equal(off.hidden, false);
  const busy = new AutoHide(); run(busy, 0, 20000, true); assert.equal(busy.hidden, false);
});

test("fades after three seconds of steering, with the finger still down, and stays hidden after", () => {
  const h = new AutoHide();
  h.show(0); h.press(1, "fly", 0, 0, 0); run(h, 0, 2900); assert.equal(h.hidden, false);
  run(h, 2950, 3100); assert.equal(h.hidden, true);
  h.lift(1, 3200); run(h, 3200, 4000); assert.equal(h.hidden, true);
  h.press(2, "fly", 9, 9, 4100); run(h, 4100, 6000); h.lift(2, 6000); assert.equal(h.hidden, true, "the other stick does not wake it");
});

test("steering in short dabs still lets the controls fade", () => {
  const h = new AutoHide();
  h.show(0);
  for (let t = 0; t < 7000; t += 400) { h.press(1, "fly", 0, 0, t); run(h, t, t + 200); h.lift(1, t + 200); run(h, t + 250, t + 350); }
  assert.equal(h.hidden, true);
});

test("a tap brings them back without pressing anything, even while steering", () => {
  const h = hiddenOne();
  h.press(1, "fly", 0, 0, 6000);
  h.press(2, "view", 100, 100, 6100); h.lift(2, 6200);
  assert.equal(h.hidden, false);
  assert.equal(h.asleep(6300), true, "buttons ignore the same tap");
  assert.equal(h.asleep(6600), false);
});

test("holding still brings them back once; dragging to look does not", () => {
  const h = hiddenOne();
  h.press(1, "view", 0, 0, 6000); run(h, 6000, 6700); assert.equal(h.hidden, false);
  assert.equal(h.asleep(8000), true, "until the finger lifts");
  run(h, 6750, 12000); assert.equal(h.hidden, true, "a resting finger does not keep them up");
  h.lift(1, 12000);
  h.press(2, "view", 0, 0, 13000); h.move(2, 60, 0); run(h, 13000, 14000); h.lift(2, 14000);
  assert.equal(h.hidden, true);
});

test("a finger on another control keeps everything up", () => {
  const h = new AutoHide();
  h.show(0); h.press(1, "control", 0, 0, 1000); run(h, 1000, 20000); assert.equal(h.hidden, false);
  h.lift(1, 20000); run(h, 20000, 25200); assert.equal(h.hidden, true);
});

test("with steering left out, a held stick keeps the controls up until it is let go", () => {
  const h = new AutoHide();
  h.steerMs = 0;
  h.show(0); h.press(1, "fly", 0, 0, 1000); run(h, 1000, 15000); assert.equal(h.hidden, false);
  h.lift(1, 15000); run(h, 15000, 19900); assert.equal(h.hidden, false);
  run(h, 19950, 20200); assert.equal(h.hidden, true);
});
