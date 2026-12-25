/** Messages between World (main thread) and tile.worker.ts. */
import type { FineInfo, SatInfo } from "./satellite";

export interface TreeData { matrices: Float32Array; colors: Float32Array; count: number }

export interface TileGeo {
  terrain: Float32Array;            // 33x33 heights, metres
  minY: number; maxY: number;
  bVerts: Int16Array;               // x,y,z,heightAboveGround in 0.05 m units
  bInfo: Uint8Array;                // seed, kind|roofFlag, totalHeight dm hi, lo
  bIndex: Uint32Array;
  pIndex: Uint32Array;              // parapets, drawn only nearby
  /** index count when drawing all, the larger half, the largest fifth */
  bLod: [number, number, number];
  bCount: number;
  dPos: Float32Array | null;        // deck triangles (non indexed), tile-local metres
  dCol: Uint8Array | null;
  broad: TreeData; palm: TreeData;
  tanks: TreeData; rooms: TreeData; // roof furniture, same instance layout
  boats: TreeData; stalls: TreeData; // on the beach
  grid: Int16Array;                 // obstacle tops, dm
}

export type ToWorker =
  | { type: "init"; dataBase: string; satCore: SatInfo | null; satWide: SatInfo | null; satFine: FineInfo | null; pack: number }
  | { type: "tile"; id: number; ix: number; iz: number; tex: number; mask: number; geo: boolean; fine: boolean; photo: boolean }
  | { type: "cancel"; id: number }
  | { type: "drop-fine" };

export type FromWorker =
  | { type: "ready"; canPaint: boolean; wide: ImageBitmap | null; ocean: Uint8Array | null; oceanSize: number }
  | { type: "tile"; id: number; geo: TileGeo | null; ground: ImageBitmap | null; mask: ImageBitmap | null; raw: ArrayBuffer | null; ms: number }
  | { type: "fail"; id: number; error: string; cancelled: boolean };

export const GRID_CELL = 4;
export const GRID_MARGIN = 64;
export const GRID_N = Math.ceil((1000 + 2 * GRID_MARGIN) / GRID_CELL);
