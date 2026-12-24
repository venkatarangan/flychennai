/** Menu pages: save points, trips, settings, export and import, help and credits. */
import { TIME_PRESETS, type QualityId, type LabelLanguage, type SaveFile, type SavePoint, type Trip } from "../core/types.ts";
import { pathSegments } from "../storage/save.ts";
import { MIN_TRIP_M } from "../storage/trip.ts";
import logo from "../assets/mangoidiots-logo.png";
import type { App } from "./app.ts";
import type { Dialogs, Page } from "./dialog.ts";
import { h, button, icon, ta, when, km, duration } from "./dom.ts";
import { mapPage } from "./mapscreen.ts";
import { drawDrone, drawMap, drawPath, fitPath, sizeCanvas, toScreen } from "./mapdraw.ts";

export const VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

export class Menu {
  private app: App;
  private dialogs: Dialogs;
  private notify: (text: string) => void;

  constructor(app: App, dialogs: Dialogs, notify: (text: string) => void) {
    this.app = app;
    this.dialogs = dialogs;
    this.notify = notify;
  }

  private go(page: Page): void { this.dialogs.push(page); }

  /** Replaces a button with a short question, inside the page. */
  private confirm(host: HTMLElement, question: string, yes: string, act: () => void): void {
    const old = [...host.childNodes];
    const no = button("Keep it", () => { host.replaceChildren(...old); (old[0] as HTMLElement)?.focus?.(); }, "btn");
    host.replaceChildren(h("span", { class: "question", role: "alert" }, question), button(yes, act, "btn danger"), no);
    no.focus();
  }

  private renameRow(host: HTMLElement, current: string, save: (name: string) => void): void {
    const input = h("input", { type: "text", maxlength: 60, value: current, "aria-label": "New name" });
    const form = h("form", { class: "inline-form", onsubmit: (e: Event) => { e.preventDefault(); save(input.value); this.dialogs.refresh(); } },
      input, h("button", { type: "submit", class: "btn primary" }, "Save name"), button("Cancel", () => this.dialogs.refresh()));
    host.replaceChildren(form);
    input.focus();
    input.select();
  }

  main(): Page {
    return {
      title: "Paused",
      render: (body) => {
        const app = this.app;
        const item = (label: string, act: () => void, cls = "btn row") => button(label, act, cls);
        body.append(h("div", { class: "stack" },
          item("Resume flight", () => this.dialogs.close(), "btn primary row"),
          item("Map and places", () => this.go(mapPage(app, () => this.dialogs.close()))),
          item("Save points", () => this.go(this.saves())),
          item("My trips", () => this.go(this.trips())),
          item("Settings", () => this.go(this.settings())),
          item("Export my data", () => this.go(this.exportPage())),
          item("Import a save", () => this.go(this.importPage())),
          item("Controls", () => this.go(this.help())),
          item("About and credits", () => this.go(this.about())),
          item("Start again at Marina", () => { app.startMarina(); this.dialogs.close(); })),
          h("div", { class: "trip-now" },
            h("span", {}, app.tripDistance() > 0 ? `This trip: ${km(app.tripDistance())}` : "A trip starts when you move."),
            app.tripDistance() > 0 && button("End this trip", () => {
              const long = app.tripDistance() >= MIN_TRIP_M;
              app.endTrip();
              this.notify(long ? "Trip saved to My trips." : "That trip was under 100 m, so it was not kept.");
              this.dialogs.refresh();
            })));
      },
    };
  }

  saves(): Page {
    return {
      title: "Save points",
      render: (body) => {
        const app = this.app;
        const f = app.flight();
        const name = h("input", { type: "text", maxlength: 60, value: app.placeName(f.x, f.z), "aria-label": "Name for this save point" });
        if (app.flying()) body.append(h("form", { class: "inline-form", onsubmit: (e: Event) => { e.preventDefault(); app.createSave(name.value); this.dialogs.refresh(); } },
          name, h("button", { type: "submit", class: "btn primary" }, "Save this spot")));
        const saves = app.data().saves;
        if (!saves.length) body.append(h("p", { class: "quiet" }, "No save points yet. Save one to come back to the same spot later."));
        body.append(h("ul", { class: "cards" }, ...saves.map((s) => this.saveCard(s))));
        if (saves.length >= 20) body.append(h("p", { class: "quiet" }, "20 save points are kept. A new one replaces the oldest."));
      },
    };
  }

