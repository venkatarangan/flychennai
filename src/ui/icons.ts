/** Inline icons. These strings are fixed in the code, never built from data. */
const wrap = (body: string, fill = false) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="${fill ? "currentColor" : "none"}" stroke="${fill ? "none" : "currentColor"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  menu: wrap('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: wrap('<path d="M6 6l12 12M18 6L6 18"/>'),
  back: wrap('<path d="M15 5l-7 7 7 7"/>'),
  camera: wrap('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  sound: wrap('<path d="M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/>'),
  muted: wrap('<path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"/>'),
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
