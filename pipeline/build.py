"""Measure every home from public data and write the files the website reads.

Order: check.py decides the outline result (unchanged from version 1). This file then adds
independent measurements next to that result. It never changes a result.
"""
import json
import math
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

import check as K
import grid as G

SRC = K.HERE
SITE = Path(__file__).parent.parent / "site" / "data"
FT = 0.3048
TALL = 2.0          # m above ground: taller than cars and most fences
GREEN = 0.10        # NDVI (infrared greenness) at or above this counts as living plants
ZONES = [("z0", 0, 1.524), ("z1", 1.524, 9.144), ("z2", 9.144, 30.48)]  # 0-5, 5-30, 30-100 ft
FIT_GAP = 0.10      # one outline must fit the scanned roof this much better to win
CELL_M = 100        # point cloud files cover 100 m squares


# ---------- scan ----------
def read_laz(path):
    import laspy
    las = laspy.read(path)
    lon = np.degrees(np.asarray(las.x) / 6378137)
    lat = np.degrees(2 * np.arctan(np.exp(np.asarray(las.y) / 6378137)) - math.pi / 2)
    x, y = (lon - K.BOX[0]) * K.KX - G.DATUM[0], (lat - K.BOX[1]) * K.KY - G.DATUM[1]
    cls = np.asarray(las.classification)
    ok = (x > -G.PAD) & (x < K.W + G.PAD - 1) & (y > -G.PAD) & (y < K.H + G.PAD - 1) & np.isin(cls, (1, 2))
    return np.c_[x, y, np.asarray(las.z)][ok].astype("f4"), cls[ok].astype("u1")


def load_scan():
    saved = SRC / "scan.npz"
    if saved.exists():
        z = np.load(saved)
        return z["pts"], z["cls"]
    with ProcessPoolExecutor(12) as pool:
        parts = list(pool.map(read_laz, sorted((SRC / "laz").glob("*.laz")), chunksize=8))
    pts, cls = np.concatenate([p[0] for p in parts]), np.concatenate([p[1] for p in parts])
    np.savez(saved, pts=pts, cls=cls)   # delete this file if the datum shift or source changes
    return pts, cls


