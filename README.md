<p align="center">
  <img src="docs/brand/logo.webp" alt="FlyChennai logo" width="220">
</p>

# FlyChennai

**A free drone flight simulator**

Fly a small drone over Chennai in the browser, starting at Marina Beach: https://flychennai.mangoidiots.com

One of the Mangoidiots games. A static site with no server, accounts, analytics or requests to other sites.

![A drone over Marina Beach at sunset, with the Chennai skyline](docs/brand/social-preview.webp)

## Public data only

FlyChennai is built entirely from data its publishers have already made public.

- **ISRO:** the satellite map uses Resourcesat-2A LISS-IV images, supplied at 5 metres per pixel. The [Indian Space Policy 2023](https://www.isro.gov.in/media_isro/pdf/IndianSpacePolicy2023.pdf) makes ISRO's remote sensing data of 5 metres and coarser available "on 'free and open' basis to all". The images come from ISRO's own portal, [Bhoonidhi](https://bhoonidhi.nrsc.gov.in), whose [terms](https://bhoonidhi.nrsc.gov.in/bhoonidhi/htmls/TnC.html) allow publishing them with the credit ISRO-IRS.
- **Everything else:** Copernicus Sentinel-2 images at 10 metres, OpenStreetMap, and other open datasets listed under [Credits](#credits).

| Source | Detail | Smallest thing you can make out |
|---|---|---|
| Sentinel-2, used here | 10 m per pixel | A large building |
| ISRO LISS-IV, used here | 5 m per pixel | A street or a large roof |
| Esri World Imagery, public | About 0.3 m per pixel in central Chennai | A car |
| Google Maps satellite view, public | Finer than 1 m in cities | A car |

Esri's pictures are roughly 15 times finer than the best used here. FlyChennai's are also not live: the ISRO images were taken on 15 March 2025. One pixel is larger than a car, so people and cars cannot be seen. In the game, buildings are simple shapes with estimated heights, and the cars, boats and trees are decoration.

FlyChennai is not connected with or endorsed by ISRO or any government body.

## Features

- 15 km around Marina Beach, with real building footprints, roads and road names
- 270 landmarks in Tamil and English, in 13 collections to complete
- Search for a place, area or road and fly there. Local names such as Mount Road and ECR work
- "Surprise me", which circles a place picked by chance
- Street map and satellite map
- Four drones, three generated sound styles, six times of day
- Place pages with Wikipedia and shareable links
- Saves and trips kept in the browser, with JSON export and import
- Keyboard, mouse, touch and gamepad

## Controls

| Action | Keys |
|---|---|
| Faster, slower | W / S or Up / Down |
| Slow, Cruise, Fast | 1, 2, 3 |
| Zero speed | 0 |
| Turn | A / D or Left / Right |
| Up, down | E or R, Q or F |
| Boost | Shift |
| Stop, then fly on | Space, or double click the city |
| Fly to a place | Double click its name |
| Search | / |
| Surprise me | G |
| Look around, zoom | Drag, mouse wheel |
| Camera, map, time of day | C, M, T |
| Labels, mute, quick save | L, N, K |
| Help, pause | H, P or Esc |

On touch screens:

| Action | Touch |
|---|---|
| Speed and turn | Left stick |
| Height and look | Right stick |
| Fly to a place | Double tap its name |
| Stop, then fly on | Double tap the city |
| About a place | Tap its card, or hold its name |
| Bring hidden controls back | Tap the view |

## Run it

Needs Node.js 24 or later.

```bash
npm install
npm run dev
```

`npm test` runs the tests, `npm run build` writes the site to `dist`, and `npm run preview` serves it. Browsers block the map files if `index.html` is opened from disk.

## Publish

The workflow `.github/workflows/deploy-pages.yml` tests, builds and publishes to GitHub Pages. It is started by hand: Actions, Deploy GitHub Pages, Run workflow.

The domain is set under Settings, Pages, with a Cloudflare CNAME from `flychennai` to the account's `github.io` address, proxy off.

## Documents

| File | Contents |
|---|---|
| `docs/HANDOVER.md` | Current state, known flaws, continuing on another PC |
| `docs/DESIGN.md`, `docs/DESIGN-V2.md` | How the game and its map files work |
| `docs/ISRO-IMAGES.md` | The ISRO images: source, terms, how to replace them |
| `tools/data/README.md` | Rebuilding the map |
| `prompt-history.md` | Decisions, in order |

## Credits

| Source | Used for | Licence or credit |
|---|---|---|
| OpenStreetMap contributors | Roads, parks, water, names, landmarks | ODbL 1.0 |
| Overture Maps Foundation | Buildings, roads, land use, place names | ODbL 1.0 |
| Google Open Buildings | Footprints and heights | CC BY 4.0 / ODbL |
| Google Open Buildings 2.5D Temporal | Heights | CC BY 4.0 |
| Microsoft building footprints | Footprints | ODbL |
| Copernicus Sentinel-2 | Ground colours, satellite map | Contains modified Copernicus Sentinel data 2026 |
| ISRO Resourcesat-2A LISS-IV | Satellite map detail | ISRO-IRS, under the Bhoonidhi terms |
| Copernicus DEM | Terrain | © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA |
| Baloo Thambi 2, Mukta Malar | Fonts | SIL Open Font License 1.1 |
| three.js | 3D rendering | MIT |
| earcut | Roof shapes | ISC |

## Licence

The code is under the [MIT License](LICENSE). It does not cover:

- The database in `public/data`: ODbL 1.0, except the ISRO detail in `public/data/sat5`, which stays under ISRO's terms
- The fonts: SIL Open Font License 1.1
- The FlyChennai and Mangoidiots names, logos and preview images: all rights reserved

`public/licences.txt` carries the notices of the libraries and fonts that ship with the game.

This is a game. Do not use it for navigation or for planning real drone flights.
