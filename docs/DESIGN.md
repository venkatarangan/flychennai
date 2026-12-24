# FlyChennai design

A relaxed drone flight over real Chennai. Static site (Vite + TypeScript + three.js 0.188, WebGL2) on GitHub Pages.
No server, no accounts, no analytics, no runtime requests to other hosts. Everything is relative-path (`base: "./"`).

## Why three.js
Almost all of this game is custom geometry: 580k buildings with a hand-packed vertex format and one shader. We need a thin,
tree-shakeable renderer, not physics, editor or scene formats. three.js is the lightest engine that gives shadows, fog,
instancing and full control of vertex data.

## World frame (src/core/geo.ts)
+X east, +Z south, +Y up, metres. Origin 80.2825 E, 13.0500 N. Tiles are 1000 m squares, `ix=floor(x/1000)`, `iz=floor(z/1000)`.
Heading 0 = north, clockwise; forward = (sin h, 0, -cos h). Sea level y = 0. Playable radius 15 km; tiles exist to 16 km.

## Data files (public/data)
- `manifest.json`: `{version, builtAt, origin:[lon,lat], tiles:["ix_iz",...], sat:{core:{file,x0,z0,size}, wide:{file,x0,z0,size}}, map:{file,x0,z0,size}, stats:{buildings,trees,...}}`.
  x0,z0 = world metres of the image's north-west corner; size = metres per side (square images).
- `sat-core.webp` 3200x3200 at 10 m/px (32 km square centred on origin). `sat-wide.webp` 2200x2200 at 20 m/px (44 km square).
  Sentinel-2 true colour, colour graded: natural, slightly warm, not dark. Sea pixels flattened to a clean blue-green.
- `map.webp` 1600x1600 over 32 km: a drawn (not satellite) minimap: sea, land, parks, water, main roads, rail. No text.
- `areas.json`: AreaName[] (en, ta, x, z, rank 0 = big area .. 2 = small neighbourhood).
- `tiles/{ix}_{iz}.bin`: gzip-compressed (reader checks magic 1f 8b, and also accepts already-decompressed bytes).

### Tile container "FCT1" (little endian)
Header: u32 magic 0x31544346 ("FCT1"), u32 sectionCount, then sectionCount x {u16 id, u16 dtype, u32 count, u32 byteOffset}.
dtype: 1=u8 2=i8 3=u16 4=i16 5=u32 6=f32. byteOffset from file start, always a multiple of 4. count = number of elements.
Coordinates marked (q) are int16 at 0.05 m relative to the tile's north-west corner: x = ix*1000 + v*0.05, z = iz*1000 + v*0.05.

| id | name | dtype | meaning |
|---|---|---|---|
| 1 | terrain | i16 | 33x33 heights, decimetres, row-major z then x, 31.25 m spacing; shared edges are identical in neighbours |
| 10 | bRing | u8 | vertex count of each building ring (3..64), no repeated closing point, consistent winding (clockwise seen from above) |
| 11 | bHeight | u16 | height above ground, dm |
| 12 | bBase | i16 | ground y at the building, dm (lowest terrain under the footprint) |
| 13 | bKind | u8 | 0 generic 1 residential 2 commercial 3 industrial 4 religious 5 public 6 hut/shed |
| 14 | bPts | i16 | (q) x,z pairs, concatenated. Buildings are sorted by volume, largest first (enables cheap LOD by draw range) |
| 20 | rClass | u8 | 0 motorway/trunk 1 primary 2 secondary 3 tertiary 4 residential 5 service 6 path 7 rail 8 runway 9 taxiway |
| 21 | rWidth | u8 | width in 0.25 m |
| 22 | rFlags | u8 | bit0 bridge, bit1 tunnel/underground (not drawn), bit2 link |
| 23 | rCount | u16 | points in polyline |
| 24 | rPts | i16 | (q) pairs; clipped to the tile grown by 25 m |
| 30 | aType | u8 | 1 ocean 2 water 3 park 4 wood 5 sand 6 wetland 7 pitch 8 industrial 9 railway 10 apron 11 plaza/parking 12 pool 13 cemetery 14 farmland |
| 31 | aRings | u8 | rings in polygon (first outer, rest holes) |
| 32 | aRingLen | u16 | points per ring |
| 33 | aPts | i16 | (q) pairs; clipped to the tile grown by 25 m |
| 40 | tPos | u16 | tree x,z pairs at 0.05 m |
| 41 | tInfo | u8 | pairs: height in 0.1 m (max 25.5), kind 0 broadleaf 1 coconut palm |
| 50 | dKind | u8 | elevated deck: 0 road 1 rail/metro |
| 51 | dWidth | u8 | 0.25 m |
| 52 | dCount | u16 | points |
| 53 | dPts | i16 | triples: (q) x, (q) z, deck height above terrain in dm |

