"""Independent convex support checks for separated nested rectangular offsets.

Accept [request, output] pairs on stdin, with raw output contours. The
requests must have rectangular nested source loops, listed outside first.
"""

from decimal import Decimal, getcontext
from fractions import Fraction as F
import json
import sys

if not __debug__:
    raise RuntimeError("Assertions are required")
getcontext().prec = 80


def add(p, q):
    return (p[0] + q[0], p[1] + q[1])


def sub(p, q):
    return (p[0] - q[0], p[1] - q[1])


def times(x, p):
    return (x * p[0], x * p[1])


def dot(p, q):
    return p[0] * q[0] + p[1] * q[1]


def cross(p, q):
    return p[0] * q[1] - p[1] * q[0]


def on(a, b, n):
    return cross(a, n) >= 0 and cross(n, b) >= 0


def dec(v):
    return Decimal(v.numerator) / Decimal(v.denominator)


def edge(p, q, k):
    d = sub(q, p)
    if not k:
        n = (d[1], -d[0])
        return (p, F(0), n, n)
    assert 0 < k < 1
    c = add(times(F(1, 2), add(p, q)), times((1 - k * k) / (4 * k), (-d[1], d[0])))
    a, b = sub(p, c), sub(q, c)
    assert dot(a, a) == dot(b, b) and cross(a, b) > 0
    return c, dot(a, a), a, b


def boundary(ring):
    rows = ring["vertices"]
    vertices = [(F(x), F(y)) for x, y, k in rows]
    out = []
    for i, (_, _, k) in enumerate(rows):
        p, q = vertices[i], vertices[(i + 1) % len(rows)]
        out.append(edge(q, p, -F(k)) if ring["hole"] else edge(p, q, F(k)))
    if ring["hole"]:
        out.reverse()
        vertices = [vertices[0], *vertices[:0:-1]]
    # The outward normals of a convex loop turn positively exactly once.
    spans = []
    for i, (c, r, a, b) in enumerate(out):
        last = out[i - 1][3]
        assert cross(last, a) >= 0 and (cross(last, a) > 0 or dot(last, a) > 0)
        spans.append((vertices[i], F(0), last, a))
        if r:
            spans.append((c, r, a, b))
    assert sum(a[1] <= 0 < b[1] for _, _, a, b in spans) == 1
    return spans


def separate(outer, inner):
    # One of each adjacent pair is sharp. It suffices to check its face
    # halfplanes against the other shape or all its vertices strictly
    # inside the other shape, respectively.
    if not any(r for _, r, _, _ in outer):
        for p, _, _, n in outer:
            for c, r, a, b in inner:
                if r and not on(a, b, n):
                    continue
                d = dot(sub(p, c), n)
                assert d > 0 and d * d > r * dot(n, n)
    else:
        for p, r0, _, _ in inner:
            assert not r0
            for c, r, a, b in outer:
                d = sub(p, c)
                for n in [a, b]:
                    x = dot(d, n)
                    assert x < 0 or x * x < r * dot(n, n)
                if r and on(a, b, d):
                    assert dot(d, d) < r


def deviation(source, spans, distance):
    # On each intersected cone of support normals the difference is
    # delta.n + R1 - R0. Check endpoints and both stationary directions.
    points = [tuple(map(F, v["point"][:2])) for v in source["vertices"]]
    assert len(points) == 4
    if distance < 0:

        def inset(i):
            p = points[i]
            for j in [(i + 1) % 4, (i - 1) % 4]:
                v = sub(points[j], points[i])
                length = F(dec(dot(v, v)).sqrt())
                assert length * length == dot(v, v)
                p = add(p, times(-distance / length, v))
            return p

        points = [inset(i) for i in range(4)]
    r0 = dec(max(distance, F(0)))
    peak = Decimal(0)
    for i, p in enumerate(points):
        u, v = sub(p, points[i - 1]), sub(p, points[(i + 1) % 4])
        if cross(u, v) < 0:
            u, v = v, u
        for c, r, a, b in spans:
            delta = sub(c, p)
            for n in (a, b, u, v, delta, times(-1, delta)):
                if not on(a, b, n) or not on(u, v, n) or not dot(n, n):
                    continue
                error = dec(dot(n, delta)) / dec(dot(n, n)).sqrt() + dec(r).sqrt() - r0
                peak = max(peak, abs(error))
    return peak


