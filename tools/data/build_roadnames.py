#!/usr/bin/env python3
"""Road and street names, with straight stretches where each fits -> roads.json."""
import collections, json, math, os, re
import numpy as np, shapely, pyarrow.parquet as pq
from shapely.geometry import LineString
from shapely.ops import linemerge, substring
from common import *

# class -> rank (0 main, 1 medium, 2 small) and drawn width in metres, as in build_vectors.py
RANK = {"motorway": (0, 14), "trunk": (0, 14), "primary": (0, 12), "secondary": (0, 9), "tertiary": (1, 7.5),
        "residential": (2, 5), "unclassified": (2, 5), "living_street": (2, 5), "service": (2, 3.5), "unknown": (2, 3.5)}
EM = (7.5, 6.2, 4.2)           # letter size in metres for each rank; the narrow width is a cap
TAMIL = re.compile("[\u0b80-\u0bff]")
ODD = re.compile("[^\u0020-\u007e\u00a0-\u024f\u0b80-\u0bff\u2013\u2019]")
DROP = re.compile(r"(?i)^(street|road|lane|service (road|lane)|unnamed.*|no name.*|(street|road|lane) (in|to|near|behind|opp)\b.*|.*\b(entrance|entry|exit|parking|ramp|u.?turn|flyover|fly over|over ?bridge|subway|underpass|pathway|foot ?path|private|proposed|approach)\b.*|\d+|[a-z]{1,2}|.*https?:.*|.*(சுரங்கப்பாதை|மேம்பாலம்).*)$")
SMALL = {"of", "and", "the"}
TYPOS = {"Mian": "Main", "Klin": "Kiln", "Saalai": "Salai", "Stret": "Street", "Steet": "Street", "Sreet": "Street", "Raod": "Road", "Corss": "Cross"}

def tidy(s):
    s = re.sub(r"\s+", " ", s or "").strip(" ,.;-")
    s = re.sub(r"\s*,\s*", ", ", s)
    out = []
    for i, w in enumerate(s.split(" ")):
        if TAMIL.search(w): pass
        elif re.fullmatch(r"\d+(ST|ND|RD|TH|St|Nd|Rd|Th)", w): w = w.lower()
        elif w.islower() and not re.match(r"\d", w) and not (i and w in SMALL): w = w[0].upper() + w[1:]
        elif w.isupper() and "." not in w and len(w) > 4 and re.search("[AEIOU]", w): w = w.capitalize()
        out.append(TYPOS.get(w, w))
    s = " ".join(out)
    return re.sub(r"\b(Rd|St)\b\.?$", lambda m: {"Rd": "Road", "St": "Street"}[m[1]], s)

def good(s):
    return bool(s) and 4 <= len(s) <= 34 and not ODD.search(s) and not DROP.match(s) and "/" not in s

def split_names(n):
    """English and Tamil name of a road, either may be empty."""
    common = dict(n.get("common") or [])
    parts = [p.strip() for p in re.split(r"[/|()]", n.get("primary") or "") if p.strip()]
    en = next((p for p in parts if not TAMIL.search(p)), "") or common.get("en") or ""
    ta = next((p for p in parts if TAMIL.search(p) and not re.search("[A-Za-z]", p)), "") or common.get("ta") or ""
    en, ta = tidy(en), re.sub(r"\s+", " ", ta).strip()
    if TAMIL.search(en) or not good(en): en = ""
    if not TAMIL.search(ta) or re.search("[A-Za-z]", ta) or not good(ta): ta = ""
    return en, ta

def raised(row):
    """Fractions of the segment that are on a bridge, in a tunnel or off the ground."""
    out = []
    for r in row["level_rules"] or []:
        if r["value"]: out.append(r.get("between") or [0, 1])
    for r in row["road_flags"] or []:
        if {"is_bridge", "is_tunnel", "is_under_construction", "is_abandoned", "is_link"} & set(r["values"] or []):
            out.append(r.get("between") or [0, 1])
    return sorted(out)

def text_width(en, ta):
    """Estimated width in ems, for whichever name is longer."""
    return max(0.53 * len(en), 0.62 * len(ta)) + 0.5

def stretches(line, w):
    """Cut a road into pieces that are straight enough to write along: (x1, z1, x2, z2)."""
    n = max(1, int(round(line.length / 6)))
    p = np.array([line.interpolate(i / n, normalized=True).coords[0] for i in range(n + 1)])
    slack = max(0.7, 0.1 * w)
    def straight(i, j):
        d = p[j] - p[i]; L = math.hypot(*d); q = p[i:j + 1] - p[i]
        return L > 0.96 * 6 * (j - i) * line.length / n / 6 and np.abs(q[:, 0] * d[1] - q[:, 1] * d[0]).max() / L <= slack
    i = 0
    while i < n:
        lo, step = i + 1, 1
        while step:                       # reach as far as it stays straight: long steps first, then short ones
            if lo + step <= n and straight(i, lo + step): lo += step; step *= 2
            else: step //= 2
        yield (*p[i], *p[lo])
        i = lo

def main():
    a = parser(__doc__).parse_args()
    t = pq.read_table(os.path.join(a.data, "segment.parquet"),
                      columns=["geometry", "names", "subtype", "class", "subclass", "road_flags", "level_rules"])
    lines, spell, tamil = collections.defaultdict(list), collections.defaultdict(collections.Counter), {}
    for row in t.to_pylist():
        if row["subtype"] != "road" or not row["names"] or row["class"] not in RANK or row["subclass"] == "link": continue
        en, ta = split_names(row["names"])
        if not en and not ta: continue
        g = shapely.from_wkb(row["geometry"])
        if g.geom_type != "LineString": continue
        xz = to_xz(np.asarray(g.coords)[:, :2])
        if np.hypot(*xz.mean(axis=0)) > 15000: continue
        g = LineString(xz)
        key = (re.sub(r"[^a-z0-9]", "", en.lower()) or ta, *RANK[row["class"]])
        spell[key[0]][en] += g.length
        if ta: tamil.setdefault(key[0], ta)
        at = 0.0
        for lo, hi in raised(row) + [[1, 1]]:
            if lo > at: lines[key].append(substring(g, at, lo, normalized=True))
            at = max(at, hi)
    names, index, flat, count = [], {}, [], collections.Counter()
    for key in sorted(lines, key=lambda k: (k[1], k[0], k[2])):
        k, rank, width = key
        parts = [l for l in lines[key] if l.geom_type == "LineString" and l.length > 1]
        if not parts: continue
        merged = linemerge(parts) if len(parts) > 1 else parts[0]
        en, ta = spell[k].most_common(1)[0][0], tamil.get(k, "")
        em = min(EM[rank], width * 0.85)
        need = text_width(en, ta if not en else "") * em
        kept = [q for l in getattr(merged, "geoms", [merged]) for q in stretches(l, width)
                if math.hypot(q[2] - q[0], q[3] - q[1]) >= need]
        if not kept: continue
        if k not in index:
            index[k] = len(names); names.append([en, ta] if ta else [en])
        for q in kept:
            flat += [index[k], *(round(v) for v in q), round(em * 10), rank]
            count[rank] += 1
    data = json.dumps(dict(names=names, at=flat), ensure_ascii=False, separators=(",", ":")).encode()
    atomic_write(os.path.join(a.out, "roads.json"), data)
    import gzip
    print("names", len(names), "with Tamil", sum(len(n) > 1 for n in names), "pieces by rank", dict(count),
          "bytes", len(data), "gzip", len(gzip.compress(data)))

if __name__ == "__main__":
    main()
