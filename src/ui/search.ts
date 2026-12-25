/** Finds a place, an area or a road, and flies there from here. */
import type { Finder, Target } from "../landmarks/find.ts";
import type { App } from "./app.ts";
import type { Page } from "./dialog.ts";
import { h, km, ta } from "./dom.ts";
import { categoryIcon } from "./icons.ts";

const ROAD = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 4L4 20M16 4l4 16M12 5v2M12 11v2M12 17v2"/></svg>';
const AREA = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7l8-3 8 3v10l-8 3-8-3z"/><circle cx="12" cy="12" r="2.5"/></svg>';

export function searchPage(app: App, done: () => void): Page {
  return {
    title: "Fly to a place",
    render: (body) => {
      const from = app.flight();
      const input = h("input", { type: "search", placeholder: "Place, area or road", "aria-label": "Place, area or road", autocomplete: "off", autocapitalize: "off", spellcheck: "false", enterkeyhint: "go", "data-focus": true });
      const note = h("p", { class: "quiet small", role: "status" });
      const list = h("ul", { class: "place-list finds" });
      let finder: Finder | null = null, hits: Target[] = [];
      const go = (t: Target) => { app.click(); app.flyTo(t); done(); };
      const fill = () => {
        if (!finder) return;
        const q = input.value.trim();
        hits = finder.search(q, from);
        note.textContent = !q ? "Nearest places. The drone flies there from here at cruise speed." : hits.length ? "" : "Nothing by that name. Try fewer letters, or another spelling.";
        list.replaceChildren(...hits.map((t) => {
          const mark = h("span", { class: "find-icon" });
          mark.innerHTML = t.place ? categoryIcon(t.place.cat) : t.kind === "road" ? ROAD : AREA;
          const where = t.kind === "area" ? "Area" : t.area && t.area !== t.en ? t.area : "";
          return h("li", {}, h("button", { type: "button", class: "place", onclick: () => go(t) }, mark,
            h("span", { class: "grow" }, h("strong", {}, t.en), h("span", { class: "quiet block small" }, where, where && t.ta ? " \u00b7 " : "", t.ta && ta(t.ta))),
            h("span", { class: "quiet small far" }, km(Math.round(Math.hypot(t.x - from.x, t.z - from.z) / 10) * 10))));
        }));
      };
      let timer = 0;
      input.addEventListener("input", () => { clearTimeout(timer); timer = window.setTimeout(fill, 90); });
      const form = h("form", { onsubmit: (e: Event) => { e.preventDefault(); clearTimeout(timer); fill(); if (input.value.trim() && hits[0]) go(hits[0]); } }, input);
      body.append(h("div", { class: "find" }, form, note, list));
      note.textContent = "Getting the list ready";
      // After the page has been drawn, as the first list takes a moment on a phone.
      const start = window.setTimeout(() => { finder = app.finder(); fill(); }, 30);
      return () => { clearTimeout(start); clearTimeout(timer); };
    },
  };
}
