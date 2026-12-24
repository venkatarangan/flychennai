#!/usr/bin/env python3
"""Decode every tile, check bounds, sums, ranges and shared terrain edges, and print statistics."""
import json, glob, collections, sys
import numpy as np
import shapely
from common import *
import fct

def main():
    a = parser(__doc__).parse_args()
    man = json.load(open(os.path.join(a.out, "manifest.json")))
    errs, stats = [], collections.Counter()
    terr, sizes, heights = {}, {}, []
    def check(cond, msg):
        if not cond:
            errs.append(msg)
    files = {os.path.basename(f)[:-4] for f in glob.glob(os.path.join(a.out, "tiles", "*.bin"))}
    check(files == set(man["tiles"]), "manifest tile list differs from files on disk")
    for key in man["tiles"]:
        raw = open(os.path.join(a.out, "tiles", key + ".bin"), "rb").read()
        sizes[key] = len(raw)
        try:
            d = fct.decode(raw)
        except Exception as e:
            errs.append(f"{key}: {e}"); continue
        ix, iz = map(int, key.split("_"))
        C = lambda c, m: check(c, f"{key}: {m}")
        total = lambda x: int(d[x].astype(np.int64).sum())
        C(len(d["terrain"]) == 33 * 33, "terrain size")
        t = d["terrain"].reshape(33, 33); terr[ix, iz] = t
        C(t.min() >= -35 and t.max() <= 2500, f"terrain range {t.min()} {t.max()}")
        nb = len(d["bRing"])
        C(all(len(d[k]) == nb for k in ("bHeight", "bBase", "bKind")), "building arrays")
        C(total("bRing") * 2 == len(d["bPts"]), "bPts sum")
        if nb:
            C(d["bRing"].min() >= 3 and d["bRing"].max() <= 64, "ring size")
            C(d["bHeight"].min() >= 26 and d["bHeight"].max() <= 2500, "building height range")
            C(d["bKind"].max() <= 6, "kind")
            C(d["bBase"].min() >= -35, "base")
            n = d["bRing"].astype(int); st = np.concatenate([[0], np.cumsum(n)[:-1]])
            p = d["bPts"].reshape(-1, 2).astype(np.int64)
            nxt = np.arange(1, len(p) + 1); nxt[st + n - 1] = st
            area = np.add.reduceat(p[:, 0] * p[nxt, 1] - p[nxt, 0] * p[:, 1], st) / 800.0
            C((area > 0).all(), "winding")
            vol = area * d["bHeight"] / 10
            C((np.diff(vol) <= vol[:-1] * 0.25 + 60).all(), "volume order")
            heights.append(d["bHeight"] / 10)
        nr = len(d["rClass"])
        C(all(len(d[k]) == nr for k in ("rWidth", "rFlags", "rCount")), "road arrays")
        C(total("rCount") * 2 == len(d["rPts"]), "rPts sum")
        if nr:
            C(d["rClass"].max() <= 9 and d["rCount"].min() >= 2 and d["rWidth"].min() >= 1, "road values")
            C(d["rPts"].min() >= -520 and d["rPts"].max() <= 20520, "road clip")
        na = len(d["aType"])
        C(len(d["aRings"]) == na and total("aRings") == len(d["aRingLen"]), "area rings")
        C(total("aRingLen") * 2 == len(d["aPts"]), "aPts sum")
        if na:
            C(d["aType"].min() >= 1 and d["aType"].max() <= 14 and d["aRings"].min() >= 1 and d["aRingLen"].min() >= 3, "area values")
            C(d["aPts"].min() >= -520 and d["aPts"].max() <= 20520, "area clip")
        nt = len(d["tPos"]) // 2
        C(len(d["tPos"]) == len(d["tInfo"]) and nt <= 1800, "tree arrays")
        if nt:
            C(d["tPos"].max() <= 20000, "tree pos")
            info = d["tInfo"].reshape(-1, 2)
            C(info[:, 0].min() >= 40 and info[:, 0].max() <= 140 and info[:, 1].max() <= 1, "tree info")
        nd = len(d["dKind"])
        C(len(d["dWidth"]) == nd and len(d["dCount"]) == nd and total("dCount") * 3 == len(d["dPts"]), "deck arrays")
        if nd:
            h = d["dPts"].reshape(-1, 3)[:, 2]
            C(d["dCount"].min() >= 2 and h.min() >= 0 and h.max() <= 400, "deck values")
        stats.update(tiles=1, buildings=nb, vertices=total("bRing") if nb else 0, roads=nr, areas=na, trees=nt, decks=nd)
    # no footprint (outer ring, holes ignored, as in the build) may contain or come within 4 m of a suppress point
    lm = json.load(open(ROOT / "src" / "landmarks" / "landmarks.json", encoding="utf-8"))
    sup = [(m["id"], p) for m in lm for p in m.get("suppress", [])]
    for name, ll in sup:
        x, z = to_xz([ll])[0]
        pt = shapely.Point(x, z)
        for ix in range(int((x - 600) // TILE), int((x + 600) // TILE) + 1):
            for iz in range(int((z - 600) // TILE), int((z + 600) // TILE) + 1):
                f = os.path.join(a.out, "tiles", f"{ix}_{iz}.bin")
                if not os.path.exists(f):
                    continue
                d = fct.decode(open(f, "rb").read())
                pts = d["bPts"].reshape(-1, 2) / 20.0 + [ix * TILE, iz * TILE]
                off = 0
                for n in d["bRing"].tolist():
                    poly = shapely.Polygon(pts[off:off + n]); off += n
                    dist = poly.distance(pt)
                    check(dist > 3.9, f"suppress {name}: {poly.area:.0f} m2 footprint {dist:.1f} m from {ll} in tile {ix}_{iz}")
    print("suppress points checked:", len(sup))
    for (ix, iz), t in terr.items():
        if (ix + 1, iz) in terr:
            check((t[:, -1] == terr[ix + 1, iz][:, 0]).all(), f"{ix}_{iz}: east edge")
        if (ix, iz + 1) in terr:
            check((t[-1] == terr[ix, iz + 1][0]).all(), f"{ix}_{iz}: south edge")
    for f in ("sat-core.webp", "sat-wide.webp", "map.webp", "areas.json", "manifest.json"):
        p = os.path.join(a.out, f)
        check(os.path.exists(p), f + " missing")
        if os.path.exists(p):
            print(f"{f}: {os.path.getsize(p) / 1e6:.2f} MB")
    total_b = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(a.out) for f in fs)
    h = np.concatenate(heights)
    big = max(sizes, key=sizes.get)
    print(dict(stats))
    print(f"tiles {sum(sizes.values()) / 1e6:.1f} MB, largest {big} {sizes[big] / 1e3:.0f} kB; public/data total {total_b / 1e6:.1f} MB")
    print(f"building height m: median {np.median(h):.1f}, p95 {np.percentile(h, 95):.1f}, p99.9 {np.percentile(h, 99.9):.1f}, max {h.max():.1f}")
    print("errors:", len(errs))
    for e in errs[:20]:
        print(" ", e)
    sys.exit(1 if errs else 0)

if __name__ == "__main__":
    main()
