"""Read DXF through ezdxf. Compare exact directed cycle multisets and shell signs."""

import io, json, math, collections, ezdxf, sys

if not __debug__:
    raise RuntimeError("Run with Python assertions enabled")
rows = json.load(sys.stdin)


def area(r):
    x0, y0, _ = r[0]
    s = []
    for (x, y, k), (a, b, _) in zip(r, r[1:] + r[:1]):
        s.append((x - x0) * (b - y0) - (a - x0) * (y - y0))
        if k:
            radius = math.hypot(a - x, b - y) * (1 + k * k) / (4 * abs(k))
            t = 4 * math.atan(k)
            s.append(radius**2 * (t - math.sin(t)))
    return math.fsum(s) / 2


def key(r):
    return min(tuple(r[i:] + r[:i]) for i in range(len(r)))


cases = collections.Counter()
rings = 0
holes = 0
arcs = 0
for row in rows:
    doc = ezdxf.read(io.StringIO(row["dxf"], newline=None))
    assert doc.units == 4 and doc.dxfversion == "AC1032"
    expected = {key(list(map(tuple, r["v"]))): r["hole"] for r in row["expected"]}
    assert len(expected) == len(row["expected"])
    seen = []
    for e in doc.modelspace():
        assert e.dxftype() == "LWPOLYLINE" and e.closed
        assert tuple(e.dxf.extrusion) == (0, 0, 1) and e.dxf.elevation == 0
        r = [tuple(map(float, p)) for p in e.get_points("xyb")]
        hole = area(r) < 0
        assert expected.pop(key(r)) == hole
        seen.append(r)
        rings += 1
        holes += hole
        arcs += sum(k != 0 for _, _, k in r)
    assert not expected
    if row["family"] in ("arc-arc", "line-arc"):
        lower = min(min(p[1] for p in r) for r in seen)
        high = max(min(p[1] for p in r) for r in seen)
        assert (high - lower) - (6 if row["family"] == "arc-arc" else 4) == row[
            "n"
        ] * 2**-26
    cases[row["family"]] += 1
print(
    json.dumps(
        dict(
            ezdxf=ezdxf.__version__,
            checked=len(rows),
            rings=rings,
            holes=holes,
            arcs=arcs,
            families=cases,
        )
    )
)
