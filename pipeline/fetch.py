"""Download every public source into pipeline/private/. Free, no keys. Safe to rerun.

The county and Microsoft outlines (private/outlines-sample.json) hold county
parcel numbers, so that folder is never published.
"""
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from check import BOX, KX, KY

OUT = Path(__file__).parent / "private"
AGENT = {"User-Agent": "outline-check/2.0"}
LIDAR = "USGS_LPC_CA_SoCal_Wildfires_B1_2018_LAS_2019"
S3 = f"https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{LIDAR}/"
NAIP = {2018: ["ca_m_3311702_ne_11_060_20180821_20190209", "ca_m_3311703_nw_11_060_20180821_20190209"],
        2024: ["ca_m_3311702_ne_11_060_20240506", "ca_m_3311703_nw_11_060_20240506"]}
REGION = "-117.83,33.92,-117.66,34.06"  # wider area for fire history
LAYERS = {
    "fhsz": ("https://services1.arcgis.com/jUJYIo9tSA7EHvfZ/arcgis/rest/services/FHSALRA25_v1_All/FeatureServer/0", REGION),
    "fires": ("https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/InterAgencyFirePerimeterHistory_All_Years_View/FeatureServer/0", REGION),
}
R = 6378137


def get(url, tries=4):
    for n in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=AGENT), timeout=40).read()
        except Exception:
            if n == tries - 1:
                raise
            time.sleep(1 + n)


def merc(lon, lat):
    return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def lidar():
    folder = OUT / "laz"
    folder.mkdir(exist_ok=True)
    ept = json.loads(get(S3 + "ept.json"))
    b = ept["bounds"]
    size = b[3] - b[0]
    x0, y0 = merc(BOX[0] - .0005, BOX[1] - .0005)
    x1, y1 = merc(BOX[2] + .0005, BOX[3] + .0005)

    def inside(key):
        d, x, y, _ = map(int, key.split("-"))
        s = size / 2 ** d
        return b[0] + x * s < x1 and b[0] + (x + 1) * s > x0 and b[1] + y * s < y1 and b[1] + (y + 1) * s > y0

    nodes, todo = {}, ["0-0-0-0"]
    with ThreadPoolExecutor(24) as pool:
        while todo:
            pages = pool.map(lambda k: json.loads(get(f"{S3}ept-hierarchy/{k}.json")), todo)
            found = {k: c for page in pages for k, c in page.items() if inside(k)}
            nodes.update({k: c for k, c in found.items() if c != -1})
            todo = [k for k, c in found.items() if c == -1 and k not in nodes]

        def one(key):
            path = folder / f"{key}.laz"
            if not path.exists():
                path.write_bytes(get(f"{S3}ept-data/{key}.laz"))

        list(pool.map(one, [k for k, c in nodes.items() if c > 0]))
    return f"{len(nodes)} scan tiles"


def layer(name):
    url, box = LAYERS[name]
    out = []
    while True:
        q = dict(where="1=1", geometry=box, geometryType="esriGeometryEnvelope", inSR=4326, outSR=4326,
                 spatialRel="esriSpatialRelIntersects", outFields="*", resultOffset=len(out), resultRecordCount=1000, f="json")
        page = json.loads(get(f"{url}/query?{urllib.parse.urlencode(q)}"))
        if "features" not in page:
            raise RuntimeError(f"{name}: {str(page)[:200]}")
        out += page["features"]
        if not page["features"] or not page.get("exceededTransferLimit"):
            break
    (OUT / f"{name}.json").write_text(json.dumps(out))
    return f"{name}: {len(out)}"


def naip(year):
    """Four-band public aerial photos, resampled to a 0.5 m grid in the checker's own metres."""
    import numpy as np
    import rasterio
    from rasterio.warp import transform
    from rasterio.windows import from_bounds
    import grid
    path = OUT / f"naip{year}.npy"
    if path.exists():
        return f"naip {year} kept"
    token = json.loads(get("https://planetarycomputer.microsoft.com/api/sas/v1/token/naip"))["token"]
    lon, lat = grid.lonlat()
    lon, lat = lon + grid.DATUM[0] / KX, lat + grid.DATUM[1] / KY
    out = np.zeros((4, *grid.SHAPE), "u1")
    for item in NAIP[year]:
        meta = json.loads(get(f"https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip/items/{item}"))
        with rasterio.open(meta["assets"]["image"]["href"] + "?" + token) as src:
            xs, ys = transform("EPSG:6318", src.crs, lon.ravel(), lat.ravel())
            xs, ys = np.array(xs), np.array(ys)
            l, b, r, t = src.bounds
            ok = (xs > l) & (xs < r) & (ys > b) & (ys < t)
            win = from_bounds(xs[ok].min() - 2, ys[ok].min() - 2, xs[ok].max() + 2, ys[ok].max() + 2, src.transform)
            win = win.round_offsets().round_lengths().intersection(rasterio.windows.Window(0, 0, src.width, src.height))
            data = src.read(window=win)
            inv = ~src.window_transform(win)
            col, row = inv * (xs[ok], ys[ok])
            col, row = np.clip(col.astype(int), 0, data.shape[2] - 1), np.clip(row.astype(int), 0, data.shape[1] - 1)
            pix = data[:, row, col]
            flat = out.reshape(4, -1)
            idx = np.flatnonzero(ok)[pix.any(0)]
            flat[:, idx] = pix[:, pix.any(0)]
    np.save(path, out)
    return f"naip {year}: {100 * out.any(0).mean():.1f}% filled"


def stations():
    data = json.loads(get("https://api.weather.gov/gridpoints/SGX/44,73/stations"))
    out = [dict(id=f["properties"]["stationIdentifier"], name=f["properties"]["name"], at=f["geometry"]["coordinates"])
           for f in data["features"]]
    (OUT / "stations.json").write_text(json.dumps(out))
    return f"stations: {len(out)}"


def county_photo():
    """The picture must be square in degrees or the server widens it.
    One low-detail export of the county's 2026 photo, only to look for blank areas."""
    q = dict(bbox=",".join(map(str, BOX)), bboxSR=4326, imageSR=4326, size="1846,1477", format="png", f="image", noData=0)
    raw = get("https://maps.sbcounty.gov/img/rest/services/y2026_IS/ImageServer/exportImage?" + urllib.parse.urlencode(q))
    (OUT / "county2026.png").write_bytes(raw)
    return f"county photo: {len(raw) // 1000} kB"


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    jobs = dict(lidar=lidar, fhsz=lambda: layer("fhsz"), fires=lambda: layer("fires"), naip2018=lambda: naip(2018),
                naip2024=lambda: naip(2024), stations=stations, photo=county_photo)
    wanted = sys.argv[1:] or list(jobs)
    failed = 0
    with ThreadPoolExecutor(len(wanted)) as pool:
        for name, job in {n: pool.submit(jobs[n]) for n in wanted}.items():
            try:
                print("OK  ", job.result(), flush=True)
            except Exception as e:
                failed += 1
                print("FAIL", name, repr(e)[:300], flush=True)
    sys.exit(bool(failed))
