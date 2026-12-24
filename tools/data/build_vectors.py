#!/usr/bin/env python3
"""Convert the Overture extracts into local-metre intermediate files (buildings, roads, decks, areas, trees)."""
import json, math, heapq, collections
import numpy as np, shapely, pyarrow.parquet as pq
from shapely.geometry import LineString, Polygon, Point
from shapely.ops import substring
from common import *

a = parser(__doc__).parse_args()

def read(name, cols):
    t = pq.read_table(os.path.join(a.data, name + ".parquet"), columns=cols)
    return t

def geoms(t):
    g = shapely.from_wkb(t["geometry"].to_numpy(zero_copy_only=False))
    return shapely.transform(g, to_xz)

# ---------------------------------------------------------------- buildings
KIND_CLASS = {
    1: "apartments house residential detached semidetached_house dormitory terrace bungalow hut_residential",
    2: "commercial retail office hotel supermarket kiosk",
    3: "industrial warehouse storage_tank manufacture factory service",
    4: "temple church mosque chapel shrine monastery religious cathedral gurdwara synagogue wayside_shrine",
    5: "school university college hospital train_station library public government civic transportation post_office "
       "kindergarten grandstand stadium pavilion parking fire_station police museum",
    6: "shed shelter roof hut garage garages carport outbuilding cabin toilets guardhouse",
}
KIND_SUB = {"residential": 1, "commercial": 2, "industrial": 3, "agricultural": 3, "service": 3, "religious": 4,
            "civic": 5, "education": 5, "medical": 5, "transportation": 5, "entertainment": 5, "outbuilding": 6}

def buildings():
    t = read("building", ["id", "geometry", "height", "num_floors", "subtype", "class", "is_underground"])
    under = np.array([bool(v) for v in t["is_underground"].to_pylist()])
    g = geoms(t)
    c = shapely.get_coordinates(shapely.centroid(g))
    keep = (np.hypot(c[:, 0], c[:, 1]) <= BUILD_RADIUS) & ~under
    idx = np.nonzero(keep)[0]
    g = g[idx]
    # multipolygons -> largest part
    for k in np.nonzero(shapely.get_type_id(g) == 6)[0]:
        g[k] = max(g[k].geoms, key=lambda p: p.area)
    bad = shapely.get_type_id(g) != 3
    g[bad] = Polygon()
    g = shapely.polygons(shapely.get_exterior_ring(g))
    inv = ~shapely.is_valid(g)
    for k in np.nonzero(inv)[0]:
        v = shapely.make_valid(g[k])
        parts = [p for p in getattr(v, "geoms", [v]) if p.geom_type == "Polygon"]
        g[k] = max(parts, key=lambda p: p.area) if parts else Polygon()
    g = shapely.simplify(g, 0.4, preserve_topology=True)
    tol = 1.0
    while True:
        big = np.nonzero(shapely.get_num_coordinates(shapely.get_exterior_ring(g)) > 65)[0]
        if not len(big):
            break
        g[big] = shapely.simplify(g[big], tol, preserve_topology=True)
        tol *= 1.6
    ok = shapely.area(g) >= 6
    # landmark suppression
    lm = json.load(open(ROOT / "src" / "landmarks" / "landmarks.json", encoding="utf-8"))
    sup = [p for m in lm for p in m.get("suppress", [])]
    if sup:
        tree = shapely.STRtree(g)
        for p in to_xz(sup):
            hit = tree.query(Point(p), predicate="dwithin", distance=4.0)
            ok[hit] = False
    # ML footprints detected on runways and taxiways are false positives
    strips = [LineString(r["xy"]).buffer(r["w"] / 2 + 4) for r in airport_lines()]
    if strips:
        hit = shapely.STRtree(g).query(shapely.union_all(strips), predicate="intersects")
        ok[hit] = False
        print("dropped on runways/taxiways", len(hit))
    g, idx = g[ok], idx[ok]
    ring = shapely.get_exterior_ring(g)
    coords, owner = shapely.get_coordinates(ring, return_index=True)
    n = np.bincount(owner, minlength=len(g))
    start = np.concatenate([[0], np.cumsum(n)])
    # drop closing point, make clockwise seen from above (positive shoelace in x,z)
    x, z = coords[:, 0], coords[:, 1]
    nxt = np.arange(1, len(x) + 1); nxt[start[1:] - 1] = start[:-1]
    cross = x * z[nxt] - x[nxt] * z
    cross[start[1:] - 1] = 0
    signed = np.add.reduceat(cross, start[:-1]) / 2
    out = np.empty((len(x) - len(g), 2)); off = np.zeros(len(g) + 1, np.int64)
    p = 0
    for i in range(len(g)):
        r = coords[start[i]:start[i + 1] - 1]
        if signed[i] < 0:
            r = r[::-1]
        out[p:p + len(r)] = r; p += len(r); off[i + 1] = p
    ids = t["id"].take(idx).to_pylist()
    cl = t["class"].take(idx).to_pylist(); sb = t["subtype"].take(idx).to_pylist()
    kmap = {w: k for k, s in KIND_CLASS.items() for w in s.split()}
    kind = np.array([kmap.get(c_, KIND_SUB.get(s_, 0)) for c_, s_ in zip(cl, sb)], np.uint8)
    col = lambda n_: np.array([np.nan if v is None else v for v in t[n_].take(idx).to_pylist()], float)
    cent = shapely.get_coordinates(shapely.centroid(g))
    save(a.work, "buildings", dict(pts=out, off=off, cent=cent, area=shapely.area(g), kind=kind,
                                    station=np.array([c_ == "train_station" for c_ in cl]),
                                    height=col("height"), floors=col("num_floors"),
                                    hash=np.array([str_hash(s) for s in ids], np.uint64)))
    print("buildings", len(g), "of", len(keep), flush=True)

