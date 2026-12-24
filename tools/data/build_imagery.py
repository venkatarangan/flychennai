#!/usr/bin/env python3
"""Sentinel-2 -> sat-core.webp, sat-wide.webp and a 10 m NDVI grid for tree scatter."""
import io, concurrent.futures as cf
import numpy as np, rasterio
from rasterio.warp import reproject, Resampling, transform_bounds
from rasterio.windows import from_bounds, Window
from rasterio.transform import Affine
from rasterio.features import rasterize
from scipy import ndimage as ndi
from PIL import Image
from common import *

BASE = "https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/44/P/{sq}/2026/3/S2C_44P{sq}_20260305_0_L2A/{band}.tif"
BANDS = ["B04", "B03", "B02", "B08"]
EXT, RES = 22000, 10
N = 2 * EXT // RES
LL = Affine(RES / MLON, 0, LON0 - EXT / MLON, 0, -RES / MLAT, LAT0 + EXT / MLAT)

def band(work, sq, b):
    cache = os.path.join(work, f"s2_{sq}_{b}.npy")
    if os.path.exists(cache):
        return np.load(cache)
    out = np.zeros((N, N), np.uint16)
    with rasterio.Env(**GDAL_ENV), rasterio.open(BASE.format(sq=sq, band=b)) as r:
        bb = transform_bounds("EPSG:4326", r.crs, LON0 - (EXT + 300) / MLON, LAT0 - (EXT + 300) / MLAT,
                              LON0 + (EXT + 300) / MLON, LAT0 + (EXT + 300) / MLAT)
        win = from_bounds(*bb, r.transform).round_offsets().round_lengths()
        try:
            win = win.intersection(Window(0, 0, r.width, r.height))
        except rasterio.errors.WindowError:  # this granule does not reach the area
            np.save(cache, out)
            return out
        src = r.read(1, window=win)
        reproject(src, out, src_transform=r.window_transform(win), src_crs=r.crs, src_nodata=0,
                  dst_transform=LL, dst_crs="EPSG:4326", dst_nodata=0, resampling=Resampling.bilinear)
    np.save(cache, out)
    return out

def sentinel(work):
    """The four bands on the 10 m lon/lat grid (N x N, +-EXT m), both granules merged, gaps filled."""
    os.makedirs(work, exist_ok=True)
    with cf.ThreadPoolExecutor(8) as ex:
        fut = {(sq, b): ex.submit(band, work, sq, b) for sq in ("MV", "MA") for b in BANDS}
        data = {}
        for b in BANDS:
            v = fut["MV", b].result()
            data[b] = np.where(v == 0, fut["MA", b].result(), v)
    miss = data["B04"] == 0
    print("missing fraction", miss.mean(), "percentiles", {b: np.percentile(data[b][~miss], [1, 50, 99]).tolist() for b in BANDS})
    if miss.any():  # fill from the nearest valid pixel, softened
        ind = ndi.distance_transform_edt(miss, return_distances=False, return_indices=True)
        for b in BANDS:
            f = data[b][tuple(ind)]
            data[b] = np.where(miss, ndi.uniform_filter(f, 15), data[b])
    return data

def graded(data, work):
    """The colour picture used everywhere (also by build_liss4.py): uint8 N x N x 3, and the sea mask (0..1)."""
    rgb = np.stack([data[b].astype(np.float32) / 10000 for b in ("B04", "B03", "B02")], -1)
    # grade: lift shadows, gentle highlight shoulder, a touch warm and saturated
    black = np.percentile(rgb[::7, ::7].reshape(-1, 3), 0.5, axis=0)
    x = np.clip(rgb - black * 0.75, 0, None)
    x = x / 0.27
    x = np.where(x < 0.75, x, 0.75 + 0.25 * (1 - np.exp(-(x - 0.75) / 0.25)))
    x = np.clip(x, 0, 1) ** 0.74
    lum = (x * [0.3, 0.59, 0.11]).sum(-1, keepdims=True)
    x = lum + (x - lum) * 1.12
    x = x * [1.02, 1.0, 0.96] + [0.012, 0.008, 0.004]
    img = np.clip(x * 255, 0, 255).astype(np.float32)

    ocean = [p for t, p in load(work, "areas") if t == 1]
    sea = rasterize([(p, 1) for p in ocean], out_shape=(N, N), transform=Affine(RES, 0, -EXT, 0, RES, -EXT),
                    fill=0, dtype="uint8").astype(np.float32)
    alpha = ndi.gaussian_filter(sea, 0.7)[..., None]
    dist = ndi.distance_transform_edt(sea > 0) * RES
    deep = np.clip(dist / 1800, 0, 1)[..., None].astype(np.float32)
    seacol = np.array([62, 126, 134], np.float32) * (1 - deep) + np.array([38, 92, 116], np.float32) * deep
    img = img * (1 - alpha) + seacol * alpha
    img = np.clip(img + 0.5, 0, 255).astype(np.uint8)

    return img, sea

def main():
    a = parser(__doc__).parse_args()
    data = sentinel(a.work)
    red, nir = data["B04"].astype(np.float32), data["B08"].astype(np.float32)
    ndvi = (nir - red) / np.maximum(nir + red, 1)
    save(a.work, "ndvi", dict(v=np.clip(ndvi * 127, -127, 127).astype(np.int8), x0=-EXT, res=RES))
    img, _ = graded(data, a.work)

    def webp(arr, name, budget):
        for q in (84, 80, 76, 72, 66, 60, 52, 45):
            b = io.BytesIO()
            Image.fromarray(arr).save(b, "WEBP", quality=q, method=5)
            if b.tell() <= budget:
                break
        atomic_write(os.path.join(a.out, name), b.getvalue())
        print(name, arr.shape, b.tell(), "q", q)
    c = (EXT - 16000) // RES
    webp(img[c:N - c, c:N - c], "sat-core.webp", 3_500_000)
    wide = np.asarray(Image.fromarray(img).resize((2200, 2200), Image.BOX))
    webp(wide, "sat-wide.webp", 1_200_000)

if __name__ == "__main__":
    main()