  private saveCard(s: SavePoint): HTMLElement {
    const time = TIME_PRESETS.find((t) => t.id === s.time)?.en ?? "";
    const actions = h("div", { class: "actions" });
    actions.append(
      button("Load", () => { this.app.loadSave(s.id); this.dialogs.close(); }, "btn primary"),
      button("Rename", () => this.renameRow(actions, s.name, (n) => this.app.renameSave(s.id, n))),
      button("Delete", () => this.confirm(actions, "Delete this save point?", "Delete", () => { this.app.deleteSave(s.id); this.dialogs.refresh(); })));
    return h("li", {}, h("strong", {}, s.name), h("p", { class: "quiet" }, `${when(s.savedAt)}. ${time}.`), actions);
  }

  private tripName(t: Trip): string {
    if (t.name) return t.name;
    const seg = pathSegments(t.path);
    if (!seg.length) return "Flight";
    const a = seg[0], b = seg[seg.length - 1];
    const from = this.app.placeName(a[0], a[1]), to = this.app.placeName(b[b.length - 3], b[b.length - 2]);
    return from === to ? `Around ${from}` : `${from} to ${to}`;
  }

  private tripCanvas(t: Trip, w: number, hgt: number, cls: string): HTMLCanvasElement {
    const c = h("canvas", { class: cls, role: "img", "aria-label": "Path of this trip on the map" });
    const paint = () => {
      const g = sizeCanvas(c, w, hgt);
      const view = fitPath(t.path, w, hgt, w > 200 ? 28 : 8);
      drawMap(g, this.app.map, view);
      drawPath(g, view, t.path, w > 200 ? 3 : 2);
      const seg = pathSegments(t.path);
      if (seg.length && w > 200) {
        const s = seg[0];
        const [x, y] = toScreen(view, s[0], s[1]);
        drawDrone(g, x, y, s.length > 3 ? Math.atan2(s[3] - s[0], -(s[4] - s[1])) : 0, 9);
      }
    };
    paint();
    const img = this.app.map?.image;
    if (img && !img.complete) img.addEventListener("load", paint, { once: true });
    return c;
  }

  trips(): Page {
    return {
      title: "My trips",
      render: (body) => {
        const trips = this.app.data().trips;
        if (!trips.length) {
          body.append(h("p", { class: "quiet" }, "No trips yet. Fly at least 100 m, then choose End this trip or start a new flight."));
          return;
        }
        body.append(h("ul", { class: "cards" }, ...trips.map((t) => h("li", {},
          h("button", { type: "button", class: "trip", onclick: () => this.go(this.trip(t.id)) },
            this.tripCanvas(t, 88, 72, "thumb"),
            h("span", {}, h("strong", {}, this.tripName(t)),
              h("span", { class: "quiet block" }, when(t.startedAt)),
              h("span", { class: "quiet block" }, `${km(t.distanceM)}, ${duration(t.durationS)}, ${t.landmarks.length} ${t.landmarks.length === 1 ? "landmark" : "landmarks"}`)))))));
      },
    };
  }

  private trip(id: string): Page {
    return {
      title: "Trip",
      render: (body) => {
        const t = this.app.data().trips.find((x) => x.id === id);
        if (!t) { body.append(h("p", {}, "This trip has been deleted.")); return; }
        const w = Math.max(240, Math.min(body.clientWidth - 40, 520));
        const places = t.landmarks.map((l) => this.app.landmarks.find((m) => m.id === l)?.en).filter(Boolean);
        const actions = h("div", { class: "actions" });
        actions.append(
          button("Fly this start", () => { this.app.flyTripStart(t.id); this.dialogs.close(); }, "btn primary"),
          button("Rename", () => this.renameRow(actions, this.tripName(t), (n) => this.app.renameTrip(t.id, n))),
          button("Delete", () => this.confirm(actions, "Delete this trip?", "Delete", () => { this.app.deleteTrip(t.id); this.dialogs.pop(); })));
        body.append(h("h3", {}, this.tripName(t)), h("p", { class: "quiet" }, when(t.startedAt)),
          t.path.length ? this.tripCanvas(t, w, Math.round(w * 0.62), "route") : h("p", { class: "quiet" }, "The path of this old trip was dropped to save space."),
          h("dl", {},
            h("dt", {}, "Distance"), h("dd", {}, km(t.distanceM)),
            h("dt", {}, "Time in the air"), h("dd", {}, duration(t.durationS)),
            h("dt", {}, "Highest"), h("dd", {}, `${t.maxAltM} m`),
            h("dt", {}, "Fastest"), h("dd", {}, `${Math.round(t.maxSpeed * 3.6)} km/h`),
            h("dt", {}, "Flown over"), h("dd", {}, places.length ? places.join(", ") : "No landmarks")),
          actions);
      },
    };
  }

