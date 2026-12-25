import test from "node:test";
import assert from "node:assert/strict";
import { Drone } from "../src/flight/Drone.ts";

const flat = { groundHeight: () => 0, obstacleHeight: () => 0 };
const state = (o = {}) => ({ x: 0, y: 40, z: 0, heading: 0, speed: 0, targetSpeed: 0, climb: 0, pitch: 0, roll: 0, ...o });
const input = (o = {}) => ({ turn: 0, throttle: 0, climb: 0, boost: false, brake: false, lookX: 0, lookY: 0, ...o });
const run = (d, secs, inp, world = flat, fps = 60, each) => {
  for (let i = 0; i < Math.round(secs * fps); i++) { d.update(1 / fps, inp, world); each?.(d); }
};

test("throttle raises speed, which holds after release", () => {
  const d = new Drone(state());
  run(d, 1.5, input({ throttle: 1 }));
  assert.ok(Math.abs(d.state.targetSpeed - 21) < 0.5);
  run(d, 6, input());
  assert.ok(Math.abs(d.state.speed - 21) < 0.5, `speed ${d.state.speed}`);
  run(d, 10, input({ throttle: 1 }));
  assert.equal(d.state.targetSpeed, 40);
});

test("a set speed is clamped, held and can be stopped", () => {
  const d = new Drone(state());
  d.setTargetSpeed(20);
  run(d, 6, input());
  assert.equal(d.state.targetSpeed, 20);
  assert.ok(Math.abs(d.state.speed - 20) < 0.5, `speed ${d.state.speed}`);
  d.setTargetSpeed(1000);
  assert.equal(d.state.targetSpeed, 40);
  d.setTargetSpeed(NaN);
  assert.equal(d.state.targetSpeed, 40);
  d.setTargetSpeed(-5);
  assert.equal(d.state.targetSpeed, 0);
  run(d, 8, input());
  assert.ok(d.state.speed < 0.5, `speed ${d.state.speed}`);
});

test("boost goes to 90 and falls back", () => {
  const d = new Drone(state({ speed: 40, targetSpeed: 40 }));
  run(d, 6, input({ boost: true }));
  assert.ok(d.state.speed > 85 && d.state.speed <= 90);
  run(d, 8, input());
  assert.ok(Math.abs(d.state.speed - 40) < 1);
});

test("brake bleeds to a hover quickly", () => {
  const d = new Drone(state({ speed: 40, targetSpeed: 40 }));
  run(d, 2.5, input({ brake: true }));
  assert.ok(d.state.speed < 0.5, `speed ${d.state.speed}`);
  assert.equal(d.state.targetSpeed, 0);
});

test("altitude floor and ceiling", () => {
  const hill = { groundHeight: () => 20, obstacleHeight: () => 20 };
  const d = new Drone(state({ y: 80 }));
  run(d, 20, input({ climb: -1 }), hill);
  assert.ok(Math.abs(d.state.y - 23) < 0.05, `y ${d.state.y}`);
  assert.ok(Math.abs(d.agl - 3) < 0.05);
  run(d, 80, input({ climb: 1 }), hill);
  assert.equal(d.state.y, 600);
});

for (const fps of [15, 20, 60, 144]) {
  for (const [name, h, dist] of [["far", 60, 500], ["close", 60, 45]]) {
    test(`never penetrates a ${name} tower at 90 m/s, ${fps} fps`, () => {
      // 6 m thick wall-like tower across the path to the north.
      const tower = {
        groundHeight: () => 0,
        obstacleHeight: (x, z) => (Math.abs(x) < 8 && z < -dist && z > -dist - 6 ? h : 0),
      };
      const d = new Drone(state({ y: 8, speed: 90, targetSpeed: 40 }));
      let avoided = false;
      run(d, 14, input({ boost: true }), tower, fps, (d) => {
        const s = d.state;
        avoided ||= d.avoiding;
        const top = tower.obstacleHeight(s.x, s.z);
        assert.ok(s.y >= top + 2.99 || top === 0, `inside at z=${s.z} y=${s.y}`);
      });
      assert.ok(avoided);
      assert.ok(d.state.z < -dist - 20, `did not get past: z=${d.state.z}`);
      assert.ok(d.state.y >= h + 3, "does not descend afterwards");
    });
  }
}

test("a late-loading building lifts the drone out without sideways jumps", () => {
  const box = { groundHeight: () => 0, obstacleHeight: (x, z) => (Math.hypot(x, z) < 20 ? 50 : 0) };
  const d = new Drone(state({ y: 10 }));
  run(d, 4, input(), box);
  assert.ok(d.state.y >= 53 - 0.01);
  assert.equal(d.state.x, 0);
});

for (const boost of [false, true]) {
  test(`world edge turns the drone home (boost ${boost})`, () => {
    const d = new Drone(state({ z: -14000, speed: 40, targetSpeed: 40 }));
    let warned = false, max = 0;
    run(d, 40, input({ boost }), flat, 60, (d) => {
      warned ||= d.nearEdge;
      max = Math.max(max, Math.hypot(d.state.x, d.state.z));
    });
    assert.ok(warned);
    assert.ok(max <= 15000 + 1e-6, `max ${max}`);
    assert.ok(Math.cos(d.state.heading) < 0, "now heading south");
  });
}

test("heading wraps into 0..2pi and turn rate falls with speed", () => {
  const d = new Drone(state({ heading: -0.1 }));
  assert.ok(d.state.heading > 6);
  run(d, 12, input({ turn: 1 }), flat, 60, (d) => assert.ok(d.state.heading >= 0 && d.state.heading < Math.PI * 2));
  const rate = (v) => {
    const d = new Drone(state({ speed: v, targetSpeed: v }));
    run(d, 1, input({ turn: 1 }));
    const a = d.state.heading;
    run(d, 1, input({ turn: 1 }));
    return ((d.state.heading - a + Math.PI * 2) % (Math.PI * 2)) * 180 / Math.PI;
  };
  assert.ok(Math.abs(rate(0) - 75) < 2);
  assert.ok(Math.abs(rate(40) - 35) < 2);
});

test("dense city at speed stays outside every block", () => {
  const h = (x, z) => {
    const i = Math.floor(x / 30), k = Math.floor(z / 30);
    if (x - i * 30 > 20 || z - k * 30 > 20) return 0;
    return 5 + Math.abs((i * 73 + k * 151) % 60);
  };
  const city = { groundHeight: () => 0, obstacleHeight: h };
  const d = new Drone(state({ y: 6, speed: 40, targetSpeed: 40 }));
  run(d, 30, input({ turn: 0.4, climb: -1, boost: true }), city, 30, (d) => {
    const s = d.state, t = h(s.x, s.z);
    assert.ok(t === 0 ? s.y >= 2.99 : s.y >= t + 2.99);
  });
});

test("climbs and descends faster high up, and gently near the ground", () => {
  const flat = { groundHeight: () => 0, obstacleHeight: () => 0 };
  const rate = (y, climb) => {
    const d = new Drone(state({ y }));
    for (let i = 0; i < 90; i++) d.update(1 / 60, input({ climb }), flat);
    return Math.abs(d.state.climb);
  };
  assert.ok(rate(30, 1) < 16, "slow near the ground");
  assert.ok(rate(400, 1) > 30, "fast high up");
  assert.ok(rate(400, -1) > 30, "and on the way down");
});
