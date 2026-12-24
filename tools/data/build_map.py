#!/usr/bin/env python3
"""Drawn minimap (no text) over 32 km -> map.webp (1600 px)."""
import io
from PIL import Image, ImageDraw
import numpy as np
from common import *

a = parser(__doc__).parse_args()
SS, OUT, EXT = 3200, 1600, 16000
S = SS / (2 * EXT)
px = lambda xy: [tuple(v) for v in ((np.asarray(xy)[:, :2] + EXT) * S)]

def main():
    areas, roads, decks = load(a.work, "areas"), load(a.work, "roads"), load(a.work, "decks")
    img = Image.new("RGB", (SS, SS), "#F3EBD3")
    col = {1: "#7FC4D6", 2: "#7FC4D6", 3: "#A9CF8A", 4: "#97C27C", 5: "#F7DE9C", 6: "#BCD6A6", 7: "#B9D79B",
           8: "#E6DFCF", 9: "#DDD6C8", 10: "#D5D3D8", 13: "#C3D3A8", 14: "#DCE6B4"}
    d = ImageDraw.Draw(img)
    for t in [1, 8, 14, 9, 3, 4, 6, 5, 13, 10, 7, 2]:
        layer = Image.new("L", (SS, SS), 0); ld = ImageDraw.Draw(layer)
        polys = sorted((p for k, p in areas if k == t), key=lambda p: -p.area)
        for p in polys:
            b = p.bounds
            if b[0] > EXT or b[2] < -EXT or b[1] > EXT or b[3] < -EXT:
                continue
            if p.interiors:
                one = Image.new("L", (SS, SS), 0); od = ImageDraw.Draw(one)
                od.polygon(px(p.exterior.coords), fill=255)
                for r in p.interiors:
                    od.polygon(px(r.coords), fill=0)
                layer.paste(255, mask=one)
            else:
                ld.polygon(px(p.exterior.coords), fill=255)
        img.paste(col[t], mask=layer)
    d = ImageDraw.Draw(img)
    def lines(sel, color, width):
        for r in sel:
            d.line(px(r["xy"]), fill=color, width=width, joint="curve")
    by = lambda *c: [r for r in roads if r["rc"] in c]
    lines(by(4), "#FBF7EA", 1)
    lines(by(3), "#C9BC98", 5); lines(by(2), "#C9BC98", 6)
    lines(by(3), "#FFFFFF", 3); lines(by(2), "#FFFFFF", 4)
    lines(by(1), "#C8A23C", 8); lines(by(0), "#C8A23C", 9)
    road_decks = [x for x in decks if x["kind"] == 0]
    lines(road_decks, "#C8A23C", 7)
    lines(by(1), "#FFD84D", 5); lines(by(0), "#FFD84D", 6); lines(road_decks, "#FFD84D", 4)
    lines(by(7), "#5A5F6E", 3); lines([x for x in decks if x["kind"] == 1], "#5A5F6E", 3)
    lines(by(8), "#8D8A96", 8); lines(by(9), "#A5A2AD", 3)
    small = img.resize((OUT, OUT), Image.LANCZOS)
    for q in (86, 80, 72, 62, 50):
        b = io.BytesIO(); small.save(b, "WEBP", quality=q, method=6)
        if b.tell() <= 700_000:
            break
    atomic_write(os.path.join(a.out, "map.webp"), b.getvalue())
    small.save(os.path.join(a.work, "v_map.png"))
    print("map.webp", b.tell(), "q", q)

if __name__ == "__main__":
    main()
