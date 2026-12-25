/** One place: what it is, flying round it, reading about it and sharing where it is. */
import { latToZ, lonToX } from "../core/geo.ts";
import type { Landmark } from "../core/types.ts";
import { gameLink, mapLink, wikipediaLink } from "../landmarks/links.ts";
import type { App } from "./app.ts";
import type { Page } from "./dialog.ts";
import { button, h, ta } from "./dom.ts";

export function placePage(app: App, l: Landmark, done: () => void): Page {
  return {
    title: l.en,
    render: (body) => {
      const status = h("p", { class: "quiet", role: "status" });
      const copy = (url: string, text: string) => async () => {
        app.click();
        try {
          await navigator.clipboard.writeText(url);
          status.textContent = text;
        } catch {
          const box = h("input", { type: "text", readonly: true, value: url, "aria-label": "Link to copy" });
          status.replaceChildren("Select this link and copy it.", box);
          box.focus();
          box.select();
        }
      };
      const wiki = wikipediaLink(l);
      body.append(
        h("p", { class: "place-ta" }, ta(l.ta)),
        h("p", {}, l.blurb),
        h("div", { class: "stack place-acts" },
          button("Fly there", () => { app.flyTo({ kind: "place", en: l.en, ta: l.ta, area: "", x: lonToX(l.lon), z: latToZ(l.lat), place: l }); done(); }, "btn primary row"),
          button("Circle it", () => { app.circle(l); done(); }, "btn row"),
          h("a", { class: "btn row", href: wiki.url, target: "_blank", rel: "noopener noreferrer" }, wiki.exact ? "Read on Wikipedia" : "Search Wikipedia"),
          button("Copy map link", copy(mapLink(l), "Map link copied. It opens this spot in Google Maps."), "btn row"),
          button("Copy game link", copy(gameLink(l), "Game link copied. It starts FlyChennai at this place."), "btn row")),
        status);
    },
  };
}
