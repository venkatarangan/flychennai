#!/usr/bin/env python3
"""ISRO Resourcesat LISS-IV -> sat5/*.webp: 5 m detail over Sentinel-2 colour, and manifest.json `sat.fine`.

  build_liss4.py --liss scene.zip [--liss second.zip] --work <work> --out public/data

A scene is a zip (as downloaded) or a folder holding BAND2.tif (green), BAND3.tif (red), BAND4.tif (NIR) and
BAND_META.txt. Each scene is warped to the world grid, aligned to Sentinel-2 by phase correlation, and used only
for its fine detail: the colour stays that of sat-core.webp, multiplied by intensity / (its own ~10 m blur).
Run it after build_tiles.py, which rewrites manifest.json. ISRO data must be credited "ISRO-IRS".
"""
import io, json, os, re, shutil, sys, tempfile, zipfile
from pathlib import Path
import numpy as np, rasterio
from rasterio.warp import reproject, Resampling
from rasterio.transform import Affine
from scipy import ndimage as ndi
from PIL import Image
from common import *
import build_imagery as s2

HALF, RES, CHUNK, BORDER = 16000, 5, 4000, 8
N = 2 * HALF // RES             # 6400 px at 5 m
M = N // 2                      # 3200 px at 10 m, the sat-core grid
NC = 2 * HALF // CHUNK          # chunks per side
WEIGHTS = (0.4, 0.4, 0.2)       # green, red, NIR share of the intensity used for alignment and detail
MAX_OFFSET = 60.0               # metres; more than this is probably a wrong match
BUDGET = 8_000_000
BANDS = ("BAND2.TIF", "BAND3.TIF", "BAND4.TIF")
MEMBER_LIMIT = 4 << 30


def parse():
    p = parser(__doc__)
    p.add_argument("--liss", action="append", required=True, help="scene zip or folder; give twice to mosaic two")
    p.add_argument("--force", action="store_true", help=f"accept an alignment offset over {MAX_OFFSET:.0f} m")
    p.add_argument("--budget", type=int, default=BUDGET, help="total bytes for all chunks")
    a = p.parse_args()
    if len(a.liss) > 2:
        p.error("one or two scenes")
    return a


def fetch_scene(src, tmp):
    """Copy the band files of one scene to fixed names in tmp. Archive paths are never used as file paths."""
    wanted = (*BANDS, "BAND_META.TXT")
    found = {}
    src = Path(src)
    if src.is_dir():
        for f in sorted(src.rglob("*")):
            key = f.name.upper()
            if key in wanted and f.is_file():
                if key in found:
                    sys.exit(f"{src}: more than one {key}; point at a single scene")
                found[key] = f
        out = {k: str(v) for k, v in found.items()}
    else:
        out = {}
        with zipfile.ZipFile(src) as z:
            for info in z.infolist():
                key = info.filename.replace("\\", "/").rsplit("/", 1)[-1].upper()
                if info.is_dir() or key not in wanted:
                    continue
                if key in out:
                    sys.exit(f"{src}: more than one {key} in the archive")
                if info.file_size > MEMBER_LIMIT:
                    sys.exit(f"{src}: {key} is implausibly large ({info.file_size} bytes)")
                path = os.path.join(tmp, key)
                with z.open(info) as fi, open(path, "wb") as fo:
                    left = info.file_size
                    while left > 0:
                        block = fi.read(min(left, 1 << 22))
                        if not block:
                            break
                        fo.write(block)
                        left -= len(block)
                out[key] = path
    missing = [b for b in BANDS if b not in out]
    if missing:
        sys.exit(f"{src}: missing {', '.join(missing)}")
    if "BAND_META.TXT" in out:
        text = Path(out["BAND_META.TXT"]).read_text("utf-8", "replace")
        for line in text.splitlines():
            if re.search(r"date|sensor|satellite|sat ?id|path|row|cloud|level", line, re.I):
                print("   meta:", line.strip()[:100])
    return out


