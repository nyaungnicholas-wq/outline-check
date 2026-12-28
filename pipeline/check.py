"""Is the public outline data for a home good enough to simulate it?

The county draws each attached unit on its own. Microsoft draws the whole
building. So a unit is judged as part of its whole building, not alone.

python check.py              writes private/results.json
python check.py __selfcheck  tests the rules
"""
import json
import math
import sys
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

HERE = Path(__file__).parent / "private"
BOX = (-117.760, 33.980, -117.740, 33.996)  # sample area: west, south, east, north
MIN_AREA = 60       # m2, skip sheds
TOUCH_GAP = 0.6     # m, walls this close count as shared
TOUCH_LEN = 3.0     # m of shared wall needed to call two units attached
GOOD_OVERLAP = 0.5  # shared area / combined area needed to trust the outlines
MISSING_COVER = 0.1 # below this share covered, the home has no outline
JOINED_SIZE = 1.5   # Microsoft outline this many times bigger covers other buildings too
EDGE = 15           # m, skip homes cut off by the edge of the sample
PX = 4              # drawing pixels per metre

KX = 111320 * math.cos(math.radians((BOX[1] + BOX[3]) / 2))
KY = 110920
W, H = (BOX[2] - BOX[0]) * KX, (BOX[3] - BOX[1]) * KY


def project(ring):
    """Longitude/latitude to metres from the south-west corner."""
    pts = [((p[0] - BOX[0]) * KX, (p[1] - BOX[1]) * KY) for p in ring]
    return pts[:-1] if len(pts) > 1 and pts[0] == pts[-1] else pts


def outer_ring(feature):
    g = feature["geometry"]
    if g["type"] == "Polygon":
        return project(g["coordinates"][0])
    return project(max((p[0] for p in g["coordinates"]), key=len))


def area_center(ring):
    x0, y0 = ring[0]
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        x1, y1, x2, y2 = x1 - x0, y1 - y0, x2 - x0, y2 - y0
        k = x1 * y2 - x2 * y1
        a, cx, cy = a + k, cx + (x1 + x2) * k, cy + (y1 + y2) * k
    if abs(a) < 1e-9:
        return 0.0, ring[0]
    return abs(a) / 2, (x0 + cx / (3 * a), y0 + cy / (3 * a))


def bbox(rings):
    xs = [x for r in rings for x, _ in r]
    ys = [y for r in rings for _, y in r]
    return min(xs), min(ys), max(xs), max(ys)


def near(a, b, gap):
    return a[0] <= b[2] + gap and b[0] <= a[2] + gap and a[1] <= b[3] + gap and b[1] <= a[3] + gap


