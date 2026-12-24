#!/usr/bin/env python3
"""Write public/data/tiles/*.bin and manifest.json from the intermediate files."""
import json, math, time, datetime, collections, multiprocessing as mp
import numpy as np, shapely
from shapely.geometry import box, LineString
from rasterio.features import rasterize
from rasterio.transform import Affine
from scipy import ndimage as ndi
from common import *
import fct

PAD = 25.0
PAINT = [1, 8, 14, 9, 3, 4, 6, 5, 13, 11, 10, 7, 2, 12]
G = {}

def setup(a):
    b = load(a.work, "buildings")
    off, pts = b["off"], b["pts"]
    n = len(off) - 1
    # ---- heights: Overture height > floors * 3.2 > 2.5D raster > plausible by area
    try:
        raster = load(a.work, "raster_h")
    except FileNotFoundError:
        raster = np.full(n, np.nan)
    r1, r2 = hash01(b["hash"], 1), hash01(b["hash"], 2)
    plaus = 3.0 + 4.0 * r1 * np.clip(0.45 + b["area"] / 250.0, 0, 1)
    h = np.where(np.isfinite(raster), np.maximum(raster, 2.6) * (0.92 + 0.16 * r2), plaus)
    # The raster bleeds from taller neighbours; Chennai's elevated stations are about 20 to 24 m.
    h = np.where(b["station"], np.minimum(h, 24.0), h)
    floors, over = b["floors"], b["height"]
    h = np.where(np.isfinite(floors) & (floors > 0), np.clip(floors, 1, 60) * 3.2, h)
    h = np.where(np.isfinite(over) & (over > 0), over, h)
    h = np.clip(h, 2.6, 250)
    G["h"] = h
    G["terr"] = load(a.work, "terrain")
    base = terrain_sample(G["terr"], pts[:, 0], pts[:, 1])
    G["base"] = np.minimum.reduceat(base, off[:-1])
    G["b"] = b
    ix, iz = (b["cent"] // TILE).astype(int).T
    order = np.lexsort((-(b["area"] * h), iz, ix))
    key = ix[order] * 1000 + iz[order]
    uniq, first = np.unique(key, return_index=True)
    G["bt"] = {(int(ix[g[0]]), int(iz[g[0]])): g for g in np.split(order, first[1:])}
    # ---- roads
    roads = load(a.work, "roads")
    G["roads"] = roads
    G["rg"] = np.array([LineString(r["xy"]) for r in roads], object)
    G["rtree"] = shapely.STRtree(G["rg"])
    # ---- decks: each segment belongs to the tile of its midpoint
    decks = collections.defaultdict(list)
    for d in load(a.work, "decks"):
        xy, hh = d["xy"], d["h"]
        mid = ((xy[:-1] + xy[1:]) / 2 // TILE).astype(int)
        s = 0
        for k in range(1, len(mid) + 1):
            if k == len(mid) or (mid[k] != mid[s]).any():
                decks[tuple(mid[s])].append((d["kind"], d["w"], xy[s:k + 1], hh[s:k + 1])); s = k
    G["decks"] = decks
    areas = load(a.work, "areas")
    G["at"] = np.array([t for t, _ in areas], np.int16)
    G["ag"] = np.array([p for _, p in areas], object)
    G["atree"] = shapely.STRtree(G["ag"])
    ocean = shapely.union_all([p for t, p in areas if t == 1])
    G["ocean"] = ocean
    G["airfield"] = load(a.work, "airfield")
    shapely.prepare(G["airfield"])
    shapely.prepare(ocean)
    # ---- trees
    nd = load(a.work, "ndvi")
    G["ndvi"] = nd
    ot = load(a.work, "osmtrees")
    G["osmtrees"] = collections.defaultdict(list)
    for p in ot:
        G["osmtrees"][(int(p[0] // TILE), int(p[1] // TILE))].append(p)
    res = 20.0
    size = int(44000 / res)
    om = rasterize([(ocean, 1)], out_shape=(size, size), transform=Affine(res, 0, -22000, 0, res, -22000), fill=0, dtype="uint8")
    G["coast"] = (ndi.distance_transform_edt(om == 0) * res).astype(np.float32)

def tile_list():
    out = []
    for ix in range(-17, 17):
        for iz in range(-17, 17):
            x0, z0 = ix * TILE, iz * TILE
            dx = max(x0, -x0 - TILE, 0); dz = max(z0, -z0 - TILE, 0)
            if math.hypot(dx, dz) > TILE_RADIUS:
                continue
            if G["ocean"].contains(box(x0, z0, x0 + TILE, z0 + TILE).buffer(1000)):
                continue
            out.append((ix, iz))
    out.sort(key=lambda t: math.hypot(t[0] + .5, t[1] + .5))
    return out

def quant(xy, x0, z0):
    q = np.clip(np.rint((xy - [x0, z0]) * 20), -32767, 32767).astype(np.int16)
    keep = np.ones(len(q), bool)
    keep[1:] = (q[1:] != q[:-1]).any(1)
    return q[keep]

def polys_of(g):
    for p in getattr(g, "geoms", [g]):
        if p.geom_type == "Polygon" and not p.is_empty:
            yield p
        elif p.geom_type in ("MultiPolygon", "GeometryCollection"):
            yield from polys_of(p)

def build_areas(x0, z0):
    rect = (x0 - PAD, z0 - PAD, x0 + TILE + PAD, z0 + TILE + PAD)
    hit = G["atree"].query(box(*rect))
    out = []
    bytype = collections.defaultdict(list)
    for k in np.sort(hit):
        c = shapely.clip_by_rect(G["ag"][k], *rect)
        if not c.is_valid:
            c = shapely.make_valid(c)
        bytype[int(G["at"][k])].extend(polys_of(c))
    for t in PAINT:
        if t not in bytype:
            continue
        u = shapely.union_all(bytype[t], grid_size=0.05)
        u = shapely.simplify(u, 0.7, preserve_topology=True)
        u = shapely.set_precision(u, 0.05)
        for p in polys_of(u):
            if p.area >= 8:
                out.append((t, p))
    return out

def build_trees(ix, iz, areas, bsel, roadsel, decks):
    x0, z0 = ix * TILE, iz * TILE
    res, n = 2.0, 500
    aff = Affine(res, 0, x0, 0, res, z0)
    def ras(shapes, fill=0, touched=False):
        if not shapes:
            return np.zeros((n, n), np.uint8)
        return rasterize(shapes, out_shape=(n, n), transform=aff, fill=fill, dtype="uint8", all_touched=touched)
    cover = ras([(p, t) for t, p in areas])
    block = []
    off, pts = G["b"]["off"], G["b"]["pts"]
    # buildings of neighbouring tiles may overlap the edge
    near = []
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            g = G["bt"].get((ix + di, iz + dj))
            if g is None:
                continue
            c = G["b"]["cent"][g]
            near.extend(g[(c[:, 0] > x0 - 60) & (c[:, 0] < x0 + TILE + 60) & (c[:, 1] > z0 - 60) & (c[:, 1] < z0 + TILE + 60)])
    if near:
        polys = shapely.buffer(np.array([shapely.Polygon(pts[off[i]:off[i + 1]]) for i in near], object), 1.2, join_style="mitre")
        block += [(p, 1) for p in polys]
    for k in roadsel:
        r = G["roads"][k]
        half = 35.0 if r["rc"] == 8 else r["w"] / 2 + (8 if r["rc"] == 9 else 0.8)
        block.append((G["rg"][k].buffer(half, quad_segs=2), 1))
    for kind, w, xy, hh in decks:
        block.append((LineString(xy).buffer(w / 2 + 3, quad_segs=2), 1))
    mask = ras(block, touched=False)
    rng = np.random.default_rng(((ix + 100) << 10) + iz + 100)
    sp = 8.0
    m = int(TILE / sp)
    gx, gz = np.meshgrid(np.arange(m), np.arange(m))
    p = np.column_stack([gx.ravel(), gz.ravel()]) * sp + rng.random((m * m, 2)) * sp * 0.9
    ci = (p[:, 0] / res).astype(int); cj = (p[:, 1] / res).astype(int)
    cov = cover[cj, ci]
    free = (mask[cj, ci] == 0) & ~np.isin(cov, [1, 2, 5, 7, 10, 12])
    nd = G["ndvi"]
    wx, wz = p[:, 0] + x0, p[:, 1] + z0
    v = nd["v"][np.clip(((wz - nd["x0"]) / nd["res"]).astype(int), 0, nd["v"].shape[0] - 1),
                np.clip(((wx - nd["x0"]) / nd["res"]).astype(int), 0, nd["v"].shape[1] - 1)] / 127.0
    f = np.clip((v - 0.2) / 0.32, 0, 1); f = f * f * (3 - 2 * f)
    prob = 0.55 * f + 0.008
    prob = np.where(cov == 4, 0.3 + 0.7 * f, prob)
    prob = np.where(cov == 3, 0.07 + 0.5 * f, prob)
    prob = np.where(np.isin(cov, [6, 14]), 0.07 * f, prob)
    prob = np.where(np.isin(cov, [9, 11]), 0.15 * f, prob)
    prob = np.where(shapely.contains_xy(G["airfield"], wx, wz), prob * 0.06, prob)
    take = free & (rng.random(len(p)) < prob * G["density"])
    sel = p[take]; wood = cov[take] == 4
    extra = G["osmtrees"].get((ix, iz), [])
    if extra:
        e = np.array(extra) - [x0, z0]
        ei = np.clip((e / res).astype(int), 0, n - 1)
        e = e[(mask[ei[:, 1], ei[:, 0]] == 0) | (rng.random(len(e)) < 0.5)]
    else:
        e = np.zeros((0, 2))
    if len(sel) + len(e) > 1800:
        k = np.sort(rng.choice(len(sel), max(0, 1800 - len(e)), replace=False))
        sel, wood = sel[k], wood[k]
    sel = np.vstack([e[:1800], sel]); wood = np.concatenate([np.zeros(len(e[:1800]), bool), wood])
    wx, wz = sel[:, 0] + x0, sel[:, 1] + z0
    coast = G["coast"][np.clip(((wz + 22000) / 20).astype(int), 0, 2199), np.clip(((wx + 22000) / 20).astype(int), 0, 2199)]
    lon, lat = wx / MLON + LON0, LAT0 - wz / MLAT
    estuary = (lon > 80.252) & (lat > 13.004) & (lat < 13.022)
    pp = np.where(coast < 700, 0.6, np.where(estuary, 0.4, 0.08))
    kind = (rng.random(len(sel)) < pp).astype(np.uint8)
    u = rng.random(len(sel))
    height = np.where(kind == 1, 7 + 6 * u, np.where(wood, 6 + 8 * u * u ** 0.2, 4 + 7 * u * u))
    pos = np.clip(np.rint(sel * 20), 0, 19999).astype(np.uint16)
    info = np.column_stack([np.rint(height * 10), kind]).astype(np.uint8)
    return pos, info

def build(args):
    (ix, iz), out = args
    x0, z0 = ix * TILE, iz * TILE
    d = {}
    ti, tj = (ix + 17) * 32, (iz + 17) * 32
    d["terrain"] = np.rint(G["terr"][tj:tj + 33, ti:ti + 33] * 10).astype(np.int16)
    # buildings
    off, pts = G["b"]["off"], G["b"]["pts"]
    ring, hh, base, kind, bp = [], [], [], [], []
    bsel = G["bt"].get((ix, iz), [])
    for i in bsel:
        q = quant(pts[off[i]:off[i + 1]], x0, z0)
        if len(q) > 1 and (q[0] == q[-1]).all():
            q = q[:-1]
        if len(q) < 3:
            continue
        x, z = q[:, 0].astype(np.int64), q[:, 1].astype(np.int64)
        if (x * np.roll(z, -1) - np.roll(x, -1) * z).sum() <= 0:
            continue
        ring.append(len(q)); bp.append(q)
        hh.append(round(G["h"][i] * 10)); base.append(math.floor(G["base"][i] * 10)); kind.append(G["b"]["kind"][i])
    d.update(bRing=ring, bHeight=hh, bBase=base, bKind=kind, bPts=np.concatenate(bp) if bp else [])
    # roads
    rect = (x0 - PAD, z0 - PAD, x0 + TILE + PAD, z0 + TILE + PAD)
    roadsel = np.sort(G["rtree"].query(box(*rect), predicate="intersects"))
    rc, rw, rf, rn, rp = [], [], [], [], []
    for k in roadsel:
        r = G["roads"][k]
        c = shapely.clip_by_rect(G["rg"][k], *rect)
        for part in getattr(c, "geoms", [c]):
            if part.geom_type != "LineString" or part.is_empty or part.length < 0.3:
                continue
            q = quant(np.asarray(part.simplify(0.4, preserve_topology=False).coords), x0, z0)
            if len(q) < 2:
                continue
            rc.append(r["rc"]); rw.append(min(255, max(1, round(r["w"] * 4)))); rf.append(r["flags"]); rn.append(len(q)); rp.append(q)
    d.update(rClass=rc, rWidth=rw, rFlags=rf, rCount=rn, rPts=np.concatenate(rp) if rp else [])
    # areas
    areas = build_areas(x0, z0)
    at, ar, al, ap = [], [], [], []
    for t, poly in areas:
        rings = []
        ext = quant(np.asarray(poly.exterior.coords), x0, z0)[:-1]
        if len(ext) < 3:
            continue
        rings.append(ext)
        for hole in sorted(poly.interiors, key=lambda r_: -shapely.Polygon(r_).area)[:254]:
            q = quant(np.asarray(hole.coords), x0, z0)[:-1]
            if len(q) >= 3 and shapely.Polygon(hole).area >= 6:
                rings.append(q)
        at.append(t); ar.append(len(rings)); al.extend(len(r_) for r_ in rings); ap.extend(rings)
    d.update(aType=at, aRings=ar, aRingLen=al, aPts=np.concatenate(ap) if ap else [])
    # decks
    decks = G["decks"].get((ix, iz), [])
    dk, dw, dn, dp = [], [], [], []
    for k_, w, xy, h_ in decks:
        q = np.clip(np.rint((xy - [x0, z0]) * 20), -32767, 32767)
        dk.append(k_); dw.append(min(255, round(w * 4))); dn.append(len(q))
        dp.append(np.column_stack([q, np.rint(h_ * 10)]).astype(np.int16))
    d.update(dKind=dk, dWidth=dw, dCount=dn, dPts=np.concatenate(dp) if dp else [])
    d["tPos"], d["tInfo"] = build_trees(ix, iz, areas, bsel, roadsel, decks)
    data = fct.encode(d)
    atomic_write(os.path.join(out, "tiles", f"{ix}_{iz}.bin"), data)
    return (ix, iz), len(data), len(ring), len(d["tPos"])

def write_manifest(out):
    tdir = os.path.join(out, "tiles")
    keys, stats = [], collections.Counter()
    for fn in sorted(os.listdir(tdir)):
        if not fn.endswith(".bin"):
            continue
        d = fct.decode(open(os.path.join(tdir, fn), "rb").read())
        keys.append(fn[:-4])
        stats["buildings"] += len(d["bRing"]); stats["trees"] += len(d["tPos"]) // 2
        stats["roads"] += len(d["rClass"]); stats["areas"] += len(d["aType"]); stats["decks"] += len(d["dKind"])
    m = dict(version=1, builtAt=datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
             origin=[LON0, LAT0], tiles=keys,
             sat=dict(core=dict(file="sat-core.webp", x0=-16000, z0=-16000, size=32000),
                      wide=dict(file="sat-wide.webp", x0=-22000, z0=-22000, size=44000)),
             map=dict(file="map.webp", x0=-16000, z0=-16000, size=32000), stats=dict(stats))
    atomic_write(os.path.join(out, "manifest.json"), json.dumps(m, separators=(",", ":")).encode())
    print("manifest", len(keys), "tiles", dict(stats))

def main():
    p = parser(__doc__)
    p.add_argument("--only", default="", help="'ix0:ix1,iz0:iz1' inclusive ranges")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--density", type=float, default=0.7, help="global tree density factor")
    a = p.parse_args()
    t0 = time.time()
    setup(a)
    G["density"] = a.density
    tiles = tile_list()
    if a.only:
        (i0, i1), (j0, j1) = [tuple(map(int, s.split(":"))) for s in a.only.split(",")]
        tiles = [t for t in tiles if i0 <= t[0] <= i1 and j0 <= t[1] <= j1]
    else:
        keep = {f"{i}_{j}.bin" for i, j in tiles}
        tdir = os.path.join(a.out, "tiles")
        os.makedirs(tdir, exist_ok=True)
        for fn in os.listdir(tdir):
            if fn not in keep:
                os.remove(os.path.join(tdir, fn))
    print("setup", round(time.time() - t0), "s;", len(tiles), "tiles", flush=True)
    res = []
    with mp.get_context("fork").Pool(a.jobs) as pool:
        for r in pool.imap_unordered(build, [(t, a.out) for t in tiles], chunksize=2):
            res.append(r)
            if len(res) % 100 == 0:
                print(len(res), round(time.time() - t0), "s", flush=True)
    print("built", len(res), "bytes", sum(r[1] for r in res), "buildings", sum(r[2] for r in res),
          "trees", sum(r[3] for r in res), round(time.time() - t0), "s")
    write_manifest(a.out)

if __name__ == "__main__":
    main()
