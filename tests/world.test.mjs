import test from "node:test";
import assert from "node:assert/strict";
import { FineCache } from "../src/world/satellite.ts";

const info = { dir: "sat5", res: 5, chunk: 4000, x0: -16000, z0: -16000, n: 8 };

/** fetch and createImageBitmap stand-ins that record what was asked for and what was closed */
function fake(status = () => 200) {
  const log = { urls: [], closed: [] };
  globalThis.fetch = async (url) => {
    log.urls.push(url);
    const s = status(url);
    return { ok: s === 200, status: s, blob: async () => url };
  };
  globalThis.createImageBitmap = async (url) => {
    const img = { url, width: 816, close() { this.width = 0; log.closed.push(url); } };
    return img;
  };
  return log;
}

test("a tile reads the one chunk it lies in, placed with its border", async () => {
  const log = fake();
  const got = await new FineCache("./data/", info).forTile(-1, -1);
  assert.deepEqual(log.urls, ["./data/sat5/3_3.webp"]);
  assert.equal(got.length, 1);
  assert.deepEqual([got[0].x0, got[0].z0], [-4040, -4040]);
});

test("outside the covered square, and chunks not listed, nothing is fetched", async () => {
  const log = fake();
  assert.equal((await new FineCache("", info).forTile(16, 0)).length, 0);
  assert.equal((await new FineCache("", { ...info, have: ["0_0"] }).forTile(0, 0)).length, 0);
  assert.equal(log.urls.length, 0);
});

test("at most ten chunks are kept, the least recently used closed first", async () => {
  const log = fake(), cache = new FineCache("", info);
  for (let k = 0; k < 10; k++) await cache.forTile(-16 + 4 * (k % 8), k < 8 ? 0 : 4);
  await cache.forTile(-16, 0); // chunk 0 is now the freshest
  assert.equal(log.urls.length, 10);
  await cache.forTile(0, 4);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(log.closed, ["sat5/1_4.webp"]);
});

test("a missing chunk is remembered, a failed one is asked for again", async () => {
  let code = 404;
  const log = fake(() => code), cache = new FineCache("", info);
  assert.equal((await cache.forTile(0, 0)).length, 0);
  await cache.forTile(0, 0);
  assert.equal(log.urls.length, 1);
  code = 503;
  await cache.forTile(4, 0);
  code = 200;
  assert.equal((await cache.forTile(4, 0)).length, 1);
});
