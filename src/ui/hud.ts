/** The in-flight display: kept small so the city stays the picture. */
import { DRONES, SOUNDS, SPEED_PRESETS, TIME_PRESETS, type ControlInput, type DroneId, type SoundId, type TimeId } from "../core/types.ts";
import { CRUISE_MAX } from "../flight/Drone.ts";
import { lonToX, latToZ } from "../core/geo.ts";
import type { App } from "./app.ts";
import { h, icon, iconButton, ta, km } from "./dom.ts";
import { DRONE_PICTURES } from "./icons.ts";
import { drawDot, drawDrone, drawMap, drawPath, sizeCanvas, toScreen, type View } from "./mapdraw.ts";

const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const kmh = (v: number) => Math.round(v * 3.6);
const TIPS_SECONDS = 14;
/** A finger leaves "hover" behind after a tap, so only a mouse counts. */
const HELD = typeof matchMedia === "function" && matchMedia("(hover: hover)").matches ? ":hover, :active, :focus-within" : ":active, :focus-within";
const PRESETS: [string, number][] = [["Stop", 0], ["Slow", SPEED_PRESETS.slow], ["Cruise", SPEED_PRESETS.cruise], ["Fast", SPEED_PRESETS.fast]];

type Kit = "drone" | "sound";

export class Hud {
  readonly el: HTMLDivElement;
  private app: App;
  private speed = h("b", {}, "0");
  private alt = h("b", {}, "0");
  private set = h("output", { for: "set-speed" }, "0 km/h");
  private slider = h("input", { type: "range", id: "set-speed", min: 0, max: kmh(CRUISE_MAX), step: 1, value: 0 });
  private presets: HTMLButtonElement[] = [];
  private dragging = false;
  private near = h("div", { class: "nearest", hidden: true });
  private nearArrow = h("span", { class: "arrow", "aria-hidden": "true" });
  private nearText = h("span", { class: "name" });
  private nearFar = h("span", { class: "far" });
  private credit = h("div", { class: "osm" }, "\u00a9 OpenStreetMap contributors");
  /** All that is left of the panel while the controls are hidden. */
  private brief = h("div", { class: "brief", "aria-hidden": "true" });
  /** Set while the controls are hidden, to save drawing them. */
  bare = false;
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
  private kit: Record<Kit, { button: HTMLButtonElement; name: HTMLElement; panel: HTMLElement }>;
  private miniSpan = 1800;
  private hintBox: HTMLDivElement;
  /** Seconds of flight before the tips go by themselves. */
  private hintLeft = 0;
  private hintRows = new Map<string, HTMLElement>();
  private clock = 0;
  private points: { id: string; en: string; rank: number; x: number; z: number }[];

