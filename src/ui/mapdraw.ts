/** Drawing on top of map.webp, shared by the minimap, the map screen and trip views. */
import { pathSegments } from "../storage/save.ts";
import type { MapInfo } from "./app.ts";

export interface View { cx: number; cz: number; scale: number; w: number; h: number }

export const toScreen = (v: View, x: number, z: number): [number, number] => [(x - v.cx) * v.scale + v.w / 2, (z - v.cz) * v.scale + v.h / 2];

export function drawMap(g: CanvasRenderingContext2D, map: MapInfo | null, v: View, photo = false): void {
  g.fillStyle = "#9cc9d6";
  g.fillRect(-v.w, -v.h, v.w * 3, v.h * 3);
  if (photo && map?.photo) { map.photo.draw(g, v); return; }
  if (!map?.image.complete || !map.image.naturalWidth) return;
  const [x, y] = toScreen(v, map.x0, map.z0);
  g.drawImage(map.image, x, y, map.size * v.scale, map.size * v.scale);
}

export function drawPath(g: CanvasRenderingContext2D, v: View, path: number[], width = 3, color = "#d9480f"): void {
  g.lineJoin = g.lineCap = "round";
  for (const [style, w] of [["#ffffff", width + 3], [color, width]] as const) {
    g.strokeStyle = style;
    g.lineWidth = w;
    g.beginPath();
    for (const seg of pathSegments(path)) {
      for (let i = 0; i < seg.length; i += 3) {
        const [x, y] = toScreen(v, seg[i], seg[i + 1]);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
    }
    g.stroke();
  }
}

export function drawDot(g: CanvasRenderingContext2D, x: number, y: number, r: number, found: boolean): void {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fillStyle = found ? "#FFCE00" : "#ffffff";
  g.fill();
  g.lineWidth = r < 3 ? 1 : r < 4 ? 1.5 : 2;
  g.strokeStyle = "#1F2A3A";
  g.stroke();
}

export function drawDrone(g: CanvasRenderingContext2D, x: number, y: number, angle: number, size = 11): void {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.75, size * 0.8);
  g.lineTo(0, size * 0.35);
  g.lineTo(-size * 0.75, size * 0.8);
  g.closePath();
  g.lineWidth = 4;
  g.strokeStyle = "#ffffff";
  g.stroke();
  g.fillStyle = "#1F2A3A";
  g.fill();
  g.restore();
}

/** A view that holds the whole path with a margin. */
export function fitPath(path: number[], w: number, hgt: number, pad = 24): View {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const seg of pathSegments(path)) {
    for (let i = 0; i < seg.length; i += 3) {
      x0 = Math.min(x0, seg[i]); x1 = Math.max(x1, seg[i]);
      z0 = Math.min(z0, seg[i + 1]); z1 = Math.max(z1, seg[i + 1]);
    }
  }
  if (!Number.isFinite(x0)) { x0 = x1 = z0 = z1 = 0; }
  const scale = Math.min((w - pad * 2) / Math.max(x1 - x0, 500), (hgt - pad * 2) / Math.max(z1 - z0, 500));
  return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, scale, w, h: hgt };
}

/** Sizes a canvas for the screen's pixel density and returns a context in CSS pixels. */
export function sizeCanvas(c: HTMLCanvasElement, w: number, hgt: number): CanvasRenderingContext2D {
  const d = Math.min(window.devicePixelRatio || 1, 2);
  if (c.width !== Math.round(w * d) || c.height !== Math.round(hgt * d)) {
    c.width = Math.round(w * d);
    c.height = Math.round(hgt * d);
  }
  const g = c.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0);
  return g;
}
