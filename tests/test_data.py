"""Checks the published data against the sources with a second, separate method.
Run: python tests/test_data.py   (needs pipeline/private, which is not published)"""
import json
import math
import random
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
import check as K  # noqa: E402

d = json.loads((ROOT / "site/data/homes.json").read_text())
H, meta = d["homes"], d["meta"]
pairs = lambda f: [(f[i] / 100, f[i + 1] / 100) for i in range(0, len(f), 2)]


def inside(x, y, ring):
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def test_counts():
    c = Counter(h["code"] for h in H)
    assert len(H) == 1851 and c["match"] == 1325 and c["attached"] == 176 and c["missing"] == 275
    assert c["shifted"] + c["size"] + c["joined"] == 75
    assert sum(h["alone"] < .5 for h in H) == 523 == meta["alone_flagged"]
    assert sum(not h["ok"] for h in H) == 350 == meta["grouped_flagged"]
    assert round((523 - 350) / 523 * 100, 1) == 33.1


def test_each_method_adds_up():
    """Both methods must split all homes into groups that add up to their headline number."""
    alone = Counter("missing" if h["code"] == "missing" else "disagree" if h["alone"] < .5 else "pass" for h in H)
    assert alone == {"pass": 1328, "disagree": 248, "missing": 275} and alone["disagree"] + alone["missing"] == 523
    cleared = sum(h["alone"] < .5 and h["ok"] for h in H)
    added = sum(h["alone"] >= .5 and not h["ok"] for h in H)
    assert (cleared, added) == (175, 2) and cleared - added == 523 - 350
    return "grouping clears 175 flags and adds 2"


def test_same_as_version_1():
    old = json.loads((ROOT.parent / "stand-v1-backup/results.json").read_text())["homes"]
    for a, b in zip(old, H, strict=True):
        assert all(a[k] == b[k] for k in ("id", "code", "overlap", "alone", "cover", "units")), a["id"]


def test_overlap_by_random_points():
    """Recompute overlap for 40 homes by throwing random points, not by drawing pixels."""
    rng, pick = random.Random(5), random.Random(3)
    sample = [h for code in ("match", "attached", "shifted", "joined") for h in pick.sample([h for h in H if h["code"] == code], 10)]
    sample += [h for h in H if h["code"] == "size"]
    parts = {g: [pairs(H[i]["ring"]) for i in v["homes"]] + [pairs(o["ring"]) for o in d["other"] if o["g"] == g] for g, v in enumerate(d["groups"])}
    worst = 0
    for h in sample:
        a, b = parts[h["g"]], [pairs(d["ms"][i]) for i in d["groups"][h["g"]]["ms"]]
        x0, y0, x1, y1 = K.bbox(a + b)
        both = either = 0
        for _ in range(6000):
            x, y = rng.uniform(x0, x1), rng.uniform(y0, y1)
            p, q = any(inside(x, y, r) for r in a), any(inside(x, y, r) for r in b)
            both += p and q
            either += p or q
        worst = max(worst, abs(both / either - h["overlap"]))
        assert abs(both / either - h["overlap"]) < .05, (h["id"], both / either, h["overlap"])
    return f"{len(sample)} homes, worst gap {worst:.3f}"


def test_measures():
    for h in H:
        r = pairs(h["ring"])
        assert abs(K.area_center(r)[0] - h["area"]) < 1.5
        assert abs(sum(math.dist(p, q) for p, q in zip(r, r[1:] + r[:1])) - h["perim"]) < .2
        assert 2 < h["h"] < 15 and 0 <= h["cfit"] <= 1
        assert (h["says"] is None) == h["ok"]
        assert all(0 <= z["green"] <= 1 for z in h["zones"].values())
        if h["gap"] is not None and h["gap"] > 3:
            others = [o for o in H if o["g"] != h["g"] and math.dist(o["c"], h["c"]) < 60]
            assert all(min(math.dist(p, q) for p in pairs(o["ring"]) for q in r) >= h["gap"] - .1 for o in others)


def test_heights_agree():
    gap = sorted(abs(h["h"] - h["part"]["top"]) for h in H if "top" in h["part"])
    assert gap[len(gap) // 2] < .4
    return f"county and scan heights: median gap {gap[len(gap) // 2]:.2f} m, 90% within {gap[int(len(gap) * .9)]:.2f} m"


def test_nothing_private():
    raw = json.loads((ROOT / "pipeline/private/outlines-sample.json").read_text())[1]
    parcels = {str(f["properties"]["ParcelNumb"]) for f in raw}
    for p in (ROOT / "site").rglob("*"):
        if p.suffix in (".json", ".js", ".html"):
            t = p.read_text(encoding="utf-8")
            assert "arcelNumb" not in t and "OwnerName" not in t, p
            assert not parcels & set(re.findall(r"\b\d{9}\b", t)), p


if __name__ == "__main__":
    for name, fn in [(n, f) for n, f in globals().items() if n.startswith("test_")]:
        print("PASS", name, fn() or "")
    print("DATA TESTS OK")