def ground_grid(pts, cls):
    """1 m ground height: mean of ground points, gaps filled from the nearest measured cell."""
    n = (G.SHAPE[0] // 2, G.SHAPE[1] // 2)
    g = pts[cls == 2]
    i = np.ravel_multi_index((((g[:, 1] + G.PAD)).astype(int).clip(0, n[0] - 1), ((g[:, 0] + G.PAD)).astype(int).clip(0, n[1] - 1)), n)
    cnt = np.bincount(i, minlength=n[0] * n[1]).reshape(n)
    z = np.bincount(i, g[:, 2], n[0] * n[1]).reshape(n) / np.maximum(cnt, 1)
    near = nd.distance_transform_edt(cnt == 0, return_distances=False, return_indices=True)
    return nd.gaussian_filter(z[tuple(near)], 1)


def ground_at(ground, x, y):
    return nd.map_coordinates(ground, [np.asarray(y) + G.PAD - .5, np.asarray(x) + G.PAD - .5], order=1, mode="nearest")


def ndvi(year):
    b = np.load(SRC / f"naip{year}.npy").astype("f4")
    return (b[3] - b[0]) / np.maximum(b[3] + b[0], 1), b.any(0)


# ---------- outlines on the grid ----------
def window(rings, pad):
    x0, y0, x1, y1 = K.bbox(rings)
    (r0, c0), (r1, c1) = G.rc(x0 - pad, y0 - pad), G.rc(x1 + pad, y1 + pad)
    return slice(max(0, int(r0)), min(G.SHAPE[0], int(r1) + 1)), slice(max(0, int(c0)), min(G.SHAPE[1], int(c1) + 1))


def mask(rings, win):
    im = Image.new("1", (win[1].stop - win[1].start, win[0].stop - win[0].start))
    pen = ImageDraw.Draw(im)
    for ring in rings:
        pen.polygon([((x + G.PAD) / G.CELL - win[1].start - .5, (y + G.PAD) / G.CELL - win[0].start - .5) for x, y in ring], fill=1)
    return np.array(im)


def fit(outline, roof, scope):
    r = roof & scope
    both = (outline | r).sum()
    return float((outline & r).sum() / both) if both else 0.0


def gap_between(a, b):
    """Shortest distance between two outlines, in metres."""
    def one(p, q):
        p, s = np.array(p), np.array(q)
        d = np.roll(s, -1, 0) - s
        rel = p[:, None] - s[None]
        t = np.clip((rel * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
        return np.hypot(*np.moveaxis(rel - t[..., None] * d, 2, 0)).min()
    return float(min(one(a, b), one(b, a)))


def shared_walls(a, b):
    """The pieces of a's edges that run along b, as line segments."""
    out, s = [], np.array(b)
    d = np.roll(s, -1, 0) - s
    for p, q in zip(a, a[1:] + a[:1]):
        n = max(1, round(math.dist(p, q) / .5))
        t = (np.arange(n) + .5) / n
        pts = np.c_[p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
        rel = pts[:, None] - s[None]
        u = np.clip((rel * d).sum(2) / np.maximum((d * d).sum(1), 1e-12), 0, 1)
        on = np.hypot(*np.moveaxis(rel - u[..., None] * d, 2, 0)).min(1) <= K.TOUCH_GAP
        runs = np.flatnonzero(np.diff(np.r_[0, on.astype(int), 0]))
        out += [[*pts[i], *pts[j - 1]] for i, j in zip(runs[::2], runs[1::2]) if j - i >= 2]
    return out


def in_rings(x, y, rings):
    inside = False
    for ring in rings:
        for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                inside = not inside
    return inside


# ---------- measuring one building ----------
def roof_facts(xy, h, foot, win, leafy):
    """Heights and slope from scan points inside one outline. h is height above the building's ground."""
    r, c = G.rc(xy[:, 0], xy[:, 1])
    core = nd.binary_erosion(foot, iterations=1)
    rr, cc = r.astype(int) - win[0].start, c.astype(int) - win[1].start
    ok = (rr >= 0) & (cc >= 0) & (rr < foot.shape[0]) & (cc < foot.shape[1])
    ok[ok] = core[rr[ok], cc[ok]]
    area = core.sum() * G.CELL ** 2
    if (ok & ~leafy & (h >= TALL)).sum() >= 40:
        ok &= ~leafy | (h < TALL)   # branches above the roof are not the roof
    pts, hh = xy[ok], h[ok]
    up = hh >= TALL
    out = dict(density=round(len(hh) / area, 1) if area else 0, onroof=round(float(up.mean()), 2) if len(hh) else 0)
    if up.sum() < 40 or up.mean() < .3:
        return out
    pts, hh = pts[up], hh[up]
    out.update(eave=round(float(np.percentile(hh, 10)), 1), typical=round(float(np.median(hh)), 1), top=round(float(np.percentile(hh, 98)), 1))
    # Fit a small plane in each 2 m patch; keep patches flat enough to be one roof face.
    key = np.floor(pts / 2).astype(int)
    patches = defaultdict(list)
    for n, k in enumerate(map(tuple, key)):
        patches[k].append(n)
    slopes, faces = [], []
    for idx in patches.values():
        if len(idx) < 8:
            continue
        p = pts[idx] - pts[idx].mean(0)
        coef, *_ = np.linalg.lstsq(np.c_[p, np.ones(len(p))], hh[idx], rcond=None)
        if np.abs(hh[idx] - np.c_[p, np.ones(len(p))] @ coef).std() < .08:
            slopes.append(math.degrees(math.atan(math.hypot(coef[0], coef[1]))))
            faces.append(math.degrees(math.atan2(-coef[0], -coef[1])) % 360)
    if len(slopes) >= 5:
        s = np.array(slopes)
        out.update(slope=round(float(np.median(s)), 1), flat=round(float((s < 5).mean()), 2), patches=len(s))
        f = Counter(int((a + 45) // 90) % 4 for a, v in zip(faces, s) if v >= 5)
        out["faces"] = [round(f[i] / max(1, sum(f.values())), 2) for i in range(4)]  # N E S W
    return out


def roof_surface(p, base, foot, win, facts, county_height):
    """Roof heights for the 3D view: 0.5 m cells, decimetres above the building's ground."""
    if "top" not in facts:
        return None
    h = p[:, 2] - base
    # Skip points well below the roof edge (walls, ground) and above the ridge (trees, poles).
    ok = (h >= max(1.8, .7 * facts["eave"])) & (h <= min(facts["top"] + .4, max(county_height + 1, facts["typical"] + 1)))
    r, c = (a.astype(int) for a in G.rc(p[:, 0], p[:, 1]))
    ok &= (r >= win[0].start) & (r < win[0].stop) & (c >= win[1].start) & (c < win[1].stop)
    surf = np.zeros(foot.shape, "f4")
    np.maximum.at(surf, (r[ok] - win[0].start, c[ok] - win[1].start), h[ok])
    inner = nd.binary_erosion(foot, iterations=1)
    known = (surf > 0) & (inner if (surf[inner] > 0).sum() > 20 else foot)
    if known.sum() < 20:
        return None
    nearest = nd.distance_transform_edt(~known, return_distances=False, return_indices=True)
    surf = nd.gaussian_filter(nd.median_filter(surf[tuple(nearest)], 5), .8)
    return np.where(foot, np.clip(surf * 10, 1, 255), 0).astype("u1").tobytes()


def main():
    homes, ms = K.run()
    v1 = json.loads((SRC / "results.json").read_text())
    assert [(h["ring"], h["code"]) for h in homes] == [(h["ring"], h["code"]) for h in v1["homes"]], "results differ from version 1"
    _, county = K.load("outlines-sample.json")
    feats = [f for f in county if K.area_center(K.outer_ring(f))[0] >= 20]
    rings = [K.outer_ring(f) for f in feats]
    height_ft = [f["properties"]["Height"] for f in feats]
    groups = K.groups(rings)
    of = {i: n for n, g in enumerate(groups) for i in g}
    msbox = [K.bbox([r]) for r in ms]
    msid = {id(r): n for n, r in enumerate(ms)}
    byring = {json.dumps(h["ring"]): h["id"] for h in homes}
    listed = {i: byring.get(json.dumps([[round(a, 1), round(b, 1)] for a, b in rings[i]])) for i in range(len(rings))}
    assert sum(v is not None for v in listed.values()) == len(homes) == 1851

    pts, cls = load_scan()
    ground = ground_grid(pts, cls)
    hag = pts[:, 2] - ground_at(ground, pts[:, 0], pts[:, 1])
    v18, _ = ndvi(2018)
    v24, has24 = ndvi(2024)
    r, c = (a.astype(int) for a in G.rc(pts[:, 0], pts[:, 1]))
    top = np.zeros(G.SHAPE, "f4")
    np.maximum.at(top, (r, c), np.where(hag < 60, hag, 0))
    seen = np.zeros(G.SHAPE, bool)
    seen[r, c] = True
    top = np.where(seen, top, nd.maximum_filter(top, 3))
    # Plants show up green in the infrared photo taken three weeks after the scan.
    tree = nd.binary_opening((top >= TALL) & (nd.uniform_filter(v18, 3) >= GREEN), iterations=1)
    allbld = mask(rings, (slice(0, G.SHAPE[0]), slice(0, G.SHAPE[1])))
    # Roof edges can look green where photo pixels mix roof and garden, so a tree must start at
    # least 1 m outside every outline and cover 4 m2.
    tree &= ~nd.binary_dilation(allbld, iterations=2)
    lab, n = nd.label(tree)
    tree = (np.bincount(lab.ravel()) * G.CELL ** 2 >= 4)[lab] & tree
    roofish = (top >= TALL) & ~tree
    leafy = nd.uniform_filter(v18, 3)[r, c] >= GREEN

    # After the datum correction, how far do scanned roofs still sit from each outline set?
    roof_pts = pts[(cls == 1) & (hag > 2.5) & (hag < 9) & ~tree[r, c]][:, :2]
    roof_pts = roof_pts[np.random.default_rng(0).choice(len(roof_pts), 60000, replace=False)]
    whole_grid = (slice(0, G.SHAPE[0]), slice(0, G.SHAPE[1]))

    def offset(rs):
        m, best = mask(rs, whole_grid), (0,)
        for dx in np.arange(-2, 2.01, .25):
            for dy in np.arange(-2, 2.01, .25):
                q = [a.astype(int) for a in G.rc(roof_pts[:, 0] - dx, roof_pts[:, 1] - dy)]
                best = max(best, (float(m[q[0].clip(0, G.SHAPE[0] - 1), q[1].clip(0, G.SHAPE[1] - 1)].mean()), float(dx), float(dy)))
        return list(best[1:])
    offsets = dict(county=offset(rings), microsoft=offset(ms))
    print("roof scan minus outline, metres east/north:", offsets, flush=True)

    zones = json.loads((SRC / "fhsz.json").read_text())
    fires = json.loads((SRC / "fires.json").read_text())
    loc = lambda ring: [((p[0] - K.BOX[0]) * K.KX, (p[1] - K.BOX[1]) * K.KY) for p in ring]
    zone_rings = [(z["attributes"]["FHSZ_Description"], [q for r in z["geometry"]["rings"] if (q := clip(loc(r), -99, -99, K.W + 99, K.H + 99))]) for z in zones]
    zone_rings = [z for z in zone_rings if z[1]]
    fire_list, dup = [], set()
    for f in fires:
        a = f["attributes"]
        year, acres = str(a.get("FIRE_YEAR") or "").strip(), a.get("GIS_ACRES") or 0
        if not year.isdigit() or (year, round(acres, 0)) in dup:
            continue
        dup.add((year, round(acres, 0)))
        fire_list.append(dict(year=int(year), acres=round(acres), name=(a.get("INCIDENT") or "Unnamed").title(), rings=[loc(r) for r in f["geometry"]["rings"]], raw=f["geometry"]["rings"]))
    # Fire edges as points every 5 m or closer.
    fire_edge = [np.concatenate([np.linspace(p, q, max(2, int(math.dist(p, q) / 5) + 2)) for rr in f["rings"] for p, q in zip(rr, rr[1:])]) for f in fire_list]
    stations = json.loads((SRC / "stations.json").read_text())
    photo = np.array(Image.open(SRC / "county2026.png").convert("RGB")).any(2)[::-1]

    tile_key = (pts[:, 0] // 20).astype(int) * 1000 + (pts[:, 1] // 20).astype(int)
    order = np.argsort(tile_key, kind="stable")
    starts = dict(zip(*(a.tolist() for a in np.unique(tile_key[order], return_index=True))))
    ends = dict(zip(list(starts), list(starts.values())[1:] + [len(pts)]))

    def points_in(box):
        got = [order[starts[k]:ends[k]] for gx in range(int(box[0] // 20), int(box[2] // 20) + 1)
               for gy in range(int(box[1] // 20), int(box[3] // 20) + 1) if (k := gx * 1000 + gy) in starts]
        return np.concatenate(got) if got else np.array([], int)

    boxes = [K.bbox([r]) for r in rings]
    buildings = [[rings[i] for i in g] for g in groups]
    group_boxes = [K.bbox(b) for b in buildings]
    out_groups, facts, roofs, roof_index, extra = [], {}, bytearray(), {}, {}
    for gi, members in enumerate(groups):
        mine = [listed[i] for i in members if listed[i] is not None]
        if not mine:
            continue
        building = [rings[i] for i in members]
        gb = K.bbox(building)
        around = [r for r, b in zip(ms, msbox) if K.near(gb, b, 0)]
        whole = K.compare(building, around)
        kept = [msid[id(r)] for r in whole["kept"]]
        win = window(building + whole["kept"], 32)
        cm, mm = mask(building, win), mask(whole["kept"], win)
        roof, trees = roofish[win], tree[win]
        # Which source fits the scanned roof? If one Microsoft shape also covers other county
        # buildings, compare it with all of them, or it would win credit for a neighbour's roof.
        joined_with = [k for k, b in enumerate(buildings) if k != gi and kept and K.near(K.bbox(whole["kept"]), group_boxes[k], 0)
                       and K.compare(b, whole["kept"])["cover"] >= .5]
        cset = cm | mask([r for k in joined_with for r in buildings[k]], win) if joined_with else cm
        scope = (cset | mm) & ~(allbld[win] & ~cset)   # leave out ground that belongs to anyone else
        cfit, mfit = fit(cset & scope, roof, scope), fit(mm & scope, roof, scope) if kept else None
        if kept and (mm & ~scope).sum() > .1 * mm.sum():
            mfit = fit(mm, roof & scope, cset | mm)   # reaching onto another building's ground is an error
        filled = float((roof & cm).sum() / max(1, cm.sum()))
        base = float(np.median(ground_at(ground, *np.array([p for ring in building for p in ring]).T)))
        # Fire zones around the whole building, leaving out other buildings.
        far = nd.distance_transform_edt(~cm) * G.CELL
        other = allbld[win] & ~cm
        lab = {}
        for name, a, b in ZONES:
            ring = (far > a) & (far <= b) & ~other
            lab[name] = dict(green=round(float((v24[win][ring] >= GREEN).mean()), 2), tree=round(float(trees[ring].mean()), 2), m2=round(float(ring.sum() * .25)))
        td = far[trees & ~cm & ~other]
        near_tree = round(float(td.min()), 1) if len(td) else None
        gap, close = None, set()
        for j, b in enumerate(boxes):
            if of[j] != gi and K.near(gb, b, 30.48):
                d = min(gap_between(ring, rings[j]) for ring in building)
                gap = d if gap is None else min(gap, d)
                if d <= 30.48:
                    close.add(of[j])   # buildings, not separate units
        walls = [[round(v, 2) for v in w] for a in range(len(members)) for b in range(len(members)) if a < b for w in shared_walls(building[a], building[b])]
        # Ground slope: one plane through the ground within 30 m.
        cx, cy = (gb[0] + gb[2]) / 2, (gb[1] + gb[3]) / 2
        gx, gy = np.meshgrid(np.arange(cx - 30, cx + 31, 2), np.arange(cy - 30, cy + 31, 2))
        keep = np.hypot(gx - cx, gy - cy) <= 30
        coef, *_ = np.linalg.lstsq(np.c_[gx[keep], gy[keep], np.ones(keep.sum())], ground_at(ground, gx[keep], gy[keep]), rcond=None)
        gid = len(out_groups)
        out_groups.append(dict(homes=mine, parts=len(members), ms=kept, walls=walls))
        shared = dict(g=gid, cfit=round(cfit, 2), mfit=None if mfit is None else round(mfit, 2), filled=round(filled, 2), base=round(base, 1),
                      zones=lab, tree=near_tree, gap=None if gap is None else round(gap, 1), n30=len(close),
                      ground=round(math.degrees(math.atan(math.hypot(coef[0], coef[1]))), 1), faces_down=round(math.degrees(math.atan2(-coef[0], -coef[1])) % 360))
        for i in members:
            h = listed[i]
            idx = points_in(boxes[i])
            w1 = window([rings[i]], 1)
            foot = mask([rings[i]], w1)
            rf = roof_facts(pts[idx, :2], pts[idx, 2] - base, foot, w1, leafy[idx])
            surface = roof_surface(pts[idx][~leafy[idx]], base, foot, w1, rf, height_ft[i] * FT)
            if surface is not None:
                roof_index[h if h is not None else f"x{i}"] = [len(roofs), w1[1].start, w1[0].start, foot.shape[1], foot.shape[0]]
                roofs += surface
            if h is None:
                extra[i] = gid
                continue
            _, (x, y) = K.area_center(rings[i])
            facts[h] = dict(shared, part=rf, h=round(height_ft[i] * FT, 1))
            facts[h]["perim"] = round(sum(math.dist(p, q) for p, q in zip(rings[i], rings[i][1:] + rings[i][:1])), 1)
            z = [n for n, rr in zone_rings if in_rings(x, y, rr)]
            facts[h]["fhsz"] = z[0] if z else None
            burned = sorted({f["year"] for f in fire_list if in_rings(x, y, f["rings"])})
            d, n = min((float(np.hypot(e[:, 0] - x, e[:, 1] - y).min()), n) for n, e in enumerate(fire_edge))
            facts[h].update(burned=burned, fire=dict(m=round(d), n=n))
            lon, lat = K.BOX[0] + x / K.KX, K.BOX[1] + y / K.KY
            sd = sorted((math.hypot((s["at"][0] - lon) * K.KX, (s["at"][1] - lat) * K.KY) / 1000, s["id"]) for s in stations if s["id"].startswith("K"))
            facts[h]["wx"] = dict(id=sd[0][1], km=round(sd[0][0], 1))
            ph = photo[int((y - 6) * photo.shape[0] / K.H):int((y + 7) * photo.shape[0] / K.H), max(0, int(x) - 6):int(x) + 7]
            facts[h]["photo"] = dict(county2026=round(float(ph.mean()), 2), naip2024=round(float(has24[w1][foot].mean()), 2))
            facts[h]["edge"] = not (gb[0] > 30.48 and gb[2] < K.W - 30.48 and gb[1] > 30.48 and gb[3] < K.H - 30.48)
            corners = {n for n, rr in zone_rings for p in rings[i] if in_rings(*p, rr)}
            facts[h]["fhsz_mixed"] = len(corners) > 1
    assert len(facts) == 1851

    write(homes, ms, rings, listed, height_ft, facts, out_groups, extra, fire_list, zones, offsets, roofs, roof_index, stations)
    cloud(pts, cls, hag, v18, allbld, ground)


def verdict_on_dispute(h, f):
    """What the 2018 roof scan says about a home the checker flagged."""
    if h["verdict"] == "good":
        return None
    if f["filled"] < .3:
        return "noroof"
    if h["code"] == "missing":
        return "exists" if f["filled"] >= .7 else "unclear"
    if f["mfit"] is None:
        return "unclear"
    d = f["cfit"] - f["mfit"]
    if abs(d) < FIT_GAP:
        return "split" if h["code"] == "joined" else "unclear"
    return "county" if d > 0 else "microsoft"


def clusters(homes, reach=45, least=6):
    """Join flagged homes whose centres are within reach metres of each other."""
    bad = [h for h in homes if h["verdict"] == "review"]
    left, out = set(range(len(bad))), []
    while left:
        todo, got = [left.pop()], []
        while todo:
            i = todo.pop()
            got.append(i)
            hit = [j for j in left if math.dist(bad[i]["c"], bad[j]["c"]) <= reach]
            left.difference_update(hit)
            todo += hit
        if len(got) >= least:
            hs = [bad[i] for i in got]
            out.append(dict(homes=sorted(h["id"] for h in hs), c=[round(sum(h["c"][k] for h in hs) / len(hs), 1) for k in (0, 1)], codes=Counter(h["code"] for h in hs)))
    return sorted(out, key=lambda c: -len(c["homes"]))


def write(homes, ms, rings, listed, height_ft, facts, groups, extra, fires, zones, offsets, roofs, roof_index, stations):
    SITE.mkdir(parents=True, exist_ok=True)
    cm = lambda ring: [round(v * 100) for p in ring for v in p]
    exact = {h: rings[i] for i, h in listed.items() if h is not None}
    out = []
    for h in homes:
        f = facts[h["id"]]
        out.append(dict(id=h["id"], ring=cm(exact[h["id"]]), c=h["c"], area=h["area"], code=h["code"], ok=h["verdict"] == "good", units=h["units"],
                        overlap=h["overlap"], cover=h["cover"], alone=h["alone"], shift=h["shift"], size=h["size"], says=verdict_on_dispute(h, f), **f))
    cl = clusters(homes)
    meta = dict(box=K.BOX, kx=K.KX, ky=K.KY, w=round(K.W, 1), h=round(K.H, 1), offsets=offsets,
                counts=Counter(h["code"] for h in homes), missing_flags=sum(h["code"] == "missing" for h in homes), alone_flagged=sum(h["alone"] < K.GOOD_OVERLAP for h in homes),
                grouped_flagged=sum(h["verdict"] == "review" for h in homes), clusters=cl,
                rules=dict(good=K.GOOD_OVERLAP, missing=K.MISSING_COVER, touch_gap=K.TOUCH_GAP, touch_len=K.TOUCH_LEN, green=GREEN, tall=TALL, fit_gap=FIT_GAP),
                dates=dict(outlines="2021", scan="2018-07-30", county_photo="2026-05-23", naip="2024-05-06", naip_scan_year="2018-08-21", fhsz="2025"),
                fires=[dict(name=f["name"], year=f["year"], acres=f["acres"]) for f in fires],
                stations={s["id"]: dict(name=s["name"], at=s["at"]) for s in stations if s["id"].startswith("K")})
    other = [dict(ring=cm(rings[i]), h=round(height_ft[i] * FT, 1), g=extra.get(i), id=f"x{i}") for i, h in listed.items() if h is None]
    dump = lambda name, data: (SITE / name).write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
    dump("homes.json", dict(meta=meta, homes=out, groups=groups, ms=[cm(r) for r in ms], other=other, roofs=roof_index))
    (SITE / "roofs.bin").write_bytes(roofs)
    thin = lambda ring, n: [[round(p[0], 5), round(p[1], 5)] for p in ring[::n]] + [[round(ring[0][0], 5), round(ring[0][1], 5)]]
    feat = lambda props, rs: dict(type="Feature", properties=props, geometry=dict(type="MultiLineString", coordinates=rs))
    dump("fires.json", dict(type="FeatureCollection", features=[feat(dict(name=f["name"], year=f["year"]), [thin(r, max(1, len(r) // 300)) for r in f["raw"] if len(r) > 4]) for f in fires]))
    # Fire zones as one small picture-like grid would lose edges, so keep polygons near the sample only.
    lon0, lat0, lon1, lat1 = -117.83, 33.92, -117.66, 34.06
    polys = []
    for z in zones:
        name = z["attributes"]["FHSZ_Description"]
        if name == "NonWildland":
            continue
        coords = [clip([list(p[:2]) for p in r], lon0, lat0, lon1, lat1) for r in z["geometry"]["rings"]]
        # Esri lists holes as opposite-direction rings; even-odd drawing in one polygon keeps them.
        for shell in (c for c in coords if len(c) > 3 and signed(c) < 0):
            holes = [c for c in coords if len(c) > 3 and signed(c) > 0 and in_rings(*c[0], [shell])]
            polys.append(dict(type="Feature", properties=dict(zone=name), geometry=dict(type="Polygon", coordinates=[[[round(a, 6), round(b, 6)] for a, b in r] for r in [shell, *holes]])))
    dump("fhsz.json", dict(type="FeatureCollection", features=polys))
    text = (SITE / "homes.json").read_text()
    assert "ParcelNumb" not in text and "arcel" not in text
    says = Counter(h["says"] for h in out)
    print("homes", len(out), dict(meta["counts"]), "| alone", meta["alone_flagged"], "grouped", meta["grouped_flagged"], "| clusters", [len(c["homes"]) for c in cl], "| scan says", dict(says), flush=True)


def signed(r):
    return sum((b[0] - a[0]) * (b[1] + a[1]) for a, b in zip(r, r[1:])) * -1


def clip(ring, x0, y0, x1, y1):
    for axis, lim, sign in ((0, x0, 1), (0, x1, -1), (1, y0, 1), (1, y1, -1)):
        out = []
        for a, b in zip(ring, ring[1:]):
            ina, inb = (a[axis] - lim) * sign >= 0, (b[axis] - lim) * sign >= 0
            if ina != inb:
                t = (lim - a[axis]) / (b[axis] - a[axis])
                cut = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
                out += [cut, b] if inb else [cut]
            elif inb:
                out.append(b)
        ring = out + out[:1]
        if len(ring) < 4:
            return []
    return ring


def cloud(pts, cls, hag, v18, allbld, ground):
    """Thinned scan points in 100 m squares: x, y in cm, height above ground in cm, kind."""
    folder = SITE / "points"
    folder.mkdir(exist_ok=True)
    for old in folder.glob("*.bin"):
        old.unlink()
    r, c = (a.astype(int) for a in G.rc(pts[:, 0], pts[:, 1]))
    kind = np.where(cls == 2, 0, np.where(allbld[r, c] & (hag >= 1.5), 1, np.where((hag >= 1) & (nd.uniform_filter(v18, 3)[r, c] >= GREEN), 2, 3))).astype("u2")
    rng = np.random.default_rng(1)
    keep = rng.random(len(pts)) < np.array([.12, .85, .5, .4])[kind]
    keep &= (hag > -1) & (hag < 50) & (pts[:, 0] >= 0) & (pts[:, 1] >= 0) & (pts[:, 0] < K.W) & (pts[:, 1] < K.H)
    p, k, z = pts[keep], kind[keep], np.clip(hag[keep] * 100, 0, 6000)
    cx, cy = (p[:, 0] // CELL_M).astype(int), (p[:, 1] // CELL_M).astype(int)
    total = 0
    for key in np.unique(cx * 100 + cy):
        m = cx * 100 + cy == key
        a = np.c_[(p[m, 0] % CELL_M) * 100, (p[m, 1] % CELL_M) * 100, z[m], k[m]].astype("<u2")
        (folder / f"{key // 100}_{key % 100}.bin").write_bytes(a.tobytes())
        total += len(a)
    print("points kept", total, "files", len(list(folder.glob('*.bin'))), "MB", round(total * 8 / 1e6), flush=True)


if __name__ == "__main__":
    main()