  settings(): Page {
    return {
      title: "Settings",
      render: (body) => {
        const app = this.app;
        const s = app.data().settings;
        const select = (label: string, value: string, options: [string, string][], set: (v: string) => void) => {
          const el = h("select", { onchange: () => set(el.value) }, ...options.map(([v, text]) => h("option", { value: v, selected: v === value }, text)));
          return h("label", { class: "field" }, h("span", {}, label), el);
        };
        const check = (label: string, value: boolean, set: (v: boolean) => void) => {
          const el = h("input", { type: "checkbox", checked: value, onchange: () => set(el.checked) });
          return h("label", { class: "field check" }, el, h("span", {}, label));
        };
        const volume = h("input", { type: "range", min: 0, max: 1, step: 0.05, value: s.volume, oninput: () => app.updateSettings({ volume: Number(volume.value) }) });
        body.append(
          select("Time of day", s.time, TIME_PRESETS.map((t) => [t.id, `${t.en} (${t.ta})`]), (v) => app.setTime(v as SaveFile["settings"]["time"])),
          select("Picture quality", s.quality, [["auto", "Automatic"], ["low", "Low, for older phones"], ["medium", "Medium"], ["high", "High"]], (v) => app.updateSettings({ quality: v as QualityId })),
          select("Place names", s.labels, [["both", "Tamil and English"], ["ta", "Tamil"], ["en", "English"]], (v) => app.updateSettings({ labels: v as LabelLanguage })),
          check("Show place names over the city", s.showLabels, (v) => app.updateSettings({ showLabels: v })),
          check("Sound", !s.muted, (v) => app.updateSettings({ muted: !v })),
          h("label", { class: "field" }, h("span", {}, "Volume"), volume),
          check("Swap up and down controls", s.invertClimb, (v) => app.updateSettings({ invertClimb: v })));
      },
    };
  }

