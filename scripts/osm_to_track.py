"""
Build the Ma'alot-Tarshiha track file from real map and elevation data.

Inputs
  map.osm             OpenStreetMap extract of the town (one request to the OSM API):
                        curl -A "street-racer-prototype" -o map.osm \
                          "https://api.openstreetmap.org/api/0.6/map?bbox=35.245,33.005,35.295,33.030"
  elevation.json      SRTM 30 m heights on a 60 m grid, from scripts/fetch_elevation.py
  maalot_route.json   the circuit as a list of OSM node IDs (Shlomo Sarira › Sderot 43
                      HaMaapilim › Sderot Jerusalem › Marva › Sderot HaNasi Ben Zvi)

Run
  python3 scripts/osm_to_track.py map.osm elevation.json scripts/maalot_route.json src/track/maalot.json

What it does
  1. Follows the route's street nodes, then smooths the junction corners
     into a drivable racing line (8 m control points).
  2. Puts the start line in the middle of the straightest 160 m.
  3. Samples real elevation along the line and smooths it over ~50 m, so the
     road climbs and dips like the real streets without the DEM's noise.
  4. Exports a local terrain grid (30 m) for the hills around the circuit,
     plus real building footprints and the surrounding street network.

Map data © OpenStreetMap contributors (ODbL 1.0). Elevation: SRTM via OpenTopoData.
"""
import json
import math
import sys
import xml.etree.ElementTree as ET

LAT0, LON0 = 33.0175, 35.27  # local origin
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0


def xz(lat, lon):
    """Equirectangular projection to metres: x = east, z = south (in three.js, −Z is north)."""
    return ((lon - LON0) * KX, -(lat - LAT0) * KZ)


def latlon(x, z):
    return (LAT0 - z / KZ, LON0 + x / KX)


def resample(pts, step, closed=True):
    out = [pts[0]]
    acc = 0.0
    seq = pts + [pts[0]] if closed else pts
    for i in range(1, len(seq)):
        a, b = seq[i - 1], seq[i]
        d = math.dist(a, b)
        while acc + d >= step and d > 0:
            t = (step - acc) / d
            a = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
            out.append(a)
            d = math.dist(a, b)
            acc = 0.0
        acc += d
    if closed and math.dist(out[-1], out[0]) < step * 0.5:
        out.pop()
    return out


def smooth(pts, k, passes):
    """Closed-loop moving average (works for points or plain numbers)."""
    n = len(pts)
    scalar = not isinstance(pts[0], (tuple, list))
    for _ in range(passes):
        if scalar:
            pts = [sum(pts[(i + j) % n] for j in range(-k, k + 1)) / (2 * k + 1) for i in range(n)]
        else:
            pts = [
                (
                    sum(pts[(i + j) % n][0] for j in range(-k, k + 1)) / (2 * k + 1),
                    sum(pts[(i + j) % n][1] for j in range(-k, k + 1)) / (2 * k + 1),
                )
                for i in range(n)
            ]
    return pts


MIN_RADIUS = 34.0  # m between control points; the smooth in-game curve comes out ~1.5× tighter, and barriers sit 9.4 m out


def radii(line):
    """Corner radius at each point, from the heading change between its two segments."""
    n = len(line)
    out = []
    for i in range(n):
        p0, p1, p2 = line[i - 1], line[i], line[(i + 1) % n]
        h1 = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
        h2 = math.atan2(p2[1] - p1[1], p2[0] - p1[0])
        dh = abs((h2 - h1 + math.pi) % (2 * math.pi) - math.pi)
        arc = (math.dist(p0, p1) + math.dist(p1, p2)) / 2
        out.append(arc / dh if dh > 1e-6 else 1e9)
    return out


def min_radius(line):
    r = radii(line)
    return min(r), [i for i, x in enumerate(r) if x < MIN_RADIUS]


def smooth_local(line, idx, reach=4):
    """One averaging pass applied only around the tight points."""
    n = len(line)
    near = set()
    for i in idx:
        for j in range(-reach * 2, reach * 2 + 1):
            near.add((i + j) % n)
    out = list(line)
    for i in near:
        out[i] = (
            sum(line[(i + j) % n][0] for j in range(-reach, reach + 1)) / (2 * reach + 1),
            sum(line[(i + j) % n][1] for j in range(-reach, reach + 1)) / (2 * reach + 1),
        )
    return out


