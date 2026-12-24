#!/usr/bin/env python3
"""Render decoded tiles to a PNG for visual checking: debug_render.py --at lon,lat --span 2000 --name x"""
import numpy as np
from PIL import Image, ImageDraw
from common import *
import fct

p = parser(__doc__)
p.add_argument("--at", required=True); p.add_argument("--span", type=float, default=2000)
p.add_argument("--name", required=True); p.add_argument("--px", type=int, default=1400)
a = p.parse_args()
lon, lat = map(float, a.at.split(","))
cx, cz = to_xz([[lon, lat]])[0]
S = a.px / a.span; x0, z0 = cx - a.span / 2, cz - a.span / 2
img = Image.new("RGB", (a.px, a.px), (225, 215, 190)); d = ImageDraw.Draw(img)
tiles = []
for ix in range(int(x0 // 1000), int((x0 + a.span) // 1000) + 1):
    for iz in range(int(z0 // 1000), int((z0 + a.span) // 1000) + 1):
        f = os.path.join(a.out, "tiles", f"{ix}_{iz}.bin")
        if os.path.exists(f):
            tiles.append((ix, iz, fct.decode(open(f, "rb").read())))
def P(ix, iz, q):
    return [tuple(v) for v in (q / 20.0 + [ix * 1000 - x0, iz * 1000 - z0]) * S]
AC = {1: (110, 180, 205), 2: (90, 160, 210), 3: (170, 205, 130), 4: (120, 170, 100), 5: (245, 220, 150), 6: (170, 200, 170),
      7: (140, 200, 140), 8: (215, 205, 215), 9: (200, 185, 175), 10: (185, 185, 195), 11: (210, 210, 210), 12: (60, 190, 230),
      13: (185, 195, 160), 14: (215, 225, 150)}
for ix, iz, t in tiles:
    pts = t["aPts"].reshape(-1, 2); ri = 0; off = 0
    for typ, nr in zip(t["aType"].tolist(), t["aRings"].tolist()):
        lay = Image.new("L", img.size, 0); ld = ImageDraw.Draw(lay)
        for k in range(nr):
            n = int(t["aRingLen"][ri]); ri += 1
            ld.polygon(P(ix, iz, pts[off:off + n]), fill=255 if k == 0 else 0); off += n
        img.paste(AC[int(typ)], mask=lay)
d = ImageDraw.Draw(img)
RC = [(240, 150, 40), (240, 190, 40), (250, 225, 90), (255, 255, 255), (250, 250, 250), (170, 170, 170), (190, 140, 120),
      (50, 50, 50), (70, 70, 90), (120, 120, 140)]
for ix, iz, t in tiles:
    pts = t["rPts"].reshape(-1, 2); off = 0
    for c, w, fl, n in zip(*(t[k].tolist() for k in ("rClass", "rWidth", "rFlags", "rCount"))):
        d.line(P(ix, iz, pts[off:off + n]), fill=(200, 0, 200) if fl & 1 else RC[c], width=max(1, int(w / 4 * S))); off += int(n)
def col(h):
    stops = [(0, (90, 90, 160)), (5, (60, 150, 190)), (8, (80, 180, 90)), (12, (230, 200, 40)), (20, (230, 110, 30)), (40, (200, 20, 20)), (100, (60, 0, 0))]
    for (h0, c0), (h1, c1) in zip(stops, stops[1:]):
        if h <= h1:
            f = (h - h0) / (h1 - h0); return tuple(int(c0[i] + f * (c1[i] - c0[i])) for i in range(3))
    return stops[-1][1]
for ix, iz, t in tiles:
    pts = t["bPts"].reshape(-1, 2); off = 0
    for n, h in zip(t["bRing"].tolist(), t["bHeight"].tolist()):
        d.polygon(P(ix, iz, pts[off:off + n]), fill=col(h / 10)); off += int(n)
    tp = t["tPos"].reshape(-1, 2); ti = t["tInfo"].reshape(-1, 2)
    for q, (hh, k) in zip(tp.astype(float), ti):
        x, y = P(ix, iz, q[None])[0]; r = max(1, 2.5 * S)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(0, 200, 180) if k else (20, 90, 30))
    pts = t["dPts"].reshape(-1, 3); off = 0
    for k, w, n in zip(*(t[k].tolist() for k in ("dKind", "dWidth", "dCount"))):
        s = pts[off:off + n]; off += int(n)
        xy = P(ix, iz, s[:, :2].astype(float))
        for i in range(len(s) - 1):
            v = int(min(255, s[i, 2] * 2.5))
            d.line(xy[i:i + 2], fill=(v, 0, 255 - v) if not k else (v, v // 2, 0), width=max(2, int(w / 4 * S)))
img.save(os.path.join(a.work, f"v_{a.name}.png"))
