import { ICONS, type IconName } from "./icons.ts";

type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Builds an element. Text children become text nodes, so data is never read as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c || c === "") el.append(c);
  return el;
}

export function icon(name: IconName): HTMLSpanElement {
  const s = h("span", { class: "icon" });
  s.innerHTML = ICONS[name];
  return s;
}

export function button(label: string, onClick: () => void, cls = "btn", iconName?: IconName): HTMLButtonElement {
  return h("button", { type: "button", class: cls, onclick: onClick }, iconName && icon(iconName), h("span", {}, label));
}

export function iconButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
  return h("button", { type: "button", class: "icon-btn", "aria-label": label, title: label, onclick: onClick }, icon(name));
}

export const ta = (text: string, cls = "") => h("span", { lang: "ta", class: cls }, text);

export function when(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return `today, ${time}`;
  if (days === 1) return `yesterday, ${time}`;
  return `${d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}, ${time}`;
}

export const km = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
export const duration = (s: number) => (s < 60 ? `${Math.round(s)} s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);