def warp(files, shift):
    """Bands on the 5 m world grid (float32, 0 = no data). shift = metres the scene content lies east and south."""
    dx, dz = shift
    dst_tf = Affine(RES / MLON, 0, LON0 + (dx - HALF) / MLON, 0, -RES / MLAT, LAT0 - (dz - HALF) / MLAT)
    out = []
    for name in BANDS:
        # the GTiff driver only: a file posing as .tif must not be able to reference other files
        with rasterio.open(files[name], driver="GTiff") as r:
            if r.crs is None:
                sys.exit(f"{name}: no coordinate system in the GeoTIFF")
            src = r.read(1).astype(np.float32)
            dst = np.zeros((N, N), np.float32)
            reproject(src, dst, src_transform=r.transform, src_crs=r.crs, src_nodata=0,
                      dst_transform=dst_tf, dst_crs="EPSG:4326", dst_nodata=0,
                      resampling=Resampling.cubic, num_threads=4)
        out.append(np.maximum(dst, 0))
    return out


def intensity(bands):
    valid = (bands[0] > 0) & (bands[1] > 0) & (bands[2] > 0)
    i = sum(w * b for w, b in zip(WEIGHTS, bands))
    return np.where(valid, i, 0).astype(np.float32), valid


def pool(a):
    return (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4


def pooled(i, valid):
    v = valid[0::2, 0::2] & valid[1::2, 0::2] & valid[0::2, 1::2] & valid[1::2, 1::2]
    return np.where(v, pool(i), 0), v


def offset_windows(ref, mov, ok, size=256, step=160):
    """Phase correlation per window. Returns the shifts (east, south) in metres of mov against ref.
    Windows may be partly sea or collar: that part is faded to nothing in both pictures."""
    w = np.outer(np.hanning(size), np.hanning(size)).astype(np.float32)
    fy, fx = np.meshgrid(np.fft.fftfreq(size), np.fft.rfftfreq(size), indexing="ij")
    low = np.exp(-(fx * fx + fy * fy) / (2 * 0.17 ** 2))

    def prep(a, mask, soft):
        a = np.log(a + 50.0) * mask
        a = (a - ndi.gaussian_filter(a, 5) / np.maximum(ndi.gaussian_filter(mask, 5), 1e-3)) * mask
        s = a.std() or 1.0
        return np.clip(a, -3 * s, 3 * s) * soft * w

    shifts = []
    starts = list(range(0, M - size + 1, step))
    for y in starts:
        for x in starts:
            sl = (slice(y, y + size), slice(x, x + size))
            if ok[sl].mean() < 0.5:
                continue
            mask = ok[sl].astype(np.float32)
            soft = ndi.gaussian_filter(ndi.binary_erosion(ok[sl], iterations=4).astype(np.float32), 3)
            f = np.fft.rfft2(prep(mov[sl], mask, soft)) * np.conj(np.fft.rfft2(prep(ref[sl], mask, soft)))
            c = np.fft.irfft2(f / (np.abs(f) + 1e-9) * low, s=(size, size))
            iy, ix = np.unravel_index(np.argmax(c), c.shape)
            quality = (c[iy, ix] - c.mean()) / (c.std() + 1e-12)

            def sub(m, p, q):  # log-parabola through the peak and its neighbours
                m, p, q = (np.log(max(v, 1e-9)) for v in (m, p, q))
                d = m - 2 * p + q
                return 0.0 if d >= 0 else float(np.clip(0.5 * (m - q) / d, -0.5, 0.5))
            oy = iy + sub(c[iy - 1, ix], c[iy, ix], c[(iy + 1) % size, ix])
            ox = ix + sub(c[iy, ix - 1], c[iy, ix], c[iy, (ix + 1) % size])
            oy, ox = (v - size if v > size / 2 else v for v in (oy, ox))
            if quality > 7 and abs(ox) < 25 and abs(oy) < 25:
                shifts.append((ox * 2 * RES, oy * 2 * RES))
    return np.array(shifts).reshape(-1, 2)


def robust(shifts, label):
    """Median shift with outliers rejected, and the spread of what is left."""
    if len(shifts) < 4:
        sys.exit(f"{label}: only {len(shifts)} windows matched Sentinel-2; too cloudy, or not this area?")
    med = np.median(shifts, axis=0)
    d = np.hypot(*(shifts - med).T)
    keep = d <= max(3 * np.median(d), 8.0)
    med = np.median(shifts[keep], axis=0)
    d = np.hypot(*(shifts[keep] - med).T)
    return med, float(np.median(d)), int(keep.sum()), len(shifts)


def align(files, ref, land, force, label):
    """Estimate, correct and re-check. Returns the corrected bands, the shift and the residual spread."""
    total = np.zeros(2)
    for attempt in range(3):
        bands = warp(files, total)
        i, v = intensity(bands)
        i10, v10 = pooled(i, v)
        if v10.mean() < 0.02:
            sys.exit(f"{label}: the scene covers {v10.mean():.1%} of the 32 km core")
        shifts = offset_windows(ref, i10, v10 & land)
        med, spread, used, n = robust(shifts, label)
        what = "offset" if attempt == 0 else "remaining"
        print(f"{label}: {what} {med[0]:+.1f} m east, {med[1]:+.1f} m south "
              f"(spread {spread:.1f} m, {used}/{n} windows)")
        if attempt == 0 and np.hypot(*med) > MAX_OFFSET and not force:
            sys.exit(f"{label}: offset {np.hypot(*med):.0f} m is over {MAX_OFFSET:.0f} m; check the scene, or --force")
        if attempt and np.hypot(*med) < 1.0:
            break
        if attempt < 2:
            total = total + med
            del bands
    return bands, total, spread


def cloud_mask(i10, v10, ref, land):
    """Cloud and cloud shadow on the 10 m grid: far brighter or darker than cloud-free Sentinel-2 over ~60 m."""
    good = v10 & land
    gain = float(np.median(i10[good] / np.maximum(ref[good], 1))) or 1.0
    norm = v10.astype(np.float32)
    lg = ndi.gaussian_filter(np.where(v10, i10 / gain, 0), 6) / np.maximum(ndi.gaussian_filter(norm, 6), 1e-3)
    sg = ndi.gaussian_filter(ref, 6)
    bad = v10 & ((lg > sg * 1.45 + 120) | (lg < sg * 0.5 - 60))
    bad = ndi.binary_opening(bad, iterations=2)
    return ndi.binary_dilation(bad, iterations=8), gain


def detail(bands, cloud, land5):
    """Ratio of intensity to its own ~10 m low-pass, and how far to trust it (0..1), both on the 5 m grid."""
    i, v = intensity(bands)
    nv = v.astype(np.float32)
    low = ndi.gaussian_filter(i, 1.3) / np.maximum(ndi.gaussian_filter(nv, 1.3), 1e-3)
    ratio = np.where(v, i / np.maximum(low, 1), 1).astype(np.float32)
    del i, low, nv
    # the grade in build_imagery applies a 0.74 power to reflectance; do the same to the ratio
    ratio = np.clip(ratio, 0.6, 1.6) ** 0.85
    ratio = np.clip(ratio, 0.72, 1.35)
    # fade out over 150 m towards no data, cloud and the sea
    good = ndi.binary_erosion(v, iterations=3, border_value=1)
    good &= ~np.repeat(np.repeat(cloud, 2, 0), 2, 1)
    w = np.clip(ndi.distance_transform_edt(good[::2, ::2]) / 15.0, 0, 1).astype(np.float32)
    w = np.repeat(np.repeat(w, 2, 0), 2, 1)
    w = ndi.uniform_filter(w, 3) * good * land5
    return ratio, w.astype(np.float32)


def main():
    a = parse()
    data = s2.sentinel(a.work)
    img, sea = s2.graded(data, a.work)
    c = (s2.EXT - HALF) // s2.RES
    core = img[c:c + M, c:c + M]
    sea10 = sea[c:c + M, c:c + M]
    ref = sum(w * data[b][c:c + M, c:c + M].astype(np.float32) for w, b in zip(WEIGHTS, ("B03", "B04", "B08")))
    del img, sea, data
    land = sea10 < 0.5
    land = ndi.binary_erosion(land, iterations=5, border_value=1)
    land5 = np.repeat(np.repeat(land, 2, 0), 2, 1)

    num = np.zeros((N, N), np.float32)
    den = np.zeros((N, N), np.float32)
    top = np.zeros((N, N), np.float32)
    report = []
    for k, src in enumerate(a.liss):
        label = f"scene {k + 1}"
        print(label, src)
        os.makedirs(a.work, exist_ok=True)
        with tempfile.TemporaryDirectory(dir=a.work) as tmp:
            files = fetch_scene(src, tmp)
            bands, shift, spread = align(files, ref, land, a.force, label)
        i, v = intensity(bands)
        i10, v10 = pooled(i, v)
        del i, v
        cloud, gain = cloud_mask(i10, v10, ref, land)
        print(f"{label}: covers {v10.mean():.1%} of the core, {cloud.sum() / max(1, v10.sum()):.1%} of that flagged as cloud or shadow")
        ratio, w = detail(bands, cloud, land5)
        del bands
        num += ratio * w
        den += w
        np.maximum(top, w, out=top)
        report.append(dict(shift=[round(float(s), 1) for s in shift], spread=round(spread, 1)))
        del ratio, w
    # a small picture of where the detail is used (white) and not (black), to check by eye
    Image.fromarray((top[::8, ::8] * 255).astype(np.uint8)).save(os.path.join(a.work, "liss-used.png"))
    ratio = np.where(den > 1e-4, num / np.maximum(den, 1e-4), 1)
    ratio = 1 + (ratio - 1) * top          # exactly 1 over sea and outside the scenes
    # keep the mean brightness of Sentinel-2
    used = top > 0.99
    if used.any():
        ratio = 1 + (ratio - 1) - top * (float(ratio[used][::7].mean()) - 1)
    ratio = ratio.astype(np.float32)
    del num, den

    base = np.asarray(Image.fromarray(core).resize((N, N), Image.BICUBIC), np.float32)
    # never push a channel past white: that would clip it and turn the hue
    ratio = np.minimum(ratio, np.maximum(1, 252 / np.maximum(base.max(-1), 1)))
    pic = np.clip(base * ratio[..., None] + 0.5, 0, 255).astype(np.uint8)
    del base, ratio

    side = CHUNK // RES
    padded = np.pad(pic, ((BORDER, BORDER), (BORDER, BORDER), (0, 0)), mode="edge")
    keys = [(cx, cz) for cz in range(NC) for cx in range(NC)
            if (top[cz * side:(cz + 1) * side, cx * side:(cx + 1) * side] > 0.5).any()]
    if not keys:
        sys.exit("no usable land in the scenes")

    def encode(key, q):
        cx, cz = key
        tile = padded[cz * side:(cz + 1) * side + 2 * BORDER, cx * side:(cx + 1) * side + 2 * BORDER]
        b = io.BytesIO()
        Image.fromarray(tile).save(b, "WEBP", quality=q, method=4)
        return b.getvalue()

    qualities = (82, 76, 70, 64, 56, 48, 40, 32, 24)
    sample = keys[::max(1, len(keys) // 6)]
    start = next((i for i, q in enumerate(qualities)
                  if sum(len(encode(k, q)) for k in sample) / len(sample) * len(keys) <= a.budget), len(qualities) - 1)
    for q in qualities[start:]:
        blobs = {k: encode(k, q) for k in keys}
        total = sum(map(len, blobs.values()))
        if total <= a.budget:
            break

    out_dir = os.path.join(a.out, "sat5")
    os.makedirs(out_dir, exist_ok=True)
    for f in os.listdir(out_dir):
        if re.fullmatch(r"\d+_\d+\.webp", f):
            os.remove(os.path.join(out_dir, f))
    for (cx, cz), blob in blobs.items():
        atomic_write(os.path.join(out_dir, f"{cx}_{cz}.webp"), blob)
    man_path = os.path.join(a.out, "manifest.json")
    with open(man_path, encoding="utf-8") as f:
        man = json.load(f)
    man.setdefault("sat", {})["fine"] = dict(dir="sat5", res=RES, chunk=CHUNK, x0=-HALF, z0=-HALF, n=NC,
                                             have=[f"{cx}_{cz}" for cx, cz in keys])
    atomic_write(man_path, json.dumps(man, separators=(",", ":")).encode())
    print(f"wrote {len(keys)} chunks of {side + 2 * BORDER} px, {total / 1e6:.2f} MB at quality {q}; manifest sat.fine set")
    print("alignment", json.dumps(report))


if __name__ == "__main__":
    main()
