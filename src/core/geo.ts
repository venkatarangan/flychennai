/** World frame: +X east, +Z south, +Y up, metres. Origin is on Marina Beach. */
export const ORIGIN = { lon: 80.2825, lat: 13.05 } as const;
export const M_PER_DEG_LON = 108446;
export const M_PER_DEG_LAT = 110620;
export const TILE = 1000;
/** Playable radius around the origin, metres. */
export const WORLD_RADIUS = 15000;

export const lonToX = (lon: number) => (lon - ORIGIN.lon) * M_PER_DEG_LON;
export const latToZ = (lat: number) => -(lat - ORIGIN.lat) * M_PER_DEG_LAT;
export const xToLon = (x: number) => ORIGIN.lon + x / M_PER_DEG_LON;
export const zToLat = (z: number) => ORIGIN.lat - z / M_PER_DEG_LAT;
export const tileKey = (ix: number, iz: number) => `${ix}_${iz}`;
export const tileIndex = (v: number) => Math.floor(v / TILE);

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
