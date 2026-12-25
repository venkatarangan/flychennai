<p align="center">
  <img src="docs/brand/logo.webp" alt="FlyChennai logo" width="220">
</p>

# FlyChennai

**A free drone flight simulator**

Fly a small drone over real Chennai, in the browser. Take off from Marina Beach, head inland over the streets, and find the city's landmarks. FlyChennai is part of the Mangoidiots games and will live at flychennai.mangoidiots.com.

It runs as a static site. There is no server, no account and no tracking.

![FlyChennai: a drone over Marina Beach at sunset, with the Chennai skyline](docs/brand/social-preview.webp)

## Features

- A 15 km area around Marina Beach, built from real map data.
- Real building footprints with estimated heights.
- 270 landmarks with Tamil and English names, in 13 collections such as temples, stations and lakes. Fly close to discover them.
- Four drones: Auto (a flying auto-rickshaw), Mango, Kingfisher and Camera drone.
- Road and street names written along the roads. Small streets show when you fly low, main roads until about 250 m. They are in English, or in Tamil if you choose Tamil place names. You can turn them off in Settings.
- The map has a satellite view, with detail from ISRO (Resourcesat LISS-IV) over Copernicus Sentinel-2 colour.
- Search (the magnifying glass) finds a place, an area or a road, and the drone flies there from where you are at cruise speed. Local spellings and names such as Mount Road or ECR work too.
- "Surprise me" flies you slowly round a place picked by chance, new ones first. Steer at any time to take over.
- Tap a place card, or hold a place's name over the city, to read about it on Wikipedia, copy a map link or a game link, or fly round it.
- Your settings, camera distance and map direction are remembered in the browser for next time.
- Three sound styles: Sea breeze, Calm hum and Evening raga. All are generated in the browser and change with speed, height, place and time of day.
- A speed panel with a slider and Slow, Cruise and Fast buttons.
- Six times of day: dawn, morning, noon, golden hour, dusk and night.
- A minimap, a pointer to the nearest place still to find, and a map that lets you jump to any place.
- Saves and trips stored in the browser. Save any time and continue later. Version 1 saves still work.
- Export saves and trips to a JSON file, and import them back.
- Works on desktop and touch screens.
- No accounts, no analytics, and no runtime requests to other sites.

## Controls

| Action | Keys |
|---|---|
| Faster or slower (cruise speed holds when released) | W / S or Up / Down |
| Set speed to Slow, Cruise or Fast | 1, 2 or 3 |
| Set speed to zero | 0 |
| Turn left or right | A / D or Left / Right |
| Go up | E or R |
| Go down | Q or F |
| Search, and fly there | / |
| Fly to a place and stop | Double click its name |
| Surprise me: fly round a place picked by chance | G |
| Stop and hover | Space, or double click the city. Double click again to fly on |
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

- Speed panel: drag the slider, or tap Slow, Cruise or Fast.
- Drone and Sound buttons on the same panel: change the drone or the sound while you fly. They are there on a computer too.
- Hidden controls: they fade away while you fly, so more of the city shows. Tap the view to bring them back. Both sticks still work while hidden. This is on for phones and tablets and off for computers.
- Place card: it goes after 2.5 seconds. Press and hold it to keep reading.
- Settings lets you choose how soon the controls hide, whether they hide while you steer, how long place cards stay, and which road names show.
- Left stick: turn and change speed.
- Double tap a place's name: fly there and stop. Double tap anywhere to stop on the way.
- Hold a place's name: stop there and see more about it.
- Double tap the city, or press and hold it: stop and hover. Double tap again to fly on.
- Boost and Stop: hold to go faster, or to hover.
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

A private repository can use Pages on a paid GitHub plan. The published site itself is still open to anyone who has the address, so publish only when you are ready for others to see it.

1. Open the repository on GitHub. Go to Settings, then Pages.
2. Under Source, choose GitHub Actions.
3. Open the Actions tab, choose "Deploy GitHub Pages", select Run workflow, and wait for it to finish green.
4. Open the site at `https://<username>.github.io/flychennai/`. Check that the drone starts at Marina Beach and that the map loads.

To use your own domain, `flychennai.mangoidiots.com`, do this later:

1. Publish the site once, as above.
2. On GitHub, go to Settings, then Pages. Enter `flychennai.mangoidiots.com` as the custom domain and save. Do this before the DNS record, so nobody else can claim the address on GitHub.
3. In Cloudflare, add a CNAME record. Name: `flychennai`. Target: `<username>.github.io`, without the repository name. Proxy status: DNS only (grey cloud), so GitHub can check the domain and issue its certificate. TTL: Auto.
4. When GitHub makes it available, tick Enforce HTTPS. This can take up to a day.

You do not need a `CNAME` file in the repository when you deploy with Actions. The custom domain is set in the Pages settings.

### Logo and social picture

| File | Used for |
|---|---|
| `docs/brand/logo.webp`, `docs/brand/social-preview.webp` | Originals, and this page |
| `src/assets/logo.webp` | Start screen and About page |
| `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png` | Home screen icons |
| `public/social-preview.jpg` | The picture shown when the site's link is shared |

`index.html` gives the social picture its full address on flychennai.mangoidiots.com, so link previews work only after that domain is connected. GitHub's own link preview for this repository is set by hand: Settings, General, Social preview, then upload `public/social-preview.jpg`.

## Project layout

```
.github/workflows/   Deploy workflow for GitHub Pages
docs/                Design notes (DESIGN.md, DESIGN-V2.md), ISRO image guide, handover guide, logo and social picture originals
public/data/         Map data: tiles, satellite images, minimap, area names
src/core/            Shared types and geometry
src/world/           Terrain, buildings, roads, sea, trees, sky, lighting
src/flight/          Drone flight, drone looks and camera
src/landmarks/       Landmark data (landmarks.json)
src/ui/              On-screen interface
src/storage/         Saves, trips, import and export
src/audio/           Generated sound styles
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
| ISRO Resourcesat-2A LISS-IV | Fine detail of the satellite map (`public/data/sat5`) | ISRO-IRS, under ISRO's own terms |
| Copernicus DEM | Terrain heights | © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA |
| Baloo Thambi 2 (font) | Titles, Tamil and Latin | SIL Open Font License 1.1 |
| Mukta Malar (font) | Text, Tamil and Latin | SIL Open Font License 1.1 |
| three.js | 3D rendering | MIT |

The files in `public/data` are a derived database built from OpenStreetMap and other sources. That database is shared under the ODbL 1.0 licence. If you use or share it, keep the credits above, and share any changes you make to the database under the same licence. The ISRO detail in `public/data/sat5` is not part of it and stays under ISRO's terms.

## Limits

- Building heights are estimates. They can be wrong.
- Satellite pixels are 10 m, or 5 m on the satellite map. Close to the ground the imagery looks blurry.
- Landmark models are simplified.
- This is a game. Do not use it for real navigation or for planning real drone flights.