  constructor(app: App, open: { menu(): void; map(): void; search(): void }) {
    this.app = app;
    this.points = app.landmarks.map((l) => ({ id: l.id, en: l.en, rank: l.rank, x: lonToX(l.lon), z: latToZ(l.lat) }));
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
    this.north = h("button", { type: "button", class: "north", onclick: act(() => { this.setNorth(!this.northUp); app.setDisplay({ north: this.northUp }); }) }, icon("compass"));
    this.setNorth(false);
    this.hintBox = h("div", { class: "hint", hidden: true });

    this.slider.addEventListener("input", () => { app.setSpeed(Number(this.slider.value) / 3.6); this.speedUsed(); this.showSet(); });
    this.slider.addEventListener("pointerdown", () => { this.dragging = true; });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture", "blur"]) this.slider.addEventListener(type, () => { this.dragging = false; });
    this.presets = PRESETS.map(([name, v]) => h("button", {
      type: "button", "aria-pressed": "false", title: `${name}: ${kmh(v)} km/h`,
      onclick: act(() => { app.setSpeed(v); this.speedUsed(); this.showSet(); }),
    }, name));
    const kit = <T extends string>(kind: Kit, label: string, items: { id: T; en: string; ta: string }[], pick: (id: T) => void, picture?: (id: T) => string) => {
      const name = h("span", { class: "name" });
      const button = h("button", { type: "button", "aria-expanded": "false", onclick: act(() => this.toggleKit(kind)) }, icon(kind), name);
      const panel = h("div", { class: `kit-panel ${kind}`, role: "radiogroup", "aria-label": label, hidden: true }, ...items.map((c) => {
        const art = picture ? h("span", { class: "picture" }) : null;
        if (art && picture) art.innerHTML = picture(c.id);
        return h("button", { type: "button", role: "radio", "data-id": c.id, "aria-checked": "false", onclick: act(() => { pick(c.id); this.closePanels(); }) }, art, h("span", {}, c.en), ta(c.ta));
      }));
      return { button, name, panel };
    };
    this.kit = {
      drone: kit<DroneId>("drone", "Drone", DRONES, (drone) => app.updateSettings({ drone }), (id) => DRONE_PICTURES[id]),
      // Choosing a sound is also asking to hear it.
      sound: kit<SoundId>("sound", "Sound", SOUNDS, (sound) => app.updateSettings({ sound, muted: false })),
    };
    window.addEventListener("pointerdown", (e) => { if (!(e.target as Element).closest?.(".speed-panel")) this.toggleKit(null); });
    const arrow = icon("arrow");
    this.nearArrow.append(arrow);
    this.near.append(this.nearArrow, this.nearText, this.nearFar);

    this.el = h("div", { class: "hud", hidden: true },
      h("div", { class: "where" },
        h("div", { class: "area" }, this.areaEn, this.areaTa),
        h("div", { class: "compass" }, this.tape, this.heading),
        this.near),
      h("div", { class: "top-right" },
        iconButton("search", "Search and fly there", act(open.search)),
        this.timeButton,
        iconButton("camera", "Change camera", act(() => app.cycleCamera())),
        this.soundButton,
        iconButton("menu", "Pause and menu", act(open.menu))),
      this.timePanel,
      h("div", { class: "speed-panel", role: "group", "aria-label": "Speed" },
        h("div", { class: "now" },
          h("div", { class: "speed" }, this.speed, h("span", {}, "km/h")),
          h("div", { class: "height" }, h("span", {}, "Height "), this.alt, h("span", {}, " m"))),
        h("div", { class: "set" }, h("label", { for: "set-speed" }, "Set speed"), this.set),
        this.slider,
        h("div", { class: "presets" }, ...this.presets),
        h("div", { class: "kit" }, this.kit.drone.button, this.kit.sound.button),
        this.kit.drone.panel, this.kit.sound.panel),
      h("div", { class: "minimap" }, this.miniButton, this.north),
      this.hintBox,
      this.brief,
      this.credit);
    // So that Space brakes and the arrows steer, instead of working the last control used.
    const letGo = () => (document.activeElement as HTMLElement | null)?.blur();
    this.el.addEventListener("pointerup", (e) => { if (e.pointerType === "mouse" || e.target === this.slider) letGo(); });
    // A click made with a mouse or finger has a detail count; one made with Enter or Space does not.
    this.el.addEventListener("click", (e) => { if (e.detail > 0 && (e.target as Element).closest(".speed-panel")) letGo(); });
  }

