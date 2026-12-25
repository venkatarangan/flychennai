/** Two thumb sticks and two hold buttons. */
import { h } from "./dom.ts";

export interface TouchSink {
  setTouch(lx: number, ly: number, rx: number, ry: number): void;
  setButton(name: "boost" | "brake", down: boolean): void;
}

export class TouchControls {
  readonly el: HTMLDivElement;
  private v = [0, 0, 0, 0];
  private sink: TouchSink | null = null;
  private releasers: (() => void)[] = [];

  constructor() {
    this.el = h("div", { class: "touch", "aria-hidden": "true" },
      this.stick(0, "left", "Speed and turn"), this.stick(2, "right", "Up, down and look"),
      h("div", { class: "holds" }, this.hold("boost", "Boost"), this.hold("brake", "Stop")));
  }

  connect(sink: TouchSink): void { this.sink = sink; }

  /** Lets go of everything, for when a dialog opens or the page is hidden. */
  release(): void { for (const r of this.releasers) r(); }

  private send(): void { this.sink?.setTouch(this.v[0], this.v[1], this.v[2], this.v[3]); }

  private stick(at: number, side: string, label: string): HTMLElement {
    const knob = h("div", { class: "knob" });
    const base = h("div", { class: `stick ${side}` }, knob, h("span", {}, label));
    let id = -1;
    const set = (dx: number, dy: number) => {
      this.v[at] = dx;
      this.v[at + 1] = -dy; // up is positive
      knob.style.transform = `translate(${dx * 40}px, ${dy * 40}px)`;
      this.send();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      const r = base.getBoundingClientRect();
      let dx = (e.clientX - r.left - r.width / 2) / (r.width * 0.36), dy = (e.clientY - r.top - r.height / 2) / (r.height * 0.36);
      const len = Math.hypot(dx, dy);
      if (len > 1) { dx /= len; dy /= len; }
      const dead = (n: number) => (Math.abs(n) < 0.14 ? 0 : (n - Math.sign(n) * 0.14) / 0.86);
      set(dead(dx), dead(dy));
    };
    const end = (e?: PointerEvent) => {
      if (e && e.pointerId !== id) return;
      id = -1;
      base.classList.remove("live");
      set(0, 0);
    };
    base.addEventListener("pointerdown", (e) => {
      if (id !== -1) return;
      e.preventDefault();
      id = e.pointerId;
      base.classList.add("live");
      base.setPointerCapture(id);
      move(e);
    });
    base.addEventListener("pointermove", move);
    base.addEventListener("pointerup", end);
    base.addEventListener("pointercancel", end);
    base.addEventListener("lostpointercapture", end);
    this.releasers.push(() => end());
    return base;
  }

  private hold(name: "boost" | "brake", label: string): HTMLElement {
    const b = h("button", { type: "button", tabindex: "-1", class: "hold" }, label);
    const set = (down: boolean) => {
      b.classList.toggle("down", down);
      this.sink?.setButton(name, down);
    };
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); set(true); });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) b.addEventListener(type, () => set(false));
    b.addEventListener("contextmenu", (e) => e.preventDefault());
    this.releasers.push(() => set(false));
    return b;
  }
}
