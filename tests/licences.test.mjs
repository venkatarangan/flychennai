import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the licence text of every library in the game ships with it", () => {
  const flat = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\s+/g, " ").trim();
  const shipped = flat("public/licences.txt");
  assert.ok(shipped.includes(flat("LICENSE")), "FlyChennai");
  for (const name of Object.keys(JSON.parse(flat("package.json")).dependencies)) {
    assert.ok(shipped.includes(flat(`node_modules/${name}/LICENSE`)), name);
  }
});
