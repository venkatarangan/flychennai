"""Shared settings and helpers for the FlyChennai data pipeline. See README.md."""
import argparse, json, os, pickle, hashlib
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
LON0, LAT0 = 80.2825, 13.05
MLON, MLAT = 108446.0, 110620.0
TILE = 1000
BUILD_RADIUS = 15200.0
TILE_RADIUS = 16000.0
# global terrain grid: tiles -17..16, 32 cells of 31.25 m per tile
G0 = -17000.0
GSTEP = 31.25
GN = 34 * 32 + 1
if "CURL_CA_BUNDLE" not in os.environ and os.path.exists("/root/.ccr/ca-bundle.crt"):
    os.environ["CURL_CA_BUNDLE"] = "/root/.ccr/ca-bundle.crt"
GDAL_ENV = dict(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY="5", GDAL_HTTP_RETRY_DELAY="1",
                GDAL_HTTP_MULTIRANGE="YES", GDAL_HTTP_MERGE_CONSECUTIVE_RANGES="YES", VSI_CACHE="TRUE")

def parser(desc=""):
    p = argparse.ArgumentParser(description=desc)
    p.add_argument("--data", default=str(HERE / "cache" / "overture"), help="directory of Overture parquet extracts")
    p.add_argument("--work", default=str(HERE / "cache" / "work"), help="directory for intermediate files")
    p.add_argument("--out", default=str(ROOT / "public" / "data"), help="output directory")
    return p

def to_xz(lonlat):
    lonlat = np.asarray(lonlat, float)
    return np.column_stack([(lonlat[:, 0] - LON0) * MLON, -(lonlat[:, 1] - LAT0) * MLAT])

def to_lonlat(xz):
    xz = np.asarray(xz, float)
    return np.column_stack([xz[:, 0] / MLON + LON0, LAT0 - xz[:, 1] / MLAT])

def save(work, name, obj):
    os.makedirs(work, exist_ok=True)
    tmp = os.path.join(work, name + ".tmp")
    with open(tmp, "wb") as f:
        pickle.dump(obj, f, protocol=5)
    os.replace(tmp, os.path.join(work, name + ".pkl"))

def load(work, name):
    with open(os.path.join(work, name + ".pkl"), "rb") as f:
        return pickle.load(f)

def atomic_write(path, data: bytes):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "wb") as f:
        f.write(data)
    os.replace(tmp, path)

def hash01(a, salt=0):
    """Deterministic pseudo-random in [0,1) from integer array."""
    x = (np.asarray(a).astype(np.uint64) + np.uint64(salt * 0x9E3779B97F4A7C15 % (1 << 64)))
    x = (x ^ (x >> np.uint64(30))) * np.uint64(0xBF58476D1CE4E5B9)
    x = (x ^ (x >> np.uint64(27))) * np.uint64(0x94D049BB133111EB)
    x = x ^ (x >> np.uint64(31))
    return (x >> np.uint64(11)).astype(np.float64) / float(1 << 53)

def str_hash(s):
    return int.from_bytes(hashlib.blake2b(s.encode(), digest_size=8).digest(), "little")

def terrain_sample(grid, x, z):
    """Bilinear sample of the global terrain grid (metres)."""
    fx = np.clip((np.asarray(x) - G0) / GSTEP, 0, GN - 1.001)
    fz = np.clip((np.asarray(z) - G0) / GSTEP, 0, GN - 1.001)
    i, j = fx.astype(int), fz.astype(int)
    u, v = fx - i, fz - j
    return (grid[j, i] * (1 - u) * (1 - v) + grid[j, i + 1] * u * (1 - v)
            + grid[j + 1, i] * (1 - u) * v + grid[j + 1, i + 1] * u * v)