class Elevation:
    """Bilinear lookup in the SRTM grid (row 0 = north edge)."""

    def __init__(self, path):
        e = json.load(open(path))
        self.lat_max, self.lon_min, self.step = e["latMax"], e["lonMin"], e["step"]
        self.nx, self.nz, self.h = e["nx"], e["nz"], e["h"]

    def at(self, x, z):
        lat, lon = latlon(x, z)
        fi = (lon - self.lon_min) * KX / self.step
        fj = (self.lat_max - lat) * KZ / self.step
        i = min(max(int(fi), 0), self.nx - 2)
        j = min(max(int(fj), 0), self.nz - 2)
        u = min(max(fi - i, 0.0), 1.0)
        v = min(max(fj - j, 0.0), 1.0)
        H = lambda a, b: self.h[b * self.nx + a]
        top = H(i, j) * (1 - u) + H(i + 1, j) * u
        bottom = H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u
        return top * (1 - v) + bottom * v


def main(osm_path, elev_path, route_path, out_path):
    route = json.load(open(route_path))
    root = ET.parse(osm_path).getroot()
    nodes = {n.get("id"): xz(float(n.get("lat")), float(n.get("lon"))) for n in root.iter("node")}
    elev = Elevation(elev_path)

    # 1. Racing line along the real streets.
    raw = [nodes[str(r)] for r in route["nodes"]]
    line = resample(raw, 4.0)
    line = smooth(line, 4, 3)  # ~±16 m window, three passes: rounds junction corners
    line = resample(line, 8.0)
    # Keep smoothing only where a corner is still too tight to drive between barriers.
    for _ in range(60):
        r_min, tight = min_radius(line)
        if r_min >= MIN_RADIUS:
            break
        line = smooth_local(line, tight)
    line = resample(line, 8.0)
    n = len(line)

    # 2. Start line in the middle of the straightest 160 m.
    def heading(i):
        a, b = line[i % n], line[(i + 1) % n]
        return math.atan2(b[1] - a[1], b[0] - a[0])

    win = 20
    best, best_i = 1e9, 0
    for i in range(n):
        turn = sum(abs((heading(i + j + 1) - heading(i + j) + math.pi) % (2 * math.pi) - math.pi) for j in range(win))
        if turn < best:
            best, best_i = turn, i
    start = (best_i + win // 2) % n
    line = line[start:] + line[:start]

    # 3. Real heights along the road, smoothed over ~50 m.
    heights = smooth([elev.at(x, z) for x, z in line], 3, 3)
    datum = min(heights)
    heights = [h - datum for h in heights]

    # 4. Terrain grid around the circuit, in the same datum.
    xs = [p[0] for p in line]
    zs = [p[1] for p in line]
    margin, step = 450.0, 30.0
    tx0, tz0 = min(xs) - margin, min(zs) - margin
    tnx = int((max(xs) + margin - tx0) / step) + 1
    tnz = int((max(zs) + margin - tz0) / step) + 1
    terrain = [round(elev.at(tx0 + i * step, tz0 + j * step) - datum, 1) for j in range(tnz) for i in range(tnx)]

    # 5. Scenery near the route: buildings (never on the circuit) and streets.
    ways = []
    for w in root.iter("way"):
        tags = {t.get("k"): t.get("v") for t in w.iter("tag")}
        refs = [nd.get("ref") for nd in w.iter("nd")]
        if any(r not in nodes for r in refs):
            continue
        ways.append((tags, refs, [nodes[r] for r in refs]))
    lone_trees = []
    for nd in root.iter("node"):
        if any(t.get("k") == "natural" and t.get("v") == "tree" for t in nd.iter("tag")):
            lone_trees.append(nodes[nd.get("id")])

    probe = line[::2]

    def dist_to_line(p):
        return min(math.dist(p, q) for q in probe)

    clear = 11.5  # barrier offset (9.4 m) plus a pavement
    buildings, streets, greens = [], [], []
    GREEN = {
        "landuse": {"forest", "grass", "meadow", "orchard", "vineyard", "recreation_ground", "village_green", "cemetery"},
        "natural": {"wood", "scrub", "grassland", "heath"},
        "leisure": {"park", "garden"},
    }
    skip = {"footway", "path", "steps", "cycleway", "track", "service", "pedestrian", "construction", "proposed", "bridleway"}
    for tags, refs, pts in ways:
        if "highway" in tags and tags["highway"] not in skip:
            if min(dist_to_line(p) for p in pts[:: max(1, len(pts) // 6)] + [pts[-1]]) < margin:
                streets.append([[round(x, 1), round(z, 1)] for x, z in pts])
        elif refs[0] == refs[-1] and len(refs) >= 4 and any(tags.get(k) in v for k, v in GREEN.items()):
            ring = pts[:-1]
            if min(dist_to_line(p) for p in ring[:: max(1, len(ring) // 12)]) < margin:
                kind = "forest" if tags.get("landuse") == "forest" or tags.get("natural") == "wood" else "orchard" if tags.get("landuse") in ("orchard", "vineyard") else "park"
                greens.append({"k": kind, "p": [[round(x, 1), round(z, 1)] for x, z in ring]})
        if "building" in tags and refs[0] == refs[-1] and len(refs) >= 4:
            ring = pts[:-1]
            cx = sum(p[0] for p in ring) / len(ring)
            cz = sum(p[1] for p in ring) / len(ring)
            if dist_to_line((cx, cz)) > 320 or min(dist_to_line(p) for p in ring) < clear:
                continue
            h = None
            try:
                if "height" in tags:
                    h = float(tags["height"].split()[0])
                elif "building:levels" in tags:
                    h = float(tags["building:levels"]) * 3.2 + 0.6
            except ValueError:
                h = None
            buildings.append({"p": [[round(x, 1), round(z, 1)] for x, z in ring], "h": round(h, 1) if h else None})

    # Street names along the route, for street signs: name each raw route segment
    # by the OSM way that contains it, then find where the name changes along the line.
    seg_name = {}
    for tags, refs, _ in ways:
        if "highway" not in tags:
            continue
        names = (tags.get("name:he") or tags.get("name") or "", tags.get("name:en") or "", tags.get("name:ar") or "")
        for a, b in zip(refs, refs[1:]):
            seg_name[(a, b)] = seg_name[(b, a)] = names
    rn = [str(r) for r in route["nodes"]]
    raw_names = [seg_name.get((rn[i], rn[(i + 1) % len(rn)]), ("", "", "")) for i in range(len(rn))]
    raw_pts = [nodes[r] for r in rn]
    line_names = []
    for p in line:
        k = min(range(len(raw_pts)), key=lambda i: math.dist(p, raw_pts[i]))
        line_names.append(raw_names[k])
    signs = []
    for i in range(len(line)):
        if line_names[i] != line_names[i - 1] and line_names[i][0]:
            # Only keep a change if the new name holds for at least 60 m.
            if all(line_names[(i + j) % len(line)] == line_names[i] for j in range(8)):
                signs.append({"i": i, "he": line_names[i][0], "en": line_names[i][1], "ar": line_names[i][2]})

    trees = [[round(x, 1), round(z, 1)] for x, z in lone_trees if clear + 1 < dist_to_line((x, z)) < margin]

    out = {
        "name": route["name"],
        "streetNames": route.get("streets", []),
        "attribution": "Map data © OpenStreetMap contributors (ODbL) · Elevation: SRTM",
        "datum": round(datum, 1),
        "points": [[round(x, 2), round(z, 2)] for x, z in line],
        "heights": [round(h, 2) for h in heights],
        "terrain": {"x0": round(tx0, 1), "z0": round(tz0, 1), "step": step, "nx": tnx, "nz": tnz, "h": terrain},
        "buildings": buildings,
        "streets": streets,
        "greens": greens,
        "trees": trees,
        "signs": signs,
    }
    with open(out_path, "w") as f:
        json.dump(out, f, separators=(",", ":"))
    length = sum(math.dist(line[i], line[(i + 1) % n]) for i in range(n))
    grades = [abs(heights[(i + 1) % n] - heights[i]) / math.dist(line[i], line[(i + 1) % n]) * 100 for i in range(n)]
    print(
        f"{route['name']}: {length:.0f} m, {n} points, min radius {min_radius(line)[0]:.0f} m, climb {max(heights):.0f} m "
        f"(road {datum:.0f}–{datum + max(heights):.0f} m above sea level), max grade {max(grades):.1f} %, "
        f"{len(buildings)} buildings, {len(streets)} streets, {len(greens)} green areas, {len(trees)} trees, {len(signs)} street signs, terrain {tnx}×{tnz} -> {out_path}"
    )


if __name__ == "__main__":
    main(*sys.argv[1:5])
