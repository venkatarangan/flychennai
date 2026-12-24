/** Puts the screens together and owns toasts and notices. */
import type { App } from "./app.ts";
import { Dialogs } from "./dialog.ts";
import { h, button, ta } from "./dom.ts";
import { Hud } from "./hud.ts";
import { mapPage } from "./mapscreen.ts";
import { Menu } from "./menu.ts";
import { StartScreen } from "./start.ts";
import { TouchControls } from "./touch.ts";

export class UI {
  readonly hud: Hud;
  readonly start: StartScreen;
  readonly menu: Menu;
  readonly dialogs: Dialogs;
  readonly touch = new TouchControls();
  private toasts = h("div", { class: "toasts", role: "status", "aria-live": "polite" });
  private notice = h("div", { class: "notice", role: "alert", hidden: true });
  private app: App;
  private root: HTMLElement;
  private found: { title: string; body: string; taText: string }[] = [];
  private foundShowing = false;

  constructor(root: HTMLElement, app: App, onModal: (open: boolean, live: boolean) => void) {
    this.app = app;
    this.root = root;
    this.dialogs = new Dialogs(root, (open, live) => {
      root.classList.toggle("modal", open);
      if (open) this.touch.release(); else this.start.refresh();
      onModal(open, live);
    });
    this.menu = new Menu(app, this.dialogs, (t) => this.toast(t));
    this.hud = new Hud(app, { menu: () => this.openMenu(), map: () => this.openMap() });
    this.start = new StartScreen(app, {
      trips: () => this.dialogs.open(this.menu.trips()),
      importSave: () => this.dialogs.open(this.menu.importPage()),
      about: () => this.dialogs.open(this.menu.about()),
      choices: () => this.dialogs.open(this.menu.choices()),
    });
    this.touch.el.hidden = true;
    root.prepend(this.start.el, this.hud.el, this.touch.el);
    root.append(this.toasts, this.notice);
    if (matchMedia("(pointer: coarse)").matches) this.useTouch();
    else window.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") this.useTouch(); });
  }

  get isTouch(): boolean { return this.root.classList.contains("is-touch"); }
  private useTouch(): void {
    this.root.classList.add("is-touch");
    this.touch.el.hidden = this.hud.el.hidden;
  }

  showFlight(): void {
    this.dialogs.close();
    this.start.el.hidden = true;
    this.hud.el.hidden = false;
    this.touch.el.hidden = !this.isTouch;
    (document.activeElement as HTMLElement | null)?.blur();
  }

  openMenu(): void { this.dialogs.open(this.menu.main()); }
  openMap(): void { this.dialogs.open(mapPage(this.app, () => this.dialogs.close())); }
  openHelp(): void { this.dialogs.open(this.menu.help()); }

  /** A newly found place. Several in a row take turns, so at most one of these shows at a time. */
  discovery(title: string, body: string, taText: string): void {
    this.found.push({ title, body, taText });
    if (!this.foundShowing) this.nextDiscovery();
  }

  private nextDiscovery(): void {
    // A long run of places is summed up, keeping the newest, which carries the latest counts.
    if (this.found.length > 3) {
      const last = this.found[this.found.length - 1];
      this.found = [{ title: `${this.found.length} places found`, body: last.body.slice(Math.max(0, last.body.indexOf("\n") + 1)), taText: "" }];
    }
    const next = this.found.shift();
    this.foundShowing = !!next;
    if (!next) return;
    const seconds = this.found.length ? 3 : 6.5;
    this.toast(next.title, next.body, next.taText, seconds).classList.add("found");
    setTimeout(() => this.nextDiscovery(), seconds * 1000);
  }

  toast(title: string, body = "", taText = "", seconds = 3.5): HTMLElement {
    const el = h("div", { class: "toast" }, h("strong", {}, title), taText ? ta(taText, "ta-line") : null, body ? h("span", {}, body) : null);
    // One toast of a kind at a time, and never more than two.
    for (const old of [...this.toasts.children]) if (old.firstChild?.textContent === title) old.remove();
    while (this.toasts.children.length > 1) this.toasts.firstChild!.remove();
    this.toasts.append(el);
    setTimeout(() => el.remove(), seconds * 1000);
    return el;
  }

  /** A blocking message, such as lost graphics. Empty text hides it. */
  alert(text: string, reload = true): void {
    this.notice.hidden = !text;
    this.notice.replaceChildren(h("div", {}, h("p", {}, text), reload ? button("Reload the page", () => location.reload(), "btn primary") : null));
  }
}
