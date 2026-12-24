#!/usr/bin/env python3
"""Download the Overture Maps extracts for greater Chennai into --data."""
import os, sys, time
from urllib.parse import urlparse
import pyarrow as pa, pyarrow.dataset as ds, pyarrow.compute as pc, pyarrow.parquet as pq, pyarrow.fs as fs
from common import parser

RELEASE = "2026-12-16.0"
W, S, E, N = 80.08, 12.86, 80.36, 13.24
LAYERS = [("buildings", "building"), ("transportation", "segment"), ("base", "water"), ("base", "land_use"),
          ("base", "land"), ("base", "infrastructure"), ("places", "place"), ("divisions", "division")]

def main():
    a = parser(__doc__).parse_args()
    os.makedirs(a.data, exist_ok=True)
    kw = {}
    if os.environ.get("HTTPS_PROXY"):
        p = urlparse(os.environ["HTTPS_PROXY"])
        po = {"scheme": p.scheme, "host": p.hostname, "port": p.port}
        if p.username:
            po.update(username=p.username, password=p.password or "")
        kw["proxy_options"] = po
    if os.environ.get("CURL_CA_BUNDLE"):
        kw["tls_ca_file_path"] = os.environ["CURL_CA_BUNDLE"]
    s3 = fs.S3FileSystem(anonymous=True, region="us-west-2", **kw)
    pa.set_io_thread_count(64)
    flt = ((pc.field("bbox", "xmin") < E) & (pc.field("bbox", "xmax") > W)
           & (pc.field("bbox", "ymin") < N) & (pc.field("bbox", "ymax") > S))
    for theme, typ in LAYERS:
        out = os.path.join(a.data, f"{typ}.parquet")
        if os.path.exists(out):
            print(typ, "cached"); continue
        t = time.time()
        d = ds.dataset(f"overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={typ}/", filesystem=s3, format="parquet")
        tb = d.to_table(filter=flt)
        pq.write_table(tb, out)
        print(typ, tb.num_rows, round(time.time() - t), "s", flush=True)

if __name__ == "__main__":
    main()
