/** What is around the drone, for the sound: sea, parks and temples. Pure apart from reading the map picture. */
import { clamp } from "../core/geo.ts";
import type { Landmark, PlaceMood } from "../core/types.ts";

/** The colour build_imagery.py paints water on map.webp. */
const isWater = (r: number, g: number, b: number) => Math.abs(r - 126) < 30 && Math.abs(g - 196) < 24 && Math.abs(b - 213) < 24;

/**
 * Reads the shore off the map: for each row, walks west from the eastern edge while there is water,
 * so lakes and rivers inland do not count. Returns the shore's x at a given z.
 */
export function coastProfile(image: HTMLImageElement, map: { x0: number; z0: number; size: number }): ((z: number) => number) | null {
  const N = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = N;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(image, 0, 0, N, N);
  const px = g.getImageData(0, 0, N, N).data;
  const cell = map.size / N;
  const shore: number[] = [];
  for (let row = 0; row < N; row++) {
    let col = N - 1;
    for (; col >= 0; col--) {
      const i = (row * N + col) * 4;
      if (!isWater(px[i], px[i + 1], px[i + 2])) break;
    }
    shore.push(map.x0 + (col + 1) * cell);
  }
  return (z) => shore[clamp(Math.floor((z - map.z0) / cell), 0, N - 1)];
}

type Spot = { l: Landmark; x: number; z: number };

/** Each 0..1. Until the map has loaded the shore is taken to be at x = 100, as in version 1. */
export function placeMood(spots: Spot[], x: number, z: number, agl: number, coast: ((z: number) => number) | null): PlaceMood {
  const shore = coast ? coast(z) : 350;
  const low = clamp(1 - agl / 220, 0, 1);
  let green = 0, temple = 0;
  for (const s of spots) {
    const park = s.l.cat === "park";
    if (!park && s.l.cat !== "temple") continue;
    const reach = park ? 450 : 300;
    const d = Math.hypot(s.x - x, s.z - z) - s.l.r;
    const near = clamp(1 - d / reach, 0, 1);
    if (park) green = Math.max(green, near);
    else temple = Math.max(temple, near);
  }
  return { coast: clamp(1 - (shore - x) / 600, 0, 1), green: green * low, temple: temple * low };
}
