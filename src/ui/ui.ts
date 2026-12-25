/** Puts the screens together and owns toasts and notices. */
import type { App } from "./app.ts";
import type { Landmark } from "../core/types.ts";
import { AutoHide, type PressKind } from "./autohide.ts";
import { Dialogs } from "./dialog.ts";
import { h, button, icon, ta } from "./dom.ts";
import { Hud } from "./hud.ts";
import { mapPage } from "./mapscreen.ts";
import { placePage } from "./place.ts";
import { searchPage } from "./search.ts";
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
  private found: { title: string; body: string; taText: string; place: Landmark | null }[] = [];
  private foundShowing = false;
  private fade = new AutoHide();
  private fadeTold = false;
  /** Moving between controls with the Tab key, so they must be seen. */
  private tabbing = false;

  constructor(root: HTMLElement, app: App, onModal: (open: boolean, live: boolean) => void) {
    this.app = app;
    this.root = root;
    this.dialogs = new Dialogs(root, (open, live) => {
      root.classList.toggle("modal", open);
      if (open) this.touch.release(); else this.start.refresh();
      onModal(open, live);
    });
    this.menu = new Menu(app, this.dialogs, (t) => this.toast(t));
    this.hud = new Hud(app, { menu: () => this.openMenu(), map: () => this.openMap(), search: () => this.openSearch() });
    this.start = new StartScreen(app, {
      trips: () => this.dialogs.open(this.menu.trips()),
      importSave: () => this.dialogs.open(this.menu.importPage()),
      about: () => this.dialogs.open(this.menu.about()),
      choices: () => this.dialogs.open(this.menu.choices()),
    });
    this.touch.el.hidden = true;
    root.prepend(this.start.el, this.hud.el, this.touch.el);
    root.append(this.toasts, this.notice);
    this.watchPresses();
    if (matchMedia("(pointer: coarse)").matches) this.useTouch();
    else window.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") this.useTouch(); });
  }

  /** Watches every press, before anything handles it, to know when the controls are not needed. */
  private watchPresses(): void {
    const kind = (t: Element): PressKind | null =>
      t.closest(".toast") ? null : t.closest(".stick, .hold") ? "fly" : this.root.contains(t) && t !== this.root ? "control" : "view";
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => window.addEventListener(type, fn, { capture: true, passive: true });
    on("pointerdown", (e) => {
      this.tabbing = false;
      const k = e.target instanceof Element ? kind(e.target) : "view";
      if (k) this.fade.press(e.pointerId, k, e.clientX, e.clientY, performance.now());
    });
    on("pointermove", (e) => {
      // A mouse moved with no button down is someone looking for a control.
      if (e.pointerType === "mouse" && !e.buttons) this.fade.show(performance.now());
      else this.fade.move(e.pointerId, e.clientX, e.clientY);
    });
    for (const type of ["pointerup", "pointercancel"] as const) on(type, (e) => this.fade.lift(e.pointerId, performance.now()));
    on("keydown", (e) => {
      if (e.key === "Tab") this.tabbing = true;
      else if (e.key === "Escape") this.tabbing = false;
    });
    on("blur", (e) => { if (e.target === window) this.fade.clear(); });
  }

  /** Called on every frame of a flight. */
  tick(now: number): void {
    const { hud, root, fade } = this;
    const busy = this.dialogs.isOpen || hud.panelOpen || hud.hintOpen || (this.tabbing && hud.el.contains(document.activeElement));
    const { hide, steer } = this.app.display();
    fade.idleMs = hide * 1000;
    fade.steerMs = steer ? hide * 600 : 0;
    fade.tick(now, busy);
    if (hud.bare !== fade.hidden) {
      hud.bare = fade.hidden;
      root.classList.toggle("bare", fade.hidden);
      if (fade.hidden && this.isTouch && !this.fadeTold) {
        this.fadeTold = true;
        this.toast("Tap the view to show the controls", "", "", 2.5);
      }
    }
    root.classList.toggle("asleep", fade.asleep(now));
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
  openMap(): void { this.dialogs.open(mapPage(this.app, () => this.dialogs.close(), (l) => this.dialogs.push(this.place(l)))); }
  openSearch(): void { this.dialogs.open(searchPage(this.app, () => this.dialogs.close())); }
  openPlace(l: Landmark): void { this.dialogs.open(this.place(l)); }
  private place(l: Landmark) { return placePage(this.app, l, () => this.dialogs.close()); }
  openHelp(): void { this.dialogs.open(this.menu.help()); }

  /** A newly found place. Several in a row take turns, so at most one of these shows at a time. */
  discovery(place: Landmark, body: string): void {
    if (!this.app.display().card) return;
    this.found.push({ title: place.en, body, taText: place.ta, place });
    if (!this.foundShowing) this.nextDiscovery();
  }

  private nextDiscovery(): void {
    // A long run of places is summed up, keeping the newest, which carries the latest counts.
    if (this.found.length > 2) {
      const last = this.found[this.found.length - 1];
      this.found = [{ title: `${this.found.length} places found`, body: last.body.slice(Math.max(0, last.body.indexOf("\n") + 1)), taText: "", place: null }];
    }
    const next = this.found.shift();
    this.foundShowing = !!next;
    if (!next) return;
    const card = this.toast(next.title, next.body, next.taText, 0);
    card.classList.add("found");
    let timer = 0;
    const closeIn = (ms: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => { card.remove(); this.nextDiscovery(); }, ms);
    };
    // Shorter while others wait their turn.
    closeIn(this.app.display().card * (this.found.length ? 700 : 1000));
    // A tap opens the place, with more to read and links to share. So does holding the card. One for several places just stays up while held.
    const place = next.place;
    let hold = 0, opened = false;
    const open = () => {
      if (!place || opened) return;
      opened = true;
      clearTimeout(hold);
      closeIn(0);
      this.openPlace(place);
    };
    if (place) {
      card.append(h("button", { type: "button", class: "more", "aria-label": `More about ${place.en}` }, "More", icon("next")));
      card.addEventListener("click", open);
      // A mouse resting on the card is someone reading it.
      card.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") clearTimeout(timer); });
      card.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && !opened) closeIn(1000); });
    }
    card.addEventListener("pointerdown", (e) => {
      clearTimeout(timer);
      card.classList.add("held");
      if (place) hold = window.setTimeout(open, 500);
      try { card.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    });
    const letGo = () => {
      if (!card.classList.contains("held")) return;
      card.classList.remove("held");
      clearTimeout(hold);
      if (!opened) closeIn(1000);
    };
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) card.addEventListener(type, letGo);
    card.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  /** Shows a short message. With 0 seconds the caller takes it away. */
  toast(title: string, body = "", taText = "", seconds = 3.5): HTMLElement {
    const el = h("div", { class: "toast" }, h("strong", {}, title), taText ? ta(taText, "ta-line") : null, body ? h("span", {}, body) : null);
    // One toast of a kind at a time, and never more than two. A card being held stays.
    const free = () => [...this.toasts.children].filter((c) => !c.classList.contains("held"));
    for (const old of free()) if (old.firstChild?.textContent === title) old.remove();
    while (this.toasts.children.length > 1 && free().length) free()[0].remove();
    this.toasts.append(el);
    if (seconds) setTimeout(() => el.remove(), seconds * 1000);
    return el;
  }

  /** A blocking message, such as lost graphics. Empty text hides it. */
  alert(text: string, reload = true): void {
    this.notice.hidden = !text;
    this.notice.replaceChildren(h("div", {}, h("p", {}, text), reload ? button("Reload the page", () => location.reload(), "btn primary") : null));
  }
}
