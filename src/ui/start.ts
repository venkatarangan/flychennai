/** The first screen, laid over the live city. */
import brand from "../assets/logo.webp";
import logo from "../assets/mangoidiots-logo.png";
import type { App } from "./app.ts";
import { h, button, ta, when } from "./dom.ts";
import { VERSION } from "./menu.ts";

export class StartScreen {
  readonly el: HTMLDivElement;
  private app: App;
  private buttons = h("div", { class: "start-buttons" });
  private bar = h("i", {});
  private label = h("p", { class: "quiet" }, "Getting the city ready");
  private progress: HTMLDivElement;
  private ready = false;
  private go: { trips(): void; importSave(): void; about(): void; choices(): void };

  constructor(app: App, go: { trips(): void; importSave(): void; about(): void; choices(): void }) {
    this.app = app;
    this.go = go;
    this.progress = h("div", { class: "progress" },
      h("div", { class: "track", role: "progressbar", "aria-label": "Loading the city", "aria-valuemin": 0, "aria-valuemax": 100 }, this.bar), this.label);
    this.el = h("div", { class: "start" },
      h("main", { class: "start-card" },
        h("div", { class: "title" },
          h("h1", { class: "visually-hidden" }, "FlyChennai"),
          h("img", { src: brand, alt: "FlyChennai", class: "brand" }),
          h("p", { class: "byline" }, "A free drone flight simulator"),
          h("p", { class: "tagline" }, ta("சென்னை மேல் பறப்போம்"))),
        h("div", { class: "start-action" }, this.progress, this.buttons),
        h("footer", {},
          h("a", { href: "https://mangoidiots.com/", target: "_blank", rel: "noopener" }, h("img", { src: logo, alt: "Mangoidiots.com" })),
          h("div", {}, h("span", { class: "quiet" }, `Version ${VERSION}`), button("About and credits", () => go.about(), "link")))));
  }

  setProgress(fraction: number, label: string): void {
    const pct = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    this.bar.style.width = `${pct}%`;
    this.bar.parentElement!.setAttribute("aria-valuenow", String(pct));
    if (label) this.label.textContent = label;
  }

  setReady(): void {
    this.ready = true;
    this.progress.hidden = true;
    this.refresh();
    this.buttons.querySelector("button")?.focus({ preventScroll: true });
  }

  fail(message: string): void {
    this.label.textContent = message;
    this.label.className = "error";
    this.buttons.replaceChildren(button("Try again", () => location.reload(), "btn primary"));
  }

  refresh(): void {
    if (!this.ready) return;
    const s = this.app.data().session;
    const act = (fn: () => void) => () => { this.app.click(); fn(); };
    const marina = button("Fly from Marina Beach", act(() => this.app.startMarina()), s ? "btn big" : "btn primary big");
    let cont: HTMLElement | null = null;
    if (s) {
      cont = h("button", { type: "button", class: "btn primary big continue", onclick: act(() => this.app.continueFlight()) },
        h("span", {}, "Continue"), h("small", {}, `${this.app.placeName(s.flight.x, s.flight.z)}, ${when(s.savedAt)}`));
    }
    const small = h("div", { class: "pair" }, button("My trips", act(this.go.trips)), button("Import a save", act(this.go.importSave)));
    const choices = h("div", { class: "pair" }, button("Surprise me", act(() => this.app.surprise())), button("Drone and sound", act(this.go.choices)));
    // Someone was sent here to see one place, so that comes first.
    const to = this.app.shared;
    const visit = to && button(`Fly to ${to.en}`, act(() => this.app.circle(to)), "btn primary big");
    if (visit) for (const b of [cont, marina]) b?.classList.remove("primary");
    this.buttons.replaceChildren(...[visit, cont, marina, choices, small].filter((x): x is HTMLElement => !!x));
  }
}