def verify(cases):
    checked = 0
    pairs = 0
    peak = Decimal(0)
    for request, output in cases:
        sources = request["contours"]
        rings = sorted(output["contours"], key=lambda r: -abs(r["area"]))
        assert len(rings) == len(sources)
        last = None
        for i, (source, ring) in enumerate(zip(sources, rings)):
            assert ring["hole"] == bool(i % 2)
            spans = boundary(ring)
            if last:
                separate(last, spans)
                pairs += 1
            last = spans
            d = F(request["distance"]) * (-1 if ring["hole"] else 1)
            error = deviation(source, spans, d)
            peak = max(peak, error)
            assert error <= Decimal(request["tolerance"]), (i, error)
            if output.get("validation"):
                assert error <= Decimal(output["validation"]["maxTranslationError"]), (
                    i,
                    error,
                    output["validation"],
                )
        checked += 1
    return dict(checked=checked, strictPairs=pairs, maxError=float(peak))


def world_frames():
    # A separate corpus. Adjacent distances stay one binary64 step below
    # contact, even where a world ULP is larger than the caller's tolerance.
    import math
    import random

    rng = random.Random(270918)
    directions = [(5, 0), (4, 3), (8, -15), (-7, 24), (21, 20),
                  (9, -40), (11, 60), (16, 63), (28, 45), (33, 56)]
    for u, v in directions:
        h = math.hypot(u, v)
        assert h == int(h)
        for origin in (2**20, 13000000, 77000000, 99000000, 901000000):
            for n in range(2, 8):
                for direction in (1, -1):
                    if n == 2 and direction > 0:
                        continue
                    for width in (0, 1):
                        cx, cy = rng.randint(-100, 100), rng.randint(-100, 100)
                        loops = []
                        for i in range(n):
                            r = 2 * (n - i)
                            points = [(-r, -r), (r + width, -r), (r + width, r), (-r, r)]
                            if i % 2:
                                points.reverse()
                            j = rng.randrange(4)
                            loops.append([[origin + cx + u*x - v*y, origin + cy + v*x + u*y, 0]
                                          for x, y in points[j:] + points[:j]])
                        req = dict(operation="offset", distance=direction*math.nextafter(h, 0),
                                   contours=loops, tolerance=1e-7)
                        yield dict(origin=origin, u=u, v=v, request=req)


def eccentric_frames():
    """Deep asymmetric nests with independent corner room on each side."""
    import math
    import random

    rng = random.Random(13790021)
    for h in (1, 5, 13, 29):
        for n, sign, width in [(6, -1, 0), (6, -1, 1), (7, -1, 0), (7, -1, 1), (7, 1, 1)]:
            for origin in (77000000, -99000000):
                for _ in range(3):
                    loops, extra = [], [0.] * 4
                    for i in range(n):
                        size = 2*(i+1)
                        if i:
                            extra[rng.randrange(4)] += rng.choice([.125, .25, .375])
                        a, b = -size-extra[0], -size-extra[1]
                        c, d = size+width+extra[2], size+extra[3]
                        p = [(a, b), (c, b), (c, d), (a, d)]
                        if (n-i-1) % 2:
                            p.reverse()
                        k = rng.randrange(4)
                        loops.insert(0, [[origin+x*h, -origin+y*h, 0] for x, y in p[k:]+p[:k]])
                    req = dict(operation="offset", distance=sign*math.nextafter(h, 0),
                               contours=loops, tolerance=1e-7)
                    yield dict(origin=origin, u=h, v=0, request=req)


if __name__ == "__main__":
    if sys.argv[1:] == ["--eccentric"]:
        print(json.dumps(list(eccentric_frames())))
    elif sys.argv[1:] == ["--world"]:
        print(json.dumps(list(world_frames())))
    else:
        print(json.dumps(verify(json.load(sys.stdin))))