  exportPage(): Page {
    return {
      title: "Export my data",
      render: (body) => {
        const d = this.app.data();
        const status = h("p", { class: "quiet", role: "status" });
        const area = h("textarea", { rows: 6, readonly: true, hidden: true, "aria-label": "Your save as text" });
        const download = () => {
          const url = URL.createObjectURL(new Blob([this.app.exportText()], { type: "application/json" }));
          const now = new Date();
          const pad = (n: number) => String(n).padStart(2, "0");
          const a = h("a", { href: url, download: `flychennai-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json` });
          document.body.append(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          status.textContent = "Download started. If nothing appears, use Copy as text.";
        };
        const copy = async () => {
          const text = this.app.exportText();
          try {
            await navigator.clipboard.writeText(text);
            status.textContent = "Copied. Paste it somewhere safe.";
          } catch {
            area.hidden = false;
            area.value = text;
            area.focus();
            area.select();
            status.textContent = "Select all of this text and copy it.";
          }
        };
        body.append(
          h("p", {}, `${count(d.saves.length, "save point")}, ${count(d.trips.length, "trip")} and ${count(Object.keys(d.discovered).length, "discovered place")}. The file holds your flights and settings, nothing about you.`),
          h("div", { class: "actions" }, button("Download file", download, "btn primary"), button("Copy as text", () => void copy())),
          status, area);
      },
    };
  }

  importPage(): Page {
    return {
      title: "Import a save",
      render: (body) => {
        const result = h("div", { role: "status" });
        const read = (text: string) => {
          const r = this.app.readImport(text);
          if (!r.ok) { result.replaceChildren(h("p", { class: "error" }, r.error)); return; }
          this.summary(result, r.data);
        };
        const readFile = (f: File | undefined) => {
          if (!f) return;
          if (f.size > 12_000_000) { result.replaceChildren(h("p", { class: "error" }, "That file is too large to be a FlyChennai save.")); return; }
          f.text().then(read, () => result.replaceChildren(h("p", { class: "error" }, "That file could not be opened.")));
        };
        const file = h("input", { type: "file", accept: ".json,application/json", class: "visually-hidden", onchange: () => readFile(file.files?.[0]) });
        const paste = h("textarea", { rows: 4, placeholder: "Or paste the text of an exported save here", "aria-label": "Text of an exported save" });
        const drop = h("div", { class: "drop" },
          h("p", {}, "Drop a flychennai .json file here, or"),
          button("Choose a file", () => file.click()), file);
        drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
        drop.addEventListener("dragleave", () => drop.classList.remove("over"));
        drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); readFile(e.dataTransfer?.files[0]); });
        body.append(drop, paste, h("div", { class: "actions" }, button("Read this text", () => read(paste.value))), result);
      },
    };
  }

  private summary(host: HTMLElement, data: SaveFile): void {
    const finish = (mode: "merge" | "replace") => {
      const error = this.app.applyImport(data, mode);
      host.replaceChildren(h("p", { class: error ? "error" : "good" }, error || (mode === "merge" ? "Added to your data." : "Your data was replaced.")));
    };
    const actions = h("div", { class: "actions" });
    actions.append(
      button("Add to mine", () => finish("merge"), "btn primary"),
      button("Replace mine", () => this.confirm(actions, "Replace all your trips and save points?", "Replace", () => finish("replace"))));
    host.replaceChildren(
      h("h3", {}, "This save holds"),
      h("ul", {},
        h("li", {}, count(data.saves.length, "save point")),
        h("li", {}, count(data.trips.length, "trip")),
        h("li", {}, count(Object.keys(data.discovered).length, "discovered place")),
        h("li", {}, data.session ? "A flight to continue" : "No flight to continue"),
        data.exportedAt ? h("li", {}, `Exported ${when(data.exportedAt)}`) : null),
      actions);
    actions.querySelector("button")?.focus();
  }

  help(): Page {
    return {
      title: "Controls",
      render: (body) => {
        const rows: [string, string][] = [
          ["W or up arrow", "Faster. The speed holds when you let go."], ["S or down arrow", "Slower"],
          ["A, D or side arrows", "Turn left and right"], ["E or R", "Go up"], ["Q or F", "Go down"],
          ["Shift", "Boost"], ["Space", "Stop and hover"], ["Drag, or mouse wheel", "Look around, zoom"],
          ["C", "Change camera"], ["T", "Change time of day"], ["M", "Map and places"],
          ["N", "Sound on or off"], ["L", "Place names on or off"], ["K", "Save this spot"], ["Esc or P", "Pause and menu"],
        ];
        body.append(h("h3", {}, "Keyboard and mouse"),
          h("dl", {}, ...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])),
          h("h3", {}, "Touch"),
          h("dl", {},
            h("dt", {}, "Left stick"), h("dd", {}, "Up and down for speed, sideways to turn"),
            h("dt", {}, "Right stick"), h("dd", {}, "Up and down to climb or descend, sideways to look"),
            h("dt", {}, "Boost and Stop"), h("dd", {}, "Hold to go fast, or to hover")));
      },
    };
  }

  about(): Page {
    return {
      title: "About and credits",
      render: (body) => {
        body.append(
          h("img", { src: logo, alt: "Mangoidiots.com", class: "about-logo" }),
          h("p", {}, "FlyChennai is a relaxed drone flight over Chennai, one of the Mangoidiots games. ", ta("சென்னை மேல் பறப்போம்.")),
          h("p", {}, "Names, heights and buildings may be out of date or wrong. This is a game, not a map for real navigation or real drone flying."),
          h("p", {}, "Your trips and settings stay in this browser. Nothing is sent anywhere."),
          h("h3", {}, "Credits"),
          h("p", {}, "Map data \u00a9 OpenStreetMap contributors (ODbL), via Overture Maps Foundation; buildings also from Google Open Buildings (CC BY 4.0) and Microsoft (ODbL); heights from Google Open Buildings 2.5D Temporal (CC BY 4.0); imagery contains modified Copernicus Sentinel data 2026; terrain Copernicus DEM (\u00a9 DLR e.V. 2010-2014 and \u00a9 Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA)."),
          h("p", { class: "quiet" }, `Version ${VERSION}`),
          h("p", { class: "quiet" }, icon("pin"), " Made for the city that begins at the sea."));
      },
    };
  }
}
