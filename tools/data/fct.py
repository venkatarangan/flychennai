"""FCT1 tile container (see docs/DESIGN.md)."""
import gzip, struct
import numpy as np

MAGIC = 0x31544346
DTYPES = {1: np.dtype("u1"), 2: np.dtype("i1"), 3: np.dtype("<u2"), 4: np.dtype("<i2"), 5: np.dtype("<u4"), 6: np.dtype("<f4")}
SECTIONS = {1: ("terrain", 4), 10: ("bRing", 1), 11: ("bHeight", 3), 12: ("bBase", 4), 13: ("bKind", 1), 14: ("bPts", 4),
            20: ("rClass", 1), 21: ("rWidth", 1), 22: ("rFlags", 1), 23: ("rCount", 3), 24: ("rPts", 4),
            30: ("aType", 1), 31: ("aRings", 1), 32: ("aRingLen", 3), 33: ("aPts", 4), 40: ("tPos", 3), 41: ("tInfo", 1),
            50: ("dKind", 1), 51: ("dWidth", 1), 52: ("dCount", 3), 53: ("dPts", 4)}
IDS = {v[0]: k for k, v in SECTIONS.items()}

def encode(arrays: dict) -> bytes:
    ids = sorted(SECTIONS)
    head = 8 + 12 * len(ids)
    off = (head + 3) & ~3
    table, body = [], []
    for i in ids:
        name, dt = SECTIONS[i]
        arr = np.asarray(arrays.get(name, []), DTYPES[dt]).ravel()
        raw = arr.tobytes()
        table.append(struct.pack("<HHII", i, dt, arr.size, off))
        pad = (-len(raw)) % 4
        body.append(raw + b"\0" * pad)
        off += len(raw) + pad
    buf = struct.pack("<II", MAGIC, len(ids)) + b"".join(table)
    buf += b"\0" * (((head + 3) & ~3) - len(buf)) + b"".join(body)
    return gzip.compress(buf, 9, mtime=0)

def decode(data: bytes) -> dict:
    if data[:2] == b"\x1f\x8b":
        data = gzip.decompress(data)
    magic, n = struct.unpack_from("<II", data, 0)
    assert magic == MAGIC, "bad magic"
    out = {}
    for k in range(n):
        i, dt, count, off = struct.unpack_from("<HHII", data, 8 + 12 * k)
        name, want = SECTIONS[i]
        assert dt == want, f"{name} dtype {dt}"
        assert off % 4 == 0 and off + count * DTYPES[dt].itemsize <= len(data), f"{name} out of bounds"
        out[name] = np.frombuffer(data, DTYPES[dt], count, off)
    return out
