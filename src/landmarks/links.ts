/** Links about a place, opened or copied only when the player asks. */
import type { Landmark } from "../core/types.ts";
import wiki from "./wiki.json" with { type: "json" };

const article = wiki.article as Record<string, string>, search = wiki.search as Record<string, string>;

/** The article OpenStreetMap names for the place, or a search, which opens the article itself when the name is its title. */
export function wikipediaLink(l: Landmark): { url: string; exact: boolean } {
  const title = article[l.id];
  if (title) return { url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_"))}`, exact: true };
  const words = search[l.id] ?? `${l.en}, Chennai`;
  return { url: `https://en.wikipedia.org/w/index.php?title=Special:Search&go=Go&search=${encodeURIComponent(words)}`, exact: false };
}

/** Opens in the phone's own map app, or in a browser. */
export const mapLink = (l: Landmark): string => `https://www.google.com/maps/search/?api=1&query=${l.lat},${l.lon}`;

export const GAME_URL = "https://flychennai.mangoidiots.com/";
export const gameLink = (l: Landmark): string => `${GAME_URL}#${l.id}`;
export const sharedId = (hash: string): string => /^#([a-z0-9_]{1,40})$/.exec(hash)?.[1] ?? "";
