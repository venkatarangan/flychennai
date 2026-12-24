/** The large map: pan, zoom, search landmarks and fly there. */
import type { Landmark } from "../core/types.ts";
import { lonToX, latToZ, clamp, WORLD_RADIUS } from "../core/geo.ts";
import type { App } from "./app.ts";
import type { Page } from "./dialog.ts";
import { h, button, iconButton, ta } from "./dom.ts";
import { drawDot, drawDrone, drawMap, drawPath, sizeCanvas, toScreen, type View } from "./mapdraw.ts";

export function mapPage(app: App, done: () => void): Page {
  return {
    title: "Map",
    wide: true,
    render(body) {
      const f = app.flight();
      const view: View = { cx: f.x, cz: f.z, scale: 0.12, w: 0, h: 0 };
      const canvas = h("canvas", { tabindex: "0", "aria-label": "Map of Chennai. Arrow keys move, plus and minus zoom." });
      const found = app.data().discovered;
      let selected: Landmark | null = null;
      const pos = (l: Landmark) => ({ x: lonToX(l.lon), z: latToZ(l.lat) });

      const info = h("div", { class: "map-info", hidden: true, "aria-live": "polite" });
      const list = h("ul", { class: "place-list" });
      const search = h("input", { type: "search", placeholder: "Search places, English or தமிழ்", "aria-label": "Search places" });
      const count = app.landmarks.filter((l) => found[l.id]).length;

      const draw = () => {
        const box = canvas.parentElement!;
        view.w = box.clientWidth;
        view.h = box.clientHeight;
        if (!view.w || !view.h) return;
        const g = sizeCanvas(canvas, view.w, view.h);
        drawMap(g, app.map, view);
        const [ox, oz] = toScreen(view, 0, 0);
        g.beginPath();
        g.arc(ox, oz, WORLD_RADIUS * view.scale, 0, Math.PI * 2);
        g.setLineDash([8, 6]);
        g.strokeStyle = "#1F2A3A";
        g.lineWidth = 1.5;
        g.stroke();
        g.setLineDash([]);
        drawPath(g, view, app.trail());
        g.font = "600 14px 'Mukta Malar', sans-serif";
        g.textBaseline = "middle";
        for (const l of app.landmarks) {
          const p = pos(l);
          const [x, y] = toScreen(view, p.x, p.z);
          drawDot(g, x, y, l === selected ? 9 : 6, !!found[l.id]);
          if (l === selected || view.scale > 0.35) {
            g.lineWidth = 4;
            g.strokeStyle = "#ffffff";
            g.strokeText(l.en, x + 12, y);
            g.fillStyle = "#1F2A3A";
            g.fillText(l.en, x + 12, y);
          }
        }
        const [dx, dy] = toScreen(view, f.x, f.z);
        drawDrone(g, dx, dy, f.heading, 12);
      };

      const zoomAt = (factor: number, px = view.w / 2, py = view.h / 2) => {
        const wx = (px - view.w / 2) / view.scale + view.cx, wz = (py - view.h / 2) / view.scale + view.cz;
        view.scale = clamp(view.scale * factor, 0.018, 1.2);
        view.cx = clamp(wx - (px - view.w / 2) / view.scale, -16000, 16000);
        view.cz = clamp(wz - (py - view.h / 2) / view.scale, -16000, 16000);
        draw();
      };
      const pan = (dx: number, dy: number) => {
        view.cx = clamp(view.cx - dx / view.scale, -16000, 16000);
        view.cz = clamp(view.cz - dy / view.scale, -16000, 16000);
        draw();
      };

      const select = (l: Landmark, centre: boolean) => {
        selected = l;
        const p = pos(l);
        if (centre) { view.cx = p.x; view.cz = p.z; view.scale = Math.max(view.scale, 0.25); }
        const fly = button("Fly here", () => { app.jumpTo(l); done(); }, "btn primary");
        info.replaceChildren(
          h("div", {}, h("strong", {}, l.en), ta(l.ta, "ta-line"), h("p", {}, l.blurb),
            h("p", { class: "quiet" }, found[l.id] ? "You have been here." : "Not discovered yet.")),
          fly);
        info.hidden = false;
        draw();
      };

      const fill = () => {
        const q = search.value.trim().toLocaleLowerCase();
        const items = app.landmarks.filter((l) => !q || l.en.toLocaleLowerCase().includes(q) || l.ta.includes(q));
        list.replaceChildren(...items.map((l) => h("li", {},
          h("button", { type: "button", class: "place", onclick: () => select(l, true) },
            h("span", { class: found[l.id] ? "dot found" : "dot", title: found[l.id] ? "Discovered" : "Not yet discovered" }),
            h("span", {}, l.en, ta(l.ta, "ta-line"))))));
        if (!items.length) list.append(h("li", { class: "quiet pad" }, "No place matches that."));
      };
      search.addEventListener("input", fill);

      const pointers = new Map<number, { x: number; y: number }>();
      let moved = 0;
      canvas.addEventListener("pointerdown", (e) => {
        canvas.setPointerCapture(e.pointerId);
        if (!pointers.size) moved = 0;
        pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      });
      canvas.addEventListener("pointermove", (e) => {
        const p = pointers.get(e.pointerId);
        if (!p) return;
        const nx = e.offsetX, ny = e.offsetY;
        moved += Math.abs(nx - p.x) + Math.abs(ny - p.y);
        const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)?.[1];
        if (other) {
          const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(nx - other.x, ny - other.y);
          pan((nx - p.x) / 2, (ny - p.y) / 2);
          if (before > 8) zoomAt(after / before, (nx + other.x) / 2, (ny + other.y) / 2);
        } else pan(nx - p.x, ny - p.y);
        p.x = nx;
        p.y = ny;
      });
      const up = (e: PointerEvent) => {
        if (!pointers.delete(e.pointerId) || e.type === "pointercancel" || moved > 8 || pointers.size) return;
        let best: Landmark | null = null, bestD = 22;
        for (const l of app.landmarks) {
          const [x, y] = toScreen(view, pos(l).x, pos(l).z);
          const d = Math.hypot(x - e.offsetX, y - e.offsetY);
          if (d < bestD) { bestD = d; best = l; }
        }
        if (best) select(best, false);
      };
      canvas.addEventListener("pointerup", up);
      canvas.addEventListener("pointercancel", up);
      canvas.addEventListener("wheel", (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
      canvas.addEventListener("keydown", (e) => {
        const step: Record<string, [number, number]> = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] };
        if (step[e.key]) pan(...step[e.key]);
        else if (e.key === "+" || e.key === "=") zoomAt(1.4);
        else if (e.key === "-") zoomAt(1 / 1.4);
        else return;
        e.preventDefault();
      });

      body.append(h("div", { class: "map-screen" },
        h("div", { class: "map-canvas" }, canvas,
          h("div", { class: "zoom" },
            h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom in", onclick: () => zoomAt(1.5) }, "+"),
            h("button", { type: "button", class: "icon-btn", "aria-label": "Zoom out", onclick: () => zoomAt(1 / 1.5) }, "\u2212"),
            iconButton("pin", "Centre on the drone", () => { view.cx = f.x; view.cz = f.z; draw(); })),
          info),
        h("div", { class: "map-side" },
          h("p", { class: "quiet" }, `${count} of ${app.landmarks.length} places discovered`),
          search, list)));
      fill();
      const ro = new ResizeObserver(draw);
      ro.observe(canvas.parentElement!);
      app.map?.image.addEventListener("load", draw);
      return () => { ro.disconnect(); app.map?.image.removeEventListener("load", draw); };
    },
  };
}