Tiles are written for every cell that has land or lies within 1 km of the coast. Pure sea has no tile.

## Rendering (src/world)
One worker (`tile.worker.ts`) fetches, gunzips and builds transferable buffers; the main thread only uploads, at most ~1 tile per frame.
- **Buildings**: one indexed mesh per tile. Every footprint corner gives 2 shared vertices (base, top); walls and earcut roof share them.
  Int16 positions (q units), mesh scaled 0.05. Extra u8 attributes: seed, kind, and height so the shader can place floors.
  MeshLambertMaterial with flatShading (normals from derivatives) + onBeforeCompile: roof vs wall from the normal, Chennai paint palette by seed
  (white, cream, pale yellow, mint, sky, peach, terracotta, concrete), terrace roofs with grime, procedural windows by floor, lit windows at night.
  Vertices at the base extend 2 m below ground so nothing floats. LOD: `drawRange` shows all buildings when near, only the largest far away.
- **Ground**: a 33x33 terrain mesh per tile with a texture painted in the worker (OffscreenCanvas): satellite crop, softened and lightly blended with
  area colours, then crisp water, parks, sand, pitches, roads with casings, lane marks on big roads, rail lines, runway markings.
  Texture 2048/1024/512 by distance and quality. A second small mask texture: R water, G road light, B ocean. Ocean fragments are discarded so the sea
  plane shows with a sharp shoreline; water fragments get sky reflection and glint; G glows warm at night.
- **Sea**: one large plane following the camera at y = 0, animated waves by shader, foam near shore if cheap.
- **Far land**: `sat-wide.webp` on a big plane slightly below, fading into fog, so the horizon is never empty.
- **Trees**: instanced low-poly crowns and palms, near tiles only. **Decks**: flyovers and metro viaducts with piers.
- **Sky**: gradient dome with sun disc and glow, moon and stars; hemisphere + directional light; fog colour matches the horizon.
- **Time presets**: dawn, morning, noon, golden, dusk, night. Changing preset animates over ~2.5 s.
- **Quality**: low (radius 2.2 km, no shadows, DPR 1), medium (3.5 km, 1024 shadow, DPR 1.5), high (5 km, 2048 shadow, DPR 2). `auto` starts by device
  and steps down or up from measured frame time.

## Flight (src/flight)
Arcade quadcopter. W/S or up/down change a cruise speed that holds when released (0 to 40 m/s; Shift boosts to 90). A/D or left/right turn.
E/Q or R/F go up and down, Space brakes to a hover. Altitude from 3 m above whatever is below to 600 m. Buildings ahead make the drone rise over them smoothly: never a crash.
Past 14.5 km the drone is turned back gently. Cameras: chase, nose, straight down. Drag to look around.

## Saving
localStorage key `flychennai:v1` holds one SaveFile (types.ts). Autosave every 5 s and when the page is hidden. Trips store a simplified path.
Import validates everything, then merges or replaces. Exported files hold no personal data.

## Look
Mangoidiots mango yellow #FFCE00, ink navy #1F2A3A, leaf green #A5C93D, white. Baloo Thambi 2 for titles, Mukta Malar for text (both cover Tamil and Latin).
