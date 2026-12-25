# FlyChennai 2 design

`docs/DESIGN.md` holds except where this file differs. No new runtime dependencies, no runtime requests to other sites, no audio or model files.

## Shared contract (`src/core/types.ts`)
- `DroneId = mango | auto | kingfisher | camera`, listed in `DRONES`. `Settings.drone`, default `auto`.
- `SoundId = breeze | hum | raga`, listed in `SOUNDS`. `Settings.sound`, default `breeze`.
- `SPEED_PRESETS` slow 8, cruise 20, fast 40 m/s.
- `Landmark.cat: CategoryId` and `Landmark.rank: 1|2|3` (1 = famous city-wide, 3 = local).
- Saves stay schema 1 under `flychennai:v1`. Version 1 saves and exports must load, with the new settings filled from the defaults. A landmark id from version 1 is never renamed or removed.

## Drones (`src/flight/DroneModel.ts`, `src/flight/looks/*`)
`new DroneModel(look?)`, `setLook(id)`, `update(dt, state, night)`, `object`. Same overall size (about 1.1 m) and same safety envelope. Budget: 6 draw calls and 15k triangles.
- **mango**: version 1, unchanged.
- **auto**: Chennai auto-rickshaw. Yellow body, black soft top, one front headlamp, three small wheels, rotors on short arms.
- **kingfisher**: white-throated kingfisher. Teal-blue back and wings, chestnut head and belly, white bib, large red bill. Wings beat slowly at low speed, glide when fast, tail fans when braking. 
- **camera**: slim white folding drone, grey arms, gimbal camera that stays level.
All readable from behind and above (the chase camera), lit at night.

## Sound (`src/audio/Sound.ts`)
`setStyle(id)`, `update(state, agl, input, night, place)` where `place = { coast, green, temple }`, each 0..1. Everything is synthesised. It must never loop audibly: noise of 10 s or more, several slow unrelated modulators, sparse random events.
- **breeze** (default): soft wind with gusts, rotors barely there, waves breaking near the coast, birds over parks by day, crickets at night.
- **hum**: warm, quiet rotors that lean gently with speed and climb, and nothing else.
- **raga**: tanpura-like drone (Sa, Pa, upper Sa) with slow, sparse plucked or flute-like notes from a pentatonic raga that suits the hour (Bhupali morning and day, Hamsadhwani evening, Malkauns-like at night), and nothing else. Original phrases generated at random, never a known tune.
Only one style is ever heard: the change takes 0.4 s, and the shared layer of surf, birds, crickets and temple bells (`Ambience`) plays with the breeze alone (`Style.ambience`, 0 for the others). No harsh band above 4 kHz, no sudden jumps, peak below -6 dBFS at full volume.

## Speed control
- On screen: a slider for the set speed from 0 to 144 km/h with buttons Slow, Cruise, Fast and Stop. It shows set and actual speed. Works by mouse, touch and keyboard.
- Keys 1, 2, 3 choose the presets and 0 sets zero. W and S and the left stick still change it, and the slider follows.
- `Drone.setTargetSpeed(v)`.

## Landmarks
270 places. From any built-up tile inside 14 km the nearest landmark is at most 1.5 km away, median under 0.9 km. Positions come from OSM or Overture geometry, never from memory. Every entry has English, Tamil, category, rank, label height, radius and one plain factual sentence. If a fact cannot be supported, describe what it is and where. No private homes, no small shops, no defence interiors.
Collections group landmarks by category, with a count found and total, in a menu page and in the discovery message.

## Height (2.0.1)
Above 40 m the following and nose cameras tip down, by up to 0.24 rad at 260 m, so the streets below stay in view. Climb speed grows from 14 m/s near the ground to 36 m/s at 360 m. For trees, buildings and ground sharpness, height counts half as much as distance, so nothing vanishes below a climbing drone. Shadows cover a wider square with height and fade out at its edge. The minimap shows 1.8 km near the ground and up to 4.2 km from the top.

## Hidden controls (2.1.0)
`src/ui/autohide.ts` holds the rules, without any page code, and `UI.tick` applies them. Controls fade after 5 s without a press, or after 3 s of steering. A tap on the view, or a finger resting there for 0.6 s, brings them back, and that press never works a button. Dragging to look does not. Sticks work while hidden and show faintly in use. Speed, height, the map credit and place cards stay. Nothing fades while a menu, list or tip is open. Those are the default times. Settings offers never, 3, 5 or 10 s (steering takes 0.6 of that, or can be left out), and place cards for 1.5, 2.5, 4 or 6 s, or none. A place still counts and chimes with cards off. The choices are kept in this browser under `flychennai:v1:display` and are not exported.

