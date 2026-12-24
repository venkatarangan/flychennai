# FlyChennai

FlyChennai is a drone flying game over real Chennai, in the browser. Start at Marina Beach, fly east over the sea, turn back inland, and look down on the city. It is part of the Mangoidiots games.

It runs as a static site. There is no server, no account and no tracking.

## Features

- A 15 km area around Marina Beach, built from real map data.
- Real building footprints with estimated heights.
- Six times of day: dawn, morning, noon, golden hour, dusk and night.
- 41 landmarks with Tamil and English names. Fly close to discover them.
- A minimap, and a map that lets you jump to any place.
- Saves and trips stored in the browser. Save any time and continue later.
- Export saves and trips to a JSON file, and import them back.
- Works on desktop and touch screens.
- Generated sound (drone hum and wind). No audio files are needed.
- No accounts, no analytics, and no runtime requests to other sites.

## Controls

| Action | Keys |
|---|---|
| Faster or slower (cruise speed holds when released) | W / S or Up / Down |
| Turn left or right | A / D or Left / Right |
| Go up | E or R |
| Go down | Q or F |
| Stop and hover | Space |
| Boost | Shift |
| Change camera | C |
| Open map | M |
| Change time of day | T |
| Show or hide labels | L |
| Mute or unmute sound | N |
| Quick save | K |
| Help | H |
| Pause | P or Esc |
| Look around | Drag with the mouse |
| Zoom | Mouse wheel |

Touch screens:

- Left stick: turn and change speed.
- Right stick: go up and down, and look around.

Gamepads also work.

## Run it locally

You need Node.js 24 or newer.

```bash
npm install
npm run dev        # development server, with live reload
npm run build      # type check and build into dist/
npm run preview    # serve the built dist/ folder to test it
```

Do not open `index.html` directly from disk (by double-clicking it). The game loads map data and modules, and browsers block that when the page comes from a file address. Use `npm run dev` or `npm run preview`.

## Publish on GitHub Pages

The site builds and deploys with the workflow in `.github/workflows/deploy-pages.yml`, which runs the tests, builds the site and publishes it. It starts by hand for now. To deploy on every push to `main`, uncomment the two `push` lines at the top of that file.

1. Create a new repository on GitHub, for example `flychennai`.
2. Push this project to the `main` branch.
3. Open the repository on GitHub. Go to Settings, then Pages.
4. Under Source, choose GitHub Actions.
5. Open the Actions tab, choose "Deploy GitHub Pages", select Run workflow, and wait for it to finish green.
6. Open the site at `https://<username>.github.io/flychennai/`. Check that the drone starts at Marina Beach and that the map loads.

To use your own domain, `flychennai.mangoidiots.com`, do this later:

1. At your DNS provider, add a CNAME record. Name: `flychennai`. Value: `<username>.github.io`.
2. On GitHub, go to Settings, then Pages. Enter `flychennai.mangoidiots.com` as the custom domain and save.
3. When GitHub makes it available, tick Enforce HTTPS.

You do not need a `CNAME` file in the repository when you deploy with Actions. The custom domain is set in the Pages settings.

## Project layout

```
.github/workflows/   Deploy workflow for GitHub Pages
docs/                Design notes (DESIGN.md)
public/data/         Map data: tiles, satellite images, minimap, area names
src/core/            Shared types and geometry
src/world/           Terrain, buildings, roads, sea, trees, sky, lighting
src/flight/          Drone flight and camera
src/landmarks/       Landmark data (landmarks.json)
src/ui/              On-screen interface
src/storage/         Saves, trips, import and export
src/audio/           Generated sound
src/assets/          Logo and other assets
tests/               Unit tests (npm test)
tools/data/          Scripts that build the map data
index.html           Entry page
vite.config.js       Build settings (relative paths, so the site works on any path)
```

## Where saves are kept

Saves and trips are stored in your browser's local storage, under the key `flychennai:v1`. They stay on your computer. They are not sent anywhere.

Clearing your browser data (site data, cookies or local storage) removes them. Before you clear browser data, or before you switch browsers or computers, export your saves to a JSON file from the menu. You can import that file later.

## Rebuild the map data

The map data in `public/data` is built by the scripts in `tools/data`. See `tools/data/README.md` for the steps, sources and tools needed.

## Data credits and licences

| Source | Used for | Licence or credit |
|---|---|---|
| OpenStreetMap contributors | Roads, parks, water, land use, names, landmarks | ODbL 1.0 |
| Overture Maps Foundation | Buildings, roads, water, land use, place names (compiled from OpenStreetMap and others) | ODbL 1.0 |
| Google Open Buildings | Building footprints and estimated heights | CC BY 4.0 / ODbL |
| Google Open Buildings 2.5D Temporal | Building heights | CC BY 4.0 |
| Microsoft building footprints | Building footprints | ODbL |
| Copernicus Sentinel-2 | Satellite imagery | Modified Copernicus Sentinel data 2026 |
| Copernicus DEM | Terrain heights | © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA |
| Baloo Thambi 2 (font) | Titles, Tamil and Latin | SIL Open Font License 1.1 |
| Mukta Malar (font) | Text, Tamil and Latin | SIL Open Font License 1.1 |
| three.js | 3D rendering | MIT |

The files in `public/data` are a derived database built from OpenStreetMap and other sources. That database is shared under the ODbL 1.0 licence. If you use or share it, keep the credits above, and share any changes you make to the database under the same licence.

## Limits

- Building heights are estimates. They can be wrong.
- Satellite pixels are 10 m. Close to the ground the imagery looks blurry.
- Landmark models are simplified.
- This is a game. Do not use it for real navigation or for planning real drone flights.
