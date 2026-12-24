/** Fetches, gunzips and builds tiles off the main thread. */
import { gunzipIfNeeded, Sections } from "./decode";
import { buildGeometry } from "./build";
import { oceanMask, paintTile, type SatInfo, type MakeCanvas } from "./paint";
import type { FromWorker, ToWorker, TileGeo } from "./protocol";

const post = (m: FromWorker, t: Transferable[] = []) => (self as unknown as Worker).postMessage(m, t);
const make: MakeCanvas = (w, h) => new OffscreenCanvas(w, h);
const canPaint = (() => {
  try { return !!new OffscreenCanvas(4, 4).getContext("2d") && typeof Path2D !== "undefined"; } catch { return false; }
})();

let dataBase = "./data/";
let satCore: ImageBitmap | null = null;
let satInfo: SatInfo | null = null;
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

async function load(key: string, signal: AbortSignal) {
  let buf = cache.get(key);
  if (buf) { cache.delete(key); cache.set(key, buf); return buf; }
  const res = await fetch(`${dataBase}tiles/${key}.bin`, { signal });
  if (!res.ok) throw new Error(`tile ${key}: ${res.status}`);
  buf = await gunzipIfNeeded(await res.arrayBuffer());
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
    // let queued cancel messages run before the expensive part
    await new Promise((r) => setTimeout(r, 0));
    ac.signal.throwIfAborted();
    const t0 = performance.now();
    const s = new Sections(buf);
    const transfer: Transferable[] = [];
    let geo: TileGeo | null = null;
    if (m.geo) {
      geo = buildGeometry(s, m.ix, m.iz);
      for (const a of [geo.terrain, geo.bVerts, geo.bInfo, geo.bIndex, geo.pIndex, geo.dPos, geo.dCol, geo.grid]) if (a) transfer.push(a.buffer);
      for (const t of [geo.broad, geo.palm, geo.tanks, geo.rooms, geo.boats, geo.stalls]) transfer.push(t.matrices.buffer, t.colors.buffer);
    }
    let ground: ImageBitmap | null = null, mask: ImageBitmap | null = null, raw: ArrayBuffer | null = null;
    if (canPaint) {
      const painted = paintTile(s, m.ix, m.iz, m.tex, m.mask, satCore, satInfo, make);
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
  else if (m.type === "cancel") aborts.get(m.id)?.abort();
  else void tile(m);
};