# ---------------------------------------------------------------- roads and decks
ROAD_CLASS = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3, "residential": 4,
              "unclassified": 4, "living_street": 4, "unknown": 5, "service": 5, "track": 5, "footway": 6,
              "path": 6, "steps": 6, "pedestrian": 6, "cycleway": 6, "bridleway": 6}
WIDTH = {0: 14, 1: 12, 2: 9, 3: 7.5, 4: 5, 5: 3.5, 6: 2, 7: 3, 8: 45, 9: 18}

def covering(rules, f):
    for r in rules or []:
        b = r.get("between")
        if b is None or b[0] - 1e-9 <= f <= b[1] + 1e-9:
            yield r

def split_segments():
    t = read("segment", ["geometry", "subtype", "class", "subclass", "road_flags", "rail_flags", "level_rules", "width_rules"])
    g = geoms(t)
    rows = {c: t[c].to_pylist() for c in t.column_names if c != "geometry"}
    pieces = []
    lim = TILE_RADIUS + 2000
    for i, line in enumerate(g):
        sub, cl = rows["subtype"][i], rows["class"][i]
        if sub == "road":
            rc = ROAD_CLASS.get(cl or "unknown", 5); flags = rows["road_flags"][i]
        elif sub == "rail":
            if cl == "unknown":  # proposed lines, not built
                continue
            rc = 7; flags = rows["rail_flags"][i]
        else:
            continue
        if line.geom_type != "LineString" or line.length < 0.5:
            continue
        x0, z0, x1, z1 = line.bounds
        if x0 > lim or x1 < -lim or z0 > lim or z1 < -lim:
            continue
        lv, wr = rows["level_rules"][i], rows["width_rules"][i]
        cuts = {0.0, 1.0}
        for rules in (flags, lv, wr):
            for r in rules or []:
                if r.get("between"):
                    cuts.update(min(1.0, max(0.0, v)) for v in r["between"])
        cuts = sorted(cuts)
        L = line.length
        for f0, f1 in zip(cuts, cuts[1:]):
            if (f1 - f0) * L < 0.3:
                continue
            m = (f0 + f1) / 2
            fl = {v for r in covering(flags, m) for v in r["values"]}
            level = next((r["value"] for r in covering(lv, m)), 0)
            if "is_under_construction" in fl or "is_abandoned" in fl or "is_disused" in fl:
                continue
            if "is_tunnel" in fl or level < 0:
                continue
            if cl == "subway" and not ("is_bridge" in fl or level >= 1):
                continue
            w = next((r["value"] for r in covering(wr, m)), None) or WIDTH[rc]
            part = line if (f0, f1) == (0.0, 1.0) else substring(line, f0, f1, normalized=True)
            if part.geom_type != "LineString":
                continue
            bridge = "is_bridge" in fl or (cl == "subway")
            pieces.append(dict(xy=np.asarray(part.coords)[:, :2], rc=rc, w=float(w),
                               bridge=bridge, link="is_link" in fl or rows["subclass"][i] == "link",
                               level=max(level, 1) if bridge else level, metro=cl == "subway"))
    return pieces

