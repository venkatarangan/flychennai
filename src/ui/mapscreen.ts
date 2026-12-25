/** The large map: pan, zoom, search landmarks and fly there. */
import { CATEGORIES, type Landmark } from "../core/types.ts";
import { lonToX, latToZ, clamp, WORLD_RADIUS } from "../core/geo.ts";
import type { App } from "./app.ts";
import type { Page } from "./dialog.ts";
import { h, button, iconButton, ta } from "./dom.ts";
import { drawDot, drawDrone, drawMap, drawPath, sizeCanvas, toScreen, type View } from "./mapdraw.ts";

export function mapPage(app: App, done: () => void, more: (l: Landmark) => void): Page {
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
      const credit = h("p", { class: "map-credit", hidden: true }, app.isro ? "ISRO-IRS \u00b7 Copernicus Sentinel data 2026" : "Copernicus Sentinel data 2026");
      const kinds: [boolean, string][] = [[false, "Map"], [true, "Satellite"]];
      const layer = h("div", { class: "map-layer", role: "group", "aria-label": "Kind of map", hidden: !app.map?.photo },
        ...kinds.map(([sat, name]) => h("button", { type: "button", "aria-pressed": String(app.display().satMap === sat), onclick: (e: Event) => {
          app.setDisplay({ satMap: sat });
          for (const b of layer.children) b.setAttribute("aria-pressed", String(b === e.currentTarget));
          zoomAt(1);
        } }, name)));
      const list = h("ul", { class: "place-list" });
      const search = h("input", { type: "search", placeholder: "Search places", "aria-label": "Search places" });
      const filter = h("select", { "aria-label": "Kind of place" }, h("option", { value: "" }, "All kinds"),
        ...CATEGORIES.map((c) => h("option", { value: c.id }, c.en)));
      const shown = () => app.landmarks.filter((l) => !filter.value || l.cat === filter.value);
      /** Famous places first, so they keep their labels and are drawn on top. */
      const byRank = [...app.landmarks].sort((a, b) => a.rank - b.rank);
      const count = app.landmarks.filter((l) => found[l.id]).length;

      const draw = () => {
        const box = canvas.parentElement!;
        view.w = box.clientWidth;
        view.h = box.clientHeight;
        if (!view.w || !view.h) return;
        const g = sizeCanvas(canvas, view.w, view.h);
        drawMap(g, app.map, view, app.display().satMap);
        credit.hidden = !app.display().satMap;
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
        const on = byRank.filter((l) => (!filter.value || l.cat === filter.value) && l !== selected);
        const radius = (l: Landmark) => view.scale < 0.05 ? [6, 4.5, 3, 1.8][l.rank]
          : l.rank === 3 && view.scale < 0.2 ? 3 : l.rank === 2 && view.scale < 0.09 ? 4.5 : 6;
        const at = (l: Landmark) => toScreen(view, pos(l).x, pos(l).z);
        for (let i = on.length - 1; i >= 0; i--) {
          const [x, y] = at(on[i]);
          drawDot(g, x, y, radius(on[i]), !!found[on[i].id]);
        }
        if (selected) drawDot(g, ...at(selected), 9, !!found[selected.id]);
        // Labels never cover each other: the selected place, then by rank. Lower ranks appear as you zoom in.
        const taken: [number, number, number, number][] = [];
        const least = [0, 0.05, 0.11, 0.3];
        const dots = on.map((l) => ({ l, x: at(l)[0], y: at(l)[1] }));
        for (const l of selected ? [selected, ...on] : on) {
          if (l !== selected && !filter.value && view.scale < least[l.rank]) continue;
          const [x, y] = at(l);
          if (x < -200 || x > view.w + 20 || y < -20 || y > view.h + 20) continue;
          const box: [number, number, number, number] = [x + 10, y - 10, x + 16 + g.measureText(l.en).width, y + 10];
          if (l !== selected && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
          // Nor another place's dot.
          if (l !== selected && dots.some((d) => d.l !== l && d.x > box[0] - 4 && d.x < box[2] + 4 && d.y > box[1] - 4 && d.y < box[3] + 4)) continue;
          taken.push(box);
          g.lineWidth = 4;
          g.strokeStyle = "#ffffff";
          g.strokeText(l.en, x + 12, y);
          g.fillStyle = "#1F2A3A";
          g.fillText(l.en, x + 12, y);
        }
        const [dx, dy] = toScreen(view, f.x, f.z);
        drawDrone(g, dx, dy, f.heading, 12);
      };

      /** The satellite picture has nothing more to show closer than this. */
      const closest = () => (app.display().satMap ? 0.6 : 1.2);
      const zoomAt = (factor: number, px = view.w / 2, py = view.h / 2) => {
        const wx = (px - view.w / 2) / view.scale + view.cx, wz = (py - view.h / 2) / view.scale + view.cz;
        view.scale = clamp(view.scale * factor, 0.018, closest());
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
          h("div", { class: "actions" }, fly, button("More", () => more(l))));
        info.hidden = false;
        draw();
      };

      const fill = () => {
        const q = search.value.trim().toLocaleLowerCase();
        const items = shown().filter((l) => !q || l.en.toLocaleLowerCase().includes(q) || l.ta.includes(q));
        list.replaceChildren(...items.map((l) => h("li", {},
          h("button", { type: "button", class: "place", onclick: () => select(l, true) },
            h("span", { class: found[l.id] ? "dot found" : "dot", title: found[l.id] ? "Discovered" : "Not yet discovered" }),
            h("span", {}, l.en, ta(l.ta, "ta-line"))))));
        if (!items.length) list.append(h("li", { class: "quiet pad" }, "No place matches that."));
      };
      search.addEventListener("input", fill);
      filter.addEventListener("change", () => {
        if (selected && filter.value && selected.cat !== filter.value) { selected = null; info.hidden = true; }
        fill();
        draw();
      });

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
        for (const l of shown()) {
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
          layer, credit, info),
        h("div", { class: "map-side" },
          h("p", { class: "quiet" }, `${count} of ${app.landmarks.length} places discovered`),
          filter, search, list)));
      fill();
      const ro = new ResizeObserver(draw);
      ro.observe(canvas.parentElement!);
      app.map?.image.addEventListener("load", draw);
      const photo = app.map?.photo;
      if (photo) photo.changed = draw;
      return () => { ro.disconnect(); if (photo) photo.changed = null; app.map?.image.removeEventListener("load", draw); };
    },
  };
}
