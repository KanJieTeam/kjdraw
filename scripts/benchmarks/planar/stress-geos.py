"""Optional Shapely 2 reference for line-only offset requests."""
import json
import math
import sys

import shapely
from shapely import Polygon, union_all, get_parts


def erosion(ring, distance):
    """Intersect inward half-planes of a positive convex ring with GEOS."""
    points = [(x, y) for x, y, _ in ring]
    shape = Polygon(points)
    assert shape.exterior.is_ccw and shape.equals(shape.convex_hull)
    x0, y0, x1, y1 = shape.bounds
    span = 4 * (distance + math.hypot(x1 - x0, y1 - y0))
    for (x, y), (u, v) in zip(points, points[1:] + points[:1]):
        length = math.hypot(u - x, v - y)
        dx, dy = (u - x) / length, (v - y) / length
        # Bound each half-plane comfortably outside the original ring.
        clip = Polygon([(x + a*dx - b*dy, y + a*dy + b*dx) for a, b in (
            (-span, distance), (span, distance), (span, span), (-span, span)
        )])
        shape = shape.intersection(clip)
    return shape


def measure(region):
    parts = [p for p in get_parts(region) if not p.is_empty and p.area > 0]
    return dict(ok=region.is_valid, area=region.area, exteriors=len(parts),
                holes=sum(len(p.interiors) for p in parts))


for line in sys.stdin:
    request = json.loads(line)
    rings = request["contours"]
    assert request["operation"] == "offset"
    assert all(k == 0 for loop in rings for _, _, k in loop)
    outer, inner = [], []
    for loop in rings:
        surface = Polygon([(x, y) for x, y, _ in loop])
        assert surface.is_valid
        (outer if surface.exterior.is_ccw else inner).append(surface)
    region = union_all(outer).difference(union_all(inner))
    d = request["distance"]
    # Half-angle formula for sagitta <= tolerance / 8 per buffer chord.
    half = math.asin(math.sqrt(request["tolerance"] / (16 * abs(d))))
    n = max(16, math.ceil(math.pi / (8 * half)))
    buffered = region.buffer(d, quad_segs=n, join_style="round")
    convex = d < 0 and not inner and all(p.equals(p.convex_hull) for p in outer)
    checked = union_all([erosion(r, -d) for r in rings]) if convex else buffered
    print(json.dumps(dict(id=request["id"], **measure(checked),
                          geos=shapely.geos_version_string, buffer=measure(buffered),
                          method="half-planes" if convex else "buffer")))