def airport_lines():
    t = read("infrastructure", ["geometry", "subtype", "class"])
    g = geoms(t)
    out = []
    for geom, sub, cl in zip(g, t["subtype"].to_pylist(), t["class"].to_pylist()):
        if sub == "airport" and cl in ("runway", "taxiway", "stopway") and geom.geom_type == "LineString":
            rc = 9 if cl == "taxiway" else 8
            out.append(dict(xy=np.asarray(geom.coords)[:, :2], rc=rc, w=float(WIDTH[rc]), bridge=False, link=False,
                            level=0, metro=False))
    return out

def water_union():
    t = read("water", ["geometry", "subtype", "class"])
    g = geoms(t)
    polys = [x for x, c in zip(g, t["class"].to_pylist())
             if x.geom_type.endswith("Polygon") and c not in ("swimming_pool", "sea")]
    lines = [x.buffer(8) for x, s in zip(g, t["subtype"].to_pylist())
             if x.geom_type == "LineString" and s in ("river", "canal")]
    return polys + lines

def densify(xy, step):
    out = [xy[0]]
    for p, q in zip(xy[:-1], xy[1:]):
        n = max(1, int(math.ceil(np.hypot(*(q - p)) / step)))
        out.extend(p + (q - p) * (k / n) for k in range(1, n + 1))
    return np.array(out)

def roads_and_decks():
    pieces = split_segments() + airport_lines()
    key = lambda p: (int(round(p[0] * 2)), int(round(p[1] * 2)))
    elev = [p for p in pieces if p["bridge"] and p["level"] >= 1 and p["rc"] < 8]
    parent = {}
    def find(k):
        while parent.setdefault(k, k) != k:
            parent[k] = parent[parent[k]]; k = parent[k]
        return k
    for p in elev:
        ra, rb = find(("r", p["rc"] == 7, key(p["xy"][0]))), find(("r", p["rc"] == 7, key(p["xy"][-1])))
        parent[ra] = rb
    comps = collections.defaultdict(list)
    for p in elev:
        comps[find(("r", p["rc"] == 7, key(p["xy"][0])))].append(p)
    water = water_union()
    wtree = shapely.STRtree(water)
    decks = []
    for comp in comps.values():
        length = sum(LineString(p["xy"]).length for p in comp)
        lvl = max(p["level"] for p in comp)
        samples = np.concatenate([densify(p["xy"], 8) for p in comp])
        wet = len(np.unique(wtree.query(shapely.points(samples), predicate="intersects")[0])) / len(samples)
        metro = any(p["metro"] for p in comp)
        isdeck = metro or ((length >= 110 or lvl >= 2) and not (wet > 0.3 and length < 450 and lvl <= 1))
        if isdeck:
            for p in comp:
                p["deck"] = True
                decks.append(p)
    # deck height profile over the elevated network
    nodes, npos, adj = {}, [], []
    def node(k, pos):
        if k not in nodes:
            nodes[k] = len(npos); npos.append(pos); adj.append([])
        return nodes[k]
    ends = collections.defaultdict(list)
    full = lambda p: p["level"] * (9.0 if p["rc"] == 7 else 6.0)
    paths = []
    for p in decks:
        d = densify(p["xy"], 15.0)
        rail = p["rc"] == 7
        ids = []
        for j, q in enumerate(d):
            end = j == 0 or j == len(d) - 1
            ids.append(node(("e", rail, key(q)) if end else ("i", len(npos)), q))
        for u, v in zip(ids, ids[1:]):
            l = float(np.hypot(*(npos[u] - npos[v])))
            adj[u].append((v, l)); adj[v].append((u, l))
        ends[ids[0]].append(full(p)); ends[ids[-1]].append(full(p))
        paths.append((p, d, ids))
    dist = [1e9] * len(npos)
    heap = []
    for n, hs in ends.items():
        if len(hs) == 1:
            dist[n] = 0.0; heap.append((0.0, n))
    heapq.heapify(heap)
    while heap:
        du, u = heapq.heappop(heap)
        if du > dist[u] or du > 100:
            continue
        for v, l in adj[u]:
            if du + l < dist[v]:
                dist[v] = du + l; heapq.heappush(heap, (du + l, v))
    out_decks = []
    for p, d, ids in paths:
        s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(d, axis=0).T))])
        H = full(p)
        h0 = np.mean(ends[ids[0]]); h1 = np.mean(ends[ids[-1]])
        base = H + (h0 - H) * np.clip(1 - s / 70, 0, 1) + (h1 - H) * np.clip(1 - (s[-1] - s) / 70, 0, 1)
        t = np.clip(np.array([dist[n] for n in ids]) / 70.0, 0, 1)
        h = base * t * t * (3 - 2 * t)
        out_decks.append(dict(xy=d, h=h, kind=1 if p["rc"] == 7 else 0, w=(4.6 if p["rc"] == 7 else p["w"])))
    roads = [dict(xy=p["xy"], rc=p["rc"], w=p["w"], flags=(1 if p["bridge"] else 0) | (4 if p["link"] else 0))
             for p in pieces if not p.get("deck") and not p["metro"]]
    save(a.work, "roads", roads)
    save(a.work, "decks", out_decks)
    print("roads", len(roads), "decks", len(out_decks), "deck km", round(sum(LineString(d["xy"]).length for d in out_decks) / 1000, 1), flush=True)

