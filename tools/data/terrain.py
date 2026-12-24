#!/usr/bin/env python3
"""Bare-ground terrain grid (31.25 m) from the Copernicus GLO-30 DEM, plus an ocean raster."""
import numpy as np, rasterio, shapely
from rasterio.windows import from_bounds
from rasterio.features import rasterize
from rasterio.transform import Affine
from scipy import ndimage as ndi
from common import *

a = parser(__doc__).parse_args()
W, S, E, N = 80.085, 12.87, 80.475, 13.215
RES = 1 / 3600

def dem():
    nx, ny = int(round((E - W) / RES)), int(round((N - S) / RES))
    lons = W + (np.arange(nx) + .5) * RES; lats = N - (np.arange(ny) + .5) * RES
    out = np.zeros((ny, nx), np.float32)
    for lat in (12, 13):
        name = f"Copernicus_DSM_COG_10_N{lat}_00_E080_00_DEM"
        url = f"https://copernicus-dem-30m.s3.amazonaws.com/{name}/{name}.tif"
        with rasterio.Env(**GDAL_ENV), rasterio.open(url) as r:
            s, n = max(S, lat) - .002, min(N, lat + 1) + .002
            win = from_bounds(W - .002, s, E, n, r.transform).round_offsets().round_lengths()
            arr = r.read(1, window=win, boundless=True, fill_value=0)
            tr = r.window_transform(win)
            col = np.clip(((lons - tr.c) / tr.a - .5), 0, arr.shape[1] - 1)
            rows = (lats >= lat) & (lats < lat + 1)
            row = np.clip((lats[rows] - tr.f) / tr.e - .5, 0, arr.shape[0] - 1)
            rr, cc = np.meshgrid(row, col, indexing="ij")
            out[rows] = ndi.map_coordinates(arr.astype(np.float32), [rr, cc], order=1)
    return out

def smooth01(x):
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)

def main():
    d = np.maximum(dem(), 0)
    city = ndi.gaussian_filter(ndi.grey_opening(d, size=7), 2.0)
    hill = ndi.gaussian_filter(ndi.grey_opening(d, size=3), 0.8)
    # real hills are wide and high; tall buildings are removed by the 7x7 opening
    wh = smooth01((ndi.gaussian_filter(ndi.maximum_filter(ndi.grey_opening(d, size=7), 9), 4) - 22) / 16)
    lons = W + (np.arange(d.shape[1]) + .5) * RES; lats = N - (np.arange(d.shape[0]) + .5) * RES
    LO, LA = np.meshgrid(lons, lats)
    for lon, lat, rad in ((80.1935, 13.005, 450),):  # St Thomas Mount
        dist = np.hypot((LO - lon) * MLON, (LA - lat) * MLAT)
        wh = np.maximum(wh, smooth01((rad - dist) / 200 + 0.3))
    ground = city * (1 - wh) + hill * wh

    xs = G0 + np.arange(GN) * GSTEP
    X, Z = np.meshgrid(xs, xs)
    lo = X / MLON + LON0; la = LAT0 - Z / MLAT
    col = (lo - W) / RES - .5; row = (N - la) / RES - .5
    g = ndi.map_coordinates(ground, [row, col], order=1, mode="nearest")

    # ocean raster at 5 m over the grid extent (+ margin to the east)
    ocean = [p for t, p in load(a.work, "areas") if t == 1]
    res = 5.0; size = int((-2 * G0 + 200) / res)
    tr = Affine(res, 0, G0 - 100, 0, res, G0 - 100)
    om = rasterize([(p, 1) for p in ocean], out_shape=(size, size), transform=tr, fill=0, dtype="uint8").astype(bool)
    d_sea = ndi.distance_transform_edt(om).astype(np.float32) * res     # in sea: distance to land
    d_land = ndi.distance_transform_edt(~om).astype(np.float32) * res   # on land: distance to sea
    ij = [np.clip(((Z - (G0 - 100)) / res), 0, size - 1).astype(int), np.clip(((X - (G0 - 100)) / res), 0, size - 1).astype(int)]
    sea = om[ij[0], ij[1]]; ds = d_sea[ij[0], ij[1]]; dl = d_land[ij[0], ij[1]]
    land_h = np.maximum(g, 1.1)
    land_h = np.minimum(land_h, 1.4 + dl * 0.02 + np.maximum(dl - 300, 0) * 10)

    # inland water: keep lakes and rivers locally flat
    water = [p for t, p in load(a.work, "areas") if t == 2 and p.area > 1500]
    full = Affine(GSTEP, 0, G0 - GSTEP / 2, 0, GSTEP, G0 - GSTEP / 2)
    lab = rasterize([(p, i + 1) for i, p in enumerate(water)], out_shape=(GN, GN), transform=full, fill=0, dtype="int32")
    slices = ndi.find_objects(lab)
    flat = land_h.copy()
    for i, sl in enumerate(slices):
        if sl is None:
            continue
        sl2 = tuple(slice(max(s.start - 2, 0), min(s.stop + 2, GN)) for s in sl)
        inside = lab[sl2] == i + 1
        ring = ndi.binary_dilation(inside, iterations=2)
        level = max(0.8, float(np.percentile(land_h[sl2][ring], 20)) - 0.4)
        big = max(sl[0].stop - sl[0].start, sl[1].stop - sl[1].start) > 60  # long rivers: follow a smoothed low level
        if big:
            low = ndi.gaussian_filter(ndi.minimum_filter(land_h[sl2], 5), 3)
            flat[sl2][inside] = np.maximum(0.8, low[inside] - 0.3)
        else:
            flat[sl2][inside] = level
    out = np.where(sea, -0.2 - np.clip((ds - 20) * 0.05, 0, 2.8), flat)
    save(a.work, "terrain", out.astype(np.float32))
    save(a.work, "ocean5", dict(mask=np.packbits(om), size=size, x0=G0 - 100, res=res))
    def at(lon, lat):
        p = to_xz([[lon, lat]])[0]; return round(float(terrain_sample(out, p[0], p[1])), 1)
    print("range", out.min(), out.max(), "mount", at(80.19354, 13.00511), "trisulam", at(80.165, 12.965), at(80.158, 12.972),
          "central", at(80.2755, 13.0825), "guindy", at(80.227, 13.0), "annanagar", at(80.214, 13.086))
    from PIL import Image
    Image.fromarray((np.clip((out + 3) / 60, 0, 1) ** 0.5 * 255).astype(np.uint8)).save(os.path.join(a.work, "dbg_terrain.png"))

if __name__ == "__main__":
    main()
