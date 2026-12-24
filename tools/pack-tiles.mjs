/** Bundles dist/data/tiles into 4 x 4 tile packs, as base64 JSON, for hosts that
 *  limit the number of files or refuse binary ones. GitHub Pages does not need this.
 *  Usage: npm run build && node tools/pack-tiles.mjs <output folder> */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
const out = process.argv[2], PACK = 4;
if (!out) throw new Error("Give an output folder");
cpSync("dist", out, { recursive: true });
rmSync(`${out}/data/tiles`, { recursive: true });
mkdirSync(`${out}/data/packs`, { recursive: true });
const groups = new Map();
for (const f of readdirSync("dist/data/tiles")) {
  const [ix, iz] = f.replace(".bin", "").split("_").map(Number);
  const k = `${Math.floor(ix / PACK)}_${Math.floor(iz / PACK)}`;
  groups.set(k, [...(groups.get(k) ?? []), { ix, iz, data: readFileSync(`dist/data/tiles/${f}`) }]);
}
for (const [k, list] of groups) {
  const head = Buffer.alloc(4 + list.length * 12);
  head.writeUInt32LE(list.length, 0);
  let at = head.length;
  list.forEach((t, i) => {
    const o = 4 + i * 12;
    head.writeInt16LE(t.ix, o); head.writeInt16LE(t.iz, o + 2);
    head.writeUInt32LE(at, o + 4); head.writeUInt32LE(t.data.length, o + 8);
    at += t.data.length;
  });
  writeFileSync(`${out}/data/packs/p${k}.json`, JSON.stringify({ b64: Buffer.concat([head, ...list.map((t) => t.data)]).toString("base64") }));
}
const man = JSON.parse(readFileSync(`${out}/data/manifest.json`, "utf8"));
writeFileSync(`${out}/data/manifest.json`, JSON.stringify({ ...man, pack: PACK }));
console.log(groups.size, "packs");
