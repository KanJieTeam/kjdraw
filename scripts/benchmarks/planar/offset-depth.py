"""Synthetic fixtures for nested round offsets. Requires Shapely 2."""
import json
import math
import random

import shapely as geos
from shapely.geometry import Polygon, box
from shapely.geometry.polygon import orient


QUADRANTS = 2048
ORIGINS = (0, 99_000_000)
SEQUENCES = (
    (1, 1, 1, 1),
    (-1, -1, -1, -1),
    (2, -1, 2, 1),
    (3, -1, 0.5),
    (-2, 1, -0.5),
    (0.125, 0.25, 0.5, 1, 2),
)


def disk(r, i, origin):
    k = (-1) ** i
    x, y = origin, -origin
    if i % 3 == 1:
        return [[x, y - r, k], [x, y + r, k]]
    return [[x - r, y, k], [x + r, y, k]]


def radial(radii, distance):
    """Expand or shrink occupied radial intervals, merging point contacts."""
    bands = []
    for i in range(0, len(radii), 2):
        hi = radii[i] + distance
        lo = max(0, radii[i + 1] - distance) if i + 1 < len(radii) else 0
        if hi <= lo:
            continue
        if bands and bands[-1][1] <= hi:
            bands[-1][1] = lo
        else:
            bands.append([hi, lo])
    rings = []
    for hi, lo in bands:
        for sign, r in [(1, hi), (-1, lo)]:
            if r > 0:
                rings.append([sign * math.pi * r*r, 2 * math.pi * r, -r, -r, r, r])
    total = math.pi * sum((hi - lo)*(hi + lo) for hi, lo in bands)
    return dict(area=total, rings=rings)


def measure(shape):
    assert shape.is_valid
    rings = []
    for part in geos.get_parts(shape):
        if part.is_empty:
            continue
        rings.append([Polygon(part.exterior).area, part.exterior.length, *part.exterior.bounds])
        for hole in part.interiors:
            rings.append([-Polygon(hole).area, hole.length, *hole.bounds])
    return dict(area=shape.area, rings=rings)


def buffer(shape, distance):
    return shape.buffer(distance, quad_segs=QUADRANTS, join_style="round")


def stacks():
    for n in (3, 4, 5, 7, 8, 12, 32, 64):
        for gap in (2, 2 + 2**-23, 2 - 2**-23, 1.5, 2.5):
            radii = [(n - i)*gap for i in range(n)]
            for d in (-1, 1, -1.25, 1.25, -2, 2, -0.125, 0.125):
                for origin in ORIGINS:
                    rows = [disk(r, i, origin) for i, r in enumerate(radii)]
                    yield dict(id=f"disk-{n}-{gap}-{d}-{origin}", family="disk",
                               origin=origin, inputs=rows, path=[d], expected=[radial(radii, d)])
                if n <= 8 and gap in (1.5, 2, 2.5):
                    rows = []
                    region = Polygon()
                    for i, r in enumerate(radii):
                        row = [[-r,-r,0], [r,-r,0], [r,r,0], [-r,r,0]]
                        rows.append(row[::-1] if i % 2 else row)
                        region = region.symmetric_difference(box(-r, -r, r, r))
                    yield dict(id=f"frame-{n}-{gap}-{d}", family="frame", origin=0,
                               inputs=rows, path=[d], expected=[measure(buffer(region, d))])


def assembly(i):
    region = box(-48,-35,48,35).difference(box(-38,-27,38,27))
    left = box(-28,-20,-3,20).difference(box(-22,-16,-9,16)).union(box(-19,-9,-12,9))
    right = box(3,-20,28,20).difference(box(9,-16,22,16)).union(box(12,-9,19,9))
    region = region.union(left).union(right)
    if not i & 1:
        region = region.union(box(-4,-2,4,2))
    if i & 2:
        region = region.union(box(52,-35,58,35))
    if i & 4:
        region = region.difference(box(-17,-6,-14,6)).difference(box(14,-6,17,6))
    return region


def reverse_parallel(first, check, distance):
    """Parallel-strip integral for the fixed reversal cases below only."""
    rings = []
    for a, length, x, y, u, v in first["rings"]:
        sign = 1 if a > 0 else -1
        growth = sign * distance
        rings.append([a + distance * length + sign * math.pi * distance**2,
                      length + 2 * math.pi * growth,
                      x-growth, y-growth, u+growth, v+growth])
    # Independently cross-check the predicted number and orientation of
    # rings by repeated GEOS buffering, never by querying the tested engine.
    assert sorted(r[0] > 0 for r in rings) == sorted(r[0] > 0 for r in check["rings"])
    return dict(area=math.fsum(r[0] for r in rings), rings=rings)


def chains():
    for i in range(8):
        start = assembly(i)
        for j, path in enumerate(SEQUENCES):
            answers = []
            result = start
            for k, d in enumerate(path):
                prefix = path[:k+1]
                # Avoid repeatedly tessellating arcs at exact collapse. The
                # semigroup law applies to like signs. D2 E1 D2 = D3 follows
                # by sandwiching the dilation between two copies of D3.
                if all(t*d > 0 for t in prefix) or prefix[:3] == (2, -1, 2):
                    result = buffer(start, sum(prefix))
                    expected = measure(result)
                else:
                    result = buffer(result, d)
                    # The first step formed radius-2 or radius-3 fillets.
                    # The reversal travels one unit, then at most half a
                    # unit back along the same normals, with no collapse.
                    assert prefix in ((2,-1), (3,-1), (3,-1,0.5), (-2,1), (-2,1,-0.5))
                    expected = reverse_parallel(answers[0], measure(result), sum(prefix[1:]))
                answers.append(expected)
            for o in ORIGINS:
                rows = []
                for part in geos.get_parts(start):
                    p = orient(part, 1)
                    for ring in [p.exterior, *p.interiors]:
                        rows.append([[x+o, y-o, 0] for x,y in list(ring.coords)[:-1]])
                random.Random(94111).shuffle(rows)
                yield dict(id=f"chain-{i}-{j}-{o}", family="chain",
                           origin=o, inputs=rows, path=path, expected=answers)


print(json.dumps(dict(shapely=geos.__version__, geos=geos.geos_version_string,
                      quadrants=QUADRANTS, cases=[*stacks(), *chains()]), allow_nan=False))
