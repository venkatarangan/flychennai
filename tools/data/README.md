# FlyChennai data pipeline

Builds everything in `public/data` from public datasets. Format contract: `docs/DESIGN.md`.

## Rebuild

```sh
python3 -m venv .venv && . .venv/bin/activate
pip install -r tools/data/requirements.txt
python tools/data/build_all.py
```

Needs a network connection (a few hundred MB, mostly the Overture extracts), about 4 cores and 8 GB of RAM, and a few
minutes. Downloads and intermediate files go to `tools/data/cache/` (gitignored). Options, accepted by every script:
`--data` (Overture parquet directory), `--work` (intermediate files), `--out` (output directory).
Behind a proxy, set `HTTPS_PROXY` and `CURL_CA_BUNDLE`.

## Steps

| script | output |
|---|---|
| `fetch_overture.py` | Overture extracts for 80.08..80.36 E, 12.86..13.24 N (cached) |
| `build_vectors.py` | buildings, roads, elevated decks, areas, mapped trees in world metres |
| `build_terrain.py` | global 31.25 m bare-ground grid and coastline raster |
| `build_imagery.py` | `sat-core.webp`, `sat-wide.webp`, NDVI grid |
| `build_heights.py` | roof heights from the 2.5D raster (cached per 2 km block) |
| `build_tiles.py` | `tiles/*.bin`, `manifest.json`. `--only=-4:0,-2:1` builds a subset, `--density` scales trees |
| `build_map.py` | `map.webp` |
| `build_areas.py` | `areas.json` |
| `build_roadnames.py` | `roads.json`: tidied road names, and straight stretches where each fits |
| `build_liss4.py` | optional: `sat5/*.webp` and `sat.fine` in `manifest.json` from ISRO LISS-IV scenes (below) |
| `verify.py` | decodes every tile and checks it |

`debug_render.py --at lon,lat --span metres --name x` draws the built tiles to `<work>/v_x.png`.
Imagery band caches (`s2_*.npy`) are reused if present.

## 5 m detail from ISRO LISS-IV (optional)

Download one or two cloud-free Resourcesat-2/2A **LISS4 MX70 L2** scenes over Chennai (free, from ISRO's Bhoonidhi
portal). Each zip holds `BAND2.tif` (green), `BAND3.tif` (red), `BAND4.tif` (NIR) as 16-bit UTM GeoTIFFs and
`BAND_META.txt`. Then, after the steps above:

```sh
python tools/data/build_liss4.py --liss scene.zip                    # or add: --liss second.zip
```

It needs the Sentinel-2 band cache and `areas.pkl` in `--work` (from `build_vectors.py` and `build_imagery.py`), and a
few GB of RAM. It warps each scene to a 5 m grid over the 32 km core, finds the offset to Sentinel-2 by phase
correlation over many windows, corrects it (and refuses more than 60 m without `--force`), leaves out collar,
sea, cloud and cloud shadow, and multiplies the Sentinel-2 colour by the scene's fine detail. There is no blue band,
so LISS-IV never supplies colour. The output is up to 64 chunks of 4 km, at most 8 MB in all. Read the printed
offset, spread and cloud share before committing. `build_tiles.py` rewrites `manifest.json`, so run this again after
it. To go back, delete `public/data/sat5` and the `sat.fine` entry. When `sat.fine` exists the game must show the
credit "ISRO-IRS".

The game fetches only the chunks under tiles near the drone, keeps at most six decoded, falls back to `sat-core.webp`
where there is none, and uses none at all on low quality.

## Method notes

- Building heights, in order: Overture `height`, `num_floors` x 3.2, 75th percentile of the 2.5D raster inside the
  footprint, centroid sample, a 3 to 7 m guess from the footprint area. Minimum 2.6 m.
- Terrain is the Copernicus surface model with buildings removed by morphological opening; hills are kept.
- Roof colours are sampled from the satellite picture at run time; nothing extra is stored.
- Trees are scattered from Sentinel-2 NDVI, so their positions are plausible rather than surveyed.
- Footprints on runways and taxiways, under-construction and proposed lines, and tunnels are left out.

## Sources and attribution

- Overture Maps Foundation (release 2026-12-16), including OpenStreetMap data (c) OpenStreetMap contributors (ODbL),
  Microsoft and Google building footprints.
- Google Open Buildings 2.5D Temporal (CC BY 4.0).
- Copernicus DEM GLO-30 (c) DLR/Airbus, provided under Copernicus by the European Union and ESA.
- Contains modified Copernicus Sentinel data 2026.
- ISRO-IRS (Resourcesat LISS-IV), only when `sat5` is present.

`mk_landmarks.py` writes `src/landmarks/landmarks.json` (names, positions, models and the points whose buildings are left out). Run it before `build_all.py` when landmarks change.