# ---------------------------------------------------------------- areas
# aType: 1 ocean 2 water 3 park 4 wood 5 sand 6 wetland 7 pitch 8 industrial 9 railway 10 apron 11 plaza 12 pool 13 cemetery 14 farmland
LU_CLASS = {"park": 3, "garden": 3, "recreation_ground": 3, "playground": 3, "village_green": 3, "grass": 3,
            "nature_reserve": 3, "golf_course": 3, "zoo": 3, "pitch": 7, "track": 7, "industrial": 8, "works": 8,
            "railway": 9, "cemetery": 13, "grave_yard": 13, "farmland": 14, "orchard": 14, "meadow": 14,
            "plant_nursery": 14, "pedestrian": 11}
LAND_CLASS = {"beach": 5, "sand": 5, "wood": 4, "forest": 4, "wetland": 6, "scrub": 4, "shrub": 4, "grassland": 3, "grass": 3}

def areas():
    out = []  # (type, polygon)
    def add(t, g):
        for p in getattr(g, "geoms", [g]):
            if p.geom_type == "Polygon" and not p.is_empty and p.area > 4:
                out.append((t, p))
    def valid(g):
        return g if g.is_valid else shapely.make_valid(g)
    w = read("water", ["geometry", "subtype", "class", "level"])
    for g, s, c, lv in zip(geoms(w), w["subtype"].to_pylist(), w["class"].to_pylist(), w["level"].to_pylist()):
        if (lv or 0) < 0 or c == "sea":
            continue
        if s == "ocean":
            add(1, valid(g))
        elif g.geom_type == "LineString":
            width = 20 if c == "river" else 12 if c == "canal" else 4 if c in ("stream", "drain", "ditch") else 0
            if width:
                add(2, g.buffer(width / 2, cap_style="round", quad_segs=3))
        elif g.geom_type.endswith("Polygon"):
            add(12 if c == "swimming_pool" else 2, valid(g))
    for name, table in (("land_use", LU_CLASS), ("land", LAND_CLASS)):
        t = read(name, ["geometry", "subtype", "class"])
        for g, s, c in zip(geoms(t), t["subtype"].to_pylist(), t["class"].to_pylist()):
            typ = table.get(c)
            if name == "land_use" and typ is None and s == "protected":
                typ = 4
            if typ and g.geom_type.endswith("Polygon"):
                add(typ, valid(g))
    inf = read("infrastructure", ["geometry", "subtype", "class"])
    for g, s, c in zip(geoms(inf), inf["subtype"].to_pylist(), inf["class"].to_pylist()):
        if not g.geom_type.endswith("Polygon"):
            continue
        if s == "airport" and c in ("apron", "helipad"):
            add(10, valid(g))
        elif c in ("parking", "bus_station", "platform"):
            add(11, valid(g))
    air = [valid(g) for g, c in zip(geoms(inf), inf["class"].to_pylist())
           if c in ("international_airport", "military_airport") and g.geom_type.endswith("Polygon")]
    save(a.work, "airfield", shapely.union_all(air) if air else Polygon())
    save(a.work, "areas", out)
    print("areas", len(out), dict(sorted(collections.Counter(t for t, _ in out).items())), flush=True)

# ---------------------------------------------------------------- mapped trees
def trees():
    t = read("land", ["geometry", "class"])
    pts = []
    for g, c in zip(geoms(t), t["class"].to_pylist()):
        if c == "tree" and g.geom_type == "Point":
            pts.append((g.x, g.y))
        elif c == "tree_row" and g.geom_type == "LineString":
            for d in np.arange(2.0, g.length, 9.0):
                q = g.interpolate(d); pts.append((q.x, q.y))
    save(a.work, "osmtrees", np.array(pts))
    print("osm trees", len(pts))

if __name__ == "__main__":
    areas(); trees(); roads_and_decks(); buildings()
