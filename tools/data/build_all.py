#!/usr/bin/env python3
"""Run the whole pipeline in order. Extra args (--data, --work, --out) are passed to every step."""
import subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
STEPS = ["fetch_overture", "build_vectors", "build_terrain", "build_imagery", "build_heights",
         "build_tiles", "build_map", "build_areas", "build_roadnames", "verify"]
for step in STEPS:
    print("==", step, flush=True)
    subprocess.run([sys.executable, str(HERE / f"{step}.py"), *sys.argv[1:]], check=True)
