/** FCT1 tile container, see docs/DESIGN.md. */
type Arr = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Float32Array;
const CTORS = [null, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Float32Array] as const;

export class Sections {
  private map = new Map<number, Arr>();
  constructor(buf: ArrayBuffer) {
    const dv = new DataView(buf);
    if (buf.byteLength < 8 || dv.getUint32(0, true) !== 0x31544346) throw new Error("not an FCT1 tile");
    const n = dv.getUint32(4, true);
    for (let i = 0; i < n; i++) {
      const o = 8 + i * 12;
      const C = CTORS[dv.getUint16(o + 2, true)];
      if (!C) continue;
      this.map.set(dv.getUint16(o, true), new C(buf, dv.getUint32(o + 8, true), dv.getUint32(o + 4, true)));
    }
  }
  get<T extends Arr>(id: number, C: { new (n: number): T }): T {
    return (this.map.get(id) as T | undefined) ?? new C(0);
  }
}

export async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const h = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
  if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

/** Bilinear terrain lookup; lx,lz in metres from the tile's north-west corner. */
export function sampleTerrain(t: Float32Array, lx: number, lz: number): number {
  const fx = Math.min(31.999, Math.max(0, lx / 31.25));
  const fz = Math.min(31.999, Math.max(0, lz / 31.25));
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j;
  const a = t[j * 33 + i], b = t[j * 33 + i + 1], c = t[(j + 1) * 33 + i], d = t[(j + 1) * 33 + i + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
