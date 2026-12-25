/** Fetches, gunzips and builds tiles off the main thread. */
import { gunzipIfNeeded, Sections } from "./decode";
import { buildGeometry } from "./build";
import { oceanMask, paintTile } from "./paint";
import { FineCache, readSat, type FineChunk, type FineInfo, type MakeCanvas, type SatInfo } from "./satellite";
import type { FromWorker, ToWorker, TileGeo } from "./protocol";

const post = (m: FromWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
const make: MakeCanvas = (w, h) => new OffscreenCanvas(w, h);
const canPaint = (() => {
  try { return !!new OffscreenCanvas(4, 4).getContext("2d") && typeof Path2D !== "undefined"; } catch { return false; }
})();

let dataBase = "./data/";
let satCore: ImageBitmap | null = null;
let satInfo: SatInfo | null = null;
let fineInfo: FineInfo | null = null;
let fineCache: FineCache | null = null;
let ready: Promise<void> = Promise.resolve();
const cache = new Map<string, ArrayBuffer>(); // decompressed tiles, for re-painting at another LOD
const aborts = new Map<number, AbortController>();

async function image(file: string) {
  const res = await fetch(dataBase + file);
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return createImageBitmap(await res.blob());
}

async function init(m: Extract<ToWorker, { type: "init" }>) {
  dataBase = m.dataBase;
  satInfo = m.satCore;
  fineInfo = m.satFine;
  if (fineInfo && canPaint) fineCache = new FineCache(dataBase, fineInfo);
  pack = m.pack;
  let wide: ImageBitmap | null = null;
  let ocean: Uint8Array | null = null;
  const oceanSize = 1100;
  const warn = (e: unknown) => { console.warn("[world]", String(e)); return null; };
  [satCore, wide] = await Promise.all([
    m.satCore && canPaint ? image(m.satCore.file).catch(warn) : Promise.resolve(null),
    m.satWide ? image(m.satWide.file).catch(warn) : Promise.resolve(null),
  ]);
  if (wide && canPaint) ocean = oceanMask(wide, make, oceanSize);
  post({ type: "ready", canPaint, wide, ocean, oceanSize }, [...(wide ? [wide] : []), ...(ocean ? [ocean.buffer] : [])]);
}

async function get(file: string, signal?: AbortSignal) {
  const res = await fetch(dataBase + file, { signal });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.arrayBuffer();
}

/** Hosts that limit the number of files get tiles in square bundles (tools/pack-tiles.mjs). */
let pack = 0;
const packs = new Map<string, Promise<ArrayBuffer>>();
async function getPack(name: string) {
  const res = await fetch(dataBase + name);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  const text = atob((await res.json()).b64), out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  return out.buffer;
}
async function fromPack(key: string) {
  const [ix, iz] = key.split("_").map(Number);
  const name = `packs/p${Math.floor(ix / pack)}_${Math.floor(iz / pack)}.json`;
  let p = packs.get(name);
  if (p) packs.delete(name);
  else { p = getPack(name); p.catch(() => packs.delete(name)); }
  packs.set(name, p);
  if (packs.size > 14) packs.delete(packs.keys().next().value!);
  const buf = await p, v = new DataView(buf);
  for (let i = 0, n = v.getUint32(0, true); i < n; i++) {
    const o = 4 + i * 12;
    if (v.getInt16(o, true) === ix && v.getInt16(o + 2, true) === iz) {
      const at = v.getUint32(o + 4, true);
      return buf.slice(at, at + v.getUint32(o + 8, true));
    }
  }
  throw new Error(`tile ${key} is not in ${name}`);
}

async function load(key: string, signal: AbortSignal) {
  let buf = cache.get(key);
  if (buf) { cache.delete(key); cache.set(key, buf); return buf; }
  buf = await gunzipIfNeeded(pack ? await fromPack(key) : await get(`tiles/${key}.bin`, signal));
  cache.set(key, buf);
  if (cache.size > 110) cache.delete(cache.keys().next().value!);
  return buf;
}

async function tile(m: Extract<ToWorker, { type: "tile" }>) {
  const ac = new AbortController();
  aborts.set(m.id, ac);
  try {
    await ready;
    const buf = await load(`${m.ix}_${m.iz}`, ac.signal);
    const fine: FineChunk[] = m.fine && fineCache ? await fineCache.forTile(m.ix, m.iz) : [];
    // let queued cancel messages run before the expensive part
    await new Promise((r) => setTimeout(r, 0));
    ac.signal.throwIfAborted();
    const t0 = performance.now();
    const s = new Sections(buf);
    const transfer: Transferable[] = [];
    const sat = canPaint ? readSat(satCore, satInfo, fine, fineInfo?.res ?? 0, m.ix, m.iz, make) : null;
    let geo: TileGeo | null = null;
    if (m.geo) {
      geo = buildGeometry(s, m.ix, m.iz, sat);
      for (const a of [geo.terrain, geo.bVerts, geo.bInfo, geo.bIndex, geo.pIndex, geo.dPos, geo.dCol, geo.grid]) if (a) transfer.push(a.buffer);
      for (const t of [geo.broad, geo.palm, geo.tanks, geo.rooms, geo.boats, geo.stalls]) transfer.push(t.matrices.buffer, t.colors.buffer);
    }
    let ground: ImageBitmap | null = null, mask: ImageBitmap | null = null, raw: ArrayBuffer | null = null;
    if (canPaint) {
      const painted = paintTile(s, m.ix, m.iz, m.tex, m.mask, sat, make, m.photo);
      ground = (painted.ground as OffscreenCanvas).transferToImageBitmap();
      mask = (painted.mask as OffscreenCanvas).transferToImageBitmap();
      transfer.push(ground, mask);
    } else {
      raw = buf.slice(0);
      transfer.push(raw);
    }
    post({ type: "tile", id: m.id, geo, ground, mask, raw, ms: performance.now() - t0 }, transfer);
  } catch (e) {
    post({ type: "fail", id: m.id, error: String(e), cancelled: ac.signal.aborted });
  } finally {
    aborts.delete(m.id);
  }
}

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === "init") ready = init(m);
  else if (m.type === "drop-fine") fineCache?.clear();
  else if (m.type === "cancel") aborts.get(m.id)?.abort();
  else void tile(m);
};