  setNorth(on: boolean): void {
    this.northUp = on;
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

  /** Opens one of the drone and sound pickers, or closes it if it is open. The flight carries on. */
  private toggleKit(kind: Kit | null): void {
    for (const k of ["drone", "sound"] as const) {
      const { button, panel } = this.kit[k];
      panel.hidden = k !== kind || !panel.hidden;
      button.setAttribute("aria-expanded", String(!panel.hidden));
    }
  }
  setKit(drone: DroneId, sound: SoundId): void {
    const show = (kind: Kit, label: string, id: string, en: string) => {
      const { button, name, panel } = this.kit[kind];
      name.textContent = en;
      button.setAttribute("aria-label", `${label}: ${en}. Change`);
      button.title = `Change the ${kind}`;
      for (const b of panel.children) b.setAttribute("aria-checked", String((b as HTMLElement).dataset.id === id));
    };
    show("drone", "Drone", drone, DRONES.find((d) => d.id === drone)?.en ?? "");
    show("sound", "Sound", sound, SOUNDS.find((d) => d.id === sound)?.en ?? "");
  }

  get hintOpen(): boolean { return !this.hintBox.hidden; }
  get panelOpen(): boolean { return !this.timePanel.hidden || !this.kit.drone.panel.hidden || !this.kit.sound.panel.hidden; }
  closePanels(): void { this.toggleTime(false); this.toggleKit(null); }

  setTime(id: TimeId): void {
    this.timeButton.replaceChildren(icon(id));
    this.timeButton.setAttribute("aria-label", `Time of day: ${TIME_PRESETS.find((t) => t.id === id)?.en}`);
    for (const b of this.timePanel.children) b.setAttribute("aria-checked", String((b as HTMLElement).dataset.time === id));
  }

  setMuted(muted: boolean): void {
    this.soundButton.replaceChildren(icon(muted ? "muted" : "sound"));
    this.soundButton.setAttribute("aria-label", muted ? "Sound is off" : "Sound is on");
  }

  private showSet(): void {
    const target = kmh(this.app.flight().targetSpeed);
    if (!this.dragging && this.slider.value !== String(target)) this.slider.value = String(target);
    this.set.textContent = `${target} km/h`;
    this.slider.setAttribute("aria-valuetext", `${target} kilometres an hour`);
    PRESETS.forEach(([, v], i) => this.presets[i].setAttribute("aria-pressed", String(target === kmh(v))));
  }

  /** Adds the second imagery credit when the sharper picture is in use. */
  setIsro(on: boolean): void {
    this.credit.textContent = `\u00a9 OpenStreetMap contributors${on ? " \u00b7 ISRO-IRS" : ""}`;
  }

  /** Stopped with a tap on the view. */
  stopped(): void { this.done("stop"); }
  private speedUsed(): void { this.done("speed"); }

  private done(k: string): void {
    const row = this.hintRows.get(k);
    if (!row) return;
    this.hintRows.delete(k);
    row.classList.add("done");
    setTimeout(() => {
      row.remove();
      if (!this.hintRows.size) this.hintBox.hidden = true;
    }, 1400);
  }

  showHint(touch: boolean): void {
    const rows: [string, string][] = touch
      ? [["speed", "Set your speed with the slider or the left stick"], ["turn", "Push the left stick sideways to turn"], ["climb", "Right stick up or down to change height"], ["stop", "Double tap the city to stop and look around"]]
      : [["speed", "W and S, or keys 1, 2, 3 and 0, set your speed"], ["turn", "A and D turn"], ["climb", "E goes up, Q goes down"], ["stop", "Double click the city to stop and look around"]];
    this.hintRows = new Map(rows.map(([k, text]) => [k, h("li", {}, text)]));
    this.hintBox.replaceChildren(h("ul", {}, ...this.hintRows.values()), iconButton("close", "Hide these tips", () => { this.hintBox.hidden = true; }));
    this.hintBox.hidden = false;
    this.hintBox.classList.remove("going");
    this.hintLeft = TIPS_SECONDS;
  }

  used(input: ControlInput): void {
    if (this.hintBox.hidden) return;
    if (Math.abs(input.throttle) > 0.2 || input.boost) this.done("speed");
    if (Math.abs(input.turn) > 0.2) this.done("turn");
    if (Math.abs(input.climb) > 0.2) this.done("climb");
  }

  /** The tips fade after a while, but not while pointed at or pressed. */
  private ageHint(dt: number): void {
    if (this.hintBox.hidden) return;
    if (this.hintBox.matches(HELD)) this.hintLeft = Math.max(this.hintLeft, 3);
    this.hintLeft -= dt;
    this.hintBox.classList.toggle("going", this.hintLeft < 1);
    if (this.hintLeft <= 0) this.hintBox.hidden = true;
  }

  update(dt: number): void {
    this.ageHint(dt);
    this.clock -= dt;
    if (this.clock > 0) return;
    this.clock = 0.08;
    const f = this.app.flight();
    this.speed.textContent = String(Math.round(f.speed * 3.6));
    this.alt.textContent = String(Math.max(0, Math.round(this.app.agl())));
    this.brief.textContent = `${this.speed.textContent} km/h \u00b7 ${this.alt.textContent} m`;
    if (this.bare) return;
    this.showSet();
    this.showNearest(f.x, f.z, f.heading);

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

  /** A quiet pointer to the closest place not yet found. */
  private showNearest(x: number, z: number, heading: number): void {
    let best: (typeof this.points)[number] | null = null, bd = Infinity;
    const bound = this.app.bound();
    if (!bound && this.app.pointerOn()) {
      const found = this.app.data().discovered;
      for (const p of this.points) {
        if (found[p.id]) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bd) { bd = d; best = p; }
      }
    }
    const to = bound ? { en: `To ${bound.name}`, x: bound.x, z: bound.z } : best;
    if (bound) bd = Math.hypot(bound.x - x, bound.z - z);
    this.near.hidden = !to;
    this.near.classList.toggle("bound", !!bound);
    if (!to) return;
    this.nearArrow.style.transform = `rotate(${Math.atan2(to.x - x, -(to.z - z)) - heading}rad)`;
    const far = km(Math.round(bd / 10) * 10);
    if (this.nearText.textContent !== to.en) this.nearText.textContent = to.en;
    if (this.nearFar.textContent !== far) this.nearFar.textContent = far;
    this.near.title = bound ? `Flying to ${bound.name}, ${far}` : `Nearest place to find: ${to.en}, ${far}`;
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
    // The higher the drone, the more of the city the small map shows.
    this.miniSpan += (1800 + Math.min(600, Math.max(0, this.app.agl() - 40)) * 4 - this.miniSpan) * 0.25;
    const view: View = { cx: x, cz: z, scale: size / this.miniSpan, w: size, h: size };
    const turn = this.northUp ? 0 : -heading;
    g.save();
    g.translate(size / 2, size / 2);
    g.rotate(turn);
    g.translate(-size / 2, -size / 2);
    drawMap(g, this.app.map, view, this.app.display().satMap);
    drawPath(g, view, this.app.trail(), 2.5);
    const found = this.app.data().discovered;
    for (const p of this.points) {
      const [px, py] = toScreen(view, p.x, p.z);
      if (Math.hypot(px - size / 2, py - size / 2) < size / 2) drawDot(g, px, py, p.rank === 3 ? 3.5 : 4.5, !!found[p.id]);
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
