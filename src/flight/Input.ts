/**
 * Keyboard, pointer, touch-stick and gamepad input.
 * lookX / lookY returned by read() are the change for this frame, radians (+ = right / up).
 * setTouch: every axis is -1..1 with +1 = right / up.
 */
import { Taps } from "./taps.ts";
import { clamp } from "../core/geo.ts";
import type { ControlInput } from "../core/types.ts";

export type InputAction = "camera" | "pause" | "map" | "time" | "mute" | "labels" | "save" | "help" | "surprise" | "search" | "hover" | "halt" | "speed0" | "speed1" | "speed2" | "speed3";

const ACTION_KEYS: Record<string, InputAction> = {
  KeyC: "camera", Escape: "pause", KeyP: "pause", KeyM: "map", KeyT: "time",
  KeyN: "mute", KeyL: "labels", KeyK: "save", KeyH: "help", KeyG: "surprise", Slash: "search",
  Digit0: "speed0", Digit1: "speed1", Digit2: "speed2", Digit3: "speed3",
  Numpad0: "speed0", Numpad1: "speed1", Numpad2: "speed2", Numpad3: "speed3",
};
const FLY_KEYS = new Set([
  "KeyW", "ArrowUp", "KeyS", "ArrowDown", "KeyA", "ArrowLeft", "KeyD", "ArrowRight",
  "KeyE", "KeyR", "KeyQ", "KeyF", "Space", "ShiftLeft", "ShiftRight",
]);

const dead = (v: number, d = 0.15) => (Math.abs(v) < d ? 0 : (Math.sign(v) * (Math.abs(v) - d)) / (1 - d));

export class Input {
  enabled = true;
  invertClimb = false;
  private keys = new Set<string>();
  private listeners = new Map<InputAction, (() => void)[]>();
  private touch = [0, 0, 0, 0];
  private buttons = { boost: false, brake: false };
  private taps = new Taps();
  /** Where the last double tap or long press was. */
  spot = { x: 0, y: 0 };
  private pointers = new Map<number, { x: number; y: number }>();
  private dragX = 0;
  private dragY = 0;
  private zoomValue = 1;
  private padCamera = false;
  private abort = new AbortController();

