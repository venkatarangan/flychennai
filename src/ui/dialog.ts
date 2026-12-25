/** One modal layer with a back stack, focus kept inside, and Escape to go back. */
import { h, iconButton } from "./dom.ts";

export interface Page {
  title: string;
  wide?: boolean;
  /** Two columns where the screen has room. */
  roomy?: boolean;
  /** Shown in the top bar beside the title. */
  mark?: HTMLElement;
  /** Sound keeps playing while this page is open. */
  live?: boolean;
  render(body: HTMLElement): void | (() => void);
}

export class Dialogs {
  private stack: Page[] = [];
  private cleanup: (() => void) | void = undefined;
  private returnFocus: HTMLElement | null = null;
  private root: HTMLDivElement;
  private panel: HTMLDivElement;
  private title: HTMLHeadingElement;
  private body: HTMLDivElement;
  private back: HTMLButtonElement;
  private mark = h("div", { class: "mark" });
  private onChange: (open: boolean, live: boolean) => void;

  constructor(parent: HTMLElement, onChange: (open: boolean, live: boolean) => void) {
    this.onChange = onChange;
    this.back = iconButton("back", "Back", () => this.pop());
    this.title = h("h2", { id: "dialog-title" });
    this.body = h("div", { class: "dialog-body" });
    this.panel = h("div", { class: "dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "dialog-title", tabindex: "-1" },
      h("header", {}, this.back, this.title, this.mark, iconButton("close", "Close", () => this.close())), this.body);
    this.root = h("div", { class: "scrim", hidden: true }, this.panel);
    this.root.addEventListener("pointerdown", (e) => { if (e.target === this.root) this.close(); });
    parent.append(this.root);
    this.root.addEventListener("keydown", (e) => this.key(e));
    window.addEventListener("focusin", (e) => { if (this.isOpen && !this.root.contains(e.target as Node)) this.panel.focus(); });
  }

  get isOpen(): boolean { return this.stack.length > 0; }
  get current(): string { return this.stack[this.stack.length - 1]?.title ?? ""; }
  get live(): boolean { return !!this.stack[this.stack.length - 1]?.live; }

  open(page: Page): void {
    if (!this.isOpen) this.returnFocus = document.activeElement as HTMLElement | null;
    this.stack = [page];
    this.show(true);
  }
  push(page: Page): void {
    if (!this.isOpen) { this.open(page); return; }
    this.stack.push(page);
    this.show(true);
  }
  pop(): void {
    this.stack.pop();
    if (this.stack.length) this.show(true); else this.close();
  }
  close(): void {
    if (this.root.hidden) return;
    this.stack = [];
    this.cleanup?.();
    this.cleanup = undefined;
    this.root.hidden = true;
    this.body.replaceChildren();
    this.onChange(false, false);
    this.returnFocus?.focus?.();
  }
  /** Draws the current page again, keeping the scroll position. */
  refresh(): void {
    if (!this.isOpen) return;
    const top = this.body.scrollTop;
    this.show(false);
    this.body.scrollTop = top;
  }

  private show(moveFocus: boolean): void {
    const page = this.stack[this.stack.length - 1];
    this.cleanup?.();
    this.body.replaceChildren();
    this.title.textContent = page.title;
    this.mark.replaceChildren(...(page.mark ? [page.mark] : []));
    this.back.hidden = this.stack.length < 2;
    this.panel.classList.toggle("wide", !!page.wide);
    this.panel.classList.toggle("roomy", !!page.roomy);
    this.root.hidden = false;
    this.onChange(true, !!page.live);
    this.cleanup = page.render(this.body);
    if (moveFocus) this.body.scrollTop = 0;
    if (moveFocus || !this.root.contains(document.activeElement)) (this.body.querySelector<HTMLElement>("[data-focus]") ?? this.panel).focus();
  }

  private key(e: KeyboardEvent): void {
    if (!this.isOpen) return;
    // Flight keys must not reach the drone while a dialog is open.
    e.stopPropagation();
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
    if (e.key === "Escape") { e.preventDefault(); this.pop(); return; }
    if (!typing && e.code === "KeyM" && this.current === "Map") { e.preventDefault(); this.close(); return; }
    if (e.key !== "Tab") return;
    const items = [...this.panel.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex="0"]')]
      .filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || active === this.panel)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  }
}
