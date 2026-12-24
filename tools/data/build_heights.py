#!/usr/bin/env python3
"""Per-building roof height from Google Open Buildings 2.5D Temporal (2023), sampled at 2 m.

Reads windowed, decimated blocks of the public GeoTIFFs, rasterises footprint labels on the same grid and
takes the 75th percentile of building_height where building_presence is decent. Cached per block."""
import json, time, hashlib, concurrent.futures as cf
import numpy as np, rasterio, shapely
from rasterio.windows import Window
from rasterio.features import rasterize
from rasterio.transform import Affine
from rasterio.enums import Resampling
from pyproj import Transformer
from common import *

CHUNK = 2000.0   # metres (UTM) per block
PAD = 150.0
PX = 2.0
MANIFEST = "https://storage.googleapis.com/open-buildings-temporal-data/v1/manifests/{t}_EPSG_32644_2023_06_30.json"

def tile_list(path):
    if os.path.exists(path):
        return json.load(open(path))
    import urllib.request
    hit = []
    for t in ("39", "3b"):
        m = json.load(urllib.request.urlopen(MANIFEST.format(t=t), timeout=60))
        pre = m["uriPrefix"].replace("gs://", "https://storage.googleapis.com/")
        for ts in m["tilesets"]:
            for s in ts["sources"]:
                for u in s["uris"]:
                    af, d = s["affineTransform"], s["dimensions"]
                    x0, y1 = af["translateX"], af["translateY"]
                    x1, y0 = x0 + d["width"] * af["scaleX"], y1 + d["height"] * af["scaleY"]
                    if x0 < 430000 and x1 > 397000 and y0 < 1465000 and y1 > 1420000:
                        hit.append((pre + u, x0, y0, x1, y1))
    json.dump(hit, open(path, "w"))
    return hit

def read_block(tiles, x0, y0, x1, y1):
    """height, presence on a PX grid covering UTM box (north up)."""
    w, h = int(round((x1 - x0) / PX)), int(round((y1 - y0) / PX))
    hgt = np.full((h, w), -99, np.float32); pres = np.zeros((h, w), np.float32)
    for url, tx0, ty0, tx1, ty1 in tiles:
        ax0, ax1, ay0, ay1 = max(x0, tx0), min(x1, tx1), max(y0, ty0), min(y1, ty1)
        if ax0 >= ax1 or ay0 >= ay1:
            continue
        ci, cj = int(round((ax0 - x0) / PX)), int(round((y1 - ay1) / PX))
        cw, ch = int(round((ax1 - ax0) / PX)), int(round((ay1 - ay0) / PX))
        if cw < 1 or ch < 1:
            continue
        for attempt in range(4):
            try:
                with rasterio.Env(**GDAL_ENV), rasterio.open(url) as r:
                    win = Window((ax0 - tx0) / r.res[0], (ty1 - ay1) / r.res[1], cw * PX / r.res[0], ch * PX / r.res[1])
                    arr = r.read([2, 3], window=win, out_shape=(2, ch, cw), resampling=Resampling.nearest)
                break
            except Exception:
                if attempt == 3:
                    raise
                time.sleep(2 ** attempt)
        hgt[cj:cj + ch, ci:ci + cw] = arr[0][:h - cj, :w - ci]
        pres[cj:cj + ch, ci:ci + cw] = arr[1][:h - cj, :w - ci]
    return hgt, pres

