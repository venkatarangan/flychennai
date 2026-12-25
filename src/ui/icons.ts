/** Inline icons and pictures. These strings are fixed in the code, never built from data. */
import type { CategoryId, DroneId } from "../core/types.ts";
const wrap = (body: string, fill = false) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="${fill ? "currentColor" : "none"}" stroke="${fill ? "none" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  arrow: wrap('<path d="M12 3l7 17-7-4-7 4z"/>', true),
  menu: wrap('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: wrap('<path d="M15 5l-7 7 7 7"/>'),
  search: wrap('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>'),
  next: wrap('<path d="M9 5l7 7-7 7"/>'),
  camera: wrap('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  sound: wrap('<path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/>'),
  muted: wrap('<path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"/>'),
  drone: wrap('<circle cx="5.5" cy="6" r="3"/><circle cx="18.5" cy="6" r="3"/><circle cx="5.5" cy="18" r="3"/><circle cx="18.5" cy="18" r="3"/><path d="M7.6 8.1l2.4 2.4M16.4 8.1L14 10.5M7.6 15.9L10 13.5M16.4 15.9L14 13.5M10 10h4v4h-4z"/>'),
  map: wrap('<path d="M9 5L3 7v12l6-2 6 2 6-2V5l-6 2zM9 5v12M15 7v12"/>'),
  compass: wrap('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>'),
  pin: wrap('<path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>'),
  dawn: wrap('<path d="M3 18h18M7 18a5 5 0 0110 0M12 4v6M9 7l3-3 3 3M4 12l2 1M20 12l-2 1"/>'),
  morning: wrap('<path d="M3 19h18M6 19a6 6 0 0112 0M12 7v2M5 10l1.5 1.5M19 10l-1.5 1.5"/>'),
  noon: wrap('<circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
  golden: wrap('<circle cx="12" cy="11" r="5"/><path d="M3 19h18M7 22h10M12 2v2M3.5 11h2M18.5 11h2"/>'),
  dusk: wrap('<path d="M3 18h18M7 18a5 5 0 0110 0M12 10V4M9 7l3 3 3-3M6 21h12"/>'),
  night: wrap('<path d="M20 14.5A8.5 8.5 0 019.5 4a8.5 8.5 0 1010.5 10.5z"/>'),
};
export type IconName = keyof typeof ICONS;

/** One simple 24 by 24 line shape per landmark category, used on map labels and in the collections page. */
export const CATEGORY_PATHS: Record<CategoryId, string> = {
  monument: "M5 20h14M8 20V9l4-5 4 5v11",
  temple: "M4 20h16M6 20l3-13h6l3 13M8 14h8M12 7V3",
  church: "M12 2v7M9 5h6M6 21v-8l6-4 6 4v8z",
  mosque: "M6 21v-8c0-4 4-5 6-9 2 4 6 5 6 9v8z",
  station: "M6 4h12v12H6zM6 10h12M9 16l-2 5M15 16l2 5",
  water: "M3 9c3-3 6 3 9 0s6-3 9 0M3 16c3-3 6 3 9 0s6-3 9 0",
  park: "M12 21v-7M12 15a6 6 0 100-12 6 6 0 000 12z",
  learning: "M12 7C9 5 6 5 3 6v13c3-1 6-1 9 1 3-2 6-2 9-1V6c-3-1-6-1-9 1zM12 7v13",
  culture: "M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.8 6.4 20l1.3-6.2L3 9.5l6.3-.7z",
  market: "M5 9h14l-1 12H6zM9 9V7a3 3 0 016 0v2",
  civic: "M3 9l9-6 9 6zM6 12v6M10 12v6M14 12v6M18 12v6M3 21h18",
  bridge: "M2 9h20M5 9v11M19 9v11M5 18c2-8 12-8 14 0",
  industry: "M3 21V10l6 4v-4l6 4V4h4l2 17z",
};
/** Pin and icon colours, all dark enough to read on white. */
export const CATEGORY_COLORS: Record<CategoryId, string> = {
  monument: "#8a4b08", temple: "#c2410c", church: "#4f46e5", mosque: "#047857", station: "#b42318",
  water: "#0369a1", park: "#4d7c0f", learning: "#7c3aed", culture: "#be185d", market: "#a16207",
  civic: "#475569", bridge: "#0f766e", industry: "#57534e",
};
export const categoryIcon = (id: CategoryId) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="${CATEGORY_COLORS[id]}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${CATEGORY_PATHS[id]}"/></svg>`;

const picture = (body: string) => `<svg viewBox="0 0 96 64" width="96" height="64" aria-hidden="true">${body}</svg>`;
const rotor = (x: number, y: number) => `<ellipse cx="${x}" cy="${y}" rx="13" ry="3.5" fill="#cfd8e8" stroke="#1F2A3A" stroke-width="1.5"/>`;

export const DRONE_PICTURES: Record<DroneId, string> = {
  mango: picture(`<path d="M24 24L40 34M72 24L56 34" stroke="#1F2A3A" stroke-width="4"/>${rotor(20, 22)}${rotor(76, 22)}
    <path d="M48 16c14 0 21 11 19 24-2 12-12 18-24 17-12-2-17-11-14-21 3-12 8-20 19-20z" fill="#FFCE00" stroke="#1F2A3A" stroke-width="2"/>
    <path d="M49 16c2-8 10-10 17-7-3 8-10 9-17 7z" fill="#7DA62C"/>
    <circle cx="40" cy="35" r="6.5" fill="#fff" stroke="#1F2A3A" stroke-width="2.5"/><circle cx="56" cy="35" r="6.5" fill="#fff" stroke="#1F2A3A" stroke-width="2.5"/>
    <path d="M46.5 34h3M41 47q7 5 14 0" fill="none" stroke="#1F2A3A" stroke-width="2.5" stroke-linecap="round"/><circle cx="40" cy="36" r="2" fill="#1F2A3A"/><circle cx="56" cy="36" r="2" fill="#1F2A3A"/>`),
  auto: picture(`<path d="M20 20l14 8M76 20L62 28" stroke="#1F2A3A" stroke-width="3"/>${rotor(18, 18)}${rotor(78, 18)}
    <path d="M26 34c1-14 8-20 22-20s21 6 22 20z" fill="#22272f"/>
    <path d="M25 32h46v18H25z" fill="#FFD400" stroke="#1F2A3A" stroke-width="2"/>
    <path d="M34 34h28l-3-12H37z" fill="#bfe3f5" stroke="#1F2A3A" stroke-width="2"/>
    <circle cx="48" cy="42" r="4.5" fill="#fff8d8" stroke="#1F2A3A" stroke-width="2"/>
    <circle cx="31" cy="53" r="6" fill="#1F2A3A"/><circle cx="65" cy="53" r="6" fill="#1F2A3A"/><circle cx="48" cy="55" r="5" fill="#1F2A3A"/>`),
  kingfisher: picture(`<path d="M42 34C28 16 14 12 3 14c6 14 18 24 36 26z" fill="#0f8fb3"/><path d="M54 34c14-18 28-22 39-20-6 14-18 24-36 26z" fill="#0f8fb3"/>
    <path d="M42 50l-6 12h24l-6-12z" fill="#0b6f8d"/>
    <ellipse cx="48" cy="40" rx="11" ry="15" fill="#7b3f1d"/><ellipse cx="48" cy="38" rx="6.5" ry="9" fill="#fff"/>
    <circle cx="48" cy="21" r="10" fill="#7b3f1d"/><path d="M52 19l30 6-29 5z" fill="#d92d20" stroke="#7a1a12" stroke-width="1"/><circle cx="50" cy="19" r="2.4" fill="#111"/>`),
  camera: picture(`<path d="M20 24l20 10M76 24L56 34M24 46l18-8M72 46l-18-8" stroke="#8b93a3" stroke-width="4" stroke-linecap="round"/>
    ${rotor(19, 21)}${rotor(77, 21)}${rotor(23, 43)}${rotor(73, 43)}
    <path d="M36 27h24l5 8-5 9H36l-5-9z" fill="#f4f6fa" stroke="#1F2A3A" stroke-width="2"/>
    <rect x="42" y="44" width="12" height="11" rx="4" fill="#3a404c"/><circle cx="48" cy="50" r="3.2" fill="#9fd3ee" stroke="#111" stroke-width="1.5"/>`),
};
