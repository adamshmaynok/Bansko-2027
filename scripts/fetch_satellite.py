"""
Download satellite imagery for the ground around the circuit.

Source: Sentinel-2 cloudless 2016 by EOX IT Services GmbH (https://s2maps.eu),
licensed CC BY 4.0. Contains modified Copernicus Sentinel data 2016.
It is 10 m imagery, so it gives the real colours of the hills (pine forest,
olive groves, rooftops) rather than close-up detail; the game adds a fine
ground texture on top.

Run:  python3 scripts/fetch_satellite.py src/track/maalot.json public/sat
It writes the tiles to public/sat/ and records the tile grid in the track file.
"""
import json
import math
import os
import sys
import time
import urllib.request

LAT0, LON0 = 33.0175, 35.27  # same local origin as osm_to_track.py
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0
ZOOM = 16
URL = "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"


def latlon(x, z):
    return (LAT0 - z / KZ, LON0 + x / KX)


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def main(track_path, out_dir):
    data = json.load(open(track_path))
    t = data["terrain"]
    x0, z0 = t["x0"], t["z0"]
    x1, z1 = x0 + (t["nx"] - 1) * t["step"], z0 + (t["nz"] - 1) * t["step"]
    lat_n, lon_w = latlon(x0, z0)  # z0 is the north edge (smaller z = north)
    lat_s, lon_e = latlon(x1, z1)
    tx0, ty0 = tile_xy(lat_n, lon_w, ZOOM)
    tx1, ty1 = tile_xy(lat_s, lon_e, ZOOM)
    ix0, iy0, ix1, iy1 = int(tx0), int(ty0), int(tx1), int(ty1)
    os.makedirs(out_dir, exist_ok=True)
    count = 0
    for ty in range(iy0, iy1 + 1):
        for tx in range(ix0, ix1 + 1):
            path = os.path.join(out_dir, f"{ZOOM}_{tx}_{ty}.jpg")
            if not os.path.exists(path):
                req = urllib.request.Request(URL.format(z=ZOOM, x=tx, y=ty), headers={"User-Agent": "street-racer-prototype/0.1"})
                with urllib.request.urlopen(req, timeout=60) as r, open(path, "wb") as f:
                    f.write(r.read())
                time.sleep(0.2)
            count += 1
    data["satellite"] = {
        "zoom": ZOOM,
        "x0": ix0,
        "y0": iy0,
        "nx": ix1 - ix0 + 1,
        "ny": iy1 - iy0 + 1,
        "origin": [LAT0, LON0],
        "attribution": "Sentinel-2 cloudless 2016 by EOX (CC BY 4.0), contains modified Copernicus Sentinel data",
    }
    with open(track_path, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print(f"{count} tiles ({ix1 - ix0 + 1}×{iy1 - iy0 + 1}) at zoom {ZOOM} -> {out_dir}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
