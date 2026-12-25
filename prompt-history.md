# FlyChennai decisions

What the owner asked for and what was decided, in order. No personal details. Earlier wordings are in the Git history.

## Brief

A browser drone simulator over Chennai, one of the mangoidiots.com games, hosted on GitHub Pages. Efficient 3D engine, OpenStreetMap and other public data. Start at Marina Beach; turn, climb and change speed; presets for the time of day; save and continue in the browser; JSON export and import. Keep a record of the requests without personal details.

| Question | Answer |
|---|---|
| Area | 15 km around Marina Beach |
| Look | Satellite colours for the ground, with drawn roads, water, parks and 3D buildings |
| Devices | Desktop and mobile |
| Extras | Landmark discovery, Tamil and English names, minimap with jump-to, drone and wind sound |

## Standing rules

- A new version goes live only when the owner says so. It is tried in a private preview first.
- The repository is public, so nothing private goes in it. It moved to a fresh one on 25 December 2026, with the history up to 2.6.1.
- Public data only, credited. No live imagery service: Esri's terms do not allow storing its pictures.
- Byline: "A free drone flight simulator". The Auto drone and Sea breeze are the defaults.

## Versions

| Version | Asked for | Decided |
|---|---|---|
| 1.0.0 | The brief | Approved after a private preview |
| 2.0.0 | More drones and soothing sounds, many more landmarks, speed control, richer ground and buildings, logo and byline | Four drones, three generated sounds, 270 places, speed panel. ISRO images left for later |
| 2.0.1 | Shorter place cards, drone and sound on the control panel, a view that follows the height | Cards stay while held; the camera tips down with height |
| 2.1.0, 2.1.1 | Hide the controls while flying, with settings | On by default on phones; a tap brings them back |
| 2.2.0 | Road names that do not clutter, a way to turn them off, settings remembered | A few at a time along the road, English unless names are Tamil only |
| 2.3.0, 2.3.1 | Stop over a place, fly round a surprise place, Wikipedia and sharing, a hint that cards can be tapped | Double tap stops and goes on; "Surprise me"; place pages; "More" on cards |
| 2.4.0 | Search and fly there; double tap a name to go | A double tap on the way always stops, so a slip does no harm. First published version |
| 2.5.0, 2.5.1 | Grouped settings, Mangoidiots logo, About easy to spot | 2.5.0 grouped only the inner Settings page. 2.5.1 grouped the first menu screen, which was meant |
| 3.0 test | A separate version with ISRO images | An independent check found them clearly better on the map and hardly visible in flight. Dropped except for the map |
| 2.6.0 | Only the satellite map; a clear public data statement; tidy documents; remove the ISRO source files | Statement in About and the README. Source scenes, with their release and tag, to be removed after publishing |
| 2.6.1 | Choosing another sound should stop the earlier one | Waves, birds and wind had kept playing under every sound. They now belong to Sea breeze only |
| 2.6.2 | Check link previews and search | Previews were right. Added a readable description, game details for search engines, a sitemap and robots.txt |
| 2.6.3 | MIT or Apache | MIT, as three.js uses it and no library conflicts. Code only; notices for the libraries and fonts added |