  constructor(surface: HTMLElement) {
    const signal = this.abort.signal;
    surface.style.touchAction = "none";

    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const action = ACTION_KEYS[e.code];
      if (action) {
        // Or the slash would be typed into the search box it opens.
        if (action === "search") e.preventDefault();
        // Only pause gets through while disabled, so Escape can still close menus.
        if (!e.repeat && (this.enabled || action === "pause")) this.fire(action);
        return;
      }
      if (!this.enabled || !FLY_KEYS.has(e.code)) return;
      // A slider reached with the keyboard keeps its arrow keys; after a mouse or finger it is not focused.
      if (slider(e.target) && e.code.startsWith("Arrow")) return;
      this.keys.add(e.code);
      e.preventDefault();
    }, { signal });
    window.addEventListener("keyup", (e) => { this.keys.delete(e.code); }, { signal });
    window.addEventListener("blur", () => this.release(), { signal });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.release(); }, { signal });

    surface.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.button === 0) this.taps.press(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      try { surface.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }, { signal });
    surface.addEventListener("pointermove", (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p || !this.enabled) return;
      this.taps.move(e.pointerId, e.clientX, e.clientY);
      if (this.pointers.size === 1) {
        this.dragX += e.clientX - p.x;
        this.dragY += e.clientY - p.y;
      } else {
        // Two fingers: pinch to change camera distance.
        for (const [id, o] of this.pointers) {
          if (id === e.pointerId) continue;
          const before = Math.hypot(p.x - o.x, p.y - o.y);
          const after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
          if (before > 10 && after > 10) this.setZoom(this.zoomValue * (before / after));
          break;
        }
      }
      p.x = e.clientX;
      p.y = e.clientY;
    }, { signal });
    const up = (e: PointerEvent) => { this.pointers.delete(e.pointerId); };
    surface.addEventListener("pointerup", (e) => {
      up(e);
      if (this.taps.lift(e.pointerId, e.timeStamp) && this.enabled) { this.spot = { x: e.clientX, y: e.clientY }; this.fire("hover"); }
    }, { signal });
    surface.addEventListener("pointercancel", (e) => { up(e); this.taps.clear(); }, { signal });
    surface.addEventListener("lostpointercapture", up, { signal });
    surface.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    surface.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (this.enabled) this.setZoom(this.zoomValue * Math.exp(e.deltaY * (e.deltaMode === 1 ? 0.03 : 0.001)));
    }, { signal, passive: false });
  }

  /** Camera distance multiplier, 0.6 (close) to 3 (far). */
  get zoom(): number { return this.zoomValue; }
  setZoom(z: number) { this.zoomValue = clamp(z, 0.6, 3); }

  on(action: InputAction, cb: () => void): void {
    const list = this.listeners.get(action) ?? [];
    list.push(cb);
    this.listeners.set(action, list);
  }
  private fire(action: InputAction) { for (const cb of this.listeners.get(action) ?? []) cb(); }

  setTouch(leftX: number, leftY: number, rightX: number, rightY: number): void {
    this.touch = [leftX, leftY, rightX, rightY];
  }
  setButton(name: "boost" | "brake", down: boolean): void { this.buttons[name] = down; }

  private release() {
    this.keys.clear();
    this.pointers.clear();
    this.taps.clear();
    this.touch = [0, 0, 0, 0];
    this.buttons.boost = this.buttons.brake = false;
    this.dragX = this.dragY = 0;
  }

  read(dt: number): ControlInput {
    const out: ControlInput = { turn: 0, throttle: 0, climb: 0, boost: false, brake: false, lookX: 0, lookY: 0 };
    const dx = this.dragX, dy = this.dragY;
    this.dragX = this.dragY = 0;
    const pad = this.pad();
    if (!this.enabled) {
      this.keys.clear();
      this.taps.clear();
      return out;
    }
    if (this.taps.tick(performance.now())) { this.spot = { ...this.taps.spot }; this.fire("halt"); }
    const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0);
    const inv = this.invertClimb ? -1 : 1;
    const [lx, ly, rx, ry] = this.touch.map((v) => dead(v, 0.08));
    out.turn = k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft") + lx;
    out.throttle = k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown") + ly;
    out.climb = k("KeyE", "KeyR") - k("KeyQ", "KeyF") + ry * inv;
    out.boost = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.buttons.boost;
    out.brake = this.keys.has("Space") || this.buttons.brake;
    out.lookX = dx * 0.005 + rx * 1.8 * dt;
    out.lookY = -dy * 0.004;

    if (pad) {
      const axis = (i: number) => dead(pad.axes[i] ?? 0);
      const button = (i: number) => pad.buttons[i]?.value ?? 0;
      out.turn += axis(0);
      out.throttle -= axis(1);
      out.lookX += axis(2) * 2 * dt;
      out.lookY -= axis(3) * 1.2 * dt;
      out.climb += (dead(button(7), 0.05) - dead(button(6), 0.05)) * inv;
      out.brake ||= button(0) > 0.5;
      out.boost ||= button(1) > 0.5;
    }
    out.turn = clamp(out.turn, -1, 1);
    out.throttle = clamp(out.throttle, -1, 1);
    out.climb = clamp(out.climb, -1, 1);
    return out;
  }

  private pad(): Gamepad | null {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) if (p?.connected && p.mapping === "standard") { pad = p; break; }
    const y = !!pad?.buttons[3]?.pressed;
    if (y && !this.padCamera && this.enabled) this.fire("camera");
    this.padCamera = y;
    return pad;
  }

  dispose(): void {
    this.abort.abort();
    this.release();
    this.listeners.clear();
  }
}

const slider = (t: EventTarget | null): boolean => typeof HTMLInputElement !== "undefined" && t instanceof HTMLInputElement && t.type === "range";

function typing(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
  return t instanceof HTMLInputElement && !["checkbox", "radio", "button", "range"].includes(t.type);
}