## Road names (2.2.0)
`tools/data/build_roadnames.py` writes `public/data/roads.json`: tidied names `[English, Tamil]`, and straight pieces of road as runs of seven whole numbers (name, x1, z1, x2, z2, letter size in decimetres, rank 0 main, 1 medium, 2 small). Bridges, tunnels, slip roads and names that are only descriptions are left out. It loads after the game is ready; without it there are simply no road names.
`src/landmarks/RoadNames.ts` picks at most 12 names (8 on phones) about three times a second, nearest and biggest roads first. A name can sit anywhere along its piece: it tries the spot nearest to where the camera looks, then spots to each side, and takes the first that is in view, readable, clear of buildings, place boards, other names and the drone. One name does not repeat within 330 m. Names lie flat, and lean up to 0.7 rad towards the camera when seen from low down. Ranks fade at 220 to 280 m, 130 to 180 m and 75 to 100 m above the ground.

Names are in English unless place names are set to Tamil only. A name is laid again if the ground under it loads after it does.

## What is remembered
`flychennai:v1` holds the settings that go into an export. `flychennai:v1:display` holds this browser's own choices: hide time, steering, card time, road names, map direction (`north`), camera distance (`zoom`) and the satellite map (`satMap`). Everything is written when the page is hidden or closed as well. Continue keeps the time of day and camera as last set; loading a save point brings back its own.

## Stopping with a tap (2.3.0)
`src/flight/taps.ts` tells a double tap and a long press on the view from a drag (10 px) or a pinch. Double tap toggles between stopped and the speed before; a long press (600 ms) only stops. The first tap still brings hidden controls back. The first-flight tips go after 14 seconds of flight, later if pointed at.

## Flying round a place (2.3.0)
`src/flight/Circle.ts` fills in the turn, speed and camera angle to fly in and keep a circle of 70 to 130 m. Any steering, a speed button or a stop ends it; looking around only frees the camera. `surprise()` picks a place not found yet, not one of the last 12, famous ones more often.

## Search and fly there (2.4.0)
`src/landmarks/find.ts` lists the places, areas and roads, about 8,000 entries, built when a search first opens (a third of a second on a desktop). `fold()` turns the many English spellings of a Tamil name into one, and `ALSO` holds names people use that the map does not. Streets that share a name are split into groups by distance and told apart by area. A road longer than 2.5 km is joined at its nearest point.
`src/flight/Travel.ts` flies there at cruise speed and stops short of a place, facing it, or over a road, in line with it. Steering or a stop ends it; height, boost, the speed buttons and looking around do not. A double tap on a place's name starts it, and a double tap while on the way always stops.

## Place pages (2.3.0)
`src/ui/place.ts` is the page for one place. A tap on a place card opens it (the card shows "More"), and so does holding the card or a place's name over the city. `src/landmarks/links.ts` makes its links: Wikipedia, Google Maps, and `https://flychennai.mangoidiots.com/#<place id>`, which puts "Fly to <place>" first on the start screen. The page loads nothing from those sites; they open only when the player taps.
`src/landmarks/wiki.json`: `article` holds the exact article titles that OpenStreetMap records for the place; `search` holds search words for others, and Wikipedia opens the article itself when they match a title. Places in neither use their name and "Chennai". A new place needs no entry.

## Imagery
Ground colours in flight come from Sentinel-2 (`sat.core`, `sat.wide`). Each roof takes a tint sampled at its centre, blended with the paint palette.

**Satellite map (2.6.0).** The map page has a Map / Satellite switch, which the small map follows (`satMap` in the display choices). `src/ui/photo.ts` draws `sat.wide`, `sat.core` and, from 0.07 px/m, the ISRO squares of `sat.map`. Nothing else loads those squares. The credit ISRO-IRS shows on the map page, in flight while the small map is a satellite map, and in About.

`sat.map = { dir, res, chunk, x0, z0, n, have }`: square WebP files `dir/<cx>_<cz>.webp`, `chunk` metres wide with an 8 px border, north-west corner of 0_0 at `x0,z0`. `tools/data/build_liss4.py` makes them: LISS-IV aligned to Sentinel-2 by phase correlation, then used only for fine detail over Sentinel-2 colour.

The flying view can use the same squares if the entry is named `sat.fine`. It is off: in a comparison they changed the flying view by about 1.4%, against a third more fine contrast on the map. A version that also used stronger satellite colours in flight was tried and dropped. Its code is in the history, in the merged branch `v3-isro`.

## Menu (2.5.1)
The first screen has the groups Go somewhere, My flights, Settings and help, and My data, then About as its own row. Settings has its own groups. Both show the Mangoidiots logo in the top bar (`Page.mark`), and use two columns where there is room (`Page.roomy`).

## Brand
Byline, always in these words: **A free drone flight simulator**. Logo and social picture come from `docs/brand/`. In code use `src/assets/logo.webp`. Brand navy `#031D4D`, yellow `#FFD400`, white.

## Search and sharing (2.6.2)
`index.html` holds the preview tags, the game details (JSON-LD) and the description shown without JavaScript. `public/robots.txt` and `public/sitemap.xml` name the live address; change `lastmod` with a notable release.
