/** The in-flight display: kept small so the city stays the picture. */
import { TIME_PRESETS, type ControlInput, type TimeId } from "../core/types.ts";
import { lonToX, latToZ } from "../core/geo.ts";
import type { App } from "./app.ts";
import { h, icon, iconButton, ta } from "./dom.ts";
import { drawDot, drawDrone, drawMap, drawPath, sizeCanvas, toScreen, type View } from "./mapdraw.ts";

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export class Hud {
  readonly el: HTMLDivElement;
  private app: App;
  private speed = h("b", {}, "0");
  private alt = h("b", {}, "0");
  private fill = h("i", { class: "fill" });
  private mark = h("i", { class: "mark" });
  private areaEn = h("span", { class: "en" });
  private areaTa = ta("", "ta");
  private heading = h("span", { class: "heading" });
  private tape = h("canvas", { "aria-hidden": "true" });
  private mini = h("canvas", { "aria-hidden": "true" });
  private miniButton: HTMLButtonElement;
  private north: HTMLButtonElement;
  private northUp = false;
  private timeButton: HTMLButtonElement;
  private soundButton: HTMLButtonElement;
  private timePanel: HTMLDivElement;
  private hintBox: HTMLDivElement;
  private hintRows = new Map<string, HTMLElement>();
  private clock = 0;
  private points: { id: string; x: number; z: number }[];

  constructor(app: App, open: { menu(): void; map(): void }) {
    this.app = app;
    this.points = app.landmarks.map((l) => ({ id: l.id, x: lonToX(l.lon), z: latToZ(l.lat) }));
    const act = (fn: () => void) => () => { app.click(); fn(); };
    this.timeButton = iconButton("golden", "Time of day", act(() => this.toggleTime()));
    this.timeButton.setAttribute("aria-expanded", "false");
    this.soundButton = iconButton("sound", "Sound", act(() => app.toggleMute()));
    this.timePanel = h("div", { class: "time-panel", role: "radiogroup", "aria-label": "Time of day", hidden: true },
      ...TIME_PRESETS.map((t) => h("button", {
        type: "button", role: "radio", "data-time": t.id, "aria-checked": "false",
        onclick: act(() => { app.setTime(t.id); this.toggleTime(false); }),
      }, icon(t.id), h("span", {}, t.en), ta(t.ta))));
    this.miniButton = h("button", { type: "button", class: "mini", "aria-label": "Open the map", onclick: act(open.map) }, this.mini);
    this.north = h("button", { type: "button", class: "north", onclick: act(() => this.turnMode()) }, icon("compass"));
    this.turnMode(false);
    this.hintBox = h("div", { class: "hint", hidden: true });

    this.el = h("div", { class: "hud", hidden: true },
      h("div", { class: "where" },
        h("div", { class: "area" }, this.areaEn, this.areaTa),
        h("div", { class: "compass" }, this.tape, this.heading)),
      h("div", { class: "top-right" },
        this.timeButton,
        iconButton("camera", "Change camera", act(() => app.cycleCamera())),
        this.soundButton,
        iconButton("menu", "Pause and menu", act(open.menu))),
      this.timePanel,
      h("div", { class: "gauges" },
        h("div", { class: "gauge" }, h("span", {}, "Speed"), h("div", {}, this.speed, " km/h")),
        h("div", { class: "gauge" }, h("span", {}, "Height"), h("div", {}, this.alt, " m")),
        h("div", { class: "bar", title: "Speed, with the speed you have set" }, this.fill, this.mark)),
      h("div", { class: "minimap" }, this.miniButton, this.north),
      this.hintBox,
      h("div", { class: "osm" }, "\u00a9 OpenStreetMap contributors"));
    this.el.addEventListener("pointerup", (e) => {
      // So that Space brakes the drone instead of pressing the last button used.
      if (e.pointerType === "mouse") (document.activeElement as HTMLElement | null)?.blur();
    });
  }

  private turnMode(flip = true): void {
    if (flip) this.northUp = !this.northUp;
    const label = this.northUp ? "Map is north up. Turn it with the drone." : "Map turns with the drone. Keep north up.";
    this.north.setAttribute("aria-label", label);
    this.north.title = label;
    this.north.setAttribute("aria-pressed", String(this.northUp));
  }

  toggleTime(show = this.timePanel.hidden): void {
    this.timePanel.hidden = !show;
    this.timeButton.setAttribute("aria-expanded", String(show));
    if (show) this.timePanel.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
  }
  get timeOpen(): boolean { return !this.timePanel.hidden; }

  setTime(id: TimeId): void {
    this.timeButton.replaceChildren(icon(id));
    this.timeButton.setAttribute("aria-label", `Time of day: ${TIME_PRESETS.find((t) => t.id === id)?.en}`);
    for (const b of this.timePanel.children) b.setAttribute("aria-checked", String((b as HTMLElement).dataset.time === id));
  }

  setMuted(muted: boolean): void {
    this.soundButton.replaceChildren(icon(muted ? "muted" : "sound"));
    this.soundButton.setAttribute("aria-label", muted ? "Sound is off" : "Sound is on");
  }

  showHint(touch: boolean): void {
    const rows: [string, string][] = touch
      ? [["speed", "Push the left stick up to go faster"], ["turn", "Push the left stick sideways to turn"], ["climb", "Right stick up or down to change height"]]
      : [["speed", "W and S set your speed"], ["turn", "A and D turn"], ["climb", "E goes up, Q goes down"]];
    this.hintRows = new Map(rows.map(([k, text]) => [k, h("li", {}, text)]));
    this.hintBox.replaceChildren(h("ul", {}, ...this.hintRows.values()), iconButton("close", "Hide these tips", () => { this.hintBox.hidden = true; }));
    this.hintBox.hidden = false;
  }

  used(input: ControlInput): void {
    if (this.hintBox.hidden) return;
    const done = (k: string) => {
      const row = this.hintRows.get(k);
      if (!row) return;
      this.hintRows.delete(k);
      row.classList.add("done");
      setTimeout(() => {
        row.remove();
        if (!this.hintRows.size) this.hintBox.hidden = true;
      }, 1400);
    };
    if (Math.abs(input.throttle) > 0.2 || input.boost) done("speed");
    if (Math.abs(input.turn) > 0.2) done("turn");
    if (Math.abs(input.climb) > 0.2) done("climb");
  }

  update(dt: number): void {
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 0.08;
    const f = this.app.flight();
    this.speed.textContent = String(Math.round(f.speed * 3.6));
    this.alt.textContent = String(Math.max(0, Math.round(this.app.agl())));
    // Square root, so that slow speeds still move the bar while boost fits on it.
    const at = (v: number) => Math.min(1, Math.sqrt(Math.max(0, v) / 90)) * 100;
    this.fill.style.width = `${at(f.speed)}%`;
    this.mark.style.left = `${at(f.targetSpeed)}%`;

    const area = this.app.area(f.x, f.z);
    if (area && this.areaEn.textContent !== area.en) {
      this.areaEn.textContent = area.en;
      this.areaTa.textContent = area.ta;
    }
    const deg = ((f.heading * 180) / Math.PI + 360) % 360;
    this.heading.textContent = `${DIRS[Math.round(deg / 45) % 8]} ${Math.round(deg) % 360}\u00b0`;
    this.drawTape(deg);
    this.drawMini(f.x, f.z, f.heading);
  }

  private drawTape(deg: number): void {
    const w = this.tape.clientWidth, hgt = this.tape.clientHeight;
    if (!w) return;
    const g = sizeCanvas(this.tape, w, hgt);
    g.clearRect(0, 0, w, hgt);
    g.textAlign = "center";
    g.textBaseline = "top";
    g.font = "600 13px 'Mukta Malar', sans-serif";
    for (let a = Math.ceil((deg - 80) / 15) * 15; a <= deg + 80; a += 15) {
      const x = w / 2 + ((a - deg) / 160) * w;
      const n = ((a % 360) + 360) % 360;
      g.fillStyle = "rgba(255,255,255,0.75)";
      if (n % 45) g.fillRect(x - 0.5, 4, 1, 5);
      else { g.fillStyle = n === 0 ? "#FFCE00" : "#fff"; g.fillText(DIRS[n / 45], x, 1); }
    }
    g.fillStyle = "#FFCE00";
    g.beginPath();
    g.moveTo(w / 2 - 5, hgt);
    g.lineTo(w / 2 + 5, hgt);
    g.lineTo(w / 2, hgt - 6);
    g.fill();
  }

  private drawMini(x: number, z: number, heading: number): void {
    const size = this.mini.clientWidth;
    if (!size) return;
    const g = sizeCanvas(this.mini, size, size);
    const view: View = { cx: x, cz: z, scale: size / 1800, w: size, h: size };
    const turn = this.northUp ? 0 : -heading;
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(turn);
    g.translate(-size / 2, -size / 2);
    drawMap(g, this.app.map, view);
    drawPath(g, view, this.app.trail(), 2.5);
    const found = this.app.data().discovered;
    for (const p of this.points) {
      const [px, py] = toScreen(view, p.x, p.z);
      if (Math.hypot(px - size / 2, py - size / 2) < size / 2) drawDot(g, px, py, 4.5, !!found[p.id]);
    }
    g.restore();
    drawDrone(g, size / 2, size / 2, this.northUp ? heading : 0, 9);
    // North marker on the rim.
    const nx = size / 2 + Math.sin(turn) * (size / 2 - 11), ny = size / 2 - Math.cos(turn) * (size / 2 - 11);
    g.beginPath();
    g.arc(nx, ny, 9, 0, Math.PI * 2);
    g.fillStyle = "#1F2A3A";
    g.fill();
    g.fillStyle = "#FFCE00";
    g.font = "700 12px 'Mukta Malar', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("N", nx, ny + 0.5);
  }
}