def touching(a, b):
    """True if the two outlines share a wall at least TOUCH_LEN long."""
    if not near(bbox([a]), bbox([b]), TOUCH_GAP):
        return False
    pts = []
    for p, q in zip(a, a[1:] + a[:1]):
        n = max(1, round(math.dist(p, q) / 0.5))
        t = (np.arange(n) + 0.5) / n
        pts.append(np.c_[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
    pts = np.vstack(pts)
    s = np.array(b)
    d = np.roll(s, -1, axis=0) - s
    rel = pts[:, None] - s[None]
    t = np.clip((rel * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
    gap = np.hypot(*np.moveaxis(rel - t[..., None] * d, 2, 0)).min(1)
    return (gap <= TOUCH_GAP).sum() * 0.5 >= TOUCH_LEN


def groups(rings):
    """Join units that share walls, directly or through a neighbour."""
    parent = list(range(len(rings)))

    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i

    boxes = [bbox([r]) for r in rings]
    order = sorted(range(len(rings)), key=lambda i: boxes[i][0])
    for n, i in enumerate(order):
        for j in order[n + 1:]:
            if boxes[j][0] > boxes[i][2] + TOUCH_GAP:
                break
            if near(boxes[i], boxes[j], TOUCH_GAP) and (touching(rings[i], rings[j]) or touching(rings[j], rings[i])):
                parent[root(i)] = root(j)
    out = {}
    for i in range(len(rings)):
        out.setdefault(root(i), []).append(i)
    return list(out.values())


def draw(rings, box):
    x0, y0, x1, y1 = box
    im = Image.new("1", (int((x1 - x0 + 2) * PX) + 1, int((y1 - y0 + 2) * PX) + 1))
    pen = ImageDraw.Draw(im)
    for r in rings:
        pen.polygon([((x - x0 + 1) * PX, (y - y0 + 1) * PX) for x, y in r], fill=1)
    return np.array(im)


def compare(group, ms):
    """Compare a whole building with the Microsoft outlines around it."""
    none = dict(cover=0.0, overlap=0.0, pieces=0, shift=None, size=0.0, kept=[])
    if not ms:
        return none
    box = bbox(group + ms)
    g = draw(group, box)
    size = g.sum()
    if not size:
        return none
    masks = [draw([r], box) for r in ms]
    keep = [i for i, m in enumerate(masks) if (m & g).sum() >= 0.2 * max(1, min(m.sum(), size))]
    kept = [masks[i] for i in keep]
    cover = (np.logical_or.reduce(masks) & g).sum() / size
    if not kept:
        return dict(none, cover=float(cover))
    u = np.logical_or.reduce(kept)
    centre = [np.argwhere(m).mean(0) for m in (g, u)]
    return dict(cover=float(cover), overlap=float((u & g).sum() / (u | g).sum()),
                pieces=len(kept), shift=float(math.dist(*centre) / PX), size=float(u.sum() / size), kept=[ms[i] for i in keep])


def judge(cmp, units, own_cover, neighbour=False):
    """neighbour: the same Microsoft outline also covers another county building."""
    if own_cover < MISSING_COVER:
        return "review", "missing"
    if cmp["overlap"] >= GOOD_OVERLAP:
        return "good", "attached" if units > 1 else "match"
    if cmp["size"] >= JOINED_SIZE and neighbour:
        return "review", "joined"
    if cmp["size"] >= JOINED_SIZE or cmp["size"] <= 1 / JOINED_SIZE:
        return "review", "size"
    return "review", "shifted"


def newest_scan(lon, lat, scans):
    hits = [s["published"] for s in scans
            if s["box"][0] <= lon <= s["box"][2] and s["box"][1] <= lat <= s["box"][3]]
    return max(hits, default=None)


def load(name):
    data = json.loads((HERE / name).read_text(encoding="utf-8"))
    if not data:
        raise SystemExit(f"{name} is empty")
    return data


def run():
    ms_raw, county_raw = load("outlines-sample.json")
    scans = load("scans.json")
    if not ms_raw or not county_raw:
        raise SystemExit("outlines-sample.json is missing one of its two sources")
    ms = [outer_ring(f) for f in ms_raw]
    msbox = [bbox([r]) for r in ms]
    rings = [r for r in map(outer_ring, county_raw) if area_center(r)[0] >= 20]
    info = [area_center(r) for r in rings]
    homes = []
    buildings = [(m, [rings[i] for i in m]) for m in groups(rings)]
    boxes = [bbox(b) for _, b in buildings]
    for n, (members, building) in enumerate(buildings):
        gb = bbox(building)
        around = [r for r, b in zip(ms, msbox) if near(gb, b, 0)]
        whole = compare(building, around)
        neighbour = False
        if whole["size"] >= JOINED_SIZE:
            kb = bbox(whole["kept"])
            neighbour = any(k != n and near(kb, boxes[k], 0) and compare(b, whole["kept"])["cover"] >= 0.5
                            for k, (_, b) in enumerate(buildings))
        mine = []
        for i in members:
            area, (x, y) = info[i]
            if area < MIN_AREA or not (EDGE < x < W - EDGE and EDGE < y < H - EDGE):
                continue
            own = whole if len(members) == 1 else compare([rings[i]], around)
            alone = max((compare([rings[i]], [r])["overlap"] for r in around), default=0.0)
            verdict, code = judge(whole, len(members), own["cover"], neighbour)
            shift = whole["shift"]
            homes.append(dict(
                id=len(homes), ring=[[round(a, 1), round(b, 1)] for a, b in rings[i]],
                c=[round(x, 1), round(y, 1)], area=round(area), units=len(members),
                size=round(whole["size"], 2),
                verdict=verdict, code=code, overlap=round(whole["overlap"], 2), cover=round(own["cover"], 2),
                shift=None if shift is None else round(shift, 1), alone=round(alone, 2),
                scan=newest_scan(BOX[0] + x / KX, BOX[1] + y / KY, scans), group=[]))
            mine.append(homes[-1])
        for h in mine:
            h["group"] = [o["id"] for o in mine if o is not h]
    return homes, ms


def selftest():
    def sq(x, y=0, w=10, h=10):
        return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]
    a, b, far = sq(0), sq(10), sq(22)
    assert touching(a, b) and not touching(b, far) and not touching(a, sq(10, 10))
    assert sorted(map(sorted, groups([a, b, far]))) == [[0, 1], [2]]
    big = sq(0, 0, 20)
    whole = compare([a, b], [big])
    assert whole["overlap"] > 0.95 and judge(whole, 2, 1.0) == ("good", "attached")
    assert 0.45 < compare([a], [big])["overlap"] < 0.56  # a naive check would nearly fail this
    assert judge(compare([a], []), 1, 0.0) == ("review", "missing")
    assert judge(compare([a], [sq(0.5)]), 1, 1.0) == ("good", "match")
    moved = compare([a], [sq(6)])
    assert judge(moved, 1, moved["cover"]) == ("review", "shifted") and 5.5 < moved["shift"] < 6.5
    wide = compare([a], [sq(0, 0, 25)])  # one outline drawn over two separate homes
    assert judge(wide, 1, wide["cover"], True) == ("review", "joined")
    assert judge(wide, 1, wide["cover"]) == ("review", "size")
    assert judge(compare([a], [sq(0, 0, 4)]), 1, 0.4) == ("review", "size")
    half = compare([b], [a])
    assert judge(compare([a, b], [a]), 2, half["cover"]) == ("review", "missing")
    assert abs(area_center(a)[0] - 100) < 1e-6 and area_center([(1, 1), (1, 1)]) == (0.0, (1, 1))
    s = [dict(published="2018-01-01", box=[0, 0, 2, 2]), dict(published="2023-01-01", box=[1, 1, 2, 2])]
    assert newest_scan(1.5, 1.5, s) == "2023-01-01" and newest_scan(.5, .5, s) == "2018-01-01" and newest_scan(9, 9, s) is None
    print("SELFCHECK OK")


if __name__ == "__main__":
    if "__selfcheck" in sys.argv:
        selftest()
    else:
        homes, ms = run()
        counts = Counter(h["code"] for h in homes)
        out = dict(box_m=[round(W, 1), round(H, 1)], counts=counts, homes=homes,
                   ms=[[[round(x, 1), round(y, 1)] for x, y in r] for r in ms])
        (HERE / "results.json").write_text(json.dumps(out, separators=(",", ":")), encoding="utf-8")
        print("WROTE", len(homes), "homes", dict(counts))
