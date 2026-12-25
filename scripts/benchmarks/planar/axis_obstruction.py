"""Exact finite premise checks for both obstructions in axis-obstruction.md.

python -B axis_obstruction.py [path/to/world.json]
Only the synthetic request geometry is inspected. No kernel output is trusted.
"""
from fractions import Fraction as F
import json
from pathlib import Path
from runpy import run_path
import sys


if not __debug__:
    raise RuntimeError("Enable assertions")


def rect(ring):
    assert len(ring) == 4 and all(k == 0 for x, y, k in ring)
    x0, x1 = sorted(set(F(x) for x, y, k in ring))
    y0, y1 = sorted(set(F(y) for x, y, k in ring))
    assert set((x, y) for x, y, k in ring) == {(x0, y0), (x1, y0), (x0, y1), (x1, y1)}
    for a, b in zip(ring, ring[1:] + ring[:1]):
        assert (a[0] == b[0]) != (a[1] == b[1])
    return x0, y0, x1, y1


def obstruction(request):
    assert request["operation"] == "offset"
    d, eps = abs(F(request["distance"])), F(request["tolerance"])
    assert 0 < eps < d
    i = int(request["distance"] > 0)
    xo, yo, ro, to = rect(request["contours"][i])
    xi, a, ri, b = rect(request["contours"][i + 1])
    assert xi - xo == a - yo == ro - ri == to - b == 10
    X, delta, L = ri + 5, 5 - d, b - a
    assert delta == F(1, 2**50) and L >= 20
    assert X.denominator == 1 and 2**29 + 1 < X < 2**30 - 1
    s = F(1, 2**23)
    assert 0 < eps + delta < s
    # Any point x=X-s on the inner ring is in the ideal rounded rectangle
    # dilated by eps. It projects onto [a-t,b+t] in the y coordinate.
    t = F(15, 10000)
    assert 0 < (d + eps)**2 - (5 - s)**2 < t**2
    A0 = L/2
    assert A0 > s
    # A >= A0, H < s. At y=a the arc has risen at most this much
    # from x=X-s. The necessary rise strictly exceeds that bound.
    bound = 2*s*t / (A0 - s*s/A0)
    required = s - eps - delta
    assert 0 < bound < required
    # Independent second proof for ordinary strict nesting, assuming
    # mathematical radii <= 30,000,000. The kernel itself checks a rounded radius.
    R, W, M = F(30000000), F(5), F(7)
    assert eps / (16 * F(1, 2**52)) < R
    assert d - eps > t
    assert 8*R*(eps + delta) < W**2
    assert L - 2*M > W and M > W
    assert s*t/M < required
    return dict(sharp=i, rounded=i+1, X=int(X), length=int(L), maxRise=float(bound),
                requiredRise=float(required), upperExact=str(bound), requiredExact=str(required))


def main():
    if len(sys.argv) > 1:
        rows = json.loads(Path(sys.argv[1]).read_text(encoding='utf-8-sig'))["rows"]
    else:
        generator = Path(__file__).resolve().parent / "offset-grid.py"
        rows = list(run_path(str(generator))["world_frames"]())
    result = [dict(id=j, **obstruction(row["request"])) for j, row in enumerate(rows)
              if row["origin"] == 901000000 and row["v"] == 0 and row["u"] == 5]
    assert len(result) == 22
    print(json.dumps(dict(obstructions=len(result), maxRise=max(r["maxRise"] for r in result),
                          requiredRise=min(r["requiredRise"] for r in result), cases=result),
                     indent=2))


if __name__ == '__main__':
    main()