def main():
    p = parser(__doc__)
    p.add_argument("--near", type=float, default=0, help="only blocks within this many metres of the origin")
    p.add_argument("--tilelist", default=None)
    p.add_argument("--threads", type=int, default=12)
    p.add_argument("--budget", type=float, default=1e9, help="stop starting new blocks after this many seconds")
    a = p.parse_args()
    t0 = time.time()
    b = load(a.work, "buildings")
    tiles = tile_list(a.tilelist or os.path.join(a.work, "ob_tiles.json"))
    tr = Transformer.from_crs("EPSG:4326", "EPSG:32644", always_xy=True)
    ll = to_lonlat(b["pts"]); ux, uy = tr.transform(ll[:, 0], ll[:, 1])
    cll = to_lonlat(b["cent"]); cx, cy = tr.transform(cll[:, 0], cll[:, 1])
    off = b["off"]; n = len(off) - 1
    ki, kj = (cx // CHUNK).astype(int), (cy // CHUNK).astype(int)
    keys = ki * 100000 + kj
    order = np.argsort(keys, kind="stable")
    uniq, first = np.unique(keys[order], return_index=True)
    groups = np.split(order, first[1:])
    # cached blocks are only valid for the same building list
    tag = hashlib.blake2b(b["hash"].tobytes(), digest_size=6).hexdigest()
    cdir = os.path.join(a.work, "hblocks-" + tag); os.makedirs(cdir, exist_ok=True)
    jobs = []
    for key, g in zip(uniq, groups):
        d = np.hypot(*b["cent"][g].T).min()
        if a.near and d > a.near:
            continue
        jobs.append((d, int(key), g))
    jobs.sort(key=lambda j: j[0])

    def one(job):
        _, key, g = job
        path = os.path.join(cdir, f"{key}.npz")
        if os.path.exists(path):
            return 0
        if time.time() - t0 > a.budget:
            return 1
        i, j = divmod(key, 100000)
        x0, y0 = i * CHUNK - PAD, j * CHUNK - PAD
        x1, y1 = x0 + CHUNK + 2 * PAD, y0 + CHUNK + 2 * PAD
        hgt, pres = read_block(tiles, x0, y0, x1, y1)
        shapes = []
        for k, bi in enumerate(g):
            s, e = off[bi], off[bi + 1]
            ring = np.column_stack([ux[s:e], uy[s:e]])
            shapes.append(({"type": "Polygon", "coordinates": [np.vstack([ring, ring[:1]]).tolist()]}, k + 1))
        aff = Affine(PX, 0, x0, 0, -PX, y1)
        lab = rasterize(shapes, out_shape=hgt.shape, transform=aff, fill=0, dtype="int32")
        m = (lab > 0) & (pres > 0.34) & (hgt > 0)
        L, H = lab[m] - 1, hgt[m]
        o = np.lexsort((H, L)); L, H = L[o], H[o]
        cnt = np.bincount(L, minlength=len(g)); start = np.concatenate([[0], np.cumsum(cnt)[:-1]])
        res = np.full(len(g), np.nan, np.float32)
        has = cnt > 0
        res[has] = H[start[has] + (0.75 * (cnt[has] - 1)).round().astype(int)]
        # fallback: sample at the centroid
        miss = np.nonzero(~has)[0]
        col = np.clip(((cx[g[miss]] - x0) / PX).astype(int), 0, hgt.shape[1] - 1)
        row = np.clip(((y1 - cy[g[miss]]) / PX).astype(int), 0, hgt.shape[0] - 1)
        ok = (pres[row, col] > 0.2) & (hgt[row, col] > 0)
        res[miss[ok]] = hgt[row[ok], col[ok]]
        tmp = path + ".tmp.npz"
        np.savez(tmp, idx=g, h=res)
        os.replace(tmp, path)
        return 0

    left = 0; done = 0
    with cf.ThreadPoolExecutor(a.threads) as ex:
        for f in cf.as_completed([ex.submit(one, j) for j in jobs]):
            left += f.result(); done += 1
            if done % 20 == 0:
                print(done, "/", len(jobs), round(time.time() - t0), "s", flush=True)
    out = np.full(n, np.nan, np.float32)
    for fn in os.listdir(cdir):
        if fn.endswith(".npz") and ".tmp" not in fn:
            z = np.load(os.path.join(cdir, fn)); out[z["idx"]] = z["h"]
    save(a.work, "raster_h", out)
    print("blocks", len(jobs), "pending", left, "sampled buildings", int(np.isfinite(out).sum()), "/", n, round(time.time() - t0), "s")

if __name__ == "__main__":
    main()
