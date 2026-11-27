# Elevation grid for the town from OpenTopoData (SRTM 30 m), 100 points per request, 1 request/s.
import json, math, sys, time, urllib.request, urllib.parse
D = sys.argv[1]
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = 33.005, 33.030, 35.245, 35.295
STEP = 60.0  # metres
KX = math.cos(math.radians(33.0175)) * 111320.0
KZ = 110540.0
nx = int((LON_MAX - LON_MIN) * KX / STEP) + 1
nz = int((LAT_MAX - LAT_MIN) * KZ / STEP) + 1
pts = []
for j in range(nz):
    for i in range(nx):
        pts.append((LAT_MAX - j * STEP / KZ, LON_MIN + i * STEP / KX))  # row 0 = north
print(nx, 'x', nz, '=', len(pts), 'points', flush=True)
heights = []
for k in range(0, len(pts), 100):
    chunk = pts[k:k + 100]
    q = '|'.join(f'{a:.6f},{b:.6f}' for a, b in chunk)
    url = 'https://api.opentopodata.org/v1/srtm30m?' + urllib.parse.urlencode({'locations': q})
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'street-racer-prototype/0.1'})
            data = json.load(urllib.request.urlopen(req, timeout=60))
            if data.get('status') != 'OK': raise RuntimeError(data)
            heights += [r['elevation'] for r in data['results']]
            break
        except Exception as e:
            print('retry', k, e, flush=True); time.sleep(3 * (attempt + 1))
    else:
        sys.exit('failed')
    time.sleep(1.1)
json.dump({'latMax': LAT_MAX, 'lonMin': LON_MIN, 'step': STEP, 'nx': nx, 'nz': nz, 'h': heights}, open(D + '/elevation.json', 'w'))
hs = [h for h in heights if h is not None]
print('done', len(hs), 'min', min(hs), 'max', max(hs))
